"""A fake LLM for building and testing everything except the LLM itself (Phase 1 of the plan).

It waits ~400 ms like a real API call would, then returns a deterministic reply, so the
same input always gives the same output. Like a real model, it only sees the system prompt
and the brief that engine.build_brief writes; it reads the history back out of that text.
"""

import json
import re
import time

from api.llm.provider import LLMProvider, Task

DELAY_SECONDS = 0.4

# The question chains, keyed by the answer to Q1. Each chain ends with done: true, so the
# chain lengths visibly differ: Email asks 4 questions in total, Code 3, anything else 2.
FIRST_QUESTION = {
    "id": "output",
    "type": "single",
    "text": "What should the AI produce?",
    "options": [
        {"id": "email", "label": "Email"},
        {"id": "code", "label": "Code"},
        {"id": "essay", "label": "Essay/article"},
        {"id": "other", "label": "Something else"},
    ],
    "allowOther": True,
}

FOLLOW_UPS = {
    "email": [
        {
            "id": "tone",
            "type": "single",
            "text": "What tone should the email have?",
            "options": [
                {"id": "formal", "label": "Formal"},
                {"id": "friendly", "label": "Friendly"},
                {"id": "direct", "label": "Short and direct"},
            ],
        },
        {"id": "recipient", "type": "text", "text": "Who is the email for?"},
        {"id": "cta", "type": "yesno", "text": "Include a call to action?"},
    ],
    "code": [
        {
            "id": "language",
            "type": "single",
            "text": "Which programming language?",
            "options": [
                {"id": "python", "label": "Python"},
                {"id": "typescript", "label": "TypeScript"},
                {"id": "javascript", "label": "JavaScript"},
                {"id": "java", "label": "Java"},
                {"id": "csharp", "label": "C#"},
                {"id": "go", "label": "Go"},
            ],
        },
        {
            "id": "priorities",
            "type": "multi",
            "text": "Which of these matter?",
            "options": [
                {"id": "tests", "label": "Tests"},
                {"id": "comments", "label": "Comments"},
                {"id": "performance", "label": "Performance"},
                {"id": "errors", "label": "Error handling"},
            ],
        },
    ],
    "default": [
        {"id": "details", "type": "text", "text": "Describe what you want in a sentence or two."},
    ],
}


class MockProvider(LLMProvider):
    def complete(self, task: Task, system: str, user: str) -> str:
        time.sleep(DELAY_SECONDS)
        # Unlike a real provider, the mock branches on `task` (see provider.py).
        if task == "translate":
            return f"[mock translation] {user}"
        if task == "next_question":
            return _next_question(user)
        return _generate(user)


def _next_question(brief: str) -> str:
    """Return the next question as a JSON *string*, the way a real model would reply, so the
    engine's JSON parsing and validation get exercised."""
    asked = re.findall(r"\[id: ([\w-]+)\]", brief)
    if not asked:
        return json.dumps({"done": False, "question": FIRST_QUESTION})

    # The answer line under Q1 holds the option labels, e.g. "   Answer: Email".
    first = re.search(r"\[id: output\]\n\s*Answer: (.*)", brief)
    answer = first.group(1).lower() if first else ""
    branch = "email" if answer.startswith("email") else "code" if answer.startswith("code") else "default"

    remaining = [q for q in FOLLOW_UPS[branch] if q["id"] not in asked]
    if not remaining:
        return json.dumps({"done": True})
    return json.dumps({"done": False, "question": remaining[0]})


def _section(brief: str, name: str) -> str | None:
    """Pull one "Name:" block out of the brief (it runs until the next blank line)."""
    match = re.search(rf"^{name}:\n(.*?)(?:\n\n|\Z)", brief, re.S | re.M)
    return match.group(1).strip() if match else None


def _generate(brief: str) -> str:
    task = _section(brief, "Text") or _section(brief, "Goal") or "Help the user with their request."
    answers = re.findall(r"^\d+\. (.*) \[id: [\w-]+\]\n\s*Answer: (.*)$", brief, re.M)
    details = "\n".join(f"- {question} {answer}" for question, answer in answers)

    parts = [
        "[mock] This prompt was written by the mock provider. No AI was called.",
        "",
        "You are an expert assistant. Work carefully and ask nothing back.",
        "",
        "## Task",
        task,
    ]
    if details:
        parts += ["", "## Details from the user", details]
    # Native mode: the brief says which language the user started in (the text is already English).
    original = re.search(r"^Originally written in: (\w+)", brief, re.M)
    if original:
        parts += ["", "## Note", f"Originally written in {original.group(1)}; this is the user's English version."]
    parts += [
        "",
        "## Constraints",
        "- Stay within what the user asked for; don't add requirements.",
        "- If something is ambiguous, pick the most reasonable reading and say so briefly.",
        "",
        "## Output format",
        "Return only the finished result, clearly structured, with no preamble.",
    ]
    return "\n".join(parts)
