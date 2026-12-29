import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";

import { ApiError, createApiClient } from "../api/client";
import { getEnvConfig } from "../config/env";
import type { LoginRequest, RegisterRequest, UpdateUserRequest, UserResponse } from "../types/auth";
import { secureTokenStorage } from "./tokenStorage";

interface AuthContextValue {
  user: UserResponse | null;
  token: string | null;
  loading: boolean;
  sessionExpired: boolean;
  apiBaseUrl: string;
  appEnv: "development" | "production";
  login: (payload: LoginRequest) => Promise<void>;
  register: (payload: RegisterRequest) => Promise<void>;
  updateProfile: (payload: UpdateUserRequest) => Promise<UserResponse>;
  logout: () => Promise<void>;
  clearSessionNotice: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const env = useMemo(() => getEnvConfig(), []);
  const [user, setUser] = useState<UserResponse | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [sessionExpired, setSessionExpired] = useState(false);

  const handleUnauthorized = useCallback(async () => {
    await secureTokenStorage.clearToken();
    setToken(null);
    setUser(null);
    setSessionExpired(true);
  }, []);

  const api = useMemo(
    () =>
      createApiClient({
        baseUrl: env.apiBaseUrl,
        getToken: () => secureTokenStorage.getToken(),
        onUnauthorized: handleUnauthorized,
      }),
    [env.apiBaseUrl, handleUnauthorized]
  );

  // Restore JWT session from SecureStore on startup
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const stored = await secureTokenStorage.getToken();
        if (!stored) {
          return;
        }
        if (active) setToken(stored);
        const me = await api.getMe();
        if (active) {
          setUser(me);
          setSessionExpired(false);
        }
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          // Already cleared by onUnauthorized
          return;
        }
        // On transient network error during restore, keep user on login without crashing
        await secureTokenStorage.clearToken();
        if (active) {
          setToken(null);
          setUser(null);
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [api]);

  const login = useCallback(
    async (payload: LoginRequest) => {
      const auth = await api.login(payload);
      await secureTokenStorage.setToken(auth.access_token);
      setToken(auth.access_token);
      setUser(auth.user);
      setSessionExpired(false);
    },
    [api]
  );

  const register = useCallback(
    async (payload: RegisterRequest) => {
      const auth = await api.register(payload);
      await secureTokenStorage.setToken(auth.access_token);
      setToken(auth.access_token);
      setUser(auth.user);
      setSessionExpired(false);
    },
    [api]
  );

  const updateProfile = useCallback(
    async (payload: UpdateUserRequest) => {
      const updated = await api.updateMe(payload);
      setUser(updated);
      return updated;
    },
    [api]
  );

  const logout = useCallback(async () => {
    await secureTokenStorage.clearToken();
    setToken(null);
    setUser(null);
    setSessionExpired(false);
  }, []);

  const clearSessionNotice = useCallback(() => {
    setSessionExpired(false);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      token,
      loading,
      sessionExpired,
      apiBaseUrl: env.apiBaseUrl,
      appEnv: env.appEnv,
      login,
      register,
      updateProfile,
      logout,
      clearSessionNotice,
    }),
    [user, token, loading, sessionExpired, env.apiBaseUrl, env.appEnv, login, register, updateProfile, logout, clearSessionNotice]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside <AuthProvider>.");
  }
  return ctx;
}
