"""Shared search pipeline for JSON and incremental desktop responses."""

import asyncio
import re
from contextlib import aclosing
from time import perf_counter

import httpx
from fastapi import HTTPException

from app.api.schemas import ParsedQuery, SearchResponse, ShowInfo, EpisodeInfo, TorrentResult
from app.config import settings
from app.core.parser import parse_media_query
from app.services.download_lookup import download_lookup
from app.services.jackett import (
    prepare_matching_results, progressive_indexer_search, rank_and_filter_results,
)
from app.services.tmdb import lookup, lookup_movie, search_show_candidates, search_movie_candidates
from app.utils.search_timing import timed_stage, timing_note


async def _metadata(parsed, is_movie):
    title = parsed["title"]
    if is_movie:
        with timed_stage("tmdb.candidates"):
            candidates = await search_movie_candidates(title)
        with timed_stage("tmdb.lookup"):
            result = await lookup_movie(title, year=parsed.get("year"))
    else:
        with timed_stage("tmdb.candidates"):
            candidates = await search_show_candidates(title)
        with timed_stage("tmdb.lookup"):
            result = await lookup(title, season=parsed.get("season"), episode=parsed.get("episode"))
    return candidates, result


def _matches_year(result, title, year):
    show = (result or {}).get("show") or {}
    return (show.get("title", "").casefold() == title.casefold()
            and str(show.get("year", "")) == str(year))


async def _resolve_metadata(parsed):
    """Resolve ambiguous local fallbacks and year-qualified television titles."""
    if parsed.get("season") or parsed.get("episode"):
        candidates, result = await _metadata(parsed, False)
        return False, candidates, result
    kind = parsed.get("type")
    if kind not in {"movie", "series"}:
        async def bounded_metadata(is_movie):
            try:
                return await asyncio.wait_for(_metadata(parsed, is_movie), timeout=3.0)
            except (asyncio.TimeoutError, httpx.HTTPError):
                return [], None

        movie, series = await asyncio.gather(bounded_metadata(True), bounded_metadata(False))
        is_movie = bool(movie[1]) and not bool(series[1])
        if movie[1] and series[1]:
            title = parsed["title"].casefold()
            movie_exact = movie[1]["show"]["title"].casefold() == title
            series_exact = series[1]["show"]["title"].casefold() == title
            is_movie = movie_exact or not series_exact
        candidates, result = movie if is_movie else series
        parsed["type"] = "movie" if is_movie else "series"
        return is_movie, candidates, result
    is_movie = kind == "movie"
    candidates, result = await _metadata(parsed, is_movie)
    if is_movie and parsed.get("year") and not _matches_year(result, parsed["title"], parsed["year"]):
        series_candidates, series_result = await _metadata(parsed, False)
        if _matches_year(series_result, parsed["title"], parsed["year"]):
            parsed["type"] = "series"
            return False, series_candidates, series_result
    return is_movie, candidates, result


def _base_response(parsed, candidates, result):
    title = parsed["title"].lower()
    matches = [ShowInfo(**candidate) for candidate in candidates
               if title in candidate["title"].lower() or candidate["title"].lower() in title]
    ambiguous = len(matches) > 1
    show = ShowInfo(**result["show"]) if result and result.get("show") else None
    episode = EpisodeInfo(**result["episode"]) if result and result.get("episode") else None
    return SearchResponse(query=ParsedQuery(**parsed), show=show, episode=episode,
                          ambiguous=ambiguous, candidates=matches if ambiguous else [])


def _identity(result):
    magnet = result.get("magnet") or ""
    match = re.search(r"urn:btih:([a-zA-Z0-9]+)", magnet, re.I)
    if match:
        return ("hash", match.group(1).lower())
    return ("title", re.sub(r"\s+", " ", result["title"]).lower(), result.get("size_gb"))


def _ordered(results, sort_by):
    key = "quality_score" if sort_by == "quality" else "seeders"
    return sorted(results, key=lambda r: (r.get("year_match", False), r.get(key) or 0,
                                          r.get("seeders") or 0), reverse=True)[:50]


def _snapshot(base, results, message):
    return base.model_copy(update={"results": [TorrentResult(**r) for r in results], "message": message})


def _event(kind, response):
    return {"type": kind, "data": response.model_dump(mode="json")}


async def search_events(request):
    started = perf_counter()
    try:
        with timed_stage("query.parse"):
            parsed = await parse_media_query(request.query)
    except Exception as exc:
        raise HTTPException(status_code=502, detail="Could not parse the search query") from exc
    if not parsed.get("title"):
        raise HTTPException(status_code=400, detail="Could not extract a title from your query")

    title, season, episode = parsed["title"], parsed.get("season"), parsed.get("episode")
    with timed_stage("qbittorrent.existing"):
        existing = await download_lookup.find(title, season, episode, wait=max(0, settings.SEARCH_DOWNLOAD_CHECK_WAIT))
    if existing:
        response = SearchResponse(query=ParsedQuery(**parsed), already_downloading=existing,
                                  message=f'Already downloading: "{existing["name"]}"')
        yield _event("complete", response)
        return

    try:
        is_movie, candidates, result = await asyncio.wait_for(_resolve_metadata(parsed), timeout=6.0)
    except (asyncio.TimeoutError, httpx.HTTPError) as exc:
        raise HTTPException(status_code=503, detail="Metadata lookup timed out or failed") from exc
    base = _base_response(parsed, candidates, result)
    yield _event("metadata", base)

    search_title = base.show.title if base.show else title
    query = f"{search_title} S{season:02d}E{episode:02d}" if season and episode else search_title
    year = parsed.get("year") or (base.show.year if base.show else None)
    collected = {}
    first_results_emitted = False
    failed = 0
    try:
        batches = progressive_indexer_search(
            query, "movie" if is_movie else "tv", timeout=max(0.1, settings.SEARCH_INDEXER_TIMEOUT),
            deadline=max(0.1, settings.SEARCH_INDEXER_DEADLINE),
            concurrency=max(1, settings.SEARCH_INDEXER_CONCURRENCY),
        )
        with timed_stage("jackett.search"):
            async with aclosing(batches):
                async for batch in batches:
                    if batch["type"] == "batch":
                        with timed_stage("results.prepare", input_count=len(batch["raw"])):
                            matching = await asyncio.to_thread(
                                prepare_matching_results, batch["raw"], search_title, season, episode, is_movie, year
                            )
                        if request.resolution:
                            matching = [r for r in matching if r.get("resolution") == request.resolution]
                        changed = False
                        for item in matching:
                            key = _identity(item)
                            if key not in collected or item["seeders"] > collected[key]["seeders"]:
                                collected[key] = item
                                changed = True
                        if changed:
                            if not first_results_emitted:
                                timing_note("search.first_results", elapsed_ms=round((perf_counter() - started) * 1000, 2))
                                first_results_emitted = True
                            ordered = _ordered(collected.values(), request.sort_by)
                            yield _event("results", _snapshot(base, ordered, "Searching remaining indexers…"))
                    elif batch["type"] == "progress":
                        yield batch
                    elif batch["type"] == "finished":
                        failed = batch["failed"]
    except (httpx.HTTPError, asyncio.TimeoutError) as exc:
        if not collected:
            raise HTTPException(status_code=503, detail="Jackett search is unavailable") from exc
        failed += 1

    ordered = _ordered(collected.values(), request.sort_by)
    if ordered and settings.SEARCH_USE_GROQ_RANKING:
        try:
            with timed_stage("results.rank", input_count=len(ordered)):
                ordered = await asyncio.wait_for(rank_and_filter_results(
                    ordered, show_title=search_title, season=season, episode=episode, year=year,
                    episode_title=base.episode.title if base.episode else None,
                    origin_country=(base.show.origin_country or [None])[0] if base.show else None,
                    media_type="movie" if is_movie else "series", fallback_to_capped=not is_movie,
                ), timeout=max(0.1, settings.SEARCH_GROQ_TIMEOUT))
        except Exception:
            # Local ranking remains available if optional refinement fails.
            pass
    message = f"Found {len(ordered)} results" if ordered else "No matching results found"
    if failed:
        message += f" ({failed} indexer{'s' if failed != 1 else ''} unavailable or timed out)"
    yield _event("complete", _snapshot(base, ordered, message))


async def collect_search(request):
    async for event in search_events(request):
        if event["type"] == "complete":
            return SearchResponse.model_validate(event["data"])
    raise HTTPException(status_code=503, detail="Search ended unexpectedly")
