from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone
from urllib.parse import parse_qs, urlparse

import pytest
from cryptography.fernet import Fernet
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.models import Integration
from app.routers.google_calendar import get_google_http_client, get_oauth_state_store
from app.services.google_calendar_oauth import (
    GOOGLE_CALENDAR_SCOPES,
    GOOGLE_PROVIDER,
    GoogleCalendarApiError,
    GoogleOAuthStateError,
    GoogleOAuthTokenRevokedError,
    GooglePrimaryCalendarInfo,
    OAuthStateStore,
    OAuthTokenResponse,
)
from app.services.token_crypto import TokenCryptoError, decrypt_token, encrypt_token
from tests.conftest import register_and_headers


class FakeGoogleHttpClient:
    def __init__(
        self,
        *,
        access_token: str = "access-tok-1",
        refresh_token: str | None = "refresh-tok-1",
        expires_in: int = 3600,
        refreshed_access_token: str = "access-tok-refreshed",
        refreshed_refresh_token: str | None = None,
        email: str = "user@gmail.com",
        summary: str = "Primary Calendar",
        fail_calendar: bool = False,
        revoke_on_refresh: bool = False,
    ) -> None:
        self.access_token = access_token
        self.refresh_token = refresh_token
        self.expires_in = expires_in
        self.refreshed_access_token = refreshed_access_token
        self.refreshed_refresh_token = refreshed_refresh_token
        self.email = email
        self.summary = summary
        self.fail_calendar = fail_calendar
        self.revoke_on_refresh = revoke_on_refresh
        self.revoked_tokens: list[str] = []
        self.refresh_calls = 0

    def exchange_code(self, *, code: str, client_id: str, client_secret: str, redirect_uri: str) -> OAuthTokenResponse:
        if code == "bad-code":
            raise GoogleCalendarApiError("Google authorization code exchange failed (invalid_grant).")
        return OAuthTokenResponse(
            access_token=self.access_token,
            refresh_token=self.refresh_token,
            expires_in=self.expires_in,
            scope=" ".join(GOOGLE_CALENDAR_SCOPES),
        )

    def refresh_access_token(self, *, refresh_token: str, client_id: str, client_secret: str) -> OAuthTokenResponse:
        self.refresh_calls += 1
        if self.revoke_on_refresh:
            raise GoogleOAuthTokenRevokedError("Google authorization expired or was revoked.")
        return OAuthTokenResponse(
            access_token=self.refreshed_access_token,
            refresh_token=self.refreshed_refresh_token,
            expires_in=3600,
            scope=" ".join(GOOGLE_CALENDAR_SCOPES),
        )

    def fetch_primary_calendar(self, *, access_token: str) -> GooglePrimaryCalendarInfo:
        if self.fail_calendar:
            raise GoogleCalendarApiError("Google Calendar API verification failed (HTTP 500).")
        return GooglePrimaryCalendarInfo(
            calendar_id=self.email,
            summary=self.summary,
            time_zone="Asia/Kolkata",
            account_email=self.email,
        )

    def revoke_token(self, *, token: str) -> None:
        self.revoked_tokens.append(token)


@pytest.fixture()
def gcal_env(monkeypatch: pytest.MonkeyPatch) -> str:
    key = Fernet.generate_key().decode("utf-8")
    monkeypatch.setenv("GOOGLE_CLIENT_ID", "test-client-id.apps.googleusercontent.com")
    monkeypatch.setenv("GOOGLE_CLIENT_SECRET", "test-client-secret")
    monkeypatch.setenv("GOOGLE_REDIRECT_URI", "http://localhost:8000/api/v1/integrations/google-calendar/callback")
    monkeypatch.setenv("TOKEN_ENCRYPTION_KEY", key)
    monkeypatch.setenv("CELERY_TASK_ALWAYS_EAGER", "true")
    get_settings.cache_clear()
    yield key
    get_settings.cache_clear()


def test_token_encryption_and_decryption_roundtrip(gcal_env: str) -> None:
    ciphertext = encrypt_token("ya29.super-secret-token")
    assert "ya29.super-secret-token" not in ciphertext
    assert decrypt_token(ciphertext) == "ya29.super-secret-token"

    wrong_key = Fernet.generate_key().decode("utf-8")
    with pytest.raises(TokenCryptoError):
        decrypt_token(ciphertext, encryption_key=wrong_key)


def test_oauth_state_single_use_and_expiry(gcal_env: str) -> None:
    store = OAuthStateStore()
    uid = uuid.uuid4()
    state = store.issue(uid, ttl_seconds=60)
    assert store.consume(state) == uid

    # Reusing the same state fails
    with pytest.raises(GoogleOAuthStateError):
        store.consume(state)

    # Expired state fails
    expired = store.issue(uid, ttl_seconds=-1)
    with pytest.raises(GoogleOAuthStateError):
        store.consume(expired)


def test_google_calendar_connect_callback_verify_isolation_and_disconnect(
    client: TestClient,
    db_session: Session,
    gcal_env: str,
) -> None:
    headers_a, user_a = register_and_headers(client, email="gcal_a@example.com")
    headers_b, _user_b = register_and_headers(client, email="gcal_b@example.com")

    state_store = OAuthStateStore()
    fake_google = FakeGoogleHttpClient(email="alice.gcal@gmail.com", summary="Alice Primary")
    client.app.dependency_overrides[get_google_http_client] = lambda: fake_google
    client.app.dependency_overrides[get_oauth_state_store] = lambda: state_store

    # Initial status is ready_to_connect
    st0 = client.get("/api/v1/integrations/google-calendar/status", headers=headers_a)
    assert st0.status_code == 200
    assert st0.json()["status"] == "ready_to_connect"

    # Connect generates official Google OAuth URL with required scopes and state
    conn = client.get("/api/v1/integrations/google-calendar/connect", headers=headers_a)
    assert conn.status_code == 200
    auth_url = conn.json()["auth_url"]
    parsed = urlparse(auth_url)
    qs = parse_qs(parsed.query)
    assert parsed.netloc == "accounts.google.com"
    assert qs["access_type"] == ["offline"]
    assert set(GOOGLE_CALENDAR_SCOPES).issubset(set(qs["scope"][0].split()))
    state = qs["state"][0]

    # Invalid callback state rejected with 400
    bad_cb = client.get("/api/v1/integrations/google-calendar/callback?code=abc&state=forged", follow_redirects=False)
    assert bad_cb.status_code == 400

    # Valid callback exchanges code, encrypts tokens, verifies primary calendar, redirects to frontend
    cb = client.get(
        f"/api/v1/integrations/google-calendar/callback?code=valid-code&state={state}",
        follow_redirects=False,
    )
    assert cb.status_code == 302
    assert "gcal=connected" in cb.headers["location"]

    # Reusing the same state fails
    cb_reuse = client.get(
        f"/api/v1/integrations/google-calendar/callback?code=valid-code&state={state}",
        follow_redirects=False,
    )
    assert cb_reuse.status_code == 400

    # Status for User A is connected, shows email, NEVER exposes tokens
    st_a = client.get("/api/v1/integrations/google-calendar/status", headers=headers_a).json()
    assert st_a["status"] == "connected"
    assert st_a["connected_email"] == "alice.gcal@gmail.com"
    assert st_a["primary_calendar_summary"] == "Alice Primary"
    assert "access_token" not in st_a
    assert "refresh_token" not in st_a

    # Tokens are encrypted at rest in DB
    rec = db_session.scalar(
        select(Integration).where(Integration.user_id == uuid.UUID(user_a["id"]), Integration.provider == GOOGLE_PROVIDER)
    )
    assert rec is not None
    assert rec.encrypted_access_token and "access-tok-1" not in rec.encrypted_access_token
    assert rec.encrypted_refresh_token and "refresh-tok-1" not in rec.encrypted_refresh_token

    # User B is completely isolated (still ready_to_connect)
    st_b = client.get("/api/v1/integrations/google-calendar/status", headers=headers_b).json()
    assert st_b["status"] == "ready_to_connect"
    assert st_b["connected_email"] is None

    # Subsequent OAuth callback WITHOUT refresh_token preserves existing refresh token!
    conn2 = client.get("/api/v1/integrations/google-calendar/connect", headers=headers_a).json()["auth_url"]
    state2 = parse_qs(urlparse(conn2).query)["state"][0]
    fake_google.refresh_token = None
    fake_google.access_token = "access-tok-2"
    cb2 = client.get(
        f"/api/v1/integrations/google-calendar/callback?code=valid-code-2&state={state2}",
        follow_redirects=False,
    )
    assert cb2.status_code == 302
    db_session.refresh(rec)
    assert decrypt_token(rec.encrypted_refresh_token) == "refresh-tok-1"
    assert decrypt_token(rec.encrypted_access_token) == "access-tok-2"

    # Disconnect revokes token and clears stored credentials
    disc = client.post("/api/v1/integrations/google-calendar/disconnect", headers=headers_a)
    assert disc.status_code == 200
    assert disc.json()["status"] == "ready_to_connect"
    assert disc.json()["connected_email"] is None
    assert "refresh-tok-1" in fake_google.revoked_tokens
    db_session.refresh(rec)
    assert rec.encrypted_access_token is None
    assert rec.encrypted_refresh_token is None


def test_google_calendar_token_refresh_revoked_and_api_errors(
    client: TestClient,
    db_session: Session,
    gcal_env: str,
) -> None:
    headers, user = register_and_headers(client, email="gcal_refresh@example.com")
    state_store = OAuthStateStore()
    fake_google = FakeGoogleHttpClient(email="bob@gmail.com")
    client.app.dependency_overrides[get_google_http_client] = lambda: fake_google
    client.app.dependency_overrides[get_oauth_state_store] = lambda: state_store

    # Connect first
    auth_url = client.get("/api/v1/integrations/google-calendar/connect", headers=headers).json()["auth_url"]
    state = parse_qs(urlparse(auth_url).query)["state"][0]
    client.get(f"/api/v1/integrations/google-calendar/callback?code=ok&state={state}", follow_redirects=False)

    # Force token expiry -> /test automatically refreshes using refresh_token
    rec = db_session.scalar(
        select(Integration).where(Integration.user_id == uuid.UUID(user["id"]), Integration.provider == GOOGLE_PROVIDER)
    )
    assert rec is not None
    rec.token_expires_at = datetime.now(timezone.utc) - timedelta(minutes=5)
    db_session.commit()

    test_ok = client.post("/api/v1/integrations/google-calendar/test", headers=headers)
    assert test_ok.status_code == 200
    assert test_ok.json()["status"] == "connected"
    assert fake_google.refresh_calls == 1

    # Simulate Google Calendar API 500 error -> status becomes error (never stays connected falsely)
    fake_google.fail_calendar = True
    test_err = client.post("/api/v1/integrations/google-calendar/test", headers=headers)
    assert test_err.status_code == 200
    assert test_err.json()["status"] == "error"
    assert test_err.json()["last_error"]

    # Simulate revoked refresh token (invalid_grant) -> status becomes expired
    fake_google.fail_calendar = False
    fake_google.revoke_on_refresh = True
    rec.token_expires_at = datetime.now(timezone.utc) - timedelta(minutes=5)
    db_session.commit()

    test_revoked = client.post("/api/v1/integrations/google-calendar/test", headers=headers)
    assert test_revoked.status_code == 200
    assert test_revoked.json()["status"] == "expired"
    assert test_revoked.json()["last_error"]
