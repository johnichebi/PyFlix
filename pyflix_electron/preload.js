const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('pyflixNative', {
  openFile: (filePath) => ipcRenderer.invoke('open-file', filePath),
  chooseDownloadFolder: (currentPath) => ipcRenderer.invoke('choose-download-folder', currentPath)
});
