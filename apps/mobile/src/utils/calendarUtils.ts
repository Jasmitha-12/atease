import type { CalendarEventItem, TaskItem } from "../types/lifeos.ts";
import { localDateKey } from "./taskFilters.ts";

export interface CalendarDayCell {
  dateKey: string;
  dayNumber: number;
  inCurrentMonth: boolean;
}

export type UnifiedCalendarEntry =
  | { kind: "event"; sortKey: string; id: string; event: CalendarEventItem }
  | { kind: "deadline"; sortKey: string; id: string; task: TaskItem };

export function dedupeEvents(events: CalendarEventItem[]): CalendarEventItem[] {
  const seen = new Set<string>();
  const out: CalendarEventItem[] = [];
  for (const ev of events) {
    if (ev.status === "cancelled") continue;
    const key = ev.google_event_id ? `g:${ev.calendar_id}:${ev.google_event_id}` : `id:${ev.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(ev);
  }
  return out;
}

export function dedupeTasks(tasks: TaskItem[]): TaskItem[] {
  const seen = new Set<string>();
  const out: TaskItem[] = [];
  for (const t of tasks) {
    if (!t.due_at || t.status === "cancelled") continue;
    if (seen.has(t.id)) continue;
    seen.add(t.id);
    out.push(t);
  }
  return out;
}

export function buildMonthGrid(year: number, monthIndex: number): CalendarDayCell[] {
  const firstOfMonth = new Date(Date.UTC(year, monthIndex, 1));
  const startWeekday = firstOfMonth.getUTCDay(); // 0 = Sun
  const cells: CalendarDayCell[] = [];

  for (let i = 0; i < 42; i++) {
    const dayOffset = i - startWeekday;
    const d = new Date(Date.UTC(year, monthIndex, 1 + dayOffset));
    const dateKey = d.toISOString().slice(0, 10);
    cells.push({
      dateKey,
      dayNumber: d.getUTCDate(),
      inCurrentMonth: d.getUTCMonth() === monthIndex,
    });
  }
  return cells;
}

export function monthDateRangeIso(year: number, monthIndex: number): { start: string; end: string } {
  const start = new Date(Date.UTC(year, monthIndex, -7, 0, 0, 0));
  const end = new Date(Date.UTC(year, monthIndex + 1, 7, 23, 59, 59));
  return { start: start.toISOString(), end: end.toISOString() };
}

export function itemsForDate(
  events: CalendarEventItem[],
  tasks: TaskItem[],
  dateKey: string,
  timeZone = "Asia/Kolkata"
): UnifiedCalendarEntry[] {
  const entries: UnifiedCalendarEntry[] = [];

  for (const ev of dedupeEvents(events)) {
    if (localDateKey(ev.start_at, timeZone) === dateKey) {
      entries.push({ kind: "event", sortKey: ev.start_at, id: `ev-${ev.id}`, event: ev });
    }
  }

  for (const task of dedupeTasks(tasks)) {
    if (task.due_at && localDateKey(task.due_at, timeZone) === dateKey) {
      entries.push({ kind: "deadline", sortKey: task.due_at, id: `td-${task.id}`, task });
    }
  }

  return entries.sort((a, b) => a.sortKey.localeCompare(b.sortKey));
}

export function groupAgendaEntries(
  events: CalendarEventItem[],
  tasks: TaskItem[],
  timeZone = "Asia/Kolkata"
): Array<{ dateKey: string; entries: UnifiedCalendarEntry[] }> {
  const map = new Map<string, UnifiedCalendarEntry[]>();

  for (const ev of dedupeEvents(events)) {
    const key = localDateKey(ev.start_at, timeZone);
    const list = map.get(key) ?? [];
    list.push({ kind: "event", sortKey: ev.start_at, id: `ev-${ev.id}`, event: ev });
    map.set(key, list);
  }

  for (const task of dedupeTasks(tasks)) {
    if (!task.due_at) continue;
    const key = localDateKey(task.due_at, timeZone);
    const list = map.get(key) ?? [];
    list.push({ kind: "deadline", sortKey: task.due_at, id: `td-${task.id}`, task });
    map.set(key, list);
  }

  return Array.from(map.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([dateKey, entries]) => ({
      dateKey,
      entries: entries.sort((a, b) => a.sortKey.localeCompare(b.sortKey)),
    }));
}

export function formatTimeOnly(iso: string, timeZone = "Asia/Kolkata"): string {
  try {
    return new Intl.DateTimeFormat("en-IN", {
      timeZone,
      hour: "numeric",
      minute: "2-digit",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function formatMonthTitle(year: number, monthIndex: number): string {
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "UTC",
    month: "long",
    year: "numeric",
  }).format(new Date(Date.UTC(year, monthIndex, 1)));
}
