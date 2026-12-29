# LifeOS — Engineering Task Tracker

**Rule:** Update this file as work is completed. Do not mark a task complete based only on generated code or an unexecuted test.

---

## Phase 0 — Discovery and architecture

- [x] Define product vision and core transcript-to-task workflow.
- [x] Define AI approval-first principle.
- [x] Define task vs deadline vs calendar event distinction.
- [x] Define initial stack and service boundaries.
- [x] Define roadmap and phase exit criteria.
- [x] Confirm repository architecture documentation matches actual code.

## Phase 1 — Conversation intelligence and task extraction

### Backend (Verified via automated pytest suite; live PostgreSQL/Redis/Gemini still gated under Phase 1.1)

- [x] Verify FastAPI application startup and route registration.
- [x] Verify authentication and password handling.
- [x] Verify JWT/session expiry and secure configuration.
- [x] Verify all private queries are scoped to authenticated user.
- [x] Verify PostgreSQL models and Alembic migrations against live PostgreSQL (`20261213_0001 (head)`, 9 app tables + 5 unique constraints verified).
- [x] Verify manual transcript import validation and size limits.
- [x] Verify speaker-labelled segment parsing.
- [x] Verify conversation search and filtering.
- [x] Verify extraction schema and server-side validation.
- [x] Verify transcript prompt-injection isolation.
- [x] Verify explicit commitment extraction (mocked Gemini in pytest; live Gemini pending Phase 1.1).
- [x] Verify hypothetical/suggestion rejection (mocked Gemini in pytest; live Gemini pending Phase 1.1).
- [x] Verify owner attribution and unresolved ownership.
- [x] Verify source quotation and segment provenance.
- [x] Verify relative date resolution against `recorded_at`.
- [x] Verify `Asia/Kolkata` timezone behaviour and edge cases.
- [x] Verify missing timestamp and ambiguous date handling.
- [x] Verify extraction deduplication constraints.
- [x] Verify Celery task registration and retry behavior (mocked in pytest; live Redis worker pending Phase 1.1).
- [x] Verify approval transaction and idempotency.
- [x] Verify rejection does not create a task.
- [x] Verify audit history for edits and decisions.
- [x] Verify task filtering, status changes and dashboard summary.

### Frontend (Verified via TypeScript, Vitest, and Next.js production build; live browser E2E pending Phase 1.1)

- [x] Verify review queue displays exact evidence and owner warnings (Vitest).
- [x] Verify proposal editing, approve, and reject callbacks (Vitest).
- [x] Verify integrations screen reports truthful connection status (Vitest).
- [ ] Verify registration, login, protected routes, inbox import, extraction progress, task persistence, and mobile layout in live browser.

### Automated quality

- [x] Run backend pytest suite (`11 passed, 0 failed`).
- [x] Run frontend TypeScript check (`0 errors`).
- [x] Run frontend Vitest suite (`3 passed, 0 failed`).
- [x] Run production frontend build (`11/11 routes compiled`).
- [x] Add/verify cross-user isolation tests.
- [x] Add/verify duplicate approval tests.
- [x] Add/verify malformed Gemini response tests.
- [x] Add/verify worker retry tests.

## Phase 1.1 — Live runtime validation (CURRENT GATE — IN PROGRESS)

### Infrastructure

- [x] Confirm Docker Desktop / Docker Engine is running (`ServerVersion=29.9.3`).
- [x] Start PostgreSQL and Redis with Docker Compose (`lifeos-postgres`, `lifeos-redis`).
- [x] Confirm PostgreSQL health and connection.
- [x] Confirm Redis health and connection (`PONG`).
- [x] Run Alembic migrations against live PostgreSQL (`20261213_0001 (head)`).
- [x] Start Celery worker (`--pool=solo`) and verify it processes a live extraction job via Redis (`lifeos.extract_conversation` succeeded in 3.625s).
- [x] Confirm API `/health/ready` against live PostgreSQL and Redis (`200 {"status":"ready","checks":{"database":"ok","redis":"ok"}}`).

### Live AI

- [x] Configure `GEMINI_API_KEY` locally in `.env` without committing it (moved out of `.env.example` into gitignored `.env`).
- [x] Make a real Gemini request (`gemini-3.5-flash-lite`, `HTTP/1.1 200 OK`) and verify explicit commitment, hypothetical exclusion, other-person ownership, explicit meeting, and relative date resolution against `recorded_at` (`Asia/Kolkata`).

### End-to-end browser journey

- [ ] Execute full browser E2E journey (blocked on Chrome remote debugging / live stack).

### Runtime report and gate

- [x] Create `PHASE1_RUNTIME_REPORT.md` with exact commands, test counts, and current blockers.
- [ ] Resolve Phase 1.1 browser E2E walkthrough and update `PHASE1_RUNTIME_REPORT.md` with live browser evidence.

## Phase 1.2 — Tap-to-talk voice assistant

- [x] Implement backend `SpeechToTextProvider` (`GeminiSpeechToTextProvider`) with MIME, size, duration, and empty-audio validation (`POST /api/v1/voice/transcribe`).
- [x] Implement Gemini conversational voice orchestrator (`POST /api/v1/voice/turn`) reusing existing Gemini client, date resolver, deduplication, and approval-first proposal persistence.
- [x] Add backend voice `pytest` tests (`8 passed`, total backend `19 passed`).
- [x] Implement frontend tap-to-talk state machine (`IDLE`, `REQUESTING_PERMISSION`, `RECORDING`, `TRANSCRIBING`, `PROCESSING`, `AWAITING_CONFIRMATION`, `SPEAKING`, `ERROR`), real Web Audio API `VoiceOrb`, `VoiceControls`, `TranscriptPreview`, `AssistantResponse`, `VoiceConversation`, and swappable `TextToSpeechProvider`.
- [x] Integrate `VoiceAssistant` into Dashboard and add frontend Vitest tests (`5 passed`).
- [x] Verify live Gemini `POST /api/v1/voice/transcribe` and `POST /api/v1/voice/turn` against live PostgreSQL + `gemini-3.5-flash-lite`.
- [ ] Verify real microphone capture, live audio-reactive orb, and browser Web Speech TTS playback in a live browser session.

## Phase 2A — Google Calendar OAuth & Connection

- [x] Add encrypted OAuth token storage columns to `integrations` (`20261213_0002`) preserving `uq_integrations_user_provider`.
- [x] Implement Fernet token encryption (`token_crypto.py`) and single-use, user-bound Redis OAuth state store.
- [x] Implement Google Calendar OAuth routes (`/connect`, `/callback`, `/status`, `/test`, `/disconnect`) with offline access, refresh-token preservation, revocation handling, and real primary calendar verification.
- [x] Add interactive Google Calendar connection card on `/integrations` covering all 7 states.
- [x] Run Alembic migration `20261213_0002` against live PostgreSQL and verify `integrations` schema, FK, unique constraint, and encrypted token columns (2026-12-28).
- [x] Verify live Docker (`postgres`, `redis`), FastAPI (`/health/ready`), Celery worker (`--pool=solo`), Next.js (`:3000`), Fernet roundtrip, frontend secret scan, and `pytest tests/test_google_calendar_oauth.py` (`4 passed`, full suite `24 passed`).
- [x] Complete live Google OAuth consent flow & primary calendar API test (2026-12-29: `jasmihpp@gmail.com`, Fernet access + refresh tokens verified in PostgreSQL).

## Phase 2B — Unified Google Calendar & Smart Scheduling

- [x] Add `calendar_events` and `calendar_sync_logs` models and Alembic migration `20261229_0003` (applied live to PostgreSQL).
- [x] Implement Google Calendar list, incremental `syncToken` sync (`410` full-sync fallback), pagination, retries, and idempotent CRUD routes (`/api/v1/calendar/*`).
- [x] Verify live read-only sync against `jasmihpp@gmail.com` (`3` calendars listed, `13` events synced, `0` events modified).
- [x] Build native Calendar UI (`/calendar`) with Month, Week, Day, Agenda views, mini calendar, filters, search, sync status, distinct task deadline markers, and explicit confirmation modals for Google Calendar writes/deletes.
- [x] Keep Voice Assistant `meeting` proposals pending for explicit confirmation (never auto-creating Google Calendar events).
- [x] Add backend sync/CRUD tests (`pytest`: `26 passed`) and frontend Calendar Vitest test.
## Phase 2B.1 — Fix Duplicate Voice Playback

- [x] Root cause identified in `tts.ts`: `cleanupAudio()` cleared `audio.src = ""` while `audio.onerror` remained attached, firing a spurious error after `onended` and triggering browser `speechSynthesis` fallback as a second lower-quality voice.
- [x] Fixed `ElevenLabsTTSProvider` (`tts.ts`): detach listeners before clearing `src`, advance `activeToken` in `onended`, track `elevenLabsStarted`, add `responseId` deduplication guard, and abort in-flight fetches with `AbortController`.
- [x] Added Vitest tests (`tts-dedupe.test.ts`: `2 passed`) proving ElevenLabs plays once and fallback runs only on genuine pre-playback failure.

## Phase 2B.2 — Unified Tasks & Calendar View

- [x] Extended `tasks` model (`20261229_0004`) with `category`, `source`, `scheduled_start_at`, `scheduled_end_at`, `reminders_enabled`, `recurring_rule_id`, `occurrence_date`.
- [x] Upgraded `/tasks` with Smart tabs (`All`, `Today`, `Upcoming`, `Overdue`, `Completed`, `Calendar Events`), grouping (`Priority`, `Category`), search, reminder indicator, and explicit **Create Follow-up Task** from Google Calendar events.

## Phase 2C — Smart Notification, Recurrence & Briefing Engine

- [x] Added `recurring_task_rules`, `task_reminders`, `notification_preferences`, and `notifications` tables (`20261229_0004`, applied live to PostgreSQL).
- [x] Implemented default 1-hour reminders, custom/multiple reminders, reconciliation on deadline change, cancellation on completion/delete, idempotent delivery, quiet hours (overnight + urgent bypass), and snooze/read/dismiss API (`/api/v1/notifications/*`).
- [x] Implemented bounded RFC 5545 `RRULE` recurring task generator (`DAILY`, `WEEKLY`, `WEEKDAYS`, `BYDAY`, `MONTHLY`, `YEARLY`, pause/resume, skip date) and Celery Beat schedule (`lifeos.process_due_reminders`).
- [x] Built `/notifications` UI with Daily Briefing (from real DB data), Notification Centre, Quiet Hours preferences, Browser Alert permission prompt, and Recurring Task manager.
- [x] Created `PHASE2C_NOTIFICATION_REPORT.md` and `CLOUD_AGENT_ARCHITECTURE.md`.
## Phase 2C.1 — Voice-Driven Task & Calendar Automation

- [x] Added `linked_calendar_event_id`, `google_event_id`, and `sync_status` to `tasks` and `auto_sync_deadlines_to_google` / `keep_completed_task_events` to `notification_preferences` (`20261229_0005`, applied live to PostgreSQL).
- [x] Added Google Calendar native reminder overrides and failure-safe `link_and_sync_task_to_google_calendar(...)` (saves task in PostgreSQL first, marks `sync_failed` if Google is unavailable without losing tasks).
- [x] Extended voice orchestrator to extract custom/multiple reminders (`reminder_offsets_minutes`, `reminders_enabled`), categories, durations, and recurring rules (`recurrence_rrule`, `recurrence_time_of_day`), plus voice cancel/complete/delete (`task_updates`).
- [x] Updated Tasks UI with `Recurring`, `GCal Synced`, and `Sync pending` badges.
- [x] Added `test_phase2c1_voice_automation.py` (backend `pytest`: **33 passed, 0 failed**).

## Phase 2C.2 — Persistent Notification Engine

- [x] Audited existing reminder/notification/recurrence models & Celery Beat scheduler (no duplicate tables or schedulers created).
- [x] Extended `task_reminders` (`delivery_channel`, `last_attempted_at`) and added `push_subscriptions` table via Alembic migration `20261229_0006` (applied live to PostgreSQL: `20261229_0006 (head)`).
- [x] Added `apps/api/app/services/notification_channels.py` (`InAppDeliveryAdapter`, `WebPushDeliveryAdapter`, `FCMDeliveryAdapterStub`).
- [x] Hardened `process_due_reminders(...)` with PostgreSQL `WITH FOR UPDATE SKIP LOCKED` locking, bounded retry (`max_attempts=3`), `last_attempted_at`, and Google-synced duplicate-prevention notes.
- [x] Added `GET /api/v1/notifications/unread-count`, `GET /api/v1/notifications/push/vapid-public-key`, and Push Subscription CRUD routes (`GET/POST /api/v1/notifications/push/subscriptions`, `DELETE /api/v1/notifications/push/subscriptions/{sub_id}`).
- [x] Added backend-only `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, and `VAPID_SUBJECT` config fields and `.env.example` placeholders.
- [x] Added PWA service worker (`apps/web/public/sw.js`) for `push` and `notificationclick` events.
- [x] Added **Speak Briefing** button in `/notifications` using the single-playback ElevenLabs TTS controller.
- [x] Added `next_retry_at` column via Alembic migration `20261229_0007` (applied live to PostgreSQL: `20261229_0007 (head)`), stale `processing` recovery (`>300s`), exponential backoff retries, unread notification bell badge in `AppShell.tsx`, notification deep links (`/tasks` / `/calendar`), `10m` default reminder option, and Push subscription status readout.
- [x] Verified full automated suites: backend `pytest` (**36 passed, 0 failed, 1 warning**), frontend `npm run typecheck` (**0 errors**), `npm test` (**8 passed, 0 failed**), `npm run build` (**13/13 static routes**).
- [x] Updated `PHASE2C_NOTIFICATION_REPORT.md`, `TASKS.md`, `README.md`, `MASTER_PLAN.md`, and `PHASE2_IMPLEMENTATION_REPORT.md`.
- [ ] Live Web/PWA Push subscription & delivery test (requires VAPID keys in `.env` and explicit user authorization).
- [ ] Physical-device FCM native mobile push delivery (planned for Phase 3; stub only).
- [ ] Run one live Google Calendar event create/update/delete test after explicit user authorization.
