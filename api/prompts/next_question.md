# System prompt: next_question

TODO (LLM step): write the real system prompt for POST /api/next-question. It should cover:

- **Role:** an interviewer that asks one clarifying question at a time about what the user wants.
- **Input:** the brief so far (goal, any context text, and every answered question).
- **Output:** JSON only, exactly one of:
  - `{"done": false, "question": {"id", "type": "single"|"multi"|"text"|"yesno", "text", "options": [{"id", "label"}], "allowOther"}}`
  - `{"done": true}` once there is enough to write a good prompt.
- **Rules:** up to 8 options for single/multi; don't repeat a question; stop early when the
  answers already cover the task, audience, tone and output format.
