"""Thread-safe sliding-window rate limiting:
- Per-IP limit on anonymous UI AI routes (`rate_limit`).
- Stricter per-IP limit on auth signup/signin routes (`auth_rate_limit`).
- Dynamic per-API-key limit on authenticated `/api/v1/*` routes (`KeyedRateLimiter`).
"""

import logging
import math
import os
import threading
import time
from abc import ABC, abstractmethod
from collections import defaultdict, deque
from collections.abc import Callable
from functools import cache
from typing import Annotated

from fastapi import Depends, Request

from api.errors import AppError

log = logging.getLogger("promtier")

WINDOW_SECONDS = 60.0
DEFAULT_PER_MINUTE = 20
DEFAULT_AUTH_PER_MINUTE = 10
DEFAULT_DEV_PER_MINUTE = 60


class RateLimiter(ABC):
    @abstractmethod
    def hit(self, key: str) -> float | None:
        """Record one request for `key`. Return None if allowed, or wait seconds if limited."""


class NoRateLimit(RateLimiter):
    """Lets everything through (RATE_LIMIT_PER_MINUTE=0, and most unit tests)."""

    def hit(self, key: str) -> float | None:
        return None


class KeyedRateLimiter:
    """Thread-safe sliding-window limiter supporting per-key rate limits."""

    def __init__(self, clock: Callable[[], float] = time.monotonic):
        self.clock = clock
        self._lock = threading.Lock()
        self._hits: dict[str, deque[float]] = defaultdict(deque)
        self._last_sweep = clock()

    def hit_with_limit(self, key: str, per_minute: int) -> float | None:
        if per_minute <= 0:
            return None
        with self._lock:
            now = self.clock()
            self._sweep_unlocked(now)
            hits = self._hits[key]
            while hits and hits[0] <= now - WINDOW_SECONDS:
                hits.popleft()
            if len(hits) >= per_minute:
                return hits[0] + WINDOW_SECONDS - now
            hits.append(now)
            return None

    def tracked_keys(self) -> int:
        with self._lock:
            return len(self._hits)

    def _sweep_unlocked(self, now: float) -> None:
        if now - self._last_sweep < WINDOW_SECONDS:
            return
        self._last_sweep = now
        stale = [key for key, hits in self._hits.items() if not hits or hits[-1] <= now - WINDOW_SECONDS]
        for key in stale:
            del self._hits[key]


class MemoryRateLimiter(RateLimiter):
    """Thread-safe in-memory sliding window limiter for a single process."""

    def __init__(self, per_minute: int, clock: Callable[[], float] = time.monotonic):
        self.per_minute = per_minute
        self.clock = clock
        self._inner = KeyedRateLimiter(clock=clock)

    def hit(self, key: str) -> float | None:
        return self._inner.hit_with_limit(key, self.per_minute)

    def tracked_keys(self) -> int:
        return self._inner.tracked_keys()


def _parse_int_env(name: str, default: int) -> int:
    raw = os.getenv(name, "").strip()
    if not raw:
        return default
    try:
        return int(raw)
    except ValueError:
        log.warning("%s=%r is not a whole number; using %d", name, raw, default)
        return default


def default_dev_rate_limit() -> int:
    val = _parse_int_env("DEV_RATE_LIMIT_PER_MINUTE", DEFAULT_DEV_PER_MINUTE)
    return max(1, min(val, 10_000))


@cache
def get_rate_limiter() -> RateLimiter:
    """Pick the anonymous UI per-IP limiter from the environment."""
    per_minute = _parse_int_env("RATE_LIMIT_PER_MINUTE", DEFAULT_PER_MINUTE)
    if per_minute <= 0:
        return NoRateLimit()
    backend = os.getenv("RATE_LIMIT_BACKEND", "memory").strip().lower()
    if backend == "memory":
        return MemoryRateLimiter(per_minute)
    raise RuntimeError(f"Unknown RATE_LIMIT_BACKEND {backend!r} (only 'memory' exists so far)")


@cache
def get_auth_rate_limiter() -> RateLimiter:
    per_minute = _parse_int_env("AUTH_RATE_LIMIT_PER_MINUTE", DEFAULT_AUTH_PER_MINUTE)
    if per_minute <= 0:
        return NoRateLimit()
    return MemoryRateLimiter(per_minute)


@cache
def get_keyed_rate_limiter() -> KeyedRateLimiter:
    return KeyedRateLimiter()


def client_ip(request: Request) -> str:
    """Extract visitor IP; trust X-Forwarded-For only behind Vercel/Railway proxy."""
    if os.getenv("VERCEL") or os.getenv("RAILWAY_ENVIRONMENT") or os.getenv("TRUST_PROXY_HEADERS"):
        forwarded = request.headers.get("x-forwarded-for", "")
        if forwarded:
            return forwarded.split(",")[0].strip()
    return request.client.host if request.client else "unknown"


def rate_limit(request: Request, limiter: Annotated[RateLimiter, Depends(get_rate_limiter)]) -> None:
    wait = limiter.hit(client_ip(request))
    if wait is not None:
        seconds = max(1, math.ceil(wait))
        raise AppError(
            "rate_limited",
            "Too many requests. Please wait a moment and try again.",
            headers={"Retry-After": str(seconds)},
        )


def auth_rate_limit(request: Request, limiter: Annotated[RateLimiter, Depends(get_auth_rate_limiter)]) -> None:
    wait = limiter.hit(f"auth:{client_ip(request)}")
    if wait is not None:
        seconds = max(1, math.ceil(wait))
        raise AppError(
            "rate_limited",
            "Too many authentication attempts. Please wait a minute and try again.",
            headers={"Retry-After": str(seconds)},
        )
