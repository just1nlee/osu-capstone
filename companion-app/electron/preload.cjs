const { contextBridge, ipcRenderer } = require('electron');

// The renderer gets a few fixed methods and nothing else.
contextBridge.exposeInMainWorld('launcher', {
  actions: () => ipcRenderer.invoke('launcher:actions'),
  run: id => ipcRenderer.invoke('launcher:run', id),
  hide: () => ipcRenderer.invoke('launcher:hide'),
  dragStart: grab => ipcRenderer.invoke('launcher:dragStart', grab),
  dragEnd: () => ipcRenderer.invoke('launcher:dragEnd'),
});
