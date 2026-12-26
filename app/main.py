# app/main.py
import sys
import asyncio
from contextlib import asynccontextmanager
from fastapi import FastAPI
from app.config import settings
from fastapi.middleware.cors import CORSMiddleware
from app.utils.network import force_ipv4_dns

if settings.FORCE_IPV4_DNS:
    force_ipv4_dns()

from app.api.routes import router
from app.utils.http_client import close_client

@asynccontextmanager

async def lifespan(app: FastAPI):

    yield

    await close_client()



if sys.platform == "win64":
    asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())

app = FastAPI(
    title="PyFlix",
    description="Media search and download backend",
    version="0.1.0"
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[],
    allow_origin_regex=r"^(null|file://|app://.*|http://localhost(?::\d+)?|http://127\.0\.0\.1(?::\d+)?)$",
    allow_methods=["*"],
    allow_headers=["*"]
)

app.include_router(router, prefix="/api")


@app.get("/health", include_in_schema=False)
async def health():
    return {"status": "ok", "service": "pyflix"}

if __name__ == "__main__":
    import uvicorn
    from app.config import settings
    uvicorn.run("app.main:app", host=settings.APP_HOST, port=settings.APP_PORT, reload=True)
