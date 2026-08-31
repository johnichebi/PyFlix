from guessit import guessit

RESOLUTION_RANK = {
    '4K': 5,
    '2160p': 5,
    '1080p': 4,
    '720p': 3,
    '480p': 2,
    '360p': 1,
}
 
SOURCE_RANK = {
    'BluRay': 3,
    'Blu-ray': 3,
    'Web': 2,
    'WEB-DL': 2,
    'WEBRip': 2,
    'HDTV': 1,
    'DVD': 1,
    'DVDRip': 1,
}

def _as_list(value) -> list:
    if value is None:
        return []
    return value if isinstance(value, list) else [value]

def extract_quality(title: str) -> str:
    guess = guessit(title)
    parts = []
    screen_sizes = _as_list(guess.get('screen_size'))
    sources = _as_list(guess.get('source'))
    codecs = _as_list(guess.get('video_codec'))

    if screen_sizes:
        parts.append("/".join(dict.fromkeys(str(s) for s in screen_sizes)))
    if sources:
        parts.append("/".join(dict.fromkeys(str(s) for s in sources)))
    if codecs:
        parts.append("/".join(dict.fromkeys(str(c) for c in codecs)))

    return " | ".join(parts) if parts else 'Unknown'

def extract_resolution(title: str) -> str | None:
    guess = guessit(title)
    screen_sizes = _as_list(guess.get('screen_size'))
    if not screen_sizes:
        return None
    best = max(screen_sizes, key=lambda s: RESOLUTION_RANK.get(str(s), 0))
    return str(best)

def quality_score(title: str) -> int:
    guess = guessit(title)
    screen_sizes = _as_list(guess.get('screen_size'))
    sources = _as_list(guess.get('source'))

    res_score = max((RESOLUTION_RANK.get(str(s), 0) for s in screen_sizes), default=0)
    source_score = max((SOURCE_RANK.get(str(s), 0) for s in sources), default=0)

    return res_score * 10 + source_score