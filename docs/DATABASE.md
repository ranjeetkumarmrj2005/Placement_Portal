# NIT Delhi Placement Portal — Database Foundation (`Task 3.3` + Stage 4 & Audit Hardening)

> **Status:** Authoritative task completion status is tracked in [MASTER_DEVELOPMENT_PLAN.md](../MASTER_DEVELOPMENT_PLAN.md) · **PostgreSQL 18** + **Drizzle ORM** + **`pg-boss` v12**  
> **Related specs:** [WORKFLOWS.md](WORKFLOWS.md) · [PLACED_HANDOFF.md](PLACED_HANDOFF.md) · [DEMO_CASES.md](DEMO_CASES.md) · [ARCHITECTURE.md](ARCHITECTURE.md)  
> **Data policy:** 100% synthetic demo data (`@demo.invalid`, `https://demo.invalid/...`). Zero real student records, credentials, or PlaceD eligibility rules logic live in this database.

---

## 1. Schema Isolation & Key Architectural Guarantees

- **Zero `public` schema pollution:** All **`41` domain tables** (`42` base tables including `app.__drizzle_migrations`), enums, triggers, and **`3` read-only reporting views** reside inside the **`app`** schema (owned exclusively by `portal_migrator`). Background queues reside inside the separate **`pgboss`** schema (**`13` base tables**, **`3` pre-created queues**, managed exclusively by `portal_migrator`).
- **Authoritative time (`timestamptz` + `clock_timestamp()`):** All timestamps and deadlines use PostgreSQL `timestamp with time zone` (`timestamptz`) defaulting to `clock_timestamp()` (never `now()` / `transaction_timestamp()`), comparing absolute epoch instants directly with zero `AT TIME ZONE` stripping (`ARCHITECTURE.md` §4.1).
- **No duplicate PlaceD rules engine:** The portal stores approved roster provenance (`eligibility_handoff_runs`, `roster_revisions`, immutable `roster_revision_members`, `roster_entries`) and a strictly read-only mirror of PlaceD-derived fields (`placed_derived_snapshots`, keeping `legacy_min_eligible_ctc_raw` verbatim as text pending `Q03`/`Q11`). Zero eligibility rules or CTC multipliers are calculated inside SQL or portal code.
- **Unresolved institutional policies kept open (`Q01–Q19`):** `drives.allow_multiple_roles` (`Q05`), `user_role_assignments.can_create_drives` (`Q02`), `drive_roles.export_field_allowlist` (`Q03`), `participation_decisions.withdrawal_locked` (`Q01`), `placement_seasons.status` (`Q19`), and nullable `student_profiles` fields (`Q03`) remain configurable/deferred.
- **Hardened provenance, immutability & cross-record referential integrity:**
  - `app.prevent_mutation()` trigger rejects `UPDATE` and `DELETE` unconditionally (`ERRCODE 55000`) on **`audit_events`**, **`application_versions`**, **`eligibility_review_events`**, **`roster_revision_members`**, and **`resume_link_versions`** (`0010`).
  - Resume link version history (`0010_resume_link_versions.sql`): adds append-only `app.resume_link_versions` keyed by `(season_id, season_membership_id)` -> `season_memberships` with unique `(season_membership_id, version_number)`, `CHECK`s for HTTPS-only URLs (up to 2048 chars), explicit `link_type` (`GOOGLE_DRIVE_FILE`, `GOOGLE_DOCS`, `GOOGLE_DRIVE_FOLDER`, `DIRECT_PDF_URL`, `OTHER_HTTPS_LINK`, `CLEARED`), `change_source`, display-label length, and paired idempotency/SHA-256 columns. Backfills existing non-null `season_memberships.current_resume_url` rows non-destructively (and `seed.ts` creates `v1` `SEED_BACKFILL` atomically on fresh databases per `PM-06`), while keeping `season_memberships.current_resume_url` as the single active source of truth shared between Season Registration and Resume Management (updating a link never modifies `application_versions.submitted_resume_url` or immutable `registration_receipt_snapshot`; `Q14` PDF storage remains pending).
  - Season registration receipt & immutability guard (`0006_season_registration_receipts.sql`, `0007_registration_receipt_snapshot.sql`): adds `draft_saved_at`, `registration_receipt_code` (unique partial index, formula-safe `CHECK`), `registration_idempotency_key` + `registration_payload_sha256` (unique per `(season_id, key)`, paired nullability & 64-char hash `CHECK`), `registration_confirmed_at`, and minimal immutable `registration_receipt_snapshot` (`jsonb` object `CHECK`, storing `permanentAddressProvided` boolean without duplicating raw permanent address text, `submittedResumeUrl`, authoritative academic snapshot, `bonafideStatusAtSubmit`, `registrationStatusAtSubmit`, `reviewAcknowledged`, and `reviewAcknowledgedAt`) on `season_memberships`. **`guard_season_membership_registration()`** blocks reassigning `season_id`/`user_id`, reverting submitted registrations (`VERIFIED_ACTIVE`/`PENDING_VERIFY`) back to `COHORT_PRELOADED`/`DRAFT`, or altering receipt, idempotency, submission timestamps, or `registration_receipt_snapshot` once set (`ERRCODE 55000`; `EXECUTE` revoked from `PUBLIC`).
  - Academic correction request hardening (`0008_academic_correction_hardening.sql` + `0009_correction_active_overlap_guard.sql`): adds `season_id` (composite FK `(season_id, season_membership_id)` -> `season_memberships`), `semester_number`, `score_scale`, `source_register_revision`, `idempotency_key` + `payload_sha256` (unique per `(season_membership_id, key)`), `writeback_id` FK -> `writeback_records`, and partial unique index `uq_academic_correction_active_field` preventing overlapping in-flight requests per field/semester across **both** `SUBMITTED` and `APPROVED_PENDING_REGISTER_SYNC` (`0009`). **`guard_academic_correction_request()`** blocks `DELETE`, provenance mutation, illegal state transitions (forward-only: `SUBMITTED` -> `APPROVED_PENDING_REGISTER_SYNC`/`REJECTED`, `APPROVED_PENDING_REGISTER_SYNC` -> `RECONCILED_WITH_REGISTER`), decision/writeback overwrite, and self-review (`ERRCODE 42501` against `season_memberships.user_id`; `EXECUTE` revoked from `PUBLIC`).
  - Finalized eligibility roster lock (`0004`–`0005`): `roster_revisions.is_finalized` transitions `false -> true` once (column-level `UPDATE (is_finalized)` grant only for `portal_app`); **`guard_roster_revision_member_insert()`** rejects any `INSERT` into a finalized revision or beyond `approved_count` (`ERRCODE 55000`, serialized via advisory lock), and deferred **`assert_roster_revision_finalized()`** blocks committing unfinalized or count-mismatched revisions (safe across flat transactions and nested savepoints).
  - `app.prevent_published_result_tamper()` trigger forbids `DELETE` and edits to historical columns (`round_id`, `drive_role_id`, `application_id`, `season_membership_id`, `outcome`, `source_batch_ref`, `published_by_user_id`, `published_at`, `revision_no`) on published `completed_round_results`, permitting forward-only supersession (`is_superseded: false -> true`).
  - `CHECK` constraints block self-review on **`academic_correction_requests`** and **`eligibility_appeals`**, enforce non-`NaN`/non-negative compensation values, score-scale bounds (`PERCENTAGE` `0–100`, `CGPA_10` `0–10`, `CGPA_4` `0–4`), two-way `is_prefinal_ppo = (offer_origin = 'PRE_FINAL_YEAR_PPO')`, channel-status compatibility on `logical_notifications`, `provider_message_id` on `ACCEPTED_BY_PROVIDER`, and state-dependent actor/reason/timestamp completeness.
  - `app.prevent_self_member_action()` trigger rejects self-approval (`ERRCODE 42501`, `SELF_ACTION_FORBIDDEN`) on **`verified_offers`**, **`selections`**, and **`student_profiles` (Bonafide)** — even across canonical dual-role identities (`USR-S11`).
  - Trigger function `EXECUTE` rights are explicitly revoked from `PUBLIC` (`grants.ts`).
  - Composite foreign keys enforce exact alignment across `season_id`, `drive_id`, `drive_role_id`, `season_membership_id`, `round_id`, `application_id`, `roster_revision_id`, `roster_entry_id`, `source_handoff_run_id` (`(season_id, drive_role_id, source_handoff_run_id)` -> `eligibility_handoff_runs` per `0013` / `PM-05`, preserving nullable `source_handoff_run_id`), `source_round_result_id`, `final_round_result_id`, and `selection_id` across all core tables. Stage `5.2` roster creation must additionally enforce handoff-run approval status, freshness, scope, and COI checks inside the same transaction.

---

## 2. Entity-Relationship Diagram (`app` Schema — 37 Domain Tables / 38 Base Tables)

```mermaid
erDiagram
    placement_seasons ||--o{ season_memberships : "has"
    placement_seasons ||--o{ user_role_assignments : "scopes"
    placement_seasons ||--o{ drives : "hosts"
    placement_seasons ||--o{ register_sync_batches : "stages"
    placement_seasons ||--o{ writeback_records : "reconciles"
    placement_seasons ||--o{ audit_events : "scopes"
    users ||--o{ external_identities : "binds (iss, sub)"
    users ||--o{ sessions : "opens"
    users ||--o{ user_role_assignments : "holds"
    users ||--o{ season_memberships : "registers as"
    users ||--o{ drive_assignments : "assigned"
    users ||--o{ logical_notifications : "receives"
    users ||--o{ audit_events : "acts / targeted"

    season_memberships ||--o{ resume_link_versions : "append-only URL history"
    season_memberships ||--|| student_profiles : "sensitive PII / Bonafide"
    season_memberships ||--o{ academic_semester_records : "multi-semester CGPA"
    season_memberships ||--o{ academic_correction_requests : "requests"
    season_memberships ||--o{ writeback_records : "reconciles"
    season_memberships ||--o{ placed_derived_snapshots : "PlaceD mirror (read-only)"

    drives ||--o{ drive_assignments : "assigns staff"
    drives ||--o{ drive_roles : "contains (season, drive)"
    drive_roles ||--o{ drive_role_questions : "versions"
    drive_roles ||--o{ recruitment_rounds : "orders (role, id)"

    drive_roles ||--o{ eligibility_handoff_runs : "stages v1/v2"
    eligibility_handoff_runs ||--o{ eligibility_handoff_entries : "logs rows"
    eligibility_handoff_runs ||--o{ roster_revisions : "provenance (season, role, id)"
    drive_roles ||--o{ roster_revisions : "snapshots (season, role, id)"
    roster_revisions ||--o{ roster_revision_members : "immutable member set"
    season_memberships ||--o{ roster_revision_members : "captured in"
    roster_revisions ||--o{ roster_entries : "tracks mutable status"
    season_memberships ||--o{ roster_entries : "has"
    drive_roles ||--o{ eligibility_appeals : "receives"
    roster_entries ||--o{ eligibility_review_events : "audits (role, member, id)"

    drive_roles ||--o{ applications : "accepts (season, drive, role)"
    season_memberships ||--o{ applications : "submits (season, member)"
    applications ||--o{ application_versions : "freezes v1..vN (role, app)"
    roster_revisions ||--o{ application_versions : "grounds (role, roster)"

    recruitment_rounds ||--o{ completed_round_results : "records Round k (role, round)"
    applications ||--o{ completed_round_results : "evaluated in (role, member, app)"
    recruitment_rounds ||--o{ participation_decisions : "tracks Round k+1 (role, round)"
    completed_round_results ||--o{ participation_decisions : "source (role, member, res)"
    completed_round_results ||--o| selections : "final select (role, member, res)"
    applications ||--o| selections : "selected (role, member, app)"
    selections ||--o| verified_offers : "distinct verify (role, member, sel)"
    season_memberships ||--o{ verified_offers : "receives (season, member)"
    drives ||--o{ verified_offers : "optional (season, drive)"
    drive_roles ||--o{ verified_offers : "optional (drive, role)"

    drive_roles ||--o{ notification_batches : "previews"
    notification_batches ||--o{ logical_notifications : "groups"
    logical_notifications ||--o{ delivery_attempts : "attempts"
```

---

## 3. Domain Modules & How Later Stages Extend Them

| Module File | Tables (35 Total) | Later Stage Extension Path |
|---|---|---|
| [identity.ts](../packages/db/src/schema/identity.ts) | `placement_seasons`, `users`, `external_identities`, `sessions`, `user_role_assignments`, `season_memberships`, **`resume_link_versions`** (`7`) | `4.1` wires `sessions` + `(idp_issuer, idp_subject)` guard (`9.2` OIDC); `4.2` drives `DRAFT` → `VERIFIED_ACTIVE` registration; `4.4` updates `current_resume_url` and appends immutable `resume_link_versions` atomically. |
| [records.ts](../packages/db/src/schema/records.ts) | `student_profiles`, `academic_semester_records`, `register_sync_batches`, `academic_correction_requests`, `writeback_records`, `placed_derived_snapshots` (`6`) | `4.3` implements individual correction requests + stale recovery (`0011`–`0012`); bulk verified academic register sync preview/confirm is deferred to `5.2` (`PM-14`); `7.4` & `D.4` reconcile `writeback_records` (`ack_id`, `register_rev`). |
| [drives.ts](../packages/db/src/schema/drives.ts) | `drives`, `drive_assignments`, `drive_roles`, `drive_role_questions`, `recruitment_rounds`, **`drive_role_deadline_history`**, **`drive_role_revisions`** (`7`) | `5.1` implements drive/role CRUD, `Q05` toggle, A3 3-state compensation disclosures, append-only revision/deadline history (`0014`–`0015`), and selective cancellation; `6.3` manages question versions; `7.1` orders rounds & marks single active `is_final`. |
| [eligibility.ts](../packages/db/src/schema/eligibility.ts) | `eligibility_handoff_runs`, `eligibility_handoff_entries`, `roster_revisions`, **`roster_revision_members`**, `roster_entries`, `eligibility_appeals`, `eligibility_review_events` (`7`) | `5.2` parses hardened `.xlsx` into staging entries & writes immutable `roster_revisions` + `roster_revision_members`; `5.3` resolves private appeals & flagged revalidation rows (`Q04`/`Q15`). |
| [applications.ts](../packages/db/src/schema/applications.ts) | `applications`, `application_versions` (`2`) | `6.2` locks `drive_roles` `FOR SHARE`, evaluates `clock_timestamp() < cutoff_at`, and appends immutable `v1..vN` snapshots (`Q16`); `6.4` exports strictly via `export_field_allowlist`. |
| [rounds.ts](../packages/db/src/schema/rounds.ts) | `completed_round_results`, `participation_decisions`, `selections`, `verified_offers` (`4`) | `7.1–7.2` stage/publish partial results (creating `participation_decisions` independently of `withdrawal_locked`); `7.4` separates `selections` from `verified_offers` (4 job types, `is_prefinal_ppo`, separate CTC/stipend). |
| [communications.ts](../packages/db/src/schema/communications.ts) | `notification_batches`, `logical_notifications`, `delivery_attempts`, `audit_events` (`4`) | `5.4` & `7.3` insert via `ON CONFLICT (idempotency_key) DO NOTHING` + `payload_sha256` validation, atomic worker claim/lease, Mailpit dispatch, and `UNCERTAIN_NEEDS_RECONCILE` sweeper. |

### Operational Read-Only Views (`0001_security_triggers_views.sql`)
- **`app.v_unacknowledged_writebacks`** — surfaces `PENDING_WRITEBACK`, `DISPATCHED_UNACKNOWLEDGED`, `CONFLICT_REJECTED`, and `RECONCILE_REQUIRED` rows (`PLACED_HANDOFF.md` §16.2). Projects `roll_number`, `entity_type`, `entity_id`, `status`, and ack fields only (zero `payload_delta`, emails, phone, DOB, address, PwD, or resume URLs).
- **`app.v_delivery_reconciliation_queue`** — surfaces email rows in `UNCERTAIN_NEEDS_RECONCILE`, `DELIVERY_FAILED`, or `BOUNCED_AFTER_ACCEPT` (`WORKFLOWS.md` §3.8). Zero recipient addresses, subjects, or body previews.
- **`app.v_roster_revision_summary`** — read-only revision history joined to drive/role codes.

---

## 4. Database Role Separation Matrix (`grants.ts`)

| Role | Purpose | Permitted | Explicitly Denied |
|---|---|---|---|
| **`portal_migrator`** | Deploy-time migrations, `pg-boss` schema/queue creation, grants | Schema ownership (`app`, `pgboss`), `CREATE ON DATABASE` (required by Drizzle `CREATE SCHEMA IF NOT EXISTS`), DDL, `drizzle-kit`, pre-creating queues, `REINDEX` | Never injected into `api` or `worker` runtime environments. |
| **`portal_app`** | `apps/api` runtime | `SELECT`/`INSERT`/`UPDATE` on mutable domain tables; `SELECT`/`INSERT` on immutable tables (`audit_events`, `application_versions`, `eligibility_review_events`, `roster_revisions`, `roster_revision_members`); `SELECT` on views; `pg-boss` `send(..., { db: fromDrizzle(tx, sql) })` (`SELECT`/`INSERT` on job tables) + `pgboss.instance` heartbeat | Zero DDL, `TRUNCATE`, `DISABLE TRIGGER`, `GRANT`, or `session_replication_role`; **no `UPDATE`/`DELETE` on immutable tables**; **no `DELETE` on core domain tables**; **no write to `pgboss.bam`**; `migrate: false`, `supervise: false`, `reindex: false`. |
| **`portal_worker`** | `apps/worker` runtime | Minimal column `SELECT` on `users(id, institutional_email, status)`, `drive_roles(id, status, cutoff_at)`, `participation_decisions(...)`; `SELECT`/`UPDATE` on `logical_notifications`; `SELECT`/`INSERT`/`UPDATE` on `delivery_attempts`; `INSERT` on `audit_events`; operational `pgboss` DML incl. queue retention cleanup on `pgboss.job*`, `pgboss.instance` heartbeats, and column-level `UPDATE (cron_on, flow_on, monitor_backoff_on)` on `pgboss.version` | Zero DDL, `TRUNCATE`, `DISABLE TRIGGER`, `GRANT`, or `session_replication_role`; **no `SELECT` on `student_profiles`/`sessions`**; **no write to `applications`, `verified_offers`, `roster_revisions`, `roster_revision_members`, `users`, `drive_roles`**; **no write to `pgboss.bam`** or `pgboss.version.{version,bam_on,reindex_on}`; `migrate: false`, `reindex: false`. |
| **`portal_readonly_audit`** | Oversight / IT audit reporting | `SELECT` only on `audit_events`, `v_unacknowledged_writebacks`, `v_delivery_reconciliation_queue`, `v_roster_revision_summary` | Zero write/DDL/trigger-function `EXECUTE` anywhere; zero direct `SELECT` on base tables (`student_profiles`, `sessions`, `writeback_records`, `logical_notifications`, `roster_revisions`, `season_memberships`). |

*(RLS policies and server-side RBAC/COI integration tests complement these DB grants in Stage `4.1` and `8.3` — DB roles alone are never a substitute for endpoint authorization tests.)*

---

## 5. Migrations, Synthetic Seed, Integration Tests & Safe Local Commands (Windows PowerShell)

All scripts bind strictly to loopback **`127.0.0.1:5433`** (`postgres:18-alpine`) — never touch local PostgreSQL 19 on `5432`.

```powershell
# Load .env into current session (do not commit .env)
Get-Content .env | ForEach-Object {
  if ($_ -match '^\s*([A-Za-z_][A-Za-z0-9_]*)=(.*)$') { Set-Item "Env:$($Matches[1])" $Matches[2] }
}

# Build workspace packages first (`dist/` exports required) & run migrations `0000–0013` + pg-boss + grants (idempotent)
pnpm build
pnpm --filter @placemd/db db:migrate

# Run synthetic demo seed (hard-blocked if NODE_ENV=production, APP_MODE!=demo, or non-local DB)
pnpm --filter @placemd/db db:seed

# Optional strictly additive Stage 4 local-review fixture (placemd_dev)
node packages/db/dist/seed-local-review-demo.js

# Run designated live PostgreSQL 18 integration suite (FAIL-CLOSED — never silently skips!)
$env:TEST_MIGRATOR_DATABASE_URL = 'postgresql://portal_migrator:local_dev_migrator_only@127.0.0.1:5433/placemd_test'
$env:TEST_APP_DATABASE_URL      = 'postgresql://portal_app:local_dev_app_only@127.0.0.1:5433/placemd_test'
$env:TEST_WORKER_DATABASE_URL   = 'postgresql://portal_worker:local_dev_worker_only@127.0.0.1:5433/placemd_test'
$env:TEST_READONLY_DATABASE_URL = 'postgresql://portal_readonly_audit:local_dev_readonly_only@127.0.0.1:5433/placemd_test'
pnpm test:integration
```

### Safe Reset Rule
- `assertSafeLocalResetUrl()` in [packages/db/src/index.ts](../packages/db/src/index.ts) aborts any destructive reset or synthetic seed targeting a non-loopback host or any database other than **`placemd_dev`** or **`placemd_test`**.
- **Pre-created `pg-boss` queues** (created solely by `portal_migrator` in `migrate.ts`): `notification.email.dispatch`, `notification.reminder.sweep`, `drive.close.check`.

### Versioned Migration Files
- [0000_init_data_foundation.sql](../packages/db/drizzle/0000_init_data_foundation.sql) — Drizzle-generated `app` schema, enums, initial `33` domain tables, PK/FK, `UNIQUE`, partial indexes, `CHECK` constraints (`timestamptz` + `clock_timestamp()`).
- [0001_security_triggers_views.sql](../packages/db/drizzle/0001_security_triggers_views.sql) — `app.prevent_mutation()`, `app.prevent_self_member_action()`, and `3` operational read-only views.
- [0002_integrity_hardening.sql](../packages/db/drizzle/0002_integrity_hardening.sql) — adds immutable `roster_revision_members` (`34`th domain table), cross-record composite `UNIQUE` / `FOREIGN KEY` constraints across eligibility/applications/rounds/participation/selections/offers, partial unique active selection index, score-scale/compensation/`NaN`/state-dependent `CHECK` constraints.
- [0003_integrity_triggers.sql](../packages/db/drizzle/0003_integrity_triggers.sql) — immutability trigger on `roster_revision_members` and `app.prevent_published_result_tamper()` on `completed_round_results`.
- [0004_roster_is_finalized.sql](../packages/db/drizzle/0004_roster_is_finalized.sql) — adds `roster_revisions.is_finalized` (`boolean NOT NULL DEFAULT false`).
- [0005_roster_finalization_triggers.sql](../packages/db/drizzle/0005_roster_finalization_triggers.sql) — one-way finalization guard on `roster_revisions`, `BEFORE INSERT` guard on `roster_revision_members`, and deferred commit-time count/finalization assertion.
- [0006_season_registration_receipts.sql](../packages/db/drizzle/0006_season_registration_receipts.sql) — season registration draft/receipt codes and `(season_id, idempotency_key)` uniqueness.
- [0007_registration_receipt_snapshot.sql](../packages/db/drizzle/0007_registration_receipt_snapshot.sql) — immutable `registration_receipt_snapshot` JSONB and `guard_season_membership_registration()` trigger (`55000`).
- [0008_academic_correction_hardening.sql](../packages/db/drizzle/0008_academic_correction_hardening.sql) — academic correction request provenance, composite FK, idempotency pair, `writeback_id`, and `guard_academic_correction_request()` trigger (`55000`/`42501`).
- [0009_correction_active_overlap_guard.sql](../packages/db/drizzle/0009_correction_active_overlap_guard.sql) — expands `uq_academic_correction_active_field` to cover both `SUBMITTED` and `APPROVED_PENDING_REGISTER_SYNC`.
- [0010_resume_link_versions.sql](../packages/db/drizzle/0010_resume_link_versions.sql) — append-only `app.resume_link_versions` (`35`th domain table), HTTPS/type/source/idempotency `CHECK`s, `trg_resume_link_versions_immutable` (`app.prevent_mutation()`), `SELECT`/`INSERT`-only grants for `portal_app`, and non-destructive backfill.
- [0011_batch1_correction_recovery_scale_contact.sql](../packages/db/drizzle/0011_batch1_correction_recovery_scale_contact.sql) — **Batch 1 (`PM-08`, `PM-09`, `PM-10`)** generated cleanly after reconciling `meta/0010_snapshot.json` (`PM-04`). Adds `SUPERSEDED_STALE` to `academic_correction_status`, `student_profiles.contact_revision` (`DEFAULT 0 NOT NULL`, `>= 0` `CHECK`), and `academic_correction_requests.{source_contact_revision, current_value_scale_snapshot, superseded_by_user_id, superseded_reason, superseded_at, superseded_by_correction_id}` with FKs and `::text`-safe `CHECK`s.
- [0012_correction_stale_recovery_triggers.sql](../packages/db/drizzle/0012_correction_stale_recovery_triggers.sql) — updates `app.guard_academic_correction_request()` to lock `current_value_scale_snapshot` and `source_contact_revision`, allow `APPROVED_PENDING_REGISTER_SYNC -> SUPERSEDED_STALE`, lock terminal rows, and reject self-supersede (`ERRCODE 42501`).
- [0013_roster_provenance_composite_fk.sql](../packages/db/drizzle/0013_roster_provenance_composite_fk.sql) — **Batch 3 (`PM-05`)** replaces the single-column `roster_revisions.source_handoff_run_id` FK with `uq_handoff_runs_season_role_id` (`UNIQUE (season_id, drive_role_id, id)`) + composite `fk_roster_revisions_source_handoff_role` (`FOREIGN KEY (season_id, drive_role_id, source_handoff_run_id)` -> `eligibility_handoff_runs`, `ON DELETE RESTRICT`, keeping `source_handoff_run_id` legitimately nullable). Statement ordering places `ADD CONSTRAINT UNIQUE` before `ADD CONSTRAINT FOREIGN KEY`.
- [0014_stiff_khan.sql](../packages/db/drizzle/0014_stiff_khan.sql) — **Task `5.1`** adds `work_mode` and `compensation_disclosure_status` (`NOT_SET`, `DISCLOSED`, `UNDISCLOSED`), drive profile/idempotency columns (`https://` & paired-hash `CHECK`s), role A3 disclosure/breakdown/criteria/tentative-step/close columns (with backfill `UPDATE` before `chk_drive_roles_ctc_disclosure_pair`), updated `chk_drive_roles_publish_complete` across all 4 `job_type`s, and append-only `app.drive_role_deadline_history` + `app.drive_role_revisions` (`36`th & `37`th domain tables).
- [0015_drive_lifecycle_triggers.sql](../packages/db/drizzle/0015_drive_lifecycle_triggers.sql) — **Task `5.1`** adds `app.prevent_mutation()` immutability triggers on `drive_role_deadline_history` & `drive_role_revisions`, `app.guard_drive_lifecycle()` (blocks `DELETE`, reopening `CANCELLED`, `PUBLISHED -> DRAFT`, clearing last recruiter contact while any role is `PUBLISHED_OPEN`), `app.guard_drive_role_lifecycle()` (blocks `DELETE`, adding to `CANCELLED` drive, exiting `CANCELLED`, reverting to `DRAFT`, reopening `CLOSED`, publishing without recruiter contact), `REVOKE EXECUTE FROM PUBLIC`, and non-destructive baseline `drive_role_revisions` backfill. Least-privilege ACLs (`SELECT, INSERT` for `portal_app`; `SELECT` for `portal_readonly_audit`; `EXECUTE` on trigger funcs for `portal_app`) are synchronized inside [grants.ts](../packages/db/src/grants.ts).
- [0016_sharp_ben_grimm.sql](../packages/db/drizzle/0016_sharp_ben_grimm.sql) — **Task `5.1` review corrections** adds `drive_documents`, append-only `drive_document_versions` (`64 B`–`10 MiB`, `application/pdf`, SHA-256, unique `storage_key`), soft-unlink `drive_document_roles` (composite FKs blocking cross-drive links), schema-only `application_reconfirmations` foundation (`38`th–`41`st domain tables), `drive_assignments.{revoked_by_user_id, revoke_reason}`, `drive_role_revisions.{change_categories, is_material_change, requires_reconfirmation, reconfirmation_cutoff_at, linked_document_version_ids}`, `'REOPENED'` change type, and nullable `application_versions.{drive_role_revision_id, jd_document_version_ids}`.
- [0017_drive_doc_and_reopen_triggers.sql](../packages/db/drizzle/0017_drive_doc_and_reopen_triggers.sql) — **Task `5.1` review corrections** installs `trg_drive_document_versions_immutable` (`app.prevent_mutation()`) and updates `app.guard_drive_role_lifecycle()` to permit `CLOSED -> PUBLISHED_OPEN` **only** when `cutoff_at > clock_timestamp()`, `deadline_revision_no` is incremented, new cutoff exceeds old cutoff, parent drive is not `CANCELLED`, and recruiter contact is present (`CANCELLED` remains strictly terminal; `SELECT, INSERT` only on `drive_document_versions` for `portal_app`).
- [0018_sweet_karen_page.sql](../packages/db/drizzle/0018_sweet_karen_page.sql) — **Task `5.2a`** extends `eligibility_handoff_runs` (`import_mode`, `source_filename`, `normalized_set_hash`, `expected_base_roster_rev`, diff counts `total_rows`/`valid_eligible_count`/`added_count`/`retained_count`/`omitted_flagged_count`/`explicit_needs_review_count`/`explicit_ineligible_count`, `stale_reasons`, `error_summary`, `chk_handoff_runs_import_mode`) and `eligibility_handoff_entries` (`severity`, `is_blocking`, `uploaded_full_name`, `uploaded_branch`, `message`, `uq_handoff_entries_run_row`, `chk_handoff_entries_severity`). Zero new tables (`41` domain tables total). Existing `grants.ts` ACLs cover `eligibility_handoff_*` and `roster_*`.

### Test Database Isolation & Hybrid Migration Baseline (`PM-12`, `PM-04`)
- **Fail-closed test preflight ([test-db-guard.ts](../packages/db/src/test-db-guard.ts)):** All database-writing test launchers (`run-integration.mjs`, `run-security.mjs`) and direct integration suites validate every resolved URL before any socket write or DDL: loopback only (unless strict `CI=true` + `PLACEMD_ALLOW_CI_TEST_DB=1` + `*_test`), explicit port `5433` (port `5432` forbidden), database `placemd_test` (`placemd_dev`/`postgres`/templates forbidden), zero query/fragment overrides, matching roles/endpoints, and a read-only probe verifying `current_database()`, `current_user`, PostgreSQL major `18`, and `transaction_read_only = 'on'`.
- **Hybrid Drizzle + SQL migration rule:** `meta/0010_snapshot.json` is the reconciled baseline matching `0000–0010` while keeping applied SQL hashes untouched. Always generate schema DDL via `drizzle-kit generate`; whenever adding a companion hand-authored trigger/function SQL migration (like `0012`), append its `_journal.json` entry (UTF-8 without BOM) and matching `meta/<NNNN>_snapshot.json` (new `id`, chained `prevId`) so `drizzle-kit generate` remains a clean no-op.
