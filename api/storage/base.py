"""Storage contracts and record types for Promtier 2.0.

Both MemoryStore (tests/CI/local offline) and SupabaseStore (production PostgREST + RPC)
implement `Store`, guaranteeing identical behavior and tenant isolation.
"""

from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from typing import Any, Literal

OutputMode = Literal["instruction", "structured_prompt"]
LanguageMode = Literal["preserve", "english", "guideline"]
Tier = Literal["fast", "balanced", "quality"]
MessageRole = Literal["user", "assistant"]


@dataclass(frozen=True)
class ProfileRecord:
    id: str
    owner_id: str
    name: str
    description: str
    guideline: str
    output_mode: OutputMode
    language_mode: LanguageMode
    default_tier: Tier
    max_context_tokens: int
    created_at: str
    updated_at: str


@dataclass(frozen=True)
class ApiKeyRecord:
    id: str
    owner_id: str
    profile_id: str | None
    name: str
    key_prefix: str
    key_hash: str
    rate_limit_per_minute: int
    last_used_at: str | None
    revoked_at: str | None
    created_at: str


@dataclass(frozen=True)
class ConversationRecord:
    id: str
    owner_id: str
    profile_id: str
    external_id: str | None
    title: str | None
    summary: str | None
    summary_through_seq: int
    turn_count: int
    message_count: int
    total_tokens_est: int
    created_at: str
    updated_at: str


@dataclass(frozen=True)
class MessageRecord:
    id: str
    conversation_id: str
    seq: int
    role: MessageRole
    raw_content: str
    rewritten_content: str | None
    context_json: dict[str, Any] | None
    metadata_json: dict[str, Any] | None
    token_est: int
    created_at: str


@dataclass(frozen=True)
class NewMessageInput:
    role: MessageRole
    raw_content: str
    rewritten_content: str | None = None
    context_json: dict[str, Any] | None = None
    metadata_json: dict[str, Any] | None = None
    token_est: int = 0


@dataclass(frozen=True)
class UsageLogRecord:
    request_id: str
    owner_id: str
    endpoint: str
    status_code: int
    latency_ms: int
    api_key_id: str | None = None
    profile_id: str | None = None
    conversation_id: str | None = None
    tier: str | None = None
    provider: str | None = None
    model: str | None = None
    prompt_tokens: int | None = None
    completion_tokens: int | None = None
    error_code: str | None = None


@dataclass(frozen=True)
class AppendResult:
    conversation: ConversationRecord
    messages: list[MessageRecord] = field(default_factory=list)


class Store(ABC):
    kind: str = "base"

    # ---- Profiles ----
    @abstractmethod
    def list_profiles(self, owner_id: str) -> list[ProfileRecord]: ...

    @abstractmethod
    def get_profile(self, owner_id: str, profile_id: str) -> ProfileRecord | None: ...

    @abstractmethod
    def create_profile(
        self,
        *,
        owner_id: str,
        name: str,
        description: str,
        guideline: str,
        output_mode: OutputMode,
        language_mode: LanguageMode,
        default_tier: Tier,
        max_context_tokens: int,
    ) -> ProfileRecord: ...

    @abstractmethod
    def update_profile(self, owner_id: str, profile_id: str, fields: dict[str, Any]) -> ProfileRecord | None: ...

    @abstractmethod
    def delete_profile(self, owner_id: str, profile_id: str) -> bool: ...

    # ---- API keys ----
    @abstractmethod
    def list_api_keys(self, owner_id: str) -> list[ApiKeyRecord]: ...

    @abstractmethod
    def get_api_key_by_hash(self, key_hash: str) -> ApiKeyRecord | None: ...

    @abstractmethod
    def create_api_key(
        self,
        *,
        owner_id: str,
        profile_id: str | None,
        name: str,
        key_prefix: str,
        key_hash: str,
        rate_limit_per_minute: int,
    ) -> ApiKeyRecord: ...

    @abstractmethod
    def rotate_api_key(self, owner_id: str, key_id: str, *, new_prefix: str, new_hash: str) -> ApiKeyRecord | None: ...

    @abstractmethod
    def revoke_api_key(self, owner_id: str, key_id: str) -> bool: ...

    @abstractmethod
    def touch_api_key_last_used(self, key_id: str) -> None: ...

    # ---- Conversations ----
    @abstractmethod
    def create_conversation(
        self,
        *,
        owner_id: str,
        profile_id: str,
        external_id: str | None = None,
        title: str | None = None,
    ) -> ConversationRecord: ...

    @abstractmethod
    def get_conversation(self, owner_id: str, conversation_id: str) -> ConversationRecord | None: ...

    @abstractmethod
    def get_conversation_by_external(
        self, owner_id: str, profile_id: str, external_id: str
    ) -> ConversationRecord | None: ...

    @abstractmethod
    def list_conversations(
        self, owner_id: str, *, profile_id: str | None = None, limit: int = 50
    ) -> list[ConversationRecord]: ...

    @abstractmethod
    def list_messages(self, owner_id: str, conversation_id: str) -> list[MessageRecord]: ...

    @abstractmethod
    def append_messages(
        self, owner_id: str, conversation_id: str, messages: list[NewMessageInput]
    ) -> AppendResult | None: ...

    @abstractmethod
    def reset_conversation(self, owner_id: str, conversation_id: str) -> bool: ...

    @abstractmethod
    def delete_conversation(self, owner_id: str, conversation_id: str) -> bool: ...

    @abstractmethod
    def update_conversation_summary(
        self, owner_id: str, conversation_id: str, *, summary: str, summary_through_seq: int
    ) -> bool: ...

    # ---- Usage logs ----
    @abstractmethod
    def log_usage(self, record: UsageLogRecord) -> None: ...

    def health_check(self) -> bool:
        return True
