#!/usr/bin/env bash
# CAVERO — one-time production server setup (Ubuntu 24.04 / Debian).
#
# Run as the SAME user that GitHub Actions will use over SSH (e.g. `ubuntu`),
# with sudo available:
#
#     bash deploy/setup-server.sh
#
# The script is safe to re-run. It installs prerequisites (Node 22, PM2, Nginx,
# git, sqlite3), clones/updates the app, builds it, starts it with PM2 and
# installs the Nginx site. It NEVER edits server/.env (only creates it from the
# example on first run) and NEVER overwrites an existing Nginx site unless
# FORCE_NGINX=1 is set.
#
# Optional overrides:
#   APP_DIR=/var/www/cavero
#   REPO_URL=https://github.com/sadraword-source/cholfish1.git
#   NODE_MAJOR=22
#   FORCE_NGINX=1
set -euo pipefail

APP_DIR="${APP_DIR:-/var/www/cavero}"
REPO_URL="${REPO_URL:-https://github.com/sadraword-source/cholfish1.git}"
NODE_MAJOR="${NODE_MAJOR:-22}"
NODE_MIN_MINOR="${NODE_MIN_MINOR:-16}"   # node:sqlite `timeout` + `backup()` APIs
FORCE_NGINX="${FORCE_NGINX:-0}"

APP_USER="$(id -un)"
if [ "$(id -u)" -eq 0 ]; then SUDO=""; else SUDO="sudo"; fi

log()  { echo "[setup] $*"; }
warn() { echo "[setup] WARN: $*" >&2; }
die()  { echo "[setup] ERROR: $*" >&2; exit 1; }

# ---------------------------------------------------------------------------
log "user=$APP_USER  app_dir=$APP_DIR  node_major=$NODE_MAJOR"
$SUDO apt-get update -y
$SUDO apt-get install -y git curl ca-certificates nginx ufw sqlite3

# ---------------------------------------------------------------------------
# Node.js (NodeSource). node:sqlite is unflagged from v22.13 and the code uses
# options added in v22.16, so require >= 22.$NODE_MIN_MINOR.
# ---------------------------------------------------------------------------
need_node=1
if command -v node >/dev/null 2>&1; then
  node_major="$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)"
  node_minor="$(node -p 'process.versions.node.split(".")[1]' 2>/dev/null || echo 0)"
  if [ "$node_major" -gt "$NODE_MAJOR" ] || { [ "$node_major" -eq "$NODE_MAJOR" ] && [ "$node_minor" -ge "$NODE_MIN_MINOR" ]; }; then
    need_node=0
  fi
fi
if [ "$need_node" -eq 1 ]; then
  log "Installing Node.js ${NODE_MAJOR}.x from NodeSource"
  curl -fsSL "https://deb.nodesource.com/setup_${NODE_MAJOR}.x" | $SUDO bash -
  $SUDO apt-get install -y nodejs
fi
log "node $(node -v) / npm $(npm -v)"

# ---------------------------------------------------------------------------
# PM2
# ---------------------------------------------------------------------------
if ! command -v pm2 >/dev/null 2>&1; then
  log "Installing PM2"
  $SUDO npm install -g pm2
fi

# ---------------------------------------------------------------------------
# Application code
# ---------------------------------------------------------------------------
$SUDO mkdir -p "$APP_DIR"
if [ ! -d "$APP_DIR/.git" ]; then
  if [ -n "$(ls -A "$APP_DIR" 2>/dev/null || true)" ]; then
    die "$APP_DIR is not empty and is not a git checkout. Move its contents or set APP_DIR."
  fi
  log "Cloning $REPO_URL"
  git clone "$REPO_URL" "$APP_DIR"
else
  log "Updating existing checkout"
  git -C "$APP_DIR" fetch --prune origin main
  git -C "$APP_DIR" reset --hard origin/main
fi
$SUDO chown -R "$APP_USER":"$APP_USER" "$APP_DIR"

# ---------------------------------------------------------------------------
# Environment file (created once, never overwritten)
# ---------------------------------------------------------------------------
if [ ! -f "$APP_DIR/server/.env" ]; then
  cp "$APP_DIR/server/.env.example" "$APP_DIR/server/.env"
  chmod 600 "$APP_DIR/server/.env"
  warn "Created $APP_DIR/server/.env from .env.example."
  warn "Edit it BEFORE deploying: NODE_ENV=production, DB_CLIENT=sqlite, PORT=4000,"
  warn "CLIENT_ORIGIN/SITE_URL=<https://your-domain>, a strong JWT_SECRET, and OTP_MODE=sms for real SMS."
else
  log "Keeping existing $APP_DIR/server/.env (not modified)"
  chmod 600 "$APP_DIR/server/.env" || true
fi

# Persistent, writable runtime directories.
mkdir -p "$APP_DIR/server/data/backups" "$APP_DIR/server/public/uploads"
chmod -R u+rwX "$APP_DIR/server/data" "$APP_DIR/server/public/uploads"

# ---------------------------------------------------------------------------
# Build
# ---------------------------------------------------------------------------
cd "$APP_DIR"
log "Installing dependencies"
npm ci
log "Building"
NODE_OPTIONS="--max-old-space-size=2048" npm run build

# Nginx (www-data) needs read access to the built client.
chmod o+x "$APP_DIR" "$APP_DIR/client" 2>/dev/null || true
chmod -R o+rX "$APP_DIR/client/dist" 2>/dev/null || true

# ---------------------------------------------------------------------------
# PM2
# ---------------------------------------------------------------------------
log "Starting app with PM2"
pm2 startOrReload ecosystem.config.cjs --env production
pm2 save
$SUDO env "PATH=$PATH" pm2 startup systemd -u "$APP_USER" --hp "$HOME" || warn "pm2 startup failed; configure it manually"

# ---------------------------------------------------------------------------
# Nginx (never overwrite silently)
# ---------------------------------------------------------------------------
NGINX_AVAILABLE=/etc/nginx/sites-available/cavero
NGINX_ENABLED=/etc/nginx/sites-enabled/cavero

install_nginx=1
if [ -f "$NGINX_AVAILABLE" ] && [ "$FORCE_NGINX" != "1" ]; then
  backup="$NGINX_AVAILABLE.bak.$(date +%Y%m%dT%H%M%S)"
  $SUDO cp "$NGINX_AVAILABLE" "$backup" 2>/dev/null || true
  warn "Existing Nginx site found — leaving it untouched (backup: $backup)."
  warn "Review it, or re-run with FORCE_NGINX=1 to replace it with deploy/nginx.conf."
  install_nginx=0
fi

if [ "$install_nginx" -eq 1 ]; then
  if [ -f "$NGINX_AVAILABLE" ]; then
    $SUDO cp "$NGINX_AVAILABLE" "$NGINX_AVAILABLE.bak.$(date +%Y%m%dT%H%M%S)" || true
  fi
  $SUDO cp "$APP_DIR/deploy/nginx.conf" "$NGINX_AVAILABLE"
  log "Installed Nginx site from deploy/nginx.conf"
fi

$SUDO ln -sf "$NGINX_AVAILABLE" "$NGINX_ENABLED"

if [ -f /etc/nginx/sites-enabled/default ]; then
  warn "Default nginx site is still enabled. If it conflicts, remove it:"
  warn "  sudo rm /etc/nginx/sites-enabled/default && sudo systemctl reload nginx"
fi

if grep -q 'your-domain.com' "$APP_DIR/deploy/nginx.conf"; then
  warn "deploy/nginx.conf still uses the placeholder domain your-domain.com."
  warn "Edit $NGINX_AVAILABLE (server_name + root) before requesting a certificate."
fi

if $SUDO nginx -t; then
  $SUDO systemctl reload nginx
  log "Nginx reloaded"
else
  warn "Nginx config test failed; not reloading. Fix $NGINX_AVAILABLE and re-run."
fi

# ---------------------------------------------------------------------------
# Firewall (rules only; does not enable ufw to avoid locking you out)
# ---------------------------------------------------------------------------
$SUDO ufw allow OpenSSH || true
$SUDO ufw allow 'Nginx Full' || true

# ---------------------------------------------------------------------------
log "Setup complete. Next steps:"
log "  1) Edit $APP_DIR/server/.env (production values, strong JWT_SECRET)."
log "  2) Set server_name/root in $NGINX_AVAILABLE, then:"
log "       sudo certbot --nginx -d <your-domain> -d www.<your-domain>"
log "  3) Configure GitHub Secrets: SSH_HOST, SSH_USER, SSH_KEY, APP_DIR, APP_PORT."
log "  4) Push to main (or run the workflow manually) to deploy."
