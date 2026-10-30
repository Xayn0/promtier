"""The OpenRouter provider, with a fake HTTP server: no real requests and no real key.

httpx.MockTransport stands in for the network: every request the client "sends" is handed to a
function here, which records it and returns whatever response the test wants.
"""

import json

import httpx
import pytest

from api.engine import next_question
from api.errors import AppError
from api.llm import get_provider
from api.llm.openai_compat import OpenAICompatProvider
from api.prompts import SYSTEM_PROMPTS
from api.schemas import NextQuestionRequest

FAKE_KEY = "sk-or-v1-test-not-a-real-key"


def reply(content: str, status: int = 200) -> httpx.Response:
    return httpx.Response(status, json={"choices": [{"message": {"role": "assistant", "content": content}}]})


class FakeServer:
    """Answers with the given responses in order, and keeps every request it got."""

    def __init__(self, *responses):
        self.responses = list(responses)
        self.requests: list[httpx.Request] = []

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        result = self.responses.pop(0)
        if isinstance(result, Exception):
            raise result
        return result

    def body(self, n: int = 0) -> dict:
        return json.loads(self.requests[n].content)


def provider(server: FakeServer, fallbacks: tuple[str, ...] = ()) -> OpenAICompatProvider:
    return OpenAICompatProvider(
        api_key=FAKE_KEY,
        model="vendor/model:free",
        fallback_models=fallbacks,
        transport=httpx.MockTransport(server),
        sleep=lambda _: None,  # no real waiting before a retry
    )


def test_request_shape_for_each_task():
    server = FakeServer(reply("a prompt"), reply('{"done": true}'), reply("hello"))
    llm = provider(server)
    assert llm.complete("generate", "SYS", "USER") == "a prompt"
    llm.complete("next_question", "SYS", "USER")
    llm.complete("translate", "SYS", "Hallo")

    first = server.requests[0]
    assert first.url == "https://openrouter.ai/api/v1/chat/completions"
    assert first.headers["authorization"] == f"Bearer {FAKE_KEY}"
    assert first.headers["x-title"] == "Promtier"

    generate, question, translate = (server.body(i) for i in range(3))
    assert generate["model"] == "vendor/model:free"
    assert generate["messages"] == [{"role": "system", "content": "SYS"}, {"role": "user", "content": "USER"}]
    assert generate["temperature"] == 0.4 and "response_format" not in generate
    assert question["temperature"] == 0.2 and question["response_format"] == {"type": "json_object"}
    assert translate["temperature"] == 0.0
    assert "models" not in generate  # no fallbacks configured


def test_fallback_models_are_sent():
    server = FakeServer(reply("ok"))
    provider(server, fallbacks=("other/model:free",)).complete("generate", "S", "U")
    assert server.body()["models"] == ["vendor/model:free", "other/model:free"]


@pytest.mark.parametrize(
    ("status", "code"),
    [(429, "rate_limited"), (401, "missing_key"), (403, "missing_key"), (500, "upstream"), (400, "upstream")],
)
def test_error_statuses_map_to_our_codes(status, code):
    # 429 and 500 are retried once first, so give them two failures.
    server = FakeServer(httpx.Response(status, json={"error": {"message": f"echo {FAKE_KEY}"}}), httpx.Response(status))
    with pytest.raises(AppError) as err:
        provider(server).complete("generate", "S", "U")
    assert err.value.code == code
    assert FAKE_KEY not in err.value.message  # the key never reaches the user


def test_a_momentary_error_is_retried_once():
    server = FakeServer(httpx.Response(503), reply("second time lucky"))
    assert provider(server).complete("generate", "S", "U") == "second time lucky"
    assert len(server.requests) == 2


def test_a_timeout_is_upstream():
    server = FakeServer(httpx.ReadTimeout("slow"))
    with pytest.raises(AppError) as err:
        provider(server).complete("generate", "S", "U")
    assert err.value.code == "upstream"
    assert len(server.requests) == 1  # no retry: it would run past Vercel's 30 s limit


@pytest.mark.parametrize("bad", [httpx.Response(200, text="not json"), httpx.Response(200, json={}), reply("   ")])
def test_unusable_bodies_are_upstream(bad):
    with pytest.raises(AppError) as err:
        provider(FakeServer(bad)).complete("generate", "S", "U")
    assert err.value.code == "upstream"


def test_invalid_question_json_gets_one_more_try_then_upstream():
    req = NextQuestionRequest(mode="mcq", goal="A cover letter")
    good = '{"done": false, "question": {"id": "tone", "type": "yesno", "text": "Formal?", "isLast": true}}'

    server = FakeServer(reply("Sure! Here is a question: what tone?"), reply(good))
    result = next_question(req, provider(server))
    assert result.question.id == "tone" and result.question.is_last is True
    assert "Reply with the JSON object only" in server.body(1)["messages"][1]["content"]

    server = FakeServer(reply("nope"), reply("still nope"))
    with pytest.raises(AppError) as err:
        next_question(req, provider(server))
    assert err.value.code == "upstream"


def test_the_system_prompts_are_real_and_free_of_editor_notes():
    for name, text in SYSTEM_PROMPTS.items():
        assert "<!--" not in text and "TODO" not in text, name
    assert "isLast" in SYSTEM_PROMPTS["next_question"]


def test_get_provider_selects_openrouter(monkeypatch):
    monkeypatch.setenv("LLM_PROVIDER", "openrouter")
    monkeypatch.setenv("LLM_API_KEY", FAKE_KEY)
    monkeypatch.setenv("LLM_MODEL", "vendor/model:free")
    monkeypatch.setenv("LLM_FALLBACK_MODELS", "a/b:free, c/d:free")
    get_provider.cache_clear()
    try:
        llm = get_provider()
        assert isinstance(llm, OpenAICompatProvider)
        assert llm.fallback_models == ("a/b:free", "c/d:free")
    finally:
        get_provider.cache_clear()


def test_openrouter_without_a_key_is_missing_key(client, monkeypatch):
    monkeypatch.setenv("LLM_PROVIDER", "openrouter")
    monkeypatch.setenv("LLM_API_KEY", "")
    get_provider.cache_clear()
    res = client.post("/api/generate", json={"mode": "text", "text": "Hi"})
    assert res.status_code == 503
    assert res.json()["error"]["code"] == "missing_key"


def test_a_reply_that_trickles_past_the_deadline_is_cut_off():
    # A provider can keep a slow connection alive by sending a byte now and then; httpx's own
    # timeouts never fire then, so the provider checks the total time itself.
    class Clock:
        now = 0.0

        def __call__(self):
            self.now += 10  # every check, 10 s have passed
            return self.now

    def trickle():
        yield b"{"
        yield b" "
        yield b"}"

    server = FakeServer(httpx.Response(200, content=trickle()))
    llm = OpenAICompatProvider(
        api_key=FAKE_KEY, model="m", transport=httpx.MockTransport(server), deadline_seconds=25, clock=Clock()
    )
    with pytest.raises(AppError) as err:
        llm.complete("generate", "S", "U")
    assert err.value.code == "upstream" and "too long" in err.value.message
