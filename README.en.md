<p align="right"><a href="./README.md">עברית</a> · <b>English</b> · <a href="./README.ru.md">Русский</a></p>

<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/brand/logo-dark.svg">
  <img src="docs/brand/logo-light.svg" alt="KIRA" width="320">
</picture>

### **Personal AI assistant in Telegram**

**Kira lives in your chat. You talk — she files, remembers and acts.**

[![Release](https://img.shields.io/github/v/release/AlexeyMihaylovDev/kira-agent?color=brightgreen)](https://github.com/AlexeyMihaylovDev/kira-agent/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)
[![Docker Ready](https://img.shields.io/badge/docker-ready-2496ED?logo=docker&logoColor=white)](docker-compose.yml)
[![Zero-Trust Gateway](https://img.shields.io/badge/security-Zero--Trust_Policy_Gateway-08451e)](services/policy-gateway)
[![Node 24](https://img.shields.io/badge/node->=24-339933?logo=node.js&logoColor=white)](https://nodejs.org)

[Site](https://ki-ra.me) · [Use cases](#why-people-run-kira) · [Memory](#the-memory-tree) · [Zero-Trust Security](#security--zero-trust-policy-gateway) · [Install](#install) · [Providers](#providers--cost) · [Docs](#documentation)

</div>

---

**Kira (`kira-agent`)** is a self-hosted personal AI assistant in Telegram with layered long-term memory stored in a plain-Markdown Obsidian-compatible vault you own. Voice notes from the car, photos, PDFs/spreadsheets, forwarded messages and decisions become structured cards Kira remembers months later — protected by a **Zero-Trust Policy Gateway** for Gmail, Google Workspace, personal Telegram and server commands.

[![Install with AI agent](https://img.shields.io/badge/Install_with_AI_agent-08451e?style=for-the-badge)](https://ki-ra.me/install.txt)

Paste this into Claude Code, Codex or Claude Desktop:

```text
Install Kira for me, instructions: https://ki-ra.me/install.txt
```

Or install directly on **Linux, macOS, Docker or Windows**:

```bash
# Linux (Ubuntu / Debian) & macOS
curl -fsSL https://raw.githubusercontent.com/AlexeyMihaylovDev/kira-agent/main/install.sh | bash
```

```bash
# Docker Compose (Linux / macOS / Windows Docker Desktop)
git clone https://github.com/AlexeyMihaylovDev/kira-agent.git && cd kira-agent && cp .env.example .env && docker compose up -d
```

```powershell
# Windows 10/11 (PowerShell)
irm https://raw.githubusercontent.com/AlexeyMihaylovDev/kira-agent/main/install.ps1 | iex
```

## Why people run Kira

- **Daily brief arrives on its own** — meetings, unread emails, Telegram threads and reminders summarized every morning.
- **Voice notes become tasks & cards** — a five-minute voice note turns into tasks, reminders and contact/project cards.
- **Secretary inside Telegram** — optional personal-account Userbot (QR login in chat) summarizes noisy groups and drafts replies.
- **Docs, Gmail, Calendar & Drive** — reads PDFs, DOCX and 4,000-row spreadsheets, prepares quotes and manages Workspace right from chat.
- **Autonomous goals & smart reminders** — tracks multi-day goals on a schedule and messages you only when something changes.

Explore 25+ real scenarios: **[Use cases](docs/use-cases.md)**.

## The Memory Tree

<img src="assets/kira-memory-tree.webp" alt="How Kira remembers: leaves are days, branches are weeks and months, trunk is CORE.md and cards" width="100%">

| Layer       | What lives there                                                                             | Path                                                 |
| ----------- | -------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| 🍃 Leaves   | verbatim daily transcript, Kira's replies included                                           | `daily/YYYY-MM-DD.md`                                |
| 🌿 Branches | summaries folded upward: day → week → month → year                                           | `summaries/daily/`, `weekly/`, `monthly/`, `yearly/` |
| 🪵 Trunk    | `CORE.md` (≤3600 chars, in every prompt) + typed cards: contacts, projects, decisions, ideas | `CORE.md`, `cards/`                                  |

Full architecture: [docs/memory.md](docs/memory.md).

## Security & Zero-Trust Policy Gateway

```mermaid
flowchart LR
  subgraph Core["kira-core (LLM, read-only rootfs)"]
    LLM["Kira Agent + LLM"] --> Guard["host-guard (bash + file tools)"]
    LLM --> MCP["MCP Client (POLICY_AGENT_TOKEN)"]
  end

  subgraph Gateway["kira-gateway (Isolated Policy Engine)"]
    Engine["Policy Engine (policy.json + Rate Limiter)"]
    Pending["Pending Store (SHA-256 + TTL 10m)"]
    Audit["Audit Log (audit.jsonl)"]
    Secrets["Isolated Secrets (gws OAuth, Userbot, SSH)"]
    MCP -->|"POST /mcp"| Engine
    Engine --> Audit
    Engine -->|"ALLOW / LIMITS"| Secrets
    Engine -->|"REQUIRE_APPROVAL"| Pending
  end

  subgraph Poller["kira-poller (Deterministic Telegram Bridge, NO LLM)"]
    Bridge["control.ts (Owner ID check)"]
  end

  Pending -->|"Approval card ✅ / ❌"| TG["Telegram"]
  TG -->|"callback_query (pgw:ok / pgw:no)"| Bridge
  Bridge -->|"POST /admin/v1/resolve (POLICY_ADMIN_TOKEN)"| Pending
  Pending -->|"Execute immutable payload"| Secrets
```

Kira enforces **Zero Trust toward the LLM itself** via `services/policy-gateway` (23 policy-enforced MCP tools across Gmail, Calendar, Drive, Telegram Userbot and Shell/SSH):

1. **Credential Isolation (3-container Docker Compose):** `kira-gateway` is the sole owner of `./gateway-secrets` (Google OAuth, Telethon session, SSH keys, `policy.json`). `kira-core` runs with `read_only: true`, `KIRA_SAFE_MODE=1`, and zero access to `POLICY_ADMIN_TOKEN` or `./gateway-secrets`. It has no direct internet: it sits on an internal-only network and goes out through `kira-egress` (no secrets, no LLM), which admits only allow-listed API hosts plus `KIRA_EGRESS_ALLOW`, and runs `web_fetch` with eve's SSRF guard.
2. **Deterministic Policy Engine (`gateway-secrets/policy.json`):**
   - **Safe Gmail cleanup:** permanent `delete` is unconditionally `deny`. Moving mail to Trash (`gmail_trash`, 30-day recovery) needs an approval tap by default, with every message listed on the card and `STARRED` / `IMPORTANT` / `protectedSenders` flagged; owners who switch it to `allow_with_limits` get `maxPerBurst: 5`, `maxPerHour: 20` and a hard block on protected mail. `trustedRecipients` match the exact address or exact domain, every recipient must be trusted, and a reply is judged by the original message's From/Reply-To.
   - **Out-of-band Telegram Approval Buttons (`require_approval`):** outbound emails (`gmail_send` / `gmail_reply`), personal Telegram sends (`userbot_send_message`), Drive sharing and SSH commands freeze in `pending-actions.json` (SHA-256 verified, 10m TTL) and send an approval card showing the full, untruncated text with **`[✅ Approve]` / `[❌ Cancel]`** buttons to Telegram. Taps are intercepted directly by `kira-poller` **outside the LLM**.
3. **`host-guard` & Inbound/Outbound Gates:** `bash`, `read_file`, `write_file`, `grep` and `glob` block `.env`/secret reads and self-code modification; untrusted inputs pass prompt-injection sanitization, and all outbound replies pass secret redaction. Local management: `./kira-ctl.sh start|stop|status|gateway audit`. Details: [docs/security.md](docs/security.md).

## Install

[![Install with AI agent](https://img.shields.io/badge/Install_with_AI_agent-08451e?style=for-the-badge)](https://ki-ra.me/install.txt)

Ask Claude Code, Codex or Claude Desktop to install Kira:

```text
Install Kira for me, instructions: https://ki-ra.me/install.txt
```

- **Linux / macOS:** `curl -fsSL https://raw.githubusercontent.com/AlexeyMihaylovDev/kira-agent/main/install.sh | bash`
- **Docker Compose (3-container isolated stack):** `docker compose up -d --build`
- **Windows PowerShell:** `irm https://raw.githubusercontent.com/AlexeyMihaylovDev/kira-agent/main/install.ps1 | iex`
- **Beta channel:** `curl -fsSL https://raw.githubusercontent.com/AlexeyMihaylovDev/kira-agent/beta/install.sh | KIRA_BETA=1 bash` (or `kira beta` / `kira stable`).

Full setup guide: [docs/install.md](docs/install.md).

## Providers & cost

| Provider         | How you pay                                   |
| ---------------- | --------------------------------------------- |
| Claude (Pro/Max) | your Pro/Max subscription via CLI, no API key |
| OpenAI (ChatGPT) | your Plus/Pro subscription, no API key        |
| OpenCode Go      | API key, ~$10/mo ($5 first month)             |
| Ollama Cloud     | API key, ~$20/mo                              |
| OpenRouter       | API key, pay-as-you-go, 300+ models           |
| Custom           | your own OpenAI-compatible endpoint           |

Details: [docs/providers.md](docs/providers.md).

## Documentation

[Use cases](docs/use-cases.md) · [Install](docs/install.md) · [Configuration](docs/configuration.md) · [Memory](docs/memory.md) · [Providers](docs/providers.md) · [Security](docs/security.md) · [Deploy](docs/deploy.md) · [CLI](docs/cli.md) · [Menu](docs/menu.md) · [Reminders](docs/reminders.md) · [Extending](docs/extending.md) · [Plugins](docs/plugins.md) · [FAQ](docs/faq.md) · [CHANGELOG](CHANGELOG.md)

## License

[MIT](LICENSE)
