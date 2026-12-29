from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

import pytest
from cryptography.fernet import Fernet
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.config import get_settings
from app.models import Integration
from app.routers.calendar import get_google_events_client
from app.routers.google_calendar import get_google_http_client
from app.services.google_calendar_oauth import GOOGLE_PROVIDER, OAuthTokenResponse
from app.services.google_calendar_sync import (
    GoogleCalendarListItem,
    GoogleEventsPage,
    GoogleSyncTokenExpiredError,
)
from app.services.token_crypto import encrypt_token
from tests.conftest import register_and_headers


class FakeOAuthClient:
    def exchange_code(self, **kwargs: Any) -> OAuthTokenResponse:
        raise NotImplementedError

    def refresh_access_token(self, **kwargs: Any) -> OAuthTokenResponse:
        return OAuthTokenResponse(
            access_token="refreshed-access",
            refresh_token=None,
            expires_in=3600,
            scope="https://www.googleapis.com/auth/calendar.events",
        )

    def fetch_primary_calendar(self, **kwargs: Any):
        raise NotImplementedError

    def revoke_token(self, **kwargs: Any) -> None:
        return None


class FakeGoogleEventsClient:
    def __init__(self) -> None:
        self.created_bodies: list[dict[str, Any]] = []
        self.updated_bodies: list[dict[str, Any]] = []
        self.deleted_ids: list[str] = []
        self.expire_next_sync_token = False
        self.pages: list[GoogleEventsPage] = []
        self.list_calls = 0

    def list_calendars(self, *, access_token: str) -> list[GoogleCalendarListItem]:
        return [
            GoogleCalendarListItem(
                id="primary",
                summary="Main Calendar",
                primary=True,
                time_zone="Asia/Kolkata",
                access_role="owner",
                background_color="#4f46e5",
            )
        ]

    def list_events(
        self,
        *,
        access_token: str,
        calendar_id: str,
        time_min: datetime | None = None,
        time_max: datetime | None = None,
        page_token: str | None = None,
        sync_token: str | None = None,
    ) -> GoogleEventsPage:
        self.list_calls += 1
        if sync_token and self.expire_next_sync_token:
            self.expire_next_sync_token = False
            raise GoogleSyncTokenExpiredError("Expired sync token")
        if page_token == "page2":
            return self.pages[1]
        return self.pages[0]

    def create_event(self, *, access_token: str, calendar_id: str, body: dict[str, Any]) -> dict[str, Any]:
        self.created_bodies.append(body)
        return {
            "id": f"gev-{len(self.created_bodies)}",
            "etag": '"etag-1"',
            "htmlLink": "https://calendar.google.com/event?eid=1",
        }

    def update_event(self, *, access_token: str, calendar_id: str, event_id: str, body: dict[str, Any]) -> dict[str, Any]:
        self.updated_bodies.append(body)
        return {"id": event_id, "etag": '"etag-2"', "htmlLink": "https://calendar.google.com/event?eid=1"}

    def delete_event(self, *, access_token: str, calendar_id: str, event_id: str) -> None:
        self.deleted_ids.append(event_id)


@pytest.fixture()
def cal_env(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("GOOGLE_CLIENT_ID", "test-cid.apps.googleusercontent.com")
    monkeypatch.setenv("GOOGLE_CLIENT_SECRET", "GOCSPX-testsecret12345678901234567")
    monkeypatch.setenv("GOOGLE_REDIRECT_URI", "http://localhost:8000/api/v1/integrations/google-calendar/callback")
    monkeypatch.setenv("TOKEN_ENCRYPTION_KEY", Fernet.generate_key().decode("utf-8"))
    monkeypatch.setenv("CELERY_TASK_ALWAYS_EAGER", "true")
    get_settings.cache_clear()
    yield
    get_settings.cache_clear()


def _seed_connected_gcal(db_session: Session, user_id: str) -> None:
    db_session.add(
        Integration(
            user_id=uuid.UUID(user_id),
            provider=GOOGLE_PROVIDER,
            status="connected",
            connected_email="cal@gmail.com",
            encrypted_access_token=encrypt_token("valid-access"),
            encrypted_refresh_token=encrypt_token("valid-refresh"),
            token_expires_at=datetime.now(timezone.utc) + timedelta(hours=1),
            config_json={"primary_calendar_summary": "Main Calendar"},
        )
    )
    db_session.commit()


def test_sync_pagination_dedupe_expired_sync_token_and_task_deadlines(
    client: TestClient,
    db_session: Session,
    cal_env: None,
) -> None:
    headers_a, user_a = register_and_headers(client, email="cala@example.com")
    headers_b, _ = register_and_headers(client, email="calb@example.com")
    _seed_connected_gcal(db_session, user_a["id"])

    fake_events = FakeGoogleEventsClient()
    fake_events.pages = [
        GoogleEventsPage(
            items=[
                {
                    "id": "g1",
                    "summary": "Team Standup",
                    "start": {"dateTime": "2026-12-30T10:00:00+05:30", "timeZone": "Asia/Kolkata"},
                    "end": {"dateTime": "2026-12-30T10:30:00+05:30", "timeZone": "Asia/Kolkata"},
                    "status": "confirmed",
                }
            ],
            next_page_token="page2",
            next_sync_token=None,
        ),
        GoogleEventsPage(
            items=[
                {
                    "id": "g2",
                    "summary": "Company Holiday",
                    "start": {"date": "2026-12-31"},
                    "end": {"date": "2027-01-01"},
                    "status": "confirmed",
                }
            ],
            next_page_token=None,
            next_sync_token="sync-tok-1",
        ),
    ]
    client.app.dependency_overrides[get_google_events_client] = lambda: fake_events
    client.app.dependency_overrides[get_google_http_client] = lambda: FakeOAuthClient()

    # Add a dated task and an undated task
    client.post(
        "/api/v1/tasks",
        headers=headers_a,
        json={"title": "Submit assignment", "due_at": "2026-12-30T17:00:00+05:30", "priority": "high"},
    )
    client.post("/api/v1/tasks", headers=headers_a, json={"title": "Undated backlog task"})

    # Full sync with 2 pages
    sync1 = client.post("/api/v1/calendar/sync", headers=headers_a, json={"calendar_id": "primary"})
    assert sync1.status_code == 200, sync1.text
    assert sync1.json()["sync_mode"] == "full"
    assert sync1.json()["events_fetched"] == 2
    assert sync1.json()["events_upserted"] == 2

    # Unified calendar returns 2 events + ONLY 1 dated task (undated excluded!)
    unified = client.get("/api/v1/calendar/events", headers=headers_a).json()
    assert len(unified["events"]) == 2
    assert len(unified["task_deadlines"]) == 1
    assert unified["task_deadlines"][0]["title"] == "Submit assignment"

    # Cross-user isolation: User B sees zero events & zero tasks
    unified_b = client.get("/api/v1/calendar/events", headers=headers_b).json()
    assert unified_b["events"] == []
    assert unified_b["task_deadlines"] == []

    # Incremental sync with expired syncToken falls back cleanly to full sync & does NOT duplicate
    fake_events.expire_next_sync_token = True
    sync2 = client.post("/api/v1/calendar/sync", headers=headers_a, json={"calendar_id": "primary"})
    assert sync2.status_code == 200
    assert sync2.json()["sync_mode"] == "full"
    assert len(client.get("/api/v1/calendar/events", headers=headers_a).json()["events"]) == 2


def test_event_crud_idempotency_and_user_isolation(
    client: TestClient,
    db_session: Session,
    cal_env: None,
) -> None:
    headers_a, user_a = register_and_headers(client, email="cruda@example.com")
    headers_b, _ = register_and_headers(client, email="crudb@example.com")
    _seed_connected_gcal(db_session, user_a["id"])

    fake_events = FakeGoogleEventsClient()
    client.app.dependency_overrides[get_google_events_client] = lambda: fake_events
    client.app.dependency_overrides[get_google_http_client] = lambda: FakeOAuthClient()

    payload = {
        "title": "Project Review",
        "start_at": "2026-12-30T15:00:00+05:30",
        "end_at": "2026-12-30T16:00:00+05:30",
        "location": "Room 302",
        "sync_to_google": True,
        "idempotency_key": "idem-review-1",
    }
    res1 = client.post("/api/v1/calendar/events", headers=headers_a, json=payload)
    assert res1.status_code == 201, res1.text
    event_id = res1.json()["event"]["id"]
    assert res1.json()["event"]["google_event_id"] == "gev-1"
    assert res1.json()["already_existed"] is False

    # Idempotent retry does NOT create a second Google event
    res2 = client.post("/api/v1/calendar/events", headers=headers_a, json=payload)
    assert res2.status_code == 201
    assert res2.json()["already_existed"] is True
    assert res2.json()["event"]["id"] == event_id
    assert len(fake_events.created_bodies) == 1

    # User B cannot access, update, or delete User A's event
    assert client.get(f"/api/v1/calendar/events/{event_id}", headers=headers_b).status_code == 404
    assert client.patch(f"/api/v1/calendar/events/{event_id}", headers=headers_b, json={"title": "Hack"}).status_code == 404
    assert client.delete(f"/api/v1/calendar/events/{event_id}", headers=headers_b).status_code == 404

    # Update event propagates to Google Calendar
    upd = client.patch(
        f"/api/v1/calendar/events/{event_id}",
        headers=headers_a,
        json={"title": "Project Review (Moved)", "start_at": "2026-12-30T16:00:00+05:30", "end_at": "2026-12-30T17:00:00+05:30"},
    )
    assert upd.status_code == 200
    assert upd.json()["title"] == "Project Review (Moved)"
    assert len(fake_events.updated_bodies) == 1

    # Delete event removes from Google Calendar and DB
    dele = client.delete(f"/api/v1/calendar/events/{event_id}", headers=headers_a)
    assert dele.status_code == 204
    assert fake_events.deleted_ids == ["gev-1"]
    assert client.get(f"/api/v1/calendar/events/{event_id}", headers=headers_a).status_code == 404
