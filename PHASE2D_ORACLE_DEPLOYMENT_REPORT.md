# LifeOS — Phase 2D: Oracle Cloud Always Free Deployment Report

**Date:** 2026-12-29  
**Target:** Oracle Cloud Infrastructure (OCI) — Always Free Eligible `VM.Standard.A1.Flex` (Ampere ARM64 / `aarch64`)  
**Deployment Status:** **Prepared locally — VPS NOT yet provisioned or deployed.**

---

## 1. Status Matrix (Honest Separation)

| Component | Status | Notes |
|---|---|---|
| Existing app (FastAPI, Next.js 15, Postgres 16, Redis 7, Celery, Beat) | **Locally tested** | `36 passed` pytest, `0` TS errors, `8 passed` Vitest, `13/13` next build, Alembic `20261229_0007 (head)` |
| Production Dockerfiles (`apps/api/Dockerfile`, `apps/web/Dockerfile`) | **Implemented** | Multi-stage ARM64-compatible builds, non-root users; not yet built on VPS |
| Production Compose (`docker-compose.prod.yml`) | **Implemented** | 7 services (`postgres`, `redis`, `api`, `celery_worker`, `celery_beat`, `web`, `nginx`); Postgres/Redis internal-only |
| Nginx reverse proxy (`deploy/nginx/default.conf`) | **Implemented** | HTTP proxy for initial IP testing + commented Let's Encrypt HTTPS block |
| `.env.production.example` | **Implemented** | Zero real secrets; preserves Fernet `TOKEN_ENCRYPTION_KEY` guidance |
| Oracle Cloud VM (`VM.Standard.A1.Flex`) | **Not provisioned** | Requires user action in Oracle Cloud Console |
| HTTPS / Let's Encrypt TLS | **Not active** | Requires a domain name pointing to the VPS public IP |
| Live VPS deployment & verification | **Not started** | Waiting on provisioned VPS IP & SSH access by user |

---

## 2. Pre-Deployment Audit Findings & Blockers Fixed

1. **Missing `cryptography` in `apps/api/requirements.txt` (FIXED):** Token encryption (`Fernet`) imported `cryptography` which was installed locally (`51.0.1`) but not pinned in `requirements.txt`. Added `cryptography==51.0.1`.
2. **Missing Dockerfiles (FIXED):** Created `apps/api/Dockerfile` (`python:3.12-slim`) and `apps/web/Dockerfile` (`node:22-alpine`, `output: "standalone"`).
3. **Database/Redis port exposure (FIXED):** Local `docker-compose.yml` exposed `5432` and `6379`. New `docker-compose.prod.yml` isolates them on the `internal` Docker network with zero public ports.
4. **Celery Beat missing from Compose (FIXED):** Added single-instance `celery_beat` service (`--schedule=/tmp/celerybeat-schedule`).
5. **Next.js patched (FIXED):** Upgraded `apps/web/package.json` from `next@15.2.4` → **`next@15.2.9`** (same `15.2.x` release line, compatible with `react@19.0.0`, resolving `CVE-2025-66478`).

---

## 3. Architecture (Production Compose)

```text
Internet (Port 80 / future 443)
        │
     [Nginx]
     ├── /api/* & /health  ──► [FastAPI api:8000]
     └── /*                ──► [Next.js web:3000]
                                      │
                        (internal Docker network)
                                      │
       ┌──────────────────┬───────────┴──────────┬──────────────────┐
       ▼                  ▼                      ▼                  ▼
 [postgres:16]        [redis:7]          [celery_worker]     [celery_beat]
 (persistent vol)   (persistent vol)     (concurrency=2)    (1 instance only)
```

---

## 4. Oracle Cloud Always Free Provisioning Checklist

> **Important:** Verify the **Always Free Eligible** badge on every item in the Oracle Console before clicking Create. Do not enable Pay-As-You-Go upgrades unless you explicitly choose to.

1. Sign in to Oracle Cloud Console (`https://cloud.oracle.com`).
2. Go to **Compute → Instances → Create Instance**.
3. **Name:** `lifeos-vps`.
4. **Placement:** Select an Availability Domain with A1 capacity.
5. **Image:** **Canonical Ubuntu 24.04 Minimal/Standard (aarch64 / ARM64)** — confirm *Always Free eligible*.
6. **Shape:** **Ampere → `VM.Standard.A1.Flex`** (current official Always Free allowance is **2 OCPUs / 12 GB RAM total** = 1,500 OCPU hours & 9,000 GB hours/month across your tenancy). Do **not** exceed **2 OCPUs / 12 GB RAM** on an Always Free account.
   - *If you hit "Out of host capacity":* Try a different Availability Domain or retry later; alternatively, `VM.Standard.E2.1.Micro` (1 GB RAM) is too small for the full 7-container stack without swap tuning.
7. **Networking:** Create/select a VCN with a public subnet and enable **Assign a public IPv4 address**.
8. **SSH Keys:** Generate a key pair and download the **private key** to a safe local folder (e.g., `C:\Users\<You>\.ssh\lifeos_oracle.key`). Never paste or share the private key.
9. **Boot Volume:** Keep default or up to `50–100 GB` (within the `200 GB` Always Free total block storage allowance).
10. Click **Create**.
11. **Oracle VCN Security List (Ingress Rules):** Open TCP port **22** (restrict to your IP if possible), **80**, and **443** (for future HTTPS). Do **not** open `5432`, `6379`, `8000`, or `3000`.

---

## 5. SSH & Ubuntu Server Preparation Commands

### From Windows PowerShell
```powershell
# Verify SSH connection (replace <PUBLIC_IP> and key path)
ssh -i "$HOME\.ssh\lifeos_oracle.key" ubuntu@<PUBLIC_IP>
```

### On the Ubuntu 24.04 ARM64 VPS
```bash
# 1. Verify ARM64 architecture, CPU, RAM, and disk
uname -m          # Expected: aarch64
nproc
free -h
df -h

# 2. Update packages
sudo apt update && sudo apt upgrade -y

# 3. Install Docker Engine + Compose plugin
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER
newgrp docker
docker --version
docker compose version

# 4. Configure Ubuntu firewall (iptables / Oracle Ubuntu defaults)
sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 80 -j ACCEPT
sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 443 -j ACCEPT
sudo netfilter-persistent save 2>/dev/null || true
```

---

## 6. Deployment & Database Migration Commands (On VPS)

```bash
# 1. Clone repo (or upload without .env)
git clone <YOUR_REPO_URL> ~/atease
cd ~/atease

# 2. Create .env.production from template and fill real values
cp .env.production.example .env.production
nano .env.production
chmod 600 .env.production

# 3. Build & start all 7 containers
docker compose -f docker-compose.prod.yml --env-file .env.production up -d --build

# 4. Run Alembic migrations safely against Postgres inside the internal network
docker compose -f docker-compose.prod.yml --env-file .env.production exec api alembic upgrade head
docker compose -f docker-compose.prod.yml --env-file .env.production exec api alembic current
# Expected: 20261229_0007 (head)

# 5. Verify health & running services
docker compose -f docker-compose.prod.yml ps
curl -s http://127.0.0.1/health/ready
```

---

## 7. Backup, Restore, Maintenance & Rollback

```bash
# Backup PostgreSQL
docker compose -f docker-compose.prod.yml exec -T postgres \
  pg_dump -U lifeos lifeos | gzip > ~/lifeos_backup_$(date +%Y%m%d_%H%M).sql.gz

# Restore PostgreSQL (verify backup before overwriting!)
gunzip -c ~/lifeos_backup_YYYYMMDD_HHMM.sql.gz | \
  docker compose -f docker-compose.prod.yml exec -T postgres psql -U lifeos -d lifeos

# Resource usage & logs
docker stats --no-stream
docker compose -f docker-compose.prod.yml logs -f --tail=100 api celery_worker celery_beat

# Restart a single service
docker compose -f docker-compose.prod.yml restart celery_worker

# Update & redeploy
git pull && docker compose -f docker-compose.prod.yml --env-file .env.production up -d --build
docker compose -f docker-compose.prod.yml --env-file .env.production exec api alembic upgrade head

# Rollback (checkout prior commit and rebuild)
git checkout <PREVIOUS_COMMIT> && docker compose -f docker-compose.prod.yml --env-file .env.production up -d --build
```

---

## 8. Google Calendar OAuth & HTTPS Notes
- Keep `http://localhost:8000/api/v1/integrations/google-calendar/callback` in Google Cloud Console for local dev.
- Add `http://<VPS_IP_OR_DOMAIN>/api/v1/integrations/google-calendar/callback` (and switch to `https://` once Let's Encrypt is installed).
- Google OAuth **Web** redirect URIs require `https://` for non-localhost domains; using a free subdomain or custom domain with **Certbot / Let's Encrypt** is strongly recommended for production OAuth and Web/PWA Push (`PushManager` requires a secure `https://` origin).

---

## 9. Exact Next Steps
1. Provision the `VM.Standard.A1.Flex` Ubuntu 24.04 ARM64 instance in Oracle Cloud Console.
2. Open ports `22`, `80`, `443` in the VCN Security List.
3. SSH in from PowerShell and run the Docker install steps in Section 5.
4. Copy `.env.production.example` → `.env.production` on the VPS with your secrets.
5. Run the Section 6 commands and verify `http://<PUBLIC_IP>/health/ready` and `docker compose -f docker-compose.prod.yml ps`.
6. Point a domain to `<PUBLIC_IP>` and enable Let's Encrypt HTTPS for production Google OAuth and Web Push.
