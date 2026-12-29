# LifeOS — Phase 2A Implementation Report (Google Calendar OAuth & Connection)

**Date:** 2026-12-13  
**Milestone Scope:** Phase 2A — Server-Side Google Calendar OAuth 2.0, Encrypted Token Storage, Connection Verification, and Frontend Connection Card.  
**Out of Scope (Not Started):** Calendar event CRUD, recurring events, notification delivery, or full calendar UI redesign.

---

## 1. Exact OAuth Configuration & Manual Setup

### Root `.env` Variables (Backend Only — Never Exposed to Next.js)
```dotenv
GOOGLE_CLIENT_ID=<your-google-oauth-web-client-id>
GOOGLE_CLIENT_SECRET=<your-rotated-google-oauth-client-secret>
GOOGLE_REDIRECT_URI=http://localhost:8000/api/v1/integrations/google-calendar/callback
TOKEN_ENCRYPTION_KEY=<32-byte-url-safe-base64-fernet-key>
FRONTEND_URL=http://localhost:3000
```

### Exact Redirect URI (Register in Google Cloud Console → Web Client → Authorized Redirect URIs)
```text
http://localhost:8000/api/v1/integrations/google-calendar/callback
```

### OAuth Scopes Requested
- `https://www.googleapis.com/auth/calendar.events`
- `https://www.googleapis.com/auth/calendar.calendarlist.readonly`
- `openid`
- `email`

---

## 2. Security & Token Encryption Architecture

- **Single-use, user-bound OAuth `state`:** `OAuthStateStore` (`apps/api/app/services/google_calendar_oauth.py`) issues a 32-byte URL-safe random token (`secrets.token_urlsafe(32)`) stored in Redis with a 10-minute TTL (`SETEX`) and atomically consumed (`GETDEL`) on callback. Expired, unknown, or replayed states fail with `400 Bad Request`. Query-string `user_id` values are never trusted.
- **Authenticated Encryption at Rest:** `apps/api/app/services/token_crypto.py` uses `cryptography.fernet.Fernet` (AES-128-CBC + HMAC-SHA256) with `TOKEN_ENCRYPTION_KEY` to encrypt `encrypted_access_token` and `encrypted_refresh_token` in PostgreSQL.
- **Refresh-token preservation:** Subsequent OAuth authorizations where Google omits `refresh_token` never overwrite an existing valid `encrypted_refresh_token`.
- **Key Rotation & Recovery:** Rotating `TOKEN_ENCRYPTION_KEY` without re-encrypting existing rows causes `InvalidToken` decryption errors; LifeOS fails closed (`status="error"`, never leaks tokens) and prompts the user to reconnect via Google OAuth to re-issue encrypted credentials. For zero-downtime rotation in production, migrate using `MultiFernet([new_key, old_key])` and re-encrypt rows in a maintenance script before retiring `old_key`.
- **Truthful Connected State:** `status="connected"` is set **only** after a live authenticated `GET https://www.googleapis.com/calendar/v3/users/me/calendarList/primary` request returns `200 OK`.

---

## 3. Database & API Changes

- **Alembic Migration:** `20261213_0002_google_calendar_oauth_tokens.py` (applied to live PostgreSQL: `20261213_0002 (head)`).
  - Added `connected_email`, `encrypted_access_token`, `encrypted_refresh_token`, `token_expires_at`, `granted_scopes` to `integrations`.
  - Preserved unique constraint `uq_integrations_user_provider` on `(user_id, provider)`.
- **Backend Routes (`apps/api/app/routers/google_calendar.py`):**
  - `GET /api/v1/integrations/google-calendar/connect`
  - `GET /api/v1/integrations/google-calendar/callback`
  - `GET /api/v1/integrations/google-calendar/status`
  - `POST /api/v1/integrations/google-calendar/test`
  - `POST /api/v1/integrations/google-calendar/disconnect`
- **Frontend (`apps/web/src/app/integrations/page.tsx`):**
  - Dedicated Google Calendar card handling all 7 states (`Not configured`, `Ready to connect`, `Connecting`, `Connected`, `Authorization expired`, `Permission denied`, `Connection error`) with **Connect**, **Test Connection**, and **Disconnect** actions.

---

## 4. Verification Results

- **Docker & Infrastructure (2026-12-28):**
  - Docker Engine: **RUNNING** (`ServerVersion=29.9.3 OSType=linux`).
  - `lifeos-postgres` (`postgres:16-alpine`): **healthy** on `5432`.
  - `lifeos-redis` (`redis:7-alpine`): **healthy** on `6379` (`PONG`).
- **Alembic Live PostgreSQL Upgrade & Schema Audit (2026-12-28):**
  - `alembic upgrade head` & `alembic current` → **`20261213_0002 (head)`** — **PASSED**.
  - Verified `public.integrations` columns (`connected_email`, `encrypted_access_token`, `encrypted_refresh_token`, `token_expires_at`, `granted_scopes`), primary key `integrations_pkey`, index `ix_integrations_user_id`, unique constraint `uq_integrations_user_provider (user_id, provider)`, and foreign key `integrations_user_id_fkey` → `users(id) ON DELETE CASCADE`.
  - Rows currently stored in `integrations`: `0` (no tokens persisted yet).
- **Application Services (2026-12-28):**
  - FastAPI (`127.0.0.1:8000`): **RUNNING** — `GET /health` → `{"status":"ok","service":"lifeos-api"}`; `GET /health/ready` → `{"status":"ready","checks":{"database":"ok","redis":"ok"}}`.
  - Celery worker (`celery@JAS`, `--pool=solo`): **RUNNING** — connected to `redis://localhost:6379/0`, registered `lifeos.extract_conversation`.
  - Next.js (`localhost:3000`): **RUNNING** — `HTTP 200`.
- **Security & Automated Tests (2026-12-28):**
  - Fernet encryption roundtrip (`TOKEN_ENCRYPTION_KEY`): **PASSED** (`FERNET_ROUNDTRIP_OK: True`).
  - Frontend secret-exposure scan (`apps/web/src`): **PASSED** (0 references to `GOOGLE_CLIENT_SECRET`, `TOKEN_ENCRYPTION_KEY`, `SECRET_KEY`, `GEMINI_API_KEY`, `ELEVENLABS_API_KEY`, or encrypted token columns).
  - `pytest tests/test_google_calendar_oauth.py`: **4 passed, 0 failed** (1.54s; mocked Google responses).
  - Full backend `pytest`: **24 passed, 0 failed** (10.26s).
  - Frontend `npm run typecheck`: **PASSED (0 errors)**.
  - Frontend `vitest`: **5 passed, 0 failed**.
- **Live Google OAuth Consent & Primary Calendar API Test (2026-12-29):** **PASSED**
  - Connected account: `jasmihpp@gmail.com` (`status="connected"`, `primary_calendar_timezone="Asia/Kolkata"`).
  - Encrypted tokens verified in PostgreSQL (`has_access_tok=t`, `access_is_fernet=t`, `has_refresh_tok=t`, `refresh_is_fernet=t`; no plaintext values printed).
  - `last_error`: empty.

---

## 5. Phase 2B — Unified Google Calendar & Smart Scheduling (2026-12-29)

- **Alembic Migration:** `20261229_0003_calendar_events_and_sync.py` (applied live: `20261229_0003 (head)`).
  - Added `calendar_events` (unique constraints `uq_calendar_events_user_cal_google_id`, `uq_calendar_events_user_idempotency`) and `calendar_sync_logs`.
- **Google Calendar Sync & Event CRUD (`apps/api/app/services/google_calendar_sync.py`, `apps/api/app/routers/calendar.py`):**
  - `GET /api/v1/calendar/calendars`
  - `GET /api/v1/calendar/events` (returns `events`, `task_deadlines` for dated tasks only, and `last_sync`)
  - `GET /api/v1/calendar/events/{id}`
  - `POST /api/v1/calendar/events` (idempotency key + Google sync option)
  - `PATCH /api/v1/calendar/events/{id}`
  - `DELETE /api/v1/calendar/events/{id}`
  - `POST /api/v1/calendar/sync` (incremental `syncToken` + `410 Gone` full-sync fallback + pagination + retry on `429`/`5xx`)
  - `GET /api/v1/calendar/sync/status`
- **Live Read-Only Google Calendar Verification (2026-12-29):** **PASSED**
  - Retrieved 3 calendars (`Holidays in India`, `All Notes 10L`, `jasmihpp@gmail.com` primary).
  - Synced **13 real events** from `primary` (`status="completed"`, `mode="full"`, `fetched=13`, `upserted=13`, `deleted=0`).
  - Zero real events were created, updated, or deleted on Google Calendar.
- **Native Calendar UI (`apps/web/src/app/calendar/page.tsx`):**
  - Month, Week, Day, and Agenda views, left sidebar (mini calendar, layer toggles, calendar/category filters, Create buttons), Top toolbar (Today, Prev/Next, date picker, search, view selector, Sync), Details panel, explicit confirmation modals before creating/editing/deleting Google Calendar events, and distinct visual styling for events vs task deadlines (completed & overdue states).
- **Voice Assistant Integration (`apps/api/app/services/voice_orchestrator.py`):**
  - `meeting` proposals stay `pending` for explicit user confirmation instead of auto-creating Google Calendar events.
- **Automated Tests (2026-12-29):**
  - Backend `pytest`: **26 passed, 0 failed** (includes `tests/test_calendar_sync.py`).
  - Frontend `typecheck` / `vitest` / `build`: running (see final summary).
## 6. Phase 2C.1 — Voice-Driven Task & Calendar Automation (2026-12-29)

- **Alembic Migration:** `20261229_0005_task_calendar_linking.py` (applied live: `20261229_0005 (head)`).
- **Capabilities Verified (`pytest`: 33 passed, 0 failed):**
  - Voice reminder extraction (e.g., `"one day before and one hour before"` → `[60, 1440]`, `"don't remind me"` → `reminders_enabled=False`).
  - Voice recurring task creation (`FREQ=WEEKLY;BYDAY=MO,WE,FR` → `RecurringTaskRule` + bounded 30-day occurrences).
  - Voice task lifecycle updates (`task_updates`: `complete`, `cancel`, `delete` with automatic reminder cancellation and zero duplicate task creation).
  - Failure-safe Google Calendar task linking with native reminder overrides (`useDefault: False`, popup overrides). Google API failure marks `sync_status="sync_failed"` without ever losing the LifeOS task.

---

## 7. Phase 2C.2 — Persistent Notification Engine (2026-12-29)

- **Alembic Migrations:** `20261229_0006_push_subscriptions_and_reminder_hardening.py` and `20261229_0007_reminder_retry_backoff.py` (applied live: **`20261229_0007 (head)`**).
  - Extended `task_reminders` with `delivery_channel`, `last_attempted_at`, and `next_retry_at`.
  - Added `push_subscriptions` table for user-scoped Web/PWA Push endpoints.
- **Hardening & Delivery Channels:**
  - `process_due_reminders(...)` now uses stale `processing` recovery (`>300s`), PostgreSQL `WITH FOR UPDATE SKIP LOCKED`, bounded exponential backoff retries (`max_attempts=3`), and duplicate-prevention notes for Google-synced reminders.
  - Added `apps/api/app/services/notification_channels.py` (`InAppDeliveryAdapter`, `WebPushDeliveryAdapter`, `FCMDeliveryAdapterStub`).
  - Added backend-only `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, and `VAPID_SUBJECT` settings and `.env.example` entries.
  - Added `GET /api/v1/notifications/unread-count`, `GET /api/v1/notifications/push/vapid-public-key`, and Push Subscription CRUD routes.
  - Added unread notification bell badge in `AppShell.tsx`, notification deep links (`/tasks` / `/calendar`), `10m` default reminder option, Push status readout, PWA service worker `apps/web/public/sw.js`, and **Speak Briefing** button in `/notifications` (single-playback ElevenLabs TTS controller).
- **Automated Verification (2026-12-29):**
  - Backend `pytest`: **36 passed, 0 failed, 1 warning** (12.81s).
  - Frontend `npm run typecheck`: **0 errors**.
  - Frontend `npm test` (Vitest): **4 files, 8 passed, 0 failed** (4.48s).
  - Frontend `npm run build` (`next build`): **13/13 static routes generated**.
- **Unverified / Pending User Action:**
  - Live Web/PWA Push delivery requires configuring `VAPID_*` keys in `.env` and an explicit browser subscription test.
  - Native mobile FCM push is a stub interface only (`FCMDeliveryAdapterStub`).
  - Live Google Calendar event create/update/delete still awaits explicit user authorization.
