// ══════════════════════════════════════════════════════════════════════
// SETTINGS (persisted preferences)
// ══════════════════════════════════════════════════════════════════════
const DEFAULT_SETTINGS = {
  sequentialDownloading: true,
  seedAfterCompletion: false,
  downloadPath: '',
  desktopNotifications: false,      // real — notifies when a download finishes
  defaultQuality: '',               // real — prefills the resolution filter
  autoDownloadSubtitles: false,     // real — drives fetch_subtitles on /download
  subtitleLanguage: 'en'            // real — drives subtitle_language on /download
};
const API_BASE = 'http://127.0.0.1:8000/api';

const Settings = {
  _data: null,
  load() {
    try {
      this._data = { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem('pyflix.settings') || '{}') };
    } catch {
      this._data = { ...DEFAULT_SETTINGS };
    }
    delete this._data.backendUrl;
    return this._data;
  },
  get(key) { return this._data ? this._data[key] : DEFAULT_SETTINGS[key]; },
  set(key, value) {
    this._data[key] = value;
    localStorage.setItem('pyflix.settings', JSON.stringify(this._data));
  },
  all() { return this._data; }
};

function apiBase() { return API_BASE; }
function wsBase() { return apiBase().replace(/^http/, 'ws'); }

function friendlyErrorMessage(error, { operation = 'complete this action', status = null } = {}) {
  const raw = typeof error === 'string' ? error : (error?.message || '');
  const message = raw.toLowerCase();
  status = status || error?.status || null;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return 'You appear to be offline. Check your internet connection and try again.';
  }
  if (message.includes("qbittorrent isn't connected to the internet")) {
    return 'qBittorrent is running but cannot reach peers online. Check the PC’s internet connection, then retry the download.';
  }
  if (message.includes('jackett')) {
    return 'PyFlix could not connect to Jackett. Check that Jackett is running, then verify its address and API key in Settings → Services.';
  }
  if (message.includes('indexer') && (message.includes('unavailable') || message.includes('timed out'))) {
    return 'Jackett is reachable, but one or more indexers did not respond. Check your internet connection and the indexers in Jackett.';
  }
  if (message.includes('qbittorrent') || message.includes('qbit')) {
    return 'PyFlix could not connect to qBittorrent. Check that its Web UI is enabled and verify the address and login in Settings → Services.';
  }
  if (message.includes('internet') || message.includes('metadata lookup') || message.includes('tmdb') || message.includes('network')) {
    return 'PyFlix could not reach an online service. Check your internet connection and try again.';
  }
  if (message.includes('could not extract a title') || message.includes('could not parse the search query')) {
    return 'PyFlix could not identify that title. Try searching with the movie or show name.';
  }
  if (message.includes('no magnet or link')) {
    return 'This result does not have a usable download link. Try another result.';
  }
  if (raw === 'Failed to fetch' || error?.name === 'TypeError' || message.includes('backend')) {
    return `PyFlix could not reach its backend at ${apiBase()}. Start PyFlix services and try again.`;
  }
  if (status === 400 || status === 422) return raw || 'Check the entered information and try again.';
  return `Something unexpected happened while trying to ${operation}. Please open Guide → Contact support.`;
}

async function apiErrorFromResponse(response, fallback = 'Request failed') {
  try {
    const data = await response.json();
    const error = new Error(data.detail || fallback);
    error.status = response.status;
    return error;
  } catch {
    const error = new Error(fallback);
    error.status = response.status;
    return error;
  }
}

// Electron's renderer supports the standard Web Notification API directly.
function notify(title, body) {
  if (!Settings.get('desktopNotifications')) return;
  if (typeof Notification === 'undefined') return;
  if (Notification.permission === 'granted') {
    new Notification(title, { body });
  } else if (Notification.permission === 'default') {
    Notification.requestPermission().then(permission => {
      if (permission === 'granted') new Notification(title, { body });
    });
  }
}

function populateSettingsForm() {
  const s = Settings.all();
  document.querySelectorAll('[data-setting]').forEach(el => {
    const key = el.dataset.setting;
    if (el.type === 'checkbox') el.checked = !!s[key];
    else el.value = s[key];
  });
  document.getElementById('downloadPath').value = Settings.get('downloadPath') || '';
}

function setConnectionsStatus(text, state = '') {
  const status = document.getElementById('connectionsStatus');
  status.textContent = text;
  if (state) status.dataset.state = state;
  else delete status.dataset.state;
}

async function loadConnectionSettings() {
  try {
    const response = await fetch(`${apiBase()}/settings/connections`);
    if (!response.ok) throw new Error('Could not load connection settings.');
    const data = await response.json();
    document.getElementById('jackettUrl').value = data.jackett_url || 'http://localhost:9117';
    document.getElementById('jackettApiKey').placeholder = data.jackett_api_key_configured ? 'Saved' : 'Enter Jackett API key';
    document.getElementById('qbHost').value = data.qb_host || 'http://localhost:8080';
    document.getElementById('qbUsername').value = data.qb_username || '';
    document.getElementById('qbPassword').placeholder = data.qb_password_configured ? 'Saved' : 'Enter Web UI password';
  } catch (error) {
    setConnectionsStatus('Backend unavailable. Start PyFlix services, then reload Settings.', 'error');
  }
}

function wireConnectionSettings() {
  const saveButton = document.getElementById('saveConnectionsBtn');
  const testButton = document.getElementById('testConnectionsBtn');
  saveButton.addEventListener('click', async () => {
    saveButton.disabled = true;
    setConnectionsStatus('Saving…');
    try {
      const response = await fetch(`${apiBase()}/settings/connections`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jackett_url: document.getElementById('jackettUrl').value.trim(),
          jackett_api_key: document.getElementById('jackettApiKey').value,
          qb_host: document.getElementById('qbHost').value.trim(),
          qb_username: document.getElementById('qbUsername').value.trim(),
          qb_password: document.getElementById('qbPassword').value
        })
      });
      const data = await response.json();
      if (!response.ok) {
        const error = new Error(data.detail || 'Could not save connection settings.');
        error.status = response.status;
        throw error;
      }
      document.getElementById('jackettApiKey').value = '';
      document.getElementById('qbPassword').value = '';
      document.getElementById('jackettApiKey').placeholder = 'Saved — enter a new key to replace it';
      document.getElementById('qbPassword').placeholder = 'Saved — leave blank to keep it';
      setConnectionsStatus('Connections saved.', 'success');
    } catch (error) {
      setConnectionsStatus(friendlyErrorMessage(error, { operation: 'save connection settings' }), 'error');
    } finally {
      saveButton.disabled = false;
    }
  });

  testButton.addEventListener('click', async () => {
    testButton.disabled = true;
    setConnectionsStatus('Testing connections…');
    try {
      const response = await fetch(`${apiBase()}/settings/connections/test`, { method: 'POST' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail || 'Connection test failed.');
      const failures = [];
      if (!data.jackett) failures.push(friendlyErrorMessage(`Jackett: ${data.errors?.jackett || 'unavailable'}`));
      if (!data.qbittorrent) failures.push(friendlyErrorMessage(`qBittorrent: ${data.errors?.qbittorrent || 'unavailable'}`));
      if (failures.length) setConnectionsStatus(failures.join(' '), 'error');
      else setConnectionsStatus('Jackett and qBittorrent are connected.', 'success');
    } catch (error) {
      setConnectionsStatus(friendlyErrorMessage(error, { operation: 'test service connections' }), 'error');
    } finally {
      testButton.disabled = false;
    }
  });
}

function wireSettingsForm() {
  document.querySelectorAll('[data-setting]').forEach(el => {
    el.addEventListener('change', () => {
      const key = el.dataset.setting;
      Settings.set(key, el.type === 'checkbox' ? el.checked : el.value);
    });
  });

  document.getElementById('chooseDownloadFolderBtn').addEventListener('click', async () => {
    try {
      const path = await window.pyflixNative.chooseDownloadFolder(Settings.get('downloadPath'));
      if (path) {
        Settings.set('downloadPath', path);
        document.getElementById('downloadPath').value = path;
      }
    } catch (error) {
      console.error('Could not choose download folder:', error);
      showAppAlert('Could not open the folder picker.', 'Folder picker unavailable');
    }
  });
  document.getElementById('resetDownloadFolderBtn').addEventListener('click', () => {
    Settings.set('downloadPath', '');
    document.getElementById('downloadPath').value = '';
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

function wireCustomSelects() {
  const selects = [...document.querySelectorAll('[data-custom-select]')];
  const close = (wrapper, restoreFocus = false) => {
    const trigger = wrapper.querySelector('.custom-select-trigger');
    const menu = wrapper.querySelector('.custom-select-menu');
    trigger.setAttribute('aria-expanded', 'false');
    menu.hidden = true;
    if (restoreFocus) trigger.focus();
  };
  const closeOthers = except => selects.forEach(wrapper => {
    if (wrapper !== except) close(wrapper);
  });

  selects.forEach(wrapper => {
    const select = wrapper.querySelector('select');
    const trigger = wrapper.querySelector('.custom-select-trigger');
    const value = wrapper.querySelector('.custom-select-value');
    const menu = wrapper.querySelector('.custom-select-menu');

    select.tabIndex = -1;
    menu.id = `${select.id}Options`;
    trigger.setAttribute('aria-controls', menu.id);
    [...select.options].forEach(option => {
      const item = document.createElement('button');
      item.type = 'button';
      item.className = 'custom-select-option';
      item.setAttribute('role', 'option');
      item.dataset.value = option.value;
      item.innerHTML = `<span>${escapeHtml(option.textContent)}</span><span class="custom-select-check" aria-hidden="true">✓</span>`;
      item.addEventListener('click', () => {
        select.value = option.value;
        select.dispatchEvent(new Event('change', { bubbles: true }));
        sync();
        close(wrapper, true);
      });
      menu.append(item);
    });

    function sync() {
      const selected = [...select.options].find(option => option.value === select.value) || select.options[0];
      value.textContent = selected?.textContent || '';
      menu.querySelectorAll('.custom-select-option').forEach(item => {
        const isSelected = item.dataset.value === select.value;
        item.setAttribute('aria-selected', String(isSelected));
        item.classList.toggle('is-selected', isSelected);
      });
    }
    sync();
    select.addEventListener('change', sync);

    const open = (focusSelected = false) => {
      closeOthers(wrapper);
      menu.hidden = false;
      trigger.setAttribute('aria-expanded', 'true');
      if (focusSelected) (menu.querySelector('[aria-selected="true"]') || menu.firstElementChild)?.focus();
    };
    trigger.addEventListener('click', () => {
      if (trigger.getAttribute('aria-expanded') === 'true') close(wrapper);
      else open();
    });
    trigger.addEventListener('keydown', event => {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(event.key)) {
        event.preventDefault();
        open(true);
      }
    });
    menu.addEventListener('keydown', event => {
      const options = [...menu.querySelectorAll('.custom-select-option')];
      const current = options.indexOf(document.activeElement);
      let next = null;
      if (event.key === 'ArrowDown') next = options[(current + 1) % options.length];
      if (event.key === 'ArrowUp') next = options[(current - 1 + options.length) % options.length];
      if (event.key === 'Home') next = options[0];
      if (event.key === 'End') next = options.at(-1);
      if (next) { event.preventDefault(); next.focus(); }
      if (event.key === 'Escape') { event.preventDefault(); close(wrapper, true); }
      if (event.key === 'Tab') close(wrapper);
    });
  });

  document.addEventListener('pointerdown', event => {
    selects.forEach(wrapper => { if (!wrapper.contains(event.target)) close(wrapper); });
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
    if (btn.dataset.view === 'discover') {
      requestAnimationFrame(() => document.querySelectorAll('.poster-row').forEach(row => row.updateArrows?.()));
      if (!discoverHasLoaded) runDiscover();
    }
    if (btn.dataset.view === 'home') loadHomePopular();
  });
});

function setSidebarCollapsed(collapsed) {
  const app = document.querySelector('.app');
  const toggle = document.getElementById('sidebarToggle');
  app.classList.toggle('sidebar-collapsed', collapsed);
  const label = collapsed ? 'Expand sidebar' : 'Collapse';
  toggle.setAttribute('aria-label', label);
  toggle.title = label;
  toggle.querySelector('.rail-label').textContent = label;
  localStorage.setItem('pyflix.sidebarCollapsed', String(collapsed));
}

document.getElementById('sidebarToggle').addEventListener('click', () => {
  setSidebarCollapsed(!document.querySelector('.app').classList.contains('sidebar-collapsed'));
});
document.getElementById('supportLink').addEventListener('click', event => {
  event.preventDefault();
  window.pyflixNative.openSupportPage();
});
setSidebarCollapsed(localStorage.getItem('pyflix.sidebarCollapsed') === 'true');

function goToView(name) {
  document.querySelector(`.rail-btn[data-view="${name}"]`)?.click();
}

// ══════════════════════════════════════════════════════════════════════
// SEARCH (Home)
// ══════════════════════════════════════════════════════════════════════
let lastSearchResponse = null;

const searchForm = document.getElementById('searchForm');
const showBanner = document.getElementById('showBanner');
const searchResults = document.getElementById('searchResults');
const searchQuery = document.getElementById('searchQuery');
const homePopular = document.getElementById('homePopular');
const searchProgress = document.getElementById('searchProgress');
const searchProgressLabel = document.getElementById('searchProgressLabel');
const searchProgressFill = document.getElementById('searchProgressFill');

let appDialogResolver = null;
let appDialogReturnFocus = null;

function showAppDialog({ title = 'PyFlix', message = '', confirmLabel = 'Got it', cancelLabel = '', tone = 'info' } = {}) {
  if (appDialogResolver) settleAppDialog(false);
  const backdrop = document.getElementById('appDialogBackdrop');
  const dialog = document.getElementById('appDialog');
  document.getElementById('appDialogTitle').textContent = title;
  document.getElementById('appDialogMessage').textContent = message;
  const primary = document.getElementById('appDialogPrimary');
  const cancel = document.getElementById('appDialogCancel');
  primary.textContent = confirmLabel;
  cancel.textContent = cancelLabel || 'Cancel';
  cancel.classList.toggle('hidden', !cancelLabel);
  dialog.dataset.tone = tone;
  appDialogReturnFocus = document.activeElement;
  backdrop.classList.remove('hidden');

  return new Promise(resolve => {
    appDialogResolver = resolve;
    primary.focus();
  });
}

function settleAppDialog(confirmed) {
  const backdrop = document.getElementById('appDialogBackdrop');
  if (backdrop.classList.contains('hidden')) return;
  backdrop.classList.add('hidden');
  const resolve = appDialogResolver;
  appDialogResolver = null;
  if (resolve) resolve(confirmed);
  if (appDialogReturnFocus instanceof HTMLElement) appDialogReturnFocus.focus();
  appDialogReturnFocus = null;
}

function showAppAlert(message, title = 'PyFlix') {
  void showAppDialog({ title, message, confirmLabel: 'Got it' });
}

function showAppConfirm(message, title = 'Please confirm', confirmLabel = 'Continue') {
  return showAppDialog({ title, message, confirmLabel, cancelLabel: 'Cancel', tone: 'confirm' });
}

document.getElementById('appDialogPrimary').addEventListener('click', () => settleAppDialog(true));
document.getElementById('appDialogCancel').addEventListener('click', () => settleAppDialog(false));
document.getElementById('appDialogBackdrop').addEventListener('click', event => {
  if (event.target === event.currentTarget && !document.getElementById('appDialogCancel').classList.contains('hidden')) settleAppDialog(false);
});
document.addEventListener('keydown', event => {
  if (document.getElementById('appDialogBackdrop').classList.contains('hidden')) return;
  if (event.key === 'Escape') {
    event.preventDefault();
    settleAppDialog(false);
  } else if (event.key === 'Tab') {
    const cancel = document.getElementById('appDialogCancel');
    const primary = document.getElementById('appDialogPrimary');
    if (cancel.classList.contains('hidden')) {
      event.preventDefault();
      primary.focus();
    } else if (event.shiftKey && document.activeElement === cancel) {
      event.preventDefault();
      primary.focus();
    } else if (!event.shiftKey && document.activeElement === primary) {
      event.preventDefault();
      cancel.focus();
    }
  }
});

function setSearchProgress(message, progress = null, state = 'loading') {
  const indeterminate = progress === null && state === 'loading';
  searchProgress.classList.remove('hidden', 'is-indeterminate', 'is-done', 'is-error');
  searchProgress.classList.toggle('is-indeterminate', indeterminate);
  searchProgress.classList.toggle('is-done', state === 'done');
  searchProgress.classList.toggle('is-error', state === 'error');
  searchProgressLabel.textContent = message;
  const percent = progress === null ? (state === 'error' ? 0 : 32) : Math.max(0, Math.min(100, progress));
  searchProgressFill.style.width = `${percent}%`;
}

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
  hide(searchProgress);
  hide(showBanner);
  homePopular.classList.remove('hidden');
  loadHomePopular();
});

async function runSearch(query) {
  if (activeSearchController) activeSearchController.abort();
  const controller = new AbortController();
  activeSearchController = controller;
  hide(homePopular);
  hide(showBanner);
  searchResults.replaceChildren();
  let indexerProgress = null;
  setSearchProgress('Looking up title details…');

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
      setSearchProgress(friendlyErrorMessage(event.message || 'Search failed.', { operation: 'search' }), null, 'error');
      completed = true;
    } else if (event.type === 'progress') {
      indexerProgress = event.total ? Math.round((event.completed / event.total) * 100) : 0;
      setSearchProgress(`Searched ${event.completed} of ${event.total} indexers…`, indexerProgress);
    } else if (event.data) {
      lastSearchResponse = event.data;
      renderSearchResponse(event.data);
      if (event.type === 'metadata') {
        setSearchProgress('Searching indexers…');
      } else if (event.type === 'results') {
        setSearchProgress(event.data.message || 'Searching remaining indexers…', indexerProgress);
      } else if (event.type === 'complete') {
        const already = event.data.already_downloading;
        const message = already
          ? `Already downloading: ${already.name} (${already.state}, ${already.progress}%)`
          : (event.data.message || `Found ${(event.data.results || []).length} results`);
        setSearchProgress(message, 100, 'done');
        completed = true;
      }
    }
  };

  try {
    let res = await fetch(`${apiBase()}/search/stream`, options);
    if (res.status === 404) {
      res = await fetch(`${apiBase()}/search`, options);
      if (!res.ok) throw await apiErrorFromResponse(res, 'Search failed');
      handleEvent({ type: 'complete', data: await res.json() });
      return;
    }
    if (!res.ok) throw await apiErrorFromResponse(res, 'Search failed');
    if (!res.body) throw new Error('Search response was empty');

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
      searchResults.replaceChildren();
      setSearchProgress('Search ended before all results arrived.', null, 'error');
    }
  } catch (error) {
    if (controller.signal.aborted) return;
    searchResults.innerHTML = '';
    setSearchProgress(friendlyErrorMessage(error, { operation: 'search' }), null, 'error');
    console.error(`Search failed. Check the backend at ${apiBase()}.`, error);
  } finally {
    if (activeSearchController === controller) activeSearchController = null;
  }
}

function renderSearchResponse(data) {
  if (data.already_downloading) {
    const d = data.already_downloading;
    if (d.hash) trackDownload(d.hash, d.name, data.show?.poster_url);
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
      <button class="bookmark-btn ${isSaved ? 'bookmarked' : ''}" type="button"
        title="${isSaved ? 'Remove bookmark' : 'Bookmark'} ${escapeHtml(r.title)}"
        aria-label="${isSaved ? 'Remove bookmark' : 'Bookmark'} ${escapeHtml(r.title)}"
        aria-pressed="${isSaved}">
        ${LIBRARY_ICONS.bookmark}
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
    const btn = e.currentTarget;
    const saved = !btn.classList.contains('bookmarked');
    btn.classList.toggle('bookmarked', saved);
    btn.setAttribute('aria-pressed', String(saved));
    btn.setAttribute('aria-label', `${saved ? 'Remove bookmark' : 'Bookmark'} ${r.title}`);
    btn.title = `${saved ? 'Remove bookmark' : 'Bookmark'} ${r.title}`;
    btn.classList.remove('bookmark-pop');
    void btn.offsetWidth;
    btn.classList.add('bookmark-pop');
    btn.addEventListener('animationend', () => btn.classList.remove('bookmark-pop'), { once: true });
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
    save_path: Settings.get('downloadPath') || null,
    size_gb: result.size_gb || null,
    fallback_candidates: [],
    season: q.season || null,
    episode: q.episode || null,
    tmdb_id: show.id || null,
    fetch_subtitles: Settings.get('autoDownloadSubtitles'),
    subtitle_language: Settings.get('subtitleLanguage'),
    sequential_download: Settings.get('sequentialDownloading'),
    seed_after_completion: Settings.get('seedAfterCompletion')
  };

  try {
    const res = await fetch(`${apiBase()}/download`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    const data = await res.json().catch(() => ({}));

    if (!res.ok) {
      showAppAlert(friendlyErrorMessage(data.detail || `Download failed (${res.status})`, { operation: 'start the download', status: res.status }), 'Download failed');
      return;
    }

    buttonEl.textContent = 'Downloading…';
    if (data.torrent_hash) trackDownload(data.torrent_hash, result.title, show.poster_url);
    goToView('downloads');
  } catch (error) {
    showAppAlert(friendlyErrorMessage(error, { operation: 'start the download' }), 'Download failed');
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
  play: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="m8 4 12 8-12 8z"/></svg>`,
  pause: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M8 5v14M16 5v14"/></svg>`
};

function renderLibraryEmpty(list, kind) {
  const bookmarks = kind === 'bookmarks';
  list.innerHTML = `
    <div class="library-empty">
      <div class="library-empty-icon" aria-hidden="true">${bookmarks ? LIBRARY_ICONS.bookmark : LIBRARY_ICONS.download}</div>
      <h2>${bookmarks ? 'No bookmarks yet' : 'No downloads yet'}</h2>
      <p>${bookmarks ? 'Save a title to find it here later.' : 'Your transfers will appear here.'}</p>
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
        save_path: Settings.get('downloadPath') || null, size_gb: item.size_gb || null, fallback_candidates: [],
        season: item.season, episode: item.episode, tmdb_id: item.tmdbId,
        fetch_subtitles: Settings.get('autoDownloadSubtitles'),
        subtitle_language: Settings.get('subtitleLanguage'),
        sequential_download: Settings.get('sequentialDownloading'),
        seed_after_completion: Settings.get('seedAfterCompletion')
      })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { showAppAlert(friendlyErrorMessage(data.detail || `Download failed (${res.status})`, { operation: 'start the download', status: res.status }), 'Download failed'); return; }
    if (data.torrent_hash) trackDownload(data.torrent_hash, item.title, item.poster_url);
    goToView('downloads');
  } catch (error) {
    showAppAlert(friendlyErrorMessage(error, { operation: 'start the download' }), 'Download failed');
  } finally {
    buttonEl.disabled = false;
    buttonEl.innerHTML = originalMarkup;
  }
}

// ══════════════════════════════════════════════════════════════════════
// DOWNLOADS (live progress via WebSocket)
// ══════════════════════════════════════════════════════════════════════
const Downloads = {
  _items: [], // { hash, title, poster_url }
  load() {
    try { this._items = JSON.parse(localStorage.getItem('pyflix.downloads') || '[]'); }
    catch { this._items = []; }
    return this._items;
  },
  add(hash, title, poster_url = null) {
    const existing = this._items.find(i => i.hash === hash);
    if (existing) {
      if (poster_url && !existing.poster_url) {
        existing.poster_url = poster_url;
        localStorage.setItem('pyflix.downloads', JSON.stringify(this._items));
      }
      return;
    }
    this._items.unshift({ hash, title, poster_url });
    localStorage.setItem('pyflix.downloads', JSON.stringify(this._items));
    updateBadges();
  }
};

const activeSockets = new Map();
const downloadStatuses = new Map();

const completedHashes = new Set();

function trackDownload(hash, title, poster_url = null) {
  Downloads.add(hash, title, poster_url);
  renderDownloadsList();
}

async function deleteDownload(hash) {
  if (!await showAppConfirm('Remove this from your downloads list? The file itself will be kept.', 'Remove download', 'Remove')) return;
 
  try {
    const res = await fetch(`${apiBase()}/torrent?torrent_hash=${encodeURIComponent(hash)}&delete_files=false`, {
      method: 'DELETE'
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      showAppAlert(friendlyErrorMessage(err.detail || `Couldn't remove the file (${res.status})`, { operation: 'remove the download', status: res.status }), 'Could not remove download');
      return;
    }
  } catch (error) {
    showAppAlert(friendlyErrorMessage(error, { operation: 'remove the download' }), 'Could not remove download');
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

  Downloads._items.forEach(({ hash, title, poster_url }) => {
    const card = document.createElement('article');
    card.className = 'stack-card download-card';
    card.id = `dl-${hash}`;
    card.innerHTML = `
      <div class="d-thumb">
        <span class="d-thumb-fallback" aria-hidden="true">${LIBRARY_ICONS.download}</span>
        ${poster_url ? `<img src="${escapeHtml(poster_url)}" alt="" loading="lazy">` : ''}
      </div>
      <div class="d-main">
        <div class="d-head">
          <div class="d-title-block">
            <h3 class="d-title">${escapeHtml(title)}</h3>
            <span class="d-state">Connecting…</span>
          </div>
          <div class="stack-actions d-actions">
            <button class="btn-toggle-download" type="button" aria-label="Pause download" title="Pause download">${LIBRARY_ICONS.pause} Pause</button>
            <button class="btn-play hidden" type="button">${LIBRARY_ICONS.play} Play</button>
            <button class="btn-trash" type="button" title="Remove transfer" aria-label="Remove transfer">${LIBRARY_ICONS.trash}</button>
          </div>
        </div>
        <div class="download-bar" role="progressbar" aria-label="Download progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">
          <div class="download-bar-fill"></div>
        </div>
        <div class="d-meta">
          <div class="d-stats">
            <span class="d-speed">Waiting for status…</span>
            <span class="d-eta">ETA —</span>
          </div>
          <span class="d-percent">0%</span>
        </div>
      </div>
    `;
    const poster = card.querySelector('.d-thumb img');
    if (poster) poster.addEventListener('error', () => poster.remove(), { once: true });
    card.querySelector('.btn-play').addEventListener('click', () => playTorrent(hash, title));
    card.querySelector('.btn-toggle-download').addEventListener('click', e => {
      setDownloadPaused(hash, e.currentTarget.dataset.paused !== 'true', e.currentTarget);
    });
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
    metaDL: 'Loading metadata', pausedDL: 'Paused', stoppedDL: 'Paused', forcedDL: 'Downloading',
    uploading: 'Seeding', stalledUP: 'Completed', queuedUP: 'Completed', pausedUP: 'Completed', stoppedUP: 'Completed',
    forcedUP: 'Seeding', checkingDL: 'Checking files', checkingUP: 'Checking files',
    moving: 'Moving files', missingFiles: 'Missing files', error: 'Error'
  };
  return labels[state] || (state ? state.replace(/([a-z])([A-Z])/g, '$1 $2') : 'Connecting…');
}

function formatEta(etaSeconds, progress, state) {
  if (progress >= 100) return 'Completed';
  if (['pausedDL', 'stoppedDL', 'paused', 'stopped'].includes(state)) return 'Paused';
  if (etaSeconds == null) return 'ETA unavailable';
  const seconds = Number(etaSeconds);
  if (!Number.isFinite(seconds) || seconds < 0 || seconds >= 8640000) return 'ETA unavailable';
  if (seconds < 60) return 'Less than a minute';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hr ${minutes % 60} min`;
  const days = Math.floor(hours / 24);
  return `${days} d ${hours % 24} hr`;
}

async function setDownloadPaused(hash, paused, button) {
  button.disabled = true;
  button.setAttribute('aria-busy', 'true');
  try {
    const res = await fetch(`${apiBase()}/torrent/pause?torrent_hash=${encodeURIComponent(hash)}&paused=${paused}`, { method: 'POST' });
    if (!res.ok) throw await apiErrorFromResponse(res, `Download control failed (${res.status})`);

    const current = downloadStatuses.get(hash);
    if (current && !current.error) {
      current.state = paused ? 'pausedDL' : 'downloading';
      updateDownloadCard(document.getElementById(`dl-${hash}`), current);
    } else {
      button.dataset.paused = String(paused);
      button.setAttribute('aria-label', `${paused ? 'Resume' : 'Pause'} download`);
      button.title = `${paused ? 'Resume' : 'Pause'} download`;
      button.innerHTML = `${paused ? LIBRARY_ICONS.play : LIBRARY_ICONS.pause} ${paused ? 'Resume' : 'Pause'}`;
    }
  } catch (err) {
    showAppAlert(friendlyErrorMessage(err, { operation: 'change download status' }), 'Download control failed');
  } finally {
    button.disabled = false;
    button.removeAttribute('aria-busy');
  }
}

function updateDownloadCard(card, status) {
  if (!card) return;
  if (status.error) {
    card.classList.add('errored');
    const bar = card.querySelector('.download-bar');
    bar.removeAttribute('aria-valuenow');
    bar.setAttribute('aria-valuetext', 'Progress unavailable');
    card.querySelector('.d-state').textContent = 'Unavailable';
    card.querySelector('.d-speed').textContent = '';
    card.querySelector('.d-eta').classList.add('hidden');
    card.querySelector('.d-percent').textContent = '';
    let error = card.querySelector('.d-error');
    if (!error) {
      error = document.createElement('div');
      error.className = 'd-error';
      card.querySelector('.d-main').appendChild(error);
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
  const noEta = progress >= 100 || status.state === 'missingFiles';
  const eta = card.querySelector('.d-eta');
  eta.classList.toggle('hidden', noEta);
  if (!noEta) eta.textContent = formatEta(status.eta_seconds, progress, status.state);
  const speed = Number(status.dlspeed_kb) || 0;
  card.querySelector('.d-speed').textContent = speed >= 1024 ? `${(speed / 1024).toFixed(1)} MB/s` : speed > 0 ? `${speed} KB/s` : '';
  const pauseButton = card.querySelector('.btn-toggle-download');
  const paused = ['pausedDL', 'stoppedDL', 'paused', 'stopped'].includes(status.state);
  pauseButton.dataset.paused = String(paused);
  pauseButton.classList.toggle('hidden', progress >= 100);
  pauseButton.setAttribute('aria-label', `${paused ? 'Resume' : 'Pause'} download`);
  pauseButton.title = `${paused ? 'Resume' : 'Pause'} download`;
  pauseButton.innerHTML = `${paused ? LIBRARY_ICONS.play : LIBRARY_ICONS.pause} ${paused ? 'Resume' : 'Pause'}`;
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
  let filePath;
  try {
    const res = await fetch(`${apiBase()}/torrent/file?torrent_hash=${encodeURIComponent(hash)}`);
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      const detail = data.detail || `Could not locate the downloaded file for ${title}.`;
      showAppAlert(res.status === 404 ? detail : friendlyErrorMessage(detail, { operation: 'open the downloaded file', status: res.status }), res.status === 404 ? 'File not found' : 'Could not open file');
      return;
    }
    ({ path: filePath } = await res.json());
  } catch (err) {
    console.error('[playTorrent] backend file lookup failed:', err);
    showAppAlert(friendlyErrorMessage(err, { operation: 'open the downloaded file' }), 'Could not open file');
    return;
  }

  try {
    await window.pyflixNative.openFile(filePath);
  } catch (err) {
    console.error('[playTorrent] default media app failed to open file:', err);
    showAppAlert(`Couldn't open ${title} with your default media app. Check which app is set to open video files.\n\n${err.message || err}`, 'Could not open file');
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
  grid.replaceChildren(...Array.from({ length: 4 }, () => {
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
    grid.replaceChildren(...picks.slice(0, 4).map(renderHomePopularCard));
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
document.getElementById('discoverReloadBtn').addEventListener('click', runDiscover);

let discoverHasLoaded = false;
let discoverIsLoading = false;

async function runDiscover() {
  if (discoverIsLoading) return;
  discoverIsLoading = true;
  const container = document.getElementById('discoverRows');
  const msg = document.getElementById('discoverMessage');
  const reloadButton = document.getElementById('discoverReloadBtn');
  reloadButton.disabled = true;
  reloadButton.classList.add('is-loading');
  reloadButton.querySelector('span').textContent = 'Loading';
  reloadButton.setAttribute('aria-label', 'Loading Discover');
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

  const pendingRows = rows.map(row => {
    const placeholder = renderDiscoverLoadingRow(row.title);
    container.appendChild(placeholder);
    return { row, placeholder };
  });

  // Keep each row visible as a skeleton until its own request finishes so a
  // slow category never leaves the whole page blank or blocks faster rows.
  try {
    let anySucceeded = false;
    await Promise.all(pendingRows.map(async ({ row, placeholder }) => {
      const items = await fetchDiscoverRow(row);
      if (items && items.length) {
        anySucceeded = true;
        placeholder.replaceWith(renderDiscoverRow(row.title, items));
      } else {
        placeholder.remove();
      }
    }));

    if (!anySucceeded) {
      showMessage(msg, 'Could not load Discover. Check your internet connection or TMDB settings and try again. If it keeps failing, open Guide → Contact support.', true);
    } else {
      discoverHasLoaded = true;
    }
  } finally {
    discoverIsLoading = false;
    reloadButton.disabled = false;
    reloadButton.classList.remove('is-loading');
    reloadButton.querySelector('span').textContent = 'Reload';
    reloadButton.setAttribute('aria-label', 'Reload Discover');
  }
}

function renderDiscoverLoadingRow(title) {
  const section = document.createElement('section');
  section.className = 'discover-row discover-loading-row';
  section.setAttribute('aria-hidden', 'true');

  const heading = document.createElement('h2');
  heading.className = 'discover-row-title';
  heading.textContent = title;

  const row = document.createElement('div');
  row.className = 'discover-skeleton-row';
  for (let index = 0; index < 6; index += 1) {
    const card = document.createElement('div');
    card.className = 'discover-skeleton-card';
    card.innerHTML = '<div class="discover-skeleton-poster"></div><div class="discover-skeleton-line"></div><div class="discover-skeleton-line short"></div>';
    row.appendChild(card);
  }

  section.append(heading, row);
  return section;
}

const ROW_ARROW_SVG = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"></polyline></svg>`;

function scrollDiscoverRow(row, direction) {
  row.scrollBy({ left: direction * row.clientWidth * 0.82, behavior: 'smooth' });
}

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
  items.forEach((item, index) => {
    const card = renderPosterCard(item);
    card.classList.add('discover-poster-card');
    card.style.setProperty('--card-index', Math.min(index, 7));
    card.addEventListener('animationend', () => card.classList.remove('discover-poster-card'), { once: true });
    row.appendChild(card);
  });

  const leftBtn = document.createElement('button');
  leftBtn.className = 'row-arrow liquid-glass-surface row-arrow-left disabled';
  leftBtn.setAttribute('aria-label', 'Scroll left');
  leftBtn.innerHTML = ROW_ARROW_SVG;

  const rightBtn = document.createElement('button');
  rightBtn.className = 'row-arrow liquid-glass-surface row-arrow-right';
  rightBtn.setAttribute('aria-label', 'Scroll right');
  rightBtn.innerHTML = ROW_ARROW_SVG;

  const updateArrows = () => {
    const atStart = row.scrollLeft <= 4;
    const atEnd = row.scrollLeft >= row.scrollWidth - row.clientWidth - 4;
    leftBtn.disabled = atStart;
    rightBtn.disabled = atEnd;
    leftBtn.classList.toggle('disabled', atStart);
    rightBtn.classList.toggle('disabled', atEnd);
  };

  leftBtn.addEventListener('click', () => scrollDiscoverRow(row, -1));
  rightBtn.addEventListener('click', () => scrollDiscoverRow(row, 1));
  row.addEventListener('scroll', updateArrows);
  row.updateArrows = updateArrows;

  wrap.appendChild(leftBtn);
  wrap.appendChild(row);
  wrap.appendChild(rightBtn);
  section.appendChild(heading);
  section.appendChild(wrap);

  // scrollWidth/clientWidth aren't accurate until the row is laid out and
  // in the document - defer the initial check a frame.
  requestAnimationFrame(updateArrows);
  const arrowResizeObserver = new ResizeObserver(updateArrows);
  arrowResizeObserver.observe(row);
  arrowResizeObserver.observe(wrap);

  return section;
}

function renderPosterCard(item) {
  const card = document.createElement('div');
  card.className = 'poster-card';
  const isSaved = Saved.has(`discover-${item.id}`);
  const poster = item.poster_url ? `<img src="${item.poster_url}" alt="" loading="lazy" decoding="async" />` : `<div class="poster-fallback">${escapeHtml(item.title)}</div>`;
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
      <button class="bookmark-btn ${isSaved ? 'bookmarked' : ''}" type="button"
        aria-label="${isSaved ? 'Remove bookmark' : 'Bookmark'} ${escapeHtml(item.title)}" aria-pressed="${isSaved}">
        ${LIBRARY_ICONS.bookmark}
      </button>
    </div>
  `;
  card.querySelector('.poster-thumb').addEventListener('click', () => {
    goToView('home');
    document.getElementById('searchQuery').value = item.title;
    runSearch(item.title);
  });
  card.querySelector('.bookmark-btn').addEventListener('click', (e) => {
    e.stopPropagation();
    const btn = e.currentTarget;
    const saved = !btn.classList.contains('bookmarked');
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

    btn.classList.toggle('bookmarked', saved);
    btn.setAttribute('aria-pressed', String(saved));
    btn.setAttribute('aria-label', `${saved ? 'Remove bookmark' : 'Bookmark'} ${item.title}`);
    btn.classList.remove('bookmark-pop');
    void btn.offsetWidth;
    btn.classList.add('bookmark-pop');
    btn.addEventListener('animationend', () => btn.classList.remove('bookmark-pop'), { once: true });
  });
  return card;
}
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
populateSettingsForm();
loadConnectionSettings();
wireCustomSelects();
wireSettingsForm();
wireConnectionSettings();

Saved.load();
renderSaved();

Downloads.load();
renderDownloadsList();

updateBadges();
loadHomePopular();
