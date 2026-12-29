from __future__ import annotations

import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, selectinload

from app.config import get_settings
from app.database import get_db
from app.models import Conversation, ConversationSegment, ExtractedItem, ExtractionRun, User
from app.schemas import (
    ConversationCreateRequest,
    ConversationDetailResponse,
    ConversationSummaryResponse,
    ExtractionRunResponse,
)
from app.security import enforce_rate_limit, get_current_user
from app.services.audit import record_audit_event
from app.services.date_resolver import safe_zoneinfo
from app.services.transcript_parser import parse_transcript_segments
from app.worker.tasks import extract_conversation_task

router = APIRouter(prefix="/api/v1/conversations", tags=["conversations"])
settings = get_settings()


@router.post("", response_model=ConversationDetailResponse, status_code=status.HTTP_201_CREATED)
def import_conversation(
    payload: ConversationCreateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ConversationDetailResponse:
    if len(payload.raw_transcript) > settings.max_transcript_chars:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"Transcript exceeds maximum size of {settings.max_transcript_chars} characters.",
        )

    tz, tz_name = safe_zoneinfo(payload.source_timezone or current_user.timezone)
    recorded_at_utc = None
    if payload.recorded_at is not None:
        recorded_at_utc = (
            payload.recorded_at.astimezone(timezone.utc)
            if payload.recorded_at.tzinfo is not None
            else payload.recorded_at.replace(tzinfo=tz).astimezone(timezone.utc)
        )

    conversation = Conversation(
        user_id=current_user.id,
        title=payload.title,
        source=payload.source,
        raw_transcript=payload.raw_transcript,
        recorded_at=recorded_at_utc,
        source_timezone=tz_name,
    )
    db.add(conversation)
    db.flush()

    parsed = parse_transcript_segments(payload.raw_transcript)
    for seg in parsed:
        db.add(
            ConversationSegment(
                conversation_id=conversation.id,
                user_id=current_user.id,
                sequence_index=seg.sequence_index,
                speaker=seg.speaker,
                text=seg.text,
                start_offset_seconds=seg.start_offset_seconds,
            )
        )

    record_audit_event(
        db,
        user_id=current_user.id,
        entity_type="conversation",
        entity_id=conversation.id,
        action="conversation_imported",
        details={"source": payload.source, "segment_count": len(parsed)},
    )
    db.commit()

    loaded = db.scalar(
        select(Conversation)
        .options(
            selectinload(Conversation.segments),
            selectinload(Conversation.extraction_runs),
        )
        .where(Conversation.id == conversation.id, Conversation.user_id == current_user.id)
    )
    return ConversationDetailResponse.model_validate(loaded)


@router.get("", response_model=list[ConversationSummaryResponse])
def list_conversations(
    q: str | None = Query(default=None, max_length=200),
    source: str | None = Query(default=None, max_length=64),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[ConversationSummaryResponse]:
    stmt = select(Conversation).where(Conversation.user_id == current_user.id)
    if q and q.strip():
        pattern = f"%{q.strip()}%"
        stmt = stmt.where(
            or_(
                Conversation.title.ilike(pattern),
                Conversation.raw_transcript.ilike(pattern),
            )
        )
    if source and source.strip():
        stmt = stmt.where(Conversation.source == source.strip())
    stmt = stmt.order_by(Conversation.created_at.desc())

    conversations = list(db.scalars(stmt))
    if not conversations:
        return []

    conv_ids = [c.id for c in conversations]

    seg_counts = dict(
        db.execute(
            select(ConversationSegment.conversation_id, func.count(ConversationSegment.id))
            .where(ConversationSegment.conversation_id.in_(conv_ids))
            .group_by(ConversationSegment.conversation_id)
        ).all()
    )

    pending_counts = dict(
        db.execute(
            select(ExtractedItem.conversation_id, func.count(ExtractedItem.id))
            .where(
                ExtractedItem.conversation_id.in_(conv_ids),
                ExtractedItem.user_id == current_user.id,
                ExtractedItem.approval_status == "pending",
            )
            .group_by(ExtractedItem.conversation_id)
        ).all()
    )

    runs = list(
        db.scalars(
            select(ExtractionRun)
            .where(
                ExtractionRun.conversation_id.in_(conv_ids),
                ExtractionRun.user_id == current_user.id,
            )
            .order_by(ExtractionRun.created_at.desc())
        )
    )
    latest_run_by_conv: dict[uuid.UUID, str] = {}
    for run in runs:
        if run.conversation_id not in latest_run_by_conv:
            latest_run_by_conv[run.conversation_id] = run.status

    return [
        ConversationSummaryResponse(
            id=c.id,
            title=c.title,
            source=c.source,
            recorded_at=c.recorded_at,
            source_timezone=c.source_timezone,
            created_at=c.created_at,
            segment_count=int(seg_counts.get(c.id, 0)),
            latest_run_status=latest_run_by_conv.get(c.id),  # type: ignore[arg-type]
            pending_proposal_count=int(pending_counts.get(c.id, 0)),
        )
        for c in conversations
    ]


@router.get("/{conversation_id}", response_model=ConversationDetailResponse)
def get_conversation(
    conversation_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ConversationDetailResponse:
    conversation = db.scalar(
        select(Conversation)
        .options(
            selectinload(Conversation.segments),
            selectinload(Conversation.extraction_runs),
        )
        .where(Conversation.id == conversation_id, Conversation.user_id == current_user.id)
    )
    if conversation is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Conversation not found.")
    return ConversationDetailResponse.model_validate(conversation)


@router.delete("/{conversation_id}", status_code=status.HTTP_204_NO_CONTENT, response_class=Response)
def delete_conversation(
    conversation_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    conversation = db.scalar(
        select(Conversation).where(Conversation.id == conversation_id, Conversation.user_id == current_user.id)
    )
    if conversation is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Conversation not found.")
    db.delete(conversation)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/{conversation_id}/extract",
    response_model=ExtractionRunResponse,
    status_code=status.HTTP_202_ACCEPTED,
    dependencies=[Depends(enforce_rate_limit("extract", settings.rate_limit_extract_per_minute))],
)
def trigger_extraction(
    conversation_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ExtractionRunResponse:
    conversation = db.scalar(
        select(Conversation).where(Conversation.id == conversation_id, Conversation.user_id == current_user.id)
    )
    if conversation is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Conversation not found.")

    active_run = db.scalar(
        select(ExtractionRun).where(
            ExtractionRun.conversation_id == conversation.id,
            ExtractionRun.user_id == current_user.id,
            ExtractionRun.status.in_(["queued", "running"]),
        )
    )
    if active_run is not None:
        return ExtractionRunResponse.model_validate(active_run)

    run = ExtractionRun(
        conversation_id=conversation.id,
        user_id=current_user.id,
        status="queued",
        model_name=settings.gemini_model,
        prompt_version="v1",
    )
    db.add(run)
    db.flush()
    record_audit_event(
        db,
        user_id=current_user.id,
        entity_type="extraction_run",
        entity_id=run.id,
        action="extraction_queued",
        details={"conversation_id": str(conversation.id)},
    )
    db.commit()
    db.refresh(run)

    try:
        extract_conversation_task.delay(str(run.id))
    except Exception as exc:
        run.status = "failed"
        run.error_message = f"Failed to enqueue extraction job: {type(exc).__name__}"
        run.completed_at = datetime.now(timezone.utc)
        db.commit()
        db.refresh(run)

    db.refresh(run)
    return ExtractionRunResponse.model_validate(run)


@router.get("/{conversation_id}/runs/{run_id}", response_model=ExtractionRunResponse)
def get_extraction_run(
    conversation_id: uuid.UUID,
    run_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ExtractionRunResponse:
    run = db.scalar(
        select(ExtractionRun).where(
            ExtractionRun.id == run_id,
            ExtractionRun.conversation_id == conversation_id,
            ExtractionRun.user_id == current_user.id,
        )
    )
    if run is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Extraction run not found.")
    return ExtractionRunResponse.model_validate(run)
