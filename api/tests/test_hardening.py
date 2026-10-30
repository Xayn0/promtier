"""Phase 8 hardening: the body size cap, per-field caps, CORS and the security headers."""

import json

from api.middleware import MAX_BODY_BYTES

BODY = {"mode": "text", "text": "Write a haiku"}


def test_an_oversized_body_gets_413(client):
    big = json.dumps({"mode": "text", "text": "x" * (MAX_BODY_BYTES + 1)})
    res = client.post("/api/generate", content=big, headers={"Content-Type": "application/json"})
    assert res.status_code == 413
    assert res.json()["error"]["code"] == "payload_too_large"


def test_an_oversized_body_without_content_length_gets_413(client):
    # Sent in chunks with no Content-Length header, so only the running count can catch it.
    def chunks():
        for _ in range(MAX_BODY_BYTES // 1000 + 2):
            yield b"x" * 1000

    res = client.post("/api/generate", content=chunks(), headers={"Content-Type": "application/json"})
    assert res.status_code == 413
    assert res.json()["error"]["code"] == "payload_too_large"


def _with_answer(answer: dict) -> dict:
    question = {"id": "q", "type": "text", "text": "Anything else?"}
    return {"mode": "mcq", "goal": "x", "history": [{"question": question, "answer": answer}]}


def test_answer_fields_are_capped(client):
    assert client.post("/api/generate", json=_with_answer({"text": "x" * 1000})).status_code == 200
    assert client.post("/api/generate", json=_with_answer({"text": "x" * 1001})).status_code == 422
    assert client.post("/api/generate", json=_with_answer({"otherText": "x" * 501})).status_code == 422
    assert client.post("/api/generate", json=_with_answer({"optionIds": ["a"] * 9})).status_code == 422


def test_cors_allows_the_local_frontend(client):
    res = client.post("/api/generate", json=BODY, headers={"Origin": "http://localhost:5173"})
    assert res.headers["access-control-allow-origin"] == "http://localhost:5173"


def test_cors_ignores_unknown_origins(client):
    res = client.post("/api/generate", json=BODY, headers={"Origin": "https://evil.example"})
    assert "access-control-allow-origin" not in res.headers


def test_cors_preflight(client):
    # What a browser sends before a cross-origin JSON POST.
    headers = {
        "Origin": "http://localhost:5173",
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "content-type",
    }
    res = client.options("/api/generate", headers=headers)
    assert res.status_code == 200
    assert res.headers["access-control-allow-origin"] == "http://localhost:5173"

    res = client.options("/api/generate", headers={**headers, "Origin": "https://evil.example"})
    assert "access-control-allow-origin" not in res.headers


def test_allowed_origins_come_from_the_environment(monkeypatch):
    from api.index import allowed_origins

    monkeypatch.setenv("ALLOWED_ORIGINS", "https://promtier.example, https://preview.example/")
    assert allowed_origins() == ["https://promtier.example", "https://preview.example"]


def test_security_headers_on_every_response(client):
    for res in (client.get("/api/health"), client.post("/api/generate", json=BODY)):
        assert res.headers["x-content-type-options"] == "nosniff"
        assert res.headers["content-security-policy"] == "frame-ancestors 'none'"
        assert res.headers["x-frame-options"] == "DENY"
        assert res.headers["referrer-policy"] == "strict-origin-when-cross-origin"


def test_ai_responses_are_never_cached(client):
    assert client.post("/api/generate", json=BODY).headers["cache-control"] == "no-store"
    assert "no-store" not in client.get("/api/health").headers.get("cache-control", "")


def test_error_responses_get_the_headers_too(client):
    res = client.post("/api/generate", json={"mode": "text"})
    assert res.status_code == 422
    assert res.headers["x-content-type-options"] == "nosniff"
    assert res.headers["cache-control"] == "no-store"
