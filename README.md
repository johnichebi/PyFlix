# PyFlix

PyFlix is a Windows desktop app for discovering movies and shows, saving titles, and managing downloads through qBittorrent.

**Current release:** 1.1.0-beta.3 · Windows

## Features

- Search movies and TV shows with TMDB title details and quality filters.
- Browse trending and popular titles, then save bookmarks for later.
- Search Jackett indexers and compare releases by quality, size, and seeders.
- Send downloads to qBittorrent and follow progress, speed, and ETA live; pause or resume transfers from PyFlix.
- Choose a download folder and set sequential downloading, seeding, and subtitle preferences.
- Open completed downloads with your system’s default media player.

## Screenshots

| Home | Discover |
| --- | --- |
| ![PyFlix home search](docs/images/home.png) | ![PyFlix discover page](docs/images/discover.png) |

| Bookmarks | Settings |
| --- | --- |
| ![PyFlix bookmarks](docs/images/bookmarks.png) | ![PyFlix settings](docs/images/settings.png) |

## Install the beta

1. Download and unzip the Windows release bundle.
2. Install Jackett and qBittorrent from the included installers.
3. Install PyFlix and open it. PyFlix sets up its local service connections and selected Jackett indexers automatically.

Python is not required to run the packaged app. Use **Guide** in PyFlix for setup help. Startup logs are saved at `%LOCALAPPDATA%\PyFlix\logs\startup.log`.

## Build from source

Install Python 3.11 and Node.js, create `app/.env` with the API keys, then run:

```powershell
cd pyflix_electron
npm install
npm run build
```

The Windows installer is written to `pyflix_electron/dist` by default.

## Stack

Electron · FastAPI · TMDB · Groq · Jackett · qBittorrent
