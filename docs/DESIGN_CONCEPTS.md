# NIT Delhi Placement Portal — Student Visual Design Concepts (Task 2.1)

> **Document status:** Tasks `2.1`–`2.3` design & prototype specification (authoritative task completion status tracked in [MASTER_DEVELOPMENT_PLAN.md](../MASTER_DEVELOPMENT_PLAN.md)) · 18 December 2026  
> **Authoritative tracker:** [MASTER_DEVELOPMENT_PLAN.md](../MASTER_DEVELOPMENT_PLAN.md)  
> **Scope:** Visual design concept exploration (`2.1`), confirmed selection of **Concept 3 — Civic Clarity**, Coordinator/Admin workspace design (`2.2`), institute logo integration rules, and disposable synthetic interactive prototype (`2.3`).  
> **Selected Direction:** **Concept 3 — Civic Clarity** (`[CONFIRMED]` by Ranjeet on 18 Dec 2026; exact authentic NIT Delhi campus photography remains placeholder until authorized assets are supplied). LPU's portal served strictly as institutional-identity inspiration only.

---

## 1. Three Visual Design Concepts Compared

| Dimension | Concept 1: **Sovereign Crest** | Concept 2: **Vanguard Campus** | Concept 3: **Civic Clarity** |
|---|---|---|---|
| **Visual Identity** | Classic Institute of National Importance gravitas (golden-hour campus quad & arched colonnade) | Contemporary red-brick & sandstone engineering editorial (modernist campus pavilion) | Distraction-free, high-contrast public-service utility (crisp daylight architectural linework) |
| **Provisional Palette** | Institutional Navy `#0F2744`, Action Cobalt `#1D4ED8`, Heritage Gold `#B45309`, Porcelain `#F8FAFC`, Ink `#0F172A` | Brick Terracotta `#9A2B2B`, Charcoal `#18181B`, Slate Teal CTA `#0F766E`, Sandstone Ivory `#FAF8F5` | Civic Teal `#0D4A4E`, Sapphire CTA `#0369A1`, Cool Ice `#F1F5F9`, Pure Ink `#090D16`, Slate Border `#94A3B8` |
| **Provisional Typography** | `Source Serif 4` / Georgia display + `Plus Jakarta Sans` UI + `JetBrains Mono` IDs/cutoffs | `Outfit` geometric headings + `Inter` UI + `IBM Plex Mono` numbers | `Public Sans` throughout + `Roboto Mono` tabular numerals |
| **Desktop Layout** | Persistent `215px` Left Navy Rail + Top Utility Bar + 2-column action-first canvas | Full-width Top Header + Horizontal Tab Strip (`Today`, `Opportunities`, etc.) + pill CTAs | Compact `155px` Teal Rail + Pinned Top Urgent Cutoff Strip + zero-shadow bordered cards |
| **Mobile Layout (`375px`)** | Compact Navy Top Bar + Sticky 5-Tab Bottom Dock (`>=44px` touch targets) | Terracotta Top Bar + Bottom Dock + warm rounded action cards | Teal Top Bar + Bottom Dock + high-contrast `1.5px` bordered cards |

---

## 2. Strengths & Tradeoffs Analysis

### Concept 1 — **Sovereign Crest** *(Navy, Porcelain & Warm Gold)*
- **Strengths:**
  - Instantly conveys formal NIT Delhi institutional authority to recruiters, T&P Officers, and students alike—feeling trustworthy for verified academic/offer records and final-round commitments.
  - Persistent left sidebar scales seamlessly from Student screens (`6` items) to richer Coordinator/Admin drive workspaces (`2.2`) without redesigning the navigation shell.
  - Serif display headings + crisp sans UI + monospace IDs (`26DEMO001`, IST countdowns) create effortless scannability without clutter.
- **Tradeoffs:**
  - Left sidebar consumes `~215px` horizontal space on narrow `1024px–1280px` laptops (mitigable by auto-collapsing below `1024px` or keeping rail compact).
  - Warm gold (`#B45309`) must strictly remain on high-contrast amber badges (`#FEF3C7` background / `#92400E` text) or dark backgrounds, never as light text on white.

### Concept 2 — **Vanguard Campus** *(Terracotta, Sandstone Ivory & Slate Teal)*
- **Strengths:**
  - Warm, memorable, and uniquely distinctive—breaks away from generic blue university templates while echoing Indian brick-and-sandstone campus architecture.
  - Horizontal top tabs leave 100% horizontal viewport width for wide tables, multi-column application forms, and side-by-side diffs.
  - Separating brand heritage (`#9A2B2B` terracotta) from interactive primary CTAs (`#0F766E` slate teal) helps students spot clickable actions quickly.
- **Tradeoffs:**
  - Top tab navigation scales awkwardly if future roles (Coordinators/Admins) need nested drive sub-navigation (`Drive -> Overview / Eligibility / Applications / Rounds / Messages`) alongside global navigation.
  - Warm ivory + crimson accents require extra care so red-tinted urgent banners (`#FEE2E2`) aren't misread as validation/rejection errors instead of informational deadlines.

### Concept 3 — **Civic Clarity** *(Daylight Teal, Cool Slate & Accessibility-First)*
- **Strengths:**
  - Highest WCAG AA+/AAA readability under poor campus Wi-Fi, glare-heavy mobile screens, and `200%` browser zoom (`1.5px` crisp borders, zero drop shadows, pinned top IST cutoff strip).
  - Ultra-lightweight visual assets load almost instantaneously on slow 3G/4G connections (`8.2` readiness).
- **Tradeoffs:**
  - Utilitarian aesthetic feels slightly closer to a government/banking portal than a proud campus showcase on the Login and Officer Demo screens.

---

## 3. Recommendation (Final Selection Left to Project Owner)

**Recommended Direction:** **Concept 1 — Sovereign Crest**, selectively enhanced with **Concept 3's pinned Urgent Cutoff / Action Strip pattern** and **high-contrast `1px–1.5px` card borders**.

**Why:**
1. **Unifies Student, Coordinator, and Admin UX (`2.1` + `2.2`):** The persistent Navy Left Rail gives students clear 1-click access across all 6 views while naturally accommodating Coordinator drive workspaces (`Overview`, `Eligibility`, `Applications`, `Rounds`, `Messages`) in Task `2.2` without jarring shell changes.
2. **Institutional Gravitas + Accessibility:** Navy/Porcelain/Cobalt delivers immediate T&P Officer credibility while avoiding the red/error ambiguity of terracotta on warning banners, and pairing it with Concept 3's crisp border contrast and prominent IST action strip ensures fast, error-free mobile applications.
3. **Final Selection:** Exact branding, palette hex values, typography, and layout choice remain **open for Ranjeet's visual selection** after inspecting the visual artifacts.

---

## 4. Confirmed Design Selection & Guardrails (Accepted 18 Dec 2026)

Ranjeet selected **Concept 3 — Civic Clarity** as the primary visual direction across Student, Coordinator, and Administrator interfaces (explicitly rejecting the Sovereign Crest hybrid):

1. **Consistent Visual Language:** Deep teal sidebar (`#0D4A4E`), sapphire primary actions (`#0369A1`), cool slate canvas (`#F1F5F9`), crisp slate borders (`#94A3B8` / `#CBD5E1`), and clean typography (`Public Sans` / UI sans + `Roboto Mono` tabular numerals).
2. **Conditional Urgent IST Deadline Strip:** Displayed only when an urgent deadline or pending confirmation applies, with a compact non-obstructive mobile banner.
3. **Collapsible Sidebar for Wide Tables:** Desktop sidebar collapses smoothly to `64px` (`[`), freeing horizontal space for administrative rosters and multi-column recruitment workflows.
4. **Clean Production Copy:** Zero internal development terminology, policy question IDs (`Q01–Q19`), technical implementation labels, or ambiguous operational jargon (replace terms like `"Stage Delta"` with clear wording such as **`"Upload Remaining Results"`**).
5. **Institute Logo & Authentic Assets:** Replace temporary `"ND"` branding with the supplied NIT Delhi institute logo (`prototype/assets/nitd-logo.png`, plus `nitd-logo-white.svg`) on a suitable light (`#FFFFFF`) background preserving original navy crest proportions and colors—prominent on Login and compact across Student, Coordinator, and Admin headers. Login uses the authorized full-bleed NIT Delhi Administrative Block photograph (`prototype/assets/admin_block_building.png`, `3840x2560`) with restrained dark teal contrast scrims and zero inset photo cards.
6. **Verified Accessibility Only:** Prioritize keyboard navigation, readable typography, contrast, and responsive layouts; never claim WCAG compliance without formal verification (`2.4`, `8.2`).
7. **Usability Over Decoration:** Keep interfaces uncluttered and task-focused.

---

## 5. Coordinator & Admin Workspace Design (`Task 2.2` — Civic Clarity)

Built directly on **Concept 3 — Civic Clarity**, covering 7 full-height Desktop (`1440px`, collapsible rail) and Mobile (`375px`, stacked zero-scroll cards) views (`coordinator_civic_clarity.html` + `coord_view1–7.png`):
1. **Drive Overview (`Overview`):** Assigned drive switcher, conditional urgent cutoff strip, pending appeals/results queue, context-aware lifecycle actions, and collapsible teal rail (`64px` collapsed / `196px` expanded).
2. **Eligibility Import Safety (`Eligibility`):** Clearly separates **Blocking Errors (`2`)**, **Warnings (`1`)**, and **Omitted Previously-Approved (`1` — `Needs Review`, never marked rejected)**, disables approval until `0` blocking errors, and sends `0` automatic notifications.
3. **Applications & Bulk Operations (`Applications`):** Roll-number search, role/round/status filters, keyboard navigation (`↑`/`↓`, `Space`), explicit **Selection Scope** (`3` on page vs. `Select all 8 matching`), explicit bulk action buttons (`Export Selected`, `Stage for Round 1`, `Clear`), zero-horizontal-scroll mobile cards, and approved export allowlist notice.
4. **Recruitment Rounds (`Rounds`):** Contrasts an **incomplete/partial Round 1** (`3 Qualified`, `2 Unsuccessful`, `3 Pending / Unreported` with `0` notices) against a **complete Round 2** (`1 Qualified for Final`, `1 Withdrawn Pre-Final`, `1 Unsuccessful`), noting final-round withdrawal lock.
5. **Notification Safety & Delivery History (`Messages`):** Shows exact recipients, Subject + Body message previews, channel-wise counts (`3 In-App + 3 Email`, `2 In-App + 2 Email`), explicit confirmation checkbox guard before publishing, and In-App vs. Email delivery history (`Uncertain — Reconcile`).
6. **Administrator Governance (`Admin Queue`):** Restricted Administrator session (`#102A43` governance rail, hidden from Coordinator sidebars) prioritizing conflict referrals, missing offer writebacks, academic corrections, and delivery exceptions.
7. **Action Feedback States (`Feedback States`):** Standardized Civic Clarity Loading, Success, Stale-Preview Failure, Empty Appeals, and Confirmation Dialog patterns.

---

## 6. Disposable Synthetic Prototype (`Task 2.3` — `prototype/`)

Built as a strictly disposable, local, zero-scaffolding HTML/CSS/JS prototype in [prototype/index.html](../prototype/index.html) (`styles.css`, `app.js`, local `assets/nitd-logo.png`, `assets/nitd-logo-white.svg`, `assets/admin_block_building.png`) using 100% synthetic data:
- **Visibly Separate Demo Controls:** Top amber-bordered bar (`Persona`, `Demo Clock`, `Login Layout` (`A` / `B`), `Desktop / Mobile (375px)`, `Load Mid-Drive Demo`, `Reset Flow`) clearly isolated from the Civic Clarity portal screens.
- **Linked Interactions Covered:** Incorrect Excel import (`Duplicate in File` + `Unknown Roll Number` blocking approval) $\rightarrow$ clean Excel recovery $\rightarrow$ explicit confirmation invite publish $\rightarrow$ Student view & `Apply` with frozen resume link & `< cutoff` clock test $\rightarrow$ `26DEMO010` private appeal approval $\rightarrow$ Round 1 partial results (`Pending` receives `0` rejections) $\rightarrow$ `Upload Remaining Results` (clear copy) $\rightarrow$ Round 2 `Confirm` / `Withdraw` / targeted reminder $\rightarrow$ Round 3 final lock + Administrator governance queue.
- **Confirmed Signature Login (`Variation A — Civic Crest Hero`, Approved 18 Dec 2026):** Desktop uses a `55fr 45fr` split with full-bleed `assets/admin_block_building.png` (`object-position: 56% 48%` desktop, `center 44%` mobile) and a restrained dark teal gradient overlay preserving natural daylight architecture while ensuring text legibility. Features a prominent light-backed (`#FFFFFF`) NIT Delhi crest lockup (`78px` desktop / `60px` mobile), caption **`"Administrative Building · NIT Delhi, New Delhi"`**, heading **`"Placement Portal"`**, zero promotional cards or technical jargon, and a single prominent Sapphire CTA (**`"Sign in with NIT Delhi Account"`**). Variation B (`Institutional Split Canvas`) was evaluated and superseded by Variation A; synthetic persona switching remains isolated inside the top Prototype Demo Bar.
