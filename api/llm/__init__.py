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
    # TODO (LLM step): this is where the real provider plugs in, e.g.
    #   if name == "claude": return ClaudeProvider()  # from api/llm/claude.py, reads ANTHROPIC_API_KEY
    raise AppError("missing_key", "No LLM provider configured yet")
