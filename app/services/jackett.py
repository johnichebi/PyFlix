import asyncio
import json
import re
import unicodedata
import xml.etree.ElementTree as ET
from time import monotonic
from urllib.parse import quote
from app.config import settings
from groq import AsyncGroq
from groq import RateLimitError, APIConnectionError
from app.utils.cache import TTLCache
from app.utils.quality import parse_quality
from app.utils.http_client import get_with_retry
from app.utils.search_timing import timed_stage, timing_note

JACKETT_SEARCH_URL = f"{settings.JACKETT_URL}/api/v2.0/indexers/all/results"

JACKETT_CACHE_TLL = 300
_search_cache = TTLCache(ttl_seconds = JACKETT_CACHE_TLL)
_indexer_cache = TTLCache(ttl_seconds=JACKETT_CACHE_TLL)
_indexer_failures = TTLCache(ttl_seconds=20, maxsize=2048)
_indexer_list_cache = TTLCache(ttl_seconds=300, maxsize=1)
_indexer_slots = asyncio.Semaphore(12)



def has_subtitles(title: str) -> bool:
    keywords = ['sub', 'subs', 'subbed', 'subtitle', 'subtitles']
    title_lower = title.lower()
    return any(kw in title_lower for kw in keywords)

async def _fetch_search_response(query, category, indexer_id=None, *, timeout=30.0, retries=2):
    url = JACKETT_SEARCH_URL
    if indexer_id is not None:
        url = f"{settings.JACKETT_URL.rstrip('/')}/api/v2.0/indexers/{quote(indexer_id, safe='')}/results"
    with timed_stage("jackett.http", indexer=indexer_id or "all"):
        response = await get_with_retry(
            url,
            params={
                'apikey': settings.JACKETT_API_KEY,
                'Query': query,
                'Category[]': 5000 if category == 'tv' else 2000,
            },
            timeout=timeout,
            retries=retries,
            trace_name="jackett",
        )
    timing_note("jackett.response", indexer=indexer_id or "all", status=response.status_code)
    return response


async def configured_indexers() -> list[dict]:
    """List configured indexers using Jackett's documented Torznab metadata feed."""
    if settings.JACKETT_INDEXERS.strip():
        indexer_ids = [
            value.strip() for value in settings.JACKETT_INDEXERS.split(",")
            if re.fullmatch(r"[A-Za-z0-9._-]+", value.strip())
        ]
        if indexer_ids:
            return [{"id": indexer_id, "name": indexer_id} for indexer_id in indexer_ids]

    response = await get_with_retry(
        f"{JACKETT_SEARCH_URL}/torznab/api",
        params={'apikey': settings.JACKETT_API_KEY, 't': 'indexers', 'configured': 'true'},
        timeout=20.0,
        retries=0,
        trace_name="jackett",
    )
    response.raise_for_status()
    root = ET.fromstring(response.content)
    indexers = [
        {"id": item.attrib['id'], "name": item.findtext('title') or item.attrib['id']}
        for item in root.iter('indexer') if item.attrib.get('id')
    ]
    if root.tag.lower().endswith("error") or not indexers:
        raise RuntimeError("Jackett could not provide its configured indexer list")
    return indexers


async def fetch_indexer_results(query: str, category: str, indexer_id: str, *, timeout=20.0) -> list[dict]:
    """Diagnostic single-indexer search without the PyFlix result cache or retries."""
    response = await _fetch_search_response(query, category, indexer_id, timeout=timeout, retries=0)
    response.raise_for_status()
    return response.json().get("Results", [])


async def _search_indexer(indexer, query, category, timeout, slots):
    key = (indexer["id"], category, query.strip().lower())
    cached = _indexer_cache.get(key)
    if cached is not None:
        return cached
    if _indexer_failures.get(key) is not None:
        raise RuntimeError("Indexer temporarily unavailable")
    async with slots, _indexer_slots:
        try:
            with timed_stage("jackett.indexer", indexer=indexer["id"]):
                results = await asyncio.wait_for(
                    fetch_indexer_results(query, category, indexer["id"], timeout=timeout), timeout=timeout
                )
        except Exception as exc:
            _indexer_failures.set(key, type(exc).__name__)
            raise
    _indexer_cache.set(key, results)
    return results


async def progressive_indexer_search(query, category, *, timeout, deadline, concurrency):
    """Yield completed indexer batches within a bounded network window."""
    indexers = _indexer_list_cache.get("configured")
    if indexers is None:
        try:
            indexers = await asyncio.wait_for(configured_indexers(), timeout=min(3.0, deadline))
        except Exception:
            # Older Jackett installations may lack the indexer list feed.
            response = await asyncio.wait_for(_fetch_search_response(query, category, timeout=timeout, retries=0),
                                              timeout=deadline)
            response.raise_for_status()
            yield {"type": "batch", "raw": response.json().get("Results", []), "indexer": "all"}
            yield {"type": "finished", "completed": 1, "total": 1, "failed": 0}
            return
        _indexer_list_cache.set("configured", indexers)
    slots = asyncio.Semaphore(max(1, concurrency))
    tasks = {asyncio.create_task(_search_indexer(indexer, query, category, timeout, slots)): indexer
             for indexer in indexers}
    pending = set(tasks)
    end = monotonic() + deadline
    completed = 0
    failed = 0
    try:
        while pending:
            ready = {task for task in pending if task.done()}
            if not ready:
                remaining = end - monotonic()
                if remaining <= 0:
                    break
                ready, _ = await asyncio.wait(pending, timeout=remaining, return_when=asyncio.FIRST_COMPLETED)
                if not ready:
                    break
            for task in ready:
                pending.remove(task)
                completed += 1
                try:
                    raw = task.result()
                except (Exception, asyncio.CancelledError):
                    failed += 1
                    continue
                yield {"type": "batch", "raw": raw, "indexer": tasks[task]["id"]}
            yield {"type": "progress", "completed": completed, "total": len(tasks), "failed": failed}
            if monotonic() >= end:
                break
        if pending:
            failed += len(pending)
        yield {"type": "finished", "completed": completed, "total": len(tasks), "failed": failed}
    finally:
        for task in pending:
            task.cancel()
        if pending:
            await asyncio.gather(*pending, return_exceptions=True)


def prepare_matching_results(raw_results, title, season, episode, is_movie, year=None):
    """Filter cheaply before running GuessIt on the most useful candidates."""
    candidates = [{"title": r.get("Title") or "", "seeders": r.get("Seeders") or 0, "raw": r}
                  for r in raw_results if r.get("Title")]
    if is_movie:
        matches = filter_movie_match(candidates, title, year=year)
    else:
        matches = filter_by_episode_match(candidates, title, season, episode, year=year)
    matches = sorted(matches, key=lambda r: (r.get("year_match", False), r["seeders"]), reverse=True)[:50]
    normalized = normalize_results([r["raw"] for r in matches])
    year_matches = {r["title"]: r.get("year_match", False) for r in matches}
    for result in normalized:
        result["year_match"] = year_matches.get(result["title"], False)
    return normalized


async def search(query: str, category:str='tv') -> list[dict]:
    cache_key = f"{category}: {query.strip().lower()}"
    cached = _search_cache.get(cache_key)
    if cached is not None:
        timing_note("jackett.cache", hit=True)
        print(f"[jackett] cache hit: \"{query}\" ({category})")
        return cached
    
    timing_note("jackett.cache", hit=False)
    response = await _fetch_search_response(query, category)
    if response.status_code != 200:
        return []
    raw_results = response.json().get("Results", [])
    results = normalize_results(raw_results)
    _search_cache.set(cache_key, results)
    return results


def normalize_results(raw_results):
    with timed_stage("jackett.normalize", input_count=len(raw_results)):
        return _normalize_results_impl(raw_results)


def _normalize_results_impl(raw_results):

    results = []
    for r in raw_results:
        results.append({
            "title": r.get("Title"),
            "size_gb": round((r.get("Size") or 0) / (1024 ** 3), 2),
            "seeders": r.get("Seeders") or 0,
            **parse_quality(r.get("Title") or ""),
            "subtitles": has_subtitles(r.get("Title") or ""),
            "magnet": r.get("MagnetUri"),
            "link": r.get("Link"),
            "indexer": r.get("Tracker")
        })
    sorted_results = sorted(results, key=lambda x: x["seeders"], reverse=True)
    return sorted_results
    
def build_search_query(title: str, season: int=None, episode: int=None) -> str:
    parts = [title]
    if season and episode:
        parts.append(f"S{season:02d}E{episode:02d}")
    return ' '.join(parts)

def _normalize_for_match(text: str) -> str:
    decomposed = unicodedata.normalize("NFKD", text.casefold())
    unaccented = "".join(char for char in decomposed if not unicodedata.combining(char))
    return re.sub(r"[\W_]+", " ", unaccented).strip()

def _title_boundary_match(candidate_title: str, query_title: str) -> bool:
    candidate_words = _normalize_for_match(candidate_title).split()
    query_words = _normalize_for_match(query_title).split()
    if not query_words or len(candidate_words) < len(query_words):
        return False
    return candidate_words[:len(query_words)] == query_words

def normalize_episode_string(text: str) -> tuple:
    cleaned = re.sub(r'[\s._-]+', ' ', text.lower()).strip()
    
    pattern_standard = re.compile(r'(?:s|season)\s*(\d{1,2})\s*(?:e|episode)\s*(\d{1,4})(?!\d)')
    match = pattern_standard.search(cleaned)
    if match:
        return int(match.group(1)), int(match.group(2))
    
    pattern_x = re.compile(r'(\d{1,2})\s*x\s*(\d{1,4})(?!\d)')
    match = pattern_x.search(cleaned)
    if match:
        return int(match.group(1)), int(match.group(2))
    
    return None, None

def filter_by_episode_match(results: list[dict], show_title: str, season: int, episode: int, year: int=None) -> list[dict]:
    filtered = []
    
    for r in results:
        if not _title_boundary_match(r["title"], show_title):
            continue
        
        s, e = normalize_episode_string(r["title"])
        if s != season or e != episode:
            continue

        if year and str(year) in r["title"]:
            r['year_match'] = True
        else:
            r['year_match'] =False
        
        filtered.append(r)
    
    return sorted(filtered, key=lambda x:(x['year_match'], x['seeders']), reverse=True)

def _looks_like_release_metadata(word: str) -> bool:
    return any(ch.isdigit() for ch in word)

def filter_movie_match(results: list[dict], movie_title: str, year: int = None) -> list[dict]:
    query_words = _normalize_for_match(movie_title).split()
    if not query_words:
        return []
    filtered = []

    for r in results:
        candidate_words = _normalize_for_match(r["title"]).split()
        if len(candidate_words) < len(query_words):
            continue
        if candidate_words[:len(query_words)] != query_words:
            continue

        remainder = candidate_words[len(query_words):]
        if remainder and not _looks_like_release_metadata(remainder[0]):
            continue
        if year and remainder and re.fullmatch(r"(?:19|20)\d{2}", remainder[0]) and remainder[0] != str(year):
            continue

        s, e = normalize_episode_string(r["title"])
        if s is not None or e is not None:
            continue

        if year and str(year) in r["title"]:
            r['year_match'] = True
        else:
            r['year_match'] = False

        filtered.append(r)

    return sorted(filtered, key=lambda x: (x['year_match'], x['seeders']), reverse=True)

client = AsyncGroq(api_key=settings.GROQ_API_KEY)

MAX_CANDIDATES_FOR_GROQ = 30  

async def rank_and_filter_results(
    results: list[dict],
    show_title: str,
    season: int = None,
    episode: int = None,
    year: str = None,
    episode_title: str = None,
    origin_country: str = None,
    media_type: str = "series",
    fallback_to_capped: bool = True
) -> list[dict]:
    if not results:
        return []

    results_sorted = sorted(results, key=lambda x: x["seeders"], reverse=True)
    capped = results_sorted[:MAX_CANDIDATES_FOR_GROQ]

    candidates = [{"index": i, "title": r["title"]} for i, r in enumerate(capped)]

    if media_type == "movie":
        context_lines = [f'Movie: "{show_title}"']
        if year:
            context_lines.append(f"Release year: {year}")

        system_prompt = f"""You are filtering torrent search results for a SINGLE specific MOVIE.

CONFIRMED TARGET (from a verified database, treat as ground truth):
{chr(10).join(context_lines)}

Given a list of torrent titles, return ONLY the indices that match this EXACT movie.

EXCLUDE:
- Sequels, prequels, remakes, or spin-offs that share words with the target title but are a different release
- A different release year than confirmed, unless no year is confirmed
- TV episodes, specials, "making of" documentaries, or fan edits that reuse the movie's title
- Full collections or multi-movie bundles unless specifically requested

When in doubt, exclude rather than include.

Respond with valid JSON only: {{"matching_indices": [0, 2, 5]}}"""
    else:
        context_lines = [f'Show: "{show_title}"', f"Season: {season}, Episode: {episode}"]
        if year:
            context_lines.append(f"Release year: {year}")
        if episode_title:
            context_lines.append(f'Episode title: "{episode_title}"')
        if origin_country:
            context_lines.append(f"Origin country: {origin_country}")

        system_prompt = f"""You are filtering torrent search results for a SINGLE specific TV episode.

CONFIRMED TARGET (from a verified database, treat as ground truth):
{chr(10).join(context_lines)}

Given a list of torrent titles, return ONLY the indices that match this EXACT single episode of THIS SPECIFIC show.

EXCLUDE:
- Different shows that share words with the target title, including remakes, regional adaptations, 
  or versions from a different country than the confirmed origin country
- Wrong season or episode numbers
- Full season packs, "ALL SEASONS" bundles, or complete series collections
- Movies, specials, or compilations unless specifically requested

When in doubt, exclude rather than include.

Respond with valid JSON only: {{"matching_indices": [0, 2, 5]}}"""

    max_retries = 3
    response = None
    for attempt in range(max_retries):
        try:
            with timed_stage("groq.rank.request", attempt=attempt + 1):
                response = await client.chat.completions.create(
                    model=settings.GROQ_MODEL,
                    messages=[
                        {"role": "system", "content": system_prompt},
                        {"role": "user", "content": json.dumps(candidates)}
                    ],
                    temperature=0,
                    response_format={"type": "json_object"}
                )
            break
        except RateLimitError:
            if attempt == max_retries - 1:
                print("Groq rate limited after retries — falling back to regex-only results")
                return capped
            wait_time = 2 ** attempt
            print(f"Rate limited, retrying in {wait_time}s...")
            with timed_stage("groq.rank.backoff", attempt=attempt + 1):
                await asyncio.sleep(wait_time)
        except APIConnectionError as e:
            if attempt == max_retries - 1:
                print(f"Groq unreachable after retries ({e}) — falling back to regex-only results")
                return capped
            wait_time = 2 ** attempt
            print(f"Groq connection error, retrying in {wait_time}s...")
            with timed_stage("groq.rank.backoff", attempt=attempt + 1):
                await asyncio.sleep(wait_time)

    if response is None:
        return capped

    parsed = json.loads(response.choices[0].message.content)
    matching_indices = parsed.get("matching_indices", [])
    try:
        matching_indices = [int(i) for i in matching_indices]
    except (TypeError, ValueError):
        print(f"[jackett] Groq returned non-integer indices, ignoring: {matching_indices}")
        matching_indices = []
    filtered = [capped[i] for i in matching_indices if i < len(capped)]

    if filtered:
        return filtered

    return capped if fallback_to_capped else []

async def full_pipeline_test(title: str, season: int = None, episode: int = None, year: str = None, episode_title: str = None, origin_country:str=None):
    query = build_search_query(title, season, episode)
    print(f"\n{'='*60}")
    print(f"Query: {query}")

    raw = await search(query)
    print(raw[:3])
    print(f"Raw results: {len(raw)}")

    regex_filtered = filter_by_episode_match(raw, title, season, episode)
    print(f"After regex: {len(regex_filtered)}")

    final = await rank_and_filter_results(
        regex_filtered, title, season, episode, 
        year=year, 
        episode_title=episode_title,
        origin_country=origin_country
    )
    print(f"After Groq: {len(final)}")
    for r in final[:5]:
        print(f"  {r['title']} | {r['seeders']} seeders") 

    return final

def clear_cache() -> None:
    _search_cache.clear()
    _indexer_cache.clear()
    _indexer_failures.clear()
    _indexer_list_cache.clear()
if __name__ == "__main__":
    import asyncio

    async def test():
        await full_pipeline_test(
            "Spider-man: The Animated series",
            season=5,
            episode=1,
            origin_country="Spain"
        )

    asyncio.run(test())
