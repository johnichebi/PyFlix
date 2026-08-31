import asyncio
import json
import re
from app.config import settings
from groq import AsyncGroq
from groq import RateLimitError, APIConnectionError
from app.config import settings
from app.utils.cache import TTLCache
from app.utils.quality import extract_quality, quality_score, extract_resolution
from app.utils.http_client import get_with_retry

JACKETT_SEARCH_URL = f"{settings.JACKETT_URL}/api/v2.0/indexers/all/results"

JACKETT_CACHE_TLL = 300
_search_cache = TTLCache(ttl_seconds = JACKETT_CACHE_TLL)



def has_subtitles(title: str) -> bool:
    keywords = ['sub', 'subs', 'subbed', 'subtitle', 'subtitles']
    title_lower = title.lower()
    return any(kw in title_lower for kw in keywords)

async def search(query: str, category:str='tv') -> list[dict]:
    cache_key = f"{category}: {query.strip().lower()}"
    cached = _search_cache.get(cache_key)
    if cached is not None:
        print(f"[jackett] cache hit: \"{query}\" ({category})")
        return cached
    
    cat_code = 5000 if category=='tv' else 2000

    response = await get_with_retry(
        JACKETT_SEARCH_URL,
        params = {
            'apikey': settings.JACKETT_API_KEY,
            'Query': query,
            'Category[]': cat_code
        },
        timeout=30.0
    )
    if response.status_code != 200:
        return []
    raw_results = response.json().get("Results", [])

    results = []
    for r in raw_results:
        results.append({
            "title": r.get("Title"),
            "size_gb": round(r.get("Size", 0) / (1024 ** 3), 2),
            "seeders": r.get("Seeders", 0),
            "quality": extract_quality(r.get("Title", "")),
            "quality_score": quality_score(r.get("Title", "")),
            "resolution": extract_resolution(r.get("Title", "")),
            "subtitles": has_subtitles(r.get("Title", "")),
            "magnet": r.get("MagnetUri"),
            "link": r.get("Link"),
            "indexer": r.get("Tracker")
        })
    sorted_results = sorted(results, key=lambda x: x["seeders"], reverse=True)
    _search_cache.set(cache_key, sorted_results)
    return sorted_results
    
def build_search_query(title: str, season: int=None, episode: int=None) -> str:
    parts = [title]
    if season and episode:
        parts.append(f"S{season:02d}E{episode:02d}")
    return ' '.join(parts)

def _normalize_for_match(text: str) -> str:
    return re.sub(r'[^a-z0-9]+', ' ', text.lower()).strip()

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
            await asyncio.sleep(wait_time)
        except APIConnectionError as e:
            if attempt == max_retries - 1:
                print(f"Groq unreachable after retries ({e}) — falling back to regex-only results")
                return capped
            wait_time = 2 ** attempt
            print(f"Groq connection error, retrying in {wait_time}s...")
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