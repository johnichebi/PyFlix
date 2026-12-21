from guessit import guessit
from functools import lru_cache
import re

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
    'Ultra HD Blu-ray': 3,
    'Web': 2,
    'WEB-DL': 2,
    'WEBRip': 2,
    'HDTV': 1,
    'DVD': 1,
    'DVDRip': 1,
}

_SCREEN = re.compile(r"(?<![a-z0-9])(2160p|1080p|720p|480p|360p|4k)(?![a-z0-9])", re.I)
_RELEASE_MARKER = re.compile(r"(?<![a-z0-9])(?:19\d{2}|20\d{2}|s\d{1,2}e\d{1,4})(?![a-z0-9])", re.I)
_SOURCES = (
    ("bluray", re.compile(r"(?<![a-z0-9])(?:blu[ ._-]?ray|b[dr]rip)(?![a-z0-9])", re.I)),
    ("web", re.compile(r"(?<![a-z0-9])web(?:[ ._-]?(?:dl|rip))?(?![a-z0-9])", re.I)),
    ("HDTV", re.compile(r"(?<![a-z0-9])hdtv(?![a-z0-9])", re.I)),
    ("DVD", re.compile(r"(?<![a-z0-9])dvd(?:rip)?(?![a-z0-9])", re.I)),
)
_CODECS = (
    ("H.264", re.compile(r"(?<![a-z0-9])(?:[xh][ ._-]?264|avc)(?![a-z0-9])", re.I)),
    ("H.265", re.compile(r"(?<![a-z0-9])(?:[xh][ ._-]?265|hevc)(?![a-z0-9])", re.I)),
    ("Xvid", re.compile(r"(?<![a-z0-9])xvid(?![a-z0-9])", re.I)),
    ("DivX", re.compile(r"(?<![a-z0-9])divx(?![a-z0-9])", re.I)),
    ("VP9", re.compile(r"(?<![a-z0-9])vp9(?![a-z0-9])", re.I)),
)


def _parse_common_quality(title: str) -> dict | None:
    """Read unambiguous release tags quickly, leaving unusual titles to GuessIt."""
    screens = list(_SCREEN.finditer(title))
    if len(screens) != 1:
        return None
    screen = screens[0].group(1).lower()
    if screen == "4k":
        screen = "2160p"
    markers = list(_RELEASE_MARKER.finditer(title, 0, screens[0].start()))
    tail = title[markers[-1].end() if markers else screens[0].end():]
    if re.search(r"(?<![a-z0-9])blu[ ._-]?ray(?![a-z0-9])",
                 title[markers[-1].end():screens[0].start()] if markers else "", re.I):
        return None
    sources = [name for name, pattern in _SOURCES if pattern.search(tail)]
    codecs = [name for name, pattern in _CODECS if pattern.search(tail)]
    if len(sources) != 1 or len(codecs) != 1:
        return None
    source = sources[0]
    if source == "bluray":
        source = "Ultra HD Blu-ray" if screen == "2160p" or re.search(r"\buhd\b", tail, re.I) else "Blu-ray"
    elif source == "web":
        source = "Web"
    codec = codecs[0]
    return {
        "quality": f"{screen} | {source} | {codec}",
        "resolution": screen,
        "quality_score": RESOLUTION_RANK.get(screen, 0) * 10 + SOURCE_RANK.get(source, 0),
    }

def _as_list(value) -> list:
    if value is None:
        return []
    return value if isinstance(value, list) else [value]

@lru_cache(maxsize=4096)
def _parse_quality_cached(title: str) -> dict:
    """Extract common tags locally and use one GuessIt pass for other titles."""
    common = _parse_common_quality(title)
    if common is not None:
        return common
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

    res_score = max((RESOLUTION_RANK.get(str(s), 0) for s in screen_sizes), default=0)
    source_score = max((SOURCE_RANK.get(str(s), 0) for s in sources), default=0)
    best = max(screen_sizes, key=lambda s: RESOLUTION_RANK.get(str(s), 0)) if screen_sizes else None
    return {
        "quality": " | ".join(parts) if parts else 'Unknown',
        "resolution": str(best) if best is not None else None,
        "quality_score": res_score * 10 + source_score,
    }


def parse_quality(title: str) -> dict:
    return _parse_quality_cached(title).copy()


def extract_quality(title: str) -> str:
    return parse_quality(title)["quality"]


def extract_resolution(title: str) -> str | None:
    return parse_quality(title)["resolution"]


def quality_score(title: str) -> int:
    return parse_quality(title)["quality_score"]
