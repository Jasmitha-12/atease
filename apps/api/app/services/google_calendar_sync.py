from __future__ import annotations

import logging
import time
import uuid
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Any, Protocol
from zoneinfo import ZoneInfo

import httpx
from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import CalendarEvent, CalendarSyncLog, Integration, User
from app.services.audit import record_audit_event
from app.services.date_resolver import safe_zoneinfo
from app.services.google_calendar_oauth import (
    GOOGLE_PROVIDER,
    GoogleCalendarApiError,
    GoogleOAuthHttpClient,
    GoogleOAuthTokenRevokedError,
    HttpxGoogleOAuthClient,
    _ensure_valid_access_token,
)

logger = logging.getLogger(__name__)

GOOGLE_CALENDAR_LIST_URL = "https://www.googleapis.com/calendar/v3/users/me/calendarList"
GOOGLE_EVENTS_BASE_URL = "https://www.googleapis.com/calendar/v3/calendars"


class GoogleSyncTokenExpiredError(RuntimeError):
    """Raised when Google returns HTTP 410 Gone indicating an expired syncToken."""


@dataclass(frozen=True)
class GoogleCalendarListItem:
    id: str
    summary: str
    primary: bool
    time_zone: str | None
    access_role: str | None
    background_color: str | None


@dataclass(frozen=True)
class GoogleEventsPage:
    items: list[dict[str, Any]]
    next_page_token: str | None
    next_sync_token: str | None


class GoogleCalendarEventsClient(Protocol):
    def list_calendars(self, *, access_token: str) -> list[GoogleCalendarListItem]:
        ...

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
        ...

    def create_event(
        self,
        *,
        access_token: str,
        calendar_id: str,
        body: dict[str, Any],
    ) -> dict[str, Any]:
        ...

    def update_event(
        self,
        *,
        access_token: str,
        calendar_id: str,
        event_id: str,
        body: dict[str, Any],
    ) -> dict[str, Any]:
        ...

    def delete_event(
        self,
        *,
        access_token: str,
        calendar_id: str,
        event_id: str,
    ) -> None:
        ...


def _request_with_retry(method: str, url: str, *, headers: dict[str, str], **kwargs: Any) -> httpx.Response:
    last_exc: Exception | None = None
    for attempt in range(3):
        try:
            resp = httpx.request(method, url, headers=headers, timeout=20.0, **kwargs)
        except httpx.HTTPError as exc:
            last_exc = exc
            if attempt < 2:
                time.sleep(0.6 * (2**attempt))
                continue
            raise GoogleCalendarApiError(f"Failed to reach Google Calendar API: {type(exc).__name__}") from exc

        if resp.status_code in (429, 500, 502, 503, 504) and attempt < 2:
            time.sleep(0.6 * (2**attempt))
            continue
        return resp

    raise GoogleCalendarApiError(f"Google Calendar request failed: {type(last_exc).__name__ if last_exc else 'unknown'}")


class HttpxGoogleCalendarEventsClient:
    def list_calendars(self, *, access_token: str) -> list[GoogleCalendarListItem]:
        headers = {"Authorization": f"Bearer {access_token}"}
        resp = _request_with_retry("GET", GOOGLE_CALENDAR_LIST_URL, headers=headers)
        if resp.status_code == 401:
            raise GoogleOAuthTokenRevokedError("Google access token is invalid or revoked.")
        if resp.status_code != 200:
            raise GoogleCalendarApiError(f"Failed to list Google calendars (HTTP {resp.status_code}).")

        data = resp.json()
        result: list[GoogleCalendarListItem] = []
        for item in data.get("items", []):
            result.append(
                GoogleCalendarListItem(
                    id=str(item.get("id", "primary")),
                    summary=str(item.get("summary") or item.get("id") or "Calendar"),
                    primary=bool(item.get("primary", False)),
                    time_zone=str(item["timeZone"]) if item.get("timeZone") else None,
                    access_role=str(item["accessRole"]) if item.get("accessRole") else None,
                    background_color=str(item["backgroundColor"]) if item.get("backgroundColor") else None,
                )
            )
        return result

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
        headers = {"Authorization": f"Bearer {access_token}"}
        params: dict[str, Any] = {"maxResults": 250}
        if sync_token:
            params["syncToken"] = sync_token
        else:
            params["singleEvents"] = "true"
            params["orderBy"] = "startTime"
            if time_min is not None:
                params["timeMin"] = time_min.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")
            if time_max is not None:
                params["timeMax"] = time_max.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")
        if page_token:
            params["pageToken"] = page_token

        url = f"{GOOGLE_EVENTS_BASE_URL}/{httpx.URL(calendar_id).path.decode('utf-8') if False else calendar_id}/events"
        resp = _request_with_retry("GET", url, headers=headers, params=params)
        if resp.status_code == 410:
            raise GoogleSyncTokenExpiredError("Google Calendar syncToken expired.")
        if resp.status_code == 401:
            raise GoogleOAuthTokenRevokedError("Google access token is invalid or revoked.")
        if resp.status_code != 200:
            raise GoogleCalendarApiError(f"Failed to list Google Calendar events (HTTP {resp.status_code}).")

        data = resp.json()
        return GoogleEventsPage(
            items=list(data.get("items", [])),
            next_page_token=data.get("nextPageToken"),
            next_sync_token=data.get("nextSyncToken"),
        )

    def create_event(self, *, access_token: str, calendar_id: str, body: dict[str, Any]) -> dict[str, Any]:
        headers = {"Authorization": f"Bearer {access_token}"}
        url = f"{GOOGLE_EVENTS_BASE_URL}/{calendar_id}/events"
        resp = _request_with_retry("POST", url, headers=headers, json=body)
        if resp.status_code == 401:
            raise GoogleOAuthTokenRevokedError("Google access token is invalid or revoked.")
        if resp.status_code not in (200, 201):
            raise GoogleCalendarApiError(f"Failed to create Google Calendar event (HTTP {resp.status_code}).")
        return dict(resp.json())

    def update_event(
        self,
        *,
        access_token: str,
        calendar_id: str,
        event_id: str,
        body: dict[str, Any],
    ) -> dict[str, Any]:
        headers = {"Authorization": f"Bearer {access_token}"}
        url = f"{GOOGLE_EVENTS_BASE_URL}/{calendar_id}/events/{event_id}"
        resp = _request_with_retry("PATCH", url, headers=headers, json=body)
        if resp.status_code == 401:
            raise GoogleOAuthTokenRevokedError("Google access token is invalid or revoked.")
        if resp.status_code != 200:
            raise GoogleCalendarApiError(f"Failed to update Google Calendar event (HTTP {resp.status_code}).")
        return dict(resp.json())

    def delete_event(self, *, access_token: str, calendar_id: str, event_id: str) -> None:
        headers = {"Authorization": f"Bearer {access_token}"}
        url = f"{GOOGLE_EVENTS_BASE_URL}/{calendar_id}/events/{event_id}"
        resp = _request_with_retry("DELETE", url, headers=headers)
        if resp.status_code == 401:
            raise GoogleOAuthTokenRevokedError("Google access token is invalid or revoked.")
        if resp.status_code not in (200, 204, 404, 410):
            raise GoogleCalendarApiError(f"Failed to delete Google Calendar event (HTTP {resp.status_code}).")


def _get_connected_integration(db: Session, user: User) -> Integration:
    integration = db.scalar(
        select(Integration).where(
            Integration.user_id == user.id,
            Integration.provider == GOOGLE_PROVIDER,
        )
    )
    if integration is None or integration.status not in ("connected", "expired", "error") or not (
        integration.encrypted_access_token or integration.encrypted_refresh_token
    ):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Google Calendar is not connected. Connect it on the Integrations page first.",
        )
    return integration


def _parse_google_dt(raw: dict[str, Any] | None, fallback_tz: ZoneInfo) -> tuple[datetime | None, bool, str | None]:
    if not raw:
        return None, False, None
    tz_name = raw.get("timeZone")
    if "dateTime" in raw and raw["dateTime"]:
        parsed = datetime.fromisoformat(str(raw["dateTime"]).replace("Z", "+00:00"))
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=fallback_tz)
        return parsed.astimezone(timezone.utc), False, tz_name
    if "date" in raw and raw["date"]:
        # All-day event stored as midnight in user's timezone
        day = datetime.fromisoformat(str(raw["date"])).date()
        return datetime(day.year, day.month, day.day, tzinfo=fallback_tz).astimezone(timezone.utc), True, tz_name
    return None, False, tz_name


def _format_google_event_body(
    *,
    title: str,
    description: str | None,
    location: str | None,
    start_at: datetime,
    end_at: datetime,
    is_all_day: bool,
    tz_name: str,
    reminder_minutes: list[int] | None = None,
) -> dict[str, Any]:
    tz, normalized_tz = safe_zoneinfo(tz_name)
    body: dict[str, Any] = {"summary": title}
    if description is not None:
        body["description"] = description
    if location is not None:
        body["location"] = location

    if is_all_day:
        start_local = start_at.astimezone(tz).date()
        end_local = end_at.astimezone(tz).date()
        if end_local <= start_local:
            end_local = start_local + timedelta(days=1)
        body["start"] = {"date": start_local.isoformat()}
        body["end"] = {"date": end_local.isoformat()}
    else:
        body["start"] = {"dateTime": start_at.astimezone(tz).isoformat(), "timeZone": normalized_tz}
        body["end"] = {"dateTime": end_at.astimezone(tz).isoformat(), "timeZone": normalized_tz}

    if reminder_minutes is not None:
        if len(reminder_minutes) == 0:
            body["reminders"] = {"useDefault": False, "overrides": []}
        else:
            unique_mins = sorted({max(0, min(40320, int(m))) for m in reminder_minutes})
            body["reminders"] = {
                "useDefault": False,
                "overrides": [{"method": "popup", "minutes": m} for m in unique_mins[:5]],
            }
    return body


def list_user_google_calendars(
    db: Session,
    user: User,
    *,
    events_client: GoogleCalendarEventsClient | None = None,
    oauth_client: GoogleOAuthHttpClient | None = None,
) -> list[GoogleCalendarListItem]:
    integration = _get_connected_integration(db, user)
    token = _ensure_valid_access_token(
        db,
        integration,
        http_client=oauth_client or HttpxGoogleOAuthClient(),
    )
    client = events_client or HttpxGoogleCalendarEventsClient()
    return client.list_calendars(access_token=token)


def sync_google_calendar_events(
    db: Session,
    user: User,
    *,
    calendar_id: str = "primary",
    time_min: datetime | None = None,
    time_max: datetime | None = None,
    force_full: bool = False,
    events_client: GoogleCalendarEventsClient | None = None,
    oauth_client: GoogleOAuthHttpClient | None = None,
) -> CalendarSyncLog:
    integration = _get_connected_integration(db, user)
    tz, tz_name = safe_zoneinfo(user.timezone)
    token = _ensure_valid_access_token(
        db,
        integration,
        http_client=oauth_client or HttpxGoogleOAuthClient(),
    )
    client = events_client or HttpxGoogleCalendarEventsClient()

    # Check most recent completed sync token for incremental sync
    last_log = db.scalar(
        select(CalendarSyncLog)
        .where(
            CalendarSyncLog.user_id == user.id,
            CalendarSyncLog.calendar_id == calendar_id,
            CalendarSyncLog.status == "completed",
            CalendarSyncLog.sync_token.is_not(None),
        )
        .order_by(CalendarSyncLog.started_at.desc())
    )
    use_sync_token = None if force_full or last_log is None else last_log.sync_token
    sync_mode = "incremental" if use_sync_token else "full"

    now = datetime.now(timezone.utc)
    if time_min is None:
        time_min = now - timedelta(days=30)
    if time_max is None:
        time_max = now + timedelta(days=90)

    log = CalendarSyncLog(
        user_id=user.id,
        calendar_id=calendar_id,
        sync_mode=sync_mode,
        status="running",
        started_at=now,
    )
    db.add(log)
    db.commit()
    db.refresh(log)

    def _run_pull(active_sync_token: str | None) -> tuple[list[dict[str, Any]], str | None]:
        collected: list[dict[str, Any]] = []
        page_token: str | None = None
        next_sync_token: str | None = None
        while True:
            page = client.list_events(
                access_token=token,
                calendar_id=calendar_id,
                time_min=None if active_sync_token else time_min,
                time_max=None if active_sync_token else time_max,
                page_token=page_token,
                sync_token=active_sync_token,
            )
            collected.extend(page.items)
            if page.next_sync_token:
                next_sync_token = page.next_sync_token
            if not page.next_page_token:
                break
            page_token = page.next_page_token
        return collected, next_sync_token

    try:
        try:
            raw_events, new_sync_token = _run_pull(use_sync_token)
        except GoogleSyncTokenExpiredError:
            log.sync_mode = "full"
            raw_events, new_sync_token = _run_pull(None)

        upserted = 0
        deleted = 0
        cal_summary = (integration.config_json or {}).get("primary_calendar_summary") or calendar_id

        for raw in raw_events:
            gid = raw.get("id")
            if not gid:
                continue
            gid_str = str(gid)
            existing = db.scalar(
                select(CalendarEvent).where(
                    CalendarEvent.user_id == user.id,
                    CalendarEvent.calendar_id == calendar_id,
                    CalendarEvent.google_event_id == gid_str,
                )
            )
            ev_status = str(raw.get("status") or "confirmed")
            if ev_status == "cancelled":
                if existing is not None:
                    existing.status = "cancelled"
                    existing.last_synced_at = datetime.now(timezone.utc)
                    deleted += 1
                continue

            start_at, is_all_day, start_tz = _parse_google_dt(raw.get("start"), tz)
            end_at, _, _ = _parse_google_dt(raw.get("end"), tz)
            if start_at is None:
                continue
            if end_at is None or end_at <= start_at:
                end_at = start_at + (timedelta(days=1) if is_all_day else timedelta(hours=1))

            recurrence_list = raw.get("recurrence")
            recurrence_rule = "\n".join(str(r) for r in recurrence_list) if isinstance(recurrence_list, list) and recurrence_list else None

            if existing is None:
                existing = CalendarEvent(
                    user_id=user.id,
                    source="google_calendar",
                    calendar_id=calendar_id,
                    calendar_name=cal_summary,
                    google_event_id=gid_str,
                    title=str(raw.get("summary") or "(No title)")[:255],
                    description=raw.get("description"),
                    location=raw.get("location"),
                    category="meeting",
                    start_at=start_at,
                    end_at=end_at,
                    is_all_day=is_all_day,
                    timezone=start_tz or tz_name,
                    status=ev_status,
                    recurrence_rule=recurrence_rule,
                    recurring_event_id=raw.get("recurringEventId"),
                    html_link=raw.get("htmlLink"),
                    etag=raw.get("etag"),
                    last_synced_at=datetime.now(timezone.utc),
                )
                db.add(existing)
            else:
                existing.title = str(raw.get("summary") or "(No title)")[:255]
                existing.description = raw.get("description")
                existing.location = raw.get("location")
                existing.start_at = start_at
                existing.end_at = end_at
                existing.is_all_day = is_all_day
                existing.timezone = start_tz or existing.timezone or tz_name
                existing.status = ev_status
                existing.recurrence_rule = recurrence_rule
                existing.recurring_event_id = raw.get("recurringEventId")
                existing.html_link = raw.get("htmlLink")
                existing.etag = raw.get("etag")
                existing.last_synced_at = datetime.now(timezone.utc)
            upserted += 1

        log.status = "completed"
        log.sync_token = new_sync_token or use_sync_token
        log.events_fetched = len(raw_events)
        log.events_upserted = upserted
        log.events_deleted = deleted
        log.completed_at = datetime.now(timezone.utc)
        record_audit_event(
            db,
            user_id=user.id,
            entity_type="calendar_sync",
            entity_id=log.id,
            action="calendar_sync_completed",
            details={"mode": log.sync_mode, "fetched": len(raw_events), "upserted": upserted},
        )
        db.commit()
        db.refresh(log)
        return log

    except (GoogleOAuthTokenRevokedError, GoogleCalendarApiError) as exc:
        log.status = "failed"
        log.error_message = str(exc)
        log.completed_at = datetime.now(timezone.utc)
        db.commit()
        db.refresh(log)
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc


def create_calendar_event_with_google(
    db: Session,
    user: User,
    *,
    title: str,
    start_at: datetime,
    end_at: datetime,
    description: str | None = None,
    location: str | None = None,
    category: str = "meeting",
    is_all_day: bool = False,
    tz_name: str | None = None,
    calendar_id: str = "primary",
    sync_to_google: bool = True,
    idempotency_key: str | None = None,
    reminder_minutes: list[int] | None = None,
    events_client: GoogleCalendarEventsClient | None = None,
    oauth_client: GoogleOAuthHttpClient | None = None,
) -> tuple[CalendarEvent, bool]:
    # Idempotency check prevents duplicate event creation in both LifeOS & Google Calendar
    if idempotency_key:
        existing = db.scalar(
            select(CalendarEvent).where(
                CalendarEvent.user_id == user.id,
                CalendarEvent.idempotency_key == idempotency_key,
            )
        )
        if existing is not None:
            return existing, True

    tz, normalized_tz = safe_zoneinfo(tz_name or user.timezone)
    start_utc = start_at.astimezone(timezone.utc) if start_at.tzinfo else start_at.replace(tzinfo=tz).astimezone(timezone.utc)
    end_utc = end_at.astimezone(timezone.utc) if end_at.tzinfo else end_at.replace(tzinfo=tz).astimezone(timezone.utc)
    if end_utc <= start_utc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Event end time must be after start time.")

    google_event_id: str | None = None
    html_link: str | None = None
    etag: str | None = None
    source = "local"
    last_synced_at: datetime | None = None

    if sync_to_google:
        integration = _get_connected_integration(db, user)
        token = _ensure_valid_access_token(
            db,
            integration,
            http_client=oauth_client or HttpxGoogleOAuthClient(),
        )
        client = events_client or HttpxGoogleCalendarEventsClient()
        body = _format_google_event_body(
            title=title.strip(),
            description=description,
            location=location,
            start_at=start_utc,
            end_at=end_utc,
            is_all_day=is_all_day,
            tz_name=normalized_tz,
            reminder_minutes=reminder_minutes,
        )
        try:
            created = client.create_event(access_token=token, calendar_id=calendar_id, body=body)
        except (GoogleOAuthTokenRevokedError, GoogleCalendarApiError) as exc:
            raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc
        google_event_id = str(created.get("id")) if created.get("id") else None
        html_link = created.get("htmlLink")
        etag = created.get("etag")
        source = "google_calendar"
        last_synced_at = datetime.now(timezone.utc)

    event = CalendarEvent(
        user_id=user.id,
        source=source,
        calendar_id=calendar_id,
        calendar_name=calendar_id,
        google_event_id=google_event_id,
        idempotency_key=idempotency_key,
        etag=etag,
        title=title.strip(),
        description=description,
        location=location,
        category=category,
        start_at=start_utc,
        end_at=end_utc,
        is_all_day=is_all_day,
        timezone=normalized_tz,
        status="confirmed",
        html_link=html_link,
        last_synced_at=last_synced_at,
    )
    db.add(event)
    db.flush()
    record_audit_event(
        db,
        user_id=user.id,
        entity_type="calendar_event",
        entity_id=event.id,
        action="calendar_event_created",
        details={"source": source, "google_event_id": google_event_id},
    )
    db.commit()
    db.refresh(event)
    return event, False


def update_calendar_event_with_google(
    db: Session,
    user: User,
    event_id: uuid.UUID,
    *,
    title: str | None = None,
    description: str | None = None,
    location: str | None = None,
    category: str | None = None,
    start_at: datetime | None = None,
    end_at: datetime | None = None,
    is_all_day: bool | None = None,
    tz_name: str | None = None,
    events_client: GoogleCalendarEventsClient | None = None,
    oauth_client: GoogleOAuthHttpClient | None = None,
) -> CalendarEvent:
    event = db.scalar(
        select(CalendarEvent).where(CalendarEvent.id == event_id, CalendarEvent.user_id == user.id)
    )
    if event is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Calendar event not found.")

    tz, normalized_tz = safe_zoneinfo(tz_name or event.timezone or user.timezone)
    if title is not None:
        event.title = title.strip()
    if description is not None:
        event.description = description
    if location is not None:
        event.location = location
    if category is not None:
        event.category = category
    if is_all_day is not None:
        event.is_all_day = is_all_day
    if start_at is not None:
        event.start_at = start_at.astimezone(timezone.utc) if start_at.tzinfo else start_at.replace(tzinfo=tz).astimezone(timezone.utc)
    if end_at is not None:
        event.end_at = end_at.astimezone(timezone.utc) if end_at.tzinfo else end_at.replace(tzinfo=tz).astimezone(timezone.utc)
    event.timezone = normalized_tz

    if event.end_at <= event.start_at:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Event end time must be after start time.")

    if event.source == "google_calendar" and event.google_event_id:
        integration = _get_connected_integration(db, user)
        token = _ensure_valid_access_token(
            db,
            integration,
            http_client=oauth_client or HttpxGoogleOAuthClient(),
        )
        client = events_client or HttpxGoogleCalendarEventsClient()
        body = _format_google_event_body(
            title=event.title,
            description=event.description,
            location=event.location,
            start_at=event.start_at,
            end_at=event.end_at,
            is_all_day=event.is_all_day,
            tz_name=event.timezone,
        )
        try:
            updated = client.update_event(
                access_token=token,
                calendar_id=event.calendar_id,
                event_id=event.google_event_id,
                body=body,
            )
        except (GoogleOAuthTokenRevokedError, GoogleCalendarApiError) as exc:
            raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc
        event.etag = updated.get("etag") or event.etag
        event.html_link = updated.get("htmlLink") or event.html_link
        event.last_synced_at = datetime.now(timezone.utc)

    record_audit_event(
        db,
        user_id=user.id,
        entity_type="calendar_event",
        entity_id=event.id,
        action="calendar_event_updated",
        details={"source": event.source},
    )
    db.commit()
    db.refresh(event)
    return event


def delete_calendar_event_with_google(
    db: Session,
    user: User,
    event_id: uuid.UUID,
    *,
    events_client: GoogleCalendarEventsClient | None = None,
    oauth_client: GoogleOAuthHttpClient | None = None,
) -> None:
    event = db.scalar(
        select(CalendarEvent).where(CalendarEvent.id == event_id, CalendarEvent.user_id == user.id)
    )
    if event is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Calendar event not found.")

    if event.source == "google_calendar" and event.google_event_id:
        integration = _get_connected_integration(db, user)
        token = _ensure_valid_access_token(
            db,
            integration,
            http_client=oauth_client or HttpxGoogleOAuthClient(),
        )
        client = events_client or HttpxGoogleCalendarEventsClient()
        try:
            client.delete_event(
                access_token=token,
                calendar_id=event.calendar_id,
                event_id=event.google_event_id,
            )
        except (GoogleOAuthTokenRevokedError, GoogleCalendarApiError) as exc:
            raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc

    record_audit_event(
        db,
        user_id=user.id,
        entity_type="calendar_event",
        entity_id=event.id,
        action="calendar_event_deleted",
        details={"google_event_id": event.google_event_id},
    )
    db.delete(event)
    db.commit()


def link_and_sync_task_to_google_calendar(
    db: Session,
    user: User,
    task: "Any",
    *,
    duration_minutes: int = 60,
    reminder_minutes: list[int] | None = None,
    events_client: GoogleCalendarEventsClient | None = None,
    oauth_client: GoogleOAuthHttpClient | None = None,
) -> bool:
    """Safely link a LifeOS task to Google Calendar without risking task loss on failure."""
    if task.due_at is None and task.scheduled_start_at is None:
        return False

    start_at = task.scheduled_start_at or task.due_at
    end_at = task.scheduled_end_at or (start_at + timedelta(minutes=max(15, duration_minutes)))
    idem_key = f"task-link:{task.id}"

    try:
        event, _ = create_calendar_event_with_google(
            db,
            user,
            title=task.title,
            description=task.description,
            category=getattr(task, "category", "general") or "general",
            start_at=start_at,
            end_at=end_at,
            tz_name=task.timezone,
            sync_to_google=True,
            idempotency_key=idem_key,
            reminder_minutes=reminder_minutes,
            events_client=events_client,
            oauth_client=oauth_client,
        )
        task.linked_calendar_event_id = event.id
        task.google_event_id = event.google_event_id
        task.sync_status = "synced"
        db.commit()
        db.refresh(task)
        return True
    except (HTTPException, GoogleOAuthTokenRevokedError, GoogleCalendarApiError) as exc:
        logger.warning("Task %s Google Calendar sync deferred: %s", task.id, exc)
        task.sync_status = "sync_failed"
        db.commit()
        db.refresh(task)
        return False
