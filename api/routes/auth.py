"""Authentication routes for developer accounts (/api/auth/*)."""

from typing import Annotated

from fastapi import APIRouter, Depends, Request, status

from api.auth import get_auth_provider
from api.auth.deps import extract_bearer_token, require_developer_session
from api.auth.provider import AuthProvider, AuthSession, AuthUser
from api.ratelimit import auth_rate_limit
from api.schemas import AuthCredentials, AuthSessionOut, AuthUserOut, RefreshRequest

router = APIRouter()


def _session_out(session: AuthSession) -> AuthSessionOut:
    return AuthSessionOut(
        access_token=session.access_token,
        refresh_token=session.refresh_token,
        expires_in=session.expires_in,
        user=AuthUserOut(id=session.user.id, email=session.user.email),
    )


@router.post(
    "/signup",
    response_model=AuthSessionOut,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(auth_rate_limit)],
)
def signup(
    body: AuthCredentials,
    auth: Annotated[AuthProvider, Depends(get_auth_provider)],
) -> AuthSessionOut:
    return _session_out(auth.signup(body.email, body.password))


@router.post(
    "/signin",
    response_model=AuthSessionOut,
    dependencies=[Depends(auth_rate_limit)],
)
def signin(
    body: AuthCredentials,
    auth: Annotated[AuthProvider, Depends(get_auth_provider)],
) -> AuthSessionOut:
    return _session_out(auth.signin(body.email, body.password))


@router.post("/refresh", response_model=AuthSessionOut)
def refresh(
    body: RefreshRequest,
    auth: Annotated[AuthProvider, Depends(get_auth_provider)],
) -> AuthSessionOut:
    return _session_out(auth.refresh(body.refresh_token))


@router.post("/signout")
def signout(
    request: Request,
    auth: Annotated[AuthProvider, Depends(get_auth_provider)],
) -> dict[str, bool]:
    token = extract_bearer_token(request)
    if token:
        auth.signout(token)
    return {"ok": True}


@router.get("/me", response_model=dict[str, AuthUserOut])
def me(user: Annotated[AuthUser, Depends(require_developer_session)]) -> dict[str, AuthUserOut]:
    return {"user": AuthUserOut(id=user.id, email=user.email)}
