"""Store factory: SupabaseStore when configured, UnconfiguredStore on Vercel, MemoryStore locally."""

import os
from functools import cache
from typing import Any

from api.errors import AppError
from api.storage.base import (
    ApiKeyRecord,
    AppendResult,
    ConversationRecord,
    LanguageMode,
    MessageRecord,
    NewMessageInput,
    OutputMode,
    ProfileRecord,
    Store,
    Tier,
    UsageLogRecord,
)

UNCONFIGURED_MSG = "Developer accounts and storage are not configured on this server yet."


class UnconfiguredStore(Store):
    """Fail-closed store used on Vercel when SUPABASE_* variables are missing.

    Anonymous UI routes never touch the store, so they continue working normally.
    """

    kind = "unconfigured"

    def _fail(self) -> Any:
        raise AppError("database_not_configured", UNCONFIGURED_MSG)

    def list_profiles(self, owner_id: str) -> list[ProfileRecord]:
        return self._fail()

    def get_profile(self, owner_id: str, profile_id: str) -> ProfileRecord | None:
        return self._fail()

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
    ) -> ProfileRecord:
        return self._fail()

    def update_profile(self, owner_id: str, profile_id: str, fields: dict[str, Any]) -> ProfileRecord | None:
        return self._fail()

    def delete_profile(self, owner_id: str, profile_id: str) -> bool:
        return self._fail()

    def list_api_keys(self, owner_id: str) -> list[ApiKeyRecord]:
        return self._fail()

    def get_api_key_by_hash(self, key_hash: str) -> ApiKeyRecord | None:
        return self._fail()

    def create_api_key(
        self,
        *,
        owner_id: str,
        profile_id: str | None,
        name: str,
        key_prefix: str,
        key_hash: str,
        rate_limit_per_minute: int,
    ) -> ApiKeyRecord:
        return self._fail()

    def rotate_api_key(self, owner_id: str, key_id: str, *, new_prefix: str, new_hash: str) -> ApiKeyRecord | None:
        return self._fail()

    def revoke_api_key(self, owner_id: str, key_id: str) -> bool:
        return self._fail()

    def touch_api_key_last_used(self, key_id: str) -> None:
        return None

    def create_conversation(
        self,
        *,
        owner_id: str,
        profile_id: str,
        external_id: str | None = None,
        title: str | None = None,
    ) -> ConversationRecord:
        return self._fail()

    def get_conversation(self, owner_id: str, conversation_id: str) -> ConversationRecord | None:
        return self._fail()

    def get_conversation_by_external(
        self, owner_id: str, profile_id: str, external_id: str
    ) -> ConversationRecord | None:
        return self._fail()

    def list_conversations(
        self, owner_id: str, *, profile_id: str | None = None, limit: int = 50
    ) -> list[ConversationRecord]:
        return self._fail()

    def list_messages(self, owner_id: str, conversation_id: str) -> list[MessageRecord]:
        return self._fail()

    def append_messages(
        self, owner_id: str, conversation_id: str, messages: list[NewMessageInput]
    ) -> AppendResult | None:
        return self._fail()

    def reset_conversation(self, owner_id: str, conversation_id: str) -> bool:
        return self._fail()

    def delete_conversation(self, owner_id: str, conversation_id: str) -> bool:
        return self._fail()

    def update_conversation_summary(
        self, owner_id: str, conversation_id: str, *, summary: str, summary_through_seq: int
    ) -> bool:
        return self._fail()

    def log_usage(self, record: UsageLogRecord) -> None:
        return None

    def health_check(self) -> bool:
        return False


@cache
def get_store() -> Store:
    url = os.getenv("SUPABASE_URL", "").strip()
    service_key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    if url and service_key:
        from api.storage.supabase import SupabaseStore

        return SupabaseStore(url, service_key)

    if os.getenv("VERCEL", "").strip():
        return UnconfiguredStore()

    from api.storage.memory import MemoryStore

    return MemoryStore()
