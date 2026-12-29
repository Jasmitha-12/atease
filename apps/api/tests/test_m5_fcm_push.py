from __future__ import annotations

from datetime import datetime, timedelta, timezone

from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import DeviceToken, Notification, PushDelivery, TaskReminder
from app.services.notification_channels import DeliveryOutcome
from app.services.notifications import (
    enqueue_fcm_deliveries,
    process_due_reminders,
    process_pending_push_deliveries,
)
from tests.conftest import register_and_headers


class _FakeFCMAdapter:
    def __init__(self, outcomes_by_token: dict[str, list[DeliveryOutcome]]):
        self.outcomes_by_token = outcomes_by_token
        self.sent_tokens: list[str] = []

    def is_configured(self) -> bool:
        return True

    def send_to_token(
        self,
        *,
        fcm_token: str,
        title: str,
        body: str,
        data: dict[str, str] | None = None,
    ) -> DeliveryOutcome:
        self.sent_tokens.append(fcm_token)
        queue = self.outcomes_by_token.get(fcm_token, [])
        if queue:
            return queue.pop(0)
        return DeliveryOutcome(channel="fcm_mobile", status="delivered", provider_message_id="msg-default")


def test_device_token_registration_refresh_multidevice_masking_and_reassignment(
    client: TestClient,
    db_session: Session,
) -> None:
    headers_a, _ = register_and_headers(client, email="fcm_a@example.com")
    headers_b, _ = register_and_headers(client, email="fcm_b@example.com")

    token_android = "fcm_android_token_0123456789_ABCDEF"
    token_ios = "fcm_ios_token_0123456789_ZYXWVU"

    # Register two devices for User A
    r1 = client.post(
        "/api/v1/notifications/devices",
        headers=headers_a,
        json={"fcm_token": token_android, "platform": "android", "device_name": "Pixel 8"},
    )
    assert r1.status_code == 201
    assert r1.json()["token_suffix"] == "...ABCDEF"
    assert token_android not in r1.text  # raw token never returned

    r2 = client.post(
        "/api/v1/notifications/devices",
        headers=headers_a,
        json={"fcm_token": token_ios, "platform": "ios", "device_name": "iPhone 15"},
    )
    assert r2.status_code == 201
    dev_ios_id = r2.json()["id"]

    # Refresh same Android token -> upserts cleanly (still 2 total devices for User A)
    r1_refresh = client.post(
        "/api/v1/notifications/devices",
        headers=headers_a,
        json={"fcm_token": token_android, "platform": "android", "app_version": "1.1.0"},
    )
    assert r1_refresh.status_code == 201
    assert r1_refresh.json()["id"] == r1.json()["id"]
    assert len(client.get("/api/v1/notifications/devices", headers=headers_a).json()) == 2

    # Cross-user isolation: User B cannot delete User A's iOS device
    assert client.delete(f"/api/v1/notifications/devices/{dev_ios_id}", headers=headers_b).status_code == 404

    # Cross-account handoff: User B registers User A's Android token -> User A row deactivated
    rb = client.post(
        "/api/v1/notifications/devices",
        headers=headers_b,
        json={"fcm_token": token_android, "platform": "android", "device_name": "Shared Phone"},
    )
    assert rb.status_code == 201
    active_rows = list(
        db_session.scalars(
            select(DeviceToken).where(
                DeviceToken.fcm_token == token_android,
                DeviceToken.is_active.is_(True),
            )
        )
    )
    assert len(active_rows) == 1
    assert str(active_rows[0].id) == rb.json()["id"]

    # Logout deactivates device cleanly
    assert client.delete(f"/api/v1/notifications/devices/{dev_ios_id}", headers=headers_a).status_code == 204
    deactivated = [d for d in client.get("/api/v1/notifications/devices", headers=headers_a).json() if d["id"] == dev_ios_id]
    assert deactivated[0]["is_active"] is False


def test_independent_device_retries_invalid_token_and_in_app_persistence(
    client: TestClient,
    db_session: Session,
) -> None:
    headers, _ = register_and_headers(client, email="fcm_retry@example.com")
    client.patch("/api/v1/notifications/preferences", headers=headers, json={"quiet_hours_enabled": False})

    tok_ok = "fcm_device_ok_token_1111111111"
    tok_flaky = "fcm_device_flaky_token_2222222"
    tok_dead = "fcm_device_dead_token_33333333"

    for tok in (tok_ok, tok_flaky, tok_dead):
        r = client.post(
            "/api/v1/notifications/devices",
            headers=headers,
            json={"fcm_token": tok, "platform": "android"},
        )
        assert r.status_code == 201

    due = datetime(2026, 12, 30, 12, 0, tzinfo=timezone.utc)
    client.post(
        "/api/v1/tasks",
        headers=headers,
        json={"title": "Review M5 Push", "due_at": due.isoformat(), "priority": "high"},
    )

    # Deliver due reminder while FCM_ENABLED=false -> in-app notification MUST persist AND PushDelivery rows queued
    now = due - timedelta(minutes=50)
    res = process_due_reminders(db_session, now_utc=now)
    assert res["delivered"] == 1
    notif = db_session.scalar(select(Notification))
    assert notif is not None
    assert notif.status == "unread"

    # Idempotency: enqueueing again creates 0 duplicate PushDelivery rows
    assert enqueue_fcm_deliveries(db_session, notif=notif) == 0
    assert len(list(db_session.scalars(select(PushDelivery)))) == 3

    adapter = _FakeFCMAdapter(
        {
            tok_ok: [DeliveryOutcome(channel="fcm_mobile", status="delivered", provider_message_id="m-ok")],
            tok_flaky: [
                DeliveryOutcome(channel="fcm_mobile", status="failed_transient", error="UnavailableError"),
                DeliveryOutcome(channel="fcm_mobile", status="delivered", provider_message_id="m-retry-ok"),
            ],
            tok_dead: [
                DeliveryOutcome(channel="fcm_mobile", status="failed_invalid_token", error="UnregisteredError"),
            ],
        }
    )

    first_pass = process_pending_push_deliveries(db_session, now_utc=now, adapter=adapter)
    assert first_pass["delivered"] == 1
    assert first_pass["retried"] == 1
    assert first_pass["invalid_tokens"] == 1

    # Dead token must be deactivated automatically
    dead_row = db_session.scalar(select(DeviceToken).where(DeviceToken.fcm_token == tok_dead))
    assert dead_row is not None and dead_row.is_active is False

    # Running again immediately respects next_retry_at backoff (flaky device not retried early)
    early_retry = process_pending_push_deliveries(db_session, now_utc=now + timedelta(seconds=10), adapter=adapter)
    assert early_retry["checked"] == 0

    # After backoff window, ONLY flaky device retries (tok_ok is NEVER sent twice!)
    later_retry = process_pending_push_deliveries(db_session, now_utc=now + timedelta(minutes=2), adapter=adapter)
    assert later_retry["checked"] == 1
    assert later_retry["delivered"] == 1
    assert adapter.sent_tokens.count(tok_ok) == 1
    assert adapter.sent_tokens.count(tok_flaky) == 2
    assert adapter.sent_tokens.count(tok_dead) == 1

    # In-app notification remains intact regardless of earlier transient/invalid push errors
    db_session.refresh(notif)
    assert notif.status == "unread"
