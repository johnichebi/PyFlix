import asyncio
import json
import re
from datetime import date
from groq import AsyncGroq, APIConnectionError, APIError
from app.config import settings
from app.utils.search_timing import timed_stage, timing_note

client = AsyncGroq(api_key=settings.GROQ_API_KEY, max_retries=0)

SYSTEM_PROMPT = """You are a media query parser. Extract structured information from user input.
Always respond with valid JSON only, no explanation.

Return this exact shape:
{
  "title": "show or movie name",
  "season": 1,
  "episode": 12,
  "year": null,
  "type": "series"
}

Rules:
- season/episode/year are integers or null if not mentioned
- type is "series", "movie", or "unknown"
- ONLY remove season markers (S1, Season 1, ep 12, E12), episode numbers, and a trailing 4-digit release year from the title.
- Do NOT remove subtitles, colons, dashes, or any other words that are part of the actual title — even if they look like extra info. If you are not certain a word/number is a season, episode, or year marker, KEEP it in the title.
- Preserve original punctuation and capitalization in the title.

Examples:
Input: "Merlin S1E12" -> {"title": "Merlin", "season": 1, "episode": 12, "year": null, "type": "series"}
Input: "the dark knight 2008" -> {"title": "The Dark Knight", "season": null, "episode": null, "year": 2008, "type": "movie"}
Input: "interstellar" -> {"title": "Interstellar", "season": null, "episode": null, "year": null, "type": "movie"}
Input: "Spider-Man: Brand New Day" -> {"title": "Spider-Man: Brand New Day", "season": null, "episode": null, "year": null, "type": "unknown"}
Input: "Mission: Impossible - Dead Reckoning" -> {"title": "Mission: Impossible - Dead Reckoning", "season": null, "episode": null, "year": null, "type": "movie"}
Input: "Avatar: The Way of Water 2022" -> {"title": "Avatar: The Way of Water", "season": null, "episode": null, "year": 2022, "type": "movie"}
"""


def _regex_fallback_parse(user_input: str) -> dict:
    text = user_input.strip()
    text = re.sub(
        r"^(?:please\s+)?(?:find|watch|show me|search for|recommend)\s+(?:the\s+)?(?:movie|film|series|show)?\s*",
        "", text, flags=re.I,
    )
    season = episode = year = None

    m = re.search(r'(?:s|season)\s*(\d{1,2})\s*(?:e|episode)\s*(\d{1,4})', text, re.IGNORECASE)
    if not m:
        m = re.search(r'\b(\d{1,2})x(\d{1,4})\b', text, re.IGNORECASE)
    if m:
        season, episode = int(m.group(1)), int(m.group(2))
        text = text[:m.start()] + text[m.end():]

    y = re.search(r'\b(19|20)\d{2}\b', text)
    if y:
        year = int(y.group(0))
        text = text[:y.start()] + text[y.end():]
        text = re.sub(r"\s+(?:from|released in|of)\s*$", "", text, flags=re.I)

    title = re.sub(r'\s+', ' ', text).strip(" -:")

    return {
        "title": title or user_input.strip(),
        "season": season,
        "episode": episode,
        "year": year,
        "type": "series" if (season or episode) else "movie" if year else "unknown",
    }


def _fast_parse(user_input: str) -> dict | None:
    """Handle conventional titles, episodes, and release years locally."""
    text = user_input.strip()
    if not text or re.match(
        r"^(?:please|find|watch|show me|recommend|search for|download|get me|give me|can you|what)\b", text, re.I
    ) or "?" in text:
        return None
    episode = re.search(r"\b(?:s(?:eason)?\s*(\d{1,2})\s*e(?:pisode)?\s*(\d{1,4})|(\d{1,2})x(\d{1,4}))\s*$", text, re.I)
    if episode:
        title = text[:episode.start()].strip(" -:")
        if title:
            return {"title": title, "season": int(episode.group(1) or episode.group(3)),
                    "episode": int(episode.group(2) or episode.group(4)), "year": None, "type": "series"}
    year = re.search(r"\s+\(?(\d{4})\)?\s*$", text)
    if year and 1900 <= int(year.group(1)) <= date.today().year + 2:
        title = text[:year.start()].strip()
        if title:
            return {"title": title, "season": None, "episode": None, "year": int(year.group(1)), "type": "movie"}
    if not re.search(r"\b(?:season|episode|ep)\s*\d+\b", text, re.I):
        return {"title": text, "season": None, "episode": None, "year": None, "type": "unknown"}
    return None


async def parse_media_query(user_input: str, retries: int = 2, backoff: float = 1.0) -> dict:
    fast = _fast_parse(user_input)
    if fast is not None:
        timing_note("query.fast_parse")
        return fast
    try:
        return await asyncio.wait_for(
            _parse_with_groq(user_input, retries, backoff), timeout=max(0.1, settings.SEARCH_PARSE_TIMEOUT)
        )
    except (asyncio.TimeoutError, APIError, ValueError, KeyError, IndexError) as exc:
        print(f"[parser] Groq parsing unavailable ({type(exc).__name__}); using local parsing")
        timing_note("query.regex_fallback")
        return _regex_fallback_parse(user_input)


async def _parse_with_groq(user_input: str, retries: int, backoff: float) -> dict:
    last_exc = None
    for attempt in range(retries + 1):
        try:
            with timed_stage("groq.parse.request", attempt=attempt + 1):
                response = await client.chat.completions.create(
                    model=settings.GROQ_PARSE_MODEL,
                    messages=[
                        {'role': 'system', 'content': SYSTEM_PROMPT},
                        {'role': 'user', 'content': user_input}
                    ],
                    temperature=0,
                    response_format={'type': 'json_object'}
                )
            parsed = json.loads(response.choices[0].message.content)
            if not isinstance(parsed, dict) or not isinstance(parsed.get("title"), str):
                raise ValueError("Invalid parsed query")
            return parsed
        except APIConnectionError as e:
            last_exc = e
            if attempt < retries:
                with timed_stage("groq.parse.backoff", attempt=attempt + 1):
                    await asyncio.sleep(backoff * (2 ** attempt))
                continue

    raise last_exc or ValueError("No parser response")


if __name__ == "__main__":
    async def test():
        result = await parse_media_query("Spider-Man: Brand New Day")
        print(result)

    asyncio.run(test())
