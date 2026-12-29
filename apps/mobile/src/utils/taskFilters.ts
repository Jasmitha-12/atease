import type { TaskFilter, TaskItem } from "../types/lifeos";

export function localDateKey(iso: string | Date, timeZone = "Asia/Kolkata"): string {
  const date = typeof iso === "string" ? new Date(iso) : iso;
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

export function formatShortDateTime(iso: string | null, timeZone = "Asia/Kolkata"): string {
  if (!iso) return "No deadline";
  try {
    return new Intl.DateTimeFormat("en-IN", {
      timeZone,
      day: "numeric",
      month: "short",
      hour: "numeric",
      minute: "2-digit",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function filterTasks(
  tasks: TaskItem[],
  filter: TaskFilter,
  now: Date = new Date(),
  timeZone = "Asia/Kolkata"
): TaskItem[] {
  const todayKey = localDateKey(now, timeZone);

  return tasks.filter((task) => {
    if (filter === "completed") {
      return task.status === "done";
    }
    if (filter === "all") {
      return task.status !== "cancelled";
    }
    // Today / Upcoming / Overdue show only active tasks
    if (task.status === "done" || task.status === "cancelled") {
      return false;
    }
    if (!task.due_at) {
      return false;
    }
    const dueTime = new Date(task.due_at).getTime();
    const dueKey = localDateKey(task.due_at, timeZone);

    if (filter === "overdue") {
      return dueTime < now.getTime();
    }
    if (filter === "today") {
      return dueKey === todayKey && dueTime >= now.getTime();
    }
    if (filter === "upcoming") {
      return dueKey > todayKey;
    }
    return true;
  });
}
