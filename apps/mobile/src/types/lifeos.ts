export type PriorityType = "low" | "medium" | "high" | "urgent";
export type TaskStatus = "todo" | "in_progress" | "done" | "cancelled";
export type TaskFilter = "all" | "today" | "upcoming" | "overdue" | "completed";

export interface TaskItem {
  id: string;
  title: string;
  description: string | null;
  task_type: string;
  status: TaskStatus;
  priority: PriorityType;
  category: string;
  source: string;
  due_at: string | null;
  scheduled_start_at: string | null;
  scheduled_end_at: string | null;
  original_date_phrase: string | null;
  timezone: string;
  reminders_enabled: boolean;
  recurring_rule_id: string | null;
  occurrence_date: string | null;
  linked_calendar_event_id: string | null;
  google_event_id: string | null;
  sync_status: string;
  owner_name: string | null;
  created_at?: string;
}

export interface TaskCreateRequest {
  title: string;
  description?: string | null;
  priority?: PriorityType;
  category?: string;
  due_at?: string | null;
  reminders_enabled?: boolean;
  timezone?: string;
}

export interface TaskUpdateRequest {
  title?: string;
  description?: string | null;
  status?: TaskStatus;
  priority?: PriorityType;
  category?: string;
  due_at?: string | null;
  clear_due_at?: boolean;
  reminders_enabled?: boolean;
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

// --- Calendar (M3) ---
export type CalendarViewMode = "agenda" | "day" | "month";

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

// --- Voice Assistant (M4) ---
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

export interface VoiceTurnRequest {
  transcript: string;
  conversation_id?: string | null;
  recorded_at?: string | null;
  source_timezone?: string | null;
  history?: VoiceTurnHistoryMessage[];
  auto_approve?: boolean;
}

export interface VoiceProposalItem {
  id: string;
  item_type: string;
  title: string;
  description: string | null;
  due_at: string | null;
  approval_status: "pending" | "approved" | "rejected";
  owner_type: string;
  evidence_quote?: string | null;
}

export interface VoiceTurnResponse {
  conversation_id: string;
  extraction_run_id: string;
  assistant_reply: string;
  needs_clarification: boolean;
  clarification_questions: string[];
  proposals: VoiceProposalItem[];
  created_tasks: TaskItem[];
  updated_tasks: TaskItem[];
}

// --- Native Mobile Push / FCM (M5 Phase C) ---
export interface DeviceTokenCreateRequest {
  fcm_token: string;
  platform: "android" | "ios";
  device_name?: string | null;
  app_version?: string | null;
}

export interface DeviceTokenUpdateRequest {
  fcm_token?: string;
  device_name?: string | null;
  app_version?: string | null;
  is_active?: boolean;
}

export interface DeviceTokenResponse {
  id: string;
  platform: string;
  device_name: string | null;
  app_version: string | null;
  token_suffix: string;
  is_active: boolean;
  last_seen_at: string;
  last_error: string | null;
  created_at: string;
  updated_at: string;
}
