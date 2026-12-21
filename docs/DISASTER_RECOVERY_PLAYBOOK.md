# VITARAN Operations Portal — Disaster Recovery & Local Restore Playbook

> **Keep this document inside your Google Drive `VITARAN-Backups/` folder right alongside your daily database backups.**

---

## 1. Clean Separation of Code vs. Data (Zero-Trust Architecture)

| Layer | Where It Lives | Contains Data? | Recovery Source |
| :--- | :--- | :--- | :--- |
| **Application Code** (HTML/JS/CSS) | Your GitHub repo (no `.env`, no customer/staff data) | **No** | `git clone` → `npm run build` |
| **Live Hosting** (Edge Frontend) | Cloudflare Pages / Worker (`https://<your-deployment-domain>`) | **No** | `npx wrangler deploy` (10 sec) |
| **Live Database & Auth** | Supabase (`<your-project-ref>.supabase.co`) | **Yes** | Daily `.sql.gz` + `SHA256SUMS` in Google Drive |
| **Uploaded Photos / PDFs** | Supabase Private Storage (`vehicle-docs`) | **Yes** | Monthly export / EOD physical archive |

**Why this is safe:** Even if Cloudflare goes down, your computer is lost, or Supabase has an outage, **your code is safe in GitHub** and **your authentic, checksum-verified daily database backups are safe in Google Drive**.

---

## 2. Daily Authentic Database Backup (Automated)

### What Gets Backed Up Daily
Running `./scripts/backup-db.sh` creates a dated folder (e.g., `2026-11-30/`) containing:
1. `vitaran_schema_YYYY-MM-DD_HHMMSS.sql.gz` — All tables, RLS security policies, and triggers.
2. `vitaran_data_YYYY-MM-DD_HHMMSS.sql.gz` — All live operational state (staff profiles, daily attendance, trips, Godown stock, Billing memos, DSS, EOD sign-offs, expenses, PAD ledger, directives, tasks, and immutable audit logs).
3. `SHA256SUMS_YYYY-MM-DD_HHMMSS.txt` — Cryptographic SHA-256 fingerprint proving the backup has not been tampered with or corrupted.
4. `DISASTER_RECOVERY_PLAYBOOK.md` — Always copied into the backup root folder automatically.

### Retention Policy
- Keeps **30 days** of daily backups automatically.
- **Month-end snapshots (28th–31st)** are kept permanently for IOCL & statutory audit trails.

### One-Time Setup on Your Mac (Daily at 19:30 IST into Google Drive)
1. Install Google Drive for Desktop so your Drive mounts under `~/Library/CloudStorage/GoogleDrive-<you>/My Drive/`.
2. Create a folder `VITARAN-Backups` inside `My Drive`.
3. Make the backup script executable:
   ```bash
   chmod +x "/path/to/vitaran/scripts/backup-db.sh"
   ```
4. Test once manually:
   ```bash
   "/path/to/vitaran/scripts/backup-db.sh" \
     "$HOME/Library/CloudStorage/GoogleDrive-<you>/My Drive/VITARAN-Backups"
   ```
5. Schedule daily at **7:30 PM IST** (after EOD closing) via `crontab -e`:
   ```cron
   30 19 * * * "/path/to/vitaran/scripts/backup-db.sh" "$HOME/Library/CloudStorage/GoogleDrive-<you>/My Drive/VITARAN-Backups" >> /tmp/vitaran-backup.log 2>&1
   ```
   *(Or use Antigravity's `/schedule` / `/automation` command to run it on a recurring schedule.)*

---

## 3. Disaster Recovery Playbook (Step-by-Step)

### Step 0: Verify Backup Authenticity First
Before restoring any backup folder from Google Drive, verify its SHA-256 checksum:
```bash
cd "VITARAN-Backups/2026-11-30"
shasum -a 256 -c SHA256SUMS_*.txt
# Must print: OK for both schema and data files!
```

---

### Scenario A: Full Cloud Recovery (Supabase Failure → Fresh Supabase Project in ~10 Minutes)
1. **Create a new free Supabase project** at https://supabase.com and note:
   - Project URL (`https://<new-ref>.supabase.co`)
   - Public `anon` key (Project Settings → API)
   - Database Connection String (Project Settings → Database → URI)
2. **Restore schema & data from your latest Google Drive backup:**
   ```bash
   gunzip -k vitaran_schema_*.sql.gz vitaran_data_*.sql.gz
   psql "<NEW_SUPABASE_DB_URI>" -f vitaran_schema_*.sql
   psql "<NEW_SUPABASE_DB_URI>" -f vitaran_data_*.sql
   ```
3. **Re-deploy the Staff Onboarding Edge Function:**
   ```bash
   supabase link --project-ref <new-ref>
   supabase functions deploy manage-staff --no-verify-jwt=false
   ```
4. **Point the frontend to the new Supabase project and redeploy to Cloudflare:**
   - Update `.env` with the new `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`.
   - Run:
     ```bash
     npm install
     npm run build
     npx wrangler deploy
     ```
5. Open **https://<your-deployment-domain>** — all staff, attendance, stock, trips, and audit history are restored!

---

### Scenario B: Deploy & Run Locally on Any Laptop (Cloudflare Down or Offline Emergency)
1. **Get the app code from GitHub** (zero data inside):
   ```bash
   git clone <YOUR_PRIVATE_GITHUB_REPO_URL> VITARAN
   cd VITARAN
   npm install
   ```
2. **Choose your mode:**
   - **Connected to Live Supabase (Cloudflare down, Supabase up):**
     Create `.env` with:
     ```env
     VITE_SUPABASE_URL=https://<your-project-ref>.supabase.co
     VITE_SUPABASE_ANON_KEY=<your-anon-key>
     VITE_DEMO_MODE=false
     ```
     Then start locally:
     ```bash
     npm run dev
     ```
     Open **http://localhost:5173** — full live operations continue with zero downtime!
   - **100% Local PostgreSQL + Local App (Internet / Both Cloud Providers Down):**
     1. Start local Supabase stack (requires Docker Desktop):
        ```bash
        supabase start
        ```
     2. Restore your latest Google Drive backup into local PostgreSQL (`postgresql://postgres:postgres@127.0.0.1:54322/postgres`):
        ```bash
        gunzip -k vitaran_schema_*.sql.gz vitaran_data_*.sql.gz
        psql "postgresql://postgres:postgres@127.0.0.1:54322/postgres" -f vitaran_schema_*.sql
        psql "postgresql://postgres:postgres@127.0.0.1:54322/postgres" -f vitaran_data_*.sql
        ```
     3. Put the local `API URL` and `anon key` printed by `supabase start` into `.env`, then run:
        ```bash
        npm run dev
        ```
     4. Open **http://localhost:5173** — your entire agency database and portal are running 100% locally on your laptop!

---

## 4. Quick Security Checklist
- **Never commit `.env`** to GitHub (`.gitignore` already blocks it).
- **Restrict the Google Drive `VITARAN-Backups/` folder** to Agency Head / System Admin only (2FA enabled on the Google account).
- **Monthly Drill (5 minutes):** Once a month, run `shasum -a 256 -c SHA256SUMS_*.txt` on the latest backup to verify integrity.
