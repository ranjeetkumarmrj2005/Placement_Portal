# AGENTS.md — NIT Delhi Placement Portal Workspace Guide

## 1. Authoritative Plan & Single Tracker

- **[MASTER_DEVELOPMENT_PLAN.md](MASTER_DEVELOPMENT_PLAN.md)** is the single authoritative project plan, decision register (`Q01–Q19`), and portal task tracker (`40` tasks across `10` stages).
- Do not create competing task trackers.
- **Project separation:**
  - **PlaceM** is paused and completely separate — never copy its schema, code, or paths.
  - **PlaceD** maintains its own independent master plan and task tracker in its separate workspace; `MASTER_DEVELOPMENT_PLAN.md` keeps only integration dependency references (`D.1–D.4`) and must never duplicate a rules engine inside the portal.

## 2. Session Resume & Single-Task Protocol

1. **Resume:** Read `MASTER_DEVELOPMENT_PLAN.md` (header summary, Section 8, Section 13, Section 14, and Section 15) plus any referenced `docs/*` before acting. Reconcile any workspace discrepancy with the project owner.
2. **One task at a time:** Work only on the single task explicitly assigned by the user. Never begin the next task unprompted.
3. **Requirement classification:** Always distinguish **CONFIRMED**, **PROPOSED** (including provisional demo defaults), and **PENDING CONFIRMATION** (`Q01–Q19`). Never treat a demo default as final institutional policy.
4. **Status & acceptance:**
   - Planning-only tasks permit zero edits to project files (including `MASTER_DEVELOPMENT_PLAN.md`).
   - Transition an assigned task to `READY FOR REVIEW` only after running and reporting verification checks (diffs, check outputs, unverified items, and UI screenshots where applicable).
   - Mark a task `COMPLETED` **only after explicit acceptance** by Ranjeet.
5. **Synchronize together:** On any permitted plan update, synchronize the header summary, Section 13 (`Open decisions` / `Decision history`), Section 14 (`Stage` counts + task rows), and Section 15 (`Immediate next step` + `Progress history`).

## 3. Core Engineering & Safety Guardrails

- **Technology neutrality:** Do not select or rule out technologies based on developer familiarity or learning curve; follow Task `3.1` evaluation criteria.
- **Synthetic data only:** Use only fictional students (`S01–S12`), drives (`Aster Labs`), local mail capture, and isolated databases during development. Never place real student records, credentials, or personal links in code, prompts, logs, or version control.
  - **Private local reference data convention:** Any owner-supplied cohort reference profiles used with permission for private local testing must live strictly inside gitignored `local-data/` (outside `apps/web/public/`, `dist/`, and version control), use a separate season code (e.g., `2024-28-REF`) with synthetic roll numbers, emails, and demo URLs, never invent unverified semester numbers or verification statuses, and stay excluded from public/shareable screenshots.
- **Security & integrity:** Enforce RBAC and deadlines (`server_time < cutoff`) on the server; block coordinators from self-approving or self-modifying personal eligibility, academic, outcome, or offer records; redact sensitive payloads from logs; harden inbound/outbound Excel files (`roll_number` preserved as text, formula-injection neutralized).



## 4. UI/UX Excellence

- Treat **Civic Clarity** (including the approved **Variation A — Civic Crest Hero** login design) as the initial design foundation, not an immutable constraint. Proactively suggest and implement improvements wherever they meaningfully enhance visual quality, usability, accessibility, or institutional identity.
- Minor visual refinements may be implemented directly. Major design changes require visual review before adoption.
- The production portal must be exceptionally polished, distinctive, professional, and suitable for presentation to the NIT Delhi Training & Placement Officer. Do not compromise quality for development speed.
- Never compromise usability, accessibility, functionality, or institutional credibility for aesthetics.
- **Permanent compensation display standard:** Always format annual CTC in **LPA** (`₹18 LPA`, `₹12.5 LPA`, `₹8.75 LPA`) without misleading rounding, and monthly internship stipends in **INR per month** (`₹30,000/month`), using the single centralized utility [apps/web/src/lib/compensation.ts](apps/web/src/lib/compensation.ts). Never duplicate formatting logic or alter underlying database/API/Excel/PlaceD numeric units.
- **Permanent screenshot organization convention:**
  - Store all visual verification screenshots under the gitignored root `screenshots/` directory, organized as `screenshots/stage-XX/task-X.Y/<viewport>/` where `<viewport>` is `desktop`, `tablet`, or `mobile`.
  - Use descriptive lowercase kebab-case filenames identifying the page and interaction state (e.g., `student-correction-request-dialog.png`, `login-help-open-1280x720.png`). Preserve meaningful `before`/`after` pairs when fixing visual issues, and avoid redundant captures.
  - Save final verification screenshots for every future UI or visual verification task directly into the matching directory. Reference them using clickable relative file paths (e.g., `screenshots/stage-04/task-4.3/desktop/student-records-overview.png`) in task completion reports.
  - Use synthetic data only; keep `screenshots/` gitignored and strictly outside `apps/web/public/` and all production deployment artifacts.
- **Permanent local manual review readiness convention:** Every future UI task transitioned to `READY FOR REVIEW` must deliver:
  1. Organized verification screenshots under `screenshots/stage-XX/task-X.Y/<viewport>/` with clickable paths.
  2. Working local URLs backed by live development services left running (`placemd_dev`, API on `127.0.0.1:3001`, Web on `127.0.0.1:5173`, Mailpit on `127.0.0.1:8025` where relevant) — never only against isolated `placemd_test` or stopped servers.
  3. Safe, repeatable, non-destructive synthetic demo fixtures seeded on `placemd_dev` (never resetting existing dev data).
  4. Exact synthetic demo accounts (via DEV-only `/__dev/signin` when `ENABLE_DEV_AUTH=true` in local `demo` mode, never adding authentication bypasses) and step-by-step navigation instructions for every reviewable screen and dialog.
- Preserve outstanding **human usability testing** (`U-01`–`U-04` and future pilot sessions) and **accessibility verification** (keyboard navigation, zoom/reflow, contrast tooling, `aria-live` announcements, and assistive-technology checks) as tracked requirements. Never claim WCAG compliance without formal verification.

## 5. Standing Engineering Requirements (All Remaining Tasks)

Confirmed by the project owner (22 Dec 2026) for every remaining PlaceMD task — detailed architectural boundaries, future policy-management contract, and task mapping live in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) §9:

1. **Quality over speed:** Never compromise UI/UX quality, security, reliability, or institutional credibility for reduced implementation effort or delivery speed.
2. **Daily-use institutional product:** Design every flow for repeat daily use by NIT Delhi T&P staff and students — efficient tasks, intuitive navigation, accessibility, responsive desktop/tablet/mobile layouts, and consistent Civic Clarity+ design.
3. **Eliminate repetitive manual work:** Prefer safe automation, reusable defaults, and preview-before-commit bulk operations (with row-level validation, self-impact guards, and idempotency) over manual one-by-one toil.
4. **Modularity & extensibility:** Build cleanly scoped modules, reusable components/utilities, typed contracts (`packages/contracts`), and documented boundaries so features stay maintainable and discoverable.
5. **No unnecessary hardcoding:** Externalize configurable institutional policies, thresholds, operational defaults, limits, and frequently changing settings rather than embedding magic constants across code. *(Provisional demo defaults stay labeled and isolated.)*
6. **Future policy-management design standard:** Any future policy or configurable-settings capability must support **versioned rules**, **effective dates** (`timestamptz` / `clock_timestamp()`), **authorized exceptions**, **dry-run impact previews**, **approval controls** (incl. anti-self-approval), and **append-only audit history**.
7. **PlaceMD–PlaceD separation:** Preserve the strict contract boundary (`EligibilityHandoffRun` / `WritebackEnvelope`). Never duplicate or introduce a conflicting placement eligibility engine inside PlaceMD.
8. **Safe additive change:** Structure code and migrations so future developers can add features or revise one module without rewriting unrelated modules or breaking immutable historical records.
9. **Guideline & roadmap alignment:** Keep standing requirements synchronized inside `AGENTS.md`, [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) §9, and [MASTER_DEVELOPMENT_PLAN.md](MASTER_DEVELOPMENT_PLAN.md) (`5.2–9.4` + external PlaceD `D.1–D.4`), without creating competing trackers.
10. **Stay inside approved scope:** Do not prematurely implement out-of-scope policy engines, future-stage modules, or redesigns of previously approved foundations.
