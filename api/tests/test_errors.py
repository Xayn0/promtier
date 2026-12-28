"""The error codes that don't come from bad input: missing_key (503) and upstream (502)."""

from api.index import app
from api.llm import get_provider
from api.llm.provider import LLMProvider, Task


def test_unknown_provider_is_missing_key(client, monkeypatch):
    # Any provider name other than "mock" isn't wired up yet, so get_provider() raises
    # AppError("missing_key"). Clear its cache so it re-reads the env var we just set.
    monkeypatch.setenv("LLM_PROVIDER", "claude")
    get_provider.cache_clear()

    res = client.post("/api/generate", json={"mode": "text", "text": "Hi"})
    assert res.status_code == 503
    assert res.json()["error"]["code"] == "missing_key"


class BrokenJsonProvider(LLMProvider):
    """A fake model that replies with text that isn't the JSON the engine asked for."""

    def complete(self, task: Task, system: str, user: str) -> str:
        return "Sure! Here is your next question: what tone?"


def test_bad_json_from_the_model_is_upstream(client):
    # app.dependency_overrides swaps one dependency for another in every route that uses it:
    # wherever a route says Depends(get_provider), FastAPI now calls our lambda instead.
    # This is the payoff of injecting the provider rather than creating it in the route.
    # (The client fixture clears the overrides after the test.)
    app.dependency_overrides[get_provider] = lambda: BrokenJsonProvider()

    res = client.post("/api/next-question", json={"mode": "mcq", "goal": "Help me"})
    assert res.status_code == 502
    err = res.json()["error"]
    assert err["code"] == "upstream"
    assert err["message"] == "The AI returned an invalid question"
    assert err["requestId"].startswith("req_")


def test_malformed_json_points_at_the_body(client):
    # Not valid JSON (cut off mid-object), so there's no field name to report: just "body".
    res = client.post("/api/generate", content='{"mode": "text",', headers={"Content-Type": "application/json"})
    assert res.status_code == 422
    error = res.json()["error"]
    assert error["code"] == "validation"
    assert error["details"][0]["field"] == "body"
