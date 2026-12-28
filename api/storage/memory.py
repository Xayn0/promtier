"""Thread-safe in-memory Store for unit tests, CI, and local offline development."""

import threading
from datetime import UTC, datetime
from typing import Any
from uuid import uuid4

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


def _now_iso() -> str:
    return datetime.now(UTC).isoformat()


class MemoryStore(Store):
    kind = "memory"

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._profiles: dict[str, ProfileRecord] = {}
        self._keys: dict[str, ApiKeyRecord] = {}
        self._conversations: dict[str, ConversationRecord] = {}
        self._messages: dict[str, list[MessageRecord]] = {}
        self._usage: list[UsageLogRecord] = []

    # ---- Profiles ----
    def list_profiles(self, owner_id: str) -> list[ProfileRecord]:
        with self._lock:
            items = [p for p in self._profiles.values() if p.owner_id == owner_id]
        return sorted(items, key=lambda p: p.updated_at, reverse=True)

    def get_profile(self, owner_id: str, profile_id: str) -> ProfileRecord | None:
        with self._lock:
            prof = self._profiles.get(profile_id)
            return prof if prof and prof.owner_id == owner_id else None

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
        now = _now_iso()
        record = ProfileRecord(
            id=str(uuid4()),
            owner_id=owner_id,
            name=name,
            description=description,
            guideline=guideline,
            output_mode=output_mode,
            language_mode=language_mode,
            default_tier=default_tier,
            max_context_tokens=max_context_tokens,
            created_at=now,
            updated_at=now,
        )
        with self._lock:
            self._profiles[record.id] = record
        return record

    def update_profile(self, owner_id: str, profile_id: str, fields: dict[str, Any]) -> ProfileRecord | None:
        with self._lock:
            existing = self._profiles.get(profile_id)
            if not existing or existing.owner_id != owner_id:
                return None
            allowed = {
                "name",
                "description",
                "guideline",
                "output_mode",
                "language_mode",
                "default_tier",
                "max_context_tokens",
            }
            data = existing.__dict__.copy()
            for key, value in fields.items():
                if key in allowed:
                    data[key] = value
            data["updated_at"] = _now_iso()
            updated = ProfileRecord(**data)
            self._profiles[profile_id] = updated
            return updated

    def delete_profile(self, owner_id: str, profile_id: str) -> bool:
        with self._lock:
            existing = self._profiles.get(profile_id)
            if not existing or existing.owner_id != owner_id:
                return False
            del self._profiles[profile_id]
            now = _now_iso()
            # Match SQL trigger: revoke keys pinned to the deleted profile so scope never widens.
            for kid, key in list(self._keys.items()):
                if key.profile_id == profile_id:
                    data = key.__dict__.copy()
                    data["profile_id"] = None
                    data["revoked_at"] = key.revoked_at or now
                    self._keys[kid] = ApiKeyRecord(**data)
            # Cascade delete conversations and messages.
            for cid, conv in list(self._conversations.items()):
                if conv.profile_id == profile_id:
                    del self._conversations[cid]
                    self._messages.pop(cid, None)
            return True

    # ---- API keys ----
    def list_api_keys(self, owner_id: str) -> list[ApiKeyRecord]:
        with self._lock:
            items = [k for k in self._keys.values() if k.owner_id == owner_id]
        return sorted(items, key=lambda k: k.created_at, reverse=True)

    def get_api_key_by_hash(self, key_hash: str) -> ApiKeyRecord | None:
        with self._lock:
            for key in self._keys.values():
                if key.key_hash == key_hash and key.revoked_at is None:
                    return key
            return None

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
        record = ApiKeyRecord(
            id=str(uuid4()),
            owner_id=owner_id,
            profile_id=profile_id,
            name=name,
            key_prefix=key_prefix,
            key_hash=key_hash,
            rate_limit_per_minute=rate_limit_per_minute,
            last_used_at=None,
            revoked_at=None,
            created_at=_now_iso(),
        )
        with self._lock:
            self._keys[record.id] = record
        return record

    def rotate_api_key(self, owner_id: str, key_id: str, *, new_prefix: str, new_hash: str) -> ApiKeyRecord | None:
        with self._lock:
            old = self._keys.get(key_id)
            if not old or old.owner_id != owner_id or old.revoked_at is not None:
                return None
            now = _now_iso()
            old_data = old.__dict__.copy()
            old_data["revoked_at"] = now
            self._keys[key_id] = ApiKeyRecord(**old_data)
            new_key = ApiKeyRecord(
                id=str(uuid4()),
                owner_id=old.owner_id,
                profile_id=old.profile_id,
                name=old.name,
                key_prefix=new_prefix,
                key_hash=new_hash,
                rate_limit_per_minute=old.rate_limit_per_minute,
                last_used_at=None,
                revoked_at=None,
                created_at=now,
            )
            self._keys[new_key.id] = new_key
            return new_key

    def revoke_api_key(self, owner_id: str, key_id: str) -> bool:
        with self._lock:
            existing = self._keys.get(key_id)
            if not existing or existing.owner_id != owner_id:
                return False
            if existing.revoked_at is None:
                data = existing.__dict__.copy()
                data["revoked_at"] = _now_iso()
                self._keys[key_id] = ApiKeyRecord(**data)
            return True

    def touch_api_key_last_used(self, key_id: str) -> None:
        with self._lock:
            existing = self._keys.get(key_id)
            if existing:
                data = existing.__dict__.copy()
                data["last_used_at"] = _now_iso()
                self._keys[key_id] = ApiKeyRecord(**data)

    # ---- Conversations ----
    def create_conversation(
        self,
        *,
        owner_id: str,
        profile_id: str,
        external_id: str | None = None,
        title: str | None = None,
    ) -> ConversationRecord:
        with self._lock:
            if external_id is not None:
                for existing in self._conversations.values():
                    if (
                        existing.owner_id == owner_id
                        and existing.profile_id == profile_id
                        and existing.external_id == external_id
                    ):
                        raise AppError(
                            "conflict",
                            f"A conversation with externalId {external_id!r} already exists for this profile.",
                        )
            now = _now_iso()
            conv = ConversationRecord(
                id=str(uuid4()),
                owner_id=owner_id,
                profile_id=profile_id,
                external_id=external_id,
                title=title,
                summary=None,
                summary_through_seq=0,
                turn_count=0,
                message_count=0,
                total_tokens_est=0,
                created_at=now,
                updated_at=now,
            )
            self._conversations[conv.id] = conv
            self._messages[conv.id] = []
            return conv

    def get_conversation(self, owner_id: str, conversation_id: str) -> ConversationRecord | None:
        with self._lock:
            conv = self._conversations.get(conversation_id)
            return conv if conv and conv.owner_id == owner_id else None

    def get_conversation_by_external(
        self, owner_id: str, profile_id: str, external_id: str
    ) -> ConversationRecord | None:
        with self._lock:
            for conv in self._conversations.values():
                if conv.owner_id == owner_id and conv.profile_id == profile_id and conv.external_id == external_id:
                    return conv
            return None

    def list_conversations(
        self, owner_id: str, *, profile_id: str | None = None, limit: int = 50
    ) -> list[ConversationRecord]:
        with self._lock:
            items = [
                c
                for c in self._conversations.values()
                if c.owner_id == owner_id and (profile_id is None or c.profile_id == profile_id)
            ]
        return sorted(items, key=lambda c: c.updated_at, reverse=True)[: max(1, limit)]

    def list_messages(self, owner_id: str, conversation_id: str) -> list[MessageRecord]:
        with self._lock:
            conv = self._conversations.get(conversation_id)
            if not conv or conv.owner_id != owner_id:
                return []
            return list(self._messages.get(conversation_id, []))

    def append_messages(
        self, owner_id: str, conversation_id: str, messages: list[NewMessageInput]
    ) -> AppendResult | None:
        with self._lock:
            conv = self._conversations.get(conversation_id)
            if not conv or conv.owner_id != owner_id:
                return None
            bucket = self._messages.setdefault(conversation_id, [])
            next_seq = (bucket[-1].seq if bucket else 0) + 1
            now = _now_iso()
            inserted: list[MessageRecord] = []
            added_user = 0
            added_tokens = 0
            for item in messages:
                rec = MessageRecord(
                    id=str(uuid4()),
                    conversation_id=conversation_id,
                    seq=next_seq,
                    role=item.role,
                    raw_content=item.raw_content,
                    rewritten_content=item.rewritten_content,
                    context_json=item.context_json,
                    metadata_json=item.metadata_json,
                    token_est=max(0, item.token_est),
                    created_at=now,
                )
                bucket.append(rec)
                inserted.append(rec)
                next_seq += 1
                added_tokens += rec.token_est
                if rec.role == "user":
                    added_user += 1
            data = conv.__dict__.copy()
            data["turn_count"] += added_user
            data["message_count"] += len(inserted)
            data["total_tokens_est"] += added_tokens
            data["updated_at"] = now
            updated = ConversationRecord(**data)
            self._conversations[conversation_id] = updated
            return AppendResult(conversation=updated, messages=inserted)

    def reset_conversation(self, owner_id: str, conversation_id: str) -> bool:
        with self._lock:
            conv = self._conversations.get(conversation_id)
            if not conv or conv.owner_id != owner_id:
                return False
            self._messages[conversation_id] = []
            data = conv.__dict__.copy()
            data["summary"] = None
            data["summary_through_seq"] = 0
            data["turn_count"] = 0
            data["message_count"] = 0
            data["total_tokens_est"] = 0
            data["updated_at"] = _now_iso()
            self._conversations[conversation_id] = ConversationRecord(**data)
            return True

    def delete_conversation(self, owner_id: str, conversation_id: str) -> bool:
        with self._lock:
            conv = self._conversations.get(conversation_id)
            if not conv or conv.owner_id != owner_id:
                return False
            del self._conversations[conversation_id]
            self._messages.pop(conversation_id, None)
            return True

    def update_conversation_summary(
        self, owner_id: str, conversation_id: str, *, summary: str, summary_through_seq: int
    ) -> bool:
        with self._lock:
            conv = self._conversations.get(conversation_id)
            if not conv or conv.owner_id != owner_id:
                return False
            if summary_through_seq > conv.summary_through_seq:
                data = conv.__dict__.copy()
                data["summary"] = summary
                data["summary_through_seq"] = summary_through_seq
                data["updated_at"] = _now_iso()
                self._conversations[conversation_id] = ConversationRecord(**data)
            return True

    def log_usage(self, record: UsageLogRecord) -> None:
        with self._lock:
            self._usage.append(record)
            if len(self._usage) > 1_000:
                self._usage = self._usage[-500:]
