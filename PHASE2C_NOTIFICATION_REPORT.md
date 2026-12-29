# LifeOS — Phase 2C Notification, Recurrence & Briefing Report

**Date:** 2026-12-29  
**Alembic Migrations:**
- `20261229_0004_reminders_recurrence_notifications.py` (Phase 2C base)
- `20261229_0005_task_calendar_linking.py` (Phase 2C.1 task/Google Calendar linking)
- `20261229_0006_push_subscriptions_and_reminder_hardening.py` (applied live: **`20261229_0006 (head)`**)

---

## 1. What Was Implemented

### Reminder Engine (`apps/api/app/services/notifications.py`)
- **Single Source of Truth:** Reminders persist in PostgreSQL (`task_reminders`) and link directly to `tasks.id` with `ON DELETE CASCADE`.
- **Automatic Default Reminder:** Every new task with a `due_at` automatically schedules a default reminder `60` minutes before the deadline (configurable per user in `notification_preferences`).
- **Multiple Reminders & Per-Task Controls:** Users can attach multiple reminder offsets (5m, 15m, 30m, 1h, 2h, 1d, 2d, custom) via `POST /api/v1/tasks/{id}/reminders` or disable reminders per task (`reminders_enabled`).
- **Reconciliation & Cancellation:** Updating a task deadline, disabling reminders, completing, or deleting a task automatically cancels obsolete pending reminders and re-schedules against the new deadline.
- **Idempotency & Restart Safety:** Every reminder has a unique `(user_id, idempotency_key)` and every generated notification has a unique `(user_id, idempotency_key)`. Re-running the scheduler after a worker restart never emits duplicate notifications.
- **Quiet Hours:** Overnight quiet-hours windows (e.g., `22:00` → `07:00` in user timezone `Asia/Kolkata`) defer non-urgent reminders (`status="skipped_quiet_hours"`), while `urgent` tasks bypass quiet hours when `urgent_bypass_quiet_hours=True`.

### Background Scheduler (Celery Beat + Redis)
- Registered `lifeos.process_due_reminders` in `apps/api/app/worker/tasks.py` and scheduled it every `60.0s` in `apps/api/app/worker/celery_app.py` (`beat_schedule`).
- Run Celery Beat alongside the worker in production/local testing:
  ```powershell
  .\.venv\Scripts\celery.exe -A app.worker.celery_app beat --loglevel=info
  ```

### Recurring Tasks (`apps/api/app/services/recurrence.py`)
- Supports RFC 5545 `RRULE` (`DAILY`, `WEEKLY`, `WEEKDAYS`, `BYDAY=MO,WE,FR`, `MONTHLY`, `YEARLY`, custom `INTERVAL`/`COUNT`), `start_date`, `end_date`, `time_of_day`, `timezone`, pause/resume, and single-date skipping (`POST /api/v1/recurrence/{id}/skip`).
- Uses a bounded generation horizon (default `30` days, max `90` days) with strict idempotency on `(recurring_rule_id, occurrence_date)` so re-running never creates duplicate future tasks.

### In-App Notification Centre & Daily Briefing (`apps/web/src/app/notifications/page.tsx`)
- Unread / All tabs, Mark Read, Mark All Read, Dismiss, and Snooze presets (`5m`, `15m`, `30m`, `1h`, `Tomorrow`).
- Browser Notification permission onboarding button (does not assume permission is granted).
- Daily Briefing card computed live from real PostgreSQL tasks & synced Google Calendar events (`GET /api/v1/briefing/daily`). No fabricated data.
- Quiet Hours & Default Reminder Preferences editor and Recurring Task rule manager.

---

## 2. Phase 2C.2 — Persistent Notification Engine Hardening

### Database & Concurrency Safety (`20261229_0006`)
- Extended `task_reminders` with `delivery_channel` (default `"in_app"`) and `last_attempted_at`.
- Added `push_subscriptions` table (user-scoped Web/PWA Push endpoints + `p256dh` / `auth` keys).
- Hardened `process_due_reminders(...)` in `apps/api/app/services/notifications.py`:
  - Uses PostgreSQL `WITH FOR UPDATE SKIP LOCKED` row-level locking so concurrent workers cannot double-deliver the same reminder.
  - Bounded retry policy (`max_attempts=3`) with `last_attempted_at` tracking and Google-synced reminder notes to avoid duplicate Google + LifeOS notifications.

### Delivery Channel Abstraction (`apps/api/app/services/notification_channels.py`)
- **Channel A — In-App (`InAppDeliveryAdapter`):** Live, persisted in PostgreSQL, exposed via `/api/v1/notifications/*` including the new `GET /api/v1/notifications/unread-count`.
- **Channel B — Web/PWA Push (`WebPushDeliveryAdapter`):** Backend subscription CRUD (`GET /api/v1/notifications/push/vapid-public-key`, `GET/POST /api/v1/notifications/push/subscriptions`, `DELETE /api/v1/notifications/push/subscriptions/{sub_id}`), service worker at `apps/web/public/sw.js` (`push` and `notificationclick` handlers), and backend-only env vars (`VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`).
- **Channel C — Future Mobile FCM (`FCMDeliveryAdapterStub`):** Provider interface stub reserved for future native Android/iOS integration (not implemented or live-verified).

### Spoken Daily Briefing (`/notifications`)
- Added **Speak Briefing** button in `apps/web/src/app/notifications/page.tsx` wired to the single-playback ElevenLabs TTS controller (`defaultTTSProvider.speak` with unique response IDs).

---

## 3. Verification & Honest Delivery Limits
- **Verified (Automated Tests, 2026-12-29):**
  - Backend `pytest`: **35 passed, 0 failed, 1 warning** (11.27s) — includes `tests/test_notifications_and_recurrence.py`, `tests/test_phase2c1_voice_automation.py`, and `tests/test_phase2c2_notification_engine.py`.
  - Frontend `npm run typecheck`: **0 errors**.
  - Frontend `npm test` (Vitest): **4 test files passed, 8 passed, 0 failed**.
  - Frontend `npm run build` (`next build`): **13/13 static routes generated**.
- **Covered Behaviors:**
  - Default 60-min reminder scheduling, custom extra reminder, cross-user 404 isolation, cancellation on task completion.
  - Idempotent delivery (`process_due_reminders` called twice emits exactly 1 notification), snooze, mark-read, unread count, daily briefing.
  - Quiet hours deferral for normal tasks + bypass for `urgent` tasks.
  - Recurring weekday/MWF rule generation, idempotent regeneration, and skip cancellation.
  - Push subscription CRUD and VAPID key endpoint (mocked/unconfigured).
- **Not Yet Live-Verified:**
  - **Web/PWA Push end-to-end delivery:** Requires configuring `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, and `VAPID_SUBJECT` in root `.env` plus an explicit user-authorized browser push subscription & delivery test.
  - **Native mobile FCM push:** Adapter stub only (`FCMDeliveryAdapterStub`); native mobile app has not been started.
  - **Live Google Calendar event write/delete:** Awaits explicit user authorization for a controlled test event.
