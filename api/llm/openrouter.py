"""The real AI: any OpenAI-compatible chat-completions API, OpenRouter by default (the LLM step).

"OpenAI-compatible" means the API takes the same request shape as OpenAI's: POST
{base_url}/chat/completions with a model name and a list of messages, and answers with
choices[0].message.content. OpenRouter routes that request to whichever model you name, so
switching models (or providers that copy the format) is only an .env change.

Each call sends two messages:
- the *system* message: the standing instructions for this task (api/prompts/<task>.md), which
  the model treats as its job description;
- the *user* message: this particular request (the brief that engine.build_brief writes).

Settings, read from the environment (see .env.example):
LLM_BASE_URL, LLM_API_KEY, LLM_MODEL, and optionally LLM_FALLBACK_MODELS (comma-separated).
"""

import json
import logging
import time
from dataclasses import dataclass

import httpx

from api.errors import AppError
from api.llm.provider import LLMProvider, Task

log = logging.getLogger("promtier")

DEFAULT_BASE_URL = "https://openrouter.ai/api/v1"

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
    # The longest reply allowed, in tokens (word pieces). Reasoning models spend some of it
    # thinking before they answer, so these leave room for that.
    max_tokens: int
    # JSON mode: ask the API to make the model reply with a valid JSON object only. Models that
    # don't support it ignore the setting, and engine.py still validates the reply either way.
    json: bool = False


TASKS: dict[Task, TaskSettings] = {
    "generate": TaskSettings(temperature=0.4, max_tokens=4000),
    "next_question": TaskSettings(temperature=0.2, max_tokens=3000, json=True),
    "translate": TaskSettings(temperature=0.0, max_tokens=3000),
}


class OpenRouterProvider(LLMProvider):
    def __init__(
        self,
        api_key: str,
        model: str,
        base_url: str = DEFAULT_BASE_URL,
        fallback_models: tuple[str, ...] = (),
        deadline_seconds: float = DEADLINE_SECONDS,
        transport: httpx.BaseTransport | None = None,  # tests pass a fake one; see test_openrouter.py
        sleep=time.sleep,
        clock=time.monotonic,
    ):
        self.model = model
        self.fallback_models = fallback_models
        self.deadline_seconds = deadline_seconds
        self._sleep = sleep
        self._clock = clock
        # One client for the provider's lifetime (get_provider is cached), so connections are reused.
        self._client = httpx.Client(
            base_url=base_url.rstrip("/"),
            # Also wait no longer than the deadline for the first byte (5 s to connect).
            timeout=httpx.Timeout(deadline_seconds, connect=5.0),
            transport=transport,
            headers={
                "Authorization": f"Bearer {api_key}",
                # Optional OpenRouter headers: they name the app on OpenRouter's side.
                "HTTP-Referer": "https://github.com/Xayn0/promtier",
                "X-Title": "Promtier",
            },
        )

    def request_body(self, task: Task, system: str, user: str) -> dict:
        settings = TASKS[task]
        body: dict = {
            "model": self.model,
            "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}],
            "temperature": settings.temperature,
            "max_tokens": settings.max_tokens,
            # Reasoning models "think" before answering, and that thinking counts against max_tokens.
            # Left on, it can use up the whole budget and leave an empty answer (seen in the eval),
            # and it makes calls slower. These tasks are short and well specified, so it's off;
            # models that can't switch it off ignore this. `exclude` keeps any thinking out of the reply.
            "reasoning": {"enabled": False, "exclude": True},
        }
        if settings.json:
            body["response_format"] = {"type": "json_object"}
        if self.fallback_models:
            # Fallback models: if the first model is down or overloaded, OpenRouter tries the next
            # ones in this list itself, within the same request.
            body["models"] = [self.model, *self.fallback_models]
        return body

    def complete(self, task: Task, system: str, user: str) -> str:
        body = self.request_body(task, system, user)
        started = self._clock()
        for attempt in (1, 2):
            status, raw = self._post(body, started)
            # Retry a momentary error once, if there's still time for it.
            if status in RETRY_STATUSES and attempt == 1 and self._clock() - started < self.deadline_seconds / 2:
                self._sleep(BACKOFF_SECONDS)
                continue
            return _reply_text(status, raw)
        raise AssertionError("unreachable")  # the loop always returns or raises

    def _post(self, body: dict, started: float) -> tuple[int, bytes]:
        """Send the request and read the whole reply, giving up at the overall deadline."""
        try:
            with self._client.stream("POST", "/chat/completions", json=body) as res:
                chunks = []
                for chunk in res.iter_bytes():
                    chunks.append(chunk)
                    if self._clock() - started > self.deadline_seconds:
                        raise httpx.ReadTimeout("deadline passed")
                return res.status_code, b"".join(chunks)
        except httpx.TimeoutException as exc:
            raise AppError("upstream", "The AI took too long to answer. Please try again.") from exc
        except httpx.HTTPError as exc:
            raise AppError("upstream", "Couldn't reach the AI service.") from exc


def _reply_text(status: int, raw: bytes) -> str:
    """Turn the API's answer into the reply text, or one of our error codes (api/errors.py)."""
    if status == 429:
        raise AppError("rate_limited", "The free AI quota is busy right now. Wait a minute and try again.")
    if status in (401, 403):
        raise AppError("missing_key", "The AI provider rejected the API key.")
    if status >= 400:
        # Log the status for us; the body might echo request details, so it isn't shown to users.
        log.warning("AI provider returned HTTP %s", status)
        raise AppError("upstream", "The AI service returned an error. Please try again.")
    try:
        data = json.loads(raw)
        content = data["choices"][0]["message"].get("content") or ""
    except (ValueError, KeyError, IndexError, TypeError) as exc:
        raise AppError("upstream", "The AI returned an unexpected response.") from exc
    # Which model actually answered (a fallback, if the first was busy): useful when tuning.
    log.info("AI reply from %s", data.get("model", "?"))
    if not content.strip():
        raise AppError("upstream", "The AI returned an empty answer. Please try again.")
    return content
