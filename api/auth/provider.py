"""Developer authentication providers: Supabase GoTrue (production) and LocalAuth (tests/offline)."""

import hashlib
import hmac
import logging
import os
import secrets
import threading
import time
from abc import ABC, abstractmethod
from dataclasses import dataclass
from uuid import uuid4

import httpx

from api.errors import AppError

log = logging.getLogger("promtier")

TOKEN_CACHE_TTL_SECONDS = 30.0
MIN_PASSWORD_LEN = 8


@dataclass(frozen=True)
class AuthUser:
    id: str
    email: str


@dataclass(frozen=True)
class AuthSession:
    access_token: str
    refresh_token: str
    expires_in: int
    user: AuthUser


class AuthProvider(ABC):
    kind: str = "base"

    @abstractmethod
    def signup(self, email: str, password: str) -> AuthSession: ...

    @abstractmethod
    def signin(self, email: str, password: str) -> AuthSession: ...

    @abstractmethod
    def refresh(self, refresh_token: str) -> AuthSession: ...

    @abstractmethod
    def verify_token(self, access_token: str) -> AuthUser: ...

    @abstractmethod
    def signout(self, access_token: str) -> None: ...


class SupabaseAuthProvider(AuthProvider):
    kind = "supabase"

    def __init__(
        self,
        supabase_url: str,
        anon_key: str,
        service_role_key: str,
        *,
        allow_immediate_signup: bool = True,
        transport: httpx.BaseTransport | None = None,
        clock=time.monotonic,
    ) -> None:
        self._url = supabase_url.rstrip("/") + "/auth/v1"
        self._anon_key = anon_key
        self._service_key = service_role_key
        self._allow_immediate_signup = allow_immediate_signup
        self._clock = clock
        self._client = httpx.Client(
            base_url=self._url,
            timeout=httpx.Timeout(10.0, connect=5.0),
            transport=transport,
        )
        self._lock = threading.Lock()
        self._token_cache: dict[str, tuple[AuthUser, float]] = {}

    def _token_key(self, token: str) -> str:
        return hashlib.sha256(token.encode("utf-8")).hexdigest()

    def _cache_user(self, token: str, user: AuthUser) -> None:
        key = self._token_key(token)
        now = self._clock()
        with self._lock:
            if len(self._token_cache) > 500:
                self._token_cache = {k: v for k, v in self._token_cache.items() if v[1] > now}
            self._token_cache[key] = (user, now + TOKEN_CACHE_TTL_SECONDS)

    def _evict_token(self, token: str) -> None:
        key = self._token_key(token)
        with self._lock:
            self._token_cache.pop(key, None)

    def _session_from_payload(self, data: dict) -> AuthSession:
        user_data = data.get("user") or {}
        if not data.get("access_token") or not user_data.get("id"):
            raise AppError("upstream", "Authentication service returned an incomplete session.")
        user = AuthUser(id=str(user_data["id"]), email=str(user_data.get("email") or ""))
        return AuthSession(
            access_token=str(data["access_token"]),
            refresh_token=str(data.get("refresh_token") or ""),
            expires_in=int(data.get("expires_in") or 3600),
            user=user,
        )

    def _post_auth(self, path: str, body: dict, *, headers: dict[str, str], params: dict[str, str] | None = None):
        try:
            return self._client.post(path, json=body, headers=headers, params=params)
        except httpx.HTTPError as exc:
            log.warning("Supabase Auth request failed (%s): %s", path, type(exc).__name__)
            raise AppError("upstream", "Authentication service is temporarily unreachable.") from exc

    def signup(self, email: str, password: str) -> AuthSession:
        clean_email = email.strip().lower()
        if len(password) < MIN_PASSWORD_LEN:
            raise AppError("validation", f"Password must be at least {MIN_PASSWORD_LEN} characters.")

        if self._allow_immediate_signup:
            res = self._post_auth(
                "/admin/users",
                {"email": clean_email, "password": password, "email_confirm": True},
                headers={"apikey": self._service_key, "Authorization": f"Bearer {self._service_key}"},
            )
            if res.status_code == 422 or res.status_code == 409:
                msg = ""
                try:
                    body = res.json()
                    msg = str(body.get("msg") or body.get("message") or "").lower()
                except ValueError:
                    pass
                if "already" in msg or "registered" in msg or "exists" in msg or res.status_code == 409:
                    raise AppError("email_taken", "An account with that email already exists.")
                raise AppError("validation", "Could not create account with the provided email and password.")
            if res.status_code >= 400:
                log.warning("Supabase admin signup returned HTTP %s", res.status_code)
                raise AppError("upstream", "Authentication service could not create the account.")
            session = self.signin(clean_email, password)
            self._cache_user(session.access_token, session.user)
            return session

        res = self._post_auth(
            "/signup",
            {"email": clean_email, "password": password},
            headers={"apikey": self._anon_key},
        )
        if res.status_code == 422 or res.status_code == 409:
            raise AppError("email_taken", "An account with that email already exists.")
        if res.status_code >= 400:
            log.warning("Supabase signup returned HTTP %s", res.status_code)
            raise AppError("upstream", "Authentication service could not create the account.")
        data = res.json()
        if not data.get("access_token"):
            raise AppError(
                "unauthorized",
                "Account created. Please verify your email address before signing in.",
            )
        session = self._session_from_payload(data)
        self._cache_user(session.access_token, session.user)
        return session

    def signin(self, email: str, password: str) -> AuthSession:
        clean_email = email.strip().lower()
        res = self._post_auth(
            "/token",
            {"email": clean_email, "password": password},
            params={"grant_type": "password"},
            headers={"apikey": self._anon_key},
        )
        if res.status_code in (400, 401):
            raise AppError("invalid_credentials", "Invalid email or password.")
        if res.status_code >= 400:
            log.warning("Supabase signin returned HTTP %s", res.status_code)
            raise AppError("upstream", "Authentication service returned an error.")
        session = self._session_from_payload(res.json())
        self._cache_user(session.access_token, session.user)
        return session

    def refresh(self, refresh_token: str) -> AuthSession:
        res = self._post_auth(
            "/token",
            {"refresh_token": refresh_token},
            params={"grant_type": "refresh_token"},
            headers={"apikey": self._anon_key},
        )
        if res.status_code in (400, 401):
            raise AppError("unauthorized", "Your session expired. Please sign in again.")
        if res.status_code >= 400:
            log.warning("Supabase refresh returned HTTP %s", res.status_code)
            raise AppError("upstream", "Authentication service returned an error.")
        session = self._session_from_payload(res.json())
        self._cache_user(session.access_token, session.user)
        return session

    def verify_token(self, access_token: str) -> AuthUser:
        if not access_token:
            raise AppError("unauthorized", "Authentication required.")
        key = self._token_key(access_token)
        now = self._clock()
        with self._lock:
            cached = self._token_cache.get(key)
            if cached and cached[1] > now:
                return cached[0]
        try:
            res = self._client.get(
                "/user",
                headers={"apikey": self._anon_key, "Authorization": f"Bearer {access_token}"},
            )
        except httpx.HTTPError as exc:
            log.warning("Supabase verify_token failed: %s", type(exc).__name__)
            raise AppError("upstream", "Authentication service is temporarily unreachable.") from exc

        if res.status_code in (401, 403):
            self._evict_token(access_token)
            raise AppError("unauthorized", "Invalid or expired session token.")
        if res.status_code >= 400:
            raise AppError("upstream", "Authentication service returned an error.")
        data = res.json()
        if not data.get("id"):
            raise AppError("unauthorized", "Invalid or expired session token.")
        user = AuthUser(id=str(data["id"]), email=str(data.get("email") or ""))
        self._cache_user(access_token, user)
        return user

    def signout(self, access_token: str) -> None:
        if not access_token:
            return
        self._evict_token(access_token)
        try:
            self._client.post(
                "/logout",
                headers={"apikey": self._anon_key, "Authorization": f"Bearer {access_token}"},
            )
        except httpx.HTTPError:
            pass


def _hash_password(password: str, salt: bytes) -> bytes:
    return hashlib.scrypt(password.encode("utf-8"), salt=salt, n=2**14, r=8, p=1)


class LocalAuthProvider(AuthProvider):
    """In-memory auth provider for unit tests, CI, and offline local development."""

    kind = "local"

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._users_by_email: dict[str, tuple[AuthUser, bytes, bytes]] = {}
        self._access_tokens: dict[str, AuthUser] = {}
        self._refresh_tokens: dict[str, AuthUser] = {}

    def _issue(self, user: AuthUser) -> AuthSession:
        access = f"local_at_{secrets.token_urlsafe(24)}"
        refresh = f"local_rt_{secrets.token_urlsafe(24)}"
        with self._lock:
            self._access_tokens[access] = user
            self._refresh_tokens[refresh] = user
        return AuthSession(access_token=access, refresh_token=refresh, expires_in=3600, user=user)

    def signup(self, email: str, password: str) -> AuthSession:
        clean_email = email.strip().lower()
        if len(password) < MIN_PASSWORD_LEN:
            raise AppError("validation", f"Password must be at least {MIN_PASSWORD_LEN} characters.")
        salt = secrets.token_bytes(16)
        pw_hash = _hash_password(password, salt)
        user = AuthUser(id=str(uuid4()), email=clean_email)
        with self._lock:
            if clean_email in self._users_by_email:
                raise AppError("email_taken", "An account with that email already exists.")
            self._users_by_email[clean_email] = (user, salt, pw_hash)
        return self._issue(user)

    def signin(self, email: str, password: str) -> AuthSession:
        clean_email = email.strip().lower()
        with self._lock:
            entry = self._users_by_email.get(clean_email)
        if not entry:
            raise AppError("invalid_credentials", "Invalid email or password.")
        user, salt, expected = entry
        if not hmac.compare_digest(_hash_password(password, salt), expected):
            raise AppError("invalid_credentials", "Invalid email or password.")
        return self._issue(user)

    def refresh(self, refresh_token: str) -> AuthSession:
        with self._lock:
            user = self._refresh_tokens.pop(refresh_token, None)
        if not user:
            raise AppError("unauthorized", "Your session expired. Please sign in again.")
        return self._issue(user)

    def verify_token(self, access_token: str) -> AuthUser:
        with self._lock:
            user = self._access_tokens.get(access_token)
        if not user:
            raise AppError("unauthorized", "Invalid or expired session token.")
        return user

    def signout(self, access_token: str) -> None:
        with self._lock:
            self._access_tokens.pop(access_token, None)


def allow_immediate_signup_from_env() -> bool:
    raw = os.getenv("ALLOW_IMMEDIATE_SIGNUP", "true").strip().lower()
    return raw not in ("0", "false", "no", "off")
