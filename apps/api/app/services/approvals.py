from __future__ import annotations

import uuid
from datetime import datetime, timezone

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models import Approval, ExtractedItem, Task, User
from app.schemas import ProposalUpdateRequest
from app.services.audit import record_audit_event


def _get_user_proposal(db: Session, user: User, proposal_id: uuid.UUID) -> ExtractedItem:
    proposal = db.scalar(
        select(ExtractedItem).where(
            ExtractedItem.id == proposal_id,
            ExtractedItem.user_id == user.id,
        )
    )
    if proposal is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Proposal not found.")
    return proposal


def update_proposal(
    db: Session,
    user: User,
    proposal_id: uuid.UUID,
    payload: ProposalUpdateRequest,
) -> ExtractedItem:
    proposal = _get_user_proposal(db, user, proposal_id)
    if proposal.approval_status != "pending":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Cannot edit a proposal that is already {proposal.approval_status}.",
        )

    changes: dict[str, object] = {}
    if payload.title is not None and payload.title.strip() != proposal.title:
        proposal.title = payload.title.strip()
        changes["title"] = proposal.title
    if payload.description is not None and payload.description != proposal.description:
        proposal.description = payload.description
        changes["description"] = proposal.description
    if payload.item_type is not None and payload.item_type != proposal.item_type:
        proposal.item_type = payload.item_type
        changes["item_type"] = proposal.item_type
    if payload.owner_type is not None and payload.owner_type != proposal.owner_type:
        proposal.owner_type = payload.owner_type
        changes["owner_type"] = proposal.owner_type
    if payload.owner_name is not None and payload.owner_name != proposal.owner_name:
        proposal.owner_name = payload.owner_name.strip() or None
        changes["owner_name"] = proposal.owner_name
    if payload.clear_due_at:
        proposal.due_at = None
        proposal.date_needs_review = False
        changes["due_at"] = None
    elif payload.due_at is not None:
        normalized = (
            payload.due_at.astimezone(timezone.utc)
            if payload.due_at.tzinfo is not None
            else payload.due_at.replace(tzinfo=timezone.utc)
        )
        proposal.due_at = normalized
        proposal.date_needs_review = False
        changes["due_at"] = normalized.isoformat()
    if payload.priority is not None and payload.priority != proposal.priority:
        proposal.priority = payload.priority
        changes["priority"] = proposal.priority
    if payload.ambiguity_notes is not None and payload.ambiguity_notes != proposal.ambiguity_notes:
        proposal.ambiguity_notes = payload.ambiguity_notes
        changes["ambiguity_notes"] = proposal.ambiguity_notes

    if changes:
        record_audit_event(
            db,
            user_id=user.id,
            entity_type="extracted_item",
            entity_id=proposal.id,
            action="proposal_edited",
            details={"edited_fields": changes},
        )
        db.commit()
        db.refresh(proposal)

    return proposal


def approve_proposal(
    db: Session,
    user: User,
    proposal_id: uuid.UUID,
) -> tuple[ExtractedItem, Task, bool]:
    """Transactionally and idempotently approve a proposal, creating exactly one Task."""
    proposal = _get_user_proposal(db, user, proposal_id)

    if proposal.approval_status == "rejected":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Rejected proposals cannot be approved.",
        )

    existing_task = db.scalar(
        select(Task).where(
            Task.source_extracted_item_id == proposal.id,
            Task.user_id == user.id,
        )
    )
    if proposal.approval_status == "approved" and existing_task is not None:
        return proposal, existing_task, True

    now = datetime.now(timezone.utc)
    proposal.approval_status = "approved"

    task = Task(
        user_id=user.id,
        title=proposal.title,
        description=proposal.description,
        task_type=proposal.item_type,
        status="todo",
        priority=proposal.priority,
        due_at=proposal.due_at,
        original_date_phrase=proposal.original_date_phrase,
        timezone=proposal.timezone,
        owner_name=proposal.owner_name,
        source_conversation_id=proposal.conversation_id,
        source_segment_id=proposal.source_segment_id,
        source_extracted_item_id=proposal.id,
        evidence_quote=proposal.evidence_quote,
    )
    approval = Approval(
        user_id=user.id,
        extracted_item_id=proposal.id,
        decision="approved",
        decided_at=now,
    )

    try:
        db.add(task)
        db.add(approval)
        db.flush()
        record_audit_event(
            db,
            user_id=user.id,
            entity_type="extracted_item",
            entity_id=proposal.id,
            action="proposal_approved",
            details={"task_id": str(task.id)},
        )
        db.commit()
        db.refresh(proposal)
        db.refresh(task)
        return proposal, task, False
    except IntegrityError:
        db.rollback()
        proposal = _get_user_proposal(db, user, proposal_id)
        existing_task = db.scalar(
            select(Task).where(
                Task.source_extracted_item_id == proposal.id,
                Task.user_id == user.id,
            )
        )
        if existing_task is not None:
            return proposal, existing_task, True
        raise


def reject_proposal(
    db: Session,
    user: User,
    proposal_id: uuid.UUID,
) -> tuple[ExtractedItem, bool]:
    """Transactionally and idempotently reject a proposal without creating any task."""
    proposal = _get_user_proposal(db, user, proposal_id)

    if proposal.approval_status == "approved":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Approved proposals cannot be rejected.",
        )

    if proposal.approval_status == "rejected":
        return proposal, True

    now = datetime.now(timezone.utc)
    proposal.approval_status = "rejected"
    approval = Approval(
        user_id=user.id,
        extracted_item_id=proposal.id,
        decision="rejected",
        decided_at=now,
    )
    try:
        db.add(approval)
        record_audit_event(
            db,
            user_id=user.id,
            entity_type="extracted_item",
            entity_id=proposal.id,
            action="proposal_rejected",
            details={"title": proposal.title},
        )
        db.commit()
        db.refresh(proposal)
        return proposal, False
    except IntegrityError:
        db.rollback()
        proposal = _get_user_proposal(db, user, proposal_id)
        return proposal, True
