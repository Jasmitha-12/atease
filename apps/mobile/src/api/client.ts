import type {
  AuthResponse,
  LoginRequest,
  RegisterRequest,
  UpdateUserRequest,
  UserResponse,
} from "../types/auth";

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
    try {
      response = await fetchFn(`${baseUrl}${path}`, {
        ...init,
        headers,
      });
    } catch {
      throw new ApiError(
        "Unable to reach the LifeOS server. Check your network connection and API URL.",
        0,
        true
      );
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
  };
}
