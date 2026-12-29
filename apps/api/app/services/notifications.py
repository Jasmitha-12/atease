from __future__ import annotations

import logging
import uuid
from datetime import datetime, time, timedelta, timezone
from typing import Any

from sqlalchemy import or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models import (
    CalendarEvent,
    DeviceToken,
    Notification,
    NotificationPreference,
    PushDelivery,
    Task,
    TaskReminder,
    User,
)
from app.services.date_resolver import safe_zoneinfo
from app.services.notification_channels import FCMDeliveryAdapter

logger = logging.getLogger(__name__)


def get_or_create_preferences(db: Session, user_id: uuid.UUID) -> NotificationPreference:
    prefs = db.scalar(select(NotificationPreference).where(NotificationPreference.user_id == user_id))
    if prefs is None:
        prefs = NotificationPreference(user_id=user_id)
        db.add(prefs)
        db.flush()
    return prefs


def _parse_hhmm(value: str, fallback: time) -> time:
    try:
        parts = value.strip().split(":")
        return time(int(parts[0]), int(parts[1]))
    except (ValueError, IndexError):
        return fallback


def is_in_quiet_hours(now_utc: datetime, prefs: NotificationPreference, tz_name: str) -> bool:
    if not prefs.quiet_hours_enabled:
        return False
    tz, _ = safe_zoneinfo(tz_name)
    local_t = now_utc.astimezone(tz).time().replace(second=0, microsecond=0)
    start_t = _parse_hhmm(prefs.quiet_hours_start, time(22, 0))
    end_t = _parse_hhmm(prefs.quiet_hours_end, time(7, 0))
    if start_t == end_t:
        return False
    if start_t < end_t:
        return start_t <= local_t < end_t
    # Overnight quiet window (e.g. 22:00 -> 07:00)
    return local_t >= start_t or local_t < end_t


def add_task_reminder(
    db: Session,
    *,
    user_id: uuid.UUID,
    task: Task,
    offset_minutes: int,
) -> TaskReminder | None:
    if task.due_at is None or not task.reminders_enabled or task.status in ("done", "cancelled"):
        return None
    due_utc = task.due_at if task.due_at.tzinfo is not None else task.due_at.replace(tzinfo=timezone.utc)
    scheduled_for = due_utc - timedelta(minutes=max(0, offset_minutes))
    idem_key = f"task:{task.id}:off:{offset_minutes}:due:{int(due_utc.timestamp())}"

    existing = db.scalar(
        select(TaskReminder).where(
            TaskReminder.user_id == user_id,
            TaskReminder.idempotency_key == idem_key,
        )
    )
    if existing is not None:
        return existing

    reminder = TaskReminder(
        user_id=user_id,
        task_id=task.id,
        offset_minutes=max(0, offset_minutes),
        scheduled_for=scheduled_for,
        status="pending",
        idempotency_key=idem_key,
    )
    db.add(reminder)
    db.flush()
    return reminder


def cancel_task_reminders(db: Session, *, user_id: uuid.UUID, task_id: uuid.UUID) -> int:
    reminders = list(
        db.scalars(
            select(TaskReminder).where(
                TaskReminder.user_id == user_id,
                TaskReminder.task_id == task_id,
                TaskReminder.status == "pending",
            )
        )
    )
    for rem in reminders:
        rem.status = "cancelled"
    return len(reminders)


def reconcile_task_reminders(db: Session, *, user_id: uuid.UUID, task: Task) -> None:
    """Reconcile pending reminders whenever a task's deadline, status, or toggle changes."""
    old_reminders = list(
        db.scalars(
            select(TaskReminder).where(
                TaskReminder.user_id == user_id,
                TaskReminder.task_id == task.id,
                TaskReminder.status == "pending",
            )
        )
    )
    if task.status in ("done", "cancelled") or not task.reminders_enabled or task.due_at is None:
        for rem in old_reminders:
            rem.status = "cancelled"
        return

    offsets = {rem.offset_minutes for rem in old_reminders}
    if not offsets:
        prefs = get_or_create_preferences(db, user_id)
        offsets = {prefs.default_reminder_minutes}

    for rem in old_reminders:
        rem.status = "cancelled"
    db.flush()

    for off in sorted(offsets):
        add_task_reminder(db, user_id=user_id, task=task, offset_minutes=off)


def process_due_reminders(
    db: Session,
    *,
    now_utc: datetime | None = None,
    user_id: uuid.UUID | None = None,
    max_attempts: int = 3,
    stale_processing_seconds: int = 300,
) -> dict[str, int]:
    """Idempotently deliver due TaskReminders with stale-lock recovery, backoff, and SKIP LOCKED."""
    now = now_utc or datetime.now(timezone.utc)

    # 1. Recover reminders left in 'processing' after a worker crash
    stale_cutoff = now - timedelta(seconds=stale_processing_seconds)
    stale_stmt = select(TaskReminder).where(
        TaskReminder.status == "processing",
        or_(
            TaskReminder.last_attempted_at.is_(None),
            TaskReminder.last_attempted_at <= stale_cutoff,
        ),
    )
    if user_id is not None:
        stale_stmt = stale_stmt.where(TaskReminder.user_id == user_id)
    recovered = 0
    for stale_rem in db.scalars(stale_stmt):
        stale_rem.status = "pending"
        stale_rem.last_error = "Recovered from stale processing state"
        recovered += 1
    if recovered:
        logger.warning("Recovered %d stale processing reminder(s).", recovered)
        db.flush()

    # 2. Select pending reminders that are due and past any retry backoff window
    stmt = select(TaskReminder).where(
        TaskReminder.status == "pending",
        TaskReminder.scheduled_for <= now,
        TaskReminder.attempts < max_attempts,
        or_(TaskReminder.next_retry_at.is_(None), TaskReminder.next_retry_at <= now),
    )
    if user_id is not None:
        stmt = stmt.where(TaskReminder.user_id == user_id)
    stmt = stmt.order_by(TaskReminder.scheduled_for.asc())

    # Use SKIP LOCKED on PostgreSQL so concurrent Celery workers never double-deliver
    bind = db.get_bind()
    if bind is not None and bind.dialect.name == "postgresql":
        stmt = stmt.with_for_update(skip_locked=True)

    due = list(db.scalars(stmt))

    delivered = 0
    cancelled = 0
    deferred = 0
    failed = 0

    for rem in due:
        rem.status = "processing"
        rem.last_attempted_at = now
        task = db.get(Task, rem.task_id)
        user = db.get(User, rem.user_id)
        if task is None or user is None or task.status in ("done", "cancelled") or not task.reminders_enabled:
            rem.status = "cancelled"
            cancelled += 1
            continue

        prefs = get_or_create_preferences(db, rem.user_id)
        if is_in_quiet_hours(now, prefs, user.timezone):
            if not (prefs.urgent_bypass_quiet_hours and task.priority == "urgent"):
                rem.status = "skipped_quiet_hours"
                deferred += 1
                continue

        notif_key = f"rem:{rem.idempotency_key}"
        existing_notif = db.scalar(
            select(Notification).where(
                Notification.user_id == rem.user_id,
                Notification.idempotency_key == notif_key,
            )
        )
        if existing_notif is not None:
            rem.status = "delivered"
            rem.delivered_at = rem.delivered_at or now
            rem.next_retry_at = None
            continue

        label = "at deadline" if rem.offset_minutes == 0 else f"in {rem.offset_minutes} min"
        source_note = " (synced with Google Calendar)" if task.sync_status == "synced" else ""
        notif = Notification(
            user_id=rem.user_id,
            title=f"Reminder: {task.title}",
            body=f"Task deadline is {label}{source_note}.",
            category="reminder",
            status="unread",
            task_id=task.id,
            reminder_id=rem.id,
            delivery_channel=rem.delivery_channel or "in_app",
            delivery_status="delivered",
            idempotency_key=notif_key,
        )
        try:
            db.add(notif)
            rem.status = "delivered"
            rem.delivered_at = now
            rem.attempts += 1
            rem.next_retry_at = None
            rem.last_error = None
            db.flush()
            enqueue_fcm_deliveries(db, notif=notif, reminder_id=rem.id)
            delivered += 1
        except IntegrityError as exc:
            db.rollback()
            rem.attempts += 1
            rem.last_error = type(exc).__name__
            if rem.attempts >= max_attempts:
                rem.status = "failed"
                rem.next_retry_at = None
                logger.error("Reminder %s permanently failed after %d attempts: %s", rem.id, rem.attempts, rem.last_error)
            else:
                rem.status = "pending"
                backoff_seconds = min(3600, 60 * (2 ** (rem.attempts - 1)))
                rem.next_retry_at = now + timedelta(seconds=backoff_seconds)
                logger.warning("Reminder %s retry %d scheduled in %ds.", rem.id, rem.attempts, backoff_seconds)
            failed += 1
            continue

    db.commit()
    # Best-effort per-device FCM fan-out AFTER in-app notifications are durably committed
    push_stats = process_pending_push_deliveries(db, now_utc=now, user_id=user_id)
    return {
        "checked": len(due),
        "recovered": recovered,
        "delivered": delivered,
        "cancelled": cancelled,
        "quiet_hours_deferred": deferred,
        "failed": failed,
        "push_delivered": push_stats["delivered"],
        "push_retried": push_stats["retried"],
        "push_invalid_tokens": push_stats["invalid_tokens"],
    }


def register_device_token(
    db: Session,
    *,
    user_id: uuid.UUID,
    fcm_token: str,
    platform: str,
    device_name: str | None = None,
    app_version: str | None = None,
) -> DeviceToken:
    """Transactionally register/refresh an FCM token and guarantee single active owner."""
    now = datetime.now(timezone.utc)
    cleaned_token = fcm_token.strip()

    # 1. Deactivate this exact FCM token on any OTHER user account first
    other_active = list(
        db.scalars(
            select(DeviceToken).where(
                DeviceToken.fcm_token == cleaned_token,
                DeviceToken.user_id != user_id,
                DeviceToken.is_active.is_(True),
            )
        )
    )
    for row in other_active:
        row.is_active = False
        row.last_error = "reassigned_to_another_account"
        row.updated_at = now
    if other_active:
        db.flush()

    # 2. Upsert for the authenticated user
    existing = db.scalar(
        select(DeviceToken).where(
            DeviceToken.user_id == user_id,
            DeviceToken.fcm_token == cleaned_token,
        )
    )
    if existing is not None:
        existing.platform = platform
        existing.device_name = device_name
        existing.app_version = app_version
        existing.is_active = True
        existing.last_error = None
        existing.last_seen_at = now
        existing.updated_at = now
        db.commit()
        db.refresh(existing)
        return existing

    device = DeviceToken(
        user_id=user_id,
        fcm_token=cleaned_token,
        platform=platform,
        device_name=device_name,
        app_version=app_version,
        is_active=True,
        last_seen_at=now,
    )
    db.add(device)
    db.commit()
    db.refresh(device)
    return device


def enqueue_fcm_deliveries(
    db: Session,
    *,
    notif: Notification,
    reminder_id: uuid.UUID | None = None,
) -> int:
    """Create one durable idempotent PushDelivery row per active device for this notification."""
    devices = list(
        db.scalars(
            select(DeviceToken).where(
                DeviceToken.user_id == notif.user_id,
                DeviceToken.is_active.is_(True),
            )
        )
    )
    created = 0
    for dev in devices:
        idem_key = f"push:{notif.id}:{dev.id}"
        exists = db.scalar(
            select(PushDelivery).where(PushDelivery.idempotency_key == idem_key)
        )
        if exists is not None:
            continue
        db.add(
            PushDelivery(
                user_id=notif.user_id,
                notification_id=notif.id,
                reminder_id=reminder_id,
                device_token_id=dev.id,
                channel="fcm_mobile",
                status="pending",
                idempotency_key=idem_key,
            )
        )
        created += 1
    if created:
        db.flush()
    return created


def process_pending_push_deliveries(
    db: Session,
    *,
    now_utc: datetime | None = None,
    user_id: uuid.UUID | None = None,
    adapter: FCMDeliveryAdapter | None = None,
    max_attempts: int = 3,
) -> dict[str, int]:
    """Independently dispatch & retry each per-device PushDelivery row."""
    fcm = adapter or FCMDeliveryAdapter()
    if not fcm.is_configured():
        return {"checked": 0, "delivered": 0, "retried": 0, "invalid_tokens": 0, "failed": 0}

    now = now_utc or datetime.now(timezone.utc)
    stmt = select(PushDelivery).where(
        PushDelivery.status == "pending",
        PushDelivery.attempts < max_attempts,
        or_(PushDelivery.next_retry_at.is_(None), PushDelivery.next_retry_at <= now),
    )
    if user_id is not None:
        stmt = stmt.where(PushDelivery.user_id == user_id)

    bind = db.get_bind()
    if bind is not None and bind.dialect.name == "postgresql":
        stmt = stmt.with_for_update(skip_locked=True)

    rows = list(db.scalars(stmt))
    delivered = 0
    retried = 0
    invalid_tokens = 0
    failed = 0

    for row in rows:
        dev = db.get(DeviceToken, row.device_token_id)
        notif = db.get(Notification, row.notification_id)
        if dev is None or not dev.is_active or notif is None:
            row.status = "skipped_invalid"
            row.last_error = "device_inactive_or_missing"
            continue

        row.last_attempted_at = now
        row.attempts += 1
        outcome = fcm.send_to_token(
            fcm_token=dev.fcm_token,
            title=notif.title,
            body=notif.body,
            data={
                "notification_id": str(notif.id),
                "task_id": str(notif.task_id) if notif.task_id else "",
                "route": "/(app)/tasks" if notif.task_id else "/(app)/alerts",
            },
        )

        if outcome.status == "delivered":
            row.status = "delivered"
            row.delivered_at = now
            row.provider_message_id = outcome.provider_message_id
            row.next_retry_at = None
            row.last_error = None
            delivered += 1
        elif outcome.status == "failed_invalid_token":
            row.status = "skipped_invalid"
            row.last_error = outcome.error
            row.next_retry_at = None
            dev.is_active = False
            dev.last_error = outcome.error
            invalid_tokens += 1
        else:
            row.last_error = outcome.error
            if row.attempts >= max_attempts:
                row.status = "failed"
                row.next_retry_at = None
                failed += 1
            else:
                backoff_seconds = min(3600, 60 * (2 ** (row.attempts - 1)))
                row.next_retry_at = now + timedelta(seconds=backoff_seconds)
                retried += 1

    db.commit()
    return {
        "checked": len(rows),
        "delivered": delivered,
        "retried": retried,
        "invalid_tokens": invalid_tokens,
        "failed": failed,
    }


def build_daily_briefing(
    db: Session,
    user: User,
    *,
    now_utc: datetime | None = None,
) -> dict[str, Any]:
    tz, tz_name = safe_zoneinfo(user.timezone)
    now = now_utc or datetime.now(timezone.utc)
    local_now = now.astimezone(tz)
    today_date = local_now.date()
    tomorrow_date = today_date + timedelta(days=1)

    prefs = get_or_create_preferences(db, user.id)
    tasks = list(
        db.scalars(
            select(Task)
            .where(Task.user_id == user.id, Task.status.in_(["todo", "in_progress"]))
            .order_by(Task.due_at.asc().nulls_last(), Task.created_at.desc())
        )
    )
    events = list(
        db.scalars(
            select(CalendarEvent)
            .where(CalendarEvent.user_id == user.id, CalendarEvent.status != "cancelled")
            .order_by(CalendarEvent.start_at.asc())
        )
    )

    today_tasks: list[Task] = []
    overdue_tasks: list[Task] = []
    tomorrow_deadlines: list[Task] = []

    for t in tasks:
        if t.due_at is None:
            continue
        due_utc = t.due_at if t.due_at.tzinfo else t.due_at.replace(tzinfo=timezone.utc)
        due_local = due_utc.astimezone(tz)
        if due_utc < now:
            overdue_tasks.append(t)
        elif due_local.date() == today_date:
            today_tasks.append(t)
        elif due_local.date() == tomorrow_date:
            tomorrow_deadlines.append(t)

    today_events = [
        ev for ev in events if (ev.start_at if ev.start_at.tzinfo else ev.start_at.replace(tzinfo=timezone.utc)).astimezone(tz).date() == today_date
    ]
    tomorrow_events = [
        ev for ev in events if (ev.start_at if ev.start_at.tzinfo else ev.start_at.replace(tzinfo=timezone.utc)).astimezone(tz).date() == tomorrow_date
    ]

    priority_order = {"urgent": 0, "high": 1, "medium": 2, "low": 3}
    ranked_today = sorted(today_tasks + overdue_tasks, key=lambda x: priority_order.get(x.priority, 2))
    top_priority = ranked_today[0].title if ranked_today else None

    parts = [
        f"Good morning, {user.full_name.split()[0]}.",
        f"You have {len(today_tasks)} task(s) due today",
        f"{len(today_events)} calendar event(s) today",
        f"{len(tomorrow_deadlines)} deadline(s) tomorrow",
    ]
    if overdue_tasks:
        parts.append(f"and {len(overdue_tasks)} overdue task(s)")
    summary = " ".join(parts).rstrip(",") + "."
    if top_priority:
        summary += f" Highest-priority focus: {top_priority}."
    if prefs.motivational_enabled and (today_tasks or overdue_tasks):
        summary += " Knock out the top item first for a calm day."

    return {
        "generated_at": now,
        "timezone": tz_name,
        "summary": summary,
        "today_tasks_count": len(today_tasks),
        "today_events_count": len(today_events),
        "overdue_tasks_count": len(overdue_tasks),
        "tomorrow_deadlines_count": len(tomorrow_deadlines),
        "tomorrow_events_count": len(tomorrow_events),
        "top_priority_title": top_priority,
    }
