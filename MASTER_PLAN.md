# LifeOS — Master Product & Engineering Plan

**Product:** LifeOS  
**Document status:** Active working master plan  
**Version:** 1.0  
**Timezone default:** `Asia/Kolkata`  
**Initial platform:** Responsive web application  
**Primary objective:** Turn conversations and personal inputs into reliable, reviewable actions.

---

## 1. Product vision

LifeOS is a unified personal and professional operating system. It captures conversations and daily activity, extracts commitments and plans, lets the user review AI proposals with supporting evidence, and helps the user follow through.

## 2. Product principles

1. **User control:** AI proposes; the user approves; the application executes.
2. **Evidence first:** Every extracted action retains its supporting source quotation and source reference.
3. **No invented commitments:** Suggestions, brainstorming, hypotheticals, and vague intentions must not become confirmed tasks.
4. **Correct ownership:** Do not assign another person's commitment to the user.
5. **Temporal correctness:** Resolve relative dates against the source recording timestamp (`recorded_at`) and `Asia/Kolkata`, not the processing date.
6. **Trustworthy integrations:** Never simulate a connected provider or invent undocumented endpoints.
7. **Privacy by design:** All user-owned records are isolated by authenticated user identity.
8. **Incremental delivery:** Each phase must be runnable, tested, and documented before the next phase begins.

## 3. Core workflow (Phase 1)

`Import transcript → extract structured proposals → inspect evidence → edit/approve/reject → persist approved tasks → display in dashboard & task list.`

## 4. Architecture

- **Frontend (`apps/web`):** Next.js (App Router), TypeScript, Tailwind CSS, Lucide icons, Vitest.
- **Backend (`apps/api`):** Python FastAPI, Pydantic v2, SQLAlchemy 2.x, Alembic, pytest.
- **Database:** PostgreSQL 16.
- **AI:** Google Gemini via the official `google-genai` SDK.
- **Background jobs:** Celery + Redis.
- **Local infrastructure:** Docker Compose (`postgres`, `redis`).

### Core domain model (Phase 1)

- `users`
- `integrations`
- `conversations`
- `conversation_segments`
- `extraction_runs`
- `extracted_items`
- `approvals`
- `tasks`
- `calendar_events` (Phase 2B — separate from `tasks`)
- `calendar_sync_logs` (Phase 2B)
- `recurring_task_rules` (Phase 2C)
- `task_reminders` (Phase 2C / hardened in Phase 2C.2 with `delivery_channel`, `last_attempted_at`, `SKIP LOCKED`)
- `notification_preferences` (Phase 2C / 2C.1)
- `notifications` (Phase 2C)
- `push_subscriptions` (Phase 2C.2 — Web/PWA Push subscriptions)
- `audit_logs`

### Domain distinctions

- A **task** is work to complete.
- A **deadline** is the due boundary for a task (never auto-converted into a calendar event).
- A **calendar event** (Phase 2) occupies a scheduled time interval.
- A **proposal** (`extracted_items`) is never a task until explicitly approved by the user.

## 5. Delivery roadmap

- **Phase 0:** Discovery, architecture, repository setup.
- **Phase 1:** Conversation intelligence and task extraction.
- **Phase 1.1:** Live runtime validation and hardening (gate before Phase 2).
- **Phase 2:** Smart calendar and scheduling.
- **Phase 3:** Notifications and reminders.
- **Phase 4:** AI accountability and daily planning.
- **Phase 5:** Personal routines and wellness tracking.
- **Phase 6:** Verified integrations and platform expansion.

## 6. Assumptions recorded during initial bootstrap

- Repository started empty (only `.gitattributes`). All Phase 1 scaffolding, migrations, tests, and docs are created from scratch in this repository.
- Authentication uses email + password with `bcrypt` hashing and signed JWT bearer tokens (`HS256`), scoped per authenticated user across every private endpoint.
- Wispr Flow, Google Calendar, WhatsApp, Email, and Push integrations are exposed via an explicit adapter status registry showing `not_configured` / `unavailable` until verified credentials and official API integrations are added.
