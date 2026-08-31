window.PyFlixPlayer = (function () {
  const overlay = document.getElementById('playerOverlay');
  const video = document.getElementById('videoEl');
  const controls = document.getElementById('playerControls');
  const centerHint = document.getElementById('playerCenterHint');
  const seekBar = document.getElementById('seekBar');
  const timeDisplay = document.getElementById('timeDisplay');
  const volumeBar = document.getElementById('volumeBar');
  const speedSelect = document.getElementById('speedSelect');
  const subDelayDisplay = document.getElementById('subDelayDisplay');
  const shortcutsOverlay = document.getElementById('shortcutsOverlay');
  const playerTitle = document.getElementById('playerTitle');

  const btnPlayPause = document.getElementById('btnPlayPause');
  const btnSkipBack = document.getElementById('btnSkipBack');
  const btnSkipFwd = document.getElementById('btnSkipFwd');
  const btnPrev = document.getElementById('btnPrev');
  const btnNext = document.getElementById('btnNext');
  const btnSubtitle = document.getElementById('btnSubtitle');
  const btnVolume = document.getElementById('btnVolume');
  const btnPip = document.getElementById('btnPip');
  const btnFullscreen = document.getElementById('btnFullscreen');
  const btnShortcuts = document.getElementById('btnShortcuts');
  const playerClose = document.getElementById('playerClose');

  let currentHash = null;
  let currentPath = null;
  let subtitleDelayMs = 0;
  let subtitleTrackEl = null;
  let subtitlesEnabled = true;
  let hideTimer = null;
  let silentAudioCheckTimer = null;
  let isSeeking = false;
  let queue = [];       // [{hash, title, path}] — built by renderer.js from completed downloads
  let queueIndex = -1;

  function prefsKey(hash) { return `pyflix.playerPrefs.${hash}`; }
  function loadPrefs(hash) {
    try { return JSON.parse(localStorage.getItem(prefsKey(hash)) || '{}'); }
    catch { return {}; }
  }
  function savePrefs(hash, patch) {
    if (!hash) return;
    localStorage.setItem(prefsKey(hash), JSON.stringify({ ...loadPrefs(hash), ...patch }));
  }

  function fmtTime(sec) {
    if (!isFinite(sec) || sec < 0) return '0:00';
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = Math.floor(sec % 60);
    return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
  }

  function showHint(text) {
    centerHint.textContent = text;
    centerHint.classList.add('show');
    clearTimeout(showHint._t);
    showHint._t = setTimeout(() => centerHint.classList.remove('show'), 700);
  }

  // ── Fullscreen hover: show controls on movement, hide after idle ────────
  function resetHideTimer() {
    controls.classList.remove('hide-ui');
    overlay.style.cursor = '';
    clearTimeout(hideTimer);
    if (!video.paused) {
      hideTimer = setTimeout(() => {
        controls.classList.add('hide-ui');
        overlay.style.cursor = 'none';
      }, 3000);
    }
  }
  function attemptLoadSubtitle(path) {
    if (subtitleTrackEl) { video.removeChild(subtitleTrackEl); subtitleTrackEl = null; }

    const lastDot = path.lastIndexOf('.');
    const base = lastDot > -1 ? path.slice(0, lastDot) : path;
    const lang = (window.Settings ? Settings.get('subtitleLanguage') : 'en') || 'en';
    const guessPath = `${base}.${lang}.srt`;

    const track = document.createElement('track');
    track.kind = 'subtitles';
    track.label = lang;
    track.srclang = lang;
    track.src = `file://${guessPath.replace(/\\/g, '/')}`;
    track.default = true;
    video.appendChild(track);
    subtitleTrackEl = track;
    track.addEventListener('load', () => {
      if (!track.track) return;
      track.track.mode = subtitlesEnabled ? 'showing' : 'hidden';
      // Cues load with their original, unshifted timing - apply whatever
      // delay was saved for this file so the displayed "+Xms" actually
      // matches what's happening, instead of only taking effect the next
      // time the person presses [ or ].
      if (subtitleDelayMs && track.track.cues) {
        Array.from(track.track.cues).forEach(cue => {
          cue.startTime += subtitleDelayMs / 1000;
          cue.endTime += subtitleDelayMs / 1000;
        });
      }
    });
  }

  // ── Open / close ──────────────────────────────────────────────────────────
  function open({ path, title, hash, queueList, queueIdx }) {
    currentHash = hash;
    currentPath = path;
    playerTitle.textContent = title || '';
    overlay.classList.remove('hidden');
    shortcutsOverlay.classList.add('hidden');

    if (queueList) { queue = queueList; queueIndex = queueIdx; }
    btnPrev.style.opacity = queueIndex > 0 ? '1' : '0.35';
    btnNext.style.opacity = queueIndex < queue.length - 1 ? '1' : '0.35';

    const prefs = loadPrefs(hash);
    subtitleDelayMs = prefs.subtitleDelay || 0;
    subDelayDisplay.textContent = `${subtitleDelayMs}ms`;

    video.src = `file://${path.replace(/\\/g, '/')}`;
    attemptLoadSubtitle(path);
    if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});

    speedSelect.value = prefs.speed || 1;
    video.playbackRate = prefs.speed || 1;
    const vol = prefs.volume != null ? prefs.volume : 100;
    volumeBar.value = vol;
    video.volume = vol / 100;
    video.muted = false;
    btnVolume.textContent = '🔊';

    video.addEventListener('loadedmetadata', function onMeta() {
      video.removeEventListener('loadedmetadata', onMeta);
      if (prefs.position && prefs.position < video.duration - 5) {
        video.currentTime = prefs.position;
        showHint(`Resumed at ${fmtTime(prefs.position)}`);
      }
      video.play().catch(() => {});
      silentAudioCheckTimer = setTimeout(checkForSilentAudioFailure, 2000);
    });

    // Codec failure (stock Chromium often can't decode HEVC/x265, which a
    // lot of releases use) — silently hand off to the system player rather
    // than showing a broken in-app player.
    video.addEventListener('error', onVideoError, { once: true });

    document.addEventListener('keydown', onKeydown);
    overlay.addEventListener('mousemove', resetHideTimer);
    resetHideTimer();
  }
  // ── Real audio-signal detection (Web Audio analyser) ─────────────────────
  // Track-metadata checks (audioTracks.length, webkitAudioDecodedByteCount)
  // are unreliable: Chromium's demuxer often reports an audio track as
  // PRESENT even when it can't actually decode its codec (the common
  // AC-3/DTS-in-MKV case) - track presence and decode success aren't the
  // same thing. Tapping the actual decoded signal via an AnalyserNode
  // answers "is sound actually coming out" directly, regardless of what
  // track metadata claims. Built once for the shared <video> element's
  // lifetime - MediaElementSourceNode can only be created once per element.
  let audioAnalyser = null;
  let audioDataArray = null;
  let audioCtx = null;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    audioCtx = new AudioCtx();
    const source = audioCtx.createMediaElementSource(video);
    audioAnalyser = audioCtx.createAnalyser();
    audioAnalyser.fftSize = 256;
    audioDataArray = new Uint8Array(audioAnalyser.frequencyBinCount);
    // Must route back to destination, or tapping the signal here would
    // silence normal playback for files that work fine.
    source.connect(audioAnalyser);
    audioAnalyser.connect(audioCtx.destination);
  } catch (e) {
    console.warn('[player] Web Audio analysis unavailable, falling back to track-metadata detection:', e);
  }

  function hasAudibleSignal() {
    if (!audioAnalyser || !audioDataArray) return null; // setup failed - unknown, not "silent"
    audioAnalyser.getByteFrequencyData(audioDataArray);
    return audioDataArray.some(v => v > 0);
  }

  function checkForSilentAudioFailure() {
    if (video.paused || video.currentTime < 1) return;

    const signal = hasAudibleSignal();
    if (signal === false) { onVideoError(); return; }
    if (signal !== null) return; // Web Audio confirmed real signal - genuinely fine

    // Web Audio setup failed entirely (very rare) - fall back to the old
    // metadata check as a last resort, better than no check at all.
    const hasAudioTracksApi = 'audioTracks' in video;
    const noTracksReported = hasAudioTracksApi && video.audioTracks.length === 0;
    const zeroBytesDecoded = typeof video.webkitAudioDecodedByteCount === 'number' && video.webkitAudioDecodedByteCount === 0;
    if (noTracksReported || (!hasAudioTracksApi && zeroBytesDecoded)) {
      onVideoError();
    }
  }

  function onVideoError() {
    const path = currentPath;
    close({ skipSave: true });
    if (window.pyflixNative && path) {
      window.pyflixNative.playFile(path).catch((err) => {
        alert(`Couldn't open with the system player: ${err.message || err}`);
      });
    }
  }

  function close({ skipSave } = {}) {
    if (!skipSave && currentHash && video.duration) {
      savePrefs(currentHash, {
        position: video.currentTime,
        subtitleDelay: subtitleDelayMs,
        speed: video.playbackRate,
        volume: Math.round(video.volume * 100)
      });
    }
    video.pause();
    video.removeEventListener('error', onVideoError);
    video.removeAttribute('src');
    video.load();
    overlay.classList.add('hidden');
    document.removeEventListener('keydown', onKeydown);
    overlay.removeEventListener('mousemove', resetHideTimer);
    clearTimeout(hideTimer);
    clearTimeout(silentAudioCheckTimer);
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  }

  // ── Core controls ─────────────────────────────────────────────────────────
  function togglePlay() {
    if (video.paused) { video.play(); } else { video.pause(); }
    resetHideTimer();
  }

  function seekBy(sec) {
    if (!isFinite(video.duration)) return;
    video.currentTime = Math.max(0, Math.min(video.duration, video.currentTime + sec));
    showHint(sec > 0 ? `+${sec}s` : `${sec}s`);
    resetHideTimer();
  }

  function volumeBy(delta) {
    const v = Math.max(0, Math.min(100, Math.round(video.volume * 100) + delta));
    video.volume = v / 100;
    video.muted = false;
    volumeBar.value = v;
    showHint(`Volume ${v}%`);
  }

  function toggleMute() {
    video.muted = !video.muted;
    btnVolume.textContent = video.muted ? '🔇' : '🔊';
    showHint(video.muted ? 'Muted' : 'Unmuted');
  }

  function toggleSubtitles() {
    subtitlesEnabled = !subtitlesEnabled;
    btnSubtitle.classList.toggle('active', subtitlesEnabled);
    const track = video.textTracks[0];
    if (track) track.mode = subtitlesEnabled ? 'showing' : 'hidden';
    showHint(subtitlesEnabled ? 'Subtitles on' : 'Subtitles off');
  }

  function adjustSubDelay(deltaMs) {
    subtitleDelayMs += deltaMs;
    subDelayDisplay.textContent = `${subtitleDelayMs}ms`;
    // No native "global offset" API for <track> cues — shift every
    // currently-loaded cue's start/end directly instead.
    const track = video.textTracks[0];
    if (track && track.cues) {
      Array.from(track.cues).forEach(cue => {
        cue.startTime += deltaMs / 1000;
        cue.endTime += deltaMs / 1000;
      });
    }
    showHint(`Subtitle delay: ${subtitleDelayMs > 0 ? '+' : ''}${subtitleDelayMs}ms`);
  }

  function toggleFullscreen() {
    if (document.fullscreenElement) document.exitFullscreen();
    else overlay.requestFullscreen().catch(() => {});
  }

  function togglePip() {
    if (document.pictureInPictureElement) {
      document.exitPictureInPicture();
    } else if (document.pictureInPictureEnabled) {
      video.requestPictureInPicture().catch(() => {});
    }
  }

  function playAt(index) {
    if (index < 0 || index >= queue.length) return;
    const item = queue[index];
    if (!item || !item.path) return;
    close({ skipSave: false });
    open({ path: item.path, title: item.title, hash: item.hash, queueList: queue, queueIdx: index });
  }

  // ── VLC-inspired keybindings ─────────────────────────────────────────────
  // Not a full VLC keymap (VLC has many obscure bindings) — this covers the
  // iconic, muscle-memory ones (space/arrows/F/M) plus this player's own
  // features, all listed in the '?' shortcuts panel.
  function onKeydown(e) {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;

    switch (e.key) {
      case ' ': e.preventDefault(); togglePlay(); break;
      case 'ArrowRight': seekBy(10); break;
      case 'ArrowLeft': seekBy(-10); break;
      case 'ArrowUp': e.preventDefault(); volumeBy(5); break;
      case 'ArrowDown': e.preventDefault(); volumeBy(-5); break;
      case 'f': case 'F': toggleFullscreen(); break;
      case 'm': case 'M': toggleMute(); break;
      case 'c': case 'C': toggleSubtitles(); break;
      case '[': adjustSubDelay(-100); break;
      case ']': adjustSubDelay(100); break;
      case 'n': case 'N': playAt(queueIndex + 1); break;
      case 'b': case 'B': playAt(queueIndex - 1); break;
      case 'P': if (e.shiftKey) togglePip(); break;
      case 'Escape':
        if (document.fullscreenElement) document.exitFullscreen();
        else close();
        break;
      case '?': shortcutsOverlay.classList.toggle('hidden'); break;
    }
  }

  // ── Button wiring (mirrors the keybindings above) ────────────────────────
  btnPlayPause.addEventListener('click', togglePlay);
  btnSkipBack.addEventListener('click', () => seekBy(-10));
  btnSkipFwd.addEventListener('click', () => seekBy(10));
  btnPrev.addEventListener('click', () => playAt(queueIndex - 1));
  btnNext.addEventListener('click', () => playAt(queueIndex + 1));
  btnSubtitle.addEventListener('click', toggleSubtitles);
  btnVolume.addEventListener('click', toggleMute);
  btnPip.addEventListener('click', togglePip);
  btnFullscreen.addEventListener('click', toggleFullscreen);
  btnShortcuts.addEventListener('click', () => shortcutsOverlay.classList.toggle('hidden'));
  playerClose.addEventListener('click', () => close());

  seekBar.addEventListener('input', () => {
    isSeeking = true;
    if (isFinite(video.duration)) video.currentTime = (seekBar.value / 100) * video.duration;
  });
  seekBar.addEventListener('change', () => { isSeeking = false; });
  video.addEventListener('timeupdate', () => {
    if (video.duration && !isSeeking) seekBar.value = (video.currentTime / video.duration) * 100;
    timeDisplay.textContent = `${fmtTime(video.currentTime)} / ${fmtTime(video.duration)}`;
  });
  video.addEventListener('play', () => { btnPlayPause.textContent = '⏸'; resetHideTimer(); });
  video.addEventListener('pause', () => {
    btnPlayPause.textContent = '▶';
    controls.classList.remove('hide-ui');
    overlay.style.cursor = '';
    clearTimeout(hideTimer);
  });
  video.addEventListener('ended', () => playAt(queueIndex + 1));

  volumeBar.addEventListener('input', () => { video.volume = volumeBar.value / 100; video.muted = false; });
  speedSelect.addEventListener('change', () => { video.playbackRate = parseFloat(speedSelect.value); });

  return { open, close };
})();