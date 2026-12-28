"""Tests for developer authentication, profiles CRUD, API keys lifecycle, and tenant isolation."""

from api.auth.keys import hash_api_key
from api.storage import get_store


def _signup(client, email: str, password: str = "supersecret123") -> dict:
    res = client.post("/api/auth/signup", json={"email": email, "password": password})
    assert res.status_code == 201, res.text
    return res.json()


def _bearer(session: dict) -> dict[str, str]:
    return {"Authorization": f"Bearer {session['accessToken']}"}


def test_auth_signup_signin_refresh_me_and_signout(client):
    session = _signup(client, "dev@example.com")
    assert session["user"]["email"] == "dev@example.com"

    dup = client.post("/api/auth/signup", json={"email": "DEV@example.com", "password": "supersecret123"})
    assert dup.status_code == 409
    assert dup.json()["error"]["code"] == "email_taken"

    bad = client.post("/api/auth/signin", json={"email": "dev@example.com", "password": "wrongpassword"})
    assert bad.status_code == 401
    assert bad.json()["error"]["code"] == "invalid_credentials"

    signed_in = client.post("/api/auth/signin", json={"email": "dev@example.com", "password": "supersecret123"})
    assert signed_in.status_code == 200
    tok = signed_in.json()["accessToken"]

    me = client.get("/api/auth/me", headers={"Authorization": f"Bearer {tok}"})
    assert me.status_code == 200
    assert me.json()["user"]["email"] == "dev@example.com"

    refreshed = client.post("/api/auth/refresh", json={"refreshToken": signed_in.json()["refreshToken"]})
    assert refreshed.status_code == 200
    new_tok = refreshed.json()["accessToken"]
    assert new_tok != tok

    assert client.post("/api/auth/signout", headers={"Authorization": f"Bearer {new_tok}"}).status_code == 200
    assert client.get("/api/auth/me", headers={"Authorization": f"Bearer {new_tok}"}).status_code == 401


def test_dev_routes_require_valid_session(client):
    assert client.get("/api/dev/profiles").status_code == 401
    assert client.get("/api/dev/keys").status_code == 401
    assert client.get("/api/dev/profiles", headers={"Authorization": "Bearer bogus"}).status_code == 401


def test_profile_crud_and_cross_tenant_isolation(client):
    alice = _signup(client, "alice@example.com")
    bob = _signup(client, "bob@example.com")

    created = client.post(
        "/api/dev/profiles",
        headers=_bearer(alice),
        json={
            "name": "App Refiner",
            "description": "Concise instruction rewriter",
            "guideline": "Rewrite terse canvas requests clearly without Role/Task headings.",
            "outputMode": "instruction",
            "languageMode": "preserve",
            "defaultTier": "quality",
            "maxContextTokens": 200000,
        },
    )
    assert created.status_code == 201, created.text
    prof = created.json()
    pid = prof["id"]
    assert prof["outputMode"] == "instruction"
    assert prof["maxContextTokens"] == 200000

    assert len(client.get("/api/dev/profiles", headers=_bearer(alice)).json()) == 1
    assert client.get("/api/dev/profiles", headers=_bearer(bob)).json() == []
    assert client.get(f"/api/dev/profiles/{pid}", headers=_bearer(bob)).status_code == 404
    assert client.patch(f"/api/dev/profiles/{pid}", headers=_bearer(bob), json={"name": "Hijack"}).status_code == 404
    assert client.delete(f"/api/dev/profiles/{pid}", headers=_bearer(bob)).status_code == 404

    patched = client.patch(
        f"/api/dev/profiles/{pid}",
        headers=_bearer(alice),
        json={"name": "App Refiner v2", "defaultTier": "balanced"},
    )
    assert patched.status_code == 200
    assert patched.json()["name"] == "App Refiner v2"
    assert patched.json()["defaultTier"] == "balanced"


def test_api_key_lifecycle_hash_only_rotate_and_profile_delete_revokes_pinned_keys(client):
    alice = _signup(client, "alice@example.com")
    bob = _signup(client, "bob@example.com")
    prof_id = client.post(
        "/api/dev/profiles",
        headers=_bearer(alice),
        json={"name": "Pinned", "guideline": "Keep instructions concise and unambiguous."},
    ).json()["id"]

    # Bob cannot create a key pinned to Alice's profile.
    assert (
        client.post(
            "/api/dev/keys",
            headers=_bearer(bob),
            json={"name": "Evil Key", "profileId": prof_id},
        ).status_code
        == 404
    )

    created = client.post(
        "/api/dev/keys",
        headers=_bearer(alice),
        json={"name": "Prod Key", "profileId": prof_id, "rateLimitPerMinute": 30},
    )
    assert created.status_code == 201
    key_data = created.json()
    raw_key = key_data["apiKey"]
    assert raw_key.startswith("pmt_live_")

    # List endpoint never reveals raw key.
    listed = client.get("/api/dev/keys", headers=_bearer(alice)).json()
    assert len(listed) == 1
    assert "apiKey" not in listed[0]
    assert listed[0]["keyPrefix"] == raw_key[:17]

    # Store holds SHA-256 hash only.
    stored = get_store().get_api_key_by_hash(hash_api_key(raw_key))
    assert stored is not None and stored.key_hash != raw_key

    # Rotate revokes old and returns new secret once.
    rotated = client.post(f"/api/dev/keys/{key_data['id']}/rotate", headers=_bearer(alice))
    assert rotated.status_code == 200
    new_key = rotated.json()["apiKey"]
    assert new_key != raw_key
    assert client.get("/api/v1/profiles", headers={"Authorization": f"Bearer {raw_key}"}).status_code == 401
    assert client.get("/api/v1/profiles", headers={"Authorization": f"Bearer {new_key}"}).status_code == 200

    # Deleting the pinned profile revokes the key so it can never widen to account-wide scope.
    assert client.delete(f"/api/dev/profiles/{prof_id}", headers=_bearer(alice)).status_code == 200
    assert client.get("/api/v1/profiles", headers={"Authorization": f"Bearer {new_key}"}).status_code == 401


def test_vercel_without_supabase_fails_closed_for_dev_routes_only(client, monkeypatch):
    from api.auth import get_auth_provider
    from api.storage import get_store

    monkeypatch.setenv("VERCEL", "1")
    monkeypatch.delenv("SUPABASE_URL", raising=False)
    monkeypatch.delenv("SUPABASE_ANON_KEY", raising=False)
    monkeypatch.delenv("SUPABASE_SERVICE_ROLE_KEY", raising=False)
    get_store.cache_clear()
    get_auth_provider.cache_clear()

    health = client.get("/api/health")
    assert health.status_code == 200
    assert health.json()["storage"] == "unconfigured"
    assert health.json()["auth"] == "unconfigured"

    # Anonymous UI keeps working seamlessly.
    anon = client.post("/api/generate", json={"mode": "text", "text": "Write a haiku"})
    assert anon.status_code == 200

    # Developer routes refuse silent ephemeral RAM storage.
    signup = client.post("/api/auth/signup", json={"email": "dev@example.com", "password": "strongpassword1"})
    assert signup.status_code == 503
    assert signup.json()["error"]["code"] == "database_not_configured"

    v1 = client.get("/api/v1/profiles", headers={"Authorization": "Bearer pmt_live_anything"})
    assert v1.status_code == 503
    assert v1.json()["error"]["code"] == "database_not_configured"
