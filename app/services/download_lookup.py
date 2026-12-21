"""Short-lived, shared snapshots for non-blocking duplicate checks."""

import asyncio
import logging
from time import monotonic

from app.services.qbittorrent import QBittorrentUnavailable, list_download_snapshots, match_existing_download
from app.utils.search_timing import timing_note


class DownloadLookup:
    def __init__(self, ttl=10.0):
        self.ttl = ttl
        self._snapshot = None
        self._expires = 0.0
        self._task = None
        self._generation = 0

    def invalidate(self):
        self._generation += 1
        self._snapshot = None
        self._expires = 0.0
        self._task = None

    async def _refresh(self, generation):
        try:
            snapshot = await asyncio.to_thread(list_download_snapshots)
        except QBittorrentUnavailable:
            return None
        except Exception as exc:
            logging.getLogger("uvicorn.error").warning("Download lookup failed (%s)", type(exc).__name__)
            return None
        if generation == self._generation:
            self._snapshot = snapshot
            self._expires = monotonic() + self.ttl
        return snapshot

    async def find(self, title, season=None, episode=None, *, wait=0.25):
        if self._snapshot is not None and monotonic() < self._expires:
            timing_note("qbittorrent.snapshot_cache", hit=True)
            return match_existing_download(self._snapshot, title, season, episode)

        timing_note("qbittorrent.snapshot_cache", hit=False)
        if self._task is None or self._task.done():
            self._task = asyncio.create_task(self._refresh(self._generation))
        try:
            snapshot = await asyncio.wait_for(asyncio.shield(self._task), timeout=wait)
        except asyncio.TimeoutError:
            timing_note("qbittorrent.check_pending")
            return None
        return match_existing_download(snapshot, title, season, episode) if snapshot is not None else None


download_lookup = DownloadLookup()
