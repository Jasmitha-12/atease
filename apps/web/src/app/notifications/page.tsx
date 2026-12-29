"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Bell, CheckCheck, Clock, ExternalLink, Plus, RefreshCw, Repeat, Sun, Volume2, X } from "lucide-react";

import { useAuth } from "@/components/AuthProvider";
import { defaultTTSProvider } from "@/components/voice/tts";
import { api, ApiError } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import type {
  DailyBriefing,
  NotificationItem,
  NotificationPreferences,
  RecurringTaskRule,
} from "@/lib/types";

const SNOOZE_PRESETS = [
  { label: "5m", minutes: 5 },
  { label: "15m", minutes: 15 },
  { label: "30m", minutes: 30 },
  { label: "1h", minutes: 60 },
  { label: "Tomorrow", minutes: 1440 },
];

export default function NotificationsPage() {
  const { user } = useAuth();
  const tz = user?.timezone || "Asia/Kolkata";

  const [tab, setTab] = useState<"unread" | "all">("all");
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [prefs, setPrefs] = useState<NotificationPreferences | null>(null);
  const [briefing, setBriefing] = useState<DailyBriefing | null>(null);
  const [rules, setRules] = useState<RecurringTaskRule[]>([]);
  const [pushConfigured, setPushConfigured] = useState(false);
  const [pushSubsCount, setPushSubsCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Quick recurring task rule form
  const [recTitle, setRecTitle] = useState("");
  const [recRrule, setRecRrule] = useState("FREQ=WEEKLY;BYDAY=MO,WE,FR");
  const [recTime, setRecTime] = useState("07:00");

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [notifs, p, b, r, vapid, subs] = await Promise.all([
        api.listNotifications(tab),
        api.getNotificationPreferences(),
        api.getDailyBriefing(),
        api.listRecurrenceRules(),
        api.getVapidPublicKey().catch(() => ({ configured: false, public_key: null })),
        api.listPushSubscriptions().catch(() => []),
      ]);
      setItems(notifs);
      setPrefs(p);
      setBriefing(b);
      setRules(r);
      setPushConfigured(vapid.configured);
      setPushSubsCount(subs.length);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load notifications.");
    } finally {
      setLoading(false);
    }
  }, [tab]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function handleProcessDue() {
    setError(null);
    try {
      const res = await api.processDueReminders();
      setNotice(`Checked ${res.checked} reminder(s): ${res.delivered} delivered, ${res.quiet_hours_deferred} deferred by quiet hours.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to process due reminders.");
    }
  }

  async function handleSavePrefs(patch: Partial<NotificationPreferences>) {
    setError(null);
    try {
      const updated = await api.updateNotificationPreferences(patch);
      setPrefs(updated);
      setNotice("Notification preferences saved.");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to update preferences.");
    }
  }

  async function handleCreateRule(e: React.FormEvent) {
    e.preventDefault();
    if (!recTitle.trim()) return;
    setError(null);
    try {
      const today = new Date().toISOString().slice(0, 10);
      await api.createRecurrenceRule({
        title: recTitle.trim(),
        rrule: recRrule,
        time_of_day: recTime,
        timezone: tz,
        start_date: today,
      });
      setRecTitle("");
      setNotice("Recurring task rule created and next 30 days generated.");
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to create recurring rule.");
    }
  }

  async function handleBrowserPermission() {
    if (typeof window === "undefined" || !("Notification" in window)) {
      setNotice("Browser notifications are not supported in this browser.");
      return;
    }
    const perm = await window.Notification.requestPermission();
    setNotice(`Browser notification permission: ${perm}.`);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-white">Notifications &amp; Briefing</h1>
          <p className="mt-1 text-sm text-zinc-400">
            Smart reminders, quiet hours, recurring tasks, and daily briefings powered by PostgreSQL &amp; Celery.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void handleBrowserPermission()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-surface px-3 py-1.5 text-xs text-zinc-200 hover:bg-zinc-800"
          >
            <Bell className="h-3.5 w-3.5 text-indigo-400" />
            Enable Browser Alerts
          </button>
          <button
            type="button"
            onClick={() => void handleProcessDue()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-500 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-400"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Check Due Reminders
          </button>
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-sm text-rose-300">
          {error}
        </div>
      )}
      {notice && (
        <div role="status" className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 text-sm text-emerald-300">
          {notice}
        </div>
      )}

      {/* Daily Briefing Card */}
      {briefing && (
        <section className="rounded-xl border border-indigo-500/30 bg-indigo-500/5 p-5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-indigo-300">
              <Sun className="h-4 w-4" />
              Daily Briefing ({briefing.timezone})
            </div>
            <button
              type="button"
              onClick={() => defaultTTSProvider.speak(briefing.summary, {}, `briefing-${briefing.generated_at}`)}
              className="inline-flex items-center gap-1 rounded-md border border-indigo-500/40 bg-indigo-500/15 px-2.5 py-1 text-xs font-medium text-indigo-200 hover:bg-indigo-500/25"
            >
              <Volume2 className="h-3.5 w-3.5" />
              Speak Briefing
            </button>
          </div>
          <p className="mt-2 text-sm text-zinc-100">{briefing.summary}</p>
          <div className="mt-3 flex flex-wrap gap-4 text-xs text-zinc-400">
            <span>Today&apos;s Tasks: <strong className="text-white">{briefing.today_tasks_count}</strong></span>
            <span>Today&apos;s Events: <strong className="text-white">{briefing.today_events_count}</strong></span>
            <span>Overdue: <strong className="text-rose-300">{briefing.overdue_tasks_count}</strong></span>
            <span>Tomorrow&apos;s Deadlines: <strong className="text-amber-300">{briefing.tomorrow_deadlines_count}</strong></span>
          </div>
        </section>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Notifications Feed */}
        <section className="space-y-3 rounded-xl border border-zinc-800 bg-surface p-5 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex gap-1 rounded-lg border border-zinc-800 bg-canvas p-0.5">
              {(["all", "unread"] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTab(t)}
                  className={`rounded-md px-3 py-1 text-xs font-medium capitalize ${
                    tab === t ? "bg-indigo-500 text-white" : "text-zinc-400 hover:text-white"
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => void api.markAllNotificationsRead().then(() => loadAll())}
              className="inline-flex items-center gap-1 text-xs text-indigo-400 hover:text-indigo-300"
            >
              <CheckCheck className="h-3.5 w-3.5" />
              Mark all read
            </button>
          </div>

          {loading ? (
            <div className="h-40 animate-pulse rounded-lg bg-canvas" />
          ) : items.length === 0 ? (
            <div className="rounded-lg border border-dashed border-zinc-800 p-8 text-center text-sm text-zinc-400">
              No notifications yet. Reminders default to 1 hour before each task deadline.
            </div>
          ) : (
            <ul className="space-y-2.5">
              {items.map((n) => (
                <li
                  key={n.id}
                  className={`rounded-lg border p-3 text-xs ${
                    n.status === "unread" ? "border-indigo-500/40 bg-indigo-500/10" : "border-zinc-800 bg-canvas"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-semibold text-white">{n.title}</div>
                      <div className="mt-0.5 text-zinc-300">{n.body}</div>
                      <div className="mt-1 flex items-center gap-2 text-[11px] text-zinc-500">
                        <Clock className="h-3 w-3" />
                        {formatDateTime(n.created_at, tz)} · <span className="capitalize">{n.status}</span>
                        <Link
                          href={n.task_id ? "/tasks" : "/calendar"}
                          className="inline-flex items-center gap-0.5 text-indigo-400 hover:text-indigo-300"
                        >
                          {n.task_id ? "View task" : "View calendar"}
                          <ExternalLink className="h-2.5 w-2.5" />
                        </Link>
                      </div>
                    </div>
                    <button
                      type="button"
                      aria-label="Dismiss notification"
                      onClick={() => void api.dismissNotification(n.id).then(() => loadAll())}
                      className="rounded p-1 text-zinc-500 hover:bg-zinc-800 hover:text-rose-400"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {n.status === "unread" && (
                      <button
                        type="button"
                        onClick={() => void api.markNotificationRead(n.id).then(() => loadAll())}
                        className="rounded border border-zinc-700 px-2 py-0.5 text-[11px] text-zinc-200 hover:bg-zinc-800"
                      >
                        Mark read
                      </button>
                    )}
                    {SNOOZE_PRESETS.map((s) => (
                      <button
                        key={s.minutes}
                        type="button"
                        onClick={() => void api.snoozeNotification(n.id, s.minutes).then(() => loadAll())}
                        className="rounded border border-zinc-800 px-2 py-0.5 text-[11px] text-zinc-400 hover:border-indigo-500/40 hover:text-indigo-200"
                      >
                        Snooze {s.label}
                      </button>
                    ))}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Quiet Hours & Recurring Tasks */}
        <div className="space-y-5 lg:col-span-5">
          {prefs && (
            <section className="space-y-3 rounded-xl border border-zinc-800 bg-surface p-5 text-xs">
              <h2 className="text-sm font-semibold text-white">Reminder &amp; Quiet Hours Preferences</h2>
              <div className="flex items-center justify-between">
                <span className="text-zinc-300">Default reminder (minutes before)</span>
                <select
                  value={prefs.default_reminder_minutes}
                  onChange={(e) => void handleSavePrefs({ default_reminder_minutes: Number(e.target.value) })}
                  className="rounded border border-zinc-700 bg-canvas px-2 py-1 text-white"
                >
                  {[5, 10, 15, 30, 60, 120, 1440, 2880].map((m) => (
                    <option key={m} value={m}>
                      {m < 60 ? `${m}m` : m < 1440 ? `${m / 60}h` : `${m / 1440}d`}
                    </option>
                  ))}
                </select>
              </div>
              <label className="flex items-center justify-between text-zinc-300">
                <span>Quiet hours enabled</span>
                <input
                  type="checkbox"
                  checked={prefs.quiet_hours_enabled}
                  onChange={(e) => void handleSavePrefs({ quiet_hours_enabled: e.target.checked })}
                  className="accent-indigo-500"
                />
              </label>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="time"
                  value={prefs.quiet_hours_start}
                  onChange={(e) => void handleSavePrefs({ quiet_hours_start: e.target.value })}
                  className="rounded border border-zinc-700 bg-canvas px-2 py-1 text-white"
                />
                <input
                  type="time"
                  value={prefs.quiet_hours_end}
                  onChange={(e) => void handleSavePrefs({ quiet_hours_end: e.target.value })}
                  className="rounded border border-zinc-700 bg-canvas px-2 py-1 text-white"
                />
              </div>
              <label className="flex items-center justify-between text-zinc-300">
                <span>Urgent bypasses quiet hours</span>
                <input
                  type="checkbox"
                  checked={prefs.urgent_bypass_quiet_hours}
                  onChange={(e) => void handleSavePrefs({ urgent_bypass_quiet_hours: e.target.checked })}
                  className="accent-indigo-500"
                />
              </label>
              <div className="border-t border-zinc-800 pt-2 text-[11px] text-zinc-400">
                Web/PWA Push:{" "}
                <strong className={pushConfigured ? "text-emerald-300" : "text-amber-300"}>
                  {pushConfigured
                    ? pushSubsCount > 0
                      ? `Subscribed (${pushSubsCount})`
                      : "Ready (not subscribed)"
                    : "Not configured (VAPID keys missing)"}
                </strong>
              </div>
            </section>
          )}

          {/* Recurring Tasks */}
          <section className="space-y-3 rounded-xl border border-zinc-800 bg-surface p-5 text-xs">
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <Repeat className="h-4 w-4 text-emerald-400" />
              Recurring Tasks (RRULE)
            </div>
            <form onSubmit={(e) => void handleCreateRule(e)} className="space-y-2">
              <input
                required
                value={recTitle}
                onChange={(e) => setRecTitle(e.target.value)}
                placeholder="e.g., Practice DSA or Gym"
                className="w-full rounded border border-zinc-700 bg-canvas px-2.5 py-1.5 text-white"
              />
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={recRrule}
                  onChange={(e) => setRecRrule(e.target.value)}
                  className="rounded border border-zinc-700 bg-canvas px-2 py-1.5 text-white"
                >
                  <option value="FREQ=DAILY">Daily</option>
                  <option value="FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR">Weekdays</option>
                  <option value="FREQ=WEEKLY;BYDAY=MO,WE,FR">Mon / Wed / Fri</option>
                  <option value="FREQ=WEEKLY;BYDAY=FR">Every Friday</option>
                  <option value="FREQ=MONTHLY">Monthly</option>
                </select>
                <input
                  type="time"
                  value={recTime}
                  onChange={(e) => setRecTime(e.target.value)}
                  className="rounded border border-zinc-700 bg-canvas px-2 py-1.5 text-white"
                />
              </div>
              <button
                type="submit"
                className="inline-flex w-full items-center justify-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 font-medium text-white hover:bg-emerald-500"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Recurring Task
              </button>
            </form>

            {rules.length > 0 && (
              <ul className="space-y-1.5 border-t border-zinc-800 pt-2">
                {rules.map((r) => (
                  <li key={r.id} className="flex items-center justify-between gap-2 rounded bg-canvas px-2.5 py-2">
                    <div>
                      <div className="font-medium text-zinc-100">{r.title}</div>
                      <div className="text-[10px] text-zinc-500">
                        {r.rrule} · {r.time_of_day}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void api.updateRecurrenceRule(r.id, { is_paused: !r.is_paused }).then(() => loadAll())}
                      className="rounded border border-zinc-700 px-2 py-0.5 text-[10px] text-zinc-300"
                    >
                      {r.is_paused ? "Resume" : "Pause"}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
