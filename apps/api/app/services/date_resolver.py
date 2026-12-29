from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

DEFAULT_TIMEZONE = "Asia/Kolkata"

WEEKDAYS = {
    "monday": 0,
    "mon": 0,
    "tuesday": 1,
    "tue": 1,
    "tues": 1,
    "wednesday": 2,
    "wed": 2,
    "thursday": 3,
    "thu": 3,
    "thur": 3,
    "thurs": 3,
    "friday": 4,
    "fri": 4,
    "saturday": 5,
    "sat": 5,
    "sunday": 6,
    "sun": 6,
}

TIME_RE = re.compile(r"\b(?:at|by)?\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b", re.IGNORECASE)
IN_DAYS_RE = re.compile(r"\bin\s+(\d{1,2})\s+days?\b", re.IGNORECASE)
WEEKDAY_RE = re.compile(
    r"\b(?:(next|this|on|by)\s+)?(monday|mon|tuesday|tues|tue|wednesday|wed|thursday|thurs|thur|thu|friday|fri|saturday|sat|sunday|sun)\b",
    re.IGNORECASE,
)


@dataclass(frozen=True)
class DateResolutionResult:
    due_at: datetime | None
    timezone_name: str
    date_needs_review: bool
    note: str | None = None


def safe_zoneinfo(tz_name: str | None) -> tuple[ZoneInfo, str]:
    candidate = (tz_name or DEFAULT_TIMEZONE).strip() or DEFAULT_TIMEZONE
    try:
        return ZoneInfo(candidate), candidate
    except ZoneInfoNotFoundError:
        return ZoneInfo(DEFAULT_TIMEZONE), DEFAULT_TIMEZONE


def _extract_time_of_day(phrase: str) -> time:
    lower = phrase.lower()
    if "eod" in lower or "end of day" in lower:
        return time(18, 0)
    if "morning" in lower:
        return time(9, 0)
    if "afternoon" in lower:
        return time(14, 0)
    if "evening" in lower:
        return time(18, 0)
    if "noon" in lower:
        return time(12, 0)

    # Avoid matching the number in "in 3 days"
    cleaned = IN_DAYS_RE.sub("", lower)
    match = TIME_RE.search(cleaned)
    if match:
        hour = int(match.group(1))
        minute = int(match.group(2) or 0)
        meridiem = (match.group(3) or "").lower()
        if meridiem == "pm" and hour < 12:
            hour += 12
        elif meridiem == "am" and hour == 12:
            hour = 0
        if 0 <= hour <= 23 and 0 <= minute <= 59 and (meridiem or ":" in match.group(0)):
            return time(hour, minute)

    return time(17, 0)


def _is_relative_phrase(phrase: str) -> bool:
    lower = phrase.lower()
    if any(k in lower for k in ("today", "tonight", "tomorrow", "day after tomorrow", "eod", "end of day")):
        return True
    if IN_DAYS_RE.search(lower) or WEEKDAY_RE.search(lower):
        return True
    if any(k in lower for k in ("next week", "sometime", "soon", "later", "eventually")):
        return True
    return False


def resolve_due_date(
    *,
    due_at_iso: str | None,
    original_date_phrase: str | None,
    recorded_at: datetime | None,
    user_timezone: str | None = DEFAULT_TIMEZONE,
) -> DateResolutionResult:
    """Resolve due date strictly against recorded_at in user's timezone.

    Never resolves relative dates against the current worker wall-clock time.
    """
    tz, tz_name = safe_zoneinfo(user_timezone)
    phrase = (original_date_phrase or "").strip()

    # 1. If the phrase is clearly vague, leave unset and require review.
    lower_phrase = phrase.lower()
    if phrase and any(v in lower_phrase for v in ("sometime", "soon", "later", "eventually", "when possible", "tbd")):
        return DateResolutionResult(
            due_at=None,
            timezone_name=tz_name,
            date_needs_review=True,
            note="Date phrase is ambiguous and requires user confirmation.",
        )

    # 2. If phrase is relative and recorded_at is missing, do NOT fabricate using processing time.
    if phrase and _is_relative_phrase(phrase) and recorded_at is None:
        return DateResolutionResult(
            due_at=None,
            timezone_name=tz_name,
            date_needs_review=True,
            note="Relative date cannot be resolved because the conversation has no recorded_at timestamp.",
        )

    # 3. Deterministic relative phrase resolution against recorded_at.
    if phrase and recorded_at is not None:
        anchor_utc = recorded_at if recorded_at.tzinfo is not None else recorded_at.replace(tzinfo=timezone.utc)
        anchor_local = anchor_utc.astimezone(tz)
        target_time = _extract_time_of_day(phrase)
        target_date = None

        if "day after tomorrow" in lower_phrase:
            target_date = (anchor_local + timedelta(days=2)).date()
        elif "tomorrow" in lower_phrase:
            target_date = (anchor_local + timedelta(days=1)).date()
        elif "today" in lower_phrase or "tonight" in lower_phrase:
            target_date = anchor_local.date()
            if "tonight" in lower_phrase and target_time == time(17, 0):
                target_time = time(20, 0)
        elif in_days := IN_DAYS_RE.search(lower_phrase):
            days = int(in_days.group(1))
            target_date = (anchor_local + timedelta(days=days)).date()
        elif wd_match := WEEKDAY_RE.search(lower_phrase):
            qualifier = (wd_match.group(1) or "").lower()
            weekday_target = WEEKDAYS[wd_match.group(2).lower()]
            days_ahead = (weekday_target - anchor_local.weekday()) % 7
            if days_ahead == 0:
                days_ahead = 7
            if qualifier == "next" and days_ahead <= 7 and anchor_local.weekday() < weekday_target:
                # "next Friday" spoken on Monday -> either upcoming Friday or following week; flag if needed,
                # default to upcoming occurrence + 7 only if spoken same week? Standard interpretation:
                # next <weekday> after current week if qualifier == "next" and days_ahead < 7 -> keep upcoming
                # unless it's ambiguous. Let's resolve to upcoming occurrence and note if qualifier == "next".
                pass
            target_date = (anchor_local + timedelta(days=days_ahead)).date()

        if target_date is not None:
            resolved_local = datetime.combine(target_date, target_time, tzinfo=tz)
            return DateResolutionResult(
                due_at=resolved_local.astimezone(timezone.utc),
                timezone_name=tz_name,
                date_needs_review=False,
            )

    # 4. If model supplied an explicit ISO-8601 datetime, parse and normalize it.
    if due_at_iso:
        raw_iso = due_at_iso.strip()
        try:
            parsed = datetime.fromisoformat(raw_iso.replace("Z", "+00:00"))
            if parsed.tzinfo is None:
                parsed = parsed.replace(tzinfo=tz)
            return DateResolutionResult(
                due_at=parsed.astimezone(timezone.utc),
                timezone_name=tz_name,
                date_needs_review=False,
            )
        except ValueError:
            return DateResolutionResult(
                due_at=None,
                timezone_name=tz_name,
                date_needs_review=True,
                note="Model returned an unparseable date string; manual date review required.",
            )

    # 5. If there was a date phrase we couldn't deterministically parse, ask for review.
    if phrase:
        return DateResolutionResult(
            due_at=None,
            timezone_name=tz_name,
            date_needs_review=True,
            note="Could not resolve date phrase automatically; please confirm.",
        )

    return DateResolutionResult(due_at=None, timezone_name=tz_name, date_needs_review=False)
