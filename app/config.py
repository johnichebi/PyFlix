from functools import lru_cache
from pydantic_settings import BaseSettings
import os

class Settings(BaseSettings):
    GROQ_API_KEY: str
    GROQ_MODEL:str = 'openai/gpt-oss-120b'
    GROQ_PARSE_MODEL: str = 'openai/gpt-oss-120b'
    TMDB_API_KEY: str
    OPENSUBTITLES_API_KEY: str = ""
    JACKETT_URL: str = "http://localhost:9117"
    JACKETT_API_KEY: str
    QB_HOST: str = "http://localhost:8080"
    QB_USERNAME: str = "admin"
    QB_PASSWORD: str = "adminadmin"
    APP_HOST:str = '0.0.0.0'
    APP_PORT:int= 8000
    FORCE_IPV4_DNS: bool = False

    class Config:
        env_file = os.path.join(os.path.dirname(__file__), ".env")
        env_file_encoding = 'utf-8'
        case_sensitive = False
@lru_cache()
def get_settings() -> Settings:
    return Settings()
settings = get_settings()