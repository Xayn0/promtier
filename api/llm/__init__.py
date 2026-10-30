"""Picks the LLM provider from the LLM_PROVIDER environment variable (default: "mock").

The routes get the provider through FastAPI's Depends(get_provider), so swapping the
provider only means changing .env, not code:
- mock:       canned replies, no network (UI work, tests, CI);
- openrouter: one OpenAI-compatible API, configured by LLM_BASE_URL / LLM_API_KEY / LLM_MODEL;
- chain:      several providers tried in order, from LLM_CHAIN (api/llm/chain.py).
"""

import logging
import os
from functools import cache

from api.errors import AppError
from api.llm.provider import LLMProvider

log = logging.getLogger("promtier")


def _deadline() -> float:
    from api.llm.openai_compat import DEADLINE_SECONDS

    return float(os.getenv("LLM_TIMEOUT_SECONDS", "").strip() or DEADLINE_SECONDS)


def parse_chain(raw: str) -> list[tuple[str, str]]:
    """LLM_CHAIN="groq:openai/gpt-oss-120b,openrouter:nvidia/nemotron-3.5-super-vl:free" becomes
    [("groq", "openai/gpt-oss-120b"), ("openrouter", "nvidia/nemotron-3.5-super-vl:free")].
    Only the first ":" separates provider from model, since model names can contain ":" too."""
    entries = []
    for item in raw.split(","):
        name, sep, model = item.strip().partition(":")
        if sep and name.strip() and model.strip():
            entries.append((name.strip().lower(), model.strip()))
    return entries


def chain_entries() -> list[tuple[str, str]]:
    """The chain's providers that can actually be used: known, and with a key set. The others are
    skipped with a log line (which names the variable, never its value)."""
    from api.llm.openai_compat import PROVIDERS

    usable = []
    for name, model in parse_chain(os.getenv("LLM_CHAIN", "")):
        info = PROVIDERS.get(name)
        if info is None:
            log.warning("LLM_CHAIN: unknown provider %r, skipped", name)
        elif not os.getenv(info.key_env, "").strip():
            log.warning("LLM_CHAIN: %s skipped, %s is not set", name, info.key_env)
        else:
            usable.append((name, model))
    return usable


def describe_provider() -> dict:
    """Which AI is configured, for /api/health: names and models only, never a key."""
    name = os.getenv("LLM_PROVIDER", "mock").strip().lower() or "mock"
    if name == "chain":
        return {"provider": "chain", "chain": [{"provider": p, "model": m} for p, m in chain_entries()]}
    model = os.getenv("LLM_MODEL", "").strip() if name != "mock" else ""
    return {"provider": name, "model": model or None}


# @cache makes this return the same provider object on every call, so a real provider
# creates its API client once rather than per request.
@cache
def get_provider() -> LLMProvider:
    name = os.getenv("LLM_PROVIDER", "mock").strip().lower()
    if name == "mock":
        from api.llm.mock import MockProvider

        return MockProvider()

    from api.llm.openai_compat import PROVIDERS, OpenAICompatProvider

    if name == "openrouter":
        # One OpenAI-compatible API (OpenRouter by default; LLM_BASE_URL can point elsewhere).
        api_key = os.getenv("LLM_API_KEY", "").strip()
        model = os.getenv("LLM_MODEL", "").strip()
        if not api_key or not model:
            raise AppError("missing_key", "No AI key or model is configured on the server.")
        fallbacks = tuple(m.strip() for m in os.getenv("LLM_FALLBACK_MODELS", "").split(",") if m.strip())
        return OpenAICompatProvider(
            api_key=api_key,
            model=model,
            provider="openrouter",
            base_url=os.getenv("LLM_BASE_URL", "").strip() or None,
            fallback_models=fallbacks,
            deadline_seconds=_deadline(),
        )

    if name == "chain":
        from api.llm.chain import ChainProvider

        deadline = _deadline()
        providers = [
            OpenAICompatProvider(
                api_key=os.environ[PROVIDERS[p].key_env].strip(),
                model=model,
                provider=p,
                # OpenRouter's backup models still apply inside its own step of the chain.
                fallback_models=tuple(m.strip() for m in os.getenv("LLM_FALLBACK_MODELS", "").split(",") if m.strip()),
                deadline_seconds=deadline,
            )
            for p, model in chain_entries()
        ]
        if not providers:
            raise AppError("missing_key", "No AI provider in LLM_CHAIN has a key configured.")
        return ChainProvider(providers, deadline_seconds=deadline)

    # Another provider (e.g. Claude through Anthropic's own API) would plug in here the same way.
    raise AppError("missing_key", f"Unknown LLM_PROVIDER {name!r}.")
