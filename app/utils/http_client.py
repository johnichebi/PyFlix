
import asyncio
import httpx

_client: httpx.AsyncClient | None = None

_RETRYABLE_EXCEPTIONS = (
    httpx.ConnectError,
    httpx.ConnectTimeout,
    httpx.ReadTimeout,
    httpx.RemoteProtocolError,
)


def get_client() -> httpx.AsyncClient:
    global _client
    if _client is None:
        _client = httpx.AsyncClient(
            timeout=10.0,
            limits=httpx.Limits(max_keepalive_connections=20, max_connections=40),
        )
    return _client


async def close_client() -> None:
    global _client
    if _client is not None:
        await _client.aclose()
        _client = None


async def get_with_retry(
    url: str,
    *,
    params: dict | None = None,
    headers: dict | None = None,
    timeout: float = 10.0,
    retries: int = 2,
    backoff: float = 0.5,
) -> httpx.Response:
    client = get_client()
    last_exc: Exception | None = None

    for attempt in range(retries + 1):
        try:
            return await client.get(url, params=params, headers=headers, timeout=timeout)
        except _RETRYABLE_EXCEPTIONS as e:
            last_exc = e
            if attempt < retries:
                await asyncio.sleep(backoff * (2 ** attempt))
                continue

    raise last_exc
