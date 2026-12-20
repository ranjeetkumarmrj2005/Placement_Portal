# NIT Delhi Placement Portal

Independent placement portal workspace built around **[MASTER_DEVELOPMENT_PLAN.md](MASTER_DEVELOPMENT_PLAN.md)** (`Q01–Q19`, 40 portal tasks across 10 stages) and **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)**.

> **Synthetic Data Only:** Development and demo environments use fictional student records (`S01–S12`), fictional drives (`Aster Labs`), local mail capture (`Mailpit`), and isolated databases. **Never** place real student records, credentials, live SMTP logins, or SSO secrets in code, `.env` examples, logs, or version control.

## Workspace Layout

```text
apps/
  api/          # NestJS 11.2.x + Fastify 5 + nestjs-pino (redacted JSON logs, /api/health/*)
  worker/       # NestJS application context + least-privilege pg-boss config (migrate: false)
  web/          # React 19 + Vite 8 + Tailwind CSS v4 + self-hosted Civic Clarity fonts
packages/
  contracts/    # Shared Zod v4 schemas, fail-closed APP_MODE guard, log redaction paths
  db/           # Drizzle ORM + pg pool factory, clock_timestamp() probe, safe pg-boss config
scripts/
  db-init/      # Local-only PostgreSQL least-privilege role bootstrap SQL
prototype/      # Preserved Stage 2 disposable synthetic HTML/CSS/JS prototype
docs/           # Authoritative specs (WORKFLOWS, DEMO_CASES, PLACED_HANDOFF, DESIGN_CONCEPTS, USER_REVIEW, ARCHITECTURE)
```

## Windows PowerShell Quick Start

### Prerequisites
- **Node.js `24.18.0` LTS** (verified local baseline in `.nvmrc`; `>= 22.12.0 < 27`, targeting Node.js 26 Active LTS in CI/production)
- **pnpm `12.30.1`** (via `corepack enable pnpm` or `npx pnpm@12.30.1`)
- **Docker Desktop** (recommended for isolated `postgres:18-alpine` + `mailpit`), *or* a local PostgreSQL 17/18/19 instance with manually applied `scripts/db-init/01-roles.sql`
  - *Windows PATH note:* If `docker` is not yet recognized in an already-open terminal after installing Docker Desktop, restart the terminal or prepend `$env:Path = "$env:LOCALAPPDATA\Programs\DockerDesktop\resources\bin;$env:Path"`.

### 1. Copy Environment Example
```powershell
Copy-Item .env.example .env
```
Review `.env` if you customize local ports. **`APP_MODE=demo` is hard-blocked whenever `NODE_ENV=production`.**

### 2. Enable pnpm & Install Locked Dependencies
```powershell
corepack enable pnpm
pnpm install --frozen-lockfile
```
*(If Corepack is not enabled globally, prefix commands with `npx pnpm@12.30.1`.)*

### 3. Start Isolated Local Infrastructure (Docker Desktop)
```powershell
pnpm db:up
```
- **PostgreSQL 18:** `127.0.0.1:5433` → container `5432` (uses PG 18's `/var/lib/postgresql` volume path, avoids conflicting with an existing local PostgreSQL service on `5432`, and initializes `portal_migrator`, `portal_app`, `portal_worker`, `portal_readonly_audit` via `scripts/db-init/01-roles.sql`)
- **Mailpit SMTP Sink:** `127.0.0.1:1025` (Web UI: `http://127.0.0.1:8025`)

> **Without Docker:** Point `MIGRATOR_DATABASE_URL`, `APP_DATABASE_URL`, and `WORKER_DATABASE_URL` in `.env` at an isolated local test database (never a shared/production database) and run `scripts/db-init/01-roles.sql` as a local superuser. Domain tables and migrations are added in Task `3.3`.

### 4. Build, Check & Verify
```powershell
pnpm build
pnpm typecheck
pnpm lint
pnpm test
```

### 5. Run the App Shell Locally
Run all three processes together (or individually in separate PowerShell tabs):
```powershell
pnpm dev
```
Or separately:
```powershell
pnpm dev:api      # http://127.0.0.1:3001/api/health/live (200) & /api/health/ready (200 ready / 503 degraded)
pnpm dev:worker   # Least-privilege worker shell (`pnpm --filter @placemd/worker check`)
pnpm dev:web      # http://127.0.0.1:5173 (proxies /api -> 127.0.0.1:3001)
```
*(If port `5173` is already in use on your machine, start Vite on another port: `pnpm dev:web -- --port 5174` and open `http://127.0.0.1:5174`.)*

### 6. Stop Local Infrastructure
```powershell
pnpm db:down
```

## Standalone Prototype (Preserved Separately)
Open [prototype/index.html](prototype/index.html) directly in a browser to inspect the accepted Stage 2 interactive prototype and **Variation A — Civic Crest Hero** login design.
