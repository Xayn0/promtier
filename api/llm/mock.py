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
            return f"[mock translation] {_section(user, 'text') or user}"
        if task == "next_question":
            return _next_question(user)
        if task == "developer_rewrite":
            return _developer_rewrite(user)
        if task == "summarize":
            return _summarize(user)
        return _generate(user)


def _next_question(brief: str) -> str:
    """Return the next question as a JSON *string*, the way a real model would reply, so the
    engine's JSON parsing and validation get exercised."""
    asked = re.findall(r"\[id: ([\w-]+)\]", brief)
    context = _section(brief, "context") if re.search(r"^Mode: hybrid", brief, re.M) else None
    planned, complete = _planned_questions(brief, context)
    remaining = [q for q in planned if q["id"] not in asked]
    if not remaining:
        return json.dumps({"done": True})
    question = remaining[0]
    # Like the real prompt asks: mark the final question, so no extra call is needed after it.
    # Only once the chain is known (before Q1 is answered, the mock doesn't know what follows).
    if complete and len(remaining) == 1:
        question = {**question, "isLast": True}
    return json.dumps({"done": False, "question": question})


# Hybrid mode's gap rules. A real model reads the user's description and only asks about what's
# missing; the mock fakes that with simple, predictable checks so the behaviour is visible:
# - a description of DETAILED_WORDS words or more counts as complete: no questions at all;
# - if it names the kind of thing (an email, code...), the "What should the AI produce?"
#   question is skipped and that branch's follow-ups are used;
# - if it says who it's for ("for my team", "to the landlord"), the audience question is skipped;
# - the catch-all "Describe what you want" question is never asked, since the text already does.
DETAILED_WORDS = 40
OUTPUT_KEYWORDS = {
    "email": r"\b(e-?mails?|mails?|letters?)\b",
    "code": r"\b(code|script|function|program|python|typescript|javascript|java|sql|bug)\b",
}
AUDIENCE = r"\b(for|to) (my|the|our|a|an)\b"


def _branch_from_answer(brief: str) -> str | None:
    # The answer line under Q1 holds the option labels, e.g. "   Answer: Email".
    first = re.search(r"\[id: output\]\n\s*Answer: (.*)", brief)
    if not first:
        return None
    answer = first.group(1).lower()
    return "email" if answer.startswith("email") else "code" if answer.startswith("code") else "default"


def _planned_questions(brief: str, context: str | None) -> tuple[list[dict], bool]:
    """Every question the mock would ask, in order, given what it knows so far, and whether that
    list is complete (False while the answer to Q1, which picks the chain, is still unknown)."""
    if context is None:  # MCQ: always Q1, then the chain its answer picks.
        branch = _branch_from_answer(brief)
        return [FIRST_QUESTION, *(FOLLOW_UPS[branch] if branch else [])], branch is not None

    if len(context.split()) >= DETAILED_WORDS:
        return [], True
    lowered = context.lower()
    inferred = next((name for name, pattern in OUTPUT_KEYWORDS.items() if re.search(pattern, lowered)), None)
    branch = inferred or _branch_from_answer(brief)
    questions = [] if inferred else [FIRST_QUESTION]
    for q in FOLLOW_UPS[branch] if branch else []:
        if q["id"] == "details" or (q["id"] == "recipient" and re.search(AUDIENCE, lowered)):
            continue
        questions.append(q)
    return questions, branch is not None


def _section(brief: str, name: str) -> str | None:
    """Pull the user's text out of one <name>...</name> block of the brief (engine.tagged)."""
    match = re.search(rf"<{name}>\n(.*?)\n</{name}>", brief, re.S)
    return match.group(1).strip() if match else None


def _generate(brief: str) -> str:
    task = _section(brief, "user_request") or _section(brief, "goal") or "Help the user with their request."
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


def _developer_rewrite(brief: str) -> str:
    """Deterministic rewrite matching developer-profile instruction style (no forced Role/Task)."""
    current = _section(brief, "current_user_prompt") or brief.strip()
    history = _section(brief, "conversation_history")
    summary = _section(brief, "conversation_summary")
    context = _section(brief, "runtime_context")

    lowered = current.lower()
    if lowered in {"hi", "hello", "hey", "hallo"}:
        return current

    parts = [current]
    if history:
        turns = re.findall(r"<(?:user_raw|assistant_reply)>(.*?)</(?:user_raw|assistant_reply)>", history, re.S)
        if turns:
            recent = " | ".join(" ".join(t.split())[:110] for t in turns[-2:])
            parts.append(f"(Continuing from earlier context: {recent})")
    elif summary:
        parts.append(f"(Continuing from earlier summary: {' '.join(summary.split())[:180]})")
    if context:
        compact_ctx = " ".join(context.split())[:180]
        parts.append(f"[context: {compact_ctx}]")
    return " ".join(parts)


def _summarize(brief: str) -> str:
    """Deterministic rolling summary for tests and offline dev."""
    existing = _section(brief, "conversation_summary") or ""
    history = _section(brief, "conversation_history") or ""
    lines = [ln.strip() for ln in history.splitlines() if ln.strip()]
    kept = []
    if existing:
        kept.append(existing[:600])
    kept.extend(lines[:20])
    return "\n".join(kept)[:1800] or "Earlier conversation turns."
