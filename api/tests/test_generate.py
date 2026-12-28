"""POST /api/generate and GET /api/health."""

import pytest


def test_health(client):
    res = client.get("/api/health")
    assert res.status_code == 200
    assert res.json() == {
        "status": "ok",
        "version": "2.0.0",
        "storage": "memory",
        "auth": "local",
        "provider": "mock",
        "model": None,
    }


def test_health_names_the_real_provider_but_never_the_key(client, monkeypatch):
    monkeypatch.setenv("LLM_PROVIDER", "openrouter")
    monkeypatch.setenv("LLM_MODEL", "vendor/model:free")
    monkeypatch.setenv("LLM_API_KEY", "sk-or-v1-secret")
    res = client.get("/api/health")
    assert res.json() == {
        "status": "ok",
        "version": "2.0.0",
        "storage": "memory",
        "auth": "local",
        "provider": "openrouter",
        "model": "vendor/model:free",
    }
    assert "secret" not in res.text


def test_env_file_is_found_from_the_repo_root():
    from pathlib import Path

    from api.index import ENV_FILE

    assert ENV_FILE == Path(__file__).resolve().parents[2] / ".env"


# @pytest.mark.parametrize runs the same test once per tuple, so each mode is its own test
# (and shows up by name when one fails).
@pytest.mark.parametrize(
    "body",
    [
        {"mode": "text", "text": "Write a cover letter"},
        {"mode": "mcq", "goal": "Write a cover letter"},
        {"mode": "native", "text": "Schreib ein Anschreiben", "language": "de"},
        {"mode": "hybrid", "text": "Write a cover letter"},
    ],
    ids=["text", "mcq", "native", "hybrid"],
)
def test_generate_each_mode(client, body):
    res = client.post("/api/generate", json=body)
    assert res.status_code == 200
    prompt = res.json()["prompt"]
    assert prompt.startswith("[mock]")
    assert "## Task" in prompt


def test_generate_includes_answered_questions(client):
    history = [
        {
            "question": {
                "id": "tone",
                "type": "single",
                "text": "What tone?",
                "options": [{"id": "formal", "label": "Formal"}],
            },
            "answer": {"optionIds": ["formal"]},
        }
    ]
    res = client.post("/api/generate", json={"mode": "mcq", "goal": "An email", "history": history})
    assert res.status_code == 200
    assert "What tone? Formal" in res.json()["prompt"]


# The per-mode rules from GenerateRequest._check_mode_needs in schemas.py.
@pytest.mark.parametrize(
    ("body", "message"),
    [
        ({"mode": "text"}, "text mode needs `text`"),
        ({"mode": "text", "text": "   "}, "String should have at least 1 character"),
        ({"mode": "hybrid"}, "hybrid mode needs `text`"),
        ({"mode": "mcq"}, "mcq mode needs `goal`"),
        ({"mode": "native", "text": "Hallo"}, "native mode needs `text` and `language`"),
        ({"mode": "native", "language": "de"}, "native mode needs `text` and `language`"),
        ({"mode": "poem", "text": "x"}, None),
        ({"mode": "text", "text": "x" * 4001}, "String should have at most 4000 characters"),
    ],
    ids=[
        "text-missing",
        "text-blank",
        "hybrid-missing",
        "mcq-no-goal",
        "native-no-lang",
        "native-no-text",
        "bad-mode",
        "text-too-long",
    ],
)
def test_generate_validation_errors(client, body, message):
    res = client.post("/api/generate", json=body)
    assert res.status_code == 422
    error = res.json()["error"]
    assert error["code"] == "validation"
    if message:
        assert error["message"] == message
