# NIT Delhi placement portal — Master development plan

> **Project status** · Stage 5 in progress · Task `5.2a` `COMPLETED` (`v0.5.2a-eligibility-import-complete`) · Task `5.2b` `READY FOR REVIEW` (`v0.5.2-remediation-candidate`, audit remediation candidate — pending independent retest; NOT final `5.2` acceptance) · **`21/40`, 52.5% accepted** · 22 December 2026
>
> **Current stage** · Stage 5 — Drive setup and invitations (IN PROGRESS — 1/4 accepted; `5.2a` complete, `5.2b` remediated `A01–A18` awaiting independent retest & owner acceptance)
>
> **Active task** · **`5.2b` — Bulk Verified Academic Register Sync (`PM-14`)** (`READY FOR REVIEW`, remediation-candidate checkpoint `v0.5.2-remediation-candidate`; `5.2a` accepted 22 Dec 2026; original audited tag `v0.5.2-audit-candidate` preserved)
>
> **Next task** · Independent retest of Task `5.2` audit remediation ([TASK_5_2_AUDIT_REMEDIATION_REPORT.md](TASK_5_2_AUDIT_REMEDIATION_REPORT.md), `v0.5.2-remediation-candidate`) & owner review/acceptance to close **`5.2`** at `22/40` (`55.0%`) (do **not** mark `5.2` complete or begin `5.3` until accepted)
>
> **Last accepted task** · `5.2a` — Eligibility Roster Import & PlaceD Handoff (22 Dec 2026; internal milestone, `21/40` preserved pending `5.2b`) · `5.1` — Prepare a drive (22 Dec 2026)
>
> **Portal progress** · 21 of 40 completed (52.5%) · 5 of 10 stages completed (Stages 0–4)
>
> **PlaceD progress** · Tracked independently in the PlaceD workspace (dependency milestones referenced in Section 14)
>
> **Readiness & open items** · **Local synthetic Stage 5:** ready (unstarted; PlaceD strictly separate). **Production:** **NOT READY**. Outstanding tracked items: deferred **`RA-06`** (logout audit durability across post-commit crashes under Tasks `8.3`/`9.2`), real human participant usability sessions (`docs/USER_REVIEW.md` §5, `U-01`–`U-04`), formal keyboard/contrast/assistive-technology accessibility verification (`3.4`, `8.2` — no WCAG compliance claimed), dev-only `GHSA-67mh-4wv8-2f99`, and institutional decisions (`Q01–Q19`, notably `Q09`/`Q14`) in Section 13.
>
> **Milestone** · Demonstrate one complete drive to the T&P Officer, then run a small supervised pilot.

This is a working plan for an independent project. The name is provisional. No institutional endorsement, live deployment or authorization to process student records is implied. PlaceM is paused. Its tasks, paths, approvals and code history belong to a separate project.

**How to use this file in Antigravity.** Keep this file at the root of the new portal repository. It carries project context across sessions. Read Sections 14 and 15 before starting work. The current user request determines which task may be performed. A roadmap entry alone does not authorize implementation or publication.

[Project scope](#1-project-overview) · [Roadmap](#7-development-roadmap) · [Working agreement](#8-working-agreement) · [Open decisions](#13-open-decisions) · [Progress tracker](#14-master-progress-tracker) · [Next task](#15-immediate-next-step)

## 1. Project overview

Build a portal where a final-year student registers once per season, sees relevant opportunities, applies with the intended resume and follows each hiring decision. Give coordinators a quick way to verify recipients, export applications, publish results and recover from errors.

| Classification | How to interpret it |
|---|---|
| **CONFIRMED** | The project owner has specified this behavior. Institutional approval is a separate matter. |
| **PROPOSED** | A design, engineering or operating choice to evaluate. |
| **PENDING CONFIRMATION** | A decision for the owner, T&P team or institute. Record the answer and date before relying on it. |

### Confirmed product requirements

- Register once per placement season. Students can view their own academic and placement records. Authorized staff handle individual and bulk verified record updates with preview, validation, audit history and affected-drive identification. Students may change their resume link at any time.
- Keep a single authoritative record for verified academics and offers across the portal and PlaceD. Preserve which resume link a student submitted for each application version.
- Maintain a clear separation between a recruitment `Drive` and its individual job roles (`DriveRole`), even when a demonstration contains only one role. Allow coordinators to record company details, job roles, locations, compensation, eligibility criteria, deadlines and instructions, and support drive or role cancellation workflows. Keep recruiter communication by phone or email workable throughout.
- Use eligible roll numbers for targeted opportunities. Support institutional email and in-app messages with reliable delivery tracking (stable logical notification identity, separate per-attempt records, duplicate prevention, bounded retries and uncertain-delivery reconciliation). Keep the optional general batch email separate so students can see criteria and request private review.
- Let students apply in one action when their details are complete and no role questions are required. Collect company-specific questions inside the portal. Accept applications strictly before the server deadline (closed at the exact cutoff). Export applications to Excel after closure using safe, identifier-preserving formatting.
- Inform both successful and unsuccessful participants at each round, keeping unreported outcomes explicitly pending. Collect participation decisions and retain a round-by-round history. Allow earlier withdrawal and prevent student withdrawal from the final round.
- Give authorized coordinators and administrators control over messages and audiences. Prevent coordinators from independently approving or modifying their own eligibility, academic records, recruitment outcomes or offer records. Record sensitive edits, eligibility changes, published results and offer updates.
- Choose technologies for reliability, usability, security, maintainability and institutional fit. Existing skills and learning time carry zero weight.

### Release boundaries

| Milestone | Included | Kept outside this milestone |
|---|---|---|
| Officer demo | One fictional drive, reviewed Excel list, private application journey, round decisions, export and local email preview | Real student records, live mail, production login and assumed institutional approvals |
| Small pilot | One approved company, role and cohort, verified identities, monitored delivery and a manual fallback | Campus-wide rollout and unattended policy decisions |
| PlaceD integration | Verified eligibility output replaces the manually prepared list after comparison | A second implementation of the same placement rules inside the portal |

Browser push, recruiter accounts, a native mobile app and broad analytics remain optional ideas. Revisit them only when actual use justifies the added work.

## 2. Current process and target workflow

| Current source of effort | Proposed portal experience | Evidence of success |
|---|---|---|
| Repeated Google Forms | Reuse verified information and ask only role-specific questions | Students can submit without retyping their profile. |
| Manual comparison with a changing master sheet | Review the exact eligible roster before publication | Differences are visible by roll number and role. |
| Uncertainty after announcements | Separate general criteria from private decisions | A student can report a missing invitation without viewing other records. |
| Scattered round updates | Publish reviewed outcomes and collect responses | The coordinator can distinguish waiting, confirmed and withdrawn participants. |
| Repeated spreadsheet preparation | Export only approved applicant columns | The workbook matches the intended students and submitted links. |

### One drive from registration to offer

1. An Administrator opens a season and preloads the verified graduating cohort (provisional demo default, `Q12`). A student verifies identity via institutional SSO, registers once for the season and reviews the submitted details.
2. Authorized staff verify records and process individual corrections or bulk academic updates against the designated source, previewing diffs and identifying affected drives.
3. A coordinator speaks to the recruiter and drafts a `Drive` along with one or more `DriveRole` entries, including role requirements, compensation units, questions and exact IST deadlines.
4. Staff prepare the eligible list using the current Excel process. Later, PlaceD will produce the same handoff.
5. A coordinator previews the staged Excel import (with malformed-file, type, duplicate and text-identifier checks), resolves errors and confirms the roster revision for the selected season, drive and role.
6. Eligible students receive private invitations backed by a logical notification record and tracked delivery attempts. A separate general announcement can communicate general criteria and a private review route.
7. Authorized staff consider requests for correction, document the reason and notify the affected student. Coordinators cannot self-approve any personal record or eligibility change.
8. An eligible student checks the role, deadline, resume choice and role-specific questions, submits strictly before the deadline (`server_time < cutoff`), and receives a receipt. Under the provisional demo default (`Q16`), pre-deadline amendments preserve prior versions.
9. Applications close at the exact server cutoff time. An authorized coordinator checks the columns and exports the approved applicants with formula-safe text formatting.
10. Staff stage the recruiter's results, resolve mismatches and preview distinct audiences before publication.
11. Students see their own status and next action across rounds (including intermediate rounds). A missing result stays pending. A missing participation response stays unanswered.
12. Staff repeat the process through the final round. The system enforces the agreed withdrawal restriction (provisional demo default `Q01`: lock upon qualifying for the final round).
13. The coordinator records selection separately from the verified offer. Staff reconcile the offer with the master register and review any effect on active drives. Any drive or role cancellation freezes actions, cancels pending reminders and preserves history.

## 3. User roles and access control

The following matrix is **PROPOSED**. Confirm scope and exceptional powers in Task 0.3. The T&P Officer is the intended reviewer for the demo. A separate officer account has not been decided.

| Action | Student | T&P coordinator | Administrator |
|---|---|---|---|
| View profile and offer data | Own records | Minimum fields for assigned work | Authorized records only |
| Edit verified academics | Request correction | Review evidence if assigned | Correct with reason if authorized |
| Submit resume and application | Own account | No impersonation | No routine impersonation |
| Create drive, stage import and preview | No | Assigned drives | Within granted scope |
| Approve an eligibility exception | Request review | Recommend or decide if delegated | Authorized decision with reason |
| Export applications and publish results | No | Assigned drives with permission | Authorized scope |
| Confirm participation or withdraw | Own application, subject to policy | View responses | Exceptional correction only if authorized |
| Grant access and inspect audits | No | Own operational history as permitted | Restricted to authorized administrators |

**CONFIRMED restriction:** If a coordinator is also a student, keep the two contexts separate in UI and audit trails, and strictly block coordinators from independently approving or modifying their own eligibility, academic records, recruitment outcomes or offer records. **PROPOSED demo default (`Q13`, PENDING CONFIRMATION):** Prevent coordinators from managing drives they personally apply to. Enforce access on the server for each request, including downloads and forwarded links.

## 4. Technology selection

**PROPOSED until Task 3.1.** No technology stack is finalized. During Task 3.1, independently evaluate appropriate alternatives without prematurely eliminating any option or giving weight to existing skills or learning curve, including:

- Backend & ORM/Query layer: NestJS or Fastify with PostgreSQL (evaluating Prisma, Drizzle or Kysely where appropriate), compared against Django with PostgreSQL.
- Background execution: Mature PostgreSQL-backed or dedicated job processing solutions for reliable delivery and retries.
- Frontend: Accessible component libraries, appropriate frontend data synchronization solutions, and large-roster table ergonomics.

The initial candidate table below serves only as a starting reference to test against our actual requirements using supported versions verified during setup:

| Layer | Leading candidate | What to prove |
|---|---|---|
| Interface | React, TypeScript, Vite, Tailwind CSS, TanStack Table | Fast phone applications and efficient keyboard use on large rosters |
| Application server | NestJS with distinct functional modules | Consistent permissions, role boundaries and clear ownership of each action |
| Storage | PostgreSQL with Prisma | One application per agreed scope and correct behavior during simultaneous changes |
| Delivery | Database-backed queue and a background worker | A saved result always has a traceable notification, even after a crash |
| Identity | Institute-approved identity provider or verified alternative | Matching an email pattern never proves account ownership |
| Quality | Playwright, server tests and isolated PostgreSQL integration tests | Test both browser behavior and rules enforced by the server |

Proposed comparison weights are 30% correctness and recovery, 25% authorization and audit, 20% usability, 15% maintenance and handover, and 10% infrastructure compatibility and cost. Reject a design that permits unauthorized disclosure or incorrect outcome publication irrespective of the score.

## 5. System architecture and interface direction

### Proposed system boundaries

Keep the portal in one application with clearly separated modules until scale or deployment requirements justify a split. PlaceD owns placement policy evaluation. During the demo a reviewed workbook supplies the eligibility result. The portal enforces the approved result for the correct season, drive and role.

| Module | Owns | Important boundary |
|---|---|---|
| Identity and registration | Session, season membership, profile submissions and correction requests | A typed roll number cannot authorize access. |
| Drive management | Roles, criteria, questions, rounds and schedules | Keep role-specific data separate even within one company. |
| Eligibility handoff | Import versions, validation errors, approved roster and appeals | Missing from a list does not establish the reason. |
| Applications | Submitted answers, resume URL, receipt and export | Current profile changes do not rewrite old submissions. |
| Results and responses | Stage decisions, confirmations and withdrawal history | Publication and participation are distinct decisions. |
| Communications | Templates, audience previews, in-app items and email attempts | A general announcement never contains personal decisions. |
| Offer reconciliation | Verified change requests and acknowledgements | Keep a pending update visible until the source confirms it. |

### Selected UI direction (**Concept 3 — Civic Clarity**, CONFIRMED 18 Dec 2026)

- **Visual identity, logo & login experience:** **Concept 3 — Civic Clarity** is selected as the primary visual direction across Student, Coordinator and Administrator interfaces (rejecting any hybrid). Retain the deep teal collapsible sidebar (`#0D4A4E`), sapphire primary actions (`#0369A1`), cool slate canvas (`#F1F5F9`), crisp slate borders (`#94A3B8` / `#CBD5E1`) and clean readable typography. Replace temporary `"ND"` branding with the supplied NIT Delhi institute logo on a suitable light (`#FFFFFF`) background for visibility against dark teal navigation, preserving original proportions and colors (prominent on Login, compact across Student, Coordinator and Admin views, upgrading to a higher-resolution authorized file when available). Retain placeholder campus photography until authorized NIT Delhi photography is supplied. Prioritize usability over decoration, keep internal development terms, policy question IDs (`Q01–Q19`), technical details and ambiguous phrases (such as `"Stage Delta"` -> `"Upload Remaining Results"`) off production-facing screens, and never claim WCAG compliance without formal verification (`2.4`, `8.2`).
- **Urgent deadline strip:** Preserve the urgent IST deadline strip—displayed **only when relevant**—with a compact, non-obstructive mobile adaptation.
- **Student home** places the next deadline and action first. Show Today, Opportunities, Applications, Inbox and Profile. Keep the role, compensation, deadline in IST and resume choice visible near Apply.
- **Coordinator workspace** groups Overview, Eligibility, Applications, Rounds and Messages by drive, with a collapsible sidebar providing wide space for administrative tables. Retain filters, distinguish selected rows from all matching rows, show counts before publishing and allow recovery from failed imports.
- **Administrator view** prioritizes unresolved corrections, coordinator conflict referrals, permission grants, audit records, unacknowledged writebacks and delivery exceptions.
- Use text alongside color to explain status. Test mobile layouts and keyboard use rigorously (`2.4`, `8.2`). Keep feature previews and developer controls away from ordinary navigation.

## 6. High-level data plan

| Record group | Essential information | Integrity rule |
|---|---|---|
| Student and season | Stable identity, roll number stored as text, season, verification state | A student can participate in multiple seasons without duplicate registration in the same one. |
| Academic and offer register | Verified values, revision, authority, verification time | Identify one owner for each field. A cached value must show its age. |
| Company, drive and role | Criteria, job type, compensation units, location, closing time and contact scope | Monthly stipend and annual CTC remain distinguishable. |
| Eligibility run and review | Source, revision, scope, matched IDs, exclusions, decision reason and reviewer | Replacing a roster preserves earlier decisions and flags affected applications. |
| Application | Student, role, captured link, question versions, answers, version history, receipt and server time | Repeated requests produce the same accepted application. Submissions are accepted strictly before cutoff (`< cutoff`). Under demo default `Q16`, pre-deadline amendments preserve earlier versions. Saving a URL does not preserve the remote file's contents. |
| Round and participation | Order, intermediate/final designation, schedule, published result, response and event times | No result, no reply, not selected and withdrawn are separate conditions. |
| Communication and audit | Logical notification ID, per-attempt delivery records, event, recipient, channel, actor, change reason and time | Preserve one stable logical notification ID across retries and track each attempt separately. Redact sensitive payloads in logs and throttle bursts. Do not resend merely because delivery is uncertain. |

The approved field dictionary will come from sanitized headings and verified T&P requirements. No exact registration field count or old PlaceM schema is assumed.

## 7. Development roadmap

Each task has a defined outcome and an acceptance check. See Section 14 for live task status. Task numbers are stable so plans, review comments and commits refer to the same work. The following sequence is proposed. Each task requires its own instruction.

### Stage 0 — Scope and decisions

Agree on one demonstrable drive and write down what still needs a decision.

**Stage exit** — The reviewed brief, permissions, unresolved decisions and fictional drive agree.

#### 0.1 — Map one placement drive

Return a planning artifact or chat response using fictional data. Map each actor, input, action, output and exception. Include proposed permissions, a normal case and the partial shortlist in Section 11. Distinguish confirmed, proposed and pending items. Ask at most five questions that affect the demo. Propose only 0.2. No project edits, installations, stack selection, live messages or deployment.

**Acceptance check** — The 12-student cohort / 8-applicant example totals 3 qualified, 2 unsuccessful and 3 pending.

#### 0.2 — Record the project brief

Reconcile the reviewed 0.1 response into this master plan. Add a concise working agreement to AGENTS.md if needed. Preserve this single progress tracker. Record the baseline decisions, open questions, demo boundary and next task.

**Acceptance check** — A fresh chat can see the goal, owner of each open question, next task and stopping point.

#### 0.3 — Define roles and states

Document allowed actions by actor, assigned drive, record owner and season, including coordinator conflict-of-interest guardrails (`Q13`). Separate eligibility, application (including pre-deadline amendment versions, `Q16`), round result, participation, delivery (logical notification vs. attempt), cancellation and offer states. Draw transition tables with actor, precondition and audit event. Include provisional multi-role (`Q05`) and strict `< cutoff` deadline (`Q06`) policy considerations, corrections, unreported results, no response and a configurable final-round lock (`Q01`) for the demo.

**Acceptance check** — An omitted name, a decline, a withdrawal and a missing response lead to four distinguishable outcomes.

#### 0.4 — Design the rehearsal

Prepare the fictional 12-student / 8-applicant roster in Section 11 (including an intermediate recruitment round and `S03`'s complete participation and recruitment history) and a separate two-role case. Define exact expected IDs and counts, import errors, strict `< cutoff` deadline tests, reminders, URL changes, amendments and reconciliation before implementation.

**Acceptance check** — Every student has a fictional identifier and each step has an expected roster. No real addresses or records appear.

### Stage 1 — Excel and PlaceD boundary

Make the existing Excel workflow usable before building a policy engine.

**Stage exit** — Staff can explain the authority for each field and how a new offer changes an active roster.

#### 1.1 — Map fields and ownership

Create a provisional field dictionary covering identity, season, academics, offers, registration, applications and exports. For each field record source, type, verification, edit rights and disclosure. Use only available sanitized headings. Mark any unknown headers as pending confirmation. Write no application code.

**Acceptance check** — One authority is named per field and season. Placement history and recruiter export fields are clearly separated.

#### 1.2 — Specify the eligibility input

Define a versioned single-role Excel import with a chosen season, drive, role, source revision, timestamp and roll numbers as text. Include a sample with fictional rows and expected validation. Never infer rejection or a rejection reason from absence. Keep errors outside the approved list.

**Acceptance check** — Duplicate, unknown, ambiguous, wrong-season and wrong-role rows have explicit outcomes. Only approved matches can be invited.

#### 1.3 — Plan corrections and rechecks

Define how authorized staff approve, supersede and compare runs. Handle earlier invites, new offers, stale data, deadline changes, pending reviews and students who already applied. Describe which cases require T&P review. Preserve old decisions and block silent removal.

**Acceptance check** — A new offer arriving between invitation and Apply has an explicit, reviewable outcome. No second rules engine is hidden in the portal.

#### 1.4 — Design the PlaceD handoff

Specify one common result format for a reviewed Excel list today and a future PlaceD output. Describe returning verified profile corrections and verified offers to the authoritative register with receipt, retry and reconciliation. Compare a manual handoff and a later API. Keep the first version manual.

**Acceptance check** — Replaying an import or a verified offer update produces no duplicates. The team can find a missing acknowledgement.

### Stage 2 — Test workflows before coding

Use fictional data to compare layouts and resolve expensive UX problems. Explore multiple design directions before selecting the final visual design—establishing a distinctive institutional visual identity with a professionally designed login page, consistent visual language, original campus-inspired imagery and modern role-specific dashboards (using LPU's portal strictly as a visual reference only; keeping exact branding, palette and typography provisional until visual review).

**Stage exit** — A student and a coordinator can evaluate a synthetic flow and reviewed visual directions before main application development.

#### 2.1 — Sketch the student experience

Explore multiple design directions and produce layout options in a review artifact for a phone and laptop, covering the login experience, modern student dashboard, Today, opportunity details, current resume, optional questions, receipt, history and eligibility review from a general announcement. Prioritize the next deadline. Use plain language and accessible focus order, keeping exact branding, palette and typography provisional until visual review.

**Acceptance check** — A student can find the deadline, role, submitted link and private correction route without coordinator guidance, and multiple visual directions (with LPU as visual reference only) are ready for comparison.

#### 2.2 — Sketch the coordinator experience

Explore multiple design directions alongside a modern role-specific coordinator dashboard and drive workspace (plus administrator queue direction) with roster search, role and round filters, Excel preview, row errors, selection scope, recipient counts, message preview and delivery history. Show both a complete and an incomplete result. Cover small screens and keyboard use.

**Acceptance check** — A coordinator can explain exactly who gets the next message and what happens to omitted rows.

#### 2.3 — Prototype the hardest interactions

Make a strictly disposable, local, linked prototype using only synthetic data in a separate prototype folder or review artifact. Connect preview roster, invite, open as fictional student, apply, publish partial results and confirm. Include an incorrect import and recovery. Send nothing and avoid production scaffolding.

**Acceptance check** — A viewer can complete the flow on phone and desktop, including recovery. Demo controls are visibly separate from ordinary screens.

#### 2.4 — Review with users

Prepare a short observation sheet and evaluate the local prototype against five tasks on mobile and desktop. Label your own walkthrough as an agent review. Leave real participant observations blank until supplied. Record friction, propose small fixes and list unresolved usability issues.

**Acceptance check** — Record whether testers locate deadlines, submit the right link, distinguish pending, preview recipients and recover from errors. No fabricated feedback.

### Stage 3 — Technical foundation

Build a small, testable application after agreeing on the workflows.

**Stage exit** — The approved foundation runs locally and passes its documented checks.

#### 3.1 — Choose the architecture

Independently evaluate appropriate alternatives without premature elimination or weight to existing skills/learning curve, including NestJS or Fastify with PostgreSQL (with Prisma, Drizzle or Kysely where appropriate), Django with PostgreSQL, mature background job processing solutions, accessible frontend component libraries and frontend data synchronization solutions. Document hosting assumptions, spreadsheet handling, sign-in, testing, delivery failures and recovery. Explain the evidence needed before a pilot. Prepare a decision proposal only.

**Acceptance check** — Justify the choice with concrete failure cases and evidence. List unknowns and what would change the decision.

#### 3.2 — Scaffold the project

Use the approved architecture to scaffold only the app shell, health endpoint, environment example, local setup, ignore rules and checks. Document Windows commands, lock dependencies and isolate demo configuration. Add a minimal CI plan or workflow. Do not copy the PlaceM repo.

**Acceptance check** — A clean checkout starts locally with one documented setup. Lint, type checks, tests and build have actual results or stated blockers.

#### 3.3 — Create the data foundation

Implement the reviewed minimum model for a season, identities, membership, assigned roles and audit events. Add constraints, isolated test data, repeatable migrations and a safe local seed. Explain how later modules extend it. Keep development resets away from other databases.

**Acceptance check** — Run migrations on an empty test database. Duplicate season membership fails, repeated seeding is safe and production cannot load demo users.

#### 3.4 — Build the shared interface

Build navigation for each actor, the reviewed login page, institutional visual language, typography, forms, errors, tables, status labels and dialogs needed for the reviewed screens using the approved Stage 2 visual direction (with generous spacing and visible keyboard focus). Include mobile, empty, loading and unavailable states. Keep component previews outside normal navigation.

**Acceptance check** — Capture phone and desktop layouts. Verify keyboard navigation, zoom and no page-wide horizontal scroll. No internal task labels appear.

### Stage 4 — Identity and records

Give each user a clear view of what they can see and change.

**Stage exit** — The right person can see and update only the information within their authority.

#### 4.1 — Enforce access

Implement isolated local demo sign-in and server-enforced account, season and drive checks, including coordinator-to-drive assignment and conflict-of-interest checks (strictly blocking coordinators from approving/modifying their own records, plus provisional `Q13` drive-participation blocking). Use fictional users and verified role assignments. Deny unknown permissions. Disable every demo shortcut outside demo mode. Document the route to institute sign-in for the pilot.

**Acceptance check** — Student A cannot retrieve B's record. A coordinator cannot access an unassigned drive, self-approve personal records or promote themselves. A forged role or roll number grants nothing.

#### 4.2 — Register for a season

Build registration with draft recovery, clear field labels, validation, a review step and a receipt, supporting the preloaded verified graduating cohort default (`Q12`). Show verification status and handle duplicate submissions. Use provisional fields only for demo until the header map is confirmed.

**Acceptance check** — A student resumes a draft, corrects an error and submits once. Repeat submission does not create another registration for that season.

#### 4.3 — Review the student record

Build the student's read-only academic and offer view, a focused individual correction request, and an authorized review queue (recording reason, reviewer, time, restricted change history, and official register writeback reconciliation for externally owned values). Bulk verified academic register synchronization is **explicitly deferred to Task `5.2`** (keeping the 40-task roadmap denominator unchanged; see `5.2` below).

**Acceptance check** — Editing restricted fields through a direct request fails. An approved individual correction is traceable, reconciles monotonically with the official register (with audited stale-resolution recovery), and does not silently change a submitted application or registration receipt.

#### 4.4 — Manage resume links

Allow students to change and preview their current resume URL. Display the destination clearly. Restrict to permitted web URLs and avoid server-side fetching. Explain that saving a URL cannot freeze a linked file. Prepare an application-specific choice without changing other applications.

**Acceptance check** — The owner can change links and recover from invalid input. Another student cannot see or alter them. A link preview does not claim recruiter access is guaranteed.

### Stage 5 — Drive setup and invitations

Give staff a preview they can trust before a single message leaves the portal.

**Stage exit** — A coordinator can publish to the approved list and handle a correction without duplicate notifications.

#### 5.1 — Prepare a drive

Implement `Drive` vs. `DriveRole` separation (supporting multiple applications per company configurable by drive under `Q05` demo default, while running a single-role demo), along with draft, review, publish, close and full drive/role cancellation workflows (updating affected applications, participation confirmations, scheduled reminders, notifications and historical records). Support roles, locations, description, job type, stipend per month, annual CTC, criteria, contacts and an exact IST deadline. Record edits and define behavior when a published deadline changes.

**Acceptance check** — A role cannot publish without required data. Editing a published deadline preserves history and invalidates obsolete reminders. Cancelling a drive or role notifies affected students, cancels pending reminders and preserves history.

#### 5.2 — Import and review eligibility (and deferred bulk verified academic register sync)

This task keeps **two distinct import workflows** separate (preserving the `40`-task roadmap denominator):

1. **Eligibility roster imports & PlaceD handoff (`EligibilityHandoffRun` v1/v2):** Build a staging preview for the agreed Excel format with hardened inbound parsing (malformed-file rejection, file size limits, roll numbers preserved as text, duplicate detection, incorrect data-type detection, season, role, source freshness and unauthorized data checks). Show row-specific errors, changes since the last list and an approved roster version. Importing never sends messages. Enforce composite `(season_id, drive_role_id, source_handoff_run_id)` provenance integrity (`PM-05`), and verify handoff-run approval status, source freshness, season/drive/role scope, and conflict-of-interest checks **inside the same transaction** that creates and finalizes `roster_revisions` and `roster_revision_members`.
2. **Bulk verified academic register synchronization *(deferred from `4.3` — `[PENDING]` owner scope confirmation if separating into a standalone sub-task)*:** Provide a staged preview/confirm flow for bulk updates from the authoritative academic register (distinct from eligibility rosters and PlaceD rules evaluation), retaining all required safeguards: import preview and validation, field-authority enforcement, conflict detection against open/`APPROVED_PENDING_REGISTER_SYNC` individual corrections, self-impact protections (quarantining actor-owned rows for independent review), affected-drive identification, preservation of immutable registration receipts and application snapshots, official register revision reconciliation, and append-only auditability.

**Acceptance check** — (Eligibility import) An invalid upload or mismatched role/drive/season handoff run cannot change the active roster; approval, freshness, and scope checks execute atomically inside the revision transaction; repeating the same valid upload creates no duplicate invitations. (Bulk academic sync) Self-affected rows cannot auto-commit; rows conflicting with pending individual corrections or stale register revisions are surfaced for explicit resolution rather than silently overwritten; affected active drives are identified and historical records remain intact.

#### 5.3 — Resolve eligibility requests

Implement a private review route from the general announcement. Let students submit a reason, track a request and receive a decision. Authorized staff verify, record a reason and update only the affected eligibility scope. Include late requests, changed records and queued review.

**Acceptance check** — Only the affected student gets the outcome. An approval before close enables their application and a late decision does not silently reopen the drive.

#### 5.4 — Publish targeted invitations

Implement an assigned coordinator's audience preview with count, exclusions, season, role, deadline, private template and separate general announcement. Store an in-app item and a reliable durable email job for each eligible recipient—preserving one stable logical notification identity across retry attempts and separately tracking each delivery attempt with duplicate prevention, bounded retries, failure tracking, uncertain-delivery reconciliation and email throttling. Use a local mail sink only. Recheck audience version when publishing.

**Acceptance check** — A changed list forces a fresh preview. Repeat clicks do not create duplicate events. The batch message contains no names, recipient list, offers or eligibility decisions.

### Stage 6 — Applications and export

Complete the first working journey from an approved list to an Excel file.

**Stage exit** — The closed drive produces the correct workbook, including the submitted links.

#### 6.1 — Show opportunities and deadlines

Build Today, the notification inbox and role detail. Show next action, exact IST deadline, eligibility status and resume choice. Keep general announcements distinct from personal invitations. Resolve stale deep links against current permissions.

**Acceptance check** — An eligible student sees Apply. Someone outside the roster can request review but cannot apply using a forwarded URL.

#### 6.2 — Submit once with the right link

Implement a one-action application when no answers are missing. Capture the resume URL shown, role, answers, permitted snapshot fields, roster revision and server time. Accept applications strictly before the deadline (`server_time < cutoff`; closed at exact cutoff). Enforce eligibility, deadline and uniqueness in the server transaction, and support pre-deadline amendments preserving version history under demo default `Q16`. Handle retries, stale tabs, changed resume and ambiguous network errors.

**Acceptance check** — Double-click or retry creates one receipt. Switching profile link to URL B later leaves an unamended earlier application at A; an amendment creates a new version preserving A. Submissions strictly before cutoff succeed; submissions at or after the exact cutoff fail.

#### 6.3 — Ask only role-specific questions

Add role-specific optional and required fields such as GitHub, LinkedIn or a choice. Give staff a preview. Validate server-side, keep drafts private, preserve submitted question versions and define corrections for post-publication changes. No shared editing sheet.

**Acceptance check** — A role with zero questions retains one-action Apply. A missing required answer blocks submission with a clear recovery path. Applicants cannot see one another's responses.

#### 6.4 — Close and export

Close by server time even if the scheduler runs late. Build authorized XLSX export of submitted applicants with column preview, role filters, safe text cells, preserved roll numbers and capture-time resume links. Audit exports and flag unresolved changes. Avoid including internal policy or unrelated offer fields.

**Acceptance check** — Reopen the exported workbook and compare IDs and values with the expected roster. A formula-like answer stays text, a leading zero survives, and unauthorized download fails.

### Stage 7 — Rounds and offers

Keep result publication, student responses and placement records consistent.

**Stage exit** — Results, responses and verified updates survive corrections and retries.

#### 7.1 — Configure rounds and import outcomes

Create ordered rounds per role (including intermediate rounds and explicit final designation), venue, schedule and response cutoff. Harden result Excel imports against malformed files, wrong data types and duplicate/wrong-round rows; validate against the correct participant list and require explicit outcome mapping. Stage results without publication. Include conflicts, omitted names and revised files.

**Acceptance check** — For 8 applicants with 3 qualified and 2 explicitly unsuccessful, 3 remain pending. A duplicate or wrong-round row cannot publish.

#### 7.2 — Publish results and collect decisions

Implement separate message previews for each outcome, individual history and a response queue. Support confirm, permitted withdrawal and awaiting reply. Apply the reviewed final-round lock on the server and explain it before commitment. Never turn silence into an automatic withdrawal.

**Acceptance check** — Test both sides of the lock including a direct request. A pending student receives no rejection. Repeating a response is safe and stale links cannot reverse a later decision.

#### 7.3 — Handle changes and reminders

Build on Stage `5.4`'s reliable notification layer (stable logical notification ID, separate attempt tracking, bounded retries, uncertain-delivery reconciliation and failed-delivery queue) to support revised results, schedule changes, targeted correction messages, reminder cancellation, operational monitoring and sensitive-data redaction. Recheck round and response state before reminders. Use the demo mail sink.

**Acceptance check** — Only affected people receive corrections. Confirmed students receive no stale reminder. A simulated mail failure leaves the in-app record intact and retryable.

#### 7.4 — Record outcomes and offers

Show the last round reached and complete timeline. Separate selection, verified offer and any later acceptance status. Store compensation with units and evidence of verification. Return confirmed changes to the agreed register with acknowledgement and recheck affected active drives. No automatic offer-policy inference.

**Acceptance check** — A selection alone cannot silently block another drive. Replay of an acknowledged update is harmless. A pending writeback is visible to staff.

### Stage 8 — Officer demonstration

Rehearse one realistic drive, including a mistake and its recovery.

**Stage exit** — The Officer can see a complete rehearsal with known limitations and review pilot readiness.

#### 8.1 — Run the full scenario

Automate a repeatable end-to-end rehearsal with isolated fictional accounts, a controllable test clock and local mail. Cover the 12-person case, a correction, application retry, export, partial result, next-round confirmation, final lock and offer reconciliation.

**Acceptance check** — Provide a count ledger and test report. Every discrepancy is investigated. No real institutional address receives mail.

#### 8.2 — Check usability and accessibility

Review both portals at 360, 768 and 1440 px, plus reflow at 320 CSS px, keyboard, zoom, focus, text contrast, errors and status announcements. Test a slow connection. Provide a manual screen-reader checklist for checks not run. Use observations from real testers only when available.

**Acceptance check** — Record findings by severity and fix blockers in focused changes. Include screens before and after. Do not claim accessibility certification.

#### 8.3 — Rehearse failure and recovery

Simulate two coordinators publishing, stale data, duplicate Excel rows, failed delivery, interrupted submission and an export with prohibited columns. Review role checks, logs and local restore. Prioritize wrong recipient, unauthorized access and incorrect rejection as blockers.

**Acceptance check** — Show evidence of each recovery. Any incorrect recipient, unauthorized disclosure or silent rejection blocks the demo until resolved.

#### 8.4 — Prepare the T&P Officer demo

Prepare a six-minute walkthrough, synthetic workbook, recovery script, reset instructions and short feedback form. Clearly label local email previews and manual PlaceD input. Prepare a one-page summary of what works, what is simulated and decisions needed for a pilot.

**Acceptance check** — Run the script from a clean seed. Show an error and its recovery live. Capture officer feedback separately from assumptions and revise the pilot backlog.

### Stage 9 — One-drive pilot

Move to real users only after the institute and T&P team can operate the process.

**Stage exit** — The authorized pilot has reconciled results and an explicit decision about expansion.

#### 9.1 — Set pilot boundaries

Draft a pilot brief for one company, role and authorized cohort. Identify operator, reviewer, data owner, support route, retention decisions, withdrawal cutoff and reconciliation procedure. Include a private fallback and cancellation triggers. Flag required institute decisions without inventing them.

**Acceptance check** — Document actual approvals separately. Use only synthetic data until access, data handling, contact channels and incident ownership are agreed.

#### 9.2 — Connect approved services

In an isolated staging environment implement the approved sign-in and staff assignment flow, verified email mapping, institutional sender configuration and delivery monitoring. Keep credentials out of source and chat. Use authorized test accounts and local capture by default. Document release and rollback.

**Acceptance check** — A guessed address grants no access. Demo shortcuts are disabled. Rehearse session expiry, a wrong account, failed delivery and restoration using approved test data.

#### 9.3 — Run a shadow comparison

Prepare and, where authorized, run a restricted dry run with outbound delivery disabled. Compare the current T&P shortlist with the portal import by exact roll-number sets and role, not just totals. Verify an export, restore a backup and test expected peak usage. Assign each discrepancy.

**Acceptance check** — All unexplained mismatches are resolved. Staff can pause sends, recover data and continue manually. Record unavailable evidence as outstanding.

#### 9.4 — Pilot and evaluate

Prepare the launch checklist and operator runbook. Real publication is a separate human action. After a supervised drive, reconcile applications, exports, results and verified offers. Compare against a manual baseline and recommend fixes before expanding.

**Acceptance check** — Report actual completion, correctness, exceptions, staff time, support requests and student feedback. No invented metrics. T&P decides whether to expand.

### PlaceD companion integration dependencies

PlaceD maintains its own independent master development plan and authoritative task tracker in its separate workspace. The items below are **integration dependency references** for this portal, not a competing tracker. Start policy work after the Stage 1 handoff is clear. A completed policy engine is not a prerequisite for the Officer demonstration. Keep the human review step before invitations.

#### D.1 — Policy decisions

In a separate PlaceD workspace, document a decision table for all four job categories across existing and target offers, academic criteria, pre-final PPOs and multiple offers. Include recruiter-specific exceptions. Mark unclear rules for T&P review. Test ₹24,999 / ₹25,000 / ₹25,001 and ₹14,99,999 / ₹15,00,000 / ₹15,00,001 against an existing ₹10 LPA. Distinguish monthly stipend from yearly CTC. Do not assume a threshold or equality rule is approved because of an example.

**Acceptance check** — Every test has a source, reason and expected verdict or explicit needs-review status.

#### D.2 — Reference cases

Create a fictional population covering boundaries, multiple roles, blank CGPA, missing backlog evidence, offer changes and pre-final PPO cases. Prepare a human-reviewed expected roster per role including reason codes and policy revisions. Leave disputed outcomes open.

**Acceptance check** — Expected verdicts come from the reviewed policy table. Two equal counts with swapped IDs must fail comparison.

#### D.3 — Decision engine

Implement only reviewed rules in the approved PlaceD stack. Keep policy decisions separate from file parsing and portal behavior. Return eligible, ineligible or needs review with reason codes, as-of time, source version and policy revision. Use exact units. Never infer missing data as zero.

**Acceptance check** — Run the independent reference cases. Unresolved rules stay in review and no applicant is invited automatically.

#### D.4 — Shadow handoff

Export through the same reviewed Excel boundary and compare exact approved sets against the existing process across several fictional drives. Reconcile a verified offer update and replay it. Document drift, rerun behavior and fallback before proposing an API.

**Acceptance check** — No unexplained roster differences or duplicate writebacks. Keep a human preview before publish and preserve the previous run.

## 8. Working agreement

Ranjeet owns the project and accepts milestones. Hydrogen 4 plans and implements assigned tasks in Antigravity. ChatGPT independently reviews the evidence Ranjeet shares. Institutional approval for a live pilot remains separate from project review.

1. **Resume.** Read this file, the latest accepted decisions and relevant workspace instructions. Confirm the active task, its evidence and any unresolved issue. Do not assume progress from earlier conversations or another project.
2. **Plan.** Describe the task, relevant files, risks, acceptance checks and any decision that blocks the work. A planning-only request permits no project edits, including changes to this file.
3. **Implement.** On instruction, update the active row and work within the approved scope. Preserve unrelated changes. Use isolated fictional records during development.
4. **Verify.** Provide a relevant diff, checks with actual outcomes, unverified items and screenshots for interface work. For documentation, verify the examples, numbering and internal consistency.
5. **Review.** Mark work READY FOR REVIEW when evidence exists. If a correction is requested, preserve the finding, fix it and rerun the relevant checks.
6. **Accept.** Record COMPLETED only when Ranjeet accepts the task. Log the evidence and decision. Synchronize the summary, tracker and next step in the same permitted update. A commit is useful evidence when available, but a commit alone is not approval.
7. **Stop.** Propose the next task without beginning it. A future task description is background context.

### Status rules

| Status | Meaning |
|---|---|
| NOT STARTED | No work recorded for this task |
| IN PROGRESS | The assigned task has begun |
| READY FOR REVIEW | Deliverable and checks are available for review |
| CHANGES REQUESTED | A reviewer identified work still needed |
| BLOCKED | A named dependency prevents progress. Record the owner and the action needed. |
| COMPLETED | The project owner accepted the result and evidence is recorded |

Count only COMPLETED rows. Each stage has four portal tasks. A stage with four completed rows is complete. Start from 40 portal tasks and count PlaceD independently. If scope changes, record the decision and revise the denominator. Reopen a completed task when necessary and correct the totals. A pending decision blocks only work that depends on it.

### Standing engineering requirements *(CONFIRMED 22 Dec 2026)*

All remaining tasks (`5.2–9.4`, plus review/acceptance of `5.1`) follow the 10 standing engineering requirements recorded in [AGENTS.md](AGENTS.md) §5 and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) §9: quality over speed, daily-use institutional UX/accessibility, automation and preview-first bulk workflows, modular extensible architecture enabling safe additive changes, zero unnecessary hardcoding, future policy-management design readiness (versioned rules, effective dates, authorized exceptions, impact previews, approval controls, and append-only audit history), strict PlaceMD–PlaceD separation, and disciplined task scope without premature implementation or unapproved redesigns. Detailed mapping to existing roadmap tasks appears in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) §9.3.

## 9. Documentation and handover

This file is the master plan and the only portal task tracker. During Task 0.2, reconcile the reviewed workflow into this file and use Sections 13–15 as the decision log, status register and next step. Avoid a competing tracker. Add supporting documents only as their content grows.

| Proposed path | Purpose | First relevant task |
|---|---|---|
| MASTER_DEVELOPMENT_PLAN.md | Living project plan, decisions, progress and handover | Initial context |
| AGENTS.md | Short workspace instructions pointing to this plan and the review process | 0.2 |
| docs/WORKFLOWS.md | Permissions, transitions and exception cases | 0.3 |
| docs/DEMO_CASES.md | Fictional drive and expected rosters | 0.4 |
| docs/PLACED_HANDOFF.md | Field dictionary, Excel format, corrections and acknowledgement | 1.1–1.4 |
| docs/ARCHITECTURE.md | Chosen technology, alternatives and tradeoffs | 3.1 |
| docs/DATABASE.md | PostgreSQL 18 schema, ERD, role matrix, extension path and safe reset rules | 3.3 |
| docs/UI_FOUNDATION.md | Civic Clarity+ shared component inventory, navigation hierarchy, terminology map, and `DataTable` server-side requirements | 3.4 |
| docs/ACCESS_CONTROL.md | Deny-by-default RBAC, sessions, CSRF/Origin checks, dual-role & COI rules, triple dev-auth lock, and OIDC `(iss, sub)` readiness | 4.1 |
| README.md | Reproducible local setup, tests and demo reset | 3.2 |
| docs/PILOT_RUNBOOK.md | Operating steps, support, recovery and approvals | 9.1–9.4 |

Keep technical explanations plain. Explain why each new mechanism is needed using a placement example. Refer to evidence with short relative paths or a recorded acceptance reference. Keep student information out of this document.

## 10. Security and privacy

- Verify identity independently of the institutional address format. Restrict each operation to the proper user, season and drive. Prevent a student from changing another student's data or granting themselves staff access.
- Use synthetic profiles, isolated storage and local email capture for the demo. Separate demo shortcuts from any pilot environment. Avoid real spreadsheets, credentials, student contact lists and resume URLs in prompts, logs or version control.
- Import into a preview first. Harden inbound workbooks (reject malformed files and oversized uploads, preserve leading-zero roll numbers as text, flag wrong data types and duplicates) and export only approved fields as formula-safe values. Restrict the availability of download links.
- Record the actor, reason and time for changes to sensitive records. Keep access to the audit history restricted. Redact sensitive payloads (such as resume URLs, tokens, answers and personal contact fields) from application logs and telemetry, maintain operational monitoring and throttle outbound emails to protect institutional deliverability. Agree on retention, deletion, backups and restore before the pilot.

## 11. Testing and demonstration

The following fictional drive (`Aster Labs` — single role `Software Engineer`, 3 rounds: `Round 1 Screening`, `Round 2 Intermediate Interview`, `Round 3 Final Interview`) is a proposed acceptance scenario for the standardized **12-student registered cohort with 8 applicants**. These numbers are expected outcomes, not observed test results.

| Step | Action | Expected outcome |
|---|---|---|
| Register | Preload verified cohort and create `S01–S12` for Aster Labs (`Q12` demo default) | 12 unique season registrations |
| Check eligibility | Stage `S01–S09` with a second `S02` and unknown `S99` | Two input problems caught in staging. Correct them and approve 9 matches (`S01–S09`). |
| Review | Approve `S10` before closure | Invite `S10` only as the addition. There are now 10 total eligible students (`S01–S10`). |
| Apply & amend | `S01–S08` submit strictly before cutoff (`< cutoff`). `S01` retries, changes profile link `A` to `B`, and tests an optional pre-deadline amendment (`Q16`). `S09` attempts at exact cutoff (`== cutoff`). `S10` abstains. | 8 applications (`S01–S08`). Retry creates 1 receipt; unamended link stays `A`, while any amendment preserves version history (`A` -> `B`). `S09` is rejected as closed. Exactly `S01–S08` appear in the export. |
| Round 1 publish | `S01–S03` qualify. `S04–S05` explicitly do not. `S06–S08` are unreported. | 3 qualified, 2 unsuccessful, 3 pending (`3 + 2 + 3 = 8`). Only 5 personal results sent. |
| Round 1 respond | `S01` confirms. `S02` withdraws before the final round. `S03` initially does not reply, then confirms after a targeted reminder. | Only `S03` receives a participation reminder (`S01`, `S02` do not). `S01` and `S03` advance to Round 2; `S02` is recorded `Withdrawn`. |
| Round 2 (Intermediate) | Conduct Round 2 for `S01` and `S03`. `S01` qualifies for Round 3 (Final); `S03` is explicitly marked `Unsuccessful`. | `S03` has a complete participation and recruitment history (Invited -> Applied -> R1 Qualified -> Reminded -> Confirmed -> R2 Unsuccessful). |
| Round 3 (Final) & finish | `S01` qualifies for Round 3 (Final); resolve `S06–S08` explicitly. | Withdrawal for `S01` is locked immediately upon qualifying (`Q01` demo default), including on direct API requests. Record selection and verified offer separately and reconcile with the register. |

Also test two simultaneous submissions, expired links, wrong-drive imports, drive/role cancellation, coordinator conflict-of-interest checks (`Q13`), bulk academic update previews, a roster change during publication, a correction after publication, email failure and uncertain-delivery reconciliation, missing answers, keyboard navigation, a small phone and database recovery. Measure staff time and student friction against the existing process during the pilot.

## 12. Risks and response

| Risk | Required response |
|---|---|
| A new offer makes an earlier list stale | Flag affected drives, recheck with staff and retain the previous decision. |
| The recruiter sends only part of the result | Preserve pending outcomes. Resolve ambiguity before additional messages. |
| The audience changes after preview | Invalidate the preview and require a fresh count before publication. |
| An email provider accepts a message just before a crash | Reconcile the attempt before retrying. Preserve the in-app record. |
| An applicant loses connection at the deadline | Check for an existing receipt and use the recorded server time. |
| A coordinator notices a wrong recipient or a privacy incident | Pause sending, preserve evidence, alert the responsible operator and use the approved recovery process. |
| Dev-only `drizzle-kit` transitive advisory (`GHSA-67mh-4wv8-2f99`, `esbuild <=0.24.2` + 2 deprecated `@esbuild-kit/*` packages) | Track as dev-only risk (`pnpm audit --prod`: `0` vulnerabilities). Never expose `drizzle-kit` studio/dev servers beyond loopback; never bundle devDependencies in runtime images; re-audit on future `drizzle-kit` upgrades. |
| Deferred `RA-06` logout audit durability across post-commit process crashes | Current implementation revokes immediately, suppresses duplicates, and emits a sanitized `stderr` diagnostic. Before production rollout, add durable outbox/reconciliation under Tasks `8.3` and `9.2`. |

## 13. Open decisions

All items below (`Q01–Q19`) are **PENDING CONFIRMATION**. Items marked with a provisional demo default allow Tasks `0.3–8.4` to proceed cleanly on synthetic data without assuming final institutional policy.

| ID | Decision | Proposed demo default (Pending final confirmation) | Proposed decision owner | Checkpoint |
|---|---|---|---|---|
| Q01 | Does the final-round withdrawal lock begin at qualification or confirmation? | Lock withdrawal upon qualifying for the final round | T&P Officer | 0.3 and 7.2 |
| Q02 | Who can correct records, approve exceptions, publish results and export data? | — | T&P Officer | 0.3 and 4.1 |
| Q03 | Which exact fields, proof and verified register are authoritative? | — | T&P data owner | 1.1 |
| Q04 | How should new offers, late appeals and existing applications interact? | — | T&P Officer | 1.3 |
| Q05 | Can students apply for multiple roles, rank roles or select only one? | Allow multiple applications per company, configurable by drive | T&P team and recruiter | 0.3, 3.3 and 5.1 |
| Q06 | What are the cutoff, extension and reopening rules? | Accept strictly before cutoff (`< cutoff`); closed at exact cutoff | T&P team | 0.3, 5.1 and 6.2 |
| Q07 | Who confirms completeness of a shortlist or corrects a published result? | — | T&P team | 7.1 |
| Q08 | Which event makes an offer count toward future eligibility? | — | T&P Officer | 7.4 and D.1 |
| Q09 | Which institutional sign-in, sender, hosting and backup arrangements are available? | — | Institute IT and T&P | 3.1 and 9.2 |
| Q10 | What are the approved retention rules, support channel and fallback process? | — | Institute IT and T&P | 9.1 |
| Q11 | What are the exact stipend, CTC, prior PPO and multiple-offer rules, including equality cases? | — | T&P Officer | D.1 |
| Q12 | How is the authoritative graduating cohort verified and bound to institutional identity? | Preload the verified graduating cohort | Institute IT and T&P | 1.1 and 4.2 |
| Q13 | How are coordinator drive assignments, dual-role access and conflict-of-interest rules governed (beyond the confirmed ban on self-approval/self-modification)? | Prevent coordinators from managing drives they personally apply to | T&P Officer | 0.3 and 4.1 |
| Q14 | Is resume URL submission sufficient for the institutional pilot, or is immutable PDF storage required? | — | T&P Officer and IT | 1.1 and 4.4 |
| Q15 | How is eligibility revalidated when a student's placement or academic status changes between invitation, application, export and subsequent recruitment stages? | — | T&P Officer | 1.3 and 7.4 |
| Q16 | May students amend submitted applications or resume links before the deadline, and how are earlier versions preserved? | Allow application amendments before the deadline, preserving version history | T&P team | 0.3 and 6.2 |
| Q17 | How should overlapping recruitment schedules be handled for students participating in multiple drives? | — | T&P team | 7.2 |
| Q18 | What are the correction, supersession and recovery procedures following accidental result or notification publication? | — | T&P Officer | 7.3 and 8.3 |
| Q19 | What are the placement season rollover, historical record, archiving and retention requirements? | — | Institute IT and T&P | 9.1 |

### Decision history

| Date | Decision | Basis | Consequence |
|---|---|---|---|
| 18 Dec 2026 | Keep PlaceM paused and PlaceD separate | Project owner | Use reviewed Excel input until PlaceD is validated. PlaceD keeps its own independent master plan in its workspace. |
| 18 Dec 2026 | Target an Officer demo followed by a small pilot | Project owner | Start with one fictional drive. |
| 18 Dec 2026 | Do not prioritize familiarity when choosing technology | Project owner | Evaluate candidates without premature elimination at 3.1. |
| 18 Dec 2026 | Accept Task 0.1 subject to 0.2 refinements | Project owner | Standardize 12-student / 8-applicant scenario, separate `Drive` and `DriveRole`, add `Q12–Q19`, bulk academic updates, cancellation, spreadsheet hardening, reliable delivery and redaction. |
| 18 Dec 2026 | Block coordinator self-approval/self-modification (**CONFIRMED**) | Project owner | Coordinators cannot approve or modify their own eligibility, academics, outcomes or offers; broader drive-management restriction recorded as `Q13` demo default. |
| 18 Dec 2026 | Set provisional demo defaults (`Q01`, `Q05`, `Q12`, `Q13`, `Q16`), strict `< cutoff`, intermediate round and `S03` history | Project owner | Apply these behaviors in demo specs/design (`0.3–8.4`) while keeping institutional confirmation open. |
| 18 Dec 2026 | Complete Stage 0 (`0.4` accepted) and capture sanitized B.Tech/M.Tech workbook headers (`1.1`) | Project owner | Stage 0 closed (`4/4`); `docs/PLACED_HANDOFF.md` maps verified headers (`Q03` sub-questions, Bonafide verification, semester CGPA, and policy-derived vs. verified offer separation kept open for confirmation). |
| 18 Dec 2026 | Record Stage 2 UI/UX visual identity requirement (`CONFIRMED` requirement; exact branding/palette/typography provisional) | Project owner | Stage 2 will explore multiple design directions (distinctive institutional identity, login page, original campus-inspired imagery, modern role-specific dashboards; LPU as visual reference only) before finalizing visual design. |
| 18 Dec 2026 | Complete Stage 1 (`1.4` accepted) and propose 3 student visual concepts (`2.1`, provisional) | Project owner / Agent | Stage 1 closed (`4/4`); `docs/DESIGN_CONCEPTS.md` + visual review mockups compare Sovereign Crest, Vanguard Campus, and Civic Clarity pending owner selection. |
| 18 Dec 2026 | Select **Concept 3 — Civic Clarity** and accept Task `2.1` (**CONFIRMED**) | Project owner | Preserve Civic Clarity across Student/Coordinator/Admin (deep teal collapsible rail, sapphire actions, cool slate canvas, crisp borders, conditional urgent IST strip, clean copy, placeholder assets until authorized NIT Delhi photography); accessibility validation retained for `2.4` and `8.2`. |
| 18 Dec 2026 | Accept Task `2.2` and record NIT Delhi institute logo + plain-copy rules (**CONFIRMED**) | Project owner | Task `2.2` completed (`10/40`); replace `"ND"` with institute logo on light background preserving proportions/colors (prominent Login, compact role headers; high-res authorized version later) and replace ambiguous copy (`"Stage Delta"` -> `"Upload Remaining Results"`). |
| 18 Dec 2026 | Approve **Variation A — Civic Crest Hero** login design with minor refinements and accept Task `2.3` (**CONFIRMED**) | Project owner | Task `2.3` completed (`11/40`); `55/45` full-bleed `admin_block_building.png` with restrained teal gradient, `78px`/`60px` light-backed crest lockup, caption `Administrative Building · NIT Delhi, New Delhi`, heading `Placement Portal`, zero promo cards/jargon, single institutional CTA `Sign in with NIT Delhi Account`. |
| 19 Dec 2026 | Accept Task `2.4` / Stage 2 and adopt permanent `UI/UX Excellence` policy in `AGENTS.md` (**CONFIRMED**) | Project owner | Stage 2 closed (`4/4`, `12/40`); Civic Clarity treated as initial foundation (minor refinements direct, major changes reviewed visually). Real human usability testing (`U-01`–`U-04`) and formal accessibility verification (`3.4`, `8.2`) remain explicitly tracked requirements (no WCAG compliance claim). |
| 19 Dec 2026 | Approve revised architecture and accept Task `3.1` (**CONFIRMED**) | Project owner | Task `3.1` completed (`13/40`); `pnpm` modular monolith, NestJS `11.2.x` + Fastify 5, PostgreSQL 18, Drizzle ORM, `pg-boss` (`migrate: false` runtime / `pgboss.bam` locked down), React 19/Vite/Tailwind v4/Radix/TanStack, `yauzl >= 3.4.0` + `read-excel-file` + `write-excel-file`, `openid-client` v6 `(iss, sub)` binding, `timestamptz` direct `clock_timestamp()` comparisons, `ON CONFLICT DO NOTHING`/savepoint idempotency, logical vs physical PITR backups, and 4 least-privilege PG roles. |
| 19 Dec 2026 | Accept final verification of Task `3.2` (**CONFIRMED**) | Project owner | Task `3.2` completed (`14/40`, `35.0%`); proceed to Task `3.3` (PostgreSQL 18 + Drizzle ORM data foundation, least-privilege roles, migrations, synthetic seed, ERD & integration evidence). |
| 19 Dec 2026 | Confirm finalized roster insert guard & accept Task `3.3` (**CONFIRMED**) | Project owner | Task `3.3` completed (`15/40`, `37.5%`) after adding `0004`–`0005` finalized `roster_revisions` insert/count lock; proceed to Task `3.4` (shared UI design system, reusable accessible primitives, role shells, approved Variation A login preview, separate dev showcase). |

| 19 Dec 2026 | Accept final verification of Task `4.1` (**CONFIRMED**) | Project owner | Task `4.1` completed (`17/40`, `42.5%`); permanent LPA/`INR/month` compensation convention recorded in [AGENTS.md](AGENTS.md) §4 & [docs/UI_FOUNDATION.md](docs/UI_FOUNDATION.md); proceed to Task `4.2` (season registration with draft recovery, validation, review step, receipt, and idempotency). |

| 19 Dec 2026 | Accept final verification of Task `4.2` (**CONFIRMED**) | Project owner | Task `4.2` completed (`18/40`, `45.0%`, incl. migration `0007` immutable receipt snapshot); `Q03`/`Q12` remain `PENDING CONFIRMATION`; proceed to Task `4.3` (read-only academic/offer view, focused academic record correction requests, authorized Admin review queue, writeback sync separation, and impacted-drive awareness; Coordinator delegation awaits `Q02`; Excel bulk sync deferred to reuse hardened `5.2` parser). |
| 20 Dec 2026 | Accept final `placemd_dev` verification of Task `4.3` (**CONFIRMED**) | Project owner | Task `4.3` completed (`19/40`, `47.5%`, incl. migration `0009` overlap guard & `local-review` screenshots); `Q02`/`Q03` remain `PENDING CONFIRMATION`; proceed to Task `4.4` (student-facing resume management, HTTPS URL validation, append-only version history, honest format classification pending `Q14`, and unified Student navigation). |
| 20 Dec 2026 | Accept final Task `4.4` report & close Stage `4` (**CONFIRMED**) | Project owner | Task `4.4` and Stage `4` completed (`4/4` tasks; overall `20/40`, `50.0%`, `5/10` stages completed). Pause at midpoint checkpoint for private GitHub checkpoint & independent technical audit before Stage `5`; `Q01–Q19` (incl. `Q14`/`Q16`) and documented risks remain open. |
| 21 Dec 2026 | Accept midpoint remediation closure & authorize local verified checkpoint `v0.4.2-midpoint-verified` (**CONFIRMED**, separate from independent verification) | Project owner (following independent GPT-6.3 Astra `RA02_FINAL_VERIFICATION.md`: `READY FOR LOCAL GIT CHECKPOINT`) | Original `15/15` confirmed midpoint findings remediated across accepted Batches `1–3`; re-audit, post-re-audit corrections, and final focused verification completed (`RA-01`, `RA-02` incl. queue-response race, `RA-03` **VERIFIED RESOLVED**; `RA-04` **VERIFIED RESOLVED** within tested scope; `RA-05` setup verified and packaged in this checkpoint; `RA-06` deferred production requirement under Tasks `8.3`/`9.2`). Local synthetic Stage `5` ready (unstarted); **production NOT READY**; `20/40` (`50.0%`), `5/10` stages completed, `Q01–Q19` pending, PlaceD separate. |

| 21 Dec 2026 | Authorize Stage `5` local synthetic development & resolve Task `5.1` design decisions (`A1–A4`) (**CONFIRMED**) | Project owner | Authorized Task `5.1` on isolated synthetic data (`placemd_dev`/`placemd_test`). Decisions: **A1** implement full stack now; **A2** hide peer lists/outcomes/notices/confidential contacts for dual-role self-participants (`Q13` safety); **A3** optional `workMode`, >=1 recruiter email/phone before publish, 3-state compensation (`NOT_SET`/`UNDISCLOSED`/`DISCLOSED` incl. `0.00`) by `job_type` with manual-eligibility advisory for undisclosed FTE; **A4** omit `recruitmentCategory`, store tentative steps as informational notes. `Q01–Q19` remain `PENDING CONFIRMATION`; PlaceD separate; production **NOT READY**. |
| 22 Dec 2026 | Adopt 10 standing engineering requirements for all remaining tasks (**CONFIRMED**) | Project owner | Recorded in [AGENTS.md](AGENTS.md) §5, [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) §9 (incl. future policy-management contract & existing-task mapping across `5.2–9.4` + `D.1–D.4`), and Section 8 above. Documentation only — no code changes, no premature policy engine, no redesign of approved Stages `0–4`, PlaceD remains separate, `Q01–Q19` remain pending, and Task `5.1` remains `READY FOR REVIEW` (`20/40`, `50.0%`). |
| 22 Dec 2026 | Accept Task `5.1 — Prepare a drive` & authorize local checkpoint (**CONFIRMED**) | Project owner | Accepted upon completing final 4-point verification (historical/downgraded PDF auth + confidentiality leak fix in `buildDriveDetail` hiding `INTERNAL_ONLY` audit/revision metadata and peer `existingApplicationsCount` for dual-role self-participants; reopening an actually expired `PUBLISHED_OPEN` window with an existing application; zero auto-invite/eligibility bypass on publish; full 10-endpoint COI sweep). Progress updated to **`21/40` (`52.5%`)**, Stage `5` `1/4`; local tag `v0.5.1-task-5-1-complete` (no remote push). `Q01–Q19` (incl. `Q14`), `U-01`–`U-04`, `8.2`, `RA-06`, and dev-only `GHSA-67mh-4wv8-2f99` stay open. `5.2` unstarted pending plan approval. |

Record new decisions here with their basis and affected tasks. Keep earlier decisions when a later one supersedes them.

## 14. Master progress tracker

The detailed task rows below are authoritative for project progress. Update the summary above and Section 15 from these rows. Use the evidence column for a short reference to the result, review, blocker or recorded acceptance.

| Stage | Milestone | Accepted | Status |
|---|---|---:|---|
| 0 | Scope and decisions | 4/4 | COMPLETED |
| 1 | Excel and PlaceD boundary | 4/4 | COMPLETED |
| 2 | Test workflows before coding | 4/4 | COMPLETED |
| 3 | Technical foundation | 4/4 | COMPLETED |
| 4 | Identity and records | 4/4 | COMPLETED |
| 5 | Drive setup and invitations | 1/4 | IN PROGRESS (`5.1` `COMPLETED`; `5.2a` `COMPLETED`, `5.2b` `READY FOR REVIEW`) |
| 6 | Applications and export | 0/4 | NOT STARTED |
| 7 | Rounds and offers | 0/4 | NOT STARTED |
| 8 | Officer demonstration | 0/4 | NOT STARTED |
| 9 | One-drive pilot | 0/4 | NOT STARTED |
| **Portal total** | **10 stages** | **21/40** | **IN PROGRESS** |

### Stage 0 — Scope and decisions

| Task | Deliverable | Status | Evidence or blocker |
|---|---|---|---|
| `0.1` | Map one placement drive | COMPLETED | Accepted 18 Dec 2026 (subject to `0.2` refinements); 18-step workflow, RBAC matrix, and 12-student / 8-applicant scenario |
| `0.2` | Record the project brief | COMPLETED | Accepted 18 Dec 2026; reconciled [MASTER_DEVELOPMENT_PLAN.md](MASTER_DEVELOPMENT_PLAN.md) (`Q01–Q19`, refinements 1–11, demo defaults, Section 11 3-round demo) and [AGENTS.md](AGENTS.md) |
| `0.3` | Define roles and states | COMPLETED | Accepted 18 Dec 2026; [docs/WORKFLOWS.md](docs/WORKFLOWS.md) with RBAC, dual-role/conflict/bulk guardrails, 8 state tables, and Scenarios A–D |
| `0.4` | Design the rehearsal | COMPLETED | Accepted 18 Dec 2026; [docs/DEMO_CASES.md](docs/DEMO_CASES.md) (`E01–E11`, canonical `USR-S11`, channel-level counts, isolated fixtures) |

### Stage 1 — Excel and PlaceD boundary

| Task | Deliverable | Status | Evidence or blocker |
|---|---|---|---|
| `1.1` | Map fields and ownership | COMPLETED | Accepted 18 Dec 2026; [docs/PLACED_HANDOFF.md](docs/PLACED_HANDOFF.md) §§1–4 (34 workbook headers, 3-way boundary, 4 job types + pre-final PPO, raw `Min Elligible CTC`, `AllDB` matching, export allowlist) |
| `1.2` | Specify the eligibility input | COMPLETED | Accepted 18 Dec 2026; [docs/PLACED_HANDOFF.md](docs/PLACED_HANDOFF.md) §§5–8 (single-role Excel format, validation outcome matrix, preview/versioning/idempotency, conflict checks, synthetic Examples A–D) |
| `1.3` | Plan corrections and rechecks | COMPLETED | Accepted 18 Dec 2026; [docs/PLACED_HANDOFF.md](docs/PLACED_HANDOFF.md) §§9–13 (lifecycle revalidation, stale/pending register flags, post-deadline handling, concurrency/COI, synthetic Scenarios R01–R07) |
| `1.4` | Design the PlaceD handoff | COMPLETED | Accepted 18 Dec 2026; [docs/PLACED_HANDOFF.md](docs/PLACED_HANDOFF.md) §§14–19 (common v1/v2 `EligibilityHandoffRun`, data minimization, idempotent writebacks & missing-ack queue, manual vs API, synthetic H01–H05) |

### Stage 2 — Test workflows before coding

| Task | Deliverable | Status | Evidence or blocker |
|---|---|---|---|
| `2.1` | Sketch the student experience | COMPLETED | Accepted 18 Dec 2026 (Concept 3 — Civic Clarity selected across all roles; detailed accessibility/screen validation retained for `2.4` & `8.2`) |
| `2.2` | Sketch the coordinator experience | COMPLETED | Accepted 18 Dec 2026; [docs/DESIGN_CONCEPTS.md](docs/DESIGN_CONCEPTS.md) §5 + Civic Clarity Coordinator/Admin mockups (`coord_view1–7.png`) |
| `2.3` | Prototype the hardest interactions | COMPLETED | Accepted 18 Dec 2026; [prototype/index.html](prototype/index.html) (`Variation A — Civic Crest Hero` refined & verified; all workflows intact) + [docs/DESIGN_CONCEPTS.md](docs/DESIGN_CONCEPTS.md) §6 |
| `2.4` | Review with users | COMPLETED | Accepted 19 Dec 2026; [docs/USER_REVIEW.md](docs/USER_REVIEW.md) (`F1–F5` resolved & verified across desktop/mobile/tablet). **Tracked open:** real human participant sessions (`U-01`–`U-04`) and formal accessibility verification (`3.4`, `8.2` — no WCAG claim). |

### Stage 3 — Technical foundation

| Task | Deliverable | Status | Evidence or blocker |
|---|---|---|---|
| `3.1` | Choose the architecture | COMPLETED | Accepted 19 Dec 2026; [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) (incl. `timestamptz` + `clock_timestamp()`, `pg-boss` `migrate: false` least-privilege roles, `ON CONFLICT DO NOTHING`/savepoint idempotency) |
| `3.2` | Scaffold the project | COMPLETED | Accepted 19 Dec 2026; pinned `pnpm@12.30.1` monorepo, zero `minimumReleaseAgeExclude` exceptions, Docker `postgres:18-alpine` (`127.0.0.1:5433`) + `mailpit` (`1025`/`8025`), `01-roles.sql`, Node `24.18.0` baseline, `build`/`typecheck`/`lint`/`test` (`12/12`), `200`/`503` readiness, `worker --check`, `task_3_2_web_connected.png`. |
| `3.3` | Create the data foundation | COMPLETED | Accepted 19 Dec 2026 (`15/40`); PostgreSQL 18 + Drizzle ORM (`34` domain tables, `3` views, `13` `pgboss` tables, `3` queues), migrations `0000`–`0005` incl. finalized `roster_revisions` one-way lock & `roster_revision_members` insert guard + deferred count assertion, immutability & anti-self-action triggers, `REVOKE FROM PUBLIC` trigger ACLs, fail-closed `pnpm test:integration` (`9/9` on fresh `placemd_test`, `placemd_dev` forward upgrade clean), [docs/DATABASE.md](docs/DATABASE.md). |
| `3.4` | Build the shared interface | COMPLETED | Accepted 19 Dec 2026 (`16/40`, Stage 3 closed `4/4`). Civic Clarity+ tokens ([index.css](apps/web/src/index.css), `color-scheme: light`), local assets, Radix/`shadcn/ui` primitives, document-scroll `DataTable` (zero nested scroll, pinned sticky `<thead>`, `#0D4A4E` density toggle), [PortalShell](apps/web/src/components/layout/portal-shell.tsx), Coordinator clickable strip & round context, Student schedule/notices, Admin priority-and-age queue, strict semantic status taxonomy, `ConfirmDialog` `returnFocusRef`, framed Variation A [LoginPage](apps/web/src/pages/login-page.tsx) (`#E2E8F0`, `56px` desktop frame, `"Need help signing in?"`), tree-shaken `/__dev/components`, [docs/UI_FOUNDATION.md](docs/UI_FOUNDATION.md). Human testing (`U-01`–`U-04`) & formal AT/contrast audit (`8.2`) remain open (no WCAG claim). |

### Stage 4 — Identity and records

| Task | Deliverable | Status | Evidence or blocker |
|---|---|---|---|
| `4.1` | Enforce access | COMPLETED | Accepted 19 Dec 2026 (`17/40`, `42.5%`). Deny-by-default `AccessGuard`, `AuthorizationService`, `SessionService` (atomic token rotation + `409 SESSION_ROTATED` race guard, `__Host-`/`Secure` cookies, HMAC CSRF + `Origin`/`Referer`), triple-locked dev auth, claim-shape-only OIDC helpers (`Q09` open), `.private-sourcemaps/` + `verify:artifacts`, fail-closed `test:security` in CI, [docs/ACCESS_CONTROL.md](docs/ACCESS_CONTROL.md), permanent LPA/`INR/month` utility ([compensation.ts](apps/web/src/lib/compensation.ts)), zero-shift Login help popover (`t41_*.png`). `27/27` unit, `9/9` DB integration, `6/6` HTTP security, `0` prod vulns. |
| `4.2` | Register for a season | COMPLETED | Accepted 19 Dec 2026 (`18/40`, `45.0%`). Migrations `0006`–`0007` (unique receipt, `(season_id, key)` idempotency, immutable `registration_receipt_snapshot` with `permanentAddressProvided` bool, `guard_season_membership_registration()` `55000` trigger), `RegistrationsModule` (`no-store`/`Vary: Cookie`, server-side ack, provisional `VERIFIED_ACTIVE`/`PENDING_VERIFY` gate pending `Q03`/`Q12`), `StudentRegistrationPage` + clean print receipt (`t42r_*.png`). `32/32` unit/RTL, `9/9` PG 18 integration, `10/10` HTTP security, `verify:artifacts` pass. |
| `4.3` | Review the student record | COMPLETED | Accepted 20 Dec 2026 (`19/40`, `47.5%`). Individual academic/contact corrections implemented (`0008`–`0009` + midpoint audit `0011`–`0012` stale recovery, scale fidelity, contact revision sync). Bulk verified academic register sync is **explicitly deferred to `5.2`** (distinct from eligibility roster imports); `Q02`/`Q03` remain open. |
| `4.4` | Manage resume links | COMPLETED | Accepted 20 Dec 2026 (Stage `4` closed `4/4`; overall `20/40`, `50.0%`). Migration `0010` (`app.resume_link_versions`, `35`th domain table, append-only `prevent_mutation()`), [resumes.ts](packages/contracts/src/resumes.ts) (`validateSafeHttpsResumeUrl()`, honest link classification, unsaved `previewAdvisory`), `ResumesModule` (`GET/PUT /api/resumes/seasons/:seasonId/me`, `no-store`/`Vary: Cookie`, zero server-side URL fetch, optimistic `expectedVersion`, `SAVEPOINT` idempotency, redacted audit), `RegistrationsService` version sync, [StudentResumesPage](apps/web/src/pages/student-resumes-page.tsx) & unified [student-nav.ts](apps/web/src/components/layout/student-nav.ts) (`App Version`/`App v1`, `Backfilled Record`/`Backfill date`, `Current link recorded:`, unsaved preview wording, deduplicated inline error), `43/43` unit/RTL, `9/9` PG 18 integration (prior baseline; schema unchanged during final polish), `18/18` HTTP security (`4/4` files incl. cross-endpoint draft/submit concurrency & clear-after-reg receipt/snapshot checks), `verify:artifacts` pass, 12 anonymized screenshots in `screenshots/stage-04/task-4.4/`. `Q14`/`Q16` remain open; Stage `5` not started. |

### Stage 5 — Drive setup and invitations

| Task | Deliverable | Status | Evidence or blocker |
|---|---|---|---|
| `5.1` | Prepare a drive | COMPLETED | Accepted 22 Dec 2026 (`21/40`, `52.5%`; Stage `5` `1/4`). Migrations `0014`–`0017` (`41` domain tables, `grants.ts` synced, `drizzle-kit` zero drift), direct PDF JD upload/replace/preview/download (`local-storage/`, `> 10 MiB` & CRLF hardening, historical/downgraded/archived `INTERNAL_ONLY` auth & zero `activity`/`roleRevisions` leak), equal `FULL_COORDINATOR` management (legacy `USR-C03` `VIEW_ONLY` preserved; `USR-C04` added), 3-way status triad, common/extended/reopened deadlines (incl. actually expired `PUBLISHED_OPEN` window preserving existing applications), zero auto-invite/eligibility bypass on publish, full COI endpoint sweep & hidden peer `existingApplicationsCount`, compact expandable UI, separated Danger Zones, scrolling `TabsList`, queued vs dispatched copy, and `application_reconfirmations` foundation. Verified: `build`/`typecheck`/`lint` (`0`), `verify:artifacts` (`54` files, `0` maps/leaks), `79/79` unit/RTL, `13/13` PG 18 integration, `35/35` HTTP security (`5/5` suites), live 14-step **Kestrel Robotics** walkthrough, and `16` inspected screenshots (`rev-01`–`rev-16`, `CONSOLE_ERRORS=[]`). Local tag `v0.5.1-task-5-1-complete`. **Open:** `Q01–Q19`, `U-01`–`U-04`, `8.2`, `RA-06`, dev-only `GHSA-67mh-4wv8-2f99`. |
| `5.2` | Import and review eligibility | IN PROGRESS *(5.2a COMPLETED; 5.2b READY FOR REVIEW — remediation candidate)* | Sequential split approved (22 Dec 2026, 40-task denominator preserved; **`21/40`, `52.5%` unchanged** pending `5.2b` acceptance). **`5.2a`** **`COMPLETED`** (commit `9241da9`, tag `v0.5.2a-eligibility-import-complete`, preserved intact). Original audit candidate **`v0.5.2-audit-candidate`** (`e4faa6c`) returned `FAIL` (`18` findings: `7 HIGH`, `8 MEDIUM`, `3 LOW`). **`5.2b` Remediation Candidate (`v0.5.2-remediation-candidate`)** **`READY FOR REVIEW`** (pending independent retest; **NOT final `5.2` acceptance**): addresses `A01–A18` per [TASK_5_2_AUDIT_REMEDIATION_REPORT.md](TASK_5_2_AUDIT_REMEDIATION_REPORT.md), migration `0020` (forward-upgraded cleanly on `placemd_dev` with `trg_register_sync_entries_immutable` disable/enable around backfill; `5/5` stale rows typed; `30` historical `register_sync_entries` intact; all 3 guards `tgenabled='O'`), strict duplicate/sparse-col `256` Excel rejection, stale-source override & reason, per-member hold preservation + `isNoChanges` hold-revalidation fix, immutable run counts, `academic_change_seq`, `affectedRolesHash`, read-only `compareRevisions` redaction, global `placement_seasons FOR UPDATE` lock order across `E`/`S`/`R`, direct-by-ID confirm/replay, `Needs Revalidation` badges/chips/filter, DB composite FK & triggers, `A13` job-ID diff assertions, chunked report export with row reconciliation, `ACADEMIC_VALIDATION_BOUNDS`, and `A18` UI request-sequence guards. Verified: `build`/`typecheck`/`lint` (`0`), `verify:artifacts` (`54` files, `0` maps/leaks), `pnpm audit --prod` (`0`), **`96/96`** unit/RTL, **`13/13`** PG 18 integration (`placemd_test`), **`52/52`** HTTP security (`8/8` suites incl. `audit-5-2-regressions-http` **`7/7`** + `access-http` `11/11` in combined `A13` run), live `api=200 web=200 mailpit=200`, and 2 inspected desktop screenshots (`0` console errors, `0` overflow). |
| `5.3` | Resolve eligibility requests | NOT STARTED | — |
| `5.4` | Publish targeted invitations | NOT STARTED | — |

### Stage 6 — Applications and export

| Task | Deliverable | Status | Evidence or blocker |
|---|---|---|---|
| `6.1` | Show opportunities and deadlines | NOT STARTED | — |
| `6.2` | Submit once with the right link | NOT STARTED | — |
| `6.3` | Ask only role-specific questions | NOT STARTED | — |
| `6.4` | Close and export | NOT STARTED | — |

### Stage 7 — Rounds and offers

| Task | Deliverable | Status | Evidence or blocker |
|---|---|---|---|
| `7.1` | Configure rounds and import outcomes | NOT STARTED | — |
| `7.2` | Publish results and collect decisions | NOT STARTED | — |
| `7.3` | Handle changes and reminders | NOT STARTED | — |
| `7.4` | Record outcomes and offers | NOT STARTED | — |

### Stage 8 — Officer demonstration

| Task | Deliverable | Status | Evidence or blocker |
|---|---|---|---|
| `8.1` | Run the full scenario | NOT STARTED | — |
| `8.2` | Check usability and accessibility | NOT STARTED | — |
| `8.3` | Rehearse failure and recovery | NOT STARTED | Includes deferred `RA-06` logout audit durability outbox/reconciliation design & rehearsal. |
| `8.4` | Prepare the T&P Officer demo | NOT STARTED | — |

### Stage 9 — One-drive pilot

| Task | Deliverable | Status | Evidence or blocker |
|---|---|---|---|
| `9.1` | Set pilot boundaries | NOT STARTED | — |
| `9.2` | Connect approved services | NOT STARTED | Includes deferred `RA-06` logout audit durability production requirement before live pilot. |
| `9.3` | Run a shadow comparison | NOT STARTED | — |
| `9.4` | Pilot and evaluate | NOT STARTED | — |

### Dependency references — PlaceD external milestones

> Authoritative status for PlaceD tasks (`D.1–D.4`) is maintained exclusively in PlaceD's independent master development plan inside its separate workspace. The rows below record only this portal's integration dependencies.

| Dependency | External deliverable | Portal integration relevance | Checkpoint |
|---|---|---|---|
| `D.1` | Policy decisions | Defines stipend/CTC/PPO/equality rules consumed via handoff | Before `1.4` / `D.4` |
| `D.2` | Reference cases | Validates synthetic rosters against reviewed policy table | Before `D.4` |
| `D.3` | Decision engine | Produces reviewed eligibility outputs without duplicating rules in portal | Before `D.4` |
| `D.4` | Shadow handoff | Supplies verified eligibility Excel / writeback boundary for shadow comparison | Before PlaceD integration milestone |

## 15. Immediate next step

| Handover item | Current record |
|---|---|
| Last accepted work | **5.2a — Eligibility Roster Import & PlaceD Handoff** (`COMPLETED`, 22 Dec 2026; local tag `v0.5.2a-eligibility-import-complete`; overall accepted **`21/40`, `52.5%`** preserved pending `5.2b`) |
| Active work | **Task `5.2b` — Bulk Verified Academic Register Sync (`PM-14`)** (`READY FOR REVIEW`, remediation-candidate tag `v0.5.2-remediation-candidate`; [TASK_5_2_AUDIT_REMEDIATION_REPORT.md](TASK_5_2_AUDIT_REMEDIATION_REPORT.md); `5.3` `NOT STARTED`) |
| Next assignment | Independent retest of Task `5.2` remediation (`A01–A18`) and project owner review/acceptance to close **`5.2`** at `22/40` (`55.0%`) (do **not** mark `5.2` complete or begin **`5.3`** until accepted) |
| Expected output | Independent retest report referencing `v0.5.2-remediation-candidate` and [TASK_5_2_AUDIT_REMEDIATION_REPORT.md](TASK_5_2_AUDIT_REMEDIATION_REPORT.md), plus owner acceptance/feedback on `/admin/register-sync` (`USR-ADM01`) and Northstar `Eligibility` (`Needs Revalidation`) on `placemd_dev` (`127.0.0.1:5173`). |
| Stop point | Hold with `5.2a` `COMPLETED` (`v0.5.2a-eligibility-import-complete`), `v0.5.2-audit-candidate` preserved, **`5.2b` `READY FOR REVIEW`** (`v0.5.2-remediation-candidate`, NOT final `5.2` acceptance), **`21/40` (`52.5%`)**, and `5.3` unstarted. Do not push remotely or claim production readiness. |
| Evidence needed | Explicit acceptance of **`5.2b`** (to close `5.2` at `22/40`, `55.0%`). Open items preserved: `RA-06` (`8.3`/`9.2`), `Q01–Q19` (incl. `Q02`, `Q03`, `Q09`, `Q11`, `Q14`), `U-01`–`U-04`, `8.2` AT/contrast audit, and dev-only `GHSA-67mh-4wv8-2f99`. |

### Progress history

| Date | Task | Change | Evidence or next action |
|---|---|---|---|
| 18 Dec 2026 | Baseline | Master plan drafted | No implementation or task acceptance inferred. Next assignment is 0.1. |
| 18 Dec 2026 | `0.1` | `COMPLETED` | Task 0.1 accepted subject to 0.2 corrections; 18-step workflow and 12-student / 8-applicant scenario mapped. |
| 18 Dec 2026 | `0.2` | `READY FOR REVIEW` | Reconciled `MASTER_DEVELOPMENT_PLAN.md` (`Q01–Q19`, refinements 1–11, demo defaults, 3-round demo) and created `AGENTS.md`. Awaiting review. |
| 18 Dec 2026 | `0.2` | `COMPLETED` | Accepted by Ranjeet on 18 Dec 2026. |
| 18 Dec 2026 | `0.3` | `READY FOR REVIEW` | Created `docs/WORKFLOWS.md` and synchronized `MASTER_DEVELOPMENT_PLAN.md` (`2/40`). Awaiting review. |
| 18 Dec 2026 | `0.3` | `READY FOR REVIEW` (Revised) | Revised `docs/WORKFLOWS.md` to address 7 review findings and verified with concrete Scenarios A–D. |
| 18 Dec 2026 | `0.3` | `COMPLETED` | Accepted by Ranjeet on 18 Dec 2026. |
| 18 Dec 2026 | `0.4` | `READY FOR REVIEW` | Created `docs/DEMO_CASES.md` and synchronized `MASTER_DEVELOPMENT_PLAN.md` (`3/40`). Awaiting review. |
| 18 Dec 2026 | Stage 0 | `READY FOR REVIEW` (Revised) | Applied Stage 0 final documentation corrections across `docs/WORKFLOWS.md` and `docs/DEMO_CASES.md` (`E01–E11`, canonical `USR-S11`, channel counts, final-round confirm, amendment revalidation, delayed qualification). |
| 18 Dec 2026 | `0.4` / Stage 0 | `COMPLETED` | Task 0.4 accepted and Stage 0 completed (`4/4`) on 18 Dec 2026. |
| 18 Dec 2026 | `1.1` | `READY FOR REVIEW` | Created `docs/PLACED_HANDOFF.md` and synchronized `MASTER_DEVELOPMENT_PLAN.md` (`4/40`, 1 of 10 stages completed). Awaiting review. |
| 18 Dec 2026 | `1.1` & Stage 2 UX | `READY FOR REVIEW` (Revised) | Revised `docs/PLACED_HANDOFF.md` per 5 review points and recorded Stage 2 institutional UI/UX direction in `MASTER_DEVELOPMENT_PLAN.md` (`4/40`, `1.2` not started). |
| 18 Dec 2026 | `1.1` | `COMPLETED` | Accepted by Ranjeet on 18 Dec 2026. |
| 18 Dec 2026 | `1.2` | `READY FOR REVIEW` | Extended `docs/PLACED_HANDOFF.md` (§§5–8) and synchronized `MASTER_DEVELOPMENT_PLAN.md` (`5/40`). Awaiting review. |
| 18 Dec 2026 | `1.2` | `COMPLETED` | Accepted by Ranjeet on 18 Dec 2026. |
| 18 Dec 2026 | `1.3` | `READY FOR REVIEW` | Extended `docs/PLACED_HANDOFF.md` (§§9–13) and synchronized `MASTER_DEVELOPMENT_PLAN.md` (`6/40`). Awaiting review. |
| 18 Dec 2026 | `1.3` | `COMPLETED` | Accepted by Ranjeet on 18 Dec 2026. |
| 18 Dec 2026 | `1.4` | `READY FOR REVIEW` | Extended `docs/PLACED_HANDOFF.md` (§§14–19) and synchronized `MASTER_DEVELOPMENT_PLAN.md` (`7/40`). Awaiting review. |
| 18 Dec 2026 | `1.4` / Stage 1 | `COMPLETED` | Task 1.4 accepted and Stage 1 completed (`4/4`) on 18 Dec 2026. |
| 18 Dec 2026 | `2.1` | `READY FOR REVIEW` | Created `docs/DESIGN_CONCEPTS.md`, 3 interactive HTML mockup boards, 9 Desktop/Mobile PNGs, and visual review artifact (`8/40`, 2 of 10 stages completed). Awaiting visual selection. |
| 18 Dec 2026 | `2.1` | `COMPLETED` | Accepted by Ranjeet on 18 Dec 2026; **Concept 3 — Civic Clarity** selected across Student, Coordinator & Admin interfaces. |
| 18 Dec 2026 | `2.2` | `READY FOR REVIEW` | Created interactive `coordinator_civic_clarity.html`, 3 unclipped PNGs (`task_2_2_coordinator_design.md`), and updated `docs/DESIGN_CONCEPTS.md` (`9/40`). Awaiting review. |
| 18 Dec 2026 | `2.2` | `READY FOR REVIEW` (Verified) | Updated `coordinator_civic_clarity.html` & `coord_view1–7.png` across all 9 verification points (role separation, bulk actions, message previews+confirm, stacked mobile cards, loading/success/failure/empty/confirm states). |
| 18 Dec 2026 | `2.2` | `COMPLETED` | Accepted by Ranjeet on 18 Dec 2026; institute logo rules and plain-copy refinements recorded. |
| 18 Dec 2026 | `2.3` | `READY FOR REVIEW` | Built disposable synthetic prototype in `prototype/` (`index.html`, `styles.css`, `app.js`, light-backed logo slot) + `task_2_3_prototype.md` (`10/40`). Awaiting review. |
| 18 Dec 2026 | `2.3` | `READY FOR REVIEW` (Revised) | Incorporated local NIT Delhi logo (`prototype/assets/nitd-logo.png`, `nitd-logo-white.svg`) across Login/Student/Coordinator/Admin, removed placeholder SVG, polished responsive Login layout, wired local `campus-photo.jpg` slot (awaiting campus photo delivery), and verified via desktop/mobile screenshots (`10/40`). |
| 18 Dec 2026 | `2.3` | `READY FOR REVIEW` (Signature Login A & B) | Incorporated `prototype/assets/admin_block_building.png` full-bleed into two `55/45` Civic Clarity login variations (`Variation A: Civic Crest Hero` and `Variation B: Institutional Split Canvas`) with single institutional sign-in CTA, zero promo cards/jargon, and desktop/mobile screenshots (`10/40`). |
| 18 Dec 2026 | `2.3` | `COMPLETED` | Accepted by Ranjeet on 18 Dec 2026 with **Variation A — Civic Crest Hero** approved and refined (`Administrative Building · NIT Delhi, New Delhi`, `Placement Portal`, larger `78px`/`60px` crest, centered photo framing, restrained teal overlay, verified workflows). |
| 18 Dec 2026 | `2.4` | `READY FOR REVIEW` | Created [docs/USER_REVIEW.md](docs/USER_REVIEW.md) + `task_2_4_user_review.md` with 5-task headless Chrome Agent Review (`1360x860` & `375x812`), friction/fixes (`F1–F5`), unresolved usability items (`3.4`/`8.2`), and blank participant observation table (`11/40`). Awaiting review. |
| 19 Dec 2026 | `2.4` | `READY FOR REVIEW` (`F1–F5` Resolved) | Resolved `F1–F5` in `prototype/` (`index.html`, `styles.css`, `app.js`) preserving Variation A Login & Civic Clarity; verified across Desktop (`1360x820`), Mobile (`375x812`), and Tablet (`768x1024`) with before/after screenshots; recorded outcomes in [docs/USER_REVIEW.md](docs/USER_REVIEW.md) (no WCAG claim, real participant rows blank, `11/40`). |
| 19 Dec 2026 | `2.4` / Stage 2 & `AGENTS.md` | `COMPLETED` | Accepted by Ranjeet on 19 Dec 2026 (Stage 2 closed `4/4`, `12/40`). Added permanent `UI/UX Excellence` section to [AGENTS.md](AGENTS.md); retained human participant testing and formal accessibility verification as open tracked requirements (`3.4`, `8.2`). |
| 19 Dec 2026 | `3.1` | `READY FOR REVIEW` | Authored [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) (`PROPOSED` decision proposal only; zero scaffolding/installs; `Q01–Q19` left open). Evaluated NestJS 11 + Fastify 5 vs. Fastify vs. Django 5.2 LTS, Drizzle ORM vs. Prisma 7 vs. Kysely, `pg-boss` vs. Graphile/BullMQ/Procrastinate, React 19/Radix/Base UI/React Aria, `openid-client` v6 vs. Better Auth, hardened Excel pipeline (late-2026 CVEs), 8 failure cases, reversal triggers, and pilot evidence (`12/40`). Awaiting review. |
| 19 Dec 2026 | `3.1` | `READY FOR REVIEW` (Revised) | Revised [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) per 8 independent review findings (NestJS `11.2.x` vs `12.7.x`/`NodeAdapter`, Prisma `7.4+` `partialIndexes` recalculated to `4.410`, post-lock `clock_timestamp()` cutoff + lock-wait test, `pg_dump` vs `pg_basebackup`+WAL PITR, `(iss, sub)` OIDC binding + provider rules, atomic notification claims/payload hash/cancellation races, exact Excel CVEs & patched pins, 4 least-privilege PG roles; scores labeled engineering judgments; `12/40`). |
| 19 Dec 2026 | `3.1` | `COMPLETED` | Accepted by Ranjeet on 19 Dec 2026 with final technical adjustments (`timestamptz` direct `clock_timestamp()`, `pg-boss` `migrate: false` & `pgboss.bam` restrictions, `ON CONFLICT DO NOTHING`/savepoint idempotency) recorded in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) (`13/40`). |
| 19 Dec 2026 | `3.2` | `READY FOR REVIEW` | Scaffolded pinned `pnpm@12.30.1` monorepo (`apps/api`, `apps/worker`, `apps/web`, `packages/contracts`, `packages/db`), `docker-compose.yml` (`postgres:18-alpine` + `mailpit`), `01-roles.sql`, `.env.example`, CI workflow, `.gitignore`, and Windows [README.md](README.md). Verified `build`, `typecheck`, `lint`, `test` (`10/10`), `worker --check`, fail-closed prod guard, `/api/health/live` & `/api/health/ready`, and live Web-to-API shell screenshot (`task_3_2_web_shell.png`). Blockers/notes: Docker Desktop absent locally (container start untested); 2 transitive deprecations from `drizzle-kit` (`@esbuild-kit/*`); `prototype/` untouched (`13/40`). |
| 19 Dec 2026 | `3.2` | `READY FOR REVIEW` (Final Docker Verification) | Started Docker Compose `postgres:18-alpine` (`18.7`, host `127.0.0.1:5433`, PG 19 on `5432` untouched) and `axllent/mailpit:v1.27` (`1025`/`8025`); verified `01-roles.sql` roles (`NOSUPERUSER`/`NOBYPASSRLS`), schema ownership, `scram-sha-256` rejection (`28P01`), DDL denial (`42501`) for runtime/audit roles, and `portal_migrator` DDL access; updated `/api/health/ready` to return HTTP `503` when degraded / `200` when ready; reconciled Node `24.18.0` baseline in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md); removed all `minimumReleaseAgeExclude` exceptions by pinning `@tanstack/react-query@5.108.7` and `react-hook-form@7.93.0` (`pnpm audit --prod`: `0`; `1` moderate dev-only `GHSA-67mh-4wv8-2f99` & `2` `@esbuild-kit/*` deprecations via `drizzle-kit`); re-passed `build`, `typecheck`, `lint`, `test` (`12/12`), `worker --check` (`ok=true`), fail-closed prod guard, live Vite proxy + connected screenshot (`task_3_2_web_connected.png`). Updated [README.md](README.md); `prototype/` untouched (`13/40`). |
| 19 Dec 2026 | `3.2` | `COMPLETED` | Accepted by Ranjeet on 19 Dec 2026 (`14/40`, `35.0%`). Dev-only `GHSA-67mh-4wv8-2f99` preserved in Section 12 risk register. |
| 19 Dec 2026 | `3.3` | `IN PROGRESS` | Started PostgreSQL 18 + Drizzle ORM data foundation implementation. |
| 19 Dec 2026 | `3.3` | `READY FOR REVIEW` | Delivered `app` schema (`33` domain tables + `3` views + `app.__drizzle_migrations`), `pgboss` (`13` tables, `3` queues), migrations `0000`–`0001`, immutability & anti-self-action triggers, least-privilege grants (`pgboss.bam` read-only, column-level `pgboss.version`, `reindex: false`), fail-closed synthetic seed, and [docs/DATABASE.md](docs/DATABASE.md). Verified `build`/`typecheck`/`lint`, `21/21` tests (`7` live PG 18 integration tests on fresh `placemd_test`), `placemd_dev` double-migrate/double-seed (`14` users, `12` memberships, `2` drives, `3` roles, `3` rounds), `worker --check`, PG 19 (`5432`) & `prototype/` untouched (`14/40`). Awaiting review. |
| 19 Dec 2026 | `3.3` | `READY FOR REVIEW` (Integrity & Security Verification) | Completed 8-point audit: added immutable `roster_revision_members` (`34`th domain table), published `completed_round_results` tamper guard (`0003`), cross-record composite FKs (`0002`), score-scale/`NaN`/state `CHECK`s, `REVOKE FROM PUBLIC` trigger ACLs, fail-closed `test:integration` runner + PG 18 CI service container, and synced [docs/DATABASE.md](docs/DATABASE.md) ERD. Verified `build`/`typecheck`/`lint`, `fail_closed_integration_exit=1`, `14/14` unit + `9/9` live PG 18 integration tests on fresh `placemd_test`, in-place forward upgrade on `placemd_dev` (`0002`–`0003`, `35` `app` tables + `3` views + `13` `pgboss` tables), `worker --check`, PG 19 & `prototype/` untouched (`14/40`). |
| 19 Dec 2026 | `3.3` | `COMPLETED` | Added finalized `roster_revisions` insert guard (`0004`–`0005`: one-way `is_finalized`, advisory-locked `BEFORE INSERT` guard, deferred commit-time count/finalization assertion), verified `9/9` live PG 18 integration tests on fresh `placemd_test` + forward upgrade on `placemd_dev` (`15/40`, `37.5%`). Accepted by Ranjeet. |
| 19 Dec 2026 | `3.4` | `IN PROGRESS` | Started shared UI design system, reusable Radix UI primitives, responsive role shells, Variation A login preview, and isolated dev component showcase. |
| 19 Dec 2026 | `3.4` | `READY FOR REVIEW` | Built Civic Clarity+ tokens, Radix UI/`shadcn/ui` primitives, responsive `DataTable`, Student/Coordinator/Admin `PortalShell`, Variation A `LoginPage`, tree-shaken `/__dev/components` showcase (`0` prod-bundle hits), and `6/6` RTL tests. Polished tablet card breakpoint (`< 1024px`), uniform table headers, `"All branches"` trigger width, and sticky sidebar rail offset. Verified `0` horizontal overflow at `320px`/`375px`/`768px`/`1440px`/`200%` zoom + `12` real Chrome screenshots (`t34_*.png`); `pnpm audit --prod` `0` vulns; `prototype/` & DB foundation untouched (`15/40`). No WCAG claim; Stage 4 not started. |
| 19 Dec 2026 | `3.4` | `READY FOR REVIEW` (Refinements Verified) | Completed live `/browser` audit + 8 focused refinements: separated Coordinator global nav from drive tabs, added `DataTable` search `id`/`name`, density toggle, sticky header, selection scope, singular/plural counts, filter-aware reset, chronological Admin sort, and `< 1024px` select-all/sort controls; moved `Hide Urgent Strip` into dev-only bar; removed bare `[` shortcut; replaced jargon (`Pending Review`, `Pending Acknowledgement`, `Delivery Needs Verification`, `verify email dispatch status before retrying`); fixed `ConfirmDialog` `Escape` focus return, `TabsList` 1px vertical scrollbar, dynamic `--shell-top-offset`, scrim contrast, and Student notice count parity; expanded UI Gallery + added [docs/UI_FOUNDATION.md](docs/UI_FOUNDATION.md) inventory & server-side pagination spec. Verified: `build`/`typecheck`/`lint`, `20/20` tests (`7/7` web), `pnpm audit --prod` (`0` vulns), `runtime_bundle_dev_showcase_hits=0` (note: sourcemap `.js.map` retains dev-branch source; do not serve sourcemaps publicly), Chrome CDP reflow (`0` overflow at `320px`/`375px`/`768px`/`1440px`/`200%` zoom, `0` console issues), refreshed `t34_*.png`. No WCAG claim; `3.4` held at `READY FOR REVIEW`; Stage 4 not started (`15/40`). |
| 19 Dec 2026 | `3.4` | `READY FOR REVIEW` (Login Outer Frame) | Refined [login-page.tsx](apps/web/src/pages/login-page.tsx) outer framing only: centered `55/45` card (`max-w-[1328px]`, `10px` radius, minimal `#CBD5E1` border) on `#E2E8F0` canvas with responsive padding (`12px` mobile, `24px` tablet, `48px` `lg`, `56px` `xl+`), preserving internal layout, NIT Delhi assets, campus caption, and footer. Verified `@placemd/web` `build`/`typecheck`/`lint`/`test` (`7/7`), `runtime_bundle_dev_showcase_hits=0`, and Chrome CDP renders (`0` horizontal & vertical overflow at `1920×1080`, `1440×900`, `1280×720`, `768×1024`, `375×812`; exact `56px` 4-side padding on desktop/laptop; `0` console issues). Updated [docs/UI_FOUNDATION.md](docs/UI_FOUNDATION.md); `3.4` held at `READY FOR REVIEW`; Stage 4 not started (`15/40`). |
| 19 Dec 2026 | `3.4` | `READY FOR REVIEW` (10-Point UX Audit) | Completed 10-point UI/UX refinement: diagnosed dark right-edge strip as OS `prefers-color-scheme: dark` scrollbar (`color-scheme: light` fixed); eliminated `DataTable` nested vertical scroll (`nestedScroll=false`, document scroll + sticky `<thead>` pinned `barBottom=44`/`thTop=44` at `1440×560`); compact Coordinator layout (breadcrumb slot, `h-14` top bar, responsive `Total`/`2×2` clickable summary strip, round context, observational `Draft Preview — Not Published` pill, proportional `tabular-nums` KPIs, `#0D4A4E` active density toggle); strict semantic status taxonomy reserving green for positive/completed outcomes (`Pending`=`neutral`, `Pending Acknowledgement`=`warning`, `Academic Correction`=`info`) with computed token contrast ratios (`5.93:1–19.43:1`); Student synthetic schedule + neutral policy note + urgency-ordered notices; Admin priority-and-age ordering (no SLA thresholds); gallery semantic swatches + simplified validation copy; restrained `"Need help signing in?"` `<details>` disclosure; inner `<nav aria-label>` landmark; synced [docs/UI_FOUNDATION.md](docs/UI_FOUNDATION.md). Verified: full `build`/`typecheck`/`lint`/`test` (`20/20`, `7/7` web), `pnpm audit --prod` (`0`), `runtime_bundle_dev_showcase_hits=0`, Chrome CDP (`0` console issues, `0` horizontal overflow, `Escape` focus return, `login_help_expanded`), refreshed `t34_*.png`. No WCAG claim; `3.4` held at `READY FOR REVIEW`; Stage 4 not started (`15/40`). |
| 19 Dec 2026 | `3.4` / Stage 3 | `COMPLETED` | Accepted by Ranjeet on 19 Dec 2026 (`16/40`, `40.0%`, Stage 3 closed `4/4`). Open items (`U-01`–`U-04`, `8.2` AT/contrast audit, `Q01–Q19`, dev-only `GHSA-67mh-4wv8-2f99`) retained. |
| 19 Dec 2026 | `4.1` | `IN PROGRESS` | Started Task `4.1 — Enforce access` (centralized deny-by-default RBAC, sessions, CSRF, dual-role/COI enforcement, guarded dev-only auth, live PG 18 & HTTP security tests). |
| 19 Dec 2026 | `4.1` | `READY FOR REVIEW` | Implemented deny-by-default `AccessGuard`, `AuthorizationService`, `SessionService`, `AuthController`, `AccessController`, `ApiExceptionFilter`, pure Google/Entra `(idp_issuer, idp_subject)` helpers, `packages/contracts/src/auth.ts` + `mode.ts`, `sourcemap: 'hidden'`, and [docs/ACCESS_CONTROL.md](docs/ACCESS_CONTROL.md). Verified: `build`/`typecheck`/`lint`, `24/24` unit tests, `5/5` live PG 18 (`portal_app`) + Fastify HTTP security tests on `placemd_test`, `pnpm audit --prod` (`0`), `sourceMappingURL_hits=0`, `runtime_dev_hits=0`. `Q09` SSO & `4.2` untouched (`16/40`, `40.0%`). |
| 19 Dec 2026 | `4.1` | `COMPLETED` | Accepted by Ranjeet on 19 Dec 2026 (`17/40`, `42.5%`). |
| 19 Dec 2026 | `4.2` | `IN PROGRESS` | Started Task `4.2 — Register for a season` (draft recovery, validation, review, receipt, idempotency, read-only institutional record protection, Civic Clarity+ UI). |
| 19 Dec 2026 | `4.2` | `COMPLETED` | Accepted by Ranjeet on 19 Dec 2026 following migration `0007` verification (`18/40`, `45.0%`); `Q03`/`Q12` kept open. |
| 19 Dec 2026 | `4.3` | `IN PROGRESS` | Started Task `4.3 — Review the student record` (academic/offer read-only view, correction requests, authorized Admin review queue, register writeback acknowledgement separation, Civic Clarity+ UIs). |
| 19 Dec 2026 | `4.3` | `READY FOR REVIEW` | Delivered `0008` hardening migration + trigger (`55000`/`42501`), shared field/scale/semester/evidence validators, `RecordsModule` (read-only academic/offer view, correction submit, conservative `ADMIN` review queue pending `Q02`, approval vs. monotonic writeback acknowledgement separation, zero auto-eligibility mutation, redacted audit), `StudentRecordsPage`, and `AdminCorrectionsPage` (fixed `isStaleSource` / `Before -> Requested` display on reconciled rows). Verified: `build`/`typecheck`/`lint`, `pnpm audit --prod` (`0`), `verify:artifacts` (`0` maps/leaks), `37/37` unit/RTL, `9/9` PG 18 integration, `13/13` HTTP security (`placemd_test`), `placemd_dev` upgraded (`0008`), Chrome CDP (`t43_*.png` desktop + mobile, `0` overflow, `0` console issues). Held at `READY FOR REVIEW` (`18/40`, `45.0%`); `4.4` not started. |
| 20 Dec 2026 | `4.3` | `READY FOR REVIEW` | Completed review refinements & integrity hardening: migration `0009` expanding `uq_academic_correction_active_field` to `IN ('SUBMITTED','APPROVED_PENDING_REGISTER_SYNC')`; hardened `acknowledgeWriteback` (binding, status, `payloadDelta`, `expectedRegisterRev` match, semester-level drift guard, earlier-semester `is_latest` preservation); plain institutional labels, singular/plural grammar (`1 role`, `1 year`), adaptive `PortalShell` mobile dock (hidden for `0–1` destination), balanced mobile KPI grid, single commit button hierarchy, flex-scrolling dialogs; verified parent `C:\Users\hp\Desktop\.git` (empty, unrelated — no nested repo created). Verified: `build`/`typecheck`/`lint`, `audit` (`0`), `verify:artifacts` pass, `38/38` unit/RTL, `9/9` PG 18 integration, `14/14` HTTP security, `placemd_dev` upgraded (`0009`), 10 screenshots under `screenshots/stage-04/task-4.3/`. Held at `READY FOR REVIEW` (`18/40`, `45.0%`); `4.4` not started. |
| 20 Dec 2026 | `4.3` | `COMPLETED` | Accepted by Ranjeet on 20 Dec 2026 following final `placemd_dev` local-review screenshots (`19/40`, `47.5%`). |
| 20 Dec 2026 | `4.4` | `READY FOR REVIEW` (Final Checks) | Completed 4-point final review polish without altering immutable `placemd_dev` history: separated `App Version` (`App v1`) from profile resume version numbers, added `Backfilled Record` / `Backfill date` & `Current link recorded:`, switched unsaved preview copy to `previewAdvisory` (`not saved yet`), updated future fresh seeds in `seed-local-review-demo.ts` to use `clock_timestamp()` & S01 `v1` URL, tightened clear-after-registration/clear-with-app-snapshot assertions, and added cross-endpoint draft/submit concurrency test (`resumes-http.integration.test.ts`). Verified: `build`/`typecheck`/`lint`/`verify:artifacts` pass, `43/43` unit/RTL, `18/18` HTTP security (`4/4` files), `0` console errors across 4 refreshed screenshots (`desktop`/`tablet`). Held at `READY FOR REVIEW` (`19/40`, `47.5%`); Stage `5` not started. |
| 20 Dec 2026 | `4.4` / Stage 4 | `COMPLETED` | Accepted by Ranjeet on 20 Dec 2026; Stage `4` closed (`4/4`, overall `20/40`, `50.0%`, `5/10` stages completed). Paused at midpoint checkpoint for private GitHub checkpoint & independent technical audit before Stage `5`. |
| 21 Dec 2026 | Midpoint Audit Batches 1–3 | `ACCEPTED` *(re-audit pending)* | All `15/15` confirmed audit findings (`PM-01`–`PM-15`, incl. empirically confirmed `PM-07`) implemented and owner-accepted across Batches 1–3 ([docs/MIDPOINT_AUDIT_REMEDIATION.md](docs/MIDPOINT_AUDIT_REMEDIATION.md)); migrations `0011`–`0013` applied (`placemd_dev` forward-upgraded cleanly); `56/56` unit/RTL, `11/11` PG 18 integration, `24/24` HTTP security/concurrency, and clean-checkout verification passed. Prepared for local checkpoint tag `v0.4.1-midpoint-remediated`; roadmap remains `20/40` (`50.0%`), Stage `5` unstarted, `Q01–Q19` pending, independent re-audit pending. |
| 21 Dec 2026 | Midpoint Re-Audit & Final Verification | `ACCEPTED` / `READY FOR LOCAL GIT CHECKPOINT` | Independent GPT-6.3 re-audit (`91/91`), Astra verification (`100/100`), closure recheck (`105/105`, holding on `RA-02` race), and final `RA-02` verification ([RA02_FINAL_VERIFICATION.md](../PlaceMD_Closure_Recheck/RA02_FINAL_VERIFICATION.md): Edge `159.0.4402.72`, **`70/70`** clean-snapshot unit/RTL, historical `11/11` PG 18 + `29/29` HTTP preserved) lifted checkpoint hold. `RA-01`–`RA-03` **VERIFIED RESOLVED**, `RA-04` **VERIFIED RESOLVED** within tested scope, `RA-05` setup verified (packaged in `v0.4.2-midpoint-verified`), `RA-06` deferred to Tasks `8.3`/`9.2`. Local synthetic Stage `5` ready (unstarted); **production NOT READY**; `20/40` (`50.0%`), `5/10` stages completed, `Q01–Q19` pending. |
| 21 Dec 2026 | `5.1` | `READY FOR REVIEW` | Implemented full-stack Task `5.1` (`0014`–`0015`, `grants.ts` ACLs, `drives.ts` contracts, `DrivesModule`, `DrivesDirectoryPage`, `DriveWorkspacePage`, `drive-display.ts`, additive `placemd_dev` fixtures) per owner decisions `A1–A4`. Fixed 4 real defects caught during verification (`DenialWithAuditError` arity, `seed.ts` disclosure defaults, `grants.ts` missing append-only ACLs, `displayCriteriaJson` fixture shape) + 3 visual polish items (`dev-signin` `USR-C03` label width, empty Fixed/Var `—`, self-participant assignment note). Verified: `build`/`typecheck`/`lint` (`0`), `verify:artifacts` (`54` public files, `0` maps/leaks), `78/78` unit/RTL, `12/12` PG 18 integration, `33/33` HTTP security (`5/5` suites incl. hermetic `drives-http`), `drizzle-kit` zero drift (`37` tables), and `16` inspected screenshots (`screenshots/stage-05/task-5.1/`, `CONSOLE_ERRORS=[]`). Live services left running (`3001`/`5173`/`5433`/`8025`). Progress remains `20/40` (`50.0%`) awaiting explicit acceptance. |
| 22 Dec 2026 | `5.1` | `READY FOR REVIEW` (Review Corrections `A–I`) | Completed owner review corrections without committing/tagging or starting `5.2`: migrations `0016`–`0017` (`41` domain tables, `drizzle-kit` zero drift: `drive_documents`, append-only `drive_document_versions`, soft-unlink `drive_document_roles`, `application_reconfirmations` foundation, `CLOSED -> PUBLISHED_OPEN` reopen-by-deadline trigger while `CANCELLED` stays terminal), direct binary PDF upload/replace/preview/download in gitignored `local-storage/`, `STUDENT_VISIBLE` vs `INTERNAL_ONLY` & COI checks, equal `FULL_COORDINATOR` permissions + anti-orphan guard (legacy `USR-C03` `VIEW_ONLY` preserved; `USR-C04` added), 3-way status triad (`Aster Labs`=`Window Expired`, `Vertex Analytics`=`Completed · Archived`), compact expandable role cards, separated Danger Zones, discoverable scrolling `TabsList`, and queued vs dispatched copy. Verified: `build`/`typecheck`/`lint` (`0`), `verify:artifacts` (`54` files, `0` maps/leaks), `79/79` unit/RTL, `13/13` PG 18 integration (`placemd_test`), `34/34` HTTP security (`5/5` suites on `placemd_test`), live 14-step **Kestrel Robotics** walkthrough + concurrent `[200, 409]` race + RBAC denials on `placemd_dev`, and `16` freshly inspected screenshots (`rev-01`–`rev-16`, incl. rendered Chromium PDF viewer, `CONSOLE_ERRORS=[]`). Progress remains `20/40` (`50.0%`). |
| 22 Dec 2026 | Standing guidelines | Recorded (`CONFIRMED`) | Incorporated 10 standing engineering requirements into [AGENTS.md](AGENTS.md) §5, [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) §9 (incl. future policy-management contract & mapping to existing Tasks `5.2–9.4` + external PlaceD `D.1–D.4`), and Section 8/13 above. Documentation only; zero application code changed; Task `5.1` remains `READY FOR REVIEW` (`20/40`, `50.0%`). |
| 22 Dec 2026 | `5.1` | `COMPLETED` | Accepted after 4-point final check: patched `buildDriveDetail` confidentiality leak (`INTERNAL_ONLY` `activity` audit rows, downgraded `roleRevisions` metadata, and hidden peer `existingApplicationsCount` for dual-role self-participants), added end-to-end acceptance test (`35/35` HTTP security, `13/13` PG 18 integration, `79/79` unit/RTL, `verify:artifacts` pass) proving historical/downgraded PDF auth, `>10 MiB` + CRLF filename hardening, reopening an actually expired `PUBLISHED_OPEN` window with existing applications, zero auto-invite/eligibility bypass on publish, and 10-endpoint COI sweep. Local checkpoint `v0.5.1-task-5-1-complete` (no remote push). Progress: **`21/40` (`52.5%`)**, Stage `5` `1/4`. `5.2` awaiting plan approval. |
| 22 Dec 2026 | `5.2a` | `READY FOR REVIEW` | Delivered **Eligibility Roster Import & PlaceD Handoff** (uncommitted; `5.2b` `NOT STARTED`; overall accepted progress strictly **`21/40`, `52.5%`**): pinned MIT Excel deps (`yauzl@3.4.0`, `@types/yauzl@3.4.0`, `read-excel-file@9.3.29`, `write-excel-file@4.1.21`; `pnpm audit --prod`: `0` vulnerabilities, full audit retains documented dev-only `GHSA-67mh-4wv8-2f99`), migration `0018`, isolated worker-thread OOXML pre-flight & `<f>` formula/numeric-roll guards, `EligibilityModule` (`PM-05`/`PM-07` atomic finalization, `previewToken`/`fileSha256` binding, stale-source override, idempotent replay, anti-self-impact across included+excluded+omitted rows, dual-role COI lock, zero auto-emails), `EligibilityPanel` inside Drive Workspace `Eligibility` tab (with micro-polish for `Total eligible after approval`, Title Case run status badges, `Unmatched (sheet: ...)` labels, and responsive role select). Verified: `build`/`typecheck`/`lint` (`0`), `verify:artifacts` (`54` files, `0` maps/leaks), `90/90` unit/RTL (`530ms` 2,000-row parse), `13/13` PG 18 integration, `40/40` HTTP security (`6/6` suites, `2,308ms` 500-row stage+confirm), live `placemd_dev` **Kestrel Robotics** v1/v2 + error run + sample `.xlsx` files under gitignored `local-storage/sample-imports/`, and `11` inspected screenshots (`screenshots/stage-05/task-5.2a/`, `0` console errors, `0` overflow). |
| 22 Dec 2026 | `5.2a` | `READY FOR REVIEW` (Focused Corrections `A–F`) | Completed owner focused review refinements (uncommitted; `5.2b` `NOT STARTED`; accepted progress strictly **`21/40`, `52.5%`**): daily-use scale UX (server-side sorting, `10/25/50/100` pagination, sticky headers, mobile sort/cards, collapsible `Recent Imports`/`Eligibility History`), friendly institutional terminology & self-reported metadata disclaimer, explicit 6-card Roster Impact Summary & compact `2×3` confirm dialog, 5-bucket set-exact revision comparison modal (`max-w-4xl`), dual-role COI `null`/`[]`/`403` redaction verified on populated `Meridian Cloud`, mandatory post-stage `STALE_REGISTER_DRIFT`/`STALE_OFFER_DRIFT` blocking `allowStaleOverride`, fixed real **`FULL_REPLACEMENT` omission bug** (explicit `NEEDS_REVIEW`/`INELIGIBLE` rows previously overwritten as `OMITTED_FROM_NEW_LIST`), updated `Net-new` copy to `Newly eligible student`, and fixed silent parent refresh (`onDriveChanged={() => void runFetch()}`) so finalization banner persists. Verified: `build`/`typecheck`/`lint` (`0`), `verify:artifacts` (`54` files, `0` maps/leaks), `pnpm audit --prod` (`0`), `90/90` unit/RTL (`897ms` 2,000-row parse), `13/13` PG 18 integration (prior `0018` run), `41/41` HTTP security (`6/6` suites, `2,354ms` 500-row stage+confirm, `FULL_REPLACEMENT` `v4` explicit-vs-omitted regression), live `Northstar Semiconductors` `Rev v3` finalization (`113 / 2 / 3 / 2`), and all updated desktop/tablet/mobile screenshots inspected (`0` console errors, `0` overflow). |
| 22 Dec 2026 | `5.2a` | `COMPLETED` | Accepted by Ranjeet (22 Dec 2026); overall accepted progress preserved at **`21/40` (`52.5%`)** pending `5.2b`. Renamed `MATCHED_ELIGIBLE` label to `"Student record matched"`, added unbypassable **`STALE_ROLE_CRITERIA_DRIFT`** invalidating staged previews after `drive_role_revisions` `ELIGIBILITY`/`COMPENSATION` edits (+ regression test), verified `build`/`typecheck`/`lint`/`verify:artifacts` (`54` files, `0` maps/leaks)/`eligibility-panel` test/`41/41` HTTP security (`6/6` suites), and created local checkpoint commit + annotated tag `v0.5.2a-eligibility-import-complete` (no remote push). `5.2b` authorized next. |
| 22 Dec 2026 | `5.2b` | `READY FOR REVIEW` | Delivered **Bulk Verified Academic Register Sync (`PM-14`)** (uncommitted; `5.2` remains `IN PROGRESS`, `5.3` `NOT STARTED`, accepted progress strictly **`21/40`, `52.5%`**): migration `0019` (`42` domain tables; extended `register_sync_batches` + immutable `register_sync_entries` trigger & `SELECT`/`INSERT` grant), shared hardened Excel infrastructure (`ooxml-parser.ts`, `excel-parse-worker.ts`, `excel-writer.ts`), `RegisterSyncModule` (`ADMIN`-only `/api/admin/register-sync`), PlaceD/unauthorized column blocking, blank-cell keep-existing, omitted-student untouched, open `academic_correction_requests` conflict blocking, anti-self-impact, concurrent `[200, 409]` + idempotency + per-row revision checks, earlier-semester `is_latest` protection, immutable receipt/application/resume/offer/PlaceD preservation, `roster_entries.stale_sync_pending` flagging (zero auto-rejections/emails), and responsive `/admin/register-sync` UI (polished mobile `<select>`, single-row desktop step strip, italic `Not recorded`, friendly `"B.Tech CGPA"` message). Verified: `build`/`typecheck`/`lint` (`0`), `verify:artifacts` (`54` files, `0` maps/leaks), `pnpm audit --prod` (`0`), `92/92` unit/RTL, `13/13` PG 18 integration (`0019`), `45/45` HTTP security (`7/7` suites, `500`-row stage+confirm in `2,322ms`), live `placemd_dev` coordinator `403`, and 7 inspected screenshots (`screenshots/stage-05/task-5.2b/`, `0` console errors, `0` overflow). |
| 22 Dec 2026 | `5.2` (Audit Candidate) | `READY FOR REVIEW` *(audit candidate)* | Completed A1–A3 refinements & independent audit handoff ([docs/TASK_5_2_AUDIT_HANDOFF.md](docs/TASK_5_2_AUDIT_HANDOFF.md), covering `5.2a` + `5.2b` and all 12 reviewer focus areas): **A1** `"Prior B.Tech CGPA (M.Tech only)"` wording (legacy aliases kept); **A2** live conflict block (`RS-2026-27-98F3E76C`: `26DEMO002` `SUBMITTED` + `26DEMO005` `APPROVED_PENDING_REGISTER_SYNC` + `26SC0008` M.Tech-only error); **A3** live applied sync (`RS-2026-27-5166A6E8`: `26SC0008`/`26SC0009` rev `NULL->1` & Northstar `stale_sync_pending=true`, `26SC0010` untouched, `apps 1->1`, `offers 1->1`, `notices 4->4`, `pgboss 0->0`). Post-A1 re-verification passed (`build`, `typecheck`, `lint`, `92/92` unit/RTL, `verify:artifacts`, `pnpm audit --prod` `0`, `45/45` HTTP security incl. `register-sync-http` 500-row `3,341ms` & `eligibility-http` 500-row `2,694ms`; `13/13` PG 18 integration prior `0019` run). Local audit-candidate tag **`v0.5.2-audit-candidate`** (NOT final `5.2` acceptance; `v0.5.2a-eligibility-import-complete` preserved; `0` remotes/no push; `5.2b` `READY FOR REVIEW`, `5.2` `IN PROGRESS`, `5.3` `NOT STARTED`, **`21/40`, `52.5%`**). |
| 22 Dec 2026 | `5.2` (Audit Remediation) | `READY FOR REVIEW` *(remediation candidate)* | Remediated all `18` independent audit findings (`A01–A18`, incl. `A01–A09`/`A14`/`A15` blockers + `A10` shared lock order) from `v0.5.2-audit-candidate` (`e4faa6c`, `FAIL`). Fixed 2 additional real catches during verification (`isNoChanges` checking `unresolvedHoldPreservedCount === 0` so fresh revalidation clears holds on unchanged roll sets; `0020` disabling/enabling `trg_register_sync_entries_immutable` atomically during one-time backfill on populated `placemd_dev`). Verified: `build`/`typecheck`/`lint` (`0`), `verify:artifacts` (`54` files, `0` maps/leaks), `pnpm audit --prod` (`0`), `96/96` unit/RTL, `13/13` PG 18 integration (`0020`), `52/52` HTTP security (`8/8` suites incl. `audit-5-2-regressions-http` `7/7` + `access-http` `11/11` in combined `A13` run), forward `0020` upgrade on `placemd_dev` (all 3 triggers `'O'`, `5/5` stale rows typed, `30` historical `rse` rows intact), fresh double-migrate idempotency on `placemd_test`, `api=200 web=200 mailpit=200`, and 2 inspected desktop screenshots (`0` console errors, `0` overflow). Documented in [TASK_5_2_AUDIT_REMEDIATION_REPORT.md](TASK_5_2_AUDIT_REMEDIATION_REPORT.md). Local tag **`v0.5.2-remediation-candidate`** (`v0.5.2a-eligibility-import-complete` & `v0.5.2-audit-candidate` preserved; `0` remotes/no push; `5.2b` `READY FOR REVIEW`, `5.2` `IN PROGRESS`, `5.3` `NOT STARTED`, **`21/40`, `52.5%`**). |

Append a short entry whenever progress changes. When resuming, reconcile any disagreement between this file and the workspace with the project owner. Never invent a completion date, test result, commit, participant observation or approval.

