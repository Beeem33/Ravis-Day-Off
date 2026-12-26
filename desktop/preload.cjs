// What the game can ask of the window it's in
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('raviDesktop', { quit: () => ipcRenderer.send('quit') });
