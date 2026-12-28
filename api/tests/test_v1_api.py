"""End-to-end tests for the stateful server-to-server Developer API (/api/v1/*)."""

from api.index import app
from api.llm.provider import LLMProvider, Task


def _provision_dev(client, email: str = "innki@example.com", rate_limit: int = 60):
    session = client.post("/api/auth/signup", json={"email": email, "password": "strongpassword1"}).json()
    dev_headers = {"Authorization": f"Bearer {session['accessToken']}"}
    profile = client.post(
        "/api/dev/profiles",
        headers=dev_headers,
        json={
            "name": "InnKI Canvas Prompt Refiner",
            "guideline": "Rewrite vague canvas instructions into one concise user instruction.",
            "outputMode": "instruction",
            "languageMode": "preserve",
        },
    ).json()
    key = client.post(
        "/api/dev/keys",
        headers=dev_headers,
        json={"name": "InnKI Backend", "profileId": profile["id"], "rateLimitPerMinute": rate_limit},
    ).json()
    return dev_headers, profile, key["apiKey"]


def test_v1_multiturn_rewrite_append_and_lifecycle(client):
    _, profile, api_key = _provision_dev(client)
    headers = {"Authorization": f"Bearer {api_key}"}

    # /api/v1/profiles omits the private guideline text.
    profs = client.get("/api/v1/profiles", headers=headers)
    assert profs.status_code == 200
    assert profs.json()[0]["id"] == profile["id"]
    assert "guideline" not in profs.json()[0]

    # Turn 1 (using X-API-Key header too).
    t1 = client.post(
        "/api/v1/rewrite",
        headers={"X-API-Key": api_key},
        json={
            "prompt": "solve the linear sys",
            "externalId": "innki-chat-42",
            "context": {"mode": "agent", "answerStyle": "handwriting", "hasColoredInk": True},
        },
    )
    assert t1.status_code == 200, t1.text
    d1 = t1.json()
    conv_id = d1["conversationId"]
    assert conv_id
    assert d1["externalId"] == "innki-chat-42"
    assert d1["turnCount"] == 1
    assert d1["messageCount"] == 1
    assert d1["requestId"].startswith("req_")
    assert d1["rewrittenPrompt"]

    # Append downstream assistant reply + canvas metadata.
    appended = client.post(
        f"/api/v1/conversations/{conv_id}/messages",
        headers=headers,
        json={
            "role": "assistant",
            "content": "Solved: x = 2, y = -1, z = 4",
            "metadata": {"canvasSummary": "Wrote 3-step Gaussian elimination"},
        },
    )
    assert appended.status_code == 201
    assert appended.json()["messageCount"] == 2
    assert appended.json()["turnCount"] == 1

    # Turn 2 continues the conversation by externalId and includes inline previousAssistantReply batch check.
    t2 = client.post(
        "/api/v1/rewrite",
        headers=headers,
        json={
            "externalId": "innki-chat-42",
            "prompt": "explain the steps",
            "context": {"mode": "ask"},
        },
    )
    assert t2.status_code == 200
    d2 = t2.json()
    assert d2["conversationId"] == conv_id
    assert d2["turnCount"] == 2
    assert d2["messageCount"] == 3
    assert "explain the steps" in d2["rewrittenPrompt"]
    assert "x = 2" in d2["rewrittenPrompt"]

    # Cannot seed an already populated conversation (409).
    seeded_conflict = client.post(
        "/api/v1/rewrite",
        headers=headers,
        json={
            "conversationId": conv_id,
            "prompt": "again",
            "seedHistory": [{"role": "user", "content": "old"}],
        },
    )
    assert seeded_conflict.status_code == 409
    assert seeded_conflict.json()["error"]["code"] == "conversation_already_seeded"

    # Reset only clears history while keeping the conversation ID.
    reset_res = client.delete(f"/api/v1/conversations/{conv_id}?resetOnly=true", headers=headers)
    assert reset_res.status_code == 200
    assert reset_res.json() == {"conversationId": conv_id, "deleted": False, "reset": True}
    detail = client.get(f"/api/v1/conversations/{conv_id}", headers=headers).json()
    assert detail["messageCount"] == 0 and detail["messages"] == []

    # Delete by external ID removes the thread completely.
    del_res = client.delete("/api/v1/conversations/by-external/innki-chat-42", headers=headers)
    assert del_res.status_code == 200
    assert del_res.json()["deleted"] is True
    assert client.get(f"/api/v1/conversations/{conv_id}", headers=headers).status_code == 404


def test_v1_mid_chat_seed_and_inline_assistant_reply_and_batch_messages(client):
    _, _, api_key = _provision_dev(client)
    headers = {"Authorization": f"Bearer {api_key}"}

    res = client.post(
        "/api/v1/rewrite",
        headers=headers,
        json={
            "prompt": "make step 2 bigger",
            "externalId": "mid-chat-1",
            "seedHistory": [
                {"role": "user", "content": "solve x^2 - 4 = 0"},
                {"role": "assistant", "content": "x = 2 or x = -2", "metadata": {"canvasActions": ["write_steps"]}},
            ],
            "previousAssistantReply": "Highlighted step 2 in blue.",
            "previousAssistantMetadata": {"scope": "selection"},
        },
    )
    assert res.status_code == 200
    conv_id = res.json()["conversationId"]
    assert res.json()["messageCount"] == 4  # 2 seed + 1 prev assistant + 1 current user

    batch = client.post(
        f"/api/v1/conversations/{conv_id}/messages",
        headers=headers,
        json={
            "messages": [
                {"role": "assistant", "content": "Scaled step 2 by 2x."},
                {"role": "user", "content": "looks great"},
            ]
        },
    )
    assert batch.status_code == 201
    assert batch.json()["appendedCount"] == 2
    assert batch.json()["messageCount"] == 6

    # Ephemeral rewrite does not persist.
    eph = client.post(
        "/api/v1/rewrite",
        headers=headers,
        json={"prompt": "hello", "persist": False, "seedHistory": [{"role": "user", "content": "hi"}]},
    )
    assert eph.status_code == 200
    assert eph.json()["conversationId"] is None
    assert eph.json()["rewrittenPrompt"] == "hello"


def test_v1_rewrite_is_retry_safe_when_llm_fails(client, monkeypatch):
    _, _, api_key = _provision_dev(client)
    headers = {"Authorization": f"Bearer {api_key}"}

    class FailingLLM(LLMProvider):
        def complete(self, task: Task, system: str, user: str) -> str:
            raise RuntimeError("boom")

    monkeypatch.setattr("api.routes.dev_services.get_tier_provider", lambda _tier: FailingLLM())
    with_no_raise = client.__class__(app, raise_server_exceptions=False)
    res = with_no_raise.post(
        "/api/v1/rewrite",
        headers=headers,
        json={
            "externalId": "retry-test",
            "prompt": "solve system",
            "seedHistory": [{"role": "user", "content": "prior"}],
            "previousAssistantReply": "prior reply",
        },
    )
    assert res.status_code == 500
    # Nothing was persisted on failure, so retrying won't duplicate or 409.
    assert client.get("/api/v1/conversations", headers=headers).json() == []


def test_v1_pinned_profile_mismatch_and_per_key_rate_limit(client):
    dev_headers, profile, api_key = _provision_dev(client, rate_limit=5)
    other_prof = client.post(
        "/api/dev/profiles",
        headers=dev_headers,
        json={"name": "Other", "guideline": "Other guideline."},
    ).json()
    headers = {"Authorization": f"Bearer {api_key}"}

    mismatch = client.post(
        "/api/v1/rewrite",
        headers=headers,
        json={"prompt": "hi", "profileId": other_prof["id"]},
    )
    assert mismatch.status_code == 403
    assert mismatch.json()["error"]["code"] == "forbidden"

    # Key has rateLimitPerMinute=5 (and 1 request above was stopped after auth check, so 4 left).
    for _ in range(4):
        assert client.get("/api/v1/profiles", headers=headers).status_code == 200
    limited = client.get("/api/v1/profiles", headers=headers)
    assert limited.status_code == 429
    assert limited.json()["error"]["code"] == "rate_limited"
    assert "retry-after" in limited.headers
    assert profile["id"]


def test_v1_body_limits_cors_on_413_and_uniform_404_405(client):
    # /api/generate still enforces 64 KB AND now includes CORS headers on 413.
    big_ui = '{"mode":"text","text":"' + ("x" * 70_000) + '"}'
    res_ui = client.post(
        "/api/generate",
        content=big_ui,
        headers={"Content-Type": "application/json", "Origin": "http://localhost:5173"},
    )
    assert res_ui.status_code == 413
    assert res_ui.headers["access-control-allow-origin"] == "http://localhost:5173"
    assert res_ui.json()["error"]["code"] == "payload_too_large"
    assert res_ui.json()["error"]["requestId"].startswith("req_")

    # /api/v1/* allows payloads > 64 KB (up to 4 MB).
    _, _, api_key = _provision_dev(client)
    res_v1 = client.post(
        "/api/v1/rewrite",
        headers={"Authorization": f"Bearer {api_key}"},
        json={
            "prompt": "summarize my notes",
            "persist": False,
            "seedHistory": [{"role": "user", "content": "a" * 80_000}],
        },
    )
    assert res_v1.status_code == 200

    # Uniform error shape on 404 and 405.
    r404 = client.get("/api/does-not-exist")
    assert r404.status_code == 404
    assert r404.json()["error"]["code"] == "not_found"
    assert r404.json()["error"]["requestId"].startswith("req_")

    r405 = client.get("/api/generate")
    assert r405.status_code == 405
    assert r405.json()["error"]["code"] == "method_not_allowed"
