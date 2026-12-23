from functools import lru_cache
from pydantic_settings import BaseSettings
import json
import os
from pathlib import Path

class Settings(BaseSettings):
    GROQ_API_KEY: str
    GROQ_MODEL:str = 'openai/gpt-oss-120b'
    GROQ_PARSE_MODEL: str = 'openai/gpt-oss-120b'
    TMDB_API_KEY: str
    OPENSUBTITLES_API_KEY: str = ""
    JACKETT_URL: str = "http://localhost:9117"
    JACKETT_API_KEY: str = ""
    QB_HOST: str = "http://localhost:8080"
    QB_USERNAME: str = "admin"
    QB_PASSWORD: str = "adminadmin"
    APP_HOST:str = '0.0.0.0'
    APP_PORT:int= 8000
    FORCE_IPV4_DNS: bool = False
    SEARCH_INDEXER_TIMEOUT: float = 6.0
    SEARCH_INDEXER_DEADLINE: float = 8.0
    SEARCH_INDEXER_CONCURRENCY: int = 6
    SEARCH_DOWNLOAD_CHECK_WAIT: float = 0.25
    SEARCH_USE_GROQ_RANKING: bool = False
    SEARCH_GROQ_TIMEOUT: float = 3.0
    SEARCH_PARSE_TIMEOUT: float = 4.0

    class Config:
        env_file = os.path.join(os.path.dirname(__file__), ".env")
        env_file_encoding = 'utf-8'
        case_sensitive = False
@lru_cache()
def get_settings() -> Settings:
    return Settings()
settings = get_settings()


def _user_config_path() -> Path:
    root = os.environ.get("LOCALAPPDATA") or str(Path.home() / ".config")
    return Path(root) / "PyFlix" / "connections.json"


def load_user_connections() -> None:
    """Apply desktop-entered service settings over environment defaults."""
    try:
        values = json.loads(_user_config_path().read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return
    for key in ("JACKETT_URL", "JACKETT_API_KEY", "QB_HOST", "QB_USERNAME", "QB_PASSWORD"):
        value = values.get(key)
        if isinstance(value, str) and value.strip():
            setattr(settings, key, value.strip())


def save_user_connections(values: dict[str, str]) -> None:
    path = _user_config_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(values, indent=2), encoding="utf-8")


load_user_connections()
