# LifeOS

LifeOS is a personal and professional operating system for capturing conversations, extracting commitments, reviewing AI proposals with supporting evidence, and managing tasks.

> **Current delivery focus:** Phase 1 — Conversation Intelligence & Task Extraction.  
> **Important:** A feature is considered complete only after its tests and runtime checks have been run. See `TASKS.md` and `MASTER_PLAN.md`.

## Product workflow

1. Import a transcript with a source recording timestamp (`recorded_at`) and optional speaker labels.
2. Run AI extraction (asynchronously via Celery + Redis).
3. Inspect each proposal's supporting quotation, owner attribution, confidence, and date interpretation.
4. Edit, approve, or reject each proposal.
5. Approved tasks persist to PostgreSQL and appear in the Dashboard and Tasks views.

AI output is always a proposal. It never creates confirmed tasks without explicit user approval.

## Repository structure

```text
.
├── apps/
│   ├── api/                 # FastAPI backend, SQLAlchemy 2.x, Alembic, Celery, pytest
│   └── web/                 # Next.js (App Router), TypeScript, Tailwind CSS, Vitest
├── docker-compose.yml       # Local PostgreSQL 16 + Redis 7
├── .env.example             # Environment variable template (safe placeholders only)
├── MASTER_PLAN.md           # Product vision, architecture, roadmap
├── TASKS.md                 # Engineering checklist and phase gates
├── PHASE1_RUNTIME_REPORT.md # Actual runtime validation report (Phase 1.1)
└── README.md
```

## Prerequisites

- Git
- Python 3.11+ (verified with Python 3.13)
- Node.js 20+ and npm (verified with Node 24)
- Docker Desktop with Docker Compose (or locally managed PostgreSQL 16 and Redis 7)
- A Google Gemini API key for live AI extraction (`GEMINI_API_KEY`)

## Configuration

1. Copy `.env.example` to `.env` in the repository root (and `apps/api/.env` if running commands from `apps/api`).
2. Set `SECRET_KEY` to a strong random secret.
3. Add `GEMINI_API_KEY` for live Gemini extraction.
4. Never commit `.env` files or real credentials.

## Local development

### 1. Start PostgreSQL and Redis

```bash
docker compose up -d postgres redis
docker compose ps
```

### 2. Backend setup and migrations

```bash
cd apps/api
python -m venv .venv
# Windows PowerShell:
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
alembic upgrade head
```

### 3. Start API and Celery worker

Terminal 1 (API):
```bash
cd apps/api
uvicorn app.main:app --reload --port 8000
```

Terminal 2 (Celery worker):
```bash
cd apps/api
celery -A app.worker.celery_app worker --loglevel=info --pool=solo
```
*(Note: `--pool=solo` is recommended on Windows.)*

### 4. Start frontend

Terminal 3 (Web):
```bash
cd apps/web
npm install
npm run dev
```

Open `http://localhost:3000`.

## Testing

```bash
# Backend (from apps/api)
pytest

# Frontend (from apps/web)
npm run typecheck
npm test
npm run build
```

## Integrations status

- **Manual Transcript Import:** Available.
- **Tap-to-Talk Voice Assistant (Phase 1.2):** Available via Dashboard (`POST /api/v1/voice/transcribe` + `POST /api/v1/voice/turn`).
  - **Speech-to-Text provider:** Google Gemini (`gemini-3.5-flash-lite` via official `google-genai` SDK using backend `GEMINI_API_KEY`; no separate paid STT provider required).
  - **Accepted audio formats:** `audio/webm`, `audio/ogg`, `audio/mp4`, `audio/m4a`, `audio/mpeg`, `audio/mp3`, `audio/wav`, `audio/flac`.
  - **Upload limits:** Configurable via `VOICE_MAX_AUDIO_MB` (default `10` MB) and `VOICE_MAX_DURATION_SECONDS` (default `180` s). Raw audio is processed in memory and not persisted by default.
  - **Text-to-Speech provider:** Browser-native Web Speech API (`window.speechSynthesis`) behind a swappable `TextToSpeechProvider` abstraction, with play/pause/stop controls and user toggle.
  - **Browser requirements:** Modern browser with `navigator.mediaDevices.getUserMedia`, `MediaRecorder`, and Web Audio API `AnalyserNode` (text-input fallback included when microphone is unavailable or denied).
  - **Known limitations:** Gemini STT may occasionally hallucinate a short word on pure-silence clips; the mandatory Transcript Preview step lets the user inspect or discard before execution.
- **Wispr Flow:** Not configured (adapter boundary present; requires verified API/auth before enabling).
- **Google Calendar (Phase 2A + 2B + 2C.1):** Live OAuth 2.0 verified (`jasmihpp@gmail.com`) with Fernet-encrypted tokens and Redis single-use `state`. Phase 2B adds `/api/v1/calendar/*` (incremental `syncToken` sync, calendar list, idempotent event CRUD) and the native `/calendar` UI (Month/Week/Day/Agenda) displaying Google events and LifeOS task deadlines distinctly. Live read-only sync verified (`3` calendars, `13` events). Phase 2C.1 adds task-to-Google-Calendar linking and native reminder overrides.
- **Persistent Notification Engine (Phase 2C / 2C.2):** PostgreSQL-backed `task_reminders`, `notifications`, `notification_preferences`, `recurring_task_rules`, and `push_subscriptions` (`20261229_0007 (head)`) with Celery Beat (`lifeos.process_due_reminders` every `60s`), PostgreSQL `SKIP LOCKED` locking, stale `processing` recovery, exponential backoff (`next_retry_at`), unread bell badge, deep links, quiet hours, snooze presets, daily briefing (with ElevenLabs **Speak Briefing**), and PWA service worker (`apps/web/public/sw.js`).
  - **Web Push env vars (backend-only, optional):** `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`. Live browser push delivery is not yet verified until keys are configured and authorized.
  - **Native mobile FCM push:** Adapter stub only (`FCMDeliveryAdapterStub`); planned for Phase 3.
