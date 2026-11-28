const { app, BrowserWindow, ipcMain, Menu, nativeImage, powerMonitor, protocol, session, systemPreferences, Tray } = require('electron');
const path = require('node:path');
const { scheme, appUrl, createAssetHandler, allowsVideoCapture } = require('./protocol.cjs');
const { createTmuxClient, socketArgsFrom, resolveTmuxPath } = require('./tmux.cjs');
const { createSessionSelection } = require('./session-selection.cjs');
const { openSettings } = require('./settings.cjs');
const { createDispatcher, prepareMapping } = require('./dispatch.cjs');

protocol.registerSchemesAsPrivileged([{
  scheme, privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true },
}]);
app.setName('MediaPipe tmux Companion');

const fail = (code, message) => ({ ok: false, code, message });
const failureResult = error => fail(error.code || 'unexpected', error.message || 'An unexpected error occurred.');

async function start() {
  const selection = createSessionSelection();
  const settings = await openSettings(app.getPath('userData'));
  let tmux;
  let refreshPending;
  let window, tray;
  let quitting = false;
  let sequence = 0;
  let camera = { enabled: false, captureGeneration: 0, phase: 'off' };

  const isContent = contents => contents && window && contents === window.webContents
    && !contents.isDestroyed() && contents.getURL() === appUrl;
  const snapshot = () => ({
    ...settings.read(selection.snapshot().selectedKey),
    sessions: selection.snapshot(), camera, sequence,
    windowVisible: Boolean(window?.isVisible() && !window.isMinimized()),
  });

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
    if (isContent(window?.webContents)) window.webContents.send('companion:stateChanged', state);
    if (tray) updateTray();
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

  async function getTmux() {
    if (!tmux) {
      const socketArgs = socketArgsFrom(process.env);
      const binary = await resolveTmuxPath();
      tmux = createTmuxClient({ binary, socketArgs });
    }
    return tmux;
  }

  function refreshSessions() {
    if (refreshPending) return refreshPending;
    refreshPending = (async () => {
      let result;
      try {
        result = await (await getTmux()).discover();
      } catch (error) {
        if (error.code === 'tmux_missing') tmux = undefined;
        result = { status: 'error', list: [], message: failureResult(error).message };
      }
      selection.applyDiscovery(result);
      if (!sessionAllowsGestures()) setCamera(false);
      return { ok: true, ...publish() };
    })().finally(() => { refreshPending = undefined; });
    return refreshPending;
  }

  const dispatcher = createDispatcher({
    getState: snapshot, getSession: selection.target,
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

  async function saveAndPublish(update) {
    const result = await update;
    if (!result.ok) return result;
    if (!sessionAllowsGestures()) setCamera(false);
    return { ok: true, ...publish() };
  }

  const handlers = {
    getState: () => ({ ok: true, ...snapshot() }),
    refreshSessions,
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
    width: 1080, height: 800, minWidth: 460, minHeight: 440, show: false,
    backgroundColor: '#e7edf4',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      nodeIntegration: false, contextIsolation: true, sandbox: true, backgroundThrottling: false,
    },
  });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', event => event.preventDefault());
  window.webContents.on('did-start-navigation', ({ isMainFrame, isSameDocument }) => {
    if (isMainFrame && !isSameDocument) setCamera(false);
  });
  window.webContents.on('will-attach-webview', event => event.preventDefault());
  window.webContents.on('render-process-gone', () => {
    setCamera(false);
    if (!quitting) void window.loadURL(appUrl);
  });
  window.on('close', event => {
    if (quitting) return;
    event.preventDefault();
    window.hide();
  });
  for (const event of ['hide', 'show', 'minimize', 'restore']) window.on(event, publish);
  window.once('ready-to-show', () => window.show());
  tray = new Tray(nativeImage.createEmpty());
  updateTray();

  app.on('second-instance', openWindow);
  app.on('activate', openWindow);
  app.on('window-all-closed', () => {});
  const timer = setInterval(() => {
    if (selection.target()) void refreshSessions();
  }, 3000);
  for (const event of ['lock-screen', 'suspend', 'user-did-resign-active']) {
    powerMonitor.on(event, () => setCamera(false));
  }
  app.on('before-quit', () => {
    quitting = true;
    clearInterval(timer);
    setCamera(false);
  });

  await window.loadURL(appUrl);
  void refreshSessions();
}

if (app.requestSingleInstanceLock()) {
  app.whenReady().then(start).catch(error => {
    console.error(error);
    app.exit(1);
  });
} else {
  app.quit();
}
