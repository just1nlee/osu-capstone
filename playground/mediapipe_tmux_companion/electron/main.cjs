const { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, powerMonitor, protocol, session, systemPreferences, Tray } = require('electron');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { scheme, appUrl, createAssetHandler, allowsVideoCapture } = require('./protocol.cjs');
const { createTmuxClient, socketArgsFrom, resolveTmuxPath } = require('./tmux.cjs');
const { createSessionSelection } = require('./session-selection.cjs');
const { openSettings } = require('./settings.cjs');
const { createDispatcher, prepareMapping } = require('./dispatch.cjs');
const { createTerminal, validSize } = require('./terminal.cjs');

protocol.registerSchemesAsPrivileged([{
  scheme, privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true },
}]);
app.setName('MediaPipe tmux Companion');

const fail = (code, message) => ({ ok: false, code, message });
const failureResult = error => fail(error.code || 'unexpected', error.message || 'An unexpected error occurred.');
const validSessionId = id => typeof id === 'string' && /^\$\d+$/.test(id);
const validAttachmentId = id => typeof id === 'string' && /^[\da-f-]{36}$/.test(id);
const launchOptions = {
  TMUX_COMPANION_SOCKET_NAME: process.env.TMUX_COMPANION_SOCKET_NAME,
  TMUX_COMPANION_SOCKET_PATH: process.env.TMUX_COMPANION_SOCKET_PATH,
  TMUX_COMPANION_SESSION_ID: process.env.TMUX_COMPANION_SESSION_ID,
};
let pendingRelaunch, handleRelaunch;

async function start() {
  let selection = createSessionSelection();
  const settings = await openSettings(app.getPath('userData'));
  let connection = { options: launchOptions };
  let window, tray;
  let quitting = false;
  let sequence = 0;
  let terminalRequest = 0;
  let endingSession = false;
  let camera = { enabled: false, captureGeneration: 0, phase: 'off' };

  const liveWindow = () => window && !window.isDestroyed();
  const windowVisible = () => Boolean(liveWindow() && window.isVisible() && !window.isMinimized());
  const isContent = contents => contents && liveWindow() && !contents.isDestroyed()
    && contents === window.webContents && contents.getURL() === appUrl;
  function sendToRenderer(channel, payload) {
    const contents = liveWindow() && window.webContents;
    if (isContent(contents)) contents.send(channel, payload);
  }
  const snapshot = () => ({
    ...settings.read(selection.snapshot().selectedKey),
    sessions: selection.snapshot(), camera, sequence,
    windowVisible: windowVisible(),
  });
  const terminal = createTerminal(event => sendToRenderer('companion:terminalEvent', event));

  function openWindow() {
    if (window.isMinimized()) window.restore();
    window.show();
    window.focus();
  }

  function updateTray() {
    tray.setTitle(camera.enabled ? 'Gestures On' : 'Gestures');
    tray.setToolTip(camera.enabled ? 'MediaPipe camera enabled' : 'MediaPipe camera off');
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: 'Open Companion', click: openWindow },
      { label: camera.enabled ? 'Turn camera off' : 'Turn camera on', enabled: camera.enabled || sessionAllowsGestures(),
        click: () => setCamera(!camera.enabled) },
      { label: 'Refresh sessions', click: () => void refreshSessions() },
      { type: 'separator' },
      { label: 'Quit', click: () => app.quit() },
    ]));
  }

  function publish() {
    sequence++;
    const state = snapshot();
    terminal.reconcile(state.sessions.targetToken, state.windowVisible);
    sendToRenderer('companion:stateChanged', state);
    if (tray && !tray.isDestroyed()) updateTray();
    return state;
  }

  function sessionAllowsGestures() {
    return settings.read(selection.snapshot().selectedKey).profile?.enabled !== false;
  }

  function setCamera(enabled) {
    if (typeof enabled !== 'boolean') return fail('invalid_input', 'Choose a camera state.');
    if (enabled && !sessionAllowsGestures()) return fail('disabled_session', 'Gestures are disabled for this session.');
    if (enabled !== camera.enabled || (!enabled && camera.phase !== 'off')) {
      camera = { enabled, captureGeneration: camera.captureGeneration + 1, phase: enabled ? 'starting' : 'off' };
      publish();
    }
    return { ok: true, camera };
  }

  function reportCamera({ captureGeneration, phase } = {}) {
    if (captureGeneration !== camera.captureGeneration || !camera.enabled
        || !['starting', 'loading', 'on', 'error'].includes(phase)) {
      return fail('stale_camera', 'Camera status changed.');
    }
    if (phase !== camera.phase) {
      camera = { ...camera, enabled: phase !== 'error', phase };
      publish();
    }
    return { ok: true };
  }

  function getTmux(source = connection) {
    source.tmux ??= (async () => {
      const socketArgs = socketArgsFrom(source.options);
      return createTmuxClient({ binary: await resolveTmuxPath(), socketArgs });
    })();
    return source.tmux;
  }

  function refreshSessions(preferredId) {
    const source = connection;
    if (source.refreshPending) return source.refreshPending;
    source.refreshPending = (async () => {
      let result;
      try {
        result = await (await getTmux(source)).discover();
      } catch (error) {
        if (error.code === 'tmux_missing') source.tmux = undefined;
        result = { status: 'error', list: [], message: failureResult(error).message };
      }
      if (source !== connection) return { ok: true, ...snapshot() };
      const launchId = source.options.TMUX_COMPANION_SESSION_ID;
      const requested = preferredId ?? (!source.appliedLaunch && validSessionId(launchId) ? launchId : undefined);
      const before = selection.snapshot().targetToken;
      selection.applyDiscovery(result, requested);
      if (result.status !== 'error') source.appliedLaunch = true;
      if (!sessionAllowsGestures() || (requested && before !== selection.snapshot().targetToken)) setCamera(false);
      return { ok: true, ...publish() };
    })().finally(() => { source.refreshPending = undefined; });
    return source.refreshPending;
  }

  async function createSession(name) {
    const source = connection;
    const id = await (await getTmux(source)).createSession(name);
    await source.refreshPending;
    if (source !== connection) return { ok: true, ...snapshot() };
    return refreshSessions(id);
  }

  const dispatcher = createDispatcher({
    getState: snapshot, getSession: () => selection.target(),
    tmux: {
      readContext: async (...args) => (await getTmux()).readContext(...args),
      readDirectionalPane: async (...args) => (await getTmux()).readDirectionalPane(...args),
      runAction: async (...args) => (await getTmux()).runAction(...args),
    },
  });

  function selectedSession(targetToken) {
    const { selectedKey, targetToken: current } = selection.snapshot();
    return current && current === targetToken ? selectedKey : null;
  }

  async function openTerminal({ targetToken, id, cols, rows } = {}) {
    if (!validAttachmentId(id) || !validSize(cols, rows)) return fail('invalid_input', 'Invalid terminal dimensions or connection.');
    const current = () => !quitting && selectedSession(targetToken) && windowVisible();
    if (!current()) return fail('stale_target', 'Select a visible tmux session to attach the terminal.');
    const request = ++terminalRequest;
    const target = selection.target();
    const command = await (await getTmux()).terminalCommand(target);
    if (request !== terminalRequest || !current()) return fail('stale_target', 'The terminal selection changed.');
    terminal.start(command, { token: targetToken, id, cols, rows });
    return { ok: true };
  }

  async function endSession({ targetToken } = {}) {
    const target = selectedSession(targetToken) && selection.target();
    if (!target) return fail('stale_target', 'Select the tmux session you want to end.');
    if (endingSession) return fail('busy', 'A session confirmation is already open.');
    endingSession = true;
    try {
      const { response } = await dialog.showMessageBox(window, {
        type: 'warning',
        message: `End tmux session “${target.name}”?`,
        detail: 'This detaches both terminals and ends programs in panes that belong only to this session.',
        buttons: ['Cancel', 'End session'],
        defaultId: 0,
        cancelId: 0,
      });
      if (response !== 1) return { ok: true, cancelled: true };
      const source = connection;
      const tmux = await getTmux(source);
      if (!selectedSession(targetToken)) return fail('stale_target', 'The selected session changed.');
      await tmux.endSession(target);
      // An in-progress discovery may have listed the session before it ended.
      await source.refreshPending;
      return await refreshSessions();
    } catch (error) {
      await refreshSessions();
      throw error;
    } finally {
      endingSession = false;
    }
  }

  async function saveAndPublish(update) {
    const result = await update;
    if (!result.ok) return result;
    if (!sessionAllowsGestures()) setCamera(false);
    return { ok: true, ...publish() };
  }

  const handlers = {
    getState: () => ({ ok: true, ...snapshot() }),
    refreshSessions: () => refreshSessions(),
    createSession,
    openTerminal,
    endSession,
    terminalInput(request) {
      if (!validAttachmentId(request?.id) || typeof request.data !== 'string') {
        return fail('invalid_input', 'Invalid terminal input.');
      }
      terminal.input(request);
      return { ok: true };
    },
    resizeTerminal(request) {
      if (!validAttachmentId(request?.id) || !validSize(request.cols, request.rows)) return fail('invalid_input', 'Invalid terminal dimensions.');
      terminal.resize(request);
      return { ok: true };
    },
    selectSession(key) {
      if (typeof key !== 'string' || !selection.select(key)) {
        return fail('stale_target', 'Refresh the session list and select an available session.');
      }
      if (!sessionAllowsGestures()) setCamera(false);
      return { ok: true, ...publish() };
    },
    saveMappings({ targetToken, revision, gestures } = {}) {
      const key = selectedSession(targetToken);
      if (!key) return fail('stale_target', 'The selected session changed. Select its tab and try again.');
      return saveAndPublish(settings.saveGestures(key, revision, gestures));
    },
    setSessionEnabled({ targetToken, enabled } = {}) {
      const key = selectedSession(targetToken);
      if (!key) return fail('stale_target', 'The selected session changed. Select its tab and try again.');
      if (typeof enabled !== 'boolean') return fail('invalid_input', 'Choose a gesture setting.');
      if (!enabled) setCamera(false);
      return saveAndPublish(settings.setEnabled(key, enabled));
    },
    saveFunction(value) {
      return saveAndPublish(settings.saveFunction(value));
    },
    deleteFunction(id) {
      return saveAndPublish(settings.deleteFunction(id));
    },
    async checkMapping({ actionId, targetToken } = {}) {
      const key = selectedSession(targetToken);
      const target = key && selection.target();
      if (!target) return fail('stale_target', 'Select a tmux session before checking this function.');
      const definition = settings.read(key).functions.find(item => item.id === actionId);
      const result = await prepareMapping({ tmux: await getTmux(), session: target, definition });
      if (!selectedSession(targetToken)) return fail('stale_target', 'The selected session changed.');
      return result.ok ? { ok: true, target: result.target, argv: result.argv } : result;
    },
    async dispatchGesture(request) {
      const result = await dispatcher.dispatch(request);
      if (result.code === 'stale_target') void refreshSessions();
      return result;
    },
    setCameraEnabled: setCamera,
    reportCameraStatus: reportCamera,
  };
  for (const [name, handle] of Object.entries(handlers)) {
    ipcMain.handle('companion:' + name, async (event, ...args) => {
      if (!isContent(event.sender) || event.senderFrame !== event.sender.mainFrame || event.senderFrame?.url !== appUrl) {
        return fail('untrusted_sender', 'This request did not come from the companion.');
      }
      try { return await handle(...args); } catch (error) { return failureResult(error); }
    });
  }

  protocol.handle(scheme, createAssetHandler());
  function allowCamera(contents, permission, details, types) {
    if (!camera.enabled || !isContent(contents) || !allowsVideoCapture(permission, details, types)) return false;
    const status = process.platform === 'darwin' ? systemPreferences.getMediaAccessStatus('camera') : null;
    return status !== 'denied' && status !== 'restricted';
  }
  session.defaultSession.setPermissionCheckHandler((contents, permission, _origin, details) =>
    allowCamera(contents, permission, details, [details.mediaType]));
  session.defaultSession.setPermissionRequestHandler((contents, permission, callback, details) =>
    callback(allowCamera(contents, permission, details, details.mediaTypes)));

  window = new BrowserWindow({
    title: 'MediaPipe tmux Companion',
    width: 1220, height: 800, minWidth: 460, minHeight: 440, show: false,
    backgroundColor: '#e7edf4',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      nodeIntegration: false, contextIsolation: true, sandbox: true, backgroundThrottling: false,
    },
  });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', event => event.preventDefault());
  window.webContents.on('did-start-navigation', ({ isMainFrame, isSameDocument }) => {
    if (isMainFrame && !isSameDocument) {
      terminalRequest++;
      terminal.stop();
      setCamera(false);
    }
  });
  window.webContents.on('will-attach-webview', event => event.preventDefault());
  window.webContents.on('render-process-gone', () => {
    terminalRequest++;
    terminal.stop();
    setCamera(false);
    if (!quitting) void window.loadURL(appUrl);
  });
  window.on('close', event => {
    if (quitting) return;
    event.preventDefault();
    window.hide();
  });
  window.on('closed', terminal.stop);
  for (const event of ['hide', 'show', 'minimize', 'restore']) window.on(event, publish);
  window.once('ready-to-show', () => window.show());
  tray = new Tray(nativeImage.createEmpty());
  updateTray();

  handleRelaunch = options => {
    const requested = options?.TMUX_COMPANION_SESSION_ID;
    if (validSessionId(requested)) {
      const name = options.TMUX_COMPANION_SOCKET_NAME;
      const path = options.TMUX_COMPANION_SOCKET_PATH;
      if ((name === undefined || typeof name === 'string') && (path === undefined || typeof path === 'string')) {
        const sameTarget = name === connection.options.TMUX_COMPANION_SOCKET_NAME
          && path === connection.options.TMUX_COMPANION_SOCKET_PATH && requested === selection.target()?.sessionId;
        connection = { options };
        if (!sameTarget) {
          selection = createSessionSelection();
          setCamera(false);
          publish();
        }
        void refreshSessions();
      }
    }
    openWindow();
  };
  app.on('activate', openWindow);
  app.on('window-all-closed', () => {});
  const timer = setInterval(() => {
    if (selection.target()) void refreshSessions();
  }, 3000);
  for (const event of ['lock-screen', 'suspend', 'user-did-resign-active']) {
    powerMonitor.on(event, () => setCamera(false));
  }
  app.on('before-quit', event => {
    if (quitting) return;
    quitting = true;
    clearInterval(timer);
    const draining = terminal.drain();
    setCamera(false);
    if (draining) {
      event.preventDefault();
      void Promise.race([draining, delay(1000, undefined, { ref: false })]).then(() => app.quit());
    }
  });

  await window.loadURL(appUrl);
  if (pendingRelaunch) handleRelaunch(pendingRelaunch);
  void refreshSessions();
}

if (app.requestSingleInstanceLock(launchOptions)) {
  app.on('second-instance', (_event, _argv, _cwd, options) => {
    if (handleRelaunch) handleRelaunch(options);
    else pendingRelaunch = options;
  });
  app.whenReady().then(start).catch(error => {
    console.error(error);
    app.exit(1);
  });
} else {
  app.quit();
}
