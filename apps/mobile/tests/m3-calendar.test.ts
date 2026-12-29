import assert from "node:assert/strict";
import test from "node:test";

import { ApiError, createApiClient } from "../src/api/client.ts";
import type { CalendarEventItem, TaskItem } from "../src/types/lifeos.ts";
import {
  buildMonthGrid,
  dedupeEvents,
  dedupeTasks,
  itemsForDate,
} from "../src/utils/calendarUtils.ts";

function makeEvent(overrides: Partial<CalendarEventItem> = {}): CalendarEventItem {
  return {
    id: "ev-1",
    source: "google_calendar",
    calendar_id: "primary",
    calendar_name: "Personal",
    google_event_id: "g-123",
    title: "Team Sync",
    description: null,
    location: "Room A",
    category: "meeting",
    start_at: "2026-12-29T10:30:00Z", // 4:00 PM IST
    end_at: "2026-12-29T11:30:00Z",
    is_all_day: false,
    timezone: "Asia/Kolkata",
    status: "confirmed",
    recurrence_rule: null,
    recurring_event_id: null,
    html_link: null,
    last_synced_at: "2026-12-29T05:00:00Z",
    created_at: "2026-12-29T05:00:00Z",
    updated_at: "2026-12-29T05:00:00Z",
    ...overrides,
  };
}

function makeTask(overrides: Partial<TaskItem> = {}): TaskItem {
  return {
    id: "task-1",
    title: "Submit report",
    description: null,
    task_type: "deadline",
    status: "todo",
    priority: "high",
    category: "work",
    source: "manual",
    due_at: "2026-12-29T19:00:00Z", // 12:30 AM next day (2026-12-30) in Asia/Kolkata!
    scheduled_start_at: null,
    scheduled_end_at: null,
    original_date_phrase: null,
    timezone: "Asia/Kolkata",
    reminders_enabled: true,
    recurring_rule_id: null,
    occurrence_date: null,
    linked_calendar_event_id: null,
    google_event_id: null,
    sync_status: "local_only",
    owner_name: "Me",
    ...overrides,
  };
}

test("buildMonthGrid produces 42 cells with accurate month boundaries", () => {
  const cells = buildMonthGrid(2026, 11); // Dec 2026
  assert.equal(cells.length, 42);
  assert.equal(cells.filter((c) => c.inCurrentMonth).length, 31);
  assert.equal(cells.some((c) => c.dateKey === "2026-12-29" && c.inCurrentMonth), true);
});

test("dedupeEvents, dedupeTasks, and itemsForDate respect Asia/Kolkata timezone", () => {
  const dupEvents = [
    makeEvent({ id: "ev-1", google_event_id: "g-123" }),
    makeEvent({ id: "ev-2", google_event_id: "g-123" }),
    makeEvent({ id: "ev-cancelled", google_event_id: "g-999", status: "cancelled" }),
  ];
  assert.equal(dedupeEvents(dupEvents).length, 1);

  const dupTasks = [
    makeTask({ id: "task-1" }),
    makeTask({ id: "task-1" }),
    makeTask({ id: "task-no-due", due_at: null }),
  ];
  assert.equal(dedupeTasks(dupTasks).length, 1);

  // 2026-12-29T19:00:00Z is 2026-12-30 00:30 IST!
  const dec29 = itemsForDate(dupEvents, dupTasks, "2026-12-29", "Asia/Kolkata");
  const dec30 = itemsForDate(dupEvents, dupTasks, "2026-12-30", "Asia/Kolkata");
  assert.equal(dec29.length, 1);
  assert.equal(dec29[0]?.kind, "event");
  assert.equal(dec30.length, 1);
  assert.equal(dec30[0]?.kind, "deadline");
});

test("calendar API client fetches events, triggers sync, and maps errors cleanly", async () => {
  const client = createApiClient({
    baseUrl: "http://127.0.0.1:8000",
    getToken: async () => "jwt-m3",
    fetchImpl: async (input, init) => {
      const url = String(input);
      if (url.startsWith("http://127.0.0.1:8000/api/v1/calendar/events")) {
        return new Response(
          JSON.stringify({
            events: [makeEvent()],
            task_deadlines: [makeTask()],
            last_sync: null,
          }),
          { status: 200 }
        );
      }
      if (url.endsWith("/api/v1/calendar/sync") && init?.method === "POST") {
        return new Response(JSON.stringify({ detail: "Google Calendar not connected." }), {
          status: 400,
        });
      }
      throw new TypeError("Network request failed");
    },
  });

  const data = await client.getCalendarEvents({ start: "2026-12-01T00:00:00Z" });
  assert.equal(data.events.length, 1);
  assert.equal(data.task_deadlines.length, 1);

  await assert.rejects(() => client.syncCalendar(), (err: unknown) => {
    assert.ok(err instanceof ApiError);
    assert.equal(err.status, 400);
    return true;
  });
});
