import type {
  ApprovalActionResponse,
  AuthResponse,
  CalendarEventItem,
  CalendarListItem,
  CalendarSyncLog,
  ConversationDetail,
  ConversationSummary,
  DailyBriefing,
  DashboardSummary,
  ExtractionRun,
  GoogleCalendarStatus,
  IntegrationStatus,
  NotificationItem,
  NotificationPreferences,
  PriorityType,
  Proposal,
  RecurringTaskRule,
  TaskItem,
  TaskStatus,
  UnifiedCalendarData,
  User,
  VoiceTranscribeResponse,
  VoiceTurnHistoryMessage,
  VoiceTurnResponse,
} from "./types";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";
const TOKEN_STORAGE_KEY = "lifeos_access_token";

export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

export function getStoredToken(): string | null {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(TOKEN_STORAGE_KEY);
}

export function setStoredToken(token: string | null): void {
  if (typeof window === "undefined") return;
  if (token) {
    window.localStorage.setItem(TOKEN_STORAGE_KEY, token);
  } else {
    window.localStorage.removeItem(TOKEN_STORAGE_KEY);
  }
}

async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(init.headers);
  if (!headers.has("Content-Type") && init.body) {
    headers.set("Content-Type", "application/json");
  }
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  const timeoutController = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timeoutId = timeoutController
    ? window.setTimeout(() => timeoutController.abort(), 10_000)
    : null;

  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      ...init,
      headers,
      signal: init.signal ?? timeoutController?.signal,
    });
  } finally {
    if (timeoutId !== null) window.clearTimeout(timeoutId);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  let data: unknown = null;
  try {
    data = await response.json();
  } catch {
    // Non-JSON error body
  }

  if (!response.ok) {
    const detail =
      typeof data === "object" && data !== null && "detail" in data
        ? String((data as { detail: unknown }).detail)
        : `Request failed with status ${response.status}`;
    throw new ApiError(detail, response.status);
  }

  return data as T;
}

export const api = {
  register: (payload: { email: string; password: string; full_name: string; timezone?: string }) =>
    apiRequest<AuthResponse>("/api/v1/auth/register", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  login: (payload: { email: string; password: string }) =>
    apiRequest<AuthResponse>("/api/v1/auth/login", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  getMe: () => apiRequest<User>("/api/v1/auth/me"),

  updateMe: (payload: { full_name?: string; timezone?: string }) =>
    apiRequest<User>("/api/v1/auth/me", {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),

  getDashboardSummary: () => apiRequest<DashboardSummary>("/api/v1/dashboard/summary"),

  listConversations: (q?: string) => {
    const params = new URLSearchParams();
    if (q && q.trim()) params.set("q", q.trim());
    const qs = params.toString() ? `?${params.toString()}` : "";
    return apiRequest<ConversationSummary[]>(`/api/v1/conversations${qs}`);
  },

  getConversation: (id: string) => apiRequest<ConversationDetail>(`/api/v1/conversations/${id}`),

  importConversation: (payload: {
    title: string;
    raw_transcript: string;
    recorded_at?: string | null;
    source_timezone?: string;
    source?: string;
  }) =>
    apiRequest<ConversationDetail>("/api/v1/conversations", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  deleteConversation: (id: string) =>
    apiRequest<void>(`/api/v1/conversations/${id}`, { method: "DELETE" }),

  triggerExtraction: (conversationId: string) =>
    apiRequest<ExtractionRun>(`/api/v1/conversations/${conversationId}/extract`, {
      method: "POST",
    }),

  getExtractionRun: (conversationId: string, runId: string) =>
    apiRequest<ExtractionRun>(`/api/v1/conversations/${conversationId}/runs/${runId}`),

  listProposals: (status: string = "pending", conversationId?: string) => {
    const params = new URLSearchParams({ status });
    if (conversationId) params.set("conversation_id", conversationId);
    return apiRequest<Proposal[]>(`/api/v1/proposals?${params.toString()}`);
  },

  updateProposal: (
    proposalId: string,
    payload: {
      title?: string;
      description?: string | null;
      owner_type?: "user" | "other" | "unresolved";
      owner_name?: string | null;
      due_at?: string | null;
      clear_due_at?: boolean;
      priority?: PriorityType;
      ambiguity_notes?: string | null;
    }
  ) =>
    apiRequest<Proposal>(`/api/v1/proposals/${proposalId}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),

  approveProposal: (proposalId: string) =>
    apiRequest<ApprovalActionResponse>(`/api/v1/proposals/${proposalId}/approve`, {
      method: "POST",
    }),

  rejectProposal: (proposalId: string) =>
    apiRequest<ApprovalActionResponse>(`/api/v1/proposals/${proposalId}/reject`, {
      method: "POST",
    }),

  listTasks: (filters?: { status?: string; priority?: string; q?: string }) => {
    const params = new URLSearchParams();
    if (filters?.status && filters.status !== "all") params.set("status", filters.status);
    if (filters?.priority && filters.priority !== "all") params.set("priority", filters.priority);
    if (filters?.q?.trim()) params.set("q", filters.q.trim());
    const qs = params.toString() ? `?${params.toString()}` : "";
    return apiRequest<TaskItem[]>(`/api/v1/tasks${qs}`);
  },

  createTask: (payload: {
    title: string;
    description?: string;
    priority?: PriorityType;
    category?: string;
    reminders_enabled?: boolean;
    due_at?: string | null;
    timezone?: string;
  }) =>
    apiRequest<TaskItem>("/api/v1/tasks", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updateTask: (
    taskId: string,
    payload: {
      title?: string;
      status?: TaskStatus;
      priority?: PriorityType;
      due_at?: string | null;
      clear_due_at?: boolean;
    }
  ) =>
    apiRequest<TaskItem>(`/api/v1/tasks/${taskId}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),

  deleteTask: (taskId: string) =>
    apiRequest<void>(`/api/v1/tasks/${taskId}`, { method: "DELETE" }),

  listIntegrations: () => apiRequest<IntegrationStatus[]>("/api/v1/integrations"),

  getGoogleCalendarStatus: () =>
    apiRequest<GoogleCalendarStatus>("/api/v1/integrations/google-calendar/status"),

  connectGoogleCalendar: () =>
    apiRequest<{ auth_url: string }>("/api/v1/integrations/google-calendar/connect"),

  testGoogleCalendar: () =>
    apiRequest<GoogleCalendarStatus>("/api/v1/integrations/google-calendar/test", {
      method: "POST",
    }),

  disconnectGoogleCalendar: () =>
    apiRequest<GoogleCalendarStatus>("/api/v1/integrations/google-calendar/disconnect", {
      method: "POST",
    }),

  listGoogleCalendars: () =>
    apiRequest<CalendarListItem[]>("/api/v1/calendar/calendars"),

  getUnifiedCalendar: (params?: {
    start?: string;
    end?: string;
    calendar_id?: string;
    category?: string;
    q?: string;
  }) => {
    const qs = new URLSearchParams();
    if (params?.start) qs.set("start", params.start);
    if (params?.end) qs.set("end", params.end);
    if (params?.calendar_id && params.calendar_id !== "all") qs.set("calendar_id", params.calendar_id);
    if (params?.category && params.category !== "all") qs.set("category", params.category);
    if (params?.q?.trim()) qs.set("q", params.q.trim());
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return apiRequest<UnifiedCalendarData>(`/api/v1/calendar/events${suffix}`);
  },

  createCalendarEvent: (payload: {
    title: string;
    description?: string | null;
    location?: string | null;
    category?: string;
    start_at: string;
    end_at: string;
    is_all_day?: boolean;
    timezone?: string;
    calendar_id?: string;
    sync_to_google?: boolean;
    idempotency_key?: string;
  }) =>
    apiRequest<{ event: CalendarEventItem; already_existed: boolean }>("/api/v1/calendar/events", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updateCalendarEvent: (
    eventId: string,
    payload: {
      title?: string;
      description?: string | null;
      location?: string | null;
      category?: string;
      start_at?: string;
      end_at?: string;
      is_all_day?: boolean;
      timezone?: string;
    }
  ) =>
    apiRequest<CalendarEventItem>(`/api/v1/calendar/events/${eventId}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),

  deleteCalendarEvent: (eventId: string) =>
    apiRequest<void>(`/api/v1/calendar/events/${eventId}`, { method: "DELETE" }),

  syncCalendar: (payload?: { calendar_id?: string; force_full?: boolean }) =>
    apiRequest<CalendarSyncLog>("/api/v1/calendar/sync", {
      method: "POST",
      body: JSON.stringify(payload || { calendar_id: "primary" }),
    }),

  listNotifications: (status: string = "all") =>
    apiRequest<NotificationItem[]>(`/api/v1/notifications?status=${encodeURIComponent(status)}`),

  markAllNotificationsRead: () =>
    apiRequest<{ updated: number }>("/api/v1/notifications/mark-all-read", { method: "POST" }),

  markNotificationRead: (id: string) =>
    apiRequest<NotificationItem>(`/api/v1/notifications/${id}/read`, { method: "POST" }),

  dismissNotification: (id: string) =>
    apiRequest<NotificationItem>(`/api/v1/notifications/${id}/dismiss`, { method: "POST" }),

  snoozeNotification: (id: string, minutes: number) =>
    apiRequest<NotificationItem>(`/api/v1/notifications/${id}/snooze`, {
      method: "POST",
      body: JSON.stringify({ minutes }),
    }),

  getNotificationPreferences: () =>
    apiRequest<NotificationPreferences>("/api/v1/notifications/preferences"),

  updateNotificationPreferences: (payload: Partial<NotificationPreferences>) =>
    apiRequest<NotificationPreferences>("/api/v1/notifications/preferences", {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),

  processDueReminders: () =>
    apiRequest<{ checked: number; recovered?: number; delivered: number; cancelled: number; quiet_hours_deferred: number; failed?: number }>(
      "/api/v1/notifications/process-due",
      { method: "POST" }
    ),

  getUnreadNotificationCount: () =>
    apiRequest<{ unread: number }>("/api/v1/notifications/unread-count"),

  getVapidPublicKey: () =>
    apiRequest<{ configured: boolean; public_key: string | null }>(
      "/api/v1/notifications/push/vapid-public-key"
    ),

  listPushSubscriptions: () =>
    apiRequest<Array<{ id: string; endpoint: string; user_agent: string | null; is_active: boolean; created_at: string }>>(
      "/api/v1/notifications/push/subscriptions"
    ),

  savePushSubscription: (payload: { endpoint: string; p256dh: string; auth: string; user_agent?: string | null }) =>
    apiRequest<{ id: string; endpoint: string; is_active: boolean }>("/api/v1/notifications/push/subscriptions", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  deletePushSubscription: (id: string) =>
    apiRequest<void>(`/api/v1/notifications/push/subscriptions/${id}`, { method: "DELETE" }),

  getDailyBriefing: () => apiRequest<DailyBriefing>("/api/v1/briefing/daily"),

  listRecurrenceRules: () => apiRequest<RecurringTaskRule[]>("/api/v1/recurrence"),

  createRecurrenceRule: (payload: {
    title: string;
    priority?: PriorityType;
    category?: string;
    rrule: string;
    time_of_day: string;
    timezone: string;
    start_date: string;
    end_date?: string | null;
  }) =>
    apiRequest<RecurringTaskRule>("/api/v1/recurrence", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updateRecurrenceRule: (id: string, payload: Partial<{ is_paused: boolean }>) =>
    apiRequest<RecurringTaskRule>(`/api/v1/recurrence/${id}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),

  transcribeVoice: async (
    audioBlob: Blob,
    options?: { language?: string; durationSeconds?: number; filename?: string }
  ): Promise<VoiceTranscribeResponse> => {
    const token = getStoredToken();
    const formData = new FormData();
    formData.append("audio", audioBlob, options?.filename || "recording.webm");
    formData.append("language", options?.language || "en");
    if (options?.durationSeconds !== undefined) {
      formData.append("duration_seconds", String(options.durationSeconds));
    }

    const headers = new Headers();
    if (token) {
      headers.set("Authorization", `Bearer ${token}`);
    }

    const response = await fetch(`${API_BASE}/api/v1/voice/transcribe`, {
      method: "POST",
      headers,
      body: formData,
    });

    let data: unknown = null;
    try {
      data = await response.json();
    } catch {
      // Non-JSON response
    }

    if (!response.ok) {
      const detail =
        typeof data === "object" && data !== null && "detail" in data
          ? String((data as { detail: unknown }).detail)
          : `Transcription failed with status ${response.status}`;
      throw new ApiError(detail, response.status);
    }

    return data as VoiceTranscribeResponse;
  },

  sendVoiceTurn: (payload: {
    transcript: string;
    conversation_id?: string | null;
    recorded_at?: string | null;
    source_timezone?: string;
    history?: VoiceTurnHistoryMessage[];
    auto_approve?: boolean;
  }) =>
    apiRequest<VoiceTurnResponse>("/api/v1/voice/turn", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  speakVoice: async (text: string, signal?: AbortSignal): Promise<Blob> => {
    const token = getStoredToken();
    const headers = new Headers({ "Content-Type": "application/json" });
    if (token) {
      headers.set("Authorization", `Bearer ${token}`);
    }
    const response = await fetch(`${API_BASE}/api/v1/voice/speak`, {
      method: "POST",
      headers,
      body: JSON.stringify({ text }),
      signal,
    });
    if (!response.ok) {
      throw new ApiError(`Speech synthesis failed with status ${response.status}`, response.status);
    }
    return response.blob();
  },
};
