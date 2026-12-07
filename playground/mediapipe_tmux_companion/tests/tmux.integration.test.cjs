const test = require('node:test');
const assert = require('node:assert/strict');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { access, appendFile, copyFile, cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { dirname, join, resolve } = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { createTmuxClient, resolveTmuxPath } = require('../electron/tmux.cjs');
const exec = promisify(execFile);

async function fixture(t) {
  const binary = process.env.TMUX_TEST_BINARY || await resolveTmuxPath();
  const folder = await mkdtemp(join(tmpdir(), 'companion-tmux-'));
  const socket = join(folder, 's');
  const tmux = createTmuxClient({ binary, socketArgs: ['-S', socket] });
  const raw = (...args) => exec(binary, ['-S', socket, ...args], { timeout: 4000 });
  t.after(async () => {
    await raw('-N', 'kill-server').catch(() => {});
    await rm(folder, { recursive: true, force: true });
  });
  return { tmux, raw, socket };
}

test('discovery never starts a server and discovers existing sessions after refresh', async t => {
  const { tmux, raw, socket } = await fixture(t);
  assert.deepEqual(await tmux.discover(), { status: 'empty', list: [] });
  await assert.rejects(access(socket), { code: 'ENOENT' });
  await raw('-f', '/dev/null', 'new-session', '-ds', 'work space');
  await raw('new-session', '-ds', 'side');
  const { list } = await tmux.discover();
  assert.deepEqual(list.map(row => row.name).sort(), ['side', 'work space']);
  assert.ok(list.every(row => row.attachedClients === 0));
  const work = list.find(row => row.name === 'work space');
  await raw('rename-session', '-t', work.sessionId, 'renamed');
  assert.equal((await tmux.discover()).list.find(row => row.name === 'renamed').key, work.key);
  const context = await tmux.readContext(work);
  assert.match(context.activeWindowId, /^@\d+$/);
  assert.match(context.activePaneId, /^%\d+$/);
  assert.equal(context.windows.find(row => row.active).linkedSessions, 1);
});

test('creates a named session on an empty socket and rejects duplicates without replacing it', async t => {
  const { tmux, raw, socket } = await fixture(t);
  await assert.rejects(tmux.createSession('   '), { code: 'invalid_session_name' });
  await assert.rejects(tmux.createSession('invalid:name'), { code: 'invalid_session_name' });
  await assert.rejects(access(socket), { code: 'ENOENT' });
  const id = await tmux.createSession('work space');
  const pane = async () => (await raw('list-panes', '-t', id + ':', '-F', '#{pane_pid}')).stdout;
  const originalPane = await pane();
  await assert.rejects(tmux.createSession('work space'), { code: 'duplicate_session' });
  assert.equal(await pane(), originalPane);
  const results = await Promise.allSettled([tmux.createSession('side'), tmux.createSession('side')]);
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal(results.find(result => result.status === 'rejected').reason.code, 'duplicate_session');
  const literal = 'literal #{pid};';
  await tmux.createSession(literal);
  await assert.rejects(tmux.createSession(literal), { code: 'duplicate_session' });
  const { list } = await tmux.discover();
  assert.deepEqual(list.map(row => row.name).sort(), [literal, 'side', 'work space']);
  assert.equal(list.find(row => row.name === 'work space').sessionId, id);
});

const { builtInFunctions, validateCustomFunction } = require('../shared/functions.js');
const { createDispatcher, prepareMapping } = require('../electron/dispatch.cjs');

const find = id => builtInFunctions.find(item => item.id === id);
const active = async (raw, session) => (await raw('display-message', '-p', '-t', session + ':', '#{pane_id}')).stdout.trim();

function route(tmux, session, actionId) {
  const state = {
    sessions: { targetToken: 'target' },
    revision: 1,
    profile: { enabled: true, gestures: { Thumb_Up: { enabled: true, actionId } } },
    camera: { enabled: true, phase: 'on', captureGeneration: 1 },
    functions: [...builtInFunctions],
  };
  const dispatcher = createDispatcher({ getState: () => state, getSession: () => session, tmux });
  const request = { gesture: 'Thumb_Up', targetToken: 'target', revision: 1, captureGeneration: 1 };
  return {
    state, dispatch: () => dispatcher.dispatch(request),
    setAction: id => { state.profile.gestures.Thumb_Up.actionId = id; },
  };
}

test('FR-5/6/7: fixed actions wrap focus, create splits, change layouts and preserve pane processes', async t => {
  const { tmux, raw } = await fixture(t);
  await raw('-f', '/dev/null', 'new-session', '-ds', 'work');
  await raw('new-session', '-ds', 'side');
  const sessions = (await tmux.discover()).list;
  const work = sessions.find(session => session.name === 'work');
  const side = sessions.find(session => session.name === 'side');
  await raw('split-window', '-h', '-t', side.sessionId + ':');
  const sideBefore = await active(raw, side.sessionId);
  const pane = await active(raw, work.sessionId);
  const { dispatch, setAction } = route(tmux, work, 'split_right');
  const act = async action => {
    setAction(action);
    const result = await dispatch();
    assert.equal(result.ok, true, result.message);
  };
  await act('split_right');
  const right = await active(raw, work.sessionId);
  assert.notEqual(right, pane);
  setAction('focus_right');
  assert.equal((await dispatch()).ok, false, 'directional focus must not wrap at the edge');
  assert.equal(await active(raw, work.sessionId), right);
  await act('next_pane');
  assert.equal(await active(raw, work.sessionId), pane);
  await act('focus_right');
  assert.equal(await active(raw, work.sessionId), right);
  await act('focus_left');
  assert.equal(await active(raw, work.sessionId), pane);
  await act('split_below');
  const bottom = await active(raw, work.sessionId);
  assert.notEqual(bottom, pane);
  const summary = async format => (await raw('list-panes', '-t', work.sessionId + ':', '-F', format)).stdout.trim();
  const pids = async () => (await summary('#{pane_id} #{pane_pid}')).split('\n').sort();
  const processes = await pids();
  const layout = await summary('#{window_layout}');
  await act('cycle_layout');
  assert.notEqual(await summary('#{window_layout}'), layout);
  assert.deepEqual(await pids(), processes);
  await act('toggle_pane_zoom');
  assert.match(await summary('#{window_zoomed_flag}'), /^1/);
  setAction('focus_left');
  assert.equal((await dispatch()).code, 'zoomed_window');
  await act('toggle_pane_zoom');
  assert.match(await summary('#{window_zoomed_flag}'), /^0/);
  assert.equal(await active(raw, side.sessionId), sideBefore);
});

test('FR-7: break and move pin a live pane and keep its shell running', async t => {
  const { tmux, raw } = await fixture(t);
  await raw('-f', '/dev/null', 'new-session', '-ds', 'work');
  const [work] = (await tmux.discover()).list;
  const current = work.sessionId + ':';
  await raw('split-window', '-h', '-t', current);
  await raw('split-window', '-v', '-t', current);
  const { dispatch, setAction } = route(tmux, work, 'new_window');
  assert.equal((await dispatch()).ok, true);
  setAction('previous_window');
  assert.equal((await dispatch()).ok, true);
  const original = (await tmux.readContext(work)).activeWindowId;
  const inspect = async () => (await raw('list-panes', '-s', '-t', current, '-F', '#{pane_id} #{pane_pid}')).stdout.trim().split('\n').sort();
  const before = await inspect();
  const plan = await prepareMapping({ tmux, session: work, definition: find('move_pane_next_window') });
  assert.equal(plan.ok, true, plan.message);
  assert.deepEqual(await inspect(), before);
  setAction('move_pane_next_window');
  const move = await dispatch();
  assert.equal(move.ok, true, move.message);
  assert.deepEqual(await inspect(), before);

  await raw('select-window', '-t', current + original);
  setAction('break_pane');
  const broken = await dispatch();
  assert.equal(broken.ok, true, broken.message);
  assert.deepEqual(await inspect(), before);
  assert.equal((await tmux.readContext(work)).windows.length, 3);
});

test('FR-8: close rechecks focus, sharing and last targets in tmux', async t => {
  const { tmux, raw } = await fixture(t);
  await raw('-f', '/dev/null', 'new-session', '-ds', 'work');
  const [work] = (await tmux.discover()).list;
  let intervene;
  const { dispatch, setAction } = route({
    ...tmux,
    async runAction(argv) {
      if (intervene) await intervene();
      return tmux.runAction(argv);
    },
  }, work, 'close_pane');
  const current = work.sessionId + ':';
  assert.equal((await dispatch()).code, 'last_pane');
  await raw('split-window', '-h', '-t', current);
  intervene = () => raw('select-pane', '-t', current + '.+');
  assert.equal((await dispatch()).code, 'stale_target');
  const panes = async () => (await raw('list-panes', '-t', current)).stdout.trim().split('\n').length;
  assert.equal(await panes(), 2);
  intervene = undefined;
  assert.equal((await dispatch()).ok, true);
  assert.equal(await panes(), 1);
  setAction('close_window');
  assert.equal((await dispatch()).code, 'last_window');
  await raw('new-window', '-t', current);
  await raw('new-session', '-ds', 'side');
  intervene = () => raw('link-window', '-s', current, '-t', 'side:');
  assert.equal((await dispatch()).code, 'stale_target');
  assert.equal((await tmux.readContext(work)).windows.length, 2);
  assert.equal((await dispatch()).code, 'linked_window');
});

test('FR-9/15: a custom tmux function is a scoped command with literal arguments', async t => {
  const { tmux, raw } = await fixture(t);
  await raw('-f', '/dev/null', 'new-session', '-ds', 'work');
  await raw('new-session', '-ds', 'side');
  const [work] = (await tmux.discover()).list.filter(session => session.name === 'work');
  const custom = validateCustomFunction({ id: 'custom-title', label: 'Name',
    command: "tmux rename-window \"café's work;\"" });
  assert.equal(custom.ok, true, custom.message);
  const { state, dispatch } = route(tmux, work, custom.definition.id);
  state.functions.push(custom.definition);
  const rename = await dispatch();
  assert.equal(rename.ok, true, rename.message);
  assert.equal((await raw('display-message', '-p', '-t', work.sessionId + ':', '#{window_name}')).stdout.trim(), "café's work;");
  assert.notEqual((await raw('display-message', '-p', '-t', 'side:', '#{window_name}')).stdout.trim(), "café's work;");

  assert.equal(validateCustomFunction({ id: 'custom-cross', label: 'Cross',
    command: 'select-pane -t side:.0' }).ok, false);
  await raw('new-session', '-d', '-s', 'grouped', '-t', 'work');
  const result = await prepareMapping({ tmux, session: work, definition: find('new_window') });
  assert.equal(result.ok, false);
});

test('FR-5: a custom Last Window function selects the prior window resolved at dispatch', async t => {
  const { tmux, raw } = await fixture(t);
  await raw('-f', '/dev/null', 'new-session', '-ds', 'work');
  const [work] = (await tmux.discover()).list;
  const first = (await tmux.readContext(work)).activeWindowId;
  const create = async () => (await raw('new-window', '-d', '-P', '-F', '#{window_id}', '-t', work.sessionId + ':')).stdout.trim();
  const second = await create();
  const third = await create();
  const select = id => raw('select-window', '-t', work.sessionId + ':' + id);
  await select(third);
  await select(first);
  const { definition } = validateCustomFunction({ id: 'custom-last', label: 'Last', command: 'last-window' });
  const { state, dispatch } = route({
    ...tmux,
    async runAction(argv) {
      await select(second);
      await select(first);
      return tmux.runAction(argv);
    },
  }, work, definition.id);
  state.functions.push(definition);
  assert.equal((await dispatch()).ok, true);
  assert.equal((await tmux.readContext(work)).activeWindowId, third);
});

test('FR-9: a pane moved to another session between lookup and execution cannot receive the gesture', async t => {
  const { tmux, raw } = await fixture(t);
  await raw('-f', '/dev/null', 'new-session', '-ds', 'work');
  await raw('new-session', '-ds', 'side');
  await raw('split-window', '-dh', '-t', 'work:');
  const work = (await tmux.discover()).list.find(item => item.name === 'work');
  const context = await tmux.readContext(work);
  const destination = context.windows[0].panes.find(pane => !pane.active);
  const before = await active(raw, 'side');
  const { dispatch } = route({
    ...tmux,
    async runAction(argv) {
      await raw('join-pane', '-dhs', destination.id, '-t', 'side:');
      return tmux.runAction(argv);
    },
  }, work, 'next_pane');
  assert.equal((await dispatch()).code, 'stale_target');
  assert.equal(await active(raw, 'side'), before);
});

test('FR-5: a custom directional function resolves and pins an exact neighbor', async t => {
  const { tmux, raw } = await fixture(t);
  await raw('-f', '/dev/null', 'new-session', '-ds', 'work');
  const [work] = (await tmux.discover()).list;
  const current = work.sessionId + ':';
  const left = await active(raw, work.sessionId);
  await raw('split-window', '-h', '-t', current);
  const { definition } = validateCustomFunction({ id: 'custom-left', label: 'Go left', command: 'select-pane -L' });
  const plan = await prepareMapping({ tmux, session: work, definition });
  assert.equal(plan.ok, true, plan.message);
  assert.match(plan.argv.at(-1), new RegExp('\\.' + left + '$'));
  const { state, dispatch } = route(tmux, work, definition.id);
  state.functions.push(definition);
  assert.equal((await dispatch()).ok, true);
  assert.equal(await active(raw, work.sessionId), left);
});

test('ending a session checks its identity and leaves other sessions intact', async t => {
  const { tmux, raw } = await fixture(t);
  await raw('-f', '/dev/null', 'new-session', '-ds', 'work');
  await raw('new-session', '-ds', 'keep');
  const target = (await tmux.discover()).list.find(item => item.name === 'work');
  await assert.rejects(tmux.endSession({ ...target, created: String(Number(target.created) + 1) }),
    { code: 'stale_target' });
  assert.equal((await tmux.discover()).list.length, 2);
  await tmux.endSession(target);
  const { list } = await tmux.discover();
  assert.deepEqual(list.map(item => item.name), ['keep']);
  await tmux.endSession(list[0]);
  assert.equal((await tmux.discover()).status, 'empty');
});

test('launcher checks prerequisites, reuses installed dependencies, and attaches to the exact session', async t => {
  const candidate = process.env.TMUX_TEST_BINARY || await resolveTmuxPath();
  const binary = candidate === 'tmux' ? (await exec('which', ['tmux'])).stdout.trim() : resolve(candidate);
  const folder = await mkdtemp('/tmp/companion-launch-');
  const appFolder = join(folder, 'app');
  const launcher = join(appFolder, 'start-companion.sh');
  const env = {
    ...process.env,
    PATH: folder + ':' + process.env.PATH,
    TMPDIR: folder,
    TMUX_TMPDIR: folder,
    TMUX_COMPANION_SOCKET_PATH: '/unused/override',
    COMPANION_LAUNCH_TEST_TMUX: binary,
  };
  delete env.TMUX;
  delete env.TMUX_PANE;
  const raw = (...args) => exec(binary, ['-L', 'gesture-demo', ...args], { env, timeout: 4000 });
  t.after(async () => {
    await raw('-N', 'kill-server').catch(() => {});
    await rm(folder, { recursive: true, force: true });
  });

  await mkdir(appFolder);
  await Promise.all(['start-companion.sh', 'package.json', 'package-lock.json'].map(file =>
    copyFile(resolve(__dirname, '..', file), join(appFolder, file))));
  await cp(resolve(__dirname, '../scripts'), join(appFolder, 'scripts'), { recursive: true });
  await writeFile(join(folder, 'uname'), [
    '#!/bin/sh',
    'echo "${COMPANION_TEST_OS-Darwin}"',
    '',
  ].join('\n'), { mode: 0o700 });
  const isolatedTools = { cwd: folder, env: { ...env, PATH: folder }, timeout: 4000 };
  await symlink('/usr/bin/dirname', join(folder, 'dirname'));
  await assert.rejects(exec(launcher, [], isolatedTools), { code: 1, stderr: /tmux is missing/ });

  // Record the interactive attach, which requires a TTY, and run setup against real tmux.
  await writeFile(join(folder, 'tmux'), [
    '#!/bin/sh',
    'if [ "$3" = attach-session ]; then',
    '  printf "%s\\n" "$@" > "$TMPDIR/attach-args"',
    '  exit 0',
    'fi',
    'exec "$COMPANION_LAUNCH_TEST_TMUX" -f /dev/null "$@"',
    '',
  ].join('\n'), { mode: 0o700 });
  await assert.rejects(exec(launcher, [], isolatedTools), { code: 1, stderr: /Node\.js is missing/ });
  await symlink(process.execPath, join(folder, 'node'));
  await assert.rejects(exec(launcher, [], isolatedTools), { code: 1, stderr: /npm is missing/ });

  await writeFile(join(folder, 'npm'), [
    '#!/bin/sh',
    'set -e',
    'if [ "$1" = ci ]; then',
    '  echo "$*" >> "$TMPDIR/npm-installs"',
    '  if [ "${COMPANION_TEST_FAIL_INSTALL-}" = 1 ]; then exit 42; fi',
    "  node <<'NODE'",
    "const { mkdirSync, writeFileSync } = require('node:fs');",
    "const { dependencies, devDependencies } = require('./package.json');",
    'for (const name of Object.keys({ ...dependencies, ...devDependencies })) {',
    '  mkdirSync("node_modules/" + name, { recursive: true });',
    '  writeFileSync("node_modules/" + name + "/package.json", "{}");',
    '}',
    "mkdirSync('node_modules/.bin', { recursive: true });",
    "writeFileSync('node_modules/.bin/electron', '', { mode: 0o700 });",
    'NODE',
    '  sh -c "$(node -p \'require(\"./package.json\").scripts.postinstall\')"',
    '  exit 0',
    'fi',
    'echo "startup log"',
    'printf "%s|%s|%s|%s|%s\\n" "$PWD" "$1" "$TMUX_COMPANION_SOCKET_NAME" "${TMUX_COMPANION_SOCKET_PATH-unset}" "$TMUX_COMPANION_SESSION_ID" >> "$TMPDIR/npm-launches"',
    '',
  ].join('\n'), { mode: 0o700 });

  await assert.rejects(exec(launcher, [], {
    cwd: folder, env: { ...env, COMPANION_TEST_OS: 'Linux' }, timeout: 4000,
  }), { code: 1, stderr: /requires macOS/ });
  await assert.rejects(access(join(folder, 'npm-installs')), { code: 'ENOENT' });
  await assert.rejects(exec(launcher, [], {
    cwd: folder, env: { ...env, COMPANION_TEST_FAIL_INSTALL: '1' }, timeout: 4000,
  }), { code: 42 });
  await assert.rejects(access(join(folder, 'attach-args')), { code: 'ENOENT' });
  await assert.rejects(access(join(folder, 'npm-launches')), { code: 'ENOENT' });

  const panes = new Map();
  const expectedLaunches = [];
  const ids = { work: '$0', 'demo session': '$1', 'literal #{pid};': '$2' };
  const launchesToCheck = [
    { args: [], installs: 2 },
    { args: ['demo session'], installs: 2 },
    { args: ['demo session'], changeLockfile: true, installs: 3 },
    { args: ['literal #{pid};'], installs: 3 },
    { args: ['literal #{pid};'], removeDependency: true, installs: 4 },
    { args: [], installs: 4 },
  ];
  for (const { args, installs, changeLockfile, removeDependency } of launchesToCheck) {
    if (changeLockfile) await appendFile(join(appFolder, 'package-lock.json'), '\n');
    if (removeDependency) await rm(join(appFolder, 'node_modules/node-pty/package.json'));
    const [name = 'work'] = args;
    const id = ids[name];
    expectedLaunches.push(dirname(launcher) + '|start|gesture-demo|unset|' + id);
    await exec(launcher, args, { cwd: folder, env, timeout: 4000 });
    const installLog = await readFile(join(folder, 'npm-installs'), 'utf8');
    assert.deepEqual(installLog.trim().split('\n'), Array(installs).fill('ci --include=dev'));
    const launchesPath = join(folder, 'npm-launches');
    let launches = [];
    for (let attempt = 0; attempt < 80; attempt++) {
      const log = await readFile(launchesPath, 'utf8').catch(error => {
        if (error.code === 'ENOENT') return '';
        throw error;
      });
      launches = log.trim().split('\n').filter(Boolean);
      if (launches.length === expectedLaunches.length) break;
      await delay(25);
    }
    assert.deepEqual(launches, expectedLaunches);
    assert.equal(await readFile(join(folder, 'attach-args'), 'utf8'), '-L\ngesture-demo\nattach-session\n-t\n' + id + '\n');
    const current = (await raw('list-panes', '-t', id + ':', '-F', '#{pane_pid}')).stdout.trim();
    assert.match(current, /^\d+$/);
    if (panes.has(id)) assert.equal(current, panes.get(id));
    panes.set(id, current);
  }
  const sessions = await raw('list-sessions', '-F', '#{session_id} #{session_name}');
  assert.deepEqual(sessions.stdout.trim().split('\n').sort(), ['$0 work', '$1 demo session', '$2 literal #{pid};']);
  await assert.rejects(exec(launcher, ['one', 'two'], { cwd: folder, env, timeout: 4000 }), { code: 2 });
  assert.equal(await readFile(join(folder, 'tmux-companion.log'), 'utf8'), 'startup log\n');
});
