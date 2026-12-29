export type DeepLinkRoute = "/(app)/tasks" | "/(app)/calendar" | "/(app)/alerts";

const ALLOWED_ROUTES = new Set<DeepLinkRoute>([
  "/(app)/tasks",
  "/(app)/calendar",
  "/(app)/alerts",
]);

export function resolveDeepLinkRoute(data: Record<string, unknown> | null | undefined): DeepLinkRoute {
  if (!data) return "/(app)/alerts";
  const candidate = typeof data.route === "string" ? data.route.trim() : "";
  if (ALLOWED_ROUTES.has(candidate as DeepLinkRoute)) {
    return candidate as DeepLinkRoute;
  }
  if (typeof data.task_id === "string" && data.task_id.trim().length > 0) {
    return "/(app)/tasks";
  }
  if (typeof data.event_id === "string" && data.event_id.trim().length > 0) {
    return "/(app)/calendar";
  }
  return "/(app)/alerts";
}
