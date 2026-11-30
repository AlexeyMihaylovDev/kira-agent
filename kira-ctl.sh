#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SITE_PORT="${KIRA_SITE_PORT:-8781}"
SITE_HOST="${KIRA_SITE_HOST:-127.0.0.1}"
SITE_PID_FILE="/tmp/kira-site-${SITE_PORT}.pid"
SITE_LOG_FILE="/tmp/kira-site-${SITE_PORT}.log"

GW_PORT="${POLICY_GATEWAY_PORT:-8725}"
GW_HOST="${POLICY_GATEWAY_HOST:-127.0.0.1}"
GW_PID_FILE="/tmp/kira-gateway-${GW_PORT}.pid"
GW_LOG_FILE="/tmp/kira-gateway-${GW_PORT}.log"
GW_SECRETS_DIR="$ROOT/gateway-secrets"
GW_DATA_DIR="$ROOT/gateway-data"

LAUNCHD_LABELS=(
  "app.kira.kira"
  "app.kira.kira-telegram-poll"
  "app.kira.kira-brain"
  "app.kira.kira-update-check"
)

usage() {
  cat <<EOF
Usage: $(basename "$0") <command> [subcommand]

Commands (Policy Gateway + Kira bot + landing page):
  start             Start Policy Gateway + Kira bot + landing page (http://${SITE_HOST}:${SITE_PORT}/he/)
  stop              Stop Kira bot, Policy Gateway, timers, and landing page
  restart           Restart everything
  status            Show status of Policy Gateway, Kira bot, timers, and landing page

Targeted commands:
  bot     start|stop|restart|status   Control Kira Telegram bot (+ Policy Gateway)
  gateway start|stop|status|audit     Control Policy Gateway or inspect audit log
  site    start|stop|restart|status   Control landing page preview server
  logs                                Follow Kira bot logs (Ctrl+C to exit)
  reset-history                       Stop bot and wipe local sessions, vault, traces & logs
EOF
}

is_macos() {
  [[ "$(uname -s)" == "Darwin" ]]
}

ensure_gateway_secrets() {
  mkdir -p "$GW_SECRETS_DIR" "$GW_DATA_DIR" "$ROOT/data"
  chmod 700 "$GW_SECRETS_DIR" "$GW_DATA_DIR" 2>/dev/null || true

  if [[ ! -f "$GW_SECRETS_DIR/policy.json" ]]; then
    cp "$ROOT/services/policy-gateway/policy.default.json" "$GW_SECRETS_DIR/policy.json"
    chmod 600 "$GW_SECRETS_DIR/policy.json" 2>/dev/null || true
  fi

  if [[ ! -s "$GW_SECRETS_DIR/policy-agent.token" ]]; then
    node -e 'const {randomBytes}=require("node:crypto");process.stdout.write(randomBytes(32).toString("hex"))' \
      >"$GW_SECRETS_DIR/policy-agent.token"
    chmod 600 "$GW_SECRETS_DIR/policy-agent.token"
  fi
  cp "$GW_SECRETS_DIR/policy-agent.token" "$ROOT/data/policy-agent.token"
  chmod 600 "$ROOT/data/policy-agent.token"

  if [[ ! -s "$GW_SECRETS_DIR/policy-admin.token" ]]; then
    node -e 'const {randomBytes}=require("node:crypto");process.stdout.write(randomBytes(32).toString("hex"))' \
      >"$GW_SECRETS_DIR/policy-admin.token"
    chmod 600 "$GW_SECRETS_DIR/policy-admin.token"
  fi

  # Ensure KIRA_SAFE_MODE=1 and KIRA_POLICY_GATEWAY=1 are set in .env (without putting POLICY_ADMIN_TOKEN in .env!)
  if [[ -f "$ROOT/.env" ]]; then
    grep -q '^KIRA_SAFE_MODE=' "$ROOT/.env" || printf '\nKIRA_SAFE_MODE=1\n' >>"$ROOT/.env"
    grep -q '^KIRA_POLICY_GATEWAY=' "$ROOT/.env" || printf 'KIRA_POLICY_GATEWAY=1\n' >>"$ROOT/.env"
  fi
}

gateway_is_running() {
  if [[ -f "$GW_PID_FILE" ]]; then
    local pid
    pid="$(cat "$GW_PID_FILE" 2>/dev/null || true)"
    if [[ -n "$pid" ]] && kill -0 "$pid" 2>/dev/null; then
      return 0
    fi
  fi
  return 1
}

gateway_start() {
  ensure_gateway_secrets
  if gateway_is_running; then
    echo "✓ Policy Gateway already running (pid=$(cat "$GW_PID_FILE")) → http://${GW_HOST}:${GW_PORT}"
    return 0
  fi
  echo "▶ Starting Kira Policy Gateway on http://${GW_HOST}:${GW_PORT} ..."
  local agent_tok admin_tok tg_tok tg_allowed
  agent_tok="$(cat "$GW_SECRETS_DIR/policy-agent.token")"
  admin_tok="$(cat "$GW_SECRETS_DIR/policy-admin.token")"
  tg_tok=""
  tg_allowed=""
  if [[ -f "$ROOT/.env" ]]; then
    tg_tok="$(node --env-file="$ROOT/.env" -p 'process.env.TELEGRAM_BOT_TOKEN || ""')"
    tg_allowed="$(node --env-file="$ROOT/.env" -p 'process.env.TELEGRAM_ALLOWED_USER_IDS || ""')"
  fi

  POLICY_GATEWAY_HOST="$GW_HOST" \
  POLICY_GATEWAY_PORT="$GW_PORT" \
  POLICY_AGENT_TOKEN="$agent_tok" \
  POLICY_ADMIN_TOKEN="$admin_tok" \
  TELEGRAM_BOT_TOKEN="$tg_tok" \
  TELEGRAM_ALLOWED_USER_IDS="$tg_allowed" \
  GATEWAY_SECRETS_DIR="$GW_SECRETS_DIR" \
  GATEWAY_DATA_DIR="$GW_DATA_DIR" \
    nohup node "$ROOT/services/policy-gateway/server.ts" >"$GW_LOG_FILE" 2>&1 &
  local pid=$!
  echo "$pid" >"$GW_PID_FILE"
  sleep 0.5
  if kill -0 "$pid" 2>/dev/null; then
    echo "✓ Policy Gateway running (pid=${pid}, policy=$GW_SECRETS_DIR/policy.json)"
  else
    rm -f "$GW_PID_FILE"
    echo "✗ Failed to start Policy Gateway. Log ($GW_LOG_FILE):" >&2
    cat "$GW_LOG_FILE" >&2 || true
    return 1
  fi
}

gateway_stop() {
  if gateway_is_running; then
    local pid
    pid="$(cat "$GW_PID_FILE")"
    echo "■ Stopping Policy Gateway (pid=${pid})..."
    kill "$pid" 2>/dev/null || true
    sleep 0.2
    kill -9 "$pid" 2>/dev/null || true
  else
    echo "■ Policy Gateway is not running."
  fi
  rm -f "$GW_PID_FILE"
}

gateway_status() {
  echo "=== Policy Gateway ==="
  if gateway_is_running; then
    echo "policy-gateway: running pid=$(cat "$GW_PID_FILE") url=http://${GW_HOST}:${GW_PORT}"
  else
    echo "policy-gateway: stopped"
  fi
}

gateway_audit() {
  echo "=== Policy Gateway Audit Log (last 30) ==="
  if [[ -f "$GW_DATA_DIR/audit.jsonl" ]]; then
    tail -n 30 "$GW_DATA_DIR/audit.jsonl"
  else
    echo "(no audit entries yet)"
  fi
}

bot_start() {
  gateway_start
  echo "▶ Starting Kira bot (KIRA_SAFE_MODE=1)..."
  if is_macos; then
    local uid
    uid="$(id -u)"
    for lbl in "${LAUNCHD_LABELS[@]}"; do
      launchctl enable "gui/${uid}/${lbl}" 2>/dev/null || true
    done
  fi
  (cd "$ROOT" && node bin/kira.mjs start)
}

bot_stop() {
  echo "■ Stopping Kira bot..."
  (cd "$ROOT" && node bin/kira.mjs stop) || true
  if is_macos; then
    local uid
    uid="$(id -u)"
    for lbl in "${LAUNCHD_LABELS[@]}"; do
      launchctl bootout "gui/${uid}/${lbl}" 2>/dev/null || true
    done
  fi
  gateway_stop
}

bot_status() {
  gateway_status
  echo "=== Kira Bot ==="
  (cd "$ROOT" && node bin/kira.mjs status) || true
}

site_is_running() {
  if [[ -f "$SITE_PID_FILE" ]]; then
    local pid
    pid="$(cat "$SITE_PID_FILE" 2>/dev/null || true)"
    if [[ -n "$pid" ]] && kill -0 "$pid" 2>/dev/null; then
      return 0
    fi
  fi
  return 1
}

site_start() {
  if site_is_running; then
    echo "✓ Landing page already running (pid=$(cat "$SITE_PID_FILE")) → http://${SITE_HOST}:${SITE_PORT}/he/"
    return 0
  fi
  echo "▶ Starting landing page on http://${SITE_HOST}:${SITE_PORT}/ ..."
  nohup python3 -m http.server "$SITE_PORT" --bind "$SITE_HOST" --directory "$ROOT/docs" \
    >"$SITE_LOG_FILE" 2>&1 &
  local pid=$!
  echo "$pid" >"$SITE_PID_FILE"
  sleep 0.4
  if kill -0 "$pid" 2>/dev/null; then
    echo "✓ Landing page running (pid=${pid}):"
    echo "  HE: http://${SITE_HOST}:${SITE_PORT}/he/"
    echo "  RU: http://${SITE_HOST}:${SITE_PORT}/ru/"
    echo "  EN: http://${SITE_HOST}:${SITE_PORT}/"
  else
    rm -f "$SITE_PID_FILE"
    echo "✗ Failed to start landing page. Log ($SITE_LOG_FILE):" >&2
    cat "$SITE_LOG_FILE" >&2 || true
    return 1
  fi
}

site_stop() {
  if site_is_running; then
    local pid
    pid="$(cat "$SITE_PID_FILE")"
    echo "■ Stopping landing page (pid=${pid})..."
    kill "$pid" 2>/dev/null || true
    sleep 0.2
    kill -9 "$pid" 2>/dev/null || true
  else
    echo "■ Landing page is not running."
  fi
  rm -f "$SITE_PID_FILE"
}

site_status() {
  echo "=== Landing Page ==="
  if site_is_running; then
    echo "landing-page: running pid=$(cat "$SITE_PID_FILE") url=http://${SITE_HOST}:${SITE_PORT}/he/"
  else
    echo "landing-page: stopped"
  fi
}

reset_history() {
  bot_stop
  echo "🧹 Clearing local bot sessions, vault, traces, reminders, and logs..."
  rm -rf "$ROOT/.eve/.workflow-data" "$ROOT/data" "$ROOT/vault" "$HOME/Library/Logs/kira"
  mkdir -p "$ROOT/data" "$HOME/Library/Logs/kira"
  ensure_gateway_secrets
  (cd "$ROOT" && node scripts/init-vault.mjs)
  echo "✓ Local bot history cleared (.env and gateway-secrets preserved)."
}

cmd="${1:-help}"
sub="${2:-}"

case "$cmd" in
  start)
    bot_start
    site_start
    ;;
  stop)
    bot_stop
    site_stop
    ;;
  restart)
    bot_stop
    site_stop
    bot_start
    site_start
    ;;
  status)
    bot_status
    site_status
    ;;
  bot)
    case "$sub" in
      start) bot_start ;;
      stop) bot_stop ;;
      restart) bot_stop; bot_start ;;
      status) bot_status ;;
      *) usage; exit 1 ;;
    esac
    ;;
  gateway)
    case "$sub" in
      start) gateway_start ;;
      stop) gateway_stop ;;
      restart) gateway_stop; gateway_start ;;
      status) gateway_status ;;
      audit) gateway_audit ;;
      *) usage; exit 1 ;;
    esac
    ;;
  site)
    case "$sub" in
      start) site_start ;;
      stop) site_stop ;;
      restart) site_stop; site_start ;;
      status) site_status ;;
      *) usage; exit 1 ;;
    esac
    ;;
  logs)
    (cd "$ROOT" && node bin/kira.mjs logs)
    ;;
  reset-history)
    reset_history
    ;;
  -h|--help|help)
    usage
    ;;
  *)
    echo "Unknown command: $cmd" >&2
    usage
    exit 1
    ;;
esac
