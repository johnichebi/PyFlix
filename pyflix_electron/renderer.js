// ══════════════════════════════════════════════════════════════════════
// THEMES
// ══════════════════════════════════════════════════════════════════════
const THEMES = {
  reel:      { name: 'Reel', subtitle: 'Dark red · Black', dots: ['#0A0505', '#E5342E', '#E8B84B'],
               vars: { bg:'#170A0A', surface:'#241010', surfaceRaised:'#2E1414', border:'#3A1A1A', text:'#F2E9E9', textDim:'#A88F8F', accent:'#E5342E', accent2:'#E8B84B' } },
  vintage:   { name: 'Vintage', subtitle: 'Cream · Brown', dots: ['#F5EDE0', '#C9915A', '#E8C468'],
               vars: { bg:'#f6e9dd', surface:'#ecdbcd', surfaceRaised:'#e3cdbe', border:'#cab3a5', text:'#311c15', textDim:'#7f6b63', accent:'#C9915A', accent2:'#E8C468' } },
  nightwatch:{ name: 'Nightwatch', subtitle: 'Slate · Teal', dots: ['#1E2E31', '#2DD4BF', '#38BDF8'],
               vars: { bg:'#0D1517', surface:'#162325', surfaceRaised:'#1E2E31', border:'#2A4145', text:'#E6F1F0', textDim:'#7FA8A6', accent:'#2DD4BF', accent2:'#38BDF8' } },
  midnight:  { name: 'Midnight Ocean', subtitle: 'Navy · Cyan', dots: ['#101830', '#2563EB', '#22D3EE'],
               vars: { bg:'#070B18', surface:'#101830', surfaceRaised:'#16213D', border:'#223056', text:'#E8EEFC', textDim:'#8090B8', accent:'#2563EB', accent2:'#22D3EE' } },
  ember:     { name: 'Ember', subtitle: 'Charcoal · Amber', dots: ['#1F1912', '#F97316', '#EA580C'],
               vars: { bg:'#14100D', surface:'#1F1912', surfaceRaised:'#2A2116', border:'#3A2E1E', text:'#F5EDE3', textDim:'#A6957F', accent:'#F97316', accent2:'#EA580C' } },
  sakura:    { name: 'Sakura', subtitle: 'Blush · Rose', dots: ['#F7E9EE', '#EC4899', '#F472B6'],
               vars: { bg:'#180D12', surface:'#241318', surfaceRaised:'#301A20', border:'#40232B', text:'#F7E9EE', textDim:'#B08D98', accent:'#EC4899', accent2:'#F472B6' } },
  terminal:  { name: 'Terminal', subtitle: 'Black · Green', dots: ['#0D140D', '#22C55E', '#4ADE80'],
               vars: { bg:'#060A06', surface:'#0D140D', surfaceRaised:'#131F13', border:'#1E301E', text:'#E3F5E3', textDim:'#7A9F7A', accent:'#22C55E', accent2:'#4ADE80' } },
  lavender:  { name: 'Lavender Dusk', subtitle: 'Purple · Violet', dots: ['#1C1226', '#A855F7', '#E879F9'],
               vars: { bg:'#120B18', surface:'#1C1226', surfaceRaised:'#261832', border:'#362142', text:'#F0E6FA', textDim:'#A491BE', accent:'#A855F7', accent2:'#E879F9' } }
};

function applyTheme(themeId) {
  const theme = THEMES[themeId] || THEMES.reel;
  const root = document.documentElement.style;
  root.setProperty('--bg', theme.vars.bg);
  root.setProperty('--surface', theme.vars.surface);
  root.setProperty('--surface-raised', theme.vars.surfaceRaised);
  root.setProperty('--border', theme.vars.border);
  root.setProperty('--text', theme.vars.text);
  root.setProperty('--text-dim', theme.vars.textDim);
  root.setProperty('--accent', theme.vars.accent);
  root.setProperty('--accent-2', theme.vars.accent2);
}

function renderThemeGrid() {
  const grid = document.getElementById('themeGrid');
  grid.innerHTML = '';
  Object.entries(THEMES).forEach(([id, t]) => {
    const card = document.createElement('div');
    card.className = 'theme-card' + (id === Settings.get('theme') ? ' active' : '');
    card.dataset.theme = id;
    card.innerHTML = `
      <div class="theme-dots">${t.dots.map(c => `<span style="background:${c}"></span>`).join('')}</div>
      <strong>${t.name}</strong>
      <small>${t.subtitle}</small>
    `;
    card.addEventListener('click', () => {
      Settings.set('theme', id);
      applyTheme(id);
      grid.querySelectorAll('.theme-card').forEach(c => c.classList.toggle('active', c === card));
    });
    grid.appendChild(card);
  });
}

// ══════════════════════════════════════════════════════════════════════
// SETTINGS (persisted preferences)
// ══════════════════════════════════════════════════════════════════════
const DEFAULT_SETTINGS = {
  theme: 'reel',
  backendUrl: 'http://127.0.0.1:8000/api',
  playerMode: 'inbuilt',            // 'inbuilt' | 'system'
  sequentialDownloading: true,      // UI-only — not wired to qBittorrent yet
  seedAfterCompletion: false,       // UI-only — not wired to qBittorrent yet
  desktopNotifications: false,      // real — notifies when a download finishes
  defaultQuality: '',               // real — prefills the resolution filter
  autoDownloadSubtitles: false,     // real — drives fetch_subtitles on /download
  subtitleLanguage: 'en'            // real — drives subtitle_language on /download
};

const Settings = {
  _data: null,
  load() {
    try {
      this._data = { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem('pyflix.settings') || '{}') };
    } catch {
      this._data = { ...DEFAULT_SETTINGS };
    }
    return this._data;
  },
  get(key) { return this._data ? this._data[key] : DEFAULT_SETTINGS[key]; },
  set(key, value) {
    this._data[key] = value;
    localStorage.setItem('pyflix.settings', JSON.stringify(this._data));
  },
  all() { return this._data; }
};

function apiBase() { return Settings.get('backendUrl').replace(/\/$/, ''); }
function wsBase() { return apiBase().replace(/^http/, 'ws'); }

// Electron's renderer supports the standard Web Notification API directly -
// no IPC bridge needed, unlike playFile which needs OS-level file handling.
if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
  Notification.requestPermission();
}

function notify(title, body) {
  if (!Settings.get('desktopNotifications')) return;
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  new Notification(title, { body });
}

function populateSettingsForm() {
  const s = Settings.all();
  document.getElementById('backendUrl').value = s.backendUrl;
  document.querySelectorAll('#playerModeToggle .seg').forEach(b => b.classList.toggle('active', b.dataset.value === s.playerMode));
  document.querySelectorAll('[data-setting]').forEach(el => {
    const key = el.dataset.setting;
    if (el.type === 'checkbox') el.checked = !!s[key];
    else el.value = s[key];
  });
}

function wireSettingsForm() {
  document.getElementById('backendUrl').addEventListener('change', (e) => Settings.set('backendUrl', e.target.value.trim()));

  document.getElementById('playerModeToggle').addEventListener('click', (e) => {
    const btn = e.target.closest('.seg');
    if (!btn) return;
    document.querySelectorAll('#playerModeToggle .seg').forEach(b => b.classList.toggle('active', b === btn));
    Settings.set('playerMode', btn.dataset.value);
  });

  document.querySelectorAll('[data-setting]').forEach(el => {
    el.addEventListener('change', () => {
      const key = el.dataset.setting;
      Settings.set(key, el.type === 'checkbox' ? el.checked : el.value);
    });
  });

  document.getElementById('saveSettingsBtn').addEventListener('click', () => {
    const toast = document.getElementById('saveToast');
    toast.classList.remove('hidden');
    setTimeout(() => toast.classList.add('hidden'), 1800);
  });

  document.getElementById('clearCacheBtn').addEventListener('click', async () => {
    const btn = document.getElementById('clearCacheBtn');
    btn.disabled = true;
    btn.textContent = 'Clearing…';
    try {
      const res = await fetch(`${apiBase()}/cache/clear`, { method: 'POST' });
      btn.textContent = res.ok ? 'Cleared!' : 'Failed';
    } catch {
      btn.textContent = 'Backend unreachable';
    } finally {
      setTimeout(() => { btn.disabled = false; btn.textContent = 'Clear Cache'; }, 1800);
    }
  });

  document.getElementById('exportSettingsBtn').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(Settings.all(), null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'pyflix-settings.json';
    a.click();
    URL.revokeObjectURL(url);
  });
}

// ══════════════════════════════════════════════════════════════════════
// NAVIGATION
// ══════════════════════════════════════════════════════════════════════
document.querySelectorAll('.rail-btn[data-view]').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.rail-btn').forEach(b => b.classList.toggle('active', b === btn));
    document.querySelectorAll('.view').forEach(v => v.classList.toggle('active', v.dataset.view === btn.dataset.view));
  });
});

function goToView(name) {
  document.querySelector(`.rail-btn[data-view="${name}"]`)?.click();
}

// ══════════════════════════════════════════════════════════════════════
// SEARCH (Home)
// ══════════════════════════════════════════════════════════════════════
let lastSearchResponse = null;

const searchForm = document.getElementById('searchForm');
const searchMessage = document.getElementById('searchMessage');
const showBanner = document.getElementById('showBanner');
const searchResults = document.getElementById('searchResults');

searchForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const query = document.getElementById('searchQuery').value.trim();
  if (query) runSearch(query);
});

async function runSearch(query) {
  hide(searchMessage);
  hide(showBanner);
  searchResults.innerHTML = `
  <div class="search-loading">
      <div class="loader"></div>
      <p>Searching torrents...</p>
  </div>
  `;
//New UI
function showMessage(el, text, isError = false, autoHideMs = null) {
  // build inner structure once, if not already present
  if (!el.querySelector('.msg-text')) {
    el.innerHTML = `
      <span class="msg-text"></span>
      <button class="msg-close" aria-label="Dismiss">&times;</button>
    `;
    el.querySelector('.msg-close').addEventListener('click', () => hideMessage(el));
  }

  el.querySelector('.msg-text').textContent = text;
  el.classList.toggle('error', isError);
  el.classList.toggle('info', !isError);

  el.classList.remove('hidden');
  void el.offsetWidth; // force reflow so transition fires
  el.classList.add('show');

  // clear any previous auto-hide timer
  if (el._hideTimeout) clearTimeout(el._hideTimeout);
  if (autoHideMs) {
    el._hideTimeout = setTimeout(() => hideMessage(el), autoHideMs);
  }
}

function hideMessage(el) {
  el.classList.remove('show');
  el.addEventListener('transitionend', () => {
    el.classList.add('hidden');
  }, { once: true });
}





  try {
    const res = await fetch(`${apiBase()}/search`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        query,
        sort_by: 'seeders',
        resolution: Settings.get('defaultQuality') || null
      })
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      showMessage(searchMessage, err.detail || `Search failed (${res.status})`, true);
      return;
    }

    const data = await res.json();
    lastSearchResponse = data;
    renderSearchResponse(data);
  } catch {
    showMessage(searchMessage, `Couldn't reach the backend at ${apiBase()} — is it running?`, true);
  }
}



function renderSearchResponse(data) {
  if (data.message) showMessage(searchMessage, data.message, false);

  if (data.already_downloading) {
    const d = data.already_downloading;
    showMessage(searchMessage, `${data.message || ''} — "${d.name}" is already ${d.state} at ${d.progress}%`.trim(), false);
    if (d.hash) trackDownload(d.hash, d.name);
  }

  if (data.show) {
    showBanner.classList.remove('hidden');
    const poster = data.show.poster_url ? `<img src="${data.show.poster_url}" alt="" />` : '';
    const epLine = data.episode
      ? `<p><strong>S${pad(data.episode.season)}E${pad(data.episode.episode)}</strong> — ${escapeHtml(data.episode.title || '')}</p>`
      : '';
    showBanner.innerHTML = `
      ${poster}
      <div class="show-banner-info">
        <h3>${escapeHtml(data.show.title)} ${data.show.year ? `(${data.show.year})` : ''}</h3>
        ${epLine}
        <p>${escapeHtml((data.show.overview || '').slice(0, 220))}</p>
      </div>`;
  }

  searchResults.innerHTML = '';
  (data.results || []).forEach(r => searchResults.appendChild(renderResultRow(r)));
}

function renderResultRow(r) {
  const row = document.createElement('div');
  row.className = 'result-row';
  const isSaved = Saved.has(r.title);
  row.innerHTML = `
    <div class="result-thumb"></div>
    <div class="result-info">
      <div class="result-title">${escapeHtml(r.title)}</div>
      <div class="result-meta">
        ${r.resolution ? `<span class="badge-res">${escapeHtml(r.resolution)}</span>` : ''}
        <span>${r.size_gb ? r.size_gb + ' GB' : ''}</span>
        <span>${r.seeders} seeders</span>
      </div>
    </div>
    <div class="result-actions">
      <button class="icon-btn bookmark-btn ${isSaved ? 'bookmarked' : ''}" title="Save">
        <img src="icons/${isSaved ? 'icons8-bookmark-96.png' : 'icons8-bookmark-96II.png'}"
        class="search-icons"
        alt="Bookmark">
      </button>
      <button class="btn-get">
        <img src="icons/icons8-download-48.png" class="search-icons search-download">
        Download
      </button>
    </div>
  `;
  row.querySelector('.bookmark-btn').addEventListener('click', (e) => {
    const show = (lastSearchResponse && lastSearchResponse.show) || {};
    Saved.toggle({
      key: r.title,
      title: show.title || r.title,
      year: show.year || null,
      rating: show.rating || null,
      poster_url: show.poster_url || null,
      resolution: r.resolution,
      size_gb: r.size_gb,
      magnet: r.magnet,
      link: r.link,
      sourceTitle: r.title,
      season: (lastSearchResponse.query || {}).season || null,
      episode: (lastSearchResponse.query || {}).episode || null,
      tmdbId: show.id || null
    });
    e.currentTarget.classList.toggle('bookmarked');
  });
  row.querySelector('.btn-get').addEventListener('click', (e) => downloadResult(r, e.target));
  return row;
}

async function downloadResult(result, buttonEl) {
  buttonEl.disabled = true;
  buttonEl.textContent = 'Starting…';

  const q = (lastSearchResponse && lastSearchResponse.query) || {};
  const show = (lastSearchResponse && lastSearchResponse.show) || {};

  const body = {
    magnet: result.magnet || null,
    link: result.link || null,
    title: result.title,
    save_path: null,
    size_gb: result.size_gb || null,
    fallback_candidates: [],
    season: q.season || null,
    episode: q.episode || null,
    tmdb_id: show.id || null,
    fetch_subtitles: Settings.get('autoDownloadSubtitles'),
    subtitle_language: Settings.get('subtitleLanguage')
  };

  try {
    const res = await fetch(`${apiBase()}/download`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    const data = await res.json().catch(() => ({}));

    if (!res.ok) {
      buttonEl.textContent = 'Failed';
      showMessage(searchMessage, data.detail || `Download failed (${res.status})`, true);
      return;
    }

    buttonEl.textContent = 'Downloading…';
    if (data.torrent_hash) trackDownload(data.torrent_hash, result.title);
    goToView('downloads');
  } catch {
    buttonEl.disabled = false;
    buttonEl.textContent = '↓ Get';
    showMessage(searchMessage, `Couldn't reach the backend at ${apiBase()}`, true);
  }
}

// ══════════════════════════════════════════════════════════════════════
// SAVED (bookmarks — persisted in localStorage)
// ══════════════════════════════════════════════════════════════════════
const Saved = {
  _items: [],
  load() {
    try { this._items = JSON.parse(localStorage.getItem('pyflix.saved') || '[]'); }
    catch { this._items = []; }
    return this._items;
  },
  has(key) { return this._items.some(i => i.key === key); },
  toggle(item) {
    const idx = this._items.findIndex(i => i.key === item.key);
    if (idx >= 0) this._items.splice(idx, 1);
    else this._items.unshift(item);
    localStorage.setItem('pyflix.saved', JSON.stringify(this._items));
    renderSaved();
    updateBadges();
  },
  remove(key) {
    this._items = this._items.filter(i => i.key !== key);
    localStorage.setItem('pyflix.saved', JSON.stringify(this._items));
    renderSaved();
    updateBadges();
  }
};

function renderSaved() {
  const list = document.getElementById('savedList');
  const items = Saved._items;
  document.getElementById('savedCount').textContent = `${items.length} title${items.length === 1 ? '' : 's'} bookmarked`;
  list.innerHTML = '';

  if (items.length === 0) {
    list.innerHTML = '<p class="downloads-empty">Nothing saved yet — bookmark a title from Search or Discover.</p>';
    return;
  }

  items.forEach(item => {
    const card = document.createElement('div');
    card.className = 'stack-card';
    card.innerHTML = `
      <div class="stack-thumb" style="${item.poster_url ? `background-image:url('${item.poster_url}');background-size:cover;background-position:center` : ''}">
        ${item.resolution ? `<span class="res-tag">${escapeHtml(item.resolution)}</span>` : ''}
      </div>
      <div class="stack-info">
        <h3>${escapeHtml(item.title)}</h3>
        <div class="meta">${item.year || ''} ${item.rating ? `· <strong>${item.rating.toFixed(1)}</strong>` : ''}</div>
      </div>
      <div class="stack-actions">
        <button class="btn-download">
          <img src = "icons/icons8-download-48.png" class="stack-icons"> Download
        </button>
        <button class="btn-trash">
          <svg class="trash-icon" viewBox="0 0 32 32">
              <path d="M 11 2 L 11 4 L 21 4 L 21 2 L 11 2 z M 4 6 L 4 8 L 28 8 L 28 6 L 4 6 z M 7.9921875 9.875 L 6.0078125 10.125 C 6.0078125 10.125 7 18.074074 7 27 L 7 28 L 25 28 L 25 27 C 25 18.074074 25.992188 10.125 25.992188 10.125 L 24.007812 9.875 C 24.007812 9.875 23.120303 17.398914 23.042969 26 L 8.9570312 26 C 8.8796974 17.398914 7.9921875 9.875 7.9921875 9.875 z M 12.986328 10.835938 L 11.013672 11.164062 C 11.013672 11.164062 12 17.111111 12 23 L 14 23 C 14 16.888889 12.986328 10.835936 12.986328 10.835938 z M 19.013672 10.835938 C 19.013672 10.835938 18 16.888889 18 23 L 20 23 C 20 17.111111 20.986328 11.164064 20.986328 11.164062 L 19.013672 10.835938 z"/>
          </svg>
        </button>
      </div>
    `;
    card.querySelector('.btn-trash').addEventListener('click', () => Saved.remove(item.key));
    card.querySelector('.btn-download').addEventListener('click', (e) => downloadSavedItem(item, e.target));
    list.appendChild(card);
  });
}

async function downloadSavedItem(item, buttonEl) {
  if (!item.magnet && !item.link) {
    // Came from Discover (TMDB metadata only, no torrent chosen yet) —
    // jump to Search so the person can pick a real result themselves,
    // rather than silently guessing and downloading something for them.
    goToView('home');
    document.getElementById('searchQuery').value = item.title;
    runSearch(item.title);
    return;
  }

  buttonEl.disabled = true;
  buttonEl.textContent = 'Starting…';
  try {
    const res = await fetch(`${apiBase()}/download`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        magnet: item.magnet, link: item.link, title: item.sourceTitle || item.title,
        save_path: null, size_gb: item.size_gb || null, fallback_candidates: [],
        season: item.season, episode: item.episode, tmdb_id: item.tmdbId,
        fetch_subtitles: Settings.get('autoDownloadSubtitles'),
        subtitle_language: Settings.get('subtitleLanguage')
      })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { alert(data.detail || `Download failed (${res.status})`); return; }
    if (data.torrent_hash) trackDownload(data.torrent_hash, item.title);
    goToView('downloads');
  } catch {
    alert(`Couldn't reach the backend at ${apiBase()}`);
  } finally {
    buttonEl.disabled = false;
    buttonEl.innerHTML = '<img src = "icons/icons8-download-48.png" class="rail-icons">';
  }
}

// ══════════════════════════════════════════════════════════════════════
// DOWNLOADS (live progress via WebSocket)
// ══════════════════════════════════════════════════════════════════════
const Downloads = {
  _items: [], // { hash, title }
  load() {
    try { this._items = JSON.parse(localStorage.getItem('pyflix.downloads') || '[]'); }
    catch { this._items = []; }
    return this._items;
  },
  add(hash, title) {
    if (this._items.some(i => i.hash === hash)) return;
    this._items.unshift({ hash, title });
    localStorage.setItem('pyflix.downloads', JSON.stringify(this._items));
    updateBadges();
  }
};

const activeSockets = new Map();

const completedHashes = new Set();

function trackDownload(hash, title) {
  Downloads.add(hash, title);
  renderDownloadsList();
  openSocketFor(hash);
}

async function deleteDownload(hash) {
  if (!confirm('Remove this from your downloads list? The file itself will be kept.')) return;
 
  try {
    const res = await fetch(`${apiBase()}/torrent?torrent_hash=${encodeURIComponent(hash)}&delete_files=false`, {
      method: 'DELETE'
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      alert(err.detail || `Couldn't remove it (${res.status})`);
      return;
    }
  } catch {
    alert(`Couldn't reach the backend at ${apiBase()}`);
    return;
  }
 
  const ws = activeSockets.get(hash);
  if (ws) { ws.close(); activeSockets.delete(hash); }
  completedHashes.delete(hash);
 
  Downloads._items = Downloads._items.filter(i => i.hash !== hash);
  localStorage.setItem('pyflix.downloads', JSON.stringify(Downloads._items));
 
  renderDownloadsList();
  updateBadges();
}


function renderDownloadsList() {
  const list = document.getElementById('downloadsListEl');
  list.innerHTML = '';

  if (Downloads._items.length === 0) {
    list.innerHTML = '<p class="downloads-empty">Nothing downloading yet.</p>';
    return;
  }

  Downloads._items.forEach(({ hash, title }) => {
    const card = document.createElement('div');
    card.className = 'stack-card download-card';
    card.id = `dl-${hash}`;
    card.innerHTML = `
      <div class="d-head">
        <span class="d-title">${escapeHtml(title)}</span>
        <div class="d-wrapper">
          <button class="btn-play hidden">
            <img src="icons/icons8-play-64.png" class="rail-icons">
            Play
          </button>
          <button class="btn-trash" title="Remove">
              <svg class="trash-icon" viewBox="0 0 32 32">
                  <path d="M 11 2 L 11 4 L 21 4 L 21 2 L 11 2 z M 4 6 L 4 8 L 28 8 L 28 6 L 4 6 z M 7.9921875 9.875 L 6.0078125 10.125 C 6.0078125 10.125 7 18.074074 7 27 L 7 28 L 25 28 L 25 27 C 25 18.074074 25.992188 10.125 25.992188 10.125 L 24.007812 9.875 C 24.007812 9.875 23.120303 17.398914 23.042969 26 L 8.9570312 26 C 8.8796974 17.398914 7.9921875 9.875 7.9921875 9.875 z M 12.986328 10.835938 L 11.013672 11.164062 C 11.013672 11.164062 12 17.111111 12 23 L 14 23 C 14 16.888889 12.986328 10.835936 12.986328 10.835938 z M 19.013672 10.835938 C 19.013672 10.835938 18 16.888889 18 23 L 20 23 C 20 17.111111 20.986328 11.164064 20.986328 11.164062 L 19.013672 10.835938 z"/>
              </svg>
          </button>
        </div>

      </div>
      <div class="download-bar"><div class="download-bar-fill" style="width:0%"></div></div>
      <div class="d-meta"><span class="d-state">connecting…</span><span class="d-speed"></span></div>
    `;
    card.querySelector('.btn-play').addEventListener('click', () => playTorrent(hash, title));
    card.querySelector('.btn-trash').addEventListener('click', () => deleteDownload(hash));
    list.appendChild(card);
    if (!activeSockets.has(hash)) openSocketFor(hash);
  });
}

function openSocketFor(hash) {
  const card = document.getElementById(`dl-${hash}`);
  const ws = new WebSocket(`${wsBase()}/ws/status?torrent_hash=${encodeURIComponent(hash)}`);
  activeSockets.set(hash, ws);

  ws.onmessage = (event) => {
    const status = JSON.parse(event.data);
    const c = document.getElementById(`dl-${hash}`);
    if (!c) return;

    if (status.error) {
      c.classList.add('errored');
      c.querySelector('.d-state').textContent = 'error';
      let errEl = c.querySelector('.d-error');
      if (!errEl) { errEl = document.createElement('div'); errEl.className = 'd-error'; c.appendChild(errEl); }
      errEl.textContent = status.error;
      return;
    }

    c.querySelector('.download-bar-fill').style.width = `${status.progress}%`;
    c.querySelector('.d-state').textContent = `${status.state} — ${status.progress}%`;
    c.querySelector('.d-speed').textContent = status.dlspeed_kb > 0 ? `${status.dlspeed_kb} KB/s` : '';

    if (status.progress >= 100) {
      c.querySelector('.btn-play').classList.remove('hidden');
      if (!completedHashes.has(hash)) {
        const titleEl = c.querySelector('.d-title');
        notify('Download complete', titleEl ? titleEl.textContent : 'Your download has finished');
      }
      completedHashes.add(hash);
    }
  };

  ws.onerror = () => {
    const c = document.getElementById(`dl-${hash}`);
    if (c) { c.classList.add('errored'); c.querySelector('.d-state').textContent = 'connection lost'; }
  };
  ws.onclose = () => activeSockets.delete(hash);
}

async function playTorrent(hash, title) {
  if (Settings.get('playerMode') === 'system') {
    let path;
    try {
      const res = await fetch(`${apiBase()}/torrent/file?torrent_hash=${encodeURIComponent(hash)}`);
      if (!res.ok) { alert('Could not locate the downloaded file.'); return; }
      ({ path } = await res.json());
    } catch (err) {
      console.error('[playTorrent] backend fetch failed:', err);
      alert(`Couldn't reach the backend at ${apiBase()}`);
      return;
    }

    // Deliberately a separate try/catch, not nested inside the one above -
    // a failure here (e.g. no default app for this file type) must never
    // get mislabeled as a backend connectivity problem.
    try {
      await window.pyflixNative.playFile(path);
    } catch (err) {
      console.error('[playTorrent] system player launch failed:', err);
      alert(`Couldn't open with the system player: ${err.message || err}`);
    }
    return;
  }

  try {
    const completedList = Downloads._items.filter(i => completedHashes.has(i.hash));
    const queue = await Promise.all(completedList.map(async (i) => {
      const res = await fetch(`${apiBase()}/torrent/file?torrent_hash=${encodeURIComponent(i.hash)}`);
      if (!res.ok) return null;
      const { path } = await res.json();
      return { hash: i.hash, title: i.title, path };
    }));
    const validQueue = queue.filter(Boolean);
    const queueIdx = validQueue.findIndex(i => i.hash === hash);
    const chosen = validQueue[queueIdx] || { hash, title, path: null };

    if (!chosen.path) {
      const res = await fetch(`${apiBase()}/torrent/file?torrent_hash=${encodeURIComponent(hash)}`);
      if (!res.ok) { alert('Could not locate the downloaded file.'); return; }
      chosen.path = (await res.json()).path;
    }

    window.PyFlixPlayer.open({ path: chosen.path, title: chosen.title, hash: chosen.hash, queueList: validQueue, queueIdx: Math.max(queueIdx, 0) });
  } catch {
    alert(`Couldn't reach the backend at ${apiBase()}`);
  }
}

// ══════════════════════════════════════════════════════════════════════
// DISCOVER (trending/popular rows, movies + TV, plus a personalized row)
// ══════════════════════════════════════════════════════════════════════
const DISCOVER_ROWS = [
  { title: 'Trending Movies',    category: 'trending', media_type: 'movie' },
  { title: 'Trending TV Shows',  category: 'trending', media_type: 'tv' },
  { title: 'Popular Movies',     category: 'popular',  media_type: 'movie' },
  { title: 'Popular TV Shows',   category: 'popular',  media_type: 'tv' },
];

document.getElementById('resFilter').addEventListener('click', (e) => {
  const btn = e.target.closest('.seg');
  if (!btn) return;
  document.querySelectorAll('#resFilter .seg').forEach(b => b.classList.toggle('active', b === btn));
  // Note: /browse only returns TMDB metadata, not per-title torrent
  // availability, so there's no real resolution data to filter Discover
  // by yet — this toggle is visual-only for now (matches the mockup's
  // layout; wiring it up would need a Jackett lookup per poster, which
  // isn't something the backend does for a browse-grid today).
});

function pickRecommendationSeed() {
  // Most recently saved item that has a tmdbId (Saved.toggle uses
  // unshift, so index 0 is the most recent). Movies and TV-episode saves
  // both flow through the same Saved list; season/episode being set is
  // the signal it came from a TV search rather than a movie.
  const seed = Saved._items.find(i => i.tmdbId);
  if (!seed) return null;
  return {
    title: seed.title,
    tmdbId: seed.tmdbId,
    media_type: (seed.season != null || seed.episode != null) ? 'tv' : 'movie'
  };
}

async function fetchDiscoverRow(row) {
  try {
    const params = new URLSearchParams({ category: row.category, media_type: row.media_type });
    if (row.tmdb_id) params.set('tmdb_id', row.tmdb_id);
    const res = await fetch(`${apiBase()}/browse?${params.toString()}`);
    if (!res.ok) return null;
    const data = await res.json();
    return data.items || [];
  } catch {
    return null;
  }
}

async function runDiscover() {
  const container = document.getElementById('discoverRows');
  const msg = document.getElementById('discoverMessage');
  hide(msg);
  container.innerHTML = '';

  const rows = [...DISCOVER_ROWS];
  const seed = pickRecommendationSeed();
  if (seed) {
    rows.push({
      title: `Because you liked ${seed.title}`,
      category: 'recommendations',
      media_type: seed.media_type,
      tmdb_id: seed.tmdbId
    });
  }

  // Fetch every row concurrently - sequential fetches here would mean one
  // slow/failed category delays or blocks everything else on the page.
  const results = await Promise.all(rows.map(fetchDiscoverRow));

  let anySucceeded = false;
  results.forEach((items, i) => {
    if (items && items.length) {
      anySucceeded = true;
      container.appendChild(renderDiscoverRow(rows[i].title, items));
    }
  });

  if (!anySucceeded) {
    showMessage(msg, "Couldn't load Discover — check your internet connection and try again", true);
  }
}

const ROW_ARROW_SVG = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"></polyline></svg>`;

function renderDiscoverRow(title, items) {
  const section = document.createElement('div');
  section.className = 'discover-row';

  const heading = document.createElement('h2');
  heading.className = 'discover-row-title';
  heading.textContent = title;

  const wrap = document.createElement('div');
  wrap.className = 'poster-row-wrap';

  const row = document.createElement('div');
  row.className = 'poster-row';
  items.forEach(item => row.appendChild(renderPosterCard(item)));

  const leftBtn = document.createElement('button');
  leftBtn.className = 'row-arrow row-arrow-left disabled';
  leftBtn.setAttribute('aria-label', 'Scroll left');
  leftBtn.innerHTML = ROW_ARROW_SVG;

  const rightBtn = document.createElement('button');
  rightBtn.className = 'row-arrow row-arrow-right';
  rightBtn.setAttribute('aria-label', 'Scroll right');
  rightBtn.innerHTML = ROW_ARROW_SVG;

  const updateArrows = () => {
    leftBtn.classList.toggle('disabled', row.scrollLeft <= 4);
    rightBtn.classList.toggle('disabled', row.scrollLeft >= row.scrollWidth - row.clientWidth - 4);
  };

  leftBtn.addEventListener('click', () => row.scrollBy({ left: -row.clientWidth * 0.85, behavior: 'smooth' }));
  rightBtn.addEventListener('click', () => row.scrollBy({ left: row.clientWidth * 0.85, behavior: 'smooth' }));
  row.addEventListener('scroll', updateArrows);

  wrap.appendChild(leftBtn);
  wrap.appendChild(row);
  wrap.appendChild(rightBtn);
  section.appendChild(heading);
  section.appendChild(wrap);

  // scrollWidth/clientWidth aren't accurate until the row is laid out and
  // in the document - defer the initial check a frame.
  requestAnimationFrame(updateArrows);

  return section;
}

function renderPosterCard(item) {
  const card = document.createElement('div');
  card.className = 'poster-card';
  const isSaved = Saved.has(`discover-${item.id}`);
  const poster = item.poster_url ? `<img src="${item.poster_url}" alt="" loading="lazy" />` : `<div class="poster-fallback">${escapeHtml(item.title)}</div>`;
  card.innerHTML = `
    <div class="poster-thumb">
      ${poster}
      ${item.rating ? `<div class="poster-rating">★ ${item.rating.toFixed(1)}</div>` : ''}
    </div>
    <div class="poster-title-row">
      <div>
        <div class="t">${escapeHtml(item.title)}</div>
        <div class="y">${item.year || ''}</div>
      </div>
      <button class="bookmark-btn ${isSaved ? 'bookmarked' : ''}">
        <img src="icons/${isSaved ? 'icons8-bookmark-96.png' : 'icons8-bookmark-96II.png'}"
        class="poster-bookmark"
        alt="Bookmark">
      </button>
    </div>
  `;
  // console.log(img.getAttribute("src"));
  card.querySelector('.poster-thumb').addEventListener('click', () => {
    goToView('home');
    document.getElementById('searchQuery').value = item.title;
    runSearch(item.title);
  });
  card.querySelector('.bookmark-btn').addEventListener('click', (e) => {
      e.stopPropagation();
  
      const btn = e.currentTarget;
      const img = btn.querySelector('.poster-bookmark');
      const wasSaved = btn.classList.contains('bookmarked');
  
      Saved.toggle({
          key: `discover-${item.id}`,
          title: item.title,
          year: item.year,
          rating: item.rating,
          poster_url: item.poster_url,
          resolution: null,
          magnet: null,
          link: null,
          sourceTitle: item.title,
          season: null,
          episode: null,
          tmdbId: item.id
      });
  
      if (!wasSaved) {
          btn.classList.add('bookmarked');
  
          img.src = `icons/icons8-bookmark-48.apng.png${Date.now()}`;
  
          setTimeout(() => {
              img.src = 'icons/icons8-bookmark-96.png';
          }, 500); // Adjust to your GIF's duration
      } else {
          btn.classList.remove('bookmarked');
          img.src = 'icons/icons8-bookmark-96II.png';
      }
  });
  return card;
}
const toggle = document.getElementById("playerModeToggle");
const buttons = toggle.querySelectorAll(".seg");

buttons.forEach(btn => {
    btn.addEventListener("click", () => {
        buttons.forEach(b => b.classList.remove("active"));
        btn.classList.add("active");

        toggle.classList.toggle(
            "system",
            btn.dataset.value === "system"
        );
    });
});
// ══════════════════════════════════════════════════════════════════════
// Small helpers
// ══════════════════════════════════════════════════════════════════════
function hide(el) { el.classList.add('hidden'); }
function showMessage(el, text, isError) {
  el.textContent = text;
  el.classList.remove('hidden');
  el.classList.toggle('error', !!isError);
}
function pad(n) { return String(n).padStart(2, '0'); }
function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str == null ? '' : String(str);
  return div.innerHTML;
}
function updateBadges() {
  const savedBadge = document.getElementById('savedBadge');
  const downloadsBadge = document.getElementById('downloadsBadge');
  const savedCount = Saved._items.length;
  const activeCount = Downloads._items.length;
  savedBadge.textContent = savedCount;
  savedBadge.classList.toggle('hidden', savedCount === 0);
  downloadsBadge.textContent = activeCount;
  downloadsBadge.classList.toggle('hidden', activeCount === 0);
}

// ══════════════════════════════════════════════════════════════════════
// INIT
// ══════════════════════════════════════════════════════════════════════
Settings.load();
applyTheme(Settings.get('theme'));
renderThemeGrid();
populateSettingsForm();
wireSettingsForm();

Saved.load();
renderSaved();

Downloads.load();
renderDownloadsList();

updateBadges();
runDiscover();