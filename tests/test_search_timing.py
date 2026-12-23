import asyncio
import os
import unittest
from unittest.mock import AsyncMock, patch

import httpx

from app.api import routes
from app.main import app
from app.services import jackett, tmdb
from app.services import search_pipeline as pipeline
from app.tools import profile_search
from app.utils import http_client
from app.utils.search_timing import capture_search_timing, timed_stage


class SearchTimingTests(unittest.IsolatedAsyncioTestCase):
    async def test_capture_includes_failure_and_resets(self):
        with capture_search_timing() as timing:
            with self.assertRaises(ValueError):
                with timed_stage("test.failure"):
                    raise ValueError()
        self.assertIsNotNone(timing.total_ms)
        self.assertEqual(timing.stages[0]["error"], "ValueError")
        with timed_stage("outside"):
            pass
        self.assertEqual(len(timing.stages), 1)

    async def test_concurrent_captures_are_independent(self):
        async def capture(name):
            with capture_search_timing() as timing:
                with timed_stage(name):
                    await asyncio.sleep(0)
            return timing

        first, second = await asyncio.gather(capture("first"), capture("second"))
        self.assertEqual([s["name"] for s in first.stages], ["first"])
        self.assertEqual([s["name"] for s in second.stages], ["second"])

    async def test_search_does_not_query_vm_for_local_download_state(self):
        parsed = {"title": "Example", "type": "movie"}
        async def empty_indexers(*args, **kwargs):
            yield {"type": "finished", "completed": 0, "total": 0, "failed": 0}

        with patch.object(pipeline, "parse_media_query", AsyncMock(return_value=parsed)), patch.object(
            pipeline, "_resolve_metadata", AsyncMock(return_value=(True, [], None))
        ), patch.object(pipeline, "progressive_indexer_search", empty_indexers):
            with capture_search_timing() as timing:
                result = await routes.search_media(routes.SearchRequest(query="Example"))
        self.assertIsNone(result.already_downloading)
        self.assertFalse(any(s["name"].startswith("qbittorrent") for s in timing.stages))

    async def test_api_logs_timings_without_changing_response(self):
        parsed = {"title": "Example", "type": "movie"}
        async def empty_indexers(*args, **kwargs):
            yield {"type": "finished", "completed": 0, "total": 0, "failed": 0}

        with patch.dict(os.environ, {"PYFLIX_SEARCH_TIMING": "1"}), patch.object(
            pipeline, "parse_media_query", AsyncMock(return_value=parsed)
        ), patch.object(
            pipeline, "_metadata", AsyncMock(return_value=([], None))
        ), patch.object(pipeline, "progressive_indexer_search", empty_indexers):
            with self.assertLogs("uvicorn.error", level="INFO") as logs:
                async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
                    response = await client.post("/api/search", json={"query": "Example"})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["results"], [])
        self.assertTrue(any("search_timing" in line and "query.parse" in line for line in logs.output))

    async def test_indexer_deadline_is_reported(self):
        async def slow(*args, **kwargs):
            await asyncio.sleep(1)

        with patch.object(profile_search, "fetch_indexer_results", slow):
            row, results = await profile_search.profile_indexer(
                {"id": "slow", "name": "Slow"}, "Example", "movie", asyncio.Semaphore(1), 0.01
            )
        self.assertEqual(row["error"]["type"], "TimeoutError")
        self.assertIsNone(results)

    async def test_tmdb_wrapper_calls_http_client(self):
        response = httpx.Response(200, json={})
        with patch.object(tmdb, "get_with_retry", AsyncMock(return_value=response)) as get:
            with capture_search_timing() as timing:
                self.assertIs(await tmdb._get_tmdb("https://example.test"), response)
        self.assertEqual(get.await_args.kwargs["trace_name"], "tmdb")
        self.assertEqual(timing.stages[0]["name"], "tmdb.http")

    async def test_individual_indexer_uses_its_own_endpoint(self):
        response = httpx.Response(200, json={"Results": []}, request=httpx.Request("GET", "http://example.test"))
        with patch.object(jackett, "get_with_retry", AsyncMock(return_value=response)) as get:
            with capture_search_timing() as timing:
                self.assertEqual(await jackett.fetch_indexer_results("Example", "movie", "one"), [])
        self.assertIn("/indexers/one/results", get.await_args.args[0])
        self.assertEqual(get.await_args.kwargs["retries"], 0)
        self.assertIn("jackett.http", [s["name"] for s in timing.stages])

    async def test_http_retries_are_timed(self):
        client = AsyncMock()
        client.get.side_effect = [httpx.ConnectError("unavailable"), httpx.Response(200)]
        with patch.object(http_client, "get_client", return_value=client):
            with capture_search_timing() as timing:
                await http_client.get_with_retry("https://example.test", backoff=0, trace_name="test")
        self.assertEqual(
            [s["name"] for s in timing.stages],
            ["test.http.attempt", "test.http.backoff", "test.http.attempt"],
        )
        self.assertEqual(timing.stages[0]["error"], "ConnectError")


if __name__ == "__main__":
    unittest.main()
