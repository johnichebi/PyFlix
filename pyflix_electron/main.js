const { app, BrowserWindow, ipcMain, shell, dialog, safeStorage } = require('electron');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const net = require('net');

const DEFAULT_QB = { host: 'http://127.0.0.1:8080', username: '' };
const VM_HOST = '207.127.94.58';
const VM_USER = 'ubuntu';
const VM_SSH_KEY_NAME = 'ssh-key-2026-08-25.key';

function localConfigPath() { return path.join(app.getPath('userData'), 'local-services.json'); }
function loadLocalConfig() {
  try { return JSON.parse(fs.readFileSync(localConfigPath(), 'utf8')); }
  catch { return {}; }
}
function saveLocalConfig(config) {
  const file = localConfigPath();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(config, null, 2), { mode: 0o600 });
  fs.renameSync(temp, file);
}
function readLegacyEnv() {
  const envPath = path.resolve(__dirname, '..', 'app', '.env');
  try {
    const env = {};
    for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
      const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (match) env[match[1]] = match[2].replace(/^['"]|['"]$/g, '');
    }
    if (!env.QB_USERNAME || !env.QB_PASSWORD) return null;
    return { host: env.QB_HOST || DEFAULT_QB.host, username: env.QB_USERNAME, password: env.QB_PASSWORD };
  } catch { return null; }
}
function getQbConfig(override) {
  if (override) return override;
  const stored = loadLocalConfig();
  let password = '';
  if (stored.qbPassword && safeStorage.isEncryptionAvailable()) {
    try { password = safeStorage.decryptString(Buffer.from(stored.qbPassword, 'base64')); } catch {}
  }
  return { host: stored.qbHost || DEFAULT_QB.host, username: stored.qbUsername || '', password };
}
function publicLocalConfig() {
  const stored = loadLocalConfig();
  return {
    qbHost: stored.qbHost || DEFAULT_QB.host,
    qbUsername: stored.qbUsername || '',
    qbHasPassword: !!stored.qbPassword
  };
}
function saveQbConfig({ host, username, password }) {
  const stored = loadLocalConfig();
  const nextPassword = password || getQbConfig().password;
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Secure password storage is unavailable on this computer.');
  if (!username || !nextPassword) throw new Error('Enter the qBittorrent username and password.');
  const normalizedHost = String(host || DEFAULT_QB.host).replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(normalizedHost)) throw new Error('qBittorrent URL must start with http:// or https://.');
  stored.qbHost = normalizedHost;
  stored.qbUsername = String(username);
  stored.qbPassword = safeStorage.encryptString(String(nextPassword)).toString('base64');
  saveLocalConfig(stored);
  return publicLocalConfig();
}

async function qbApi(endpoint, { method = 'GET', form = null } = {}, configOverride = null) {
  const config = getQbConfig(configOverride);
  if (!config.username || !config.password) throw new Error('Configure your local qBittorrent connection in Settings first.');
  const host = String(config.host || DEFAULT_QB.host).replace(/\/+$/, '');
  const login = await fetch(`${host}/api/v2/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ username: config.username, password: config.password })
  });
  const loginText = await login.text();
  const cookie = login.headers.get('set-cookie')?.split(';', 1)[0];
  const authenticated = loginText.trim() === 'Ok.' || (login.status === 204 && !loginText.trim());
  if (!login.ok || !authenticated || !cookie) throw new Error('qBittorrent login failed. Check its Web UI credentials.');
  const response = await fetch(`${host}/api/v2/${endpoint}`, {
    method,
    headers: { Cookie: cookie, ...(form ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}) },
    body: form ? new URLSearchParams(form) : undefined
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`qBittorrent returned ${response.status}: ${text.slice(0, 180)}`);
  if (text === 'Fails.') throw new Error('qBittorrent rejected the request.');
  if (!text) return null;
  try { return JSON.parse(text); } catch { return text; }
}

function normalizeTorrentName(value) {
  return String(value || '').toLocaleLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}
function hashFromMagnet(magnet) {
  const match = String(magnet || '').match(/[?&]xt=urn:btih:([a-f\d]{40})/i);
  return match?.[1]?.toLowerCase() || null;
}
async function addLocalTorrent(payload) {
  const before = await qbApi('torrents/info?filter=all');
  const beforeHashes = new Set((before || []).map(item => item.hash));
  const source = payload.magnet || payload.link;
  if (!source) throw new Error('Torrent link is missing.');
  const expectedHash = hashFromMagnet(payload.magnet);
  const title = normalizeTorrentName(payload.title);
  const form = {
    urls: source,
    sequentialDownload: String(!!payload.sequential_download),
    firstLastPiecePrio: 'true',
    ratioLimit: payload.seed_after_completion ? '-1' : '0',
    seedingTimeLimit: payload.seed_after_completion ? '-1' : '0',
    inactiveSeedingTimeLimit: payload.seed_after_completion ? '-1' : '0'
  };
  if (payload.save_path) form.savepath = payload.save_path;
  try {
    const added = await qbApi('torrents/add', { method: 'POST', form });
    if (added !== 'Ok.') throw new Error('qBittorrent did not accept the torrent.');
  } catch (error) {
    const current = await qbApi('torrents/info?filter=all').catch(() => []);
    const duplicate = expectedHash
      ? current.find(item => item.hash?.toLowerCase() === expectedHash)
      : current.find(item => normalizeTorrentName(item.name) === title);
    if (!duplicate) throw error;
    return { success: true, message: 'Torrent was already in qBittorrent.', torrent_hash: duplicate.hash, used_source: payload.magnet ? 'magnet' : 'link' };
  }

  let torrent = null;
  for (let attempt = 0; attempt < 30; attempt++) {
    const items = await qbApi('torrents/info?filter=all');
    if (expectedHash) torrent = items.find(item => item.hash?.toLowerCase() === expectedHash);
    if (!torrent) {
      const fresh = items.filter(item => !beforeHashes.has(item.hash));
      torrent = fresh.find(item => {
        const name = normalizeTorrentName(item.name);
        return title && (name.includes(title) || title.includes(name));
      }) || (fresh.length === 1 ? fresh[0] : null);
    }
    if (torrent) break;
    await new Promise(resolve => setTimeout(resolve, 500));
  }
  if (!torrent) throw new Error('qBittorrent accepted the torrent, but PyFlix could not identify it yet. Check qBittorrent before trying again.');
  return { success: true, message: 'Torrent added successfully', torrent_hash: torrent.hash, used_source: payload.magnet ? 'magnet' : 'link' };
}

function statusFromQb(torrent) {
  return {
    name: torrent.name,
    hash: torrent.hash,
    progress: Math.round(Number(torrent.progress || 0) * 1000) / 10,
    state: torrent.state,
    dlspeed_kb: Math.round(Number(torrent.dlspeed || 0) / 1024 * 10) / 10,
    eta_seconds: Number.isFinite(Number(torrent.eta)) && Number(torrent.eta) < 8640000 ? Number(torrent.eta) : null,
    size_gb: Math.round(Number(torrent.size || 0) / (1024 ** 3) * 100) / 100
  };
}
async function getLocalTorrentStatus(hash) {
  const items = await qbApi(`torrents/info?hashes=${encodeURIComponent(hash)}`);
  return items?.length ? statusFromQb(items[0]) : null;
}
async function getLocalTorrentPath(hash) {
  const items = await qbApi(`torrents/info?hashes=${encodeURIComponent(hash)}`);
  if (!items?.length) return null;
  const torrent = items[0];
  const files = await qbApi(`torrents/files?hash=${encodeURIComponent(hash)}`);
  const media = (files || []).filter(file => /\.(mkv|mp4|m4v|avi|mov|wmv|webm)$/i.test(file.name)).sort((a, b) => b.size - a.size)[0];
  if (!media) return null;
  return path.resolve(torrent.save_path, media.name);
}
async function saveLocalSubtitle(hash, language, bytes) {
  const mediaPath = await getLocalTorrentPath(hash);
  if (!mediaPath) throw new Error('Could not locate the downloaded video file.');
  const lang = String(language || 'en').toLowerCase();
  if (!/^[a-z]{2,3}$/.test(lang)) throw new Error('Subtitle language code is invalid.');
  const content = Buffer.from(bytes || []);
  if (!content.length || content.length > 12 * 1024 * 1024) throw new Error('Subtitle file is empty or unexpectedly large.');
  const media = path.parse(mediaPath);
  const destination = path.join(media.dir, `${media.name}.${lang}.srt`);
  fs.writeFileSync(destination, content, { flag: 'w' });
  return destination;
}

let sshTunnel = null;
let sshTunnelConnected = false;
let sshTunnelStarting = null;
let sshReconnectTimer = null;
let sshMonitorTimer = null;
let appIsQuitting = false;

function sshKeyPath() {
  const savedPath = loadLocalConfig().sshKeyPath;
  if (savedPath && fs.existsSync(savedPath)) return savedPath;
  const downloadsPath = path.join(app.getPath('downloads'), VM_SSH_KEY_NAME);
  return fs.existsSync(downloadsPath) ? downloadsPath : '';
}
function stopSshTunnel() {
  const child = sshTunnel;
  sshTunnel = null;
  sshTunnelConnected = false;
  if (child && child.exitCode === null && !child.killed) child.kill();
}
function checkLocalPort(port) {
  return new Promise(resolve => {
    const socket = net.createConnection({ host: '127.0.0.1', port });
    socket.once('connect', () => { socket.destroy(); resolve(true); });
    socket.once('error', () => resolve(false));
    socket.setTimeout(500, () => { socket.destroy(); resolve(false); });
  });
}
async function backendApiReady() {
  try {
    const response = await fetch('http://127.0.0.1:18000/openapi.json', { signal: AbortSignal.timeout(1200) });
    return response.ok;
  } catch { return false; }
}
function scheduleSshReconnect(delay = 8000) {
  if (appIsQuitting || sshReconnectTimer) return;
  sshReconnectTimer = setTimeout(() => {
    sshReconnectTimer = null;
    startSshTunnel().catch(error => {
      console.warn('Could not reconnect to the PyFlix backend; will retry:', error.message);
      scheduleSshReconnect(15000);
    });
  }, delay);
  sshReconnectTimer.unref?.();
}
async function startSshTunnel() {
  if (sshTunnelStarting) return sshTunnelStarting;
  sshTunnelStarting = (async () => {
    // A local development backend may already own port 18000.
    if (await backendApiReady()) return { connected: true, message: 'PyFlix backend is available.' };

    const keyPath = sshKeyPath();
    if (!keyPath) {
      scheduleSshReconnect(15000);
      throw new Error(`SSH key not found. Place ${VM_SSH_KEY_NAME} in your Downloads folder.`);
    }
    stopSshTunnel();
    const args = [
      '-i', keyPath, '-N', '-T',
      '-L', '127.0.0.1:18000:127.0.0.1:8000',
      '-o', 'ExitOnForwardFailure=yes',
      '-o', 'ConnectTimeout=15',
      '-o', 'ServerAliveInterval=30',
      '-o', 'ServerAliveCountMax=3',
      '-o', 'StrictHostKeyChecking=accept-new',
      '-o', 'BatchMode=yes',
      `${VM_USER}@${VM_HOST}`
    ];
    const child = spawn('ssh', args, { windowsHide: true, stdio: 'ignore' });
    sshTunnel = child;
    sshTunnelConnected = false;
    let spawnError = null;
    child.once('error', error => { spawnError = error; });
    child.once('exit', () => {
      if (sshTunnel === child) {
        sshTunnel = null;
        sshTunnelConnected = false;
      }
      scheduleSshReconnect(5000);
    });
    // Windows OpenSSH can take noticeably longer than the TCP connect to
    // complete key authentication on a cold start.
    const deadline = Date.now() + 30000;
    while (Date.now() < deadline) {
      if (spawnError) throw new Error(`Could not start OpenSSH: ${spawnError.message}`);
      if (child.exitCode !== null) throw new Error('SSH tunnel exited. Check the VM SSH key and network access.');
      if (await checkLocalPort(18000) && await backendApiReady() && child.exitCode === null) {
        sshTunnelConnected = true;
        if (sshReconnectTimer) clearTimeout(sshReconnectTimer);
        sshReconnectTimer = null;
        return { connected: true, message: 'PyFlix backend is available.' };
      }
      await new Promise(resolve => setTimeout(resolve, 300));
    }
    stopSshTunnel();
    scheduleSshReconnect(10000);
    throw new Error('The VM backend did not answer. PyFlix will reconnect automatically.');
  })();
  try { return await sshTunnelStarting; }
  finally { sshTunnelStarting = null; }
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
  if (!loadLocalConfig().qbPassword) {
    const legacy = readLegacyEnv();
    if (legacy && safeStorage.isEncryptionAvailable()) {
      try { saveQbConfig(legacy); } catch (error) { console.error('Could not migrate local qBittorrent settings:', error.message); }
    }
  }
  ipcMain.handle('qb:get-settings', () => publicLocalConfig());
  ipcMain.handle('qb:save-settings', async (_event, config) => {
    const saved = saveQbConfig(config || {});
    await qbApi('app/version');
    return saved;
  });
  ipcMain.handle('qb:add-torrent', (_event, payload) => addLocalTorrent(payload || {}));
  ipcMain.handle('qb:get-status', (_event, hash) => getLocalTorrentStatus(hash));
  ipcMain.handle('qb:set-paused', async (_event, hash, paused) => {
    await qbApi(paused ? 'torrents/stop' : 'torrents/start', { method: 'POST', form: { hashes: hash } });
    return { success: true, paused: !!paused };
  });
  ipcMain.handle('qb:remove', async (_event, hash, deleteFiles = false) => {
    await qbApi('torrents/delete', { method: 'POST', form: { hashes: hash, deleteFiles: String(!!deleteFiles) } });
    return { success: true };
  });
  ipcMain.handle('qb:get-file-path', (_event, hash) => getLocalTorrentPath(hash));
  ipcMain.handle('qb:save-subtitle', (_event, hash, language, bytes) => saveLocalSubtitle(hash, language, bytes));
  ipcMain.handle('open-file', async (event, filePath) => {
    const result = await shell.openPath(filePath);
    if (result) {
      throw new Error(result || 'Could not open the file with the system player');
    }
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

  startSshTunnel().catch(error => {
    console.warn('PyFlix backend is not ready yet:', error.message);
    scheduleSshReconnect(15000);
  });
  sshMonitorTimer = setInterval(async () => {
    if (appIsQuitting || !sshTunnel || !sshTunnelConnected || await backendApiReady()) return;
    stopSshTunnel();
    scheduleSshReconnect(3000);
  }, 15000);
  sshMonitorTimer.unref?.();
  createWindow();

  app.on('before-quit', () => {
    appIsQuitting = true;
    if (sshReconnectTimer) clearTimeout(sshReconnectTimer);
    if (sshMonitorTimer) clearInterval(sshMonitorTimer);
    stopSshTunnel();
  });
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
