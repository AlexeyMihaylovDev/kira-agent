# syntax=docker/dockerfile:1

# ── Stage 1: Build & prune devDependencies ────────────────────────────────────
FROM node:24-alpine AS builder

WORKDIR /app

# Dependencies layer (scripts/floor-guard.ts is invoked by preinstall)
COPY package.json package-lock.json .npmrc ./
COPY packages ./packages
COPY scripts/floor-guard.ts ./scripts/floor-guard.ts

RUN npm ci --no-audit --no-fund

# Application source & core build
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
  && npm run build \
  && rm -rf /app/.kira-build \
  && npm prune --omit=dev --no-audit --no-fund \
  && npm cache clean --force \
  && find /app/agent /app/scripts /app/services -name '*.test.ts' -delete \
  && rm -rf /app/scripts/smoke /app/scripts/fixtures \
  && mkdir -p /app/vault /app/data /app/.workflow-data /app/.eve /app/node_modules/.cache /app/.kira-internal/core /app/.kira-internal/admin

# ── Stage 2: Minimal Alpine runtime ───────────────────────────────────────────
FROM node:24-alpine AS runtime

ARG INSTALL_CLAUDE_CODE=false
ARG INSTALL_PANDOC=true
ARG INSTALL_FFMPEG=false

# Runtime system tools used by Kira & Policy Gateway:
# - bash for docker/entrypoint.sh; tini for PID 1 signal forwarding (/sbin/tini)
# - git for vault, openssh-client for ssh_exec, flock + procps-ng (/bin/ps) for poller guard
# - poppler-utils (+ optional pandoc-cli) & python3 for document skills/userbot
# - curl is deliberately NOT installed (ADR-0005): health checks use node, and kira-core
#   reaches the internet only through kira-egress.
RUN apk add --no-cache \
    bash \
    ca-certificates \
    flock \
    git \
    openssh-client \
    poppler-utils \
    procps-ng \
    python3 \
    tini \
    tzdata \
  && if [ "$INSTALL_PANDOC" = "true" ]; then apk add --no-cache pandoc-cli; fi \
  && if [ "$INSTALL_FFMPEG" = "true" ]; then apk add --no-cache ffmpeg; fi

# Optional Claude Code CLI so MODEL_PROVIDER=claude works inside Docker when enabled.
RUN if [ "$INSTALL_CLAUDE_CODE" = "true" ]; then \
      npm install -g --no-audit --no-fund @anthropic-ai/claude-code \
      && npm cache clean --force \
      && rm -rf /root/.npm /tmp/npm-*; \
    fi

# Create non-root user BEFORE copying /app so COPY --chown avoids overlayfs copy-up duplication.
RUN addgroup -g 1001 -S kira \
  && adduser -u 1001 -S -G kira -h /var/lib/kira -s /bin/bash kira \
  && mkdir -p /gateway-secrets /gateway-data /tmp/kira \
  && chown kira:kira /gateway-secrets /gateway-data /tmp/kira

WORKDIR /app
COPY --from=builder --chown=kira:kira /app /app
RUN ln -sf /app/bin/kira.mjs /usr/local/bin/kira

USER kira

ENV NODE_ENV=production \
    HOME=/var/lib/kira \
    KIRA_PORT=8723 \
    POLICY_GATEWAY_PORT=8725 \
    ASSISTANT_VAULT_DIR=/app/vault \
    ASSISTANT_DATA_DIR=/app/data \
    ASSISTANT_TMP=/tmp/kira

VOLUME ["/app/vault", "/app/data", "/app/.workflow-data"]

# Health checks run on node (no curl in the image). gateway/egress: /healthz must answer 2xx;
# core/all: any HTTP answer means the server is up.
HEALTHCHECK --interval=30s --timeout=5s --start-period=25s --retries=3 \
  CMD if [ "${KIRA_ROLE:-all}" = "gateway" ]; then \
        node -e 'fetch(process.argv[1],{signal:AbortSignal.timeout(3000)}).then(r=>process.exit(r.ok?0:1),()=>process.exit(1))' "http://127.0.0.1:${POLICY_GATEWAY_PORT:-8725}/healthz"; \
      elif [ "${KIRA_ROLE:-all}" = "egress" ]; then \
        node -e 'fetch(process.argv[1],{signal:AbortSignal.timeout(3000)}).then(r=>process.exit(r.ok?0:1),()=>process.exit(1))' "http://127.0.0.1:${KIRA_WEB_FETCH_PORT:-8726}/healthz"; \
      elif [ "${KIRA_ROLE:-all}" = "poller" ]; then \
        pgrep -f "telegram-poll.mjs" >/dev/null; \
      else \
        node -e 'fetch(process.argv[1],{signal:AbortSignal.timeout(3000)}).then(()=>process.exit(0),()=>process.exit(1))' "http://127.0.0.1:${KIRA_PORT:-8723}/"; \
      fi || exit 1

ENTRYPOINT ["/sbin/tini", "--", "/app/docker/entrypoint.sh"]
