#!/usr/bin/env bash
# CAVERO production deployment script.
#
# Run on the VPS by GitHub Actions AFTER the repository has been reset to the
# target commit. It performs:
#   1. preflight checks (env file + secret placeholders)
#   2. consistent online SQLite backup (before migrations happen on boot)
#   3. npm ci + build (+ optional dev-dependency prune)
#   4. PM2 reload + HTTP health check
#   5. automatic rollback to PREV_COMMIT on any failure
#
# Environment variables:
#   APP_DIR      application directory        (default: /var/www/cavero)
#   APP_PORT     backend port                (default: PORT from server/.env, else 4000)
#   PREV_COMMIT  commit to roll back to      (optional on the very first deploy)
#
# This script never touches server/.env, server/data or server/public/uploads.
set -uo pipefail

# ---------------------------------------------------------------------------
# Run from a stable /tmp copy: a rollback executes `git reset --hard`, which can
# rewrite this file on disk while bash is still reading it.
# ---------------------------------------------------------------------------
if [ "${CAVERO_DEPLOY_RELOCATED:-0}" != "1" ]; then
  TMP_SCRIPT="$(mktemp /tmp/cavero-deploy.XXXXXX.sh)"
  cp "${BASH_SOURCE[0]}" "$TMP_SCRIPT"
  chmod +x "$TMP_SCRIPT"
  export CAVERO_DEPLOY_RELOCATED=1
  exec bash "$TMP_SCRIPT" "$@"
fi
trap 'rm -f "${BASH_SOURCE[0]}"' EXIT

APP_DIR="${APP_DIR:-/var/www/cavero}"
APP_PORT="${APP_PORT:-}"
PREV_COMMIT="${PREV_COMMIT:-${1:-}}"
APP_NAME="cavero-api"
ENV_FILE="$APP_DIR/server/.env"
BACKUP_DIR="$APP_DIR/server/data/backups"

log()  { echo "[deploy] $*"; }
warn() { echo "[deploy] WARN: $*" >&2; }
die()  { echo "[deploy] ERROR: $*" >&2; exit 1; }

# Keep the health check port in sync with the port the app actually reads.
env_port="$(grep -E '^[[:space:]]*PORT[[:space:]]*=' "$ENV_FILE" 2>/dev/null | tail -n1 | cut -d= -f2- | tr -d '[:space:]')"
if [ -n "$env_port" ]; then
  if [ -n "$APP_PORT" ] && [ "$APP_PORT" != "$env_port" ]; then
    warn "APP_PORT=$APP_PORT differs from PORT=$env_port in .env; using .env port for health check"
  fi
  APP_PORT="$env_port"
fi
APP_PORT="${APP_PORT:-4000}"
HEALTH_URL="http://127.0.0.1:${APP_PORT}/api/health"

backup_database() {
  local configured db_file out ts
  configured="$(grep -E '^[[:space:]]*SQLITE_PATH[[:space:]]*=' "$ENV_FILE" 2>/dev/null \
    | tail -n1 | cut -d= -f2- \
    | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//' -e 's/^"//' -e 's/"$//' -e "s/^'//" -e "s/'$//")"
  configured="${configured:-data/sadra.db}"
  case "$configured" in
    /*) db_file="$configured" ;;
    *)  db_file="$APP_DIR/server/$configured" ;;
  esac

  if [ ! -f "$db_file" ]; then
    log "SQLite file not found yet ($db_file); skipping backup (first deploy?)"
    return 0
  fi

  mkdir -p "$BACKUP_DIR" || return 1
  ts="$(date -u +%Y%m%dT%H%M%SZ)"
  out="$BACKUP_DIR/sadra-$ts.db"
  log "Backing up SQLite DB -> $out"
  if ! node "$APP_DIR/deploy/backup-db.mjs" "$db_file" "$out"; then
    return 1
  fi
  log "Database backup complete"
  # Keep only the 10 most recent backups.
  ls -1t "$BACKUP_DIR"/sadra-*.db 2>/dev/null | tail -n +11 | while read -r old; do rm -f "$old"; done
  return 0
}

build_release() {
  log "Installing dependencies (npm ci)"
  npm ci || return 1
  log "Building client + server"
  NODE_OPTIONS="--max-old-space-size=2048" npm run build || return 1
  # Build tools (tsc, vite) are dev dependencies; runtime only needs production
  # dependencies. Prune AFTER a successful build. Failure here is non-fatal.
  npm prune --omit=dev || warn "npm prune --omit=dev failed (continuing)"
  return 0
}

restart_and_verify() {
  log "Reloading PM2 app '$APP_NAME'"
  pm2 startOrReload "$APP_DIR/ecosystem.config.cjs" --env production || return 1
  pm2 save || warn "pm2 save failed"
  log "Waiting for health check: $HEALTH_URL"
  local i
  for i in $(seq 1 30); do
    if curl -fsS --max-time 5 "$HEALTH_URL" >/dev/null 2>&1; then
      log "Health check passed (attempt $i)"
      return 0
    fi
    sleep 2
  done
  warn "Health check failed after 30 attempts"
  return 1
}

rollback() {
  set +u
  log "Deployment failed; attempting rollback to ${PREV_COMMIT:-<none>}"
  if [ -z "${PREV_COMMIT:-}" ] || ! git -C "$APP_DIR" cat-file -e "${PREV_COMMIT}^{commit}" 2>/dev/null; then
    warn "No valid previous commit; automatic rollback not possible"
    pm2 logs "$APP_NAME" --lines 80 --nostream || true
    exit 1
  fi

  if ! git -C "$APP_DIR" reset --hard "$PREV_COMMIT"; then
    warn "git reset to the previous commit failed"
    exit 1
  fi

  if build_release && restart_and_verify; then
    log "Rollback successful; now serving $PREV_COMMIT"
  else
    warn "Rollback build/restart failed; manual intervention required"
    pm2 logs "$APP_NAME" --lines 80 --nostream || true
  fi
  exit 1
}

# ---------------------------------------------------------------------------
# Preflight
# ---------------------------------------------------------------------------
[ -d "$APP_DIR" ] || die "APP_DIR does not exist: $APP_DIR"
cd "$APP_DIR" || die "cannot cd into $APP_DIR"
git rev-parse --git-dir >/dev/null 2>&1 || die "not a git checkout: $APP_DIR"
command -v node >/dev/null 2>&1 || die "node is not installed or not in PATH"
command -v npm  >/dev/null 2>&1 || die "npm is not installed or not in PATH"
command -v pm2  >/dev/null 2>&1 || die "pm2 is not installed or not in PATH"
command -v curl >/dev/null 2>&1 || die "curl is not installed"

[ -f "$ENV_FILE" ] || die "missing $ENV_FILE — create it on the server (never commit it)"

if ! grep -qE '^[[:space:]]*JWT_SECRET=.+' "$ENV_FILE"; then
  die "JWT_SECRET is missing in $ENV_FILE"
fi
if grep -qE '^[[:space:]]*JWT_SECRET=.*change-me' "$ENV_FILE"; then
  die "JWT_SECRET is still the placeholder value in $ENV_FILE — set a strong secret"
fi
if grep -qE '^[[:space:]]*NODE_ENV=development' "$ENV_FILE"; then
  warn "NODE_ENV=development in .env; PM2 forces NODE_ENV=production (ok, but consider updating .env)"
fi
if grep -qE '^[[:space:]]*(CLIENT_ORIGIN|SITE_URL)=.*your-domain\.com' "$ENV_FILE"; then
  warn "CLIENT_ORIGIN/SITE_URL still contain the placeholder domain in .env"
fi
if grep -qE '^[[:space:]]*DB_CLIENT=mysql' "$ENV_FILE"; then
  warn "DB_CLIENT=mysql in .env (this pipeline is tuned for SQLite)"
fi

# ---------------------------------------------------------------------------
# Deploy
# ---------------------------------------------------------------------------
log "Deploying $(git rev-parse --short HEAD)"
backup_database || die "database backup failed — aborting before migrations/restart"

if ! build_release; then
  rollback
fi

if ! restart_and_verify; then
  pm2 logs "$APP_NAME" --lines 80 --nostream || true
  rollback
fi

log "Deployment successful at $(git rev-parse --short HEAD)"
log "Database backups are stored in: $BACKUP_DIR"
