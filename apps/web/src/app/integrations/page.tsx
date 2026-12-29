"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  CircleDashed,
  ExternalLink,
  Loader2,
  Lock,
  RefreshCw,
  Unplug,
} from "lucide-react";

import { api, ApiError } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import type { GoogleCalendarStatus, IntegrationStatus } from "@/lib/types";

export default function IntegrationsPage() {
  const [items, setItems] = useState<IntegrationStatus[]>([]);
  const [gcal, setGcal] = useState<GoogleCalendarStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [gcalBusy, setGcalBusy] = useState<"connecting" | "testing" | "disconnecting" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [list, gcalStatus] = await Promise.all([
        api.listIntegrations(),
        api.getGoogleCalendarStatus(),
      ]);
      setItems(list.filter((i) => i.provider !== "google_calendar"));
      setGcal(gcalStatus);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load integration statuses.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const outcome = params.get("gcal");
      if (outcome === "connected") {
        setBanner("Google Calendar connected and verified against your primary calendar.");
      } else if (outcome === "permission_denied") {
        setBanner("Google Calendar permission was denied. You can try connecting again anytime.");
      } else if (outcome === "error") {
        setBanner("Google Calendar connection encountered an error. Check details below.");
      }
    }
  }, [loadAll]);

  async function handleConnectGoogle() {
    setGcalBusy("connecting");
    setError(null);
    setBanner(null);
    try {
      const res = await api.connectGoogleCalendar();
      window.location.assign(res.auth_url);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to start Google Calendar OAuth.");
      setGcalBusy(null);
    }
  }

  async function handleTestGoogle() {
    setGcalBusy("testing");
    setError(null);
    setBanner(null);
    try {
      const updated = await api.testGoogleCalendar();
      setGcal(updated);
      if (updated.status === "connected") {
        setBanner("Google Calendar connection verified successfully.");
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to test Google Calendar connection.");
    } finally {
      setGcalBusy(null);
    }
  }

  async function handleDisconnectGoogle() {
    setGcalBusy("disconnecting");
    setError(null);
    setBanner(null);
    try {
      const updated = await api.disconnectGoogleCalendar();
      setGcal(updated);
      setBanner("Google Calendar disconnected and stored credentials removed.");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to disconnect Google Calendar.");
    } finally {
      setGcalBusy(null);
    }
  }

  function renderGcalBadge() {
    if (gcalBusy === "connecting") {
      return {
        label: "Connecting",
        cls: "bg-indigo-500/15 text-indigo-300 border-indigo-500/30",
        icon: <Loader2 className="h-3.5 w-3.5 animate-spin" />,
      };
    }
    switch (gcal?.status) {
      case "connected":
        return {
          label: "Connected",
          cls: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
          icon: <CheckCircle2 className="h-3.5 w-3.5" />,
        };
      case "ready_to_connect":
        return {
          label: "Ready to connect",
          cls: "bg-sky-500/15 text-sky-300 border-sky-500/30",
          icon: <Calendar className="h-3.5 w-3.5" />,
        };
      case "expired":
        return {
          label: "Authorization expired",
          cls: "bg-amber-500/15 text-amber-300 border-amber-500/30",
          icon: <AlertTriangle className="h-3.5 w-3.5" />,
        };
      case "permission_denied":
        return {
          label: "Permission denied",
          cls: "bg-rose-500/15 text-rose-300 border-rose-500/30",
          icon: <AlertTriangle className="h-3.5 w-3.5" />,
        };
      case "error":
        return {
          label: "Connection error",
          cls: "bg-rose-500/15 text-rose-300 border-rose-500/30",
          icon: <AlertTriangle className="h-3.5 w-3.5" />,
        };
      default:
        return {
          label: "Not configured",
          cls: "bg-amber-500/15 text-amber-300 border-amber-500/30",
          icon: <CircleDashed className="h-3.5 w-3.5" />,
        };
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-white">Integrations</h1>
        <p className="mt-1 text-sm text-zinc-400">
          Truthful status of configured providers. External services are never shown as connected until verified.
        </p>
      </div>

      {error && (
        <div role="alert" className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3.5 text-sm text-rose-300">
          {error}
        </div>
      )}

      {banner && (
        <div role="status" className="rounded-xl border border-indigo-500/40 bg-indigo-500/10 p-3.5 text-sm text-indigo-200">
          {banner}
        </div>
      )}

      {loading ? (
        <div className="grid gap-4 md:grid-cols-2">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-40 animate-pulse rounded-xl border border-zinc-800 bg-surface" />
          ))}
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {/* Dedicated Google Calendar OAuth Connection Card */}
          {gcal && (
            <div className="rounded-xl border border-zinc-800 bg-surface p-5 md:col-span-2">
              {(() => {
                const badge = renderGcalBadge();
                return (
                  <>
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="text-xs font-medium text-zinc-500">
                          Calendar &amp; Scheduling · Phase 2A
                        </div>
                        <h2 className="mt-0.5 text-base font-semibold text-white">Google Calendar</h2>
                      </div>
                      <span
                        data-testid="gcal-status-badge"
                        className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium ${badge.cls}`}
                      >
                        {badge.icon}
                        {badge.label}
                      </span>
                    </div>

                    <p className="mt-2 text-sm text-zinc-300">
                      Connect your Google account via OAuth 2.0 with encrypted server-side token storage and live primary calendar verification.
                    </p>

                    <div className="mt-3 space-y-1 rounded-lg bg-canvas p-3 text-xs text-zinc-400">
                      {gcal.connected_email && (
                        <div>
                          <span className="text-zinc-500">Connected account:</span>{" "}
                          <span className="font-medium text-zinc-100">{gcal.connected_email}</span>
                        </div>
                      )}
                      {gcal.primary_calendar_summary && (
                        <div>
                          <span className="text-zinc-500">Primary calendar:</span>{" "}
                          <span className="text-zinc-200">{gcal.primary_calendar_summary}</span>
                        </div>
                      )}
                      {gcal.last_checked_at && (
                        <div>
                          <span className="text-zinc-500">Last verified:</span>{" "}
                          <span className="text-zinc-200">{formatDateTime(gcal.last_checked_at)}</span>
                        </div>
                      )}
                      {gcal.last_error && (
                        <div className="text-rose-300">{gcal.last_error}</div>
                      )}
                      {!gcal.connected_email && !gcal.last_error && (
                        <div>
                          {gcal.configured
                            ? "Server OAuth credentials are configured. Click Connect to authorize access to your primary calendar."
                            : "Add GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REDIRECT_URI, and TOKEN_ENCRYPTION_KEY in root .env."}
                        </div>
                      )}
                    </div>

                    <div className="mt-4 flex flex-wrap items-center gap-2">
                      {gcal.configured && gcal.status !== "connected" && (
                        <button
                          type="button"
                          disabled={gcalBusy !== null}
                          onClick={() => void handleConnectGoogle()}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-500 px-3.5 py-2 text-xs font-medium text-white hover:bg-indigo-400 disabled:opacity-50"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                          {gcalBusy === "connecting" ? "Redirecting..." : "Connect Google Calendar"}
                        </button>
                      )}

                      {gcal.configured && (gcal.status === "connected" || gcal.status === "error" || gcal.status === "expired") && (
                        <>
                          <button
                            type="button"
                            disabled={gcalBusy !== null}
                            onClick={() => void handleTestGoogle()}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-canvas px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-50"
                          >
                            <RefreshCw className={`h-3.5 w-3.5 ${gcalBusy === "testing" ? "animate-spin" : ""}`} />
                            Test Connection
                          </button>
                          <button
                            type="button"
                            disabled={gcalBusy !== null}
                            onClick={() => void handleDisconnectGoogle()}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs font-medium text-rose-300 hover:bg-rose-500/20 disabled:opacity-50"
                          >
                            <Unplug className="h-3.5 w-3.5" />
                            Disconnect
                          </button>
                        </>
                      )}
                    </div>
                  </>
                );
              })()}
            </div>
          )}

          {/* Other integration status cards */}
          {items.map((item) => {
            const badge =
              item.status === "available"
                ? {
                    label: "Available",
                    cls: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
                    icon: <CheckCircle2 className="h-3.5 w-3.5" />,
                  }
                : item.status === "not_configured"
                ? {
                    label: "Not configured",
                    cls: "bg-amber-500/15 text-amber-300 border-amber-500/30",
                    icon: <CircleDashed className="h-3.5 w-3.5" />,
                  }
                : {
                    label: "Unavailable",
                    cls: "bg-zinc-800 text-zinc-400 border-zinc-700",
                    icon: <Lock className="h-3.5 w-3.5" />,
                  };

            return (
              <div key={item.provider} className="rounded-xl border border-zinc-800 bg-surface p-5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-xs font-medium text-zinc-500">
                      {item.category} · {item.phase}
                    </div>
                    <h2 className="mt-0.5 text-base font-semibold text-white">{item.display_name}</h2>
                  </div>
                  <span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium ${badge.cls}`}>
                    {badge.icon}
                    {badge.label}
                  </span>
                </div>
                <p className="mt-2 text-sm text-zinc-300">{item.description}</p>
                <p className="mt-3 rounded-lg bg-canvas p-2.5 text-xs text-zinc-400">{item.details}</p>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
