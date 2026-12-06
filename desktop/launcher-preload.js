const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('launcher', {
    answer: value => ipcRenderer.send('launcher:answer', value),
    onPrompt: callback => ipcRenderer.on('launcher:prompt', (_, data) => callback(data)),
    onProgress: callback => ipcRenderer.on('launcher:progress', (_, message) => callback(message)),
    choose: mode => ipcRenderer.send('launcher:choose', mode),
    onReady: callback => ipcRenderer.on('launcher:ready', () => callback())
});
