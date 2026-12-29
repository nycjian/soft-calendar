const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktopApi', {
  isElectron: true,
  loadData: () => ipcRenderer.invoke('data:load'),
  saveData: (payload) => ipcRenderer.invoke('data:save', payload),
  resizeWindow: (width, height) => ipcRenderer.invoke('window:resize', { width, height }),
  startWindowDrag: () => ipcRenderer.send('window:dragStart'),
  moveWindowDrag: (dx, dy) => ipcRenderer.send('window:dragMove', { dx, dy }),
  endWindowDrag: () => ipcRenderer.send('window:dragEnd'),
  setAlwaysOnTop: (enabled) => ipcRenderer.invoke('window:setAlwaysOnTop', enabled),
  setAutoLaunch: (enabled) => ipcRenderer.invoke('window:setAutoLaunch', enabled),
  hideWindow: () => ipcRenderer.invoke('window:hide'),
  quitApp: () => ipcRenderer.invoke('window:quit'),
  testNotification: (title, body) => ipcRenderer.invoke('notify:test', { title, body }),
  onSettingsSync: (callback) => {
    const handler = (_event, patch) => callback(patch);
    ipcRenderer.on('settings:sync', handler);
    return () => ipcRenderer.removeListener('settings:sync', handler);
  },
});
