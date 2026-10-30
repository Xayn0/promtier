"""The interface every LLM backend implements, so the engine doesn't care which one is used.

LLMProvider is an abstract base class (ABC): it only declares the `complete` method and
can't be used on its own. A concrete provider (MockProvider now, a Claude provider in the
LLM step) subclasses it and fills `complete` in. Python refuses to create a subclass
instance that forgot to implement it, so every provider is guaranteed to have the method.
"""

from abc import ABC, abstractmethod
from typing import Literal

Task = Literal["generate", "next_question", "translate"]


class LLMProvider(ABC):
    @abstractmethod
    def complete(self, task: Task, system: str, user: str) -> str:
        """Send one system + user message and return the model's text reply.

        A real provider ignores `task` and just sends `system` and `user` to the model.
        The mock uses `task` to decide what fake reply to return.
        """
