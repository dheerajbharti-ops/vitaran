#!/usr/bin/env bash
# ============================================================================
# VITARAN SUPABASE CLI AUTH-REFRESH & BACKEND SYNC WORKFLOW
# Standardizes CLI login/account verification, DB migration push, and Docker-free
# Edge Function deployment from the repo root so every backend change uses one flow.
#
# Usage:
#   ./scripts/supabase-sync.sh check               # Verify CLI login sees project
#   ./scripts/supabase-sync.sh login               # Logout + refresh no-browser login
#   ./scripts/supabase-sync.sh link                # Ensure auth + link project
#   ./scripts/supabase-sync.sh db-push [--dry-run] # Apply supabase/migrations/*
#   ./scripts/supabase-sync.sh deploy-fn [name]    # Deploy Edge Function (--use-api)
#   ./scripts/supabase-sync.sh all                 # Auth check + db-push + deploy-fn
# ============================================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
cd "$REPO_DIR"

resolve_project_ref() {
  if [[ -n "${SUPABASE_PROJECT_REF:-}" ]]; then
    printf '%s' "$SUPABASE_PROJECT_REF"
    return 0
  fi
  if [[ -f "$REPO_DIR/.env" ]]; then
    local url_line
    url_line="$(grep -E '^VITE_SUPABASE_URL=' "$REPO_DIR/.env" | head -n 1 || true)"
    if [[ "$url_line" =~ https://([a-z0-9]+)\.supabase\.co ]]; then
      printf '%s' "${BASH_REMATCH[1]}"
      return 0
    fi
  fi
  if [[ -f "$REPO_DIR/supabase/.temp/project-ref" ]]; then
    tr -d '[:space:]' < "$REPO_DIR/supabase/.temp/project-ref"
    return 0
  fi
  return 1
}

PROJECT_REF="$(resolve_project_ref || true)"
if [[ -z "$PROJECT_REF" ]]; then
  echo "ERROR: Could not resolve Supabase project ref from SUPABASE_PROJECT_REF, .env, or supabase/.temp/project-ref." >&2
  exit 1
fi

check_auth_has_project() {
  local raw_json
  if ! raw_json="$(supabase projects list --output json 2>/dev/null)"; then
    echo "Supabase CLI is not logged in or token expired." >&2
    return 1
  fi
  python3 - "$PROJECT_REF" "$raw_json" <<'PYEOF'
import json, sys

target_ref, raw_text = sys.argv[1], sys.argv[2]
try:
    data = json.loads(raw_text)
except Exception as exc:
    print(f"ERROR: Could not parse `supabase projects list` output: {exc}", file=sys.stderr)
    sys.exit(2)

projects = data if isinstance(data, list) else data.get("projects", [])
matched = [p for p in projects if p.get("ref") == target_ref or p.get("id") == target_ref]
if matched:
    p = matched[0]
    print(
        f"OK: Authenticated CLI sees project '{p.get('name', target_ref)}' "
        f"({target_ref}, region={p.get('region', 'unknown')}, linked={p.get('linked', False)})."
    )
    sys.exit(0)

visible = ", ".join(f"{p.get('name', '?')} ({p.get('ref', p.get('id', '?'))})" for p in projects) or "none"
print(f"ERROR: Authenticated Supabase account does NOT have access to target project {target_ref}.", file=sys.stderr)
print(f"       Visible projects under current CLI token: {visible}", file=sys.stderr)
print(f"       Verify dashboard access in browser: https://supabase.com/dashboard/project/{target_ref}", file=sys.stderr)
sys.exit(1)
PYEOF
}

refresh_supabase_login() {
  echo "Refreshing Supabase CLI login for project $PROJECT_REF..."
  supabase logout >/dev/null 2>&1 || true
  echo ""
  echo "Steps:"
  echo "  1. Ensure your browser profile is signed into the account owning: https://supabase.com/dashboard/project/$PROJECT_REF"
  echo "  2. Open the CLI login URL printed below in that same browser profile."
  echo "  3. Paste the verification code back into this terminal."
  echo ""
  supabase login --no-browser
  echo ""
  check_auth_has_project
}

ensure_supabase_auth() {
  if check_auth_has_project; then
    return 0
  fi
  if [[ -t 0 ]]; then
    echo ""
    refresh_supabase_login
    return 0
  fi
  echo "" >&2
  echo "Run the following interactive command from $REPO_DIR to refresh Supabase CLI login:" >&2
  echo "  npm run sb:login   # (or ./scripts/supabase-sync.sh login)" >&2
  return 1
}

ensure_project_linked() {
  mkdir -p "$REPO_DIR/supabase/.temp"
  local cur_ref=""
  if [[ -f "$REPO_DIR/supabase/.temp/project-ref" ]]; then
    cur_ref="$(tr -d '[:space:]' < "$REPO_DIR/supabase/.temp/project-ref")"
  fi
  if [[ "$cur_ref" != "$PROJECT_REF" ]]; then
    printf '%s' "$PROJECT_REF" > "$REPO_DIR/supabase/.temp/project-ref"
  fi
}

cmd="${1:-help}"
shift || true

case "$cmd" in
  check)
    echo "Repo Dir:    $REPO_DIR"
    echo "Project Ref: $PROJECT_REF"
    check_auth_has_project
    ;;
  login)
    echo "Repo Dir:    $REPO_DIR"
    echo "Project Ref: $PROJECT_REF"
    refresh_supabase_login
    ensure_project_linked
    ;;
  link)
    ensure_supabase_auth
    supabase link --project-ref "$PROJECT_REF" "$@"
    ;;
  db-push)
    ensure_supabase_auth
    ensure_project_linked
    echo "Pushing database migrations in supabase/migrations/ to $PROJECT_REF..."
    supabase db push --linked "$@"
    ;;
  deploy-fn)
    fn_name="${1:-manage-staff}"
    if [[ $# -gt 0 ]]; then
      shift
    fi
    if [[ ! -f "$REPO_DIR/supabase/functions/$fn_name/index.ts" ]]; then
      echo "ERROR: Missing Edge Function entrypoint: supabase/functions/$fn_name/index.ts" >&2
      exit 1
    fi
    ensure_supabase_auth
    echo "Deploying Edge Function '$fn_name' to $PROJECT_REF (JWT verified, --use-api Docker-free)..."
    supabase functions deploy "$fn_name" --project-ref "$PROJECT_REF" --no-verify-jwt=false --use-api "$@"
    ;;
  all)
    ensure_supabase_auth
    ensure_project_linked
    echo "=== [1/2] Pushing SQL migrations (supabase/migrations/) to $PROJECT_REF ==="
    supabase db push --linked
    echo "=== [2/2] Deploying Edge Function manage-staff to $PROJECT_REF ==="
    supabase functions deploy manage-staff --project-ref "$PROJECT_REF" --no-verify-jwt=false --use-api
    ;;
  help|--help|-h)
    cat <<EOF
VITARAN Supabase CLI Auth-Refresh & Backend Sync

Resolved Repo:    $REPO_DIR
Resolved Project: $PROJECT_REF

Commands:
  check                 Verify active CLI login owns $PROJECT_REF (safe, read-only)
  login                 Clear stale CLI token and run 'supabase login --no-browser'
  link                  Run 'supabase link --project-ref $PROJECT_REF'
  db-push [--dry-run]   Verify auth and push supabase/migrations/* to $PROJECT_REF
  deploy-fn [fn_name]   Verify auth and deploy Edge Function (default: manage-staff) via --use-api
  all                   Verify auth, push SQL migrations, and deploy manage-staff
EOF
    ;;
  *)
    echo "ERROR: Unknown command '$cmd'. Run './scripts/supabase-sync.sh help'." >&2
    exit 1
    ;;
esac
