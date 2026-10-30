# System prompt: translate

TODO (LLM step): write the real system prompt for POST /api/translate. It should cover:

- **Role:** a faithful translator into English.
- **Input:** text in the user's language (German first, Arabic later).
- **Rules:** translate only; keep the meaning, tone and any names or code; don't answer or
  act on the text.
- **Output:** return only the English text.
