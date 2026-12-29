# LifeOS — Phase 2D Cloud Agent Architecture & Phase 3 Mobile Readiness

**Date:** 2026-12-29

---

## 1. Architecture Principle
- **Single Source of Truth:** PostgreSQL holds authoritative tasks, deadlines, recurring rules, reminders, notification preferences, OAuth tokens (Fernet-encrypted), and audit logs.
- **External Calendar:** Google Calendar is the external event provider (never treated as a competing task database).
- **Explicit Tap-to-Talk Only:** No always-listening background microphone. Both web and future mobile clients activate capture only when the user explicitly taps the microphone button/widget.

---

## 2. Cloud Agent Intent Model

| Intent | Execution Policy | Backend Target |
|---|---|---|
| `CREATE_TASK` | Auto-execute (or proposal when ambiguous/low-confidence) | `POST /api/v1/tasks` / `extracted_items` |
| `UPDATE_TASK` / `COMPLETE_TASK` | Owner-scoped update + automatic reminder reconciliation | `PATCH /api/v1/tasks/{id}` |
| `DELETE_TASK` | Confirmation recommended | `DELETE /api/v1/tasks/{id}` |
| `CREATE_EVENT` / `UPDATE_EVENT` / `DELETE_EVENT` | **Explicit confirmation required** before Google Calendar writes | `/api/v1/calendar/events` |
| `CREATE_RECURRING_TASK` | Bounded RRULE horizon, idempotent | `POST /api/v1/recurrence` |
| `SET_REMINDER` | Idempotent `task_reminders` record | `POST /api/v1/tasks/{id}/reminders` |
| `QUERY_SCHEDULE` / `QUERY_TASKS` | Read-only owner-scoped query | `/api/v1/calendar/events`, `/api/v1/tasks` |
| `DAILY_BRIEFING` | Computed from real Postgres tasks & synced events | `GET /api/v1/briefing/daily` |

---

## 3. Background Processing & Recovery
- **Celery Workers + Redis:** Asynchronous extraction (`lifeos.extract_conversation`) and periodic reminder processing (`lifeos.process_due_reminders` via Celery Beat every `60s`).
- **Idempotency Everywhere:**
  - `extracted_items`: `(user_id, conversation_id, dedupe_key)`
  - `tasks`: `source_extracted_item_id`
  - `calendar_events`: `(user_id, calendar_id, google_event_id)` and `(user_id, idempotency_key)`
  - `task_reminders` & `notifications`: `(user_id, idempotency_key)`
- **Worker Restart Safety:** All pending reminders live in PostgreSQL; after any outage or restart, Celery Beat picks up overdue `pending` reminders on the next tick.

---

## 4. Phase 3 Mobile Readiness & Widget Notes
- **API Independence:** All endpoints under `/api/v1/*` use stateless JWT bearer authentication and JSON/multipart payloads independent of Next.js UI rendering.
- **Push Adapter Boundary:** In-app notifications (`notifications` table) are live today. Future channels (`WebPushAdapter` with VAPID + Service Worker, and `FCMAdapter` for Android/iOS native) plug in cleanly behind the delivery dispatcher in `services/notifications.py` with a future `device_registrations` table.
- **Home-Screen Widget Reality (Android / iOS):**
  - Neither Android nor iOS permits an arbitrary background always-listening microphone from a home-screen widget.
  - Both platforms support a **deep-link Tap-to-Talk widget** (Android App Widget / iOS WidgetKit with `lifeos://voice?record=1`) that opens the app directly into active voice recording upon user tap.
- **Security Note on Next.js:** `apps/web/package.json` remains pinned at `next@15.2.4` (`CVE-2025-66478`, patched in `15.2.6`). Upgrade carefully with compatibility testing in a dedicated maintenance commit.
