from __future__ import annotations

import json
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

import pytest
from cryptography.fernet import Fernet
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.config import get_settings
from app.models import Integration, Task
from app.routers.voice import get_voice_orchestrator_client
from app.services.google_calendar_oauth import GOOGLE_PROVIDER, GoogleCalendarApiError, OAuthTokenResponse
from app.services.google_calendar_sync import link_and_sync_task_to_google_calendar
from app.services.token_crypto import encrypt_token
from tests.conftest import register_and_headers


class StaticVoiceClient:
    def __init__(self, payload: dict[str, Any]) -> None:
        self.payload = payload

    def generate_voice_turn_json(self, *, system_instruction: str, user_prompt: str, model_name: str) -> str:
        return json.dumps(self.payload)


class StubEventsClient:
    def __init__(self, fail: bool = False) -> None:
        self.fail = fail
        self.created_bodies: list[dict[str, Any]] = []

    def list_calendars(self, *, access_token: str):
        return []

    def list_events(self, **kwargs):
        raise NotImplementedError

    def create_event(self, *, access_token: str, calendar_id: str, body: dict[str, Any]) -> dict[str, Any]:
        if self.fail:
            raise GoogleCalendarApiError("Simulated Google outage")
        self.created_bodies.append(body)
        return {"id": "gev-linked-1", "etag": '"e1"', "htmlLink": "https://calendar.google.com/event?eid=linked1"}

    def update_event(self, **kwargs):
        raise NotImplementedError

    def delete_event(self, **kwargs):
        raise NotImplementedError


class StubOAuthClient:
    def exchange_code(self, **kwargs):
        raise NotImplementedError

    def refresh_access_token(self, **kwargs):
        return OAuthTokenResponse(access_token="tok", refresh_token=None, expires_in=3600, scope=None)

    def fetch_primary_calendar(self, **kwargs):
        raise NotImplementedError

    def revoke_token(self, **kwargs):
        return None


@pytest.fixture()
def gcal_crypto_env(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("GOOGLE_CLIENT_ID", "test-cid.apps.googleusercontent.com")
    monkeypatch.setenv("GOOGLE_CLIENT_SECRET", "GOCSPX-testsecret12345678901234567")
    monkeypatch.setenv("GOOGLE_REDIRECT_URI", "http://localhost:8000/api/v1/integrations/google-calendar/callback")
    monkeypatch.setenv("TOKEN_ENCRYPTION_KEY", Fernet.generate_key().decode("utf-8"))
    monkeypatch.setenv("CELERY_TASK_ALWAYS_EAGER", "true")
    get_settings.cache_clear()
    yield
    get_settings.cache_clear()


def test_voice_custom_multiple_reminders_and_disable_reminders(client: TestClient) -> None:
    headers, _ = register_and_headers(client, email="p2c1_rem@example.com")

    # Multiple reminders: 1 day before (1440) and 1 hour before (60)
    client.app.dependency_overrides[get_voice_orchestrator_client] = lambda: StaticVoiceClient(
        {
            "assistant_reply": "Added your report deadline with reminders 1 day and 1 hour before.",
            "needs_clarification": False,
            "clarification_questions": [],
            "proposals": [
                {
                    "item_type": "deadline",
                    "title": "Submit project report",
                    "owner_type": "user",
                    "original_date_phrase": "tomorrow at 5 PM",
                    "priority": "high",
                    "confidence": 0.96,
                    "evidence_quote": "Submit project report tomorrow at 5 PM, remind me one day before and one hour before.",
                    "is_hypothetical": False,
                    "reminder_offsets_minutes": [1440, 60],
                    "reminders_enabled": True,
                    "category": "study",
                }
            ],
            "task_updates": [],
        }
    )
    r1 = client.post(
        "/api/v1/voice/turn",
        headers=headers,
        json={
            "transcript": "Submit project report tomorrow at 5 PM, remind me one day before and one hour before.",
            "recorded_at": "2026-12-29T10:00:00+05:30",
            "auto_approve": True,
        },
    )
    assert r1.status_code == 200, r1.text
    task_id = r1.json()["created_tasks"][0]["id"]
    rems = client.get(f"/api/v1/tasks/{task_id}/reminders", headers=headers).json()
    assert sorted(r["offset_minutes"] for r in rems) == [60, 1440]

    # Disabled reminders ("don't remind me")
    client.app.dependency_overrides[get_voice_orchestrator_client] = lambda: StaticVoiceClient(
        {
            "assistant_reply": "Added Read chapter 4 with no reminders.",
            "needs_clarification": False,
            "clarification_questions": [],
            "proposals": [
                {
                    "item_type": "task",
                    "title": "Read chapter 4",
                    "owner_type": "user",
                    "original_date_phrase": "tomorrow at 6 PM",
                    "priority": "low",
                    "confidence": 0.95,
                    "evidence_quote": "Read chapter 4 tomorrow at 6 PM, don't remind me for this task.",
                    "is_hypothetical": False,
                    "reminders_enabled": False,
                    "reminder_offsets_minutes": [],
                }
            ],
            "task_updates": [],
        }
    )
    r2 = client.post(
        "/api/v1/voice/turn",
        headers=headers,
        json={
            "transcript": "Read chapter 4 tomorrow at 6 PM, don't remind me for this task.",
            "recorded_at": "2026-12-29T10:00:00+05:30",
            "auto_approve": True,
        },
    )
    assert r2.status_code == 200
    t2 = r2.json()["created_tasks"][0]
    assert t2["reminders_enabled"] is False
    assert client.get(f"/api/v1/tasks/{t2['id']}/reminders", headers=headers).json() == []


def test_voice_creates_recurring_task_rule(client: TestClient) -> None:
    headers, _ = register_and_headers(client, email="p2c1_rec@example.com")
    client.app.dependency_overrides[get_voice_orchestrator_client] = lambda: StaticVoiceClient(
        {
            "assistant_reply": "Scheduled Gym every Monday, Wednesday, and Friday at 7 AM.",
            "needs_clarification": False,
            "clarification_questions": [],
            "proposals": [
                {
                    "item_type": "task",
                    "title": "Gym workout",
                    "owner_type": "user",
                    "priority": "medium",
                    "confidence": 0.97,
                    "evidence_quote": "Gym every Monday, Wednesday, and Friday at 7 AM.",
                    "is_hypothetical": False,
                    "category": "personal",
                    "recurrence_rrule": "FREQ=WEEKLY;BYDAY=MO,WE,FR",
                    "recurrence_time_of_day": "07:00",
                }
            ],
            "task_updates": [],
        }
    )
    resp = client.post(
        "/api/v1/voice/turn",
        headers=headers,
        json={
            "transcript": "Gym every Monday, Wednesday, and Friday at 7 AM.",
            "recorded_at": "2026-12-29T06:00:00+05:30",
            "auto_approve": True,
        },
    )
    assert resp.status_code == 200, resp.text
    rules = client.get("/api/v1/recurrence", headers=headers).json()
    assert len(rules) == 1
    assert rules[0]["rrule"] == "FREQ=WEEKLY;BYDAY=MO,WE,FR"
    assert len(client.get("/api/v1/tasks", headers=headers).json()) >= 1


def test_task_google_calendar_linking_and_failure_safety(
    client: TestClient,
    db_session: Session,
    gcal_crypto_env: None,
) -> None:
    headers, user = register_and_headers(client, email="p2c1_link@example.com")
    uid = uuid.UUID(user["id"])

    # Seed connected Google Calendar integration
    db_session.add(
        Integration(
            user_id=uid,
            provider=GOOGLE_PROVIDER,
            status="connected",
            connected_email="link@gmail.com",
            encrypted_access_token=encrypt_token("valid-tok"),
            encrypted_refresh_token=encrypt_token("valid-ref"),
            token_expires_at=datetime.now(timezone.utc) + timedelta(hours=1),
        )
    )
    db_session.commit()

    # Create LifeOS task first
    t_resp = client.post(
        "/api/v1/tasks",
        headers=headers,
        json={"title": "Design review prep", "due_at": "2026-12-30T15:00:00+05:30", "priority": "high"},
    )
    task = db_session.get(Task, uuid.UUID(t_resp.json()["id"]))
    from app.models import User as UserModel
    user_obj = db_session.get(UserModel, uid)

    # 1. Google Calendar failure MUST NOT lose the LifeOS task; marks sync_failed
    failing_client = StubEventsClient(fail=True)
    ok_fail = link_and_sync_task_to_google_calendar(
        db_session,
        user_obj,
        task,
        reminder_minutes=[10, 60],
        events_client=failing_client,
        oauth_client=StubOAuthClient(),
    )
    assert ok_fail is False
    assert task.sync_status == "sync_failed"
    assert db_session.get(Task, task.id) is not None

    # 2. Retry succeeds -> links google_event_id and passes reminder overrides
    ok_client = StubEventsClient(fail=False)
    ok_pass = link_and_sync_task_to_google_calendar(
        db_session,
        user_obj,
        task,
        reminder_minutes=[10, 60],
        events_client=ok_client,
        oauth_client=StubOAuthClient(),
    )
    assert ok_pass is True
    assert task.sync_status == "synced"
    assert task.google_event_id == "gev-linked-1"
    assert ok_client.created_bodies[0]["reminders"] == {
        "useDefault": False,
        "overrides": [{"method": "popup", "minutes": 10}, {"method": "popup", "minutes": 60}],
    }
