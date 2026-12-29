from __future__ import annotations

import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import CalendarEvent, CalendarSyncLog, Task, User
from app.routers.google_calendar import get_google_http_client
from app.schemas import (
    CalendarEventActionResponse,
    CalendarEventCreateRequest,
    CalendarEventResponse,
    CalendarEventUpdateRequest,
    CalendarListItemResponse,
    CalendarSyncLogResponse,
    CalendarSyncRequest,
    TaskResponse,
    UnifiedCalendarResponse,
)
from app.security import get_current_user
from app.services.google_calendar_oauth import GoogleOAuthHttpClient
from app.services.google_calendar_sync import (
    GoogleCalendarEventsClient,
    HttpxGoogleCalendarEventsClient,
    create_calendar_event_with_google,
    delete_calendar_event_with_google,
    list_user_google_calendars,
    sync_google_calendar_events,
    update_calendar_event_with_google,
)

router = APIRouter(prefix="/api/v1/calendar", tags=["calendar"])


def get_google_events_client() -> GoogleCalendarEventsClient:
    return HttpxGoogleCalendarEventsClient()


@router.get("/calendars", response_model=list[CalendarListItemResponse])
def list_calendars(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    events_client: GoogleCalendarEventsClient = Depends(get_google_events_client),
    oauth_client: GoogleOAuthHttpClient = Depends(get_google_http_client),
) -> list[CalendarListItemResponse]:
    try:
        items = list_user_google_calendars(
            db,
            current_user,
            events_client=events_client,
            oauth_client=oauth_client,
        )
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc

    return [
        CalendarListItemResponse(
            id=c.id,
            summary=c.summary,
            primary=c.primary,
            time_zone=c.time_zone,
            access_role=c.access_role,
            background_color=c.background_color,
        )
        for c in items
    ]


@router.get("/events", response_model=UnifiedCalendarResponse)
def list_unified_calendar(
    start: datetime | None = Query(default=None),
    end: datetime | None = Query(default=None),
    calendar_id: str | None = Query(default=None),
    category: str | None = Query(default=None),
    q: str | None = Query(default=None, max_length=200),
    include_cancelled: bool = Query(default=False),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> UnifiedCalendarResponse:
    ev_stmt = select(CalendarEvent).where(CalendarEvent.user_id == current_user.id)
    if not include_cancelled:
        ev_stmt = ev_stmt.where(CalendarEvent.status != "cancelled")
    if start is not None:
        start_utc = start.astimezone(timezone.utc) if start.tzinfo else start.replace(tzinfo=timezone.utc)
        ev_stmt = ev_stmt.where(CalendarEvent.end_at >= start_utc)
    if end is not None:
        end_utc = end.astimezone(timezone.utc) if end.tzinfo else end.replace(tzinfo=timezone.utc)
        ev_stmt = ev_stmt.where(CalendarEvent.start_at <= end_utc)
    if calendar_id and calendar_id != "all":
        ev_stmt = ev_stmt.where(CalendarEvent.calendar_id == calendar_id)
    if category and category != "all":
        ev_stmt = ev_stmt.where(CalendarEvent.category == category)
    if q and q.strip():
        pattern = f"%{q.strip()}%"
        ev_stmt = ev_stmt.where(
            or_(
                CalendarEvent.title.ilike(pattern),
                CalendarEvent.description.ilike(pattern),
                CalendarEvent.location.ilike(pattern),
            )
        )
    ev_stmt = ev_stmt.order_by(CalendarEvent.start_at.asc())
    events = list(db.scalars(ev_stmt))

    # Tasks with deadlines only — never invent dates for undated tasks!
    task_stmt = select(Task).where(
        Task.user_id == current_user.id,
        Task.due_at.is_not(None),
        Task.status != "cancelled",
    )
    if start is not None:
        start_utc = start.astimezone(timezone.utc) if start.tzinfo else start.replace(tzinfo=timezone.utc)
        task_stmt = task_stmt.where(Task.due_at >= start_utc)
    if end is not None:
        end_utc = end.astimezone(timezone.utc) if end.tzinfo else end.replace(tzinfo=timezone.utc)
        task_stmt = task_stmt.where(Task.due_at <= end_utc)
    if q and q.strip():
        pattern = f"%{q.strip()}%"
        task_stmt = task_stmt.where(
            or_(
                Task.title.ilike(pattern),
                Task.description.ilike(pattern),
            )
        )
    task_stmt = task_stmt.order_by(Task.due_at.asc())
    tasks = list(db.scalars(task_stmt))

    last_sync = db.scalar(
        select(CalendarSyncLog)
        .where(CalendarSyncLog.user_id == current_user.id)
        .order_by(CalendarSyncLog.started_at.desc())
    )

    return UnifiedCalendarResponse(
        events=[CalendarEventResponse.model_validate(e) for e in events],
        task_deadlines=[TaskResponse.model_validate(t) for t in tasks],
        last_sync=CalendarSyncLogResponse.model_validate(last_sync) if last_sync else None,
    )


@router.get("/events/{event_id}", response_model=CalendarEventResponse)
def get_event(
    event_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> CalendarEventResponse:
    event = db.scalar(
        select(CalendarEvent).where(CalendarEvent.id == event_id, CalendarEvent.user_id == current_user.id)
    )
    if event is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Calendar event not found.")
    return CalendarEventResponse.model_validate(event)


@router.post("/events", response_model=CalendarEventActionResponse, status_code=status.HTTP_201_CREATED)
def create_event(
    payload: CalendarEventCreateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    events_client: GoogleCalendarEventsClient = Depends(get_google_events_client),
    oauth_client: GoogleOAuthHttpClient = Depends(get_google_http_client),
) -> CalendarEventActionResponse:
    event, already_existed = create_calendar_event_with_google(
        db,
        current_user,
        title=payload.title,
        start_at=payload.start_at,
        end_at=payload.end_at,
        description=payload.description,
        location=payload.location,
        category=payload.category,
        is_all_day=payload.is_all_day,
        tz_name=payload.timezone,
        calendar_id=payload.calendar_id,
        sync_to_google=payload.sync_to_google,
        idempotency_key=payload.idempotency_key,
        events_client=events_client,
        oauth_client=oauth_client,
    )
    return CalendarEventActionResponse(
        event=CalendarEventResponse.model_validate(event),
        already_existed=already_existed,
    )


@router.patch("/events/{event_id}", response_model=CalendarEventResponse)
def update_event(
    event_id: uuid.UUID,
    payload: CalendarEventUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    events_client: GoogleCalendarEventsClient = Depends(get_google_events_client),
    oauth_client: GoogleOAuthHttpClient = Depends(get_google_http_client),
) -> CalendarEventResponse:
    updated = update_calendar_event_with_google(
        db,
        current_user,
        event_id,
        title=payload.title,
        description=payload.description,
        location=payload.location,
        category=payload.category,
        start_at=payload.start_at,
        end_at=payload.end_at,
        is_all_day=payload.is_all_day,
        tz_name=payload.timezone,
        events_client=events_client,
        oauth_client=oauth_client,
    )
    return CalendarEventResponse.model_validate(updated)


@router.delete("/events/{event_id}", status_code=status.HTTP_204_NO_CONTENT, response_class=Response)
def delete_event(
    event_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    events_client: GoogleCalendarEventsClient = Depends(get_google_events_client),
    oauth_client: GoogleOAuthHttpClient = Depends(get_google_http_client),
) -> Response:
    delete_calendar_event_with_google(
        db,
        current_user,
        event_id,
        events_client=events_client,
        oauth_client=oauth_client,
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/sync", response_model=CalendarSyncLogResponse)
def sync_calendar(
    payload: CalendarSyncRequest = CalendarSyncRequest(),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    events_client: GoogleCalendarEventsClient = Depends(get_google_events_client),
    oauth_client: GoogleOAuthHttpClient = Depends(get_google_http_client),
) -> CalendarSyncLogResponse:
    log = sync_google_calendar_events(
        db,
        current_user,
        calendar_id=payload.calendar_id,
        time_min=payload.time_min,
        time_max=payload.time_max,
        force_full=payload.force_full,
        events_client=events_client,
        oauth_client=oauth_client,
    )
    return CalendarSyncLogResponse.model_validate(log)


@router.get("/sync/status", response_model=CalendarSyncLogResponse | None)
def get_sync_status(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> CalendarSyncLogResponse | None:
    log = db.scalar(
        select(CalendarSyncLog)
        .where(CalendarSyncLog.user_id == current_user.id)
        .order_by(CalendarSyncLog.started_at.desc())
    )
    return CalendarSyncLogResponse.model_validate(log) if log else None
