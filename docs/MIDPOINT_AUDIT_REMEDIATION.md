# PlaceMD — Midpoint Audit Remediation Log (`v0.4-midpoint-audit`)

> **Baseline:** Branch `main` · Commit `57a1c7fece94dbd710f1cefc0cc4f2833369cce3` · Tag `v0.4-midpoint-audit` (`0` remotes configured)
>
> **Source Audit:** `C:\Users\hp\Desktop\PlaceMD_Audit\PLACEMD_MIDPOINT_AUDIT.md` (`AUDIT_EVIDENCE.md`) — 20 Dec 2026 *(untouched)*
>
> **Verdict at Baseline:** `NOT READY — BLOCKING FINDINGS EXIST` (`0` Critical, `2` High, `10` Medium, `2` Low + `1` unconfirmed risk `PM-07` — subsequently confirmed and remediated in Batch 2)
>
> **Roadmap Progress (unchanged):** `20/40` tasks completed (`50.0%`), `5/10` stages completed (Stages `0–4`). Stage `5` **not started**. All `Q01–Q19` remain **`PENDING CONFIRMATION`**. PlaceD remains strictly separate.
>
> **Remediation Status (Batches 1–3, at `v0.4.1-midpoint-remediated`):** **Batch 1** (`6/15`) — **`ACCEPTED`** · **Batch 2** (`5/15`, incl. confirmed **`PM-07`**) — **`ACCEPTED`** · **Batch 3** (`4/15` + minor sign-out wording fix) — **`ACCEPTED`**
>
> **Independent GPT-6.3 Re-Audit (`21 Dec 2026`, `v0.4.1-midpoint-remediated` at `735d9a9faf5671e2b9ce96736930d6c473b561fa`):** **`READY WITH NON-BLOCKING CONDITIONS`** (`11` `VERIFIED RESOLVED`, `4` `PARTIALLY RESOLVED` [`PM-07`, `PM-10`, `PM-11`, `PM-15`], `0` unresolved, `0` unverifiable, `91/91` independently executed tests passed, both original `HIGH` blockers resolved, `6` residual items `RA-01`–`RA-06`, `0` Stage `5` blockers). Source: `C:\Users\hp\Desktop\PlaceMD_Reaudit\PLACEMD_MIDPOINT_REAUDIT.md` *(untouched)*.
>
> **Final Independent Verification (`21 Dec 2026`, GPT-6.3 Astra — `RA02_FINAL_VERIFICATION.md`):** **`READY FOR LOCAL GIT CHECKPOINT`** — previous checkpoint hold lifted; `RA-01`, `RA-02` (incl. overlapping queue-response race), `RA-03` **VERIFIED RESOLVED**, `RA-04` **VERIFIED RESOLVED** within tested scope, `RA-05` setup verified (packaged in `v0.4.2-midpoint-verified`), `RA-06` accepted deferral to Tasks `8.3` / `9.2`.
>
> **Owner Acceptance & Readiness Boundary:** Project owner accepted midpoint remediation closure and authorized local checkpoint `v0.4.2-midpoint-verified` (`21 Dec 2026`). **Controlled synthetic local Stage `5`:** ready (awaiting explicit start approval). **Production readiness:** **NOT READY** (`RA-06`, `Q01–Q19`, `U-01`–`U-04`, formal accessibility audit, recovery rehearsals, and institutional SSO/email/hosting controls remain open).

---

## 1. Interruption Recovery Checkpoint

| Field | Value |
|---|---|
| Batch 1–3 status (Owner Acceptance) | **All 3 batches `ACCEPTED`** (`15/15` original confirmed findings, incl. empirically confirmed `PM-07`; committed at `v0.4.1-midpoint-remediated` / `735d9a9faf5671e2b9ce96736930d6c473b561fa`) |
| Independent Technical Verification | GPT-6.3 re-audit (`91/91`, `READY WITH NON-BLOCKING CONDITIONS`) → GPT-6.3 Astra verification (`100/100`) → Astra closure recheck (`105/105`, holding checkpoint on `RA-02` race) → **Astra `RA-02` final verification (`70/70` + Edge 159.0.4402.72, `READY FOR LOCAL GIT CHECKPOINT`, hold lifted)** |
| Owner Final Closure Acceptance | **Accepted 21 Dec 2026** (separate from independent technical verification); authorized local checkpoint commit & tag `v0.4.2-midpoint-verified` on `main`. |
| Readiness boundary | **Controlled synthetic local development (`Stage 5`):** ready (pending explicit start approval; Stage `5` unstarted, `20/40`, `50.0%`). **Production:** **NOT READY** (`RA-06`, `Q01–Q19`, `U-01`–`U-04`, formal AT/contrast audit, recovery rehearsals, institutional controls open). |
| Git policy | Local checkpoint only on `main` (`v0.4-midpoint-audit` at `57a1c7fece94dbd710f1cefc0cc4f2833369cce3` and `v0.4.1-midpoint-remediated` at `735d9a9faf5671e2b9ce96736930d6c473b561fa` preserved intact; `v0.4.2-midpoint-verified` created only after clean `git archive HEAD` check); zero remotes, zero pushes, parent Desktop repo untouched. |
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
---

## 6. Independent GPT-6.3 Re-Audit Verdict (`v0.4.1-midpoint-remediated`, Preserved Verbatim)

- **Source reports (read-only, untouched):** `C:\Users\hp\Desktop\PlaceMD_Reaudit\PLACEMD_MIDPOINT_REAUDIT.md`, `REAUDIT_FINDINGS.md`, `REAUDIT_EVIDENCE.md` (21 Dec 2026).
- **Reviewed checkpoint:** Branch `main` · Commit `735d9a9faf5671e2b9ce96736930d6c473b561fa` · Annotated tag `v0.4.1-midpoint-remediated` (`ae2a039276d6fd1a23f6a995f3dce04e14876f19`).
- **Independent verdict:** **`READY WITH NON-BLOCKING CONDITIONS`** (*"Stage 5 development can proceed with conditions."*).
- **Counts:** `11/15` original findings **`VERIFIED RESOLVED`** (`PM-01`, `PM-02`, `PM-03`, `PM-04`, `PM-05`, `PM-06`, `PM-08`, `PM-09`, `PM-12`, `PM-13`, `PM-14`), `4/15` **`PARTIALLY RESOLVED`** (`PM-07`, `PM-10`, `PM-11`, `PM-15`), `0` unresolved, `0` unverifiable, **`91/91`** independently executed automated tests passed, both original `HIGH` blockers resolved, **`0` Stage `5` blockers**, and `6` residual items (`RA-01`–`RA-06`: `3` MEDIUM, `2` LOW, `1` OBSERVATION).

---

## 7. Final Targeted Post-Reaudit Remediation (`RA-01` – `RA-06`)

> **Baseline:** Uncommitted working-tree edits on top of `735d9a9faf5671e2b9ce96736930d6c473b561fa` (`v0.4.1-midpoint-remediated`). **No schema/migration changes** (migrations remain `0000–0013`, `14` rows). **No commits, tags, remotes, or Stage `5` work performed.**

### Incremental Resume Checkpoint (`RA-01` – `RA-06`)

| Item | Severity | Code & Unit/RTL | Live PG 18 (`placemd_test`) | Real Browser / Rehearsal | Status |
|---|---|---|---|---|---|
| `RA-01` | LOW | Complete (`contracts` `15/15`) | **PASS** (`records-http` `9/9`) | N/A (API/contract) | `READY FOR REVIEW` |
| `RA-02` | MEDIUM | Complete (`records-pages` `7/7`) | **PASS** (`records-http` `371 ms`) | **PASS** (6 refreshed screenshots, read-only `placemd_dev`) | `READY FOR REVIEW` |
| `RA-03` | MEDIUM | Complete | **PASS** (`access-http` `327 ms`) | N/A (service concurrency) | `READY FOR REVIEW` |
| `RA-04` | MEDIUM | Complete (`use-sign-out` `6/6`) | N/A (client + existing session API) | **PASS** (2 real Chrome tabs, 7 screenshots, Scenarios 1–7) | `READY FOR REVIEW` |
| `RA-05` | LOW | Complete | N/A (docs + template) | **PASS** (disposable clean-checkout copy `CLEAN_CHECKOUT_RA_OK=1`) | `READY FOR REVIEW` |
| `RA-06` | OBSERVATION | Complete | **PASS** (`access-http` `43 ms`) | N/A (service/audit) | `READY FOR REVIEW` |

### `RA-01` — Semester score scale validation (`LOW`)
- **Independent finding:** Contradictory explicit scales (`CGPA_4`, `PERCENTAGE`) supplied on `semester_cgpa` were silently relabelled to `CGPA_10` without arithmetic (`packages/contracts/src/records.ts`).
- **Root cause:** `validateCorrectionFieldValue` normalized any recognized scale on `semester_cgpa` instead of rejecting contradictory explicit scales.
- **Implemented correction:** Updated `validateCorrectionFieldValue` to accept omitted/`null` or explicit `CGPA_10` on `semester_cgpa`, rejecting any other explicit scale before persistence. Decimal precision, range checks, and ordinary student form behavior (which omits the scale) remain unchanged; zero conversion formulas introduced.
- **Changed files:** `packages/contracts/src/records.ts`, `packages/contracts/src/records.test.ts`, `apps/api/src/records/records-http.integration.test.ts`.
- **Regression evidence:** `packages/contracts/src/records.test.ts` (**`6/6`**, `contracts` **`15/15`** PASS); live HTTP test in `records-http.integration.test.ts` rejecting `CGPA_4` and `PERCENTAGE` with `400 VALIDATION_ERROR` before persistence (**PASS**, `94 ms` on `placemd_test`).
- **Remaining limitations:** None within Stage `4` scope; historical records remain untouched.
- **Review status:** `READY FOR REVIEW`.

### `RA-02` — Approval bound to displayed contact/register revisions (`MEDIUM`)
- **Independent finding:** Reviewing a contact correction sent only `expectedVersion` and `acknowledgeStaleSource: boolean`, letting approval bind to an unseen concurrent `contact_revision` change (`0 -> 1 -> 2`). Legacy pending contact records lacking `source_contact_revision` skipped staleness checks.
- **Root cause:** `ReviewCorrectionDecisionSchema` and `decideCorrection` lacked explicit displayed-revision binding, and `evaluateWritebackStaleness`/`acknowledgeWriteback` treated missing `source_contact_revision` as non-stale; `seed-local-review-demo.ts` omitted `source_contact_revision` on `S01`'s seeded contact correction.
- **Implemented correction:**
  - Extended `ReviewCorrectionDecisionSchema` (`.strict()`) with `expectedRegisterRevision`, `expectedContactRevision`, and `expectedLiveScoreScale`.
  - `decideCorrection` requires `expectedRegisterRevision` (and `expectedContactRevision` for contact fields) on every `APPROVE` (`400 VALIDATION_ERROR` if omitted), rejects any mismatch under transaction locks with `409 STALE_SOURCE_REVISION` **even when `acknowledgeStaleSource: true`**, checks `expectedLiveScoreScale` for score fields, and logs `expected_*_seen` plus `missing_contact_baseline` in `audit_events.metadataRedacted`.
  - `evaluateWritebackStaleness`, `acknowledgeWriteback`, `listReviewCorrections`, and `buildSingleReviewerItem` treat missing `source_contact_revision` on contact fields as `isStaleSource: true` / `isWritebackStale: true` (`409 REGISTER_STATE_CHANGED`), routing legacy entries safely to stale recovery without fabricating historical values.
  - Updated `seed-local-review-demo.ts` for newly seeded `S01` contact rows (existing `placemd_dev` rows intentionally preserved).
  - Updated `admin-corrections-page.tsx` to transmit displayed revisions/scale, display `At Request (Contact Rev not recorded · Reg Rev X)` for legacy missing baselines, distinguish missing historical baselines (`Historical baseline not recorded` / `Needs Baseline Review`) from confirmed record changes (`Official record updated since request` / `Blocked — Record Changed`), show a **`Reload Fresh Record`** button inside conflict banners, and lock **`Confirm Approval`** (`conflictLocked`) disabled after any `409`/conflict error until the fresh record is reloaded.
- **Changed files:** `packages/contracts/src/records.ts`, `apps/api/src/records/records.service.ts`, `packages/db/src/seed-local-review-demo.ts`, `apps/web/src/pages/admin-corrections-page.tsx`, `apps/web/src/pages/records-pages.test.tsx`, `apps/api/src/records/records-http.integration.test.ts`.
- **Regression evidence:**
  - `apps/web/src/pages/records-pages.test.tsx` (**`7/7` PASS**, incl. `RA-02` + new baseline-vs-change wording and disabled `Confirm Approval` post-conflict lock test).
  - Live HTTP test in `records-http.integration.test.ts` (**`9/9` PASS**, `RA-02` `371 ms` on freshly reset `placemd_test`): `0 -> 1 -> 2` drift, draft & submission during review, resume-only edit causing zero false conflict, concurrent `[200, 409]`, legacy missing baseline blocked and safely recovered at live rev `2`.
  - Real-browser Chrome CDP inspection against `placemd_dev` (read-only, zero DB writes): confirmed `26DEMO001` `contact_number` renders **`Historical baseline not recorded`** + **`Needs Baseline Review`** (never `"Blocked — Record Changed"`), and `26DEMO002` `semester_cgpa` with simulated academic-register `409 STALE_SOURCE_REVISION` renders **`Historical baseline not recorded`**, accurate academic-register conflict text, **`Reload Fresh Record`**, and **`Confirm Approval` disabled** (`confirmDisabled: true`, `console_errors=0`).
  - *Root cause of earlier screenshot text:* The earlier `"The official contact record changed while you were reviewing this request."` copy originated exclusively from the simulated CDP `Fetch.fulfillRequest` mock body; the real server in `records.service.ts` already separated academic register vs. contact vs. scale conflict messages (further clarified to say `official academic register`).
- **Remaining limitations:** Existing pre-fix `placemd_dev` row `26DEMO001` `contact_number` keeps `source_contact_revision = NULL` by design (non-destructive) and routes safely to stale recovery.
- **Review status:** `READY FOR REVIEW`.

### `RA-03` — Acting administrator authorization ordering (`MEDIUM`)
- **Independent finding:** `AuthorizationService.revokeRoleAssignment` trusted guard-time context and locked only the target assignment; an admin whose own `ADMIN` grant was revoked while waiting on a target row could still revoke another user's access.
- **Root cause:** Missing `FOR UPDATE` revalidation and lock on the acting administrator's live global `ADMIN` grant inside the revocation transaction.
- **Implemented correction:** `revokeRoleAssignment` now collects candidate active global `ADMIN` grant IDs for the actor (`403 ROLE_GRANT_REVOKED` + durable `ROLE_REVOCATION_DENIED` if absent), sorts `[...new Set([...candidateActorIds, assignmentId])]` ascending, locks ALL rows `FOR UPDATE` in deterministic ascending UUID order (preventing mutual-revocation deadlocks), re-verifies post-lock `activeActorGrant.revokedAt === null`, checks target & self-action, locks target sessions `ORDER BY id FOR UPDATE`, and records `actor_grant_id` in `audit_events`.
- **Changed files:** `apps/api/src/auth/authorization.service.ts`, `apps/api/src/auth/access-http.integration.test.ts`.
- **Regression evidence:** Live deterministic service-level concurrency test `locks acting ADMIN grant deterministically in real revokeRoleAssignment and decideCorrection services without deadlocks (RA-03)` in `access-http.integration.test.ts` (**PASS**, `327 ms` on freshly reset `placemd_test`, `11/11` file PASS): exercises real `AuthorizationService.revokeRoleAssignment` and `RecordsService.decideCorrection` with `pg_locks` barriers (actor revoked mid-wait, mutual `D <-> E` revocation, both orderings of `decideCorrection`), verifying domain effects, denial events, and bounded completion without deadlocks. *(Test fixture email casing corrected from uppercase tag to `.toLowerCase()` to satisfy `chk_users_email_lowercase`.)*
- **Remaining limitations:** Technical DB lock ordering does not define institutional governance for retroactively reviewing actions committed before revocation.
- **Review status:** `READY FOR REVIEW`.

### `RA-04` — Cross-tab sign-out and private state protection (`MEDIUM`)
- **Independent finding:** After confirmed logout or expiry in one view, other mounted same-origin views kept displaying private student records until manual refresh; `clientAuthEpoch` had no production consumers.
- **Root cause:** Missing cross-tab auth signal listener, missing epoch guards on async responses, and no `visibilitychange`/`focus` session revalidation.
- **Implemented correction:**
  - Added [auth-sync.ts](../apps/web/src/lib/auth-sync.ts) (`BroadcastChannel('placemd.auth')` + `localStorage` signal key `placemd.auth.event` + same-tab listeners, nonce deduplication, zero tokens/PII — strictly `{ type, nonce, ts }`, `clientAuthEpoch`, `StaleAuthResponseError`, `registerAppQueryClient()`, `clearClientAuthState()`).
  - Updated `apps/web/src/lib/api.ts` to compare `getClientAuthEpoch()` before/after `fetch` and `res.json()` (`guardEpoch = false` on `/api/auth/logout`).
  - Registered `QueryClient` in `apps/web/src/main.tsx`.
  - Updated `use-sign-out.tsx` to subscribe to cross-tab events, broadcast `SIGNED_OUT` **only** after `200` / `SESSION_EXPIRED` **only** on `401` (never on network/`5xx`/`403`), invoke `clearAndRedirect` with synchronous `phaseRef.current = 'signed_out'` dedupe before broadcasting, and revalidate session on `visibilitychange`, `focus`, and bfcache `pageshow`.
  - Wired `ACCOUNT_CHANGED` broadcast on `/__dev/signin`, URL banners (`?signedOut=expired`, `other_tab`, `account_changed`) on `login-page.tsx`, and epoch/state-clearing cleanup across all four authenticated pages (`admin-corrections`, `student-records`, `student-resumes`, `student-registration`).
- **Changed files:** `apps/web/src/lib/auth-sync.ts` *(new)*, `apps/web/src/lib/api.ts`, `apps/web/src/main.tsx`, `apps/web/src/components/auth/use-sign-out.tsx`, `apps/web/src/components/auth/use-sign-out.test.tsx`, `apps/web/src/dev/dev-signin-page.tsx`, `apps/web/src/pages/login-page.tsx`, `apps/web/src/pages/admin-corrections-page.tsx`, `apps/web/src/pages/student-records-page.tsx`, `apps/web/src/pages/student-resumes-page.tsx`, `apps/web/src/pages/student-registration-page.tsx`.
- **Regression evidence (mocked vs. real browser kept distinct):**
  - *Mocked / RTL unit tests:* `apps/web/src/components/auth/use-sign-out.test.tsx` (**`6/6` PASS**).
  - *Real Chrome CDP verification (`Chrome/157.0.8103.81`, two real same-origin tabs against live `placemd_dev` API + Vite):*
    1. `USR-S01` active in Tab 1 & Tab 2 (**PASS**).
    2. Offline logout failure in Tab 1 (`Fetch.failRequest`): Tab 1 hid `26DEMO001` with revised warning; Tab 2 stayed active (`tab1Hidden: true`, `tab2StillActive: true` — **PASS**).
    3. Retry logout in Tab 1 (`200`): Tab 2 auto-cleared & redirected to `/?signedOut=other_tab` **without manual refresh**; `localStorage['placemd.auth.event']` contained strictly `["nonce","ts","type"]` (**PASS**).
    4. Back/Forward navigation & reload: zero `26DEMO001` reappearance (`afterBackHasS01: false`, `afterReloadHasS01: false` — **PASS**).
    5. Delayed `/api/records/me` `200` JSON arriving after logout: intercepted & released post-logout; `delayedLeaked: false` (**PASS**).
    6. Account switch to `USR-S02` via `/__dev/signin` + simulated bfcache `pageshow`: `hasS02: true`, `hasS01: false`, `sessionStorageLen: 0`, `tab2HasS01AfterS02: false` (**PASS**).
    7. Dual-role `USR-S11` context switch (`POST /api/auth/context` → `200` `COORDINATOR`) + `focus` revalidation: both Tab 2 and Tab 1 cleared `26DEMO011` and redirected to `/?signedOut=account_changed` (**PASS**).
  - *Note on earlier canceled run:* Initial CDP script `task-3558` stalled in Scenario 5 due to returning a paused `fetch()` promise to `Runtime.evaluate({ awaitPromise: true })`. Terminated orphaned renderer only, re-ran Scenarios 5–8 with bounded `10s–25s` command timeouts and hard script deadlines; all Scenarios 1–8 completed cleanly.
- **Remaining limitations:** Offline clients cannot guarantee server-side revocation until reconnected or admin-revoked. Role switch currently triggers cross-tab clearing upon `focus`/`visibilitychange` revalidation (no UI role-switcher button exists yet in production views).
- **Review status:** `READY FOR REVIEW`.

### `RA-05` — Complete developer onboarding documentation (`LOW`)
- **Independent finding:** `README.md` omitted one-time `placemd_test` creation/`01-roles.sql`, per-terminal PowerShell `.env` loading, `seed-registration-demo.js`, `seed-local-review-demo.js`, and `USR-S11` status; `.env.example` listed unused `WEB_PORT` and `VITE_API_BASE_URL`.
- **Root cause:** Documentation lagged behind Stage `4` seeds, `PM-12` preflight rules, and Vite's fixed port / `VITE_API_PROXY_TARGET`.
- **Implemented correction:** Updated `README.md` with exact clean-host `placemd_test` provisioning + `01-roles.sql`, `PM-12` preflight rules, Windows PowerShell per-terminal `.env` loading, both optional fixture commands, full `/__dev/signin` persona table (explicitly noting `USR-S11` has no button yet), and effective env-var reference table. Removed unused `WEB_PORT` and `VITE_API_BASE_URL` from `.env.example` and clarified fixed port `5173` / `VITE_API_PROXY_TARGET`.
- **Changed files:** `README.md`, `.env.example`.
- **Regression evidence:** Disposable clean-checkout copy (`PRE_COPY_DIST_DIRS=0`, `ENV_EXISTS=False`, excluding `node_modules`/`dist`/`.git`/`screenshots`/`local-data`/`.private-sourcemaps`/`.env`) executed `pnpm install --frozen-lockfile --prefer-offline` (`434` packages reused) → `pnpm build` → `pnpm typecheck` → `pnpm lint` → `pnpm test` (`60/60`) → `pnpm verify:artifacts` (`public_files=54, public_maps=0, leaks=0, api_guards_verified=5`) → **`CLEAN_CHECKOUT_RA_OK=1`**, temp dir cleaned.
- **Remaining limitations:** Verified on local Windows disposable copy; remote GitHub Actions CI has not been dispatched (no remote configured).
- **Review status:** `READY FOR REVIEW`.

### `RA-06` — Proportional logout audit consistency (`OBSERVATION`)
- **Independent finding:** `SessionService.revokeSession` executed session `UPDATE` and `INSERT INTO audit_events` as two independent statements; audit failure between them could leave a revoked session without its success event and cause ambiguous client reporting.
- **Root cause:** Non-atomic split without transition guard or failure-safe audit catch.
- **Implemented correction (proportional, zero new infrastructure):** Reordered `revokeSession` to commit conditional `UPDATE ... WHERE revoked_at IS NULL RETURNING id` **first** (never leaving a session active because audit failed), exit immediately with `{ revoked: false, auditPersisted: false }` if already revoked (preventing duplicate `SESSION_REVOKED` events on concurrent logouts), wrap audit insertion in `try/catch` emitting sanitized JSON `LOGOUT_AUDIT_PERSISTENCE_FAILED` (`pgCode`, `entityId`, `requestId` only — zero tokens/PII) to `stderr`, and return `{ revoked: true, auditPersisted: boolean }`.
- **Changed files:** `apps/api/src/auth/session.service.ts`, `apps/api/src/auth/access-http.integration.test.ts`.
- **Regression evidence:** Live PG 18 test `prevents duplicate SESSION_REVOKED events on concurrent logout and revokes session even when audit insert fails (RA-06)` in `access-http.integration.test.ts` (**PASS**, `43 ms` on freshly reset `placemd_test`, `11/11` file PASS): verifies concurrent double logout emits strictly `1` `SESSION_REVOKED` event and simulated `53300` audit insert failure still commits revocation (`{ revoked: true, auditPersisted: false }`) with sanitized `stderr` diagnostic.
- **Remaining limitations:** Hard process/DB loss strictly between `UPDATE` commit and `INSERT` could still drop the `SESSION_REVOKED` row without a transactional outbox or WAL-level audit reconciliation; deferred to planned `Task 8.3` / `Task 9.2` hardened audit recovery rather than adding premature infrastructure.
- **Review status:** `READY FOR REVIEW`.

### Final-Remediation Cumulative Verification Snapshot

| Check | Result |
|---|---|
| `pnpm build` (`5/5` workspaces) | **PASS** |
| `pnpm typecheck` (`5/5` workspaces) | **PASS** |
| `pnpm lint` (`eslint apps packages`) | **PASS** (`0` errors, `0` warnings) |
| `pnpm verify:artifacts` | **PASS** (`public_files=54, public_maps=0, leaks=0, api_guards_verified=5`) |
| `pnpm test` (unit + RTL) | **PASS** (**`61/61`**: `contracts` `15`, `db` `6`, `worker` `2`, `api` `11`, `web` `27`) |
| `pnpm test:integration` (owner-authorized `placemd_test` reset #1, `PM-12` preflight) | **PASS** (**`11/11`** in `packages/db/src/integration.test.ts`) |
| `pnpm test:security` (owner-authorized `placemd_test` reset #2 + rerun, `PM-12` preflight) | **PASS** (**`28/28`**: `registration` `4`, `resumes` `4`, `access` `11` [incl. **`RA-03`** `327 ms`, **`RA-06`** `43 ms`], `records` `9` [incl. **`RA-01`**, **`RA-02`** `371 ms`]) |
| **Total automated tests** | **`100 passed, 0 failed, 0 skipped, 0 blocked`** |
| Disposable clean-checkout copy (`README.md`) | **PASS** (`PRE_COPY_DIST_DIRS=0`, `ENV_EXISTS=False`, `CLEAN_CHECKOUT_RA_OK=1`; run prior to the `records-pages` +1 test & §B wording edit; updated repo checks re-run `61/61` + `11/11` + `28/28`) |
| Real Chrome CDP verification (`placemd_dev`, `console_errors=0`) | **PASS** (`RA-04` Scenarios 1–7, refreshed `RA-02` / §B legacy & `409` lock UI, read-only typography audit, `13` screenshots) |

### Final-Remediation Screenshots (`screenshots/midpoint-audit/final-remediation/`)
- **Desktop (`1440×900`):**
  - [sign-out-failure-retry-desktop.png](../screenshots/midpoint-audit/final-remediation/desktop/sign-out-failure-retry-desktop.png) (`diff=0`)
  - [cross-tab-logout-tab2.png](../screenshots/midpoint-audit/final-remediation/desktop/cross-tab-logout-tab2.png) (`diff=0`)
  - [account-switch-s02-clean.png](../screenshots/midpoint-audit/final-remediation/desktop/account-switch-s02-clean.png) (`diff=-15`)
  - [admin-legacy-contact-warning.png](../screenshots/midpoint-audit/final-remediation/desktop/admin-legacy-contact-warning.png)
  - [admin-stale-decision-conflict.png](../screenshots/midpoint-audit/final-remediation/desktop/admin-stale-decision-conflict.png) (`diff=-15`)
- **Tablet (`768×1024`):**
  - [cross-tab-logout-tablet.png](../screenshots/midpoint-audit/final-remediation/tablet/cross-tab-logout-tablet.png) (`diff=0`)
  - [admin-legacy-contact-warning-tablet.png](../screenshots/midpoint-audit/final-remediation/tablet/admin-legacy-contact-warning-tablet.png)
  - [admin-stale-decision-conflict-tablet.png](../screenshots/midpoint-audit/final-remediation/tablet/admin-stale-decision-conflict-tablet.png) (`diff=-15`)
- **Mobile (`375×812`):**
  - [sign-out-failure-retry-mobile.png](../screenshots/midpoint-audit/final-remediation/mobile/sign-out-failure-retry-mobile.png) (`diff=0`)
  - [cross-tab-logout-mobile.png](../screenshots/midpoint-audit/final-remediation/mobile/cross-tab-logout-mobile.png) (`diff=0`)
  - [account-switch-s02-mobile.png](../screenshots/midpoint-audit/final-remediation/mobile/account-switch-s02-mobile.png) (`diff=0`)
  - [admin-legacy-contact-warning-mobile.png](../screenshots/midpoint-audit/final-remediation/mobile/admin-legacy-contact-warning-mobile.png)
  - [admin-stale-decision-conflict-mobile.png](../screenshots/midpoint-audit/final-remediation/mobile/admin-stale-decision-conflict-mobile.png) (`diff=0`)

*(Roadmap invariants preserved: **`20/40`** tasks completed [`50.0%`], **`5/10`** stages completed, Stage `5` **unstarted**, **`Q01–Q19`** all **`PENDING CONFIRMATION`**, PlaceD policy calculation separation preserved.)*

---

## 8. Independent Final Verification (`GPT-6.3 Astra`, `21 Dec 2026`) & Targeted Closure Fixes

> **External verification reports (read-only, untouched):** `C:\Users\hp\Desktop\PlaceMD_Final_Verification\{PLACEMD_FINAL_VERIFICATION,FINAL_VERIFICATION_EVIDENCE,FINAL_VERIFICATION_PROGRESS}.md`.
>
> **Independent verdict on prior `RA-01`–`RA-06` candidate:** `READY WITH NON-BLOCKING CONDITIONS` for controlled synthetic Stage `5` (`100/100` independent passes; checkpoint held pending targeted fixes). `RA-01` **VERIFIED RESOLVED**, `RA-02`–`RA-05` **PARTIALLY RESOLVED**, `RA-06` **ACCEPTABLE DEFERRED LIMITATION**.
>
> **Implementation vs. independent verification:** Historical record of the implementation-team closure fixes executed after Astra's report (superseded as to pending status by Section 9 below).

### Defect Reproduction Before Fixes (Proving Each Regression Test Catches Its Defect)

| Target | Test | Observed Pre-Fix Failure |
|---|---|---|
| `RA-02` (API) | `records-http.integration.test.ts` (`both-null legacy score`) | Omitted `expectedLiveScoreScale` returned **`200`** instead of **`400`** |
| `RA-02` (UI) | `records-pages.test.tsx` (`persists conflict lock by correction ID`) | Closing & reopening the conflicted correction cleared the lock (missing lock banner) |
| `RA-03` (Audit) | `access-http.integration.test.ts` (`RA-03` with `pg_blocking_pids`) | Denied `decideCorrection` persisted **`0`** audit rows (`expected [] to have a length of 1`) |
| `RA-04` (Privacy) | `use-sign-out.test.tsx` (`403 ROLE_GRANT_REVOKED`) | `onCleared` called **`0`** times on focus revalidation returning `403 ROLE_GRANT_REVOKED` |

### Closure Fix Register (`RA-01` – `RA-06`)

| ID | Independent Astra Verdict | Corrective Action & Evidence |
|---|---|---|
| `RA-01` | `VERIFIED RESOLVED` | Preserved untouched (`packages/contracts/src/records.ts`, `records-http` `RA-01` **PASS**). |
| `RA-02` | `PARTIALLY RESOLVED` | (1) `RecordsService.decideCorrection` now requires explicit `expectedLiveScoreScale` (`undefined` → `400 VALIDATION_ERROR`, explicit `null` allowed and compared strictly against `liveAtDecision.scale`) on every score approval and records `expected_live_score_scale_seen` + `missing_scale_baseline` in `audit_events.metadataRedacted`. (2) Confirmed schema reachability via `0002_integrity_hardening.sql:115,117,118` (`chk_student_profiles_{tenth,twelfth,ug}_score`): populated score with `NULL` live scale is **schema-unreachable**; `missingScaleBaseline` added conservatively to `isStale`/`isStaleSource` anyway. (3) `AdminCorrectionsPage` persists conflict locks by correction ID (`conflictLockedIds: Set<string>`) across cancel/reopen, delayed responses, and failed queue refreshes; cleared **only** after fresh `listReviewCorrections()` resolves on matching `clientAuthEpoch`. Existing score `APPROVE` test calls updated to pass explicit `expectedLiveScoreScale`; non-score workflows preserved. **Evidence:** `records-pages` **`8/8`**, `records-http` **`10/10`** (`RA-02` `320 ms` + `351 ms`), Chrome CDP reopen-lock **PASS**. |
| `RA-03` | `PARTIALLY RESOLVED` | (1) `RecordsService.assertActiveAdminInTx` now throws `DenialWithAuditError` (instead of bare `AccessError`) for both `ROLE_GRANT_REVOKED` and `INSUFFICIENT_ROLE`, rolling back the business write and persisting strictly **`1`** sanitized audit row (`ROLE_GRANT_REVOKED_DENIED` / `ADMIN_ROLE_REQUIRED_DENIED`) with caller `entityType`/`entityId`/`requestId` (`listReviewQueue` also wrapped in `runWithDenialAudit`). Lock ordering unchanged. (2) Replaced generic `waitForAnyBlocked()` and `setTimeout(60)` in `access-http.integration.test.ts` with deterministic `application_name` + `pg_blocking_pids(a.pid)` participant checks across actor-revocation, mutual `D <-> E`, ordering 3a (revocation first, asserts `1` sanitized `ROLE_GRANT_REVOKED_DENIED` event), and ordering 3b (`decideCorrection` holds `FOR SHARE`, revocation blocked directly behind `decPid`). **Evidence:** `access-http` **`11/11`** (`RA-03` `330 ms`). |
| `RA-04` | `PARTIALLY RESOLVED` | (1) Added `ACCESS_REVOKED` event type in `auth-sync.ts`, `/?signedOut=access_revoked` banner in `login-page.tsx`, and authoritative `403 ROLE_GRANT_REVOKED` handling in `use-sign-out.tsx` `revalidate()` (clears state/cache/epoch, broadcasts `ACCESS_REVOKED`, redirects). Ordinary resource-specific `403`s (`SELF_ACTION_FORBIDDEN`, `INSUFFICIENT_ROLE`), `503`, and network failures **do NOT** clear sessions. (2) Verified and documented the defensive missing-CSRF-token branch (`use-sign-out.tsx`): emits `SESSION_EXPIRED` locally without calling `POST /api/auth/logout` (distinct from server `401`). **Evidence:** `use-sign-out` **`9/9`**, real two-tab Chrome CDP (`KEEP_ON_NON_REVOCATION`: `keptAfterNet=true`, `keptAfterOrd403=true`; `REVOKED_403_CROSS_TAB`: both tabs cleared to `/?signedOut=access_revoked`, zero PII; `VISIBILITY_AND_DELAYED_OK`: `intercepted=true`, `visCleared=true`; `console_errors=0`). |
| `RA-05` | `PARTIALLY RESOLVED` | Rewrote `README.md` Steps 6–7 to cleanly separate **Path A — Integration** (fresh, **unseeded** `placemd_test`, no pre-migrate/seed) from **Path B — HTTP/security** (fresh, **migrated + seeded** `placemd_test`), with explicit destination verification before any reset/migrate/seed and `PM-12` notes. Explicitly confirmed `apps/web/src/lib/auth-sync.ts` must be included in future commits. **Evidence:** Disposable clean-snapshot copy (`184` files incl. `auth-sync.ts`) verified after all edits. |
| `RA-06` | `ACCEPTABLE DEFERRED LIMITATION` | Preserved untouched: immediate revocation + duplicate suppression + sanitized `stderr` diagnostic; post-commit crash-window outbox/reconciliation remains an explicit production-readiness requirement (`Task 8.3` / `Task 9.2`). |

### Closure-Fix Verification Summary

| Check | Result |
|---|---|
| `pnpm build` (`5/5` workspaces) | **PASS** |
| `pnpm typecheck` (`5/5` workspaces) | **PASS** |
| `pnpm lint` (`eslint apps packages`) | **PASS** (`0` errors, `0` warnings) |
| `pnpm verify:artifacts` | **PASS** (`public_files=54, public_maps=0, leaks=0, api_guards_verified=5`) |
| `pnpm test` (unit + RTL) | **PASS** (**`65/65`**: `contracts` `15`, `db` `6`, `worker` `2`, `api` `11`, `web` `31`) |
| `pnpm test:integration` (disposable `placemd-closure-int-b1fbfa25`, `[::1]:5433`, unseeded, `PM-12`) | **PASS** (**`11/11`**, container removed) |
| `pnpm test:security` (disposable `placemd-closure-sec-bf0f2fb2`, `[::1]:5433`, migrated+seeded, `PM-12`) | **PASS** (**`29/29`**: `registration` `4`, `resumes` `4`, `access` `11`, `records` `10`, container removed) |
| **Total automated tests** | **`105 passed, 0 failed, 0 skipped, 0 blocked`** |
| Real Chrome CDP verification (`placemd_dev`, `console_errors=0`) | **PASS** (`4` refreshed screenshots under `screenshots/midpoint-audit/closure-fixes/`) |

### Closure-Fix Screenshots (`screenshots/midpoint-audit/closure-fixes/`)
- **Desktop (`1440×900`):**
  - [access-revoked-403-desktop.png](../screenshots/midpoint-audit/closure-fixes/desktop/access-revoked-403-desktop.png)
  - [admin-reopened-conflict-locked-desktop.png](../screenshots/midpoint-audit/closure-fixes/desktop/admin-reopened-conflict-locked-desktop.png)
- **Mobile (`375×812`):**
  - [access-revoked-403-mobile.png](../screenshots/midpoint-audit/closure-fixes/mobile/access-revoked-403-mobile.png)
  - [admin-reopened-conflict-locked-mobile.png](../screenshots/midpoint-audit/closure-fixes/mobile/admin-reopened-conflict-locked-mobile.png)

---

## Single-Defect Follow-Up — `RA-02` Overlapping Queue-Response Race Condition (2026-12-21)

### Independent Closure-Recheck Context (Historical Evidence — Preserved Unchanged)
GPT-6.3 Astra's focused independent closure recheck (`C:\Users\hp\Desktop\PlaceMD_Closure_Recheck\`) executed **`105/105`** automated tests (`65` unit/RTL + `11` PG 18 integration + `29` HTTP security/concurrency) and reported:
- `RA-01`, `RA-03`, `RA-04`: **`VERIFIED RESOLVED`** (within tested scope; untouched here).
- `RA-05`: clean-snapshot preparation verified (`184` files incl. `apps/web/src/lib/auth-sync.ts`; Git packaging still pending).
- `RA-06`: accepted deferred production requirement (`Task 8.3` / `Task 9.2`).
- **`RA-02`**: **`PARTIALLY RESOLVED`** — **one confirmed client race defect remained**: overlapping correction queue `GET` responses could revert newer queue data and unconditionally clear a newer conflict lock.

### Confirmed Race Condition & Root Cause
- **Defect:** In `apps/web/src/pages/admin-corrections-page.tsx`, both `loadQueue()` and the mount `init()` effect guarded responses solely by `getClientAuthEpoch() === startEpoch`. Because overlapping refreshes share the same auth epoch:
  1. An older pending `GET 2` (revision `1`) started before `GET 3` (revision `2`) and before a `409 STALE_SOURCE_REVISION` could complete later, overwrite `items` with older revision `1`, and unconditionally call `setConflictLockedIds(new Set())`.
  2. Out-of-order queue requests could also overwrite `session`, `loading`, and `loadError`.
  3. Lock checks in `submitDecision`, `submitAck`, and `submitStaleResolution` relied only on React state closures instead of a synchronous ref.

### Implemented Safeguards (`apps/web/src/pages/admin-corrections-page.tsx`)
1. **Shared monotonic event sequence (`seqRef`):** Every queue fetch start (`reqSeq`), conflict occurrence (`conflictSeq`), and session clear advances a single strictly increasing integer counter.
2. **Request-ordering authority (`latestStartedQueueSeqRef` & `latestAcceptedQueueSeqRef`):** Responses from superseded requests (`reqSeq !== latestStartedQueueSeqRef.current` or `reqSeq <= latestAcceptedQueueSeqRef.current`) are discarded before mutating `session`, `items`, `conflictLocks`, `loading`, `loadError`, or `selected`. The mount effect and manual/post-mutation reloads share one `runQueueFetch` path; mount triggers `runQueueFetch` via `queueMicrotask` with an `active` cleanup guard to satisfy `react-hooks/set-state-in-effect` and suppress StrictMode double-fetches.
3. **Per-correction conflict generations (`conflictSeqByIdRef: Map<string, number>`):** Conflict locks are no longer cleared globally. A lock for correction `id` recorded at `conflictSeq` is released **only** when an eligible accepted queue response has `getClientAuthEpoch() === startEpoch`, `reqSeq > conflictSeq`, and `retrievedIds.has(id)`.
4. **Snapshot preservation & omitted-ID safety:** If an accepted request started at or before a correction's active conflict (`reqSeq <= conflictSeq`), that correction's lock and previously displayed row snapshot are preserved. If a post-conflict response omits a locked correction ID, the lock stays recorded.
5. **Mandatory fresh review & dialog invalidation:** `resetReviewDialogState()` clears `selected` (`selectedRef.current`), `decisionMode`, `reviewReason`, `ackStale`, `confirmDecision`, `ackId`, `ackRev`, `staleAction`, `staleReason`, `confirmStaleReview`, and `actionError` whenever an accepted response unlocks `selected.id`, drops `selected.id`, or materially changes the row (`hasMaterialRecordChange`). Unlocking emits an informational `Fresh record loaded` banner (unless `preserveBanner: true` is passed by a successful mutation reload).
6. **Handler-level synchronous guards:** `submitDecision`, `submitAck`, and `submitStaleResolution` all guard against `busyRef.current` and `conflictSeqByIdRef.current.has(targetId)` synchronously, capture `targetId` + `startEpoch`, lock `targetId` on any conflict error regardless of dialog state, and avoid updating `actionError` for a different open item.
7. **Auth-epoch & sign-out cleanup:** `getClientAuthEpoch()` checks remain enforced after every `await`; `onSessionCleared` advances `seqRef` / queue seq refs and clears `conflictSeqByIdRef`, `itemsRef`, `busyRef`, dialog state, `banner`, `loadError`, and `loading`. Backend, contracts, and DB migrations were left untouched.

### Before-and-After Regression Evidence (`apps/web/src/pages/records-pages.test.tsx`)
- **Pre-fix reproducer failure (before editing `admin-corrections-page.tsx`):** Added deterministic deferred-response test reproducing `GET 1` (rev `1`) → pending `GET 2` (rev `1`) → `GET 3` (rev `2`) → `POST` (`409 STALE_SOURCE_REVISION`, `Confirm Approval` disabled) → delayed `GET 2` release (rev `1`). Failed as expected (`Unable to find an element with the text: /Submission is locked until you reload and review the fresh record/i`), confirming `GET 2` cleared the lock (`8 passed, 1 failed`).
- **Post-fix regression suite (`records-pages.test.tsx`: `13/13` PASS, `+5` new tests):**
  1. Overlapping pre-conflict `GET 2` completing after `GET 3` and `409` (keeps rev `2`, lock message, disabled `Confirm Approval`, `postCount === 1`).
  2. Repeated out-of-order refreshes (`GET 4` rev `4` authoritative; late `GET 3` rev `3` and `GET 2` `503` ignored), followed by `Reload Fresh Record` (`GET 6` rev `5`) forcing clean blank review and submitting `expectedVersion: 5`, `expectedRegisterRevision: 5`, `expectedLiveScoreScale: 'CGPA_10'`.
  3. Independent per-ID conflict locks with `cAlpha < g2 < cBeta` (`GET 2` unlocks `Alpha` rev `2` while keeping `Beta` locked; `GET 3` unlocks `Beta` rev `2`).
  4. Equivalent protection for `Reject Request`, `Confirm Register Update` (`submitAck`), and `Close & Reissue Request` (`submitStaleResolution`) against delayed pre-conflict `GET 2` (`1` POST each; all `3` stay disabled).
  5. Late queue response discarded after logout/account-change auth-epoch increment (`clearClientAuthState()` + `broadcastAuthEvent('ACCOUNT_CHANGED')`).

### Real-Browser Verification (Compiled `apps/web/dist`, Controlled Synthetic HTTP)
Executed `verify_ra02_race_cdp.mjs` (bounded `90s` hard cap, isolated loopback static server, zero database writes, `consoleErrors: []`):
- Requests observed: **`getCount = 5`** (`GET 1`: rev `1`, `GET 2`: rev `1` held pending until after `409`, `GET 3`: rev `2`, `GET 4`: rev `3` reload, `GET 5`: rev `3` post-approval), **`postCount = 2`** (`[409, 200]`).
- After `409` (`beforeState`): `disabled: true`, `hasLockMsg: true`, `hasRev2: true` (`178,426` bytes).
- After releasing held `GET 2` (rev `1`) (`afterGet2State`): `disabled: true`, `hasLockMsg: true`, `hasRev2: true`, `hasRev1Live: false`, `postCount: 1`, `getCount: 3` (`178,426` bytes — unchanged).
- After `Reload Fresh Record` (`GET 4` rev `3`): `dialogClosedAfterRefresh: true`; reopening showed `reasonValue: ""`, `checkedCount: 0`, `confirmEnabled: true`.
- Recovery `POST 2`: `{ decision: "APPROVE", expectedVersion: 3, expectedRegisterRevision: 3, expectedLiveScoreScale: "CGPA_10", acknowledgeStaleSource: true }`.
- **Screenshots (`screenshots/midpoint-audit/ra02-race-fix/`):**
  - Desktop (`1440×900`):
    - [01-conflict-locked-rev2.png](../screenshots/midpoint-audit/ra02-race-fix/desktop/01-conflict-locked-rev2.png)
    - [02-after-delayed-get2-still-locked.png](../screenshots/midpoint-audit/ra02-race-fix/desktop/02-after-delayed-get2-still-locked.png)
    - [03-fresh-record-loaded-rev3.png](../screenshots/midpoint-audit/ra02-race-fix/desktop/03-fresh-record-loaded-rev3.png)
    - [04-recovered-after-fresh-review.png](../screenshots/midpoint-audit/ra02-race-fix/desktop/04-recovered-after-fresh-review.png)
  - Mobile (`375×812`):
    - [02-after-delayed-get2-still-locked-mobile.png](../screenshots/midpoint-audit/ra02-race-fix/mobile/02-after-delayed-get2-still-locked-mobile.png)
    - [04-recovered-after-fresh-review-mobile.png](../screenshots/midpoint-audit/ra02-race-fix/mobile/04-recovered-after-fresh-review-mobile.png)

### Newly Executed Checks vs Previously Verified DB Evidence
- **Newly executed (this scoped frontend correction):**
  - `pnpm lint`: **PASS** (`0` errors, `0` warnings)
  - `pnpm build` (`5/5` workspaces): **PASS**
  - `pnpm typecheck` (`5/5` workspaces): **PASS**
  - `pnpm test` (unit + RTL): **PASS** (**`70/70`**: `contracts` `15`, `db` `6`, `worker` `2`, `api` `11`, `web` `36`)
  - `pnpm verify:artifacts`: **PASS** (`public_files=54, public_maps=0, leaks=0, api_guards_verified=5`)
  - Clean isolated snapshot (`184` files, incl. `auth-sync.ts`): **PASS** (`pnpm install --frozen-lockfile --prefer-offline`, build, typecheck, lint, `70/70` unit/RTL, `verify:artifacts`; temp copy removed).
- **Not re-run (backend, contracts, and DB unchanged):** PostgreSQL integration (`11/11`) and HTTP security/concurrency (`29/29`) remain preserved from GPT-6.3 Astra's independent closure recheck (`105/105` total prior run).

---

## 9. Final Independent `RA-02` Verification & Midpoint Remediation Closure (`21 Dec 2026`)

> **External report (read-only, untouched):** `C:\Users\hp\Desktop\PlaceMD_Closure_Recheck\RA02_FINAL_VERIFICATION.md`.
>
> **Independent verdict:** **`READY FOR LOCAL GIT CHECKPOINT`** — previous checkpoint hold lifted; no confirmed defect remained in the overlapping-response path or directly related controls.
>
> **Project owner acceptance (separate from independent verification):** On `21 Dec 2026`, Ranjeet accepted closure of the midpoint remediation (`PM-01`–`PM-15`, `RA-01`–`RA-05` resolved/packaged, `RA-06` deferred) and authorized the local verified Git checkpoint commit and annotated tag `v0.4.2-midpoint-verified` on `main`.

### Final Independent Verification Evidence (`GPT-6.3 Astra`, `21 Dec 2026`)
- **Edge `159.0.4402.72` browser run (fresh production bundle at `/admin/corrections`, synthetic HTTP, no DB writes):**
  - Main run totals: **`5` queue GETs** (completion order `1, 3, 2, 4, 5`), **`5` session GETs**, **`2` decision POSTs** (`409`, `200`).
  - After `GET 1` (rev `1`), held `GET 2` (rev `1`), `GET 3` (rev `2`, `8.45 / 10`), and `POST 1` (`409 STALE_SOURCE_REVISION`), releasing `GET 2` kept Current Live at rev `2`, lock message intact, and `Confirm Approval` disabled; mouse click and direct saved/current callback retries left totals at **`3` queue GETs, `1` POST**.
  - Post-conflict `GET 4` closed the old dialog; reopening rev `3` (`8.50 / 10`) showed blank reason and two unchecked boxes (validation blocked empty submits with `0` POSTs). `POST 2` sent `expectedVersion=3`, `expectedRegisterRevision=3`, `expectedLiveScoreScale=CGPA_10`, `acknowledgeStaleSource=true` (`200`), and `GET 5` displayed awaiting register update.
  - Separate independent Edge controls verified **rejection**, **register update acknowledgement**, and **stale close-and-reissue** (each `1` `409` POST, zero extra POSTs on callback retry), reverse latest-GET completion order (`3` queue GETs, `1` POST), and failed `503` + empty-list responses keeping lock until S02 returned (`4` queue GETs, `1` POST).
- **Independent isolated snapshot (Node `24.18.0`, pnpm `12.30.1`, `184` files, pre-doc-closure manifest SHA-256 `9907222F5F1DCDCFBAACFF5B9EC7AF5752C44B8BF2FF6FB18A6C4A93B7325893`):** `181` unchanged / `3` changed vs. prior recheck (`admin-corrections-page.tsx`, `records-pages.test.tsx`, `docs/MIDPOINT_AUDIT_REMEDIATION.md`); frozen install, build, typecheck, lint, **`70/70`** unit/RTL (`contracts` `15`, `db` `6`, `worker` `2`, `api` `11`, `web` `36` incl. `13/13` `records-pages`), and `verify:artifacts` (`54` public files, `0` maps, `0` leaks, `5` API guards) all passed.
- **Preserved historical live DB evidence (not re-run; backend/contracts/DB unchanged):** PostgreSQL integration **`11/11`** and HTTP security/concurrency **`29/29`** from the prior `105/105` closure recheck (`CLOSURE_RECHECK_EVIDENCE.md` §2).

### Final Disposition Register (`PM-01`–`PM-15` & `RA-01`–`RA-06`)

| Item | Final Technical Status | Owner Acceptance / Disposition |
|---|---|---|
| `PM-01`–`PM-15` (`15` confirmed, incl. confirmed `PM-07`) | Remediated across Batches `1–3` (`v0.4.1-midpoint-remediated`) + post-re-audit corrections | **Accepted** (all 3 batches accepted; historical findings preserved in §§2–7) |
| `RA-01` | **`VERIFIED RESOLVED`** | Closed (semester score-scale validation & rejection before persistence) |
| `RA-02` | **`VERIFIED RESOLVED`** | Closed (explicit `expectedLiveScoreScale`, persistent per-ID locks, monotonic queue ordering & fresh review invalidation) |
| `RA-03` | **`VERIFIED RESOLVED`** | Closed (atomic `DenialWithAuditError` audit persistence & deterministic `pg_blocking_pids` concurrency checks) |
| `RA-04` | **`VERIFIED RESOLVED`** *(within tested scope)* | Closed (authoritative `403 ROLE_GRANT_REVOKED` cross-tab clear; non-revocation errors keep session) |
| `RA-05` | Setup **verified** | Final Git packaging confirmed by checkpoint `v0.4.2-midpoint-verified` (includes `apps/web/src/lib/auth-sync.ts`, `README.md` Paths A/B) |
| `RA-06` | **`ACCEPTABLE DEFERRED LIMITATION`** | **Deferred production requirement** tracked under Tasks **`8.3`** and **`9.2`** (logout audit durability across post-commit crashes) |

### Readiness Distinction
- **Local synthetic development (Stage `5`):** Ready, subject to explicit project owner authorization (`20/40` tasks, `5/10` stages completed; Stages `0–4` completed; Stage `5` **NOT STARTED**; `Q01–Q19` **PENDING CONFIRMATION**; PlaceD strictly separate).
- **Production deployment:** **NOT READY**. `RA-06` (`8.3` / `9.2`), `Q01–Q19` institutional approvals (incl. `Q09` SSO/email/hosting, `Q14` resume PDF storage), human usability sessions (`U-01`–`U-04`), formal keyboard/contrast/assistive-technology verification (`8.2`), recovery rehearsals, and institutional security controls remain outstanding.
