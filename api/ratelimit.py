"""Rate limiting: at most N requests per minute per IP address on the routes that call the AI
(Phase 8 of the plan). Every AI call costs money, so a single visitor (or a script) mustn't be
able to fire thousands of them.

How it counts: a *sliding window*. For each IP we remember the times of its recent requests and
only count the ones from the last 60 seconds. A *fixed window* (counting per calendar minute,
resetting at :00) is simpler but lets someone send N requests at 12:00:59 and N more at
12:01:00; the sliding window doesn't have that gap.

Where the counts live matters. MemoryRateLimiter keeps them in this Python process's memory,
which is right for local development (one uvicorn process). On Vercel, though, the API runs as a
serverless function: each request may land on a different short-lived instance, each with its
own empty memory, so the counts would never add up. There the limiter needs a store that all
instances share, such as Upstash Redis (a hosted Redis that works over HTTP). That's chosen at
deploy time with RATE_LIMIT_BACKEND=upstash; see docs/DEPLOY.md.

The routes get the limiter through FastAPI's Depends, like the LLM provider, so tests can swap in
their own (with a fake clock) via app.dependency_overrides.
"""

import logging
import math
import os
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


class RateLimiter(ABC):
    @abstractmethod
    def hit(self, key: str) -> float | None:
        """Record one request for `key`. Return None if it's allowed, or how many seconds to
        wait before the next one will be (for the Retry-After header) if it's over the limit."""


class NoRateLimit(RateLimiter):
    """Lets everything through (RATE_LIMIT_PER_MINUTE=0, and the tests)."""

    def hit(self, key: str) -> float | None:
        return None


class MemoryRateLimiter(RateLimiter):
    """A sliding window kept in memory. Fine for one process; see the module docstring."""

    def __init__(self, per_minute: int, clock: Callable[[], float] = time.monotonic):
        self.per_minute = per_minute
        # The clock is a parameter so tests can move time forward without waiting.
        self.clock = clock
        self._hits: dict[str, deque[float]] = defaultdict(deque)
        self._last_sweep = clock()

    def hit(self, key: str) -> float | None:
        now = self.clock()
        self._sweep(now)
        hits = self._hits[key]
        # Forget requests older than the window.
        while hits and hits[0] <= now - WINDOW_SECONDS:
            hits.popleft()
        if len(hits) >= self.per_minute:
            # The oldest request in the window drops out at hits[0] + WINDOW_SECONDS.
            return hits[0] + WINDOW_SECONDS - now
        hits.append(now)
        return None

    def tracked_keys(self) -> int:
        """How many IPs are being remembered (for tests)."""
        return len(self._hits)

    def _sweep(self, now: float) -> None:
        """Forget IPs whose requests have all left the window, at most once per window. Without
        this every IP that ever called would keep an entry for as long as the process lives."""
        if now - self._last_sweep < WINDOW_SECONDS:
            return
        self._last_sweep = now
        stale = [key for key, hits in self._hits.items() if not hits or hits[-1] <= now - WINDOW_SECONDS]
        for key in stale:
            del self._hits[key]


# TODO (deploy): class UpstashRateLimiter(RateLimiter) for RATE_LIMIT_BACKEND=upstash.
# It would do the same sliding window in Upstash Redis (a sorted set per IP, or the
# `upstash-ratelimit` package), reading UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN from
# the environment. Not added yet: no dependency, no keys, until the deploy is planned.


@cache
def get_rate_limiter() -> RateLimiter:
    """Pick the limiter from the environment, once (like get_provider in api/llm/__init__.py)."""
    raw = os.getenv("RATE_LIMIT_PER_MINUTE", "").strip()
    try:
        per_minute = int(raw) if raw else DEFAULT_PER_MINUTE
    except ValueError:
        # A typo in the env var must not take every AI route down with a 500 (or switch the
        # limit off): keep the default and say so in the log.
        log.warning("RATE_LIMIT_PER_MINUTE=%r is not a whole number; using %d", raw, DEFAULT_PER_MINUTE)
        per_minute = DEFAULT_PER_MINUTE
    if per_minute <= 0:
        return NoRateLimit()
    backend = os.getenv("RATE_LIMIT_BACKEND", "memory").strip().lower()
    if backend == "memory":
        return MemoryRateLimiter(per_minute)
    raise RuntimeError(f"Unknown RATE_LIMIT_BACKEND {backend!r} (only 'memory' exists so far)")


def client_ip(request: Request) -> str:
    """The visitor's IP address, which is what the limit is counted per.

    On Vercel the app sits behind Vercel's proxy, so request.client is the proxy; Vercel puts the
    real client IP first in the X-Forwarded-For header (and sets VERCEL=1). Locally there's no
    proxy, and the header is ignored, because anyone could send a fake one to dodge the limit.
    """
    if os.getenv("VERCEL"):
        forwarded = request.headers.get("x-forwarded-for", "")
        if forwarded:
            return forwarded.split(",")[0].strip()
    return request.client.host if request.client else "unknown"


def rate_limit(request: Request, limiter: Annotated[RateLimiter, Depends(get_rate_limiter)]) -> None:
    """The dependency the AI routes declare. It raises a 429 when the caller is over the limit."""
    wait = limiter.hit(client_ip(request))
    if wait is not None:
        seconds = max(1, math.ceil(wait))
        raise AppError(
            "rate_limited",
            "Too many requests. Please wait a moment and try again.",
            headers={"Retry-After": str(seconds)},
        )
