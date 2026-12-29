from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.database import get_db
from app.models import DeviceToken, Notification, PushSubscription, RecurringTaskRule, Task, TaskReminder, User
from app.schemas import (
    DailyBriefingResponse,
    DeviceTokenCreateRequest,
    DeviceTokenResponse,
    DeviceTokenUpdateRequest,
    NotificationPreferenceResponse,
    NotificationPreferenceUpdateRequest,
    NotificationResponse,
    NotificationSnoozeRequest,
    PushSubscriptionCreateRequest,
    PushSubscriptionResponse,
    RecurringSkipRequest,
    RecurringTaskRuleCreateRequest,
    RecurringTaskRuleResponse,
    RecurringTaskRuleUpdateRequest,
    TaskReminderCreateRequest,
    TaskReminderResponse,
    TaskResponse,
    VapidPublicKeyResponse,
)
from app.security import get_current_user
from app.services.date_resolver import safe_zoneinfo
from app.services.notifications import (
    add_task_reminder,
    build_daily_briefing,
    get_or_create_preferences,
    process_due_reminders,
    register_device_token,
)
from app.services.recurrence import generate_rule_occurrences

router = APIRouter(prefix="/api/v1", tags=["notifications"])


# --- Notifications Centre ---
@router.get("/notifications", response_model=list[NotificationResponse])
def list_notifications(
    notif_status: str = Query(default="all", alias="status"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[NotificationResponse]:
    stmt = select(Notification).where(Notification.user_id == current_user.id)
    if notif_status != "all":
        stmt = stmt.where(Notification.status == notif_status)
    stmt = stmt.order_by(Notification.created_at.desc()).limit(100)
    return [NotificationResponse.model_validate(n) for n in db.scalars(stmt)]


@router.post("/notifications/mark-all-read")
def mark_all_read(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, int]:
    now = datetime.now(timezone.utc)
    items = list(
        db.scalars(
            select(Notification).where(
                Notification.user_id == current_user.id,
                Notification.status == "unread",
            )
        )
    )
    for n in items:
        n.status = "read"
        n.read_at = now
    db.commit()
    return {"updated": len(items)}


@router.post("/notifications/{notification_id}/read", response_model=NotificationResponse)
def mark_read(
    notification_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> NotificationResponse:
    notif = db.scalar(
        select(Notification).where(Notification.id == notification_id, Notification.user_id == current_user.id)
    )
    if notif is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Notification not found.")
    notif.status = "read"
    notif.read_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(notif)
    return NotificationResponse.model_validate(notif)


@router.post("/notifications/{notification_id}/dismiss", response_model=NotificationResponse)
def dismiss_notification(
    notification_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> NotificationResponse:
    notif = db.scalar(
        select(Notification).where(Notification.id == notification_id, Notification.user_id == current_user.id)
    )
    if notif is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Notification not found.")
    notif.status = "dismissed"
    db.commit()
    db.refresh(notif)
    return NotificationResponse.model_validate(notif)


@router.post("/notifications/{notification_id}/snooze", response_model=NotificationResponse)
def snooze_notification(
    notification_id: uuid.UUID,
    payload: NotificationSnoozeRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> NotificationResponse:
    notif = db.scalar(
        select(Notification).where(Notification.id == notification_id, Notification.user_id == current_user.id)
    )
    if notif is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Notification not found.")
    now = datetime.now(timezone.utc)
    snoozed_until = now + timedelta(minutes=payload.minutes)
    notif.status = "snoozed"
    notif.snoozed_until = snoozed_until
    if notif.task_id is not None:
        rem = TaskReminder(
            user_id=current_user.id,
            task_id=notif.task_id,
            offset_minutes=0,
            scheduled_for=snoozed_until,
            status="pending",
            idempotency_key=f"snooze:{notif.id}:{int(snoozed_until.timestamp())}",
        )
        db.add(rem)
    db.commit()
    db.refresh(notif)
    return NotificationResponse.model_validate(notif)


@router.get("/notifications/preferences", response_model=NotificationPreferenceResponse)
def get_preferences(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> NotificationPreferenceResponse:
    prefs = get_or_create_preferences(db, current_user.id)
    db.commit()
    return NotificationPreferenceResponse.model_validate(prefs)


@router.patch("/notifications/preferences", response_model=NotificationPreferenceResponse)
def update_preferences(
    payload: NotificationPreferenceUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> NotificationPreferenceResponse:
    prefs = get_or_create_preferences(db, current_user.id)
    for field in (
        "default_reminder_minutes",
        "quiet_hours_enabled",
        "quiet_hours_start",
        "quiet_hours_end",
        "urgent_bypass_quiet_hours",
        "daily_briefing_enabled",
        "daily_briefing_time",
        "motivational_enabled",
    ):
        value = getattr(payload, field)
        if value is not None:
            setattr(prefs, field, value)
    db.commit()
    db.refresh(prefs)
    return NotificationPreferenceResponse.model_validate(prefs)


@router.post("/notifications/process-due")
def run_due_reminders(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, int]:
    return process_due_reminders(db, user_id=current_user.id)


@router.get("/notifications/unread-count")
def get_unread_count(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, int]:
    from sqlalchemy import func

    count = int(
        db.scalar(
            select(func.count(Notification.id)).where(
                Notification.user_id == current_user.id,
                Notification.status == "unread",
            )
        )
        or 0
    )
    return {"unread": count}


# --- Web/PWA Push Subscriptions (Phase 2C.2) ---
@router.get("/notifications/push/vapid-public-key", response_model=VapidPublicKeyResponse)
def get_vapid_public_key(
    _current_user: User = Depends(get_current_user),
) -> VapidPublicKeyResponse:
    s = get_settings()
    configured = bool(s.vapid_public_key.strip() and s.vapid_private_key.strip())
    return VapidPublicKeyResponse(
        configured=configured,
        public_key=s.vapid_public_key.strip() if configured else None,
    )


@router.get("/notifications/push/subscriptions", response_model=list[PushSubscriptionResponse])
def list_push_subscriptions(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[PushSubscriptionResponse]:
    subs = list(
        db.scalars(
            select(PushSubscription)
            .where(PushSubscription.user_id == current_user.id)
            .order_by(PushSubscription.created_at.desc())
        )
    )
    return [PushSubscriptionResponse.model_validate(s) for s in subs]


@router.post(
    "/notifications/push/subscriptions",
    response_model=PushSubscriptionResponse,
    status_code=status.HTTP_201_CREATED,
)
def upsert_push_subscription(
    payload: PushSubscriptionCreateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> PushSubscriptionResponse:
    existing = db.scalar(
        select(PushSubscription).where(
            PushSubscription.user_id == current_user.id,
            PushSubscription.endpoint == payload.endpoint,
        )
    )
    if existing is not None:
        existing.p256dh = payload.p256dh
        existing.auth = payload.auth
        existing.user_agent = payload.user_agent
        existing.is_active = True
        existing.last_error = None
        db.commit()
        db.refresh(existing)
        return PushSubscriptionResponse.model_validate(existing)

    sub = PushSubscription(
        user_id=current_user.id,
        endpoint=payload.endpoint,
        p256dh=payload.p256dh,
        auth=payload.auth,
        user_agent=payload.user_agent,
        is_active=True,
    )
    db.add(sub)
    db.commit()
    db.refresh(sub)
    return PushSubscriptionResponse.model_validate(sub)


@router.delete(
    "/notifications/push/subscriptions/{sub_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    response_class=Response,
)
def delete_push_subscription(
    sub_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    sub = db.scalar(
        select(PushSubscription).where(
            PushSubscription.id == sub_id,
            PushSubscription.user_id == current_user.id,
        )
    )
    if sub is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Push subscription not found.")
    db.delete(sub)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# --- Native Mobile FCM Device Tokens (Phase M5) ---
def _serialize_device(device: DeviceToken) -> DeviceTokenResponse:
    suffix = device.fcm_token[-6:] if len(device.fcm_token) >= 6 else device.fcm_token
    return DeviceTokenResponse(
        id=device.id,
        platform=device.platform,
        device_name=device.device_name,
        app_version=device.app_version,
        token_suffix=f"...{suffix}",
        is_active=device.is_active,
        last_seen_at=device.last_seen_at,
        last_error=device.last_error,
        created_at=device.created_at,
        updated_at=device.updated_at,
    )


@router.get("/notifications/devices", response_model=list[DeviceTokenResponse])
def list_device_tokens(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[DeviceTokenResponse]:
    devices = list(
        db.scalars(
            select(DeviceToken)
            .where(DeviceToken.user_id == current_user.id)
            .order_by(DeviceToken.updated_at.desc())
        )
    )
    return [_serialize_device(d) for d in devices]


@router.post(
    "/notifications/devices",
    response_model=DeviceTokenResponse,
    status_code=status.HTTP_201_CREATED,
)
def upsert_device_token(
    payload: DeviceTokenCreateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> DeviceTokenResponse:
    device = register_device_token(
        db,
        user_id=current_user.id,
        fcm_token=payload.fcm_token,
        platform=payload.platform,
        device_name=payload.device_name,
        app_version=payload.app_version,
    )
    return _serialize_device(device)


@router.patch("/notifications/devices/{device_id}", response_model=DeviceTokenResponse)
def update_device_token(
    device_id: uuid.UUID,
    payload: DeviceTokenUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> DeviceTokenResponse:
    device = db.scalar(
        select(DeviceToken).where(
            DeviceToken.id == device_id,
            DeviceToken.user_id == current_user.id,
        )
    )
    if device is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Device not found.")
    if payload.fcm_token is not None:
        # Delegate through transactional reassignment so cross-account uniqueness is preserved
        updated = register_device_token(
            db,
            user_id=current_user.id,
            fcm_token=payload.fcm_token,
            platform=device.platform,
            device_name=payload.device_name if payload.device_name is not None else device.device_name,
            app_version=payload.app_version if payload.app_version is not None else device.app_version,
        )
        return _serialize_device(updated)
    if payload.device_name is not None:
        device.device_name = payload.device_name
    if payload.app_version is not None:
        device.app_version = payload.app_version
    if payload.is_active is not None:
        device.is_active = payload.is_active
    db.commit()
    db.refresh(device)
    return _serialize_device(device)


@router.delete(
    "/notifications/devices/{device_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    response_class=Response,
)
def delete_device_token(
    device_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    device = db.scalar(
        select(DeviceToken).where(
            DeviceToken.id == device_id,
            DeviceToken.user_id == current_user.id,
        )
    )
    if device is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Device not found.")
    device.is_active = False
    device.last_error = "user_logged_out"
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# --- Task Reminders ---
@router.get("/tasks/{task_id}/reminders", response_model=list[TaskReminderResponse])
def list_task_reminders(
    task_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[TaskReminderResponse]:
    task = db.scalar(select(Task).where(Task.id == task_id, Task.user_id == current_user.id))
    if task is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Task not found.")
    rems = list(
        db.scalars(
            select(TaskReminder)
            .where(TaskReminder.task_id == task_id, TaskReminder.user_id == current_user.id)
            .order_by(TaskReminder.scheduled_for.asc())
        )
    )
    return [TaskReminderResponse.model_validate(r) for r in rems]


@router.post("/tasks/{task_id}/reminders", response_model=TaskReminderResponse, status_code=status.HTTP_201_CREATED)
def create_task_reminder(
    task_id: uuid.UUID,
    payload: TaskReminderCreateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> TaskReminderResponse:
    task = db.scalar(select(Task).where(Task.id == task_id, Task.user_id == current_user.id))
    if task is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Task not found.")
    if task.due_at is None:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Task must have a due date before setting a reminder.")
    rem = add_task_reminder(db, user_id=current_user.id, task=task, offset_minutes=payload.offset_minutes)
    if rem is None:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Reminders are disabled or task is closed.")
    db.commit()
    db.refresh(rem)
    return TaskReminderResponse.model_validate(rem)


@router.delete("/tasks/{task_id}/reminders/{reminder_id}", status_code=status.HTTP_204_NO_CONTENT, response_class=Response)
def delete_task_reminder(
    task_id: uuid.UUID,
    reminder_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    rem = db.scalar(
        select(TaskReminder).where(
            TaskReminder.id == reminder_id,
            TaskReminder.task_id == task_id,
            TaskReminder.user_id == current_user.id,
        )
    )
    if rem is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Reminder not found.")
    db.delete(rem)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# --- Daily Briefing ---
@router.get("/briefing/daily", response_model=DailyBriefingResponse)
def get_daily_briefing(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> DailyBriefingResponse:
    return DailyBriefingResponse(**build_daily_briefing(db, current_user))


# --- Recurring Tasks ---
@router.get("/recurrence", response_model=list[RecurringTaskRuleResponse])
def list_recurrence_rules(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[RecurringTaskRuleResponse]:
    rules = list(
        db.scalars(
            select(RecurringTaskRule)
            .where(RecurringTaskRule.user_id == current_user.id)
            .order_by(RecurringTaskRule.created_at.desc())
        )
    )
    return [RecurringTaskRuleResponse.model_validate(r) for r in rules]


@router.post("/recurrence", response_model=RecurringTaskRuleResponse, status_code=status.HTTP_201_CREATED)
def create_recurrence_rule(
    payload: RecurringTaskRuleCreateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> RecurringTaskRuleResponse:
    _, tz_name = safe_zoneinfo(payload.timezone or current_user.timezone)
    rule = RecurringTaskRule(
        user_id=current_user.id,
        title=payload.title.strip(),
        description=payload.description,
        priority=payload.priority,
        category=payload.category,
        rrule=payload.rrule.strip(),
        time_of_day=payload.time_of_day,
        timezone=tz_name,
        start_date=payload.start_date,
        end_date=payload.end_date,
        max_occurrences=payload.max_occurrences,
    )
    db.add(rule)
    db.commit()
    db.refresh(rule)
    generate_rule_occurrences(db, rule=rule, days_ahead=30)
    return RecurringTaskRuleResponse.model_validate(rule)


@router.patch("/recurrence/{rule_id}", response_model=RecurringTaskRuleResponse)
def update_recurrence_rule(
    rule_id: uuid.UUID,
    payload: RecurringTaskRuleUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> RecurringTaskRuleResponse:
    rule = db.scalar(
        select(RecurringTaskRule).where(RecurringTaskRule.id == rule_id, RecurringTaskRule.user_id == current_user.id)
    )
    if rule is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Recurring rule not found.")
    for field in ("title", "description", "priority", "category", "rrule", "time_of_day", "end_date", "is_paused"):
        value = getattr(payload, field)
        if value is not None:
            setattr(rule, field, value)
    db.commit()
    db.refresh(rule)
    return RecurringTaskRuleResponse.model_validate(rule)


@router.post("/recurrence/{rule_id}/skip", response_model=RecurringTaskRuleResponse)
def skip_recurrence_date(
    rule_id: uuid.UUID,
    payload: RecurringSkipRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> RecurringTaskRuleResponse:
    rule = db.scalar(
        select(RecurringTaskRule).where(RecurringTaskRule.id == rule_id, RecurringTaskRule.user_id == current_user.id)
    )
    if rule is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Recurring rule not found.")
    skipped = list(rule.skipped_dates_json or [])
    if payload.date not in skipped:
        skipped.append(payload.date)
        rule.skipped_dates_json = skipped
    # Cancel any uncompleted materialized occurrence for that date
    existing = db.scalar(
        select(Task).where(
            Task.user_id == current_user.id,
            Task.recurring_rule_id == rule.id,
            Task.occurrence_date == payload.date,
            Task.status == "todo",
        )
    )
    if existing is not None:
        existing.status = "cancelled"
    db.commit()
    db.refresh(rule)
    return RecurringTaskRuleResponse.model_validate(rule)


@router.post("/recurrence/{rule_id}/generate", response_model=list[TaskResponse])
def trigger_recurrence_generation(
    rule_id: uuid.UUID,
    days_ahead: int = Query(default=30, ge=1, le=90),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[TaskResponse]:
    rule = db.scalar(
        select(RecurringTaskRule).where(RecurringTaskRule.id == rule_id, RecurringTaskRule.user_id == current_user.id)
    )
    if rule is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Recurring rule not found.")
    created = generate_rule_occurrences(db, rule=rule, days_ahead=days_ahead)
    return [TaskResponse.model_validate(t) for t in created]
