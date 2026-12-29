from __future__ import annotations

from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.models import TaskReminder
from app.services.notifications import process_due_reminders
from tests.conftest import register_and_headers


def test_push_subscriptions_crud_dedupe_isolation_and_vapid_safety(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("VAPID_PUBLIC_KEY", "BG_PUBLIC_KEY_SAMPLE")
    monkeypatch.setenv("VAPID_PRIVATE_KEY", "TOP_SECRET_PRIVATE_KEY_NEVER_EXPOSE")
    get_settings.cache_clear()
    try:
        headers_a, _ = register_and_headers(client, email="push_a@example.com")
        headers_b, _ = register_and_headers(client, email="push_b@example.com")

        # VAPID endpoint returns public key ONLY, never private key
        vapid = client.get("/api/v1/notifications/push/vapid-public-key", headers=headers_a)
        assert vapid.status_code == 200
        assert vapid.json() == {"configured": True, "public_key": "BG_PUBLIC_KEY_SAMPLE"}
        assert "TOP_SECRET_PRIVATE_KEY" not in vapid.text

        sub_payload = {
            "endpoint": "https://fcm.googleapis.com/fcm/send/device-123",
            "p256dh": "p256dh-sample-key-value",
            "auth": "auth-sample-key",
            "user_agent": "Chrome/130",
        }
        s1 = client.post("/api/v1/notifications/push/subscriptions", headers=headers_a, json=sub_payload)
        assert s1.status_code == 201
        sub_id = s1.json()["id"]

        # Duplicate endpoint upserts cleanly (still 1 record)
        s2 = client.post(
            "/api/v1/notifications/push/subscriptions",
            headers=headers_a,
            json={**sub_payload, "user_agent": "Chrome/131"},
        )
        assert s2.status_code == 201
        assert s2.json()["id"] == sub_id
        assert len(client.get("/api/v1/notifications/push/subscriptions", headers=headers_a).json()) == 1

        # Cross-user isolation: User B cannot view or delete User A's subscription
        assert client.get("/api/v1/notifications/push/subscriptions", headers=headers_b).json() == []
        assert client.delete(f"/api/v1/notifications/push/subscriptions/{sub_id}", headers=headers_b).status_code == 404

        # User A deletes subscription cleanly
        assert client.delete(f"/api/v1/notifications/push/subscriptions/{sub_id}", headers=headers_a).status_code == 204
        assert client.get("/api/v1/notifications/push/subscriptions", headers=headers_a).json() == []
    finally:
        get_settings.cache_clear()


def test_unread_count_and_last_attempted_at_tracking(
    client: TestClient,
    db_session: Session,
) -> None:
    headers, _ = register_and_headers(client, email="unread@example.com")
    client.patch("/api/v1/notifications/preferences", headers=headers, json={"quiet_hours_enabled": False})

    due = datetime(2026, 12, 30, 12, 0, tzinfo=timezone.utc)
    t = client.post(
        "/api/v1/tasks",
        headers=headers,
        json={"title": "Prepare slides", "due_at": due.isoformat(), "priority": "medium"},
    ).json()

    assert client.get("/api/v1/notifications/unread-count", headers=headers).json() == {"unread": 0}

    # Process due reminder -> records last_attempted_at and creates unread notification
    res = process_due_reminders(db_session, now_utc=due - timedelta(minutes=50))
    assert res["delivered"] == 1
    assert res["failed"] == 0

    rem = db_session.scalar(select(TaskReminder))
    assert rem is not None
    assert rem.last_attempted_at is not None
    assert rem.status == "delivered"

    assert client.get("/api/v1/notifications/unread-count", headers=headers).json() == {"unread": 1}


def test_stale_processing_recovery_and_retry_backoff(
    client: TestClient,
    db_session: Session,
) -> None:
    headers, _ = register_and_headers(client, email="recovery@example.com")
    client.patch("/api/v1/notifications/preferences", headers=headers, json={"quiet_hours_enabled": False})

    due = datetime(2026, 12, 30, 15, 0, tzinfo=timezone.utc)
    client.post(
        "/api/v1/tasks",
        headers=headers,
        json={"title": "Submit report", "due_at": due.isoformat(), "priority": "high"},
    )
    rem = db_session.scalar(select(TaskReminder))
    assert rem is not None

    # Simulate a worker crash leaving the reminder stuck in 'processing' 10 minutes ago
    now = due - timedelta(minutes=50)
    rem.status = "processing"
    rem.last_attempted_at = now - timedelta(minutes=10)
    db_session.commit()

    # Running processor recovers and delivers it cleanly
    res = process_due_reminders(db_session, now_utc=now)
    assert res["recovered"] == 1
    assert res["delivered"] == 1

    # Simulate a reminder waiting for exponential backoff in the future -> must NOT run yet
    rem_backoff = TaskReminder(
        user_id=rem.user_id,
        task_id=rem.task_id,
        offset_minutes=10,
        scheduled_for=now - timedelta(minutes=5),
        status="pending",
        attempts=1,
        next_retry_at=now + timedelta(minutes=2),
        idempotency_key="backoff-test-key",
    )
    db_session.add(rem_backoff)
    db_session.commit()

    early = process_due_reminders(db_session, now_utc=now)
    assert early["checked"] == 0
    assert early["delivered"] == 0

    # Once next_retry_at passes, it delivers cleanly
    late = process_due_reminders(db_session, now_utc=now + timedelta(minutes=3))
    assert late["delivered"] == 1
