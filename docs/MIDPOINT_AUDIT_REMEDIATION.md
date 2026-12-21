# PlaceMD — Midpoint Audit Remediation Log (`v0.4-midpoint-audit`)

> **Baseline:** Branch `main` · Commit `57a1c7fece94dbd710f1cefc0cc4f2833369cce3` · Tag `v0.4-midpoint-audit` (`0` remotes configured)  
> **Source Audit:** `C:\Users\hp\Desktop\PlaceMD_Audit\PLACEMD_MIDPOINT_AUDIT.md` (`AUDIT_EVIDENCE.md`) — 20 Dec 2026 *(untouched)*  
> **Verdict at Baseline:** `NOT READY — BLOCKING FINDINGS EXIST` (`0` Critical, `2` High, `10` Medium, `2` Low + `1` unconfirmed risk `PM-07` — subsequently confirmed and remediated in Batch 2)  
> **Roadmap Progress (unchanged):** `20/40` tasks completed (`50.0%`), `5/10` stages completed. Stage `5` **not started**. All `Q01–Q19` remain **`PENDING CONFIRMATION`**.  
> **Remediation Status:** **Batch 1** (`6/15`) — **`ACCEPTED`** · **Batch 2** (`5/15`, incl. confirmed **`PM-07`**) — **`ACCEPTED`** · **Batch 3** (`4/15` + minor sign-out wording fix) — **`ACCEPTED`** *(all **`15/15`** confirmed findings have implemented remediations accepted by the project owner; **independent technical re-audit still pending** — acceptance does not substitute for independent verification)*

---

## 1. Interruption Recovery Checkpoint

| Field | Value |
|---|---|
| Batch 1 status | **`ACCEPTED`** (`PM-12`, `PM-13`, `PM-04`, `PM-08`, `PM-09`, `PM-10`; preserved untouched; subject to independent re-audit) |
| Batch 2 status | **`ACCEPTED`** (`PM-01`, `PM-02`, `PM-03`, `PM-11`, **`PM-07` confirmed & fixed** + 2 Batch 1 wording refinements; subject to independent re-audit) |
| Batch 3 status | **`ACCEPTED`** (`PM-05`, `PM-06`, `PM-14`, `PM-15` + revised shared-computer sign-out warning; subject to independent re-audit) |
| Implementation vs. re-audit | `15/15` confirmed findings have implemented remediations **accepted by the project owner**. **Independent technical re-audit has NOT been executed yet.** |
| Last completed step | Owner accepted Batch 3 and authorized local checkpoint commit + annotated tag `v0.4.1-midpoint-remediated` |
| Git policy | Local checkpoint on `main` (`v0.4-midpoint-audit` at `57a1c7fece94dbd710f1cefc0cc4f2833369cce3` preserved; new tag `v0.4.1-midpoint-remediated`); zero remotes, pushes, or parent Desktop repo changes. |
| Local dev services | Running on `placemd_dev` (`127.0.0.1:5433`, migrations `0000–0013`), API (`127.0.0.1:3001`), Web (`127.0.0.1:5173`), Mailpit (`127.0.0.1:8025`/`1025`). Host PostgreSQL 19 (`5432`) untouched. |

---

## 2. Complete 15-Finding Remediation Register

| ID | Original Severity / Class | Blocks Stage 5 | Summary | Batch | Status *(Re-Audit Pending)* |
|---|---|---|---|---|---|
| `PM-12` | MEDIUM *(confirmed)* | No (prereq for safe live tests) | Live suite guards verified env presence only | Batch 1 | `ACCEPTED` |
| `PM-13` | MEDIUM *(confirmed)* | No | CI checks depended on unbuilt workspace exports | Batch 1 | `ACCEPTED` |
| `PM-04` | MEDIUM *(confirmed)* | No (prereq for new DDL) | Migration generation baseline ended at `0005` snapshot | Batch 1 | `ACCEPTED` |
| `PM-08` | **HIGH** *(confirmed)* | **Yes** | Approved corrections could become permanently stuck | Batch 1 | `ACCEPTED` |
| `PM-09` | **HIGH** *(confirmed)* | **Yes** | Review could display the wrong academic score scale | Batch 1 | `ACCEPTED` |
| `PM-10` | MEDIUM *(confirmed)* | No | Contact corrections & registration used independent change checks | Batch 1 | `ACCEPTED` |
| `PM-01` | MEDIUM *(confirmed)* | No | Demo binding relied on config without loopback invariant | Batch 2 | `ACCEPTED` |
| `PM-02` | MEDIUM *(confirmed)* | No | Inconsistent `Cache-Control: private, no-store` on private reads | Batch 2 | `ACCEPTED` |
| `PM-03` | MEDIUM *(confirmed)* | No | Denial audit events rolled back on domain transaction throw | Batch 2 | `ACCEPTED` |
| `PM-11` | MEDIUM *(confirmed)* | No | Failed sign-out looked like successful sign-out in UI | Batch 2 | `ACCEPTED` |
| `PM-07` | MEDIUM RISK *(originally unconfirmed → **empirically confirmed & fixed**)* | No | Grant reads preceded blocking resource locks (`reviewed_at` +9 ms after `revoked_at` in pre-fix PG 18 probe) | Batch 2 | `ACCEPTED` |
| `PM-05` | MEDIUM *(confirmed)* | No (before `5.2`) | Roster provenance FK lacked matching role/drive/season constraint | **Batch 3** | `ACCEPTED` |
| `PM-06` | MEDIUM *(confirmed)* | No | Fresh seeds omitted initial `resume_link_versions` history | **Batch 3** | `ACCEPTED` |
| `PM-14` | LOW *(confirmed)* | No (before `5.2`) | Bulk academic sync had inconsistent task references | **Batch 3** | `ACCEPTED` |
| `PM-15` | LOW *(confirmed)* | No | Setup and reference docs still described earlier stages | **Batch 3** | `ACCEPTED` |

---

## 3. Detailed Finding Ledger (`PM-01` – `PM-15`)

### Batch 1 — `ACCEPTED` *(subject to independent re-audit)*

#### `PM-12` — Test database isolation
- **Original severity / class:** MEDIUM · Confirmed by source.
- **Root cause:** Suite launchers checked env-var presence only, and `assertSafeLocalResetUrl` accepted `placemd_dev` as well as `placemd_test` without verifying server version or `current_database()`.
- **Implemented correction:** Added centralized fail-closed preflight [test-db-guard.ts](../packages/db/src/test-db-guard.ts) enforcing loopback-only (unless strict `CI=true` + `PLACEMD_ALLOW_CI_TEST_DB=1` + `*_test`), explicit port `5433` (rejects `5432`), database `placemd_test` (rejects `placemd_dev`/templates/`postgres`), zero query/fragment overrides, matching roles/endpoints, and read-only server probe (`current_database()`, `current_user`, PG major `18`, `transaction_read_only='on'`) before any DDL/seed/reset.
- **Changed files:** `packages/db/src/test-db-guard.ts`, `packages/db/src/index.ts`, `packages/db/src/index.test.ts`, `packages/db/scripts/run-integration.mjs`, `apps/api/scripts/run-security.mjs`, `packages/db/src/integration.test.ts`, all 4 `apps/api/**/*-http.integration.test.ts`.
- **Migrations:** None.
- **Regression evidence:** `packages/db/src/index.test.ts` (**6/6 PASS**); every `test:integration` and `test:security` execution prints verified preflight (`db=placemd_test port=5433 roles=portal_migrator,portal_app,portal_worker,portal_readonly_audit`).
- **Remaining limitations:** Remote disposable CI container execution has not been dispatched yet on GitHub Actions (no remote configured).
- **Status:** `ACCEPTED` *(re-audit pending)*.

#### `PM-13` — Clean CI build ordering
- **Original severity / class:** MEDIUM · Confirmed by source and resolver simulation.
- **Root cause:** `.github/workflows/ci.yml` executed `typecheck` and `test` before building `@placemd/contracts` and `@placemd/db`, whose package exports resolve to ignored `dist/` outputs.
- **Implemented correction:** Reordered `.github/workflows/ci.yml` to run ordered `pnpm build` before `typecheck`, `lint`, `test`, and `verify:artifacts`.
- **Changed files:** `.github/workflows/ci.yml`.
- **Migrations:** None.
- **Regression evidence:** Clean-checkout reproduction with zero pre-existing `dist/` (`PRE_COPY_DIST_DIRS=0`, `pnpm install --frozen-lockfile --prefer-offline`, ordered `build` → `typecheck` → `lint` → `test` → `verify:artifacts`) passed (**`PM15_CLEAN_CHECKOUT_OK=1`**).
- **Remaining limitations:** Verified via local disposable clean copy only — remote GitHub Actions has not been run.
- **Status:** `ACCEPTED` *(re-audit pending)*.

#### `PM-04` — Migration generation baseline
- **Original severity / class:** MEDIUM · Confirmed by metadata drift (`0005` last snapshot).
- **Root cause:** Hand-authored SQL migrations `0006–0010` lacked matching Drizzle snapshots, leaving `meta/0005_snapshot.json` stale.
- **Implemented correction:** Reconciled `packages/db/drizzle/meta/0010_snapshot.json` to match `0000–0010` and adopted the hybrid Drizzle + SQL convention (generate schema DDL via `drizzle-kit generate`, keep applied SQL hashes untouched, chain `_journal.json` + snapshots for companion trigger SQL migrations).
- **Changed files:** `packages/db/drizzle/meta/0010_snapshot.json`, `packages/db/drizzle/meta/0011_snapshot.json`, `packages/db/drizzle/meta/0012_snapshot.json`, `packages/db/drizzle/meta/_journal.json`, `docs/DATABASE.md`.
- **Migrations:** Baseline reconciled at `0010`; subsequent `0011–0013` cleanly chained (`0000–0012` SQL hashes untouched).
- **Regression evidence:** `drizzle-kit generate` after `0013` outputs **`No schema changes, nothing to migrate`**. All `14/14` ledger hashes verified byte-for-byte on both `placemd_test` and `placemd_dev`.
- **Remaining limitations:** Drizzle Kit emitted `ADD FOREIGN KEY` before `ADD UNIQUE` in `0013` (manually reordered before applying; generated SQL should always be inspected before deploy).
- **Status:** `ACCEPTED` *(re-audit pending)*.

#### `PM-08` — Stale academic correction recovery *(Stage 5 blocker)*
- **Original severity / class:** **HIGH** · Confirmed by source and deployed DB guards.
- **Root cause:** Approving two corrections at one register revision left the second permanently blocked (`REGISTER_STATE_CHANGED`) with no allowed exit transition and an active-field lock preventing replacement submission.
- **Implemented correction:** Added `SUPERSEDED_STALE` status, `superseded_by_user_id` / `superseded_reason` / `superseded_at` / `superseded_by_correction_id` columns, updated `app.guard_academic_correction_request()` (locking terminal rows, forbidding self-supersede `42501`), and added `POST /api/records/review/corrections/:id/resolve-stale` (`CLOSE_STALE` / `REISSUE_PENDING_APPROVAL`, storing replacement ID atomically in `audit_events.metadata_redacted.replacement_correction_id` and surfacing authoritative replacement status in `student-records-page.tsx`).
- **Changed files:** `packages/db/src/schema/common.ts`, `packages/db/src/schema/records.ts`, `packages/contracts/src/records.ts`, `apps/api/src/records/records.controller.ts`, `apps/api/src/records/records.service.ts`, `apps/web/src/pages/admin-corrections-page.tsx`, `apps/web/src/pages/student-records-page.tsx`, `apps/api/src/records/records-http.integration.test.ts`, `apps/web/src/pages/records-pages.test.tsx`.
- **Migrations:** `0011_batch1_correction_recovery_scale_contact.sql`, `0012_correction_stale_recovery_triggers.sql`.
- **Regression evidence:** `recovers stale approved corrections via audited close/reissue & enforces self-supersede ban (PM-08)` (**PASS** in `records-http.integration.test.ts`); RTL test verifying duplicate-request advice suppression (**PASS**).
- **Remaining limitations:** Broader bulk academic sync conflict handling remains deferred to Task `5.2` (`PM-14`).
- **Status:** `ACCEPTED` *(re-audit pending)*.

#### `PM-09` — Academic score scale fidelity *(Stage 5 blocker)*
- **Original severity / class:** **HIGH** · Confirmed by source and formatter execution.
- **Root cause:** Old and live academic scores lacked independent scale metadata; review UI rendered all three values with the proposed scale.
- **Implemented correction:** Persisted `current_value_scale_snapshot` (locked immutable by `0012` trigger), projected independent `currentLiveScoreScale` and `scoreScale`, rendered `null` historical scales honestly as `(scale unknown)`, and compared `(value, scale)` together on submission.
- **Changed files:** `packages/db/src/schema/records.ts`, `packages/contracts/src/records.ts`, `packages/contracts/src/records.test.ts`, `apps/api/src/records/records.service.ts`, `apps/web/src/pages/admin-corrections-page.tsx`, `apps/web/src/pages/student-records-page.tsx`, `apps/web/src/pages/records-pages.test.tsx`, `apps/api/src/records/records-http.integration.test.ts`.
- **Migrations:** `0011_batch1_correction_recovery_scale_contact.sql`, `0012_correction_stale_recovery_triggers.sql`.
- **Regression evidence:** `contracts` (`records.test.ts` `5/5`), `records-pages.test.tsx` (`5/5`), and `records-http.integration.test.ts` (`7/7`) **PASS**.
- **Remaining limitations:** Legacy records predating scale capture intentionally display `(scale unknown)` rather than guessing a unit.
- **Status:** `ACCEPTED` *(re-audit pending)*.

#### `PM-10` — Contact correction & registration concurrency
- **Original severity / class:** MEDIUM · Confirmed by source.
- **Root cause:** Season Registration drafts/submissions and contact corrections updated `student_profiles.{personal_email, contact_number}` using separate version tokens.
- **Implemented correction:** Added `student_profiles.contact_revision` (incremented only when contact fields change) and `academic_correction_requests.source_contact_revision`, coordinated with `season_memberships.version` under consistent `season_memberships -> student_profiles` lock ordering. Batch 2 visual refinement clarified UI labels to `At Request (Contact Rev X · Reg Rev Y)` / `Current Live (Contact Rev X · Reg Rev Y)`.
- **Changed files:** `packages/db/src/schema/records.ts`, `apps/api/src/registrations/registrations.service.ts`, `apps/api/src/records/records.service.ts`, `apps/web/src/pages/admin-corrections-page.tsx`, `apps/api/src/records/records-http.integration.test.ts`, `docs/ACCESS_CONTROL.md`.
- **Migrations:** `0011_batch1_correction_recovery_scale_contact.sql`, `0012_correction_stale_recovery_triggers.sql`.
- **Regression evidence:** `records-http.integration.test.ts` (`7/7`) and `registration-http.integration.test.ts` (`4/4`) **PASS**; Batch 2 screenshot `admin-contact-revision-clarified-s08.png` verified.
- **Remaining limitations:** Institutional policy on post-registration contact ownership remains open under `Q03`.
- **Status:** `ACCEPTED` *(re-audit pending)*.

---

### Batch 2 — `ACCEPTED` *(subject to independent re-audit)*

#### `PM-01` — Development authentication isolation
- **Original severity / class:** MEDIUM · Confirmed by source.
- **Root cause:** `ENABLE_DEV_AUTH=true` blocked staging/production, but `API_HOST`, `WEB_ORIGIN`/`ALLOWED_ORIGINS`, and Vite dev proxy lacked explicit loopback invariants.
- **Implemented correction:** Added `isLoopbackHost()` + `apiHost` enforcement inside `assertSafeDevAuth()` (`packages/contracts/src/auth.ts`), loopback origin enforcement in `loadApiEnv()` (`apps/api/src/env.ts`), and `allowedHosts: ['127.0.0.1', 'localhost']` + `assertLoopbackDevProxyTarget()` in `apps/web/vite.config.ts`.
- **Changed files:** `packages/contracts/src/auth.ts`, `apps/api/src/env.ts`, `apps/web/vite.config.ts`, `apps/api/src/auth/access-unit.test.ts`.
- **Migrations:** None.
- **Regression evidence:** `access-unit.test.ts` (`PM-01` **PASS**), `verify:artifacts` (`api_guards_verified=5`).
- **Remaining limitations:** Production reverse-proxy/ingress and rate limiting remain scheduled for `Task 9.2`.
- **Status:** `ACCEPTED` *(re-audit pending)*.

#### `PM-02` — Private-response caching protection
- **Original severity / class:** MEDIUM · Confirmed by source.
- **Root cause:** Individual controllers duplicated `@Header()` decorators while auth/access routes and error responses lacked explicit `private, no-store` headers.
- **Implemented correction:** Centralized Fastify `onSend` hook in `apps/api/src/auth/cache-policy.ts` applying `Cache-Control: private, no-store, max-age=0`, `Pragma: no-cache`, `Expires: 0`, and merged `Vary: ..., Cookie` across all `/api/*` routes (incl. error responses) except `/api/health/*` and `/api/auth/oidc/status`; added `cache: 'no-store'` in `apps/web/src/lib/api.ts`; removed duplicate controller `@Header()` decorators.
- **Changed files:** `apps/api/src/auth/cache-policy.ts`, `apps/api/src/main.ts`, `apps/api/src/records/records.controller.ts`, `apps/api/src/registrations/registrations.controller.ts`, `apps/api/src/resumes/resumes.controller.ts`, `apps/web/src/lib/api.ts`, `apps/api/src/auth/access-unit.test.ts`, all 4 `*-http.integration.test.ts`.
- **Migrations:** None.
- **Regression evidence:** Unit + HTTP `PM-02` tests (**PASS**); live `http://127.0.0.1:5173/api/auth/session` returned `401` with `Cache-Control: private, no-store, max-age=0` and `Vary: Origin, Cookie`.
- **Remaining limitations:** Reverse-proxy header overrides must be re-verified in `Task 9.2`.
- **Status:** `ACCEPTED` *(re-audit pending)*.

#### `PM-03` — Durable sanitized denial audit events
- **Original severity / class:** MEDIUM · Confirmed by source.
- **Root cause:** Eight denial branches inserted into `audit_events` inside a Drizzle transaction and immediately threw, rolling back the audit row; unknown FK refs could also trigger `23503`.
- **Implemented correction:** Added `apps/api/src/auth/denial-audit.ts` (`DenialWithAuditError`, `runWithDenialAudit`, `writeDenialAuditSafely` with `23503` nullable-FK fallback setting `unresolved_refs: true` and fail-closed `AUDIT_PERSISTENCE_FAILED` diagnostic on DB outage); updated all 8 branches across `authorization`, `session`, `records`, `registrations`, and `resumes` services.
- **Changed files:** `apps/api/src/auth/denial-audit.ts`, `apps/api/src/auth/authorization.service.ts`, `apps/api/src/auth/session.service.ts`, `apps/api/src/records/records.service.ts`, `apps/api/src/registrations/registrations.service.ts`, `apps/api/src/resumes/resumes.service.ts`, `apps/api/src/auth/access-unit.test.ts`, `apps/api/src/auth/access-http.integration.test.ts`.
- **Migrations:** None.
- **Regression evidence:** `access-unit.test.ts` + `access-http.integration.test.ts` (`9/9` **PASS**, confirming exactly 1 persisted row per `requestId` plus `23503` fallback).
- **Remaining limitations:** Full DB outage still blocks denials fail-closed (`403`) while emitting sanitized server stderr logs only.
- **Status:** `ACCEPTED` *(re-audit pending)*.

#### `PM-11` — Centralized reliable sign-out *(minor wording refined in Batch 3)*
- **Original severity / class:** MEDIUM · Confirmed by source.
- **Root cause:** All four authenticated pages navigated to `/` inside `finally`, hiding failed server-side logouts.
- **Implemented correction:** Added `useSignOut` (`apps/web/src/components/auth/use-sign-out.tsx`) and `SignOutStatusScreen` (`apps/web/src/components/auth/sign-out-status-screen.tsx`) wired into `PortalShell` and all 4 authenticated pages (hiding private UI immediately, single-flight guard, distinct `401` expired redirect, failure retry screen, bfcache `pageshow` reload). **Batch 3 wording refinement:** replaced the shared-computer notice so it never implies closing the browser guarantees revocation (*"Your session may still be active. Private information is hidden on this screen. Reconnect and retry sign-out before leaving this computer. If you cannot reconnect, contact the administrator for assistance."*).
- **Changed files:** `apps/web/src/components/auth/use-sign-out.tsx`, `apps/web/src/components/auth/sign-out-status-screen.tsx`, `apps/web/src/components/auth/use-sign-out.test.tsx`, `apps/web/src/components/layout/portal-shell.tsx`, `apps/web/src/pages/{login,student-registration,student-records,student-resumes,admin-corrections}-page.tsx`, `docs/ACCESS_CONTROL.md`.
- **Migrations:** None.
- **Regression evidence:** `use-sign-out.test.tsx` (**4/4 PASS**, asserting revised wording and absence of `close all browser`); live CDP verification on `placemd_dev` (`desktop` `1440×900` + `mobile` `375×812`, `diff=0`, `privateHidden=true`, `mentionsCloseBrowser=false`, `mentionsContactAdmin=true`, `console_errors=0`, clean retry redirect to `/`).
- **Remaining limitations:** Disconnected clients cannot force server-side revocation until reconnected or revoked by an administrator.
- **Status:** `ACCEPTED` *(owner accepted; Batch 3 minor wording update accepted; independent re-audit pending)*.

#### `PM-07` — Permission revocation concurrency *(originally unconfirmed risk → CONFIRMED & REMEDIATED)*
- **Original severity / class:** MEDIUM RISK (originally unconfirmed; excluded from initial 14 confirmed findings) · **Empirically confirmed on PG 18 and fixed in Batch 2.**
- **Pre-fix investigation evidence:** Deterministic two-connection `pg_locks` (`granted=false`) probe on `placemd_test` confirmed `PM07_UNLOCKED_RESULT confirmed=true status=REJECTED revoked_at=2026-12-21T04:37:27.760Z reviewed_at=2026-12-21T04:37:27.769Z` (+9 ms **after** revocation committed).
- **Root cause:** Unlocked `SELECT ... FROM app.user_role_assignments WHERE ... AND revoked_at IS NULL` allowed concurrent revocation to commit while the mutating transaction waited on a business row lock.
- **Implemented correction:** Consistent lock hierarchy locking `user_role_assignments` **FIRST**: `.for('share')` on sensitive mutations & `switchRoleContext` (parallel-friendly) and `.for('update')` inside `revokeRoleAssignment`.
- **Changed files:** `apps/api/src/auth/authorization.service.ts`, `apps/api/src/auth/session.service.ts`, `apps/api/src/records/records.service.ts`, `apps/api/src/registrations/registrations.service.ts`, `apps/api/src/resumes/resumes.service.ts`, `apps/api/src/auth/access-http.integration.test.ts`, `docs/ACCESS_CONTROL.md`.
- **Migrations:** None.
- **Regression evidence:** `serializes sensitive writes against role-grant revocation in both orderings without deadlocks (PM-07)` (**PASS** inside `access-http.integration.test.ts` `9/9`).
- **Remaining limitations:** DB serialization does not define institutional governance for retroactively reviewing actions committed prior to revocation.
- **Status:** `ACCEPTED` *(re-audit pending)*.

---

### Batch 3 — `ACCEPTED` *(owner accepted; independent re-audit pending)*

#### `PM-05` — Roster provenance and role consistency
- **Original severity / class:** MEDIUM · Confirmed by schema and live PG 18 catalog inspection (`roster_revisions_source_handoff_run_id_eligibility_handoff_runs` single-column FK only).
- **Root cause:** `roster_revisions.source_handoff_run_id` referenced only `eligibility_handoff_runs(id)`, permitting a roster revision to point to a handoff run belonging to a different role, drive, or season.
- **Implemented correction:** Added `UNIQUE (season_id, drive_role_id, id)` (`uq_handoff_runs_season_role_id`) on `app.eligibility_handoff_runs` and replaced the single-column FK on `app.roster_revisions` with composite `fk_roster_revisions_source_handoff_role` (`FOREIGN KEY (season_id, drive_role_id, source_handoff_run_id) REFERENCES eligibility_handoff_runs (season_id, drive_role_id, id) ON DELETE RESTRICT`). Legitimately nullable `source_handoff_run_id` passes under PostgreSQL `MATCH SIMPLE`. Reordered generated statements in `0013` so `ADD CONSTRAINT UNIQUE` precedes `ADD CONSTRAINT FOREIGN KEY`. Preflighted both `placemd_dev` and `placemd_test` (`mismatched=0`) before applying forward migration. Documented Stage `5.2` transactional approval/freshness/scope/COI checks in `MASTER_DEVELOPMENT_PLAN.md` (`5.2`) and `docs/DATABASE.md` without prematurely implementing Stage `5`.
- **Changed files:** `packages/db/src/schema/eligibility.ts`, `packages/db/drizzle/0013_roster_provenance_composite_fk.sql`, `packages/db/drizzle/meta/0013_snapshot.json`, `packages/db/drizzle/meta/_journal.json`, `packages/db/src/integration.test.ts`, `MASTER_DEVELOPMENT_PLAN.md`, `docs/DATABASE.md`.
- **Migrations:** `0013_roster_provenance_composite_fk.sql` (`0000–0012` SQL files and hashes untouched; post-`0013` `drizzle-kit generate` reports no schema changes).
- **Regression evidence:**
  - `packages/db/src/integration.test.ts` `PM-05` test (**PASS**): (1) matching run & role accepted and finalized, (2) different role same drive rejected (`23503`), (3) different drive rejected (`23503`), (4) different season rejected (`23503`), (5) `NULL` source accepted, (6) finalized member insert (`55000`), unfinalize (`55000`), and `portal_app` source mutation (`42501`) rejected, (7) referenced handoff run delete (`23001` `RESTRICT`), revision delete (`55000`), and member row count (`1`) preserved.
  - Populated `0012 -> 0013` upgrade probe on isolated `placemd_test`: **`UPGRADE_PROBE_OK`** (preserved valid matching + `NULL`-source finalized revisions, both constraints active, `14/14` hashes matched).
  - Forward upgrade on `placemd_dev`: **`DEV_FORWARD_UPGRADE_OK`** (`14/14` hashes, `mismatched=0`, all `18` memberships / `12` corrections / `19` resume versions / `1` roster revision preserved).
- **Remaining limitations:** No Stage `5.2` API writer exists yet; transactional handoff-run approval status, freshness, scope, and COI validation must be implemented when Task `5.2` starts.
- **Status:** `ACCEPTED` *(owner accepted; independent re-audit pending)*.

#### `PM-06` — Fresh database resume history initialization
- **Original severity / class:** MEDIUM · Confirmed by live PG 18 inspection (`placemd_test` seeded after `0010` had `missing_history: 12` out of `15` non-null URLs; `placemd_dev` already had `missing_history: 0`).
- **Root cause:** `0010`'s backfill ran before `seed.ts` inserted memberships on fresh DBs, so `seed.ts` populated `current_resume_url` with zero `resume_link_versions` rows; `seed-local-review-demo.ts` also updated `current_resume_url` without incrementing `season_memberships.version` or verifying baseline `change_source`.
- **Implemented correction:**
  - Updated `packages/db/src/seed.ts` to insert `v1` `resume_link_versions` (`SEED_BACKFILL`, `classifyResumeLink()`, `createdAt: membership.registeredAt ?? effectiveAt`) atomically inside the same transaction whenever a seeded membership has a non-null `current_resume_url` and `0` history rows (never clobbering existing history or user edits, never touching `null` links).
  - Updated `packages/db/src/seed-local-review-demo.ts` to lock target memberships `FOR UPDATE`, verify baseline `versionNumber === 1`, exact baseline URL, and `changeSource === 'SEED_BACKFILL'` before upgrading recognized synthetic fixtures (`S01`, `S03`, `S04`), and atomically increment `season_memberships.version` whenever changing `current_resume_url`.
- **Changed files:** `packages/db/src/seed.ts`, `packages/db/src/seed-local-review-demo.ts`, `packages/db/src/integration.test.ts`.
- **Migrations:** None.
- **Regression evidence:**
  - `packages/db/src/integration.test.ts` `PM-06` test (**PASS**): fresh `seedDemoData` (`USR-S01..S12` all have `v1` `SEED_BACKFILL` matching `current_resume_url`, `DIRECT_PDF_URL`, `registeredAt`), manual edit on `USR-S02` + immutable receipt snapshot preserved across repeated seeds, `seedLocalReviewDemoFixtures` upgrades `S01`/`S03`/`S04` cleanly to `v2` bumping `version` `1 -> 2` with zero duplicates on repeat runs, `application_versions` snapshot stays at `s01-a.pdf` after profile advances to `v3`, and empty resume member (`USR-PM06-EMPTY`) stays `null` with `0` rows.
  - Pre-`PM-06` upgraded fixture probe on isolated `placemd_test`: **`UPGRADE_PROBE_OK`** (`s01Check`: `version=1`, `ver_cnt=1`, `src='SEED_BACKFILL'`).
  - Fresh `seed.ts` + `seedLocalReviewDemoFixtures`: **`FRESH_SEED_PLUS_REVIEW_SNAPSHOT_OK {"submitted_resume_url":"https://demo.invalid/resumes/s01-a.pdf"}`**.
- **Remaining limitations:** Existing `placemd_dev` rows created before `PM-06` were intentionally not overwritten or re-seeded; `USR-S03` (`version=2`, `ver_cnt=3`), `USR-S13MT` (`null`, `0`), and `USR-S15VF` (`null`, `0`) remain preserved.
- **Status:** `ACCEPTED` *(owner accepted; independent re-audit pending)*.

#### `PM-14` — Bulk academic synchronization scope consistency
- **Original severity / class:** LOW · Confirmed by source (`MASTER_DEVELOPMENT_PLAN.md:297,319–323,681` and `docs/WORKFLOWS.md:33,83,91,114`).
- **Root cause:** Task `4.3`'s original description and `WORKFLOWS.md` still assigned bulk verified academic sync to `4.3`, whereas the accepted `4.3` row deferred it to `5.2` and `5.2` described eligibility roster uploads only.
- **Implemented correction:** Aligned `MASTER_DEVELOPMENT_PLAN.md` (`4.3`, `5.2`, Section 14 rows) and `docs/WORKFLOWS.md` (lines 3, 33, 83, 91, 114) and `docs/DATABASE.md` (`records.ts` row) to clearly separate (1) individual academic/contact corrections implemented in `4.3`, (2) bulk verified academic register synchronization deferred to `5.2` (tracing preview/validation, field authority, conflict detection against pending corrections, self-impact quarantine, affected-drive identification, historical preservation, official register reconciliation, and auditability), and (3) eligibility roster imports / PlaceD handoff (`5.2`). Preserved the `40`-task denominator (`20/40`, `50.0%`), `5/10` stages completed, Stage `5` `NOT STARTED`, and all `Q01–Q19` pending. Flagged explicitly that separating bulk academic sync into a standalone sub-task would require owner approval.
- **Changed files:** `MASTER_DEVELOPMENT_PLAN.md`, `docs/WORKFLOWS.md`, `docs/DATABASE.md`.
- **Migrations:** None.
- **Regression evidence:** Static cross-document audit confirmed zero remaining references assigning bulk academic sync to `4.3`, all deferred safeguards traceable under `5.2`, and `40`-task count / `20/40` progress unchanged.
- **Remaining limitations:** Task `5.2` remains `NOT STARTED`; project owner may optionally split `5.2` into two sub-tasks before Stage `5` kickoff if desired.
- **Status:** `ACCEPTED` *(owner accepted; independent re-audit pending)*.

#### `PM-15` — Setup and reference documentation accuracy
- **Original severity / class:** LOW · Confirmed by source (`README.md`, `docs/DATABASE.md`, `docs/ACCESS_CONTROL.md`, `docs/UI_FOUNDATION.md`, `docs/WORKFLOWS.md`, `docs/DEMO_CASES.md`, `docs/DESIGN_CONCEPTS.md`, `docs/PLACED_HANDOFF.md`).
- **Root cause:** `README.md` stopped at the Task `3.2` shell without build-first, migrate, seed, optional review fixture, or `/__dev/signin` steps; `docs/DATABASE.md` said `34` domain tables and `OTHER_HTTPS_URL` (actual SQL/contract enum is `OTHER_HTTPS_LINK`) and stopped at `0012`; multiple docs retained outdated `READY FOR REVIEW` headers.
- **Implemented correction:**
  - Rewrote `README.md` with exact ordered clean setup (`Copy-Item .env.example .env` → `pnpm install --frozen-lockfile` → `pnpm build` → `pnpm db:up` → `db:migrate` → `db:seed` → optional `seed-local-review-demo.js` → `typecheck`/`lint`/`test`/`verify:artifacts` → `test:integration`/`test:security` → `ENABLE_DEV_AUTH=true` local dev servers + `/__dev/signin` + `/__dev/components`), explicit `placemd_dev` vs `placemd_test` (`5433`) vs host PG 19 (`5432`) table, and security env-var reference (zero credentials).
  - Updated `.env.example` with non-secret comments/defaults for `ALLOWED_ORIGINS`, `ENABLE_DEV_AUTH`, `COOKIE_SECURE`, `SESSION_TTL_SECONDS`, `SESSION_CSRF_SECRET`, and `VITE_API_PROXY_TARGET`.
  - Updated `docs/DATABASE.md` to **`35` domain tables** (`36` base incl. `app.__drizzle_migrations`, `3` views, `13` `pgboss` tables, `3` queues), `OTHER_HTTPS_LINK`, `resume_link_versions` + `roster_revisions` provenance in Mermaid ERD, migration **`0013`**, and `PM-06`/`PM-14`/`PM-05` Stage `5.2` notes.
  - Replaced outdated `READY FOR REVIEW` status headers across `docs/DATABASE.md`, `docs/ACCESS_CONTROL.md`, `docs/UI_FOUNDATION.md`, `docs/WORKFLOWS.md`, `docs/DEMO_CASES.md`, `docs/DESIGN_CONCEPTS.md`, and `docs/PLACED_HANDOFF.md` to point authoritatively to `MASTER_DEVELOPMENT_PLAN.md`.
- **Changed files:** `README.md`, `.env.example`, `docs/DATABASE.md`, `docs/ACCESS_CONTROL.md`, `docs/UI_FOUNDATION.md`, `docs/WORKFLOWS.md`, `docs/DEMO_CASES.md`, `docs/DESIGN_CONCEPTS.md`, `docs/PLACED_HANDOFF.md`.
- **Migrations:** None.
- **Regression evidence:** Disposable clean-checkout copy (`PRE_COPY_DIST_DIRS=0`, excluded `node_modules`/`dist`/`.git`/`screenshots`/`local-data`/`.private-sourcemaps`/`.env`) followed updated `README.md` (`pnpm install --frozen-lockfile --prefer-offline` → `pnpm build` → `pnpm typecheck` → `pnpm lint` → `pnpm test` `56/56` → `pnpm verify:artifacts`) and passed (**`PM15_CLEAN_CHECKOUT_OK=1`**); verified zero occurrences of `OTHER_HTTPS_URL` across `docs/` and accurate live DB counts on `placemd_dev`.
- **Remaining limitations:** Local clean-copy verification only (remote GitHub Actions CI not dispatched; no remote configured).
- **Status:** `ACCEPTED` *(owner accepted; independent re-audit pending)*.

---

## 4. Cumulative Verification Evidence (Post-Batch 3)

| Check | Result |
|---|---|
| `pnpm build` (`contracts`, `db` → `api`, `worker`, `web`) | **PASS** |
| `pnpm typecheck` (`5/5` workspaces) | **PASS** |
| `pnpm lint` (`eslint apps packages`) | **PASS** (`0` errors, `0` warnings) |
| `pnpm verify:artifacts` | **PASS** (`public_files=54, public_maps=0, leaks=0, api_guards_verified=5`) |
| `pnpm test` (unit + RTL) | **PASS** (`56/56`: `contracts` `14`, `db` `6`, `worker` `2`, `api` `11`, `web` `23`) |
| `pnpm test:integration` (fresh `placemd_test`, `0000–0013`, `PM-12` preflight) | **PASS** (`11/11`, incl. `PM-05` & `PM-06`) |
| `pnpm test:security` (fresh `placemd_test`, `0000–0013`, `PM-12` preflight) | **PASS** (`24/24`: `registration` `4`, `access` `9`, `resumes` `4`, `records` `7`) |
| Populated `0012 -> 0013` + pre-`PM-06` upgrade probe (`placemd_test`) | **PASS** (`UPGRADE_PROBE_OK`, `14/14` hashes, valid + `NULL` rows preserved, `v1` `SEED_BACKFILL` created) |
| Fresh `seed.ts` + `seedLocalReviewDemoFixtures` snapshot check | **PASS** (`APP-DEV-S01-01` captured `https://demo.invalid/resumes/s01-a.pdf`) |
| `drizzle-kit generate` no-op check (post-`0013`) | **PASS** (`No schema changes, nothing to migrate`) |
| Clean-checkout disposable copy reproduction (`README.md`) | **PASS** (`PRE_COPY_DIST_DIRS=0`, `PM15_CLEAN_CHECKOUT_OK=1`) |
| `placemd_dev` forward upgrade (`0012 -> 0013`, NO reset) | **PASS** (`14/14` hashes, `mismatched=0`, `3` seasons, `18` memberships, `12` corrections, `19` resume versions, `USR-S03` intact) |
| Live services (`127.0.0.1`) | **PASS** (`5173/api/health/ready` → `200`; `/api/auth/session` → `401` `private, no-store, max-age=0`, `Vary: Origin, Cookie`; Mailpit `8025` → `200`) |
| Batch 3 screenshots (`screenshots/midpoint-audit/batch-03/`) | **PASS** (`0` console errors, `diff=0` overflow, `privateHidden=true`, `mentionsCloseBrowser=false`, `mentionsContactAdmin=true`) |

### Batch 3 Screenshots (`screenshots/midpoint-audit/batch-03/`, live `placemd_dev`)
- Desktop revised sign-out warning (`1440×900`): [sign-out-failure-retry-wording-desktop.png](../screenshots/midpoint-audit/batch-03/desktop/sign-out-failure-retry-wording-desktop.png)
- Mobile revised sign-out warning (`375×812`): [sign-out-failure-retry-wording-mobile.png](../screenshots/midpoint-audit/batch-03/mobile/sign-out-failure-retry-wording-mobile.png)

*(Earlier Batch 2 screenshots remain preserved under `screenshots/midpoint-audit/batch-02/`.)*

---

## 5. Open Institutional Decisions, Deferred Hardening & Known Limitations

- **Open institutional decisions (`Q01–Q19`, all `PENDING CONFIRMATION`):** Zero institutional policy questions were finalized during remediation. Key dependencies remain open (withdrawal lock `Q01`, delegation `Q02`, authoritative fields/contact ownership `Q03`, post-apply eligibility/late changes `Q04`, multi-role rule `Q05`, deadline edits `Q06`, partial/corrected round results `Q07`/`Q18`, offer recognition `Q08`, SSO/hosting/relay `Q09`, support channel `Q10`, compensation policy `Q11`, cohort binding `Q12`, dual-role drive COI scope `Q13`, immutable PDF storage `Q14`, revalidation `Q15`, amendments `Q16`, schedules `Q17`, rollover `Q19`).
- **Deferred engineering hardening (scheduled roadmap stages):**
  - `Task 5.2`: transactional handoff-run approval/freshness/scope/COI checks (`PM-05`), hardened `.xlsx` ingestion, and deferred bulk verified academic register sync (`PM-14`).
  - `Task 5.4` / `7.3`: durable worker/Mailpit delivery, retries, throttling, and reconciliation (`UNCERTAIN_NEEDS_RECONCILE`).
  - `Stages 5–7`: server-side pagination, filtered/debounced queries, and batched lookups for large cohorts (`admin` queue currently sorts in memory for the demo cohort).
  - `Task 8.2` / `docs/USER_REVIEW.md` §5: real human usability sessions (`U-01`–`U-04`), formal screen-reader, contrast, keyboard, and zoom/reflow verification (**no WCAG compliance claimed**).
  - `Task 8.3`: backup/PITR rehearsal, disaster recovery, and optional defense-in-depth PostgreSQL RLS.
  - `Task 9.2`: real institutional SSO (`openid-client` v6 with JWKS/PKCE/state/nonce), reverse-proxy cache/header verification, rate limiting, `trustProxy` allowlist, and log-redaction sentinel verification.
  - **Dependency advisory (tracked):** dev-only moderate `GHSA-67mh-4wv8-2f99` via `drizzle-kit` / `esbuild@0.18.20` (`pnpm audit --prod`: `0` vulnerabilities).
- **Bundle note:** Vite warns about main JS chunk size (`> 500 kB` uncompressed; monitor before adding eager Stage `5–7` routes).
- **Re-audit separation:** Implementation of all `15/15` confirmed findings is complete and **accepted by the project owner** across Batches 1–3, but **no independent technical re-audit verdict is claimed here**. Stage `5` remains unstarted until the independent re-audit and explicit owner start authorization.
