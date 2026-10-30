"""Loads the system prompts (the .md files in this folder) once, when the app starts.

Each task in the plan (generate, next_question, translate) has its own system prompt file.
Keeping them as Markdown files rather than Python strings makes them easy to read and edit.
"""

from pathlib import Path

_DIR = Path(__file__).parent

SYSTEM_PROMPTS: dict[str, str] = {
    name: (_DIR / f"{name}.md").read_text(encoding="utf-8") for name in ("generate", "next_question", "translate")
}
