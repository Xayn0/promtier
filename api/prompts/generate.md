# System prompt: generate

TODO (LLM step): write the real system prompt for POST /api/generate. It should cover:

- **Role:** an expert prompt engineer that turns a user's intent into one ready-to-use prompt.
- **Input:** a plain-text brief (built by engine.build_brief) from the mode, goal, free text,
  translated text and answered questions.
- **Structure of the output prompt:** role/context, the task, constraints, desired output format,
  and examples when they help.
- **Fidelity:** keep the user's intent; don't invent requirements; ask nothing back.
- **Language:** always write the prompt in English.
- **Output:** return only the finished prompt, with no commentary.
