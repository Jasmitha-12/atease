from __future__ import annotations

import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import Task, User
from app.schemas import TaskCreateRequest, TaskResponse, TaskUpdateRequest
from app.security import get_current_user
from app.services.audit import record_audit_event
from app.services.date_resolver import safe_zoneinfo
from app.services.notifications import (
    add_task_reminder,
    cancel_task_reminders,
    get_or_create_preferences,
    reconcile_task_reminders,
)

router = APIRouter(prefix="/api/v1/tasks", tags=["tasks"])


@router.get("", response_model=list[TaskResponse])
def list_tasks(
    task_status: str | None = Query(default=None, alias="status"),
    priority: str | None = Query(default=None),
    q: str | None = Query(default=None, max_length=200),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[TaskResponse]:
    stmt = select(Task).where(Task.user_id == current_user.id)
    if task_status and task_status != "all":
        stmt = stmt.where(Task.status == task_status)
    if priority and priority != "all":
        stmt = stmt.where(Task.priority == priority)
    if q and q.strip():
        pattern = f"%{q.strip()}%"
        stmt = stmt.where(
            or_(
                Task.title.ilike(pattern),
                Task.description.ilike(pattern),
                Task.evidence_quote.ilike(pattern),
            )
        )
    stmt = stmt.order_by(Task.due_at.asc().nulls_last(), Task.created_at.desc())
    tasks = list(db.scalars(stmt))
    return [TaskResponse.model_validate(t) for t in tasks]


@router.post("", response_model=TaskResponse, status_code=status.HTTP_201_CREATED)
def create_task(
    payload: TaskCreateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> TaskResponse:
    _, tz_name = safe_zoneinfo(payload.timezone or current_user.timezone)
    due_at_utc = None
    if payload.due_at is not None:
        due_at_utc = (
            payload.due_at.astimezone(timezone.utc)
            if payload.due_at.tzinfo is not None
            else payload.due_at.replace(tzinfo=timezone.utc)
        )

    task = Task(
        user_id=current_user.id,
        title=payload.title.strip(),
        description=payload.description,
        task_type=payload.task_type,
        status="todo",
        priority=payload.priority,
        category=payload.category,
        source=payload.source,
        due_at=due_at_utc,
        scheduled_start_at=payload.scheduled_start_at,
        scheduled_end_at=payload.scheduled_end_at,
        reminders_enabled=payload.reminders_enabled,
        timezone=tz_name,
    )
    db.add(task)
    db.flush()
    if task.due_at is not None and task.reminders_enabled:
        prefs = get_or_create_preferences(db, current_user.id)
        add_task_reminder(
            db,
            user_id=current_user.id,
            task=task,
            offset_minutes=prefs.default_reminder_minutes,
        )
    record_audit_event(
        db,
        user_id=current_user.id,
        entity_type="task",
        entity_id=task.id,
        action="task_created_manual",
        details={"title": task.title},
    )
    db.commit()
    db.refresh(task)
    return TaskResponse.model_validate(task)


@router.patch("/{task_id}", response_model=TaskResponse)
def update_task(
    task_id: uuid.UUID,
    payload: TaskUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> TaskResponse:
    task = db.scalar(select(Task).where(Task.id == task_id, Task.user_id == current_user.id))
    if task is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Task not found.")

    changes: dict[str, object] = {}
    if payload.title is not None:
        task.title = payload.title.strip()
        changes["title"] = task.title
    if payload.description is not None:
        task.description = payload.description
        changes["description"] = task.description
    if payload.priority is not None:
        task.priority = payload.priority
        changes["priority"] = task.priority
    if payload.category is not None:
        task.category = payload.category
        changes["category"] = task.category
    if payload.reminders_enabled is not None:
        task.reminders_enabled = payload.reminders_enabled
        changes["reminders_enabled"] = task.reminders_enabled
    if payload.scheduled_start_at is not None:
        task.scheduled_start_at = payload.scheduled_start_at
    if payload.scheduled_end_at is not None:
        task.scheduled_end_at = payload.scheduled_end_at
    if payload.status is not None and payload.status != task.status:
        task.status = payload.status
        task.completed_at = datetime.now(timezone.utc) if payload.status == "done" else None
        changes["status"] = payload.status
    if payload.clear_due_at:
        task.due_at = None
        changes["due_at"] = None
    elif payload.due_at is not None:
        task.due_at = (
            payload.due_at.astimezone(timezone.utc)
            if payload.due_at.tzinfo is not None
            else payload.due_at.replace(tzinfo=timezone.utc)
        )
        changes["due_at"] = task.due_at.isoformat()

    if changes:
        reconcile_task_reminders(db, user_id=current_user.id, task=task)
        record_audit_event(
            db,
            user_id=current_user.id,
            entity_type="task",
            entity_id=task.id,
            action="task_updated",
            details=changes,
        )
        db.commit()
        db.refresh(task)

    return TaskResponse.model_validate(task)


@router.delete("/{task_id}", status_code=status.HTTP_204_NO_CONTENT, response_class=Response)
def delete_task(
    task_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    task = db.scalar(select(Task).where(Task.id == task_id, Task.user_id == current_user.id))
    if task is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Task not found.")
    cancel_task_reminders(db, user_id=current_user.id, task_id=task.id)
    db.delete(task)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
