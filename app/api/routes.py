import json
import logging
from typing import Literal, Optional
from fastapi import APIRouter, HTTPException
from fastapi.responses import Response, StreamingResponse
from app.utils.search_timing import profile_search, profile_search_stream
from app.services.search_pipeline import collect_search, search_events
from app.api.schemas import (
    SearchRequest, SearchResponse,
    ShowInfo, BrowseResponse, SubtitleFetchRequest
)
from app.services.subtitles import fetch_best_subtitle_content
from app.services.tmdb import (
    clear_caches as clear_tmdb_cache,
    get_trending, get_popular, get_recommendations
)
from app.services.jackett import clear_cache as clear_jackett_cache


router = APIRouter()


@router.get("/health")
async def health_check():
    return {"ok": True}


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

@router.post("/cache/clear")
async def clear_caches_endpoint():

    """Clear TMDB and Jackett caches — wired to Settings' 'Clear metadata cache' button."""

    clear_tmdb_cache()

    clear_jackett_cache()

    return {"success": True, "message": "Caches cleared"}


@router.post("/subtitles/fetch")
async def fetch_subtitle_for_local_download(request: SubtitleFetchRequest):
    if not request.title.strip():
        raise HTTPException(status_code=400, detail="Title is required")
    imdb_id = None
    if request.tmdb_id:
        from app.services.tmdb import get_external_ids
        ids = await get_external_ids(request.tmdb_id)
        imdb_id = ids.get("imdb_id") if ids else None
    try:
        content = await fetch_best_subtitle_content(
            title=request.title,
            season=request.season,
            episode=request.episode,
            language=request.language,
            imdb_id=imdb_id,
        )
    except Exception as exc:
        logging.getLogger("uvicorn.error").warning("Subtitle fetch failed (%s)", type(exc).__name__)
        raise HTTPException(status_code=502, detail="Subtitle service request failed") from exc
    if content is None:
        raise HTTPException(status_code=404, detail="No matching subtitle was available")
    return Response(content=content, media_type="application/x-subrip")
