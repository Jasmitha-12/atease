import assert from "node:assert/strict";
import test from "node:test";

import { ApiError, createApiClient } from "../src/api/client.ts";
import { validateApiUrl } from "../src/config/env.ts";

test("production API URL guard blocks insecure HTTP", () => {
  assert.throws(
    () => validateApiUrl("http://140.245.216.237", "production"),
    /HTTPS/i
  );
  assert.equal(
    validateApiUrl("https://api.example.com/", "production"),
    "https://api.example.com"
  );
  assert.equal(
    validateApiUrl("http://127.0.0.1:8000/", "development"),
    "http://127.0.0.1:8000"
  );
});

test("register, login, bearer auth header, and 401 expiry callback work", async () => {
  let storedToken: string | null = null;
  let unauthorizedCalls = 0;

  const mockFetch: typeof fetch = async (input, init) => {
    const url = String(input);
    const headers = new Headers(init?.headers);

    if (url.endsWith("/api/v1/auth/register") || url.endsWith("/api/v1/auth/login")) {
      return new Response(
        JSON.stringify({
          access_token: "jwt-test-token",
          token_type: "bearer",
          user: {
            id: "00000000-0000-0000-0000-000000000001",
            email: "user@example.com",
            full_name: "Test User",
            timezone: "Asia/Kolkata",
            created_at: "2026-12-29T00:00:00Z",
          },
        }),
        { status: url.endsWith("/register") ? 201 : 200 }
      );
    }

    if (url.endsWith("/api/v1/auth/me")) {
      if (headers.get("Authorization") === "Bearer jwt-test-token") {
        return new Response(
          JSON.stringify({
            id: "00000000-0000-0000-0000-000000000001",
            email: "user@example.com",
            full_name: "Test User",
            timezone: "Asia/Kolkata",
            created_at: "2026-12-29T00:00:00Z",
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ detail: "Invalid or expired token." }), {
        status: 401,
      });
    }

    return new Response("Not found", { status: 404 });
  };

  const client = createApiClient({
    baseUrl: "http://127.0.0.1:8000",
    getToken: async () => storedToken,
    onUnauthorized: () => {
      unauthorizedCalls += 1;
      storedToken = null;
    },
    fetchImpl: mockFetch,
  });

  const reg = await client.register({
    email: "user@example.com",
    password: "password123",
    full_name: "Test User",
  });
  storedToken = reg.access_token;

  const me = await client.getMe();
  assert.equal(me.email, "user@example.com");

  // Simulate expired token -> triggers onUnauthorized and throws ApiError(401)
  storedToken = "expired-token";
  await assert.rejects(() => client.getMe(), (err: unknown) => {
    assert.ok(err instanceof ApiError);
    assert.equal(err.status, 401);
    return true;
  });
  assert.equal(unauthorizedCalls, 1);
  assert.equal(storedToken, null);
});
