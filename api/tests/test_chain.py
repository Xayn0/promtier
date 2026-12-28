"""The provider chain (api/llm/chain.py) and per-provider quirks, with fake HTTP servers.

Each fake provider has its own MockTransport, so a test can make Groq busy and OpenRouter fine,
and check which one answered, in what order, and with which request fields.
"""

import json

import httpx
import pytest

from api.errors import AppError
from api.llm import get_provider, parse_chain
from api.llm.chain import ChainProvider
from api.llm.openai_compat import OpenAICompatProvider

FAKE_KEYS = {"groq": "gsk_test_not_real", "openrouter": "sk-or-v1-test-not-real"}


def reply(content: str, status: int = 200) -> httpx.Response:
    return httpx.Response(status, json={"choices": [{"message": {"content": content}}]})


class Clock:
    """A clock the test controls; every request "takes" `step` seconds."""

    def __init__(self, step: float = 0.0):
        self.now = 0.0
        self.step = step

    def __call__(self) -> float:
        return self.now


def fake(name: str, responses: list, calls: list, clock: Clock, model: str = "m") -> OpenAICompatProvider:
    def handler(request: httpx.Request) -> httpx.Response:
        calls.append((name, json.loads(request.content), request.headers))
        clock.now += clock.step
        result = responses.pop(0)
        if isinstance(result, Exception):
            raise result
        return result

    return OpenAICompatProvider(
        api_key=FAKE_KEYS[name],
        model=model,
        provider=name,
        fallback_models=("backup/model:free",),
        transport=httpx.MockTransport(handler),
        sleep=lambda _: None,
        clock=clock,
    )


def chain(groq: list, openrouter: list, clock: Clock | None = None, deadline: float = 25):
    clock = clock or Clock()
    calls: list = []
    providers = [fake("groq", groq, calls, clock), fake("openrouter", openrouter, calls, clock)]
    return ChainProvider(providers, deadline_seconds=deadline, clock=clock), calls


def test_the_first_provider_answers_and_the_rest_are_not_called():
    llm, calls = chain([reply("from groq")], [reply("from openrouter")])
    assert llm.complete("generate", "S", "U") == "from groq"
    assert [c[0] for c in calls] == ["groq"]


@pytest.mark.parametrize(
    "failure",
    [httpx.Response(429), httpx.Response(503), httpx.ReadTimeout("slow"), httpx.Response(401), reply("  ")],
    ids=["busy-429", "down-503", "timeout", "bad-key-401", "empty-answer"],
)
def test_falls_through_to_the_next_provider(failure):
    llm, calls = chain([failure], [reply("from openrouter")])
    assert llm.complete("generate", "S", "U") == "from openrouter"
    assert [c[0] for c in calls] == ["groq", "openrouter"]  # no retry on Groq: straight to the next


def test_an_invalid_request_is_not_passed_on():
    llm, calls = chain([httpx.Response(400)], [reply("never asked")])
    with pytest.raises(AppError) as err:
        llm.complete("generate", "S", "U")
    assert err.value.code == "upstream"
    assert [c[0] for c in calls] == ["groq"]


def test_when_every_provider_fails_the_last_error_is_shown():
    llm, _ = chain([httpx.Response(429)], [httpx.Response(429)])
    with pytest.raises(AppError) as err:
        llm.complete("generate", "S", "U")
    assert err.value.code == "rate_limited"


def test_one_shared_deadline_for_the_whole_chain():
    # Groq takes 23 of the 25 s and then fails: too little time is left to start OpenRouter.
    clock = Clock(step=23)
    llm, calls = chain([httpx.Response(503)], [reply("too late")], clock=clock)
    with pytest.raises(AppError):
        llm.complete("generate", "S", "U")
    assert [c[0] for c in calls] == ["groq"]


def test_each_provider_gets_only_its_own_request_fields():
    clock = Clock()
    calls: list = []
    providers = [
        fake("groq", [httpx.Response(429)], calls, clock, model="qwen/qwen3.8-27b"),
        fake("openrouter", [reply("ok")], calls, clock, model="vendor/model:free"),
    ]
    llm = ChainProvider(providers, deadline_seconds=25, clock=clock)
    llm.complete("next_question", "S", "U")
    (_, groq_body, groq_headers), (_, or_body, or_headers) = calls

    assert groq_body["reasoning_effort"] == "low" and groq_body["include_reasoning"] is False
    assert "models" not in groq_body and "reasoning" not in groq_body
    assert "x-title" not in groq_headers
    assert groq_headers["authorization"] == f"Bearer {FAKE_KEYS['groq']}"

    assert or_body["models"] == ["vendor/model:free", "backup/model:free"] and "reasoning_effort" not in or_body
    assert or_headers["x-title"] == "Promtier"
    assert or_headers["authorization"] == f"Bearer {FAKE_KEYS['openrouter']}"
    assert groq_body["response_format"] == or_body["response_format"] == {"type": "json_object"}


def test_non_reasoning_groq_model_omits_reasoning_flags():
    clock = Clock()
    calls: list = []
    groq = fake("groq", [reply("ok")], calls, clock, model="llama-3.3-70b-versatile")
    assert groq.complete("generate", "S", "U") == "ok"
    _, body, _ = calls[0]
    assert "reasoning_effort" not in body
    assert "include_reasoning" not in body


def test_chain_falls_through_on_413_and_skips_too_small_provider():
    clock = Clock()
    calls: list = []
    providers = [
        fake("groq", [httpx.Response(413)], calls, clock, model="qwen/qwen3.8-27b"),
        fake("openrouter", [reply("from openrouter")], calls, clock, model="vendor/model:free"),
    ]
    llm = ChainProvider(providers, deadline_seconds=25, clock=clock)
    assert llm.complete("generate", "S", "U") == "from openrouter"
    assert [c[0] for c in calls] == ["groq", "openrouter"]

    calls.clear()
    providers2 = [
        fake("groq", [reply("never called")], calls, clock, model="qwen/qwen3.8-27b"),
        fake("openrouter", [reply("routed direct")], calls, clock, model="vendor/model:free"),
    ]
    llm2 = ChainProvider(providers2, deadline_seconds=25, clock=clock)
    res = llm2.complete_with_meta("developer_rewrite", "S", "U", estimated_input_tokens=20_000)
    assert res.text == "routed direct"
    assert [c[0] for c in calls] == ["openrouter"]


def test_parse_chain_keeps_colons_in_model_names():
    assert parse_chain("groq:openai/gpt-oss-120b, openrouter:nvidia/nemotron-3.5-super-vl:free,bad") == [
        ("groq", "openai/gpt-oss-120b"),
        ("openrouter", "nvidia/nemotron-3.5-super-vl:free"),
    ]


def _chain_env(monkeypatch, groq_key: str | None):
    monkeypatch.setenv("LLM_PROVIDER", "chain")
    monkeypatch.setenv("LLM_CHAIN", "groq:openai/gpt-oss-120b,zai:glm-4.7-flash,openrouter:vendor/model:free")
    monkeypatch.setenv("LLM_API_KEY", FAKE_KEYS["openrouter"])
    monkeypatch.delenv("ZAI_API_KEY", raising=False)
    if groq_key is None:
        monkeypatch.delenv("GROQ_API_KEY", raising=False)
    else:
        monkeypatch.setenv("GROQ_API_KEY", groq_key)
    get_provider.cache_clear()


def test_get_provider_builds_the_chain_and_skips_providers_without_a_key(monkeypatch):
    _chain_env(monkeypatch, FAKE_KEYS["groq"])
    try:
        llm = get_provider()
        assert isinstance(llm, ChainProvider)
        assert [(p.name, p.model) for p in llm.providers] == [
            ("groq", "openai/gpt-oss-120b"),
            ("openrouter", "vendor/model:free"),  # zai skipped: no ZAI_API_KEY
        ]
    finally:
        get_provider.cache_clear()


def test_health_shows_the_chain_but_no_keys(client, monkeypatch):
    _chain_env(monkeypatch, None)  # no Groq key either: only OpenRouter is usable
    res = client.get("/api/health")
    assert res.json() == {
        "status": "ok",
        "version": "2.0.0",
        "storage": "memory",
        "auth": "local",
        "provider": "chain",
        "chain": [{"provider": "openrouter", "model": "vendor/model:free"}],
    }
    for key in FAKE_KEYS.values():
        assert key not in res.text


def test_a_chain_with_no_usable_provider_is_missing_key(client, monkeypatch):
    monkeypatch.setenv("LLM_PROVIDER", "chain")
    monkeypatch.setenv("LLM_CHAIN", "groq:openai/gpt-oss-120b")
    monkeypatch.delenv("GROQ_API_KEY", raising=False)
    get_provider.cache_clear()
    res = client.post("/api/generate", json={"mode": "text", "text": "Hi"})
    assert res.status_code == 503
    assert res.json()["error"]["code"] == "missing_key"
