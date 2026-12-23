# PyFlix

PyFlix is a Windows desktop app for searching movie and TV metadata, checking configured Jackett indexers, and managing downloads with qBittorrent.

> **Status:** personal, single-user deployment. The Electron client runs on the PC, while the search backend runs on a private VM over SSH. qBittorrent stays on the PC, so downloaded files are stored locally. This is not a public hosted service or a packaged installer yet.

## Architecture

```mermaid
flowchart LR
    subgraph PC[Windows PC]
        UI[Electron client]
        QB[qBittorrent Web UI]
        UI -->|local qB API| QB
        UI -->|127.0.0.1:18000| SSH[SSH local forward]
    end
    subgraph VM[Private VM]
        SSH -->|127.0.0.1:8000| API[FastAPI]
        API --> J[Jackett on 127.0.0.1:9117]
    end
    API --> TMDB[TMDB]
    API --> GROQ[Groq]
    API --> SUBS[OpenSubtitles]
```

FastAPI and Jackett bind to loopback on the VM. The SSH forward exposes the API only on the client PC’s loopback interface; no FastAPI or Jackett port is published publicly. The SSH private key stays on the PC and OpenSSH uses it to establish the tunnel.

## Features

- Search and browse titles with TMDB metadata.
- Parse search queries with Groq and search configured Jackett indexers concurrently.
- Save bookmarks and apply a default quality filter.
- Add, pause, resume, remove, and monitor downloads in local qBittorrent.
- Configure sequential downloads, seeding, and the local download folder.
- Fetch a matching OpenSubtitles subtitle after a download completes and save it beside the video.
- Open completed media with the PC’s default player.

Download progress is polled from local qBittorrent by the Electron main process. The VM does not download or store media files.

## Connect the desktop client

1. Start qBittorrent on the PC and enable its Web UI, normally at `http://127.0.0.1:8080`.
2. Open PyFlix and go to **Settings → Connections → Local qBittorrent**. Enter the Web UI username and password, then choose **Test & save**. The password is stored with Electron’s OS-backed secure storage.
3. PyFlix connects to the configured VM automatically over SSH. It uses the previously saved SSH key path, or looks for `ssh-key-2026-08-25.key` in your Windows Downloads folder. Keep the key on this PC and make sure the Windows OpenSSH client is installed.
4. Use Search or Discover. Downloads continue to run in the PC’s qBittorrent instance.

The installed backend is the single PyFlix VM at `207.127.94.58`; the client does not expose VM connection settings. FastAPI listens on VM loopback port `8000`, Jackett listens on VM loopback port `9117`, and the client uses local port `18000` for its SSH forward. PyFlix retries the tunnel automatically if it drops.

## Local development

### Requirements

- Windows 10 or later
- Python 3.10 or later
- Node.js and npm
- qBittorrent with its Web UI enabled
- Jackett with at least one configured indexer
- Groq and TMDB API keys
- OpenSubtitles API key for automatic subtitles (optional)
- OpenSSH client for the VM tunnel

### Run the backend locally

Create `app/.env` with the backend settings:

```env
GROQ_API_KEY=your_groq_key
GROQ_MODEL=your_groq_model
GROQ_PARSE_MODEL=your_parse_model
TMDB_API_KEY=your_tmdb_key
JACKETT_API_KEY=your_jackett_key
JACKETT_URL=http://127.0.0.1:9117
# Optional: comma-separated Jackett indexer IDs, such as nyaasi,thepiratebay
JACKETT_INDEXERS=
OPENSUBTITLES_API_KEY=
```

Keep this file private. qBittorrent credentials are entered in the desktop settings and are not part of the backend environment.

Install the Python dependencies and start the local services:

```powershell
python -m pip install -r app/requirements.txt
.\start.bat
```

`start.bat` uses the default Windows Jackett and qBittorrent install paths and starts FastAPI on `127.0.0.1:18000`. When this local API is available, the desktop app uses it; otherwise, it opens the SSH tunnel to the configured VM.

### Run the desktop client

```powershell
cd pyflix_electron
npm install
npm start
```

Build the Windows client with `npm run build` from `pyflix_electron`. This packages the Electron app only; it does not bundle Python, Jackett, qBittorrent, or the VM backend.

## VM services

The personal VM deployment uses:

- `pyflix-backend.service`: FastAPI under `/opt/pyflix`, bound to `127.0.0.1:8000`.
- `pyflix-jackett`: Jackett in its own Docker container, bound to `127.0.0.1:9117`.
- `JACKETT_INDEXERS`: comma-separated IDs matching the active Jackett indexer config filenames. This avoids depending on Jackett’s indexer-discovery endpoint.

The API keys and Jackett indexer config are stored on the VM with restricted file permissions. The VM deployment is personal and is not provisioned by the repository.

## API overview

FastAPI is mounted under `/api`:

| Method | Route | Purpose |
|---|---|---|
| `GET` | `/api/health` | Backend health check |
| `POST` | `/api/search` | Search and return completed results |
| `POST` | `/api/search/stream` | Stream metadata, results, and progress events |
| `GET` | `/api/browse` | Return trending, popular, or recommended titles |
| `POST` | `/api/subtitles/fetch` | Return subtitle bytes for a completed local download |
| `POST` | `/api/cache/clear` | Clear TMDB and Jackett caches |

Download controls and local file lookup are handled by Electron’s main process against qBittorrent on the PC; they are not FastAPI routes.

## Project structure

```text
app/                 FastAPI backend and integrations
  api/               Search, browse, and subtitle routes
  core/              Search query parsing
  services/          TMDB, Jackett, and subtitle integrations
  utils/             Caching, HTTP, network helpers, and search timing
pyflix_electron/     Electron desktop client
tests/               Search timing and optimization tests
docs/                Search profiling notes
start.bat            Windows local development helper
```
