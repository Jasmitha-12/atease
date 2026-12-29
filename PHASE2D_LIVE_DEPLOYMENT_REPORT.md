# LifeOS — Phase 2D Live VPS Deployment Report

**Date:** 2026-12-29  
**VPS:** `140.245.216.237` (`lifeos-vnic`, Oracle Linux Server 9.8, `x86_64`, 2 vCPUs, `945 MiB` RAM, `2.9 GiB` swap)  
**Current Stage Completed:** **Stage D (All 7 Containers Live!) — PUBLIC HTTP VERIFIED**  
**Public URL:** `http://140.245.216.237/` (HTTPS/Let's Encrypt optional next step when a domain is ready)

---

## 1. Images Built Locally & Transferred (`linux/amd64`)

| Image | Platform | Local Disk / Content | VPS Size | Status |
|---|---|---:|---:|---|
| `lifeos-api:micro` | `linux/amd64` | `444 MB` / `93.9 MB` | `437 MB` | Loaded on VPS |
| `lifeos-web:micro` | `linux/amd64` | `307 MB` / `75.3 MB` | `303 MB` | Loaded on VPS |

- Transferred cleanly via `scp` (`169 MB` tar archive in 42s; `.tar` deleted from VPS immediately after `docker load`).
- Only `docker-compose.micro.yml`, `deploy/nginx/default.conf`, `.env.production.example`, and image tar were transferred. **Local `.env` and SSH private key were never transferred.**
- Created `~/lifeos/.env.production` **on the VPS** (mode `600`) with a freshly generated random `POSTGRES_PASSWORD` (never printed).

---

## 2. Staged Rollout & Memory Usage

### Stage A — PostgreSQL 16 & Redis 7 (**LIVE & HEALTHY**)

| Container | Status | Memory Usage / Limit | CPU % | Public Ports |
|---|---|---:|---:|---|
| `lifeos-postgres` | `healthy` | `58.32 MiB / 192 MiB` (`30.38%`) | `0.03%` | None (internal `5432/tcp`) |
| `lifeos-redis` | `healthy` | `19.46 MiB / 64 MiB` (`30.41%`) | `0.66%` | None (internal `6379/tcp`) |

- **Host RAM (`free -h`):** `945 MiB` total, `573 MiB` used, **`372 MiB` available**
- **Host Swap (`free -h`):** `2.9 GiB` total, `294 MiB` used, **`2.6 GiB` free**
- **Persistent volumes:** `lifeos_lifeos_postgres_data`, `lifeos_lifeos_redis_data`
- **Connectivity checks:**
  - `docker exec lifeos-redis redis-cli ping` → **`PONG`**
  - `docker exec lifeos-postgres pg_isready -U lifeos -d lifeos` → **`/run/postgresql:5432 - accepting connections`**
- **Kernel OOM check:** **`no OOM events`**

### Stage B — FastAPI & Alembic Migrations (**LIVE & HEALTHY**)

- **Bug found & fixed during Stage B:** `apps/api/app/config.py` used `Path(__file__).resolve().parents[3]`, which raises `IndexError` inside `/app/app/config.py`. Fixed safely with a length guard, rebuilt `lifeos-api:micro` (`linux/amd64`, `93.9 MB`), and redeployed.
- **Alembic Migration:** Applied cleanly `20261213_0001` → **`20261229_0007 (head)`** (`alembic current`: `20261229_0007 (head)`).
- **Health endpoints (inside `lifeos-api`):**
  - `GET /health` → `{"status":"ok","service":"lifeos-api"}`
  - `GET /health/ready` → `{"status":"ready","checks":{"database":"ok","redis":"ok"}}`

| Container | Status | Memory Usage / Limit | CPU % | Public Ports |
|---|---|---:|---:|---|
| `lifeos-api` | `healthy` | `96.36 MiB / 192 MiB` (`50.19%`) | `0.12%` | None (internal `8000/tcp`) |
| `lifeos-postgres` | `healthy` | `32.77 MiB / 192 MiB` (`17.07%`) | `0.01%` | None (internal `5432/tcp`) |
| `lifeos-redis` | `healthy` | `5.008 MiB / 64 MiB` (`7.82%`) | `0.59%` | None (internal `6379/tcp`) |

- **Host RAM (`free -h`):** `945 MiB` total, `573 MiB` used, **`372 MiB` available**
- **Host Swap (`free -h`):** `2.9 GiB` total, `373 MiB` used, **`2.6 GiB` free**
- **Kernel OOM check:** **`no OOM events`**
- **Logs:** Zero secrets exposed.

### Stage C — Celery Worker & Single Celery Beat (**LIVE & VERIFIED**)

- **Celery Worker (`--concurrency=1 --pool=solo`):** Connected to `redis://redis:6379/0`, registered `lifeos.extract_conversation` and `lifeos.process_due_reminders`.
- **Live harmless task roundtrip:** `lifeos.process_due_reminders` (`4c19842e-6e8f-4665-b14b-966851fa938f`) succeeded in **`0.452s`** → `{'checked': 0, 'recovered': 0, 'delivered': 0, 'cancelled': 0, 'quiet_hours_deferred': 0, 'failed': 0}` (zero notifications sent, zero paid API calls).
- **Celery Beat:** Verified **`beat_count=1`** (strictly single instance), `PersistentScheduler` using `/tmp/celerybeat-schedule` on `redis://redis:6379/0`.

| Container | Status | Memory Usage / Limit | CPU % | Public Ports |
|---|---|---:|---:|---|
| `lifeos-celery-beat` | `Up` (single instance) | `65.78 MiB / 128 MiB` (`51.39%`) | `15.32%` | None |
| `lifeos-celery-worker` | `Up` (`--pool=solo`) | `72.81 MiB / 192 MiB` (`37.92%`) | `0.06%` | None |
| `lifeos-api` | `healthy` | `26.04 MiB / 192 MiB` (`13.56%`) | `0.11%` | None |
| `lifeos-postgres` | `healthy` | `20.09 MiB / 192 MiB` (`10.46%`) | `0.01%` | None |
| `lifeos-redis` | `healthy` | `13.45 MiB / 64 MiB` (`21.01%`) | `0.62%` | None |

- **Total container memory (5 services):** **`198 MiB`**
- **Host RAM (`free -h`):** `945 MiB` total, `609 MiB` used, **`336 MiB` available**
- **Host Swap (`free -h`):** `2.9 GiB` total, `454 MiB` used, **`2.5 GiB` free**
- **Kernel OOM check:** **`no OOM events`**

### Stage D — Next.js `web` & Nginx `nginx` (**ALL 7 CONTAINERS LIVE & HEALTHY**)

- **Internal HTTP checks (via Nginx on `127.0.0.1:80`):**
  - `GET /` → **`HTTP 200`**
  - `GET /login` → **`HTTP 200`**
  - `GET /health` → **`{"status":"ok","service":"lifeos-api"}`**
  - `GET /health/ready` → **`{"status":"ready","checks":{"database":"ok","redis":"ok"}}`**
- **Public HTTP checks from internet (`http://140.245.216.237/`):** **PASSED**
  - `GET http://140.245.216.237/` → **`HTTP 200`**
  - `GET http://140.245.216.237/login` → **`HTTP 200`**
  - `GET http://140.245.216.237/health` → **`{"status":"ok","service":"lifeos-api"}`**
  - `GET http://140.245.216.237/health/ready` → **`{"status":"ready","checks":{"database":"ok","redis":"ok"}}`**

| Container | Status | Memory Usage / Limit | CPU % | Public Ports |
|---|---|---:|---:|---|
| `lifeos-nginx` | `Up` | `11.64 MiB / 48 MiB` (`24.25%`) | `0.00%` | `0.0.0.0:80->80/tcp` |
| `lifeos-web` | `Up` (`Next.js 15.2.9`, ready 817ms) | `82.11 MiB / 224 MiB` (`36.65%`) | `0.00%` | None |
| `lifeos-celery-beat` | `Up` (single instance) | `16.46 MiB / 128 MiB` (`12.86%`) | `0.00%` | None |
| `lifeos-celery-worker` | `Up` (`--pool=solo`) | `20.93 MiB / 192 MiB` (`10.90%`) | `0.36%` | None |
| `lifeos-api` | `healthy` | `40.37 MiB / 192 MiB` (`21.03%`) | `0.11%` | None |
| `lifeos-postgres` | `healthy` | `15.18 MiB / 192 MiB` (`7.91%`) | `0.00%` | None |
| `lifeos-redis` | `healthy` | `8.85 MiB / 64 MiB` (`13.82%`) | `0.67%` | None |

- **Total container memory (all 7 services):** **`~195.5 MiB`**
- **Host RAM (`free -h`):** `945 MiB` total, `552 MiB` used, **`393 MiB` available**
- **Host Swap (`free -h`):** `2.9 GiB` total, `610 MiB` used, **`2.3 GiB` free**
- **Kernel OOM check:** **`no OOM events`**

---

## 3. Remaining Before Stage B
Before starting FastAPI in **Stage B**, populate the remaining production secrets in `~/lifeos/.env.production` **directly on the VPS** (never paste them in chat):
- `SECRET_KEY` (strong random 64-char hex)
- `TOKEN_ENCRYPTION_KEY` (Fernet key)
- `GEMINI_API_KEY`, `ELEVENLABS_API_KEY`
- `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`
- `FRONTEND_URL`, `BACKEND_URL`, `CORS_ORIGINS` (using `http://140.245.216.237` initially until a domain + TLS cert are ready)
