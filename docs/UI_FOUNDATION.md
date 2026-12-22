# UI Foundation — Civic Clarity+ Shared Interface

> **Status:** Authoritative task completion status is tracked in [MASTER_DEVELOPMENT_PLAN.md](../MASTER_DEVELOPMENT_PLAN.md) · **Baseline:** Civic Clarity+ & Variation A Login (`Civic Crest Hero`)  
> **Accessibility notice:** Automated DOM/ARIA checks, keyboard interactions, and viewport reflow checks are tracked here. **No formal WCAG compliance claim is made** pending real human usability sessions (`docs/USER_REVIEW.md` §5, `U-01`–`U-04`) and formal assistive-technology/contrast verification (`Task 8.2`).

## 1. Visual Identity & Institutional Assets

- **Design foundation:** **Civic Clarity+** preserves the approved Civic Clarity institutional direction (deep teal `#0D4A4E` rail for Student/Coordinator, governance slate `#102A43` rail for Administrator, sapphire `#0369A1` primary actions, cool slate `#F1F5F9` canvas, crisp slate borders, Public Sans + Roboto Mono with tabular numerals).
- **Color scheme & scrollbar stability:** `html` explicitly declares `color-scheme: light;` in [apps/web/src/index.css](../apps/web/src/index.css) so dark-mode operating systems do not render a dark 15px scrollbar gutter beside the light institutional canvas.
- **KPI vs. identifier typography:** KPI summary values use the main proportional font (`Public Sans` + `tabular-nums`). `Roboto Mono` (`tabular-nums`) is reserved for identifiers, filenames, and exact IST timestamps.
- **Permanent compensation display standard:** Always format annual CTC in **LPA** (`₹18 LPA`, `₹12.5 LPA`, `₹8.75 LPA`, preserving exact decimal digits without misleading rounding) and monthly internship stipends strictly in **INR per month** (`₹30,000/month`) using the single centralized utility [apps/web/src/lib/compensation.ts](../apps/web/src/lib/compensation.ts). Never merge or convert stipends into LPA, and never alter DB, API, Excel, or PlaceD numeric units.
- **Motion & focus:** Global `prefers-reduced-motion` reduction and high-contrast `:focus-visible` outlines live in [apps/web/src/index.css](../apps/web/src/index.css).
- **Login screen:** Root `/` renders the approved **Variation A — Civic Crest Hero** ([apps/web/src/pages/login-page.tsx](../apps/web/src/pages/login-page.tsx)) as a centered `55/45` framed card (`max-w-[1328px]`, `10px` outer rounding, minimal `#CBD5E1` border) over a soft `#E2E8F0` backdrop with responsive balanced padding (`12px` mobile, `24px` tablet, `48px` `lg`, `56px` `xl+`), preserving the campus caption, footer, and a zero-layout-shift `"Need help signing in?"` accessible disclosure (`lg:absolute` popover below trigger on desktop, inline flow on `< lg`, `Escape` + outside-click dismiss restoring focus; zero invented contact info, zero dev controls, zero policy/task IDs, zero fake authentication).
- **Local assets (`apps/web/public/assets/`):**
  - `nitd-logo.png` — NIT Delhi crest (displayed on light backgrounds preserving original proportions and colors).
  - `nitd-logo-white.svg` — White crest variant for dark backgrounds where approved.
  - `admin_block_building.jpg` — Optimized local Administrative Building hero photograph (`397 KB`, `1920px` wide; no external image URLs).

## 2. Production vs. Developer-Only Separation

- `/__dev/components` (`ComponentShowcase`) and `/__dev/signin` (`DevSigninPage`, synthetic `USR-S13MT` / `USR-S01` / `USR-S14UN` dev sign-in) are gated strictly behind `import.meta.env.DEV` in [apps/web/src/router.tsx](../apps/web/src/router.tsx) so Vite tree-shakes them completely out of production builds (`dist/`).
- Preview controls — including the Student urgent-strip toggle (`Hide Urgent Strip` / `Show Urgent Strip`) and role switchers (`Coordinator`, `Student`, `Admin`, `UI Gallery`) — live strictly inside the dark `Dev Preview Only` toolbar, never inside production page headers or navigation.
- The dev toolbar height is measured dynamically via `ResizeObserver` and applied to `--shell-top-offset`, so the sticky desktop sidebar rail and sticky mobile header position cleanly below it in dev preview and at `top: 0` in production.

## 3. Navigation Hierarchy & Keyboard Behavior

- **Global vs. drive-scoped navigation (Coordinator):**
  - Global sidebar rail holds **season-level** destinations only: `Dashboard`, `Assigned Drives`, `Appeals Queue`, `Notifications`.
  - Drive-scoped sections live strictly inside horizontal single-row **`Tabs`** within an open drive workspace (`Overview`, `Eligibility`, `Applications (10)`, `Rounds`, `Messages`). This avoids duplicating or desyncing drive tabs in the global sidebar.
- **Role-specific badge units:** `NavItem.badgeLabel` prevents hardcoded wording across roles (e.g., `unread` for Student `Inbox`, `pending` for Coordinator `Appeals Queue`/`Notifications` and Admin `Governance Queue`).
- **Mobile navigation:** Sticky top header exposes direct unread `Inbox` access (when wired) and a `Navigation and account menu` dropdown carrying role context, unread/pending badges, and guarded `Sign out`. Bottom dock adapts cleanly between `grid-cols-4` and `grid-cols-5`.
- **Single-character shortcut removed:** The global bare `[` sidebar collapse listener was removed so it cannot interfere with typing, screen-reader shortcuts, or embedded controls. Desktop sidebar collapse remains accessible via the explicit `Collapse Sidebar` / `Expand Sidebar` button (`Enter`/`Space`, `aria-expanded`).

## 4. Status Taxonomy, Semantic Colours & Plain Terminology

Distinct operational domains **never** share merged status labels. **Green (`success`) is reserved strictly for positive or completed outcomes.** Pending, unreported, awaiting-review, and awaiting-confirmation states use neutral, warning, or informational tones:

| Domain | Distinct user-facing labels | Semantic tone | Notes |
|---|---|---|---|
| **Application Lifecycle** | `Draft`, `Submitted`, `Amended`, `Closed`, `Cancelled` | `neutral` / `info` / `danger` (`Cancelled`) | Never green solely because an application exists or is open |
| **Recruitment Outcome** | `Qualified` (`success`), `Pending` (`neutral`), `Unsuccessful` (`danger`) | `success` / `neutral` / `danger` | Omitted recruiter rows stay `Pending` (unreported), never auto-rejected |
| **Participation Decision** | `Confirmed` (`success`), `Awaiting Reply` (`warning`), `Withdrawn` (`neutral`), `Confirmation Closed` (`neutral`) | `success` / `warning` / `neutral` | Missed-confirmation consequences remain policy-pending (`Q01`/`Q06`/`Q17`) |
| **Review / Eligibility** | `Eligible` / `Approved` (`success`), `Pending Review` (`info`), `Not Eligible` / `Rejected` (`danger`) | `success` / `info` / `danger` | `Pending Review` replaces `Flagged` |
| **Email Delivery** | `Delivered` (`success`), `Queued` (`neutral`), `Delivery Needs Verification` (`danger`), `Failed` (`danger`) | `success` / `neutral` / `danger` | Replaces `Delivery Uncertain` and `reconcile relay log` |
| **Register Synchronization** | `Acknowledged` (`success`), `Pending Acknowledgement` (`warning`), `Academic Correction` (`info`), `Conflict Referral` (`danger` when High / `warning` when Normal) | `success` / `warning` / `info` / `danger` | Replaces `Writeback Missing Ack`; never teal/green while unconfirmed |
| **Institutional Record Accent** | `Verified Record` | `teal` | Reserved for verified institutional facts/metadata, not pending tasks |

### Computed sRGB Token Contrast Ratios (Unit Calculation — Not Formal WCAG Certification)

| Token / Pair | Foreground | Background | Ratio |
|---|---|---|---:|
| Badge `success` | `#14532D` | `#DCFCE7` | `8.30:1` |
| Badge `warning` | `#78350F` | `#FEF3C7` | `8.15:1` |
| Badge `danger` | `#7F1D1D` | `#FEE2E2` | `8.20:1` |
| Badge `info` | `#0C4A6E` | `#E0F2FE` | `8.24:1` |
| Badge `neutral` | `#1E293B` | `#F1F5F9` | `13.35:1` |
| Badge `teal` | `#082F32` | `#E6F1F1` | `12.45:1` |
| Primary button | `#FFFFFF` | `#0369A1` | `5.93:1` |
| Density toggle (selected) | `#FFFFFF` | `#0D4A4E` | `9.97:1` |
| Density toggle (inactive) | `#334155` | `#F8FAFC` | `9.90:1` |
| Subtle text on canvas | `#475569` | `#F1F5F9` | `6.92:1` |
| Ink on white | `#090D16` | `#FFFFFF` | `19.43:1` |

*(Formal contrast-ratio tooling across rendered DOM states and assistive-technology audits remain tracked for `Task 8.2`.)*

## 5. Shared Component Inventory

Authoritative list of reusable React components under `apps/web/src/`:

| Component(s) | Exact source file path | Purpose | Representative usage |
|---|---|---|---|
| `PortalShell`, `InstitutionalCrest` | `apps/web/src/components/layout/portal-shell.tsx` | Collapsible desktop rail, mobile header, adaptive mobile dock (`grid-cols-2..5`, hidden for `0–1` destination), conditional urgent IST strip, NIT Delhi crest lockup | Student, Coordinator, and Admin workspace frames |
| `STUDENT_NAV`, `resolveStudentNavRoute` | `apps/web/src/components/layout/student-nav.ts` | Unified Student navigation list (`Today`, `Season Registration`, `Academic Record`, `Resume Links`, `Opportunities`, `My Applications`, `Inbox`, `My Profile`) preventing sidebar/mobile dock drift | `StudentRegistrationPage`, `StudentRecordsPage`, `StudentResumesPage` (`Task 4.4`) |
| `StudentResumesPage` | `apps/web/src/pages/student-resumes-page.tsx` | Current profile resume link with honest format classification (`Google Drive File`, `Google Docs Document`, `Google Drive Folder`, `PDF Web Link`, `External Web Link`), immutability advisory (`Q14` pending), frozen registration receipt comparison, read-only `Captured in Applications`, append-only version history (table + mobile cards), flex-scrolling edit dialog with live link preview, and remove `ConfirmDialog` | `/student/resumes` (`Task 4.4`) |
| `LoginPage` | `apps/web/src/pages/login-page.tsx` | Approved Variation A (`Civic Crest Hero`) sign-in screen | Root route `/` |
| `StudentRegistrationPage` | `apps/web/src/pages/student-registration-page.tsx` | Season registration (`Details` -> `Review Registration` -> `Receipt`, draft recovery, read-only institutional record vs. editable details, `Verification Status` in Review step, immutable snapshot receipt separate from live current record, dedicated print-only institutional receipt layout, linked to `/student/records`) | `/student`, `/student/registration` (`Task 4.2`) |
| `StudentRecordsPage` | `apps/web/src/pages/student-records-page.tsx` | Read-only official academic record, semester CGPA history (`Latest Overall` vs. `Current (Sem N)` vs. `Earlier Revision`), verified offers (`LPA` / `INR/month`), flex-scrolling correction request dialog, and plain-language decision vs. register confirmation badges | `/student/records` (`Task 4.3`) |
| `AdminCorrectionsPage` | `apps/web/src/pages/admin-corrections-page.tsx` | Authorized Administrator correction review queue, balanced mobile KPI strip (`All Requests` full-width + `2×2`), 3-way value comparison, `Record Updated` guard, decision selector with single commit action, read-only impacted drives (`1 role` / `N roles`), and `Confirm Official Register Update` form (shares `ADMIN_NAV` with Recruitment Drives; adaptive 2-item mobile dock) | `/admin/corrections` (`Task 4.3`) |
| `DrivesDirectoryPage` | `apps/web/src/pages/drives-directory-page.tsx` | Central Recruitment Directory (`All Drives`, `My Drives`, `Completed Drives`, `Historical Seasons`), expandable server-side filters (exact LPA→INR conversion), `+ New Drive` modal with idempotency key, `Assigned`/`Read-Only` badges, stacked mobile cards, and monotonic response sequencing | `/coordinator/drives`, `/admin/drives` (`Task 5.1`) |
| `DriveWorkspacePage` | `apps/web/src/pages/drive-workspace-page.tsx` | Progressive 8-tab drive workspace (`Overview`, `Roles and JDs`, `Activity History` live; `Eligibility`, `Applications`, `Notifications` w/ cancellation notice batches, `Recruitment Progress`, `Results` honest placeholders), 3-state compensation editor, Pre-Publish Review (undisclosed-FTE ack), Change Deadline, Close Role, Cancel Drive/Role impact preview dialog, Admin Coordinator Assignments, inactive-account attribution, and read-only / self-participant restriction banners | `/coordinator/drives/$driveId`, `/admin/drives/$driveId` (`Task 5.1`) |
| `drive-display.ts` | `apps/web/src/components/drives/drive-display.ts` | Shared `COORDINATOR_NAV` / `ADMIN_NAV` definitions, navigation handlers, IST timestamp formatting, status badge mappings, plain-language activity labels, and `formatDisclosureComponent` / `formatRoleCompSummary` wrapping `compensation.ts` | `DrivesDirectoryPage`, `DriveWorkspacePage`, `AdminCorrectionsPage` (`Task 5.1`) |
| `portalApi`, `ApiClientError` | `apps/web/src/lib/api.ts` | Cookie/CSRF-aware typed fetch client (zero dev-auth URLs in production bundle) | Authenticated API routes |
| `NotFoundPage` | `apps/web/src/pages/not-found-page.tsx` | Institutional 404 fallback page | Unmatched production routes |
| `Button` | `apps/web/src/components/ui/button.tsx` | Primary, secondary, teal, ghost, and destructive actions with native disabled & busy semantics | Toolbars, dialogs, form submit, row actions |
| `Badge` | `apps/web/src/components/ui/badge.tsx` | High-contrast semantic status chips | Round status, queue category, `New` notices |
| `Input`, `Textarea` | `apps/web/src/components/ui/input.tsx` | Accessible bordered text controls with focus rings and invalid styling | Search inputs, resume links, appeal notes |
| `Label` | `apps/web/src/components/ui/label.tsx` | Radix-backed form label primitive | Paired via `FormField` |
| `FormField` | `apps/web/src/components/ui/form-field.tsx` | Links label, required indicator, hint, and inline `role="alert"` error via `aria-describedby` / `aria-invalid` | Resume updates, appeals, drive forms |
| `Checkbox` | `apps/web/src/components/ui/checkbox.tsx` | Radix checkbox (`checked`, `unchecked`, `indeterminate`) | Row/card selection, dialog acknowledgments |
| `Select` (+ parts) | `apps/web/src/components/ui/select.tsx` | Accessible Radix dropdown selector | Status/branch filters, round selectors |
| `Tabs` (+ parts) | `apps/web/src/components/ui/tabs.tsx` | Single-row horizontally scrollable Radix tabs (avoids wrapped floating underline on `375px`) | Drive workspace (`Overview`–`Messages`) |
| `Dialog` (+ parts) | `apps/web/src/components/ui/dialog.tsx` | Accessible modal dialog container | Foundation for `ConfirmDialog` and future drawers |
| `ConfirmDialog` | `apps/web/src/components/ui/confirm-dialog.tsx` | Guards consequential actions behind summary counts, optional acknowledgment checkbox, and deterministic `returnFocusRef` restoration | Publishing results, bulk staging, cancellation |
| `DropdownMenu` (+ parts) | `apps/web/src/components/ui/dropdown-menu.tsx` | Accessible Radix action menu | Row actions, desktop account menu, mobile nav menu |
| `Tooltip` (+ parts) | `apps/web/src/components/ui/tooltip.tsx` | Accessible hover/focus label | Collapsed rail icons and icon-only buttons |
| `Separator` | `apps/web/src/components/ui/separator.tsx` | Subtle structural divider | Card sections and menus |
| `Skeleton` | `apps/web/src/components/ui/skeleton.tsx` | Motion-respecting loading block | Used in `LoadingState` |
| `AlertBanner` | `apps/web/src/components/ui/feedback.tsx` | Info, success, warning, and danger inline banners | Confirmations, partial results, dispatch checks |
| `LoadingState`, `EmptyState`, `UnavailableState` | `apps/web/src/components/ui/states.tsx` | Standard async, zero-match, and error states | Table empty states, retry prompts |
| `DataTable` | `apps/web/src/components/ui/data-table.tsx` | TanStack Table with `id`/`name` search input, density toggle (`Comfortable`/`Compact`), sticky header, sorting (`aria-sort`), selection scope, mobile sort/select-all bar, and stacked cards `< 1024px` | Coordinator applicant roster, Admin governance queue |
| `cn` | `apps/web/src/lib/utils.ts` | Conditional Tailwind class merging helper | All shared UI primitives |
| `formatAnnualCtcLpa`, `formatMonthlyStipendInr`, `formatRoleCompensation` | `apps/web/src/lib/compensation.ts` | Permanent exact-decimal LPA + INR/month compensation formatter (no rounding drift, no unit conversion) | Drive headers, opportunity cards, student views, offer summaries |

Barrel export: `apps/web/src/components/ui/index.ts`.

## 6. `DataTable`, Admin Queue Ordering & Large-Dataset Requirements (Stages 5–7)

The Task `3.4` `DataTable` intentionally uses **document-level primary scrolling** (zero nested vertical scrollbars) with sticky `<thead>` headers (`xl:sticky xl:top-[var(--shell-top-offset,0px)]`) and client-side demo interaction only.

### Administrator Queue Default Ordering

- Default order is **priority tier first (`High` before `Normal`), then longest waiting time first (`waitingMinutes` descending)** within each tier so urgent oldest exceptions surface first.
- **No institutional SLA thresholds, overdue badges, or escalation timers are defined yet.** Any SLA threshold requires explicit T&P approval before implementation.

### Future Server-Side Requirements (Stages 5–7)

Before wiring live institutional rosters (hundreds to thousands of students across drives/seasons), Stages `5–7` must implement the following backend/query contract without breaking `DataTable` accessibility:

1. **Pagination:** Prefer cursor-based (keyset) or stable page+pageSize pagination ordered by `(sort_col, unique_row_id)` so concurrent registrations or eligibility updates never skip or duplicate rows across pages. Display exact `Showing X–Y of Z total matching records` (unfiltered vs. filtered counts distinctly labeled).
2. **Server-side filtering & debounced search:** Move `globalFilter`, status, branch, programme, and season filters to validated API query parameters (`search` debounced ~250–300 ms, aborting stale requests via `AbortController`). Keep search/filter/sort state URL-synced so coordinators can reload or share a filtered view (without leaking private data in URLs).
3. **Server-side sorting:** Expose an allowlisted column-to-SQL sort mapping (never interpolating raw user strings into `ORDER BY`). Sort timestamps and wait durations numerically/chronologically (`created_at`, `waiting_minutes`), never by formatted relative strings.
4. **Selection scope on multi-page datasets:** Distinguish clearly between:
   - *Selected on this page* (explicit list of row IDs), and
   - *Select all N matching current filter* (filter descriptor + `roster_revision_id` / snapshot version sent to the server).
   Always recompute and display exact recipient/channel counts on the server inside the preview step before any bulk action or notification dispatch (`409 Conflict` if the audience shifted after preview).
5. **Bulk action safety:** Validate every affected row server-side (e.g., disallow staging `Withdrawn` or `Pending Review` applicants for the next round; enforce coordinator conflict-of-interest checks across all selected rows).
6. **Live announcements & loading states:** Pair background refetches with subtle loading indicators (preserving layout stability) and concise `aria-live="polite"` result count updates after filter/page/sort changes.
7. **Mobile & tablet parity:** Keep `< 1024px` stacked cards with `Select all`, sort controls, friendly filename labels (no raw URL dumps), and key per-row actions (`Snapshot`, `History`, `Review`) aligned with desktop menus.

### Requirements Deferred to Scheduled Feature Tasks

- **Task `4.1` / `9.2` (Sign-in & support):** Official institutional SSO wiring and approved T&P support channel details (`Q09`, `Q10`).
- **Stage `5`–`7` (Drives, Applications, Rounds):** Live publication-readiness checks and server-side blocking rules, policy-dependent missed-confirmation handling (`Q01`, `Q06`, `Q17`), and authoritative register acknowledgement reconciliation.

## 7. Permanent Screenshot Organization Convention

All visual verification screenshots live in the gitignored root `screenshots/` directory (never inside `apps/web/public/`, `apps/web/dist/`, or production deployment artifacts) and must contain **synthetic data only**.

```text
screenshots/
  stage-XX/
    task-X.Y/
      desktop/   # Standard desktop (1440×900), laptop (1280×720), ultrawide (1920×1080), print previews, composite review boards
      tablet/    # 768×1024
      mobile/    # 375×812 (and legacy 450px prototype captures)
```

### Rules

1. **Direct capture:** Every future UI implementation or visual verification task saves its final verification screenshots directly into `screenshots/stage-XX/task-X.Y/<viewport>/`.
2. **Descriptive filenames:** Use lowercase kebab-case naming `<page>-<state>.png` (add resolution suffix when a viewport bucket contains multiple widths, e.g. `login-framed-1280x720.png`, `login-help-open-375x812.png`, and `before`/`after` suffixes for defect fixes).
3. **Meaningful pairs only:** Preserve `before`/`after` screenshots when correcting visual issues; avoid redundant duplicate captures. Do not regenerate previously captured screenshots unnecessarily when organizing historical outputs.
4. **Reporting:** Include clickable relative file paths (e.g., `[student-records-overview.png](screenshots/stage-04/task-4.3/desktop/student-records-overview.png)`) in every relevant task completion report.
5. **Exclusion & privacy:** `/screenshots/` is ignored in root `.gitignore` to avoid repository growth, and contains exclusively fictional/synthetic personas and data.
6. **Private local reference data:** Owner-supplied reference cohort profiles for private local testing live strictly under gitignored `local-data/` (separate season code such as `2024-28-REF`, synthetic roll numbers/emails/demo URLs, no invented semester numbers or verification statuses) and never appear in committed files, public builds, or shareable screenshots.

## 8. Permanent Local Manual Review Readiness Convention

Every future UI task moved to `READY FOR REVIEW` must give the project owner a working, manually inspectable local portal — never screenshots captured solely against isolated `placemd_test` or stopped servers:

1. **Organized screenshots:** Save final verification screenshots under `screenshots/stage-XX/task-X.Y/<viewport>/` and cite clickable relative paths.
2. **Running local services:** Confirm PostgreSQL 18 (`placemd_dev` on `127.0.0.1:5433`), Mailpit (`127.0.0.1:1025` / `8025` when email flows apply), API (`127.0.0.1:3001`, `ENABLE_DEV_AUTH=true` in local `demo` mode only — never in `.env` defaults, staging, or production), and Web (`127.0.0.1:5173`) are running and `/api/health/ready` returns `200` through the Vite proxy.
3. **Safe, repeatable dev fixtures:** Seed idempotent, strictly additive synthetic demo fixtures on `placemd_dev` (`pnpm --filter @placemd/db db:seed` followed by `node packages/db/dist/seed-local-review-demo.js`, never resetting or deleting existing development records) covering all reviewable workflow states.
4. **Working URLs & demo accounts:** Provide exact local URLs, DEV-only `/__dev/signin` synthetic accounts, and step-by-step navigation instructions for every reviewable page, tab, and dialog (plus quick links to existing UI previews under `/__dev/components`). Never add authentication bypasses or expose dev controls in production builds.

## 9. Verification Scope & Open Tracked Items

- **Verified in Task `3.4`:** `pnpm build`, `pnpm typecheck`, `pnpm lint`, `pnpm test` (unit + React Testing Library), `pnpm audit --prod` (`0` vulnerabilities), `prod_bundle_dev_showcase_hits=0`, headless Chrome CDP reflow/overflow checks (`320px`, `375px`, `768px`, `1440px`, `200%` zoom), live `/browser` visual & interactive audit (`0` isolated-context console errors), and refreshed screenshots across Login, Student, Coordinator (expanded/collapsed/tablet/mobile + `ConfirmDialog`), Admin, and UI Gallery.
- **Still open (tracked — NOT claimed complete):**
  - Real human participant usability testing (`docs/USER_REVIEW.md` §5, `U-01`–`U-04`).
  - Formal contrast-ratio tooling, full screen-reader traversal, and assistive-technology accessibility verification (`Task 8.2`).
  - Institutional policy decisions `Q01–Q19` (`MASTER_DEVELOPMENT_PLAN.md` §13, incl. `Q14` student resume PDF vs URL).

## 10. Task `5.1` Drive Workspace & PDF JD Patterns

- **3-way status triad (`drive-display.ts`):** Publication (`Draft` / `Published` / `Cancelled`), application window (`Not Published` / `Accepting Applications` / `Window Expired` / `Closed Manually` / `Cancelled`), and drive recruitment stage (`Preparation` / `Accepting Applications` / `Applications Closed` / `Completed · Archived` / `Cancelled`) stay visually distinct across desktop tables, tablet/mobile cards, and workspace headers.
- **Compact expandable role cards & separated Danger Zones:** Single-role drives auto-expand for clarity; multi-role drives collapse to scannable rows with routine actions (`Edit`, `Review & Publish`, `Change Deadline` / `Extend & Reopen`, `Close Role`). Destructive cancellation actions live inside dedicated Danger Zones (`Overview` bottom card for `Cancel Drive`; expanded role footer for `Cancel Role`).
- **Direct PDF JD & Document Panel (`drive-documents-panel.tsx`):** Groups common drive-level attachments separately from role-specific/multi-role PDFs; renders `Student-Visible` vs `Internal Only` badges, expandable per-version history with authenticated `Preview` (in-browser iframe PDF viewer) & `Download`, direct `<input type="file" accept="application/pdf,.pdf">` Upload/Replace modals, and Archive confirmation. Uploaded PDFs live strictly inside gitignored `local-storage/drive-documents/`.
- **Discoverable horizontal tab scrolling (`tabs.tsx`):** Overflowing horizontal `TabsList` strips display overflow fades and left/right chevron scroll buttons driven by `ResizeObserver` so mobile/tablet users immediately see hidden tabs.
- **Honest notification counts:** Queued emails are labeled explicitly as `email queued (not yet dispatched) · 0 dispatched` separate from `in-app published` and `recipients`.
