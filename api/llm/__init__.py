"""Picks the LLM provider from the LLM_PROVIDER environment variable (default: "mock").

The routes get the provider through FastAPI's Depends(get_provider), so swapping the
provider only means changing .env, not code.
"""

import os
from functools import cache

from api.errors import AppError
from api.llm.provider import LLMProvider


# @cache makes this return the same provider object on every call, so a real provider
# creates its API client once rather than per request.
@cache
def get_provider() -> LLMProvider:
    name = os.getenv("LLM_PROVIDER", "mock").strip().lower()
    if name == "mock":
        from api.llm.mock import MockProvider

        return MockProvider()
    if name == "openrouter":
        # Any OpenAI-compatible API (OpenRouter by default); see api/llm/openrouter.py.
        from api.llm.openrouter import DEADLINE_SECONDS, DEFAULT_BASE_URL, OpenRouterProvider

        api_key = os.getenv("LLM_API_KEY", "").strip()
        model = os.getenv("LLM_MODEL", "").strip()
        if not api_key or not model:
            raise AppError("missing_key", "No AI key or model is configured on the server.")
        fallbacks = tuple(m.strip() for m in os.getenv("LLM_FALLBACK_MODELS", "").split(",") if m.strip())
        return OpenRouterProvider(
            api_key=api_key,
            model=model,
            base_url=os.getenv("LLM_BASE_URL", "").strip() or DEFAULT_BASE_URL,
            fallback_models=fallbacks,
            deadline_seconds=float(os.getenv("LLM_TIMEOUT_SECONDS", "").strip() or DEADLINE_SECONDS),
        )
    # Another provider (e.g. Claude through Anthropic's own API) would plug in here the same way.
    raise AppError("missing_key", f"Unknown LLM_PROVIDER {name!r}.")
