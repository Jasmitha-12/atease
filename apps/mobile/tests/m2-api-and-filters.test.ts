import assert from "node:assert/strict";
import test from "node:test";

import { ApiError, createApiClient } from "../src/api/client.ts";
import type { TaskItem } from "../src/types/lifeos.ts";
import { filterTasks } from "../src/utils/taskFilters.ts";

function makeTask(overrides: Partial<TaskItem> = {}): TaskItem {
  return {
    id: "t-1",
    title: "Sample Task",
    description: null,
    task_type: "task",
    status: "todo",
    priority: "medium",
    category: "general",
    source: "manual",
    due_at: null,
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

test("filterTasks buckets All, Today, Upcoming, Overdue, and Completed", () => {
  // 2026-12-29 10:00 IST (04:30 UTC)
  const now = new Date("2026-12-29T04:30:00Z");
  const tasks: TaskItem[] = [
    makeTask({ id: "overdue", due_at: "2026-12-28T10:00:00Z" }),
    makeTask({ id: "today", due_at: "2026-12-29T12:00:00Z" }),
    makeTask({ id: "upcoming", due_at: "2026-12-31T10:00:00Z" }),
    makeTask({ id: "done", status: "done", due_at: "2026-12-29T12:00:00Z" }),
    makeTask({ id: "cancelled", status: "cancelled" }),
  ];

  assert.deepEqual(
    filterTasks(tasks, "all", now, "Asia/Kolkata").map((t) => t.id),
    ["overdue", "today", "upcoming", "done"]
  );
  assert.deepEqual(
    filterTasks(tasks, "today", now, "Asia/Kolkata").map((t) => t.id),
    ["today"]
  );
  assert.deepEqual(
    filterTasks(tasks, "upcoming", now, "Asia/Kolkata").map((t) => t.id),
    ["upcoming"]
  );
  assert.deepEqual(
    filterTasks(tasks, "overdue", now, "Asia/Kolkata").map((t) => t.id),
    ["overdue"]
  );
  assert.deepEqual(
    filterTasks(tasks, "completed", now, "Asia/Kolkata").map((t) => t.id),
    ["done"]
  );
});

test("M2 API client handles tasks CRUD, alerts actions, briefing, and offline error", async () => {
  const seenAuth: string[] = [];
  const client = createApiClient({
    baseUrl: "http://127.0.0.1:8000",
    getToken: async () => "jwt-m2",
    fetchImpl: async (input, init) => {
      const url = String(input);
      const headers = new Headers(init?.headers);
      seenAuth.push(headers.get("Authorization") || "");

      if (url.endsWith("/api/v1/tasks") && init?.method === "POST") {
        return new Response(JSON.stringify(makeTask({ id: "new-1", title: "Ship M2" })), {
          status: 201,
        });
      }
      if (url.endsWith("/api/v1/tasks/new-1") && init?.method === "PATCH") {
        return new Response(JSON.stringify(makeTask({ id: "new-1", status: "done" })), {
          status: 200,
        });
      }
      if (url.endsWith("/api/v1/tasks/new-1") && init?.method === "DELETE") {
        return new Response(null, { status: 204 });
      }
      if (url.includes("/api/v1/notifications/n-1/snooze")) {
        return new Response(JSON.stringify({ id: "n-1", status: "snoozed" }), { status: 200 });
      }
      if (url.endsWith("/api/v1/briefing/daily")) {
        return new Response(
          JSON.stringify({
            generated_at: "2026-12-29T04:30:00Z",
            timezone: "Asia/Kolkata",
            summary: "Good morning.",
            today_tasks_count: 1,
            today_events_count: 0,
            overdue_tasks_count: 0,
            tomorrow_deadlines_count: 2,
            tomorrow_events_count: 0,
            top_priority_title: "Ship M2",
          }),
          { status: 200 }
        );
      }
      throw new TypeError("Network request failed");
    },
  });

  const created = await client.createTask({ title: "Ship M2" });
  assert.equal(created.id, "new-1");
  const done = await client.updateTask("new-1", { status: "done" });
  assert.equal(done.status, "done");
  await client.deleteTask("new-1");
  const snoozed = await client.snoozeNotification("n-1", 60);
  assert.equal(snoozed.status, "snoozed");
  const briefing = await client.getDailyBriefing();
  assert.equal(briefing.today_tasks_count, 1);

  assert.ok(seenAuth.every((h) => h === "Bearer jwt-m2"));

  // Offline error mapped cleanly
  await assert.rejects(() => client.listTasks(), (err: unknown) => {
    assert.ok(err instanceof ApiError);
    assert.equal(err.isNetworkError, true);
    return true;
  });
});
