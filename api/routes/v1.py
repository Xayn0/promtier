"""Programmatic server-to-server Developer API v1 (/api/v1/*).

Authenticate with either:
- `Authorization: Bearer pmt_live_...`
- `X-API-Key: pmt_live_...`
"""

from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request, status

from api.auth.deps import ApiKeyContext, require_api_key
from api.errors import AppError
from api.routes.dev_services import (
    append_messages_service,
    conv_detail_out,
    conv_summary_out,
    create_conversation_service,
    delete_or_reset_conversation_service,
    execute_rewrite,
    resolve_profile,
)
from api.schemas import (
    AppendMessagesRequest,
    AppendMessagesResponse,
    ConversationCreate,
    ConversationDetailOut,
    ConversationSummaryOut,
    DeleteConversationResponse,
    ProfileSummaryOut,
    RewriteRequest,
    RewriteResponse,
)
from api.storage import get_store
from api.storage.base import Store

router = APIRouter(dependencies=[Depends(require_api_key)])


@router.post("/rewrite", response_model=RewriteResponse, summary="Rewrite a prompt with saved multi-turn context")
def rewrite(
    request: Request,
    body: RewriteRequest,
    ctx: Annotated[ApiKeyContext, Depends(require_api_key)],
    store: Annotated[Store, Depends(get_store)],
) -> RewriteResponse:
    return execute_rewrite(
        request=request,
        store=store,
        owner_id=ctx.owner_id,
        body=body,
        endpoint="/api/v1/rewrite",
        api_key_id=ctx.key.id,
        pinned_profile_id=ctx.profile_id,
    )


@router.post(
    "/conversations",
    response_model=ConversationDetailOut,
    status_code=status.HTTP_201_CREATED,
    summary="Create (and optionally seed) a persistent conversation",
)
def create_conversation(
    body: ConversationCreate,
    ctx: Annotated[ApiKeyContext, Depends(require_api_key)],
    store: Annotated[Store, Depends(get_store)],
) -> ConversationDetailOut:
    return create_conversation_service(store, owner_id=ctx.owner_id, body=body, pinned_profile_id=ctx.profile_id)


@router.get("/conversations", response_model=list[ConversationSummaryOut], summary="List saved conversations")
def list_conversations(
    ctx: Annotated[ApiKeyContext, Depends(require_api_key)],
    store: Annotated[Store, Depends(get_store)],
    profile_id: str | None = Query(default=None, alias="profileId"),
    limit: int = Query(default=50, ge=1, le=200),
) -> list[ConversationSummaryOut]:
    if ctx.profile_id:
        if profile_id and profile_id != ctx.profile_id:
            raise AppError("forbidden", "This API key is pinned to a different profile.")
        effective_profile = ctx.profile_id
    else:
        effective_profile = profile_id
    convs = store.list_conversations(ctx.owner_id, profile_id=effective_profile, limit=limit)
    return [conv_summary_out(c) for c in convs]


@router.get(
    "/conversations/{conversation_id}",
    response_model=ConversationDetailOut,
    summary="Fetch a conversation and its full message history",
)
def get_conversation(
    conversation_id: str,
    ctx: Annotated[ApiKeyContext, Depends(require_api_key)],
    store: Annotated[Store, Depends(get_store)],
) -> ConversationDetailOut:
    conv = store.get_conversation(ctx.owner_id, conversation_id)
    if not conv or (ctx.profile_id and conv.profile_id != ctx.profile_id):
        raise AppError("conversation_not_found", "Conversation not found.")
    return conv_detail_out(conv, store.list_messages(ctx.owner_id, conversation_id))


@router.post(
    "/conversations/{conversation_id}/messages",
    response_model=AppendMessagesResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Append downstream assistant replies (or user turns) to a saved conversation",
)
def append_messages(
    conversation_id: str,
    body: AppendMessagesRequest,
    ctx: Annotated[ApiKeyContext, Depends(require_api_key)],
    store: Annotated[Store, Depends(get_store)],
) -> AppendMessagesResponse:
    return append_messages_service(
        store,
        owner_id=ctx.owner_id,
        conversation_id=conversation_id,
        body=body,
        pinned_profile_id=ctx.profile_id,
    )


@router.delete(
    "/conversations/by-external/{external_id}",
    response_model=DeleteConversationResponse,
    summary="Delete or reset a conversation by caller-supplied externalId",
)
def delete_by_external(
    external_id: str,
    ctx: Annotated[ApiKeyContext, Depends(require_api_key)],
    store: Annotated[Store, Depends(get_store)],
    profile_id: str | None = Query(default=None, alias="profileId"),
    reset_only: bool = Query(default=False, alias="resetOnly"),
) -> DeleteConversationResponse:
    profile = resolve_profile(
        store,
        owner_id=ctx.owner_id,
        requested_profile_id=profile_id,
        pinned_profile_id=ctx.profile_id,
    )
    conv = store.get_conversation_by_external(ctx.owner_id, profile.id, external_id)
    if not conv:
        raise AppError("conversation_not_found", "Conversation not found.")
    return delete_or_reset_conversation_service(
        store,
        owner_id=ctx.owner_id,
        conversation_id=conv.id,
        reset_only=reset_only,
        pinned_profile_id=ctx.profile_id,
    )


@router.delete(
    "/conversations/{conversation_id}",
    response_model=DeleteConversationResponse,
    summary="Delete or reset a saved conversation",
)
def delete_conversation(
    conversation_id: str,
    ctx: Annotated[ApiKeyContext, Depends(require_api_key)],
    store: Annotated[Store, Depends(get_store)],
    reset_only: bool = Query(default=False, alias="resetOnly"),
) -> DeleteConversationResponse:
    return delete_or_reset_conversation_service(
        store,
        owner_id=ctx.owner_id,
        conversation_id=conversation_id,
        reset_only=reset_only,
        pinned_profile_id=ctx.profile_id,
    )


@router.get("/profiles", response_model=list[ProfileSummaryOut], summary="List profiles accessible to this API key")
def list_profiles(
    ctx: Annotated[ApiKeyContext, Depends(require_api_key)],
    store: Annotated[Store, Depends(get_store)],
) -> list[ProfileSummaryOut]:
    if ctx.profile_id:
        prof = store.get_profile(ctx.owner_id, ctx.profile_id)
        profiles = [prof] if prof else []
    else:
        profiles = store.list_profiles(ctx.owner_id)
    return [
        ProfileSummaryOut(
            id=p.id,
            name=p.name,
            description=p.description,
            output_mode=p.output_mode,
            language_mode=p.language_mode,
            default_tier=p.default_tier,
            max_context_tokens=p.max_context_tokens,
            updated_at=p.updated_at,
        )
        for p in profiles
    ]
