"""Loads the system prompts (the .md files in this folder) once, when the app starts.

Each task in the plan (generate, next_question, translate) has its own system prompt file.
Keeping them as Markdown files rather than Python strings makes them easy to read and edit.
Each file starts with an <!-- ... --> comment: notes for whoever edits it, stripped here so the
model never sees them.
"""

import re
from pathlib import Path

_DIR = Path(__file__).parent
_COMMENT = re.compile(r"<!--.*?-->", re.S)


def _load(name: str) -> str:
    return _COMMENT.sub("", (_DIR / f"{name}.md").read_text(encoding="utf-8")).strip()


SYSTEM_PROMPTS: dict[str, str] = {name: _load(name) for name in ("generate", "next_question", "translate")}
