# NIT Delhi Placement Portal — Roles, Permissions & State Workflows

> **Document status:** Task `0.3` baseline specification (authoritative task completion status tracked in [MASTER_DEVELOPMENT_PLAN.md](../MASTER_DEVELOPMENT_PLAN.md)) · 18 December 2026  
> **Authoritative tracker:** [MASTER_DEVELOPMENT_PLAN.md](../MASTER_DEVELOPMENT_PLAN.md)  
> **Scope:** Role-based access control, coordinator assignment & conflict-of-interest guardrails, bulk operation safety, state transition tables across all workflows, and concrete scenario verification.

---

## Classification Legend

Every rule in this document is tagged explicitly so unresolved institutional policies are never mistaken for finalized requirements:

- **`[CONFIRMED]`** — Specified by the project owner (institutional sign-off remains separate).
- **`[DEMO DEFAULT]`** — Provisional default approved for synthetic demo design (`0.3–8.4`), **PENDING CONFIRMATION** (`Q01`, `Q05`, `Q06`, `Q12`, `Q13`, `Q16`).
- **`[PROPOSED]`** — Engineering/workflow specification proposed in Task `0.3` for review.
- **`[PENDING]`** — Unresolved institutional policy or operational detail linked to `Q01–Q19` in [MASTER_DEVELOPMENT_PLAN.md](../MASTER_DEVELOPMENT_PLAN.md#L560-L584).

---

## 1. Detailed User-Role Permission Matrix

All permissions are **server-enforced** on every API request, file upload, and download link. Unknown or ungranted permissions are **denied by default**.

| Area | Capability | Student | T&P Coordinator | Administrator | System Worker | Classification & Notes |
|---|---|---|---|---|---|---|
| **Season & Cohort** | Create/open/archive placement season | Deny | Deny | Allow | Deny | `[PROPOSED]` (`Q19`) |
| | Preload/sync verified graduating cohort | Deny | Deny | Allow (preview + confirm) | Deny | `[DEMO DEFAULT Q12]` |
| | Register once for active season | Allow (own) | Own Student context only | Deny (no routine impersonation) | Deny | `[CONFIRMED]` |
| **Academics & Offers** | View own verified academics & offers | Allow (own) | Own Student context only | Allow (authorized scope) | Deny | `[CONFIRMED]` |
| | View another student's academics/offers | Deny | Minimum assigned-drive fields only | Authorized scope only (audited) | Deny | `[PROPOSED]` (`Q02`, `Q03`) |
| | Submit individual correction request | Allow (own) | Own Student context only | Deny | Deny | `[CONFIRMED]` |
| | Review/approve academic correction & trigger register sync | Deny | Review if delegated (`Q02`); **never self** | Allow with reason; **never self** | Reconcile writeback ack | `[CONFIRMED]` (`Q02`, `Q03`, `Q13`) |
| | Bulk update verified academic records *(deferred to `5.2`; individual corrections in `4.3`)* | Deny | Deny (unless explicitly delegated; **never self-affected**) | Allow (preview + diff + audit; **never self-affected**) | Flag impacted drives & conflicts | `[CONFIRMED]` (Refinements #4 & #5; `PM-14` scope alignment) |
| **Resume URLs** | Update/preview own profile resume URL | Allow (own) | Own Student context only | Deny | Deny | `[CONFIRMED]` (`Q14`) |
| | View another student's submitted resume URL | Deny | Assigned drive applicants only | Authorized scope only | Deny | `[PROPOSED]` |
| **Coordinator Scope** | Assign/revoke coordinators on a Drive | Deny | Deny | Allow (audited) | Deny | `[PROPOSED]` (`Q13`) |
| | Create a new Drive shell (`DRAFT`) | Deny | Allow if season-authorized (`Q02`); auto-assigns creator (`2.1`) | Allow (authorized scope) | Deny | `[PROPOSED]` (`Q02`, `Q13`) |
| | Manage Drive where actor is an applicant/eligible | N/A | **Deny** (`[DEMO DEFAULT Q13]`) | Allow only if non-self; audited | Deny | `[DEMO DEFAULT Q13]` / `[PENDING]` |
| **Drives & Roles** | Edit/publish/close existing `Drive` & `DriveRole` | Deny | Allow (assigned drives only; subject to `Q13`) | Allow (authorized scope) | Auto-close at cutoff | `[CONFIRMED]` / `[PROPOSED]` |
| | Cancel `Drive` or individual `DriveRole` | Deny | Allow (assigned drives, with reason) | Allow (with reason) | Cancel unstarted activities & future reminders | `[CONFIRMED]` (Refinement #6) |
| **Eligibility** | Stage, validate & approve Excel roster import | Deny | Allow (assigned drives; **never self-affected**) | Allow (**never self-affected**) | Parse & validate only | `[CONFIRMED]` / `[PROPOSED]` |
| | Submit private eligibility appeal | Allow (own) | Own Student context only | Deny | Deny | `[CONFIRMED]` |
| | Resolve eligibility appeal or flagged eligibility | Deny | Review/decide if delegated; **never self** | Allow with reason; **never self** | Deny | `[CONFIRMED]` (`Q02`, `Q04`, `Q13`, `Q15`) |
| **Communications** | Preview audience & publish private invites | Deny | Allow (assigned drives) | Allow (authorized scope) | Enqueue & deliver | `[CONFIRMED]` |
| | Preview & send general batch announcement | Deny | Allow (assigned drives; no PII/outcomes) | Allow | Enqueue & deliver | `[CONFIRMED]` |
| **Applications** | Save draft & submit/amend application | Allow (own, `< cutoff` & eligible & open) | Own Student context only | Deny routine impersonation | Lock at `>= cutoff` | `[CONFIRMED]` / `[DEMO DEFAULT Q06, Q16]` |
| | Export closed applicant workbook (`.xlsx`) | Deny | Allow (assigned drives, if permitted) | Allow (audited) | Generate safe XLSX | `[CONFIRMED]` (`Q02`) |
| **Rounds & Results** | Configure ordered rounds & mark `is_final` | Deny | Allow (assigned drives) | Allow (authorized scope) | Deny | `[CONFIRMED]` |
| | Stage, preview & publish round outcomes | Deny | Allow (assigned drives; **never self-affected**) | Allow (**never self-affected**) | Deny | `[CONFIRMED]` (`Q07`, `Q13`) |
| | Correct/supersede published round results | Deny | Authorized/escalated per `Q07`/`Q18` (**never self**) | Allow with reason (**never self**) | Emit superseding notices | `[PENDING Q07, Q18]` |
| **Participation** | Confirm participation for upcoming qualified round | Allow (own, including when `withdrawal_locked == true`) | Own Student context only | Exceptional override only (audited) | Send targeted reminders | `[CONFIRMED]` (`Q01`) |
| | Withdraw from upcoming qualified round | Allow (own, only when `withdrawal_locked == false`) | Own Student context only | Exceptional override only (audited) | Cancel pending reminders | `[CONFIRMED]` (`Q01`) |
| **Offers & Audit** | Record final-round `Selection` (distinct from offer) | Deny | Allow (assigned drives; **never self**) | Allow (**never self**) | Deny | `[CONFIRMED]` |
| | Record `VerifiedOffer` & trigger register writeback | Deny | Deny (unless explicitly delegated; **never self**) | Allow with evidence (**never self**) | Flag impacted drives | `[CONFIRMED]` (`Q02`, `Q08`) |
| | View system audit logs & delivery failure/reconcile queue | Deny | Own assigned drive operational history only | Allow (restricted & audited) | Write redacted logs | `[CONFIRMED]` / `[PROPOSED]` |

---

## 2. Coordinator Assignment, Dual-Role Access, Conflict-of-Interest & Bulk Guardrails

### 2.1 Drive Creation vs. Drive Assignment Scoping `[PROPOSED]`
To resolve the lifecycle between drive creation and drive-scoped permissions:
1. **Creation Path (`Q02`):** An `Administrator` can always create a `Drive` and assign coordinators via `DriveAssignment(drive_id, user_id, scope_flags, assigned_by, assigned_at)`. Where season permissions grant a `T&P Coordinator` drive-creation authority (`Q02`), creating a new `Drive` executes atomically with creating the creator's initial `DriveAssignment` (`DRAFT` scope).
2. **Existing-Drive Scoping:** Once a `Drive` exists, **all** coordinator reads, edits, staging imports, previews, publications, exports, and round actions require an active `DriveAssignment` for that `drive_id`. Unassigned drives return `403 FORBIDDEN` without leaking drive existence.
3. **Assignment Reassignment on Conflict:** If the creator/assigned coordinator later becomes an eligible or applied student in that `Drive` (`Q13` demo default), `DriveAssignment` is automatically suspended/blocked (`403 CONFLICT_OF_INTEREST_DRIVE_LOCK`) and management transfers to another assigned coordinator or `Administrator`.

### 2.2 Dual-Role Context Separation `[CONFIRMED]`
Because Student Placement Coordinators may simultaneously be graduating students in the same season:
1. **Explicit Context Separation:** The UI/session clearly separates `Student Context` (personal profile, own applications, own inbox) from `Coordinator Context` (assigned drives only).
2. **Dual Attribution in Audit Logs:** Every audit event records `{ actor_user_id, acting_role_context, effective_drive_id, target_student_id, reason, server_time_utc }`.

### 2.3 Conflict-of-Interest Restrictions
1. **Self-Approval / Self-Modification Hard Ban `[CONFIRMED]`:**  
   For any mutation on eligibility, academic records, correction requests, appeal verdicts, flagged-eligibility resolution, round outcomes, selections, or verified offers, the server enforces:
   ```text
   ASSERT actor_user_id != target_student.user_id
   ```
   Violations fail with `403 SELF_ACTION_FORBIDDEN`, log a security audit event, and require independent coordinator or `Administrator` action.
2. **Drive-Participation Restriction `[DEMO DEFAULT — Q13, PENDING CONFIRMATION]`:**  
   If a coordinator is on an approved/staged eligible roster or holds an active/historical application in any `DriveRole` under a `Drive`, the server blocks coordinator actions on that `Drive` (`403 CONFLICT_OF_INTEREST_DRIVE_LOCK`) and directs the workflow to an independent coordinator or `Administrator`.

### 2.4 Bulk Operation Guardrails (Including Omission-Driven Impacts) `[CONFIRMED / PROPOSED]`
Applies to **Bulk Verified Academic Sync (`5.2`, deferred from `4.3`)**, **Bulk Eligibility Roster Import (`5.2`, distinct from academic sync)**, **Bulk Round Result Import (`7.1`)**, and **Bulk Notification Publish (`5.4`, `7.2`)**:
1. **Mandatory Two-Phase `Stage/Preview -> Confirm`:** No bulk upload or action mutates live records directly. Staging generates a `preview_token` over the full computed delta (`additions`, `updates`, `omissions/removals`, and `impacted_active_drives`).
2. **Full Affected-Set Conflict-of-Interest Check `[CONFIRMED]`:**  
   The server computes `affected_student_ids` as the **union** of:
   - All student rows explicitly **present** in the uploaded batch (added, modified, qualified, unsuccessful), **and**
   - All students **omitted** from the uploaded batch whose active state changes or gets flagged as a result (e.g., previously `ELIGIBLE_APPROVED` students omitted from a replacement eligibility spreadsheet, or active applicants omitted from a round sheet and marked `PENDING_UNREPORTED`).
   If `actor_user_id`'s own `student_id` appears **anywhere** in `affected_student_ids` (included or omitted):
   - In **Eligibility / Round Imports**: Confirmation is blocked (`403 SELF_ACTION_FORBIDDEN`) and must be executed by an independent coordinator or `Administrator`.
   - In **Bulk Verified Academic Sync *(deferred to `5.2`)*:** Any self-row is quarantined/blocked from actor auto-commit and routed to an independent second reviewer (`Administrator`).
3. **Optimistic Concurrency & Atomicity:** Confirmation checks `expected_version` and `preview_token` inside a database transaction (`409 STALE_PREVIEW` if live data changed after preview).
4. **Hardened Spreadsheet Handling:** Reject malformed/oversized `.xlsx` files; parse roll numbers strictly as text (preserving leading zeros; flagging scientific notation); reject duplicate IDs and wrong-type cells; neutralize formula prefixes on export (`=`, `+`, `-`, `@`, `\t`, `\r`).

---

## 3. State Transition Tables

> **Timestamp Convention `[PROPOSED]`:** All deadlines and events use UTC (`timestamptz`) enforced via an injectable server `Clock`, rendered in IST (`Asia/Kolkata`) for UI, emails, and exports.

### 3.1 Student Registration, Authoritative Academics & Corrections

**Authoritative Register Principle `[CONFIRMED / PENDING Q03]`:** The portal does **not** maintain a conflicting shadow academic truth. Approved individual corrections must synchronize with and reconcile against the authoritative academic register (`RegisterSyncState`), and subsequent bulk imports must detect and block silent overwrites of un-reconciled or newer approved corrections.

| Entity / From State | Action / Trigger | To State | Authorized Actor | Prerequisites & Server Guards | Audit Event | Exception Handling |
|---|---|---|---|---|---|---|
| `Registration: UNREGISTERED` | Preload verified cohort row `[DEMO DEFAULT Q12]` | `COHORT_PRELOADED` | Administrator | Valid season; roll number unique as text; `actor != row_student` | `COHORT_ROW_PRELOADED` | Duplicate roll/email rejected in staging preview; invalid rows never load. |
| `COHORT_PRELOADED` | Start / save registration draft | `DRAFT` | Student | Authenticated SSO `sub` bound to preloaded cohort row | `REGISTRATION_DRAFT_SAVED` | Unmatched SSO identity blocked (`403 NOT_IN_COHORT`) or queued if open-reg policy selected (`Q12`). |
| `DRAFT` | Submit season registration | `VERIFIED_ACTIVE` *(or `PENDING_VERIFY` if `Q12` unpreloaded)* | Student | Required fields valid; unique `(user_id, season_id)` | `SEASON_REGISTERED` | Double-submit / network retry returns existing receipt (idempotent). |
| `VERIFIED_ACTIVE` | Request academic/offer correction | `AcademicCorrection: SUBMITTED` | Student | Field belongs to student; reason & evidence reference provided | `ACADEMIC_CORRECTION_REQUESTED` | Direct mutation of verified academic columns fails (`403 RESTRICTED_FIELD`). |
| `AcademicCorrection: SUBMITTED` | Approve correction (requires authoritative register sync) | `APPROVED_PENDING_REGISTER_SYNC` | Authorized Staff / Admin (`Q02`) | `actor != target_student`; reason & evidence verified; creates `RegisterWriteback` (`writeback_key`) | `ACADEMIC_CORRECTION_APPROVED_PENDING_SYNC` | Self-approval fails (`403 SELF_ACTION_FORBIDDEN`). Portal shows pending-sync badge and blocks older bulk imports from silently overwriting the pending value; past submitted applications remain frozen (`4.3`). |
| `APPROVED_PENDING_REGISTER_SYNC` | Authoritative register acknowledges & returns updated `register_revision` | `RECONCILED_WITH_REGISTER` | Authorized Staff / Integration Boundary | Matching `writeback_key` acknowledged; `register_revision` increments monotonically | `ACADEMIC_CORRECTION_RECONCILED` | Replay of same ack is idempotent; flags active drives if updated value impacts criteria (`Q04`, `Q15`). |
| `AcademicCorrection: SUBMITTED` | Reject correction | `REJECTED` | Authorized Staff / Admin | `actor != target_student`; rejection reason mandatory | `ACADEMIC_CORRECTION_REJECTED` | Student notified privately with reason; authoritative register unchanged. |
| `AcademicRegister: rev(r)` | Stage & confirm bulk academic sync from authoritative register *(deferred to `5.2`, distinct from eligibility import)* | `AcademicRegister: rev(r+1)` | Administrator | Hardened `.xlsx`/feed preview token; `expected_version` matches; self-rows quarantined; conflict check against `APPROVED_PENDING_REGISTER_SYNC` | `BULK_ACADEMICS_RECONCILED` | Stale preview -> `409`; rows conflicting with un-reconciled portal corrections are flagged in staging for explicit operator resolution (never silently clobbered); affected active drives flagged (`Q04`, `Q15`). |

---

### 3.2 Placement Drives & Job Roles (`Drive` and `DriveRole`)

A `Drive` groups company metadata and `DriveAssignment`s; each `DriveRole` owns criteria, distinct compensation units (`monthly_stipend` vs. `annual_ctc`), role questions, IST deadline, eligibility rosters, applications, and rounds (`[CONFIRMED]`, Refinement #2).

| Entity / From State | Action / Trigger | To State | Authorized Actor | Prerequisites & Server Guards | Audit Event | Exception Handling |
|---|---|---|---|---|---|---|
| `Drive: NONE` | Create new Drive shell | `Drive: DRAFT` | Administrator or season-authorized Coordinator (`Q02`) | Valid season; company name & contact details; if Coordinator, auto-creates `DriveAssignment` | `DRIVE_CREATED` | Incomplete metadata stays `DRAFT`; if creator becomes conflicted later (`Q13`), `DriveAssignment` locks. |
| `DriveRole: NONE` | Add role to Drive | `DriveRole: DRAFT` | Assigned Coordinator / Admin | Active `DriveAssignment` (no `Q13` conflict); `Drive != CANCELLED`; explicit compensation unit | `DRIVE_ROLE_CREATED` | Mixing monthly stipend and annual CTC without explicit unit fails validation. |
| `DriveRole: DRAFT` | Publish role | `DriveRole: PUBLISHED_OPEN` | Assigned Coordinator / Admin | Required JD, location, criteria, compensation unit, and `cutoff_utc > clock.now()` present; `Drive -> PUBLISHED` | `DRIVE_ROLE_PUBLISHED` | Missing fields block publish; publishing sends zero invitations (`5.4` preview required). |
| `DriveRole: PUBLISHED_OPEN` | Update/extend deadline | `DriveRole: PUBLISHED_OPEN` | Assigned Coordinator / Admin | New `cutoff_utc > clock.now()`; mandatory reason (`Q06`) | `DRIVE_ROLE_DEADLINE_CHANGED` | Old deadline preserved in audit; unsent reminders cancelled (`3.8`); already-dispatched notices get superseding update. |
| `DriveRole: PUBLISHED_OPEN` | Server clock reaches `cutoff_utc` (`>= cutoff_utc`) | `DriveRole: CLOSED` | System Clock / Authorized early close | `clock.now() >= cutoff_utc` (or explicit authorized close with reason) | `DRIVE_ROLE_CLOSED` | If background job lags, submission API still enforces `< cutoff_utc` and closes lazily (`6.4`). |
| `Drive` / `DriveRole` (`DRAFT`, `PUBLISHED_OPEN`, `CLOSED`) | Cancel Drive or individual Role | `CANCELLED` (terminal) | Assigned Coordinator / Admin | Mandatory cancellation reason; `expected_version` matches; no `Q13` conflict | `DRIVE_CANCELLED` / `DRIVE_ROLE_CANCELLED` | **Selective cascade:** `DRAFT`, `SUBMITTED_vN`, `AMENDED_vN`, and `LOCKED_CLOSED` applications -> `CANCELLED_BY_DRIVE` (snapshots preserved); unstarted/in-progress rounds (`CONFIGURED`, `STAGED`) & upcoming `AWAITING_REPLY`/`CONFIRMED` participation -> `CANCELLED`; **already-published historical round outcomes and existing `Selection`/`VerifiedOffer` records are preserved intact** (existing offers flagged for admin reconciliation). Unsent reminders cancelled (`3.8`); cancellation notice issued. |

---

### 3.3 Eligibility, Flagged Eligibility & Correction Requests

**Important Rule `[CONFIRMED]`:** Absence from an eligibility spreadsheet means `NOT_ON_LIST` — the portal **never** infers ineligibility or fabricates a rejection reason from omission.

| From State | Action / Trigger | To State | Authorized Actor | Prerequisites & Server Guards | Audit Event | Exception Handling |
|---|---|---|---|---|---|---|
| `RosterRevision: NONE / v(k)` | Stage eligibility `.xlsx` | `STAGED_PREVIEW` | Assigned Coordinator / Admin | Hardened `.xlsx` parse; `season` & `role` match; full `affected_student_ids` (included + omitted) checked | `ELIGIBILITY_IMPORT_STAGED` | Malformed file, duplicate IDs, scientific-notation roll numbers, or unknown IDs stay in staging errors; active `RosterRevision` untouched. |
| `STAGED_PREVIEW` | Approve staged roster | `RosterRevision: v(k+1)` (`ELIGIBLE_APPROVED` for matched rows) | Assigned Coordinator / Admin | Zero blocking errors; `preview_token` valid; `actor` not in `affected_student_ids` (including omitted rows!); role not `CANCELLED` | `ROSTER_REVISION_APPROVED` | Identical upload is idempotent (no duplicate invites). Any previously `ELIGIBLE_APPROVED` student omitted in `v(k+1)` transitions to `ELIGIBLE_FLAGGED_FOR_REVIEW` (never silently deleted!). |
| `NOT_ON_LIST` | Submit private eligibility appeal | `EligibilityAppeal: SUBMITTED` | Student | `DriveRole` published (`PUBLISHED_OPEN` or general announcement active); reason provided | `ELIGIBILITY_APPEAL_SUBMITTED` | Other students cannot view (`403`); post-cutoff appeals marked `LATE_PENDING_POLICY` (`Q04`, `Q06`). |
| `EligibilityAppeal: SUBMITTED` | Approve appeal | `EligibilityAppeal: APPROVED` + `RosterRevision: v(k+1)` (`ELIGIBLE_APPROVED`) | Authorized Staff / Admin | `actor != target_student`; verification reason recorded; role not `CANCELLED` | `ELIGIBILITY_APPEAL_APPROVED` | Invites **only** the newly approved student; post-cutoff approval does not silently reopen drive (`Q06`). |
| `EligibilityAppeal: SUBMITTED` | Reject appeal | `EligibilityAppeal: REJECTED` | Authorized Staff / Admin | `actor != target_student`; rejection reason recorded | `ELIGIBILITY_APPEAL_REJECTED` | Only affected student receives private notice. |
| `ELIGIBLE_APPROVED` | Post-invite offer, bulk academic drop, or roster omission detected | `ELIGIBLE_FLAGGED_FOR_REVIEW` | System Flag / Roster Update | Triggered by `AcademicRegister` update, `VerifiedOffer` writeback, or replacement roster omission (`Q04`, `Q15`) | `ELIGIBILITY_FLAGGED_FOR_REVIEW` | **Existing submitted applications (`SUBMITTED_vN`/`LOCKED_CLOSED`) are preserved intact**; coordinator dashboard & export preview display review warning; new/unsubmitted submission or amendment is paused pending review (`[PROPOSED]`; final policy `[PENDING Q04, Q15]`). |
| `ELIGIBLE_FLAGGED_FOR_REVIEW` | Review & **reinstate** eligibility | `ELIGIBLE_APPROVED` | Authorized Staff / Admin (`Q02`, `Q04`, `Q15`) | `actor != target_student`; explicit reinstatement reason recorded; role not `CANCELLED` | `ELIGIBILITY_REINSTATED` | Unblocks submission/amendment if `DriveRole: PUBLISHED_OPEN` and `< cutoff_utc`; clears export warning on preserved applications. |
| `ELIGIBLE_FLAGGED_FOR_REVIEW` | Review & **confirm removal** from active eligibility | `ELIGIBLE_REMOVED_WITH_REASON` | Authorized Staff / Admin (`Q02`, `Q04`, `Q15`) | `actor != target_student`; mandatory policy reason recorded | `ELIGIBILITY_REMOVED_AFTER_REVIEW` | Student notified privately with reason. If an application was already submitted, its historical snapshot is **preserved** and marked `POST_APPLY_ELIGIBILITY_REMOVED` pending institutional `Q04`/`Q15` disposition (never silently deleted). |

---

### 3.4 Applications & Amendments

**Cutoff Rule `[CONFIRMED]`:** Applications and amendments are accepted **strictly before** the deadline (`server_time < cutoff_utc`). At `server_time >= cutoff_utc`, submissions are closed.

| From State | Action / Trigger | To State | Authorized Actor | Prerequisites & Server Guards | Audit Event | Exception Handling |
|---|---|---|---|---|---|---|
| `NOT_STARTED` | Save private draft | `DRAFT` | Student | `Drive != CANCELLED`; `DriveRole == PUBLISHED_OPEN`; `Eligibility == ELIGIBLE_APPROVED`; `clock.now() < cutoff_utc` | `APPLICATION_DRAFT_SAVED` | Fails if flagged/ineligible/closed/cancelled; drafts hidden from coordinator exports. |
| `NOT_STARTED` / `DRAFT` | Submit application (1-action if 0 role questions) | `SUBMITTED_v1` | Student | **Atomic 5-guard check:** (1) `Drive != CANCELLED` & `DriveRole == PUBLISHED_OPEN`, (2) `Eligibility == ELIGIBLE_APPROVED` (not flagged/removed), (3) `clock.now() < cutoff_utc`, (4) valid safe resume URL & valid required/typed role answers, (5) `Q05` multi-role rule satisfied | `APPLICATION_SUBMITTED` | Retry with same `idempotency_key` returns original receipt; `>= cutoff_utc` -> `409 DEADLINE_CLOSED`; cancelled -> `409 ROLE_CANCELLED`; flagged -> `409 ELIGIBILITY_REVIEW_PENDING`; invalid URL/answers -> `422 VALIDATION_ERROR`. Changing profile resume URL later (`A -> B`) leaves `SUBMITTED_v1` at `A`. |
| `SUBMITTED_vN` / `AMENDED_vN` | Amend answers or resume link before cutoff `[DEMO DEFAULT Q16]` | `AMENDED_v(N+1)` (active) | Student | **Re-enforces all guards + version:** (1) `Drive != CANCELLED` & `DriveRole == PUBLISHED_OPEN`, (2) `Eligibility == ELIGIBLE_APPROVED`, (3) `clock.now() < cutoff_utc`, (4) `expected_version == N`, (5) **revalidates safe resume URL and all required/typed company-specific answers** | `APPLICATION_AMENDED` | Prior versions (`v1..vN`) preserved immutably with timestamps & captured resume URLs; invalid resume URL or missing/invalid answer fails (`422`) leaving `vN` active; stale tab `expected_version` -> `409`; `>= cutoff_utc` -> `409 DEADLINE_CLOSED`. |
| `SUBMITTED_vN` / `AMENDED_vN` | Cutoff reached (`clock.now() >= cutoff_utc`) | `LOCKED_CLOSED` | System | `clock.now() >= cutoff_utc` | `APPLICATIONS_LOCKED_AT_CUTOFF` | Ready for authorized `.xlsx` export (formula-safe text cells, roll numbers as text). |
| `DRAFT` / `SUBMITTED_vN` / `AMENDED_vN` / **`LOCKED_CLOSED`** | Parent `Drive` or `DriveRole` cancelled | `CANCELLED_BY_DRIVE` | System (cascade from `3.2`) | Parent transitions to `CANCELLED` | `APPLICATION_CANCELLED_BY_DRIVE` | Applies **both** pre-cutoff and post-cutoff (`LOCKED_CLOSED`) applications; preserves full submission snapshot, version history, and receipt in student history; excludes from future round staging. |

---

### 3.5 Recruitment Round Results (Completed Round Result vs. Upcoming Round Qualification)

To prevent ambiguity between finishing Round $k$ and entering Round $k+1$, each round separates:
1. **`CompletedRoundResult`** (outcome of Round $k$ itself): `PENDING_UNREPORTED`, `QUALIFIED_FOR_NEXT` (passed Round $k$, advancing to Round $k+1$), `SELECTED_IN_FINAL` (passed final round), `UNSUCCESSFUL`, `CANCELLED`.
2. **`NextRoundParticipation`** (student participation record created on **upcoming** Round $k+1$; see `3.6`).

**Acceptance Check Proof — 4 Distinguishable Outcomes:**

| Scenario | Completed Round Result (Round $k$) | Upcoming Round Participation (Round $k+1$) | Meaning |
|---|---|---|---|
| **1. Omitted name** in recruiter sheet | `PENDING_UNREPORTED` | None created yet | Unreported by recruiter; **receives no rejection**. |
| **2. Decline / Rejected** in recruiter sheet | `UNSUCCESSFUL` | None created (terminal for drive) | Explicitly did not clear Round $k$; private notice sent. |
| **3. Student withdrawal** (pre-final lock) | `QUALIFIED_FOR_NEXT` (historical) | `WITHDRAWN` (on Round $k+1$) | Cleared Round $k$, then voluntarily opted out of Round $k+1$. |
| **4. Missing response** from qualified student | `QUALIFIED_FOR_NEXT` | `AWAITING_REPLY` (on Round $k+1$) | Cleared Round $k$, has not replied for Round $k+1$; **never auto-withdrawn**. |

| From State | Action / Trigger | To State | Authorized Actor | Prerequisites & Server Guards | Audit Event | Exception Handling |
|---|---|---|---|---|---|---|
| `Round(k): NONE` | Configure ordered round (`order_index`, `is_final`, `response_cutoff`) | `Round(k): CONFIGURED` | Assigned Coordinator / Admin | `Drive != CANCELLED` & `DriveRole != CANCELLED`; sequential `order_index` | `ROUND_CONFIGURED` | Duplicate order index or invalid schedule rejected. |
| `Round(k): CONFIGURED` | Stage recruiter results `.xlsx` for Round $k$ | `Round(k): STAGED` | Assigned Coordinator / Admin | Hardened `.xlsx` parse; every row matches Round $k$ eligible pool (`Application: LOCKED_CLOSED` for Round 1, or `Round(k).participation == CONFIRMED` for $k > 1$); `actor` not in `affected_student_ids` | `ROUND_OUTCOMES_STAGED` | Unknown/duplicate/wrong-round rows block staging; omitted participants explicitly staged as `PENDING_UNREPORTED`. |
| `Round(k): STAGED` | Preview audience counts & publish results | `Round(k): PUBLISHED` | Assigned Coordinator / Admin | `preview_token` & `expected_version` match; `actor` not in `affected_student_ids`; separate previews for `QUALIFIED_FOR_NEXT` vs `UNSUCCESSFUL` | `ROUND_OUTCOMES_PUBLISHED` | If `QUALIFIED_FOR_NEXT` advances to upcoming `Round(k+1)`, creates `Round(k+1)` participation (`AWAITING_REPLY`) and sets `withdrawal_locked = true` immediately if `Round(k+1).is_final == true` (`[DEMO DEFAULT Q01]`). `PENDING_UNREPORTED` gets zero notices; concurrent change -> `409 STALE_PREVIEW`. |
| `Round(k): PUBLISHED` (with `PENDING_UNREPORTED` rows) | Publish delayed recruiter batch for pending rows | `Round(k): PUBLISHED` (delta updated) | Assigned Coordinator / Admin | Updates only `PENDING_UNREPORTED` rows; `actor` not in delta `affected_student_ids`; `preview_token` & `expected_version` match | `ROUND_PARTIAL_OUTCOMES_PUBLISHED` | If a delayed row resolves to `QUALIFIED_FOR_NEXT` and upcoming `Round(k+1)` exists, **creates `NextRoundParticipation(Round(k+1), AWAITING_REPLY)`** (and sets `withdrawal_locked = true` immediately if `Round(k+1).is_final == true` under `[DEMO DEFAULT Q01]`). Newly resolved `UNSUCCESSFUL` rows become terminal. Notifications sent **only** to newly resolved recipients. |
| `Round(k): PUBLISHED` | Correct/supersede accidental published outcome `[PENDING Q18]` | `Round(k): CORRECTED_SUPERSEDED` | Authorized Staff / Admin (`Q07`, `Q18`) | Mandatory correction reason; `actor != affected_students`; delta preview confirmed | `ROUND_OUTCOME_SUPERSEDED` | Preserves prior outcome in audit log; cancels unsent reminders; emits superseding correction notice only to affected students; updates/cancels erroneous upcoming `NextRoundParticipation` if unstarted. |
| `Round(k): CONFIGURED` / `STAGED` (or uncompleted `PUBLISHED` participation) | Parent `Drive` or `DriveRole` cancelled | `Round(k): CANCELLED` *(only uncompleted/upcoming rounds)* | System (cascade from `3.2`) | Parent transitions to `CANCELLED` | `ROUND_CANCELLED` | Cancels unstarted/upcoming rounds and freezes future participation. **Already-published completed round results (`Round 1..k-1`) remain preserved intact in historical records.** |

---

### 3.6 Participation & Withdrawal (On Upcoming Qualified Round $k+1$)

**Separation of Concerns `[CONFIRMED / DEMO DEFAULT Q01]`:** `participation_status` (`AWAITING_REPLY`, `CONFIRMED`, `WITHDRAWN`, `CANCELLED_BY_DRIVE`) is tracked **separately** from the withdrawal-lock guard (`withdrawal_locked: boolean`, `lock_reason`). A student qualified for an upcoming final round (`is_final == true`) has `withdrawal_locked = true` under `[DEMO DEFAULT Q01]` **while still preserving the distinction between `AWAITING_REPLY` and `CONFIRMED`**.

| Participation Status / Lock State | Action / Trigger | Resulting Participation / Lock State | Authorized Actor | Prerequisites & Server Guards | Audit Event | Exception Handling |
|---|---|---|---|---|---|---|
| `AWAITING_REPLY` (`withdrawal_locked = false \| true`) | Student confirms participation for Round $k+1$ | `CONFIRMED` (`withdrawal_locked` unchanged, or becomes `true` if `Q01` set to lock-on-confirm) | Student | `Round(k+1) != CANCELLED`; `DriveRole != CANCELLED`; `clock.now() < response_cutoff_utc` (`Q06`/`Q17`) | `PARTICIPATION_CONFIRMED` | Cancels unsent participation reminders (`3.8`); repeat clicks idempotent. |
| `AWAITING_REPLY` or `CONFIRMED` **with `withdrawal_locked == false`** | Student withdraws prior to final lock | `WITHDRAWN` (`withdrawal_locked` remains `false`) | Student | `withdrawal_locked == false` (i.e., `Round(k+1).is_final == false`); not `CANCELLED_BY_DRIVE` | `PARTICIPATION_WITHDRAWN` | Cancels unsent reminders; student excluded from Round $k+1$ result staging; completed Round $k$ result remains `QUALIFIED_FOR_NEXT` in history. |
| `AWAITING_REPLY` or `CONFIRMED` **with `withdrawal_locked == true`** | Student attempts withdrawal `[DEMO DEFAULT Q01]` | **BLOCKED** (`participation_status` remains `AWAITING_REPLY` or `CONFIRMED`) | Student | `withdrawal_locked == true` (activated immediately upon qualifying for upcoming `Round.is_final == true` under `Q01` demo default) | `WITHDRAWAL_BLOCKED_FINAL_LOCK` | UI disables withdraw with explanation; direct API request returns `403 FINAL_ROUND_WITHDRAWAL_LOCKED` (audited). |
| `AWAITING_REPLY` | Scheduled reminder tick | `AWAITING_REPLY` | System Reminder Worker | Rechecks inside transaction: `participation_status == AWAITING_REPLY` & `clock.now() < response_cutoff_utc` & round not cancelled | `PARTICIPATION_REMINDER_QUEUED` | `CONFIRMED`, `WITHDRAWN`, or `CANCELLED_BY_DRIVE` rows never receive reminders. |
| `AWAITING_REPLY` | Response cutoff passes without reply | `AWAITING_REPLY` (`cutoff_elapsed = true`) | System | `clock.now() >= response_cutoff_utc` | `PARTICIPATION_CUTOFF_ELAPSED` | Never auto-converts to `WITHDRAWN` (`[CONFIRMED]`); flagged for coordinator/T&P handling (`Q06`, `Q17`). |
| `AWAITING_REPLY` or `CONFIRMED` | Parent `Drive`, `DriveRole`, or `Round(k+1)` cancelled | `CANCELLED_BY_DRIVE` | System (cascade) | Parent transitions to `CANCELLED` | `PARTICIPATION_CANCELLED_BY_DRIVE` | Cancels unsent reminders; prior completed Round $k$ history remains intact. |
| `AWAITING_REPLY` or `CONFIRMED` (`withdrawal_locked == true`) | Exceptional administrative withdrawal | `WITHDRAWN` | Administrator | Mandatory written reason; `actor != target_student`; authorized override | `ADMIN_EXCEPTIONAL_WITHDRAWAL` | Audited with actor, reason, and time; historical records preserved. |

---

### 3.7 Final Selection & Verified Offers

| From State | Action / Trigger | To State | Authorized Actor | Prerequisites & Server Guards | Audit Event | Exception Handling |
|---|---|---|---|---|---|---|
| `Selection: NONE` | Record recruiter final-round selection | `SELECTED_UNVERIFIED` | Assigned Coordinator / Admin | Final round completed/authorized path; `actor != target_student`; not `CANCELLED` | `SELECTION_RECORDED` | **Does not** automatically count toward offer limits or block active drives (`[CONFIRMED]`, `7.4`). |
| `SELECTED_UNVERIFIED` | Verify offer details & attach evidence | `VerifiedOffer: VERIFIED_PENDING_WRITEBACK` | Authorized Staff / Admin (`Q02`) | Compensation value + explicit unit (`stipend/month` vs `CTC/year`) + evidence reference; `actor != target_student`; creates `writeback_idempotency_key` | `OFFER_VERIFIED` | Missing unit or evidence rejected; **preserved intact even if other roles/subsequent drives are cancelled**. |
| `VERIFIED_PENDING_WRITEBACK` | Reconcile writeback with authoritative register / PlaceD | `RECONCILED_ACKNOWLEDGED` | Authorized Staff / Integration Boundary | Matching `writeback_idempotency_key` acknowledged | `OFFER_WRITEBACK_ACKNOWLEDGED` | Replay of acknowledged key is idempotent; unacknowledged writebacks remain visibly open; flags active drives where student holds invites/applications (`Q04`, `Q08`, `Q15`). |
| `VERIFIED_PENDING_WRITEBACK` / `RECONCILED_ACKNOWLEDGED` | Revoke/correct erroneous verified offer | `REVOKED_WITH_REASON` | Administrator | Mandatory reason; `actor != target_student` | `OFFER_REVOKED` | Emits compensating writeback and flags active drives for review. |
| `VerifiedOffer` (when parent `Drive/Role` cancelled post-offer) | Drive/Role cancelled after offer recorded | **Preserved** + `OFFER_DRIVE_CANCELLED_REVIEW` flag | System Flag -> Administrator | Mandatory Admin reconciliation (`Q04`/`Q08`) | `OFFER_FLAGGED_ON_DRIVE_CANCEL` | Verified offer record is **never silently deleted** when a drive/role is cancelled (`Refinement #6`). |

---

### 3.8 Notification Delivery (Business-Event Idempotency, Provider Acceptance vs. Delivery, Reconciliation)

Per Refinement #8:
- **Logical Idempotency Key `[PROPOSED]`:** `idempotency_key = hash(business_event_id, event_type, event_revision, recipient_user_id, channel)` — uniquely scoping business entity (`drive_role_id` / `round_id` / `appeal_id`), event type, revision, recipient, and channel (`IN_APP` vs. `EMAIL`).
- **Recipient vs. Channel Count Convention:** Sending a two-channel notice (`IN_APP` + `EMAIL`) to $N$ unique recipients creates **$N$ `IN_APP` and $N$ `EMAIL` channel-specific `LogicalNotification` records ($2N$ total)**. Reports and previews always state recipient count and per-channel counts separately.
- **Channel Separation:** `IN_APP` inbox records are committed transactionally and remain intact regardless of `EMAIL` failures.
- **Provider Acceptance $\ne$ Confirmed Delivery:** SMTP/API `2xx` returns `ACCEPTED_BY_PROVIDER` (with `provider_message_id`), **not** guaranteed inbox delivery; `DELIVERY_CONFIRMED` requires an explicit provider delivery webhook/DSN (`[PROPOSED]`).

| Entity / From State | Action / Trigger | To State | Authorized Actor | Prerequisites & Server Guards | Audit / Redacted Log | Exception Handling |
|---|---|---|---|---|---|---|
| `LogicalNotification: NONE` | Enqueue event per `(business_event_id, event_type, event_revision, recipient, channel)` | `IN_APP: IN_APP_PUBLISHED` / `EMAIL: PENDING_DISPATCH` | Coordinator / System | Unique `idempotency_key` constraint | `NOTIFICATION_CREATED` (PII/resume URLs redacted) | Repeat publish clicks hit unique constraint and produce **zero** duplicate records or emails. |
| `DeliveryAttempt: NONE` (on `EMAIL: PENDING_DISPATCH`) | Worker claims email job within SMTP throttle | `IN_FLIGHT` | System Worker | Logical notification still `PENDING_DISPATCH` (not `CANCELLED_OBSOLETE`); `attempt_count < max_retries`; throttle token acquired | `DELIVERY_ATTEMPT_STARTED` | Rate limiting protects institutional mail relay. |
| `DeliveryAttempt: IN_FLIGHT` | Mail provider returns `2xx` + `provider_message_id` | `ACCEPTED_BY_PROVIDER` (`Logical -> ACCEPTED_BY_PROVIDER`) | System Worker | Valid `provider_message_id` persisted | `DELIVERY_ACCEPTED_BY_PROVIDER` | **Never auto-resent** once accepted; awaits optional webhook (`DELIVERY_CONFIRMED`) or bounce (`BOUNCED_AFTER_ACCEPT`). |
| `LogicalNotification: ACCEPTED_BY_PROVIDER` | Provider webhook/DSN reports delivery or hard bounce | `DELIVERY_CONFIRMED` or `BOUNCED_AFTER_ACCEPT` | System Webhook / Reconciliation | Valid signed webhook or bounce DSN matching `provider_message_id` | `DELIVERY_WEBHOOK_RECORDED` | Bounced messages enter Coordinator/Admin failed-delivery queue; **in-app item remains visible**. |
| `DeliveryAttempt: IN_FLIGHT` | Transient network/4xx error before provider acceptance | `TRANSIENT_FAILED` | System Worker | `attempt_count < max_retries` | `DELIVERY_TRANSIENT_FAILED` | Schedules next `DeliveryAttempt` with backoff under the **same** `notification_id`. |
| `DeliveryAttempt: IN_FLIGHT` | Max retries exhausted or 5xx permanent reject | `FAILED_RETRY_EXHAUSTED` (`Logical -> DELIVERY_FAILED`) | System Worker | `attempt_count >= max_retries` or SMTP 5xx | `DELIVERY_FAILED_QUEUE` | Surfaces in failed-delivery queue; **in-app item remains intact**. |
| `DeliveryAttempt: IN_FLIGHT` | Worker crash/timeout after network send before response saved | `UNCERTAIN_NEEDS_RECONCILE` | System Reconciliation | No `provider_message_id` persisted for `IN_FLIGHT` attempt | `DELIVERY_UNCERTAIN_FLAGGED` | **Never blindly retried** (`[CONFIRMED]`). Operator/reconciler inspects provider log: if accepted -> `ACCEPTED_BY_PROVIDER`; if confirmed unsent -> schedule new retry; if unresolvable -> manual disposition. |
| `EMAIL: PENDING_DISPATCH` (unsent) vs. `ACCEPTED_BY_PROVIDER` (already dispatched) | Drive cancelled, deadline changed, round corrected (`Q18`), or student confirmed | Unsent -> `CANCELLED_OBSOLETE`; Already dispatched -> **remains `ACCEPTED_BY_PROVIDER`** + emit **new superseding** `LogicalNotification` | System | Recheck business state before claiming `PENDING_DISPATCH` | `NOTIFICATION_CANCELLED_OBSOLETE` / `SUPERSEDING_NOTICE_CREATED` | Unsent stale reminders/notices are cancelled cleanly. **Already-dispatched emails are never treated as unsent**; material corrections or cancellations issue a new logical notification with its own `business_event_id` and revision. |

---

## 4. Concrete Scenario Verification Walkthrough

The following four concrete synthetic scenarios verify the revised state machines across all seven review areas without finalizing unresolved institutional policies (`Q01–Q19`):

### Scenario A — 12-Student / 8-Applicant 3-Round Flow (`S03` & Final Lock Separation)
1. **Setup & Round 1:** `Aster Labs` (`Drive`) $\rightarrow$ `Software Engineer` (`DriveRole: PUBLISHED_OPEN`). `S01–S08` submit `< cutoff`; at `>= cutoff`, `DriveRole -> CLOSED` and `S01–S08` applications -> `LOCKED_CLOSED`. Round 1 (`CONFIGURED` $\rightarrow$ `STAGED` $\rightarrow$ `PUBLISHED`) yields `CompletedRoundResult`: `S01–S03 = QUALIFIED_FOR_NEXT` (`3`), `S04–S05 = UNSUCCESSFUL` (`2`), `S06–S08 = PENDING_UNREPORTED` (`3`).
2. **Upcoming Round 2 (Intermediate):** Publishing Round 1 creates `Round 2` participation (`AWAITING_REPLY`, `withdrawal_locked = false`) for `S01–S03`. `S01` -> `CONFIRMED`; `S02` -> `WITHDRAWN`; `S03` stays `AWAITING_REPLY` (not auto-withdrawn) $\rightarrow$ targeted reminder hits only `S03` $\rightarrow$ `S03` -> `CONFIRMED`.
3. **Round 2 Result & Upcoming Round 3 (Final):** Round 2 runs for `S01` and `S03`. Round 2 publishes `S01 = QUALIFIED_FOR_NEXT`, `S03 = UNSUCCESSFUL` (completing `S03`'s history). Because `Round 3.is_final == true`, `S01`'s `Round 3` participation starts as `participation_status = AWAITING_REPLY` **with `withdrawal_locked = true`** (`[DEMO DEFAULT Q01]`).
   - If `S01` attempts withdrawal *before* confirming Round 3: blocked (`403 FINAL_ROUND_WITHDRAWAL_LOCKED`), while `participation_status` accurately remains `AWAITING_REPLY` until `S01` clicks `Confirm` (`CONFIRMED`).

### Scenario B — Application Amendment Guards, Flagged Eligibility & Post-Deadline Cancellation
1. **Pre-Cutoff Amendment (`Q16` demo default):** `S01` amends answers (`SUBMITTED_v1` $\rightarrow$ `AMENDED_v2`) before cutoff; server verifies `PUBLISHED_OPEN`, `ELIGIBLE_APPROVED`, `< cutoff`, and `expected_version == 1`. At `server_time == cutoff_utc`, `S09`'s submit fails with `409 DEADLINE_CLOSED`.
2. **Mid-Drive Eligibility Flagging & Reinstatement:** While `S04` has `SUBMITTED_v1` (or `LOCKED_CLOSED`), a replacement roster omits `S04` (or a new offer arrives). `S04` transitions `ELIGIBLE_APPROVED` $\rightarrow$ `ELIGIBLE_FLAGGED_FOR_REVIEW`. `S04`'s existing application is **preserved** and flagged on coordinator export preview. After staff review (`actor != S04`), if reinstated -> `ELIGIBLE_APPROVED`; if removal confirmed -> `ELIGIBLE_REMOVED_WITH_REASON` with preserved historical snapshot (`Q04`/`Q15` disposition remains `[PENDING]`).
3. **Post-Deadline & Post-Round Cancellation:** Suppose `Aster Labs` cancels the role *after* `LOCKED_CLOSED`, *after* Round 1 (`PUBLISHED`), and after `S01` already has a `VerifiedOffer` from an earlier round/path:
   - `DriveRole` -> `CANCELLED`; `S01–S08` `LOCKED_CLOSED` applications -> `CANCELLED_BY_DRIVE` (preserving frozen URLs/receipts).
   - Upcoming uncompleted Round 2 -> `CANCELLED`; **Round 1's already-published outcomes stay preserved in history**.
   - `S01`'s `VerifiedOffer` is **preserved** and flagged `OFFER_DRIVE_CANCELLED_REVIEW` for explicit Admin reconciliation.

### Scenario C — Coordinator Drive Creation, Canonical Dual-Role Lock & Bulk Omission Conflict
1. Canonical user `USR-S11` (`s11@demo.invalid`, holding Student `S11` and Coordinator `C01` role contexts) creates a new `Drive` (`Drive: DRAFT`), atomically creating `DriveAssignment(USR-S11)`.
2. Later, acting in `Coordinator Context`, `USR-S11` uploads a replacement eligibility `.xlsx` for a role in that drive where `S11` was previously `ELIGIBLE_APPROVED` but is **omitted** in the new file (or present in an outcome/academic file).
3. The bulk staging guard computes `affected_student_ids` (union of file rows + omitted impacted rows), detects `target_student.user_id == USR-S11`, and **blocks confirmation (`403 SELF_ACTION_FORBIDDEN`)**. Furthermore, under `[DEMO DEFAULT Q13]`, `USR-S11`'s `DriveAssignment` is locked (`403 CONFLICT_OF_INTEREST_DRIVE_LOCK`) and management routes to independent coordinator `USR-C02` (`C02`) or `Administrator`.

### Scenario D — Notification Idempotency, Crash Reconciliation & Dispatched Cancellation
1. Publishing `S10`'s appeal approval to `1` recipient creates **`2` channel-specific `LogicalNotification` records** (`1` `IN_APP_PUBLISHED` + `1` `EMAIL: PENDING_DISPATCH`) keyed by `("DRV1-ROLE1-APPEAL-S10", "ELIGIBILITY_INVITE", 1, "USR-S10", channel)`. Double-clicking Publish hits the unique constraint and sends **0** duplicate emails.
2. During dispatch, the email worker sends to SMTP and crashes before saving the response $\rightarrow$ `DeliveryAttempt` enters `UNCERTAIN_NEEDS_RECONCILE` (**never auto-retried**). Operator reconciles provider logs and confirms acceptance (`ACCEPTED_BY_PROVIDER`) without risking a duplicate send; `S10`'s `IN_APP_PUBLISHED` record remained visible throughout.
3. In an independent cancellation fixture where `S01`'s reminder email was **already** `ACCEPTED_BY_PROVIDER` while `S03`'s unsent reminder is still `PENDING_DISPATCH`: `S03`'s queued email is marked `CANCELLED_OBSOLETE`, `S01`'s already-dispatched record stays `ACCEPTED_BY_PROVIDER` (realistic delivery state), and both `2` recipients receive a **new** superseding `DRIVE_CANCELLED` notification (`2` `IN_APP` + `2` `EMAIL` = `4` channel records).

---

## 5. Pending Policy Traceability (`Q01–Q19`)

No unresolved institutional policy is finalized here:
- **Provisional demo defaults active for `0.3–8.4` (`[PENDING]` final confirmation):** `Q01` (lock on qualifying for final round), `Q05` (multi-role per company configurable by drive), `Q06` (strict `< cutoff`), `Q12` (preloaded cohort), `Q13` (block coordinators from managing drives they apply to), `Q16` (pre-deadline amendments preserving versions).
- **Unresolved institutional decisions preserved as `[PENDING]`:** `Q02` (exact staff powers/drive creation scope), `Q03` (authoritative fields & register writeback protocol), `Q04` & `Q15` (mid-drive offer/academic eligibility impact), `Q07` & `Q18` (shortlist completeness & accidental publication supersession), `Q08` (offer counting trigger), `Q14` (URL vs. PDF), `Q17` (overlapping schedules), `Q19` (season rollover/retention), plus `Q09–Q11` (IT/hosting & PlaceD rules).
