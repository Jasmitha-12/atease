from __future__ import annotations

import uuid
from datetime import date, datetime, time, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import RecurringTaskRule, Task
from app.services.date_resolver import safe_zoneinfo
from app.services.notifications import add_task_reminder, get_or_create_preferences

DAY_MAP = {"MO": 0, "TU": 1, "WE": 2, "TH": 3, "FR": 4, "SA": 5, "SU": 6}


def _parse_rrule(rrule: str) -> dict[str, str]:
    cleaned = rrule.strip().upper()
    if cleaned.startswith("RRULE:"):
        cleaned = cleaned[6:]
    parts: dict[str, str] = {}
    for token in cleaned.split(";"):
        if "=" in token:
            k, v = token.split("=", 1)
            parts[k.strip()] = v.strip()
    return parts


def compute_occurrence_dates(
    *,
    rule: RecurringTaskRule,
    horizon_start: date,
    horizon_end: date,
) -> list[date]:
    """Bounded, deterministic RFC 5545 RRULE occurrence generator."""
    if rule.is_paused:
        return []

    spec = _parse_rrule(rule.rrule)
    freq = spec.get("FREQ", "DAILY")
    interval = max(1, int(spec.get("INTERVAL", "1")))
    byday_raw = spec.get("BYDAY", "")
    byday_set = {DAY_MAP[d.strip()] for d in byday_raw.split(",") if d.strip() in DAY_MAP}
    count_limit = rule.max_occurrences or (int(spec["COUNT"]) if spec.get("COUNT", "").isdigit() else None)

    start_d = date.fromisoformat(rule.start_date)
    end_d = date.fromisoformat(rule.end_date) if rule.end_date else horizon_end
    effective_end = min(horizon_end, end_d)
    skipped = set(rule.skipped_dates_json or [])

    results: list[date] = []
    generated = 0
    cursor = start_d

    while cursor <= effective_end and (count_limit is None or generated < count_limit):
        match = False
        days_since_start = (cursor - start_d).days
        if freq == "DAILY":
            match = days_since_start % interval == 0
        elif freq == "WEEKLY":
            weeks_since_start = days_since_start // 7
            if weeks_since_start % interval == 0:
                if byday_set:
                    match = cursor.weekday() in byday_set
                else:
                    match = cursor.weekday() == start_d.weekday()
        elif freq == "MONTHLY":
            months_diff = (cursor.year - start_d.year) * 12 + (cursor.month - start_d.month)
            match = months_diff % interval == 0 and cursor.day == start_d.day
        elif freq == "YEARLY":
            years_diff = cursor.year - start_d.year
            match = years_diff % interval == 0 and cursor.month == start_d.month and cursor.day == start_d.day

        if match:
            generated += 1
            iso_d = cursor.isoformat()
            if cursor >= horizon_start and iso_d not in skipped:
                results.append(cursor)

        cursor += timedelta(days=1)

    return results


def generate_rule_occurrences(
    db: Session,
    *,
    rule: RecurringTaskRule,
    days_ahead: int = 30,
    anchor_date: date | None = None,
) -> list[Task]:
    """Idempotently materialize recurring task occurrences within a bounded horizon."""
    if rule.is_paused:
        return []

    tz, tz_name = safe_zoneinfo(rule.timezone)
    today_local = anchor_date or datetime.now(timezone.utc).astimezone(tz).date()
    horizon_end = today_local + timedelta(days=max(1, min(90, days_ahead)))

    dates = compute_occurrence_dates(rule=rule, horizon_start=today_local, horizon_end=horizon_end)
    if not dates:
        return []

    try:
        hh, mm = [int(p) for p in rule.time_of_day.split(":", 1)]
        tod = time(hh, mm)
    except Exception:
        tod = time(9, 0)

    prefs = get_or_create_preferences(db, rule.user_id)
    existing_dates = set(
        db.scalars(
            select(Task.occurrence_date).where(
                Task.user_id == rule.user_id,
                Task.recurring_rule_id == rule.id,
                Task.occurrence_date.is_not(None),
            )
        )
    )

    created: list[Task] = []
    for d in dates:
        iso_d = d.isoformat()
        if iso_d in existing_dates:
            continue
        due_utc = datetime.combine(d, tod, tzinfo=tz).astimezone(timezone.utc)
        task = Task(
            user_id=rule.user_id,
            title=rule.title,
            description=rule.description,
            task_type="task",
            status="todo",
            priority=rule.priority,
            category=rule.category,
            source="recurring",
            due_at=due_utc,
            timezone=tz_name,
            reminders_enabled=True,
            recurring_rule_id=rule.id,
            occurrence_date=iso_d,
        )
        db.add(task)
        db.flush()
        add_task_reminder(
            db,
            user_id=rule.user_id,
            task=task,
            offset_minutes=prefs.default_reminder_minutes,
        )
        created.append(task)
        existing_dates.add(iso_d)

    db.commit()
    for t in created:
        db.refresh(t)
    return created
