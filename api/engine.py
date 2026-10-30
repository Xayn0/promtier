"""The prompt engine: the only module that talks to the LLM provider.

Routes stay thin (parse the request, call a function here, return the result), so all the
logic for turning a request into an LLM call lives in one place.

The backend is stateless: it stores nothing between requests. In the MCQ and Hybrid modes
the frontend sends the whole question history back on every call, and this module rebuilds
the brief from it each time. That's what lets the API run as a serverless function on Vercel,
where each request may hit a fresh process with no memory of the last one.
"""

from pydantic import TypeAdapter, ValidationError

from api.errors import AppError
from api.llm.provider import LLMProvider
from api.prompts import SYSTEM_PROMPTS
from api.schemas import (
    MAX_HISTORY,
    GenerateRequest,
    GenerateResponse,
    NextQuestionRequest,
    NextQuestionResponse,
    NoMoreQuestions,
    QAItem,
    TranslateRequest,
    TranslateResponse,
)

LANGUAGE_NAMES = {"de": "German"}

# A TypeAdapter validates data against a type that isn't a BaseModel class, here the
# MoreQuestions | NoMoreQuestions union from schemas.py.
_next_question_adapter = TypeAdapter(NextQuestionResponse)


def _format_answer(item: QAItem) -> str:
    labels = {option.id: option.label for option in item.question.options}
    # yes/no questions have no options, so their ids ("yes"/"no") are shown as they are.
    parts = [labels.get(option_id, option_id) for option_id in item.answer.option_ids]
    if item.answer.other_text:
        parts.append(f"Other: {item.answer.other_text}")
    if item.answer.text:
        parts.append(item.answer.text)
    return ", ".join(parts) or "(skipped)"


def build_brief(req: GenerateRequest | NextQuestionRequest) -> str:
    """Assemble everything the user told us into one plain-text brief for the LLM.

    Sections are separated by blank lines, and each question line ends with [id: ...], so the
    mock provider (and a human reading the logs) can find things in it.
    """
    sections = [f"Mode: {req.mode}"]
    if isinstance(req, GenerateRequest) and req.language:
        # Native mode: the text is the user's checked English translation (see schemas.py), so
        # the model works from it and only needs to know the original language.
        sections[0] += (
            f"\nOriginally written in: {LANGUAGE_NAMES[req.language]} (the text below is the English version)"
        )
    if req.goal:
        sections.append(f"Goal:\n{req.goal}")
    text = req.text if isinstance(req, GenerateRequest) else req.context_text
    if text:
        sections.append(f"Text:\n{text}")
    if req.history:
        lines = [f"Answered questions ({len(req.history)}):"]
        for n, item in enumerate(req.history, start=1):
            lines.append(f"{n}. {item.question.text} [id: {item.question.id}]")
            lines.append(f"   Answer: {_format_answer(item)}")
        sections.append("\n".join(lines))
    return "\n\n".join(sections)


def generate_prompt(req: GenerateRequest, llm: LLMProvider) -> GenerateResponse:
    reply = llm.complete("generate", SYSTEM_PROMPTS["generate"], build_brief(req))
    return GenerateResponse(prompt=reply.strip())


def translate(req: TranslateRequest, llm: LLMProvider) -> TranslateResponse:
    reply = llm.complete("translate", SYSTEM_PROMPTS["translate"], req.text)
    return TranslateResponse(english=reply.strip())


def next_question(req: NextQuestionRequest, llm: LLMProvider) -> NextQuestionResponse:
    # The plan's cap: after 25 answered questions we stop asking, without calling the LLM.
    # (schemas.py already rejects more than 25, so == would do; >= is just defensive.)
    if len(req.history) >= MAX_HISTORY:
        return NoMoreQuestions()

    brief = build_brief(req)
    reply = llm.complete("next_question", SYSTEM_PROMPTS["next_question"], brief)

    # The model replies with text, which we don't trust: it must be valid JSON in exactly the
    # NextQuestionResponse shape. validate_json parses and validates in one step. Models get this
    # wrong now and then, so a bad reply gets ONE second try with a reminder; if that fails too,
    # it's the AI's fault rather than the user's, so it's a 502 "upstream" error.
    try:
        return _next_question_adapter.validate_json(_strip_code_fence(reply))
    except ValidationError:
        reply = llm.complete("next_question", SYSTEM_PROMPTS["next_question"], brief + RETRY_NUDGE)
    try:
        return _next_question_adapter.validate_json(_strip_code_fence(reply))
    except ValidationError as exc:
        raise AppError("upstream", "The AI returned an invalid question") from exc


RETRY_NUDGE = (
    "\n\nYour previous reply was not valid. Reply with the JSON object only, exactly in the "
    'required shape: {"done": false, "question": {...}} or {"done": true}.'
)


def _strip_code_fence(text: str) -> str:
    """Models sometimes wrap JSON in ```json ... ``` even when told not to."""
    text = text.strip()
    if text.startswith("```"):
        text = text.split("\n", 1)[1] if "\n" in text else ""
        text = text.removesuffix("```")
    return text
