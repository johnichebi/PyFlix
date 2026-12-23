from pydantic import BaseModel
from pydantic.config import ConfigDict
from typing import Optional,List,Any,Literal

class SearchRequest(BaseModel):
    query: str
    sort_by: Literal["seeders", "quality"] = "seeders"
    resolution: Optional[Literal["2160p", "1080p", "720p", "480p", "360p"]] = None

class SubtitleFetchRequest(BaseModel):
    title: str
    season: Optional[int] = None
    episode: Optional[int] = None
    language: str = "en"
    tmdb_id: Optional[int] = None

class DownloadRequest(BaseModel):
    magnet : Optional[str] = None
    link: Optional[str] = None
    title:str
    save_path: Optional[str] = None
    fallback_candidates: List[dict] = []
    season: Optional[int] = None
    episode: Optional[int] = None
    fetch_subtitles: bool= True
    subtitle_language: str = "en"
    sequential_download: bool = True
    seed_after_completion: bool = False
    tmdb_id: Optional[int] = None
    size_gb: Optional[float] = None

class StatusRequest(BaseModel):
    hash: Optional[str] = None
    title: Optional[str] = None

class ParsedQuery(BaseModel):
    title: str
    season: Optional[int] = None
    episode: Optional[int] = None
    year: Optional[int] = None
    type: Optional[str] = None

class EpisodeInfo(BaseModel):
    title: Optional[str] = None
    overview: Optional[str] = None
    air_date: Optional[str] = None
    season: Optional[int] = None
    episode: Optional[int] = None
    runtime: Optional[int] = None
    still_url: Optional[str] = None

class ShowInfo(BaseModel):
    id: int
    title: str
    year: Optional[str] = None
    overview: Optional[str] = None
    poster_url: Optional[str]= None
    rating: Optional[float] = None
    origin_country: Optional[list[str]] = None

class TorrentResult(BaseModel):
    title: str
    quality: Optional[str] = None
    quality_score : int = 0
    resolution: Optional[str] = None
    size_gb: Optional[float] = None
    seeders: int = 0
    subtitles: bool = False
    magnet: Optional[str] = None
    link: Optional[str] = None
    indexer: Optional[str] = None
    year_match: bool = False

class SearchResponse(BaseModel):
    query: ParsedQuery
    show: Optional[ShowInfo] = None
    episode: Optional[EpisodeInfo] = None
    results: List[Any] = []    
    ambiguous: bool = False
    candidates: List[ShowInfo] = []
    message: Optional[str] = None
    already_downloading:Optional[dict] = None

class DownloadResponse(BaseModel):
    success: bool
    message: str
    torrent_hash: Optional[str] = None
    used_source: str

class TorrentStatus(BaseModel):
    name: str
    hash: Optional[str] = None
    progress: float
    state: str
    dlspeed_kb  : float
    eta_seconds: Optional[int] = None
    size_gb: float

class BrowseResponse(BaseModel):
    category: Literal["trending", "popular", "recommendations"]
    media_type: Literal["tv", "movie"]
    items: List[ShowInfo] = []
