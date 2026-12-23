# PlaceMD — Task 5.2 Independent Remediation Retest Evidence

**Retest Date:** 23 December 2026  
**Target Remediation Candidate:** Commit `4eaed2efae7830dec92c2614996639e6f37eeaad` · Tag `v0.5.2-remediation-candidate`  
**Prior Audit Baseline:** Commit `e4faa6c` (`e4faa6cf780547bfec4be88f66e677f8d515faab`) · Tag `v0.5.2-audit-candidate` · `C:\Users\hp\Desktop\PlaceMD-Audit-5.2\` (unmodified)  
**Environment:** Windows PowerShell 5.1, Node `24.18.0`, Corepack `pnpm` (`corepack pnpm`), Vitest `5.1.2`, Docker PostgreSQL `18.7` (`180007`) on `127.0.0.1:5433` (`placemd_test` isolated disposable DB via PM-12 preflight; `placemd_dev` read-only check only; PG 19 port `5432` untouched; `0` application code or test edits).

---

## 1. Automated Build, Audit & Official Test Matrix (Independent Execution)

All commands executed against clean build of `4eaed2efae7830dec92c2614996639e6f37eeaad`:

| Check | Exact Command / Scope | Observed Result |
|---|---|---|
| Clean Production Build (`B.8`) | `NODE_ENV=production corepack pnpm build` | **PASS** — all `5` workspaces (`@placemd/contracts`, `@placemd/db`, `@placemd/api`, `@placemd/worker`, `@placemd/web`) |
| Typecheck | `corepack pnpm typecheck` | **PASS** — all `5` workspaces |
| Lint | `corepack pnpm lint` | **PASS** — `0` errors |
| Workspace Unit & Component Suite | `corepack pnpm -r test` | **PASS — `96/96`** (`@placemd/contracts` `20/20`, `@placemd/db` `6/6`, `@placemd/worker` `2/2`, `@placemd/api` `21/21` incl. `excel-security.test.ts` `10/10` + `2,000`-row parse in `800ms`, `@placemd/web` `47/47` incl. `eligibility-panel.test.tsx` `4/4` & `admin-register-sync-page.test.tsx` `3/3`) |
| Artifact & Leak Verification | `corepack pnpm verify:artifacts` | **PASS** — `[verify-prod-artifacts] PASS: public_files=54, public_maps=0, leaks=0, api_guards_verified=5` |
| Production Dependency Audit | `corepack pnpm audit --prod` | **PASS** — `No known vulnerabilities found` (dev-only `GHSA-67mh-4wv8-2f99` tracked separately outside prod runtime) |
| PG 18 DB Integration Suite | `corepack pnpm --filter @placemd/db test:integration` on clean migrated `placemd_test` (`127.0.0.1:5433`, PM-12 verified 4 roles) | **PASS — `13/13`** (`src/integration.test.ts`, `6.04s` standalone; `6.99s` in combined `A13` sequence) |
| API Security Suites (Clean Seed) | `safe_reset` → `migrate.js` → `seed.js` → `corepack pnpm --filter @placemd/api test:security` | **PASS — `52/52`** across `8` suites (`41/41` domain in `33.28s` + `11/11` `access-http.integration.test.ts` in `3.88s`) |
| API Security Suites (`A13` Combined Non-Reset Order) | `safe_reset` → `migrate.js` → `db:integration (13/13)` (retaining completed `pgboss.job` state) → `seed.js` → `api test:security` | **PASS — `52/52`** (`41/41` domain in `34.33s` + `11/11` `access-http` in `3.65s`; `audit-5-2-regressions-http.integration.test.ts` `7/7` in `29422ms`, `register-sync-http` 500-row `2438ms`, `eligibility-http` 500-row `3150ms`) |
| Grand Automated Total | Unit + DB Integration + HTTP/PG18 Security | **`161/161` tests passed (`0` failed, `0` skipped)** |

---

## 2. Populated `0019 -> 0020` Migration & Pre-Migration Continuity Probe (`P4`)

Executed against isolated `placemd_test` (`127.0.0.1:5433`):
1. Migrated `placemd_test` strictly up to migration `0019_steady_doctor_doom`.
2. Seeded pre-`0020` operational data:
   - `CONFIRMED` register batch (`2` `register_sync_entries`),
   - `STAGED_PREVIEW` register batch `RS-PRE20-STG` (`3` rows including `M20S04` as `MATCHED_UNCHANGED` at `rev=1`, `M20S05` initially without a `student_profiles` row while only `1` active role existed), followed before `0020` upgrade by `M20S04` advance (`rev 1 -> 2`), `M20S05` profile creation, and an extra active role `R2`,
   - `APPROVED` `FULL_REPLACEMENT` run `HR-M20-1` followed by `APPROVED` `INCREMENTAL` run `HR-M20-2`,
   - Stale `roster_entries` rows (`academic_register_sync` & `FULL_REPLACEMENT` omission flags) and `academic_semester_records`.
3. Executed forward migration `0020_blue_captain_america.sql` cleanly (`FORWARD_MIGRATE_TO_0020_ON_POPULATED_OK`).
4. **Observed Verbatim Findings:**
   - **Successes:**
     - Migration completed forward atomically with no trigger errors on populated `register_sync_entries`.
     - Trigger status check verified all three immutability triggers enabled (`tgenabled = 'O'`).
     - `roster_entries.stale_reason_types` backfilled accurately (`ACADEMIC_SYNC`, `OMITTED_FROM_IMPORT`).
   - **Uncovered Pre-Migration Gaps (`A04`, `A05`, `A06`):**
     - `HR-M20-2` (`APPROVED` `INCREMENTAL` run created at `0019`): `0020_blue_captain_america.sql` (lines `42–62`) backfills `baseline_eligible_count` and `projected_approved_count`, **omitting `retained_unlisted_count` and `excluded_from_approved_count`**. Reopening `HR-M20-2` (`RUN2_REOPENED_DIFF`) returned `retainedTotalCount: 0, explicitlyExcludedFromApprovedCount: 0` instead of `2` and `1`.
     - `RS-PRE20-STG` (`STAGED_PREVIEW` register batch staged at `0019`): `0020` set `affected_roles_hash = NULL`, `has_populated_inputs = (has_changes OR jsonb_array_length(field_diffs_json) > 0)` (leaving `false` on `MATCHED_UNCHANGED` row `M20S04`), and `expected_has_profile = EXISTS(...)` from post-drift live state (`M20S05 = true`), and kept `placement_seasons.academic_change_seq = 0`. Both preview (`PRE20_RS_PREVIEW` returning `canConfirm: true, isStaleRelativeToLiveRegister: false, affectedDrivesChanged: false`) and `confirmBatch` (`200 OK`, `affectedRolesCount: 2` vs staged `1`) succeeded despite all three forms of drift!
5. **Read-Only Live `placemd_dev` State (`BEGIN READ ONLY` via `portal_app` on `127.0.0.1:5433/placemd_dev`):**
   - `DEV_READONLY_CHECK`: `batches`: `CONFIRMED: 1`, `REJECTED: 3`, `CANCELLED: 3` (`0` `STAGED_PREVIEW` register batches present on `placemd_dev`).
   - `runs`: `FULL_REPLACEMENT` (`APPROVED: 6`, `REJECTED_ERRORS: 1`, `SUPERSEDED: 1`), `INCREMENTAL` (`STAGED_PREVIEW: 1`, `SUPERSEDED: 4`) (`0` `APPROVED` `INCREMENTAL` runs present on `placemd_dev`).
   - `seq`: `[{"code":"2024-28-REF","academic_change_seq":0},{"code":"2025-26","academic_change_seq":0},{"code":"2026-27","academic_change_seq":0},{"code":"2027-28","academic_change_seq":0}]` (season `2026-27` retains `academic_change_seq = 0` despite prior `CONFIRMED` register sync batch).
   - `LIVE_HEALTH`: `{"api": 200, "web": 200}` (`http://127.0.0.1:3001/api/health/ready`, `http://127.0.0.1:5173/api/health/ready`).

---

## 3. Independent Adversarial & Negative-DB Probes (`P5` & `B.12`)

Executed via scratch harnesses against built `@placemd/api` NestJS Fastify app + isolated `placemd_test` (`task-6238`, `task-6264`):

### 3.1 `B.1` (`A01`, `A14`) — Parser & Excel Input Hardening
```text
[PROBE B1_A01_A14] {"dupRevOrderElig":"EXCEL_DUPLICATE_HEADER","dupRollRs":"EXCEL_DUPLICATE_HEADER","dupMtechAliasRs":"EXCEL_DUPLICATE_HEADER","numHeaderElig":"EXCEL_INVALID_HEADER_TYPE","formulaHeaderRs":"EXCEL_HEADER_FORMULA_FORBIDDEN","unheaderedPopulated":"EXCEL_UNHEADERED_COLUMN","col257Exceeds":"EXCEL_COLUMN_LIMIT_EXCEEDED","col256Idx":255,"invalidVerdictStatus":200,"invalidVerdictOutcome":"MALFORMED_IDENTIFIER","invalidVerdictCanApprove":false}
```
- Verified reversed duplicate order (`Eligibility Verdict` + `Verdict`), alias collisions (`Roll Number` + `Roll No`, `Prior B.Tech CGPA (M.Tech only)` + `UG CGPA`), numeric headers, formula headers, unheadered populated columns, `col 257` limit rejection (`>256`), `col 256` (`0`-based `255`) parsing, and non-confirmable `MAYBE_ELIGIBLE` invalid verdict (`canApprove: false`).

### 3.2 `B.2` (`A02`) — Known Stale / Older Academic Source Bypass Reproduction
```text
[PROBE B2_A02] {"crdBlockedStatus":403,"omitBothStaleWarn":true,"omitConfirmNoOverrideStatus":409,"shortReasonStatus":400,"partialProvStaleWarning":false,"partialProvRegressed":false,"partialProvConfirmStatus":200,"rt3AfterPartial":{"tenth_score":"80.00","register_revision":6}}
```
- **What passed:** Coordinator blocked (`403`); omitting both `preparedAtUtc` & `academicRegisterRev` triggers `staleWarning: true` and `409` without override; short `<10`-char `staleOverrideReason` returns `400`. Also `audit-5-2-regressions-http` (`A02`) passes when an explicit older `academicRegisterRev` or `preparedAtUtc < latestConfirmedBatches[0].asOf` is supplied.
- **Defect Confirmed (`partialProv*`):**
  1. Student `RT03` received Task `4.3` individual writeback acknowledgement (`POST /api/records/review/corrections/:id/acknowledge`) updating `tenth_score = 95.00%`, `register_revision = 5`, `last_synced_at = T_wb` (no prior `CONFIRMED` bulk batch existed in that season yet).
  2. Administrator staged a bulk register sync workbook containing `preparedAtUtc = T_wb - 3600s` (explicitly **1 hour older** than `RT03.last_synced_at`) with `academicRegisterRev` **omitted (`null`)** and `tenth_score = 80.00%`.
  3. Because `apps/api/src/register-sync/register-sync.service.ts` (`lines 1602–1645`) only compared `asOf` against `latestConfirmedBatches[0]?.asOf` (not per-student `profile.lastSyncedAt`), skipped `perStudentRegressedCount` when `effectiveAcademicRev === null`, and only flagged missing provenance when `!asOfCandidate && effectiveAcademicRev === null`, staging returned `partialProvStaleWarning: false, partialProvRegressed: false` and `confirmBatch` returned `200 OK` with **zero** override prompt/reason/audit, overwriting `95.00 -> 80.00` (`rt3AfterPartial: {"tenth_score":"80.00","register_revision":6}`).

### 3.3 `B.3` (`A03`) — Eligibility Review Hold Preservation vs Offer-Hold Bypass Reproduction
```text
[PROBE B3_A03] {"unprovOfferStaleWarn":true,"unprovOfferReasons":["Uploaded preparation timestamp (2026-12-23T15:28:46.038Z) is older than active Roster Revision v1 (2026-12-23T15:29:44.946Z).","1 matched student carries an unresolved review hold that will stay active unless fresh verified provenance clears it."],"unprovOfferConfirmStatus":200,"rt06After":{"status":"ELIGIBLE_APPROVED","stale_sync_pending":false},"rt04HoldIncStatus":"STAGED_PREVIEW","rt04HoldIncStaleWarn":true,"rt04HoldIncConfirmStatus":200,"rt04HoldIncConfirmBody":{"revisionNo":3},"rt04Held":{"status":"ELIGIBLE_APPROVED","stale_sync_pending":true,"flag_reason":"Academic record updated by RS-2026-27-RT-E764A84B (RT04-S) — review required"},"rt04HoldEvents":[{"action":"APPROVED_REV_1",...},{"action":"MARKED_STALE_ACADEMIC_SYNC",...},{"action":"HOLD_PRESERVED_UNVERIFIED_SOURCE",...}]}
```
- **What passed:** When `RT04` (`registerRevision = 2`) had an unresolved `ACADEMIC_SYNC` review hold, incremental unprovenanced reapproval preserved `stale_sync_pending = true` and recorded `HOLD_PRESERVED_UNVERIFIED_SOURCE`. (`audit-5-2-regressions-http` `A03` further proves `STALE_HOLD_CLEARED_BY_REVALIDATED_IMPORT` on verified fresh provenance.)
- **Defect Confirmed (`RT06` `registerRevision = 0` offer-hold bypass):**
  1. Student `RT06` (`registerRevision = 0`, `lastSyncedAt = null`) had an active `verified_offers` row (`OFF-RT06`) and an unresolved review hold (`stale_sync_pending = true`, `OFFER_CHANGE`).
  2. Coordinator staged an incremental upload omitting **both** `preparedAtUtc` and `academicRegisterRev`.
  3. Staging preview itself warned: `"1 matched student carries an unresolved review hold that will stay active unless fresh verified provenance clears it."`
  4. Yet `confirmRun` (`200 OK`) set `rt06After: {"status": "ELIGIBLE_APPROVED", "stale_sync_pending": false}`, silently clearing the offer hold because `eligibility.service.ts:965` defaults `run.asOf = clock_timestamp()` when `preparedAtUtc` is omitted, making `run.asOf > offer.updatedAt` in `canClearMemberHold()` (`eligibility.service.ts:2576–2590`) while `liveRegRev === 0` skipped the missing-revision check.

### 3.4 `B.7` (`A07`) — Authorization, Read-Only Historical Redaction & Participant COI
```text
[PROBE B7_A07] admAdjExcl: internalClassificationsRedacted=false, explicitlyExcludedRolls=["26RT02"] | crdAdjExcl: internalClassificationsRedacted=false, explicitlyExcludedRolls=["26RT02"] | viewAdjExcl: internalClassificationsRedacted=true, explicitlyExcludedRolls=[], omittedFlaggedRolls=[], heldForReviewRolls=[], removedFromSetRolls=["26RT02"] | unassAdjExcl: internalClassificationsRedacted=true, explicitlyExcludedRolls=[], removedFromSetRolls=["26RT02"] | crdNonAdj (Rev 3->5 skipping Rev 4): internalClassificationsRedacted=false, omittedFlaggedRolls=["26RT02"], explicitlyExcludedRolls=[] | unassNonAdj: internalClassificationsRedacted=true, removedFromSetRolls=["26RT02"] | coiCompareStatus=403 | wsCoiHidden=true, wsCoiCounts=null | wsViewIneligibleCnt=0, wsViewSeesStaged=0
```
- All restricted viewers (`VIEW_ONLY`, unassigned cross-drive coordinator) saw `internalClassificationsRedacted: true` and neutral `removedFromSetRolls` only; `403` and `counts: null` enforced for participant COI; non-adjacent manager comparison showed previously excluded `26RT02` under `omittedFlaggedRolls` rather than `explicitlyExcludedRolls` (minor non-leaky manager nuance only).

### 3.5 `B.8` & `B.9` (`A08`, `A10`) — Deterministic PG Lock Barriers (Both Orders + Branch vs Writeback Ack)
```text
[PROBE B8_A08_DETERMINISTIC] {"order1":{"eQueuedRows":1,"eWaitQuery":"select \"id\", \"season_id\" from \"app\".\"user_role_assignments\"...","syncStatus":200,"eligStatus":409,"eligCode":"STALE_REGISTER_DRIFT","rt04A08":{"stale_sync_pending":true,"stale_reason_types":["ACADEMIC_SYNC"]}},"order2":{"sQueuedRows":1,"sWaitQuery":"select \"id\" from \"app\".\"user_role_assignments\"...","eligStatus":200,"syncStatus":409,"syncCode":"AFFECTED_DRIVES_CHANGED"}}
[PROBE B9_A10_ACK_VS_BRANCH] {"ackQueuedRows":1,"ackWaitQuery":"select \"id\" from \"app\".\"user_role_assignments\"...","branchConfirmStatus":200,"ackStatusAfterCommit":409,"ackCode":"REGISTER_STATE_CHANGED","rt08Branch":"ECE"}
```
- Proved real PostgreSQL wait-queue blocking (`pg_stat_activity` `eQueuedRows=1`, `sQueuedRows=1`, `ackQueuedRows=1`) via shared lock hierarchy (`user_role_assignments FOR SHARE -> placement_seasons FOR UPDATE`), zero deadlocks, exact `409` rejection (`STALE_REGISTER_DRIFT`, `AFFECTED_DRIVES_CHANGED`, `REGISTER_STATE_CHANGED`), and preserved flags/branches.

### 3.6 `B.10` (`A15`), `B.11` (`A16`), `B.12` (`A12` & Negative DB Immutability)
- `[PROBE B10_A15]`: `{"invalidWbModeStatus":422,"invalidWbModeCode":"INVALID_IMPORT_MODE","overrideStatus":200,"overrideEffectiveMode":"FULL_REPLACEMENT"}` (plus `audit-5-2-regressions-http` `A15` verifies `409 IMPORT_MODE_MISMATCH` and auto `INCREMENTAL`).
- `[PROBE B11_A16_10501_ROWS]`: Generated `10,501`-entry run (`10,000` eligible + `501` omitted) -> `statusCode: 200`, `exportedTotalSheetRowsInclHeader: 10502`, `has10501CountText: true`, `hasExpectedExportedLabels: true`.
- `[PROBE B12_A12_PRIVS_SNAPSHOTS]`: Verified `portal_app` holds `SELECT, INSERT` on `eligibility_handoff_entries`, `register_sync_entries`, `roster_revisions`, `academic_semester_records` + column-level `UPDATE` ONLY on `academic_semester_records.is_latest` and `roster_revisions.is_finalized`. Preserved `registration_receipt_snapshot` (`{"rollNumber": "snapshot"}`) and PlaceD columns (`legacy_min_eligible_ctc_raw: "150"`, `blocking_offer_raw: "NONE"`).
- `[PROBE B12_NEGATIVE_DB]` (actual SQL `UPDATE`/`DELETE`/`TRUNCATE`/`DISABLE TRIGGER` attempts in PostgreSQL transactions):
  - `portal_app` & `portal_worker`: `42501 permission denied` on `UPDATE`/`DELETE`/`TRUNCATE`/`DISABLE TRIGGER` across `eligibility_handoff_entries`, `register_sync_entries`, `academic_semester_records.cgpa_value`, `roster_revisions.approved_count`; `portal_app` `UPDATE roster_revisions.is_finalized=false` blocked with `55000 IMMUTABLE_RECORD: finalized roster revision ... cannot be modified or un-finalized`.
  - `portal_migrator`: blocked with `55000 IMMUTABLE_RECORD` on `UPDATE`/`DELETE` `eligibility_handoff_entries`, `register_sync_entries`, and `roster_revisions`. *(Note: `portal_migrator` `UPDATE`/`DELETE` `academic_semester_records` returned `rowCount: 0` in that probe solely because `0` rows existed in `academic_semester_records` in that fresh RT fixture; `audit-5-2-regressions-http` `A09 & A12` exercised the `portal_app` `is_latest` guard on live rows.)*
  - `portal_readonly_audit`: `42501 permission denied for table register_sync_batches` (raw tables inaccessible).

---

## 4. Verification of Repository Integrity & Side Boundaries

- `git rev-parse HEAD` -> `4eaed2efae7830dec92c2614996639e6f37eeaad`
- `git tag -l "v0.5.2*"` -> `v0.5.2-audit-candidate`, `v0.5.2-remediation-candidate`, `v0.5.2a-eligibility-import-complete`
- `git remote -v` -> empty (`0` remotes configured)
- `git status --short` -> ONLY the new independent retest documentation files (zero edits to code, tests, migrations, `MASTER_DEVELOPMENT_PLAN.md`, or `C:\Users\hp\Desktop\PlaceMD-Audit-5.2\`).
