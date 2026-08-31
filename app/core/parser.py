import asyncio
import json
import re
from groq import AsyncGroq, APIConnectionError
from app.config import settings

client = AsyncGroq(api_key=settings.GROQ_API_KEY)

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

    title = re.sub(r'\s+', ' ', text).strip(" -:")

    return {
        "title": title or user_input.strip(),
        "season": season,
        "episode": episode,
        "year": year,
        "type": "series" if (season or episode) else "unknown",
    }


async def parse_media_query(user_input: str, retries: int = 2, backoff: float = 1.0) -> dict:
    last_exc = None
    for attempt in range(retries + 1):
        try:
            response = await client.chat.completions.create(
                model=settings.GROQ_PARSE_MODEL,
                messages=[
                    {'role': 'system', 'content': SYSTEM_PROMPT},
                    {'role': 'user', 'content': user_input}
                ],
                temperature=0,
                response_format={'type': 'json_object'}
            )
            return json.loads(response.choices[0].message.content)
        except APIConnectionError as e:
            last_exc = e
            if attempt < retries:
                await asyncio.sleep(backoff * (2 ** attempt))
                continue

    print(f"[parser] Groq unreachable after retries ({last_exc}) — falling back to regex parsing")
    return _regex_fallback_parse(user_input)


if __name__ == "__main__":
    async def test():
        result = await parse_media_query("Spider-Man: Brand New Day")
        print(result)

    asyncio.run(test())
