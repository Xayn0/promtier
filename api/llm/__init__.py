"""Picks the LLM provider from the environment (default: "mock").

The routes get the provider through FastAPI's Depends(get_provider), so swapping the
provider only means changing env vars, not code:
- mock:       canned replies, no network (UI work, tests, CI);
- openrouter: one OpenAI-compatible API, configured by LLM_BASE_URL / LLM_API_KEY / LLM_MODEL;
- chain:      several providers tried in order, from LLM_CHAIN (api/llm/chain.py).

For the Developer API, quality tiers (`fast`, `balanced`, `quality`) can optionally use
LLM_CHAIN_FAST, LLM_CHAIN_BALANCED, and LLM_CHAIN_QUALITY; any unset tier reuses get_provider().
"""

import logging
import os
from functools import cache
from typing import Literal

from api.errors import AppError
from api.llm.provider import LLMProvider

log = logging.getLogger("promtier")

QualityTier = Literal["fast", "balanced", "quality"]


def _deadline() -> float:
    from api.llm.openai_compat import DEADLINE_SECONDS

    raw = os.getenv("LLM_TIMEOUT_SECONDS", "").strip()
    if not raw:
        return DEADLINE_SECONDS
    try:
        value = float(raw)
    except ValueError:
        log.warning("LLM_TIMEOUT_SECONDS=%r is not a number; using %.1f", raw, DEADLINE_SECONDS)
        return DEADLINE_SECONDS
    if value <= 0:
        log.warning("LLM_TIMEOUT_SECONDS=%r must be positive; using %.1f", raw, DEADLINE_SECONDS)
        return DEADLINE_SECONDS
    return value


def get_deadline_seconds() -> float:
    return _deadline()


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


def chain_entries(chain_env_var: str = "LLM_CHAIN") -> list[tuple[str, str]]:
    """The chain's providers that can actually be used: known, and with a key set."""
    from api.llm.openai_compat import PROVIDERS

    usable = []
    for name, model in parse_chain(os.getenv(chain_env_var, "")):
        info = PROVIDERS.get(name)
        if info is None:
            log.warning("%s: unknown provider %r, skipped", chain_env_var, name)
        elif not os.getenv(info.key_env, "").strip():
            log.warning("%s: %s skipped, %s is not set", chain_env_var, name, info.key_env)
        else:
            usable.append((name, model))
    return usable


def describe_provider() -> dict:
    """Which AI is configured, for /api/health: names and models only, never a key."""
    name = os.getenv("LLM_PROVIDER", "mock").strip().lower() or "mock"
    if name == "chain":
        result: dict = {"provider": "chain", "chain": [{"provider": p, "model": m} for p, m in chain_entries()]}
        tiers: dict[str, list[dict[str, str]]] = {}
        for tier in ("fast", "balanced", "quality"):
            entries = chain_entries(f"LLM_CHAIN_{tier.upper()}")
            if entries:
                tiers[tier] = [{"provider": p, "model": m} for p, m in entries]
        if tiers:
            result["tiers"] = tiers
        return result
    model = os.getenv("LLM_MODEL", "").strip() if name != "mock" else ""
    return {"provider": name, "model": model or None}


def _build_chain(chain_env_var: str, deadline: float) -> LLMProvider | None:
    from api.llm.chain import ChainProvider
    from api.llm.openai_compat import PROVIDERS, OpenAICompatProvider

    entries = chain_entries(chain_env_var)
    if not entries:
        return None
    fallbacks = tuple(m.strip() for m in os.getenv("LLM_FALLBACK_MODELS", "").split(",") if m.strip())
    providers = [
        OpenAICompatProvider(
            api_key=os.environ[PROVIDERS[p].key_env].strip(),
            model=model,
            provider=p,
            fallback_models=fallbacks,
            deadline_seconds=deadline,
        )
        for p, model in entries
    ]
    return ChainProvider(providers, deadline_seconds=deadline)


@cache
def get_provider() -> LLMProvider:
    name = os.getenv("LLM_PROVIDER", "mock").strip().lower()
    if name == "mock":
        from api.llm.mock import MockProvider

        return MockProvider()

    from api.llm.openai_compat import OpenAICompatProvider

    if name == "openrouter":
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
        chain = _build_chain("LLM_CHAIN", _deadline())
        if chain is None:
            raise AppError("missing_key", "No AI provider in LLM_CHAIN has a key configured.")
        return chain

    raise AppError("missing_key", f"Unknown LLM_PROVIDER {name!r}.")


@cache
def get_tier_provider(tier: QualityTier) -> LLMProvider:
    """Return the provider chain configured for a Developer API quality tier."""
    mode = os.getenv("LLM_PROVIDER", "mock").strip().lower()
    if mode == "mock":
        return get_provider()
    env_var = f"LLM_CHAIN_{tier.upper()}"
    if os.getenv(env_var, "").strip():
        chain = _build_chain(env_var, _deadline())
        if chain is not None:
            return chain
    return get_provider()


def clear_provider_caches() -> None:
    """Clear cached provider instances (used in tests)."""
    get_provider.cache_clear()
    get_tier_provider.cache_clear()
