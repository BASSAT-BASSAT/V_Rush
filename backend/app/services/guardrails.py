"""Per-user rate limits and a bounded result cache — standard library only.

Both live in process memory. On Vercel each warm function instance keeps its own
copy, so limits are "per instance" and the cache only helps repeat requests that
land on a warm instance. That is a deliberate trade-off: it adds zero
dependencies (the Python bundle must stay under Vercel's 250 MB limit) and
needs no external store. Set ``VRUSH_RATE_LIMIT_DISABLED=1`` to switch limits off.
"""

from __future__ import annotations

import hashlib
import json
import os
import threading
import time
from collections import OrderedDict, deque
from collections.abc import Callable
from typing import Any

from app.auth_deps import require_user
from fastapi import Depends, HTTPException


def _env_int(name: str, default: int) -> int:
    try:
        return max(0, int(os.getenv(name, str(default)).strip()))
    except ValueError:
        return default


# Requests allowed per user per window, by bucket. Model-backed calls are tighter.
DEFAULT_LIMITS: dict[str, int] = {
    "process": _env_int("VRUSH_RATE_PROCESS_PER_MIN", 60),
    "process_ml": _env_int("VRUSH_RATE_ML_PER_MIN", 20),
    "match": _env_int("VRUSH_RATE_MATCH_PER_MIN", 30),
    "detect": _env_int("VRUSH_RATE_DETECT_PER_MIN", 120),
    "telemetry": _env_int("VRUSH_RATE_TELEMETRY_PER_MIN", 20),
}
WINDOW_SECONDS = 60.0


def rate_limits_disabled() -> bool:
    return os.getenv("VRUSH_RATE_LIMIT_DISABLED", "").strip().lower() in {"1", "true", "yes", "on"}


class RateLimiter:
    """Sliding-window counter keyed by ``(bucket, subject)``."""

    def __init__(
        self, limits: dict[str, int], window_seconds: float = WINDOW_SECONDS, max_keys: int = 10_000
    ):
        self._limits = dict(limits)
        self._window = window_seconds
        self._max_keys = max_keys
        self._hits: dict[tuple[str, str], deque[float]] = {}
        self._lock = threading.Lock()

    def check(self, bucket: str, subject: str, now: float | None = None) -> tuple[bool, int, float]:
        """Record one hit. Returns ``(allowed, remaining, retry_after_seconds)``."""
        limit = self._limits.get(bucket, 0)
        if limit <= 0:
            return True, 0, 0.0
        now = time.monotonic() if now is None else now
        key = (bucket, subject)
        with self._lock:
            hits = self._hits.get(key)
            if hits is None:
                if len(self._hits) >= self._max_keys:
                    self._evict_stale(now)
                hits = self._hits.setdefault(key, deque())
            cutoff = now - self._window
            while hits and hits[0] <= cutoff:
                hits.popleft()
            if len(hits) >= limit:
                retry = max(0.0, hits[0] + self._window - now)
                return False, 0, retry
            hits.append(now)
            return True, limit - len(hits), 0.0

    def _evict_stale(self, now: float) -> None:
        cutoff = now - self._window
        for key in [k for k, v in self._hits.items() if not v or v[-1] <= cutoff]:
            del self._hits[key]
        # Still full (many active users): drop the oldest half rather than grow unbounded.
        if len(self._hits) >= self._max_keys:
            for key in list(self._hits)[: self._max_keys // 2]:
                del self._hits[key]

    def reset(self) -> None:
        with self._lock:
            self._hits.clear()


limiter = RateLimiter(DEFAULT_LIMITS)


def enforce_rate_limit(bucket: str, subject: str) -> None:
    if rate_limits_disabled():
        return
    allowed, _remaining, retry = limiter.check(bucket, subject)
    if not allowed:
        raise HTTPException(
            status_code=429,
            detail=f"Rate limit reached for {bucket}. Try again in {int(retry) + 1} s.",
            headers={"Retry-After": str(int(retry) + 1)},
        )


def rate_limited(bucket: str) -> Callable[..., Any]:
    """FastAPI dependency: authenticate, then count one request against ``bucket``."""

    async def _dep(user_id: str = Depends(require_user)) -> str:
        enforce_rate_limit(bucket, user_id)
        return user_id

    return _dep


class ResultCache:
    """Thread-safe LRU bounded by entry count and total payload bytes."""

    def __init__(self, max_entries: int = 24, max_bytes: int = 48 * 1024 * 1024):
        self._max_entries = max_entries
        self._max_bytes = max_bytes
        self._items: OrderedDict[str, tuple[Any, int]] = OrderedDict()
        self._bytes = 0
        self._lock = threading.Lock()
        self.hits = 0
        self.misses = 0

    def get(self, key: str) -> Any | None:
        with self._lock:
            item = self._items.get(key)
            if item is None:
                self.misses += 1
                return None
            self._items.move_to_end(key)
            self.hits += 1
            return item[0]

    def put(self, key: str, value: Any, size: int) -> None:
        if self._max_entries <= 0 or size > self._max_bytes:
            return
        with self._lock:
            old = self._items.pop(key, None)
            if old is not None:
                self._bytes -= old[1]
            self._items[key] = (value, size)
            self._bytes += size
            while self._items and (
                len(self._items) > self._max_entries or self._bytes > self._max_bytes
            ):
                _, (_, evicted) = self._items.popitem(last=False)
                self._bytes -= evicted

    def clear(self) -> None:
        with self._lock:
            self._items.clear()
            self._bytes = 0
            self.hits = 0
            self.misses = 0

    def __len__(self) -> int:
        return len(self._items)


process_cache = ResultCache(
    max_entries=_env_int("VRUSH_CACHE_ENTRIES", 24),
    max_bytes=_env_int("VRUSH_CACHE_MB", 48) * 1024 * 1024,
)


def pipeline_cache_key(
    data: bytes, raw_steps: Any, *, step_previews: bool, filename: str, content_type: str
) -> str:
    """Content hash of image bytes + canonical pipeline JSON + output-affecting options."""
    h = hashlib.sha256()
    h.update(data)
    h.update(b"\0")
    h.update(json.dumps(raw_steps, sort_keys=True, separators=(",", ":"), default=str).encode())
    # Output encoding follows the upload's extension / type, so they are part of the key.
    h.update(
        f"\0{int(step_previews)}\0{filename.rsplit('.', 1)[-1].lower()}\0{content_type}".encode()
    )
    return h.hexdigest()
