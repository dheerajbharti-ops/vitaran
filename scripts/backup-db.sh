#!/usr/bin/env bash
# ============================================================================
# VITARAN DAILY AUTHENTIC DATABASE BACKUP SCRIPT (DOCKER-FREE, ZERO-DEPENDENCY)
# Exports EVERY live Supabase public table + schema.sql into timestamped,
# gzipped, SHA-256 verified files. Code lives separately in GitHub.
#
# Usage:
#   ./scripts/backup-db.sh [/path/to/backup-root]
# ============================================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
BACKUP_ROOT="${1:-${VITARAN_BACKUP_DIR:-$REPO_DIR/backups/db}}"
PROJECT_REF="${SUPABASE_PROJECT_REF:-}"
if [[ -z "$PROJECT_REF" && -f "$REPO_DIR/.env" ]]; then
  url_line="$(grep -E '^VITE_SUPABASE_URL=' "$REPO_DIR/.env" | head -n 1 || true)"
  if [[ "$url_line" =~ https://([a-z0-9]+)\.supabase\.co ]]; then
    PROJECT_REF="${BASH_REMATCH[1]}"
  fi
fi
if [[ -z "$PROJECT_REF" && -f "$REPO_DIR/supabase/.temp/project-ref" ]]; then
  PROJECT_REF="$(tr -d '[:space:]' < "$REPO_DIR/supabase/.temp/project-ref")"
fi
if [[ -z "$PROJECT_REF" ]]; then
  echo "ERROR: Could not resolve Supabase project ref from SUPABASE_PROJECT_REF, .env, or supabase/.temp/project-ref." >&2
  exit 1
fi
TODAY="$(date +%Y-%m-%d)"
STAMP="$(date +%Y-%m-%d_%H%M%S)"
OUT_DIR="$BACKUP_ROOT/$TODAY"

mkdir -p "$OUT_DIR"

echo "=== VITARAN Daily Authentic Database Backup ($STAMP) ==="
echo "Project Ref: $PROJECT_REF"
echo "Destination: $OUT_DIR"

python3 - "$PROJECT_REF" "$OUT_DIR" "$STAMP" "$REPO_DIR" <<'PYEOF'
import gzip, hashlib, json, os, pathlib, subprocess, sys, urllib.request, urllib.parse
from datetime import datetime, timezone

project_ref, out_dir, stamp, repo_dir = sys.argv[1:5]
out_path = pathlib.Path(out_dir)

# 1. Obtain service_role key via authenticated Supabase CLI (never printed)
service_key = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "").strip()
if not service_key:
    try:
        raw = subprocess.check_output(
            ["supabase", "projects", "api-keys", "--project-ref", project_ref, "--output", "json"],
            text=True,
            stderr=subprocess.PIPE,
        )
    except subprocess.CalledProcessError as exc:
        raise SystemExit(
            f"ERROR: Could not fetch Supabase API keys for {project_ref} ({exc.stderr.strip() or exc}).\n"
            f"Refresh CLI login from repo root:\n  ./scripts/supabase-sync.sh login   # or: npm run sb:login"
        )
    keys = json.loads(raw)
    service_key = next((k.get("api_key") for k in keys if k.get("name") == "service_role"), "")
if not service_key:
    raise SystemExit("ERROR: Could not resolve Supabase service_role key. Run `./scripts/supabase-sync.sh login` (or `npm run sb:login`) first.")

base_url = f"https://{project_ref}.supabase.co/rest/v1"
headers = {
    "apikey": service_key,
    "Authorization": f"Bearer {service_key}",
    "Accept": "application/json",
}

# 2. Auto-discover every exposed public table from PostgREST OpenAPI spec
req = urllib.request.Request(f"{base_url}/", headers={"apikey": service_key, "Authorization": f"Bearer {service_key}"})
with urllib.request.urlopen(req, timeout=30) as resp:
    openapi = json.loads(resp.read().decode("utf-8"))

tables = sorted(
    p.lstrip("/")
    for p in (openapi.get("paths") or {}).keys()
    if p.startswith("/") and len(p) > 1 and not p.startswith("/rpc/")
)

print(f"[1/3] Discovered {len(tables)} public tables...")

snapshot = {
    "meta": {
        "project_ref": project_ref,
        "exported_at_utc": datetime.now(timezone.utc).isoformat(),
        "backup_stamp": stamp,
        "table_count": len(tables),
    },
    "tables": {},
    "row_counts": {},
}

# 3. Export all rows from every table (paginated in 1000-row chunks)
total_rows = 0
for tbl in tables:
    rows = []
    offset = 0
    page_size = 1000
    while True:
        q = urllib.parse.urlencode({"select": "*"})
        url = f"{base_url}/{urllib.parse.quote(tbl)}?{q}"
        r = urllib.request.Request(
            url,
            headers={**headers, "Range-Unit": "items", "Range": f"{offset}-{offset + page_size - 1}"},
        )
        try:
            with urllib.request.urlopen(r, timeout=30) as resp:
                chunk = json.loads(resp.read().decode("utf-8"))
        except Exception as e:
            print(f"  ! skipped {tbl}: {e}")
            break
        if not isinstance(chunk, list) or not chunk:
            break
        rows.extend(chunk)
        if len(chunk) < page_size:
            break
        offset += page_size
    snapshot["tables"][tbl] = rows
    snapshot["row_counts"][tbl] = len(rows)
    total_rows += len(rows)

print(f"[2/3] Exported {total_rows} total rows across {len(tables)} tables.")

# 4. Write gzipped JSON snapshot + schema.sql copy + SHA-256 checksums
data_gz = out_path / f"vitaran_data_{stamp}.json.gz"
with gzip.open(data_gz, "wt", encoding="utf-8") as f:
    json.dump(snapshot, f, ensure_ascii=False, indent=2)

schema_src = pathlib.Path(repo_dir) / "supabase" / "schema.sql"
schema_gz = out_path / f"vitaran_schema_{stamp}.sql.gz"
if schema_src.exists():
    with gzip.open(schema_gz, "wb") as f:
        f.write(schema_src.read_bytes())

def sha256_file(p: pathlib.Path) -> str:
    h = hashlib.sha256()
    with p.open("rb") as fh:
        for blk in iter(lambda: fh.read(65536), b""):
            h.update(blk)
    return h.hexdigest()

sums_file = out_path / f"SHA256SUMS_{stamp}.txt"
lines = [f"{sha256_file(data_gz)}  {data_gz.name}"]
if schema_gz.exists():
    lines.append(f"{sha256_file(schema_gz)}  {schema_gz.name}")
sums_file.write_text("\n".join(lines) + "\n", encoding="utf-8")
print(f"[3/3] Wrote {data_gz.name}, {schema_gz.name}, and {sums_file.name}.")
PYEOF

# Copy Disaster Recovery Playbook into backup root
if [[ -f "$REPO_DIR/docs/DISASTER_RECOVERY_PLAYBOOK.md" ]]; then
  cp "$REPO_DIR/docs/DISASTER_RECOVERY_PLAYBOOK.md" "$BACKUP_ROOT/DISASTER_RECOVERY_PLAYBOOK.md"
fi

echo "✓ Backup complete:"
ls -lh "$OUT_DIR"
