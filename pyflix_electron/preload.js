const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('pyflixNative', {
  playFile: (filePath) => ipcRenderer.invoke('play-file', filePath)
});