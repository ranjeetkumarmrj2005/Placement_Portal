# Stage 2 User & Agent Prototype Review (`Task 2.4`)

> **Classification:** Pre-implementation usability evaluation against [prototype/index.html](../prototype/index.html) (**100% synthetic data**).  
> **Review Integrity Rule:** Agent observations below come strictly from headless Chromium CDP walkthroughs and visual screenshot inspection across **Desktop (`1360x820`)**, **Tablet (`768x1024`)**, and **Mobile (`375x812`)**. **Real student and coordinator participant observations in Section 4 are intentionally left blank until supplied. No WCAG compliance is claimed.**

---

## 1. Five Evaluation Tasks & Acceptance Criteria

| # | Evaluation Task | Target Persona | Desktop, Tablet & Mobile Pass Criteria |
|---|---|---|---|
| **T1** | **Locate deadlines & urgency cues** | Student (`26DEMO001` / `26DEMO003`) | Locate exact drive application cutoff (`20 Oct 2026, 18:00:00 IST`) or round reply deadline without coordinator help; urgent strip appears only when action is still required. |
| **T2** | **Submit / amend the intended resume link** | Student (`26DEMO001`, `26DEMO009`) | Update profile resume URL (`-b.pdf`), submit or amend `< cutoff`, confirm prior snapshot stays frozen, and observe native disabled state + exact cutoff explanation (`20 Oct, 18:00:00 IST`). |
| **T3** | **Distinguish `Pending` from `Unsuccessful`** | Coordinator + Student (`26DEMO006`, `26DEMO001`) | Verify unreported Round 1 students show `Pending` with `0` rejection notices, use `Upload Remaining Results` cleanly, and observe Final Round confirm-allowed / native `disabled` `Withdraw Locked`. |
| **T4** | **Preview recipients & channel counts before publishing** | Coordinator | Inspect exact net-new recipient list, channel breakdown (`9 In-App + 9 Email`), and explicit confirmation checkbox guarding disabled publish buttons. |
| **T5** | **Recover from blocked import errors** | Coordinator | Load malformed Excel (`aster-elig-bad.xlsx`), confirm `Approve Roster` is natively `disabled` with inline explanation and `0` messages sent, load corrected Excel (`9` matches), and approve Roster Revision 1. |

---

## 2. Friction Resolution Summary (`F1–F5` Fixed in Prototype — 19 Dec 2026)

| ID | Issue | Fix Applied in `prototype/` | Verified Outcome (Agent Review) |
|---|---|---|---|
| **F1** | Student mobile navigation omitted `Inbox` | Added per-message `read` tracking (`getUnreadCount()`), `"New"` pill + `Mark All Read` button inside `Inbox`, an `Inbox` button with unread badge in Student `.m-header`, an `Inbox` tab with unread badge in the 5-item mobile bottom dock (`Today`, `Jobs`, `Progress`, `Inbox`, `Profile`), and matching unread badge on the desktop sidebar. | **Resolved** — Mobile (`375px`) & Tablet (`768px`) show unread badge `1` on header and bottom dock; clicking `Mark All Read` decrements both to `0` (`overflow: false`). |
| **F2** | Coordinator `Applications` table scrolled horizontally on narrow screens | Replaced JS-only `viewport === 'mobile'` toggling with true CSS responsive containers (`.desktop-only-table` vs `.mobile-only-cards` under `.mobile-mode`, `.tablet-mode`, and `@media (max-width: 768px)`) across **Applications**, **Eligibility**, and **Delivery History**; added Round Status badge, wrapped `Resume Snapshot` & `GitHub` URLs, `Inspect Snapshot` & `Select / Selected` actions on cards, wrapped `.subtabs` at `<= 768px`, and added `Apps` to Coordinator's 5-item mobile bottom dock. | **Resolved** — Real `375px` and `768px` viewports hide `<table>`, show `8` stacked cards with actions, wrap `.subtabs` without clipping (`subtabsWrapped: true`), and clicking `Inspect Snapshot` displays the frozen URL banner (`overflow: false`). |
| **F3** | `.urgent-strip` absent for unsubmitted invited students before cutoff | Expanded `.urgent-strip` (`role="region" aria-label="Action required deadline"`) in `renderStudent()` to surface the highest-priority required action: Final Round reply -> Round 2 reply -> unsubmitted invite before cutoff (`20 Oct 2026, 18:00:00 IST`). Strip disappears completely (`null`) once no action is required (submitted with no pending reply, confirmed Final Round, or after cutoff closes). | **Resolved** — Strip appears for invited unsubmitted `26DEMO001` (`Review & Apply`), `26DEMO003` R2 reply (`Respond Now`), and `26DEMO001` R3 reply (`Confirm Final Round`), and vanishes after submitting or confirming (`urgentText: null`). |
| **F4** | Disabled actions lacked native `disabled` semantics / clear explanations | Applied native `disabled`, `aria-disabled="true"`, and `aria-describedby` reason text to Student `Submit Application` (at exact cutoff), Student `Withdraw Locked` (Final Round), Coordinator `Approve Roster` (bad Excel / already approved), `Export` & `Stage Round 1` (`0` apps), and `Confirm & Publish` buttons (unchecked box), while retaining server-style exact `< cutoff` & withdrawal-lock handler guards. | **Resolved** — Every tested unavailable button reports `disabled: true` with visible explanation text directly tied via `aria-describedby`. |
| **F5** | Synthetic persona switcher discoverability after Login simplification | Kept the finalized **Variation A — Civic Crest Hero** login screen inside `#portalFrame` untouched (`1` button: `Sign in with NIT Delhi Account`). Added quick-switch role pills (`Login`, `Student`, `Coordinator`, `Admin`), helper note (`"Switch roles here — not part of the live portal"`), and a `Tablet (768px)` preview button strictly inside the separate top amber `.demo-bar`. | **Resolved** — Quick role buttons work cleanly across Desktop, Tablet, and Mobile while leaving `#portalFrame` Login pure. |

---

## 3. Agent Review Walkthrough (Automated Chromium CDP + Visual Inspection — NOT Real User Data)

Evaluated **19 Dec 2026** after applying `F1–F5` fixes and the `@media (max-width: 768px)` hero scrim update (`verify_after_all.mjs`, exit code `0`):

| Viewport | Scope / Task | Observed Output | Status |
|---|---|---|---|
| **Desktop (`1360x820`)** | **Approved Login (`Variation A`) + `F5` Demo Bar** | `heading: "Placement Portal"`, `caption: "Administrative Building · NIT Delhi, New Delhi"`, `frameButtons: 1`, `bgLoaded: true`, `logoLoaded: true`, `ctaVisible: true`, `horizOverflow: false`. Quick pills `["Login", "Student", "Coordinator", "Admin"]` verified inside `.demo-bar`. | **PASS (Agent Review)** |
| **Desktop (`1360x820`)** | **T4 & T5 — Bad Import, Disabled Guards, Preview & Admin** | `Approve Roster` (`disabled: true`, `aria-disabled: "true"`, reason: `"Unavailable: Resolve 2 blocking errors above before approving this roster."`), `Export` (`0` apps, `disabled: true`), `Stage R1` (`0` apps, `disabled: true`), `Publish Invites` (unchecked, `disabled: true`). Clean approve -> `Messages` publish: `"Published invitations to 9 recipients (9 In-App + 9 Email). Switch persona to Student to apply."`. Admin quick switch verified (`adminOk: true`). | **PASS (Agent Review)** |
| **Desktop (`1360x820`)** | **T1 & `F3` — Urgent Strip Visibility & Removal** | Unsubmitted invited `26DEMO001` displays `"Action Required: Aster Labs application closes on 20 Oct 2026, 18:00:00 IST. Review & Apply"`. After submitting (`v1`), `.urgent-strip` becomes `null`. After Final Round qualification, R3 strip appears; after clicking `Confirm Final Round`, `.urgent-strip` becomes `null`. | **PASS (Agent Review)** |
| **Desktop (`1360x820`)** | **T2 & `F4` — Exact Cutoff Native Disabled & Snapshot** | At exact cutoff (`20 Oct, 18:00:00 IST`), `Submit Application` has `disabled: true`, `aria-disabled: "true"`, reason: `"Unavailable: Applications closed at the exact cutoff (20 Oct 2026, 18:00:00 IST). New submissions and amendments are no longer accepted."`, and `urgentAtCutoff: null`. Before cutoff, submitting retains `v1` Receipt cleanly. | **PASS (Agent Review)** |
| **Desktop (`1360x820`)** | **T3 — Pending Outcomes & Final Round Lock** | Coordinator shows `3 Pending (Unreported — receive 0 rejection notices)`. `Upload Remaining Results` and `Publish Round 2 Outcomes` execute cleanly. `Withdraw Locked` reports `text: "Withdraw Locked"`, `disabled: true`, `aria-disabled: "true"`, reason: `"Withdrawal is locked upon qualifying for the final round."`. | **PASS (Agent Review)** |
| **Mobile (`375x812`, real viewport)** | **Login + `F1` Inbox + `F2` Cards** | Login CTA visible above fold (`ctaVisibleAboveFold: true`, `overflow: false`). Student bottom dock has `["today", "opportunities", "progress", "inbox", "profile"]`, header & dock unread badges show `"1"` -> `"0"` after `Mark All Read` (`overflow: false`). Note: inside the prototype wrapper, the tall stacked `.demo-bar` pushes the mobile bottom dock past `812px` in real-window captures while the `.m-header` `Inbox [1]` shortcut stays visible at the top. Coordinator `Applications` shows `tableVisible: false`, `cardsVisible: true`, `cardCount: 8`, `subtabsWrapped: true`, `coordDock: ["overview", "eligibility", "applications", "rounds", "messages"]`, working `Inspect Snapshot` banner, `overflow: false`. | **PASS (Agent Review)** |
| **Tablet (`768x1024`)** | **Login, Coordinator `Applications`, Student `Today`** | Login: `overflow: false`, `ctaVisible: true` (mobile teal scrim applied via `@media (max-width: 768px)` for crisp header contrast). Coordinator `Applications`: `cardsVisible: true`, `tableVisible: false`, `overflow: false`. Student `26DEMO003`: `overflow: false`, R2 `.urgent-strip` visible (`"Action Required: Confirm or withdraw from Round 2 before 13 Oct 2026, 18:00 IST. Respond Now"`), `inboxAccessible: true`, and full 5-item bottom dock visible cleanly. | **PASS (Agent Review)** |

---

## 4. Unresolved Accessibility & Validation Requirements (Carried to `3.4` & `8.2`)

1. **No Formal Accessibility / WCAG Compliance Claim:** Prototype fixes improve native semantics (`disabled`, `aria-disabled`, `aria-describedby`, `role="region"`), responsive layout, and readability, **but do not constitute WCAG compliance verification**.
2. **Assistive Technology & Keyboard Audit (`3.4` & `8.2`):** Full tab-order walkthrough, focus trapping in dialogs, live-region announcements (`aria-live`) for feedback banners, contrast-ratio tooling audit (including photo scrims across arbitrary screen heights), and testing with `NVDA`/`JAWS`/VoiceOver remain mandatory before pilot sign-off.
3. **Real Data Density & Multi-Role Stress Test (`3.4` / `6.x`):** Live API latency, loading skeletons, long company/role names, and 15+ custom application form fields remain unverified in the disposable prototype.
4. **Live Human Participant Testing:** Real NIT Delhi student and T&P Coordinator evaluation sessions have **not yet been conducted**.

---

## 5. Participant Observation Sheet (Real Testers — Left Blank Until Supplied)

> **Instructions for Facilitator:** Complete one row per real NIT Delhi student or T&P Coordinator evaluation session using [prototype/index.html](../prototype/index.html) on Desktop, Tablet, and Mobile (`375px`). Do not pre-fill expected answers or fabricate entries.

| Tester ID (Synthetic) | Role | Device & Browser | T1 Deadlines (`Pass/Fail`, Notes) | T2 Right Link (`Pass/Fail`, Notes) | T3 Pending Status (`Pass/Fail`, Notes) | T4 Recipient Preview (`Pass/Fail`, Notes) | T5 Error Recovery (`Pass/Fail`, Notes) | Verbatim Friction / Quotes |
|---|---|---|---|---|---|---|---|---|
| `U-01` | Student | — | — | — | — | — | — | *(Awaiting real participant session)* |
| `U-02` | Student | — | — | — | — | — | — | *(Awaiting real participant session)* |
| `U-03` | T&P Coordinator | — | — | — | — | — | — | *(Awaiting real participant session)* |
| `U-04` | T&P Coordinator | — | — | — | — | — | — | *(Awaiting real participant session)* |
