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
    const changedView = !btn.classList.contains('active');
    document.querySelectorAll('.rail-btn').forEach(b => {
      b.classList.toggle('active', b === btn);
      if (b === btn) b.setAttribute('aria-current', 'page');
      else b.removeAttribute('aria-current');
    });
    document.querySelectorAll('.view').forEach(v => v.classList.toggle('active', v.dataset.view === btn.dataset.view));
    if (changedView) document.querySelector('.content').scrollTop = 0;
    if (btn.dataset.view === 'home') loadHomePopular();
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
const searchQuery = document.getElementById('searchQuery');
const homePopular = document.getElementById('homePopular');

searchForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const query = document.getElementById('searchQuery').value.trim();
  if (query) runSearch(query);
});

let activeSearchController = null;

searchQuery.addEventListener('input', () => {
  if (searchQuery.value.trim()) return;
  if (activeSearchController) activeSearchController.abort();
  activeSearchController = null;
  lastSearchResponse = null;
  searchResults.replaceChildren();
  hide(searchMessage);
  hide(showBanner);
  homePopular.classList.remove('hidden');
  loadHomePopular();
});

async function runSearch(query) {
  if (activeSearchController) activeSearchController.abort();
  const controller = new AbortController();
  activeSearchController = controller;
  hide(homePopular);
  hide(searchMessage);
  hide(showBanner);
  searchResults.innerHTML = `
    <div class="search-loading">
      <div class="loader"></div>
      <p>Searching torrents...</p>
    </div>
  `;

  const body = JSON.stringify({
    query,
    sort_by: 'seeders',
    resolution: Settings.get('defaultQuality') || null
  });
  const options = {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
    signal: controller.signal
  };
  let completed = false;
  const handleEvent = (event) => {
    if (controller.signal.aborted) return;
    if (event.type === 'error') {
      searchResults.innerHTML = '';
      showMessage(searchMessage, event.message || 'Search failed', true);
      completed = true;
    } else if (event.type === 'progress') {
      showMessage(searchMessage, `Searched ${event.completed} of ${event.total} indexers...`, false);
    } else if (event.data) {
      lastSearchResponse = event.data;
      renderSearchResponse(event.data);
      if (event.type === 'metadata') showMessage(searchMessage, 'Searching indexers...', false);
      if (event.type === 'complete') completed = true;
    }
  };

  try {
    let res = await fetch(`${apiBase()}/search/stream`, options);
    if (res.status === 404) {
      res = await fetch(`${apiBase()}/search`, options);
      if (!res.ok) throw new Error('Search failed');
      handleEvent({ type: 'complete', data: await res.json() });
      return;
    }
    if (!res.ok || !res.body) throw new Error('Search failed');

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    while (true) {
      const { value, done } = await reader.read();
      buffer += decoder.decode(value, { stream: !done });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';
      for (const line of lines) if (line.trim()) handleEvent(JSON.parse(line));
      if (done) break;
    }
    if (buffer.trim()) handleEvent(JSON.parse(buffer));
    if (!completed && !controller.signal.aborted) {
      showMessage(searchMessage, 'Search ended before all results arrived.', true);
    }
  } catch (error) {
    if (controller.signal.aborted) return;
    searchResults.innerHTML = '';
    showMessage(searchMessage, `Search failed. Check the backend at ${apiBase()}.`, true);
  } finally {
    if (activeSearchController === controller) activeSearchController = null;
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
    const poster = data.show.poster_url
      ? `<img src="${data.show.poster_url}" alt="" />`
      : `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
           <rect x="3" y="4" width="18" height="16" rx="2"/>
           <path d="M7 4v16M17 4v16M3 9h4M3 15h4M17 9h4M17 15h4"/>
         </svg>`;
    const epLine = data.episode
      ? `<p><strong>S${pad(data.episode.season)}E${pad(data.episode.episode)}</strong> — ${escapeHtml(data.episode.title || '')}</p>`
      : '';
    showBanner.innerHTML = `
      <div class="show-banner-poster" aria-hidden="true">${poster}</div>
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
      <div class="result-thumb" aria-hidden="true">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
          <rect x="3" y="4" width="18" height="16" rx="2"/>
          <path d="M7 4v16M17 4v16M3 9h4M3 15h4M17 9h4M17 15h4"/>
        </svg>
      </div>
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
  row.querySelector('.btn-get').addEventListener('click', (e) => downloadResult(r, e.currentTarget));
  return row;
}

async function downloadResult(result, buttonEl) {
  const originalMarkup = buttonEl.innerHTML;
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
      showMessage(searchMessage, data.detail || `Download failed (${res.status})`, true);
      return;
    }

    buttonEl.textContent = 'Downloading…';
    if (data.torrent_hash) trackDownload(data.torrent_hash, result.title);
    goToView('downloads');
  } catch {
    showMessage(searchMessage, `Couldn't reach the backend at ${apiBase()}`, true);
  } finally {
    buttonEl.disabled = false;
    buttonEl.innerHTML = originalMarkup;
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

const LIBRARY_ICONS = {
  bookmark: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M6 3h12v18l-6-4-6 4z"/></svg>`,
  download: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12m0 0 4-4m-4 4-4-4M4 17v3h16v-3"/></svg>`,
  search: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m16 16 5 5"/></svg>`,
  trash: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M9 7V4h6v3M7 7l1 13h8l1-13M10 10v7m4-7v7"/></svg>`,
  play: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="m8 4 12 8-12 8z"/></svg>`
};

function renderLibraryEmpty(list, kind) {
  const bookmarks = kind === 'bookmarks';
  list.innerHTML = `
    <div class="library-empty">
      <div class="library-empty-icon" aria-hidden="true">${bookmarks ? LIBRARY_ICONS.bookmark : LIBRARY_ICONS.download}</div>
      <h2>${bookmarks ? 'No bookmarks yet' : 'No downloads yet'}</h2>
      <p>${bookmarks ? 'Save a title from Search or Discover to find it here later.' : 'Choose a title in Search to start a download. Your transfers will appear here.'}</p>
      <button class="library-search" type="button">${LIBRARY_ICONS.search} Search titles</button>
    </div>
  `;
  list.querySelector('.library-search').addEventListener('click', () => {
    goToView('home');
    document.getElementById('searchQuery').focus();
  });
}

function renderSaved() {
  const list = document.getElementById('savedList');
  const items = Saved._items;
  document.getElementById('savedCount').textContent = `${items.length} title${items.length === 1 ? '' : 's'} bookmarked`;
  list.innerHTML = '';
  if (!items.length) {
    renderLibraryEmpty(list, 'bookmarks');
    return;
  }

  items.forEach(item => {
    const hasSource = Boolean(item.magnet || item.link);
    const card = document.createElement('article');
    card.className = 'stack-card saved-card';
    card.innerHTML = `
      <div class="stack-thumb" aria-hidden="true">
        ${LIBRARY_ICONS.bookmark}
        ${item.poster_url ? '<img alt="" loading="lazy">' : ''}
        ${item.resolution ? `<span class="res-tag">${escapeHtml(item.resolution)}</span>` : ''}
      </div>
      <div class="stack-info">
        <h3>${escapeHtml(item.title)}</h3>
        <div class="meta">${item.year ? escapeHtml(item.year) : ''}${item.rating ? ` <span class="stack-rating">★ ${Number(item.rating).toFixed(1)}</span>` : ''}</div>
      </div>
      <div class="stack-actions">
        <button class="btn-download" type="button">${hasSource ? LIBRARY_ICONS.download : LIBRARY_ICONS.search} ${hasSource ? 'Download' : 'Search'}</button>
        <button class="btn-trash" type="button" title="Remove bookmark" aria-label="Remove bookmark">${LIBRARY_ICONS.trash}</button>
      </div>
    `;
    const poster = card.querySelector('.stack-thumb img');
    if (poster) {
      poster.addEventListener('error', () => poster.remove(), { once: true });
      poster.src = item.poster_url;
    }
    const remove = card.querySelector('.btn-trash');
    remove.setAttribute('aria-label', `Remove bookmark: ${item.title}`);
    remove.addEventListener('click', () => Saved.remove(item.key));
    card.querySelector('.btn-download').addEventListener('click', e => downloadSavedItem(item, e.currentTarget));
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

  const originalMarkup = buttonEl.innerHTML;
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
    buttonEl.innerHTML = originalMarkup;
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
const downloadStatuses = new Map();

const completedHashes = new Set();

function trackDownload(hash, title) {
  Downloads.add(hash, title);
  renderDownloadsList();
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
  downloadStatuses.delete(hash);
  completedHashes.delete(hash);
 
  Downloads._items = Downloads._items.filter(i => i.hash !== hash);
  localStorage.setItem('pyflix.downloads', JSON.stringify(Downloads._items));
 
  renderDownloadsList();
  updateBadges();
}


function renderDownloadsList() {
  const list = document.getElementById('downloadsListEl');
  const count = Downloads._items.length;
  document.getElementById('downloadsCount').textContent = `${count} tracked transfer${count === 1 ? '' : 's'}`;
  list.innerHTML = '';
  if (!count) {
    renderLibraryEmpty(list, 'downloads');
    return;
  }

  Downloads._items.forEach(({ hash, title }) => {
    const card = document.createElement('article');
    card.className = 'stack-card download-card';
    card.id = `dl-${hash}`;
    card.innerHTML = `
      <div class="d-head">
        <h3 class="d-title">${escapeHtml(title)}</h3>
        <div class="stack-actions">
          <button class="btn-play hidden" type="button">${LIBRARY_ICONS.play} Play</button>
          <button class="btn-trash" type="button" title="Remove transfer" aria-label="Remove transfer">${LIBRARY_ICONS.trash}</button>
        </div>
      </div>
      <div class="download-bar" role="progressbar" aria-label="Download progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">
        <div class="download-bar-fill"></div>
      </div>
      <div class="d-meta">
        <span class="d-state">Connecting…</span>
        <span class="d-stats"><span class="d-speed"></span><span class="d-percent">0%</span></span>
      </div>
    `;
    card.querySelector('.btn-play').addEventListener('click', () => playTorrent(hash, title));
    const remove = card.querySelector('.btn-trash');
    remove.setAttribute('aria-label', `Remove transfer: ${title}`);
    remove.addEventListener('click', () => deleteDownload(hash));
    list.appendChild(card);
    if (downloadStatuses.has(hash)) updateDownloadCard(card, downloadStatuses.get(hash));
    if (!activeSockets.has(hash) && !(downloadStatuses.get(hash)?.progress >= 100)) openSocketFor(hash);
  });
}

function formatDownloadState(state) {
  const labels = {
    downloading: 'Downloading', stalledDL: 'Waiting for peers', queuedDL: 'Queued',
    metaDL: 'Loading metadata', pausedDL: 'Paused', forcedDL: 'Downloading',
    uploading: 'Seeding', stalledUP: 'Completed', queuedUP: 'Completed', pausedUP: 'Completed',
    forcedUP: 'Seeding', checkingDL: 'Checking files', checkingUP: 'Checking files',
    moving: 'Moving files', missingFiles: 'Missing files', error: 'Error'
  };
  return labels[state] || (state ? state.replace(/([a-z])([A-Z])/g, '$1 $2') : 'Connecting…');
}

function updateDownloadCard(card, status) {
  if (status.error) {
    card.classList.add('errored');
    const bar = card.querySelector('.download-bar');
    bar.removeAttribute('aria-valuenow');
    bar.setAttribute('aria-valuetext', 'Progress unavailable');
    card.querySelector('.d-state').textContent = 'Unavailable';
    card.querySelector('.d-speed').textContent = '';
    card.querySelector('.d-percent').textContent = '';
    let error = card.querySelector('.d-error');
    if (!error) {
      error = document.createElement('div');
      error.className = 'd-error';
      card.appendChild(error);
    }
    error.textContent = status.error;
    return;
  }
  card.classList.remove('errored');
  card.querySelector('.d-error')?.remove();
  const progress = Math.max(0, Math.min(100, Number(status.progress) || 0));
  const bar = card.querySelector('.download-bar');
  bar.removeAttribute('aria-valuetext');
  bar.setAttribute('aria-valuenow', String(progress));
  bar.querySelector('.download-bar-fill').style.width = `${progress}%`;
  card.querySelector('.d-state').textContent = progress >= 100 ? 'Completed' : formatDownloadState(status.state);
  card.querySelector('.d-percent').textContent = `${progress}%`;
  const speed = Number(status.dlspeed_kb) || 0;
  card.querySelector('.d-speed').textContent = speed >= 1024 ? `${(speed / 1024).toFixed(1)} MB/s` : speed > 0 ? `${speed} KB/s` : '';
  card.querySelector('.btn-play').classList.toggle('hidden', progress < 100);
}

function openSocketFor(hash) {
  if (activeSockets.has(hash)) return;
  const ws = new WebSocket(`${wsBase()}/ws/status?torrent_hash=${encodeURIComponent(hash)}`);
  activeSockets.set(hash, ws);

  ws.onmessage = event => {
    const status = JSON.parse(event.data);
    downloadStatuses.set(hash, status);
    const card = document.getElementById(`dl-${hash}`);
    if (card) updateDownloadCard(card, status);
    if (!status.error && status.progress >= 100 && !completedHashes.has(hash)) {
      notify('Download complete', card?.querySelector('.d-title')?.textContent || 'Your download has finished');
      completedHashes.add(hash);
    }
  };
  ws.onerror = () => {
    const status = { error: 'Connection lost' };
    downloadStatuses.set(hash, status);
    const card = document.getElementById(`dl-${hash}`);
    if (card) updateDownloadCard(card, status);
  };
  ws.onclose = () => {
    if (activeSockets.get(hash) === ws) activeSockets.delete(hash);
  };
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

const browseRequests = new Map();

function fetchDiscoverRow(row) {
  const params = new URLSearchParams({ category: row.category, media_type: row.media_type });
  if (row.tmdb_id) params.set('tmdb_id', row.tmdb_id);
  const url = `${apiBase()}/browse?${params.toString()}`;
  if (browseRequests.has(url)) return browseRequests.get(url);

  const request = (async () => {
    try {
      const res = await fetch(url);
      if (!res.ok) return null;
      const data = await res.json();
      return data.items || [];
    } catch {
      return null;
    }
  })().finally(() => browseRequests.delete(url));
  browseRequests.set(url, request);
  return request;
}

let homePopularSource = null;
let homePopularRequest = null;

function renderHomePopularCard(item) {
  const card = document.createElement('button');
  card.type = 'button';
  card.className = 'home-popular-card';
  card.setAttribute('aria-label', `Search for ${item.title}`);

  const thumb = document.createElement('span');
  thumb.className = 'home-popular-thumb';
  const image = document.createElement('img');
  image.alt = '';
  image.decoding = 'async';
  image.addEventListener('error', () => {
    thumb.classList.add('fallback');
    thumb.textContent = item.title;
  }, { once: true });
  image.src = item.poster_url;
  thumb.appendChild(image);

  const title = document.createElement('span');
  title.className = 'home-popular-name';
  title.textContent = item.title;
  card.append(thumb, title);
  if (item.year) {
    const year = document.createElement('span');
    year.className = 'home-popular-year';
    year.textContent = item.year;
    card.appendChild(year);
  }
  card.addEventListener('click', () => {
    searchQuery.value = item.title;
    runSearch(item.title);
  });
  return card;
}

function loadHomePopular() {
  const source = apiBase();
  if (homePopularSource === source || homePopularRequest?.source === source) return;

  const grid = document.getElementById('homePopularGrid');
  const message = document.getElementById('homePopularMessage');
  const retry = document.getElementById('homePopularRetry');
  const request = { source };
  homePopularSource = null;
  homePopularRequest = request;
  grid.setAttribute('aria-busy', 'true');
  grid.replaceChildren(...Array.from({ length: 3 }, () => {
    const placeholder = document.createElement('span');
    placeholder.className = 'home-popular-placeholder';
    placeholder.setAttribute('aria-hidden', 'true');
    return placeholder;
  }));
  message.textContent = 'Loading popular movies…';
  message.classList.remove('hidden');
  hide(retry);

  fetchDiscoverRow({ category: 'popular', media_type: 'movie' }).then(items => {
    if (homePopularRequest !== request) return;
    const unique = new Map();
    for (const item of items || []) {
      if (item.id && item.title && item.poster_url) unique.set(item.id, item);
    }
    const picks = [...unique.values()];
    for (let i = picks.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [picks[i], picks[j]] = [picks[j], picks[i]];
    }
    grid.replaceChildren(...picks.slice(0, 3).map(renderHomePopularCard));
    grid.setAttribute('aria-busy', 'false');
    if (picks.length) {
      homePopularSource = source;
      hide(message);
    } else {
      message.textContent = 'Popular movies are unavailable right now.';
      retry.classList.remove('hidden');
    }
  }).finally(() => {
    if (homePopularRequest === request) homePopularRequest = null;
  });
}

document.getElementById('homeSeeMore').addEventListener('click', () => goToView('discover'));
document.getElementById('homePopularRetry').addEventListener('click', loadHomePopular);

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
  el.querySelector('.message-text').textContent = text;
  el.classList.remove('hidden');
  el.classList.toggle('error', !!isError);
}
document.querySelectorAll('.msg-close').forEach(button => {
  button.addEventListener('click', () => hide(button.closest('.message')));
});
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
loadHomePopular();
runDiscover();
