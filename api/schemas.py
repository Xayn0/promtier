"""The shapes of every request and response body (the plan's API contract, written as code).

Each class here is a Pydantic model. Pydantic is the validation library FastAPI is built on:
when a route says it takes a `GenerateRequest`, FastAPI parses the incoming JSON into that
class and checks every field (types, lengths, required fields, the custom rules below). If a
check fails, the route function never runs and the client gets a 422 instead. That is why
bad input "just" gets rejected without any if-statements in the routes.

The frontend mirror of this file is frontend/src/types.ts. Change both together.
"""

from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator
from pydantic.alias_generators import to_camel

# A Literal type only allows the listed values, so {"mode": "poem"} is a 422.
Mode = Literal["text", "mcq", "native", "hybrid"]
# Only German for now. Arabic ("ar") gets added here (and in types.ts) later.
Language = Literal["de"]

# The plan caps a question chain at 25 answered questions.
MAX_HISTORY = 25

# Reusable string types: whitespace is stripped first, then the length limits apply.
Text4000 = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=4000)]
Text500 = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]

# Caps for the question/answer fields (Phase 8). The frontend sends questions back as part of the
# history, so without these one field could carry megabytes. The AI's questions must fit them too.
Id = Annotated[str, StringConstraints(max_length=64)]
Label = Annotated[str, StringConstraints(max_length=200)]
QuestionText = Annotated[str, StringConstraints(max_length=500)]
AnswerText = Annotated[str, StringConstraints(max_length=1000)]
OtherText = Annotated[str, StringConstraints(max_length=500)]
MAX_OPTIONS = 8


class CamelModel(BaseModel):
    """Base class for every model below.

    Python uses snake_case (`option_ids`), but the TypeScript side uses camelCase (`optionIds`).
    `alias_generator=to_camel` gives every field a camelCase alias, which is the name used in
    JSON both ways. `populate_by_name=True` also lets Python code build models with the
    snake_case names, e.g. Answer(option_ids=[...]).
    """

    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


# ---- Questions and answers (used by the MCQ and Hybrid modes) ----


class Option(CamelModel):
    id: Id
    label: Label


class Question(CamelModel):
    id: Id
    type: Literal["single", "multi", "text", "yesno"]
    text: QuestionText
    options: list[Option] = Field(default_factory=list, max_length=MAX_OPTIONS)
    allow_other: bool = False
    # The AI sets this on the final question it needs. After the user answers it, the frontend goes
    # straight to /generate instead of asking /next-question again only to hear {"done": true}:
    # one AI call fewer per prompt (the free quota is small).
    is_last: bool = False

    # A model_validator runs after the fields are checked one by one, so it can enforce rules
    # that involve several fields. mode="after" means `self` is the finished model.
    @model_validator(mode="after")
    def _choice_questions_need_options(self) -> "Question":
        if self.type in ("single", "multi") and not self.options:
            raise ValueError(f"a {self.type} question needs at least one option")
        return self


class Answer(CamelModel):
    option_ids: list[Id] = Field(default_factory=list, max_length=MAX_OPTIONS)
    other_text: OtherText | None = None
    text: AnswerText | None = None


class QAItem(CamelModel):
    """One answered question. The frontend sends the whole list back on every call."""

    question: Question
    answer: Answer


# ---- POST /api/generate ----


class GenerateRequest(CamelModel):
    mode: Mode
    text: Text4000 | None = None
    goal: Text500 | None = None
    history: list[QAItem] = Field(default_factory=list, max_length=MAX_HISTORY)
    # Native mode: `language` is the language the user ORIGINALLY wrote in, and `text` is already
    # English. The frontend calls /translate first and lets the user check and edit the English,
    # then sends that here. /generate never translates; it only notes where the text came from.
    language: Language | None = None

    # The per-mode rules from the plan's API contract. Every field is optional on its own,
    # but each mode needs certain ones. A ValueError raised here becomes a normal 422.
    @model_validator(mode="after")
    def _check_mode_needs(self) -> "GenerateRequest":
        if self.mode in ("text", "hybrid") and not self.text:
            raise ValueError(f"{self.mode} mode needs `text`")
        if self.mode == "mcq" and not self.goal:
            raise ValueError("mcq mode needs `goal`")
        if self.mode == "native" and not (self.text and self.language):
            raise ValueError("native mode needs `text` and `language`")
        return self


class GenerateResponse(CamelModel):
    prompt: str


# ---- POST /api/next-question ----


class NextQuestionRequest(CamelModel):
    mode: Literal["mcq", "hybrid"]
    goal: Text500 | None = None
    # Hybrid mode: the user's own description (in English, translated first if needed). The AI
    # only asks about what it leaves out, so it may ask nothing at all.
    context_text: Text4000 | None = None
    history: list[QAItem] = Field(default_factory=list, max_length=MAX_HISTORY)

    # Each mode needs its starting point: MCQ a goal, Hybrid the description.
    @model_validator(mode="after")
    def _check_mode_needs(self) -> "NextQuestionRequest":
        if self.mode == "mcq" and not self.goal:
            raise ValueError("mcq mode needs `goal`")
        if self.mode == "hybrid" and not self.context_text:
            raise ValueError("hybrid mode needs `contextText`")
        return self


class MoreQuestions(CamelModel):
    done: Literal[False] = False
    question: Question


class NoMoreQuestions(CamelModel):
    done: Literal[True] = True


# A discriminated union: the response is one of the two shapes above, and the `done` field
# says which. Pydantic looks at `done` first and then validates against just that shape, which
# also gives clearer errors. In TypeScript this is `{ done: false; question } | { done: true }`.
NextQuestionResponse = Annotated[MoreQuestions | NoMoreQuestions, Field(discriminator="done")]


# ---- POST /api/translate ----


class TranslateRequest(CamelModel):
    text: Text4000
    language: Language


class TranslateResponse(CamelModel):
    english: str
