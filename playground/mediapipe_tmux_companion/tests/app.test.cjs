const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const assets = require('../electron/protocol.cjs');
const { once } = require('node:events');
const { execFileSync, spawn } = require('node:child_process');
const { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync } = require('node:fs');
const { join } = require('node:path');
const { setTimeout: sleep } = require('node:timers/promises');
const { app, dialog } = require('electron');

const withoutModel = process.argv.includes('--without-model');
const { createAssetHandler, modelUrl, sharedModelPath } = assets;
const unexpectedModelRequests = [];

function serveSyntheticRecognizer() {
  const serveAsset = createAssetHandler();
  return request => {
    const { pathname } = new URL(request.url);
    if (request.url === modelUrl && request.method === 'HEAD') return new Response(null);
    if (pathname === '/vision/vision_bundle.mjs') {
      return new Response(`
        export class FilesetResolver {
          static async forVisionTasks() { return {}; }
        }
        export class GestureRecognizer {
          static async createFromOptions() { return new GestureRecognizer(); }
          recognizeForVideo() { return { gestures: [], landmarks: [] }; }
          close() {}
        }
      `, { headers: { 'Content-Type': 'text/javascript' } });
    }
    if (pathname.startsWith('/models/') || pathname.startsWith('/vision/')) {
      unexpectedModelRequests.push(`${request.method} ${request.url}`);
      return new Response(null, { status: 404 });
    }
    return serveAsset(request);
  };
}

const profile = mkdtempSync('/tmp/companion-app-');
const socket = join(profile, 'sock');
const binary = process.env.TMUX_TEST_BINARY || 'tmux';
if (process.env.TMUX_TEST_BINARY) {
  const directory = join(profile, 'bin');
  mkdirSync(directory);
  symlinkSync(binary, join(directory, 'tmux'));
  process.env.PATH = directory + ':' + process.env.PATH;
}
const runTmux = (targetSocket, ...args) => execFileSync(binary, ['-S', targetSocket, ...args], { timeout: 3000, encoding: 'utf8' });
const raw = (...args) => runTmux(socket, ...args);
const alternateSocket = join(profile, 'alternate.sock');
app.setPath('userData', profile);
app.commandLine.appendSwitch('use-fake-device-for-media-stream');
delete process.env.TMUX_COMPANION_SOCKET_NAME;
process.env.TMUX_COMPANION_SOCKET_PATH = socket;
let terminal;
const watchdog = setTimeout(() => {
  console.error('Electron companion smoke test timed out.');
  finish(1);
}, 40000);

async function eventually(read, predicate, message = 'The companion did not reach the expected state.') {
  for (let attempt = 0; attempt < 100; attempt++) {
    const value = await read();
    if (predicate(value)) return value;
    await sleep(100);
  }
  throw new Error(message);
}

async function run() {
  const created = once(app, 'browser-window-created');
  if (withoutModel) assets.createAssetHandler = serveSyntheticRecognizer;
  require('../electron/main.cjs');
  const [, window] = await created;
  const errors = [];
  const { webContents } = window;
  webContents.on('preload-error', (_event, _path, error) => errors.push(error.message));
  webContents.on('console-message', details => {
    if (details.level === 'error' && !details.message.includes('TensorFlow Lite XNNPACK')) errors.push(details.message);
  });
  await once(webContents, 'did-finish-load');
  const evaluate = source => webContents.executeJavaScript(source);
  const state = () => evaluate('window.gestureCompanion.getState()');
  const selectAction = (gesture, actionId) => evaluate(
    '(() => { const row = document.querySelector("[data-gesture=' + gesture + '] select");' +
    'row.value = ' + JSON.stringify(actionId) + '; row.dispatchEvent(new Event("change")); })()',
  );
  const click = selector => evaluate('document.querySelector(' + JSON.stringify(selector) + ').click()');
  const terminalText = () => evaluate('document.querySelector(".xterm-rows")?.textContent ?? ""');
  const layout = () => raw('list-panes', '-s', '-t', '$0', '-F', '#{window_id} #{pane_id} #{pane_pid} #{pane_active}').trim();
  await eventually(state, value => value.sessions.status === 'empty');
  assert.equal(await evaluate('window.isSecureContext && typeof require === "undefined"'), true);
  if (!withoutModel) {
    const expectedModelHash = createHash('sha256').update(readFileSync(sharedModelPath)).digest('hex');
    const modelCheck = await evaluate(`
      (async () => {
        const url = ${JSON.stringify(modelUrl)};
        const head = await fetch(url, { method: 'HEAD' });
        const model = await fetch(url);
        const digest = await crypto.subtle.digest('SHA-256', await model.arrayBuffer());
        const hash = [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
        return { status: head.status, hash };
      })()
    `);
    assert.deepEqual(modelCheck, { status: 200, hash: expectedModelHash });
  }
  raw('-f', '/dev/null', 'new-session', '-ds', 'work');
  await evaluate('window.gestureCompanion.refreshSessions()');
  assert.equal((await state()).sessions.list.length, 1);
  const target = (await state()).sessions.targetToken;
  assert.ok(target);
  raw('split-window', '-h', '-t', '$0:');
  raw('new-window', '-d', '-t', '$0:');
  raw('new-session', '-ds', 'other');
  await evaluate('window.gestureCompanion.refreshSessions()');
  assert.equal((await state()).sessions.list.length, 2);
  assert.equal((await state()).sessions.targetToken, target);
  await eventually(() => evaluate('document.querySelectorAll("#session-tabs [role=tab]").length'), count => count === 2);
  assert.equal(await evaluate('document.querySelectorAll("[data-gesture]").length'), 7);
  assert.equal(await evaluate('document.querySelector("[data-gesture=Thumb_Up] select option:checked").text'), 'No action');
  const selectSession = name => evaluate(
    'Array.from(document.querySelectorAll("#session-tabs [role=tab]")).find(tab => tab.textContent === '
    + JSON.stringify(name) + ').click()',
  );
  const otherKey = (await state()).sessions.list.find(item => item.name === 'other').key;
  const workKey = (await state()).sessions.selectedKey;

  await relaunchCompanion(socket, '$1');
  await eventually(state, value => value.sessions.selectedKey === otherKey);
  await eventually(() => evaluate('document.querySelector("#terminal-title").textContent'), name => name === 'other');
  runTmux(alternateSocket, '-f', '/dev/null', 'new-session', '-ds', 'alternate');
  await relaunchCompanion(alternateSocket, '$0');
  await eventually(() => runTmux(alternateSocket, 'list-clients', '-F', '#{client_session}').trim(), name => name === 'alternate');
  const alternateToken = (await state()).sessions.targetToken;
  runTmux(alternateSocket, 'kill-server');
  runTmux(alternateSocket, '-f', '/dev/null', 'new-session', '-ds', 'replacement');
  await relaunchCompanion(alternateSocket, '$0');
  const replaced = await eventually(state, value => value.sessions.list.some(item => item.name === 'replacement'));
  assert.ok(replaced.sessions.targetToken);
  assert.notEqual(replaced.sessions.targetToken, alternateToken);
  await relaunchCompanion(socket, '$0');
  await eventually(state, value => value.sessions.selectedKey === workKey);
  const embeddedWidth = () => raw('list-clients', '-t', '$0', '-F', '#{client_width}').trim();
  const initialWidth = await eventually(embeddedWidth, Boolean);
  window.setSize(560, 620);
  await eventually(embeddedWidth, width => width && width !== initialWidth);
  window.setSize(1220, 800);

  await click('#mediapipe-tab');
  assert.equal(await evaluate('document.querySelector("#mediapipe").hidden'), false);
  assert.equal(await evaluate('document.querySelector("#mappings-view").hidden'), true);
  await click('#mappings-tab');
  assert.equal(await evaluate('document.querySelector("#mediapipe").hidden'), true);
  terminal = attachTerminal();
  let outsideOutput = '';
  terminal.stdout.on('data', data => { outsideOutput = (outsideOutput + data.toString()).slice(-16384); });
  await eventually(() => raw('list-clients', '-t', '$0', '-F', '#{client_name}').trim().split('\n').length, count => count === 2);
  terminal.stdin.write('printf "external-%s\\n" terminal-ready\r');
  await eventually(terminalText, text => text.includes('external-terminal-ready'),
    'The embedded terminal did not display output from the external client.');
  // Send Enter through xterm without relying on native window focus on CI.
  await evaluate(`
    (() => {
      const data = new DataTransfer();
      data.setData('text/plain', 'printf "embedded-%s\\\\n" terminal-ready');
      const input = document.querySelector('.xterm-helper-textarea');
      input.focus();
      input.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true }));
      const enter = { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true, cancelable: true };
      input.dispatchEvent(new KeyboardEvent('keydown', enter));
      input.dispatchEvent(new KeyboardEvent('keyup', enter));
    })()
  `);
  await eventually(() => raw('capture-pane', '-p', '-t', '$0:'), text => text.includes('embedded-terminal-ready'),
    'The tmux pane did not execute the command entered in the embedded terminal.');
  await eventually(() => outsideOutput, text => text.includes('embedded-terminal-ready'),
    'The external client did not display output from the embedded terminal.');

  await click('#functions-tab');
  assert.equal(await evaluate('document.querySelectorAll("#built-in-functions li").length'), 16);
  assert.match(await evaluate('document.querySelector("#built-in-functions").textContent'), /split-window -h -t \{pane\}/);
  await evaluate(`
    (() => {
      for (const [selector, value] of [['#function-name', 'Tile the window'], ['#function-command', 'tmux select-layout tiled']]) {
        const input = document.querySelector(selector);
        input.value = value;
        input.dispatchEvent(new Event('input'));
      }
    })()
  `);
  await click('#save-function');
  const withCustom = await eventually(state, value => value.functions.some(item => item.label === 'Tile the window'));
  const customId = withCustom.functions.find(item => item.label === 'Tile the window').id;
  await click('#mappings-tab');

  const beforeCheck = layout();
  await selectAction('Thumb_Up', 'move_pane_next_window');
  await click('[data-gesture=Thumb_Up] .row-status button');
  await eventually(() => evaluate('document.querySelector("[data-gesture=Thumb_Up] .row-message").textContent'),
    text => text.includes('Ready for') && text.includes('→'));
  assert.equal(layout(), beforeCheck);
  await selectAction('Thumb_Up', 'next_pane');
  await click('#save-mappings');
  const savedWork = await eventually(state, value => value.profile.gestures.Thumb_Up.actionId === 'next_pane');
  await selectSession('other');
  await eventually(state, value => value.sessions.selectedKey === otherKey);
  assert.deepEqual((await state()).profile.gestures.Thumb_Up, { actionId: null, enabled: false });
  const staleSave = await evaluate('window.gestureCompanion.saveMappings(' + JSON.stringify({
    targetToken: savedWork.sessions.targetToken, revision: savedWork.revision, gestures: savedWork.profile.gestures,
  }) + ')');
  assert.equal(staleSave.code, 'stale_target');
  await selectAction('Thumb_Up', customId);
  await click('#save-mappings');
  await eventually(state, value => value.profile.gestures.Thumb_Up.actionId === customId);
  await click('#session-enabled');
  await eventually(state, value => value.profile.enabled === false);
  assert.equal((await evaluate('window.gestureCompanion.setCameraEnabled(true)')).code, 'disabled_session');
  await selectSession('work');
  await eventually(state, value => value.sessions.selectedKey === workKey);
  assert.deepEqual((await state()).profile.gestures.Thumb_Up, { actionId: 'next_pane', enabled: true });
  await eventually(() => raw('list-clients', '-t', '$0', '-F', '#{client_name}').trim().split('\n').length, count => count === 2);

  await evaluate([
    'window.testPose = false;',
    'void 0;',
  ].join('\n'));
  await evaluate([
    '(async () => {',
    '  const { GestureRecognizer } = await import("/vision/vision_bundle.mjs");',
    '  const recognize = GestureRecognizer.prototype.recognizeForVideo;',
    '  GestureRecognizer.prototype.recognizeForVideo = function (...args) {',
    '    const result = recognize.apply(this, args);',
    '    if (window.testPose) return { ...result, gestures: [[{ categoryName: "Thumb_Up", score: 0.99 }]], landmarks: [[]] };',
    '    return result;',
    '  };',
    '})()',
  ].join('\n'));
  await evaluate([
    'window.testFrames = 0;',
    'navigator.mediaDevices.getUserMedia = async () => {',
    '  const canvas = Object.assign(document.createElement("canvas"), { width: 320, height: 240 });',
    '  const paint = canvas.getContext("2d");',
    '  window.testStream = canvas.captureStream(15);',
    '  window.testPainter = setInterval(() => {',
    '    paint.fillStyle = window.testFrames++ % 2 === 0 ? "#27384b" : "#334155";',
    '    paint.fillRect(0, 0, 320, 240);',
    '  }, 65);',
    '  return window.testStream;',
    '};',
    'undefined;',
  ].join('\n'));
  await click('#mediapipe-tab');
  await click('#camera-toggle');
  await eventually(state, value => value.camera.phase === 'on');
  await eventually(() => evaluate('document.querySelector("#result-meta").textContent'), text => text.includes('Inference:'));
  await evaluate(
    'void (window.testHidden = new Promise(resolve => {' +
    '  const unsubscribe = window.gestureCompanion.onStateChanged(value => {' +
    '    if (!value.windowVisible) { unsubscribe(); resolve(true); }' +
    '  });' +
    '}))',
  );
  window.close();
  assert.equal(await evaluate("window.testHidden"), true);
  const before = await evaluate('document.querySelector("#result-meta").textContent');
  const activeWork = () => raw('display-message', '-p', '-t', '$0:', '#{pane_id}').trim();
  const original = activeWork();
  const otherLayout = raw('list-panes', '-s', '-t', '$1', '-F', '#{window_id} #{pane_id} #{pane_active}');
  await sleep(700);
  await evaluate('window.testPose = true');
  await eventually(activeWork, id => id !== original);
  const focused = activeWork();
  // Hold past the cooldown and allow time for more frames on slower runners.
  await sleep(2000);
  assert.equal(activeWork(), focused, 'FR-5: a held pose must change focus once');
  assert.equal(raw('list-panes', '-s', '-t', '$1', '-F', '#{window_id} #{pane_id} #{pane_active}'), otherLayout);
  await evaluate('window.testPose = false');
  await sleep(500);
  await evaluate('clearInterval(window.testPainter)');
  await sleep(250);
  assert.equal(await evaluate('document.querySelector("#result-meta").textContent'), before);
  window.show();
  await eventually(() => evaluate('document.querySelector("#result-meta").textContent'), text => text !== before);
  await click('#mappings-tab');
  await click('[data-gesture=Thumb_Up] [type=checkbox]');
  await click('#save-mappings');
  await eventually(state, value => !value.profile.gestures.Thumb_Up.enabled);
  const stored = JSON.parse(readFileSync(join(profile, 'gesture-mappings.v2.json'), 'utf8'));
  assert.deepEqual(stored.profiles[workKey].gestures.Thumb_Up, { enabled: false, actionId: 'next_pane' });
  assert.deepEqual(stored.profiles[otherKey].gestures.Thumb_Up, { enabled: true, actionId: customId });
  assert.equal(stored.profiles[otherKey].enabled, false);
  const inactive = await evaluate(
    '(async () => { const api = window.gestureCompanion; const state = await api.getState();' +
    'return api.dispatchGesture({ gesture: "Thumb_Up", revision: state.revision, ' +
    'targetToken: state.sessions.targetToken, captureGeneration: state.camera.captureGeneration }); })()',
  );
  assert.equal(inactive.code, 'disabled_gesture');
  await selectAction('Closed_Fist', 'close_pane');
  await click('#save-mappings');
  const closeState = await eventually(state, value => value.profile.gestures.Closed_Fist.actionId === 'close_pane');
  const beforeClose = raw('list-panes', '-t', '$0:').trim().split('\n').length;
  const closed = await evaluate('window.gestureCompanion.dispatchGesture(' + JSON.stringify({
    gesture: 'Closed_Fist', revision: closeState.revision, targetToken: closeState.sessions.targetToken,
    captureGeneration: closeState.camera.captureGeneration,
  }) + ')');
  assert.deepEqual(closed, { ok: true, command: 'Close Pane' });
  assert.equal(raw('list-panes', '-t', '$0:').trim().split('\n').length, beforeClose - 1);
  window.hide();
  await selectSession('other');
  await eventually(state, value => value.sessions.selectedKey === otherKey && !value.camera.enabled);
  await eventually(() => evaluate('window.testStream.getVideoTracks()[0].readyState'), value => value === 'ended');
  await selectSession('work');
  await eventually(state, value => value.sessions.selectedKey === workKey);
  assert.equal((await state()).camera.enabled, false, 'selecting an enabled tab must not start capture');
  await evaluate('clearInterval(window.testPainter)');
  await evaluate('window.gestureCompanion.setCameraEnabled(true)');
  const oldCamera = (await eventually(state, value => value.camera.phase === 'on')).camera;
  const reloaded = once(webContents, 'did-finish-load');
  webContents.reload();
  await reloaded;
  const afterReload = (await state()).camera;
  assert.equal(afterReload.enabled, false, 'reload must require an explicit restart of the camera');
  assert.ok(afterReload.captureGeneration > oldCamera.captureGeneration);
  const denied = await evaluate(
    'navigator.mediaDevices.getUserMedia({ video: true }).then(() => false, error => error.name === "NotAllowedError")',
  );
  assert.equal(denied, true);
  if (!withoutModel) {
    window.show();
    await evaluate('window.gestureCompanion.setCameraEnabled(true)');
    await eventually(state, value => value.camera.phase === 'on');
    assert.equal(await evaluate('document.querySelector("#gesture-video").srcObject.getVideoTracks().length'), 1);
    await evaluate('void (window.fakeDeviceTrack = document.querySelector("#gesture-video").srcObject.getVideoTracks()[0])');
    await evaluate('window.gestureCompanion.setCameraEnabled(false)');
    await eventually(() => evaluate('window.fakeDeviceTrack.readyState'), value => value === 'ended');
  }
  let confirmation;
  let response = 0;
  dialog.showMessageBox = async (_parent, options) => {
    confirmation = options;
    return { response };
  };
  window.show();
  const request = JSON.stringify({ targetToken: (await state()).sessions.targetToken });
  assert.deepEqual(await evaluate(`window.gestureCompanion.endSession(${request})`), { ok: true, cancelled: true });
  assert.match(confirmation.message, /work/);
  assert.equal(confirmation.defaultId, 0);
  assert.equal((await state()).sessions.list.length, 2);
  response = 1;
  await eventually(() => evaluate('!document.querySelector("#end-session").disabled'), Boolean);
  await click('#end-session');
  await eventually(state, value => value.sessions.status === 'lost');
  assert.equal((await state()).sessions.targetToken, null);
  const remaining = raw('list-panes', '-t', '$1:', '-F', '#{pane_pid}').trim();
  await click('#new-session');
  const enterSessionName = name => evaluate(`
    (() => {
      const input = document.querySelector('#new-session-name');
      input.value = ${JSON.stringify(name)};
      input.dispatchEvent(new Event('input'));
      input.form.requestSubmit();
    })()
  `);
  await enterSessionName('other');
  await eventually(() => evaluate('document.querySelector("#new-session-error").textContent'), message => message.includes('already exists'));
  assert.equal(await evaluate('document.querySelector("#new-session-dialog").open'), true);
  assert.equal(await evaluate('document.activeElement.id'), 'new-session-name');
  assert.equal((await state()).sessions.list.length, 1);
  await enterSessionName('Planning room');
  await eventually(() => evaluate('document.querySelector("#terminal-title").textContent'), name => name === 'Planning room');
  await eventually(() => raw('list-clients', '-F', '#{client_session}').split('\n').includes('Planning room'), Boolean);
  assert.equal(await evaluate('document.querySelector("#new-session-dialog").open'), false);
  assert.equal((await state()).sessions.list.length, 2);
  assert.deepEqual(unexpectedModelRequests, []);
  assert.deepEqual(errors, []);
  await selectSession('other');
  await eventually(() => raw('list-clients', '-t', '$1', '-F', '#{client_session}').trim(), name => name === 'other');
  const quit = new Promise(resolve => app.once('will-quit', event => { event.preventDefault(); resolve(); }));
  app.quit();
  await quit;
  assert.equal(raw('list-clients', '-t', '$1', '-F', '#{client_name}').trim(), '');
  assert.equal(raw('list-panes', '-t', '$1:', '-F', '#{pane_pid}').trim(), remaining);
  assert.match(raw('list-keys', '-T', 'prefix', 'c'), /new-window/);
  console.log(`Electron companion (${withoutModel ? 'synthetic recognizer' : 'shared model'}) passed shared terminal input/output and resize, session relaunch, diagnostics tabs, confirmed session ending, named session creation and duplicate recovery, late discovery, session isolation, custom functions, mapping persistence, background dispatch, camera release, and tmux survival on quit.`);
}

function attachTerminal() {
  const child = spawn('python3', ['-c', [
    'import os, pty, select, sys',
    'os.environ["TERM"] = "xterm-256color"',
    'pid, fd = pty.fork()',
    'if pid == 0: os.execvp(sys.argv[1], sys.argv[1:])',
    'try:',
    '  while True:',
    '    readable = select.select([fd, 0], [], [], 0.25)[0]',
    '    if fd in readable:',
    '      data = os.read(fd, 8192)',
    '      if not data: break',
    '      os.write(1, data)',
    '    if 0 in readable:',
    '      data = os.read(0, 8192)',
    '      if not data: break',
    '      os.write(fd, data)',
    'except OSError:',
    '  pass',
    'os.waitpid(pid, 0)',
  ].join('\n'), binary, '-S', socket, 'attach-session', '-t', '$0'], { stdio: ['pipe', 'pipe', 'ignore'] });
  child.on('error', error => console.error(error.message));
  return child;
}

async function relaunchCompanion(targetSocket, sessionId) {
  const child = spawn(process.execPath, ['--user-data-dir=' + profile, '.'], {
    cwd: join(__dirname, '..'),
    env: { ...process.env, TMUX_COMPANION_SOCKET_PATH: targetSocket, TMUX_COMPANION_SESSION_ID: sessionId },
    timeout: 5000,
    stdio: 'ignore',
  });
  const [code, signal] = await once(child, 'exit');
  assert.equal(signal, null, 'the existing Electron instance should accept the session request');
  assert.equal(code, 0);
}

run().then(() => finish(0), error => { console.error(error); finish(1); });

function finish(code) {
  clearTimeout(watchdog);
  try { raw('-N', 'kill-server'); } catch { /* The fixture may not have started a server. */ }
  try { runTmux(alternateSocket, '-N', 'kill-server'); } catch { /* The alternate fixture may not have started. */ }
  terminal?.kill();
  rmSync(profile, { recursive: true, force: true });
  app.exit(code);
}
