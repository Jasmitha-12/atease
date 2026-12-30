import type {
  AuthResponse,
  LoginRequest,
  RegisterRequest,
  UpdateUserRequest,
  UserResponse,
} from "../types/auth";
import type {
  CalendarListItem,
  CalendarSyncLog,
  DailyBriefing,
  DeviceTokenCreateRequest,
  DeviceTokenResponse,
  DeviceTokenUpdateRequest,
  NotificationItem,
  TaskCreateRequest,
  TaskItem,
  TaskUpdateRequest,
  UnifiedCalendarData,
  VoiceTranscribeResponse,
  VoiceTurnRequest,
  VoiceTurnResponse,
} from "../types/lifeos";

export class ApiError extends Error {
  status: number;
  isNetworkError: boolean;

  constructor(message: string, status: number, isNetworkError = false) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.isNetworkError = isNetworkError;
  }
}

export interface ApiClientOptions {
  baseUrl: string;
  getToken: () => Promise<string | null>;
  onUnauthorized?: () => Promise<void> | void;
  fetchImpl?: typeof fetch;
}

export function createApiClient(options: ApiClientOptions) {
  const baseUrl = options.baseUrl.replace(/\/+$/, "");
  const fetchFn = options.fetchImpl ?? fetch;

  async function request<T>(path: string, init: RequestInit = {}, includeAuth = true): Promise<T> {
    const headers = new Headers(init.headers);
    if (!headers.has("Content-Type") && init.body) {
      headers.set("Content-Type", "application/json");
    }

    if (includeAuth) {
      const token = await options.getToken();
      if (token) {
        headers.set("Authorization", `Bearer ${token}`);
      }
    }

    let response: Response;
    const timeoutController = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timeoutId = timeoutController
      ? setTimeout(() => timeoutController.abort(), 10_000)
      : null;
    try {
      response = await fetchFn(`${baseUrl}${path}`, {
        ...init,
        headers,
        signal: init.signal ?? timeoutController?.signal,
      });
    } catch {
      throw new ApiError(
        "Unable to reach the LifeOS server. Check your network connection and API URL.",
        0,
        true
      );
    } finally {
      if (timeoutId) clearTimeout(timeoutId);
    }

    let body: unknown = null;
    try {
      const text = await response.text();
      body = text ? JSON.parse(text) : null;
    } catch {
      body = null;
    }

    if (!response.ok) {
      if (response.status === 401 && includeAuth && options.onUnauthorized) {
        await options.onUnauthorized();
      }
      const detail =
        typeof body === "object" && body !== null && "detail" in body
          ? String((body as { detail: unknown }).detail)
          : `Request failed with status ${response.status}.`;
      throw new ApiError(detail, response.status);
    }

    return body as T;
  }

  return {
    register: (payload: RegisterRequest) =>
      request<AuthResponse>(
        "/api/v1/auth/register",
        { method: "POST", body: JSON.stringify(payload) },
        false
      ),

    login: (payload: LoginRequest) =>
      request<AuthResponse>(
        "/api/v1/auth/login",
        { method: "POST", body: JSON.stringify(payload) },
        false
      ),

    getMe: () => request<UserResponse>("/api/v1/auth/me", { method: "GET" }, true),

    updateMe: (payload: UpdateUserRequest) =>
      request<UserResponse>(
        "/api/v1/auth/me",
        { method: "PATCH", body: JSON.stringify(payload) },
        true
      ),

    healthReady: () =>
      request<{ status: string; checks: { database: string; redis: string } }>(
        "/health/ready",
        { method: "GET" },
        false
      ),

    // --- Tasks (M2) ---
    listTasks: () => request<TaskItem[]>("/api/v1/tasks", { method: "GET" }, true),

    createTask: (payload: TaskCreateRequest) =>
      request<TaskItem>(
        "/api/v1/tasks",
        { method: "POST", body: JSON.stringify(payload) },
        true
      ),

    updateTask: (taskId: string, payload: TaskUpdateRequest) =>
      request<TaskItem>(
        `/api/v1/tasks/${encodeURIComponent(taskId)}`,
        { method: "PATCH", body: JSON.stringify(payload) },
        true
      ),

    deleteTask: (taskId: string) =>
      request<null>(`/api/v1/tasks/${encodeURIComponent(taskId)}`, { method: "DELETE" }, true),

    // --- Notifications & Daily Briefing (M2) ---
    listNotifications: (status: "all" | "unread" = "all") =>
      request<NotificationItem[]>(
        `/api/v1/notifications?status=${encodeURIComponent(status)}`,
        { method: "GET" },
        true
      ),

    getUnreadNotificationCount: () =>
      request<{ unread: number }>("/api/v1/notifications/unread-count", { method: "GET" }, true),

    markNotificationRead: (notificationId: string) =>
      request<NotificationItem>(
        `/api/v1/notifications/${encodeURIComponent(notificationId)}/read`,
        { method: "POST" },
        true
      ),

    markAllNotificationsRead: () =>
      request<{ updated: number }>("/api/v1/notifications/mark-all-read", { method: "POST" }, true),

    dismissNotification: (notificationId: string) =>
      request<NotificationItem>(
        `/api/v1/notifications/${encodeURIComponent(notificationId)}/dismiss`,
        { method: "POST" },
        true
      ),

    snoozeNotification: (notificationId: string, minutes: number) =>
      request<NotificationItem>(
        `/api/v1/notifications/${encodeURIComponent(notificationId)}/snooze`,
        { method: "POST", body: JSON.stringify({ minutes }) },
        true
      ),

    getDailyBriefing: () =>
      request<DailyBriefing>("/api/v1/briefing/daily", { method: "GET" }, true),

    // --- Calendar (M3) ---
    listCalendars: () =>
      request<CalendarListItem[]>("/api/v1/calendar/calendars", { method: "GET" }, true),

    getCalendarEvents: (params?: {
      start?: string;
      end?: string;
      calendar_id?: string;
      category?: string;
      q?: string;
    }) => {
      const qs = new URLSearchParams();
      if (params?.start) qs.set("start", params.start);
      if (params?.end) qs.set("end", params.end);
      if (params?.calendar_id && params.calendar_id !== "all") {
        qs.set("calendar_id", params.calendar_id);
      }
      if (params?.category && params.category !== "all") {
        qs.set("category", params.category);
      }
      if (params?.q?.trim()) qs.set("q", params.q.trim());
      const suffix = qs.toString() ? `?${qs.toString()}` : "";
      return request<UnifiedCalendarData>(`/api/v1/calendar/events${suffix}`, { method: "GET" }, true);
    },

    syncCalendar: (payload?: { calendar_id?: string; force_full?: boolean }) =>
      request<CalendarSyncLog>(
        "/api/v1/calendar/sync",
        { method: "POST", body: JSON.stringify(payload || { calendar_id: "primary" }) },
        true
      ),

    getCalendarSyncStatus: () =>
      request<CalendarSyncLog | null>("/api/v1/calendar/sync/status", { method: "GET" }, true),

    // --- Voice Assistant (M4) ---
    transcribeVoiceAudio: async (
      fileUri: string,
      opts?: { mimeType?: string; filename?: string; language?: string; durationSeconds?: number }
    ): Promise<VoiceTranscribeResponse> => {
      const token = await options.getToken();
      const headers = new Headers();
      if (token) {
        headers.set("Authorization", `Bearer ${token}`);
      }

      const form = new FormData();
      form.append("audio", {
        uri: fileUri,
        name: opts?.filename || "recording.m4a",
        type: opts?.mimeType || "audio/m4a",
      } as unknown as Blob);
      form.append("language", opts?.language || "en");
      if (opts?.durationSeconds !== undefined) {
        form.append("duration_seconds", String(opts.durationSeconds));
      }

      let response: Response;
      try {
        response = await fetchFn(`${baseUrl}/api/v1/voice/transcribe`, {
          method: "POST",
          headers,
          body: form,
        });
      } catch {
        throw new ApiError(
          "Network error while uploading audio. Please check your connection.",
          0,
          true
        );
      }

      let body: unknown = null;
      try {
        body = await response.json();
      } catch {
        body = null;
      }

      if (!response.ok) {
        if (response.status === 401 && options.onUnauthorized) {
          await options.onUnauthorized();
        }
        const detail =
          typeof body === "object" && body !== null && "detail" in body
            ? String((body as { detail: unknown }).detail)
            : `Transcription failed with status ${response.status}.`;
        throw new ApiError(detail, response.status);
      }
      return body as VoiceTranscribeResponse;
    },

    sendVoiceTurn: (payload: VoiceTurnRequest) =>
      request<VoiceTurnResponse>(
        "/api/v1/voice/turn",
        { method: "POST", body: JSON.stringify(payload) },
        true
      ),

    speakVoice: async (text: string): Promise<ArrayBuffer> => {
      const token = await options.getToken();
      const headers = new Headers({ "Content-Type": "application/json" });
      if (token) {
        headers.set("Authorization", `Bearer ${token}`);
      }
      let response: Response;
      try {
        response = await fetchFn(`${baseUrl}/api/v1/voice/speak`, {
          method: "POST",
          headers,
          body: JSON.stringify({ text }),
        });
      } catch {
        throw new ApiError("Network error while fetching voice audio.", 0, true);
      }
      if (!response.ok) {
        if (response.status === 401 && options.onUnauthorized) {
          await options.onUnauthorized();
        }
        throw new ApiError(`Voice playback failed with status ${response.status}.`, response.status);
      }
      return response.arrayBuffer();
    },

    // --- Native Mobile FCM Device Tokens (M5 Phase C) ---
    listDeviceTokens: () =>
      request<DeviceTokenResponse[]>("/api/v1/notifications/devices", { method: "GET" }, true),

    registerDeviceToken: (payload: DeviceTokenCreateRequest) =>
      request<DeviceTokenResponse>(
        "/api/v1/notifications/devices",
        { method: "POST", body: JSON.stringify(payload) },
        true
      ),

    updateDeviceToken: (deviceId: string, payload: DeviceTokenUpdateRequest) =>
      request<DeviceTokenResponse>(
        `/api/v1/notifications/devices/${encodeURIComponent(deviceId)}`,
        { method: "PATCH", body: JSON.stringify(payload) },
        true
      ),

    deleteDeviceToken: (deviceId: string) =>
      request<null>(
        `/api/v1/notifications/devices/${encodeURIComponent(deviceId)}`,
        { method: "DELETE" },
        true
      ),
  };
}

export type LifeOSApiClient = ReturnType<typeof createApiClient>;
