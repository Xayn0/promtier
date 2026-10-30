"""Shared setup for the backend tests (Phase 2 of the plan: tests ship with every phase).

pytest loads conftest.py automatically before any test file in this folder. The functions
marked @pytest.fixture are fixtures: reusable setup that a test asks for just by naming it as
an argument. `def test_x(client):` makes pytest call the `client` fixture below and pass its
result in. Code after `yield` runs once the test is finished, so it's the cleanup step.

Run the tests from the repo root: pytest (with the api venv active).
"""

import pytest
from fastapi.testclient import TestClient

from api.index import app
from api.llm import get_provider, mock
from api.ratelimit import NoRateLimit, get_rate_limiter


@pytest.fixture
def client(monkeypatch: pytest.MonkeyPatch):
    """A TestClient for the real app, backed by the mock LLM with its delay turned off.

    TestClient sends requests straight to the app in-process (no server, no network), and
    returns ordinary responses: client.post("/api/generate", json={...}).status_code.

    monkeypatch is a fixture pytest provides: anything it changes (env vars, module
    attributes) is put back automatically after the test.
    """
    monkeypatch.setenv("LLM_PROVIDER", "mock")
    # The mock waits 400 ms per call to feel like a real API; tests don't need that.
    monkeypatch.setattr(mock, "DELAY_SECONDS", 0)
    # get_provider is @cache'd (see api/llm/__init__.py), so a provider picked in one test
    # would leak into the next. Clear it before and after.
    get_provider.cache_clear()
    # Most tests send many requests in a row; the rate limit has its own tests (test_ratelimit.py),
    # which put a real limiter back with app.dependency_overrides.
    app.dependency_overrides[get_rate_limiter] = NoRateLimit
    with TestClient(app) as test_client:
        yield test_client
    get_provider.cache_clear()
    app.dependency_overrides.clear()
