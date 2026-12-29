export type ItemType = "task" | "commitment" | "meeting" | "follow_up" | "deadline" | "waiting_on";
export type OwnerType = "user" | "other" | "unresolved";
export type PriorityType = "low" | "medium" | "high" | "urgent";
export type ApprovalStatus = "pending" | "approved" | "rejected";
export type TaskStatus = "todo" | "in_progress" | "done" | "cancelled";
export type ExtractionRunStatus = "queued" | "running" | "completed" | "failed";

export interface User {
  id: string;
  email: string;
  full_name: string;
  timezone: string;
  created_at: string;
}

export interface AuthResponse {
  access_token: string;
  token_type: string;
  user: User;
}

export interface ConversationSegment {
  id: string;
  sequence_index: number;
  speaker: string | null;
  text: string;
  start_offset_seconds: number | null;
}

export interface ExtractionRun {
  id: string;
  conversation_id: string;
  status: ExtractionRunStatus;
  model_name: string | null;
  prompt_version: string;
  attempt_count: number;
  error_message: string | null;
  started_at: string | null;
  completed_at: string | null;
  created_at: string;
}

export interface ConversationSummary {
  id: string;
  title: string;
  source: string;
  recorded_at: string | null;
  source_timezone: string | null;
  created_at: string;
  segment_count: number;
  latest_run_status: ExtractionRunStatus | null;
  pending_proposal_count: number;
}

export interface ConversationDetail {
  id: string;
  title: string;
  source: string;
  raw_transcript: string;
  recorded_at: string | null;
  source_timezone: string | null;
  created_at: string;
  segments: ConversationSegment[];
  extraction_runs: ExtractionRun[];
}

export interface Proposal {
  id: string;
  conversation_id: string;
  conversation_title: string | null;
  extraction_run_id: string;
  source_segment_id: string | null;
  item_type: ItemType;
  title: string;
  description: string | null;
  owner_type: OwnerType;
  owner_name: string | null;
  speaker_name: string | null;
  due_at: string | null;
  original_date_phrase: string | null;
  timezone: string;
  date_needs_review: boolean;
  priority: PriorityType;
  priority_rationale: string | null;
  confidence: number;
  evidence_quote: string;
  ambiguity_notes: string | null;
  approval_status: ApprovalStatus;
  created_at: string;
  updated_at: string;
}

export interface TaskItem {
  id: string;
  title: string;
  description: string | null;
  task_type: string;
  status: TaskStatus;
  priority: PriorityType;
  category?: string;
  source?: string;
  reminders_enabled?: boolean;
  recurring_rule_id?: string | null;
  occurrence_date?: string | null;
  linked_calendar_event_id?: string | null;
  google_event_id?: string | null;
  sync_status?: string;
  due_at: string | null;
  original_date_phrase: string | null;
  timezone: string;
  owner_name: string | null;
  source_conversation_id: string | null;
  source_segment_id: string | null;
  source_extracted_item_id: string | null;
  evidence_quote: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface ApprovalActionResponse {
  proposal: Proposal;
  task: TaskItem | null;
  already_processed: boolean;
}

export interface DashboardSummary {
  total_conversations: number;
  pending_proposals: number;
  open_tasks: number;
  completed_tasks: number;
  overdue_tasks: number;
  due_today_tasks: number;
  due_tomorrow_tasks: number;
  upcoming_tasks: TaskItem[];
  recent_proposals: Proposal[];
}

export interface IntegrationStatus {
  provider: string;
  display_name: string;
  category: string;
  status: "available" | "not_configured" | "unavailable";
  description: string;
  phase: string;
  details: string;
}

export type GoogleCalendarStatusCode =
  | "not_configured"
  | "ready_to_connect"
  | "connected"
  | "expired"
  | "permission_denied"
  | "error";

export interface GoogleCalendarStatus {
  provider: string;
  configured: boolean;
  status: GoogleCalendarStatusCode;
  connected_email: string | null;
  primary_calendar_summary: string | null;
  scopes: string[];
  last_checked_at: string | null;
  last_error: string | null;
}

export interface CalendarListItem {
  id: string;
  summary: string;
  primary: boolean;
  time_zone: string | null;
  access_role: string | null;
  background_color: string | null;
}

export interface CalendarEventItem {
  id: string;
  source: string;
  calendar_id: string;
  calendar_name: string | null;
  google_event_id: string | null;
  title: string;
  description: string | null;
  location: string | null;
  category: string;
  start_at: string;
  end_at: string;
  is_all_day: boolean;
  timezone: string;
  status: string;
  recurrence_rule: string | null;
  recurring_event_id: string | null;
  html_link: string | null;
  last_synced_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface CalendarSyncLog {
  id: string;
  calendar_id: string;
  sync_mode: string;
  status: string;
  events_fetched: number;
  events_upserted: number;
  events_deleted: number;
  error_message: string | null;
  started_at: string;
  completed_at: string | null;
}

export interface UnifiedCalendarData {
  events: CalendarEventItem[];
  task_deadlines: TaskItem[];
  last_sync: CalendarSyncLog | null;
}

export interface NotificationItem {
  id: string;
  title: string;
  body: string;
  category: string;
  status: string;
  task_id: string | null;
  reminder_id: string | null;
  snoozed_until: string | null;
  delivery_channel: string;
  delivery_status: string;
  created_at: string;
  read_at: string | null;
}

export interface NotificationPreferences {
  default_reminder_minutes: number;
  quiet_hours_enabled: boolean;
  quiet_hours_start: string;
  quiet_hours_end: string;
  urgent_bypass_quiet_hours: boolean;
  daily_briefing_enabled: boolean;
  daily_briefing_time: string;
  motivational_enabled: boolean;
}

export interface RecurringTaskRule {
  id: string;
  title: string;
  description: string | null;
  priority: PriorityType;
  category: string;
  rrule: string;
  time_of_day: string;
  timezone: string;
  start_date: string;
  end_date: string | null;
  max_occurrences: number | null;
  is_paused: boolean;
  skipped_dates_json: string[] | null;
  created_at: string;
  updated_at: string;
}

export interface DailyBriefing {
  generated_at: string;
  timezone: string;
  summary: string;
  today_tasks_count: number;
  today_events_count: number;
  overdue_tasks_count: number;
  tomorrow_deadlines_count: number;
  tomorrow_events_count: number;
  top_priority_title: string | null;
}

export type VoiceState =
  | "IDLE"
  | "REQUESTING_PERMISSION"
  | "RECORDING"
  | "TRANSCRIBING"
  | "PROCESSING"
  | "AWAITING_CONFIRMATION"
  | "SPEAKING"
  | "ERROR";

export interface VoiceTranscribeResponse {
  transcript: string;
  language: string;
  provider: string;
  model_name: string;
  mime_type: string;
  byte_size: number;
  duration_seconds: number | null;
  is_empty: boolean;
}

export interface VoiceTurnHistoryMessage {
  role: "user" | "assistant";
  text: string;
}

export interface VoiceTurnResponse {
  conversation_id: string;
  extraction_run_id: string;
  assistant_reply: string;
  needs_clarification: boolean;
  clarification_questions: string[];
  proposals: Proposal[];
  created_tasks: TaskItem[];
}
