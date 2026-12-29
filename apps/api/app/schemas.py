from __future__ import annotations

import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator

ItemType = Literal["task", "commitment", "meeting", "follow_up", "deadline", "waiting_on"]
OwnerType = Literal["user", "other", "unresolved"]
PriorityType = Literal["low", "medium", "high", "urgent"]
ApprovalStatus = Literal["pending", "approved", "rejected"]
TaskStatus = Literal["todo", "in_progress", "done", "cancelled"]
ExtractionRunStatus = Literal["queued", "running", "completed", "failed"]


# --- Auth ---
class RegisterRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)
    full_name: str = Field(min_length=1, max_length=120)
    timezone: str = Field(default="Asia/Kolkata", max_length=64)


class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)


class UserResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    email: str
    full_name: str
    timezone: str
    created_at: datetime


class AuthResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserResponse


class UpdateUserRequest(BaseModel):
    full_name: str | None = Field(default=None, min_length=1, max_length=120)
    timezone: str | None = Field(default=None, max_length=64)


# --- Conversations ---
class ConversationCreateRequest(BaseModel):
    title: str = Field(min_length=1, max_length=255)
    raw_transcript: str = Field(min_length=1, max_length=100_000)
    recorded_at: datetime | None = None
    source_timezone: str | None = Field(default=None, max_length=64)
    source: str = Field(default="manual", max_length=64)

    @field_validator("title", "raw_transcript")
    @classmethod
    def strip_non_empty(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Field cannot be blank")
        return cleaned


class ConversationSegmentResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    sequence_index: int
    speaker: str | None
    text: str
    start_offset_seconds: int | None


class ExtractionRunResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    conversation_id: uuid.UUID
    status: ExtractionRunStatus
    model_name: str | None
    prompt_version: str
    attempt_count: int
    error_message: str | None
    started_at: datetime | None
    completed_at: datetime | None
    created_at: datetime


class ConversationSummaryResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    title: str
    source: str
    recorded_at: datetime | None
    source_timezone: str | None
    created_at: datetime
    segment_count: int = 0
    latest_run_status: ExtractionRunStatus | None = None
    pending_proposal_count: int = 0


class ConversationDetailResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    title: str
    source: str
    raw_transcript: str
    recorded_at: datetime | None
    source_timezone: str | None
    created_at: datetime
    segments: list[ConversationSegmentResponse]
    extraction_runs: list[ExtractionRunResponse]


# --- Strict AI Extraction Contract ---
class RawExtractedProposal(BaseModel):
    model_config = ConfigDict(extra="forbid")

    item_type: ItemType
    title: str = Field(min_length=2, max_length=255)
    description: str | None = Field(default=None, max_length=2000)
    owner_type: OwnerType
    owner_name: str | None = Field(default=None, max_length=120)
    speaker_name: str | None = Field(default=None, max_length=120)
    segment_index: int | None = Field(default=None, ge=0)
    due_at_iso: str | None = Field(default=None, max_length=64)
    original_date_phrase: str | None = Field(default=None, max_length=255)
    priority: PriorityType = "medium"
    priority_rationale: str | None = Field(default=None, max_length=500)
    confidence: float = Field(ge=0.0, le=1.0)
    evidence_quote: str = Field(min_length=3, max_length=1000)
    ambiguity_notes: str | None = Field(default=None, max_length=1000)
    is_hypothetical: bool = False
    reminder_offsets_minutes: list[int] | None = Field(default=None, max_length=5)
    reminders_enabled: bool | None = None
    category: str | None = Field(default=None, max_length=64)
    duration_minutes: int | None = Field(default=None, ge=5, le=1440)
    recurrence_rrule: str | None = Field(default=None, max_length=255)
    recurrence_time_of_day: str | None = Field(default=None, max_length=8)

    @field_validator("title", "evidence_quote")
    @classmethod
    def must_not_be_blank(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Cannot be blank")
        return cleaned


class RawExtractionPayload(BaseModel):
    model_config = ConfigDict(extra="forbid")

    proposals: list[RawExtractedProposal] = Field(default_factory=list, max_length=50)


# --- Proposals (Extracted Items) ---
class ProposalResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    conversation_id: uuid.UUID
    conversation_title: str | None = None
    extraction_run_id: uuid.UUID
    source_segment_id: uuid.UUID | None
    item_type: ItemType
    title: str
    description: str | None
    owner_type: OwnerType
    owner_name: str | None
    speaker_name: str | None
    due_at: datetime | None
    original_date_phrase: str | None
    timezone: str
    date_needs_review: bool
    priority: PriorityType
    priority_rationale: str | None
    confidence: float
    evidence_quote: str
    ambiguity_notes: str | None
    approval_status: ApprovalStatus
    created_at: datetime
    updated_at: datetime


class ProposalUpdateRequest(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=255)
    description: str | None = Field(default=None, max_length=2000)
    item_type: ItemType | None = None
    owner_type: OwnerType | None = None
    owner_name: str | None = Field(default=None, max_length=120)
    due_at: datetime | None = None
    clear_due_at: bool = False
    priority: PriorityType | None = None
    ambiguity_notes: str | None = Field(default=None, max_length=1000)


class ApprovalActionResponse(BaseModel):
    proposal: ProposalResponse
    task: "TaskResponse | None" = None
    already_processed: bool = False


# --- Tasks ---
class TaskCreateRequest(BaseModel):
    title: str = Field(min_length=1, max_length=255)
    description: str | None = Field(default=None, max_length=2000)
    task_type: ItemType = "task"
    priority: PriorityType = "medium"
    category: str = Field(default="general", max_length=64)
    source: str = Field(default="manual", max_length=32)
    due_at: datetime | None = None
    scheduled_start_at: datetime | None = None
    scheduled_end_at: datetime | None = None
    reminders_enabled: bool = True
    timezone: str = Field(default="Asia/Kolkata", max_length=64)


class TaskUpdateRequest(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=255)
    description: str | None = Field(default=None, max_length=2000)
    status: TaskStatus | None = None
    priority: PriorityType | None = None
    category: str | None = Field(default=None, max_length=64)
    due_at: datetime | None = None
    scheduled_start_at: datetime | None = None
    scheduled_end_at: datetime | None = None
    reminders_enabled: bool | None = None
    clear_due_at: bool = False


class TaskResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    title: str
    description: str | None
    task_type: str
    status: TaskStatus
    priority: PriorityType
    category: str = "general"
    source: str = "manual"
    due_at: datetime | None
    scheduled_start_at: datetime | None = None
    scheduled_end_at: datetime | None = None
    original_date_phrase: str | None
    timezone: str
    reminders_enabled: bool = True
    recurring_rule_id: uuid.UUID | None = None
    occurrence_date: str | None = None
    linked_calendar_event_id: uuid.UUID | None = None
    google_event_id: str | None = None
    sync_status: str = "local_only"
    owner_name: str | None
    source_conversation_id: uuid.UUID | None
    source_segment_id: uuid.UUID | None
    source_extracted_item_id: uuid.UUID | None
    evidence_quote: str | None
    completed_at: datetime | None
    created_at: datetime
    updated_at: datetime


# --- Dashboard ---
class DashboardSummaryResponse(BaseModel):
    total_conversations: int
    pending_proposals: int
    open_tasks: int
    completed_tasks: int
    overdue_tasks: int
    due_today_tasks: int
    due_tomorrow_tasks: int
    upcoming_tasks: list[TaskResponse]
    recent_proposals: list[ProposalResponse]


# --- Integrations ---
class IntegrationStatusResponse(BaseModel):
    provider: str
    display_name: str
    category: str
    status: Literal["available", "not_configured", "unavailable"]
    description: str
    phase: str
    details: str


# --- Voice Assistant (Phase 1.2) ---
class VoiceTranscribeResponse(BaseModel):
    transcript: str
    language: str
    provider: str
    model_name: str
    mime_type: str
    byte_size: int
    duration_seconds: float | None = None
    is_empty: bool = False


class VoiceTurnHistoryMessage(BaseModel):
    role: Literal["user", "assistant"]
    text: str = Field(min_length=1, max_length=4000)


class VoiceTurnRequest(BaseModel):
    transcript: str = Field(min_length=1, max_length=20_000)
    conversation_id: uuid.UUID | None = None
    recorded_at: datetime | None = None
    source_timezone: str | None = Field(default=None, max_length=64)
    history: list[VoiceTurnHistoryMessage] = Field(default_factory=list, max_length=20)
    auto_approve: bool = True

    @field_validator("transcript")
    @classmethod
    def transcript_not_blank(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Transcript cannot be blank")
        return cleaned


class RawTaskUpdateAction(BaseModel):
    model_config = ConfigDict(extra="forbid")

    task_id: str = Field(min_length=1, max_length=64)
    action: Literal["complete", "cancel", "delete"]
    reason: str | None = Field(default=None, max_length=255)


class RawVoiceTurnPayload(BaseModel):
    model_config = ConfigDict(extra="forbid")

    assistant_reply: str = Field(min_length=1, max_length=2000)
    needs_clarification: bool = False
    clarification_questions: list[str] = Field(default_factory=list, max_length=5)
    proposals: list[RawExtractedProposal] = Field(default_factory=list, max_length=20)
    task_updates: list[RawTaskUpdateAction] = Field(default_factory=list, max_length=10)


class VoiceTurnResponse(BaseModel):
    conversation_id: uuid.UUID
    extraction_run_id: uuid.UUID
    assistant_reply: str
    needs_clarification: bool
    clarification_questions: list[str]
    proposals: list[ProposalResponse]
    created_tasks: list[TaskResponse] = Field(default_factory=list)
    updated_tasks: list[TaskResponse] = Field(default_factory=list)


class VoiceSpeakRequest(BaseModel):
    text: str = Field(min_length=1, max_length=2000)

    @field_validator("text")
    @classmethod
    def text_not_blank(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Text cannot be blank")
        return cleaned


# --- Google Calendar OAuth (Phase 2A) ---
GoogleCalendarConnectionStatus = Literal[
    "not_configured",
    "ready_to_connect",
    "connected",
    "expired",
    "permission_denied",
    "error",
]


class GoogleCalendarConnectResponse(BaseModel):
    auth_url: str


class GoogleCalendarStatusResponse(BaseModel):
    provider: str = "google_calendar"
    configured: bool
    status: GoogleCalendarConnectionStatus
    connected_email: str | None = None
    primary_calendar_summary: str | None = None
    scopes: list[str] = Field(default_factory=list)
    last_checked_at: datetime | None = None
    last_error: str | None = None


# --- Unified Calendar (Phase 2B) ---
class CalendarListItemResponse(BaseModel):
    id: str
    summary: str
    primary: bool = False
    time_zone: str | None = None
    access_role: str | None = None
    background_color: str | None = None


class CalendarEventResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    source: str
    calendar_id: str
    calendar_name: str | None
    google_event_id: str | None
    title: str
    description: str | None
    location: str | None
    category: str
    start_at: datetime
    end_at: datetime
    is_all_day: bool
    timezone: str
    status: str
    recurrence_rule: str | None
    recurring_event_id: str | None
    html_link: str | None
    last_synced_at: datetime | None
    created_at: datetime
    updated_at: datetime


class CalendarEventCreateRequest(BaseModel):
    title: str = Field(min_length=1, max_length=255)
    description: str | None = Field(default=None, max_length=4000)
    location: str | None = Field(default=None, max_length=500)
    category: str = Field(default="meeting", max_length=64)
    start_at: datetime
    end_at: datetime
    is_all_day: bool = False
    timezone: str | None = Field(default=None, max_length=64)
    calendar_id: str = Field(default="primary", max_length=255)
    sync_to_google: bool = True
    idempotency_key: str | None = Field(default=None, max_length=128)


class CalendarEventUpdateRequest(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=255)
    description: str | None = Field(default=None, max_length=4000)
    location: str | None = Field(default=None, max_length=500)
    category: str | None = Field(default=None, max_length=64)
    start_at: datetime | None = None
    end_at: datetime | None = None
    is_all_day: bool | None = None
    timezone: str | None = Field(default=None, max_length=64)


class CalendarEventActionResponse(BaseModel):
    event: CalendarEventResponse
    already_existed: bool = False


class CalendarSyncRequest(BaseModel):
    calendar_id: str = Field(default="primary", max_length=255)
    time_min: datetime | None = None
    time_max: datetime | None = None
    force_full: bool = False


class CalendarSyncLogResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    calendar_id: str
    sync_mode: str
    status: str
    events_fetched: int
    events_upserted: int
    events_deleted: int
    error_message: str | None
    started_at: datetime
    completed_at: datetime | None


class UnifiedCalendarResponse(BaseModel):
    events: list[CalendarEventResponse]
    task_deadlines: list[TaskResponse]
    last_sync: CalendarSyncLogResponse | None = None


# --- Phase 2C: Reminders, Notifications, Recurrence & Briefing ---
class TaskReminderCreateRequest(BaseModel):
    offset_minutes: int = Field(default=60, ge=0, le=10_080)


class TaskReminderResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    task_id: uuid.UUID
    offset_minutes: int
    scheduled_for: datetime
    status: str
    attempts: int
    last_error: str | None
    delivered_at: datetime | None
    created_at: datetime


class NotificationPreferenceResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    default_reminder_minutes: int
    quiet_hours_enabled: bool
    quiet_hours_start: str
    quiet_hours_end: str
    urgent_bypass_quiet_hours: bool
    daily_briefing_enabled: bool
    daily_briefing_time: str
    motivational_enabled: bool
    auto_sync_deadlines_to_google: bool = False
    keep_completed_task_events: bool = True


class NotificationPreferenceUpdateRequest(BaseModel):
    default_reminder_minutes: int | None = Field(default=None, ge=0, le=10_080)
    quiet_hours_enabled: bool | None = None
    quiet_hours_start: str | None = Field(default=None, max_length=8)
    quiet_hours_end: str | None = Field(default=None, max_length=8)
    urgent_bypass_quiet_hours: bool | None = None
    daily_briefing_enabled: bool | None = None
    daily_briefing_time: str | None = Field(default=None, max_length=8)
    motivational_enabled: bool | None = None
    auto_sync_deadlines_to_google: bool | None = None
    keep_completed_task_events: bool | None = None


class NotificationResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    title: str
    body: str
    category: str
    status: str
    task_id: uuid.UUID | None
    reminder_id: uuid.UUID | None
    snoozed_until: datetime | None
    delivery_channel: str
    delivery_status: str
    created_at: datetime
    read_at: datetime | None


class NotificationSnoozeRequest(BaseModel):
    minutes: int = Field(default=15, ge=1, le=10_080)


class RecurringTaskRuleCreateRequest(BaseModel):
    title: str = Field(min_length=1, max_length=255)
    description: str | None = Field(default=None, max_length=2000)
    priority: PriorityType = "medium"
    category: str = Field(default="general", max_length=64)
    rrule: str = Field(min_length=4, max_length=255)
    time_of_day: str = Field(default="09:00", max_length=8)
    timezone: str = Field(default="Asia/Kolkata", max_length=64)
    start_date: str = Field(min_length=10, max_length=16)
    end_date: str | None = Field(default=None, max_length=16)
    max_occurrences: int | None = Field(default=None, ge=1, le=365)


class RecurringTaskRuleUpdateRequest(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=255)
    description: str | None = Field(default=None, max_length=2000)
    priority: PriorityType | None = None
    category: str | None = Field(default=None, max_length=64)
    rrule: str | None = Field(default=None, max_length=255)
    time_of_day: str | None = Field(default=None, max_length=8)
    end_date: str | None = Field(default=None, max_length=16)
    is_paused: bool | None = None


class RecurringTaskRuleResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    title: str
    description: str | None
    priority: PriorityType
    category: str
    rrule: str
    time_of_day: str
    timezone: str
    start_date: str
    end_date: str | None
    max_occurrences: int | None
    is_paused: bool
    skipped_dates_json: list[str] | None
    created_at: datetime
    updated_at: datetime


class RecurringSkipRequest(BaseModel):
    date: str = Field(min_length=10, max_length=16)


class DailyBriefingResponse(BaseModel):
    generated_at: datetime
    timezone: str
    summary: str
    today_tasks_count: int
    today_events_count: int
    overdue_tasks_count: int
    tomorrow_deadlines_count: int
    tomorrow_events_count: int
    top_priority_title: str | None


class PushSubscriptionCreateRequest(BaseModel):
    endpoint: str = Field(min_length=10, max_length=2000)
    p256dh: str = Field(min_length=10, max_length=500)
    auth: str = Field(min_length=8, max_length=255)
    user_agent: str | None = Field(default=None, max_length=255)


class PushSubscriptionResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    endpoint: str
    user_agent: str | None
    is_active: bool
    last_error: str | None
    created_at: datetime


class VapidPublicKeyResponse(BaseModel):
    configured: bool
    public_key: str | None = None


# --- Phase M5: Native Mobile Push (FCM) ---
class DeviceTokenCreateRequest(BaseModel):
    fcm_token: str = Field(min_length=20, max_length=4096)
    platform: Literal["android", "ios"]
    device_name: str | None = Field(default=None, max_length=120)
    app_version: str | None = Field(default=None, max_length=32)

    @field_validator("fcm_token")
    @classmethod
    def token_not_blank(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned or len(cleaned) < 20:
            raise ValueError("A valid FCM registration token is required.")
        return cleaned


class DeviceTokenUpdateRequest(BaseModel):
    fcm_token: str | None = Field(default=None, min_length=20, max_length=4096)
    device_name: str | None = Field(default=None, max_length=120)
    app_version: str | None = Field(default=None, max_length=32)
    is_active: bool | None = None


class DeviceTokenResponse(BaseModel):
    id: uuid.UUID
    platform: str
    device_name: str | None
    app_version: str | None
    token_suffix: str
    is_active: bool
    last_seen_at: datetime
    last_error: str | None
    created_at: datetime
    updated_at: datetime
