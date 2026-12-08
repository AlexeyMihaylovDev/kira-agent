#!/usr/bin/env bash
set -Eeuo pipefail

APP_DIR="/app"
cd "$APP_DIR"

ROLE="${KIRA_ROLE:-all}"
RUNTIME_ENV_FILE="${KIRA_ENV_FILE:-/tmp/kira/.runtime.env}"
CORE_TOKENS_FILE="/app/.kira-internal/core/tokens.env"
ADMIN_TOKENS_FILE="/app/.kira-internal/admin/tokens.env"
mkdir -p /tmp/kira

# HTTP-проверка «сервер отвечает» без curl (curl в образе нет, ADR-0005):
# любой HTTP-ответ = живой, ошибка соединения или 2 с тишины = нет.
http_up() {
  node -e 'fetch(process.argv[1], { signal: AbortSignal.timeout(2000) }).then(() => process.exit(0), () => process.exit(1))' "$1" >/dev/null 2>&1
}

# ── Role: Bootstrap (one-shot init: fixes bind-mount ownership & generates internal tokens) ──
if [ "$ROLE" = "bootstrap" ]; then
  SECRETS_DIR="${GATEWAY_SECRETS_DIR:-/gateway-secrets}"
  GW_DATA_DIR="${GATEWAY_DATA_DIR:-/gateway-data}"
  mkdir -p "$SECRETS_DIR" "$GW_DATA_DIR" /app/vault /app/data /app/.kira-internal/core /app/.kira-internal/admin
  if [ ! -f "$SECRETS_DIR/policy.json" ]; then
    cp "$APP_DIR/services/policy-gateway/policy.default.json" "$SECRETS_DIR/policy.json"
    chmod 600 "$SECRETS_DIR/policy.json" 2>/dev/null || true
  fi
  CORE_TOKENS_FILE="$CORE_TOKENS_FILE" ADMIN_TOKENS_FILE="$ADMIN_TOKENS_FILE" node --input-type=module -e '
    import { randomBytes } from "node:crypto";
    import { existsSync, readFileSync, writeFileSync, chmodSync } from "node:fs";
    import { parseEnv } from "node:util";

    const coreFile = process.env.CORE_TOKENS_FILE;
    const adminFile = process.env.ADMIN_TOKENS_FILE;
    const prevAdmin = existsSync(adminFile) ? parseEnv(readFileSync(adminFile, "utf8")) : {};
    const prevCore = existsSync(coreFile) ? parseEnv(readFileSync(coreFile, "utf8")) : {};

    const pick = (key, gen) => {
      const fromEnv = (process.env[key] || "").trim();
      if (fromEnv) return fromEnv;
      const fromSaved = (prevAdmin[key] || prevCore[key] || "").trim();
      if (fromSaved) return fromSaved;
      return gen();
    };

    const agentToken = pick("POLICY_AGENT_TOKEN", () => randomBytes(32).toString("hex"));
    let adminToken = pick("POLICY_ADMIN_TOKEN", () => randomBytes(32).toString("hex"));
    if (adminToken === agentToken) {
      adminToken = randomBytes(32).toString("hex");
    }
    const webhookSecret = pick("TELEGRAM_WEBHOOK_SECRET_TOKEN", () => randomBytes(24).toString("hex"));
    const bearer = pick("ASSISTANT_BEARER", () => randomBytes(32).toString("base64url"));

    const coreLines = [
      `POLICY_AGENT_TOKEN=${agentToken}`,
      `TELEGRAM_WEBHOOK_SECRET_TOKEN=${webhookSecret}`,
      `ASSISTANT_BEARER=${bearer}`,
    ];
    const adminLines = [
      `POLICY_AGENT_TOKEN=${agentToken}`,
      `POLICY_ADMIN_TOKEN=${adminToken}`,
      `TELEGRAM_WEBHOOK_SECRET_TOKEN=${webhookSecret}`,
      `ASSISTANT_BEARER=${bearer}`,
    ];

    writeFileSync(coreFile, `${coreLines.join("\n")}\n`, { mode: 0o600 });
    chmodSync(coreFile, 0o600);
    writeFileSync(adminFile, `${adminLines.join("\n")}\n`, { mode: 0o600 });
    chmodSync(adminFile, 0o600);
    console.log("[kira-bootstrap] Internal tokens and policy.json ready.");
  '
  if [ "$(id -u)" = "0" ]; then
    chown -R 1001:1001 "$SECRETS_DIR" "$GW_DATA_DIR" /app/vault /app/data /app/.kira-internal/core /app/.kira-internal/admin 2>/dev/null || true
    chmod 700 "$SECRETS_DIR" "$GW_DATA_DIR" 2>/dev/null || true
  fi
  exit 0
fi

# ── Role: Egress (единственный выход kira-core в интернет: прокси со списком
#    разрешённых адресов + web_fetch на коде eve; без ключей, без LLM) ─────────
if [ "$ROLE" = "egress" ]; then
  echo "[kira-egress] Starting egress proxy and web_fetch service..."
  exec node services/egress/server.ts
fi

# ── Role: Policy Gateway (owns /gateway-secrets & /gateway-data, no LLM) ────
if [ "$ROLE" = "gateway" ]; then
  SECRETS_DIR="${GATEWAY_SECRETS_DIR:-/gateway-secrets}"
  GW_DATA_DIR="${GATEWAY_DATA_DIR:-/gateway-data}"
  mkdir -p "$SECRETS_DIR" "$GW_DATA_DIR"
  if [ ! -f "$SECRETS_DIR/policy.json" ]; then
    cp "$APP_DIR/services/policy-gateway/policy.default.json" "$SECRETS_DIR/policy.json"
    chmod 600 "$SECRETS_DIR/policy.json" 2>/dev/null || true
  fi
  if [ -f "$ADMIN_TOKENS_FILE" ]; then
    set -a
    # shellcheck disable=SC1090
    . "$ADMIN_TOKENS_FILE"
    set +a
  fi
  export POLICY_GATEWAY_HOST="${POLICY_GATEWAY_HOST:-0.0.0.0}"
  export POLICY_GATEWAY_PORT="${POLICY_GATEWAY_PORT:-8725}"
  export GATEWAY_SECRETS_DIR="$SECRETS_DIR"
  export GATEWAY_DATA_DIR="$GW_DATA_DIR"
  echo "[kira-gateway] Starting Policy Gateway on ${POLICY_GATEWAY_HOST}:${POLICY_GATEWAY_PORT}..."
  exec node services/policy-gateway/server.ts
fi

# ── Materialize clean runtime .env in /tmp/kira (works even when /app is read-only) ─
SOURCE_ENV=""
if [ -f "$APP_DIR/.env" ]; then
  SOURCE_ENV="$APP_DIR/.env"
fi

TOKENS_FILE=""
if [ "$ROLE" = "core" ] && [ -f "$CORE_TOKENS_FILE" ]; then
  TOKENS_FILE="$CORE_TOKENS_FILE"
elif [ "$ROLE" = "poller" ] && [ -f "$ADMIN_TOKENS_FILE" ]; then
  TOKENS_FILE="$ADMIN_TOKENS_FILE"
fi

SOURCE_ENV="$SOURCE_ENV" TOKENS_FILE="$TOKENS_FILE" RUNTIME_ENV_FILE="$RUNTIME_ENV_FILE" ROLE="$ROLE" node --input-type=module -e '
  import { randomBytes } from "node:crypto";
  import { existsSync, readFileSync, writeFileSync, chmodSync } from "node:fs";
  import { parseEnv } from "node:util";

  const role = process.env.ROLE || "all";
  const src = process.env.SOURCE_ENV || "";
  const tokensFile = process.env.TOKENS_FILE || "";
  const outPath = process.env.RUNTIME_ENV_FILE;
  const fromFile = src && existsSync(src) ? parseEnv(readFileSync(src, "utf8")) : {};
  const fromTokens = tokensFile && existsSync(tokensFile) ? parseEnv(readFileSync(tokensFile, "utf8")) : {};
  const merged = { ...fromFile, ...fromTokens };

  const allowedKeys = [
    "AGENT_LANGUAGE",
    "MODEL_PROVIDER",
    "OLLAMA_API_KEY", "OLLAMA_MODEL", "OLLAMA_VISION_MODEL", "OLLAMA_CONTEXT_WINDOW", "OLLAMA_BASE_URL",
    "OPENCODE_API_KEY", "OPENCODE_MODEL", "OPENCODE_PROTOCOL", "OPENCODE_VISION_MODEL", "OPENCODE_VISION_PROTOCOL", "OPENCODE_CONTEXT_WINDOW",
    "OPENROUTER_API_KEY", "OPENROUTER_MODEL", "OPENROUTER_VISION_MODEL", "OPENROUTER_CONTEXT_WINDOW",
    "CODEX_MODEL", "CODEX_CONTEXT_WINDOW",
    "CLAUDE_MODEL", "CLAUDE_CONTEXT_WINDOW", "CLAUDE_COMMAND", "CLAUDE_SESSION_CWD",
    "CUSTOM_BASE_URL", "CUSTOM_API_KEY", "CUSTOM_MODEL", "CUSTOM_VISION_MODEL", "CUSTOM_CONTEXT_WINDOW", "CUSTOM_REASONING", "CUSTOM_HEADERS",
    "THINKING_EFFORT", "HELPER_MODEL", "AGENT_BROWSER_MAX_OUTPUT",
    "TELEGRAM_BOT_TOKEN", "TELEGRAM_BOT_USERNAME", "TELEGRAM_WEBHOOK_SECRET_TOKEN",
    "TELEGRAM_ALLOWED_USER_IDS", "TELEGRAM_DIGEST_CHAT_ID",
    "TELEGRAM_REPLAY_RETIRE_THRESHOLD_MS", "TELEGRAM_COLLECT_QUIET_MS", "SUPPORT_CHAT_URL",
    "DEEPGRAM_API_KEY", "DEEPGRAM_LANGUAGE", "DEEPGRAM_KEYTERMS",
    "SEARCH_PROVIDER", "TAVILY_API_KEY", "BRAVE_API_KEY", "EXA_API_KEY", "PARALLEL_API_KEY",
    "MEMORY_SEARCH_MODE", "JINA_API_KEY", "DEEPINFRA_API_KEY", "MEMORY_EMBED_PROVIDER", "MEMORY_EMBED_MODEL", "MEMORY_EMBED_URL",
    "ASSISTANT_TIMEZONE", "ASSISTANT_VAULT_DIR", "ASSISTANT_DATA_DIR",
    "KIRA_PORT", "ASSISTANT_HOST", "ASSISTANT_BEARER", "KIRA_PLUGIN_STATS", "MEMORY_NIGHT_TIME",
    "KIRA_SAFE_MODE", "KIRA_POLICY_GATEWAY", "POLICY_GATEWAY_URL", "POLICY_AGENT_TOKEN", "POLICY_ADMIN_TOKEN"
  ];

  for (const k of allowedKeys) {
    const val = process.env[k];
    if (val !== undefined && val !== "") merged[k] = val;
  }

  // Zero-Trust isolation: core NEVER gets POLICY_ADMIN_TOKEN
  if (role === "core") {
    delete merged.POLICY_ADMIN_TOKEN;
  }

  if (!merged.AGENT_LANGUAGE) merged.AGENT_LANGUAGE = "ru";
  if (!merged.ASSISTANT_TIMEZONE) merged.ASSISTANT_TIMEZONE = "UTC";
  if (!merged.ASSISTANT_VAULT_DIR) merged.ASSISTANT_VAULT_DIR = "/app/vault";
  if (!merged.ASSISTANT_DATA_DIR) merged.ASSISTANT_DATA_DIR = "/app/data";
  if (!merged.KIRA_PORT) merged.KIRA_PORT = "8723";
  if (!merged.ASSISTANT_HOST) merged.ASSISTANT_HOST = `http://127.0.0.1:${merged.KIRA_PORT}`;
  if (!merged.KIRA_PLUGIN_STATS) merged.KIRA_PLUGIN_STATS = "off";
  if (!merged.TELEGRAM_WEBHOOK_SECRET_TOKEN) {
    merged.TELEGRAM_WEBHOOK_SECRET_TOKEN = randomBytes(24).toString("hex");
  }
  if (!merged.ASSISTANT_BEARER) {
    merged.ASSISTANT_BEARER = randomBytes(32).toString("base64url");
  }

  const lines = Object.entries(merged)
    .filter(([, v]) => v !== undefined && v !== "")
    .map(([k, v]) => `${k}=${String(v).replace(/\r?\n/g, " ")}`);
  writeFileSync(outPath, `${lines.join("\n")}\n`, { mode: 0o600 });
  chmodSync(outPath, 0o600);
'

# Node's --env-file skips keys already present in process.env (even empty "").
# Unset empty managed vars so values materialized in $RUNTIME_ENV_FILE (including
# auto-generated internal tokens) actually take effect in core and poller.
for _k in \
  POLICY_AGENT_TOKEN POLICY_ADMIN_TOKEN TELEGRAM_WEBHOOK_SECRET_TOKEN ASSISTANT_BEARER \
  AGENT_LANGUAGE ASSISTANT_TIMEZONE KIRA_PORT ASSISTANT_HOST KIRA_PLUGIN_STATS \
  ASSISTANT_VAULT_DIR ASSISTANT_DATA_DIR; do
  if [ -z "${!_k:-}" ]; then
    unset "$_k"
  fi
done

KIRA_PORT="$(node --env-file="$RUNTIME_ENV_FILE" -p 'process.env.KIRA_PORT || "8723"')"
ASSISTANT_TIMEZONE="$(node --env-file="$RUNTIME_ENV_FILE" -p 'process.env.ASSISTANT_TIMEZONE || "UTC"')"
ASSISTANT_VAULT_DIR="$(node --env-file="$RUNTIME_ENV_FILE" -p 'process.env.ASSISTANT_VAULT_DIR || "/app/vault"')"
ASSISTANT_DATA_DIR="$(node --env-file="$RUNTIME_ENV_FILE" -p 'process.env.ASSISTANT_DATA_DIR || "/app/data"')"
ASSISTANT_HOST="$(node --env-file="$RUNTIME_ENV_FILE" -p 'process.env.ASSISTANT_HOST || ("http://127.0.0.1:" + (process.env.KIRA_PORT || "8723"))')"

export PORT="$KIRA_PORT"
export TZ="$ASSISTANT_TIMEZONE"
export ASSISTANT_DATA_DIR
export ASSISTANT_VAULT_DIR
export WORKFLOW_LOCAL_HEADERS_TIMEOUT_MS="${WORKFLOW_LOCAL_HEADERS_TIMEOUT_MS:-3600000}"
export WORKFLOW_LOCAL_BODY_TIMEOUT_MS="${WORKFLOW_LOCAL_BODY_TIMEOUT_MS:-3600000}"
export AGENT_BROWSER_MAX_OUTPUT="${AGENT_BROWSER_MAX_OUTPUT:-24000}"

mkdir -p "$ASSISTANT_DATA_DIR" "$ASSISTANT_VAULT_DIR"

# ── Role: Telegram Poller Bridge (holds POLICY_ADMIN_TOKEN, NO LLM) ─────────
if [ "$ROLE" = "poller" ]; then
  echo "[kira-poller] Waiting for Kira core at ${ASSISTANT_HOST}/ ..."
  for _ in $(seq 1 120); do
    if http_up "${ASSISTANT_HOST}/"; then
      break
    fi
    sleep 0.5
  done
  echo "[kira-poller] Starting Telegram polling bridge..."
  exec node --env-file="$RUNTIME_ENV_FILE" scripts/telegram-poll.mjs
fi

# Seed vault on first boot if empty (core / all)
if [ ! -f "$ASSISTANT_VAULT_DIR/CORE.md" ]; then
  echo "[kira-docker] Initializing vault at $ASSISTANT_VAULT_DIR..."
  node --env-file="$RUNTIME_ENV_FILE" scripts/init-vault.mjs
fi

node --env-file="$RUNTIME_ENV_FILE" scripts/recover-interrupted-turns.ts || true

# ── Role: Core only (isolated LLM container, no POLICY_ADMIN_TOKEN) ─────────
if [ "$ROLE" = "core" ]; then
  BIND_HOST="${KIRA_BIND_HOST:-0.0.0.0}"
  echo "[kira-core] Starting isolated Kira core on ${BIND_HOST}:${KIRA_PORT} (KIRA_SAFE_MODE=${KIRA_SAFE_MODE:-1})..."
  exec env -u POLICY_ADMIN_TOKEN -u GATEWAY_USERBOT_TOKEN \
    KIRA_SAFE_MODE="${KIRA_SAFE_MODE:-1}" \
    node --env-file="$RUNTIME_ENV_FILE" node_modules/eve/bin/eve.js start --host "$BIND_HOST"
fi

# ── Role: All-in-one (backwards-compatible single container) ─────────────────
CORE_PID=""
BRIDGE_PID=""

shutdown() {
  echo "[kira-docker] Shutting down Kira..."
  [ -n "$BRIDGE_PID" ] && kill -TERM "$BRIDGE_PID" 2>/dev/null || true
  [ -n "$CORE_PID" ] && kill -TERM "$CORE_PID" 2>/dev/null || true
  wait "$BRIDGE_PID" 2>/dev/null || true
  wait "$CORE_PID" 2>/dev/null || true
  exit 0
}
trap shutdown TERM INT

echo "[kira-docker] Starting Kira core on 127.0.0.1:${KIRA_PORT} (TZ=${TZ})..."
env -u POLICY_ADMIN_TOKEN -u GATEWAY_USERBOT_TOKEN \
  node --env-file="$RUNTIME_ENV_FILE" node_modules/eve/bin/eve.js start --host 127.0.0.1 &
CORE_PID=$!

READY=0
for _ in $(seq 1 120); do
  if ! kill -0 "$CORE_PID" 2>/dev/null; then
    echo "[kira-docker] Kira core exited during startup." >&2
    wait "$CORE_PID" || true
    exit 1
  fi
  if http_up "http://127.0.0.1:${KIRA_PORT}/"; then
    READY=1
    break
  fi
  sleep 0.5
done

if [ "$READY" -ne 1 ]; then
  echo "[kira-docker] Timed out waiting for Kira core on 127.0.0.1:${KIRA_PORT}." >&2
  shutdown
  exit 1
fi

echo "[kira-docker] Kira core ready. Starting Telegram long-polling bridge..."
node --env-file="$RUNTIME_ENV_FILE" scripts/telegram-poll.mjs &
BRIDGE_PID=$!

wait -n "$CORE_PID" "$BRIDGE_PID"
RC=$?
echo "[kira-docker] A Kira process exited (code=$RC), stopping container..." >&2
kill -TERM "$BRIDGE_PID" "$CORE_PID" 2>/dev/null || true
wait || true
exit "$RC"
