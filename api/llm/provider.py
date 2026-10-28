"""The interface every LLM backend implements, so routes don't care which one is used."""

import os
from abc import ABC, abstractmethod


class LLMProvider(ABC):
    @abstractmethod
    def complete(self, system: str, user: str) -> str:
        """Send one system + user message and return the model's text reply."""


def get_provider() -> LLMProvider:
    """Pick the provider from the LLM_PROVIDER env var (default: gemini)."""
    name = os.getenv("LLM_PROVIDER", "gemini").lower()
    if name == "gemini":
        from api.llm.gemini import GeminiProvider

        return GeminiProvider()
    # TODO (later): "claude" -> ClaudeProvider from api.llm.claude
    raise ValueError(f"Unknown LLM_PROVIDER: {name}")
