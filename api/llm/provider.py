"""The interface every LLM backend implements, so the engine doesn't care which one is used.

LLMProvider is an abstract base class (ABC): it declares `complete` and provides a default
`complete_with_meta` wrapper so simple mock/test subclasses only need to implement `complete`.
"""

from abc import ABC, abstractmethod
from dataclasses import dataclass
from typing import Literal

Task = Literal["generate", "next_question", "translate", "developer_rewrite", "summarize"]


@dataclass(frozen=True)
class CompletionResult:
    """Text reply plus non-sensitive metadata returned by an LLM provider."""

    text: str
    provider: str = "mock"
    model: str = "mock"
    prompt_tokens: int | None = None
    completion_tokens: int | None = None
    total_tokens: int | None = None


class LLMProvider(ABC):
    @property
    def max_context_tokens(self) -> int:
        """Largest context window supported by this provider (conservative default)."""
        return 128_000

    @abstractmethod
    def complete(self, task: Task, system: str, user: str) -> str:
        """Send one system + user message and return the model's text reply.

        A real provider ignores `task` beyond choosing temperature/token caps.
        The mock uses `task` to decide what fake reply to return.
        """

    def complete_with_meta(
        self,
        task: Task,
        system: str,
        user: str,
        *,
        deadline_at: float | None = None,
        estimated_input_tokens: int | None = None,
    ) -> CompletionResult:
        """Like `complete`, returning usage/model metadata and honoring an optional deadline."""
        _ = deadline_at, estimated_input_tokens
        return CompletionResult(text=self.complete(task, system, user))
