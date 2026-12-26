(function () {
  const yearEl = document.getElementById('year');
  if (yearEl) yearEl.textContent = String(new Date().getFullYear());

  const ua = (navigator.userAgent || '').toLowerCase();
  const isAndroid = ua.includes('android');
  const isWindows = ua.includes('windows');
  const isMac = ua.includes('mac os');
  const isLinux = ua.includes('linux') && !isAndroid;

  const labelEl = document.getElementById('primaryDownloadLabel');
  const metaEl = document.getElementById('platformMeta');
  const primaryBtn = document.getElementById('primaryDownload');

  let detected = 'windows';
  if (isAndroid) {
    detected = 'android';
    if (labelEl) labelEl.textContent = 'Download for Android';
    if (metaEl) metaEl.textContent = 'APK · Lightweight Tauri v2 build';
  } else if (isWindows) {
    detected = 'windows';
    if (labelEl) labelEl.textContent = 'Download for Windows';
    if (metaEl) metaEl.textContent = 'Installer · Built with Tauri v2';
  } else if (isMac) {
    detected = 'web';
    if (labelEl) labelEl.textContent = 'Launch Web App';
    if (metaEl) metaEl.textContent = 'Runs right in your browser';
    if (primaryBtn) primaryBtn.href = 'http://127.0.0.1:5173';
  } else if (isLinux) {
    detected = 'web';
    if (labelEl) labelEl.textContent = 'Launch Web App';
    if (metaEl) metaEl.textContent = 'Desktop Linux build coming soon';
    if (primaryBtn) primaryBtn.href = 'http://127.0.0.1:5173';
  }

  document.querySelectorAll('.pill[data-platform]').forEach((pill) => {
    if (pill.dataset.platform === detected) pill.classList.add('active');
  });
})();
