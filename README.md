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

> **Important PowerShell rule:** Separate PowerShell tabs do **not** inherit process environment variables from earlier tabs. Run the `.env` loader snippet below in **every terminal tab** that runs migrations, seeds, `pnpm dev:api`, or `pnpm dev:worker`.

```powershell
# Run in every terminal tab before DB / API / Worker commands
Get-Content .env | ForEach-Object {
  if ($_ -match '^\s*([A-Za-z_][A-Za-z0-9_]*)=(.*)$') { Set-Item "Env:$($Matches[1])" $Matches[2].Trim() }
}

# Applies Drizzle migrations 0000–0013 (35 domain tables / 36 base tables + 3 views),
# pg-boss schema (13 tables, 3 queues), and least-privilege grants (idempotent)
pnpm --filter @placemd/db db:migrate

# 1. Canonical 2026-27 cohort (14 users, 12 student memberships with v1 resume_link_versions,
#    incl. dual-role USR-S11, 2 drives, 3 roles, 3 rounds; idempotent)
pnpm --filter @placemd/db db:seed

# 2. Optional Task 4.2 registration-demo personas (strictly additive; required for
#    USR-S13MT, USR-S14UN, USR-S15VF buttons on /__dev/signin and draft season 2027-28)
node packages/db/dist/seed-registration-demo.js

# 3. Optional Stage 4 local-review fixtures (strictly additive; creates S01–S04
#    correction states, resume history samples, and frozen app snapshot on placemd_dev)
node packages/db/dist/seed-local-review-demo.js
```

### 6. Provision & Prepare Isolated `placemd_test` (Two Distinct Starting States)

`docker compose up -d postgres` creates **`placemd_dev`** only — it does **not** create **`placemd_test`**. Provision a separate disposable `placemd_test` inside the isolated PostgreSQL 18 container (`127.0.0.1:5433`, **never** port `5432`) once per fresh host, matching `.github/workflows/ci.yml`:

```powershell
# One-time creation of isolated placemd_test + roles/schemas/privileges (no impact on placemd_dev)
docker exec placemd-postgres-dev psql -U postgres -d postgres -v ON_ERROR_STOP=1 -c "CREATE DATABASE placemd_test;"
docker exec -i placemd-postgres-dev psql -U postgres -d placemd_test -v ON_ERROR_STOP=1 -f /docker-entrypoint-initdb.d/01-roles.sql

# Point a dedicated PowerShell terminal strictly at placemd_test (PM-12 preflight requirements)
$env:TEST_MIGRATOR_DATABASE_URL = 'postgresql://portal_migrator:local_dev_migrator_only@127.0.0.1:5433/placemd_test'
$env:TEST_APP_DATABASE_URL      = 'postgresql://portal_app:local_dev_app_only@127.0.0.1:5433/placemd_test'
$env:TEST_WORKER_DATABASE_URL   = 'postgresql://portal_worker:local_dev_worker_only@127.0.0.1:5433/placemd_test'
$env:TEST_READONLY_DATABASE_URL = 'postgresql://portal_readonly_audit:local_dev_readonly_only@127.0.0.1:5433/placemd_test'
$env:MIGRATOR_DATABASE_URL      = $env:TEST_MIGRATOR_DATABASE_URL
$env:APP_DATABASE_URL           = $env:TEST_APP_DATABASE_URL
$env:WORKER_DATABASE_URL        = $env:TEST_WORKER_DATABASE_URL
$env:PGBOSS_SCHEMA              = 'pgboss'
```

> **`PM-12` preflight rules (all enforced fail-closed before any test writes):** All four `TEST_*_DATABASE_URL` vars must share the same loopback host (`127.0.0.1`, `localhost`, or `::1`), explicit port **`5433`** (port `5432` forbidden), database **`placemd_test`** (`placemd_dev`/`postgres`/templates forbidden), exact expected role usernames, zero query/fragment overrides, and verified PostgreSQL major **`18`**. *(In CI only, remote ephemeral `*_test` containers require both `CI=true` and `PLACEMD_ALLOW_CI_TEST_DB=1`.)*
>
> **Important — verify destination before every manual `db:migrate`, `db:seed`, or reset:** Confirm `$env:MIGRATOR_DATABASE_URL` ends with **`/placemd_test`** on port **`5433`** — **never** reset `placemd_dev`.

### 7. Verify Checks, Production Artifacts & Both Live Test Suites
```powershell
# Static & unit checks (no database required)
pnpm typecheck
pnpm lint
pnpm test
pnpm verify:artifacts
```

The two live PostgreSQL 18 suites require **different starting states** — do **not** run `db:seed` before `pnpm test:integration`!

- **Path A — Database integration suite (`pnpm test:integration`):** requires a **fresh, unseeded** `placemd_test` (the suite runs migrations itself and asserts the first `SYNTHETIC_DEMO_SEED_APPLIED` event):
  ```powershell
  # Only on disposable placemd_test (verify current_database() = 'placemd_test' first!):
  # DROP SCHEMA IF EXISTS pgboss, app CASCADE;
  pnpm test:integration
  ```

- **Path B — HTTP security & concurrency suites (`pnpm test:security`):** requires a **separate fresh, migrated, and seeded** `placemd_test`:
  ```powershell
  # Reset ONLY disposable placemd_test (verify current_database() = 'placemd_test' first!):
  # DROP SCHEMA IF EXISTS pgboss, app CASCADE;
  pnpm --filter @placemd/db db:migrate
  pnpm --filter @placemd/db db:seed
  pnpm test:security
  ```

*(Note on defensive client auth sync: `apps/web/src/lib/auth-sync.ts` is required by `apps/web/src/main.tsx` and MUST be included in future commits alongside tracked files. On sign-out, `SESSION_EXPIRED` is emitted on server `401` and also locally as a defensive edge if no CSRF token remained on the page; `ACCESS_REVOKED` is emitted on authoritative `403 ROLE_GRANT_REVOKED` during revalidation.)*

### 8. Run the App Locally (Per-Terminal Environment Loading)

Open **separate PowerShell tabs**, load `.env` in the API and Worker tabs (Step 5), then start each process:

```powershell
# Tab 1 — API (loopback only; load .env FIRST so APP_DATABASE_URL is set!)
$env:ENABLE_DEV_AUTH = 'true'
pnpm dev:api      # http://127.0.0.1:3001/api/health/live (200) & /api/health/ready (200 ready / 503 degraded)

# Tab 2 — Worker check (least-privilege pg-boss shell; load .env FIRST!)
pnpm dev:worker

# Tab 3 — Web UI (binds 127.0.0.1:5173, fixed in apps/web/vite.config.ts;
# proxies /api -> 127.0.0.1:3001, or process env VITE_API_PROXY_TARGET)
pnpm dev:web      # http://127.0.0.1:5173
```

#### Local URLs & Synthetic Sign-In Personas (`/__dev/signin`, Dev Only)

- **Production-shaped login screen:** `http://127.0.0.1:5173/` (no demo controls exposed).
- **DEV-only synthetic persona sign-in:** `http://127.0.0.1:5173/__dev/signin` (tree-shaken out of production `dist/`; requires `ENABLE_DEV_AUTH=true` in local `APP_MODE=demo` on loopback).
- **DEV-only UI component gallery:** `http://127.0.0.1:5173/__dev/components`.

| Synthetic Persona | Role / Route | Required Fixture Command |
|---|---|---|
| `USR-ADM01` | Administrator (`/admin/corrections`) | `db:seed` |
| `USR-S01` (`26DEMO001`) | Student — Resumes + frozen snapshot + pending-sync correction | `db:seed` + `seed-local-review-demo.js` |
| `USR-S02` (`26DEMO002`) | Student — Direct PDF + submitted correction | `db:seed` + `seed-local-review-demo.js` |
| `USR-S03` (`26DEMO003`) | Student — Google Docs link warning + reconciled correction | `db:seed` + `seed-local-review-demo.js` |
| `USR-S04` (`26DEMO004`) | Student — Drive folder warning + rejected correction | `db:seed` + `seed-local-review-demo.js` |
| `USR-S15VF` (`26DEMO015`) | Student — Verified B.Tech registration & empty resume state | `db:seed` + **`seed-registration-demo.js`** |
| `USR-S13MT` (`26MTDEMO13`) | Student — M.Tech registration (Pending Verification) | `db:seed` + **`seed-registration-demo.js`** |
| `USR-S14UN` | Student — Unlisted account (`NOT_IN_COHORT`) | `db:seed` + **`seed-registration-demo.js`** |
| `USR-S11` (`26DEMO011`) | Dual-role Student + Coordinator *(seeded; **no button on `/__dev/signin` yet**, sign in via `POST /api/auth/dev/login`)* | `db:seed` |

### 9. Stop Local Infrastructure
```powershell
pnpm db:down
```

## Effective Environment Variables (No Credentials Committed)

| Variable | Where Read | Purpose & Safeguard |
|---|---|---|
| `NODE_ENV` / `APP_MODE` | API, Worker, Seeds | `APP_MODE=demo` is hard-blocked whenever `NODE_ENV=production`. |
| `API_HOST` / `API_PORT` | API (`env.ts`) | Defaults to `127.0.0.1:3001`. Non-loopback/wildcard bindings are rejected at boot if `ENABLE_DEV_AUTH=true` (`PM-01`). |
| `WEB_ORIGIN` / `ALLOWED_ORIGINS` | API (`env.ts`) | Exact `Origin`/`Referer` allowlist for cookie-authenticated mutations and dev sign-in. Loopback-only when `ENABLE_DEV_AUTH=true`. |
| `ENABLE_DEV_AUTH` | API (`env.ts`) | Defaults to `false`. Must remain `false`/unset in staging and production; requires `NODE_ENV!=production`, `APP_MODE=demo`, and loopback host/origins. |
| `COOKIE_SECURE` | API (`env.ts`) | Defaults to `true` outside demo mode (`__Host-placemd_session` + `Secure`); `false` is forbidden in staging/production. |
| `SESSION_TTL_SECONDS` | API (`env.ts`) | Server-side session lifetime in seconds (`300–86400`, default `28800`). |
| `SESSION_CSRF_SECRET` | API (`env.ts`) | Mandatory `>= 32`-character HMAC secret in staging/production (ephemeral CSPRNG fallback only in local dev/demo). |
| `APP_DATABASE_URL` / `WORKER_DATABASE_URL` / `MIGRATOR_DATABASE_URL` | API / Worker / DB | Role-scoped PostgreSQL URLs (if omitted, API boots degraded with `503` on `/api/health/ready` and Worker idles). |
| `VITE_API_PROXY_TARGET` | Web (`vite.config.ts`, process env) | Optional dev `/api` proxy override; defaults to `http://127.0.0.1:3001` and must stay loopback (`PM-01`). *(Vite port `5173` is fixed in `vite.config.ts`; use `-- --port` to override.)* |
| `TEST_*_DATABASE_URL` | DB & API test suites | Required by fail-closed `PM-12` preflight (`placemd_test` on port `5433`, PG 18). |

## Standalone Prototype (Preserved Separately)
Open [prototype/index.html](prototype/index.html) directly in a browser to inspect the accepted Stage 2 interactive prototype and **Variation A — Civic Crest Hero** login design.
