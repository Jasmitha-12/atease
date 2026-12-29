"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  Calendar as CalendarIcon,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  MapPin,
  Plus,
  RefreshCw,
  Repeat,
  Search,
  Trash2,
  X,
} from "lucide-react";

import { useAuth } from "@/components/AuthProvider";
import { api, ApiError } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import type {
  CalendarEventItem,
  CalendarListItem,
  CalendarSyncLog,
  PriorityType,
  TaskItem,
} from "@/lib/types";

type ViewMode = "month" | "week" | "day" | "agenda";

type SelectedItem =
  | { kind: "event"; data: CalendarEventItem }
  | { kind: "task"; data: TaskItem }
  | null;

const CATEGORIES = ["all", "meeting", "work", "personal", "study", "general"] as const;
const HOURS = Array.from({ length: 18 }, (_, i) => i + 6); // 06:00 .. 23:00

function sameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
}

function endOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);
}

function startOfWeek(d: Date): Date {
  const copy = startOfDay(d);
  copy.setDate(copy.getDate() - copy.getDay());
  return copy;
}

function getMonthGridDays(anchor: Date): Date[] {
  const first = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
  const start = startOfWeek(first);
  return Array.from({ length: 42 }, (_, i) => {
    const day = new Date(start);
    day.setDate(start.getDate() + i);
    return day;
  });
}

function toInputDate(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function toInputDateTime(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${toInputDate(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function CalendarPage() {
  const { user } = useAuth();
  const tz = user?.timezone || "Asia/Kolkata";

  const [view, setView] = useState<ViewMode>("month");
  const [anchorDate, setAnchorDate] = useState<Date>(() => new Date());
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [calendarFilter, setCalendarFilter] = useState<string>("all");
  const [showGoogleEvents, setShowGoogleEvents] = useState(true);
  const [showTaskDeadlines, setShowTaskDeadlines] = useState(true);

  const [calendars, setCalendars] = useState<CalendarListItem[]>([]);
  const [events, setEvents] = useState<CalendarEventItem[]>([]);
  const [taskDeadlines, setTaskDeadlines] = useState<TaskItem[]>([]);
  const [lastSync, setLastSync] = useState<CalendarSyncLog | null>(null);

  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [selected, setSelected] = useState<SelectedItem>(null);

  // Create modal state (with explicit confirmation before writing to Google Calendar)
  const [modalMode, setModalMode] = useState<"event" | "task" | null>(null);
  const [confirmGoogleWrite, setConfirmGoogleWrite] = useState(false);
  const [confirmDeleteEvent, setConfirmDeleteEvent] = useState<CalendarEventItem | null>(null);
  const [editingEventId, setEditingEventId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [formTitle, setFormTitle] = useState("");
  const [formDesc, setFormDesc] = useState("");
  const [formLocation, setFormLocation] = useState("");
  const [formCategory, setFormCategory] = useState("meeting");
  const [formStart, setFormStart] = useState(() => {
    const d = new Date();
    d.setMinutes(0, 0, 0);
    d.setHours(d.getHours() + 1);
    return toInputDateTime(d);
  });
  const [formEnd, setFormEnd] = useState(() => {
    const d = new Date();
    d.setMinutes(0, 0, 0);
    d.setHours(d.getHours() + 2);
    return toInputDateTime(d);
  });
  const [formAllDay, setFormAllDay] = useState(false);
  const [formSyncGoogle, setFormSyncGoogle] = useState(true);
  const [formCalendarId, setFormCalendarId] = useState("primary");
  const [formPriority, setFormPriority] = useState<PriorityType>("medium");

  const visibleRange = useMemo(() => {
    if (view === "month") {
      const days = getMonthGridDays(anchorDate);
      return { start: startOfDay(days[0]), end: endOfDay(days[days.length - 1]) };
    }
    if (view === "week") {
      const s = startOfWeek(anchorDate);
      const e = new Date(s);
      e.setDate(s.getDate() + 6);
      return { start: startOfDay(s), end: endOfDay(e) };
    }
    if (view === "day") {
      return { start: startOfDay(anchorDate), end: endOfDay(anchorDate) };
    }
    const s = startOfDay(anchorDate);
    const e = new Date(s);
    e.setDate(s.getDate() + 30);
    return { start: s, end: endOfDay(e) };
  }, [anchorDate, view]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.getUnifiedCalendar({
        start: visibleRange.start.toISOString(),
        end: visibleRange.end.toISOString(),
        calendar_id: calendarFilter,
        category: categoryFilter,
        q: search,
      });
      setEvents(data.events);
      setTaskDeadlines(data.task_deadlines);
      setLastSync(data.last_sync);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load calendar data.");
    } finally {
      setLoading(false);
    }
  }, [visibleRange, calendarFilter, categoryFilter, search]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    void api
      .listGoogleCalendars()
      .then((cals) => setCalendars(cals))
      .catch(() => setCalendars([]));
  }, []);

  async function handleSync() {
    setSyncing(true);
    setError(null);
    setNotice(null);
    try {
      const log = await api.syncCalendar({
        calendar_id: calendarFilter === "all" ? "primary" : calendarFilter,
      });
      setLastSync(log);
      setNotice(
        `Synced (${log.sync_mode}): ${log.events_fetched} fetched, ${log.events_upserted} updated.`
      );
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Google Calendar sync failed.");
    } finally {
      setSyncing(false);
    }
  }

  function navigatePeriod(direction: -1 | 1) {
    const next = new Date(anchorDate);
    if (view === "month") next.setMonth(next.getMonth() + direction);
    else if (view === "week") next.setDate(next.getDate() + 7 * direction);
    else if (view === "day") next.setDate(next.getDate() + direction);
    else next.setDate(next.getDate() + 14 * direction);
    setAnchorDate(next);
  }

  function openCreateEvent() {
    setEditingEventId(null);
    setFormTitle("");
    setFormDesc("");
    setFormLocation("");
    setFormCategory("meeting");
    const s = new Date(anchorDate);
    s.setHours(15, 0, 0, 0);
    const e = new Date(anchorDate);
    e.setHours(16, 0, 0, 0);
    setFormStart(toInputDateTime(s));
    setFormEnd(toInputDateTime(e));
    setFormAllDay(false);
    setFormSyncGoogle(calendars.length > 0);
    setFormCalendarId("primary");
    setConfirmGoogleWrite(false);
    setModalMode("event");
  }

  function openEditEvent(ev: CalendarEventItem) {
    setEditingEventId(ev.id);
    setFormTitle(ev.title);
    setFormDesc(ev.description || "");
    setFormLocation(ev.location || "");
    setFormCategory(ev.category || "meeting");
    setFormStart(toInputDateTime(new Date(ev.start_at)));
    setFormEnd(toInputDateTime(new Date(ev.end_at)));
    setFormAllDay(ev.is_all_day);
    setFormSyncGoogle(ev.source === "google_calendar");
    setFormCalendarId(ev.calendar_id);
    setConfirmGoogleWrite(false);
    setModalMode("event");
  }

  function openCreateTask() {
    setFormTitle("");
    setFormDesc("");
    setFormPriority("medium");
    const s = new Date(anchorDate);
    s.setHours(17, 0, 0, 0);
    setFormStart(toInputDateTime(s));
    setModalMode("task");
  }

  async function submitModal(e: React.FormEvent) {
    e.preventDefault();
    if (modalMode === "event" && formSyncGoogle && !confirmGoogleWrite) {
      setConfirmGoogleWrite(true);
      return;
    }

    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      if (modalMode === "task") {
        await api.createTask({
          title: formTitle,
          description: formDesc || undefined,
          priority: formPriority,
          due_at: formStart ? new Date(formStart).toISOString() : null,
          timezone: tz,
        });
        setNotice(`Task deadline "${formTitle}" added to LifeOS (no Google event created).`);
      } else if (modalMode === "event") {
        const startIso = new Date(formStart).toISOString();
        const endIso = new Date(formEnd).toISOString();
        if (editingEventId) {
          const updated = await api.updateCalendarEvent(editingEventId, {
            title: formTitle,
            description: formDesc || null,
            location: formLocation || null,
            category: formCategory,
            start_at: startIso,
            end_at: endIso,
            is_all_day: formAllDay,
            timezone: tz,
          });
          setSelected({ kind: "event", data: updated });
          setNotice(`Updated "${updated.title}".`);
        } else {
          const created = await api.createCalendarEvent({
            title: formTitle,
            description: formDesc || null,
            location: formLocation || null,
            category: formCategory,
            start_at: startIso,
            end_at: endIso,
            is_all_day: formAllDay,
            timezone: tz,
            calendar_id: formCalendarId,
            sync_to_google: formSyncGoogle,
            idempotency_key: `ui-${formTitle.trim().toLowerCase()}-${startIso}`.slice(0, 120),
          });
          setSelected({ kind: "event", data: created.event });
          setNotice(
            formSyncGoogle
              ? `Created "${created.event.title}" in Google Calendar.`
              : `Created local event "${created.event.title}".`
          );
        }
      }
      setModalMode(null);
      setConfirmGoogleWrite(false);
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to save item.");
    } finally {
      setSaving(false);
    }
  }

  async function handleConfirmDeleteEvent() {
    if (!confirmDeleteEvent) return;
    setSaving(true);
    setError(null);
    try {
      await api.deleteCalendarEvent(confirmDeleteEvent.id);
      setNotice(`Deleted "${confirmDeleteEvent.title}".`);
      if (selected?.kind === "event" && selected.data.id === confirmDeleteEvent.id) {
        setSelected(null);
      }
      setConfirmDeleteEvent(null);
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to delete event.");
    } finally {
      setSaving(false);
    }
  }

  const displayedEvents = showGoogleEvents ? events : [];
  const displayedTasks = showTaskDeadlines ? taskDeadlines : [];
  const today = new Date();
  const monthDays = useMemo(() => getMonthGridDays(anchorDate), [anchorDate]);
  const weekDays = useMemo(() => {
    const start = startOfWeek(anchorDate);
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      return d;
    });
  }, [anchorDate]);

  function getTaskBadgeClass(task: TaskItem): string {
    if (task.status === "done") return "border-emerald-500/30 bg-emerald-500/10 text-emerald-300 line-through";
    if (task.due_at && new Date(task.due_at) < today) {
      return "border-rose-500/40 bg-rose-500/15 text-rose-200";
    }
    return "border-amber-500/35 bg-amber-500/10 text-amber-200";
  }

  const headerLabel =
    view === "month"
      ? anchorDate.toLocaleDateString("en-IN", { month: "long", year: "numeric" })
      : view === "day"
      ? anchorDate.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "long", year: "numeric" })
      : `${visibleRange.start.toLocaleDateString("en-IN", { day: "numeric", month: "short" })} – ${visibleRange.end.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}`;

  return (
    <div className="space-y-4">
      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-surface p-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setAnchorDate(new Date())}
            className="rounded-lg border border-zinc-700 bg-canvas px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
          >
            Today
          </button>
          <div className="flex items-center">
            <button
              type="button"
              aria-label="Previous period"
              onClick={() => navigatePeriod(-1)}
              className="rounded-l-lg border border-zinc-700 bg-canvas p-1.5 text-zinc-300 hover:bg-zinc-800"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              aria-label="Next period"
              onClick={() => navigatePeriod(1)}
              className="rounded-r-lg border border-l-0 border-zinc-700 bg-canvas p-1.5 text-zinc-300 hover:bg-zinc-800"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
          <h1 className="ml-1 text-base font-semibold text-white">{headerLabel}</h1>
          <input
            type="date"
            aria-label="Jump to date"
            value={toInputDate(anchorDate)}
            onChange={(e) => {
              if (e.target.value) setAnchorDate(new Date(`${e.target.value}T12:00:00`));
            }}
            className="rounded-lg border border-zinc-800 bg-canvas px-2 py-1 text-xs text-zinc-300"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-zinc-500" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search events & tasks..."
              className="w-44 rounded-lg border border-zinc-800 bg-canvas py-1.5 pl-8 pr-2 text-xs text-white focus:border-indigo-400 focus:outline-none"
            />
          </div>

          <div className="flex rounded-lg border border-zinc-800 bg-canvas p-0.5">
            {(["month", "week", "day", "agenda"] as const).map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => setView(v)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium capitalize transition-colors ${
                  view === v ? "bg-indigo-500 text-white" : "text-zinc-400 hover:text-white"
                }`}
              >
                {v}
              </button>
            ))}
          </div>

          <button
            type="button"
            disabled={syncing}
            onClick={() => void handleSync()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-canvas px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`} />
            {syncing ? "Syncing..." : "Sync"}
          </button>
        </div>
      </div>

      {error && (
        <div role="alert" className="flex items-center gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-sm text-rose-300">
          <AlertCircle className="h-4 w-4 shrink-0" />
          {error}
        </div>
      )}
      {notice && (
        <div role="status" className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 text-sm text-emerald-300">
          {notice}
        </div>
      )}

      {/* Main 3-column layout */}
      <div className="grid gap-4 lg:grid-cols-12">
        {/* Left Sidebar */}
        <aside className="space-y-4 lg:col-span-3">
          <div className="flex flex-col gap-2 rounded-xl border border-zinc-800 bg-surface p-3">
            <button
              type="button"
              onClick={openCreateEvent}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-indigo-500 px-3 py-2 text-xs font-medium text-white hover:bg-indigo-400"
            >
              <Plus className="h-4 w-4" />
              Create Event
            </button>
            <button
              type="button"
              onClick={openCreateTask}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-zinc-700 bg-canvas px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
            >
              <CheckCircle2 className="h-3.5 w-3.5 text-amber-400" />
              Create Task Deadline
            </button>
          </div>

          {/* Mini Calendar */}
          <div className="rounded-xl border border-zinc-800 bg-surface p-3">
            <div className="mb-2 text-center text-xs font-semibold text-zinc-200">
              {anchorDate.toLocaleDateString("en-IN", { month: "short", year: "numeric" })}
            </div>
            <div className="grid grid-cols-7 gap-0.5 text-center text-[10px] text-zinc-500">
              {["S", "M", "T", "W", "T", "F", "S"].map((d, i) => (
                <div key={i} className="py-0.5">{d}</div>
              ))}
              {monthDays.map((d, i) => {
                const isCurMonth = d.getMonth() === anchorDate.getMonth();
                const isToday = sameDay(d, today);
                const isSelected = sameDay(d, anchorDate);
                return (
                  <button
                    key={i}
                    type="button"
                    onClick={() => setAnchorDate(d)}
                    className={`rounded-md py-1 text-[11px] ${
                      isToday
                        ? "bg-indigo-500 font-semibold text-white"
                        : isSelected
                        ? "bg-indigo-500/25 text-indigo-200"
                        : isCurMonth
                        ? "text-zinc-300 hover:bg-zinc-800"
                        : "text-zinc-600 hover:bg-zinc-800/50"
                    }`}
                  >
                    {d.getDate()}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Layers / Calendars */}
          <div className="space-y-3 rounded-xl border border-zinc-800 bg-surface p-3 text-xs">
            <div className="font-semibold uppercase tracking-wider text-zinc-500">My Calendars</div>
            <label className="flex cursor-pointer items-center gap-2 text-zinc-200">
              <input
                type="checkbox"
                checked={showGoogleEvents}
                onChange={(e) => setShowGoogleEvents(e.target.checked)}
                className="accent-indigo-500"
              />
              <span className="h-2.5 w-2.5 rounded-sm bg-indigo-500" />
              Google Calendar Events
            </label>
            <label className="flex cursor-pointer items-center gap-2 text-zinc-200">
              <input
                type="checkbox"
                checked={showTaskDeadlines}
                onChange={(e) => setShowTaskDeadlines(e.target.checked)}
                className="accent-amber-500"
              />
              <span className="h-2.5 w-2.5 rounded-full bg-amber-400" />
              LifeOS Task Deadlines
            </label>

            {calendars.length > 0 && (
              <div>
                <label htmlFor="cal-selector" className="mb-1 block text-[11px] text-zinc-400">
                  Google Calendar Filter
                </label>
                <select
                  id="cal-selector"
                  value={calendarFilter}
                  onChange={(e) => setCalendarFilter(e.target.value)}
                  className="w-full rounded-md border border-zinc-700 bg-canvas px-2 py-1.5 text-xs text-white"
                >
                  <option value="all">All synced calendars</option>
                  {calendars.map((c) => (
                    <option key={c.id} value={c.primary ? "primary" : c.id}>
                      {c.summary}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label htmlFor="cat-filter" className="mb-1 block text-[11px] text-zinc-400">
                Category
              </label>
              <select
                id="cat-filter"
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="w-full rounded-md border border-zinc-700 bg-canvas px-2 py-1.5 text-xs capitalize text-white"
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c} className="capitalize">
                    {c}
                  </option>
                ))}
              </select>
            </div>

            {lastSync && (
              <div className="border-t border-zinc-800 pt-2 text-[11px] text-zinc-500">
                Last sync: {lastSync.completed_at ? formatDateTime(lastSync.completed_at, tz) : lastSync.status}
              </div>
            )}
          </div>
        </aside>

        {/* Main Calendar Grid */}
        <section className={`rounded-xl border border-zinc-800 bg-surface p-3 ${selected ? "lg:col-span-6" : "lg:col-span-9"}`}>
          {loading ? (
            <div className="h-96 animate-pulse rounded-lg bg-canvas" />
          ) : view === "month" ? (
            <div>
              <div className="mb-1 grid grid-cols-7 text-center text-[11px] font-medium text-zinc-400">
                {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
                  <div key={d} className="py-1">{d}</div>
                ))}
              </div>
              <div className="grid grid-cols-7 gap-px overflow-hidden rounded-lg border border-zinc-800 bg-zinc-800">
                {monthDays.map((day, idx) => {
                  const isToday = sameDay(day, today);
                  const isCurMonth = day.getMonth() === anchorDate.getMonth();
                  const dayEvents = displayedEvents.filter((ev) => sameDay(new Date(ev.start_at), day));
                  const dayTasks = displayedTasks.filter((t) => t.due_at && sameDay(new Date(t.due_at), day));
                  return (
                    <div
                      key={idx}
                      className={`min-h-[96px] p-1.5 ${isCurMonth ? "bg-surface" : "bg-canvas/70"}`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setAnchorDate(day);
                          setView("day");
                        }}
                        className={`mb-1 inline-flex h-6 w-6 items-center justify-center rounded-full text-xs ${
                          isToday ? "bg-indigo-500 font-semibold text-white" : isCurMonth ? "text-zinc-200 hover:bg-zinc-800" : "text-zinc-500"
                        }`}
                      >
                        {day.getDate()}
                      </button>
                      <div className="space-y-1">
                        {dayEvents.slice(0, 3).map((ev) => (
                          <button
                            key={ev.id}
                            type="button"
                            onClick={() => setSelected({ kind: "event", data: ev })}
                            className="block w-full truncate rounded border border-indigo-500/30 bg-indigo-500/20 px-1.5 py-0.5 text-left text-[10px] font-medium text-indigo-200 hover:bg-indigo-500/30"
                          >
                            {ev.is_all_day ? ev.title : `${new Date(ev.start_at).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false })} ${ev.title}`}
                          </button>
                        ))}
                        {dayTasks.slice(0, 2).map((t) => (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => setSelected({ kind: "task", data: t })}
                            className={`block w-full truncate rounded border px-1.5 py-0.5 text-left text-[10px] font-medium ${getTaskBadgeClass(t)}`}
                          >
                            ◆ {t.title}
                          </button>
                        ))}
                        {dayEvents.length + dayTasks.length > 5 && (
                          <div className="px-1 text-[10px] text-zinc-500">
                            +{dayEvents.length + dayTasks.length - 5} more
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : view === "agenda" ? (
            <div className="space-y-3">
              {displayedEvents.length === 0 && displayedTasks.length === 0 ? (
                <div className="rounded-lg border border-dashed border-zinc-800 p-10 text-center text-sm text-zinc-400">
                  No events or task deadlines in this range. Click Sync or Create Event.
                </div>
              ) : (
                <>
                  {displayedEvents.map((ev) => (
                    <button
                      key={ev.id}
                      type="button"
                      onClick={() => setSelected({ kind: "event", data: ev })}
                      className="flex w-full items-center justify-between gap-3 rounded-lg border border-indigo-500/30 bg-indigo-500/10 p-3 text-left hover:bg-indigo-500/20"
                    >
                      <div>
                        <div className="text-sm font-medium text-white">{ev.title}</div>
                        <div className="mt-0.5 text-xs text-indigo-300">
                          {ev.is_all_day ? "All day" : formatDateTime(ev.start_at, tz)}
                          {ev.location ? ` · ${ev.location}` : ""}
                        </div>
                      </div>
                      <span className="rounded bg-indigo-500/20 px-2 py-0.5 text-[10px] uppercase text-indigo-200">
                        Event
                      </span>
                    </button>
                  ))}
                  {displayedTasks.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setSelected({ kind: "task", data: t })}
                      className={`flex w-full items-center justify-between gap-3 rounded-lg border p-3 text-left ${getTaskBadgeClass(t)}`}
                    >
                      <div>
                        <div className="text-sm font-medium">◆ {t.title}</div>
                        <div className="mt-0.5 text-xs opacity-80">
                          Deadline: {formatDateTime(t.due_at, tz)}
                        </div>
                      </div>
                      <span className="rounded border border-current/30 px-2 py-0.5 text-[10px] uppercase">
                        Task
                      </span>
                    </button>
                  ))}
                </>
              )}
            </div>
          ) : (
            /* Week / Day time-slot grid */
            <div className="overflow-x-auto">
              <div className={`grid min-w-[600px] ${view === "week" ? "grid-cols-8" : "grid-cols-2"}`}>
                <div className="w-16" />
                {(view === "week" ? weekDays : [anchorDate]).map((d, i) => (
                  <div
                    key={i}
                    className={`border-b border-zinc-800 py-2 text-center text-xs font-medium ${
                      sameDay(d, today) ? "text-indigo-400" : "text-zinc-300"
                    }`}
                  >
                    {d.toLocaleDateString("en-IN", { weekday: "short", day: "numeric" })}
                  </div>
                ))}
                {HOURS.map((hour) => (
                  <React.Fragment key={hour}>
                    <div className="border-r border-t border-zinc-800/70 pr-2 pt-1 text-right text-[10px] text-zinc-500">
                      {String(hour).padStart(2, "0")}:00
                    </div>
                    {(view === "week" ? weekDays : [anchorDate]).map((day, di) => {
                      const slotEvents = displayedEvents.filter((ev) => {
                        const s = new Date(ev.start_at);
                        return sameDay(s, day) && s.getHours() === hour;
                      });
                      const slotTasks = displayedTasks.filter((t) => {
                        if (!t.due_at) return false;
                        const s = new Date(t.due_at);
                        return sameDay(s, day) && s.getHours() === hour;
                      });
                      return (
                        <div
                          key={di}
                          className="min-h-[44px] border-r border-t border-zinc-800/70 p-0.5"
                        >
                          {slotEvents.map((ev) => (
                            <button
                              key={ev.id}
                              type="button"
                              onClick={() => setSelected({ kind: "event", data: ev })}
                              className="mb-0.5 block w-full truncate rounded bg-indigo-500/25 px-1.5 py-0.5 text-left text-[10px] text-indigo-100 hover:bg-indigo-500/40"
                            >
                              {ev.title}
                            </button>
                          ))}
                          {slotTasks.map((t) => (
                            <button
                              key={t.id}
                              type="button"
                              onClick={() => setSelected({ kind: "task", data: t })}
                              className={`mb-0.5 block w-full truncate rounded border px-1.5 py-0.5 text-left text-[10px] ${getTaskBadgeClass(t)}`}
                            >
                              ◆ {t.title}
                            </button>
                          ))}
                        </div>
                      );
                    })}
                  </React.Fragment>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* Right Details Panel */}
        {selected && (
          <aside className="space-y-4 rounded-xl border border-zinc-800 bg-surface p-4 lg:col-span-3">
            <div className="flex items-start justify-between gap-2">
              <span className="rounded bg-zinc-800 px-2 py-0.5 text-[10px] uppercase tracking-wider text-zinc-300">
                {selected.kind === "event" ? "Calendar Event" : "Task Deadline"}
              </span>
              <button
                type="button"
                aria-label="Close details"
                onClick={() => setSelected(null)}
                className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {selected.kind === "event" ? (
              <div className="space-y-3 text-xs">
                <h2 className="text-base font-semibold text-white">{selected.data.title}</h2>
                <div className="flex items-center gap-2 text-zinc-300">
                  <Clock className="h-3.5 w-3.5 text-indigo-400" />
                  <span>
                    {selected.data.is_all_day
                      ? "All day"
                      : `${formatDateTime(selected.data.start_at, tz)} → ${formatDateTime(selected.data.end_at, tz)}`}
                  </span>
                </div>
                {selected.data.location && (
                  <div className="flex items-center gap-2 text-zinc-300">
                    <MapPin className="h-3.5 w-3.5 text-zinc-400" />
                    <span>{selected.data.location}</span>
                  </div>
                )}
                {selected.data.recurrence_rule && (
                  <div className="flex items-center gap-2 text-zinc-400">
                    <Repeat className="h-3.5 w-3.5" />
                    <span className="break-all">{selected.data.recurrence_rule}</span>
                  </div>
                )}
                {selected.data.description && (
                  <p className="rounded-lg bg-canvas p-2.5 text-zinc-300">{selected.data.description}</p>
                )}
                <div className="text-[11px] text-zinc-500">
                  Source: {selected.data.source === "google_calendar" ? "Google Calendar" : "Local LifeOS"} · Category: {selected.data.category}
                </div>
                {selected.data.html_link && (
                  <a
                    href={selected.data.html_link}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-indigo-400 hover:text-indigo-300"
                  >
                    Open in Google Calendar <ExternalLink className="h-3 w-3" />
                  </a>
                )}
                <div className="flex gap-2 border-t border-zinc-800 pt-3">
                  <button
                    type="button"
                    onClick={() => openEditEvent(selected.data)}
                    className="flex-1 rounded-lg border border-zinc-700 px-3 py-1.5 font-medium text-zinc-200 hover:bg-zinc-800"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteEvent(selected.data)}
                    className="inline-flex items-center justify-center gap-1 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-1.5 font-medium text-rose-300 hover:bg-rose-500/20"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3 text-xs">
                <h2 className="text-base font-semibold text-white">◆ {selected.data.title}</h2>
                <div className="flex items-center gap-2 text-amber-300">
                  <CalendarIcon className="h-3.5 w-3.5" />
                  <span>Deadline: {formatDateTime(selected.data.due_at, tz)}</span>
                </div>
                <div className="text-zinc-400">
                  Status: <span className="capitalize text-zinc-200">{selected.data.status.replace("_", " ")}</span> · Priority:{" "}
                  <span className="capitalize text-zinc-200">{selected.data.priority}</span>
                </div>
                {selected.data.evidence_quote && (
                  <blockquote className="rounded-lg bg-canvas p-2.5 italic text-zinc-400">
                    &ldquo;{selected.data.evidence_quote}&rdquo;
                  </blockquote>
                )}
                <Link
                  href="/tasks"
                  className="inline-flex w-full items-center justify-center rounded-lg border border-zinc-700 px-3 py-1.5 font-medium text-indigo-300 hover:bg-zinc-800"
                >
                  Open in Tasks
                </Link>
              </div>
            )}
          </aside>
        )}
      </div>

      {/* Create / Edit Modal */}
      {modalMode && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <form
            onSubmit={(e) => void submitModal(e)}
            className="w-full max-w-md space-y-4 rounded-2xl border border-zinc-800 bg-surface p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-white">
                {modalMode === "task"
                  ? "Create Task Deadline"
                  : editingEventId
                  ? "Edit Calendar Event"
                  : "Create Calendar Event"}
              </h2>
              <button
                type="button"
                onClick={() => {
                  setModalMode(null);
                  setConfirmGoogleWrite(false);
                }}
                className="rounded p-1 text-zinc-400 hover:bg-zinc-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {confirmGoogleWrite && (
              <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-200">
                This will {editingEventId ? "update" : "create"} a real event on your connected Google Calendar ({formCalendarId}). Click Confirm to proceed.
              </div>
            )}

            <input
              required
              value={formTitle}
              onChange={(e) => setFormTitle(e.target.value)}
              placeholder={modalMode === "task" ? "Task title" : "Event title"}
              className="w-full rounded-lg border border-zinc-700 bg-canvas px-3 py-2 text-sm text-white"
            />

            {modalMode === "task" ? (
              <div className="grid grid-cols-2 gap-3">
                <input
                  type="datetime-local"
                  value={formStart}
                  onChange={(e) => setFormStart(e.target.value)}
                  className="rounded-lg border border-zinc-700 bg-canvas px-3 py-2 text-xs text-white"
                />
                <select
                  value={formPriority}
                  onChange={(e) => setFormPriority(e.target.value as PriorityType)}
                  className="rounded-lg border border-zinc-700 bg-canvas px-3 py-2 text-xs text-white"
                >
                  <option value="low">Low</option>
                  <option value="medium">Medium</option>
                  <option value="high">High</option>
                  <option value="urgent">Urgent</option>
                </select>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-[11px] text-zinc-400">Start</label>
                    <input
                      required
                      type="datetime-local"
                      value={formStart}
                      onChange={(e) => setFormStart(e.target.value)}
                      className="w-full rounded-lg border border-zinc-700 bg-canvas px-2 py-1.5 text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-zinc-400">End</label>
                    <input
                      required
                      type="datetime-local"
                      value={formEnd}
                      onChange={(e) => setFormEnd(e.target.value)}
                      className="w-full rounded-lg border border-zinc-700 bg-canvas px-2 py-1.5 text-xs text-white"
                    />
                  </div>
                </div>
                <input
                  value={formLocation}
                  onChange={(e) => setFormLocation(e.target.value)}
                  placeholder="Location (optional)"
                  className="w-full rounded-lg border border-zinc-700 bg-canvas px-3 py-2 text-sm text-white"
                />
                <div className="flex items-center justify-between gap-2 text-xs text-zinc-300">
                  <label className="flex items-center gap-2">
                    <input type="checkbox" checked={formAllDay} onChange={(e) => setFormAllDay(e.target.checked)} />
                    All day
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={formSyncGoogle}
                      disabled={Boolean(editingEventId)}
                      onChange={(e) => setFormSyncGoogle(e.target.checked)}
                    />
                    Save to Google Calendar
                  </label>
                </div>
              </>
            )}

            <textarea
              rows={2}
              value={formDesc}
              onChange={(e) => setFormDesc(e.target.value)}
              placeholder="Description (optional)"
              className="w-full rounded-lg border border-zinc-700 bg-canvas px-3 py-2 text-xs text-white"
            />

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setModalMode(null);
                  setConfirmGoogleWrite(false);
                }}
                className="rounded-lg border border-zinc-700 px-3 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-lg bg-indigo-500 px-4 py-1.5 text-xs font-medium text-white hover:bg-indigo-400 disabled:opacity-50"
              >
                {saving
                  ? "Saving..."
                  : confirmGoogleWrite
                  ? "Confirm & Save to Google"
                  : modalMode === "task"
                  ? "Create Task Deadline"
                  : editingEventId
                  ? "Save Changes"
                  : "Create Event"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {confirmDeleteEvent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-sm space-y-4 rounded-2xl border border-zinc-800 bg-surface p-6">
            <h2 className="text-base font-semibold text-white">Delete Event?</h2>
            <p className="text-xs text-zinc-300">
              Delete &ldquo;{confirmDeleteEvent.title}&rdquo;
              {confirmDeleteEvent.source === "google_calendar" ? " from your Google Calendar as well?" : "?"}
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteEvent(null)}
                className="rounded-lg border border-zinc-700 px-3 py-1.5 text-xs text-zinc-300"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleConfirmDeleteEvent()}
                className="rounded-lg bg-rose-600 px-4 py-1.5 text-xs font-medium text-white hover:bg-rose-500 disabled:opacity-50"
              >
                Confirm Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
