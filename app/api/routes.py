import httpx
import asyncio
from typing import Literal, Optional
from fastapi import APIRouter, HTTPException, WebSocket, WebSocketDisconnect
from app.api.schemas import (
    SearchRequest, SearchResponse,
    DownloadRequest, DownloadResponse,
    TorrentStatus,
    ParsedQuery, ShowInfo, EpisodeInfo, TorrentResult, BrowseResponse
)
from app.services.subtitles import watch_and_fetch_subtitles
from app.core.parser import parse_media_query
from app.services.tmdb import (
    clear_caches as clear_tmdb_cache, lookup, search_show_candidates,
    search_movie, search_movie_candidates, lookup_movie,
    get_trending, get_popular, get_recommendations
)
from app.services.jackett import (
    build_search_query, search,
    filter_by_episode_match, filter_movie_match, rank_and_filter_results, clear_cache as clear_jackett_cache
)
from app.services.qbittorrent import (
    add_torrent, add_torrent_with_fallback, get_torrent_by_name, get_torrent_hash_from_magnet, QBittorrentUnavailable, find_existing_download,
    get_torrent_status, add_torrent_simple, get_torrent_main_file, remove_torrent
)


router = APIRouter()


@router.post("/search", response_model=SearchResponse)
async def search_media(request: SearchRequest):
    # ── Parse the raw query ──────────────────────────────────────────
    try:
        parsed = await parse_media_query(request.query)
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Query parsing failed: {e}")

    if not parsed.get("title"):
        raise HTTPException(status_code=400, detail="Could not extract a title from your query")

    title = parsed["title"]
    season = parsed.get("season")
    episode = parsed.get("episode")

    is_movie = not (season or episode) and parsed.get("type") == "movie"

    try:
        existing = await asyncio.to_thread(find_existing_download, title, season=season, episode=episode)
    except QBittorrentUnavailable:
        existing = None
    
    if existing:
        return SearchResponse(
            query= ParsedQuery(**parsed),
            results = [],
            already_downloading=existing,
            message=f'Already downloading: "{existing["name"]}" - {existing["state"]} ({existing["progress"]}%)'
            )

# ── Validate against TMDB ────────────────────────────────────────
    show_info = None
    episode_info = None
    origin_country = None
    year = None
    ambiguous = False
    try:
        if is_movie:
            candidates = await search_movie_candidates(title)
            tmdb_result = await lookup_movie(title)
        else:
            candidates = await search_show_candidates(title)
            tmdb_result = await lookup(title, season=season, episode=episode)
    except httpx.ConnectTimeout:
        raise HTTPException(status_code=503, detail="TMDB is unreachable, try again shortly")
    except httpx.HTTPError as e:
        raise HTTPException(status_code=503, detail=f"TMDB request failed: {e}")

    close_matches = []
    if len(candidates) > 1:
        title_lower = title.lower()
        close_matches = [
            c for c in candidates
            if title_lower in c["title"].lower() or c["title"].lower() in title_lower
        ]
        ambiguous = len(close_matches) > 1
        show_info = None
        episode_info = None
        origin_country = None
        year = None
    
    candidate_list = [
        ShowInfo(
            id=c["id"],
            title=c["title"],
            year=c.get("year"),
            overview=c.get("overview"),
            poster_url=c.get("poster_url"),
            rating=c.get("rating"),
            origin_country=c.get("origin_country")
        )
        for c in close_matches
    ] if ambiguous else []

    if tmdb_result:
        show = tmdb_result.get("show", {})
        ep = tmdb_result.get("episode")

        year = show.get("year")
        origin_country = (show.get("origin_country") or [None])[0]

        show_info = ShowInfo(
            id=show["id"],
            title=show["title"],
            year=year,
            overview=show.get("overview"),
            poster_url = show.get("poster_url"),
            rating=show.get("rating"),
            origin_country=show.get("origin_country")
        )

        if ep:
            episode_info = EpisodeInfo(
                title=ep.get("title"),
                overview=ep.get("overview"),
                air_date=ep.get("air_date"),
                season=ep.get("season"),
                episode=ep.get("episode"),
                runtime=ep.get("runtime"),
                still_url=ep.get("still_url")
            )

    # ── Search Jackett ────────────────────────────────────────────────
    search_title = show_info.title if show_info else title
    query_str = build_search_query(search_title, season, episode)

    try:
        raw_results = await search(query_str, category="movie" if is_movie else "tv")
    except httpx.ConnectTimeout:
        raise HTTPException(status_code=503, detail="Jackett is unreachable — make sure it's running on port 9117")
    except httpx.HTTPError as e:
        raise HTTPException(status_code=503, detail=f"Jackett request failed: {e}")

    if not raw_results:
        return SearchResponse(
            query=ParsedQuery(**parsed),
            show=show_info,
            episode=episode_info,
            results=[],
            ambiguous=ambiguous,
            candidates = candidate_list,
            message="No torrents found for this title"
        )

    # ── Filter ────────────────────────────────────────────────────────
    if is_movie:
        regex_filtered = filter_movie_match(raw_results, search_title, year=year)
    else:
        regex_filtered = filter_by_episode_match(raw_results, search_title, season, episode)
    
    if request.resolution:
        regex_filtered = [r for r in regex_filtered if r.get("resolution") == request.resolution]

        if not regex_filtered:
            return SearchResponse(
                query=ParsedQuery(**parsed),
                show=show_info,
                episode=episode_info,
                results=[],
                ambiguous=ambiguous,
                candidates=candidate_list,
                message=f"No {request.resolution} results found for this title"
            )
        
    final_results = await rank_and_filter_results(
        regex_filtered,
        show_title=search_title,
        season=season,
        episode=episode,
        year=year,
        episode_title=episode_info.title if episode_info else None,
        origin_country=origin_country,
        media_type="movie" if is_movie else "series",
        fallback_to_capped=not is_movie
    )

    if request.sort_by == "quality":
        final_results = sorted(final_results, key=lambda r: r.get("quality_score", 0), reverse=True)
    else:
         final_results = sorted(final_results, key=lambda r: r.get("seeders", 0), reverse=True)

    # ── Format and return ─────────────────────────────────────────────
    torrent_results = [
        TorrentResult(
            title=r["title"],
            quality=r.get("quality"),
            quality_score = r.get("quality_score"),
            resolution = r.get("resolution"),
            size_gb=r.get("size_gb"),
            seeders=r.get("seeders", 0),
            subtitles=r.get("subtitles", False),
            magnet=r.get("magnet"),
            link=r.get("link"),
            indexer=r.get("indexer"),
            year_match=r.get("year_match", False)
        )
        for r in final_results
    ]

    return SearchResponse(
    query=ParsedQuery(**parsed),
    show=show_info,
    episode=episode_info,
    results=torrent_results,
    ambiguous=ambiguous,
    candidates = candidate_list,
    message=f"Found {len(torrent_results)} results" if not ambiguous else f"Found {len(torrent_results)} results — multiple shows match this title"
)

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
        result = await asyncio.to_thread(add_torrent_simple, candidates, save_path=request.save_path)
    except QBittorrentUnavailable as e:
        raise HTTPException(status_code=503, detail=str(e))

    if not result["success"]:
        raise HTTPException(status_code=500, detail=result["message"])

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
            
            await asyncio.sleep(2)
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