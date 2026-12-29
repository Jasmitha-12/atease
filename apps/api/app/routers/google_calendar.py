from __future__ import annotations

from urllib.parse import urlencode

from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import RedirectResponse
from sqlalchemy.orm import Session

from app.config import get_settings
from app.database import get_db
from app.models import User
from app.schemas import GoogleCalendarConnectResponse, GoogleCalendarStatusResponse
from app.security import get_current_user
from app.services.google_calendar_oauth import (
    GoogleCalendarApiError,
    GoogleOAuthConfigError,
    GoogleOAuthHttpClient,
    GoogleOAuthStateError,
    HttpxGoogleOAuthClient,
    OAuthStateStore,
    build_google_connect_url,
    disconnect_google_calendar,
    get_google_calendar_status_dict,
    handle_google_oauth_callback,
    oauth_state_store,
    verify_google_calendar_connection,
)

router = APIRouter(prefix="/api/v1/integrations/google-calendar", tags=["google-calendar"])


def get_google_http_client() -> GoogleOAuthHttpClient:
    return HttpxGoogleOAuthClient()


def get_oauth_state_store() -> OAuthStateStore:
    return oauth_state_store


@router.get("/connect", response_model=GoogleCalendarConnectResponse)
def connect_google_calendar(
    current_user: User = Depends(get_current_user),
    state_store: OAuthStateStore = Depends(get_oauth_state_store),
) -> GoogleCalendarConnectResponse:
    try:
        auth_url = build_google_connect_url(current_user, state_store=state_store)
    except GoogleOAuthConfigError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
    return GoogleCalendarConnectResponse(auth_url=auth_url)


@router.get("/callback")
def google_calendar_callback(
    code: str | None = Query(default=None),
    state: str | None = Query(default=None),
    error: str | None = Query(default=None),
    db: Session = Depends(get_db),
    http_client: GoogleOAuthHttpClient = Depends(get_google_http_client),
    state_store: OAuthStateStore = Depends(get_oauth_state_store),
) -> RedirectResponse:
    settings = get_settings()
    base_redirect = f"{settings.frontend_url.rstrip('/')}/integrations"

    try:
        integration = handle_google_oauth_callback(
            db,
            code=code,
            state=state,
            error=error,
            http_client=http_client,
            state_store=state_store,
        )
    except GoogleOAuthStateError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    except GoogleOAuthConfigError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc

    query = urlencode({"gcal": integration.status})
    return RedirectResponse(url=f"{base_redirect}?{query}", status_code=status.HTTP_302_FOUND)


@router.get("/status", response_model=GoogleCalendarStatusResponse)
def google_calendar_status(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> GoogleCalendarStatusResponse:
    return GoogleCalendarStatusResponse(**get_google_calendar_status_dict(db, current_user))


@router.post("/test", response_model=GoogleCalendarStatusResponse)
def test_google_calendar(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    http_client: GoogleOAuthHttpClient = Depends(get_google_http_client),
) -> GoogleCalendarStatusResponse:
    try:
        verify_google_calendar_connection(db, current_user, http_client=http_client)
    except GoogleOAuthConfigError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
    except GoogleCalendarApiError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    return GoogleCalendarStatusResponse(**get_google_calendar_status_dict(db, current_user))


@router.post("/disconnect", response_model=GoogleCalendarStatusResponse)
def disconnect(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    http_client: GoogleOAuthHttpClient = Depends(get_google_http_client),
) -> GoogleCalendarStatusResponse:
    disconnect_google_calendar(db, current_user, http_client=http_client)
    return GoogleCalendarStatusResponse(**get_google_calendar_status_dict(db, current_user))
