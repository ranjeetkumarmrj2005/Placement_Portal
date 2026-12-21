# NIT Delhi Placement Portal — Synthetic Rehearsal & Demo Test Cases

> **Document status:** Task `0.4` baseline fixture specification (authoritative task completion status tracked in [MASTER_DEVELOPMENT_PLAN.md](../MASTER_DEVELOPMENT_PLAN.md)) · 18 December 2026  
> **Authoritative tracker:** [MASTER_DEVELOPMENT_PLAN.md](../MASTER_DEVELOPMENT_PLAN.md)  
> **Workflow specification:** [docs/WORKFLOWS.md](WORKFLOWS.md)  
> **Data policy:** **100% synthetic data only.** Every user ID, student ID, roll number, email (`@demo.invalid`), resume URL (`https://demo.invalid/...`), company, and compensation figure below is fictional.

---

## Classification Legend

- **`[CONFIRMED]`** — Specified by the project owner.
- **`[DEMO DEFAULT]`** — Provisional demo behavior pending institutional confirmation (`Q01`, `Q05`, `Q06`, `Q12`, `Q13`, `Q16`).
- **`[PROPOSED]`** — Rehearsal design and verification assertion proposed in Task `0.4`.
- **`[PENDING]`** — Unresolved institutional decision (`Q01–Q19`).

---

## 1. Synthetic Actors & Baseline Cohort (`Season: 2026-27`)

### 1.1 Canonical User Identities & Role Assignments
Each person has **one canonical `user_id` and verified email/SSO subject**. Dual-role user `USR-S11` accesses `Student Context` (`S11`) and `Coordinator Context` (`C01`) under the same canonical identity (`actor_user_id == USR-S11`).

| Canonical User ID | SSO Subject | Email | Role(s) | Student Profile Link | Notes |
|---|---|---|---|---|---|
| `USR-ADM01` | `sso-sub-adm01` | `admin01@demo.invalid` | `Administrator` | None | Season init, cohort preload, drive assignments, offer verification (`ADM01`) |
| `USR-C02` | `sso-sub-c02` | `coord02@demo.invalid` | `T&P Coordinator` | None | Non-student coordinator (`C02`) assigned to `DRV-DEMO-01` & `DRV-DEMO-02` |
| `USR-S11` | `sso-sub-s11` | `s11@demo.invalid` | `Student` + `T&P Coordinator` | `S11` (`26DEMO011`) | Single canonical identity for student `S11` & coordinator context `C01` (`Q13`) |

### 1.2 Preloaded Graduating Cohort (`12` Synthetic Students, `Q12` Demo Default)
| Student ID | Canonical User ID | Roll Number (Text) | Email | Branch | Verified CGPA | Backlogs | Initial Offers | Default Profile Resume URL |
|---|---|---|---|---|---:|---:|---:|---|
| `S01` | `USR-S01` | `26DEMO001` | `s01@demo.invalid` | CSE | `8.62` | `0` | `0` | `https://demo.invalid/resumes/s01-a.pdf` |
| `S02` | `USR-S02` | `26DEMO002` | `s02@demo.invalid` | CSE | `8.40` | `0` | `0` | `https://demo.invalid/resumes/s02-a.pdf` |
| `S03` | `USR-S03` | `26DEMO003` | `s03@demo.invalid` | IT | `8.15` | `0` | `0` | `https://demo.invalid/resumes/s03-a.pdf` |
| `S04` | `USR-S04` | `26DEMO004` | `s04@demo.invalid` | CSE | `7.90` | `0` | `0` | `https://demo.invalid/resumes/s04-a.pdf` |
| `S05` | `USR-S05` | `26DEMO005` | `s05@demo.invalid` | ECE | `7.85` | `0` | `0` | `https://demo.invalid/resumes/s05-a.pdf` |
| `S06` | `USR-S06` | `26DEMO006` | `s06@demo.invalid` | CSE | `8.05` | `0` | `0` | `https://demo.invalid/resumes/s06-a.pdf` |
| `S07` | `USR-S07` | `26DEMO007` | `s07@demo.invalid` | IT | `7.65` | `0` | `0` | `https://demo.invalid/resumes/s07-a.pdf` |
| `S08` | `USR-S08` | `26DEMO008` | `s08@demo.invalid` | ECE | `7.55` | `0` | `0` | `https://demo.invalid/resumes/s08-a.pdf` |
| `S09` | `USR-S09` | `26DEMO009` | `s09@demo.invalid` | CSE | `7.70` | `0` | `0` | `https://demo.invalid/resumes/s09-a.pdf` |
| `S10` | `USR-S10` | `26DEMO010` | `s10@demo.invalid` | IT | `7.48` *(corrected to `7.60`)* | `0` | `0` | `https://demo.invalid/resumes/s10-a.pdf` |
| `S11` | `USR-S11` | `26DEMO011` | `s11@demo.invalid` | CSE | `8.25` | `0` | `0` | `https://demo.invalid/resumes/s11-a.pdf` |
| `S12` | `USR-S12` | `26DEMO012` | `s12@demo.invalid` | ME | `6.80` | `1` | `0` | `https://demo.invalid/resumes/s12-a.pdf` |

> **Leading-zero & unknown test IDs:** Fixture `E10` uses synthetic leading-zero ID `0026DEMO01`. Unknown ID `S99` (`26DEMO999`) is not in the cohort.

---

## 2. Primary Rehearsal — `Aster Labs` (`12` Registered, `10` Eligible, `8` Applicants, `3` Rounds)

- **Drive:** `DRV-DEMO-01` (`Aster Labs`) · **Role:** `ROLE-DEMO-SWE-01` (`Software Engineer`, Full-Time, `₹18,00,000` Annual CTC, Bengaluru)
- **Application Cutoff:** `2026-10-10 18:00:00 IST` (`2026-10-10T12:30:00Z`)
- **Rounds:**
  - `R1`: `Round 1 — Online Screening` (`order_index=1`, `is_final=false`)
  - `R2`: `Round 2 — Intermediate Technical Interview` (`order_index=2`, `is_final=false`, response cutoff `2026-10-13 18:00:00 IST`)
  - `R3`: `Round 3 — Final Leadership Interview` (`order_index=3`, `is_final=true`, response cutoff `2026-10-16 18:00:00 IST`)

### Step-by-Step Rehearsal Ledger

| Step | Initial Data | Actions (with Actor & IST Time) | Expected Outcomes (Exact IDs, Counts & Channel Breakdown) | Workflow Rules Verified |
|---|---|---|---|---|
| **2.1 Season Registration** | Season `2026-27` open; `ADM01` preloads `S01–S12` (`COHORT_PRELOADED`) | `S01–S12` sign in via demo SSO and submit registration once (`S01` double-clicks submit) | **12** unique `SeasonRegistration` records (`S01–S12`) in `VERIFIED_ACTIVE`. `S01` retry returns existing receipt (0 duplicates). | `WORKFLOWS.md §3.1`, `[DEMO DEFAULT Q12]`, `[CONFIRMED]` |
| **2.2 Drive Creation, Assignment & Role Setup** | Season `2026-27` active; `DRV-DEMO-01` does not exist yet | 1. `ADM01` (`USR-ADM01`) creates `DRV-DEMO-01` (`DRAFT`) and records `DriveAssignment(DRV-DEMO-01, USR-C02)`.<br>2. `C02` (`USR-C02`) adds `ROLE-DEMO-SWE-01` (`Annual CTC: ₹18,00,000`, 1 optional question `GitHub URL`, cutoff `2026-10-10 18:00 IST`) and publishes role (`2026-10-01 10:00 IST`). | `DRV-DEMO-01` -> `PUBLISHED`; `ROLE-DEMO-SWE-01` -> `PUBLISHED_OPEN`. Zero invitations sent upon publish. | `WORKFLOWS.md §2.1, §3.2`, `[CONFIRMED]` Drive vs Role |
| **2.3 Initial Eligibility Staging** | `RosterRevision: NONE`; `C02` stages `aster-elig-v1-bad.xlsx` with `11` rows: `S01–S09`, duplicate `S02` (`26DEMO002`), unknown `S99` (`26DEMO999`) | `C02` reviews 2 blocking errors -> uploads corrected `aster-elig-v1.xlsx` (`S01–S09`) and approves (`2026-10-01 11:00 IST`) | Bad upload stays in staging with **2 errors**; active roster untouched. Clean upload approves **`RosterRevision v1`** with **9 `ELIGIBLE_APPROVED`** (`S01–S09`). `S10–S12` remain `NOT_ON_LIST`. | `WORKFLOWS.md §2.4, §3.3` |
| **2.4 Invite & General Notice** | `RosterRevision v1` (`S01–S09`); `C02` previews targeted invite + separate general announcement | `C02` confirms preview (`9` recipients, excluded `S10–S12`) and publishes (`2026-10-01 11:15 IST`) | **9 unique invite recipients** (`S01–S09`) generating **18 channel-specific `LogicalNotification` rows** (**9** `IN_APP_PUBLISHED` + **9** `EMAIL: ACCEPTED_BY_PROVIDER`). Plus **1** separate general batch announcement containing criteria + private appeal link (0 names/statuses). | `WORKFLOWS.md §3.8`, `[CONFIRMED]` |
| **2.5 Pre-Closure Eligibility Review (`S10`)** | `S10` is `NOT_ON_LIST`; sees general criteria `CGPA >= 7.50`; `ADM01` updates `S10` verified CGPA to `7.60` via reconciled register sync | `S10` submits private `EligibilityAppeal` (`2026-10-02 09:00 IST`); `C02` reviews and approves (`2026-10-02 14:00 IST`) | `S10` -> `RosterRevision v2` (`ELIGIBLE_APPROVED`). **Total eligible = 10 (`S01–S10`)**. Incremental invite sent to **1 recipient (`S10`)** (**1** `IN_APP_PUBLISHED` + **1** `EMAIL: ACCEPTED_BY_PROVIDER` = **2** channel rows). `S11–S12` remain `NOT_ON_LIST`. | `WORKFLOWS.md §3.1, §3.3`, `[CONFIRMED]` |
| **2.6 Applications, Retry, Link Change & Strict Cutoff** | `ROLE-DEMO-SWE-01` `PUBLISHED_OPEN`; `S01–S10` eligible; cutoff `2026-10-10 18:00:00 IST` | - `S01–S08` submit before cutoff (`S01` uses URL `s01-a.pdf` and retries with same `idempotency_key`; then updates profile resume URL to `s01-b.pdf` without amending `APP-S01`).<br>- `S09` submits at **`2026-10-10 18:00:00 IST`** (exact cutoff).<br>- `S10` abstains. | - **8 active applications (`S01–S08`)** (`SUBMITTED_v1`).<br>- `S01` retry returns same receipt `APP-S01`; `APP-S01` retains frozen URL `s01-a.pdf` while profile shows `s01-b.pdf`.<br>- `S09` rejected (`409 DEADLINE_CLOSED`).<br>- `S10` remains `NOT_STARTED`. | `WORKFLOWS.md §3.4`, `[CONFIRMED]` `< cutoff`, `[CONFIRMED]` link preservation |
| **2.7 Closure & Safe Export** | Clock reaches `2026-10-10 18:00:00 IST` | `ROLE-DEMO-SWE-01` -> `CLOSED`; `S01–S08` -> `LOCKED_CLOSED`; `C02` exports `aster-swe-closed.xlsx` | Export contains **exactly 8 rows (`S01–S08`)**; `S01` exports `s01-a.pdf`; roll numbers stored as text; no `S09–S12`; no internal policy columns. | `WORKFLOWS.md §3.2, §3.4`, `[CONFIRMED]` |
| **2.8 Round 1 Partial Results (`R1`)** | `R1` `CONFIGURED`; `8` `LOCKED_CLOSED` applicants (`S01–S08`) | `C02` stages `r1-results.xlsx` with `S01–S03 = QUALIFIED_FOR_NEXT`, `S04–S05 = UNSUCCESSFUL`, and **`S06–S08` omitted**; previews counts (`3 / 2 / 3`) and publishes (`2026-10-12 10:00 IST`) | `R1` -> `PUBLISHED`: **`3` `QUALIFIED_FOR_NEXT` (`S01–S03`)**, **`2` `UNSUCCESSFUL` (`S04–S05`)**, **`3` `PENDING_UNREPORTED` (`S06–S08`)** (`3 + 2 + 3 = 8`). **5 unique outcome recipients (`S01–S05`)** (**5** `IN_APP` + **5** `EMAIL` = **10** channel rows); `S06–S08` get no rejection. Creates `R2` participation (`AWAITING_REPLY`, `withdrawal_locked=false`) for `S01–S03`. | `WORKFLOWS.md §3.5, §3.6`, `[CONFIRMED]` |
| **2.9 Round 2 Participation, Reminder & `S03` History** | `R2` (`is_final=false`) participation `AWAITING_REPLY` for `S01–S03`; response cutoff `2026-10-13 18:00 IST` | - `2026-10-12 15:00 IST`: `S01` clicks `Confirm`; `S02` clicks `Withdraw`.<br>- `2026-10-13 09:00 IST`: Reminder job runs.<br>- `2026-10-13 14:00 IST`: `S03` clicks `Confirm`. | - `S01` -> `CONFIRMED` (`R2`).<br>- `S02` -> `WITHDRAWN` (`R2`; distinct from `UNSUCCESSFUL`; `R1` stays `QUALIFIED_FOR_NEXT`).<br>- Reminder sent to **1 recipient (`S03`)** (**1** `IN_APP` + **1** `EMAIL` = **2** channel rows; `S01`, `S02` skipped).<br>- `S03` -> `CONFIRMED` (`R2`). | `WORKFLOWS.md §3.6, §3.8`, `[CONFIRMED]` |
| **2.10 Round 2 Execution & Outcomes (`R2` Intermediate)** | `R2` participants: `S01`, `S03` (`CONFIRMED`) | `C02` stages & publishes `R2` outcomes (`2026-10-14 19:00 IST`): `S01 = QUALIFIED_FOR_NEXT`, `S03 = UNSUCCESSFUL` | - `S03` complete journey ends cleanly (`Invited -> Applied -> R1 Qualified -> Reminded -> R2 Confirmed -> R2 Unsuccessful`).<br>- `S01` advances to `R3` (`is_final=true`): **`R3` participation starts as `AWAITING_REPLY` with `withdrawal_locked=true`** (`[DEMO DEFAULT Q01]`). | `WORKFLOWS.md §3.5, §3.6`, `[DEMO DEFAULT Q01]` |
| **2.11 Round 3 (Final), Confirm-While-Locked & Offer Reconciliation** | `R3` (`is_final=true`) for `S01` (`AWAITING_REPLY`, `withdrawal_locked=true`); `R1` still has `S06–S08 = PENDING_UNREPORTED` | - `S01` attempts `Withdraw` via API -> then clicks **`Confirm`** (`2026-10-15 11:00 IST`).<br>- Recruiter resolves delayed `R1` rows: `S06–S08 = UNSUCCESSFUL`.<br>- `R3` finishes: `C02` records `S01 = SELECTED_IN_FINAL` / `Selection: SELECTED_UNVERIFIED`.<br>- `ADM01` verifies offer (`₹18,00,000 Annual CTC`, evidence `OFR-AST-01`) & reconciles writeback (`WB-AST-S01`). | - `S01` withdraw blocked (`403 FINAL_ROUND_WITHDRAWAL_LOCKED`); **`S01` `Confirm` succeeds (`AWAITING_REPLY` -> `CONFIRMED` while `withdrawal_locked=true`)**.<br>- `S06–S08` receive delta `R1` `UNSUCCESSFUL` notices (**3** recipients = **3** `IN_APP` + **3** `EMAIL` = **6** channel rows; `S01–S05` untouched).<br>- `S01` `Selection` (`SELECTED_UNVERIFIED`) separate from `VerifiedOffer` (`VERIFIED_PENDING_WRITEBACK` -> `RECONCILED_ACKNOWLEDGED`). Replaying `WB-AST-S01` is a no-op. | `WORKFLOWS.md §1, §3.5–3.7`, `[CONFIRMED]`, `[DEMO DEFAULT Q01]` |

### Cohort Final State Reconciliation (`12` Students = `12` Accounted)
| Subset | Student IDs | Count | Terminal Status in `DRV-DEMO-01` |
|---|---|---:|---|
| Qualified -> Final -> Verified Offer | `S01` | `1` | `R3 SELECTED_IN_FINAL` + `VerifiedOffer: RECONCILED_ACKNOWLEDGED` |
| Qualified R1 -> Early Withdrawn R2 | `S02` | `1` | `R1 QUALIFIED_FOR_NEXT` -> `R2 Participation: WITHDRAWN` |
| Qualified R1 -> Reminded -> Confirmed R2 -> Unsuccessful R2 | `S03` | `1` | `R2 UNSUCCESSFUL` (complete intermediate history) |
| Applied -> R1 Unsuccessful | `S04`, `S05` | `2` | `R1 UNSUCCESSFUL` |
| Applied -> R1 Initially Pending -> Later Resolved | `S06`, `S07`, `S08` | `3` | `R1 UNSUCCESSFUL` (resolved in delayed delta batch) |
| Eligible -> Missed Deadline | `S09` | `1` | `ELIGIBLE_APPROVED`, `0` application (`409 DEADLINE_CLOSED`) |
| Approved via Appeal -> Abstained | `S10` | `1` | `ELIGIBLE_APPROVED`, `NOT_STARTED` (`0` application) |
| Not Eligible / Not on List | `S11`, `S12` | `2` | `NOT_ON_LIST` (`0` invite, `0` application) |
| **Total Registered Cohort** | **`S01–S12`** | **`12`** | **10 Eligible (`S01–S10`), 8 Applied (`S01–S08`), R1 `3+2+3=8`** |

---

## 3. Separate Two-Role Recruitment Scenario (`Beacon Systems`)

`3A` and `3B` are **isolated fixture snapshots** of `DRV-DEMO-02` (`Beacon Systems`, `ADM01` creates `DRV-DEMO-02` and assigns `USR-C02`):
- `ROLE-BEACON-SWE` (`Backend Engineer`, Full-Time, **`Annual CTC: ₹14,00,000`**, cutoff `2026-10-20 18:00 IST`)
- `ROLE-BEACON-ANALYST` (`Data Analyst Intern`, Internship, **`Monthly Stipend: ₹45,000/month`**, cutoff `2026-10-22 18:00 IST`)

| Sub-Case (Isolated Snapshot) | Initial Data | Actions | Expected Outcomes | Workflow Rules Verified |
|---|---|---|---|---|
| **3A. Multi-Role Allowed (`[DEMO DEFAULT Q05]`)** | `DRV-DEMO-02` has `allow_multiple_roles = true`. `S02` eligible for both roles; `S04` eligible only for `ROLE-BEACON-ANALYST`. | `S02` applies to `ROLE-BEACON-SWE` (`APP-B1`, `s02-a.pdf`) and to `ROLE-BEACON-ANALYST` (`APP-B2`, `s02-analyst.pdf`). `S04` attempts direct URL to `ROLE-BEACON-SWE`, then applies to `ROLE-BEACON-ANALYST`. | - `S02` holds **2** independent applications (`APP-B1`, `APP-B2`) with distinct receipts, rounds, and compensation units (`CTC` vs `Stipend/month`).<br>- `S04` blocked on `ROLE-BEACON-SWE` (`403 NOT_ELIGIBLE`), succeeds on `ROLE-BEACON-ANALYST`.<br>- Exporting `ROLE-BEACON-SWE` yields `[S02]` (`1` row); `ROLE-BEACON-ANALYST` yields `[S02, S04]` (`2` rows). | `WORKFLOWS.md §3.2, §3.4`, `[CONFIRMED]` Role isolation, `[DEMO DEFAULT Q05]` |
| **3B. Drive Configured Single-Role Restriction (`Q05`)** | Fresh `DRV-DEMO-02` snapshot with `allow_multiple_roles = false`; `S05` eligible for both roles. | `S05` submits to `ROLE-BEACON-SWE` (`APP-B3`), then attempts to submit to `ROLE-BEACON-ANALYST`. | Second submission fails (`409 DRIVE_SINGLE_ROLE_LIMIT_REACHED`), preserving `APP-B3` only. | `[DEMO DEFAULT Q05]` configurable per drive |

---

## 4. Independent Edge-Case Fixtures (`E01–E11`)

> **Fixture Isolation Rule:** Each edge case `E01–E11` runs as an **independent, isolated test fixture** (`FIX-E01` through `FIX-E11`) from a clean seed so no edge case mutates or contradicts Section `2`, Section `3`, or another edge case.

| ID | Edge Case & Fixture ID | Initial Data (Clean Seed) | Actions | Expected Outcomes | Rules & Pending Policy |
|---|---|---|---|---|---|
| **E01** | **Post-Cutoff Eligibility Appeal** (`FIX-E01`) | `FIX-E01-ROLE` (`CLOSED` at `18:00 IST`); `S12` is `NOT_ON_LIST` | `S12` submits appeal at `18:30 IST`; `ADM01` approves underlying academic correction later | Appeal saved as `LATE_PENDING_POLICY`; **role does not silently reopen** for `S12`. | `WORKFLOWS.md §3.3`, `[PENDING Q04, Q06]` |
| **E02** | **Flagged Eligibility -> Reinstate vs. Removal** (`FIX-E02`) | `FIX-E02-ROLE` (`PUBLISHED_OPEN`); `S04` (`SUBMITTED_v1`) & `S05` (`SUBMITTED_v1`); replacement roster / new register update flags both | `C02` views flagged dashboard -> `ADM01` reinstates `S04` (`reason="Verified exception"`) and confirms removal of `S05` (`reason="Backlog updated"`) | - Both enter `ELIGIBLE_FLAGGED_FOR_REVIEW`; **submitted apps preserved intact**.<br>- `S04` -> `ELIGIBLE_APPROVED` (`ELIGIBILITY_REINSTATED`), export warning cleared.<br>- `S05` -> `ELIGIBLE_REMOVED_WITH_REASON`, **1** recipient notified (**1** `IN_APP` + **1** `EMAIL`), app snapshot kept (`POST_APPLY_ELIGIBILITY_REMOVED`). | `WORKFLOWS.md §3.3`, `[CONFIRMED]`, `[PENDING Q04, Q15]` |
| **E03** | **Amendment Guard & Payload Revalidation** (`FIX-E03`) | `FIX-E03-ROLE` (`PUBLISHED_OPEN`, `< cutoff`, required `GitHub URL`); `S06` (`SUBMITTED_v1`, `github="https://demo.invalid/gh-v1"`, `s06-a.pdf`) | 1. `S06` submits amendment with invalid `javascript:alert(1)` resume URL -> rejected.<br>2. `S06` submits amendment clearing required `GitHub URL` -> rejected.<br>3. `S06` submits valid amendment (`s06-b.pdf`, `gh-v2`, `expected_version=1`).<br>4. Stale tab retries amend with `expected_version=1`. | - Invalid URL & missing required answer fail (`422 VALIDATION_ERROR`) leaving `SUBMITTED_v1` active.<br>- Valid amend -> `AMENDED_v2` (`s06-b.pdf`, `gh-v2`), **`v1` preserved immutably**.<br>- Stale tab fails (`409 STALE_VERSION`). | `WORKFLOWS.md §3.4`, `[DEMO DEFAULT Q16]` |
| **E04** | **Strict Cutoff Boundary & Scheduler Lag** (`FIX-E04`) | `FIX-E04-ROLE` cutoff `2026-10-20T12:30:00Z` (`18:00:00 IST`); close worker delayed 30s; `S07–S09` eligible | `S07` submits at `12:29:59Z`; `S08` at `12:30:00Z` (exact cutoff); `S09` at `12:30:01Z` | `S07` succeeds (`SUBMITTED_v1`); `S08` and `S09` **both fail** (`409 DEADLINE_CLOSED`) despite worker lag; lazy close sets `CLOSED`. | `WORKFLOWS.md §3.2, §3.4`, `[CONFIRMED]` `< cutoff` |
| **E05** | **Canonical Dual-Role Conflict & Bulk Omission** (`FIX-E05`) | Canonical user `USR-S11` (`s11@demo.invalid`, Student `S11` + Coordinator `C01` context) creates `FIX-E05-DRV` (auto-creating `DriveAssignment(USR-S11)`). `S11` is `ELIGIBLE_APPROVED` in `v1`. | 1. In `Coordinator Context`, `USR-S11` stages `v2` omitting `S11` and tries to approve `v2`.<br>2. `USR-S11` tries to edit `FIX-E05-DRV`.<br>3. `ADM01` stages bulk academic `.xlsx` containing `S11` vs `USR-S11` staging bulk sync containing `S11`. | - `affected_student_ids` detects `USR-S11` via omission -> **blocks approval (`403 SELF_ACTION_FORBIDDEN`)**.<br>- Under `[DEMO DEFAULT Q13]`, `USR-S11` is locked from `FIX-E05-DRV` (`403 CONFLICT_OF_INTEREST_DRIVE_LOCK`); `USR-C02`/`USR-ADM01` takes over.<br>- Self-row in `USR-S11`'s bulk academic sync quarantined. | `WORKFLOWS.md §2.1–2.4`, `[CONFIRMED]` self-ban, `[DEMO DEFAULT Q13]` |
| **E06** | **Post-Deadline & Mid-Round Cancellation** (`FIX-E06`) | `FIX-E06-ROLE` is `CLOSED`; `S02` & `S04` are `LOCKED_CLOSED`; `R1` already `PUBLISHED` (`S02 = QUALIFIED_FOR_NEXT`, `S04 = UNSUCCESSFUL`); `R2` `CONFIGURED` (`S02 = AWAITING_REPLY`); `S01` in this fixture already holds `VerifiedOffer` from an earlier track/role | `C02` cancels `FIX-E06-ROLE` with reason `"Recruiter withdrew role"` | - `FIX-E06-ROLE` -> `CANCELLED`.<br>- `S02`, `S04` `LOCKED_CLOSED` apps -> `CANCELLED_BY_DRIVE` (snapshots kept).<br>- Upcoming `R2` & `S02` `AWAITING_REPLY` -> `CANCELLED` / `CANCELLED_BY_DRIVE`.<br>- **Already-published `R1` outcomes preserved intact.**<br>- Existing `VerifiedOffer` **preserved** and flagged `OFFER_DRIVE_CANCELLED_REVIEW` for Admin reconciliation. | `WORKFLOWS.md §3.2, §3.4, §3.5, §3.7`, `[CONFIRMED]` |
| **E07** | **Concurrent Staging & Publish Preview** (`FIX-E07`) | `C02` and `ADM01` both open `FIX-E07-R1` publish preview (`version=1`) | `C02` updates 1 outcome and confirms (`version -> 2`); `ADM01` clicks Publish with `version=1` | `ADM01` publish fails (`409 STALE_PREVIEW`), requiring a fresh preview count before sending. | `WORKFLOWS.md §2.4, §3.5` |
| **E08** | **Notification Crash, Retry & Dispatched Cancel** (`FIX-E08`) | Clean fixture `FIX-E08-DRV`: `S01` invite email already `ACCEPTED_BY_PROVIDER`; `S02` reminder `IN_FLIGHT` when worker crashes before saving SMTP response; `S03` reminder `PENDING_DISPATCH` | 1. Worker restarts on `S02`.<br>2. SMTP returns 421 transient error for `S03` on Attempt 1, `250 OK` on Attempt 2.<br>3. `C02` cancels `FIX-E08-DRV`. | - `S02` attempt -> `UNCERTAIN_NEEDS_RECONCILE` (**no blind retry**); `IN_APP_PUBLISHED` intact.<br>- `S03` keeps **1** `EMAIL` `LogicalNotification` with `Attempt 1: TRANSIENT_FAILED` and `Attempt 2: ACCEPTED_BY_PROVIDER`.<br>- On cancel: `S03`'s unsent queued item -> `CANCELLED_OBSOLETE`; `S01`'s dispatched email remains `ACCEPTED_BY_PROVIDER`; **3** recipients receive new superseding `DRIVE_CANCELLED` notice (**3** `IN_APP` + **3** `EMAIL` = **6** channel rows). | `WORKFLOWS.md §3.8`, `[CONFIRMED]` |
| **E09** | **Authoritative Academic Correction Sync Conflict** (`FIX-E09`) | `S10` CGPA fix (`7.48 -> 7.60`) is `APPROVED_PENDING_REGISTER_SYNC` (`WB-REG-S10`) | `ADM01` stages an older external `.xlsx` still showing `S10 = 7.48` | Bulk staging detects un-reconciled `APPROVED_PENDING_REGISTER_SYNC` for `S10` and **blocks silent overwrite** until resolved and `RECONCILED_WITH_REGISTER`. | `WORKFLOWS.md §3.1`, `[CONFIRMED]`, `[PENDING Q03]` |
| **E10** | **Formula Injection & Leading-Zero Excel Safety** (`FIX-E10`) | `FIX-E10-ROLE` closed; `S08` answer `=CMD\|'/C calc'!A0`; synthetic roll `0026DEMO01` | `C02` exports closed applicants `.xlsx` and re-opens in spreadsheet reader | Formula value exported as safe text (never executable); `0026DEMO01` retains leading zeros (`0026DEMO01`). | `WORKFLOWS.md §2.4`, `[CONFIRMED]` |
| **E11** | **Delayed Qualification Creating Next-Round Participation** (`FIX-E11`) | `FIX-E11-ROLE` (`R1` `PUBLISHED` with `S06 = PENDING_UNREPORTED`; `R2` `CONFIGURED` with `is_final=false`; `R3` `CONFIGURED` with `is_final=true`); `S01` already `R1 QUALIFIED_FOR_NEXT` (`R2 CONFIRMED`) | Recruiter sends delayed `R1` file marking `S06 = QUALIFIED_FOR_NEXT` (`2026-10-13 10:00 IST`) | - `R1` delta updates `S06` (`PENDING_UNREPORTED` -> `QUALIFIED_FOR_NEXT`).<br>- System **automatically creates `NextRoundParticipation(R2, S06, AWAITING_REPLY, withdrawal_locked=false)`**.<br>- Delta notice sent **only to `1` recipient (`S06`)** (**1** `IN_APP` + **1** `EMAIL` = **2** channel rows); `S01` gets no duplicate. *(If `R2` had `is_final=true`, `withdrawal_locked=true` would be set immediately under `[DEMO DEFAULT Q01]`.)* | `WORKFLOWS.md §3.5, §3.6`, `[CONFIRMED]`, `[DEMO DEFAULT Q01]` |

---

## 5. Pending Institutional Policies Preserved Open

No unresolved decision in `Q01–Q19` is finalized by this rehearsal specification:
- **Used via Provisional Demo Defaults:** `Q01` (lock on qualifying for final round), `Q05` (multi-role configurable by drive), `Q06` (strict `< cutoff`), `Q12` (preloaded cohort), `Q13` (block coordinators from managing drives they apply to), `Q16` (pre-deadline amendments preserving history).
- **Explicitly Left Open (`[PENDING]`):** `Q02`, `Q03`, `Q04`, `Q07`, `Q08`, `Q09`, `Q10`, `Q11`, `Q14`, `Q15`, `Q17`, `Q18`, `Q19`.
