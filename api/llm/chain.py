"""A provider chain: try several AI providers in order until one answers.

Free tiers run out, get busy, or cap input size (e.g. Groq TPM limits). With LLM_PROVIDER=chain,
ChainProvider:
- skips providers whose max_input_tokens is smaller than estimated_input_tokens (unless all
  configured providers are smaller, in which case it tries the largest one);
- falls through on busy (429), down (5xx), input-too-large (413), timeout, bad key (401/403),
  or empty/invalid upstream responses;
- does NOT fall through on other 4xx client errors;
- enforces one shared deadline across the whole chain.
"""

import logging
import time

from api.errors import AppError
from api.llm.openai_compat import DEADLINE_SECONDS, OpenAICompatProvider, ProviderError
from api.llm.provider import CompletionResult, LLMProvider, Task

log = logging.getLogger("promtier")

# Not worth starting a call with less time than this left.
MIN_SECONDS_LEFT = 3.0


class ChainProvider(LLMProvider):
    def __init__(
        self,
        providers: list[OpenAICompatProvider],
        deadline_seconds: float = DEADLINE_SECONDS,
        clock=time.monotonic,
    ):
        self.providers = providers
        self.deadline_seconds = deadline_seconds
        self._clock = clock

    @property
    def max_context_tokens(self) -> int:
        if not self.providers:
            return 128_000
        return max(p.max_context_tokens for p in self.providers)

    def _candidates(self, estimated_input_tokens: int | None) -> list[OpenAICompatProvider]:
        if estimated_input_tokens is None or not self.providers:
            return self.providers
        capable = [p for p in self.providers if p.max_input_tokens >= estimated_input_tokens]
        if capable:
            return capable
        # All providers are smaller than the estimate: try the one(s) with the largest input cap.
        best_cap = max(p.max_input_tokens for p in self.providers)
        return [p for p in self.providers if p.max_input_tokens == best_cap]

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
        effective_deadline = deadline_at if deadline_at is not None else self._clock() + self.deadline_seconds
        last_error: AppError | None = None
        for provider in self._candidates(estimated_input_tokens):
            if effective_deadline - self._clock() < MIN_SECONDS_LEFT:
                break
            try:
                return provider.complete_by_meta(task, system, user, deadline_at=effective_deadline, retry=False)
            except ProviderError as exc:
                if not exc.fallthrough:
                    raise
                log.warning("AI provider %s failed (%s); trying the next one", provider.name, exc.code)
                last_error = exc
        raise last_error or AppError("upstream", "The AI took too long to answer. Please try again.")
