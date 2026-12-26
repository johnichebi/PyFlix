const { app, BrowserWindow, ipcMain, shell, dialog } = require('electron');
const { spawn } = require('child_process');
const fs = require('fs');
const http = require('http');
const path = require('path');

const hasSingleInstance = app.requestSingleInstanceLock();
if (!hasSingleInstance) app.quit();

function appendDesktopLog(message) {
  try {
    const logDir = path.join(app.getPath('userData'), 'logs');
    fs.mkdirSync(logDir, { recursive: true });
    fs.appendFileSync(path.join(logDir, 'desktop.log'), `${new Date().toISOString()} ${message}\n`);
  } catch (_) {}
}

function backendIsRunning() {
  return new Promise(resolve => {
    const request = http.get('http://127.0.0.1:8000/health', response => {
      response.resume();
      resolve(response.statusCode === 200);
    });
    request.setTimeout(1200, () => request.destroy());
    request.on('error', () => resolve(false));
  });
}

function startLocalServices() {
  if (process.platform !== 'win32') return;
  if (app.isPackaged) {
    const executable = path.join(process.resourcesPath, 'backend', 'pyflix-backend.exe');
    if (!fs.existsSync(executable)) {
      appendDesktopLog(`Backend executable missing: ${executable}`);
      return;
    }
    backendIsRunning().then(running => {
      const mode = running ? '--ensure-services' : '--startup';
      appendDesktopLog(`Launching local runtime with ${mode}`);
      const child = spawn(executable, [mode], {
        cwd: path.dirname(executable),
        windowsHide: true,
        detached: true,
        stdio: 'ignore'
      });
      child.once('error', error => appendDesktopLog(`Backend process failed to start: ${error.code || error.name}`));
      child.once('exit', (code, signal) => {
        if (code !== 0) appendDesktopLog(`Backend runtime exited (code=${code}, signal=${signal || 'none'})`);
      });
      child.unref();
    }).catch(error => appendDesktopLog(`Backend health check failed: ${error.code || error.name}`));
    return;
  }

  const scriptPath = app.isPackaged
    ? path.join(process.resourcesPath, 'start.bat')
    : path.join(__dirname, '..', 'start.bat');
  if (!fs.existsSync(scriptPath)) {
    appendDesktopLog(`Development startup script missing: ${scriptPath}`);
    return;
  }

  const child = spawn('cmd.exe', ['/d', '/s', '/c', `"${scriptPath}"`], {
    cwd: path.dirname(scriptPath),
    windowsHide: true,
    detached: true,
    stdio: 'ignore'
  });
  child.once('error', error => appendDesktopLog(`Development startup script failed: ${error.code || error.name}`));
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
