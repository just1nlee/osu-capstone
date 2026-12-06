const { contextBridge, ipcRenderer } = require('electron');

const actions = [
  'getState', 'refreshSessions', 'createSession', 'selectSession', 'saveMappings', 'checkMapping',
  'setSessionEnabled', 'saveFunction', 'deleteFunction',
  'setCameraEnabled', 'reportCameraStatus', 'dispatchGesture',
  'openTerminal', 'terminalInput', 'resizeTerminal', 'endSession',
];
const api = Object.fromEntries(actions.map(name => [
  name, (...args) => ipcRenderer.invoke('companion:' + name, ...args),
]));
function subscribe(channel, listener) {
  if (typeof listener !== 'function') throw new TypeError('Expected a listener function');
  const receive = (_event, payload) => listener(payload);
  ipcRenderer.on(channel, receive);
  return () => ipcRenderer.removeListener(channel, receive);
}
api.onStateChanged = listener => subscribe('companion:stateChanged', listener);
api.onTerminalEvent = listener => subscribe('companion:terminalEvent', listener);

contextBridge.exposeInMainWorld('gestureCompanion', api);
