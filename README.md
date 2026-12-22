# Vitaran — free operations portal for LPG gas agencies

Vitaran is a free, mobile-first web app for running an Indane (IOCL) LPG gas agency in India: daily cylinder deliveries, godown stock, cashless settlement, staff roles and the statutory registers, on phones in the field and a desk in the office. It runs on free tiers (Vite, Supabase, Cloudflare Pages) and has a demo mode that needs no setup.

I built it to run my own IOCL dealership.

## What it covers

A mobile-first, zero-cost (`$0/month`), database-enforced **Zero-Trust Operations & Statutory Compliance Portal** for **Vitaran LPG Agency (VITARAN)** (Open-Source White-Label Indane LPG Distributorship Portal), compliant with:
- **OISD-STD-144 & OISD-STD-150** (Godown & Vehicle LPG Safety)
- **PESO SMPV & Gas Cylinder Rules (2016)** & **Legal Metrology (Weights & Measures)**
- **IOCL MDG Section 11** (Stock Registers, SQC/PDI Weight Checks, 1906 Complaint Register, Inspection Book)
- **CMVR Rule 9 / 129 / 137** (Commercial DL, Hazardous Goods Endorsement, PUC, Insurance, Vehicle Logbook)
- **HSSC NSQF (`HYC/Q3201`, `HYC/Q3401`, `HYC/Q3301`)** & PMKVY RPL Type-4 (BICE) Batch Nomination

> **Why it exists.** I designed Vitaran to run my own IOCL (Indane) LPG dealership: daily deliveries, godown stock, cashless settlement and the statutory registers, on phones in the field and a desk in the office. The IOCL and Indane names in the code are there because that is the network it was built for.
>
> **Not affiliated.** Vitaran is an independent project. It is not made, endorsed or supported by Indian Oil Corporation Ltd (IOCL). "IOCL", "Indian Oil" and "Indane" are trademarks of their owner and are used here only to describe what the software works with. The Apache 2.0 licence gives no rights to those names.
>
> **Before real use:** change the default reset password in Platform Admin settings on first setup. The initial value is published in this repository.

---

## 1. Architecture & Security Highlights ($0/Month Stack)

```text
 Phones in the field / office desk                 Cloudflare Pages (free)
 ┌────────────────────────────────┐   HTTPS      ┌─────────────────────────────┐
 │ Delivery staff · Godown keeper │ ───────────> │ Static Vite build (PWA)     │
 │ Billing clerk · Manager · Head │ <─────────── │ CSP script-src 'self',      │
 └────────────────────────────────┘              │ no CDNs, noindex headers    │
                │                                └─────────────────────────────┘
                │ Supabase JS (anon key + user session)
                v
 ┌──────────────────────────────── Supabase (free) ─────────────────────────────┐
 │ Auth: mobile number + password ──> roles: Head > Manager > Staff             │
 │                                                                               │
 │ PostgreSQL with row-level security on every table                            │
 │   deliveries ─> cash/UPI settlement ─> end-of-day stock lock ─> registers    │
 │   godown stock & empties · vehicles & papers · staff handover · audit log    │
 │                                                                               │
 │ Edge Functions: staff management and resets, form-template extraction       │
 │ Private storage: vehicle papers, odometer photos (60-second signed links)    │
 └───────────────────────────────────────────────────────────────────────────────┘

 A day in the agency:
 Morning stock open ─> trips assigned ─> deliveries on phones ─> cashless settlement
      ─> empties back to godown ─> blind closing count ─> manager locks the day
      ─> statutory registers and A4 print-outs generated from the same records
```


- **Frontend:** Vite + Modular Vanilla ES6+ JS + HTML5 + CSS3 (no external CDNs; high-contrast B&W A4 Portrait & Landscape `@media print` PDF export).
- **Static Edge Hosting (Cloudflare Pages Free Tier):**
  - `public/robots.txt` blocks all search crawlers (`Disallow: /`).
  - `public/_headers` enforces `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `X-Robots-Tag: noindex, nofollow`, and a strict `Content-Security-Policy` (`script-src 'self'`).
  - SPA client routing is handled by `wrangler.jsonc` (`not_found_handling: single-page-application`).
- **Backend, Auth & Private Storage (Supabase Free Tier):**
  - 10-digit Mobile Number (`<mobile>@vitaran.internal`) + password authentication (min. 6 characters).
  - **Strict PostgreSQL RLS** (`supabase/schema.sql`) enforces `is_active = true` and the 3-tier `role_rank` hierarchy (`Rank 1 Agency Head` > `Rank 2 Operations Manager` > `Rank 3 Operational Staff`) directly in the database.
  - **Immutable Audit Trail (`login_audit_logs`):** `REVOKE UPDATE, DELETE` + trigger blocking mutations for **all users including Agency Head**.
  - **Private Storage (`vehicle-docs`):** Non-public bucket using 60-second signed URLs for PUC, Insurance, Statutory PDFs, compressed EOD Odometer photos, and Repair bills.

---

## 2. Quick Local Run (Demo Sandbox Mode)

When `.env` is not configured, the dev server (`npm run dev`) automatically runs in **`DEMO MODE`** using `localStorage` with pre-seeded VITARAN records and identical rank/RLS rules:

```bash
npm install
npm run dev
```

Demo quick-login accounts on `/` (PINs shown on Demo quick-fill buttons):
- **Agency Head (Rank 1):** `9845000001` / `111111`
- **Operations Manager (Rank 2):** `9845000002` / `222222`
- **Shift Supervisor (Rank 3):** `9845000003` / `333333`
- **Godown Keeper (Rank 3):** `9845000004` / `444444`
- **Driver Ramesh (Rank 3):** `9845000005` / `555555`
- **Billing Clerk (Rank 3):** `9845000008` / `888888`
- **Accounts (Rank 3):** `9845000009` / `999999`
- **Inactive Ex-Driver (Test Lockout):** `9845000099` / `000000`

---

## 3. Production Setup: Supabase + Cloudflare Pages

### Step A: Supabase Database, Storage & RLS
1. Create a free Supabase project at <https://supabase.com>.
2. Open **SQL Editor** and run the full contents of [`supabase/schema.sql`](supabase/schema.sql).
3. In **Authentication -> Providers -> Email**, keep Email/Password enabled and disable "Confirm email" (since staff log in with `<10-digit-mobile>@vitaran.internal` + password).
4. In **Authentication -> Sign In / Providers**, turn off **Allow new users to sign up** (staff accounts are created by the `manage-staff` Edge Function), and set a minimum password length of 8 with mixed case and digits.

### Step B: Bootstrap the Initial Platform Admin & Agency Head Account
1. In Supabase Dashboard -> **Authentication -> Users -> Add User**:
   - Email: `<your-10-digit-mobile>@vitaran.internal` (use a real number you own, not a demo number)
   - Password: `<strong-initial-password>`
   - Auto Confirm User: **Checked**
   - Copy the generated User **UUID**.
2. Run in Supabase **SQL Editor** (seed your initial Platform Admin and/or Rank 1 Agency Head):
```sql
INSERT INTO public.staff_profiles (user_id, full_name, mobile_no, role, role_rank, is_active, is_app_owner)
VALUES ('<PASTE-PLATFORM-ADMIN-UUID-HERE>', 'Platform Admin', '<your-10-digit-mobile>', 'SUPERADMIN', 0, true, true);
```
*(Or provision a Rank 1 Agency Head account with `role = 'AGENCY_HEAD'`, `role_rank = 1`, `full_name = 'Agency Head Name'`.)*
3. Seed your vehicles in `vehicle_compliance`:
```sql
INSERT INTO public.vehicle_compliance (vehicle_reg_no, puc_cert_no, puc_valid_upto, insurance_policy_no, insurer_name, insurance_valid_upto, fire_extinguisher_due, last_odometer_km)
VALUES ('XX-01-DT-1001', 'XX01-PUC-2026-01', '2027-06-30', 'NIC-3004128901', 'National Insurance', '2027-05-15', '2027-03-31', 48200);
```

### Step C: Backend DB & Edge Function CLI Sync
Use the repo's Supabase sync helper ([`scripts/supabase-sync.sh`](scripts/supabase-sync.sh)) from the project root so CLI auth, project ref resolution (`.env` / `supabase/.temp/project-ref`), SQL migrations (`supabase/migrations/*`), and Docker-free Edge Function deploys stay consistent and verified:

```bash
# Check active CLI login owns your target Supabase project
npm run sb:check

# Refresh CLI login if expired or signed into another Supabase org
npm run sb:login          # runs: supabase logout && supabase login --no-browser

# Apply migrations and deploy manage-staff (JWT verified, --use-api, no Docker needed)
npm run sb:db-push -- --dry-run
npm run sb:sync
```

To deploy only `manage-staff` (`--no-verify-jwt=false --use-api`):
```bash
npm run sb:deploy-fn
```
*(The Edge Function reads `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` automatically inside Supabase. Both functions also need your site origin for CORS: `supabase secrets set ALLOWED_ORIGIN=https://<your-deployment-domain>`. `extract-form-template` optionally uses `GEMINI_API_KEY` or `OCR_API_KEY` secrets.)*

### Step D: Deploy Frontend to Cloudflare Pages
1. Push this repository to GitHub/GitLab (never commit `.env`).
2. In **Cloudflare Pages -> Create a Project**:
   - **Build command:** `npm run build`
   - **Build output directory:** `dist`
   - **Environment Variables:**
     - `VITE_SUPABASE_URL` = `https://<your-project>.supabase.co`
     - `VITE_SUPABASE_ANON_KEY` = `<your-anon-key>`
     - `VITE_DEMO_MODE` = `false`
3. Deploy — Cloudflare automatically applies `public/_headers` and `public/robots.txt`.

### Step E: First-Deploy Setup Wizard (White-Label Onboarding)
1. Open your deployed URL (`https://<your-deployment-domain>`) and sign in as **Platform Admin (`SUPERADMIN`)**.
2. On first launch (`setupCompleted = false`), Vitaran automatically opens the **First-Deploy Setup Wizard**.
3. Enter your agency's white-label identity and operational defaults:
   - **Agency Name & Short Code**
   - **Location / Address**
   - **Distributor Code (SAP Code)**
   - **Supplying Bottling Plant**
   - **Archive / Compliance Email**
   - **Delivery Pockets (Zones & Area Codes)**
   - **Agency Emblem / Logo**
4. Submit to atomically persist configuration via `complete_first_deploy_setup` (`agency_config`) and expose zero-PII login branding via `get_public_agency_branding`.

---

## 4. Portal Routes & Maker-Checker Roles

| Route | Role Access | Purpose |
|---|---|---|
| `/` | Public | 10-Digit Mobile + Password Zero-Trust Login |
| `/billing` | Billing Clerk, Manager, Agency Head | Morning Invoice & POS Issuance + Evening Sales Tally + Stage 1 DSS Auth |
| `/godown` | Godown Keeper, Shift Supervisor, Operations Manager, Agency Head | Gate Out, Blind Gate In, Stock/Plant Receipts + SQC, Staggered Safety Checklists |
| `/driver` | Driver, Co-Driver, Operations Manager, Agency Head | 10-pt Pre-Trip Check + Chained Odo, Close Trip + EOD Odo Photo + Rejections, Repairs |
| `/accounts` | Accounts, Operations Manager, Agency Head | Maker-Checker verification of POS/IOCL UPI/Cash + Stage 2 DSS Digital Auth |
| `/manager` | Operations Manager, Agency Head | Pending To-Do (RPL Email Wizard), Rank 2/3 Active Board, 4-Way Corroboration, EOD Stock PDF, 2-Page DSS PDF, Statutory/Fire/Clinics/1906 |
| `/logbook` | Driver, Co-Driver, Manager, Agency Head | Date-Range / As-On 7-Section A4 Landscape Vehicle Logbook PDF + Private 60s Signed Docs |
| `/head` | Agency Head (Rank 1 Only) | Full Rank 1–3 Command, Password Resets, Delivery & Rejection Analytics, Manpower Audit, Config Editor, Immutable Audit CSV |
| `/forms` | All Active Staff | Agency Head-Editable B&W A4 Compliance Templates (31-Day Checklist, Trilingual EN/HI/KN Undertaking, Guidebook, IOCL Visit Register, SQC/1906) |

---

## License

Licensed under the [Apache License, Version 2.0](LICENSE) — see [`LICENSE`](LICENSE) and [`NOTICE`](NOTICE) (`Copyright 2026 Dheeraj Bharti`).
