# NIT Delhi Placement Portal — Architecture & Technology Decision Proposal (`Task 3.1`)

> **Classification:** **`CONFIRMED` — Approved Architecture (`Task 3.1` Accepted 19 Dec 2026, incl. 3 final technical adjustments).**  
> **Scope Boundary:** Unresolved institutional policies (`Q01–Q19`) remain open and must not be assumed final. All runtime/demo setups use synthetic data only.  
> **Evaluation Rule:** Zero weight is given to developer familiarity or learning curve. Weights follow `MASTER_DEVELOPMENT_PLAN.md` §4: **30%** correctness & recovery, **25%** authorization & audit, **20%** usability & UI/UX excellence, **15%** maintenance & handover, **10%** infrastructure compatibility & cost. Any option permitting unauthorized disclosure or incorrect outcome publication is **disqualified regardless of score**. **All weighted scores below are structured engineering judgments, not measured runtime benchmarks.**

---

## 1. Executive Recommendation

Build the portal as a **type-safe modular monolith** in a single `pnpm` monorepo with **one PostgreSQL 18 database** and **two runtime processes** from the same codebase (`api` for HTTP requests and `worker` for durable background jobs, email throttling, and reconciliation). Keep **PlaceD** strictly separate across a versioned contract boundary (`packages/contracts`).

### Recommended Stack Summary (`PROPOSED`, verified December 2026)

| Layer | Recommended Choice | Verified Baseline / Support Status | Key Rationale |
|---|---|---|---|
| **Runtime & Repo** | **Node.js 24 LTS (`24.18.0`, verified local baseline)** / **Node.js 26 Active LTS** (CI/prod target, `>=22.12.0 <27`) + TypeScript + `pnpm` workspaces | Node 24 Maintenance LTS verified locally (`.nvmrc`, `@types/node@24.19.5`); Node 26 *Lithium* supported target | Single language across API, worker, contracts, and web; clean Windows & Linux setup. |
| **Backend API** | **NestJS `11.2.x`** (`@nestjs/platform-fastify` + **Fastify 5**) *— upgrade path to `12.7.x + FastifyAdapter` evaluated in §3.1* | NestJS `11.2.14` maintained line (battle-tested); NestJS `12.7.3` (Aug 2026, ESM-only + `NodeAdapter` preview maturity) | Conservative, best-supported adapter combination; **`NodeAdapter` deliberately deferred** pending maturity. |
| **Database** | **PostgreSQL 18** (CI-tested for `17` & `19` compatibility) | PG 18 (Sep 2025, EOL Nov 2030); PG 19 (Nov 19, 2026, too new as `.0` default) | ACID transactions, `timestamptz` direct `clock_timestamp()` comparisons, `FOR UPDATE SKIP LOCKED`, partial unique indexes, `CHECK`, RLS, and `pg_basebackup` + WAL PITR. |
| **Data Access / ORM** | **Drizzle ORM** + **`drizzle-kit`** (`node-postgres`) | SQL-first TS schema; GA `check()`, `uniqueIndex().where()`, `withRLS()`, `for('update', { skipLocked })` | Still leads corrected **Prisma 7.4+** (`partialIndexes` preview via `where`) and **Kysely** (§3.2). |
| **Least-Privilege DB** | **4 separated PG roles** (`portal_migrator`, `portal_app`, `portal_worker`, `portal_readonly_audit`) | `NOBYPASSRLS`, `NOSUPERUSER`; no DDL at runtime; append-only `audit_events` | Isolates schema owner, API runtime, and worker blast radius (§4.5). |
| **Background Jobs** | **`pg-boss`** (MIT, PostgreSQL-backed) | First-class **`fromDrizzle(tx, sql)`** transactional adapter; runtime `migrate: false`, `pgboss.bam` write revoked | Atomic DML-only enqueueing inside domain transactions with zero DDL grants for runtime roles; zero Redis required (§4.3, §4.5). |
| **Frontend & UI** | **React 19 + Vite + Tailwind CSS v4 + TanStack Router / Query v5 / Table v8 + `shadcn/ui` (Radix UI)** + RHF/Zod | CSS-first `@theme`; self-hosted `Public Sans` / `Roboto Mono` (`@fontsource`); React Aria optional for IST pickers | Full source ownership for **Civic Clarity+** & **`AGENTS.md` §4 UI/UX Excellence**; no fake optimistic writes on consequential actions. |
| **Excel Security** | **`yauzl >= 3.4.0`** ZIP pre-flight + **`read-excel-file` (`9.3.x`, MIT)** + **`write-excel-file` (`4.1.x`, MIT)** + app-layer formula neutralization | Exact package verification (§4.2): avoids unpatched **`exceljs <= 4.4.0`** and stale npm **`xlsx@0.18.5`**; avoids unvetted forks | Smallest supported attack surface; text-typed roll numbers; allowlisted recruiter exports. |
| **Identity / SSO** | Demo-only stub (hard-blocked in prod) → **`openid-client` v6** + PG sessions (`Q09`) | Strict **`(idp_issuer, idp_subject)`** composite key + provider-specific checks (§4.4) | Never binds on `sub` alone or email regex; zero silent email-based account hijacking. |
| **API Contract** | **`packages/contracts` (Zod)** + OpenAPI (`@nestjs/swagger` + `openapi-typescript`) | Shared runtime validation + typed frontend/API/PlaceD contracts | Single schema for `EligibilityHandoffRun v1.0`, `WritebackEnvelope v1.0`, and role forms. |
| **Observability** | **`nestjs-pino`** JSON logs (redaction paths) + `/health/live`, `/health/ready` + OTel explicit trace hooks | Redacts tokens, resume URLs, personal emails, phones, addresses, answers before export | Guarantees PII/secrets never reach logs; alerts on stale heartbeats & reconciliation queues. |
| **Email Sink (Dev)** | **Mailpit** (Docker) + Nodemailer / HTTP API relay adapter (`Q09`) | Local SMTP capture + REST inspection API | Verifies audiences, headers, and zero accidental external mail during Stages `3.2–8.4`. |
| **Testing** | **Vitest** + isolated **PostgreSQL 18** integration tests + **Playwright** (+ `@axe-core/playwright`) | Includes lock-wait cutoff test (§4.1), RBAC negative tests (§4.5), Mailpit checks | Verifies real locks, rollbacks, reflow (`320/360/768/1440px`), and keyboard focus (no WCAG claim). |

---

## 2. System Topology & Separation of Concerns

```mermaid
flowchart LR
    Browser["Browser (React 19 + Civic Clarity+)"] -->|"HTTPS / Cookie Session"| Proxy["TLS Reverse Proxy (Caddy / Nginx)"]
    Proxy --> API["Portal API Process (NestJS 11.2.x + Fastify 5)"]
    API -->|"portal_app role (Drizzle + Locks)"| PG[("PostgreSQL 18 (Domain + Audit + pg-boss)")]
    Worker["Worker Process (pg-boss + Reconciler)"] -->|"portal_worker role (Atomic Claim)"| PG
    Worker -->|"Throttled SMTP / API"| Mail["Mailpit (Dev) / Approved Relay (Pilot Q09)"]
    Mig["Deploy-Time Migration Job"] -.->|"portal_migrator role (DDL only)"| PG
    Coord["T&P Coordinator"] -.->|"v1 Manual Reviewed .xlsx"| API
    PlaceD["PlaceD (Separate Workspace & Engine)"] -.->|"v1 Excel / v2 Signed API (EligibilityHandoffRun)"| API
    API -.->|"WritebackEnvelope + ack_id"| Reg["Authoritative Academic & Offer Register"]
```

### Proposed Monorepo Layout (Preview Only — Created in Task `3.2`)

```text
apps/
  web/        # React 19 + Vite + Tailwind CSS v4 + TanStack Router/Query/Table + Radix primitives
  api/        # NestJS 11.2.x (Fastify 5) modular monolith: Identity, Drives, Eligibility, Applications, Rounds, Communications, Offers, Audit
  worker/     # Background worker process (pg-boss consumers, atomic claimers, SMTP throttle, reconciliation sweepers)
packages/
  contracts/  # Versioned Zod schemas + OpenAPI types (EligibilityHandoffRun v1.0, WritebackEnvelope v1.0, API DTOs)
  db/         # Drizzle ORM schemas, SQL migrations, CHECK constraints, RLS policies, DB role grants, synthetic seed
```

### Module Ownership Inside the Modular Monolith

| Module | Owns | Enforced Boundary |
|---|---|---|
| `identity` | Sessions, `User`, `ExternalIdentity (idp_issuer, idp_subject)`, `SeasonMembership`, demo-only stub | Typed roll numbers never authorize access; `APP_MODE=demo` refuses to boot when `NODE_ENV=production`. |
| `drives` | `Drive`, `DriveRole`, role question versions, rounds, UTC cutoffs, cancellations | `Drive` and `DriveRole` remain distinct (`Q05`); cancellation marks unsent notices obsolete without un-sending `IN_FLIGHT` emails. |
| `eligibility` | `EligibilityHandoffRun`, staging rows, `RosterRevision`, private appeals | **Zero placement rules engine.** Only consumes `MANUAL_EXCEL` or future `PLACED` verdicts (`docs/PLACED_HANDOFF.md` §14). |
| `applications` | Versioned `Application` (`Q16`), frozen `resume_url`, answers, exports | Evaluates `clock_timestamp() < cutoff_utc` **after** lock acquisition (§4.1); profile edits never rewrite prior snapshots. |
| `rounds` | Staged partial results, published `RoundResult`, `ParticipationDecision`, final lock (`Q01`) | `QUALIFIED`, `UNSUCCESSFUL`, `PENDING`, `AWAITING_REPLY`, `CONFIRMED`, `WITHDRAWN` stay distinct states. |
| `communications` | `LogicalNotification` (`idempotency_key` + `payload_sha256`), `DeliveryAttempt`, templates | General batch notices contain zero PII or personal eligibility statuses; `IN_APP` survives `EMAIL` failures. |
| `offers` | Selection vs `VerifiedOffer`, compensation units (`monthly_stipend_inr` vs `annual_ctc_inr`), `WritebackRecord` | Tracks `writeback_idempotency_key` and missing `ack_id` reconciliation queue (`docs/PLACED_HANDOFF.md` §16). |
| `audit` | Append-only `AuditEvent` log (no `UPDATE`/`DELETE` grants for runtime roles) | Restricted to authorized Administrators (scoped self-history where permitted); redacted payloads only. |

---

## 3. Weighted Evaluation Matrices *(Engineering Judgments — Not Measured Benchmarks)*

Weights per `MASTER_DEVELOPMENT_PLAN.md` §4: **30%** Correctness & Recovery, **25%** Auth & Audit, **20%** Usability / DX, **15%** Maintenance & Handover, **10%** Infra & Cost. Scores (`1–5`) are **qualitative engineering judgments** intended to make tradeoffs transparent rather than empirical benchmarks.

### 3.1 Backend Framework & NestJS `12.x` vs. `11.x` Evaluation

| Candidate | Correctness (`30%`) | Auth & Audit (`25%`) | Usability / DX (`20%`) | Maintenance & Handover (`15%`) | Infra & Cost (`10%`) | Weighted Judgment (`/ 5.000`) | Verdict |
|---|---:|---:|---:|---:|---:|---:|---|
| **NestJS `11.2.x` + `FastifyAdapter` (Fastify 5)** | 4.6 | **4.8** | 4.5 | **4.7** | 4.5 | **4.635** | **Recommended baseline** (maturity tie-break) |
| **NestJS `12.7.x` + `FastifyAdapter` (Fastify 5)** | 4.6 | **4.8** | **4.7** | 4.5 | 4.4 | **4.635** | Clean upgrade candidate (verify ecosystem in `3.2`) |
| **NestJS `12.7.x` + `NodeAdapter` (`@nestjs/platform-node`)** | 4.2 | 4.3 | 4.5 | 4.1 | **4.6** | 4.310 | **Deferred** — too new for multipart/security hardening |
| Standalone Fastify 5 (TS) | 4.6 | 4.2 | 4.5 | 4.1 | **4.6** | 4.405 | Strong minimal runner-up |
| Django 5.2 LTS + Django Ninja (Py) | **4.7** | 4.5 | 4.0 | 4.0 | 4.3 | 4.365 | Best Python alternative (`Q09` trigger) |

#### Detailed Comparison: NestJS `12.x` (`12.7.3`) vs. NestJS `11.x` (`11.2.14`)
- **What NestJS `12.x` brings (released Aug 27–28, 2026; latest Dec 2026 patch `12.7.3`):**
  - Native **ESM-only** package distribution (aligns well with `pg-boss` and `openid-client` v6; requires Node `>= 20.19` / `22.12+`).
  - Built-in **Standard Schema** validation support (accepts Zod schemas directly without custom wrappers).
  - Companion releases exist for major core/official plugins (`@nestjs/platform-fastify@12`, `@nestjs/swagger@12`, and community `nestjs-pino@5` for NestJS 12 + Node `>= 22.12`).
  - New **`NodeAdapter` (`@nestjs/platform-node`)** built directly on `node:http` (recommended since `v12.3`, slated to become default in NestJS 13); beats Express and edges out Fastify in simple synthetic HTTP micro-benchmarks.
- **Why `NodeAdapter` is rejected for v1:** At ~4 months old, `NodeAdapter` mimics Express helpers rather than Fastify's mature plugin lifecycle. Our portal depends on battle-tested **`@fastify/multipart`** upload caps, **`@fastify/helmet`**, **`@fastify/cookie`**, schema validation hooks, and mature security advisories — synthetic micro-benchmark req/sec margins are irrelevant for a cohort placement portal where database locks and SMTP reliability dominate.
- **Why `NestJS 11.2.x + FastifyAdapter` is selected over `12.7.x` right now:**
  - `11.2.14` is the actively maintained previous major line with nearly two years of ecosystem maturity across Fastify 5 plugins, security tooling, test harnesses, and community packages (e.g., `nestjs-pino`, `@nestjs/terminus`, `@nestjs/config`, Zod DTO integrations) — zero early-major ESM friction during scaffolding.
  - Because `12.7.x + FastifyAdapter` shares identical NestJS module/guard/controller semantics, **Task `3.2` will verify whether every required plugin resolves cleanly with `11.2.x` vs `12.7.x`**, locking `11.2.x` by default unless `12.7.x` demonstrates zero peer/ESM blockers and clean maintenance advantages across all pinned packages. *(We do **not** pick `12.x` blindly solely because it is newest.)*
- **Note vs. Standalone Fastify 5 & Django 5.2 LTS:** NestJS's enforced module encapsulation and global deny-by-default `Guard` / `Interceptor` pipeline protect rotating academic-year maintainers from forgetting route-level auth. **Django 5.2 LTS** (security support through **April 2028**, plus Django 6.0's `django.tasks` interface + **Procrastinate**) remains the top alternative **if** Institute IT mandates Python-only hosting (`Q09`).

### 3.2 Data Access / ORM Layer *(Corrected for Prisma 7.4+ Partial Indexes)*

| Candidate | Correctness (`30%`) | Auth & Audit (`25%`) | Usability / DX (`20%`) | Maintenance & Handover (`15%`) | Infra & Cost (`10%`) | Weighted Judgment (`/ 5.000`) | Verdict |
|---|---:|---:|---:|---:|---:|---:|---|
| **Drizzle ORM + `drizzle-kit`** | **4.9** | **4.7** | 4.4 | 4.5 | **4.7** | **4.670** | **Recommended** |
| Kysely (`PostgresDialect`) | **4.9** | 4.5 | 4.0 | 4.1 | **4.7** | 4.480 | Clean minimal SQL option |
| Prisma 7.4+ (`@prisma/adapter-pg`) | 4.4 | 4.2 | **4.6** | **4.6** | 4.3 | 4.410 | Improved solid runner-up |

#### Correction & Evidence vs. Prior Revision
- **Prisma 7.4+ Correction:** Starting in **Prisma ORM v7.4**, **partial indexes and partial unique constraints ARE supported natively in `schema.prisma`** via `previewFeatures = ["partialIndexes"]` and the **`where` argument** on `@unique`, `@@unique`, and `@@index` (both object syntax such as `where: { published: true }` and `raw("deleted_at IS NULL")`, with `db pull` introspection). Prisma 7's prior score (`4.1` Correctness / `4.1` Auth = `4.295`) has been **raised accordingly** to `4.4` / `4.2` (**`4.410`**).
- **Why Drizzle ORM (`4.670`) still leads on the corrected evidence:**
  1. **GA (not preview) schema constraints:** `uniqueIndex().where(...)`, multi-column **`check()` constraints** (e.g., `cutoff_utc > open_utc`, compensation unit checks), and **`pgTable.withRLS()` + `pgPolicy()`** are first-class GA TypeScript APIs in Drizzle — whereas Prisma 7's `partialIndexes` remains a `previewFeature`, and **`CHECK` constraints + native PG RLS policies** still fall outside PSL (requiring manual SQL migrations or `$extends` client middleware with careful interactive-transaction connection affinity).
  2. **Native row locking:** Drizzle exposes `.for('update', { skipLocked: true })` and `.for('share')` directly in its query builder, while Prisma Client still requires **`$queryRaw`** inside `$transaction`.
  3. **Direct error & migration transparency:** Native Postgres error codes (`err.cause.code === '23505'`), branch conflict detection (`drizzle-kit check`), and **`pg-boss` `fromDrizzle(tx, sql)`** atomic enqueueing without fragmented ORM + raw SQL mixing.

### 3.3 Background Jobs Comparison

| Candidate | Atomic Enqueue Inside App DB Tx | Extra Infra | Retries, Cron & DLQ | Verdict |
|---|---|---|---|---|
| **`pg-boss` (MIT)** | **Yes** (`fromDrizzle(tx, sql)`) | **None** (uses existing PG 18) | Exponential backoff, cron, DLQ, singleton keys, `LISTEN/NOTIFY` | **Recommended** |
| `Graphile Worker` | **Yes** (shared PG client) | None (existing PG) | Job keys, retries, cron, `LISTEN/NOTIFY`; narrower feature set | Minimalist alternative |
| `BullMQ` (Redis) | **No** (separate store → split-brain risk) | Redis + backups | Rich DAG flows, rate limiters, high throughput | Unnecessary operational complexity |
| `BullMQ` (PG v6+ backend) | **No** (separate queue connection outside app tx) | None (existing PG) | Same BullMQ API on PG storage | Loses atomic DB-tx enqueueing |
| `Procrastinate` / `Celery` | Procrastinate: **Yes**; Celery: **No** | Procrastinate: None; Celery: Broker | Python ecosystem (fits Django 6.0 / `django.tasks`) | Only if backend flips to Django |

---

## 4. Critical Engineering Designs

### 4.1 Authoritative Application Cutoff Check (Post-Lock `clock_timestamp()` — NO `now()`!)

PostgreSQL's `now()`, `CURRENT_TIMESTAMP`, and `transaction_timestamp()` return the **transaction-start time**, which stays **frozen** even if a transaction blocks on a lock past the deadline! That creates a subtle late-submission bug.

**Required Transaction Sequence (`applications` submit & amend):**
1. `BEGIN` transaction (`READ COMMITTED`).
2. **Acquire row lock FIRST** so concurrent coordinator cutoff edits, cancellations, or closures serialize with student submission:
   ```sql
   SELECT id, status, cutoff_utc, roster_revision
   FROM drive_roles
   WHERE id = $1
   FOR SHARE;
   ```
   *(Coordinator edits/closes/cancellations acquire `FOR UPDATE` on the same `drive_roles` row.)*
3. **Evaluate wall-clock time *after* the lock is granted** using a **separate statement** calling PostgreSQL **`clock_timestamp()`** directly as `timestamptz` (NO `AT TIME ZONE 'UTC'` conversion — converting `clock_timestamp()` strips timezone info into naive `timestamp` and risks session-timezone errors!):
   ```sql
   SELECT clock_timestamp() AS effective_server_at;
   ```
   *(All deadline columns such as `cutoff_at`, `submitted_at`, `open_at`, and `lease_expires_at` MUST be PostgreSQL **`timestamptz`**, comparing two absolute epoch instants directly with zero timezone conversion errors. In automated test mode only, an injected `ClockService` returns the controllable test instant **after** the lock wait resolves.)*
4. **Enforce strict inequality:** Require `status = 'OPEN'`, not cancelled, student eligible on approved roster, **AND `effective_server_at < cutoff_at`** (both `timestamptz`). If `effective_server_at >= cutoff_at`, rollback and return **`409 APPLICATION_CLOSED`**.
5. Persist the receipt with `submitted_at = effective_server_at` and unique `(drive_role_id, student_season_id)` / versioned row (`Q16`) + `Idempotency-Key` guard.

**Mandatory Concurrency Integration Test (`6.2` / `8.1`):**
- **Tx A** (coordinator/lock holder) starts before cutoff (e.g., `17:59:59.000 IST`), acquires `SELECT ... FOR UPDATE` on `drive_roles`, and sleeps until **`18:00:01.000 IST`**.
- **Tx B** (student submit) starts `BEGIN` at **`17:59:59.500 IST`** (so `now() < cutoff`!), then blocks on `SELECT ... FOR SHARE`.
- **Tx A** commits/releases at `18:00:01.000 IST`.
- **Tx B** acquires the lock, reads `clock_timestamp()` (`>= 18:00:01.000 IST`), **MUST fail with `409 APPLICATION_CLOSED`**, and leaves **`0` new rows** in `applications`.

### 4.2 Verified Spreadsheet Security Advisories & Hardened Pipeline

Exact package-level security audit verified against December 2026 disclosures:

| Package & Exact Version Status | Verified Advisory Findings | Production Decision |
|---|---|---|
| **`exceljs` (`<= 4.4.0`)** | Official upstream npm remains at **`4.4.0`** with **no official patched upstream release**. Affected by **`CVE-2026-78209`** (CSV/formula injection), **`CVE-2026-78207`** (prototype pollution via `Note.model` / `deepMerge`), **`CVE-2026-128338`** (OOM via unbounded `col` `max`), and **`CVE-2026-128343`** (CPU DoS via unbounded row `r` attribute). | **Rejected** for production parsing/export. Do **not** adopt unvetted third-party community forks without formal security review. |
| **`xlsx` (`SheetJS` public npm `0.18.5`)** | Public npm stuck at `0.18.5`, affected by **`CVE-2023-30533`** (prototype pollution; patched in `0.19.3`) and **`CVE-2024-22363`** (ReDoS; patched in `0.20.2`). Patched releases (`0.20.3`/`0.20.4+`) live off-npm at `cdn.sheetjs.com`. | **Rejected** from standard npm dependency tree (external CDN tarball URLs complicate reproducible audit gates). |
| **`yauzl` (`3.2.0` vs `>= 3.2.1` / `3.4.0`)** | **`CVE-2026-31988`** (NTFS extra-field off-by-one DoS, CVSS `5.3`) affected `3.2.0`, **patched in `3.2.1`**. Latest **`3.4.0`** reports `0` direct advisories. | **Approved (pinned `>= 3.4.0`)** strictly for streaming ZIP archive pre-flight checks. |
| **`read-excel-file` (`9.3.29`, MIT)** & **`write-excel-file` (`4.1.19`, MIT)** | Actively maintained (Dec 2026 releases), **`0` direct open CVEs** reported on Snyk/npm audit as of Dec 2026; minimalist `.xlsx`-only surface (no legacy `.xls` or macro parsing). | **Recommended** (re-audit full transitive dependency tree via `pnpm audit` in `3.2` and before `9.2`). |

**Mandatory Defense-in-Depth Layers (Regardless of Library):**
1. **Inbound (`.xlsx` only):** `@fastify/multipart` size cap (`<= 5 MB`) → magic-byte ZIP header check → **`yauzl >= 3.4.0`** pre-flight rejecting encrypted entries, macros (`vbaProject.bin`), external relationships, path traversal (`..`), entry count `> 200`, decompression ratio `> 50:1`, and uncompressed total `> 50 MB` → isolated **worker thread** with timeout + memory limit running **`read-excel-file`**, explicitly coercing `roll_number` as text (`string`). Writes only to staging tables; `0` emails emitted.
2. **Outbound (`.xlsx`):** Strict **approved field allowlist** (zero `Blocking`, `Non Blocking`, `Min Elligible CTC`, unrelated offers, or unauthorized personal fields) → **`write-excel-file`** with explicit `type: String` and `@` text format on roll numbers → **application-layer formula-injection neutralization** on *every* string cell (neutralizing leading `=`, `+`, `-`, `@`, `\t`, `\r`, `\n`). Reopened workbook verified in Task `6.4`. *(If a Python backend were adopted, use `openpyxl` + mandatory `DEFUSEDXML` startup assertion + identical ZIP pre-flight & escaping.)*

### 4.3 Reliable Notification Delivery, Atomic Claims, Idempotency Payload Checks & Reconciliation

> **Honest Delivery Guarantee:** **SMTP and external email APIs do NOT provide exactly-once delivery.** We guarantee **exactly-once in-app state**, **atomic single-worker claiming**, **payload-validated idempotency**, and **safe human reconciliation on uncertainty** — never blind retries that duplicate rejection/offer emails.

1. **Idempotency-Key + Payload Hash Validation (Transaction-Safe — NO Bare `23505` Catch!):**
   - Every `LogicalNotification` stores `idempotency_key = sha256(business_event_id, event_type, event_revision, recipient_user_id, channel)` (`UNIQUE`) **AND** `payload_sha256` (canonical hash of rendered recipient address, subject, template version, and body).
   - Because a raw PostgreSQL unique-constraint violation (`23505`) **aborts the entire current transaction** (`25P02`), idempotent inserts MUST use **`INSERT ... ON CONFLICT (idempotency_key) DO NOTHING RETURNING *`** (preferred) — or wrap the insert inside an explicit **`SAVEPOINT` / `ROLLBACK TO SAVEPOINT`** block:
     ```sql
     INSERT INTO logical_notifications (idempotency_key, payload_sha256, ...)
     VALUES ($key, $hash, ...)
     ON CONFLICT (idempotency_key) DO NOTHING
     RETURNING id, payload_sha256;
     ```
   - If `0` rows are returned, `SELECT id, payload_sha256 FROM logical_notifications WHERE idempotency_key = $key`:
     - `existing.payload_sha256 === incoming.payload_sha256` → safe idempotent no-op (return existing `id`, transaction stays healthy!).
     - `existing.payload_sha256 !== incoming.payload_sha256` → rollback (or abort caller unit) and return **`409 IDEMPOTENCY_PAYLOAD_CONFLICT`** + alert & audit log (**never** silently swallow a reused key carrying altered content!).
2. **Atomic Claim (`worker` — Short DB Transaction, NO Network Calls Inside Tx):**
   ```sql
   UPDATE logical_notifications
   SET status = 'IN_FLIGHT',
       claimed_by_worker_id = $worker_id,
       lease_expires_at = clock_timestamp() + interval '2 minutes',
       attempt_count = attempt_count + 1
   WHERE id = $notification_id
     AND status = 'PENDING_DISPATCH'
     AND attempt_count < max_retries
   RETURNING *;
   ```
   In the same short transaction, insert a `delivery_attempts` row (`status = 'IN_FLIGHT'`, `started_at_utc = clock_timestamp()`, `attempt_no = attempt_count`, unique outbound `message_id`). **If `0` rows are returned, stop without sending.** Commit before calling SMTP/API!
3. **Cancellation Races:**
   - **Cancellation commits *before* atomic claim:** `UPDATE ... SET status = 'CANCELLED_OBSOLETE' WHERE status = 'PENDING_DISPATCH'`; worker subsequently claims `0` rows (**`0` emails sent**).
   - **Cancellation arrives *after* row is already `IN_FLIGHT` or `ACCEPTED_BY_PROVIDER`:** **Never** pretend the email was unsent or flip it to `CANCELLED_OBSOLETE`. Record `superseded_at_utc` and atomically emit a **new superseding `LogicalNotification`** (`event_revision + 1` or `event_type = CANCELLATION_OR_CORRECTION`) with its own `idempotency_key`.
4. **Throttling, Crash & Reconciliation:**
   - Worker acquires a configurable SMTP/API rate-limit token before calling the provider with the persistent `Message-ID` / `X-Portal-Attempt-Id`.
   - `2xx` + `provider_message_id` → `ACCEPTED_BY_PROVIDER` (never auto-resent; `DELIVERY_CONFIRMED` requires signed webhook/DSN).
   - Definite pre-accept transient failure (`4xx` / connect refused) → `TRANSIENT_FAILED`, returning `logical_notifications` to `PENDING_DISPATCH` with exponential backoff until `max_retries` (`DELIVERY_FAILED` queue).
   - **Worker crash / socket timeout after send before DB commit** (expired `lease_expires_at` while `IN_FLIGHT`) → sweeper marks **`UNCERTAIN_NEEDS_RECONCILE`** (**never auto-retried!**). Reconciler/operator checks relay logs by `Message-ID`: confirmed accepted → `ACCEPTED_BY_PROVIDER`; confirmed *never accepted* → requeue to `PENDING_DISPATCH`; unresolvable → manual disposition. **`IN_APP` inbox records always remain intact.**

### 4.4 Institutional Identity Binding `(issuer, subject)` & Controlled Linking (`Q09` Pending)

Never bind accounts on `sub` alone or trust email pattern matching (`*@nitdelhi.ac.in`).

- **Composite Identity Key:** Store external links in `external_identities` with **`UNIQUE (idp_issuer, idp_subject)`** (exact allowlisted `iss` URL + immutable subject claim) referencing internal `user_id`.
- **Provider-Specific Verified Identity Requirements (All Keeping `Q09` Open):**

| Provider Option (`Q09`) | Exact Verification Checks Before Trusting Claims | Immutable Binding Key |
|---|---|---|
| **Google Workspace** | Verify `iss` (`https://accounts.google.com` or `accounts.google.com`), `aud`, `PKCE`, `nonce`, **`email_verified === true`**, and **`hd === "nitdelhi.ac.in"`** (reject personal Gmail or missing `hd`). | `(iss, sub)` — never `email` (emails can be renamed/reassigned). |
| **Microsoft Entra ID** | Pin exact NIT Delhi tenant `iss` (`https://login.microsoftonline.com/<tenant-id>/v2.0`) and **`tid`** (never accept `/common` or `/organizations`), `aud`, `PKCE`, `nonce`. Do **not** trust unvalidated `email` claims or undocumented `xms_*` extensions alone. | `(iss, sub)` for this app (`sub` is **pairwise/app-scoped** in Entra ID). Optionally store **`(tid, oid)`** if cross-app directory correlation with PlaceD is later authorized. |
| **Other Institute OIDC / Bridge** | Require documented immutable subject claim, exact issuer allowlist, and verified institutional email ownership before enabling linking. | `(iss, sub)` |

- **Controlled Account-Linking Procedure (Zero Silent Auto-Link):**
  1. Preload verified cohort (`Q12` demo default) into `season_memberships` (`status = INVITED_UNBOUND`, `roll_number` as text, verified institutional email).
  2. On login, look up `(idp_issuer, idp_subject)` first. If found → load mapped `user_id`.
  3. If **not** found: allow automatic first-time binding **only** when a preloaded `INVITED_UNBOUND` row matches the provider-verified institutional email **and** has zero existing external identity (`atomic INSERT` + conditional `UPDATE ... WHERE bound_at_utc IS NULL`).
  4. **If the email matches an *already-bound* user with a *different* `(iss, sub)`:** **BLOCK** login (`409 IDENTITY_CONFLICT`) — never overwrite! Requires Administrator-reviewed **account-rebind** workflow (verifying identity out-of-band, logging `IDENTITY_REBOUND` audit event, revoking all prior sessions, and alerting the student).
  5. Unmatched emails receive `403 NOT_IN_VERIFIED_COHORT` with a T&P support route (zero self-signup).

### 4.5 Least-Privilege PostgreSQL Roles & Authorization Testing

Never run `api` or `worker` as `postgres` superuser or table owner:

| Database Role | Used By | Privileges Granted | Explicit Denials |
|---|---|---|---|
| **`portal_migrator`** | CI / deploy-time migration job **only** | Schema owner (`CREATE`/`ALTER`/`DROP`, `drizzle-kit migrate`, **`pg-boss` schema migrations**, grants setup) | Never configured in `api` or `worker` runtime env vars. |
| **`portal_app`** | `apps/api` runtime | `NOBYPASSRLS`, `NOSUPERUSER`; `SELECT`/`INSERT`/`UPDATE` on domain tables; `INSERT`/`SELECT` on `audit_events`; **`pg-boss` `migrate: false`, `supervise: false`**, DML-only `fromDrizzle(tx, sql)` `INSERT` enqueue rights | **No DDL**; **NO `INSERT`/`UPDATE` on `pgboss.bam`**; **no `UPDATE`/`DELETE` on `audit_events`**; **no `DELETE`** on `applications`, `round_results`, `roster_revisions`, `verified_offers`. |
| **`portal_worker`** | `apps/worker` runtime | `NOBYPASSRLS`, `NOSUPERUSER`; **`pg-boss` `migrate: false`**, operational DML on `pgboss` job/queue tables (`DELETE` denied unless partitioned queue cleanup explicitly delegated); `SELECT`/`UPDATE` on `logical_notifications`; `INSERT`/`UPDATE` on `delivery_attempts`; minimal `SELECT` on recipient delivery fields; `INSERT` on `audit_events` | **No DDL**; **NO `INSERT`/`UPDATE` on `pgboss.bam`**; **no write access** to `applications`, `verified_offers`, `roster_revisions`, `drive_roles`, `users`, or `season_memberships`. |
| **`portal_readonly_audit`** | Optional break-glass / IT audit reporting | `SELECT`-only on authorized audit & reconciliation views | Zero write or DDL privileges. |

> **Mandatory Authorization Rule:** Drizzle helpers and optional PostgreSQL **Row-Level Security (`withRLS`)** are **defense-in-depth only — NEVER a substitute for automated server-side authorization tests**. Every endpoint requires negative integration tests (`4.1`, `8.3`) proving cross-student denial, unassigned-drive denial, dual-role self-approval denial (`C01`/`S11`), forged role/roll denial, and worker least-privilege enforcement (`portal_worker` cannot mutate `applications` or `verified_offers`).

### 4.6 Frontend, Observability & Redaction
- **Frontend (`Civic Clarity+` & `AGENTS.md` §4):** React 19, Vite, Tailwind CSS v4 (`@theme` tokens, self-hosted `Public Sans` & `Roboto Mono`), TanStack Router (type-safe search params; React Router v7 viable runner-up), TanStack Query v5 (**no optimistic writes** on consequential mutations), TanStack Table v8 (desktop keyboard grid + CSS responsive cards at `<= 768px`), React Hook Form + Zod, and `shadcn/ui` source-owned **Radix UI** primitives *(React Aria optional for complex IST date/time pickers)*. Permanent `UI/UX Excellence` policy applies: Civic Clarity is the evolving foundation, minor refinements direct, major changes require visual review, and **zero WCAG compliance claims** before formal `3.4`/`8.2` verification and real participant sessions (`docs/USER_REVIEW.md` §5).
- **Redacted Observability:** `nestjs-pino` structured JSON logs redacting `req.headers.authorization`, `req.headers.cookie`, `*.password`, `*.token`, `*.resume_url`, `*.frozen_url`, `*.personal_email`, `*.phone`, `*.address`, `*.answers` (`"[REDACTED]"`). Explicit `AsyncLocalStorage` trace-ID mixin (since `@opentelemetry/instrumentation-pino` hooks standalone `pino` directly and can miss encapsulated `nestjs-pino` contexts). `/health/live` & `/health/ready` (DB ping + worker heartbeat freshness).

---

## 5. Concrete Failure Cases & Verification Matrix

| # | Placement-Portal Failure Case | Structural Mitigation | Verified In |
|---|---|---|---|
| **1** | Double-click / retry on `Apply` | Unique constraint `(drive_role_id, student_season_id)` + `Idempotency-Key` + `payload_sha256` returns existing receipt or `409` on payload mismatch. | `6.2`, PG integration test |
| **2** | Request begins `17:59:59.5 IST`, blocks on lock until `18:00:01 IST` | Acquire `FOR SHARE` on `drive_roles` **first**, then check `clock_timestamp() < cutoff_utc` (never `now()`!) → `409 APPLICATION_CLOSED`, `0` rows inserted. | `6.2`, `6.4`, mandatory lock-wait test |
| **3** | Two coordinators race publishing `RosterRevision v1` vs `v2` | `expected_roster_revision` checked under `FOR UPDATE` on `drive_roles`; stale preview fails `409 STALE_PREVIEW` with `0` notices sent. | `5.2`, `5.4`, `8.3` |
| **4** | Worker crashes after SMTP `250 OK` before committing `provider_message_id` | Lease expiry moves `IN_FLIGHT` row to `UNCERTAIN_NEEDS_RECONCILE` (**never auto-retried**); reconciler matches `Message-ID` against relay logs; `IN_APP` stays visible. | `5.4`, `7.3`, `8.3` |
| **5** | Malformed / zip-bomb / macro `.xlsx` or duplicate/leading-zero roll numbers | Multipart cap + `yauzl >= 3.4.0` pre-flight + isolated `read-excel-file` worker thread + text `roll_number`; staging only, `0` emails emitted. | `5.2`, `7.1`, `8.3` |
| **6** | Dual-role Coordinator (`C01`/`S11`) calls API to self-approve own record | Global NestJS RBAC/COI Guard + service invariant (`actor !== target`) + assigned-drive & `Q13` check + negative auth integration tests + optional RLS. | `4.1`, `5.3`, `8.3` |
| **7** | Drive cancelled / deadline changed while reminders are queued or `IN_FLIGHT` | Unsent `PENDING_DISPATCH` → `CANCELLED_OBSOLETE`; already `IN_FLIGHT` / `ACCEPTED_BY_PROVIDER` kept immutable + new superseding `LogicalNotification` emitted. | `5.1`, `7.3`, `8.3` |
| **8** | Mid-drive corruption or accidental data loss | Restore **physical base backup (`pg_basebackup`) + continuous WAL replay** to target timestamp (PITR) into isolated cluster; cross-check `RosterRevision` hashes & relay logs before enabling sends. | `8.3`, `9.3` |

---

## 6. Hosting Assumptions & Corrected Backup / Recovery Strategy

- **Hosting Assumptions (pending `Q09`):** Single hardened Linux VM (institute server or VPS) running Docker Compose (`caddy`/`nginx` TLS, `api`, `worker`, `postgres:18`, `mailpit` in dev/staging **only**), or managed PaaS + managed PostgreSQL 18. No Kubernetes/Redis initially. If `Q14` mandates immutable PDF resumes, add private S3-compatible/MinIO storage behind `ResumeStorageAdapter` with AV scanning (`ClamAV`) and short-lived authorized downloads.
- **Corrected Two-Track Backup Strategy (per Official PostgreSQL 18 Docs):**
  1. **Logical Backups (`pg_dump -Fc`):** Nightly encrypted off-host database-level dump for portability, selective table inspection, cross-major-version upgrades, and season archival (`Q19`). **Official PG constraint:** *`pg_dump` does NOT produce file-system-level backups and CANNOT be combined with WAL archiving for Point-In-Time Recovery (PITR).*
  2. **Physical Base Backups + Continuous WAL Archiving (PITR — Required for Pilot/Production):** Scheduled **`pg_basebackup`** (or managed `pgBackRest` / cloud-managed PITR) **combined with** `archive_mode = on` continuous WAL segment archiving to encrypted off-host storage. Enables recovery to an exact timestamp/LSN (`recovery_target_time`), operating at the **entire cluster level** and requiring matching major version on restore.
  - **Restore Verification Rule:** Neither backup track is considered working until a timed restore-and-WAL-replay drill completes cleanly on an isolated instance (`9.3`).
- **Windows Dev (`3.2`):** PowerShell-friendly `pnpm` scripts + Docker Compose (`postgres:18` mapped to host `127.0.0.1:5433` to avoid colliding with native PostgreSQL on `5432`, `mailpit` on `127.0.0.1:1025`/`8025`), `.env.example` (synthetic defaults only), `.nvmrc` (`24.18.0`, verified local baseline; `26` supported production/CI target), committed lockfile, CI pipeline (lint, typecheck, unit, PG 18 integration, lock-wait cutoff test, negative RBAC tests, Playwright smoke tests).

---

## 7. Unknowns, Reversal Triggers & Evidence Required Before Pilot

### Open Unknowns (`PENDING CONFIRMATION` — Never Assumed Final)
- **`Q09`:** Institute SSO provider (Google Workspace vs Entra ID vs other), approved SMTP/API relay & webhook/DSN support, hosting location, and backup/PITR retention ownership.
- **`Q10` & `Q19`:** Retention/archiving schedules, season rollover rules, support escalation route, and manual fallback SLA.
- **`Q14`:** Resume URLs vs immutable PDF storage requirement.
- **`Q01–Q08`, `Q11–Q13`, `Q15–Q18`:** Functional policies in `MASTER_DEVELOPMENT_PLAN.md` §13 and `docs/PLACED_HANDOFF.md`.

### Reversal Triggers ("What Would Change This Decision")
1. **Institute IT mandates Python-only server hosting (`Q09`)** → Switch backend to **Django 5.2 LTS + Django Ninja + Procrastinate + PostgreSQL 18 + `openpyxl`/`defusedxml`**, preserving React 19 UI and `EligibilityHandoffRun` / notification contracts.
2. **Task `3.2` dependency spike reveals clean full ESM compatibility in NestJS `12.7.x + FastifyAdapter`** → Optionally upgrade baseline from `11.2.x` to `12.7.x` (keeping `NodeAdapter` deferred until ecosystem hardening completes).
3. **Hosting platform prohibits persistent background worker processes** → Swap `worker` runtime for managed queue/serverless trigger while keeping `logical_notifications` / `delivery_attempts` DB state machine unchanged.
4. **`Q14` mandates immutable PDF resumes** → Enable `ResumeStorageAdapter` with private object storage, malware scanning, and short-lived authorized downloads.
5. **Security scan flags an unpatched CVE in `read-excel-file`, `write-excel-file`, or `yauzl`** → Isolate parsing/export behind a sandboxed converter container (`openpyxl + defusedxml` or equivalent) using the same JSON staging contract.

### Evidence Required Before Pilot (`Stages 3.2–9.3`)
- Clean checkout builds, runs `portal_migrator` on empty PG 18 DB, starts `api` as `portal_app` and `worker` as `portal_worker` (`3.2`, `3.3`).
- Negative RBAC & DB-role tests prove `portal_app` cannot modify/delete `audit_events`, `portal_worker` cannot mutate `applications`/`verified_offers`, and dual-role self-approval fails (`4.1`, `8.3`).
- Lock-wait cutoff integration test proves a transaction begun at `17:59:59.5 IST` waking at `18:00:01 IST` fails `409 APPLICATION_CLOSED` (`6.2`).
- Idempotency payload-mismatch test (`409 IDEMPOTENCY_PAYLOAD_CONFLICT`), rollback atomicity test, cancellation-race test, and simulated SMTP crash (`UNCERTAIN_NEEDS_RECONCILE`, `0` blind resends) (`5.4`, `7.3`, `8.3`).
- Reopened exported `.xlsx` preserves leading-zero roll numbers as text and neutralizes formula prefixes (`6.4`).
- Real `openid-client` v6 test against approved staging IdP enforces `(iss, sub)` binding, rejects unverified/non-cohort accounts, and blocks silent cross-subject overwrite (`9.2`).
- Timed `pg_basebackup` + WAL PITR restore drill + shadow shortlist comparison by exact roll-number sets (`9.3`).
- Human student/coordinator usability sessions (`docs/USER_REVIEW.md` §5) + manual keyboard/screen-reader accessibility audit (`8.2`).

---

## 8. Official Documentation & Advisory References (Verified December 2026)

- Node.js LTS (`24` Maintenance LTS verified locally / `26 Lithium` Active LTS target): https://nodejs.org/en/about/previous-releases
- NestJS `11.2.x` / `12.7.x`, `FastifyAdapter` & `NodeAdapter`: https://docs.nestjs.com/techniques/performance and https://docs.nestjs.com/migration-guide
- Fastify v5: https://fastify.dev/docs/latest/Guides/Migration-Guide-V5/
- PostgreSQL 18 Docs (`clock_timestamp()` vs `now()`, `pg_dump` vs `pg_basebackup` + Continuous Archiving/PITR, Least-Privilege Roles): https://www.postgresql.org/docs/18/functions-datetime.html · https://www.postgresql.org/docs/18/backup.html · https://www.postgresql.org/docs/18/continuous-archiving.html
- Drizzle ORM (`withRLS`, `check`, `uniqueIndex().where()`, `for('update', { skipLocked })`): https://orm.drizzle.team/docs/overview
- Prisma ORM v7.4+ (`partialIndexes` preview feature & `where`): https://www.prisma.io/docs
- Kysely (`Migrator`, `PostgresDialect`): https://kysely.dev/docs/intro
- `pg-boss` (`fromDrizzle`, `fromPrisma`, MIT): https://github.com/timgit/pg-boss
- Django Supported Releases (`5.2 LTS`, `6.0`/`6.1`, `django.tasks`) & Procrastinate: https://docs.djangoproject.com/en/stable/ · https://procrastinate.readthedocs.io/
- OIDC Identity Claims: Google Workspace (`sub`, `hd`, `email_verified`) https://developers.google.com/identity/openid-connect/openid-connect · Microsoft Entra ID (`iss`, `tid`, `oid`, pairwise `sub`) https://learn.microsoft.com/en-us/entra/identity-platform/id-token-claims-reference · `openid-client` v6 https://github.com/panva/openid-client
- Spreadsheet Packages & Advisories: `exceljs <= 4.4.0` (`CVE-2026-78209`, `CVE-2026-78207`, `CVE-2026-128338`, `CVE-2026-128343`) · `xlsx@0.18.5` (`CVE-2023-30533`, `CVE-2024-22363`) · `yauzl` (`CVE-2026-31988`, patched `3.2.1`, latest `3.4.0`) · `read-excel-file` (`9.3.29`, MIT) & `write-excel-file` (`4.1.19`, MIT) · OWASP CSV Injection https://owasp.org/www-community/attacks/CSV_Injection
- Frontend, Testing & Logging: React 19 · Vite · Tailwind CSS v4 · Radix UI · Base UI · React Aria · `shadcn/ui` · TanStack Router / Query v5 / Table v8 · React Hook Form · Zod · Playwright · `nestjs-pino`

---

## 9. Standing Engineering Principles, Configurability & Future Policy-Management Boundary *(CONFIRMED 22 Dec 2026)*

These standing requirements govern **all remaining PlaceMD tasks** without modifying already-approved Stage 0–4 foundations, prematurely building out-of-scope features, or duplicating PlaceD's eligibility engine.

### 9.1 Architectural & Delivery Invariants

1. **Quality before speed:** UI/UX polish, correctness, security, accessibility, and maintainability take precedence over delivery speed or minimal implementation effort.
2. **Daily-use institutional UX:** Optimize screens for high-frequency T&P coordinator and student workflows (compact tables, clear status separation, responsive desktop/tablet/mobile layouts, predictable keyboard behavior, actionable empty/error states, and zero technical/policy jargon in user-facing chrome).
3. **Automation & safe bulk workflows:** Minimize repetitive manual operations via batch/bulk actions with staged preview, exact diffs, row-level validation, conflict/self-impact checks, idempotency keys, and explicit human confirmation before consequential commits or outbound notifications.
4. **Strict modularity & safe evolution:** Keep domain modules (`identity`, `drives`, `eligibility`, `applications`, `rounds`, `communications`, `offers`, `audit`), shared Zod contracts (`packages/contracts`), DB helpers (`packages/db`), worker processors (`apps/worker`), and reusable UI primitives (`apps/web/src/components/`) decoupled behind explicit typed interfaces so adding or evolving one workflow never forces rewrites across unrelated modules.
5. **Externalized configuration (zero unnecessary hardcoding):** Avoid scattering magic thresholds, operational limits, or changeable institutional rules across handlers and components. Separate clearly:
   - **Code invariants (hardcoded safely):** Security locks (anti-self-action, CSRF, private `no-store`, `clock_timestamp()` cutoff inequality, PDF magic-byte/unsafe-object checks, formula neutralization, append-only history).
   - **Environment / deployment config:** Storage root, upload size caps, mail relay host/throttle rates, cookie security, session TTL, allowed origins/issuers.
   - **Season- or drive-scoped portal settings (`PENDING CONFIRMATION` where tied to `Q01–Q19`):** Multi-role application policy (`Q05`), withdrawal-lock stage (`Q01`), pre-deadline amendment toggle (`Q16`), coordinator delegation scope (`Q02`/`Q13`), reminder lead-times, approved export allowlist presets (`Q03`), retention windows (`Q10`/`Q19`), and resume-link guidance (`Q14`).
   - **PlaceD-owned eligibility rules (`D.1–D.4`, strictly outside PlaceMD):** Compensation cutoffs/multipliers, job-category upgrade matrices, active-backlog rules, offer limits, and academic thresholds.

### 9.2 Future Policy-Management Design Contract *(Design Constraint Only — Not Implemented Yet)*

> **Scope guard:** PlaceMD does **not** build a policy rules engine in Stages 5–8 and must never conflict with PlaceD (`D.1–D.4`). Whenever a future approved task introduces configurable portal operational settings — or integrates PlaceD policy metadata — its schema and UI **must** support all six capabilities below:

| Capability | Required Design Standard |
|---|---|
| **1. Versioned rules / settings** | Store immutable published configuration revisions (never overwrite prior active rules in place); snapshot the exact revision ID referenced by drives, rosters, applications, notifications, or offers so historical records remain reproducible. |
| **2. Effective dates** | Use PostgreSQL `timestamptz` (`effective_from`, optional `effective_until`) evaluated against authoritative `clock_timestamp()`, never client clocks or naive local timestamps. |
| **3. Authorized exceptions** | Model scoped, time-bounded overrides (season / drive / role / individual) with mandatory justification, owning authority, and automatic expiry rather than ad hoc DB edits or silent bypasses. |
| **4. Impact previews** | Compute and display read-only dry-run impacts before activation (affected open/draft drives, active rosters, students, applications, scheduled reminders, or pending notifications). |
| **5. Approval controls** | Require explicit authorized sign-off (server-side RBAC, anti-self-approval, optimistic version checks, and review confirmation) before activating new versions or exceptions. |
| **6. Audit history** | Append actor, acting role context, timestamp, reason, previous vs. new version reference, and redacted metadata to `app.audit_events` atomically inside the same transaction. |

### 9.3 Roadmap Task Mapping (Existing 40-Task Plan + External PlaceD `D.1–D.4`)

| Requirement | Primary Existing PlaceMD Tasks | External PlaceD Dependency |
|---|---|---|
| **Daily-use UX, accessibility & responsive quality (`#1–#2`)** | `5.2–5.4`, `6.1–6.4`, `7.1–7.4`, **`8.2`** (formal reflow/keyboard/contrast/AT audit + `U-01`–`U-04`), `8.4` | — |
| **Automation & preview-first bulk operations (`#3`)** | **`5.2`** (bulk eligibility `.xlsx` import + deferred bulk verified academic register sync `PM-14`), **`5.4`** (targeted batch invite preview), **`6.4`** (column-allowlisted bulk `.xlsx` export), **`7.1`** (bulk round outcome import), **`7.2`** (audience-split result publication), **`7.3`** (automated reminders & reconciliation queues) | `D.4` (repeatable shadow handoff) |
| **Modularity, extensibility & safe additive change (`#4`, `#8`)** | Every new module in **`5.2–7.4`** (isolated NestJS module + Zod contract + Drizzle migration + reusable UI components + contract/integration tests); verified end-to-end in **`8.1`**, **`8.3`** | `D.3`–`D.4` (contract-only boundary) |
| **Externalized configurable settings — no hardcoding (`#5`)** | **`5.2`** (configurable column mapping/validation profiles), **`5.4` / `7.3`** (configurable reminder cadences, retry limits, throttle rates, template keys), **`6.2` / `6.3`** (configurable `Q16` amendment toggle & dynamic role-question schemas), **`6.4`** (configurable approved export allowlist presets), **`7.2`** (configurable `Q01` withdrawal-lock designation), **`9.1` / `9.2`** (pilot boundaries, retention windows, SMTP/OIDC provider config) | **`D.1`**, **`D.3`** (policy thresholds & upgrade rules) |
| **Versioned rules, effective dates, exceptions, impact previews, approvals & audit (`#6`)** | **`5.2`** (versioned `roster_revisions` + preview/conflict quarantine + audit), **`5.3`** (authorized individual eligibility exceptions with audit), **`5.4`** (stale-preview lock + approval), **`6.2` / `6.3`** (versioned questions + `drive_role_revisions` foundation), **`7.1`–`7.4`** (versioned result corrections, superseding notices, impact preview, offer reconciliation), **`8.3`** (recovery/approval boundary verification), **`9.1` / `9.4`** (documented pilot policy approvals & exception review) | **`D.1`–`D.4`** (versioned placement policy table, effective dates, exceptions, reference cases) |
| **PlaceMD–PlaceD separation (`#7`)** | **`5.2`**, **`5.3`**, **`7.4`**, **`9.3`** (consume reviewed outputs & reconcile writebacks — zero duplicated rules engine in portal) | **`D.1`–`D.4`** (independent engine workspace) |
| **Scope discipline (`#10`)** | All remaining tasks follow `AGENTS.md` §2 single-task rule; no premature policy engine or unapproved redesigns of Stages `0–4`. | Separate PlaceD schedule |
