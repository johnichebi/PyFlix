const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('pyflixNative', {
  openFile: (filePath) => ipcRenderer.invoke('open-file', filePath),
  chooseDownloadFolder: (currentPath) => ipcRenderer.invoke('choose-download-folder', currentPath),
  getQbSettings: () => ipcRenderer.invoke('qb:get-settings'),
  saveQbSettings: (config) => ipcRenderer.invoke('qb:save-settings', config),
  addTorrent: (payload) => ipcRenderer.invoke('qb:add-torrent', payload),
  getTorrentStatus: (hash) => ipcRenderer.invoke('qb:get-status', hash),
  setTorrentPaused: (hash, paused) => ipcRenderer.invoke('qb:set-paused', hash, paused),
  removeTorrent: (hash, deleteFiles = false) => ipcRenderer.invoke('qb:remove', hash, deleteFiles),
  getTorrentFilePath: (hash) => ipcRenderer.invoke('qb:get-file-path', hash),
  saveSubtitle: (hash, language, bytes) => ipcRenderer.invoke('qb:save-subtitle', hash, language, bytes)
});
