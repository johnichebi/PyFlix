# PyFlix

> **Personal/team project — actively in development.** Interfaces, features, and internals here are still changing; some things described below (see Known Limitations) are deliberate placeholders, not finished behavior.

A local-first media app: search for a movie or show in plain English, get it matched against real metadata, find and rank actual torrents for it, download through qBittorrent, and watch it — all from one desktop app.

Built with a FastAPI backend and an Electron frontend.

## Screenshots

| Search | Discover |
|---|---|
| ![Search](screenshots/search.png) | ![Discover](screenshots/discover.png) |

| Saved | Downloads |
|---|---|
| ![Saved](screenshots/saved.png) | ![Downloads](screenshots/downloads.png) |

## How it works

```
User query → Groq (parse) → TMDB (metadata) → Jackett (torrent search) → qBittorrent (download) → OpenSubtitles (subtitles)
```

1. **Groq** turns a free-text query like `"Money Heist S01E06"` into a structured title/season/episode/type.
2. **TMDB** resolves that into real show/episode metadata (posters, overviews, ratings, IMDB IDs).
3. **Jackett** searches configured torrent indexers; results are regex-filtered against the parsed episode, then re-ranked by Groq using the confirmed metadata as ground truth.
4. **qBittorrent** receives the chosen torrent and handles the actual download.
5. **OpenSubtitles** is queried in the background once a download completes, scoped to the exact show via its IMDB ID.

## Features

- Natural-language search, with ambiguous-title detection (e.g. distinguishing same-named shows)
- Sort by seeders or quality; filter by resolution
- Poster art and ratings throughout (Search, Discover, Saved)
- Duplicate-download detection — won't re-run the whole pipeline for something already downloading
- Disk-space pre-check before handing a torrent to qBittorrent
- Live download progress over WebSocket
- Discover tab: trending/popular movies from TMDB
- Saved/bookmarks, with one-click download
- Automatic subtitle fetch (OpenSubtitles), correctly scoped by IMDB ID to avoid cross-matching same-named shows/remakes
- In-app video player — skip forward/back, subtitle auto-detect + toggle + delay, resume playback, next/prev track, Picture-in-Picture, auto-hiding controls in fullscreen, VLC-inspired keybindings — with an option to use your system's default player instead
- 8 color themes
- Settings: default quality, subtitle language, backend cache clearing, settings export

## Requirements

- Python 3.11+
- Node.js + npm
- [qBittorrent](https://www.qbittorrent.org/) with its Web UI enabled
- [Jackett](https://github.com/Jackett/Jackett) with at least one indexer configured
- API keys: [Groq](https://console.groq.com/), [TMDB](https://www.themoviedb.org/settings/api), and optionally [OpenSubtitles](https://www.opensubtitles.com/) for auto-subtitles

## Setup

### 1. qBittorrent
Tools → Options → Web UI → enable "Web User Interface (Remote control)". Note the port and credentials — they go in `.env` below. Bind the IP to `127.0.0.1` or `*`.

### 2. Jackett
Add and configure your indexers. Note Jackett's URL (usually `http://localhost:9117`) and its API key from the dashboard.

### 3. Backend
```bash
cd app
pip install -r requirements.txt
```

Create `app/.env`:
```env
GROQ_API_KEY=your_key_here
TMDB_API_KEY=your_key_here
JACKETT_API_KEY=your_key_here
JACKETT_URL=http://localhost:9117
QB_HOST=http://localhost:8080
QB_USERNAME=admin
QB_PASSWORD=adminadmin
OPENSUBTITLES_API_KEY=your_key_here
APP_HOST=0.0.0.0
APP_PORT=8000
```
`OPENSUBTITLES_API_KEY` is optional — subtitle auto-fetch just skips itself with a clear log message if it's blank.

Run it:
```bash
uvicorn app.main:app --reload
```

### 4. Frontend
```bash
cd pyflix_electron
npm install
npm start
```
Set the backend URL in Settings → Advanced if it's not the default `http://127.0.0.1:8000/api`.

## API reference

| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/api/search` | Full pipeline search — parse, match, find, rank torrents |
| GET | `/api/browse` | Trending/popular titles from TMDB |
| POST | `/api/download` | Add a torrent to qBittorrent |
| GET | `/api/status` | One-off torrent status by hash or title |
| WS | `/api/ws/status` | Live-pushed torrent status |
| DELETE | `/api/torrent` | Remove a torrent from qBittorrent |
| GET | `/api/torrent/file` | Resolve a completed torrent's file path (for playback) |
| POST | `/api/cache/clear` | Clear TMDB + Jackett caches |

## Player keyboard shortcuts

| Key | Action |
|---|---|
| `Space` | Play / pause |
| `←` / `→` | Seek −10s / +10s |
| `↑` / `↓` | Volume +5% / −5% |
| `F` | Fullscreen |
| `M` | Mute |
| `C` | Toggle subtitles |
| `[` / `]` | Subtitle delay −100ms / +100ms |
| `N` / `B` | Next / previous track |
| `Shift+P` | Picture-in-Picture |
| `Esc` | Close player / exit fullscreen |
| `?` | Toggle this shortcut panel |

## Known limitations

- **The in-app player can't decode every codec.** Chromium has no native AC3/DTS audio support (extremely common in torrent rips) and inconsistent HEVC/x265 support. Both cases are detected and silently fall back to opening the file in your system's default player instead of showing a broken player.
- **TMDB/Groq calls depend on your machine's own network path.** If either times out (proxy misconfiguration, firewall, DNS), the affected feature degrades to a clear error message rather than crashing — but that's not a substitute for actually having working connectivity to those APIs.
- **Discover currently only fetches once per app session**, at startup — a network hiccup at that moment leaves it showing an error with no in-app way to retry short of restarting the app.
- **Next/Prev track** in the player is scoped to whatever's in the current Downloads list this session — not a persisted playlist.
- **Several Settings toggles are UI-only placeholders**, not yet wired to real behavior: Sequential downloading, Seed after completion, Desktop notifications.
- **Discover's 4K/1080p filter chips are currently cosmetic.** `/browse` only returns TMDB metadata, not per-title torrent availability, so there's no real data yet to filter by.
- **Concurrent downloads of different `.torrent`-link results within the same ~3 second window** can occasionally resolve to the wrong file hash, since hash resolution for link-based (non-magnet) torrents works by identifying "the most recently added torrent," not a value qBittorrent hands back directly.

## Project structure

```
app/                        FastAPI backend
  api/
    routes.py               All endpoints
    schemas.py               Pydantic request/response models
  services/
    tmdb.py                  Metadata, posters, trending/popular
    jackett.py                Torrent search, regex + Groq ranking
    qbittorrent.py             Download management
    subtitles.py                OpenSubtitles integration
  core/
    parser.py                  Groq-based query parsing
  utils/
    cache.py                    In-memory TTL cache
    quality.py                   Resolution/quality scoring
    http_client.py
    network.py

pyflix_electron/            Electron frontend
  main.js                    Electron main process
  preload.js                  contextBridge — system player handoff
  renderer.js                   App logic: nav, search, downloads, settings
  player.js                      In-app video player
  index.html / styles.css         UI
```
