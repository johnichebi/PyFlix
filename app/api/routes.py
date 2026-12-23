import asyncio
import json
import logging
from typing import Literal, Optional
from pydantic import BaseModel
from fastapi import APIRouter, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.responses import StreamingResponse
from app.utils.search_timing import profile_search, profile_search_stream
from app.services.search_pipeline import collect_search, search_events
from app.services.download_lookup import download_lookup
from app.api.schemas import (
    SearchRequest, SearchResponse,
    DownloadRequest, DownloadResponse,
    TorrentStatus,
    ShowInfo, BrowseResponse
)
from app.services.subtitles import watch_and_fetch_subtitles
from app.services.tmdb import (
    clear_caches as clear_tmdb_cache,
    get_trending, get_popular, get_recommendations
)
from app.services.jackett import clear_cache as clear_jackett_cache, configured_indexers
from app.config import settings, save_user_connections
from app.services.qbittorrent import (
    get_torrent_by_name, get_torrent_hash_from_magnet, QBittorrentUnavailable,
    get_torrent_status, add_torrent_simple, get_torrent_main_file, remove_torrent,
    set_torrent_paused
)


router = APIRouter()


class ConnectionSettingsUpdate(BaseModel):
    jackett_url: str = "http://localhost:9117"
    jackett_api_key: Optional[str] = None
    qb_host: str = "http://localhost:8080"
    qb_username: str = "admin"
    qb_password: Optional[str] = None


@router.get("/settings/connections")
async def get_connection_settings():
    return {
        "jackett_url": settings.JACKETT_URL,
        "jackett_api_key_configured": bool(settings.JACKETT_API_KEY),
        "qb_host": settings.QB_HOST,
        "qb_username": settings.QB_USERNAME,
        "qb_password_configured": bool(settings.QB_PASSWORD),
    }


@router.put("/settings/connections")
async def update_connection_settings(request: ConnectionSettingsUpdate):
    values = {
        "JACKETT_URL": request.jackett_url.strip().rstrip("/"),
        "JACKETT_API_KEY": (request.jackett_api_key or "").strip() or settings.JACKETT_API_KEY,
        "QB_HOST": request.qb_host.strip().rstrip("/"),
        "QB_USERNAME": request.qb_username.strip(),
        "QB_PASSWORD": (request.qb_password or "") or settings.QB_PASSWORD,
    }
    for name in ("JACKETT_URL", "QB_HOST"):
        if not values[name].startswith(("http://", "https://")):
            raise HTTPException(status_code=422, detail=f"{name} must start with http:// or https://")
    if not values["JACKETT_API_KEY"]:
        raise HTTPException(status_code=422, detail="Enter the Jackett API key")
    if not values["QB_USERNAME"] or not values["QB_PASSWORD"]:
        raise HTTPException(status_code=422, detail="Enter the qBittorrent Web UI username and password")

    for name, value in values.items():
        setattr(settings, name, value)
    save_user_connections(values)
    clear_jackett_cache()
    download_lookup.invalidate()
    return await get_connection_settings()


@router.post("/settings/connections/test")
async def test_connection_settings():
    jackett_ok = False
    qb_ok = False
    errors = {}
    try:
        await asyncio.wait_for(configured_indexers(), timeout=8)
        jackett_ok = True
    except Exception as exc:
        errors["jackett"] = str(exc) or type(exc).__name__
    try:
        from app.services.qbittorrent import get_client
        client = await asyncio.to_thread(get_client)
        await asyncio.to_thread(client.auth_log_out)
        qb_ok = True
    except Exception as exc:
        errors["qbittorrent"] = str(exc) or type(exc).__name__
    return {"jackett": jackett_ok, "qbittorrent": qb_ok, "errors": errors}


@router.post("/search", response_model=SearchResponse)
@profile_search
async def search_media(request: SearchRequest):
    return await collect_search(request)


@router.post("/search/stream")
async def stream_search(request: SearchRequest):
    async def events():
        try:
            async for event in profile_search_stream(search_events(request)):
                yield json.dumps(event, ensure_ascii=False) + "\n"
        except HTTPException as exc:
            yield json.dumps({"type": "error", "message": exc.detail, "status": exc.status_code}) + "\n"
        except Exception as exc:
            logging.getLogger("uvicorn.error").warning("Search stream failed (%s)", type(exc).__name__)
            yield json.dumps({"type": "error", "message": "Search failed. Please try again."}) + "\n"

    return StreamingResponse(events(), media_type="application/x-ndjson")


@router.get("/browse", response_model=BrowseResponse)
async def browse_media(
    category: Literal["trending", "popular", "recommendations"] = "trending",
    media_type : Literal["tv", "movie"] = "tv",
    tmdb_id: Optional[int] = None
):
    if category == "recommendations":
        if not tmdb_id:
            raise HTTPException(status_code=400, detail="tmdb_id is required for recommendations")
        raw_items = await get_recommendations(tmdb_id, media_type=media_type)
    elif category == "trending":
        raw_items = await get_trending(media_type=media_type)
    else:
        raw_items = await get_popular(media_type=media_type)

    if raw_items is None:
        raise HTTPException(status_code=503, detail="Couldn't reach TMDB - check your internet connection and try again")
    items = [
        ShowInfo(
            id = item["id"],
            title = item["title"],
            year = item["year"],
            overview = item.get("overview"),
            poster_url = item.get("poster_url"),
            rating=item.get("rating"),
            origin_country = item.get("origin_country")
        )
        for item in raw_items
        if item.get("title")
    ]
    return BrowseResponse(category = category, media_type = media_type, items= items)

@router.post("/download", response_model=DownloadResponse)
async def download_torrent(request: DownloadRequest):
    if not request.magnet and not request.link:
        raise HTTPException(status_code=400, detail="Either magnet or link must be provided")

    # candidates = [
    #     {"magnet": request.magnet, "link": request.link, "title": request.title, "size_gb": request.size_gb}
    # ] + request.fallback_candidates
    candidates = {"magnet": request.magnet, "link": request.link, "title": request.title, "size_gb": request.size_gb}

    try:
        # result = add_torrent_with_fallback(candidates, save_path=request.save_path)
        result = await asyncio.to_thread(
            add_torrent_simple,
            candidates,
            save_path=request.save_path,
            sequential_download=request.sequential_download,
            seed_after_completion=request.seed_after_completion,
        )
    except QBittorrentUnavailable as e:
        raise HTTPException(status_code=503, detail=str(e))

    if not result["success"]:
        raise HTTPException(status_code=500, detail=result["message"])

    download_lookup.invalidate()

    torrent_hash = result.get("torrent_hash")
    if not torrent_hash and request.magnet:
        torrent_hash = get_torrent_hash_from_magnet(request.magnet)

    if request.fetch_subtitles and torrent_hash:
        asyncio.create_task(
            watch_and_fetch_subtitles(
                torrent_hash=torrent_hash,
                title=request.title,
                season=request.season,
                episode=request.episode,
                language=request.subtitle_language,
                tmdb_id=request.tmdb_id
            )
        )

    return DownloadResponse(
        success=True,
        message=result["message"],
        torrent_hash=torrent_hash,
        used_source=result["used_source"]
    )


@router.get("/status", response_model=TorrentStatus)
async def get_status(torrent_hash: str = None, title: str = None):
    if not torrent_hash and not title:
        raise HTTPException(status_code=400, detail="Provide either hash or title")

    status = None
    try:
        if title:
            status = await asyncio.to_thread(get_torrent_by_name, title)

        if not status and torrent_hash:
           status = await asyncio.to_thread(get_torrent_status, torrent_hash)
    except QBittorrentUnavailable as e:
        raise HTTPException(status_code=503, detail=str(e))

    if not status:
        raise HTTPException(status_code=404, detail="Torrent not found")

    return TorrentStatus(**status)


@router.post("/torrent/pause")
async def set_torrent_pause(torrent_hash: str, paused: bool):
    if not torrent_hash:
        raise HTTPException(status_code=400, detail="Torrent hash is required")
    try:
        await asyncio.to_thread(set_torrent_paused, torrent_hash, paused)
    except QBittorrentUnavailable as e:
        raise HTTPException(status_code=503, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"Could not update torrent state: {e}")
    download_lookup.invalidate()
    return {"success": True, "paused": paused}

_TERMINAL_STATES = {"stalledUP", "uploading", "pausedUP", "queuedUP", "forcedUP"}

@router.websocket("/ws/status")
async def websocket_torrent_status(websocket: WebSocket, torrent_hash: str= None, title: str = None):
    await websocket.accept()

    if not torrent_hash and not title:
        await websocket.send_json({"error": "Provide either torrent_hash or title as a query param"})
        await websocket.close()
        return

    try:
        while True:
            try:
                status = await asyncio.to_thread(get_torrent_by_name, title) if title else await asyncio.to_thread(get_torrent_status, torrent_hash)
            except QBittorrentUnavailable as e:
                await websocket.send_json({"error": str(e)})
                await asyncio.sleep(3)
                continue

            if not status:
                await websocket.send_json({"error": "Torrent not found"})
                break
            await websocket.send_json(status)

            if status["state"] in _TERMINAL_STATES and status["progress"] >= 100:
                break
            
            await asyncio.sleep(1)
    except WebSocketDisconnect:
        pass
    except (ConnectionError, OSError) as e:
        print(f"[ws/status] connection for torrent_hash={torrent_hash} dropped: {e}")

@router.delete("/torrent")
async def delete_torrent(torrent_hash: str, delete_files: bool = False):
    """
    Remove a torrent from qBittorrent — wired to Downloads' delete button.
    delete_files defaults to False: if a download already finished, the
    person almost certainly wants to keep the actual video and just tidy
    up the list, not lose the file. Passing delete_files=true opts into
    the more destructive behavior explicitly.
    """
    try:
        await asyncio.to_thread(remove_torrent, torrent_hash, delete_files=delete_files)
    except QBittorrentUnavailable as e:
        raise HTTPException(status_code=503, detail=str(e))

    download_lookup.invalidate()
 
    return {"success": True, "message": "Torrent removed"}


@router.post("/cache/clear")
async def clear_caches_endpoint():

    """Clear TMDB and Jackett caches — wired to Settings' 'Clear metadata cache' button."""

    clear_tmdb_cache()

    clear_jackett_cache()

    return {"success": True, "message": "Caches cleared"}



@router.get("/torrent/file")
async def get_torrent_file(torrent_hash:str):
    try:
        file_info = await asyncio.to_thread(get_torrent_main_file, torrent_hash)
    except QBittorrentUnavailable as e:
        raise HTTPException(status_code=503, detail=str(e))
    if not file_info:
        raise HTTPException(status_code=404, detail="Torrent or its files couldn't be found")
    return {"path":file_info["full_path"]}
