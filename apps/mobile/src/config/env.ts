export type AppEnvironment = "development" | "production";

export interface MobileEnvConfig {
  appEnv: AppEnvironment;
  apiBaseUrl: string;
}

const DEFAULT_DEV_API_URL = "http://127.0.0.1:8000";

export function validateApiUrl(rawUrl: string, appEnv: AppEnvironment): string {
  const normalized = rawUrl.trim().replace(/\/+$/, "");
  if (!normalized) {
    if (appEnv === "production") {
      throw new Error("EXPO_PUBLIC_API_URL must be configured for production builds.");
    }
    return DEFAULT_DEV_API_URL;
  }

  let parsed: URL;
  try {
    parsed = new URL(normalized);
  } catch {
    throw new Error(`Invalid EXPO_PUBLIC_API_URL: "${rawUrl}".`);
  }

  if (appEnv === "production" && parsed.protocol !== "https:") {
    throw new Error(
      "Insecure production API URL blocked. Production mobile authentication must use HTTPS."
    );
  }

  return normalized;
}

export function getEnvConfig(): MobileEnvConfig {
  const rawEnv = (process.env.EXPO_PUBLIC_APP_ENV || "development").trim().toLowerCase();
  const appEnv: AppEnvironment = rawEnv === "production" ? "production" : "development";
  const rawUrl = process.env.EXPO_PUBLIC_API_URL || (appEnv === "development" ? DEFAULT_DEV_API_URL : "");
  return {
    appEnv,
    apiBaseUrl: validateApiUrl(rawUrl, appEnv),
  };
}
