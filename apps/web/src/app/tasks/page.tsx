"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Bell,
  Calendar as CalendarIcon,
  CheckCircle2,
  Circle,
  Plus,
  Quote,
  Search,
  Trash2,
} from "lucide-react";

import { useAuth } from "@/components/AuthProvider";
import { api, ApiError } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import type { CalendarEventItem, PriorityType, TaskItem, TaskStatus } from "@/lib/types";

type SmartTab = "all" | "today" | "upcoming" | "overdue" | "completed" | "events";

export default function TasksPage() {
  const { user } = useAuth();
  const tz = user?.timezone || "Asia/Kolkata";

  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [events, setEvents] = useState<CalendarEventItem[]>([]);
  const [smartTab, setSmartTab] = useState<SmartTab>("all");
  const [groupBy, setGroupBy] = useState<"none" | "priority" | "category">("none");
  const [priorityFilter, setPriorityFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Quick manual task form
  const [showCreate, setShowCreate] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newPriority, setNewPriority] = useState<PriorityType>("medium");
  const [newCategory, setNewCategory] = useState("general");
  const [newDue, setNewDue] = useState("");
  const [creating, setCreating] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [taskList, calData] = await Promise.all([
        api.listTasks({ priority: priorityFilter, q: query }),
        api.getUnifiedCalendar({ q: query }).catch(() => ({ events: [], task_deadlines: [], last_sync: null })),
      ]);
      setTasks(taskList);
      setEvents(calData.events);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load tasks.");
    } finally {
      setLoading(false);
    }
  }, [priorityFilter, query]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setCreating(true);
    setError(null);
    try {
      await api.createTask({
        title: newTitle,
        priority: newPriority,
        category: newCategory,
        due_at: newDue ? new Date(newDue).toISOString() : null,
        timezone: tz,
      });
      setNewTitle("");
      setNewDue("");
      setShowCreate(false);
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to create task.");
    } finally {
      setCreating(false);
    }
  }

  async function handleCreateFollowUpFromEvent(ev: CalendarEventItem) {
    setError(null);
    try {
      await api.createTask({
        title: `Follow up: ${ev.title}`,
        description: `Created from Google Calendar event "${ev.title}".`,
        priority: "medium",
        category: ev.category || "meeting",
        due_at: ev.end_at,
        timezone: tz,
      });
      setNotice(`Follow-up task created for "${ev.title}".`);
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to create follow-up task.");
    }
  }

  async function handleStatusChange(task: TaskItem, nextStatus: TaskStatus) {
    setError(null);
    try {
      const updated = await api.updateTask(task.id, { status: nextStatus });
      setTasks((prev) => prev.map((t) => (t.id === task.id ? updated : t)));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to update task.");
    }
  }

  async function handleDelete(taskId: string) {
    setError(null);
    try {
      await api.deleteTask(taskId);
      setTasks((prev) => prev.filter((t) => t.id !== taskId));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to delete task.");
    }
  }

  const filteredTasks = useMemo(() => {
    const now = new Date();
    const todayStr = now.toDateString();
    return tasks.filter((t) => {
      if (smartTab === "completed") return t.status === "done";
      if (smartTab === "overdue") {
        return t.status !== "done" && t.status !== "cancelled" && t.due_at && new Date(t.due_at) < now;
      }
      if (smartTab === "today") {
        return t.status !== "done" && t.due_at && new Date(t.due_at).toDateString() === todayStr;
      }
      if (smartTab === "upcoming") {
        return t.status !== "done" && t.status !== "cancelled" && t.due_at && new Date(t.due_at) >= now;
      }
      return t.status !== "cancelled";
    });
  }, [tasks, smartTab]);

  const groupedTasks = useMemo(() => {
    if (groupBy === "none") return { "": filteredTasks };
    const map: Record<string, TaskItem[]> = {};
    for (const t of filteredTasks) {
      const key = groupBy === "priority" ? t.priority : t.category || "general";
      if (!map[key]) map[key] = [];
      map[key].push(t);
    }
    return map;
  }, [filteredTasks, groupBy]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-white">Unified Tasks</h1>
          <p className="mt-1 text-sm text-zinc-400">
            Single source of truth for manual, voice, conversation, and recurring tasks — plus synced Google Calendar events.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowCreate((v) => !v)}
          className="inline-flex items-center gap-2 rounded-lg bg-indigo-500 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-400"
        >
          <Plus className="h-4 w-4" />
          New Task
        </button>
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

      {/* Smart View Tabs */}
      <div className="flex flex-wrap gap-1.5 rounded-xl border border-zinc-800 bg-surface p-1.5">
        {(["all", "today", "upcoming", "overdue", "completed", "events"] as const).map((tab) => (
          <button
            key={tab}
            type="button"
            onClick={() => setSmartTab(tab)}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium capitalize transition-colors ${
              smartTab === tab ? "bg-indigo-500 text-white" : "text-zinc-400 hover:text-white"
            }`}
          >
            {tab === "events" ? `Calendar Events (${events.length})` : tab}
          </button>
        ))}
      </div>

      {showCreate && (
        <form onSubmit={handleCreate} className="grid gap-3 rounded-xl border border-zinc-800 bg-surface p-4 sm:grid-cols-5">
          <input
            required
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder="Task title..."
            className="rounded-lg border border-zinc-700 bg-canvas px-3 py-2 text-sm text-white sm:col-span-2"
          />
          <select
            value={newCategory}
            onChange={(e) => setNewCategory(e.target.value)}
            className="rounded-lg border border-zinc-700 bg-canvas px-3 py-2 text-sm text-white"
          >
            <option value="general">General</option>
            <option value="work">Work</option>
            <option value="study">Study</option>
            <option value="personal">Personal</option>
            <option value="meeting">Meeting Follow-up</option>
          </select>
          <select
            value={newPriority}
            onChange={(e) => setNewPriority(e.target.value as PriorityType)}
            className="rounded-lg border border-zinc-700 bg-canvas px-3 py-2 text-sm text-white"
          >
            <option value="low">Low</option>
            <option value="medium">Medium</option>
            <option value="high">High</option>
            <option value="urgent">Urgent</option>
          </select>
          <input
            type="datetime-local"
            value={newDue}
            onChange={(e) => setNewDue(e.target.value)}
            className="rounded-lg border border-zinc-700 bg-canvas px-3 py-2 text-sm text-white"
          />
          <div className="flex justify-end gap-2 sm:col-span-5">
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="rounded-lg border border-zinc-700 px-3 py-1.5 text-xs text-zinc-300"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={creating}
              className="rounded-lg bg-indigo-500 px-4 py-1.5 text-xs font-medium text-white hover:bg-indigo-400"
            >
              {creating ? "Creating..." : "Create Task"}
            </button>
          </div>
        </form>
      )}

      {/* Search, Priority & Grouping */}
      <div className="flex flex-wrap gap-3">
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-zinc-500" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter tasks & calendar events..."
            className="w-full rounded-lg border border-zinc-800 bg-surface py-2 pl-9 pr-3 text-sm text-white"
          />
        </div>
        {smartTab !== "events" && (
          <>
            <select
              aria-label="Filter by priority"
              value={priorityFilter}
              onChange={(e) => setPriorityFilter(e.target.value)}
              className="rounded-lg border border-zinc-800 bg-surface px-3 py-2 text-sm text-zinc-200"
            >
              <option value="all">All Priorities</option>
              <option value="urgent">Urgent</option>
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
            </select>
            <select
              aria-label="Group tasks"
              value={groupBy}
              onChange={(e) => setGroupBy(e.target.value as "none" | "priority" | "category")}
              className="rounded-lg border border-zinc-800 bg-surface px-3 py-2 text-sm text-zinc-200"
            >
              <option value="none">No Grouping</option>
              <option value="priority">Group by Priority</option>
              <option value="category">Group by Category</option>
            </select>
          </>
        )}
      </div>

      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-24 animate-pulse rounded-xl border border-zinc-800 bg-surface" />
          ))}
        </div>
      ) : smartTab === "events" ? (
        events.length === 0 ? (
          <div className="rounded-xl border border-dashed border-zinc-800 bg-surface p-10 text-center text-sm text-zinc-400">
            No synced Google Calendar events found. Visit Calendar and click Sync.
          </div>
        ) : (
          <div className="space-y-3">
            {events.map((ev) => (
              <div key={ev.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-indigo-500/30 bg-indigo-500/5 p-4">
                <div>
                  <div className="flex items-center gap-2 text-sm font-medium text-white">
                    <CalendarIcon className="h-4 w-4 text-indigo-400" />
                    {ev.title}
                  </div>
                  <div className="mt-1 text-xs text-indigo-300">
                    {ev.is_all_day ? "All day" : formatDateTime(ev.start_at, tz)}
                    {ev.location ? ` · ${ev.location}` : ""}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleCreateFollowUpFromEvent(ev)}
                  className="rounded-lg border border-indigo-500/40 bg-indigo-500/15 px-3 py-1.5 text-xs font-medium text-indigo-200 hover:bg-indigo-500/25"
                >
                  + Create Follow-up Task
                </button>
              </div>
            ))}
          </div>
        )
      ) : filteredTasks.length === 0 ? (
        <div className="rounded-xl border border-dashed border-zinc-800 bg-surface p-10 text-center text-sm text-zinc-400">
          No tasks match this filter.
        </div>
      ) : (
        <div className="space-y-5">
          {Object.entries(groupedTasks).map(([groupName, groupItems]) => (
            <div key={groupName || "all"} className="space-y-2.5">
              {groupName && (
                <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  {groupName} ({groupItems.length})
                </h2>
              )}
              {groupItems.map((task) => {
                const isDone = task.status === "done";
                return (
                  <div
                    key={task.id}
                    className="rounded-xl border border-zinc-800 bg-surface p-4 transition-colors hover:border-zinc-700"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-3">
                        <button
                          type="button"
                          aria-label={isDone ? "Mark as to do" : "Mark as done"}
                          onClick={() => void handleStatusChange(task, isDone ? "todo" : "done")}
                          className="mt-0.5 text-zinc-400 hover:text-emerald-400"
                        >
                          {isDone ? (
                            <CheckCircle2 className="h-5 w-5 text-emerald-400" />
                          ) : (
                            <Circle className="h-5 w-5" />
                          )}
                        </button>
                        <div>
                          <div className={`text-sm font-medium ${isDone ? "text-zinc-500 line-through" : "text-white"}`}>
                            {task.title}
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-400">
                            <span className="capitalize">{task.priority}</span>
                            <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] capitalize text-zinc-300">
                              {task.category || "general"}
                            </span>
                            <span>Due: {formatDateTime(task.due_at, tz)}</span>
                            {task.reminders_enabled && task.due_at && (
                              <span className="inline-flex items-center gap-1 text-indigo-300">
                                <Bell className="h-3 w-3" /> Reminder on
                              </span>
                            )}
                            {task.recurring_rule_id && (
                              <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] text-emerald-300">
                                Recurring
                              </span>
                            )}
                            {task.sync_status === "synced" && (
                              <span className="rounded bg-indigo-500/15 px-1.5 py-0.5 text-[10px] text-indigo-300">
                                GCal Synced
                              </span>
                            )}
                            {task.sync_status === "sync_failed" && (
                              <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] text-amber-300">
                                Sync pending
                              </span>
                            )}
                          </div>
                          {task.evidence_quote && (
                            <div className="mt-2 flex items-start gap-1.5 rounded-md bg-canvas px-2.5 py-1.5 text-xs italic text-zinc-400">
                              <Quote className="mt-0.5 h-3 w-3 shrink-0 text-indigo-400" />
                              <span>&ldquo;{task.evidence_quote}&rdquo;</span>
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <select
                          aria-label="Task status"
                          value={task.status}
                          onChange={(e) => void handleStatusChange(task, e.target.value as TaskStatus)}
                          className="rounded-md border border-zinc-700 bg-canvas px-2 py-1 text-xs text-zinc-200"
                        >
                          <option value="todo">To Do</option>
                          <option value="in_progress">In Progress</option>
                          <option value="done">Done</option>
                          <option value="cancelled">Cancelled</option>
                        </select>
                        <button
                          type="button"
                          aria-label="Delete task"
                          onClick={() => void handleDelete(task.id)}
                          className="rounded-md p-1.5 text-zinc-500 hover:bg-zinc-800 hover:text-rose-400"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
