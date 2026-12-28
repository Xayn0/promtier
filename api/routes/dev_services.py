"""Shared stateful conversation + rewrite helpers used by both /api/v1 and /api/dev/playground."""

import time

from fastapi import Request

from api import engine
from api.context_window import estimate_message_tokens, validate_context_json
from api.errors import AppError
from api.llm import get_tier_provider
from api.schemas import (
    AppendMessagesRequest,
    AppendMessagesResponse,
    ConversationCreate,
    ConversationDetailOut,
    ConversationMessageOut,
    ConversationSummaryOut,
    DeleteConversationResponse,
    ProfileOut,
    RewriteRequest,
    RewriteResponse,
    SeedMessage,
    UsageMeta,
)
from api.storage.base import (
    ConversationRecord,
    MessageRecord,
    NewMessageInput,
    ProfileRecord,
    Store,
    UsageLogRecord,
)


def profile_out(record: ProfileRecord) -> ProfileOut:
    return ProfileOut(
        id=record.id,
        name=record.name,
        description=record.description,
        guideline=record.guideline,
        output_mode=record.output_mode,
        language_mode=record.language_mode,
        default_tier=record.default_tier,
        max_context_tokens=record.max_context_tokens,
        created_at=record.created_at,
        updated_at=record.updated_at,
    )


def message_out(record: MessageRecord) -> ConversationMessageOut:
    return ConversationMessageOut(
        id=record.id,
        seq=record.seq,
        role=record.role,
        content=record.raw_content,
        rewritten_content=record.rewritten_content,
        context=record.context_json,
        metadata=record.metadata_json,
        token_est=record.token_est,
        created_at=record.created_at,
    )


def conv_summary_out(record: ConversationRecord) -> ConversationSummaryOut:
    return ConversationSummaryOut(
        id=record.id,
        profile_id=record.profile_id,
        external_id=record.external_id,
        title=record.title,
        turn_count=record.turn_count,
        message_count=record.message_count,
        total_tokens_est=record.total_tokens_est,
        summary_through_seq=record.summary_through_seq,
        has_summary=bool(record.summary),
        created_at=record.created_at,
        updated_at=record.updated_at,
    )


def conv_detail_out(record: ConversationRecord, messages: list[MessageRecord]) -> ConversationDetailOut:
    return ConversationDetailOut(
        id=record.id,
        profile_id=record.profile_id,
        external_id=record.external_id,
        title=record.title,
        turn_count=record.turn_count,
        message_count=record.message_count,
        total_tokens_est=record.total_tokens_est,
        summary_through_seq=record.summary_through_seq,
        has_summary=bool(record.summary),
        summary=record.summary,
        created_at=record.created_at,
        updated_at=record.updated_at,
        messages=[message_out(m) for m in messages],
    )


def _to_new_message(item: SeedMessage) -> NewMessageInput:
    validate_context_json(item.context, field_name="context")
    validate_context_json(item.metadata, field_name="metadata")
    return NewMessageInput(
        role=item.role,
        raw_content=item.content,
        rewritten_content=item.rewritten_content,
        context_json=item.context,
        metadata_json=item.metadata,
        token_est=estimate_message_tokens(item.content, item.rewritten_content, item.context, item.metadata),
    )


def _ephemeral_messages(items: list[SeedMessage], *, start_seq: int = 1) -> list[MessageRecord]:
    out: list[MessageRecord] = []
    for seq, item in enumerate(items, start=start_seq):
        new_msg = _to_new_message(item)
        out.append(
            MessageRecord(
                id=f"seed-{seq}",
                conversation_id="ephemeral",
                seq=seq,
                role=new_msg.role,
                raw_content=new_msg.raw_content,
                rewritten_content=new_msg.rewritten_content,
                context_json=new_msg.context_json,
                metadata_json=new_msg.metadata_json,
                token_est=new_msg.token_est,
                created_at="",
            )
        )
    return out


def resolve_profile(
    store: Store,
    *,
    owner_id: str,
    requested_profile_id: str | None,
    pinned_profile_id: str | None = None,
) -> ProfileRecord:
    if pinned_profile_id:
        if requested_profile_id and requested_profile_id != pinned_profile_id:
            raise AppError("forbidden", "This API key is pinned to a different profile.")
        target_id = pinned_profile_id
    else:
        if requested_profile_id:
            target_id = requested_profile_id
        else:
            profiles = store.list_profiles(owner_id)
            if len(profiles) == 1:
                return profiles[0]
            if not profiles:
                raise AppError("profile_not_found", "No profile exists yet. Create a profile in /developers first.")
            raise AppError("validation", "Specify `profileId` or use a profile-pinned API key.")

    profile = store.get_profile(owner_id, target_id)
    if not profile:
        raise AppError("profile_not_found", "Profile not found.")
    return profile


def create_conversation_service(
    store: Store,
    *,
    owner_id: str,
    body: ConversationCreate,
    pinned_profile_id: str | None = None,
) -> ConversationDetailOut:
    profile = resolve_profile(
        store,
        owner_id=owner_id,
        requested_profile_id=body.profile_id,
        pinned_profile_id=pinned_profile_id,
    )
    seed_inputs = [_to_new_message(item) for item in body.seed_history]
    conv = store.create_conversation(
        owner_id=owner_id,
        profile_id=profile.id,
        external_id=body.external_id,
        title=body.title,
    )
    messages: list[MessageRecord] = []
    if seed_inputs:
        appended = store.append_messages(owner_id, conv.id, seed_inputs)
        if appended:
            conv = appended.conversation
            messages = appended.messages
    return conv_detail_out(conv, messages)


def append_messages_service(
    store: Store,
    *,
    owner_id: str,
    conversation_id: str,
    body: AppendMessagesRequest,
    pinned_profile_id: str | None = None,
) -> AppendMessagesResponse:
    conv = store.get_conversation(owner_id, conversation_id)
    if not conv or (pinned_profile_id and conv.profile_id != pinned_profile_id):
        raise AppError("conversation_not_found", "Conversation not found.")
    items = [_to_new_message(m) for m in body.normalized()]
    result = store.append_messages(owner_id, conversation_id, items)
    if result is None:
        raise AppError("conversation_not_found", "Conversation not found.")
    return AppendMessagesResponse(
        conversation_id=result.conversation.id,
        appended_count=len(result.messages),
        turn_count=result.conversation.turn_count,
        message_count=result.conversation.message_count,
        total_tokens_est=result.conversation.total_tokens_est,
        messages=[message_out(m) for m in result.messages],
    )


def delete_or_reset_conversation_service(
    store: Store,
    *,
    owner_id: str,
    conversation_id: str,
    reset_only: bool,
    pinned_profile_id: str | None = None,
) -> DeleteConversationResponse:
    conv = store.get_conversation(owner_id, conversation_id)
    if not conv or (pinned_profile_id and conv.profile_id != pinned_profile_id):
        raise AppError("conversation_not_found", "Conversation not found.")
    if reset_only:
        ok = store.reset_conversation(owner_id, conversation_id)
        if not ok:
            raise AppError("conversation_not_found", "Conversation not found.")
        return DeleteConversationResponse(conversation_id=conversation_id, deleted=False, reset=True)
    ok = store.delete_conversation(owner_id, conversation_id)
    if not ok:
        raise AppError("conversation_not_found", "Conversation not found.")
    return DeleteConversationResponse(conversation_id=conversation_id, deleted=True, reset=False)


def execute_rewrite(
    *,
    request: Request,
    store: Store,
    owner_id: str,
    body: RewriteRequest,
    endpoint: str,
    api_key_id: str | None = None,
    pinned_profile_id: str | None = None,
) -> RewriteResponse:
    started = time.monotonic()
    request_id = getattr(request.state, "request_id", "req_unknown")
    profile: ProfileRecord | None = None
    conv: ConversationRecord | None = None
    tier: str | None = None

    try:
        validate_context_json(body.context, field_name="context")
        validate_context_json(body.previous_assistant_metadata, field_name="previousAssistantMetadata")

        profile = resolve_profile(
            store,
            owner_id=owner_id,
            requested_profile_id=body.profile_id,
            pinned_profile_id=pinned_profile_id,
        )
        tier = body.tier or profile.default_tier
        llm = get_tier_provider(tier)  # type: ignore[arg-type]

        existing_messages: list[MessageRecord] = []
        if body.persist:
            if body.conversation_id:
                conv = store.get_conversation(owner_id, body.conversation_id)
                if not conv or conv.profile_id != profile.id:
                    raise AppError("conversation_not_found", "Conversation not found.")
                if body.seed_history and conv.message_count > 0:
                    raise AppError(
                        "conversation_already_seeded",
                        "Cannot pass seedHistory to a conversation that already has messages.",
                    )
                existing_messages = store.list_messages(owner_id, conv.id)
            elif body.external_id:
                conv = store.get_conversation_by_external(owner_id, profile.id, body.external_id)
                if conv is not None:
                    if body.seed_history and conv.message_count > 0:
                        raise AppError(
                            "conversation_already_seeded",
                            "Cannot pass seedHistory to a conversation that already has messages.",
                        )
                    existing_messages = store.list_messages(owner_id, conv.id)

        # Build pending messages (seedHistory + previousAssistantReply) WITHOUT writing yet so
        # retries after transient upstream LLM failures never create orphan threads or duplicate turns.
        pending_seed_items: list[SeedMessage] = list(body.seed_history or [])
        if body.previous_assistant_reply:
            pending_seed_items.append(
                SeedMessage(
                    role="assistant",
                    content=body.previous_assistant_reply,
                    metadata=body.previous_assistant_metadata,
                )
            )
        pending_inputs = [_to_new_message(item) for item in pending_seed_items]
        next_seq = (existing_messages[-1].seq + 1) if existing_messages else 1
        combined_messages = existing_messages + _ephemeral_messages(pending_seed_items, start_seq=next_seq)

        # Defer persisting compaction summary until after the rewrite succeeds atomically too.
        rewrite_res = engine.rewrite_developer_prompt(
            profile=profile,
            raw_prompt=body.prompt,
            runtime_context=body.context,
            conversation=conv,
            all_messages=combined_messages,
            llm=llm,
            store=None,
            owner_id=owner_id if body.persist else None,
            timeout_seconds=body.timeout_seconds,
        )

        turn_count = sum(1 for m in combined_messages if m.role == "user") + 1
        message_count = len(combined_messages) + 1
        conv_id: str | None = None
        ext_id: str | None = None
        if body.persist:
            if conv is None:
                title = body.title or " ".join(body.prompt.split())[:80]
                conv = store.create_conversation(
                    owner_id=owner_id,
                    profile_id=profile.id,
                    external_id=body.external_id,
                    title=title,
                )
            user_msg = NewMessageInput(
                role="user",
                raw_content=body.prompt,
                rewritten_content=rewrite_res.rewritten_prompt,
                context_json=body.context,
                token_est=estimate_message_tokens(body.prompt, rewrite_res.rewritten_prompt, body.context),
            )
            appended = store.append_messages(owner_id, conv.id, [*pending_inputs, user_msg])
            if appended:
                conv = appended.conversation
            if rewrite_res.context_compacted and rewrite_res.summary is not None:
                store.update_conversation_summary(
                    owner_id,
                    conv.id,
                    summary=rewrite_res.summary,
                    summary_through_seq=rewrite_res.summary_through_seq,
                )
            turn_count = conv.turn_count
            message_count = conv.message_count
            conv_id = conv.id
            ext_id = conv.external_id

        latency_ms = max(0, int((time.monotonic() - started) * 1000))
        comp = rewrite_res.completion
        store.log_usage(
            UsageLogRecord(
                request_id=request_id,
                owner_id=owner_id,
                api_key_id=api_key_id,
                profile_id=profile.id,
                conversation_id=conv_id,
                endpoint=endpoint,
                tier=tier,
                provider=comp.provider,
                model=comp.model,
                prompt_tokens=comp.prompt_tokens,
                completion_tokens=comp.completion_tokens,
                latency_ms=latency_ms,
                status_code=200,
            )
        )

        return RewriteResponse(
            rewritten_prompt=rewrite_res.rewritten_prompt,
            conversation_id=conv_id,
            external_id=ext_id,
            profile_id=profile.id,
            turn_count=turn_count,
            message_count=message_count,
            tier=tier,  # type: ignore[arg-type]
            provider=comp.provider,
            model=comp.model,
            context_compacted=rewrite_res.context_compacted,
            usage=UsageMeta(
                prompt_tokens=comp.prompt_tokens,
                completion_tokens=comp.completion_tokens,
                total_tokens=comp.total_tokens,
                estimated_input_tokens=rewrite_res.estimated_input_tokens,
            ),
            request_id=request_id,
            latency_ms=latency_ms,
        )
    except AppError as exc:
        latency_ms = max(0, int((time.monotonic() - started) * 1000))
        store.log_usage(
            UsageLogRecord(
                request_id=request_id,
                owner_id=owner_id,
                api_key_id=api_key_id,
                profile_id=profile.id if profile else None,
                conversation_id=conv.id if conv else None,
                endpoint=endpoint,
                tier=tier,
                latency_ms=latency_ms,
                status_code=exc.status,
                error_code=exc.code,
            )
        )
        raise
