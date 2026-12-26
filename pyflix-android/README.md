# PyFlix Android (Kotlin + Jetpack Compose)

Native Android client sharing the exact same API endpoints and features as **`pyflix-web`** (`https://pyflix.pages.dev`).

## Implemented
- **6-tab Material 3 dark UI:** Home, Genre (16 movie + 32 anime genres/themes), Bookmarks, Downloads, Guide, Settings.
- **Real OS `DownloadManager` (`data/PyFlixDownloader.kt`):** Downloads `.torrent` / HTTP files directly into `Downloads/PyFlix/` with genuine notification and byte-level progress reporting (no simulated progress).
- **Visible `WebView` browser (`ui/BrowserScreen.kt`):** Lets users visit provider pages and complete any verification directly in the app UI.
- **Persistent storage (`data/PyFlixStore.kt`):** Saves Bookmarks, Downloads, API Base URL, and enabled Senpwai extension toggles via `SharedPreferences`.
- **Debug / Release API URLs:** `debug` points to `http://10.0.2.2:3000`; `release` points to `https://pyflix.pages.dev`.

## Next Native Milestones (modeled on `SenZmaKi/Senpwai`)
1. **In-app torrent engine (`libtorrent4j`):** Replace external Magnet hand-off with native Android torrent downloads, file selection, pause/resume, and real speed/ETA notifications (mirrors Senpwai's `lib/downloads/isolate_runtime.dart`).
2. **Embedded `QuickJS` runtime (`quickjs-android`):** Execute user-installed Senpwai JS extensions (`extension-api.d.ts`) locally inside the Android app with SHA-256 verification and zero Node.js dependency (mirrors Senpwai's `packages/quickjs/`).
3. **Optional `moviebox-tui` Rust `.so` bridge (`uniffi` / JNI):** Run `MovieBox` / `4KHDHub` / `Dramachi` providers directly on the device without any hosted server.

## Build
Open `pyflix-android/` in Android Studio or run:
```powershell
gradle assembleDebug --no-daemon
```
