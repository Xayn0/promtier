# System prompt (outline)

TODO (Step 2): write the real system prompt for /api/generate. It should cover:

- **Role:** an expert prompt engineer that turns a user's intent into one ready-to-use prompt.
- **Input:** a description built from MCQ answers and/or free text (already translated to English).
- **Structure of the output prompt:** role/context, the task, constraints, desired output format, and examples when they help.
- **Fidelity:** keep the user's intent; don't invent requirements; ask nothing back.
- **Language:** always write the prompt in English.
- **Output:** return only the finished prompt, with no commentary.
