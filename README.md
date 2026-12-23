# PyFlix

PyFlix is a local-first desktop app for finding movies and shows, searching configured torrent indexers, and managing downloads through qBittorrent. The desktop interface is built with Electron; a FastAPI service connects it to metadata, search, and download services.

> **Project status:** PyFlix is an early-stage project. Setup currently requires several services and API keys. A ready-to-use installer with the backend and services bundled, and a hosted service, are not available yet.

## What it does

- Parses movie and TV searches with Groq and matches titles with TMDB metadata.
- Searches configured Jackett indexers and ranks matching torrent results.
- Browses popular and trending titles from TMDB.
- Saves bookmarks and starts downloads in qBittorrent.
- Tracks download progress over WebSockets, with pause and resume controls.
- Supports quality filtering, sequential downloading, seeding preferences, and a qBittorrent download-folder choice.
- Can fetch subtitles from OpenSubtitles after a download completes.
- Opens downloaded files with the system’s default media player.

## How the services fit together

```text
Electron client → FastAPI → Groq / TMDB / Jackett / qBittorrent / OpenSubtitles
```

The client and backend currently run on the same computer. Jackett and qBittorrent must also be installed and configured there.

## Requirements

- Windows (the supplied `start.bat` uses Windows-specific paths)
- Python 3.11 or later
- Node.js and npm
- qBittorrent with its Web UI enabled
- Jackett with at least one indexer configured
- Groq, TMDB, and Jackett API keys
- OpenSubtitles API key for automatic subtitle downloads (optional)

## Local setup on Windows

### 1. Install the local services

Install Jackett and qBittorrent. Jackett still needs the indexers you want to search. PyFlix creates a dedicated qBittorrent profile and imports Jackett’s API key automatically when it starts; you do not need to enter either service’s credentials in Settings.

The supplied `start.bat` starts services from their standard Windows install paths, then provisions PyFlix’s local service connections. If your installation paths differ, edit the script or start those services yourself.

### 2. Configure and run the backend

Install the Python dependencies from the repository root:

```powershell
python -m pip install -r app/requirements.txt
```

Create `app/.env`:

```env
GROQ_API_KEY=your_groq_key
TMDB_API_KEY=your_tmdb_key
JACKETT_API_KEY=your_jackett_key
JACKETT_URL=http://localhost:9117
QB_HOST=http://localhost:8080
QB_USERNAME=your_qbittorrent_username
QB_PASSWORD=your_qbittorrent_password
OPENSUBTITLES_API_KEY=your_opensubtitles_key
```

`OPENSUBTITLES_API_KEY` can be left blank if you do not want automatic subtitles. Keep `.env` private and do not commit it.

To start the local services and backend, run `start.bat` from the repository. It starts Jackett and qBittorrent, automatically provisions credentials, and then starts the FastAPI backend. You can also start the backend separately:

```powershell
python -m app.main
```

### 3. Start the desktop client

In a second terminal:

```powershell
cd pyflix_electron
npm install
npm start
```

The client currently connects to `http://127.0.0.1:8000/api`.

## Building

From `pyflix_electron`, `npm run build` runs electron-builder for Windows. This currently packages the Electron client only; it does not install or bundle the Python backend, Jackett, or qBittorrent. A built client therefore still needs those services running and configured separately.

## Current limitations and next steps

- First-run setup still requires installing the backend, Jackett, and qBittorrent, and configuring Groq and TMDB API keys.
- `start.bat` assumes default Jackett and qBittorrent install paths.
- The project does not yet provide a hosted backend, user accounts, or a production deployment flow.
- With qBittorrent hosted on a VM, downloaded files would be stored on that VM. Downloading or streaming them to each user’s computer would need to be designed explicitly.
- The system player is used to open completed media; PyFlix does not include its previous in-app player.
- There is no automated test suite yet; a reliable end-to-end smoke test is a release task.

## API overview

The FastAPI service is mounted under `/api`. Main routes include:

| Method | Route | Purpose |
|---|---|---|
| `POST` | `/api/search` | Parse a query and search for matching releases |
| `GET` | `/api/browse` | Return browse and discovery titles |
| `POST` | `/api/download` | Add a release to qBittorrent |
| `GET` | `/api/status` | Read a torrent’s current status |
| `WS` | `/api/ws/status` | Stream torrent status updates |
| `POST` | `/api/torrent/pause` | Pause or resume a torrent |
| `DELETE` | `/api/torrent` | Remove a torrent |
| `GET` | `/api/torrent/file` | Resolve a completed torrent’s media file |
| `POST` | `/api/cache/clear` | Clear metadata and search caches |

## Project structure

```text
app/                 FastAPI backend and integrations
  api/               API routes and schemas
  core/              Search query parsing
  services/          TMDB, Jackett, qBittorrent, subtitles
  utils/             Caching, HTTP, network helpers
pyflix_electron/     Electron desktop client
docs/                Search timing and performance notes
start.bat            Windows local service startup helper
```
