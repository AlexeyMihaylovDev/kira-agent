# syntax=docker/dockerfile:1

FROM node:24-bookworm-slim AS base

ENV DEBIAN_FRONTEND=noninteractive

# Runtime system tools used by Kira & Policy Gateway (git for vault, openssh-client for ssh_exec,
# ffmpeg/pandoc/poppler for media & docs, python3 for userbot/helpers, tini for PID 1 signals).
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    curl \
    ffmpeg \
    git \
    lsof \
    openssh-client \
    pandoc \
    poppler-utils \
    procps \
    python3 \
    tini \
    tzdata \
    util-linux \
  && rm -rf /var/lib/apt/lists/*

# Optional Claude Code CLI so MODEL_PROVIDER=claude works inside Docker as well.
RUN npm install -g --no-audit --no-fund @anthropic-ai/claude-code \
  && npm cache clean --force

WORKDIR /app

# ── Dependencies layer ───────────────────────────────────────────────────────
COPY package.json package-lock.json .npmrc ./
COPY packages ./packages
COPY scripts/floor-guard.ts ./scripts/floor-guard.ts

RUN npm ci --no-audit --no-fund && npm cache clean --force

# ── Application source & core build ──────────────────────────────────────────
COPY agent ./agent
COPY bin ./bin
COPY deploy ./deploy
COPY scripts ./scripts
COPY services ./services
COPY skills ./skills
COPY vault-template ./vault-template
COPY .env.example tsconfig.json eve.lock.json update-compat.json ./
COPY docker/entrypoint.sh /app/docker/entrypoint.sh

RUN chmod +x /app/bin/kira.mjs /app/docker/entrypoint.sh \
  && ln -sf /app/bin/kira.mjs /usr/local/bin/kira \
  && npm run build \
  && rm -rf /app/.kira-build

# Non-root user with portable /var/lib/kira home and isolated mount points.
RUN groupadd --gid 1001 kira \
  && useradd --uid 1001 --gid kira --home-dir /var/lib/kira --shell /bin/bash --create-home kira \
  && mkdir -p /app/vault /app/data /app/.workflow-data /app/.eve /app/node_modules/.cache /app/.kira-internal/core /app/.kira-internal/admin /gateway-secrets /gateway-data /tmp/kira \
  && chown -R kira:kira /app /var/lib/kira /gateway-secrets /gateway-data /tmp/kira

USER kira

ENV NODE_ENV=production \
    HOME=/var/lib/kira \
    KIRA_PORT=8723 \
    POLICY_GATEWAY_PORT=8725 \
    ASSISTANT_VAULT_DIR=/app/vault \
    ASSISTANT_DATA_DIR=/app/data \
    ASSISTANT_TMP=/tmp/kira

VOLUME ["/app/vault", "/app/data", "/app/.workflow-data"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=25s --retries=3 \
  CMD if [ "${KIRA_ROLE:-all}" = "gateway" ]; then \
        curl -fsS --max-time 3 "http://127.0.0.1:${POLICY_GATEWAY_PORT:-8725}/healthz" -o /dev/null; \
      elif [ "${KIRA_ROLE:-all}" = "poller" ]; then \
        pgrep -f "telegram-poll.mjs" >/dev/null; \
      else \
        curl -sS --max-time 3 "http://127.0.0.1:${KIRA_PORT:-8723}/" -o /dev/null; \
      fi || exit 1

ENTRYPOINT ["/usr/bin/tini", "--", "/app/docker/entrypoint.sh"]
