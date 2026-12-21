"""Opt-in, request-local search timings. Durations are wall-clock milliseconds."""

import json
import logging
import os
from contextlib import aclosing, contextmanager
from contextvars import ContextVar
from functools import wraps
from time import perf_counter


_current = ContextVar("pyflix_search_timing", default=None)
_logger = logging.getLogger("uvicorn.error")


class SearchTiming:
    def __init__(self):
        self.started = perf_counter()
        self.total_ms = None
        self.stages = []

    def as_dict(self):
        return {"total_ms": self.total_ms, "stages": list(self.stages)}


@contextmanager
def capture_search_timing():
    """Capture one search, including early returns and failures."""
    existing = _current.get()
    if existing is not None:
        yield existing
        return

    timing = SearchTiming()
    token = _current.set(timing)
    try:
        yield timing
    finally:
        timing.total_ms = round((perf_counter() - timing.started) * 1000, 2)
        _current.reset(token)


@contextmanager
def timed_stage(name, **details):
    """Record a stage if a capture is active. Never include queries or credentials."""
    timing = _current.get()
    if timing is None:
        yield
        return

    started = perf_counter()
    error = None
    try:
        yield
    except BaseException as exc:
        error = type(exc).__name__
        raise
    finally:
        stage = {"name": name, "ms": round((perf_counter() - started) * 1000, 2), **details}
        if error:
            stage["error"] = error
        if timing.total_ms is None:
            timing.stages.append(stage)


def timing_note(name, **details):
    timing = _current.get()
    if timing is not None and timing.total_ms is None:
        timing.stages.append({"name": name, "ms": 0, **details})


def profile_search(function):
    """Log timings when PYFLIX_SEARCH_TIMING is enabled, or reuse a CLI capture."""
    @wraps(function)
    async def wrapped(*args, **kwargs):
        if _current.get() is not None or os.getenv("PYFLIX_SEARCH_TIMING", "").lower() not in {"1", "true", "yes"}:
            return await function(*args, **kwargs)

        timing = None
        try:
            with capture_search_timing() as timing:
                return await function(*args, **kwargs)
        finally:
            if timing is not None:
                _logger.info("search_timing %s", json.dumps(timing.as_dict()))

    return wrapped


async def profile_search_stream(events):
    timing = None
    try:
        async with aclosing(events):
            if os.getenv("PYFLIX_SEARCH_TIMING", "").lower() not in {"1", "true", "yes"}:
                async for event in events:
                    yield event
            else:
                with capture_search_timing() as timing:
                    async for event in events:
                        yield event
    finally:
        if timing is not None:
            _logger.info("search_timing %s", json.dumps(timing.as_dict()))
