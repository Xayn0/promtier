"""Shared setup for the backend tests, isolated from live Supabase and real LLMs."""

import pytest
from fastapi.testclient import TestClient

from api.auth import get_auth_provider
from api.index import app
from api.llm import clear_provider_caches, mock
from api.ratelimit import (
    NoRateLimit,
    get_auth_rate_limiter,
    get_keyed_rate_limiter,
    get_rate_limiter,
)
from api.storage import get_store


def _clear_all_caches() -> None:
    clear_provider_caches()
    get_store.cache_clear()
    get_auth_provider.cache_clear()
    get_rate_limiter.cache_clear()
    get_auth_rate_limiter.cache_clear()
    get_keyed_rate_limiter.cache_clear()


@pytest.fixture
def client(monkeypatch: pytest.MonkeyPatch):
    """TestClient backed by MockProvider, MemoryStore, and LocalAuthProvider."""
    monkeypatch.setenv("LLM_PROVIDER", "mock")
    monkeypatch.delenv("SUPABASE_URL", raising=False)
    monkeypatch.delenv("SUPABASE_ANON_KEY", raising=False)
    monkeypatch.delenv("SUPABASE_SERVICE_ROLE_KEY", raising=False)
    monkeypatch.delenv("PUBLIC_API_BASE_URL", raising=False)
    monkeypatch.setattr(mock, "DELAY_SECONDS", 0)
    _clear_all_caches()
    app.dependency_overrides[get_rate_limiter] = NoRateLimit
    app.dependency_overrides[get_auth_rate_limiter] = NoRateLimit
    with TestClient(app) as test_client:
        yield test_client
    _clear_all_caches()
    app.dependency_overrides.clear()
