import asyncio
import threading
import unittest
from unittest.mock import AsyncMock, patch

import httpx

from app.api.schemas import SearchRequest
from app.core import parser
from app.services import jackett, search_pipeline
from app.services.download_lookup import DownloadLookup
from app.utils import quality


class SearchOptimizationTests(unittest.IsolatedAsyncioTestCase):
    def tearDown(self):
        jackett.clear_cache()
        quality._parse_quality_cached.cache_clear()

    async def test_conventional_queries_do_not_call_groq(self):
        with patch.object(parser, "_parse_with_groq", new_callable=AsyncMock) as groq:
            movie = await parser.parse_media_query("Interstellar 2014")
            episode = await parser.parse_media_query("Money Heist S01E06")
            alternate = await parser.parse_media_query("Money Heist 1x06")
            plain = await parser.parse_media_query("Interstellar")
        self.assertEqual((movie["title"], movie["year"], movie["type"]), ("Interstellar", 2014, "movie"))
        self.assertEqual((episode["season"], episode["episode"]), (1, 6))
        self.assertEqual(episode, alternate)
        self.assertEqual(plain["type"], "unknown")
        groq.assert_not_awaited()

    async def test_parse_timeout_uses_local_fallback(self):
        async def slow(*args):
            await asyncio.sleep(1)

        with patch.object(parser, "_parse_with_groq", slow), patch.object(parser.settings, "SEARCH_PARSE_TIMEOUT", 0.1):
            result = await parser.parse_media_query("find the movie Arrival from 2016")
        self.assertEqual(result["title"], "Arrival")
        self.assertEqual(result["type"], "movie")

    def test_quality_is_parsed_once_for_each_unique_title(self):
        raw = {"Title": "Example.2020.1080p", "Size": None, "Seeders": None}
        with patch.object(quality, "guessit", return_value={"screen_size": "1080p"}) as guess:
            results = jackett.normalize_results([raw, raw])
        self.assertEqual(guess.call_count, 1)
        self.assertEqual(results[0]["resolution"], "1080p")
        self.assertEqual(results[0]["seeders"], 0)

    def test_common_quality_tags_match_guessit(self):
        from guessit import guessit

        titles = [
            "Interstellar.2014.1080p.BluRay.x264-SPARKS",
            "Arrival.2016.2160p.UHD.BluRay.x265",
            "Money.Heist.S01E06.1080p.WEB-DL.H.264",
            "Example.2020.720p.HDTV.x264",
            "Example.2020.1080p.DVDRip.XviD",
        ]
        for title in titles:
            with self.subTest(title=title):
                guess = guessit(title)
                expected = " | ".join(str(guess[key]) for key in ("screen_size", "source", "video_codec") if guess.get(key))
                self.assertEqual(quality._parse_common_quality(title)["quality"], expected)

    def test_movie_matching_respects_year_and_unicode(self):
        candidates = [
            {"title": "Amélie.2001.1080p", "seeders": 5},
            {"title": "Amelie.2005.1080p", "seeders": 10},
        ]
        matches = jackett.filter_movie_match(candidates, "Amélie", year=2001)
        self.assertEqual([item["title"] for item in matches], ["Amélie.2001.1080p"])
        self.assertTrue(jackett._title_boundary_match("千と千尋の神隠し.2001.1080p", "千と千尋の神隠し"))

    async def test_slow_indexer_is_bounded_and_failure_is_briefly_cached(self):
        async def fetch(query, category, indexer_id, *, timeout):
            if indexer_id == "slow":
                await asyncio.sleep(1)
            return [{"Title": "Example"}]

        indexers = [{"id": "fast"}, {"id": "slow"}]
        with patch.object(jackett, "configured_indexers", AsyncMock(return_value=indexers)), patch.object(
            jackett, "fetch_indexer_results", side_effect=fetch
        ) as fetch_mock:
            async def run():
                return [event async for event in jackett.progressive_indexer_search(
                    "Example", "movie", timeout=0.05, deadline=0.2, concurrency=2
                )]

            first = await run()
            second = await run()
        self.assertEqual([event["indexer"] for event in first if event["type"] == "batch"], ["fast"])
        self.assertEqual(first[-1]["failed"], 1)
        self.assertEqual(second[-1]["failed"], 1)
        self.assertEqual(fetch_mock.await_count, 2)

    async def test_stream_emits_partial_results_and_deduplicates(self):
        parsed = {"title": "Example", "type": "movie", "year": 2020}
        show = {"id": 1, "title": "Example", "year": "2020"}
        first = {"title": "Example.2020", "seeders": 2, "magnet": "magnet:?xt=urn:btih:ABC"}
        second = {**first, "seeders": 5}

        async def batches(*args, **kwargs):
            yield {"type": "batch", "raw": [first], "indexer": "one"}
            yield {"type": "batch", "raw": [second], "indexer": "two"}
            yield {"type": "finished", "failed": 1}

        with patch.object(search_pipeline, "parse_media_query", AsyncMock(return_value=parsed)), patch.object(
            search_pipeline.download_lookup, "find", AsyncMock(return_value=None)
        ), patch.object(search_pipeline, "_metadata", AsyncMock(return_value=([], {"show": show}))), patch.object(
            search_pipeline, "progressive_indexer_search", batches
        ), patch.object(search_pipeline, "prepare_matching_results", side_effect=lambda raw, *args: raw):
            events = [event async for event in search_pipeline.search_events(SearchRequest(query="Example 2020"))]
        self.assertEqual([event["type"] for event in events], ["metadata", "results", "results", "complete"])
        self.assertEqual(len(events[-1]["data"]["results"]), 1)
        self.assertEqual(events[-1]["data"]["results"][0]["seeders"], 5)
        self.assertIn("timed out", events[-1]["data"]["message"])

    async def test_plain_title_resolves_to_series(self):
        async def metadata(parsed, is_movie):
            if is_movie:
                return [], {"show": {"title": "The Office Movie", "year": "2000"}}
            return [], {"show": {"title": "The Office", "year": "2005"}}

        parsed = {"title": "The Office", "type": "unknown"}
        with patch.object(search_pipeline, "_metadata", side_effect=metadata):
            is_movie, _, result = await search_pipeline._resolve_metadata(parsed)
        self.assertFalse(is_movie)
        self.assertEqual(parsed["type"], "series")
        self.assertEqual(result["show"]["title"], "The Office")

    async def test_year_qualified_series_resolves_to_series(self):
        async def metadata(parsed, is_movie):
            year = "2010" if is_movie else "2020"
            return [], {"show": {"title": "Example", "year": year}}

        parsed = {"title": "Example", "type": "movie", "year": 2020}
        with patch.object(search_pipeline, "_metadata", side_effect=metadata):
            is_movie, _, result = await search_pipeline._resolve_metadata(parsed)
        self.assertFalse(is_movie)
        self.assertEqual(parsed["type"], "series")
        self.assertEqual(result["show"]["year"], "2020")

    async def test_duplicate_lookup_is_single_flight_and_invalidated(self):
        gate = threading.Event()
        snapshot = [{"name": "Example", "state": "downloading"}]

        def fetch():
            gate.wait(timeout=2)
            return snapshot

        lookup = DownloadLookup(ttl=10)
        with patch("app.services.download_lookup.list_download_snapshots", side_effect=fetch) as fetch_mock:
            try:
                pending = await asyncio.gather(lookup.find("Example", wait=0.01), lookup.find("Example", wait=0.01))
                self.assertEqual(pending, [None, None])
            finally:
                gate.set()
                await lookup._task
            self.assertEqual(fetch_mock.call_count, 1)
            self.assertEqual((await lookup.find("Example"))["name"], "Example")
            lookup.invalidate()
            await lookup.find("Example", wait=1)
            self.assertEqual(fetch_mock.call_count, 2)

    async def test_stream_endpoint_returns_ndjson(self):
        from app.main import app

        async def events(request):
            yield {"type": "progress", "completed": 1, "total": 1, "failed": 0}
            yield {"type": "complete", "data": {"results": []}}

        with patch("app.api.routes.search_events", events):
            async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
                response = await client.post("/api/search/stream", json={"query": "Example"})
        self.assertEqual(response.status_code, 200)
        self.assertIn("application/x-ndjson", response.headers["content-type"])
        self.assertEqual(len(response.text.splitlines()), 2)


if __name__ == "__main__":
    unittest.main()
