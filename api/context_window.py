"""Token estimation, runtime context validation, and rolling context-window compaction."""

import json
import logging
import math
import time
from dataclasses import dataclass
from typing import Any

from api.errors import AppError
from api.llm.provider import LLMProvider
from api.prompts import SYSTEM_PROMPTS
from api.storage.base import ConversationRecord, MessageRecord, Store

log = logging.getLogger("promtier")

MAX_CONTEXT_JSON_BYTES = 32 * 1024
MAX_CONTEXT_JSON_DEPTH = 6
MIN_SUMMARIZE_SECONDS_LEFT = 6.0
MIN_VERBATIM_MESSAGES = 4  # At least the last 2 user+assistant turns when available.
RECENT_BUDGET_FRACTION = 0.65
FALLBACK_SUMMARY_MAX_CHARS = 8_000


def estimate_tokens(text: str) -> int:
    """Conservative token estimate (~3.5 chars per token)."""
    if not text:
        return 0
    return max(1, math.ceil(len(text) / 3.5))


def estimate_message_tokens(
    raw_content: str,
    rewritten_content: str | None = None,
    context_json: dict[str, Any] | None = None,
    metadata_json: dict[str, Any] | None = None,
) -> int:
    total = estimate_tokens(raw_content)
    if rewritten_content:
        total += estimate_tokens(rewritten_content)
    if context_json:
        total += estimate_tokens(json.dumps(context_json, ensure_ascii=False))
    if metadata_json:
        total += estimate_tokens(json.dumps(metadata_json, ensure_ascii=False))
    return total


def _check_depth(obj: Any, depth: int, field_name: str) -> None:
    if isinstance(obj, dict):
        if depth > MAX_CONTEXT_JSON_DEPTH:
            raise AppError("validation", f"{field_name} nesting exceeds maximum depth of {MAX_CONTEXT_JSON_DEPTH}.")
        for v in obj.values():
            _check_depth(v, depth + 1, field_name)
    elif isinstance(obj, list):
        if depth > MAX_CONTEXT_JSON_DEPTH:
            raise AppError("validation", f"{field_name} nesting exceeds maximum depth of {MAX_CONTEXT_JSON_DEPTH}.")
        for item in obj:
            _check_depth(item, depth + 1, field_name)


def validate_context_json(data: dict[str, Any] | None, *, field_name: str = "context") -> None:
    if data is None:
        return
    if not isinstance(data, dict):
        raise AppError("validation", f"{field_name} must be a JSON object.")
    _check_depth(data, 1, field_name)
    try:
        encoded = json.dumps(data, ensure_ascii=False).encode("utf-8")
    except (TypeError, ValueError) as exc:
        raise AppError("validation", f"{field_name} must be valid JSON.") from exc
    if len(encoded) > MAX_CONTEXT_JSON_BYTES:
        raise AppError("validation", f"{field_name} exceeds the {MAX_CONTEXT_JSON_BYTES // 1024} KB limit.")


def format_message_for_history(msg: MessageRecord, *, defuse_fn) -> str:
    """Render one stored conversation message into tag-isolated text."""
    if msg.role == "user":
        parts = [f'<turn seq="{msg.seq}" role="user">']
        parts.append(f"<user_raw>{defuse_fn(msg.raw_content)}</user_raw>")
        if msg.rewritten_content and msg.rewritten_content.strip() != msg.raw_content.strip():
            parts.append(f"<user_rewritten>{defuse_fn(msg.rewritten_content)}</user_rewritten>")
        if msg.context_json:
            ctx_str = json.dumps(msg.context_json, ensure_ascii=False)
            parts.append(f"<runtime_context>{defuse_fn(ctx_str)}</runtime_context>")
        parts.append("</turn>")
        return "\n".join(parts)

    parts = [f'<turn seq="{msg.seq}" role="assistant">']
    parts.append(f"<assistant_reply>{defuse_fn(msg.raw_content)}</assistant_reply>")
    if msg.metadata_json:
        meta_str = json.dumps(msg.metadata_json, ensure_ascii=False)
        parts.append(f"<assistant_actions>{defuse_fn(meta_str)}</assistant_actions>")
    parts.append("</turn>")
    return "\n".join(parts)


def _deterministic_condense(existing_summary: str | None, messages: list[MessageRecord]) -> str:
    """Fallback condenser when deadline is tight or summarization LLM fails."""
    lines: list[str] = []
    if existing_summary:
        lines.append(existing_summary.strip())
    for msg in messages:
        label = "User" if msg.role == "user" else "Assistant"
        snippet = " ".join(msg.raw_content.split())[:240]
        extra = ""
        if msg.metadata_json:
            extra = " | meta: " + json.dumps(msg.metadata_json, ensure_ascii=False)[:140]
        lines.append(f"- [#{msg.seq} {label}] {snippet}{extra}")
    combined = "\n".join(lines)
    if len(combined) > FALLBACK_SUMMARY_MAX_CHARS:
        return "...(earlier summary trimmed)...\n" + combined[-FALLBACK_SUMMARY_MAX_CHARS:]
    return combined


@dataclass(frozen=True)
class PreparedContext:
    summary: str | None
    summary_through_seq: int
    messages: list[MessageRecord]
    compacted: bool
    estimated_history_tokens: int


def prepare_history_for_prompt(
    *,
    conversation: ConversationRecord | None,
    all_messages: list[MessageRecord],
    budget_tokens: int,
    llm: LLMProvider,
    store: Store | None,
    owner_id: str | None,
    deadline_at: float,
    defuse_fn,
    clock=time.monotonic,
) -> PreparedContext:
    """Keep full lossless history inside budget; compact oldest turns into a rolling summary on overflow."""
    existing_summary = conversation.summary if conversation else None
    summary_through = conversation.summary_through_seq if conversation else 0
    active_messages = [m for m in all_messages if m.seq > summary_through]

    def total_est(summary_text: str | None, msgs: list[MessageRecord]) -> int:
        return (estimate_tokens(summary_text) if summary_text else 0) + sum(
            m.token_est or estimate_message_tokens(m.raw_content, m.rewritten_content, m.context_json, m.metadata_json)
            for m in msgs
        )

    current_est = total_est(existing_summary, active_messages)
    if current_est <= budget_tokens or len(active_messages) <= MIN_VERBATIM_MESSAGES:
        return PreparedContext(
            summary=existing_summary,
            summary_through_seq=summary_through,
            messages=active_messages,
            compacted=False,
            estimated_history_tokens=current_est,
        )

    # Keep newest ~65% of budget (and at least MIN_VERBATIM_MESSAGES verbatim).
    keep_target = max(1, int(budget_tokens * RECENT_BUDGET_FRACTION))
    keep_from = len(active_messages)
    kept_tokens = 0
    for idx in range(len(active_messages) - 1, -1, -1):
        msg_tokens = active_messages[idx].token_est or estimate_message_tokens(
            active_messages[idx].raw_content,
            active_messages[idx].rewritten_content,
            active_messages[idx].context_json,
            active_messages[idx].metadata_json,
        )
        must_keep = len(active_messages) - idx <= MIN_VERBATIM_MESSAGES
        if not must_keep and kept_tokens + msg_tokens > keep_target:
            break
        kept_tokens += msg_tokens
        keep_from = idx

    to_compact = active_messages[:keep_from]
    kept = active_messages[keep_from:]
    if not to_compact:
        return PreparedContext(
            summary=existing_summary,
            summary_through_seq=summary_through,
            messages=active_messages,
            compacted=False,
            estimated_history_tokens=current_est,
        )

    new_through = to_compact[-1].seq
    new_summary = _deterministic_condense(existing_summary, to_compact)

    if deadline_at - clock() >= MIN_SUMMARIZE_SECONDS_LEFT:
        rendered_turns = "\n".join(format_message_for_history(m, defuse_fn=defuse_fn) for m in to_compact)
        sum_parts = []
        if existing_summary:
            sum_parts.append(f"<conversation_summary>\n{defuse_fn(existing_summary)}\n</conversation_summary>")
        sum_parts.append(f"<conversation_history>\n{rendered_turns}\n</conversation_history>")
        sum_user = "\n\n".join(sum_parts)
        try:
            # Give summarization at most 40% of remaining deadline (capped at 12s) so rewriting always finishes.
            sum_deadline = min(deadline_at - 3.0, clock() + min(12.0, max(3.0, (deadline_at - clock()) * 0.4)))
            res = llm.complete_with_meta(
                "summarize",
                SYSTEM_PROMPTS["summarize"],
                sum_user,
                deadline_at=sum_deadline,
                estimated_input_tokens=estimate_tokens(SYSTEM_PROMPTS["summarize"]) + estimate_tokens(sum_user),
            )
            if res.text.strip():
                new_summary = res.text.strip()[:FALLBACK_SUMMARY_MAX_CHARS]
        except Exception as exc:
            log.warning("Rolling compaction LLM call fell back to deterministic summary: %s", type(exc).__name__)

    if store is not None and conversation is not None and owner_id is not None:
        try:
            store.update_conversation_summary(
                owner_id,
                conversation.id,
                summary=new_summary,
                summary_through_seq=new_through,
            )
        except Exception as exc:
            log.warning("Failed to persist compacted summary for conversation %s: %s", conversation.id, exc)

    return PreparedContext(
        summary=new_summary,
        summary_through_seq=new_through,
        messages=kept,
        compacted=True,
        estimated_history_tokens=total_est(new_summary, kept),
    )
