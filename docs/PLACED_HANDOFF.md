# NIT Delhi Placement Portal — Field Ownership & PlaceD Handoff Dictionary

> **Document status:** Tasks `1.1`–`1.4` handoff specification (authoritative task completion status tracked in [MASTER_DEVELOPMENT_PLAN.md](../MASTER_DEVELOPMENT_PLAN.md)) · 18 December 2026  
> **Authoritative tracker:** [MASTER_DEVELOPMENT_PLAN.md](../MASTER_DEVELOPMENT_PLAN.md)  
> **Related specs:** [docs/WORKFLOWS.md](WORKFLOWS.md) · [docs/DEMO_CASES.md](DEMO_CASES.md)  
> **Data policy:** Provisional field dictionary, eligibility import contract, revalidation design, and PlaceD integration boundary built solely from sanitized verified workbook headers and synthetic examples (`@demo.invalid`, `https://demo.invalid/...`). No database schema, technology stack choice, application code, or real student records appear here.

---

## Classification Legend

- **`[CONFIRMED]`** — Behavior or constraint specified by the project owner.
- **`[DEMO DEFAULT]`** — Provisional demo assumption pending institutional sign-off (`Q01`, `Q05`, `Q06`, `Q12`, `Q13`, `Q16`).
- **`[PROPOSED]`** — Data modeling, validation, or ownership boundary proposed in Task `1.1`.
- **`[PENDING]`** — Requires confirmation from the T&P data owner / Officer / Institute IT (`Q03`, `Q08`, `Q11`, `Q12`, `Q14`, etc.).

---

## 1. Authoritative Ownership & Anti-Duplication Rules

### 1.1 Three-Way Boundary: Authoritative Register vs. PlaceD vs. Portal `[CONFIRMED]`
To maintain a strict single authoritative data source without duplicating business rules or creating conflicting records:
1. **Authoritative Academic & Offer Register owns:** verified student identity/cohort membership, verified academic records (semester CGPAs, active backlogs, 10th/12th/UG history, Bonafide/ERP verification), and **raw verified offer records** (`job_type`, `is_prefinal_ppo` / offer origin, separate `annual_ctc_inr` and `monthly_stipend_inr`, verification evidence).
2. **PlaceD (Placement Policy & Eligibility Engine) owns:** **all derived eligibility and placement-policy calculations** computed from the Authoritative Academic & Offer Register (`Min Elligible CTC`, `Blocking`, `Non Blocking`, `Elligible For Internship ?`, `Blocked due to offer limit reached`, and drive-level eligibility verdicts). The portal **never** embeds a second policy rules engine.
3. **Placement Portal owns:** season registration workflow state, student-editable profile `current_resume_url`, drive/role metadata, application & amendment snapshots (`submitted_resume_url`, role-specific answers, receipts), round participation/withdrawals, and verified offer intake writebacks sent to the Authoritative Register.
4. **One Authority per Field & Season:** Every field in Section 2 names one authoritative source. Mirrored/cached values in the portal track `register_revision` / `policy_revision` and `synced_at_utc`.

### 1.2 Matching Records Across Branch Sheets and `AllDB` `[CONFIRMED / PROPOSED]`
In the existing workbook, student rows appear across branch-specific sheets and a consolidated `AllDB` sheet:
- **Canonical Key:** `(season_id, roll_number)` where `roll_number` is **always parsed, stored, and exported as normalized text** (preserving leading zeros and blocking Excel scientific notation/numeric coercion).
- **Cross-Sheet Matching & Conflict Flagging:** An identical `roll_number` appearing in both a branch sheet (e.g., `CSE`) and `AllDB` represents the **same matching student record**—never two duplicate student entities.
  - When values across branch sheets and `AllDB` match identically $\rightarrow$ **consolidate cleanly into one canonical record**.
  - When the same `roll_number` has **conflicting field values** across sheets (e.g., differing CGPA, backlog status, or email), or repeats within the same sheet $\rightarrow$ **block silent overwrite and flag the discrepancy in staging for human reconciliation** before approval.

### 1.3 Post-Registration Editability & Audit Principle `[CONFIRMED]`
- **Only `Resume Link` (`current_resume_url`) is routinely student-editable after season registration.** Updating `current_resume_url` affects only the active profile and future submissions; prior `ApplicationSnapshot` records retain their capture-time `submitted_resume_url` unless amended pre-cutoff (`[DEMO DEFAULT Q16]`).
- **All academic, identity, Bonafide, and placement/offer updates** require authorized verification, a mandatory reason, `actor != target_student` enforcement (`[CONFIRMED]`), immutable audit history, and register reconciliation (`WORKFLOWS.md §3.1`).

### 1.4 Separation of Concerns (`VerifiedOffer`, PlaceD Policy & Approved Recruiter Export Allowlist) `[CONFIRMED]`
1. **Verified Offers $\ne$ Derived Policy:** Raw verified offer facts (`job_type` across all 4 types, separate `is_prefinal_ppo` origin, separate `annual_ctc_inr` and `monthly_stipend_inr`, evidence) remain strictly separate from PlaceD's derived policy outputs (`Min Elligible CTC`, `Blocking`, `Non Blocking`, auxiliary flags). Legacy `Min Elligible CTC` values (e.g., `150`) are **preserved raw without assuming monetary units** until confirmed (`[PENDING Q03, Q11]`).
2. **Approved Field Allowlist for Recruiter Exports:** Recruiter `.xlsx` exports require an **explicitly approved field allowlist** per drive/role (`6.4`), previewed before download. **Sensitive personal information** (`Date of Birth`, `Gender`, `Contact Number`, `Personal Email ID`, `Permanent Address`, `Is PwD?`, `Nationality`) is **excluded by default** unless explicitly authorized on the approved allowlist (`[PENDING Q03]`). Internal verification (`bonafide_*`), audit history, unrelated offers, and all PlaceD-derived policy columns are **never** exported to recruiters.

---

## 2. Provisional Field Dictionary

### 2.1 Identity, Season & Registration Fields

| Original Excel Header | Canonical Field Name | Programme | Data Type & Validation | Authoritative Source | View & Modify Rights (Audit) | Domain Bucket & Recruiter Export? | Status |
|---|---|---|---|---|---|---|---|
| *(System)* | `user_id` | All | Immutable UUID/string (`USR-*`) | Portal Identity Store | View: Self / Admin · Modify: System only | Registration & Identity · **Never exported** | `[PROPOSED]` |
| *(System)* | `sso_subject_id` | All | Non-empty OIDC `sub` string; unique | Institute Identity Provider (`Q09`, `Q12`) | View: Admin audit · Modify: Identity bind only | Registration & Identity · **Never exported** | `[PROPOSED]` |
| *(System)* | `season_id` | All | String (e.g., `2026-27`); FK to active season | Portal (`Admin` setup) | View: All active · Modify: `Admin` only | Registration & Identity · **Never exported** | `[CONFIRMED]` |
| *(Derived / Cohort)* | `programme_type` | All | Enum: `B_TECH`, `M_TECH` (`[PENDING]` other programmes) | Authoritative Cohort / Academic Register (`Q12`) | View: Student / Staff · Modify: `Admin` (audited) | Registration & Identity · Allowlist-only | `[PROPOSED]` |
| `Roll Number` | `roll_number` | All | **Text string only** (`trim`, uppercase); unique per `(season_id, roll_number)`; leading-zero safe | **Authoritative Academic Register** | View: Student / Assigned Coord / `Admin` · Modify: `Admin` correction + register sync (audited) | Registration & Identity (+ Snapshot) · **Allowlisted core** *(text)* | `[CONFIRMED]` |
| `Full Name` | `full_name` | All | Non-empty trimmed string (`1–150` chars) | **Authoritative Academic Register** (`Q03`) | View: Student / Assigned Coord / `Admin` · Modify: Staff correction + register sync (audited) | Registration & Identity (+ Snapshot) · **Allowlisted core** | `[CONFIRMED]` / `[PENDING Q03]` |
| `Email Address` *(B.Tech)* / `College Email ID` *(M.Tech)* | `institutional_email` | All | Valid institutional email; lowercase; unique per season (`[PENDING]` verify B.Tech `Email Address`) | Institute IdP / **Authoritative Register** (`Q03`, `Q12`) | View: Student / Assigned Coord / `Admin` · Modify: IdP / `Admin` only (audited) | Registration & Identity (+ Snapshot) · **Allowlisted core** | `[PENDING Q03]` |
| `Personal Email ID` | `personal_email` | All | Valid RFC email; distinct from `institutional_email` recommended | Student Registration / **Authoritative Register** (`Q03`) | View: Student / `Admin` (sensitive PII) · Modify: Verified correction only (audited) | Registration & Identity · **Excluded by default** (requires approved allowlist `Q03`) | `[PENDING Q03]` |
| `Branch` *(B.Tech)* / `M.Tech Branch` *(M.Tech)* | `programme_branch` | All (`B.Tech` / `M.Tech`) | Controlled branch enum per `programme_type` | **Authoritative Academic Register** | View: Student / Assigned Coord / `Admin` · Modify: Register sync / verified correction (audited) | Academic / Registration (+ Snapshot) · **Allowlisted core** | `[CONFIRMED]` / `[PENDING Q03]` |
| `Date of Birth` | `date_of_birth` | All | ISO date `YYYY-MM-DD`; valid age bounds | **Authoritative Academic Register** / Verified Reg (`Q03`) | View: Student / `Admin` (sensitive PII) · Modify: Verified correction only (audited) | Registration & Identity · **Excluded by default** (requires approved allowlist `Q03`) | `[PENDING Q03]` |
| `Gender` | `gender` | All | Controlled enum (`[PENDING Q03]` exact list) | **Authoritative Academic Register** / Verified Reg (`Q03`) | View: Student / `Admin` (sensitive PII) · Modify: Verified correction only (audited) | Registration & Identity · **Excluded by default** (requires approved allowlist `Q03`) | `[PENDING Q03]` |
| `Contact Number` | `contact_number` | All | Normalized E.164 / 10-digit mobile string (stored as text) | Student Registration / **Authoritative Register** (`Q03`) | View: Student / `Admin` (sensitive PII) · Modify: Verified correction only (audited) | Registration & Identity · **Excluded by default** (requires approved allowlist `Q03`) | `[CONFIRMED]` / `[PENDING Q03]` |
| `Nationality` | `nationality` | All | Controlled string/enum | **Authoritative Academic Register** / Verified Reg (`Q03`) | View: Student / `Admin` (sensitive PII) · Modify: Verified correction only (audited) | Registration & Identity · **Excluded by default** (requires approved allowlist `Q03`) | `[PENDING Q03]` |
| `Permanent Address` | `permanent_address` | All | Trimmed multi-line text (`max 500` chars) | Student Registration / **Authoritative Register** (`Q03`) | View: Student / `Admin` (sensitive PII) · Modify: Verified correction only (audited) | Registration & Identity · **Excluded by default** (requires approved allowlist `Q03`) | `[PENDING Q03]` |
| `Is PwD?` | `is_pwd` | All | Boolean (`Yes`/`No` normalized); proof check `[PENDING Q03]` | **Authoritative Academic Register** (`Q03`) | View: Student / `Admin` (sensitive PII) · Modify: Staff verification only (audited) | Registration & Identity · **Excluded by default** (sensitive; requires explicit approval `Q03`) | `[PENDING Q03]` |
| `Resume Link` | `current_resume_url` | All | Valid `https://` URL (`<= 2048` chars); blocks `javascript:`, `data:`, `file://`, loopback/private IPs; no server-side fetch | **Student Profile** (portal-owned) | View: Student / Assigned Coord (via snapshot) / `Admin` · **Modify: Student routinely anytime** | Registration & Profile (`Q14`) · Exported via **Application Snapshot** only | `[CONFIRMED]` |
| *(System)* | `registration_status` | All | Enum: `COHORT_PRELOADED`, `DRAFT`, `VERIFIED_ACTIVE`, `PENDING_VERIFY` | **Portal** (`WORKFLOWS.md §3.1`) | View: Student / `Admin` · Modify: Portal workflow only (audited) | Registration & Identity · **Never exported** | `[PROPOSED]` |

---

### 2.2 Academic Records, Semester CGPA & Bonafide Verification

| Original Excel Header | Canonical Field Name | Programme | Data Type & Validation | Authoritative Source | View & Modify Rights (Audit) | Domain Bucket & Recruiter Export? | Status |
|---|---|---|---|---|---|---|---|
| `CGPA (upto 6th Semester)` *(B.Tech)* / `CGPA (upto 2nd Semester)` *(M.Tech)* | `semester_cgpa_records[]` + `cgpa_latest` | All (multi-semester) | Array of `{ programme_type, semester_number (1..10), cgpa_value (0.00–10.00, 2 dec), register_revision, verified_at }` + active latest pointer | **Authoritative Academic Register** (`Q03`) | View: Student (read-only) / Assigned Coord / `Admin` · Modify: Bulk register sync or verified correction + register ack (`actor != self`, audited) | Academic Records (+ Snapshot) · **Allowlisted core** (`cgpa_latest` + semester label) | `[CONFIRMED]` / `[PROPOSED]` |
| `Any Active Backlog?` | `has_active_backlog` | All | Boolean (`Yes`/`No` normalized); `[PENDING Q03]` whether count is tracked | **Authoritative Academic Register** (`Q03`) | View: Student (read-only) / Assigned Coord / `Admin` · Modify: Register sync / verified correction (`actor != self`, audited) | Academic Records (+ Snapshot) · **Allowlisted core** | `[PENDING Q03]` |
| `10th Passing Year` | `tenth_passing_year` | All | Integer `YYYY` (`1995..current_year`) | **Authoritative Academic Register** (`Q03`) | View: Student / Assigned Coord / `Admin` · Modify: Verified correction only (audited) | Academic Records · Allowlist-only (`[PENDING Q03]`) | `[PENDING Q03]` |
| `10th Percentage/CGPA` | `tenth_score` *(+ `tenth_score_scale`)* | All | Decimal (`0–100` if `%`, `0–10` if `CGPA`); scale check `[PENDING Q03]` | **Authoritative Academic Register** (`Q03`) | View: Student / Assigned Coord / `Admin` · Modify: Verified correction only (audited) | Academic Records · Allowlist-only (`[PENDING Q03]`) | `[PENDING Q03]` |
| `10th Board` | `tenth_board` | All | Trimmed string (`CBSE`, `ICSE`, etc.) | **Authoritative Academic Register** (`Q03`) | View: Student / `Admin` · Modify: Verified correction only (audited) | Academic Records · Excluded unless allowlisted | `[PENDING Q03]` |
| `12th Passing Year` | `twelfth_passing_year` | All | Integer `YYYY` (`> tenth_passing_year`) | **Authoritative Academic Register** (`Q03`) | View: Student / Assigned Coord / `Admin` · Modify: Verified correction only (audited) | Academic Records · Allowlist-only | `[PENDING Q03]` |
| `12th Percentage/CGPA` | `twelfth_score` *(+ `twelfth_score_scale`)* | All | Decimal (`0–100` if `%`, `0–10` if `CGPA`) | **Authoritative Academic Register** (`Q03`) | View: Student / Assigned Coord / `Admin` · Modify: Verified correction only (audited) | Academic Records · Allowlist-only | `[PENDING Q03]` |
| `12th Board` | `twelfth_board` | All | Trimmed string | **Authoritative Academic Register** (`Q03`) | View: Student / `Admin` · Modify: Verified correction only (audited) | Academic Records · Excluded unless allowlisted | `[PENDING Q03]` |
| `B.Tech Branch` | `ug_branch` | `M.Tech` only | Controlled string/enum (prior UG branch) | **Authoritative Academic Register** (`Q03`) | View: Student / Assigned Coord / `Admin` · Modify: Verified correction only (audited) | Academic Records · Allowlist-only (M.Tech drives) | `[PENDING Q03]` |
| `B.Tech Passing Year` | `ug_passing_year` | `M.Tech` only | Integer `YYYY` (`>= twelfth_passing_year + 3`) | **Authoritative Academic Register** (`Q03`) | View: Student / `Admin` · Modify: Verified correction only (audited) | Academic Records · Allowlist-only (M.Tech drives) | `[PENDING Q03]` |
| `B.Tech Institution Name` | `ug_institution_name` | `M.Tech` only | Trimmed string (`1–200` chars) | **Authoritative Academic Register** (`Q03`) | View: Student / `Admin` · Modify: Verified correction only (audited) | Academic Records · Excluded unless allowlisted | `[PENDING Q03]` |
| `B.Tech. CGPA` | `ug_cgpa` | `M.Tech` only | Decimal (`0.00–10.00` or `%` scale check `[PENDING Q03]`) | **Authoritative Academic Register** (`Q03`) | View: Student / Assigned Coord / `Admin` · Modify: Verified correction only (audited) | Academic Records · Allowlist-only (M.Tech drives) | `[PENDING Q03]` |
| `Any Work Experience after Graduation?` | `post_ug_work_experience` | `M.Tech` only | Boolean or duration/details (`[PENDING Q03]` exact format) | **Authoritative Academic Register** (`Q03`) | View: Student / Assigned Coord / `Admin` · Modify: Verified correction only (audited) | Academic / Registration · Allowlist-only | `[PENDING Q03]` |
| `Academic Gaps` | `academic_gaps` | `M.Tech` *(check B.Tech `Q03`)* | Non-negative integer years or explanation (`[PENDING Q03]`) | **Authoritative Academic Register** (`Q03`) | View: Student / `Admin` · Modify: Verified correction only (audited) | Academic Records · Allowlist-only | `[PENDING Q03]` |
| *(Verification Workflow)* | `bonafide_verification_status` | All | Enum: `NOT_SUBMITTED`, `PENDING_REVIEW`, `VERIFIED`, `REJECTED` | **Authoritative Academic Register / T&P Verifier** (`Q03`) | View: Student (own status) / `Admin` / Authorized Reviewer · Modify: Authorized Staff only (`actor != self`, audited) | Academic Records (Verification) · **Never exported** | `[CONFIRMED]` req / `[PENDING Q03]` |
| *(Verification Workflow)* | `bonafide_evidence_ref`, `bonafide_verified_by`, `bonafide_verified_at` | All | Document reference ID, staff `user_id`, UTC timestamp | **Authoritative Academic Register / T&P Verifier** | View: Authorized Staff / `Admin` audit · Modify: Staff verification action only (immutable audit) | Academic Records (Verification) · **Never exported** | `[PROPOSED]` / `[PENDING Q03]` |

---

### 2.3 Verified Offer & Compensation Fields (Authoritative Offer Register)

> **Job Types & Pre-Final-Year PPO Origin `[CONFIRMED]`:** All four known job types (`INTERNSHIP`, `INTERNSHIP_PLUS_PPO`, `FTE`, `INTERNSHIP_PLUS_FTE`) are supported explicitly. **Pre-final-year PPO origin** (`is_prefinal_ppo` / `offer_origin`) is stored as a **separate, identifiable attribute** so PlaceD and T&P can distinguish pre-final-year PPOs from current-season offers (`Q11`, `D.1`).

| Original Excel Header | Canonical Field Name | Programme | Data Type & Validation | Authoritative Source | View & Modify Rights (Audit) | Domain Bucket & Recruiter Export? | Status |
|---|---|---|---|---|---|---|---|
| *(Offer Identity)* | `offer_id`, `drive_id`, `drive_role_id`, `company_name` | All | UUID + nullable FK references + non-empty company string | **Authoritative Offer Register** (intake writeback from Portal with ack) | View: Student (own) / `Admin` · Modify: Authorized Staff/Admin (`actor != self`, audited) | Verified Offers · **Never exported to other recruiters** | `[CONFIRMED]` |
| *(Job Type)* | `job_type` | All | Controlled enum covering all 4 known types: **`INTERNSHIP`**, **`INTERNSHIP_PLUS_PPO`**, **`FTE`**, **`INTERNSHIP_PLUS_FTE`** | **Authoritative Offer Register** / DriveRole | View: Student (own) / `Admin` · Modify: Authorized Staff/Admin (`actor != self`, audited) | Verified Offers (+ DriveRole) · **Never exported externally** | `[CONFIRMED]` |
| *(Pre-Final PPO Origin)* | `is_prefinal_ppo` *(+ `offer_origin`)* | All | Boolean `is_prefinal_ppo` + enum `offer_origin`: `ON_CAMPUS_CURRENT_SEASON`, `PRE_FINAL_YEAR_PPO`, `OFF_CAMPUS_VERIFIED` (`[PENDING Q11]`) | **Authoritative Offer Register** | View: Student (own) / `Admin` · Modify: Authorized Staff/Admin (`actor != self`, audited) | Verified Offers · **Never exported externally** | `[CONFIRMED]` / `[PENDING Q11]` |
| *(Annual CTC — Separate)* | `annual_ctc_inr` | All | Nullable decimal `>= 0` (explicit INR/year unit; populated for `FTE`, `INTERNSHIP_PLUS_FTE`, or converted `INTERNSHIP_PLUS_PPO` where applicable; **never mixed with stipend**) | **Authoritative Offer Register** | View: Student (own) / `Admin` · Modify: Authorized Staff/Admin with evidence (`actor != self`, audited) | Verified Offers · **Never exported externally** | `[CONFIRMED]` |
| *(Monthly Stipend — Separate)* | `monthly_stipend_inr` | All | Nullable decimal `>= 0` (explicit INR/month unit; populated for `INTERNSHIP`, `INTERNSHIP_PLUS_PPO`, `INTERNSHIP_PLUS_FTE`; **never mixed into `annual_ctc_inr`**) | **Authoritative Offer Register** | View: Student (own) / `Admin` · Modify: Authorized Staff/Admin with evidence (`actor != self`, audited) | Verified Offers · **Never exported externally** | `[CONFIRMED]` |
| *(Verification & Writeback)* | `offer_verification_status`, `offer_evidence_ref`, `writeback_status`, `writeback_idempotency_key` | All | Status enum (`WORKFLOWS.md §3.7`), evidence ref, ack timestamp | Portal -> **Authoritative Offer Register** reconciliation | View: `Admin` / Authorized Staff · Modify: Staff verification & register ack only (audited) | Verified Offers · **Never exported externally** | `[CONFIRMED]` |

---

### 2.4 Derived Eligibility & Policy Fields (PlaceD-Owned — Separate from Authoritative Register)

> **Critical Rules `[CONFIRMED / PENDING Q03, Q11]`:**
> 1. **PlaceD Exclusivity:** All fields below are **derived eligibility calculations owned solely by PlaceD** (never stored as verified offer facts and never computed by the portal).
> 2. **Legacy `Min Elligible CTC` Non-Interpretation Rule:** Values in the legacy workbook column `Min Elligible CTC` (such as `150`) **must not be automatically interpreted as monetary INR/LPA amounts**, as they may represent **policy multipliers** (e.g., `1.5x` / `150%` threshold multipliers) or legacy policy encodings. Preserve raw values verbatim (`legacy_min_eligible_ctc_raw`) until exact semantics are confirmed (`[PENDING Q03, Q11]`).

| Original Excel Header | Canonical Field Name | Programme | Data Type & Validation | Authoritative Source | View & Modify Rights (Audit) | Domain Bucket & Recruiter Export? | Status |
|---|---|---|---|---|---|---|---|
| `Min Elligible CTC` *(verbatim spelling)* | `legacy_min_eligible_ctc_raw` | All | **Preserved raw string / unscaled value** (e.g., `"150"`); **no automatic currency/unit conversion** | **PlaceD Policy Engine** (via reviewed handoff) | View: Student (if policy permits) / `Admin` / T&P Reviewer · Modify: **PlaceD only** (portal read-only) | Derived Eligibility · **Never exported to recruiters** | `[CONFIRMED]` boundary / `[PENDING Q03, Q11]` |
| `Blocking` | `blocking_offer_flag` *(or count `[PENDING]`)* | All | Boolean or integer count (`[PENDING Q11]`) | **PlaceD Policy Engine** | View: Student (own status) / `Admin` / T&P Reviewer · Modify: **PlaceD only** | Derived Eligibility · **Never exported to recruiters** | `[PENDING Q11]` |
| `Non Blocking` | `non_blocking_offer_flag` *(or count `[PENDING]`)* | All | Boolean or integer count (`[PENDING Q11]`) | **PlaceD Policy Engine** | View: Student (own status) / `Admin` / T&P Reviewer · Modify: **PlaceD only** | Derived Eligibility · **Never exported to recruiters** | `[PENDING Q11]` |
| `Elligible For Internship ?` *(auxiliary, verbatim)* | `eligible_for_internship_flag` | All | Boolean / Enum (`[PENDING]` exact rule & internship type) | **PlaceD Policy Engine** (`[PENDING]` confirmation) | View: `Admin` / T&P Staff · Modify: **PlaceD only** | Derived Eligibility · **Never exported to recruiters** | `[PENDING Q03, Q11]` |
| `Blocked due to offer limit reached` *(auxiliary)* | `blocked_offer_limit_flag` | All | Boolean (`[PENDING]` exact offer-cap policy `Q08`, `Q11`) | **PlaceD Policy Engine** (`[PENDING]` confirmation) | View: `Admin` / T&P Staff · Modify: **PlaceD only** | Derived Eligibility · **Never exported to recruiters** | `[PENDING Q08, Q11]` |

---

### 2.5 Application Snapshot & Approved Recruiter Export Allowlist

| Original Excel Header | Canonical Field Name | Programme | Data Type & Validation | Authoritative Source | View & Modify Rights (Audit) | Domain Bucket & Recruiter Export? | Status |
|---|---|---|---|---|---|---|---|
| *(Submission)* | `application_id`, `version_number`, `roster_revision_id`, `submitted_at_utc` | All | UUID, integer `>= 1`, FK, UTC timestamp | **Portal** (atomic submit/amend transaction) | View: Student (own) / Assigned Coord / `Admin` · Modify: Immutable snapshot; new version via `< cutoff` amend (`Q16`) | Application Snapshot · Exported only if allowlisted | `[CONFIRMED]` / `[DEMO DEFAULT Q16]` |
| `Resume Link` *(at submit)* | `submitted_resume_url` | All | Captured `https://` URL frozen at submission/amendment time | **Portal Application Snapshot** | View: Student (own) / Assigned Coord / `Admin` · Modify: **Immutable on `vN`** | Application Snapshot · **Allowlisted core** | `[CONFIRMED]` |
| *(Snapshot Copy)* | `snapshot_roll_number`, `snapshot_full_name`, `snapshot_institutional_email`, `snapshot_branch`, `snapshot_cgpa_latest`, `snapshot_active_backlog` | All | Captured non-sensitive academic/identity snapshot at submit time | **Portal Application Snapshot** (copied from Authoritative Register at submit) | View: Student (own) / Assigned Coord / `Admin` · Modify: Immutable per `vN` (`4.3` corrections never silently rewrite past submissions) | Application Snapshot · **Allowlisted per role** *(sensitive PII excluded unless explicitly approved)* | `[CONFIRMED]` |
| *(Role Form)* | `role_question_answers` | All | JSON/typed answers keyed to `question_version_id` | **Portal** (Student submission) | View: Student (own) / Assigned Coord / `Admin` · Modify: Student `< cutoff` only (`Q16`); private from peers | Application Snapshot · **Allowlisted per role** | `[CONFIRMED]` |

---

### 2.6 Unidentified, Blank & Drifted Workbook Columns `[CONFIRMED]`

- Any workbook header not present in Sections `2.1–2.5` (including blank headers, renamed columns, or branch-tab columns missing from `AllDB`) **must be flagged in staging and quarantined as `[PENDING CONFIRMATION]`**.
- Automated ingestion **never guesses** column semantics or silently drops unknown columns without surfacing them to the T&P data owner (`Q03`).

---

## 3. Synthetic Example Records (B.Tech & M.Tech)

> **100% synthetic examples** demonstrating the three-way separation (Authoritative Register vs. PlaceD vs. Portal) and raw preservation of legacy `Min Elligible CTC`.

### 3.1 Synthetic B.Tech Record (`S01` — Linked to `DEMO_CASES.md`)
- **Portal Identity & Profile:** `user_id = "USR-S01"`, `season_id = "2026-27"`, `programme_type = "B_TECH"`, `current_resume_url = "https://demo.invalid/resumes/s01-b.pdf"`.
- **Authoritative Academic Register:** `roll_number = "26DEMO001"` *(text, matched across `CSE` sheet and `AllDB`)*, `institutional_email = "s01@demo.invalid"`, `full_name = "S01 Demo Student"`, `programme_branch = "CSE"`, `semester_cgpa_records = [{ semester: 6, cgpa: 8.62, rev: 3 }]`, `has_active_backlog = false`, `bonafide_verification_status = "VERIFIED"` (`bonafide_evidence_ref = "BF-2026-S01"`).
- **Authoritative Offer Register (Separate from PlaceD):** `offer_id = "OFR-AST-01"`, `company_name = "Aster Labs"`, `job_type = "FTE"`, `is_prefinal_ppo = false`, `offer_origin = "ON_CAMPUS_CURRENT_SEASON"`, `annual_ctc_inr = 1800000`, `monthly_stipend_inr = null`, `verification_status = "RECONCILED_ACKNOWLEDGED"`. *(If `S01` instead held a pre-final-year PPO from an earlier internship, `is_prefinal_ppo = true`, `offer_origin = "PRE_FINAL_YEAR_PPO"`, `job_type = "FTE"`.)*
- **PlaceD Derived Eligibility (Separate from Register):** `legacy_min_eligible_ctc_raw = "150"` *(preserved raw without automatic monetary interpretation — `[PENDING Q03, Q11]`)*, `blocking_offer_flag = true`, `non_blocking_offer_flag = false`, `eligible_for_internship_flag = false`, `blocked_offer_limit_flag = false`.
- **Portal Application Snapshot (`DRV-DEMO-01`):** `application_id = "APP-S01"`, `version = 1`, `submitted_resume_url = "https://demo.invalid/resumes/s01-a.pdf"`, `snapshot_cgpa_latest = 8.62`.
- **Approved Recruiter Export Row (`aster-swe-closed.xlsx`):** Exports only allowlisted columns (`26DEMO001`, `S01 Demo Student`, `s01@demo.invalid`, `CSE`, `8.62`, `No`, `https://demo.invalid/resumes/s01-a.pdf`) — **excludes** sensitive PII (`Date of Birth`, `Gender`, `Contact Number`, `Personal Email ID`, `Permanent Address`, `Is PwD?`), `bonafide_*`, `OFR-AST-01`, and all PlaceD policy columns (`Blocking`, `Non Blocking`, `Min Elligible CTC`).

### 3.2 Synthetic M.Tech Record (`S13_MT` — M.Tech Schema Demonstration)
- **Portal Identity & Profile:** `user_id = "USR-S13MT"`, `season_id = "2026-27"`, `programme_type = "M_TECH"`, `roll_number = "26MTDEMO13"` *(text)*, `institutional_email = "s13mt@demo.invalid"` *(from `College Email ID`)*, `programme_branch = "AI & Data Science"` *(from `M.Tech Branch`)*.
- **Authoritative M.Tech Academic Register:** `semester_cgpa_records = [{ semester: 2, cgpa: 8.85, rev: 1 }]` *(from `CGPA (upto 2nd Semester)`)*, `ug_branch = "ECE"`, `ug_passing_year = 2024`, `ug_institution_name = "Demo Institute of Technology"`, `ug_cgpa = 8.10` *(from `B.Tech. CGPA`)*, `post_ug_work_experience = true` *(12 months `[PENDING Q03]`)*, `academic_gaps = 0`, `bonafide_verification_status = "VERIFIED"`.
- **Example Dual-Component Role Offer (`INTERNSHIP_PLUS_FTE` / `INTERNSHIP_PLUS_PPO`):** `monthly_stipend_inr = 45000` AND `annual_ctc_inr = 1400000` (stored in separate fields, never combined).

---

## 4. Unresolved Questions & Pending Confirmations (For T&P Data Owner)

All existing `Q01–Q19` remain open; specifically for Task `1.1` (`Q03`, `Q08`, `Q11`, `Q12`, `Q14`), the following workbook questions require confirmation before locking the database schema (`3.3`) or PlaceD rules (`D.1`):

1. **Semantics of `Min Elligible CTC` (`Q03`, `Q11`):** Are legacy values such as `150` policy multipliers (e.g., `1.5x` / `150%`), percentage thresholds, or raw CTC units? How should PlaceD compute and represent this cleanly?
2. **Operational Semantics of Auxiliary & Policy Columns (`Q08`, `Q11`):** What are the exact rules for `Blocking`, `Non Blocking`, `Elligible For Internship ?` (6-month vs. summer internship, B.Tech vs. M.Tech), `Blocked due to offer limit reached`, and `PRE_FINAL_YEAR_PPO` across the four job types (`INTERNSHIP`, `INTERNSHIP_PLUS_PPO`, `FTE`, `INTERNSHIP_PLUS_FTE`)?
3. **B.Tech `Email Address` vs. M.Tech `College Email ID` (`Q03`, `Q12`):** Is `Email Address` in the B.Tech workbook always `@nitdelhi.ac.in`, and should `Personal Email ID` ever receive placement notifications or be exportable?
4. **Approved Recruiter Export Allowlist for Sensitive PII (`Q03`):** Which sensitive personal fields (`Personal Email ID`, `Contact Number`, `Date of Birth`, `Gender`, `Permanent Address`, `Is PwD?`, `Nationality`) are strictly internal T&P vs. conditionally permitted on an approved per-drive export allowlist?
5. **Bonafide Certificate Timing & Scope (`Q03`, `Q12`):** Is Bonafide Certificate verification required for every student at season registration, only when ERP data is disputed/unavailable, or on every semester update?
6. **Numeric/Scale & Programme Ambiguities (`Q03`):** Does `Any Active Backlog?` need Yes/No or a count; how are `%` vs. `CGPA` normalized for `10th`, `12th`, and `B.Tech. CGPA`; and do `Academic Gaps` / work experience apply to B.Tech as well?
7. **Multi-Semester CGPA Updates (`Q03`):** When 7th-semester B.Tech or 3rd-semester M.Tech grades publish mid-season, how are prior semester values archived alongside the active CGPA?

---

## 5. Standardized Single-Role Eligibility Excel Import Format (Task 1.2)

### 5.1 Design Goal: Simple Coordinator UX + Future PlaceD Compatibility `[CONFIRMED / PROPOSED]`
The portal supports **one common single-role `.xlsx` import contract** for both:
- **Today (Manual Excel Filtering):** A T&P Coordinator filters students in Excel and uploads a clean spreadsheet containing at minimum `Roll Number` (as text) for a chosen `(Season, Drive, DriveRole)`.
- **Future (PlaceD Output):** PlaceD exports the exact same single-role workbook (with optional `_HANDOFF_META` and `PlaceD Reason Code` metadata) directly into the portal's staging preview—requiring **zero schema changes** and **no rules engine inside the portal**.

### 5.2 File & Structural Constraints `[PROPOSED]`
| Constraint | Requirement | Rejection Behavior |
|---|---|---|
| **File format** | `.xlsx` only (verified OOXML ZIP header; reject `.xls`, `.xlsm`, `.csv`, HTML-disguised files) | `422 INVALID_FILE_FORMAT` — rejected before parsing |
| **Size & row limits** | Max `5 MB`, max `10,000` data rows, single active data sheet (`ELIGIBLE_ROSTER` or first visible sheet) | `413 FILE_TOO_LARGE` / `422 ROW_LIMIT_EXCEEDED` |
| **Formula / macro safety** | Reject cells starting with `=`, `+`, `-`, `@` in identifier columns; ignore macros/external links | Row flagged `MALFORMED_IDENTIFIER` |
| **Identifier preservation** | `Roll Number` parsed strictly as **trimmed, uppercase string** (`cell.text` / raw string, never float) | Numeric scientific notation / float coercion flagged `MALFORMED_IDENTIFIER` |

### 5.3 Context Binding, Source Revision & Preparation Timestamp `[CONFIRMED / PROPOSED]`
Every import must bind unambiguously to:
1. **`season_id`** (e.g., `2026-27`)
2. **`drive_id`** (e.g., `DRV-DEMO-01`)
3. **`drive_role_id`** (single role per import, e.g., `ROLE-DEMO-SWE-01`)
4. **`source_revision`** (e.g., `AllDB-2026-10-01-Rev1` or PlaceD `policy_rev_2026_10`)
5. **`prepared_at_utc`** (exact preparation timestamp entered/confirmed in IST and stored as UTC)
6. **`producer`** (`MANUAL_EXCEL` or `PLACED`, optional in manual UI)

**How Context Is Supplied (Keeping Coordinator Workflow Simple):**
- In the portal upload modal, the coordinator is already inside a chosen `(Season, Drive, DriveRole)` workspace and supplies/confirms `source_revision` and `prepared_at` (defaulting `prepared_at` to upload time only if the workbook omits `_HANDOFF_META`, while warning if stale).
- If the workbook includes optional row columns (`Season`, `Drive ID`, `Role ID`) or an optional `_HANDOFF_META` worksheet, the server **strictly cross-checks every metadata value against the selected workspace target** (`WRONG_SEASON`, `WRONG_DRIVE`, `WRONG_ROLE`).

### 5.4 Worksheet Column Specification
**Primary Worksheet (`ELIGIBLE_ROSTER` or first visible worksheet):**

| Excel Header | Required? | Type & Validation | Purpose |
|---|---|---|---|
| `Roll Number` | **Required** | Text string only (leading zeros preserved, trimmed, uppercase) | Primary match key `(season_id, roll_number)` |
| `Full Name` | Optional *(recommended)* | Trimmed string | Cross-checked against verified registration to catch typos/swapped IDs (`AMBIGUOUS_MATCH`) |
| `Branch` | Optional | Branch code/name | Cross-checked against `programme_branch` (`AMBIGUOUS_MATCH` if mismatched) |
| `Season` | Optional | Exact `season_id` string | Cross-checked against target `season_id` (`WRONG_SEASON`) |
| `Drive ID` | Optional | Exact `drive_id` string | Cross-checked against target `drive_id` (`WRONG_DRIVE`) |
| `Role ID` | Optional | Exact `drive_role_id` string | Cross-checked against target `drive_role_id` (`WRONG_ROLE`) |
| `PlaceD Reason Code` | Optional *(PlaceD only)* | Internal audit code (e.g., `ELIGIBLE_RULE_OK`) | Stored for audit/PlaceD trace only; **never** shown to recruiters or inferred as rejection |

**Optional Metadata Worksheet (`_HANDOFF_META` — key/value table for PlaceD & structured exports):**  
`schema_version` (`1.0`), `producer` (`MANUAL_EXCEL` | `PLACED`), `season_id`, `drive_id`, `drive_role_id`, `source_revision`, `policy_revision` *(PlaceD only)*, `prepared_at_utc`, `row_count`.

---

## 6. Roll-Number Matching & Validation Outcome Matrix

Each uploaded row is matched against `SeasonRegistration` and the `Authoritative Academic Register` for the target `season_id` using `(season_id, normalize_text(roll_number))`. **Only `MATCHED_ELIGIBLE` rows enter the approved roster; every error row stays strictly outside the approved list.**

| Row / Set Condition | Outcome Code | Included in Approved List? | Coordinator Preview Message & Required Action |
|---|---|---|---|
| Matches 1 `VERIFIED_ACTIVE` registration in target `season_id` (and optional cross-check columns match) | **`MATCHED_ELIGIBLE`** | **Yes** (upon approval) | Counted as `Valid Eligible Match` (`Added` if new vs. prior revision, `Unchanged` if already approved). |
| Same normalized `roll_number` appears `> 1` time in uploaded file | **`DUPLICATE_IN_FILE`** | **No** (blocking error) | Lists duplicate row numbers; coordinator removes duplicate before approval. |
| `roll_number` not found in target `season_id` cohort or registrations | **`UNKNOWN_ROLL_NUMBER`** | **No** (blocking error) | Flags unknown ID (`S99`); coordinator corrects typo or verifies cohort preload (`Q12`). |
| Blank cell, formula prefix (`=`, `+`, `-`, `@`), invalid chars, or Excel numeric/scientific coercion (`2.31E+08`, `.0`) | **`MALFORMED_IDENTIFIER`** | **No** (blocking error) | Instructs coordinator to format `Roll Number` column as **Text** (`@`) and re-export. |
| `roll_number` exists in preloaded cohort (`COHORT_PRELOADED`), but student has **not completed verified registration** (`DRAFT` / `UNREGISTERED` / `PENDING_VERIFY`) | **`UNREGISTERED_OR_UNVERIFIED`** | **No** (excluded / error `[PROPOSED]`) | Kept outside approved invite list; surfaced cleanly so coordinator/student knows registration/verification is incomplete (`Q12`). |
| `roll_number` matches `S03`, but optional `Full Name` / `Branch` belongs to a different student, or cross-sheet `AllDB` conflict is unresolved | **`AMBIGUOUS_MATCH`** | **No** (blocking error) | Blocks approval until coordinator resolves mismatch between `Roll Number` and student details. |
| Row `Season` or `_HANDOFF_META.season_id` (or student's season) `!= target season_id` | **`WRONG_SEASON`** | **No** (blocking error) | Rejects row/file immediately with explicit expected vs. found `season_id`. |
| Row `Drive ID` / `Role ID` or `_HANDOFF_META` `!= target (drive_id, drive_role_id)` | **`WRONG_DRIVE` / `WRONG_ROLE`** | **No** (blocking error) | Prevents accidentally importing Role A's shortlist into Role B! |
| Student was `ELIGIBLE_APPROVED` in `RosterRevision v(k)` and is **omitted** from `v(k+1)` | **`OMITTED_FROM_NEW_LIST`** | **Removed from active -> `ELIGIBLE_FLAGGED_FOR_REVIEW`** | **Never infers rejection or rejection reason (`[CONFIRMED]`).** Preserves existing applications (`WORKFLOWS.md §3.3`); flags for explicit staff review (`1.3`). |
| Student is **not** in `v(k)` and **not** in uploaded file | **`NOT_ON_LIST`** | **No** | Remains `NOT_ON_LIST`; **never** marked rejected; student may submit a private appeal (`5.3`). |

---

## 7. Simple Coordinator Workflow, Versioned Approval, Stale/Duplicate Prevention & RBAC

### 7.1 Three-Step Coordinator Workflow `[CONFIRMED / PROPOSED]`
1. **Select & Upload:** Inside `Drive -> Role -> Eligibility`, coordinator uploads `.xlsx` and confirms `source_revision` and `prepared_at`. *(Import stage **never** sends emails or in-app messages.)*
2. **Review Staging Preview:** Portal displays a plain-language summary before any live change:
   - **Blocking Errors (`0` required to approve):** grouped by `DUPLICATE_IN_FILE`, `UNKNOWN_ROLL_NUMBER`, `MALFORMED_IDENTIFIER`, `AMBIGUOUS_MATCH`, `WRONG_SEASON`, `WRONG_DRIVE`/`WRONG_ROLE`, `UNREGISTERED_OR_UNVERIFIED`.
   - **Roster Diff vs. Current `RosterRevision v(k)`:**
     - `Total Valid Matches` (`N_valid`)
     - `Added (Net-New Eligible)` (`N_added`)
     - `Unchanged (Already Approved)` (`N_unchanged`)
     - `Omitted / Flagged for Review` (`N_omitted`, never marked rejected)
     - `Excluded Error Rows` (`N_errors`)
   - **Exact Recipient Forecast (Preview Only):** `Exact Net-New Invite Recipients = N_added`, `Total Approved Roster = N_valid`.
3. **Approve Roster Revision:** Coordinator clicks **Approve Roster Revision** $\rightarrow$ creates immutable `RosterRevision v(k+1)` (storing `preview_token`, `file_sha256`, `normalized_set_hash`, `source_revision`, `prepared_at_utc`, `approved_by`, `approved_at_utc`). Sending invitations remains a **separate explicit action** in Task `5.4`.

### 7.2 Stale Imports & Duplicate-Upload Prevention `[PROPOSED]`
- **Duplicate-Upload Prevention (Idempotency):**
  - If `file_sha256` matches an already-approved revision for the same `(drive_role_id)`, or `normalized_set_hash` matches the **current active `RosterRevision v(k)`** with zero changes $\rightarrow$ portal reports **`NO_CHANGES_DETECTED`** and creates **no** new revision and **zero** duplicate invitation jobs.
- **Stale Import Detection:**
  - If uploaded `prepared_at_utc` is **older than** the active `RosterRevision.prepared_at_utc` **or** older than the latest `AcademicRegister` revision timestamp $\rightarrow$ staging displays a **`STALE_SOURCE_WARNING`** (or blocks silent downgrade if an older file would overwrite newer appeal approvals like `S10`). Approving an older `prepared_at_utc` requires explicit confirmation + reason (`1.3`).
- **Concurrency Safety:** Approval verifies `expected_roster_version == k` and `preview_token` inside a database transaction (`409 STALE_PREVIEW` on concurrent edit).

### 7.3 Coordinator Permissions & Conflict-of-Interest Checks `[CONFIRMED / DEMO DEFAULT Q13]`
- **Role Scope:** Only a `T&P Coordinator` with an active `DriveAssignment` for `drive_id` (or an `Administrator`) may upload, preview, or approve eligibility for that drive's roles (`WORKFLOWS.md §2.1`).
- **Self-Action Ban `[CONFIRMED]`:** Staging computes `affected_student_ids` as the **union** of uploaded valid/modified rows **and** omitted previously-approved rows (`WORKFLOWS.md §2.4`). If `actor_user_id`'s own `student_id` is in `affected_student_ids`, approval is **blocked (`403 SELF_ACTION_FORBIDDEN`)**.
- **Drive-Participation Lock `[DEMO DEFAULT Q13]`:** If the coordinator is an eligible/applied participant in the drive, coordinator staging/approval on that drive is blocked (`403 CONFLICT_OF_INTEREST_DRIVE_LOCK`) and referred to an independent coordinator or `Administrator`.

---

## 8. Synthetic Import Examples (Successful & Failed Cases)

All examples below use **100% synthetic data** (`Season: 2026-27`, `DRV-DEMO-01: Aster Labs`, `ROLE-DEMO-SWE-01`, `DRV-DEMO-02: Beacon Systems`).

### 8.1 Example A — Failed Staging (`aster-elig-v1-bad.xlsx` on `DRV-DEMO-01 / ROLE-DEMO-SWE-01`)
- **Context Selected:** `season_id = 2026-27`, `drive_id = DRV-DEMO-01`, `drive_role_id = ROLE-DEMO-SWE-01`, `source_revision = AllDB-2026-10-01-r1`, `prepared_at = 2026-10-01 10:30 IST`. Current active roster: `NONE`.
- **Uploaded Rows (`11` rows):**

| Row # | Roll Number (Raw) | Full Name | Validation Outcome | Included in Approved List? |
|---:|---|---|---|---|
| 1–9 | `26DEMO001` .. `26DEMO009` | `S01` .. `S09` | `MATCHED_ELIGIBLE` | Staged valid (`9` rows) |
| 10 | `26DEMO002` | `S02` | **`DUPLICATE_IN_FILE`** *(duplicates Row 2)* | **No (blocking error)** |
| 11 | `26DEMO999` | `S99 Unknown` | **`UNKNOWN_ROLL_NUMBER`** | **No (blocking error)** |

- **Result:** Staging shows **`9` valid, `2` blocking errors (`DUPLICATE_IN_FILE`, `UNKNOWN_ROLL_NUMBER`)**. **Approve button disabled**; active roster remains `NONE`; **0** notifications sent.

### 8.2 Example B — Successful Initial Approval (`aster-elig-v1.xlsx` -> `RosterRevision v1`)
- **Uploaded Rows (`9` rows):** `26DEMO001` .. `26DEMO009` (`S01–S09`).
- **Preview Counts:** `Total Valid Matches = 9`, `Added = 9`, `Unchanged = 0`, `Omitted = 0`, `Errors = 0`, **`Exact Net-New Invite Recipients = 9`**, **`Total Approved Roster = 9`**.
- **Result:** `C02` clicks **Approve Roster Revision** $\rightarrow$ creates **`RosterRevision v1`** (`S01–S09 = ELIGIBLE_APPROVED`). `S10–S12` stay `NOT_ON_LIST` (**no rejection inferred**). **0** notifications sent until `C02` executes Task `5.4`.

### 8.3 Example C — Extended Validation Failure Matrix (`elig-edge-errors.xlsx` into `DRV-DEMO-02 / ROLE-BEACON-SWE`)
- **Context Selected:** `season_id = 2026-27`, `drive_id = DRV-DEMO-02`, `drive_role_id = ROLE-BEACON-SWE`.

| Row # | Roll Number | Full Name | Season | Role ID | Outcome Code | Expected Handling |
|---:|---|---|---|---|---|---|
| 1 | `2.60E+07` *(Excel float)* | `S01` | `2026-27` | `ROLE-BEACON-SWE` | **`MALFORMED_IDENTIFIER`** | Rejected; prompts text format (`@`) |
| 2 | `=26DEMO001` | `S01` | `2026-27` | `ROLE-BEACON-SWE` | **`MALFORMED_IDENTIFIER`** | Formula-prefix cell rejected |
| 3 | `26DEMO014` *(Cohort only, `DRAFT` reg)* | `S14 Unregistered` | `2026-27` | `ROLE-BEACON-SWE` | **`UNREGISTERED_OR_UNVERIFIED`** | Excluded from approved list (`0` invite) |
| 4 | `26DEMO003` | `Wrong Student Name` | `2026-27` | `ROLE-BEACON-SWE` | **`AMBIGUOUS_MATCH`** | Blocks approval (`Roll Number` vs `Full Name` mismatch) |
| 5 | `26DEMO004` | `S04` | **`2025-26`** | `ROLE-BEACON-SWE` | **`WRONG_SEASON`** | Blocks approval (`season_id` mismatch) |
| 6 | `26DEMO005` | `S05` | `2026-27` | **`ROLE-BEACON-ANALYST`** | **`WRONG_ROLE`** | Blocks approval (`drive_role_id` mismatch) |
| 7 | `26DEMO011` *(omitted when `USR-S11` uploads v2)* | `S11` | `2026-27` | `ROLE-BEACON-SWE` | **`SELF_CONFLICT_BLOCKED`** | `403 SELF_ACTION_FORBIDDEN` (`affected_student_ids` includes `USR-S11` via omission) |

### 8.4 Example D — Incremental Approval (`v2`) & Idempotent Re-Upload (`DRV-DEMO-01`)
- After `S10` (`26DEMO010`) appeal approval (`2.5` in `DEMO_CASES.md`), **`RosterRevision v2`** contains `S01–S10` (`Total Approved Roster = 10`, `Added = 1 [S10]`, `Unchanged = 9 [S01–S09]`, `Exact Net-New Invite Recipients = 1`).
- If `C02` accidentally uploads the exact same `v2` file again (`file_sha256` / `normalized_set_hash` identical): portal displays **`NO_CHANGES_DETECTED`**, creates **no `v3`**, and enqueues **0 duplicate invitations**.

---

## 9. Eligibility Corrections, Rechecks & Revalidation Across the Drive Lifecycle (Task 1.3)

### 9.1 Non-Rules-Engine Revalidation Principle `[CONFIRMED]`
- **No Hidden Rules Engine in the Portal:** When verified academics change (`AcademicRegister.rev` increments), a new `VerifiedOffer` is recorded/reconciled, PlaceD publishes an updated `policy_revision`, or a replacement roster omits an earlier approved student, **the portal never evaluates CTC multipliers, job-category caps, or CGPA rules locally**.
- **Deterministic Change & Staleness Detection:** Instead, the portal detects revision mismatches (`active_roster.register_rev < student.latest_register_rev`, new `VerifiedOffer` event after `RosterRevision.approved_at_utc`, or replacement roster omission) and transitions affected eligibility rows to **`ELIGIBLE_FLAGGED_FOR_REVIEW`** (`WORKFLOWS.md §3.3`) so authorized staff and/or PlaceD can supply an explicit, audited decision.
- **Zero Silent Rejections or Deletions `[CONFIRMED]`:** Existing submitted applications, round outcomes, and prior roster decisions are **always preserved intact**.

### 9.2 Lifecycle Phase Matrix (Academic, Offer, Policy & Roster Changes)

| Lifecycle Phase | Trigger Event | Immediate Eligibility State | Impact on Existing Data & User Actions | Required Review & Resolution Path |
|---|---|---|---|---|
| **1. Before Application** (`ELIGIBLE_APPROVED`, `Application: NOT_STARTED` or `DRAFT`) | New `VerifiedOffer`, academic drop, policy change, or omission in replacement roster | `ELIGIBLE_FLAGGED_FOR_REVIEW` | Submission is **paused** (`409 ELIGIBILITY_REVIEW_PENDING`); `DRAFT` answers are preserved privately (`[PROPOSED]`). | Authorized staff (`actor != self`) reviews against PlaceD/T&P policy (`Q04`, `Q08`, `Q15`): either **Reinstate** (`ELIGIBLE_APPROVED` -> student can submit `< cutoff`) or **Confirm Removal** (`ELIGIBLE_REMOVED_WITH_REASON`). |
| **2. After Application, Before Close** (`SUBMITTED_vN` / `AMENDED_vN`, `DriveRole: PUBLISHED_OPEN`) | Academic sync, new offer, policy update, or roster omission | `ELIGIBLE_FLAGGED_FOR_REVIEW` | **Existing submitted `ApplicationSnapshot` (`v1..vN`) is preserved intact** (never deleted or auto-rejected). Further pre-cutoff amendments are paused pending review (`WORKFLOWS.md §3.4`). | Coordinator dashboard highlights review warning. Staff either **Reinstates** (clears warning, unblocks `< cutoff` amend) or **Confirms Removal** (marks historical snapshot `POST_APPLY_ELIGIBILITY_REMOVED`; final policy disposition `[PENDING Q04, Q15]`). |
| **3. After Close, Before Export** (`Application: LOCKED_CLOSED`, `DriveRole: CLOSED`) | Late academic/offer sync or PlaceD recheck before `.xlsx` download | `ELIGIBLE_FLAGGED_FOR_REVIEW` | **All `LOCKED_CLOSED` applications remain intact.** Export preview prominently surfaces an unresolved-flag warning (`6.4` acceptance check) identifying affected roll numbers. | Authorized staff resolves flagged rows before export (`ELIGIBILITY_REINSTATED` clears warning; `ELIGIBILITY_REMOVED_AFTER_REVIEW` records audited disposition per `[PENDING Q04, Q15]`). |
| **4. During Recruitment Rounds** (`R1..R3` `STAGED` / `PUBLISHED`, `CONFIRMED` / `AWAITING_REPLY`) | New `VerifiedOffer` in another drive, academic change, or PlaceD policy update | `ELIGIBLE_FLAGGED_FOR_REVIEW` | **All previously published `CompletedRoundResult` and `NextRoundParticipation` records remain preserved intact.** Round staging / publication preview displays a conflict warning for the flagged participant. | T&P staff/Officer reviews impact under `[PENDING Q04, Q08, Q15]`: either **Reinstate** to continue rounds, or **Confirm Removal** (preserving historical round outcomes; recording audited administrative round withdrawal/hold if policy requires). |

---

## 10. Stale Eligibility Lists, Pending Register Updates & Post-Deadline Requests

### 10.1 Stale Lists & Pending Register Synchronization `[CONFIRMED / PROPOSED]`
- **Stale Roster Detection:** Every `RosterRevision` stores `{ source_revision, source_prepared_at_utc, academic_register_rev_at_approval }`. Whenever a student's `AcademicRegister` advances, a `VerifiedOffer` is verified (`VERIFIED_PENDING_WRITEBACK` or `RECONCILED_ACKNOWLEDGED`), or an `AcademicCorrection` sits in `APPROVED_PENDING_REGISTER_SYNC`, the portal marks the active roster row **`STALE_SYNC_OR_REVIEW_PENDING`** on coordinator & export views.
- **Blocking Stale Downgrades:** Uploading a replacement eligibility `.xlsx` whose `prepared_at_utc` is older than the active `RosterRevision` (e.g., an old file missing an already-approved appeal `S10`) triggers **`STALE_SOURCE_WARNING`**, blocks silent removal, and prevents older PlaceD/Excel runs from overwriting newer verified decisions.
- **Pending Register Writebacks:** Unacknowledged `APPROVED_PENDING_REGISTER_SYNC` or `VERIFIED_PENDING_WRITEBACK` records remain visibly badged until the authoritative register acknowledges (`WORKFLOWS.md §3.1, §3.7`).

### 10.2 Post-Deadline Eligibility Requests & Deadline Changes `[CONFIRMED / PENDING Q04, Q06]`
- **Post-Cutoff Appeals & Late Academic Approvals:**
  - Appeals submitted at `server_time >= cutoff_utc` enter `EligibilityAppeal: LATE_PENDING_POLICY`.
  - If an academic correction or eligibility appeal is approved *after* `DriveRole` transitioned to `CLOSED`, the authoritative academic record and audit history update cleanly, **but the closed role is NEVER silently reopened** (`APPROVED_POST_CLOSE_NO_REOPEN`, `[CONFIRMED]`).
  - Reopening or extending a closed drive/role requires an explicit, separate authorized deadline decision (`DRIVE_ROLE_DEADLINE_CHANGED`, `[PENDING Q04, Q06]`).
- **Authorized Deadline Extension (Pre-Close):**
  - Extending `cutoff_utc` preserves the prior deadline in audit history, cancels obsolete unsent deadline reminders (`CANCELLED_OBSOLETE`), keeps already-submitted applications valid, and leaves `ELIGIBLE_FLAGGED_FOR_REVIEW` rows paused until staff resolution.

---

## 11. Appeals, Reinstatement, Removal, Private Notifications, Concurrency & COI

1. **Private Delta Notifications (`WORKFLOWS.md §3.8`):**
   - Reinstatement (`ELIGIBILITY_REINSTATED`), post-review removal (`ELIGIBILITY_REMOVED_AFTER_REVIEW`), and appeal verdicts notify **only the affected student** (`1` recipient $\rightarrow$ `1 IN_APP_PUBLISHED` + `1 EMAIL` = `2` channel-specific `LogicalNotification` records, keyed by `(business_event_id, event_type, event_revision, recipient_user_id, channel)`).
   - Uninvolved students and general batch announcements never disclose individual flags, removals, or offer reasons.
2. **Audit & History Preservation:**
   - Superseding a `RosterRevision` (`v(k) -> v(k+1)`) or resolving a flag **never overwrites prior revisions**. Every review stores `{ reviewer_user_id, acting_role_context, decision, reason, source_revision, decided_at_utc }`.
3. **Concurrent Updates & Optimistic Locking:**
   - Roster approvals, flag resolutions, and export confirmations require matching `expected_roster_version` and `preview_token`. If a concurrent academic sync, new offer, or coordinator edit changes eligibility mid-preview, confirmation fails with **`409 STALE_PREVIEW`** and forces a fresh count/warning preview.
4. **Coordinator Conflict-of-Interest (COI) Enforcement `[CONFIRMED / DEMO DEFAULT Q13]`:**
   - Every recheck, reinstatement, removal, or supersession checks `actor_user_id != target_student.user_id` (`403 SELF_ACTION_FORBIDDEN`) across the full `affected_student_ids` union (including omitted students).
   - Under `[DEMO DEFAULT Q13]`, any coordinator participating in the drive is blocked (`403 CONFLICT_OF_INTEREST_DRIVE_LOCK`) and resolution routes to an independent coordinator or `Administrator`.

---

## 12. Concrete Synthetic Revalidation Scenarios (`R01–R07`)

> **100% synthetic scenarios** verifying Task `1.3` invariants without inventing unresolved institutional policies (`Q04`, `Q06`, `Q08`, `Q11`, `Q15`).

| ID | Scenario | Initial Synthetic State | Trigger & Actions | Expected Outcomes & Preserved Records |
|---|---|---|---|---|
| **R01** | **New Verified Offer Between Invitation & Apply (`1.3` Acceptance Check)** | `DRV-DEMO-02` (`ROLE-BEACON-SWE` `PUBLISHED_OPEN`, `< cutoff`); `S09` is `ELIGIBLE_APPROVED` (`v1`, `NOT_STARTED`). | `ADM01` verifies a new `FTE` offer for `S09` in another drive (`OFR-EXT-S09`, `VERIFIED_PENDING_WRITEBACK`) before `S09` clicks Apply. `S09` tries Apply -> `ADM01` reviews PlaceD/T&P guidance and confirms removal (`reason="Offer verified in prior drive"`). | - `S09` moves `ELIGIBLE_APPROVED` -> **`ELIGIBLE_FLAGGED_FOR_REVIEW`** (no portal rules engine inferred).<br>- `S09` Apply fails (`409 ELIGIBILITY_REVIEW_PENDING`).<br>- On `ADM01` removal: `S09` -> `ELIGIBLE_REMOVED_WITH_REASON`; **1** private notice sent to `S09` (`1` `IN_APP` + `1` `EMAIL` = `2` channel rows); `S01–S08` untouched. |
| **R02** | **Academic Drop After Application & Before Export** | `FIX-R02` (`PUBLISHED_OPEN` -> `CLOSED`); `S04` has `SUBMITTED_v1` (`APP-S04`, then `LOCKED_CLOSED`). | Bulk register sync updates `S04` `has_active_backlog = true`. `C02` opens export preview -> `ADM01` reviews (`Case A: Reinstate`, `Case B: Confirm Removal`). | - **`APP-S04` is preserved intact** (no silent rejection!).<br>- Export preview displays `S04` warning.<br>- `Case A`: `ELIGIBILITY_REINSTATED` clears warning (`S04` gets `1` private notice = `2` channel rows).<br>- `Case B`: `ELIGIBLE_REMOVED_WITH_REASON`, `APP-S04` snapshot preserved with marker `POST_APPLY_ELIGIBILITY_REMOVED` (`[PENDING Q04, Q15]`). |
| **R03** | **New Offer During Recruitment Rounds (`R1 -> R2`)** | `FIX-R03`; `S02` qualified in `R1` (`PUBLISHED`) and `R2` `CONFIRMED`. | `ADM01` reconciles a new `VerifiedOffer` for `S02` in another drive before `R2` outcomes stage. | - `S02` flagged `ELIGIBLE_FLAGGED_FOR_REVIEW` on `FIX-R03`.<br>- **`R1` published `QUALIFIED_FOR_NEXT` & `R2` `CONFIRMED` records preserved intact.**<br>- `R2` staging warns `C02` until T&P Officer/`ADM01` records explicit disposition (`[PENDING Q04, Q08, Q15]`). |
| **R04** | **Stale Roster Omitting Appeal-Approved `S10` + Pending Register Sync** | `DRV-DEMO-01`: `RosterRevision v2` (`S01–S10`, `prepared_at = 2026-10-02 14:00 IST`). `S05` also has `APPROVED_PENDING_REGISTER_SYNC`. | `C02` accidentally uploads older `.xlsx` (`prepared_at = 2026-10-01 10:30 IST`, `S01–S09` only). | - Staging triggers **`STALE_SOURCE_WARNING`** and **`OMITTED_FROM_NEW_LIST`** for `S10` (never silently deleted) plus `STALE_SYNC_OR_REVIEW_PENDING` for `S05`.<br>- `C02` aborts upload; `RosterRevision v2` (`S01–S10`) remains intact with **0** notifications sent. |
| **R05** | **Post-Deadline Appeal & Register Fix (`LATE_PENDING_POLICY`)** | `DRV-DEMO-01` `CLOSED` at `2026-10-10 18:00 IST`; `S12` is `NOT_ON_LIST`. | `S12` submits appeal at `18:30 IST` (`LATE_PENDING_POLICY`); `ADM01` later updates `S12` CGPA in register. | Academic register updates & reconciles cleanly, appeal resolves **`APPROVED_POST_CLOSE_NO_REOPEN`**, and **`DRV-DEMO-01` stays `CLOSED`** (`0` silent reopen; `[PENDING Q04, Q06]`). |
| **R06** | **Concurrent Revalidation vs. Export Preview** | `C02` opens export preview for `FIX-R06` (`expected_roster_version = 2`). | Before `C02` downloads, `ADM01` flags `S05` via register sync (`roster_version -> 3`). `C02` clicks Confirm Export with `version = 2`. | Export fails with **`409 STALE_PREVIEW`**, forcing `C02` to refresh preview and inspect the `S05` review warning. |
| **R07** | **Dual-Role Coordinator Self-Resolution Attempt** | Canonical `USR-S11` (`S11`/`C01`) is flagged `ELIGIBLE_FLAGGED_FOR_REVIEW` on `FIX-R07`. | Acting in `Coordinator Context`, `USR-S11` tries to call `Reinstate` on `S11` or approve a superseding roster affecting `S11`. | Blocked (`403 SELF_ACTION_FORBIDDEN` + `403 CONFLICT_OF_INTEREST_DRIVE_LOCK` under `[DEMO DEFAULT Q13]`); routed to `USR-ADM01`. |

---

## 13. Pending Decisions Preserved Open (`Task 1.3`)

Tasks `1.1–1.3` leave all unresolved institutional policies explicitly **`[PENDING CONFIRMATION]`**:
- **`Q04` & `Q15`:** Whether a new verified offer or academic drop after application/round qualification disqualifies an already-submitted applicant or permits continuing already-started drives.
- **`Q06`:** Conditions under which an Administrator/T&P Officer may explicitly reopen or extend a closed drive for late approved appeals.
- **`Q08` & `Q11`:** Exact offer-counting trigger (`VerifiedOffer` vs. acceptance) and policy rules (`Blocking`, `Non Blocking`, `Min Elligible CTC`, pre-final PPO, offer limits).

---

## 14. Common Versioned Eligibility Result Format (v1 Manual Excel & Future PlaceD Output — Task 1.4)

### 14.1 Transport-Neutral Eligibility Handoff Contract `[CONFIRMED / PROPOSED]`
To ensure a **manual Excel file today** and an **automated PlaceD output tomorrow** behave identically inside the portal without duplicating PlaceD's rules engine, both producers emit the same logical **`EligibilityHandoffRun`** contract:

| Field | Required? | Type & Semantics | Notes |
|---|---|---|---|
| `schema_version` | Yes | String (`"1.0"`) | Enables safe future contract evolution |
| `producer` | Yes | Enum: `MANUAL_EXCEL` \| `PLACED` | Distinguishes manual T&P sheet from PlaceD run |
| `handoff_run_id` | Yes | Unique run ID (UUID / deterministic hash) | Idempotency anchor for import replay |
| `season_id` | Yes | String (e.g., `2026-27`) | Must match target season (`WRONG_SEASON` otherwise) |
| `drive_id` | Yes | String (e.g., `DRV-DEMO-01`) | Must match target drive |
| `drive_role_id` | Yes | String (single role, e.g., `ROLE-DEMO-SWE-01`) | Single-role isolation per handoff |
| `source_revision` | Yes | String (e.g., `AllDB-2026-10-01-r1`) | Identifies underlying cohort/register snapshot |
| `academic_register_rev` | Recommended | Monotonic integer / revision tag | Used for stale-data detection (`§17.1`) |
| `policy_revision` | PlaceD only | String (e.g., `PLACED-POL-2026.1`) | Null for manual Excel; required for PlaceD |
| `as_of_utc` | Yes | ISO-8601 UTC timestamp | Reference evaluation timestamp (`prepared_at_utc`) |
| `payload_sha256` | Yes | SHA-256 of canonical sorted `(roll_number, verdict)` set | Prevents duplicate processing & detects drift |
| `entries[]` | Yes | Array of `{ roll_number (text), verdict, reason_codes[] }` | `verdict` $\in$ `{ ELIGIBLE, NEEDS_REVIEW, INELIGIBLE }` |

### 14.2 Verdict Intake Rules (No Hidden Rules Engine) `[CONFIRMED]`
- **`ELIGIBLE`:** Only `ELIGIBLE` rows matched to `VERIFIED_ACTIVE` season registrations enter the staged roster preview (`RosterRevision` approval still requires a **human coordinator preview/confirm step**, in both v1 and v2).
- **`NEEDS_REVIEW` (PlaceD):** Never invited automatically (`D.3` alignment). Surfaced in the coordinator/T&P review queue with `reason_codes` (e.g., `MISSING_BACKLOG_EVIDENCE`) until resolved externally or via authorized appeal.
- **`INELIGIBLE` (PlaceD optional explicit verdict) vs. Omitted (Manual Excel):** In v1 manual Excel, omitted students remain `NOT_ON_LIST` (no rejection inferred). In v2 PlaceD outputs, `INELIGIBLE` is stored strictly for internal PlaceD audit/appeal context—**never** exported to recruiters and **never** sent as an automatic rejection email.

---

## 15. Ownership, Data Minimization & Privacy Boundaries

| Domain Artifact | Authoritative Owner | Portal Role | PlaceD Role | Privacy / Minimization Rule |
|---|---|---|---|---|
| Verified student academics & Bonafide status | **Authoritative Academic Register** | Read-only display; routes student corrections back with proof | Consumes verified snapshot to evaluate eligibility | Portal never forks shadow grades (`§3.1` of `WORKFLOWS.md`). |
| Verified offers (`job_type`, `is_prefinal_ppo`, `annual_ctc_inr`, `monthly_stipend_inr`) | **Authoritative Offer Register** | Captures intake + evidence; writes back with ack | Consumes verified offer facts for policy evaluation | Unrelated offers never leak into other drives' recruiter exports. |
| Policy thresholds, multipliers & eligibility verdicts | **PlaceD** | **Zero rules logic**; enforces approved `RosterRevision` | Exclusively computes and versions policy verdicts | Internal policy fields (`Blocking`, `Non Blocking`, `Min Elligible CTC`) never exported to recruiters. |
| Registration state, `current_resume_url`, applications, snapshots, rounds | **Placement Portal** | Sole owner; freezes snapshots on submit/amend | **Never receives** app drafts, answers, resume URLs, or SSO tokens | Strict data minimization: PlaceD receives only policy-relevant identifiers/academic/offer fields. |

---

## 16. Writeback Synchronization, Acknowledgements, Retries & Reconciliation

Both **approved academic corrections (`APPROVED_PENDING_REGISTER_SYNC`)** and **verified offer updates (`VERIFIED_PENDING_WRITEBACK`)** flow from the Portal back to the Authoritative Register / PlaceD using one shared reliable writeback pattern:

### 16.1 Writeback Envelope & Lifecycle `[CONFIRMED / PROPOSED]`
Every outbound writeback record carries:
- `writeback_idempotency_key` (immutable per logical correction/offer event, e.g., `WB-AST-S01`)
- `entity_type` (`ACADEMIC_CORRECTION` | `VERIFIED_OFFER` | `OFFER_REVOCATION`)
- `season_id`, `roll_number` (text), `payload_delta`, `evidence_ref`, `verified_by_user_id`, `verified_at_utc`, `expected_register_rev`

**States:** `PENDING_WRITEBACK` $\rightarrow$ `DISPATCHED_UNACKNOWLEDGED` $\rightarrow$ `RECONCILED_ACKNOWLEDGED` (recording `ack_id`, `register_revision`, `acknowledged_at_utc`) or `CONFLICT_REJECTED` (if register rejects due to stale `expected_register_rev`).

### 16.2 Duplicate Prevention, Bounded Retries & Finding Missing Acknowledgements (`1.4` Acceptance Check)
1. **Idempotent Replay:** Re-exporting a v1 manual writeback file or retrying a v2 API POST reuses the exact `writeback_idempotency_key`. The Authoritative Register checks `writeback_idempotency_key` uniqueness and returns the original `ack_id` + `register_revision` (**zero duplicate offers or duplicate academic edits**).
2. **Bounded Retries (v2 API):** Transient failures schedule exponential-backoff retries up to `max_attempts`; exhausted or uncertain timeouts enter `RECONCILE_REQUIRED` rather than silently succeeding.
3. **Finding Missing Acknowledgements:** The Portal Administrator dashboard exposes an **Unacknowledged Writebacks & Reconciliation Queue** filtering every record in `PENDING_WRITEBACK`, `DISPATCHED_UNACKNOWLEDGED` (older than SLA, e.g., 15 minutes in API mode or 24 hours in manual mode), or `CONFLICT_REJECTED`. Staff can immediately inspect missing acknowledgements, view the exact `writeback_idempotency_key`, re-export/replay safely, or record a verified manual acknowledgement receipt.

---

## 17. Stale Data, Conflicts & Manual (v1) vs. Automated API (v2) Handoff

### 17.1 Stale Data & Conflicting Record Controls `[CONFIRMED / PROPOSED]`
- **Stale Eligibility Run:** If `EligibilityHandoffRun.academic_register_rev < current_register_rev` or `as_of_utc` precedes an active `VerifiedOffer` / appeal `RosterRevision`, the portal marks the import **`STALE_SOURCE_WARNING`**, flags affected students (`ELIGIBLE_FLAGGED_FOR_REVIEW`), and blocks silent overwrite of newer appeal approvals.
- **Conflicting Academic Writeback:** A bulk register sync from PlaceD/ERP cannot silently overwrite a record with an open `APPROVED_PENDING_REGISTER_SYNC` (`§3.1` of `WORKFLOWS.md`); staging blocks and requires explicit reconciliation.
- **Shadow-Comparison Gate (`D.4` / `9.3`):** Before switching any drive from manual Excel to PlaceD output, staff run a **set-exact comparison** (`Manual_Roll_Set == PlaceD_ELIGIBLE_Roll_Set`). Equal counts with swapped roll numbers (e.g., `9 == 9` but `-S09 / +S10`) **must fail comparison**.

### 17.2 Manual Handoff (v1) vs. Later Automated API (v2) `[CONFIRMED]`
**The first version (Officer Demo & initial Pilot) stays strictly manual.**

| Dimension | v1: Manual Reviewed Handoff (Initial) | v2: Automated API Handoff (Future, Post-`D.4`) |
|---|---|---|
| **Eligibility Input** | Coordinator uploads reviewed single-role `.xlsx` (`§5`) | Portal pulls or receives signed `EligibilityHandoffRun` JSON over mutual-TLS / service token |
| **Human Approval Gate** | Mandatory preview & **Approve Roster Revision** click | **Still mandatory:** PlaceD stages run; human coordinator previews counts & `NEEDS_REVIEW` before inviting |
| **Register Writebacks** | Admin downloads pending writeback batch (`.xlsx`/`.json`), updates Register/PlaceD, uploads/records ack receipt (`ack_id`, `register_rev`) | Idempotent API `POST /writebacks` with `writeback_idempotency_key`, bounded retries & automated ack persistence |
| **Failure Recovery** | Re-upload corrected file; Unacknowledged Writeback Queue tracks missing manual acks | Idempotent replay + `RECONCILE_REQUIRED` queue + manual `.xlsx` fallback runbook (`9.1`) |
| **Prerequisite to Enable** | Approved for Stage `5–9` Demo & Pilot | Requires Stage `1.4`, `D.1–D.4` shadow comparison passing with `0` unexplained set drift, and `Q09` IT approval |

---

## 18. End-to-End Synthetic Handoff Examples (`H01–H05`)

> **100% synthetic scenarios** verifying idempotency, missing-acknowledgement visibility, privacy boundaries, and drift detection.

| ID | Scenario | Initial Synthetic State | Actions | Expected Outcomes |
|---|---|---|---|---|
| **H01** | **v1 Manual Excel Import & Idempotent Replay** | `DRV-DEMO-01 / ROLE-DEMO-SWE-01`; `RosterRevision: NONE`; manual `.xlsx` (`S01–S09`, `source_revision=AllDB-r1`) | `C02` stages & approves `v1` (`payload_sha256 = H_V1`). Later, `C02` accidentally uploads & submits the same `.xlsx` (`H_V1`) again. | First run creates `RosterRevision v1` (`9` `ELIGIBLE_APPROVED`, `0` auto-invites). Replay detects identical `payload_sha256` / `normalized_set_hash` -> **`NO_CHANGES_DETECTED`**, **0** duplicate revisions, **0** duplicate invites. |
| **H02** | **v2 PlaceD Handoff with `NEEDS_REVIEW` & Privacy Isolation** | `DRV-DEMO-02 / ROLE-BEACON-SWE`; PlaceD emits `EligibilityHandoffRun` (`policy_rev=PLACED-2026.1`): `S01–S08 = ELIGIBLE`, `S09 = NEEDS_REVIEW [CGPA_PENDING]`, `S12 = INELIGIBLE [BACKLOG]`. | `C02` opens staged handoff in Portal. | - Portal stages `8` `ELIGIBLE` (`S01–S08`) for preview, quarantines `S09` in T&P Review Queue, and keeps `S12` internal only (**never exported to recruiters**; **0** auto-rejections sent).<br>- Portal evaluates **0** policy rules locally. |
| **H03** | **Verified Offer Writeback, Missing Ack Detection & Safe Replay** | `S01` receives `VerifiedOffer` `OFR-AST-01` (`FTE`, `annual_ctc_inr=1800000`, `is_prefinal_ppo=false`, `WB-AST-S01`). | Writeback enters `DISPATCHED_UNACKNOWLEDGED` and ack is lost (register never confirms). `ADM01` inspects Reconciliation Queue -> replays `WB-AST-S01` -> Register returns `ack_id=ACK-901`, `register_rev=4`. | - Unacknowledged Queue highlights `WB-AST-S01` as missing acknowledgement.<br>- Replay with `WB-AST-S01` creates **0 duplicate offers** on Register and transitions Portal to `RECONCILED_ACKNOWLEDGED` (`ACK-901`, `rev=4`). Replaying a second time is a harmless no-op. |
| **H04** | **Stale Register Sync Conflicting with Pending Portal Correction** | `S10` has `APPROVED_PENDING_REGISTER_SYNC` (`CGPA 7.60`, `WB-REG-S10`). | PlaceD/Register pushes an older `academic_register_rev` snapshot still carrying `S10 = 7.48` alongside a stale `EligibilityHandoffRun`. | Portal triggers `STALE_SOURCE_WARNING` and **blocks silent overwrite** of `S10`'s pending `7.60` correction until `WB-REG-S10` is acknowledged and PlaceD re-evaluates on the updated `register_rev`. |
| **H05** | **Shadow-Comparison Swapped-ID Drift Detection (`D.4`)** | Manual Excel shortlist has `9` IDs: `[S01..S09]`. Experimental PlaceD output also has `9` IDs: `[S01..S08, S10]`. | Staff run pre-cutover set comparison (`Manual_Roll_Set` vs `PlaceD_Roll_Set`). | Despite identical counts (`9 == 9`), exact set diff flags **2 discrepancies (`-S09`, `+S10`)** and blocks API cutover until PlaceD/T&P resolves why `S09` and `S10` differ. |

---

## 19. Pending Decisions Preserved Open (`Task 1.4`)

No unresolved policy or infrastructure choice is finalized here:
- **`Q03`, `Q08`, `Q11`:** Authoritative register protocol details, offer-counting trigger, and PlaceD policy rules.
- **`Q09`:** Institutional IT hosting, service-to-service authentication, and network transport required before enabling v2 automated API integration.
- **`Q04`, `Q06`, `Q15`:** Post-offer/post-deadline interaction rules.
