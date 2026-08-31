import asyncio, httpx
from app.config import settings

async def debug():
    headers = {'Api-Key': settings.OPENSUBTITLES_API_KEY, 'User-Agent': 'PyFlix v0.1'}
    async with httpx.AsyncClient(timeout=15.0) as client:
        r = await client.get(
            'https://api.opensubtitles.com/api/v1/subtitles',
            headers=headers,
            params={'query': 'Money Heist', 'languages': 'en', 'season_number': 1, 'episode_number': 6}
        )
        print('Status:', r.status_code)
        print('Body:', r.text[:800])

asyncio.run(debug())