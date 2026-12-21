# Changelog — Vitaran Operations & Compliance Portal

All notable open-source releases of **Vitaran** are documented here.

---

## v1.0.0 — Open-Source White-Label Release

### Platform & First-Deploy Onboarding
- **White-Label First-Deploy Setup Wizard:** New deployments launch into an interactive Platform Admin (`SUPERADMIN`) onboarding flow to configure Agency Name, Short Code, Location, Distributor Code, Supplying Bottling Plant, Archive Email, Delivery Pockets, and Agency Emblem on first login.
- **Database RPCs (`supabase/schema.sql`, `supabase/migrations/20261212000000_first_deploy_setup.sql`):**
  - Added `public.complete_first_deploy_setup(p_payload jsonb)` (`SECURITY DEFINER`, `SUPERADMIN`-only) to atomically upsert `agency_config`, mark `setupCompleted = true`, and record `FIRST_DEPLOY_SETUP_COMPLETED` in `login_audit_logs`.
  - Added `public.get_public_agency_branding()` (`SECURITY DEFINER`, `anon` + `authenticated`) returning zero-PII branding (`agencyName`, `shortCode`, `distributorType`, `selectedLogo`, `setupCompleted`).
- **Zero-Attribution Open-Source Architecture:** Standardised all roles (`SUPERADMIN`, `EXECUTIVE_DIRECTOR`, `BOARD_CHAIR`, `AGENCY_HEAD`, `OPS_MANAGER`, `SHIFT_SUPERVISOR`, `GODOWN_KEEPER`, `BILLING_CLERK`, `ACCOUNTS`, `DRIVER`, `CO_DRIVER`, `MECHANIC`), schema columns, RLS policies, audit action codes, Edge Functions (`manage-staff`, `extract-form-template`), and backup/sync scripts (`scripts/backup-db.sh`, `scripts/supabase-sync.sh`) with zero hardcoded deployment URLs or project references.

### 3-Tier Role Architecture & Operational Workflows
- **Root Control Plane — Platform Admin (`/superadmin`):** Platform governance, Agency Head capability switches (`HEAD_CAPABILITIES`), role access toggles, agency identity & emblem management, and default reset password configuration.
- **Tier 3 — Executive Director & Board Chair (`/executive`):** Pure read-only boardroom dashboard with RAG posture banner, 2×3 macro scorecard, Board Chair governance strip, historical month-picker charts, delayed read-only manager snapshot mode, and zero-PII read-only `3D Play` access.
- **Tier 2 — Agency Head (`/head`):** 3-tab model (`Command Digest`, `Historical Stats`, `Agency Head Decisions`) covering expense sanctions (`<=₹5k` / `>₹5k`), directives, surprise checks, month-end attendance & EOD stock countersigns, AM/PM report reminder buzzes, cylinder RSP pricing, and staff administration.
- **Tier 1 — Operations Manager (`/manager`) & Frontline Desks (`/godown`, `/billing`, `/accounts`, `/driver`, `/logbook`, `/forms`, `/handover`, `/training`, `/help`):**
  - 4-way trip corroboration (Billing ↔ Godown ↔ Driver ↔ Cashless POS/UPI), blind EOD physical stock lock, and 100% cashless 2-Page Daily Sales Summary (`₹0 Cash`).
  - 6-Department Zero-Vacancy Coverage Gate (`assign_daily_role_override` RPC) before AM/PM report submission.
  - Statutory compliance vault, fire safety audits, 1906 complaint register, trilingual (EN/HI/KN) B&W A4 print templates, and immutable PostgreSQL audit logging (`login_audit_logs`).

### 3D Operational Flow Twin (`/flow-3d`) & UX System
- **Interactive WebGL 3D Campus Twin:** Locally bundled `three` (zero external CDNs, strict CSP) with `● LIVE` (real-time DB-driven active arcs, live in-flight fleet count, live shutter lock state, zero synthetic data) and `▶ DEMO` playback modes, per-role mandatory fill guides, safe dummy-data menu walkthroughs, and RLS-protected `cpo_change_requests` feedback persistence.
- **Visual-First Calm UI & Mobile Ergonomics:** Prominent role top bands, universal Light / Dark theme pill, WCAG 2.1 AA contrast across all tokens, zero-overflow `390×844` mobile layout, and automatic "What's New" release modal + live version watcher.
