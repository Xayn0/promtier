"""Authentication provider factory."""

import os
from functools import cache

from api.auth.provider import AuthProvider, AuthSession, AuthUser, allow_immediate_signup_from_env
from api.errors import AppError

UNCONFIGURED_MSG = "Developer accounts and storage are not configured on this server yet."


class UnconfiguredAuthProvider(AuthProvider):
    """Fail-closed auth provider used on Vercel when SUPABASE_* variables are missing."""

    kind = "unconfigured"

    def _fail(self):
        raise AppError("database_not_configured", UNCONFIGURED_MSG)

    def signup(self, email: str, password: str) -> AuthSession:
        return self._fail()

    def signin(self, email: str, password: str) -> AuthSession:
        return self._fail()

    def refresh(self, refresh_token: str) -> AuthSession:
        return self._fail()

    def verify_token(self, access_token: str) -> AuthUser:
        return self._fail()

    def signout(self, access_token: str) -> None:
        return None


@cache
def get_auth_provider() -> AuthProvider:
    url = os.getenv("SUPABASE_URL", "").strip()
    anon_key = os.getenv("SUPABASE_ANON_KEY", "").strip()
    service_key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    if url and anon_key and service_key:
        from api.auth.provider import SupabaseAuthProvider

        return SupabaseAuthProvider(
            url,
            anon_key,
            service_key,
            allow_immediate_signup=allow_immediate_signup_from_env(),
        )

    if os.getenv("VERCEL", "").strip():
        return UnconfiguredAuthProvider()

    from api.auth.provider import LocalAuthProvider

    return LocalAuthProvider()
