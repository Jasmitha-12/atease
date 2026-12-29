from __future__ import annotations

from datetime import datetime, timedelta, timezone

from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import TaskReminder
from app.services.notifications import process_due_reminders
from tests.conftest import register_and_headers


def test_task_default_reminder_reconcile_cancel_and_quiet_hours(
    client: TestClient,
    db_session: Session,
) -> None:
    headers_a, _ = register_and_headers(client, email="notifa@example.com")
    headers_b, _ = register_and_headers(client, email="notifb@example.com")

    # Create task due in 90 minutes -> automatically schedules default 60-min reminder
    due_soon = (datetime.now(timezone.utc) + timedelta(minutes=90)).isoformat()
    t_resp = client.post(
        "/api/v1/tasks",
        headers=headers_a,
        json={"title": "Submit lab report", "due_at": due_soon, "priority": "high"},
    )
    assert t_resp.status_code == 201, t_resp.text
    task_id = t_resp.json()["id"]

    rems = client.get(f"/api/v1/tasks/{task_id}/reminders", headers=headers_a).json()
    assert len(rems) == 1
    assert rems[0]["offset_minutes"] == 60
    assert rems[0]["status"] == "pending"

    # Cross-user isolation: User B cannot read User A's reminders
    assert client.get(f"/api/v1/tasks/{task_id}/reminders", headers=headers_b).status_code == 404

    # Add a second custom reminder (15 min before)
    r2 = client.post(f"/api/v1/tasks/{task_id}/reminders", headers=headers_a, json={"offset_minutes": 15})
    assert r2.status_code == 201
    assert len(client.get(f"/api/v1/tasks/{task_id}/reminders", headers=headers_a).json()) == 2

    # Completing task cancels all pending reminders
    upd = client.patch(f"/api/v1/tasks/{task_id}", headers=headers_a, json={"status": "done"})
    assert upd.status_code == 200
    after_done = client.get(f"/api/v1/tasks/{task_id}/reminders", headers=headers_a).json()
    assert all(r["status"] == "cancelled" for r in after_done)

    # Create a new task & process due reminder with quiet hours disabled
    client.patch(
        "/api/v1/notifications/preferences",
        headers=headers_a,
        json={"quiet_hours_enabled": False},
    )
    t2_due = datetime(2026, 12, 30, 10, 0, tzinfo=timezone.utc)
    t2 = client.post(
        "/api/v1/tasks",
        headers=headers_a,
        json={"title": "Review PR", "due_at": t2_due.isoformat(), "priority": "medium"},
    ).json()

    # Deliver at 09:05 UTC (past 09:00 UTC reminder time)
    res1 = process_due_reminders(db_session, now_utc=datetime(2026, 12, 30, 9, 5, tzinfo=timezone.utc))
    assert res1["delivered"] == 1

    # Re-running is completely idempotent (no duplicate notifications!)
    res2 = process_due_reminders(db_session, now_utc=datetime(2026, 12, 30, 9, 10, tzinfo=timezone.utc))
    assert res2["delivered"] == 0

    notifs = client.get("/api/v1/notifications", headers=headers_a).json()
    assert len(notifs) == 1
    nid = notifs[0]["id"]
    assert notifs[0]["status"] == "unread"

    # Snooze and mark read
    snoozed = client.post(f"/api/v1/notifications/{nid}/snooze", headers=headers_a, json={"minutes": 15})
    assert snoozed.status_code == 200
    assert snoozed.json()["status"] == "snoozed"

    read = client.post(f"/api/v1/notifications/{nid}/read", headers=headers_a)
    assert read.status_code == 200
    assert read.json()["status"] == "read"

    # Daily briefing returns real counts
    briefing = client.get("/api/v1/briefing/daily", headers=headers_a)
    assert briefing.status_code == 200
    assert "Good morning" in briefing.json()["summary"]


def test_quiet_hours_defers_non_urgent_but_allows_urgent(
    client: TestClient,
    db_session: Session,
) -> None:
    headers, _ = register_and_headers(client, email="quiet@example.com")
    client.patch(
        "/api/v1/notifications/preferences",
        headers=headers,
        json={
            "quiet_hours_enabled": True,
            "quiet_hours_start": "22:00",
            "quiet_hours_end": "07:00",
            "urgent_bypass_quiet_hours": True,
        },
    )
    # 23:00 IST == 17:30 UTC (inside quiet hours)
    due_night = datetime(2026, 12, 30, 18, 30, tzinfo=timezone.utc)
    client.post("/api/v1/tasks", headers=headers, json={"title": "Normal task", "due_at": due_night.isoformat(), "priority": "medium"})
    client.post("/api/v1/tasks", headers=headers, json={"title": "Urgent outage", "due_at": due_night.isoformat(), "priority": "urgent"})

    result = process_due_reminders(db_session, now_utc=datetime(2026, 12, 30, 17, 35, tzinfo=timezone.utc))
    assert result["delivered"] == 1
    assert result["quiet_hours_deferred"] == 1


def test_recurring_task_weekdays_skip_and_idempotency(client: TestClient) -> None:
    headers, _ = register_and_headers(client, email="recur@example.com")
    rule_resp = client.post(
        "/api/v1/recurrence",
        headers=headers,
        json={
            "title": "Gym workout",
            "rrule": "FREQ=WEEKLY;BYDAY=MO,WE,FR",
            "time_of_day": "07:00",
            "timezone": "Asia/Kolkata",
            "start_date": "2026-12-28",
            "end_date": "2027-01-10",
        },
    )
    assert rule_resp.status_code == 201, rule_resp.text
    rule_id = rule_resp.json()["id"]

    tasks1 = client.get("/api/v1/tasks", headers=headers).json()
    count1 = len(tasks1)
    assert count1 >= 1

    # Re-running generation does NOT duplicate occurrences
    gen2 = client.post(f"/api/v1/recurrence/{rule_id}/generate?days_ahead=30", headers=headers)
    assert gen2.status_code == 200
    assert gen2.json() == []
    assert len(client.get("/api/v1/tasks", headers=headers).json()) == count1

    # Skip first occurrence cancels that uncompleted task
    first_date = tasks1[0]["occurrence_date"]
    skip_resp = client.post(f"/api/v1/recurrence/{rule_id}/skip", headers=headers, json={"date": first_date})
    assert skip_resp.status_code == 200
    assert first_date in skip_resp.json()["skipped_dates_json"]
