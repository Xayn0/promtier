from api.llm.provider import LLMProvider


class GeminiProvider(LLMProvider):
    # TODO (Step 2): read GEMINI_API_KEY, create the Gemini client once, and call the
    # model with `system` as the system instruction and `user` as the message.
    def complete(self, system: str, user: str) -> str:
        raise NotImplementedError("GeminiProvider is not implemented yet")


# TODO (later): add api/llm/claude.py with a ClaudeProvider(LLMProvider) the same way,
# reading ANTHROPIC_API_KEY, and register it in get_provider().
