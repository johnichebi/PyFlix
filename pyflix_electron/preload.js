const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('pyflixNative', {
  openFile: (filePath) => ipcRenderer.invoke('open-file', filePath),
  openSupportPage: () => ipcRenderer.invoke('open-support-page'),
  chooseDownloadFolder: (currentPath) => ipcRenderer.invoke('choose-download-folder', currentPath)
});
