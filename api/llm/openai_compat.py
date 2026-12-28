"""The real AI: any OpenAI-compatible chat-completions API (OpenRouter, Groq, Z.ai, ...).

"OpenAI-compatible" means POST {base_url}/chat/completions with a model name and messages,
returning choices[0].message.content (plus optional usage metadata). Provider quirks live in
PROVIDERS and model-aware helpers below.
"""

import json
import logging
import os
import time
from dataclasses import dataclass, field

import httpx

from api.errors import AppError
from api.llm.provider import CompletionResult, LLMProvider, Task

log = logging.getLogger("promtier")


@dataclass(frozen=True)
class ProviderInfo:
    """What differs between OpenAI-compatible providers."""

    base_url: str
    key_env: str  # the environment variable that holds this provider's API key
    headers: dict[str, str] = field(default_factory=dict)
    extra_body: dict = field(default_factory=dict)
    # Whether it can try backup models itself, within one request (OpenRouter's `models` list).
    model_fallbacks: bool = False


PROVIDERS: dict[str, ProviderInfo] = {
    "openrouter": ProviderInfo(
        base_url="https://openrouter.ai/api/v1",
        key_env="LLM_API_KEY",
        headers={"HTTP-Referer": "https://github.com/Xayn0/promtier", "X-Title": "Promtier"},
        extra_body={"reasoning": {"enabled": False, "exclude": True}},
        model_fallbacks=True,
    ),
    "groq": ProviderInfo(
        base_url="https://api.groq.com/openai/v1",
        key_env="GROQ_API_KEY",
        # Reasoning flags are injected selectively by _provider_extra_body() below so
        # non-reasoning Groq models do not reject requests with HTTP 400.
        extra_body={},
    ),
    "zai": ProviderInfo(
        base_url="https://api.z.ai/api/paas/v4",
        key_env="ZAI_API_KEY",
    ),
}

# Models known to accept Groq's reasoning_effort / include_reasoning parameters.
_GROQ_REASONING_MARKERS = ("gpt-oss", "qwen3", "qwen/qwen3", "deepseek-r1")

# Default large-context windows for known model families (override with MODEL_CONTEXT_WINDOWS).
_DEFAULT_GROQ_MAX_INPUT = 6_000
_DEFAULT_OPENROUTER_CONTEXT = 128_000
_ONE_MILLION_MARKERS = (
    "gemini-2.5",
    "gemini-2.0",
    "gemini-1.5",
    "gemini-3",
    "llama-4-scout",
    "qwen3-coder",
    "grok-4",
)

# Shared default deadline per request (seconds). LLM_TIMEOUT_SECONDS overrides it.
DEADLINE_SECONDS = 25.0
RETRY_STATUSES = {429, 500, 502, 503, 504}
BACKOFF_SECONDS = 1.0


@dataclass(frozen=True)
class TaskSettings:
    temperature: float
    max_tokens: int
    json: bool = False


TASKS: dict[Task, TaskSettings] = {
    "generate": TaskSettings(temperature=0.4, max_tokens=1000),
    "next_question": TaskSettings(temperature=0.2, max_tokens=500, json=True),
    "translate": TaskSettings(temperature=0.0, max_tokens=1200),
    "developer_rewrite": TaskSettings(temperature=0.25, max_tokens=1500),
    "summarize": TaskSettings(temperature=0.1, max_tokens=800),
}


def _provider_extra_body(provider_name: str, model: str) -> dict:
    """Return provider/model-specific request fields."""
    info = PROVIDERS[provider_name]
    if provider_name == "groq":
        low = model.lower()
        if any(marker in low for marker in _GROQ_REASONING_MARKERS):
            return {"reasoning_effort": "low", "include_reasoning": False}
        return {}
    return dict(info.extra_body)


def _parse_context_window_overrides() -> dict[str, int]:
    """Parse MODEL_CONTEXT_WINDOWS='openrouter:vendor/model=1000000,groq:m=32000'."""
    overrides: dict[str, int] = {}
    raw = os.getenv("MODEL_CONTEXT_WINDOWS", "")
    for item in raw.split(","):
        entry = item.strip()
        if not entry or "=" not in entry:
            continue
        key, _, val = entry.partition("=")
        key = key.strip().lower()
        try:
            tokens = int(val.strip())
        except ValueError:
            log.warning("MODEL_CONTEXT_WINDOWS: ignoring malformed entry %r", entry)
            continue
        if tokens > 0:
            overrides[key] = tokens
    return overrides


def model_limits(provider_name: str, model: str) -> tuple[int, int]:
    """Return (context_window, max_input_tokens) for a provider:model pair."""
    overrides = _parse_context_window_overrides()
    key = f"{provider_name}:{model}".lower()
    if key in overrides:
        ctx = overrides[key]
        return ctx, max(1_000, ctx - 4_000)

    if provider_name == "groq":
        raw_groq_cap = os.getenv("GROQ_MAX_INPUT_TOKENS", "").strip()
        try:
            max_in = int(raw_groq_cap) if raw_groq_cap else _DEFAULT_GROQ_MAX_INPUT
        except ValueError:
            log.warning("GROQ_MAX_INPUT_TOKENS=%r is not an integer; using %d", raw_groq_cap, _DEFAULT_GROQ_MAX_INPUT)
            max_in = _DEFAULT_GROQ_MAX_INPUT
        if max_in <= 0:
            max_in = _DEFAULT_GROQ_MAX_INPUT
        return 128_000, max_in

    low = model.lower()
    if any(marker in low for marker in _ONE_MILLION_MARKERS):
        ctx = 1_000_000
    else:
        ctx = _DEFAULT_OPENROUTER_CONTEXT
    return ctx, max(1_000, ctx - 4_000)


class ProviderError(AppError):
    """A failed AI call. `fallthrough` says whether another provider might succeed."""

    def __init__(self, code: str, message: str, fallthrough: bool):
        super().__init__(code, message)
        self.fallthrough = fallthrough


class OpenAICompatProvider(LLMProvider):
    def __init__(
        self,
        api_key: str,
        model: str,
        provider: str = "openrouter",
        base_url: str | None = None,
        fallback_models: tuple[str, ...] = (),
        deadline_seconds: float = DEADLINE_SECONDS,
        transport: httpx.BaseTransport | None = None,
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
        self._context_window, self._max_input_tokens = model_limits(provider, model)
        self._client = httpx.Client(
            base_url=(base_url or self.info.base_url).rstrip("/"),
            timeout=httpx.Timeout(deadline_seconds, connect=min(5.0, deadline_seconds)),
            transport=transport,
            headers={"Authorization": f"Bearer {api_key}", **self.info.headers},
        )

    @property
    def max_context_tokens(self) -> int:
        return self._context_window

    @property
    def max_input_tokens(self) -> int:
        return self._max_input_tokens

    def request_body(self, task: Task, system: str, user: str) -> dict:
        settings = TASKS[task]
        body: dict = {
            "model": self.model,
            "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}],
            "temperature": settings.temperature,
            "max_tokens": settings.max_tokens,
            **_provider_extra_body(self.name, self.model),
        }
        if settings.json:
            body["response_format"] = {"type": "json_object"}
        if self.fallback_models:
            body["models"] = [self.model, *self.fallback_models]
        return body

    def complete(self, task: Task, system: str, user: str) -> str:
        return self.complete_with_meta(task, system, user).text

    def complete_with_meta(
        self,
        task: Task,
        system: str,
        user: str,
        *,
        deadline_at: float | None = None,
        estimated_input_tokens: int | None = None,
    ) -> CompletionResult:
        _ = estimated_input_tokens
        effective_deadline = deadline_at if deadline_at is not None else self._clock() + self.deadline_seconds
        return self.complete_by_meta(task, system, user, deadline_at=effective_deadline, retry=True)

    def complete_by(self, task: Task, system: str, user: str, deadline_at: float, retry: bool = True) -> str:
        return self.complete_by_meta(task, system, user, deadline_at=deadline_at, retry=retry).text

    def complete_by_meta(
        self, task: Task, system: str, user: str, deadline_at: float, retry: bool = True
    ) -> CompletionResult:
        """One call that must finish by `deadline_at` (a clock() time)."""
        body = self.request_body(task, system, user)
        started = self._clock()
        for attempt in (1, 2):
            status, raw = self._post(body, deadline_at)
            time_left = deadline_at - self._clock()
            if retry and status in RETRY_STATUSES and attempt == 1 and time_left > (deadline_at - started) / 2:
                self._sleep(BACKOFF_SECONDS)
                continue
            return _parse_reply(status, raw, provider=self.name, default_model=self.model)
        raise AssertionError("unreachable")

    def _post(self, body: dict, deadline_at: float) -> tuple[int, bytes]:
        """Send the request and read the whole reply, strictly bounded by remaining deadline."""
        remaining = deadline_at - self._clock()
        if remaining <= 0:
            raise ProviderError("upstream", "The AI took too long to answer. Please try again.", True)
        timeout = httpx.Timeout(remaining, connect=min(5.0, remaining))
        try:
            with self._client.stream("POST", "/chat/completions", json=body, timeout=timeout) as res:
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


def _int_or_none(value: object) -> int | None:
    if isinstance(value, bool):
        return None
    if isinstance(value, int) and value >= 0:
        return value
    return None


def _parse_reply(status: int, raw: bytes, *, provider: str, default_model: str) -> CompletionResult:
    """Turn the API's response into a CompletionResult or raise ProviderError."""
    if status == 429:
        raise ProviderError("rate_limited", "The free AI quota is busy right now. Wait a minute and try again.", True)
    if status in (401, 403):
        raise ProviderError("missing_key", "The AI provider rejected the API key.", True)
    if status == 413:
        log.warning("AI provider %s returned HTTP 413 (input too large)", provider)
        raise ProviderError("upstream", "The request exceeded this model's input limit.", True)
    if status >= 400:
        log.warning("AI provider %s returned HTTP %s", provider, status)
        raise ProviderError("upstream", "The AI service returned an error. Please try again.", status >= 500)
    try:
        data = json.loads(raw)
        content = data["choices"][0]["message"].get("content") or ""
    except (ValueError, KeyError, IndexError, TypeError) as exc:
        raise ProviderError("upstream", "The AI returned an unexpected response.", True) from exc
    actual_model = str(data.get("model") or default_model)
    log.info("AI reply from %s (%s)", actual_model, provider)
    if not content.strip():
        raise ProviderError("upstream", "The AI returned an empty answer. Please try again.", True)

    usage = data.get("usage") if isinstance(data.get("usage"), dict) else {}
    return CompletionResult(
        text=content,
        provider=provider,
        model=actual_model,
        prompt_tokens=_int_or_none(usage.get("prompt_tokens")),
        completion_tokens=_int_or_none(usage.get("completion_tokens")),
        total_tokens=_int_or_none(usage.get("total_tokens")),
    )


def _reply_text(status: int, raw: bytes) -> str:
    return _parse_reply(status, raw, provider="openrouter", default_model="?").text
