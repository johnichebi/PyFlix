import httpx
import asyncio
import os
from app.config import settings
 
OS_BASE = "https://api.opensubtitles.com/api/v1"
HEADERS = {
    "Api-Key": settings.OPENSUBTITLES_API_KEY,
    "User-Agent": "PyFlix v0.1"
}
 
 
async def search_subtitles(title: str, season: int = None, episode: int = None, language: str = "en", imdb_id:int=None) -> list[dict]:
    params = {"languages": language}
    if imdb_id:
        params["parent_imdb_id"] = imdb_id
        if season:
            params["season_number"] = season
        if episode:
            params["episode_number"] = episode
    else:
        params["query"] = title
        if season:
            params["season_number"] = season
        if episode:
            params["episode_number"] = episode
 
    async with httpx.AsyncClient(timeout=15.0, follow_redirects=True) as client:
        response = await client.get(f"{OS_BASE}/subtitles", headers=HEADERS, params=params)
        if response.status_code != 200:
            print(f"[subtitles] search failed: {response.status_code} — {response.text[:300]}")
            return []
        return response.json().get("data", [])
 
 
async def get_download_link(file_id: int) -> str | None:
    async with httpx.AsyncClient(timeout=15.0, follow_redirects=True) as client:
        response = await client.post(
            f"{OS_BASE}/download",
            headers={**HEADERS, "Content-Type": "application/json"},
            json={"file_id": file_id}
        )
        if response.status_code != 200:
            print(f"[subtitles] download-link request failed: {response.status_code} — {response.text[:300]}")
            return None
        return response.json().get("link")


async def fetch_best_subtitle_content(
    title: str, season: int = None, episode: int = None, language: str = "en", imdb_id: int = None
) -> bytes | None:
    """Return the best matching subtitle bytes without assuming a local file system."""
    if not settings.OPENSUBTITLES_API_KEY:
        return None
    results = await search_subtitles(title, season=season, episode=episode, language=language, imdb_id=imdb_id)
    if not results:
        return None
    best = max(results, key=lambda r: r.get("attributes", {}).get("download_count", 0))
    files = best.get("attributes", {}).get("files", [])
    if not files:
        return None
    link = await get_download_link(files[0]["file_id"])
    if not link:
        return None
    async with httpx.AsyncClient(timeout=30.0, follow_redirects=True) as client:
        response = await client.get(link)
        return response.content if response.status_code == 200 else None
 
 
async def download_subtitle_file(link: str, dest_path: str) -> bool:
    async with httpx.AsyncClient(timeout=30.0, follow_redirects=True) as client:
        response = await client.get(link)
        if response.status_code != 200:
            return False
        with open(dest_path, "wb") as f:
            f.write(response.content)
        return True
 
 
async def fetch_best_subtitle(
    title: str,
    dest_dir: str,
    base_filename: str,
    season: int = None,
    episode: int = None,
    language: str = "en",
    imdb_id: int = None
) -> dict:
    if not settings.OPENSUBTITLES_API_KEY:
        return {"success": False, "message": "Subtitle fetch skipped : OPENSUBTITLES_API_KEY isn't configured"}
 
    results = await search_subtitles(title, season=season, episode=episode, language=language, imdb_id=imdb_id)
    if not results:
        return {"success": False, "message": f'No {language} subtitles found for "{title}"'}
 
    best = max(results, key=lambda r: r.get("attributes", {}).get("download_count", 0))
    files = best.get("attributes", {}).get("files", [])
    if not files:
        return {"success": False, "message": "Best-matching subtitle had no downloadable file"}
 
    link = await get_download_link(files[0]["file_id"])
    if not link:
        return {"success": False, "message": "Could not resolve a subtitle download link"}
 
    dest_path = os.path.join(dest_dir, f"{base_filename}.{language}.srt")
    if not await download_subtitle_file(link, dest_path):
        return {"success": False, "message": "Subtitle file download failed"}
 
    return {"success": True, "message": f"Subtitle saved to {dest_path}", "path": dest_path}
 
 
async def watch_and_fetch_subtitles(
    torrent_hash: str,
    title: str,
    season: int = None,
    episode: int = None,
    language: str = "en",
    tmdb_id: int = None,
    poll_interval: int = 10,
    max_wait_seconds: int = 6 * 60 * 60  # give up after 6 hours either way
) -> None:
    from app.services.qbittorrent import get_torrent_status, get_torrent_main_file, QBittorrentUnavailable
    from app.services.tmdb import get_external_ids
    imdb_id = None
    if tmdb_id:
        try:
            external_ids = await get_external_ids(tmdb_id)
            if external_ids:
                imdb_id = external_ids.get("imdb_id")
        except httpx.HTTPError as e:
            print(f"[subtitles] couldn't resolve IMDB ID for tmdb_id = {tmdb_id} ({e}) - falling back to title search")
            
    waited = 0
    while waited < max_wait_seconds:
        try:
            status = await asyncio.to_thread(get_torrent_status, torrent_hash)
        except QBittorrentUnavailable:
            await asyncio.sleep(poll_interval)
            waited += poll_interval
            continue
 
        if not status:
            print(f"[subtitles] torrent {torrent_hash} disappeared before completion")
            return
 
        if status["progress"] >= 100:
            break
 
        await asyncio.sleep(poll_interval)
        waited += poll_interval
    else:
        print(f"[subtitles] gave up waiting for {torrent_hash} to finish after {max_wait_seconds}s")
        return
 
    try:
        file_info = await asyncio.to_thread(get_torrent_main_file, torrent_hash)
    except QBittorrentUnavailable:
        print(f"[subtitles] qBittorrent unreachable while locating the video file for {torrent_hash}")
        return
 
    if not file_info:
        print(f"[subtitles] couldn't determine the video file path for {torrent_hash}")
        return
    try:
        result = await fetch_best_subtitle(
            title=title,
            dest_dir=file_info["dest_dir"],
            base_filename=file_info["base_filename"],
            season=season,
            episode=episode,
            language=language,
            imdb_id=imdb_id
        )
    except httpx.HTTPError as e:
        print(f"[subtitles] network error while fetching subtitle for \" {title}\": {e}")
        return
    print(f"[subtitles] {result['message']}")
