from __future__ import annotations

import logging
import secrets
import time
import uuid
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Any, Protocol
from urllib.parse import urlencode

import httpx
import redis
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.models import Integration, User
from app.services.audit import record_audit_event
from app.services.token_crypto import TokenCryptoError, decrypt_token, encrypt_token

logger = logging.getLogger(__name__)

GOOGLE_PROVIDER = "google_calendar"
GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth"
GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token"
GOOGLE_REVOKE_URL = "https://oauth2.googleapis.com/revoke"
GOOGLE_PRIMARY_CALENDAR_URL = "https://www.googleapis.com/calendar/v3/users/me/calendarList/primary"
GOOGLE_USERINFO_URL = "https://www.googleapis.com/oauth2/v3/userinfo"

GOOGLE_CALENDAR_SCOPES: tuple[str, ...] = (
    "https://www.googleapis.com/auth/calendar.events",
    "https://www.googleapis.com/auth/calendar.calendarlist.readonly",
    "openid",
    "email",
)

STATE_TTL_SECONDS = 600


class GoogleOAuthConfigError(RuntimeError):
    """Raised when required Google OAuth environment variables are missing."""


class GoogleOAuthStateError(ValueError):
    """Raised when OAuth state is missing, expired, invalid, or already consumed."""


class GoogleOAuthTokenRevokedError(RuntimeError):
    """Raised when Google reports invalid_grant or 401/revoked credentials."""


class GoogleCalendarApiError(RuntimeError):
    """Raised when Google OAuth or Calendar API returns an error."""


@dataclass(frozen=True)
class OAuthTokenResponse:
    access_token: str
    refresh_token: str | None
    expires_in: int
    scope: str | None


@dataclass(frozen=True)
class GooglePrimaryCalendarInfo:
    calendar_id: str
    summary: str
    time_zone: str | None
    account_email: str | None


class GoogleOAuthHttpClient(Protocol):
    def exchange_code(
        self,
        *,
        code: str,
        client_id: str,
        client_secret: str,
        redirect_uri: str,
    ) -> OAuthTokenResponse:
        ...

    def refresh_access_token(
        self,
        *,
        refresh_token: str,
        client_id: str,
        client_secret: str,
    ) -> OAuthTokenResponse:
        ...

    def fetch_primary_calendar(self, *, access_token: str) -> GooglePrimaryCalendarInfo:
        ...

    def revoke_token(self, *, token: str) -> None:
        ...


class HttpxGoogleOAuthClient:
    def exchange_code(
        self,
        *,
        code: str,
        client_id: str,
        client_secret: str,
        redirect_uri: str,
    ) -> OAuthTokenResponse:
        try:
            resp = httpx.post(
                GOOGLE_TOKEN_URL,
                data={
                    "code": code,
                    "client_id": client_id,
                    "client_secret": client_secret,
                    "redirect_uri": redirect_uri,
                    "grant_type": "authorization_code",
                },
                timeout=15.0,
            )
        except httpx.HTTPError as exc:
            raise GoogleCalendarApiError(f"Failed to reach Google token endpoint: {type(exc).__name__}") from exc

        data = resp.json() if resp.content else {}
        if resp.status_code != 200 or "access_token" not in data:
            err = data.get("error") or f"HTTP {resp.status_code}"
            raise GoogleCalendarApiError(f"Google authorization code exchange failed ({err}).")

        return OAuthTokenResponse(
            access_token=str(data["access_token"]),
            refresh_token=str(data["refresh_token"]) if data.get("refresh_token") else None,
            expires_in=int(data.get("expires_in", 3600)),
            scope=str(data["scope"]) if data.get("scope") else None,
        )

    def refresh_access_token(
        self,
        *,
        refresh_token: str,
        client_id: str,
        client_secret: str,
    ) -> OAuthTokenResponse:
        try:
            resp = httpx.post(
                GOOGLE_TOKEN_URL,
                data={
                    "refresh_token": refresh_token,
                    "client_id": client_id,
                    "client_secret": client_secret,
                    "grant_type": "refresh_token",
                },
                timeout=15.0,
            )
        except httpx.HTTPError as exc:
            raise GoogleCalendarApiError(f"Failed to reach Google token refresh endpoint: {type(exc).__name__}") from exc

        data = resp.json() if resp.content else {}
        if resp.status_code in (400, 401) and data.get("error") == "invalid_grant":
            raise GoogleOAuthTokenRevokedError("Google authorization expired or was revoked. Please reconnect.")
        if resp.status_code != 200 or "access_token" not in data:
            err = data.get("error") or f"HTTP {resp.status_code}"
            raise GoogleCalendarApiError(f"Google token refresh failed ({err}).")

        return OAuthTokenResponse(
            access_token=str(data["access_token"]),
            refresh_token=str(data["refresh_token"]) if data.get("refresh_token") else None,
            expires_in=int(data.get("expires_in", 3600)),
            scope=str(data["scope"]) if data.get("scope") else None,
        )

    def fetch_primary_calendar(self, *, access_token: str) -> GooglePrimaryCalendarInfo:
        headers = {"Authorization": f"Bearer {access_token}"}
        try:
            cal_resp = httpx.get(GOOGLE_PRIMARY_CALENDAR_URL, headers=headers, timeout=15.0)
        except httpx.HTTPError as exc:
            raise GoogleCalendarApiError(f"Failed to reach Google Calendar API: {type(exc).__name__}") from exc

        if cal_resp.status_code == 401:
            raise GoogleOAuthTokenRevokedError("Google access token is invalid or revoked.")
        if cal_resp.status_code != 200:
            raise GoogleCalendarApiError(f"Google Calendar API verification failed (HTTP {cal_resp.status_code}).")

        cal_data = cal_resp.json()
        account_email: str | None = None
        cal_id = str(cal_data.get("id") or "primary")
        if "@" in cal_id:
            account_email = cal_id

        # Also query userinfo for authoritative Google account email if available
        try:
            info_resp = httpx.get(GOOGLE_USERINFO_URL, headers=headers, timeout=10.0)
            if info_resp.status_code == 200:
                info = info_resp.json()
                if info.get("email"):
                    account_email = str(info["email"])
        except httpx.HTTPError:
            pass

        return GooglePrimaryCalendarInfo(
            calendar_id=cal_id,
            summary=str(cal_data.get("summary") or "Primary Calendar"),
            time_zone=str(cal_data["timeZone"]) if cal_data.get("timeZone") else None,
            account_email=account_email,
        )

    def revoke_token(self, *, token: str) -> None:
        try:
            httpx.post(GOOGLE_REVOKE_URL, params={"token": token}, timeout=10.0)
        except httpx.HTTPError:
            logger.warning("Best-effort Google token revocation failed due to network error.")


class OAuthStateStore:
    """Single-use, short-lived, user-bound OAuth state store (Redis with in-memory fallback)."""

    def __init__(self) -> None:
        self._memory: dict[str, tuple[str, float]] = {}

    def reset(self) -> None:
        self._memory.clear()

    def _redis_client(self) -> redis.Redis | None:
        settings = get_settings()
        if settings.celery_task_always_eager:
            return None
        try:
            client = redis.Redis.from_url(
                settings.redis_url,
                decode_responses=True,
                socket_connect_timeout=1.5,
                socket_timeout=1.5,
            )
            client.ping()
            return client
        except Exception:
            return None

    def issue(self, user_id: uuid.UUID, ttl_seconds: int = STATE_TTL_SECONDS) -> str:
        state = secrets.token_urlsafe(32)
        key = f"lifeos:oauth:gcal:state:{state}"
        r = self._redis_client()
        if r is not None:
            r.setex(key, ttl_seconds, str(user_id))
            return state
        self._memory[state] = (str(user_id), time.monotonic() + ttl_seconds)
        return state

    def consume(self, state: str | None) -> uuid.UUID:
        if not state or not state.strip():
            raise GoogleOAuthStateError("Missing OAuth state parameter.")
        token = state.strip()
        key = f"lifeos:oauth:gcal:state:{token}"
        r = self._redis_client()
        if r is not None:
            raw_user_id = r.getdel(key)
            if not raw_user_id:
                raise GoogleOAuthStateError("OAuth state is invalid, expired, or already used.")
            return uuid.UUID(str(raw_user_id))

        entry = self._memory.pop(token, None)
        if entry is None:
            raise GoogleOAuthStateError("OAuth state is invalid, expired, or already used.")
        raw_user_id, expires_at = entry
        if time.monotonic() > expires_at:
            raise GoogleOAuthStateError("OAuth state has expired. Please start connecting again.")
        return uuid.UUID(raw_user_id)


oauth_state_store = OAuthStateStore()


def is_google_calendar_configured() -> bool:
    settings = get_settings()
    return bool(
        settings.google_client_id.strip()
        and settings.google_client_secret.strip()
        and settings.google_redirect_uri.strip()
        and settings.token_encryption_key.strip()
    )


def _require_google_config() -> tuple[str, str, str]:
    settings = get_settings()
    cid = settings.google_client_id.strip()
    csec = settings.google_client_secret.strip()
    redir = settings.google_redirect_uri.strip()
    if not (cid and csec and redir and settings.token_encryption_key.strip()):
        raise GoogleOAuthConfigError(
            "Google Calendar OAuth is not fully configured on the server "
            "(requires GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REDIRECT_URI, and TOKEN_ENCRYPTION_KEY)."
        )
    return cid, csec, redir


def _get_or_create_integration(db: Session, user_id: uuid.UUID) -> Integration:
    rec = db.scalar(
        select(Integration).where(
            Integration.user_id == user_id,
            Integration.provider == GOOGLE_PROVIDER,
        )
    )
    if rec is None:
        rec = Integration(
            user_id=user_id,
            provider=GOOGLE_PROVIDER,
            status="ready_to_connect" if is_google_calendar_configured() else "not_configured",
        )
        db.add(rec)
        db.flush()
    return rec


def build_google_connect_url(user: User, *, state_store: OAuthStateStore = oauth_state_store) -> str:
    client_id, _secret, redirect_uri = _require_google_config()
    state = state_store.issue(user.id)
    params = {
        "client_id": client_id,
        "redirect_uri": redirect_uri,
        "response_type": "code",
        "scope": " ".join(GOOGLE_CALENDAR_SCOPES),
        "access_type": "offline",
        "prompt": "consent",
        "include_granted_scopes": "true",
        "state": state,
    }
    return f"{GOOGLE_AUTH_URL}?{urlencode(params)}"


def _ensure_valid_access_token(
    db: Session,
    integration: Integration,
    *,
    http_client: GoogleOAuthHttpClient,
) -> str:
    client_id, client_secret, _ = _require_google_config()
    now = datetime.now(timezone.utc)

    access_token: str | None = None
    if integration.encrypted_access_token:
        try:
            access_token = decrypt_token(integration.encrypted_access_token)
        except TokenCryptoError as exc:
            integration.status = "error"
            integration.last_error = "Stored OAuth credentials could not be decrypted. Please reconnect."
            db.commit()
            raise GoogleCalendarApiError(integration.last_error) from exc

    expires_at = integration.token_expires_at
    if expires_at is not None and expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)

    needs_refresh = (
        not access_token
        or expires_at is None
        or expires_at <= now + timedelta(seconds=60)
    )

    if not needs_refresh and access_token:
        return access_token

    if not integration.encrypted_refresh_token:
        integration.status = "expired"
        integration.encrypted_access_token = None
        integration.last_error = "Google authorization expired and no refresh token is available. Please reconnect."
        db.commit()
        raise GoogleOAuthTokenRevokedError(integration.last_error)

    try:
        refresh_token = decrypt_token(integration.encrypted_refresh_token)
    except TokenCryptoError as exc:
        integration.status = "error"
        integration.last_error = "Stored refresh token could not be decrypted. Please reconnect."
        db.commit()
        raise GoogleCalendarApiError(integration.last_error) from exc

    try:
        refreshed = http_client.refresh_access_token(
            refresh_token=refresh_token,
            client_id=client_id,
            client_secret=client_secret,
        )
    except GoogleOAuthTokenRevokedError as exc:
        integration.status = "expired"
        integration.encrypted_access_token = None
        integration.last_error = str(exc)
        record_audit_event(
            db,
            user_id=integration.user_id,
            entity_type="integration",
            entity_id=integration.id,
            action="google_calendar_token_revoked",
            details={"reason": "invalid_grant"},
        )
        db.commit()
        raise

    integration.encrypted_access_token = encrypt_token(refreshed.access_token)
    # Never overwrite an existing valid refresh token with an empty value
    if refreshed.refresh_token and refreshed.refresh_token.strip():
        integration.encrypted_refresh_token = encrypt_token(refreshed.refresh_token.strip())
    integration.token_expires_at = now + timedelta(seconds=max(60, refreshed.expires_in))
    if refreshed.scope:
        integration.granted_scopes = refreshed.scope
    db.commit()
    return refreshed.access_token


def verify_google_calendar_connection(
    db: Session,
    user: User,
    *,
    http_client: GoogleOAuthHttpClient,
) -> Integration:
    integration = db.scalar(
        select(Integration).where(
            Integration.user_id == user.id,
            Integration.provider == GOOGLE_PROVIDER,
        )
    )
    if integration is None or (not integration.encrypted_access_token and not integration.encrypted_refresh_token):
        raise GoogleCalendarApiError("Google Calendar is not connected yet.")

    now = datetime.now(timezone.utc)
    try:
        access_token = _ensure_valid_access_token(db, integration, http_client=http_client)
        cal_info = http_client.fetch_primary_calendar(access_token=access_token)
    except GoogleOAuthTokenRevokedError as exc:
        integration.status = "expired"
        integration.encrypted_access_token = None
        integration.last_error = str(exc)
        integration.last_checked_at = now
        db.commit()
        db.refresh(integration)
        return integration
    except GoogleCalendarApiError as exc:
        integration.status = "error"
        integration.last_error = str(exc)
        integration.last_checked_at = now
        db.commit()
        db.refresh(integration)
        return integration

    integration.status = "connected"
    integration.connected_email = cal_info.account_email or integration.connected_email
    integration.last_checked_at = now
    integration.last_error = None
    integration.config_json = {
        "primary_calendar_id": cal_info.calendar_id,
        "primary_calendar_summary": cal_info.summary,
        "primary_calendar_timezone": cal_info.time_zone,
    }
    record_audit_event(
        db,
        user_id=user.id,
        entity_type="integration",
        entity_id=integration.id,
        action="google_calendar_verified",
        details={"calendar_summary": cal_info.summary},
    )
    db.commit()
    db.refresh(integration)
    return integration


def handle_google_oauth_callback(
    db: Session,
    *,
    code: str | None,
    state: str | None,
    error: str | None,
    http_client: GoogleOAuthHttpClient,
    state_store: OAuthStateStore = oauth_state_store,
) -> Integration:
    # Always validate & consume single-use state first to resolve the initiating user securely
    user_id = state_store.consume(state)
    user = db.get(User, user_id)
    if user is None:
        raise GoogleOAuthStateError("Initiating user no longer exists.")

    integration = _get_or_create_integration(db, user.id)
    now = datetime.now(timezone.utc)

    if error:
        if error == "access_denied":
            integration.status = "permission_denied"
            integration.last_error = "Google Calendar permission was denied during authorization."
        else:
            integration.status = "error"
            integration.last_error = f"Google OAuth returned error: {error}"
        integration.last_checked_at = now
        record_audit_event(
            db,
            user_id=user.id,
            entity_type="integration",
            entity_id=integration.id,
            action="google_calendar_oauth_denied" if error == "access_denied" else "google_calendar_oauth_error",
            details={"error": error},
        )
        db.commit()
        db.refresh(integration)
        return integration

    if not code or not code.strip():
        integration.status = "error"
        integration.last_error = "Missing authorization code in Google OAuth callback."
        integration.last_checked_at = now
        db.commit()
        db.refresh(integration)
        return integration

    client_id, client_secret, redirect_uri = _require_google_config()
    try:
        tokens = http_client.exchange_code(
            code=code.strip(),
            client_id=client_id,
            client_secret=client_secret,
            redirect_uri=redirect_uri,
        )
    except GoogleCalendarApiError as exc:
        integration.status = "error"
        integration.last_error = str(exc)
        integration.last_checked_at = now
        db.commit()
        db.refresh(integration)
        return integration

    integration.encrypted_access_token = encrypt_token(tokens.access_token)
    # Critical: NEVER overwrite an existing valid refresh token with an empty value
    if tokens.refresh_token and tokens.refresh_token.strip():
        integration.encrypted_refresh_token = encrypt_token(tokens.refresh_token.strip())
    integration.token_expires_at = now + timedelta(seconds=max(60, tokens.expires_in))
    integration.granted_scopes = tokens.scope or " ".join(GOOGLE_CALENDAR_SCOPES)
    integration.last_error = None
    db.commit()

    # Never mark "connected" until an actual authenticated Google Calendar API request succeeds
    return verify_google_calendar_connection(db, user, http_client=http_client)


def disconnect_google_calendar(
    db: Session,
    user: User,
    *,
    http_client: GoogleOAuthHttpClient,
) -> Integration:
    integration = _get_or_create_integration(db, user.id)

    token_to_revoke: str | None = None
    if integration.encrypted_refresh_token:
        try:
            token_to_revoke = decrypt_token(integration.encrypted_refresh_token)
        except TokenCryptoError:
            pass
    elif integration.encrypted_access_token:
        try:
            token_to_revoke = decrypt_token(integration.encrypted_access_token)
        except TokenCryptoError:
            pass

    if token_to_revoke:
        http_client.revoke_token(token=token_to_revoke)

    integration.status = "ready_to_connect" if is_google_calendar_configured() else "not_configured"
    integration.connected_email = None
    integration.encrypted_access_token = None
    integration.encrypted_refresh_token = None
    integration.token_expires_at = None
    integration.granted_scopes = None
    integration.config_json = None
    integration.last_error = None
    integration.last_checked_at = datetime.now(timezone.utc)

    record_audit_event(
        db,
        user_id=user.id,
        entity_type="integration",
        entity_id=integration.id,
        action="google_calendar_disconnected",
        details={},
    )
    db.commit()
    db.refresh(integration)
    return integration


def get_google_calendar_status_dict(db: Session, user: User) -> dict[str, Any]:
    configured = is_google_calendar_configured()
    integration = db.scalar(
        select(Integration).where(
            Integration.user_id == user.id,
            Integration.provider == GOOGLE_PROVIDER,
        )
    )

    if not configured:
        return {
            "provider": GOOGLE_PROVIDER,
            "configured": False,
            "status": "not_configured",
            "connected_email": None,
            "primary_calendar_summary": None,
            "scopes": [],
            "last_checked_at": None,
            "last_error": "Google OAuth environment variables are not configured on the server.",
        }

    if integration is None:
        return {
            "provider": GOOGLE_PROVIDER,
            "configured": True,
            "status": "ready_to_connect",
            "connected_email": None,
            "primary_calendar_summary": None,
            "scopes": [],
            "last_checked_at": None,
            "last_error": None,
        }

    status_value = integration.status
    if status_value == "not_configured":
        status_value = "ready_to_connect"

    meta = integration.config_json or {}
    scopes = [s for s in (integration.granted_scopes or "").split() if s]

    return {
        "provider": GOOGLE_PROVIDER,
        "configured": True,
        "status": status_value,
        "connected_email": integration.connected_email,
        "primary_calendar_summary": meta.get("primary_calendar_summary"),
        "scopes": scopes,
        "last_checked_at": integration.last_checked_at,
        "last_error": integration.last_error,
    }
