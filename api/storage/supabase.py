"""Supabase PostgREST + RPC Store implementation over HTTPS (port 443).

Uses SUPABASE_SERVICE_ROLE_KEY strictly on the backend and STILL includes explicit owner_id
filters on every query/mutation (defense-in-depth alongside Postgres RLS).
"""

import logging
from datetime import UTC, datetime
from typing import Any
from uuid import UUID

import httpx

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

log = logging.getLogger("promtier")


def _is_uuid(value: str) -> bool:
    try:
        UUID(value)
        return True
    except (ValueError, TypeError):
        return False


def _profile_from_row(row: dict[str, Any]) -> ProfileRecord:
    return ProfileRecord(
        id=str(row["id"]),
        owner_id=str(row["owner_id"]),
        name=str(row["name"]),
        description=str(row.get("description") or ""),
        guideline=str(row["guideline"]),
        output_mode=row["output_mode"],
        language_mode=row["language_mode"],
        default_tier=row["default_tier"],
        max_context_tokens=int(row["max_context_tokens"]),
        created_at=str(row["created_at"]),
        updated_at=str(row["updated_at"]),
    )


def _key_from_row(row: dict[str, Any]) -> ApiKeyRecord:
    return ApiKeyRecord(
        id=str(row["id"]),
        owner_id=str(row["owner_id"]),
        profile_id=str(row["profile_id"]) if row.get("profile_id") else None,
        name=str(row["name"]),
        key_prefix=str(row["key_prefix"]),
        key_hash=str(row["key_hash"]),
        rate_limit_per_minute=int(row["rate_limit_per_minute"]),
        last_used_at=str(row["last_used_at"]) if row.get("last_used_at") else None,
        revoked_at=str(row["revoked_at"]) if row.get("revoked_at") else None,
        created_at=str(row["created_at"]),
    )


def _conv_from_row(row: dict[str, Any]) -> ConversationRecord:
    return ConversationRecord(
        id=str(row["id"]),
        owner_id=str(row["owner_id"]),
        profile_id=str(row["profile_id"]),
        external_id=str(row["external_id"]) if row.get("external_id") is not None else None,
        title=str(row["title"]) if row.get("title") is not None else None,
        summary=str(row["summary"]) if row.get("summary") is not None else None,
        summary_through_seq=int(row.get("summary_through_seq") or 0),
        turn_count=int(row.get("turn_count") or 0),
        message_count=int(row.get("message_count") or 0),
        total_tokens_est=int(row.get("total_tokens_est") or 0),
        created_at=str(row["created_at"]),
        updated_at=str(row["updated_at"]),
    )


def _msg_from_row(row: dict[str, Any]) -> MessageRecord:
    return MessageRecord(
        id=str(row["id"]),
        conversation_id=str(row["conversation_id"]),
        seq=int(row["seq"]),
        role=row["role"],
        raw_content=str(row["raw_content"]),
        rewritten_content=str(row["rewritten_content"]) if row.get("rewritten_content") is not None else None,
        context_json=row.get("context_json") if isinstance(row.get("context_json"), dict) else None,
        metadata_json=row.get("metadata_json") if isinstance(row.get("metadata_json"), dict) else None,
        token_est=int(row.get("token_est") or 0),
        created_at=str(row["created_at"]),
    )


class SupabaseStore(Store):
    kind = "supabase"

    def __init__(
        self,
        supabase_url: str,
        service_role_key: str,
        transport: httpx.BaseTransport | None = None,
    ) -> None:
        self._client = httpx.Client(
            base_url=supabase_url.rstrip("/") + "/rest/v1",
            timeout=httpx.Timeout(10.0, connect=5.0),
            transport=transport,
            headers={
                "apikey": service_role_key,
                "Authorization": f"Bearer {service_role_key}",
                "Content-Type": "application/json",
            },
        )

    def _request(
        self,
        method: str,
        path: str,
        *,
        params: dict[str, str] | None = None,
        json_body: Any = None,
        prefer: str | None = None,
    ) -> Any:
        headers = {"Prefer": prefer} if prefer else {}
        try:
            res = self._client.request(method, path, params=params, json=json_body, headers=headers)
        except httpx.HTTPError as exc:
            log.warning("Supabase request failed (%s %s): %s", method, path, type(exc).__name__)
            raise AppError("upstream", "Database service is temporarily unreachable.") from exc

        if res.status_code == 409:
            raise AppError("conflict", "A record with the same unique key already exists.")
        if res.status_code >= 400:
            code = None
            try:
                err_json = res.json()
                code = err_json.get("code")
            except ValueError:
                pass
            if code == "23505":
                raise AppError("conflict", "A record with the same unique key already exists.")
            log.warning("Supabase %s %s returned HTTP %s (code=%s)", method, path, res.status_code, code)
            raise AppError("upstream", "Database operation failed.")

        if not res.content:
            return None
        try:
            return res.json()
        except ValueError:
            return None

    # ---- Profiles ----
    def list_profiles(self, owner_id: str) -> list[ProfileRecord]:
        rows = self._request(
            "GET",
            "/profiles",
            params={"owner_id": f"eq.{owner_id}", "order": "updated_at.desc"},
        )
        return [_profile_from_row(r) for r in (rows or [])]

    def get_profile(self, owner_id: str, profile_id: str) -> ProfileRecord | None:
        if not _is_uuid(profile_id):
            return None
        rows = self._request(
            "GET",
            "/profiles",
            params={"id": f"eq.{profile_id}", "owner_id": f"eq.{owner_id}", "limit": "1"},
        )
        return _profile_from_row(rows[0]) if rows else None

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
        rows = self._request(
            "POST",
            "/profiles",
            json_body={
                "owner_id": owner_id,
                "name": name,
                "description": description,
                "guideline": guideline,
                "output_mode": output_mode,
                "language_mode": language_mode,
                "default_tier": default_tier,
                "max_context_tokens": max_context_tokens,
            },
            prefer="return=representation",
        )
        return _profile_from_row(rows[0])

    def update_profile(self, owner_id: str, profile_id: str, fields: dict[str, Any]) -> ProfileRecord | None:
        if not _is_uuid(profile_id):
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
        payload = {k: v for k, v in fields.items() if k in allowed}
        if not payload:
            return self.get_profile(owner_id, profile_id)
        rows = self._request(
            "PATCH",
            "/profiles",
            params={"id": f"eq.{profile_id}", "owner_id": f"eq.{owner_id}"},
            json_body=payload,
            prefer="return=representation",
        )
        return _profile_from_row(rows[0]) if rows else None

    def delete_profile(self, owner_id: str, profile_id: str) -> bool:
        if not _is_uuid(profile_id):
            return False
        rows = self._request(
            "DELETE",
            "/profiles",
            params={"id": f"eq.{profile_id}", "owner_id": f"eq.{owner_id}"},
            prefer="return=representation",
        )
        return bool(rows)

    # ---- API keys ----
    def list_api_keys(self, owner_id: str) -> list[ApiKeyRecord]:
        rows = self._request(
            "GET",
            "/api_keys",
            params={"owner_id": f"eq.{owner_id}", "order": "created_at.desc"},
        )
        return [_key_from_row(r) for r in (rows or [])]

    def get_api_key_by_hash(self, key_hash: str) -> ApiKeyRecord | None:
        rows = self._request(
            "GET",
            "/api_keys",
            params={"key_hash": f"eq.{key_hash}", "revoked_at": "is.null", "limit": "1"},
        )
        return _key_from_row(rows[0]) if rows else None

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
        rows = self._request(
            "POST",
            "/api_keys",
            json_body={
                "owner_id": owner_id,
                "profile_id": profile_id,
                "name": name,
                "key_prefix": key_prefix,
                "key_hash": key_hash,
                "rate_limit_per_minute": rate_limit_per_minute,
            },
            prefer="return=representation",
        )
        return _key_from_row(rows[0])

    def rotate_api_key(self, owner_id: str, key_id: str, *, new_prefix: str, new_hash: str) -> ApiKeyRecord | None:
        if not _is_uuid(key_id):
            return None
        result = self._request(
            "POST",
            "/rpc/rotate_api_key",
            json_body={
                "p_key_id": key_id,
                "p_owner_id": owner_id,
                "p_new_prefix": new_prefix,
                "p_new_hash": new_hash,
            },
        )
        return _key_from_row(result) if isinstance(result, dict) else None

    def revoke_api_key(self, owner_id: str, key_id: str) -> bool:
        if not _is_uuid(key_id):
            return False
        now = datetime.now(UTC).isoformat()
        rows = self._request(
            "PATCH",
            "/api_keys",
            params={"id": f"eq.{key_id}", "owner_id": f"eq.{owner_id}"},
            json_body={"revoked_at": now},
            prefer="return=representation",
        )
        return bool(rows)

    def touch_api_key_last_used(self, key_id: str) -> None:
        if not _is_uuid(key_id):
            return
        try:
            self._request(
                "PATCH",
                "/api_keys",
                params={"id": f"eq.{key_id}"},
                json_body={"last_used_at": datetime.now(UTC).isoformat()},
            )
        except AppError:
            log.warning("Failed to update last_used_at for api key %s", key_id)

    # ---- Conversations ----
    def create_conversation(
        self,
        *,
        owner_id: str,
        profile_id: str,
        external_id: str | None = None,
        title: str | None = None,
    ) -> ConversationRecord:
        rows = self._request(
            "POST",
            "/conversations",
            json_body={
                "owner_id": owner_id,
                "profile_id": profile_id,
                "external_id": external_id,
                "title": title,
            },
            prefer="return=representation",
        )
        return _conv_from_row(rows[0])

    def get_conversation(self, owner_id: str, conversation_id: str) -> ConversationRecord | None:
        if not _is_uuid(conversation_id):
            return None
        rows = self._request(
            "GET",
            "/conversations",
            params={"id": f"eq.{conversation_id}", "owner_id": f"eq.{owner_id}", "limit": "1"},
        )
        return _conv_from_row(rows[0]) if rows else None

    def get_conversation_by_external(
        self, owner_id: str, profile_id: str, external_id: str
    ) -> ConversationRecord | None:
        if not _is_uuid(profile_id):
            return None
        rows = self._request(
            "GET",
            "/conversations",
            params={
                "owner_id": f"eq.{owner_id}",
                "profile_id": f"eq.{profile_id}",
                "external_id": f"eq.{external_id}",
                "limit": "1",
            },
        )
        return _conv_from_row(rows[0]) if rows else None

    def list_conversations(
        self, owner_id: str, *, profile_id: str | None = None, limit: int = 50
    ) -> list[ConversationRecord]:
        params = {
            "owner_id": f"eq.{owner_id}",
            "order": "updated_at.desc",
            "limit": str(max(1, min(limit, 200))),
        }
        if profile_id is not None:
            if not _is_uuid(profile_id):
                return []
            params["profile_id"] = f"eq.{profile_id}"
        rows = self._request("GET", "/conversations", params=params)
        return [_conv_from_row(r) for r in (rows or [])]

    def list_messages(self, owner_id: str, conversation_id: str) -> list[MessageRecord]:
        if not self.get_conversation(owner_id, conversation_id):
            return []
        rows: list[dict[str, Any]] = []
        offset = 0
        page_size = 1000
        while True:
            page = self._request(
                "GET",
                "/conversation_messages",
                params={
                    "conversation_id": f"eq.{conversation_id}",
                    "order": "seq.asc",
                    "limit": str(page_size),
                    "offset": str(offset),
                },
            )
            if not page:
                break
            rows.extend(page)
            if len(page) < page_size:
                break
            offset += page_size
        return [_msg_from_row(r) for r in rows]

    def append_messages(
        self, owner_id: str, conversation_id: str, messages: list[NewMessageInput]
    ) -> AppendResult | None:
        if not _is_uuid(conversation_id):
            return None
        payload = [
            {
                "role": m.role,
                "raw_content": m.raw_content,
                "rewritten_content": m.rewritten_content,
                "context_json": m.context_json,
                "metadata_json": m.metadata_json,
                "token_est": max(0, m.token_est),
            }
            for m in messages
        ]
        result = self._request(
            "POST",
            "/rpc/append_conversation_messages",
            json_body={
                "p_conversation_id": conversation_id,
                "p_owner_id": owner_id,
                "p_messages": payload,
            },
        )
        if not isinstance(result, dict):
            return None
        return AppendResult(
            conversation=_conv_from_row(result["conversation"]),
            messages=[_msg_from_row(r) for r in result.get("messages", [])],
        )

    def reset_conversation(self, owner_id: str, conversation_id: str) -> bool:
        if not _is_uuid(conversation_id):
            return False
        res = self._request(
            "POST",
            "/rpc/reset_conversation_messages",
            json_body={"p_conversation_id": conversation_id, "p_owner_id": owner_id},
        )
        return bool(res)

    def delete_conversation(self, owner_id: str, conversation_id: str) -> bool:
        if not _is_uuid(conversation_id):
            return False
        rows = self._request(
            "DELETE",
            "/conversations",
            params={"id": f"eq.{conversation_id}", "owner_id": f"eq.{owner_id}"},
            prefer="return=representation",
        )
        return bool(rows)

    def update_conversation_summary(
        self, owner_id: str, conversation_id: str, *, summary: str, summary_through_seq: int
    ) -> bool:
        if not _is_uuid(conversation_id):
            return False
        res = self._request(
            "POST",
            "/rpc/update_conversation_summary",
            json_body={
                "p_conversation_id": conversation_id,
                "p_owner_id": owner_id,
                "p_summary": summary,
                "p_summary_through_seq": summary_through_seq,
            },
        )
        return bool(res)

    # ---- Usage logs ----
    def log_usage(self, record: UsageLogRecord) -> None:
        try:
            self._request(
                "POST",
                "/api_usage_logs",
                json_body={
                    "request_id": record.request_id,
                    "owner_id": record.owner_id,
                    "api_key_id": record.api_key_id,
                    "profile_id": record.profile_id,
                    "conversation_id": record.conversation_id,
                    "endpoint": record.endpoint,
                    "tier": record.tier,
                    "provider": record.provider,
                    "model": record.model,
                    "prompt_tokens": record.prompt_tokens,
                    "completion_tokens": record.completion_tokens,
                    "latency_ms": record.latency_ms,
                    "status_code": record.status_code,
                    "error_code": record.error_code,
                },
            )
        except AppError:
            log.warning("Failed to record usage log %s", record.request_id)

    def health_check(self) -> bool:
        try:
            res = self._client.get("/profiles", params={"select": "id", "limit": "1"})
            return res.status_code == 200
        except httpx.HTTPError:
            return False
