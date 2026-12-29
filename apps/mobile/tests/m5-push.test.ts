import assert from "node:assert/strict";
import test from "node:test";

import { createApiClient } from "../src/api/client.ts";
import { resolveDeepLinkRoute } from "../src/notifications/deepLinks.ts";

test("resolveDeepLinkRoute maps notification payloads safely", () => {
  assert.equal(resolveDeepLinkRoute({ route: "/(app)/tasks" }), "/(app)/tasks");
  assert.equal(resolveDeepLinkRoute({ route: "/(app)/calendar" }), "/(app)/calendar");
  assert.equal(resolveDeepLinkRoute({ task_id: "t-123" }), "/(app)/tasks");
  assert.equal(resolveDeepLinkRoute({ event_id: "e-456" }), "/(app)/calendar");
  assert.equal(resolveDeepLinkRoute({ route: "/unknown/malicious" }), "/(app)/alerts");
  assert.equal(resolveDeepLinkRoute(null), "/(app)/alerts");
});

test("device token register, refresh, and authenticated unregister calls work", async () => {
  const calls: string[] = [];
  const client = createApiClient({
    baseUrl: "http://127.0.0.1:8000",
    getToken: async () => "jwt-m5",
    fetchImpl: async (input, init) => {
      const url = String(input);
      const auth = new Headers(init?.headers).get("Authorization");
      calls.push(`${init?.method}:${url.split("/api/v1")[1]}:${auth}`);

      if (url.endsWith("/notifications/devices") && init?.method === "POST") {
        return new Response(
          JSON.stringify({
            id: "dev-1",
            platform: "android",
            device_name: "Pixel 8",
            app_version: "1.0.0",
            token_suffix: "...ABCDEF",
            is_active: true,
            last_seen_at: "2026-12-29T00:00:00Z",
            last_error: null,
            created_at: "2026-12-29T00:00:00Z",
            updated_at: "2026-12-29T00:00:00Z",
          }),
          { status: 201 }
        );
      }
      if (url.endsWith("/notifications/devices/dev-1") && init?.method === "PATCH") {
        return new Response(
          JSON.stringify({
            id: "dev-1",
            platform: "android",
            device_name: "Pixel 8",
            app_version: "1.0.0",
            token_suffix: "...123456",
            is_active: true,
            last_seen_at: "2026-12-29T00:05:00Z",
            last_error: null,
            created_at: "2026-12-29T00:00:00Z",
            updated_at: "2026-12-29T00:05:00Z",
          }),
          { status: 200 }
        );
      }
      if (url.endsWith("/notifications/devices/dev-1") && init?.method === "DELETE") {
        return new Response(null, { status: 204 });
      }
      return new Response("Not found", { status: 404 });
    },
  });

  const reg = await client.registerDeviceToken({
    fcm_token: "fcm_token_sample_0123456789_ABCDEF",
    platform: "android",
  });
  assert.equal(reg.id, "dev-1");
  assert.equal(reg.token_suffix, "...ABCDEF");

  const ref = await client.updateDeviceToken("dev-1", {
    fcm_token: "fcm_token_sample_0123456789_123456",
  });
  assert.equal(ref.token_suffix, "...123456");

  await client.deleteDeviceToken("dev-1");
  assert.deepEqual(calls, [
    "POST:/notifications/devices:Bearer jwt-m5",
    "PATCH:/notifications/devices/dev-1:Bearer jwt-m5",
    "DELETE:/notifications/devices/dev-1:Bearer jwt-m5",
  ]);
});
