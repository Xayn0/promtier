"""Pydantic v2 request and response contracts for Promtier 2.0 (camelCase JSON).

Covers both:
- Anonymous v1 UI endpoints (`/api/generate`, `/api/next-question`, `/api/translate`)
- Auth, Developer Console, and Developer API v1 (`/api/auth/*`, `/api/dev/*`, `/api/v1/*`)

The frontend mirror of this file is frontend/src/types.ts. Change both together.
"""

from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator
from pydantic.alias_generators import to_camel

Mode = Literal["text", "mcq", "native", "hybrid"]
Language = Literal["de"]

OutputMode = Literal["instruction", "structured_prompt"]
LanguageMode = Literal["preserve", "english", "guideline"]
QualityTier = Literal["fast", "balanced", "quality"]
MessageRole = Literal["user", "assistant"]

MAX_HISTORY = 25

Text4000 = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=4000)]
Text500 = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]
Text32000 = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=32000)]
Text100000 = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100000)]
ProfileName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
DescriptionText = Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)]
ExternalId = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
TitleText = Annotated[str, StringConstraints(strip_whitespace=True, max_length=200)]
EmailStr = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=3, max_length=254, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
]

Id = Annotated[str, StringConstraints(max_length=64)]
Label = Annotated[str, StringConstraints(max_length=200)]
QuestionText = Annotated[str, StringConstraints(max_length=500)]
AnswerText = Annotated[str, StringConstraints(max_length=1000)]
OtherText = Annotated[str, StringConstraints(max_length=500)]
MAX_OPTIONS = 8


class CamelModel(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


# ---------------------------------------------------------------------------
# Anonymous v1 UI contracts
# ---------------------------------------------------------------------------


class Option(CamelModel):
    id: Id
    label: Label


class Question(CamelModel):
    id: Id
    type: Literal["single", "multi", "text", "yesno"]
    text: QuestionText
    options: list[Option] = Field(default_factory=list, max_length=MAX_OPTIONS)
    allow_other: bool = False
    is_last: bool = False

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
    question: Question
    answer: Answer


class GenerateRequest(CamelModel):
    mode: Mode
    text: Text4000 | None = None
    goal: Text500 | None = None
    history: list[QAItem] = Field(default_factory=list, max_length=MAX_HISTORY)
    language: Language | None = None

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


class NextQuestionRequest(CamelModel):
    mode: Literal["mcq", "hybrid"]
    goal: Text500 | None = None
    context_text: Text4000 | None = None
    history: list[QAItem] = Field(default_factory=list, max_length=MAX_HISTORY)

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


NextQuestionResponse = Annotated[MoreQuestions | NoMoreQuestions, Field(discriminator="done")]


class TranslateRequest(CamelModel):
    text: Text4000
    language: Language


class TranslateResponse(CamelModel):
    english: str


# ---------------------------------------------------------------------------
# Auth contracts (/api/auth/*)
# ---------------------------------------------------------------------------


class AuthCredentials(CamelModel):
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)


class RefreshRequest(CamelModel):
    refresh_token: str = Field(min_length=1, max_length=4096)


class AuthUserOut(CamelModel):
    id: str
    email: str


class AuthSessionOut(CamelModel):
    access_token: str
    refresh_token: str
    expires_in: int
    user: AuthUserOut


# ---------------------------------------------------------------------------
# Profile contracts (/api/dev/profiles, /api/v1/profiles)
# ---------------------------------------------------------------------------


class ProfileCreate(CamelModel):
    name: ProfileName
    description: DescriptionText = ""
    guideline: Text32000
    output_mode: OutputMode = "instruction"
    language_mode: LanguageMode = "preserve"
    default_tier: QualityTier = "balanced"
    max_context_tokens: int = Field(default=128_000, ge=4_000, le=1_000_000)


class ProfileUpdate(CamelModel):
    name: ProfileName | None = None
    description: DescriptionText | None = None
    guideline: Text32000 | None = None
    output_mode: OutputMode | None = None
    language_mode: LanguageMode | None = None
    default_tier: QualityTier | None = None
    max_context_tokens: int | None = Field(default=None, ge=4_000, le=1_000_000)


class ProfileOut(CamelModel):
    id: str
    name: str
    description: str
    guideline: str
    output_mode: OutputMode
    language_mode: LanguageMode
    default_tier: QualityTier
    max_context_tokens: int
    created_at: str
    updated_at: str


class ProfileSummaryOut(CamelModel):
    """Public profile summary returned over /api/v1/profiles (never exposes private guideline text)."""

    id: str
    name: str
    description: str
    output_mode: OutputMode
    language_mode: LanguageMode
    default_tier: QualityTier
    max_context_tokens: int
    updated_at: str


# ---------------------------------------------------------------------------
# API key contracts (/api/dev/keys)
# ---------------------------------------------------------------------------


class ApiKeyCreate(CamelModel):
    name: ProfileName
    profile_id: str | None = None
    rate_limit_per_minute: int = Field(default=60, ge=1, le=10_000)


class ApiKeyOut(CamelModel):
    id: str
    name: str
    profile_id: str | None
    key_prefix: str
    rate_limit_per_minute: int
    last_used_at: str | None
    revoked_at: str | None
    created_at: str


class ApiKeySecretOut(ApiKeyOut):
    """Returned ONCE on create/rotate. Promtier never stores or displays the raw key again."""

    api_key: str


# ---------------------------------------------------------------------------
# Conversation & Developer API v1 contracts
# ---------------------------------------------------------------------------


class SeedMessage(CamelModel):
    role: MessageRole
    content: Text100000
    rewritten_content: Annotated[str, StringConstraints(strip_whitespace=True, max_length=100000)] | None = None
    context: dict[str, Any] | None = None
    metadata: dict[str, Any] | None = None


class ConversationCreate(CamelModel):
    profile_id: str | None = None
    external_id: ExternalId | None = None
    title: TitleText | None = None
    seed_history: list[SeedMessage] = Field(default_factory=list, max_length=200)


class ConversationMessageOut(CamelModel):
    id: str
    seq: int
    role: MessageRole
    content: str
    rewritten_content: str | None = None
    context: dict[str, Any] | None = None
    metadata: dict[str, Any] | None = None
    token_est: int
    created_at: str


class ConversationSummaryOut(CamelModel):
    id: str
    profile_id: str
    external_id: str | None = None
    title: str | None = None
    turn_count: int
    message_count: int
    total_tokens_est: int
    summary_through_seq: int
    has_summary: bool
    created_at: str
    updated_at: str


class ConversationDetailOut(ConversationSummaryOut):
    summary: str | None = None
    messages: list[ConversationMessageOut] = Field(default_factory=list)


class AppendMessagesRequest(CamelModel):
    """Accepts either a single message (`role` + `content`) or a batch (`messages`)."""

    role: MessageRole | None = None
    content: Text100000 | None = None
    rewritten_content: Annotated[str, StringConstraints(strip_whitespace=True, max_length=100000)] | None = None
    context: dict[str, Any] | None = None
    metadata: dict[str, Any] | None = None
    messages: list[SeedMessage] | None = Field(default=None, max_length=200)

    @model_validator(mode="after")
    def _check_one_shape(self) -> "AppendMessagesRequest":
        if self.messages is not None:
            if not self.messages:
                raise ValueError("`messages` must contain at least one message.")
            return self
        if self.role is None or self.content is None:
            raise ValueError("Provide either `messages` or both `role` and `content`.")
        return self

    def normalized(self) -> list[SeedMessage]:
        if self.messages is not None:
            return self.messages
        return [
            SeedMessage(
                role=self.role,  # type: ignore[arg-type]
                content=self.content,  # type: ignore[arg-type]
                rewritten_content=self.rewritten_content,
                context=self.context,
                metadata=self.metadata,
            )
        ]


class AppendMessagesResponse(CamelModel):
    conversation_id: str
    appended_count: int
    turn_count: int
    message_count: int
    total_tokens_est: int
    messages: list[ConversationMessageOut]


class DeleteConversationResponse(CamelModel):
    conversation_id: str
    deleted: bool
    reset: bool


class RewriteRequest(CamelModel):
    prompt: Text32000
    profile_id: str | None = None
    conversation_id: str | None = None
    external_id: ExternalId | None = None
    title: TitleText | None = None
    seed_history: list[SeedMessage] | None = Field(default=None, max_length=200)
    previous_assistant_reply: Text100000 | None = None
    previous_assistant_metadata: dict[str, Any] | None = None
    context: dict[str, Any] | None = None
    tier: QualityTier | None = None
    timeout_seconds: float | None = Field(default=None, ge=3.0, le=60.0)
    persist: bool = True


class UsageMeta(CamelModel):
    prompt_tokens: int | None = None
    completion_tokens: int | None = None
    total_tokens: int | None = None
    estimated_input_tokens: int


class RewriteResponse(CamelModel):
    rewritten_prompt: str
    conversation_id: str | None
    external_id: str | None = None
    profile_id: str
    turn_count: int
    message_count: int
    tier: QualityTier
    provider: str
    model: str
    context_compacted: bool
    usage: UsageMeta
    request_id: str
    latency_ms: int
