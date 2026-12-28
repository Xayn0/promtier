"""Developer Console routes (/api/dev/*), authenticated by a Supabase developer JWT."""

from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request, status

from api.auth.deps import require_developer_session
from api.auth.keys import generate_api_key
from api.auth.provider import AuthUser
from api.errors import AppError
from api.routes.dev_services import (
    append_messages_service,
    conv_detail_out,
    conv_summary_out,
    delete_or_reset_conversation_service,
    execute_rewrite,
    profile_out,
)
from api.schemas import (
    ApiKeyCreate,
    ApiKeyOut,
    ApiKeySecretOut,
    AppendMessagesRequest,
    AppendMessagesResponse,
    ConversationDetailOut,
    ConversationSummaryOut,
    DeleteConversationResponse,
    ProfileCreate,
    ProfileOut,
    ProfileUpdate,
    RewriteRequest,
    RewriteResponse,
)
from api.storage import get_store
from api.storage.base import ApiKeyRecord, Store

router = APIRouter(dependencies=[Depends(require_developer_session)])


def _key_out(record: ApiKeyRecord) -> ApiKeyOut:
    return ApiKeyOut(
        id=record.id,
        name=record.name,
        profile_id=record.profile_id,
        key_prefix=record.key_prefix,
        rate_limit_per_minute=record.rate_limit_per_minute,
        last_used_at=record.last_used_at,
        revoked_at=record.revoked_at,
        created_at=record.created_at,
    )


def _key_secret_out(record: ApiKeyRecord, raw_key: str) -> ApiKeySecretOut:
    return ApiKeySecretOut(**_key_out(record).model_dump(), api_key=raw_key)


# ---- Profiles ----


@router.get("/profiles", response_model=list[ProfileOut])
def list_profiles(
    user: Annotated[AuthUser, Depends(require_developer_session)],
    store: Annotated[Store, Depends(get_store)],
) -> list[ProfileOut]:
    return [profile_out(p) for p in store.list_profiles(user.id)]


@router.post("/profiles", response_model=ProfileOut, status_code=status.HTTP_201_CREATED)
def create_profile(
    body: ProfileCreate,
    user: Annotated[AuthUser, Depends(require_developer_session)],
    store: Annotated[Store, Depends(get_store)],
) -> ProfileOut:
    record = store.create_profile(
        owner_id=user.id,
        name=body.name,
        description=body.description,
        guideline=body.guideline,
        output_mode=body.output_mode,
        language_mode=body.language_mode,
        default_tier=body.default_tier,
        max_context_tokens=body.max_context_tokens,
    )
    return profile_out(record)


@router.get("/profiles/{profile_id}", response_model=ProfileOut)
def get_profile(
    profile_id: str,
    user: Annotated[AuthUser, Depends(require_developer_session)],
    store: Annotated[Store, Depends(get_store)],
) -> ProfileOut:
    record = store.get_profile(user.id, profile_id)
    if not record:
        raise AppError("profile_not_found", "Profile not found.")
    return profile_out(record)


@router.patch("/profiles/{profile_id}", response_model=ProfileOut)
def update_profile(
    profile_id: str,
    body: ProfileUpdate,
    user: Annotated[AuthUser, Depends(require_developer_session)],
    store: Annotated[Store, Depends(get_store)],
) -> ProfileOut:
    fields = body.model_dump(exclude_unset=True, exclude_none=True)
    record = store.update_profile(user.id, profile_id, fields)
    if not record:
        raise AppError("profile_not_found", "Profile not found.")
    return profile_out(record)


@router.delete("/profiles/{profile_id}")
def delete_profile(
    profile_id: str,
    user: Annotated[AuthUser, Depends(require_developer_session)],
    store: Annotated[Store, Depends(get_store)],
) -> dict[str, bool]:
    if not store.delete_profile(user.id, profile_id):
        raise AppError("profile_not_found", "Profile not found.")
    return {"deleted": True}


# ---- API keys ----


@router.get("/keys", response_model=list[ApiKeyOut])
def list_keys(
    user: Annotated[AuthUser, Depends(require_developer_session)],
    store: Annotated[Store, Depends(get_store)],
) -> list[ApiKeyOut]:
    return [_key_out(k) for k in store.list_api_keys(user.id)]


@router.post("/keys", response_model=ApiKeySecretOut, status_code=status.HTTP_201_CREATED)
def create_key(
    body: ApiKeyCreate,
    user: Annotated[AuthUser, Depends(require_developer_session)],
    store: Annotated[Store, Depends(get_store)],
) -> ApiKeySecretOut:
    if body.profile_id:
        prof = store.get_profile(user.id, body.profile_id)
        if not prof:
            raise AppError("profile_not_found", "Profile not found.")
    raw_key, prefix, key_hash = generate_api_key()
    record = store.create_api_key(
        owner_id=user.id,
        profile_id=body.profile_id,
        name=body.name,
        key_prefix=prefix,
        key_hash=key_hash,
        rate_limit_per_minute=body.rate_limit_per_minute,
    )
    return _key_secret_out(record, raw_key)


@router.post("/keys/{key_id}/rotate", response_model=ApiKeySecretOut)
def rotate_key(
    key_id: str,
    user: Annotated[AuthUser, Depends(require_developer_session)],
    store: Annotated[Store, Depends(get_store)],
) -> ApiKeySecretOut:
    raw_key, prefix, key_hash = generate_api_key()
    new_record = store.rotate_api_key(user.id, key_id, new_prefix=prefix, new_hash=key_hash)
    if not new_record:
        raise AppError("not_found", "Active API key not found.")
    return _key_secret_out(new_record, raw_key)


@router.delete("/keys/{key_id}")
def revoke_key(
    key_id: str,
    user: Annotated[AuthUser, Depends(require_developer_session)],
    store: Annotated[Store, Depends(get_store)],
) -> dict[str, bool]:
    if not store.revoke_api_key(user.id, key_id):
        raise AppError("not_found", "API key not found.")
    return {"revoked": True}


# ---- Conversations ----


@router.get("/conversations", response_model=list[ConversationSummaryOut])
def list_conversations(
    user: Annotated[AuthUser, Depends(require_developer_session)],
    store: Annotated[Store, Depends(get_store)],
    profile_id: str | None = Query(default=None, alias="profileId"),
    limit: int = Query(default=50, ge=1, le=200),
) -> list[ConversationSummaryOut]:
    convs = store.list_conversations(user.id, profile_id=profile_id, limit=limit)
    return [conv_summary_out(c) for c in convs]


@router.get("/conversations/{conversation_id}", response_model=ConversationDetailOut)
def get_conversation(
    conversation_id: str,
    user: Annotated[AuthUser, Depends(require_developer_session)],
    store: Annotated[Store, Depends(get_store)],
) -> ConversationDetailOut:
    conv = store.get_conversation(user.id, conversation_id)
    if not conv:
        raise AppError("conversation_not_found", "Conversation not found.")
    return conv_detail_out(conv, store.list_messages(user.id, conversation_id))


@router.delete("/conversations/{conversation_id}", response_model=DeleteConversationResponse)
def delete_conversation(
    conversation_id: str,
    user: Annotated[AuthUser, Depends(require_developer_session)],
    store: Annotated[Store, Depends(get_store)],
    reset_only: bool = Query(default=False, alias="resetOnly"),
) -> DeleteConversationResponse:
    return delete_or_reset_conversation_service(
        store, owner_id=user.id, conversation_id=conversation_id, reset_only=reset_only
    )


# ---- Playground ----


@router.post("/playground/rewrite", response_model=RewriteResponse)
def playground_rewrite(
    request: Request,
    body: RewriteRequest,
    user: Annotated[AuthUser, Depends(require_developer_session)],
    store: Annotated[Store, Depends(get_store)],
) -> RewriteResponse:
    return execute_rewrite(
        request=request,
        store=store,
        owner_id=user.id,
        body=body,
        endpoint="/api/dev/playground/rewrite",
    )


@router.post(
    "/playground/conversations/{conversation_id}/messages",
    response_model=AppendMessagesResponse,
    status_code=status.HTTP_201_CREATED,
)
def playground_append_messages(
    conversation_id: str,
    body: AppendMessagesRequest,
    user: Annotated[AuthUser, Depends(require_developer_session)],
    store: Annotated[Store, Depends(get_store)],
) -> AppendMessagesResponse:
    return append_messages_service(store, owner_id=user.id, conversation_id=conversation_id, body=body)
