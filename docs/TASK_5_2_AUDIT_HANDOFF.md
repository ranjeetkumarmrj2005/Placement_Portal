# Task 5.2 Independent Technical Audit Handoff (`5.2a` + `5.2b`)

> **Audit status:** Candidate prepared for independent technical review — **NOT final Task `5.2` acceptance**.
>
> **Scope covered:** Task `5.2a` (Eligibility Roster Import & PlaceD Handoff) + Task `5.2b` (Bulk Verified Academic Register Sync / `PM-14`).
>
> **Checkpoints:**
> - **Prior accepted baseline (Task `5.1`):** commit `4ab7750`, tag `v0.5.1-task-5-1-complete` (`21/40`, `52.5%`).
> - **Task `5.2a` accepted checkpoint:** commit `9241da9` (`9241da9fe861721e57f62a44ee82b37356ba5b98`), annotated tag **`v0.5.2a-eligibility-import-complete`** (preserved intact; internal milestone, `21/40` unchanged).
> - **Task `5.2` audit-candidate checkpoint:** annotated tag **`v0.5.2-audit-candidate`** (commit immediately containing `5.2b`, A1–A3 refinements, and this handoff doc; **not** final Task `5.2` acceptance; `5.2b` stays `READY FOR REVIEW`, `5.2` stays `IN PROGRESS`, `5.3` stays `NOT STARTED`, `21/40` / `52.5%`).
> - **Remotes:** None configured (`0` remotes). No remote push performed.
> - **Production readiness:** **NOT READY**. Synthetic local data only (`placemd_dev` / `placemd_test`). PlaceD remains a strictly separate external system.

---

## 1. Architecture & System Separation Summary

| Subsystem | Owner / Endpoint Prefix | Role | PlaceD Boundary |
|---|---|---|---|
| **Task `5.2a` — Eligibility Roster Import** | Coordinator (assigned `FULL_COORDINATOR`, non-COI) & `ADMIN` · `/api/drives/:driveId/roles/:roleId/eligibility` | Role-scoped import of externally prepared eligibility verdicts (manual Excel today; PlaceD-compatible `EligibilityHandoffRun` v1/v2 contract later). Writes immutable `roster_revisions` + `roster_revision_members` + live `roster_entries`. | Zero eligibility rules engine inside PlaceMD. Consumes verdicts and reason codes as external inputs. |
| **Task `5.2b` — Bulk Verified Academic Register Sync (`PM-14`)** | **`ADMIN` only** (`register_sync.read`, `register_sync.manage`) · `/api/admin/register-sync` | Authoritative bulk update of verified student academic records (`student_profiles`, append-only `academic_semester_records`). Explicitly flags affected active `roster_entries` (`stale_sync_pending = true`). | Rejects PlaceD-derived columns (`Min Elligible CTC`, `Blocking`, `Non Blocking`, `Eligible for Internship`, `Eligibility Verdict`, etc.) and never recalculates eligibility. |
| **Shared Excel Security Infrastructure** | Internal server modules (`apps/api/src/excel/*`) | Single reusable hardened `.xlsx` ingestion/export pipeline shared by `5.2a` and `5.2b` (no duplicated ZIP/XML security logic). | Enforces `.xlsx`-only, OOXML preflight limits, isolated `worker_threads` parsing, formula/numeric-roll blocking, and outbound formula-injection neutralization. |

---

## 2. File Inventory

### 2.1 Shared Contracts (`packages/contracts`)
- [packages/contracts/src/eligibility.ts](../packages/contracts/src/eligibility.ts) — `5.2a` schemas, `EligibilityHandoffRun` v1/v2 headers, `FULL_REPLACEMENT` / `INCREMENTAL`, `MATCHED_ELIGIBLE` label (`"Student record matched"`), friendly institutional outcome/reason labels, pagination/sort types.
- [packages/contracts/src/register-sync.ts](../packages/contracts/src/register-sync.ts) — `5.2b` schemas (`ACADEMIC_REGISTER`, `_REGISTER_META`), `REGISTER_SYNC_HEADERS_V1`, `PLACED_DERIVED_FORBIDDEN_HEADERS`, `UNAUTHORIZED_REGISTER_HEADERS`, `MTECH_ONLY_REGISTER_FIELDS`, friendly labels (incl. `"Prior B.Tech CGPA (M.Tech only)"` while retaining legacy `'b.tech cgpa'` aliases for backwards compatibility).
- [packages/contracts/src/auth.ts](../packages/contracts/src/auth.ts) — permissions `eligibility.read`, `eligibility.manage`, `register_sync.read`, `register_sync.manage`.
- [packages/contracts/src/drives.ts](../packages/contracts/src/drives.ts), [packages/contracts/src/index.ts](../packages/contracts/src/index.ts) — re-exports and role workspace alignment.

### 2.2 Database Schema, Migrations & Grants (`packages/db`)
- **Migration `0018`** (`5.2a`): [packages/db/drizzle/0018_sweet_karen_page.sql](../packages/db/drizzle/0018_sweet_karen_page.sql) (`packages/db/src/schema/eligibility.ts`).
  - Adds validation/preview/diff counters, `import_mode` (`CHECK` in `'FULL_REPLACEMENT' | 'INCREMENTAL'`), `source_filename`, `normalized_set_hash`, `expected_base_roster_rev`, `stale_reasons`, `error_summary` to `app.eligibility_handoff_runs`.
  - Adds `severity` (`CHECK` in `'OK' | 'WARNING' | 'BLOCKING_ERROR'`), `is_blocking`, `uploaded_full_name`, `uploaded_branch`, `message`, and `UNIQUE (handoff_run_id, row_number)` to `app.eligibility_handoff_entries`.
  - Relies on existing `0004`–`0005` finalized `roster_revisions` / `roster_revision_members` immutability triggers (`is_finalized` one-way lock, advisory-locked `BEFORE INSERT` guard, deferred commit-time count assertion).
- **Migration `0019`** (`5.2b`): [packages/db/drizzle/0019_steady_doctor_doom.sql](../packages/db/drizzle/0019_steady_doctor_doom.sql) (`packages/db/src/schema/records.ts`, [packages/db/src/grants.ts](../packages/db/src/grants.ts)).
  - Total domain tables: **`42`**.
  - Extends `app.register_sync_batches` with `batch_code` (`UNIQUE`), `source_filename`, `academic_register_rev`, `as_of`, `stale_warning`, `stale_reasons`, `error_summary`, `affected_drive_ids`, `affected_drive_role_ids`, partial unique index `uq_register_sync_batches_idem_key` (`WHERE idempotency_key IS NOT NULL`), rejection metadata, `UNIQUE (season_id, id)`, `char_length(file_sha256) = 64`, `expected_base_revision >= 0`.
  - Creates immutable `app.register_sync_entries` with composite FK `(season_id, batch_id) -> register_sync_batches(season_id, id)`, `UNIQUE (batch_id, row_number)`, `CHECK` constraints on `row_number`, `severity`, and `validation_outcome`, index `idx_register_sync_entries_batch_outcome`, and `BEFORE UPDATE OR DELETE` trigger `trg_register_sync_entries_immutable` calling `app.prevent_mutation()`.
  - Runtime grant (`grants.ts`): `portal_app` receives strictly `SELECT, INSERT` on `app.register_sync_entries` (no `UPDATE`, `DELETE`, or `TRUNCATE`).

### 2.3 Backend Modules & Shared Excel Pipeline (`apps/api`)
- **Shared Excel (`apps/api/src/excel/`):**
  - `excel-limits.ts` — raw binary `.xlsx` Fastify parser (`XLSX_MIME_TYPE` + `application/octet-stream`), `bodyLimit = maxFileBytes`, `sanitizeXlsxFilename()`, `decodeExcelMetaHeader()`.
  - `zip-preflight.ts` — `yauzl@3.4.0` ZIP validation (max bytes `5 MiB`, max entries `200`, max compression ratio `50:1`, max uncompressed bytes `50 MiB`, max rows default configured via `env.ts`), encrypted/macro/path-traversal/external-rel/XXE rejection.
  - `ooxml-parser.ts` — shared `extractSafeWorkbookSheet`, eligibility parser, and `parseAcademicRegisterWorkbookDirect` / `parseAcademicRegisterWorkbookIsolated`; rejects formula cells and numeric/scientific roll numbers; detects duplicate/blank/unauthorized/PlaceD-derived headers.
  - `excel-parse-worker.ts` — isolated `worker_threads` runner (`parserKind: 'eligibility' | 'register_sync'`) with hard resource/time separation from the HTTP event loop.
  - `excel-writer.ts` — hardened outbound `.xlsx` generators with formula-injection neutralization (`write-excel-file`): eligibility template & validation report, plus `buildAcademicRegisterTemplateXlsx` & `buildAcademicRegisterValidationReportXlsx` (using `"Prior B.Tech CGPA (M.Tech only)"` guidance).
- **Environment config:** [apps/api/src/env.ts](../apps/api/src/env.ts) — `EXCEL_MAX_FILE_BYTES`, `EXCEL_MAX_ZIP_ENTRIES`, `EXCEL_MAX_COMPRESSION_RATIO`, `EXCEL_MAX_UNCOMPRESSED_BYTES`, `EXCEL_MAX_DATA_ROWS`.
- **Authorization:** [apps/api/src/auth/authorization.service.ts](../apps/api/src/auth/authorization.service.ts) — `register_sync.read` / `register_sync.manage` restricted strictly to `['ADMIN']`.
- **Task `5.2a` module (`apps/api/src/eligibility/`):**
  - `eligibility.module.ts`, `eligibility.controller.ts` (`171` lines), `eligibility.service.ts` (`2,755` lines).
- **Task `5.2b` module (`apps/api/src/register-sync/`):**
  - `register-sync.module.ts`, `register-sync.controller.ts` (`132` lines), `register-sync.service.ts` (`2,411` lines).
- **App wiring:** [apps/api/src/app.module.ts](../apps/api/src/app.module.ts), [apps/api/src/main.ts](../apps/api/src/main.ts).

### 2.4 Frontend (`apps/web`)
- `apps/web/src/components/drives/eligibility-panel.tsx` (`1,957` lines) + `eligibility-panel.test.tsx` (`3` tests) — role-scoped roster table (server-side pagination/sort/search/page-size/sticky `<thead>`), staged preview, revision diff buckets, collapsible `Eligibility History` & `Recent Imports`, honest self-reported disclaimer, `"Import Method"`, `"Student record matched"`.
- `apps/web/src/pages/drive-workspace-page.tsx` — mounts `EligibilityPanel`; `onDriveChanged={() => void runFetch()}` avoids unmounting `EligibilityPanel` and losing finalization feedback.
- `apps/web/src/pages/admin-register-sync-page.tsx` (`1,339` lines) + `admin-register-sync-page.test.tsx` (`2` tests) — `/admin/register-sync` workspace with season selector, 4-step strip, drag/drop `.xlsx` upload, Permitted vs. Blocked Columns card (`Prior B.Tech CGPA` / `M.Tech-only` disclaimer), KPI impact grid, open-correction conflict banner linking to `/admin/corrections`, affected active drives summary, paginated/sortable/filterable preview table (sticky `<thead>`) & mobile stacked cards, validation report download, `ConfirmDialog` w/ checkbox ack, batch cancellation, and collapsible `Synchronization History`.
- `apps/web/src/components/drives/drive-display.ts` (`ADMIN_NAV`: `Reviews`, `Sync`, `Drives`), `apps/web/src/router.tsx` (`/admin/register-sync`), `apps/web/src/lib/api.ts`.

---

## 3. API Endpoint Surface

### 3.1 Eligibility Import (`5.2a` — `/api/drives/:driveId/roles/:roleId/eligibility`)

| Method & Path | Permission | Purpose |
|---|---|---|
| `GET /` | `eligibility.read` | Paginated/sorted/filtered role roster workspace (`rosterEntries`, revisions, staged runs). |
| `GET /template` | `eligibility.manage` | Downloads hardened `.xlsx` eligibility template (`nosniff`, `attachment`). |
| `POST /runs/stage` | `eligibility.manage` | Raw `.xlsx` upload + `x-eligibility-meta` header; runs worker parse, row/identity/COI/self-impact validation, stores immutable staged preview & returns one-time preview token. |
| `GET /runs/:runId/preview` | `eligibility.manage` | Paginated/sorted/filtered view of staged run entries and summary diffs. |
| `GET /runs/:runId/report` | `eligibility.manage` | Downloads formula-neutralized `.xlsx` validation report. |
| `POST /runs/:runId/confirm` | `eligibility.manage` | Transactionally checks lock state, role criteria drift, register/offer drift, COI/self-impact, finalizes immutable `roster_revisions` + `roster_revision_members`, updates `roster_entries`, emits zero automatic invitations. |
| `POST /runs/:runId/discard` | `eligibility.manage` | Discards a staged preview without changing active roster. |
| `GET /revisions/:targetRevNo/compare?base=N` | `eligibility.read` | Set-exact diff between two finalized roster revisions. |

### 3.2 Bulk Verified Academic Register Sync (`5.2b` — `/api/admin/register-sync`)

| Method & Path | Permission | Purpose |
|---|---|---|
| `GET /?seasonId=...` | `register_sync.read` (`ADMIN`) | Lists seasons (student count, `maxRegisterRevision`, open correction count), upload limits, and batch history. |
| `GET /template?seasonId=...` | `register_sync.manage` (`ADMIN`) | Downloads hardened `.xlsx` template with `ACADEMIC_REGISTER` + `_REGISTER_META` sheets. |
| `POST /batches/stage` | `register_sync.manage` (`ADMIN`) | Raw `.xlsx` upload + `x-register-sync-meta` header; rejects PlaceD-derived/unauthorized headers, runs worker parse, computes diffs, checks open correction conflicts & self-impact, identifies affected active drives, stores immutable `register_sync_entries`, returns `previewToken` (only SHA-256 stored in DB). |
| `GET /batches/:batchId/preview` | `register_sync.read` (`ADMIN`) | Paginated/sorted/filtered preview (`all`, `changed`, `unchanged`, `errors`, `conflicts`, `warnings`) + affected drives & live staleness status. |
| `GET /batches/:batchId/report` | `register_sync.manage` (`ADMIN`) | Downloads formula-neutralized `.xlsx` validation report. |
| `POST /batches/:batchId/confirm` | `register_sync.manage` (`ADMIN`) | Atomic `ADMIN` confirmation verifying `timingSafeEqual(previewToken)`, `expectedBaseRevision`, live open corrections, anti-self-impact, per-row revision lock; updates `student_profiles` (blanks untouched), appends `academic_semester_records`, flags active `roster_entries.stale_sync_pending = true` (`MARKED_STALE_ACADEMIC_SYNC`), supersedes other open `STAGED_PREVIEW` batches, writes audit event, sends zero emails. |
| `POST /batches/:batchId/cancel` | `register_sync.manage` (`ADMIN`) | Cancels non-confirmed batch with audited reason; leaves records/rosters untouched. |

---

## 4. Twelve Reviewer Focus Areas — Evidence & Coverage Matrix

| # | Reviewer Focus Area | Verified Behavior (Implemented & Tested) | Pending Downstream / Open Limitation |
|---|---|---|---|
| **1** | **Excel security & parser hardening** | Shared `zip-preflight.ts` (`yauzl@3.4.0`), `ooxml-parser.ts`, `excel-parse-worker.ts`, `excel-limits.ts`, `excel-writer.ts`. Tested in `excel-security.test.ts` (`8/8`): rejects oversized files (`> 5 MiB`), `> 200` ZIP entries, compression ratio bombs (`> 50:1`), `> 50 MiB` uncompressed, encrypted entries, `.xlsm`/`.xls`/`.csv`/macros, path traversal, external relationships, XXE, formula cells, numeric/scientific roll numbers, CRLF filenames. Outbound reports neutralize formula injection (`=`, `+`, `-`, `@`). 2,000-row worker parse completed in `2,400ms`. | No antivirus/CDR scanning inside upload pipeline yet (tracked for production pilot readiness under Stage `9`). Dev-only `GHSA-67mh-4wv8-2f99` remains open in lockfile (not in prod runtime; `pnpm audit --prod` = `0`). |
| **2** | **PlaceMD–PlaceD separation & forbidden columns** | `5.2a` accepts verdicts without running eligibility rules. `5.2b` explicitly rejects `PLACED_DERIVED_FORBIDDEN_HEADERS` (`Min Elligible CTC`, `Blocking`, `Non Blocking`, `Eligible for Internship`, `Blocked due to offer limit reached`, `Eligibility Verdict`, etc.) with `PLACED_DERIVED_COLUMN_FORBIDDEN`, and rejects `UNAUTHORIZED_REGISTER_HEADERS` (emails, phone, DOB, address, resume link, verified offers, auth fields). Live sample `academic-register-placed-forbidden.xlsx` & `register-sync-http` test #2 verify rejection. | PlaceD automated API integration (`D.1–D.4`) is **pending/external**; current `5.2a`/`5.2b` rely on Excel handoffs with user-supplied source metadata (`sourceRevision`, optional `academicRegisterRev`, `preparedAtUtc`). |
| **3** | **Authorization, COI & anti-self-impact** | `register_sync.*` strictly `['ADMIN']` (`COORDINATOR` returns `403 INSUFFICIENT_PERMISSION`, verified in tests and live on `placemd_dev`). `5.2a` enforces assigned `FULL_COORDINATOR` (rejects `VIEW_ONLY` / unassigned on mutating endpoints), dual-role COI drive lock (`CONFLICT_OF_INTEREST_DRIVE_LOCK`), and anti-self-impact across **both included AND omitted** rows (`SELF_ACTION_FORBIDDEN` / `ELIGIBILITY_STAGE_SELF_IMPACT_BLOCKED`). `5.2b` blocks any batch whose changed row targets the acting `ADMIN`'s own student record (`SELF_CONFLICT_BLOCKED`). | Institutional `Q02` (delegating bulk academic sync to coordinators) and `Q13` (formal institutional COI policy beyond confirmed self-action ban) remain `PENDING CONFIRMATION`. |
| **4** | **Immutability, snapshots & append-only audit** | Migration `0019` attaches `trg_register_sync_entries_immutable` (`prevent_mutation()`) and limits `portal_app` to `SELECT, INSERT` on `register_sync_entries`. `5.2b` updates never mutate `registration_receipt_snapshot`, `application_versions`, `resume_link_versions`, `verified_offers`, or `academic_semester_records` history (appends new revision row). `5.2a` writes immutable finalized `roster_revisions` + `roster_revision_members` (guarded by `0004`–`0005` triggers). Live `placemd_dev` proof confirmed `apps: 1 -> 1`, `offers: 1 -> 1`. | None inside `5.2` scope. Note: `RA-06` (logout audit durability across post-commit process crash) remains deferred under Tasks `8.3` / `9.2`. |
| **5** | **Blank-cell & omitted-student semantics** | **`5.2b`:** Blank cells preserve existing verified values (`COALESCE` / conditional update); omitted students are untouched (`omittedUntouchedCount` shown clearly, never deleted/deactivated). Live proof: `26SC0010` stayed `register_revision=null`, `stale_sync_pending=false`. **`5.2a`:** `FULL_REPLACEMENT` explicitly separates `explicitlyListedMemberIds` from omitted students (flagged `OMITTED_PENDING_REVIEW`, never silently rejected); `INCREMENTAL` retains unlisted approved students. Regression test `v4` verifies explicit-verdict vs omission handling. | Policy for how omitted/flagged students are resolved, reinstated, or removed belongs to **Task `5.3`** (not yet implemented). |
| **6** | **Open individual correction conflict handling** | `5.2b` blocks overlapping fields that have open `academic_correction_requests` (`SUBMITTED`, `NEEDS_INFO`, `APPROVED_PENDING_REGISTER_SYNC`) both during **staging** and **live re-check inside `confirmBatch`**. Live `placemd_dev` proof (`RS-2026-27-98F3E76C`, screenshot `register-sync-live-conflict.png`) blocked `26DEMO002` (`SUBMITTED` Sem `6` CGPA, `a0000000`) and `26DEMO005` (`APPROVED_PENDING_REGISTER_SYNC` `12th Score`, `1f7bd916`). | Bulk sync intentionally does **not** auto-close or reconcile individual correction requests; admins resolve them first in `/admin/corrections` and re-upload. |
| **7** | **Stale previews, criteria drift & concurrency** | **`5.2a`:** Checks `expectedBaseRosterRev === activeRosterRevisionNo`, **unbypassable `STALE_ROLE_CRITERIA_DRIFT`** (checks `app.drive_role_revisions` for `'ELIGIBILITY' | 'COMPENSATION'` after `run.createdAt`), post-stage register/offer drift (even with `allowStaleOverride`), actor revocation, and concurrent two-coordinator finalization lock (`drive_roles FOR UPDATE`). **`5.2b`:** Lock order `user_role_assignments (SHARE) -> placement_seasons (UPDATE) -> register_sync_batches (UPDATE) -> student_profiles (UPDATE sorted UUIDs)`; checks `timingSafeEqual(previewToken)`, `expectedBaseRevision === liveMaxRegRev`, per-row `register_revision`, idempotent replay, and auto-cancels competing `STAGED_PREVIEW` batches on confirm. | Note: `previewToken` is intentionally held only in browser memory and hashed in DB (page reload requires re-upload to confirm). `Live Register Rev` badge displays `MAX(student_profiles.register_revision)` across the season rather than a monotonic season counter — see §7 limitation #1. |
| **8** | **Zero automatic rejections, withdrawals, or emails** | Both `5.2a` finalization and `5.2b` confirmation emit **zero** `logical_notifications`, **zero** `pgboss.job` entries, **zero** application rejections, and **zero** withdrawals. Live `placemd_dev` proof (`RS-2026-27-5166A6E8`): `notices: 4 -> 4`, `pgboss_jobs: 0 -> 0`, `apps: 1 -> 1`, `26SC0008`/`26SC0009` remained `ELIGIBLE_APPROVED` with `stale_sync_pending = true`. | Publishing invitations (**Task `5.4`**) and enforcing notification delivery remain unstarted. |
| **9** | **Active roster flagging & downstream enforcement** | `5.2b` flags every active `roster_entries` row for changed students (`stale_sync_pending = true`, readable `flag_reason = "Academic record updated by <batchCode> (<sourceRevision>) — review required"`), increments `version`, and appends `eligibility_review_events` (`MARKED_STALE_ACADEMIC_SYNC`). Live proof: `26SC0008` and `26SC0009` visible on `Northstar Semiconductors` `Eligibility` tab (`register-sync-affected-roster-flagged.png`). | **Pending downstream tasks:** **`5.3`** (eligibility appeal/revalidation/reinstatement UI to clear `stale_sync_pending`), **`5.4`** (blocking invitations from rosters with unresolved `stale_sync_pending` rows if required by policy `Q15`), and **`6.x`** (preventing/warning applications against stale approved eligibility data). A dedicated visual pill/filter chip for `stale_sync_pending` in `EligibilityPanel` is also pending `5.3`. |
| **10** | **Score scales, semester history & M.Tech-only fields** | `5.2b` validates score scales (`PERCENTAGE` / `CGPA_10` / `CGPA_4`), rejects missing scales when scores change, appends `academic_semester_records` without overwriting history or replacing a newer latest semester when backfilling an earlier semester, rejects `MTECH_ONLY_REGISTER_FIELDS` on `B_TECH` students (`PROGRAMME_FIELD_NOT_APPLICABLE`), and uses clear label **`"Prior B.Tech CGPA (M.Tech only)"`** across contracts, API error messages, Excel headers/notes, and UI (while keeping legacy `'b.tech cgpa'` aliases). Live proof: `26SC0008` rejected with `M.Tech-only column "Prior B.Tech CGPA (M.Tech only)" cannot be populated for B.Tech student 26SC0008.` | Institutional score-scale equivalence rules (`Q03`/`Q11`) and official semester-to-CGPA mapping policies remain `PENDING CONFIRMATION`. |
| **11** | **Scale & large-cohort ergonomics** | Server-side pagination, search, outcome filter chips, and sortable columns on both `EligibilityPanel` (`5.2a`) and `AdminRegisterSyncPage` (`5.2b`); chunked DB inserts (`500` rows/chunk); sticky `<thead>` on desktop and stacked cards on tablet/mobile. Verified `500`-row stage+confirm end-to-end inside live PG 18 HTTP security tests: `eligibility-http` **`2,694ms`**, `register-sync-http` **`3,341ms`** (latest A1-rerun; prior run `2,132ms`/`2,322ms`), plus `2,000`-row worker parse in **`2,400ms`**. Live `placemd_dev` `Northstar Semiconductors` (`120` rows, `Rev v3`). | Real-world `> 2,000`-row production browser stress testing and peak concurrent multi-coordinator load tests have not been run yet (defer to Stage `8`/`9`). |
| **12** | **UI/UX polish, accessibility & artifact safety** | Civic Clarity+ visual alignment across desktop (`1440px`), tablet (`768px`), and mobile (`375px`): `0` console errors, `0` horizontal overflow. Plain institutional terminology (`Import Method`, `Eligibility History`, `Student record matched`, `Prior B.Tech CGPA (M.Tech only)`). `verify:artifacts` confirmed `public_files=54, public_maps=0, leaks=0, api_guards_verified=5`. | Formal assistive-technology / screen-reader / contrast audit (**Task `8.2`**) and real human usability testing (`U-01`–`U-04`) remain open — **no WCAG compliance claimed**. |

---

## 5. Automated Verification Results & Reproducible Commands

### 5.1 Latest Post-A1 Verification Run (22 Dec 2026)

| Check | Result | Notes |
|---|---|---|
| `NODE_ENV=production pnpm build` | **PASS** | `contracts`, `db`, `api`, `worker`, `web` (sourcemaps moved to `.private-sourcemaps/`). |
| `pnpm typecheck` | **PASS** | Clean across all 5 workspaces (`Env:NODE_ENV` cleared before tests/checks). |
| `pnpm lint` | **PASS** | `eslint apps packages` zero errors. |
| `pnpm test` | **PASS (`92/92`)** | `contracts 20` + `db unit 6` + `worker 2` + `api unit 19` (incl. `excel-security.test.ts` `8/8`, 2,000-row parse `2,400ms`) + `web 45` (`eligibility-panel.test.tsx` `3/3`, `admin-register-sync-page.test.tsx` `2/2`). |
| `pnpm verify:artifacts` | **PASS** | `public_files=54, public_maps=0, leaks=0, api_guards_verified=5`. |
| `pnpm audit --prod` | **PASS (`0` vulns)** | Full audit (dev dependencies included) still retains `1` moderate dev-only `GHSA-67mh-4wv8-2f99`. |
| `pnpm --filter @placemd/api test:security` | **PASS (`45/45`, `7/7` suites)** | Includes `eligibility-http` (`6/6`, 500-row `2,694ms`), `register-sync-http` (`4/4`, 500-row `3,341ms`), `drives-http` (`6/6`), `records-http` (`10/10`), `registration-http` (`4/4`), `resumes-http` (`4/4`), `access-http` (`11/11`). |
| `pnpm --filter @placemd/db test:integration` | **PASS (`13/13`, prior run on `0019`)** | Executed immediately after migration `0019` on fresh unseeded `placemd_test`; A1 touched only TS/UI copy (zero schema/SQL change), so not unnecessarily re-run. |

### 5.2 Exact Reproducible Verification Commands (Windows PowerShell)

> **Critical environment notes:**
> 1. Build `apps/web` with `NODE_ENV=production` so `verify:artifacts` passes, then **clear `Env:NODE_ENV`** before `pnpm test` (otherwise React loads production test-utils and RTL tests fail with `React.act is not a function`).
> 2. `packages/db test:integration` requires a **freshly migrated, UNSEEDED** `placemd_test` (`auditSeedInserted` asserts `true`).
> 3. `apps/api test:security` requires a **migrated AND seeded** `placemd_test`.
> 4. Both suites require `TEST_READONLY_DATABASE_URL` (`portal_readonly_audit` on `127.0.0.1:5433/placemd_test`) and enforce PM-12 preflight protections (never reset `placemd_dev` or touch host PG 19 on port `5432`).

```powershell
# 1. Production build + static checks + unit/RTL + artifact check
$env:NODE_ENV = 'production'
pnpm build
Remove-Item Env:NODE_ENV -ErrorAction SilentlyContinue
pnpm typecheck
pnpm lint
pnpm test
pnpm verify:artifacts
pnpm audit --prod

# 2. Target ONLY isolated placemd_test on Docker PG 18 (127.0.0.1:5433)
# Load TEST_MIGRATOR_DATABASE_URL, TEST_APP_DATABASE_URL, TEST_WORKER_DATABASE_URL
# (derived from .env by replacing /placemd_dev with /placemd_test) AND:
# $env:TEST_READONLY_DATABASE_URL = 'postgresql://portal_readonly_audit:local_dev_readonly_only@127.0.0.1:5433/placemd_test'
# Reset ONLY app and pgboss schemas in placemd_test (after verifying server_version_num=18xxxx and current_database()='placemd_test').

# 2a. DB integration suite (freshly migrated, UNSEEDED placemd_test)
node packages/db/dist/migrate.js
pnpm --filter @placemd/db test:integration

# 2b. HTTP security suites (seeded placemd_test — all 7 suites incl. 5.2a & 5.2b)
node packages/db/dist/seed.js
pnpm --filter @placemd/api test:security
```

---

## 6. Live `placemd_dev` Demonstration Proof (A1–A3)

### 6.1 A1 — M.Tech-Only Terminology Clarification
- Updated `"Prior B.Tech CGPA (M.Tech only)"` (and matching M.Tech-only labels/guidance) across `packages/contracts/src/register-sync.ts`, `apps/api/src/register-sync/register-sync.service.ts`, `apps/api/src/excel/excel-writer.ts`, and `apps/web/src/pages/admin-register-sync-page.tsx`.
- Legacy header aliases (`'b.tech cgpa'`, `'b.tech. cgpa'`, `'ug cgpa'`, etc.) remain accepted for backward workbook compatibility.

### 6.2 A2 — Real Live Conflicting Academic Correction Request
- Batch **`RS-2026-27-98F3E76C`** (`academic-register-errors-conflicts.xlsx`, `REJECTED` — `6 blocking issues`) on `placemd_dev`:
  - `26DEMO002` (`S02 Demo Student`): blocked against live **`SUBMITTED`** `semester_cgpa` Sem `6` request (`a0000000-0000-4000-8000-000000000432`).
  - `26DEMO005` (`S05 Demo Student`): blocked against live **`APPROVED_PENDING_REGISTER_SYNC`** `twelfth_score` request (`1f7bd916-3886-47f4-8f1c-459800ecf95a`).
  - `26SC0008`: blocked with **`M.Tech-only column "Prior B.Tech CGPA (M.Tech only)" cannot be populated for B.Tech student 26SC0008.`**
  - Also demonstrated numeric roll (`2600001`), formula roll (`26SC0001`), and unknown roll (`99UNKNOWN`) blocking.
- Screenshot: [screenshots/stage-05/task-5.2b/desktop/register-sync-live-conflict.png](../screenshots/stage-05/task-5.2b/desktop/register-sync-live-conflict.png)

### 6.3 A3 — Successful Live Academic Register Sync
- Batch **`RS-2026-27-5166A6E8`** (`academic-register-live-applied.xlsx`, `CONFIRMED` by `ADM01 Demo Administrator` at `2026-12-22T11:03:23.381Z`) on `placemd_dev`:
  - `26SC0008`: `register_revision` `NULL → 1`, `sem 6 CGPA = 8.74`, `has_active_backlog = false`, `10th = 92.80% CBSE`; Northstar `ROLE-SCALE-52A` remained `ELIGIBLE_APPROVED` with `stale_sync_pending = true`, `flag_reason = "Academic record updated by RS-2026-27-5166A6E8 (Academic-2026-27-r3) — review required"`.
  - `26SC0009`: `register_revision` `NULL → 1`, `sem 6 CGPA = 8.29`, `has_active_backlog = false`, `10th = 90.40% ICSE`; Northstar `ROLE-SCALE-52A` remained `ELIGIBLE_APPROVED` with `stale_sync_pending = true`.
  - `26SC0010` (all blank cells): remained `register_revision = NULL`, `stale_sync_pending = false`, `flag_reason = null`.
  - Preserved totals (`DB_BEFORE → DB_AFTER`): `apps: 1 → 1`, `offers: 1 → 1`, `notices: 4 → 4`, `pgboss_jobs: 0 → 0`, `stale_events: 0 → 2`, `confirmed_batches: 0 → 1`.
  - Screenshots (`0` console errors):
    - [screenshots/stage-05/task-5.2b/desktop/register-sync-applied-history.png](../screenshots/stage-05/task-5.2b/desktop/register-sync-applied-history.png)
    - [screenshots/stage-05/task-5.2b/desktop/register-sync-affected-roster-flagged.png](../screenshots/stage-05/task-5.2b/desktop/register-sync-affected-roster-flagged.png)

*(Earlier responsive `5.2b` screenshots also remain under `screenshots/stage-05/task-5.2b/{desktop,tablet,mobile}/` and `5.2a` screenshots under `screenshots/stage-05/task-5.2a/`.)*

---

## 7. Known Limitations, Minor Observations & Deferred Items

1. **`Live Register Rev` badge semantics (`5.2b`):** Displays `MAX(student_profiles.register_revision)` across the season rather than a monotonic season-wide register counter. When a previously unsynced student (`NULL`) advances to `1` while another student in the same season already sits at `2`, the header badge stays `Live Register Rev 2` even though `26SC0008`/`26SC0009` incremented individually (`NULL → 1`). The optimistic locking check itself compares against both `expectedBaseRevision` and each target student's row-level `register_revision`.
2. **Downstream `stale_sync_pending` enforcement not yet implemented:** `5.2b` sets `stale_sync_pending = true`, readable `flag_reason`, and `MARKED_STALE_ACADEMIC_SYNC` events. Clearing/revalidating flagged entries (`5.3`), blocking invitations on stale rosters (`5.4`), and preventing/warning applications on stale approved eligibility data (`6.x`) belong to downstream tasks; `EligibilityPanel` currently surfaces the flag in the `NOTES` column without a dedicated status badge or filter chip.
3. **Minor visual observations (non-blocking):** In `register-sync-live-conflict.png`, `"8.40 / 10"` wraps slightly between `8.40` and `/ 10` on the preview table cell, and open conflict correction IDs render the 8-char UUID prefix (`a0000000`, `1f7bd916`). Also, auto-cancelling superseded `STAGED_PREVIEW` batches on confirm (`RS-2026-27-81B65C5C` in `placemd_dev` history) is intentional anti-race behavior.
4. **Source metadata self-reported until automated PlaceD API:** `sourceRevision`, optional `academicRegisterRev`, and `preparedAtUtc` in Excel uploads are operator-provided / workbook-metadata values (clearly labeled in UI as self-reported) until automated PlaceD handoff (`D.1–D.4`) replaces manual Excel staging.
5. **Untested / Deferred outside `5.2`:**
   - Institutional decisions **`Q01–Q19`** remain `PENDING CONFIRMATION` (especially `Q02`, `Q03`, `Q09`, `Q11`, `Q13`, `Q14`, `Q15`).
   - **`RA-06`** (logout audit durability across post-commit crashes) deferred to Tasks `8.3` / `9.2`.
   - Human participant usability sessions (**`U-01`–`U-04`**) and formal assistive-technology/contrast audit (**Task `8.2`**) open — **no WCAG compliance claimed**.
   - Full `pnpm audit` retains dev-only moderate **`GHSA-67mh-4wv8-2f99`** (`esbuild` via `drizzle-kit`); `pnpm audit --prod` has `0` known vulnerabilities.
   - Malware/CDR scanning of uploaded binaries is out of scope for local synthetic dev and required before live institutional pilot (`Stage 9`).
