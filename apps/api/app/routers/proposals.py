from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.database import get_db
from app.models import ExtractedItem, User
from app.schemas import ApprovalActionResponse, ProposalResponse, ProposalUpdateRequest, TaskResponse
from app.security import get_current_user
from app.services.approvals import approve_proposal, reject_proposal, update_proposal

router = APIRouter(prefix="/api/v1/proposals", tags=["proposals"])


def _serialize_proposal(item: ExtractedItem) -> ProposalResponse:
    return ProposalResponse(
        id=item.id,
        conversation_id=item.conversation_id,
        conversation_title=item.conversation.title if item.conversation else None,
        extraction_run_id=item.extraction_run_id,
        source_segment_id=item.source_segment_id,
        item_type=item.item_type,  # type: ignore[arg-type]
        title=item.title,
        description=item.description,
        owner_type=item.owner_type,  # type: ignore[arg-type]
        owner_name=item.owner_name,
        speaker_name=item.speaker_name,
        due_at=item.due_at,
        original_date_phrase=item.original_date_phrase,
        timezone=item.timezone,
        date_needs_review=item.date_needs_review,
        priority=item.priority,  # type: ignore[arg-type]
        priority_rationale=item.priority_rationale,
        confidence=item.confidence,
        evidence_quote=item.evidence_quote,
        ambiguity_notes=item.ambiguity_notes,
        approval_status=item.approval_status,  # type: ignore[arg-type]
        created_at=item.created_at,
        updated_at=item.updated_at,
    )


@router.get("", response_model=list[ProposalResponse])
def list_proposals(
    approval_status: str = Query(default="pending", alias="status"),
    conversation_id: uuid.UUID | None = Query(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[ProposalResponse]:
    stmt = (
        select(ExtractedItem)
        .options(selectinload(ExtractedItem.conversation))
        .where(ExtractedItem.user_id == current_user.id)
    )
    if approval_status != "all":
        stmt = stmt.where(ExtractedItem.approval_status == approval_status)
    if conversation_id is not None:
        stmt = stmt.where(ExtractedItem.conversation_id == conversation_id)
    stmt = stmt.order_by(ExtractedItem.created_at.desc())

    items = list(db.scalars(stmt))
    return [_serialize_proposal(item) for item in items]


@router.get("/{proposal_id}", response_model=ProposalResponse)
def get_proposal(
    proposal_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ProposalResponse:
    item = db.scalar(
        select(ExtractedItem)
        .options(selectinload(ExtractedItem.conversation))
        .where(ExtractedItem.id == proposal_id, ExtractedItem.user_id == current_user.id)
    )
    if item is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Proposal not found.")
    return _serialize_proposal(item)


@router.patch("/{proposal_id}", response_model=ProposalResponse)
def edit_proposal(
    proposal_id: uuid.UUID,
    payload: ProposalUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ProposalResponse:
    updated = update_proposal(db, current_user, proposal_id, payload)
    loaded = db.scalar(
        select(ExtractedItem)
        .options(selectinload(ExtractedItem.conversation))
        .where(ExtractedItem.id == updated.id, ExtractedItem.user_id == current_user.id)
    )
    return _serialize_proposal(loaded or updated)


@router.post("/{proposal_id}/approve", response_model=ApprovalActionResponse)
def approve(
    proposal_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ApprovalActionResponse:
    proposal, task, already_processed = approve_proposal(db, current_user, proposal_id)
    loaded = db.scalar(
        select(ExtractedItem)
        .options(selectinload(ExtractedItem.conversation))
        .where(ExtractedItem.id == proposal.id, ExtractedItem.user_id == current_user.id)
    )
    return ApprovalActionResponse(
        proposal=_serialize_proposal(loaded or proposal),
        task=TaskResponse.model_validate(task),
        already_processed=already_processed,
    )


@router.post("/{proposal_id}/reject", response_model=ApprovalActionResponse)
def reject(
    proposal_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ApprovalActionResponse:
    proposal, already_processed = reject_proposal(db, current_user, proposal_id)
    loaded = db.scalar(
        select(ExtractedItem)
        .options(selectinload(ExtractedItem.conversation))
        .where(ExtractedItem.id == proposal.id, ExtractedItem.user_id == current_user.id)
    )
    return ApprovalActionResponse(
        proposal=_serialize_proposal(loaded or proposal),
        task=None,
        already_processed=already_processed,
    )
