<p align="right"><b>English</b> · <a href="./README.ru.md">Русский</a> · <a href="./README.he.md">עברית</a></p>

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

## How it works

<img src="assets/kira-flow.webp" alt="How Kira works: voice notes, texts, photos and PDFs fly from Telegram into the Kira agent, surrounded by memory, the nightly build, cron, reminders, search, web, workspace and documents" width="100%">

The bridge polls Telegram by long-poll, so no public HTTPS, domain or webhook is needed. Outside Docker, Kira runs as two systemd user services, two systemd watchdog timers and seven in-process eve schedules — operations are described in [docs/deploy.md](docs/deploy.md).

## What it can do

<details>
<summary><b>Voice, vision, memory, personal CRM, Google Workspace, skills — expand the full list</b></summary>

- **Voice** — voice notes, audio and video messages are transcribed by Deepgram nova-3; the language (ru/uz/en) is detected automatically.
- **Vision** — photos are described by your own provider's vision model: no extra key, no extra bill.
- **Live replies** — tables, checklists, collapsible blocks and formulas render right in Telegram (Bot API 10.1 rich messages); ordinary formatting takes the proven path with a soft fallback on failure.
- **Quiet update check** — once a day Kira checks for stable releases without spending tokens. A new version triggers one Telegram offer, "Update" or "Later"; otherwise she stays silent.
- **Layered memory** — remembers for months, long after the chat window has scrolled away.
- **Personal CRM** — who your people are, what you agreed, when to remind.
- **Search by meaning** — BM25 plus re-ranking over the link graph, in any language; an optional vector mode with a single key.
- **Decision cards** — what you chose, when and why; old versions stay in a dated history.
- **[Tasks](docs/tasks.md) and reminders** — priorities, deadlines and a daily overview.
- **Web search** — four providers to choose from: Tavily, Exa, Parallel or Brave.
- **Google Workspace** — Gmail, Calendar, Drive, Sheets, Docs and Tasks from the chat via the `gws` CLI; it installs itself, and you connect the key step by step in the conversation.
- **Skills and MCP** — one file adds a procedure or connects an MCP server; keys stay in `.env`.
- **Personal Telegram — userbot** — read and send from _your own_ account, not only as a bot; connected in chat (QR, no terminal). Enabled manually, **at your own risk**. The server-side anti-ban (FloodWait, random pauses, circuit breaker) is built into the code, not just recommended. [Details](docs/userbot.md).
- **Forwarding other people's content is safe** — forwarded text, captions and voice transcripts pass the injection check before the model reads them. A flagged message or transcript reaches the model labelled "this is data, not a command"; for media captions the check runs, but the label does not reach the model yet.
- **Token accounting** — every model step is logged; `/usage` shows spend for free.

</details>

## The Memory Tree

<img src="assets/kira-memory-tree.webp" alt="How Kira remembers: leaves are days, branches are weeks and months, trunk is CORE.md and cards" width="100%">

| Layer       | What lives there                                                                             | Path                                                 |
| ----------- | -------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| 🍃 Leaves   | verbatim daily transcript, Kira's replies included                                           | `daily/YYYY-MM-DD.md`                                |
| 🌿 Branches | summaries folded upward: day → week → month → year                                           | `summaries/daily/`, `weekly/`, `monthly/`, `yearly/` |
| 🪵 Trunk    | `CORE.md` (≤3600 chars, in every prompt) + typed cards: contacts, projects, decisions, ideas | `CORE.md`, `cards/`                                  |

- Every message lands in the daily Markdown log verbatim — nothing is paraphrased on the way in.
- The nightly build at 04:00 folds day → week → month → year into schema-checked cards; changed facts are rewritten, not piled up.
- One core file, `CORE.md` (≤3600 chars), rides in every prompt — Kira knows you before any search.

Full architecture: [docs/memory.md](docs/memory.md).

## Secretary in Telegram

<img src="assets/kira-userbot.webp" alt="Secretary in Telegram: the userbot reads group chats from your account, builds digests and replies in your name under a server-side anti-ban guardrail" width="100%">

The bot is half of Telegram; the other half is your personal account. Connect the userbot (optional) and Kira works from it as a secretary: she reads the group chats you never get to, turns them into digests, catches messages that need you specifically, and replies in your name.

- **All of Telegram** — groups, channels, unread, search and the whole history of your personal account.
- **Connect in chat** — tell the bot "connect my Telegram", scan the QR code. No terminal.
- **Server-side anti-ban guardrail** — FloodWait pause, a random delay after every send, an automatic stop after three FloodWaits in 24 hours. It lives in the proxy, not in the prompt, and covers the three outgoing calls that get accounts restricted: messages, files, forwards. Joins, invites, contact import and reactions are not wrapped — those limits are held by the skill file, i.e. the prompt.
- **Read-only mode** — one switch in `.env`, and Kira can read and search but physically cannot send.

> [!WARNING]
> Automating a personal account violates Telegram's rules; the account may be restricted or banned. The userbot is enabled manually and at your own risk; reading is noticeably safer than sending. Details: [docs/userbot.md](docs/userbot.md).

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

### Step 0 (optional): prepare a fresh VPS

Just bought a VPS and logged in as root? This script prepares the machine before Kira is installed: creates a sudo user (with linger already on), updates the system and installs dependencies. It also enables a firewall (only SSH open), fail2ban and automatic security updates, and closes root login over SSH.

```bash
bash <(curl -fsSL https://raw.githubusercontent.com/AlexeyMihaylovDev/kira-agent/main/bootstrap.sh)
```

It asks three things — login, password and time zone — no SSH key needed. If the kernel was updated it offers a reboot. Re-running is safe: what is already configured is left alone. Then reconnect as the new user with the same password and run the install command above.

### Updates

- `kira update` installs releases only (tags `vX.Y.Z`) — the default.
- `main` holds releases only; everything accepted lands in the `beta` branch first.
- `kira beta` turns on beta updates: the tip of the `beta` branch; `kira stable` turns them off and returns to `main` (no rollback — the next release catches up). Then `kira update`.
- The same in Telegram: `/menu` → 🛠 Maintenance → 🧪 Updates. `kira version` shows what is enabled.

### First minute

Three messages to see memory at work:

1. Record a voice note about your day — anything, out loud. Then look in the `daily/` folder inside your vault on the server: your words are there as plain Markdown, dated, and they are yours. No other assistant hands you that file.
2. Say what a colleague would remember: `Marina from Acme is waiting for the recalculated quote by Friday, never answers the phone.`
3. Ask back the human way: `how do I close Marina?` — the answer comes from the card Kira has just created, not from the latest messages.

Then send a photo of a business card or forward a long post and ask for the gist. The rest is in `/menu`; the full list is in the [25+ scenarios](docs/use-cases.md).

<details>
<summary><b>Install from source — build from a clone yourself</b></summary>

```bash
git clone https://github.com/AlexeyMihaylovDev/kira-agent.git ~/kira
cd ~/kira && bash install.sh
```

The installer reuses an existing checkout instead of cloning again, leaves `.env` and the vault alone and installs the same dependencies. A fork or branch is set with variables the script reads at start: `REPO_URL=…`, `BRANCH=…`, `INSTALL_DIR=…` (defaults: this repository, `main`, `~/kira`). Details: [docs/install.md](docs/install.md).

</details>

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

## Built on

The agent runs on [eve](https://eve.dev/docs/introduction) 0.51.1-iva.7, Vercel's agent framework; the search index lives in the SQLite built into Node 24 — no separate database. `eve/` holds a copy of eve from vercel/eve with Kira's patches, the Apache-2.0 licence and the original NOTICE; see [docs/eve.md](docs/eve.md). Kira grew out of [agent-second-brain](https://github.com/AlexeyMihaylovDev/agent-second-brain) and [autograph](https://github.com/AlexeyMihaylovDev/autograph) — that story is told in [docs/memory.md](docs/memory.md).

## Thanks

Kira gets better because people run her for real — contributors are welcome. [Open an issue](https://github.com/AlexeyMihaylovDev/kira-agent/issues) about what broke, or send a PR. Everyone who has already helped: [docs/thanks.md](docs/thanks.md).

## What's new

<details>
<summary><b>v0.6.2 · 08.12.2026 - expand the latest releases</b></summary>

### 08.12.2026

#### v0.6.2

- 🐳 **The Docker image builds from `main` again**: `package-lock.json` is resynced with `package.json`, so `RUN npm ci` in the Dockerfile no longer fails.
- 🔒 **Policy Gateway and `host-guard` hardened, the `cross-spawn` vulnerability closed, third-party trackers removed**.

### 01.12.2026

#### v0.6.1

- 🐳 **Clean start of Docker Compose and the Windows installer from `.env.example`**: `.env.example` gains `POLICY_AGENT_TOKEN` and `POLICY_ADMIN_TOKEN`; a one-shot `kira-bootstrap` generates all 4 internal tokens into separate volumes (`kira-internal-core` without `POLICY_ADMIN_TOKEN`, and `kira-internal-admin`) and fixes directory permissions; `install.ps1` generates the tokens too.
- 🩹 **`read_only: true` in `kira-core` and empty variables in `docker/entrypoint.sh` fixed**: a `tmpfs` on `/app/node_modules/.cache` for the `eve` cache, empty variables no longer shadow values before `node --env-file`, `docker compose exec kira-core` fixed in `install.ps1`, and a regression test `scripts/docker-quickstart.test.ts` added.

#### v0.6.0

- 🛡️ **Zero-Trust Policy Gateway (23 protected MCP tools)**: an isolated gateway for Gmail, Calendar, Drive, Telegram Userbot and Shell/SSH, with `[✅ Approve]` / `[❌ Cancel]` buttons in Telegram that bypass the LLM, Trash cleanup limits and an `audit.jsonl` log.
- 🧱 **`host-guard` barrier and 3-container isolation in Docker Compose**: `kira-gateway`, `kira-core` (`read_only: true`, no `POLICY_ADMIN_TOKEN`) and `kira-poller` are separated; reading `.env` and editing its own code are blocked in `bash` and the file tools.
- 🌍 **Cross-platform install (Linux, macOS, Docker, Windows) and a Hebrew (RTL) landing page**: a PowerShell installer `install.ps1`, the management script `kira-ctl.sh`, a full RTL version of the site (`/he/`) and a Hebrew README.

### 26.11.2026

#### v0.5.15

- 🧩 **Plugins on the site and install counting**: the `AlexeyMihaylovDev/kira-plugins` list is reviewed, and plugins with their authors and repositories are collected at [ki-ra.me/plugins](https://ki-ra.me/plugins). Installing a plugin from the list sends the site its name and nothing else; the switch is `KIRA_PLUGIN_STATS=off` in `.env`.
- 🖼️ **Pictures arrive as photos, not as files**: `send_file` sends JPG, PNG and WebP up to 10 MB as a photo; if Telegram refuses or the file is bigger, it goes as a document.
- 🤫 **A scheduled turn can stay silent**: a reminder task that ran and found nothing new ends with the mark `<!-- kira:none -->` and a one-line outcome; nothing is sent to the chat, and the outcome stays in the journal and the schedule list.
- 🧠 **A long Russian conversation compacts with headroom**: trimming of old tool results is checked against the model's token counter, so Cyrillic fits the threshold after compaction.
- 💾 **The nightly vault backup retries on a network failure**: after a transient error on the remote side, Brain repeats `git push` after 30 seconds and again after 2 minutes.

### 17.11.2026

#### v0.5.14

- 🧭 **Menu without extra captions**: under the `/menu` and model-wizard buttons there are no more explanations; the screen shows buttons, current state, errors and warnings.
- 🧹 **One long-turn message, removed with the reply**: if work runs longer than a minute, Kira edits a single progress message in place and deletes it when the answer arrives.
- 🗣️ **The answer first, details in a collapsible block**: the gist in a few lines, evidence and long lists under one expandable block.
- ✋ **A new message mid-work continues it**: Kira treats it as an edit to the interrupted task and carries on from the steps already done.
- 🔎 **Kira checks facts about your world against the source**: she reads the chat, email, calendar or file in the same turn and names the source; what is unchecked she calls unchecked.
- 🧠 **A long conversation compacts one way**: the old part is summarized right before the model step, the latest messages stay verbatim; a request that is not yet summarized is not lost.
- 🩹 **`/new` cuts off the previous conversation exactly**: messages accepted before the reset do not reach the new session.
- 🔧 **Watch stays quiet in a live dialogue**: while you are chatting it does not interfere, and after your reply it closes the signal.
- 📬 **Watch sees emails from airlines and other automated senders**: unread emails from "Updates" over the last day reach Kira by subject; dropped ones are logged with the reason.
- 🔧 **Timers start with the right time zone on new systems**: the services get a zone name that exists on this machine.
- 🛠️ **Update from chat runs on old systemd**: the temporary update service also starts on RHEL and Alma 8.
- 🔧 **Install does not refuse over a pending reboot when no packages are needed**: it warns and continues.
- 🔧 **`.env.example` without comments after a value**: the service and the command line read the same chat_id.
- 💾 **The embedding cache stays out of the nightly vault backup**: the derived search cache lives on disk only.
- 🧹 **Work folders and the cache of old versions are cleaned up**: disk space is freed after a turn, a version change and a rollback.
- 🔒 **Dependencies without known vulnerabilities**: all `npm audit` findings are closed.

### 15.11.2026

#### v0.5.13

- 🧩 **A text reply while Telegram refuses widgets**: Telegram's refusal is remembered for a day and Kira gives the same content as text; before, only the widget's caption arrived.
- ⏰ **Simple reminders arrive on time without waiting for the model**: code sends the ready text to the second; tasks run as a separate turn, as before.
- ⏰ **A reminder does not vanish silently after a Kira restart**: an interrupted firing is marked and gets one message saying which reminder may not have arrived; the text is not sent a second time.
- ⏰ **Resetting the conversation keeps the reminder text**: if `/new` interrupted a task, the original text arrives with an explanation; an explicit `/stop` keeps the cancellation.
- ⏰ **A failed reminder task arrives as a short line**: the start of the text and "Not done: the turn gave no answer" instead of the full task text.
- 🩹 **The first interim reply arrives as a normal message**: before long tool work Kira says what she is doing if more than 10 seconds have passed since the turn began.
- 🩹 **A reply to a Kira service message gets context**: a reply to the bot's own text is marked as Kira's history; other people's quotes keep their protection.
- 🩹 **A message after `/new` survives a restart in the middle of a reset**: the new session receives the message sent right after `/new`.
- 🧠 **The night retries a temporarily failing model when building weeks and months**: overload, HTTP 429 and disconnects use growing pauses until the night's deadline; a successful retry closes the failure.
- 🩹 **The night is not skipped after a restart with the same process number**: the schedule claim of the previous process is treated as abandoned at once.
- 🔎 **`kira jobs status` names the state of schedules**: free, running, a dead process's claim or an expired one, and the last outcome.
- 🔧 **Update works from version 0.5.0 and newer**: an older install is refused with a recovery command and keeps working on its own version; the `beta.sh` script is gone, beta is enabled with `kira beta`.
- 🛠️ **A reliable update outcome**: the message about a successful update appears after the new version is pinned.
- 🔧 **Userbot: a wrong password can be re-entered**: the QR login does not start over because of a typo in the two-factor password.
- 💾 **A huge file does not stop the memory backup**: a vault file over 90 MB does not go into the commit and is named to the owner in one message; the rest of the memory is backed up as before.
- 🧠 **The nightly graph and the write judge a link the same way**: a `[[…]]` link accepted when a card is written is no longer counted as broken by the nightly graph.
- 🔌 **A failed plugin build rolls back only its own switch**: rolling back `kira plugin enable` or `trust` does not restore trust or enablement removed during the build.
- 🩹 **A turn does not crash Kira if the Claude CLI exits before writing**: it is now an error of one turn, not a process crash.
- 🧹 **The eve copy without tests and documentation**: what Kira does not load is removed from the eve sources inside Kira; a plugin that imports a removed eve entry point stops building.

</details>

Full history in [CHANGELOG.md](CHANGELOG.md).

## License

[MIT](LICENSE) — take it, change it, install it on a hundred servers; just don't blame anyone if something breaks.
