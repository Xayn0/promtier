"""FastAPI dependencies for developer JWT sessions and server-to-server API keys."""

import math
import threading
import time
from dataclasses import dataclass
from typing import Annotated

from fastapi import Depends, Request

from api.auth import get_auth_provider
from api.auth.keys import hash_api_key
from api.auth.provider import AuthProvider, AuthUser
from api.errors import AppError
from api.ratelimit import KeyedRateLimiter, get_keyed_rate_limiter
from api.storage import get_store
from api.storage.base import ApiKeyRecord, Store

LAST_USED_TOUCH_INTERVAL_SECONDS = 60.0

_touch_lock = threading.Lock()
_last_touched: dict[str, float] = {}


@dataclass(frozen=True)
class ApiKeyContext:
    key: ApiKeyRecord
    owner_id: str
    profile_id: str | None


def extract_bearer_token(request: Request) -> str | None:
    auth_header = request.headers.get("authorization", "").strip()
    if not auth_header:
        return None
    scheme, sep, token = auth_header.partition(" ")
    if not sep or scheme.lower() != "bearer":
        return None
    return token.strip() or None


def extract_api_key(request: Request) -> str | None:
    bearer = extract_bearer_token(request)
    if bearer:
        return bearer
    header_key = request.headers.get("x-api-key", "").strip()
    return header_key or None


def _maybe_touch_last_used(store: Store, key_id: str) -> None:
    now = time.monotonic()
    with _touch_lock:
        prev = _last_touched.get(key_id)
        if prev is not None and now - prev < LAST_USED_TOUCH_INTERVAL_SECONDS:
            return
        if len(_last_touched) > 2_000:
            cutoff = now - LAST_USED_TOUCH_INTERVAL_SECONDS
            for k, ts in list(_last_touched.items()):
                if ts < cutoff:
                    del _last_touched[k]
        _last_touched[key_id] = now
    store.touch_api_key_last_used(key_id)


def require_developer_session(
    request: Request,
    auth: Annotated[AuthProvider, Depends(get_auth_provider)],
) -> AuthUser:
    token = extract_bearer_token(request)
    if not token:
        raise AppError("unauthorized", "Missing Bearer session token.")
    return auth.verify_token(token)


def require_api_key(
    request: Request,
    store: Annotated[Store, Depends(get_store)],
    limiter: Annotated[KeyedRateLimiter, Depends(get_keyed_rate_limiter)],
) -> ApiKeyContext:
    raw_key = extract_api_key(request)
    if not raw_key:
        raise AppError("invalid_api_key", "Missing API key. Pass Authorization: Bearer <API_KEY> or X-API-Key.")
    key_hash = hash_api_key(raw_key)
    record = store.get_api_key_by_hash(key_hash)
    if record is None or record.revoked_at is not None:
        raise AppError("invalid_api_key", "Invalid or revoked API key.")

    wait = limiter.hit_with_limit(f"key:{record.id}", record.rate_limit_per_minute)
    if wait is not None:
        seconds = max(1, math.ceil(wait))
        raise AppError(
            "rate_limited",
            "API key rate limit exceeded. Wait a moment and try again.",
            headers={"Retry-After": str(seconds)},
        )

    _maybe_touch_last_used(store, record.id)
    return ApiKeyContext(key=record, owner_id=record.owner_id, profile_id=record.profile_id)
