"""A provider chain: try several AI providers in order until one answers.

Free tiers run out or get busy (each has its own daily limit), so with LLM_PROVIDER=chain the
app asks the first provider in LLM_CHAIN, and if that one is busy (429), down (5xx), too slow or
has a bad key, it moves straight on to the next. A request a provider rejects as invalid (another
4xx) is NOT passed on: the next provider would most likely reject it too.

All providers share ONE deadline (LLM_TIMEOUT_SECONDS, 25 s by default): a slow first provider
uses up time the others then don't get, so the whole chain can never run past Vercel's 30 s
limit. When too little time is left to be worth starting another call, the chain stops.
"""

import logging
import time

from api.errors import AppError
from api.llm.openai_compat import DEADLINE_SECONDS, OpenAICompatProvider, ProviderError
from api.llm.provider import LLMProvider, Task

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

    def complete(self, task: Task, system: str, user: str) -> str:
        deadline_at = self._clock() + self.deadline_seconds
        last_error: AppError | None = None
        for provider in self.providers:
            if deadline_at - self._clock() < MIN_SECONDS_LEFT:
                break
            try:
                return provider.complete_by(task, system, user, deadline_at=deadline_at, retry=False)
            except ProviderError as exc:
                if not exc.fallthrough:
                    raise
                log.warning("AI provider %s failed (%s); trying the next one", provider.name, exc.code)
                last_error = exc
        raise last_error or AppError("upstream", "The AI took too long to answer. Please try again.")
