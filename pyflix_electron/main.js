const { app, BrowserWindow, ipcMain, shell, dialog } = require('electron');
const { spawn } = require('child_process');
const path = require('path');

const hasSingleInstance = app.requestSingleInstanceLock();
if (!hasSingleInstance) app.quit();

function startLocalServices() {
  const scriptPath = app.isPackaged
    ? path.join(process.resourcesPath, 'start.bat')
    : path.join(__dirname, '..', 'start.bat');
  if (process.platform !== 'win32' || !require('fs').existsSync(scriptPath)) return;

  const child = spawn('cmd.exe', ['/d', '/s', '/c', `"${scriptPath}"`], {
    cwd: path.dirname(scriptPath),
    windowsHide: true,
    detached: true,
    stdio: 'ignore'
  });
  child.unref();
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1180,
    height: 800,
    minWidth: 860,
    minHeight: 600,
    autoHideMenuBar: true,
    backgroundColor: '#14100D',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  win.loadFile(path.join(__dirname, 'index.html'));
}

app.whenReady().then(() => {
  if (!hasSingleInstance) return;
  startLocalServices();
  createWindow();
  ipcMain.handle('open-file', async (event, filePath) => {
    const result = await shell.openPath(filePath);
    if (result) {
      throw new Error(result || 'Could not open the file with the system player');
    }
    return true;
  });
  ipcMain.handle('open-support-page', async () => {
    await shell.openExternal('https://pyflix-site.vercel.app/support');
    return true;
  });
  ipcMain.handle('choose-download-folder', async (event, currentPath) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    const result = await dialog.showOpenDialog(win, {
      title: 'Choose download folder',
      defaultPath: currentPath || undefined,
      properties: ['openDirectory']
    });
    return result.canceled ? null : result.filePaths[0];
  });
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
