# VITARAN Design System — `DESIGN.md`

> **Vitaran LPG Agency (White-Label Indane LPG Operations & Compliance Portal)**
> Design System Standard: `VoltAgent/awesome-design-md` (9-Section Specification + Visual-First Redesign)
> Implementation Layer: `src/styles/calm.css` + `src/styles/visual-redesign.css` (loaded last in `src/main.js`) + `src/components/flowKit.js` + `src/components/visualKit.js` + `src/components/execStatsCharts.js`

---

## 1. Visual Theme & Atmosphere

VITARAN is a high-trust **Operate Mode** LPG distribution and financial reconciliation platform used daily by LPG Distribution Network station leadership, office clerks, accounts staff, godown keepers, and outdoor delivery drivers across desktop monitors and sunlit 390px Android phones.

### Aesthetic Direction
- **Linear Precision + Notion Calm Warm-Neutral Light Canvas + Refactoring UI WCAG AA Cool-Slate Contrast + LPG Distribution Network / Indane Operational Dignity.**
- **Calm Monochrome Light-First:** 90%+ of every viewport is crisp neutral canvas (`#F7F7F5`) and clean white work surfaces (`#FFFFFF`). Color is rationed exclusively for **one primary action**, **semantic status** (verified, warning, critical variance), and a **4px role-orientation hairline**.
- **One Task at a Time:** Users must never face 5 competing cards, 4 duplicate alert banners, and 3 side-by-side forms simultaneously. Every dense workflow resolves into a focused **Workbench** (one trip, one plant receipt, one vehicle tally, one safety checklist) with clear step progression and calm secondary disclosures.
- **Dignified Institutional Clarity:** Zero consumer-app gimmicks, zero glassmorphism fog, zero decorative gradients, zero infinite pulsing dots. Information hierarchy does the heavy lifting—through typography, spacing, tabular alignment, and quiet 1px borders.

---

## 2. Color Palette & Semantic Roles

Every foreground/background combination in both Light and Dark modes is mathematically verified to exceed **WCAG 2.1 AA (`>= 4.5:1` for normal text, `>= 3.0:1` for large text and interactive boundaries)**.

### 2.1 Light Mode Surfaces & Ink (Default)

| Token (`calm.css`) | Hex | Role | Verified Contrast |
|---|---|---|---|
| `--canvas-bg` | `#F7F7F5` | Warm-neutral page canvas (reduces monitor glare) | Base |
| `--surface-solid` | `#FFFFFF` | Primary card, workbench, modal & input surface | Base |
| `--surface-subtle` | `#F3F4F6` | Table headers, quiet segmented bar tracks, disclosure headers | Base |
| `--border-hairline` | `#E4E6EB` | Default 1px card, divider & table border | Subtle structure |
| `--border-strong` | `#CBD2DC` | Input borders, interactive outlines, hover borders | Clear boundary |
| `--ink-primary` (`--slate-900`) | `#111827` | Headings, figures, primary body copy | `17.74:1` on `#FFF` |
| `--ink-secondary` (`--slate-700`) | `#4B5563` | Supporting labels, table headers, secondary metadata | `7.56:1` on `#FFF` |
| `--ink-muted` (`--slate-500`) | `#576375` | Timestamps, helper captions, disabled/upcoming labels | `6.09:1` on `#FFF` / `5.68:1` on `#F7F7F5` |
| `--brand-navy` | `#0F2942` | Institutional crest, brand wordmark, print headers (not a competing CTA button) | `14.83:1` on `#FFF` |

### 2.2 Dark Mode Surfaces & Ink (`html[data-theme="dark"]`)

| Token (`calm.css`) | Hex | Role | Verified Contrast |
|---|---|---|---|
| `--canvas-bg` | `#0F1115` | Deep cool-charcoal canvas (never pure `#000` wash) | Base |
| `--surface-solid` | `#161920` | Primary card, workbench & modal surface | Base |
| `--surface-subtle` | `#1F242E` | Table headers, segmented tracks, elevated rows | Base |
| `--border-hairline` | `#282E3A` | Default 1px card & divider hairline | Subtle structure |
| `--border-strong` | `#3B4456` | Input borders & interactive outlines | Clear boundary |
| `--ink-primary` (`--slate-900`) | `#F3F4F6` | Headings, figures, primary copy | `15.98:1` on `#161920` |
| `--ink-secondary` (`--slate-700`) | `#C7CDD6` | Supporting labels, table headers | `11.00:1` on `#161920` |
| `--ink-muted` (`--slate-500`) | `#94A0B2` | Captions, metadata, upcoming workflow steps | `6.64:1` on `#161920` / `5.87:1` on `#1F242E` |

### 2.3 Action & Semantic Status Palette

| Role | Light Fill / Text | Light CR | Dark Fill / Text | Dark CR |
|---|---|---|---|---|
| **Primary CTA** (`.btn-primary`) | `#0B57D0` / `#FFFFFF` (hover `#0842A0`) | `6.39:1` | `#2563EB` / `#FFFFFF` (hover `#1D4ED8`) | `5.17:1` |
| **Success CTA** (`.btn-success`) | `#15803D` / `#FFFFFF` | `5.02:1` | `#15803D` / `#FFFFFF` | `5.02:1` |
| **Destructive CTA** (`.btn-danger`) | `#B91C1C` / `#FFFFFF` | `6.47:1` | `#B91C1C` / `#FFFFFF` | `6.47:1` |
| **Badge — Info / Blue** (`.badge-blue`, `.badge-navy`) | `#EFF6FF` / `#0B4F9E` | `7.35:1` | `#172554` / `#93C5FD` | `8.15:1` |
| **Badge — Verified / Green** (`.badge-green`) | `#ECFDF5` / `#166534` | `6.77:1` | `#143324` / `#86EFAC` | `9.78:1` |
| **Badge — Warning / Amber** (`.badge-amber`) | `#FFFBEB` / `#92400E` | `6.84:1` | `#38260B` / `#FDE68A` | `11.63:1` |
| **Badge — Critical / Red** (`.badge-red`) | `#FEF2F2` / `#991B1B` | `7.60:1` | `#3B1219` / `#FCA5A5` | `8.60:1` |
| **Badge — Neutral / Slate** (`.badge-slate`) | `#F1F5F9` / `#334155` | `9.45:1` | `#232834` / `#CBD5E1` | `9.93:1` |
| **Indane Flame Accent** (crest & brand mark only) | `#FFF7ED` / `#9A3412` | `6.88:1` | `#3B1E08` / `#FDBA74` | `9.06:1` |
| **Critical Tripwire Bar** (`<=36px` urgent only) | `#FEF2F2` / `#991B1B` (1px `#FECACA` bottom) | `7.60:1` | `#2D1216` / `#FCA5A5` (1px `#7F1D1D` bottom) | `9.15:1` |

### 2.4 Prominent Full-Width Role Top Bands & Theme Pill

Each role group gets a distinct full-width role top band (`ROLE_BAND_META`) paired with high-contrast `#FFFFFF` role text (`View Only` badge on `/executive`) and a prominent segmented `Light | Dark` pill (`#topbar-theme-btn` / `#login-theme-btn`):

| Role Group (`ROLE_BAND_META.theme`) | Roles Covered | Top Band Color | Label Standard |
|---|---|---|---|
| **Platform Admin (`slate`)** | `SUPERADMIN` | `#0F172A` (Deep Slate) | `Platform Admin` |
| **Command (`crimson`)** | `Agency Head` | `#BE123C` (Crimson) | `Agency Head Command` |
| **Management (`green`)** | `OPS_MANAGER`, `SHIFT_SUPERVISOR` | `#15803D` (Forest Green) | `Management` (never `"Sup/Mgr"`) |
| **Finance (`blue`)** | `ACCOUNTS`, `BILLING_CLERK` | `#0B57D0` (Cobalt Blue) | `Billing & Accounts` |
| **Ground Staff (`violet`)** | `GODOWN_KEEPER`, `DRIVER`, `CO_DRIVER`, `MECHANIC` | `#6D28D9` (Violet) | `Ground Operations` |
| **Executive (`magenta`)** | `EXECUTIVE_DIRECTOR`, `BOARD_CHAIR` | `#831843` (Deep Magenta-Maroon) | `View Only` (`/executive`) |

---

## 3. Typography Rules

### 3.1 System-Native CSP-Safe Font Stack
External font hosts are prohibited by CSP (`font-src 'self'`). VITARAN uses zero-latency native OS typography with crisp Devanagari (Hindi) and Kannada fallback:

```css
--font-sans: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto,
             "Noto Sans", "Noto Sans Devanagari", "Noto Sans Kannada", sans-serif;
--font-mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
```

### 3.2 Strict 6-Step Modular Integer Scale
Half-pixel sizes (`14.5px`, `12.5px`, `13.5px`) and fractional weights (`650`) are **banned**. Every text element maps to one of six integer sizes and four standard weights (`400`, `500`, `600`, `700`):

| Step | Size | Line Height | Allowed Weights | Usage |
|---|---|---|---|---|
| **XS (Meta / Badge / Table Head)** | `12px` | `1.35` (`16px`) | `500`, `600` | Status pills, uppercase micro-labels (`letter-spacing: 0.04em`), timestamps, helper notes |
| **SM (Secondary / Controls)** | `13px` | `1.40` (`18px`) | `400`, `500`, `600` | Secondary buttons, table cells, tabs, segmented controls, sidebar nav items |
| **Base (Body / Inputs)** | `14px` | `1.50` (`21px`) | `400`, `500`, `600` | Default body text, form labels, form inputs (mobile inputs use `16px` to prevent iOS zoom) |
| **MD (Section / Card Title)** | `16px` | `1.35` (`22px`) | `600`, `700` | Card titles, workbench step headings, modal titles (`letter-spacing: -0.01em`) |
| **LG (Page Title / Metric Value)** | `20px` | `1.25` (`25px`) | `600`, `700` | `renderPageHeader` H1, compact metric-row values (`letter-spacing: -0.015em`) |
| **XL (Hero Stat / Primary Odo)** | `24px` | `1.20` (`29px`) | `700` | Driver primary stepper totals, key variance figures (`letter-spacing: -0.02em`) |

### 3.3 Numeric Precision & Trilingual Readability
- **Mandatory `font-variant-numeric: tabular-nums;`** on all currency (`₹`), cylinder counts, odometer km, variance diffs, dates, and table `<td>` cells so vertical columns align cleanly.
- **Never truncate Hindi/Kannada labels aggressively:** Buttons and safety cards in Driver/Godown views allow 2-line wrapping (`line-height: 1.3`) so `t()` strings never clip mid-syllable.

---

## 4. Elevation, Borders & Depth

VITARAN replaces Apple "Liquid Glass" translucency with **crisp opaque surfaces and 1px structural hairlines**. Removing `backdrop-filter` eliminates GPU jank on budget Android phones and improves legibility in bright outdoor sunlight.

### 4.1 Zero-Blur Surface Law
- `backdrop-filter` and `-webkit-backdrop-filter` are **explicitly set to `none`** on all cards, topbars, sidebars, drawers, tables, and alert strips.
- Every surface uses a solid opaque background (`--surface-solid` or `--surface-subtle`) separated by a crisp `1px solid var(--border-hairline)`.

### 4.2 3-Tier Shadow Grammar
| Tier | Token | Value (Light) | Value (Dark) | Allowed Components |
|---|---|---|---|---|
| **Tier 0 — Flat** | `--shadow-none` | `none` | `none` | All `.card`, `.kpi-tile`, workbenches, metric rows, tables, disclosures, sidebars |
| **Tier 1 — Active Control** | `--shadow-xs` | `0 1px 2px rgba(17, 24, 39, 0.06)` | `0 1px 2px rgba(0, 0, 0, 0.35)` | Active pill inside `.sub-seg-bar`, checked `.switch` thumb, focused primary control |
| **Tier 2 — Floating Overlay** | `--shadow-popover` | `0 10px 28px rgba(17, 24, 39, 0.12), 0 1px 3px rgba(17, 24, 39, 0.06)` | `0 14px 36px rgba(0, 0, 0, 0.55), 0 0 0 1px #282E3A` | **ONLY** modals (`.modal-box`), topbar `<details>` popovers (Flow / Alerts), toasts, and slide-over drawer |

### 4.3 Corner Radii
- Cards, Workbenches, Modals: `10px` (`--radius-card`)
- Buttons, Inputs, Disclosures, Row Cards: `8px` (`--radius-control`)
- Status Badges & Role Pills: `999px` (full pill) or `6px` (compact square-pill for numeric counts)

---

## 5. Component Stylings

### 5.1 Button Hierarchy — Strict 1 Primary CTA Law
Every screen fold and every active workbench card may display **at most ONE primary solid button** (`.btn-primary` or `.btn-success` for final sign-off/sanction). All sibling actions step down cleanly:
1. **Primary (`.btn-primary` / `.btn-success`):** Solid AA fill (`#0B57D0` or `#15803D`), white `#FFFFFF` text, `font-weight: 600`.
2. **Secondary (`.btn-outline`):** Solid `--surface-solid` background, `1px solid var(--border-strong)`, `--ink-primary` text. Used for secondary utilities ("Preview", "Print", "Copy for Chat", "Export").
3. **Ghost (`.btn-ghost`):** Transparent background, zero border at rest, `--ink-secondary` text; subtle `--surface-subtle` fill on hover. **Mandatory for `#topbar-logout-btn`** (retired from solid red `.btn-danger`), disclosure toggles, and row-level cancel links.
4. **Destructive (`.btn-danger`):** Reserved strictly for irreversible actions inside confirmation dialogs or explicit reject/void actions—never for routine navigation or Logout.
5. **`.btn-navy` Retired:** Any legacy `.btn-navy` is normalized in `calm.css` to secondary `.btn-outline` so two competing dark buttons never fight on screen.

### 5.2 Badges & Status Pills
- **Max 1 status pill per table row or action card.** Secondary metadata renders as calm `--ink-muted` text separated by middots (`•`), never as a rainbow parade of 3–4 pills.
- All `.badge-*` classes use the verified AA tinted background + dark text pairings from Section 2.3 (`12px`, `font-weight: 600`, `padding: 2px 8px`).

### 5.3 Navigation Tabs & Sub-Segment Controls
- **Primary View Tabs (`.tabs`):** Clean Linear-style horizontal bar with `1px solid var(--border-hairline)` bottom rule. Inactive tabs are `--ink-secondary` (`13px`, `500`); the active tab uses `--ink-primary` (`600`) with a crisp **`2px solid var(--apple-blue)` bottom underline**—no bulky floating rounded boxes.
- **Secondary Sub-Segments (`.sub-seg-bar`):** Quiet inline pill track (`--surface-subtle`, `padding: 3px`, `border-radius: 8px`). The active segment sits on `--surface-solid` with `--shadow-xs` and `--ink-primary` text.

### 5.4 Switches, Inputs & Focused Row-Review Modals
- **Native `.switch` Toggles:** Mandatory for binary governance mandates, Agency Head capability flags (`head_caps`), and onboarding delegations—rendered in a clean single-column list (`Label + 1-line description` left, `40×22px` accessible switch right), never as a 9-box `.grid-2` card wall.
- **Form Inputs:** `min-height: 40px` desktop / `44px` coarse pointer, `1px solid var(--border-strong)`, `background: var(--surface-solid)`, clear `2px` focus ring.
- **Focused Row-Review Modals (`openModal`):** Tables display clean scannable rows with **1 single action button** (e.g., `Review →`, `Verify →`, `Preview & Print →`). Remarks inputs, sanction/reject toggles, and multi-field edits open inside a calm, centered `openModal` dialog rather than cramming `<input>` + `<select>` + 3 buttons into a table `<td>`.

---

## 6. Card, Surface & One-Task Workbench Architecture

### 6.1 The Max-1-Card-Deep Law
- **`.card > .card` is strictly banned.** Never place a bordered/padded card inside another card.
- **Decorative `border-left: 4px solid ...` stripes on cards/items are banned.** Status is communicated via a single AA status pill or a subtle 8px static dot, never heavy colored left bars.
- Sections inside a single `.card` use flat `1px solid var(--border-hairline)` horizontal dividers and generous whitespace (`16px–20px`), never inner boxes.

### 6.2 The 5 `flowKit.js` Focus Primitives
All redesigned views compose from these 5 pure, CSP-safe helpers in `src/components/flowKit.js` (alongside the 5 preserved legacy exports `deepLinkTo`, `consumePendingAnchor`, `renderFocusStrip`, `bindFocusStrip`, `renderSubSegmentBar`):

1. **`renderPageHeader({ title, subtitle, meta, badges, primaryActionHtml, secondaryActionsHtml })`** — Replaces bulky `.hero-banner` gradient boxes. Single flat horizontal header band with `20px` H1 + 1-line muted subtitle left and at most 1 primary + 1 secondary action right.
2. **`renderMetricRow(items)`** — Single slim border-divided horizontal stat strip displaying 2–4 tabular-nums metrics (`12px` uppercase label, `20px` value). Collapses cleanly to a 2×2 grid on mobile.
3. **`renderWorkbench({ id, title, stepLabel, items, activeId, itemAttr, emptyHtml, bodyHtml, footerHtml })` + `bindWorkbench(...)`** — Core **One-Task-at-a-Time** engine (Manager Trip Corroboration, Manager Plant Receipts, Billing Vehicle Tally, Godown Staggered Safety Checklists). Compact queue rail + `← Prev` / `Next →` above **exactly ONE active work canvas** with all required math inline.
4. **`renderActionCard({ id, title, subtitle, meta, badgeHtml, bodyHtml, actionHtml, tone })`** — Flat hairline row-card (`1px solid var(--border-hairline)`, zero `border-left: 4px solid`).
5. **`renderDisclosure({ id, summary, count, badgeClass, open, bodyHtml })`** — Native `<details class="calm-disclosure">`, automatically expanded by `consumePendingAnchor()` when deep-linked.

---

## 7. Layout, Shell Chrome Budget & Grid Principles

### 7.1 Strict 4px Spacing Scale
All margins, paddings, and gaps use multiples of `4px`: `4px` · `8px` · `12px` · `16px` · `20px` · `24px`.

### 7.2 Shell Chrome Budget (`<= 130px` Pre-Canvas Target)

| Shell Layer (Top → Bottom) | Target Height | Rules |
|---|---|---|
| 1. Role-Accent Hairline | `4px` | Full-width solid `--role-accent` bar at viewport top (`y = 0`) |
| 2. Slim App Topbar (`.app-topbar`) | `52px` | Left: Drawer menu + Brand + AA Role Pill (+ inline switcher if multi-role). Right: **Flow `<details>` popover** (`#vitaran-flow-collapsible`), **Alerts `<details>` popover** (`#vitaran-alerts-collapsible`), Theme/Lang quick toggle, quiet ghost **Logout** (`#topbar-logout-btn`). |
| 3. Critical Tripwire Bar *(conditional)* | `0px` idle / `<= 36px` urgent | Rendered **ONLY** when `urgentNoticesCount > 0`. Single line: red static dot + concise urgent count/summary + 1 `Review Urgent →` button opening Alerts popover. |
| 4. Page Header + Primary Tabs | `~68px` | `renderPageHeader` + underline `.tabs` |
| **Total Chrome Before Work Canvas** | **`<= 124px` idle** (`<= 160px` urgent) | **Strictly under the `130px` idle ceiling.** |

### 7.3 The Max-2-Surface Alert Law
Any operational alert, variance, expiry, or pending approval may appear in **AT MOST TWO surfaces** simultaneously:
1. **Surface 1 (Global):** Topbar **Alerts `<details>` Popover** (`#vitaran-alerts-collapsible`) — plus the conditional `<=36px` critical tripwire if urgent.
2. **Surface 2 (Point of Action):** The exact target tab, workbench header, or action row where the user resolves it.

**Eliminated:** Redundant view-level `renderFocusStrip` alert echoes and stacked 2×–5× page-top `CRITICAL` banners. All **19 non-negotiable operational signals** remain guaranteed via Surface 1 + Surface 2 with working deep-links.

---

## 8. Responsive & Outdoor Field Ergonomics

- **Coarse pointers (`@media (pointer: coarse)`) & `<768px`:** All interactive buttons, tabs, pills, disclosures, and checkboxes enforce `min-height: 44px` and `min-width: 44px`.
- **Driver & Godown Outdoor Controls:** Primary `-` / `+` cylinder steppers, odometer chips, 10-card visual safety checklist tiles, and primary submit CTAs enforce **`min-height: 48px`** with crisp borders and `16px` input font size.
- **2-Step Mobile Focus Flows (Driver):** Start Trip (`1. Safety Check Grid` → `2. Odo & Cylinders`), Close Trip (`1. End Odo & Photo` → `2. Deliveries & Rejections`).
- **360px–480px Zero-Overflow Guardrails:** `html, body { overflow-x: hidden; }`, scrollable `.table-wrap`, anchored mobile topbar popovers.
- **B&W A4 Print Isolation (`src/styles/print.css`):** Loaded last (`media="print"`), resets canvas/ink to `#FFFFFF`/`#000000` and hides all shell chrome, popovers, tripwires, and workbench rails (`display: none !important`).

---

## 9. Signature Quirks & Hard Anti-Patterns (The Ban List)

1. **Canonical Role Top-Band Palette Only:** Always use the Section 2.4 role top bands (`#831843` Executive Director / Board Chair, `#BE123C` Agency Head, `#15803D` Management, `#0B57D0` Billing/Accounts, `#6D28D9` Ground Staff, `#0F172A` Platform Admin) and high-contrast dark `.btn-outline` (`#1E2A2E` bg / `#F2F0EA` text).
2. **ZERO `backdrop-filter` blur on cards, drawers, or panels:** Opaque surfaces + 1px hairlines only.
3. **ZERO nested cards (`.card > .card`):** Flatten into hairline-separated sections or a `renderWorkbench` step.
4. **ZERO `border-left: 4px solid` status stripes on cards:** Use 1 clean AA status pill or static 8px dot.
5. **ZERO infinite CSS pulse/bounce animations** (`vitaranPulse`, pulsing dots, blinking arrows) on live dashboards.
6. **ZERO white-on-white or low-contrast badges** (fixes `executiveView.js:288, 297, 300`). Always use semantic AA classes.
7. **ZERO half-pixel font sizes or fractional weights:** Strictly `12/13/14/16/20/24px` and `400/500/600/700`.
8. **ZERO competing solid primary buttons:** Max 1 `.btn-primary` / `.btn-success` per fold/card. Retire `.btn-navy`. `#topbar-logout-btn` is strictly a quiet ghost button.
9. **ZERO 3×–5× alert repetition:** Obey the Max-2-Surface Alert Law.
10. **ZERO multi-form side-by-side walls:** Never render 2–5 checklists simultaneously in `.grid-2`. Use `renderWorkbench` or `renderDisclosure`.
11. **ZERO table-cell form cramming:** Keep table rows scannable with 1 row-review trigger opening `openModal`.
12. **ZERO inline raw 32-column A4 template dumps:** Catalog print templates as clean rows with `Preview & Print →` modal triggers.
13. **NEVER hide 4-way variance math:** Manager Trip Corroboration and DSS Stage 1 & 2 display exact Billing vs. Godown vs. Driver vs. POS/UPI figures and live variance deltas inline.
14. **NEVER remove or bury Copy-for-Chat handover:** Superadmin/Agency Head handover (`Copy for Chat`) and `<=₹5k` Sanction vs `>₹5k` Recommend distinctions remain immediately clear and 1-click accessible.
15. **ZERO rank titles in UI copy** (use job roles, e.g. Godown Keeper, Billing Clerk).
16. **ZERO OTP mentions in UI copy.**
17. **ZERO inline JS event handlers (`onclick=`, `onchange=`, `onsubmit=`).**
18. **NEVER break preserved DOM IDs or `sessionStorage` deep-link keys.**
19. **ZERO truck icons (`3W` & `2W` only):** Delivery fleet visuals must render 3-wheelers (`3W`) and 2-wheelers (`2W`) exclusively.
20. **NEVER use `"Sup/Mgr"` copy:** Label Management roles cleanly as `Management`.
21. **Executive History Collapsed Ab Initio:** Historical Sale/Stats and Agency Head/Manager contacts on `/executive` stay hidden until clicked.
22. **Executive Vehicles Show `Out` / `Idle` Only:** Never expose vehicle registration numbers, driver names, zones, or cylinder counts on `/executive` (clickable details belong on `/head`).
