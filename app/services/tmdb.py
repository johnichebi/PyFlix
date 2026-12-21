import httpx
from app.config import settings
from app.utils.cache import TTLCache
from app.utils.http_client import get_with_retry
from app.utils.search_timing import timed_stage


async def _get_tmdb(*args, **kwargs):
    with timed_stage("tmdb.http"):
        return await get_with_retry(*args, **kwargs, trace_name="tmdb")

TMDB_BASE = "https://api.themoviedb.org/3"
HEADERS = {"Authorization": f"Bearer {settings.TMDB_API_KEY}"}

TMDB_POSTER_BASE = "https://image.tmdb.org/t/p/w500"
TMDB_STILL_BASE = "https://image.tmdb.org/t/p/w300"

def _poster_url(poster_path: str | None) -> str | None:
    return f"{TMDB_POSTER_BASE}{poster_path}" if poster_path else None

def _still_url(still_path: str | None) -> str | None:
    return f"{TMDB_STILL_BASE}{still_path}" if still_path else None

TMDB_CACHE_TLL = 600
_tv_search_cache = TTLCache(ttl_seconds=TMDB_CACHE_TLL)
_movie_search_cache = TTLCache(ttl_seconds=TMDB_CACHE_TLL)
_episode_cache = TTLCache(ttl_seconds=TMDB_CACHE_TLL)

BROWSE_CACHE = 3600
_trending_cache = TTLCache(ttl_seconds=BROWSE_CACHE)
_popular_cache = TTLCache(ttl_seconds=BROWSE_CACHE)
_recommendations_cache = TTLCache(ttl_seconds=BROWSE_CACHE)

def _format_browse_item(r: dict, media_type: str) -> dict:
    is_movie = media_type == "movie"
    date_str = r.get("release_date") if is_movie else r.get("first_air_date")
    return {
        "id" : r["id"],
        "title" : r.get("title") if is_movie else r.get("name"),
        "year" : date_str[:4] if date_str else None,
        "overview": r.get("overview", ""),
        "poster_url": _poster_url(r.get("poster_path")),
        "rating": round(r["vote_average"], 1) if r.get("vote_average") else None,
        "origin_country": r.get("origin_country", [])
    }

async def _tv_search_raw(title: str) -> list[dict]:
    cache_key = title.strip().lower()
    cached = _tv_search_cache.get(cache_key)
    if cached is not None:
        print(f"[tmdb] cache hit: tv search \"{title}\"")
        return cached

    try:
        response = await _get_tmdb(
            f"{TMDB_BASE}/search/tv",
            headers=HEADERS,
            params={'query': title, 'language': 'en-US'}
        )
    except httpx.HTTPError as e:
        print(f"[tmdb] tv search network error for \"{title}\": {e}")
        return []

    if response.status_code != 200:
        print(f"[tmdb] tv search returned status {response.status_code} for \"{title}\"")
        return []

    results = response.json().get('results', [])
    _tv_search_cache.set(cache_key, results)
    return results

async def search_show(title: str) -> dict | None:
    results = await _tv_search_raw(title)
    if not results:
        return None

    title_lower = title.lower()
    for result in results:
        if result["name"].lower() == title_lower:
            show = result
            break
    else:
        show = results[0]

    return {
        'id': show['id'],
        'title': show['name'],
        'year': show.get('first_air_date', '')[:4],
        'overview': show.get('overview', ''),
        'poster_url': _poster_url(show.get('poster_path')),
        "rating": round(show["vote_average"], 1) if show.get("vote_average") else None,
        "origin_country": show.get("origin_country", [])
    }

async def search_show_candidates(title: str) -> list[dict]:
    results = await _tv_search_raw(title)
    return [
        {
            "id": r["id"],
            "title": r["name"],
            "year": r.get("first_air_date", "")[:4],
            "overview": r.get("overview", "")[:150],
            "poster_url": _poster_url(r.get("poster_path")),
            "rating": round(r["vote_average"], 1) if r.get("vote_average") else None,
            "origin_country": r.get("origin_country", [])
        }
        for r in results[:5]
    ]

async def _movie_search_raw(title: str) -> list[dict]:
    """Movie-side equivalent of _tv_search_raw - single fetch shared between
    search_movie() and search_movie_candidates()."""
    cache_key = title.strip().lower()
    cached = _movie_search_cache.get(cache_key)
    if cached is not None:
        print(f"[tmdb] cache hit: movie search \"{title}\"")
        return cached

    try:
        response = await _get_tmdb(
            f"{TMDB_BASE}/search/movie",
            headers=HEADERS,
            params={'query': title, 'language': 'en-US'}
        )
    except httpx.HTTPError as e:
        print(f"[tmdb] movie search network error for \"{title}\": {e}")
        return []

    if response.status_code != 200:
        print(f"[tmdb] movie search returned status {response.status_code} for \"{title}\"")
        return []

    results = response.json().get('results', [])
    _movie_search_cache.set(cache_key, results)
    return results

async def search_movie(title: str, year: int = None) -> dict | None:
    results = await _movie_search_raw(title)
    if not results:
        return None

    title_lower = title.lower()
    exact = [result for result in results if result.get("title", "").lower() == title_lower]
    dated = [result for result in exact if str(result.get("release_date", ""))[:4] == str(year)] if year else []
    movie = (dated or exact or results)[0]

    return {
        'id': movie['id'],
        'title': movie['title'],
        'year': movie.get('release_date', '')[:4],
        'overview': movie.get('overview', ''),
        'poster_url': _poster_url(movie.get('poster_path')),
        "rating": round(movie["vote_average"], 1) if movie.get("vote_average") else None,
        "origin_country": []
    }

async def search_movie_candidates(title: str) -> list[dict]:
    results = await _movie_search_raw(title)
    return [
        {
            "id": r["id"],
            "title": r["title"],
            "year": r.get("release_date", "")[:4],
            "overview": r.get("overview", "")[:150],
            "poster_url": _poster_url(r.get("poster_path")),
            "rating": round(r["vote_average"], 1) if r.get("vote_average") else None,
            "origin_country": []
        }
        for r in results[:5]
    ]

async def lookup_movie(title: str, year: int = None) -> dict | None:
    movie = await search_movie(title, year=year)
    if not movie:
        return None
    return {'show': movie, 'episode': None}

_external_ids_cache = TTLCache(ttl_seconds=TMDB_CACHE_TLL)

async def get_external_ids(show_id: int) -> dict | None:
    cached = _external_ids_cache.get(show_id)
    if cached is not None:
        return cached

    try:
        response = await _get_tmdb(
            f"{TMDB_BASE}/tv/{show_id}/external_ids",
            headers=HEADERS
        )
    except httpx.HTTPError as e:
        print(f"[tmdb] get_external_ids network error for show_id={show_id}: {e}")
        return None

    if response.status_code != 200:
        return None
    data = {"imdb_id": response.json().get("imdb_id")}
    _external_ids_cache.set(show_id, data)
    return data

async def get_episode(show_id: int, season: int, episode: int) -> dict | None:
    cache_key = f"{show_id}:{season}:{episode}"
    cached = _episode_cache.get(cache_key)
    if cached is not None:
        return cached

    try:
        response = await _get_tmdb(
            f"{TMDB_BASE}/tv/{show_id}/season/{season}/episode/{episode}",
            headers=HEADERS,
            params={'language': 'en-US'}
        )
    except httpx.HTTPError as e:
        print(f"[tmdb] get_episode network error for show_id={show_id} S{season}E{episode}: {e}")
        return None

    if response.status_code != 200:
        return None

    ep = response.json()
    episode_data = {
        'title':ep.get('name'),
        'overview':ep.get('overview'),
        'air_date':ep.get('air_date'),
        'season':ep.get('season_number'),
        'episode':ep.get('episode_number'),
        'runtime':ep.get('runtime'),
        "still_url": _still_url(ep.get('still_path'))
    }
    _episode_cache.set(cache_key, episode_data)
    return episode_data

async def lookup(title: str, season: int=None, episode: int=None) -> dict | None:
    show = await search_show(title)
    if not show:
        return None

    result = {'show': show, 'episode': None}

    if season and episode:
        ep = await get_episode(show['id'], season, episode)
        result['episode'] = ep
    return result

async def get_trending(media_type: str = "tv", time_window: str = "week") -> list[dict] | None:
    cache_key = f"{media_type}:{time_window}"
    cached = _trending_cache.get(cache_key)
    if cached is not None:
        print(f"[tmdb] cache hit: trending {cache_key}")
        return cached

    try:
        response = await _get_tmdb(
            f"{TMDB_BASE}/trending/{media_type}/{time_window}",
            headers=HEADERS,
            params={"language":"en-US"}
        )
    except httpx.HTTPError as e:
        print(f"[tmdb] get_trending network error: {e}")
        return None

    if response.status_code != 200:
        print(f"[tmdb] get_trending returned status {response.status_code}")
        return None

    results = response.json().get("results", [])
    items = [_format_browse_item(r, media_type) for r in results]
    _trending_cache.set(cache_key, items)
    return items

async def get_popular(media_type: str = "tv") -> list[dict] | None:
    cached = _popular_cache.get(media_type)
    if cached is not None:
        return cached

    try:
        response = await _get_tmdb(
            f"{TMDB_BASE}/{media_type}/popular",
            headers=HEADERS,
            params={"language": "en-US"}
        )
    except httpx.HTTPError as e:
        print(f"[tmdb] get_popular network error: {e}")
        return None

    if response.status_code != 200:
        print(f"[tmdb] get_popular returned status {response.status_code}")
        return None

    results = response.json().get("results", [])
    items = [_format_browse_item(r, media_type) for r in results]
    _popular_cache.set(media_type, items)
    return items

async def get_recommendations(tmdb_id: int, media_type: str = "movie") -> list[dict] | None:
    cache_key = f"{media_type}:{tmdb_id}"
    cached = _recommendations_cache.get(cache_key)
    if cached is not None:
        print(f"[tmdb] cache hit: recommendations {cache_key}")
        return cached

    try:
        response = await _get_tmdb(
            f"{TMDB_BASE}/{media_type}/{tmdb_id}/recommendations",
            headers=HEADERS,
            params={"language": "en-US"}
        )
    except httpx.HTTPError as e:
        print(f"[tmdb] get_recommendations network error: {e}")
        return None

    if response.status_code != 200:
        print(f"[tmdb] get_recommendations returned status {response.status_code}")
        return None

    results = response.json().get("results", [])
    items = [_format_browse_item(r, media_type) for r in results]
    _recommendations_cache.set(cache_key, items)
    return items

def clear_caches() -> None:
    _tv_search_cache.clear()
    _movie_search_cache.clear()
    _episode_cache.clear()
    _external_ids_cache.clear()
    _trending_cache.clear()
    _popular_cache.clear()
    _recommendations_cache.clear()

if __name__ == "__main__":
    import asyncio

    async def test():
        result = await lookup("money heist", season=1, episode=10)
        print(result)

    asyncio.run(test())
