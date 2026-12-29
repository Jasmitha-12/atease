from __future__ import annotations

from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends
from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from app.database import get_db
from app.models import Conversation, ExtractedItem, Task, User
from app.routers.proposals import _serialize_proposal
from app.schemas import DashboardSummaryResponse, TaskResponse
from app.security import get_current_user
from app.services.date_resolver import safe_zoneinfo

router = APIRouter(prefix="/api/v1/dashboard", tags=["dashboard"])


@router.get("/summary", response_model=DashboardSummaryResponse)
def get_dashboard_summary(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> DashboardSummaryResponse:
    tz, _ = safe_zoneinfo(current_user.timezone)
    now_utc = datetime.now(timezone.utc)
    now_local = now_utc.astimezone(tz)
    today_date = now_local.date()
    tomorrow_date = (now_local + timedelta(days=1)).date()

    total_conversations = int(
        db.scalar(select(func.count(Conversation.id)).where(Conversation.user_id == current_user.id)) or 0
    )
    pending_proposals = int(
        db.scalar(
            select(func.count(ExtractedItem.id)).where(
                ExtractedItem.user_id == current_user.id,
                ExtractedItem.approval_status == "pending",
            )
        )
        or 0
    )

    all_tasks = list(
        db.scalars(
            select(Task)
            .where(Task.user_id == current_user.id)
            .order_by(Task.due_at.asc().nulls_last(), Task.created_at.desc())
        )
    )

    open_tasks = [t for t in all_tasks if t.status in ("todo", "in_progress")]
    completed_tasks = [t for t in all_tasks if t.status == "done"]

    overdue_count = 0
    due_today_count = 0
    due_tomorrow_count = 0
    for task in open_tasks:
        if task.due_at is None:
            continue
        due_utc = task.due_at if task.due_at.tzinfo is not None else task.due_at.replace(tzinfo=timezone.utc)
        due_local = due_utc.astimezone(tz)
        if due_utc < now_utc:
            overdue_count += 1
        if due_local.date() == today_date:
            due_today_count += 1
        elif due_local.date() == tomorrow_date:
            due_tomorrow_count += 1

    recent_pending = list(
        db.scalars(
            select(ExtractedItem)
            .options(selectinload(ExtractedItem.conversation))
            .where(
                ExtractedItem.user_id == current_user.id,
                ExtractedItem.approval_status == "pending",
            )
            .order_by(ExtractedItem.created_at.desc())
            .limit(5)
        )
    )

    return DashboardSummaryResponse(
        total_conversations=total_conversations,
        pending_proposals=pending_proposals,
        open_tasks=len(open_tasks),
        completed_tasks=len(completed_tasks),
        overdue_tasks=overdue_count,
        due_today_tasks=due_today_count,
        due_tomorrow_tasks=due_tomorrow_count,
        upcoming_tasks=[TaskResponse.model_validate(t) for t in open_tasks[:8]],
        recent_proposals=[_serialize_proposal(p) for p in recent_pending],
    )
