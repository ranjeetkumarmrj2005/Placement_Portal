# NIT Delhi Placement Portal

Independent placement portal workspace built around **[MASTER_DEVELOPMENT_PLAN.md](MASTER_DEVELOPMENT_PLAN.md)** (`Q01–Q19`, `40` portal tasks across `10` stages — **single authoritative status tracker**) and **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)**.

> **Synthetic Data Only:** Development and demo environments use fictional student records (`S01–S12`), fictional drives (`Aster Labs`, `Beacon Systems`), local mail capture (`Mailpit`), and isolated databases. **Never** place real student records, credentials, live SMTP logins, or SSO secrets in code, `.env.example`, logs, screenshots, or version control.

## Workspace Layout

```text
apps/
  api/          # NestJS 11.2.x + Fastify 5 + nestjs-pino (deny-by-default auth, /api/health/*, /api/* Stage 4 modules)
  worker/       # NestJS application context + least-privilege pg-boss config (migrate: false)
  web/          # React 19 + Vite 8 + Tailwind CSS v4 + self-hosted Civic Clarity+ UI & assets
packages/
  contracts/    # Shared Zod v4 schemas, fail-closed APP_MODE/ENABLE_DEV_AUTH guards, compensation & resume helpers
  db/           # Drizzle ORM + pg pool factory, 35 domain tables (0000–0013), PM-12 test-db guard, synthetic seeds
scripts/
  db-init/      # Local-only PostgreSQL least-privilege role bootstrap SQL (01-roles.sql)
  verify-prod-artifacts.mjs  # Verifies zero public sourcemaps, zero dev leaks, and API security env guards
prototype/      # Preserved Stage 2 disposable synthetic HTML/CSS/JS prototype
docs/           # Authoritative specs (WORKFLOWS, DEMO_CASES, PLACED_HANDOFF, ARCHITECTURE, DATABASE, ACCESS_CONTROL, UI_FOUNDATION, MIDPOINT_AUDIT_REMEDIATION)
```

## Database Separation (Local Safety)

| Instance / Database | Endpoint | Purpose |
|---|---|---|
| **Local dev (`placemd_dev`)** | `127.0.0.1:5433` (Docker `postgres:18-alpine`) | Interactive manual review and running local app (`pnpm dev`). **Never reset casually**; upgrade forward only. |
| **Isolated test (`placemd_test`)** | `127.0.0.1:5433` (Docker `postgres:18-alpine`) | Automated live DB integration (`pnpm test:integration`) and HTTP security (`pnpm test:security`) suites, protected by fail-closed `PM-12` preflight (`packages/db/src/test-db-guard.ts`). |
| **Existing host PostgreSQL 19** | `127.0.0.1:5432` (separate host service) | **Completely unrelated.** Never point PlaceMD `.env`, migrations, seeds, or tests at port `5432`. |

## Windows PowerShell Quick Start (Clean Local Setup)

### Prerequisites
- **Node.js `24.18.0` LTS** (verified baseline in `.nvmrc`; `>= 22.12.0 < 27`)
- **pnpm `12.30.1`** (via `corepack enable pnpm` or `npx pnpm@12.30.1`)
- **Docker Desktop** (recommended for isolated `postgres:18-alpine` on port `5433` + `mailpit` on `1025`/`8025`)
  - *Windows PATH note:* If `docker` is missing in an open shell after installing Docker Desktop, restart the terminal or prepend `$env:Path = "$env:LOCALAPPDATA\Programs\DockerDesktop\resources\bin;$env:Path"`.

### 1. Copy Environment Template
```powershell
Copy-Item .env.example .env
```
Do **not** commit `.env`. All values in `.env.example` are synthetic local-only placeholders (zero real credentials). See **Security Environment Variables** below.

### 2. Enable pnpm & Install Locked Dependencies
```powershell
corepack enable pnpm
pnpm install --frozen-lockfile
```
*(If Corepack is not enabled globally, prefix commands with `npx pnpm@12.30.1`.)*

### 3. Build Workspaces First (Required Before Consumer Checks or Running Built JS)
Workspace exports (`@placemd/contracts`, `@placemd/db`) point to compiled `dist/` outputs, so always build first on a fresh checkout:
```powershell
pnpm build
```

### 4. Start Isolated Local Infrastructure (PostgreSQL 18 on `5433` + Mailpit)
```powershell
pnpm db:up
```
- **PostgreSQL 18:** `127.0.0.1:5433` → container `5432` (creates `portal_migrator`, `portal_app`, `portal_worker`, `portal_readonly_audit` via `scripts/db-init/01-roles.sql`).
- **Mailpit SMTP Sink:** `127.0.0.1:1025` (Web UI: `http://127.0.0.1:8025`).

### 5. Load `.env`, Migrate (`0000–0013`) & Seed Synthetic Demo Data (`placemd_dev`)
```powershell
Get-Content .env | ForEach-Object {
  if ($_ -match '^\s*([A-Za-z_][A-Za-z0-9_]*)=(.*)$') { Set-Item "Env:$($Matches[1])" $Matches[2].Trim() }
}

# Applies Drizzle migrations 0000–0013 (35 domain tables / 36 base tables + 3 views),
# pg-boss schema (13 tables, 3 queues), and least-privilege grants (idempotent)
pnpm --filter @placemd/db db:migrate

# Seeds 2026-27 synthetic cohort (14 users, 12 memberships with v1 resume_link_versions,
# 2 drives, 3 roles, 3 rounds; idempotent and hard-blocked outside local demo mode)
pnpm --filter @placemd/db db:seed

# Optional: add Stage 4 manual-review synthetic fixtures (strictly additive; never resets existing rows)
node packages/db/dist/seed-local-review-demo.js
```

### 6. Verify Checks & Production Artifact Hygiene
```powershell
pnpm typecheck
pnpm lint
pnpm test
pnpm verify:artifacts
```
For live database/HTTP suites against isolated **`placemd_test`** (`127.0.0.1:5433`, never `placemd_dev` or `5432`):
```powershell
$env:TEST_MIGRATOR_DATABASE_URL = 'postgresql://portal_migrator:local_dev_migrator_only@127.0.0.1:5433/placemd_test'
$env:TEST_APP_DATABASE_URL      = 'postgresql://portal_app:local_dev_app_only@127.0.0.1:5433/placemd_test'
$env:TEST_WORKER_DATABASE_URL   = 'postgresql://portal_worker:local_dev_worker_only@127.0.0.1:5433/placemd_test'
$env:TEST_READONLY_DATABASE_URL = 'postgresql://portal_readonly_audit:local_dev_readonly_only@127.0.0.1:5433/placemd_test'
pnpm test:integration
pnpm test:security
```
*(In CI only, remote ephemeral PostgreSQL 18 `*_test` containers require both `CI=true` and `PLACEMD_ALLOW_CI_TEST_DB=1`.)*

### 7. Run the App Locally (With Optional Synthetic Demo Sign-In)
Run the services in separate PowerShell tabs (or `pnpm dev` without dev auth):
```powershell
# API (loopback only; opt in explicitly to synthetic dev auth in local demo mode only)
$env:ENABLE_DEV_AUTH = 'true'
pnpm dev:api      # http://127.0.0.1:3001/api/health/live (200) & /api/health/ready (200 ready / 503 degraded)

# Worker check (least-privilege pg-boss shell)
pnpm dev:worker

# Web UI (proxies /api -> 127.0.0.1:3001; Vite allows loopback hosts only)
pnpm dev:web      # http://127.0.0.1:5173
```
- **Production-shaped login screen:** `http://127.0.0.1:5173/` (no demo controls exposed).
- **DEV-only synthetic persona sign-in:** `http://127.0.0.1:5173/__dev/signin` (tree-shaken out of production `dist/`; requires `ENABLE_DEV_AUTH=true` in local `APP_MODE=demo` on loopback). Representative seeded accounts: `USR-ADM01` (Admin), `USR-S01` / `USR-S02` / `USR-S03` / `USR-S04` (Students with Stage 4 review fixtures), and `USR-S11` (dual-role Student + Coordinator).
- **DEV-only UI component gallery:** `http://127.0.0.1:5173/__dev/components`.

### 8. Stop Local Infrastructure
```powershell
pnpm db:down
```

## Security Environment Variables (No Credentials Committed)

| Variable | Purpose & Safeguard |
|---|---|
| `NODE_ENV` / `APP_MODE` | `APP_MODE=demo` is hard-blocked whenever `NODE_ENV=production`. |
| `API_HOST` / `API_PORT` | Defaults to `127.0.0.1:3001`. Non-loopback/wildcard bindings are rejected at boot if `ENABLE_DEV_AUTH=true` (`PM-01`). |
| `WEB_ORIGIN` / `ALLOWED_ORIGINS` | Exact `Origin`/`Referer` allowlist for cookie-authenticated mutations and dev sign-in. Loopback-only when `ENABLE_DEV_AUTH=true`. |
| `ENABLE_DEV_AUTH` | Defaults to `false`. Must remain `false`/unset in staging and production; requires `NODE_ENV!=production`, `APP_MODE=demo`, and loopback host/origins. |
| `COOKIE_SECURE` | Defaults to `true` outside demo mode (`__Host-placemd_session` + `Secure`); `false` is forbidden in staging/production. |
| `SESSION_TTL_SECONDS` | Server-side session lifetime in seconds (`300–86400`, default `28800`). |
| `SESSION_CSRF_SECRET` | Mandatory `>= 32`-character HMAC secret in staging/production (ephemeral CSPRNG fallback only in local dev/demo). |
| `VITE_API_PROXY_TARGET` | Optional Vite dev proxy override; must point to a loopback host (`PM-01`). |
| `TEST_*_DATABASE_URL` | Required by fail-closed `PM-12` preflight (`placemd_test` on port `5433`, PG 18). |

## Standalone Prototype (Preserved Separately)
Open [prototype/index.html](prototype/index.html) directly in a browser to inspect the accepted Stage 2 interactive prototype and **Variation A — Civic Crest Hero** login design.
