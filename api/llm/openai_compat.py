"""The real AI: any OpenAI-compatible chat-completions API (OpenRouter, Groq, Z.ai, ...).

"OpenAI-compatible" means the API takes the same request shape as OpenAI's: POST
{base_url}/chat/completions with a model name and a list of messages, and answers with
choices[0].message.content. Many providers copy that format, so one client serves them all;
the small differences between them ("quirks") live in PROVIDERS below.

Each call sends two messages:
- the *system* message: the standing instructions for this task (api/prompts/<task>.md), which
  the model treats as its job description;
- the *user* message: this particular request (the brief that engine.build_brief writes).

With LLM_PROVIDER=openrouter the app uses one of these; with LLM_PROVIDER=chain it tries several
in order (api/llm/chain.py). See docs/LLM.md.
"""

import json
import logging
import time
from dataclasses import dataclass, field

import httpx

from api.errors import AppError
from api.llm.provider import LLMProvider, Task

log = logging.getLogger("promtier")


@dataclass(frozen=True)
class ProviderInfo:
    """What differs between OpenAI-compatible providers."""

    base_url: str
    key_env: str  # the environment variable that holds this provider's API key
    headers: dict[str, str] = field(default_factory=dict)  # extra headers it understands
    # Extra request fields it understands. Sending a field a provider doesn't know can get the
    # whole request rejected, so each provider only gets its own.
    extra_body: dict = field(default_factory=dict)
    # Whether it can try backup models itself, within one request (OpenRouter's `models` list).
    model_fallbacks: bool = False


PROVIDERS: dict[str, ProviderInfo] = {
    "openrouter": ProviderInfo(
        base_url="https://openrouter.ai/api/v1",
        key_env="LLM_API_KEY",
        # Optional OpenRouter headers: they name the app on OpenRouter's side.
        headers={"HTTP-Referer": "https://github.com/Xayn0/promtier", "X-Title": "Promtier"},
        # Reasoning models "think" before answering, and that thinking counts against max_tokens.
        # Left on, it used up the whole budget and left an empty answer (seen in the eval), and it
        # made calls slower. These tasks are short and well specified, so it's off; models that
        # can't switch it off ignore this. `exclude` keeps any thinking out of the reply.
        extra_body={"reasoning": {"enabled": False, "exclude": True}},
        model_fallbacks=True,
    ),
    "groq": ProviderInfo(
        base_url="https://api.groq.com/openai/v1",
        key_env="GROQ_API_KEY",
        # Groq's way of saying the same for gpt-oss models: think briefly, and leave the thinking
        # out of the reply.
        extra_body={"reasoning_effort": "low", "include_reasoning": False},
    ),
    "zai": ProviderInfo(
        # Z.ai, the makers of GLM; GLM-4.x Flash models are free there. Not in use yet.
        base_url="https://api.z.ai/api/paas/v4",
        key_env="ZAI_API_KEY",
    ),
}

# Vercel stops a function after 30 s (vercel.json), so one call must finish well before that.
# A *timeout* is how long the HTTP client waits before giving up. httpx's own timeouts count the
# gap between bytes, not the total: a provider that sends a byte now and then (OpenRouter keeps
# slow connections alive that way) would never trip them. So the reply is read in chunks and
# cut off once DEADLINE_SECONDS have passed in total (LLM_TIMEOUT_SECONDS overrides it).
DEADLINE_SECONDS = 25.0
# One retry for errors that are often momentary (busy or a server hiccup), after a short pause.
# Waiting before retrying ("backoff") gives the other side a moment instead of hammering it.
RETRY_STATUSES = {429, 500, 502, 503, 504}
BACKOFF_SECONDS = 1.0


@dataclass(frozen=True)
class TaskSettings:
    # temperature: how much randomness the model uses when picking words. 0 = always the most
    # likely wording (right for translation), higher = more varied (fine for writing a prompt).
    temperature: float
    # The longest reply allowed, in tokens (word pieces, about 3/4 of a word each). Thinking is
    # switched off, so these only need to fit the answer. Keep them modest: Groq counts the
    # requested max_tokens against its per-minute token limit, so big caps use up the free tier.
    max_tokens: int
    # JSON mode: ask the API to make the model reply with a valid JSON object only. Models that
    # don't support it ignore the setting, and engine.py still validates the reply either way.
    json: bool = False


TASKS: dict[Task, TaskSettings] = {
    "generate": TaskSettings(temperature=0.4, max_tokens=1500),
    "next_question": TaskSettings(temperature=0.2, max_tokens=700, json=True),
    "translate": TaskSettings(temperature=0.0, max_tokens=1200),
}


class ProviderError(AppError):
    """A failed AI call. `fallthrough` says whether another provider might succeed where this one
    failed (busy, down, too slow, bad key), as opposed to a request it rejected as invalid, which
    another provider would most likely reject too."""

    def __init__(self, code: str, message: str, fallthrough: bool):
        super().__init__(code, message)
        self.fallthrough = fallthrough


class OpenAICompatProvider(LLMProvider):
    def __init__(
        self,
        api_key: str,
        model: str,
        provider: str = "openrouter",  # a key of PROVIDERS
        base_url: str | None = None,  # overrides the provider's usual address (LLM_BASE_URL)
        fallback_models: tuple[str, ...] = (),
        deadline_seconds: float = DEADLINE_SECONDS,
        transport: httpx.BaseTransport | None = None,  # tests pass a fake one; see test_openai_compat.py
        sleep=time.sleep,
        clock=time.monotonic,
    ):
        self.name = provider
        self.info = PROVIDERS[provider]
        self.model = model
        self.fallback_models = fallback_models if self.info.model_fallbacks else ()
        self.deadline_seconds = deadline_seconds
        self._sleep = sleep
        self._clock = clock
        # One client for the provider's lifetime (get_provider is cached), so connections are reused.
        self._client = httpx.Client(
            base_url=(base_url or self.info.base_url).rstrip("/"),
            # Also wait no longer than the deadline for the first byte (5 s to connect).
            timeout=httpx.Timeout(deadline_seconds, connect=5.0),
            transport=transport,
            headers={"Authorization": f"Bearer {api_key}", **self.info.headers},
        )

    def request_body(self, task: Task, system: str, user: str) -> dict:
        settings = TASKS[task]
        body: dict = {
            "model": self.model,
            "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}],
            "temperature": settings.temperature,
            "max_tokens": settings.max_tokens,
            **self.info.extra_body,
        }
        if settings.json:
            body["response_format"] = {"type": "json_object"}
        if self.fallback_models:
            # Fallback models: if the first model is down or overloaded, OpenRouter tries the next
            # ones in this list itself, within the same request.
            body["models"] = [self.model, *self.fallback_models]
        return body

    def complete(self, task: Task, system: str, user: str) -> str:
        return self.complete_by(task, system, user, deadline_at=self._clock() + self.deadline_seconds)

    def complete_by(self, task: Task, system: str, user: str, deadline_at: float, retry: bool = True) -> str:
        """One call that must finish by `deadline_at` (a clock() time). The chain passes a shared
        deadline and retry=False: instead of waiting to retry, it moves on to the next provider."""
        body = self.request_body(task, system, user)
        started = self._clock()
        for attempt in (1, 2):
            status, raw = self._post(body, deadline_at)
            # Retry a momentary error once, if at least half the time is still left.
            time_left = deadline_at - self._clock()
            if retry and status in RETRY_STATUSES and attempt == 1 and time_left > (deadline_at - started) / 2:
                self._sleep(BACKOFF_SECONDS)
                continue
            return _reply_text(status, raw)
        raise AssertionError("unreachable")  # the loop always returns or raises

    def _post(self, body: dict, deadline_at: float) -> tuple[int, bytes]:
        """Send the request and read the whole reply, giving up at the deadline."""
        try:
            with self._client.stream("POST", "/chat/completions", json=body) as res:
                chunks = []
                for chunk in res.iter_bytes():
                    chunks.append(chunk)
                    if self._clock() > deadline_at:
                        raise httpx.ReadTimeout("deadline passed")
                return res.status_code, b"".join(chunks)
        except httpx.TimeoutException as exc:
            raise ProviderError("upstream", "The AI took too long to answer. Please try again.", True) from exc
        except httpx.HTTPError as exc:
            raise ProviderError("upstream", "Couldn't reach the AI service.", True) from exc


def _reply_text(status: int, raw: bytes) -> str:
    """Turn the API's answer into the reply text, or one of our error codes (api/errors.py)."""
    if status == 429:
        raise ProviderError("rate_limited", "The free AI quota is busy right now. Wait a minute and try again.", True)
    if status in (401, 403):
        raise ProviderError("missing_key", "The AI provider rejected the API key.", True)
    if status >= 400:
        # Log the status for us; the body might echo request details, so it isn't shown to users.
        log.warning("AI provider returned HTTP %s", status)
        # 5xx: the provider's problem, so another one may work. Other 4xx: our request was refused.
        raise ProviderError("upstream", "The AI service returned an error. Please try again.", status >= 500)
    try:
        data = json.loads(raw)
        content = data["choices"][0]["message"].get("content") or ""
    except (ValueError, KeyError, IndexError, TypeError) as exc:
        raise ProviderError("upstream", "The AI returned an unexpected response.", True) from exc
    # Which model actually answered (a fallback, if the first was busy): useful when tuning.
    log.info("AI reply from %s", data.get("model", "?"))
    if not content.strip():
        raise ProviderError("upstream", "The AI returned an empty answer. Please try again.", True)
    return content
