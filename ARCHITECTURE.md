# Reverse Engineering: от `iva-agent` к `kira-agent` («Кира — личный агент»)

> [!IMPORTANT]
> **Ключевое архитектурное открытие при реверс-инжиниринге:**  
> Оригинальный проект `smixs/iva-agent` разделён на два чётких уровня:
>
> 1. **Бренд и прикладное ядро агента (`Iva` / `Ива`)** — персональный self-hosted Telegram-ассистент с многослойной памятью (Obsidian-совместимый Vault), который мы полностью переименовали и пересобрали в **Kira (`kira-agent`, «Кира — личный агент»)**.
> 2. **Низкоуровневый рантайм-движок (`eve`, форк `vercel/eve` v0.51.1)** — вендоризованный в `eve/` движок durable-сессий, каналов и инструментов. Его внутренние пакеты и неизменяемый архив сборки сохранены нетронутыми для 100% бинарной совместимости и прохождения криптографических проверок `eve.lock.json`.

---

## 1. Высокоуровневая архитектура системы

Система спроектирована по **«Принципу колеса»** (`docs/philosophy.md`): детерминированный TypeScript-код отвечает **только** за очереди, атомарность, замки, расписания, лимиты расходов и безопасность (Inbound/Outbound Gate), а вся бизнес-логика и суждения вынесены в **Markdown-скиллы** (`agent/skills/` и пользовательский слой `data/custom/agent/skills/`).

```mermaid
flowchart TD
    TG["Telegram Bot API (Long-Polling + Bot API 10.1/10.4 Rich & Widgets)"]
    UB_TG["Личный аккаунт Telegram (MTProto / Telethon)"]
    Bridge["Bridge (scripts/poller/)<br/>Отдельный процесс getUpdates → очередь → локальный POST"]
    Eve["Kira Core Runtime (agent/ поверх eve :8723)<br/>Loopback-сервер 127.0.0.1 + Durable Workflow"]
    InGate["Inbound Security Gate<br/>Allowlist + Prompt-Injection Sanitizer + Deepgram STT + Vision"]
    LLM["LLM Providers (agent/provider.ts)<br/>Ollama Cloud | OpenCode Go | OpenRouter | ChatGPT (Codex OAuth) | Claude CLI | Custom"]
    Outbox["Outbox Seam (agent/lib/outbox.ts)<br/>Secret Redaction + Rich/Widget/HTML/Plain fallback"]
    Vault["Memory Vault (vault/ — приватный Git-репо)<br/>CORE.md + PERSONA.md + Cards + Daily/Weekly/Monthly/Yearly"]
    SQLite["Node 24 Built-in SQLite (FTS5 BM25 + Graph Rerank + Optional Hybrid Embeddings)"]
    Night["Night Rollup (04:00 eve schedule)<br/>4 шага: День → Карточки → Связи → CORE"]
    Brain["Brain Watchdog (kira-brain.timer)<br/>Детерминированный уход: проверка графа, лимиты, git push"]
    Userbot["Userbot MCP Proxy (:8724, Python/Telethon)<br/>QR-онбординг в чате + серверный анти-бан гардрейл"]
    MCP["Plugin MCP Proxies (services/mcp-proxy/)<br/>stdio → streamable-http с Bearer-токеном"]

    TG <-->|"getUpdates / sendRichMessage / sendWidget"| Bridge
    Bridge -->|"POST 127.0.0.1:8723 (CAS Chat Record)"| Eve
    Eve --> InGate
    InGate --> LLM
    LLM <-->|"15 корневых tools + MCP"| Eve
    Eve --> Outbox
    Outbox --> TG
    Eve <-->|"read_file / write_card / memory_search"| Vault
    Vault <--> SQLite
    Night -->|"Диаризация и свёртка памяти"| Vault
    Brain -->|"Проверка ссылок + git backup"| Vault
    Eve <-->|"MCP HTTP + Bearer"| Userbot
    UB_TG <--> Userbot
    Eve <-->|"MCP HTTP + Bearer"| MCP
```

---

## 2. Декомпозиция подсистем (Reverse Engineering по слоям)

### 2.1. Стек и рантайм без лишних баз данных

- **Node.js ≥ 24** с нативным исполнением `.ts`-файлов (type stripping — без шага компиляции для CLI и скриптов; запрещены `enum`, `namespace` и parameter properties через ESLint AST-правила).
- **Встроенный `node:sqlite` (FTS5)** — полнотекстовый индекс памяти с BM25 и переранжированием по графу вики-ссылок `[[...]]`, плюс опциональный гибридный векторный режим (RRF-слияние с Jina / DeepInfra / локальным Ollama) без внешнего Postgres или Qdrant.
- **TypeScript 7 Native Preview (`tsgo`)** — мгновенная проверка типов за ~1 секунду.
- **Формальная верификация (TLA+ в `specs/`)** — все конкурентные узлы (файловые замки `FileLock.tla`, очередь моста `QueueDrain.tla`, машина состояний чата `ChatRecord.tla`, жизненный цикл напоминаний `ReminderLifecycle.tla`, атомарный апдейтер `UpdateRun.tla`, вход юзербота `UserbotLogin.tla`) промоделированы в TLA+ и покрыты property-based тестами на `fast-check`.

### 2.2. Изоляция двух деревьев кода (`agent/` vs `scripts/`)

Один из важнейших инвариантов архитектуры (проверяется тестом `scripts/authored-tree-guard.test.ts`):

- **`agent/` (Authored Tree)** — ядро, которое собирается `eve build` в `.output/`. Оно **никогда** не импортирует ничего из `scripts/`.
- **`scripts/` (CLI, Bridge, Updater, Night, Brain)** — работает даже тогда, когда каталог `agent/` повреждён или переключается при обновлении.
- **`packages/` (`@kira/*` и внутренние модули)** — строго контролируемый мост общих контрактов между `agent/` и `scripts/`:
  - `@kira/vault-dir`, `@kira/data-dir`, `@kira/timezone`, `@kira/context-window`, `@kira/opencode-protocol`
  - `alert-state`, `claude-command`, `codex-auth`, `guards`, `notification-chat`, `reasoning-levels`, `secret-redaction`, `vault-walk`

### 2.3. Bridge и машина состояний чата (`scripts/poller/` + `agent/lib/run-status.ts`)

- Вместо публичного вебхука работает отдельный процесс **Bridge** (`scripts/telegram-poll.mjs`), который делает `getUpdates` и пересылает события в локальный сервер `127.0.0.1:8723`.
- Состояние каждого чата хранится в `data/run-status.d/<chat>.json` под файловым замком с CAS (`accepted` → `turn` / `compacting` → `free` / `stale` / `retiring`).
- Поддерживается склейка пачки быстрых сообщений подряд (`TELEGRAM_COLLECT_QUIET_MS=800`), продолжение прерванной работы новым сообщением на лету, живой прогресс-индикатор (`ProgressMessage`) для ходов длиннее минуты, `/stop`, `/new` и интерактивные экраны `/menu` на `<tg-button>`.

### 2.4. Дерево многослойной памяти (`vault/` + `scripts/memory/`)

Память — это обычный приватный Git-репозиторий с Markdown-файлами (полностью совместим с Obsidian):

1. **Листья (`daily/YYYY-MM-DD.md`)** — дословный двусторонний транскрипт дня (пишется хуком `agent/hooks/transcript.ts`), включая расшифровки голосовых (Deepgram `nova-3`) и описания фото.
2. **Ветви (`summaries/daily/`, `weekly/`, `monthly/`, `yearly/`)** — иерархические выжимки, сворачиваемые снизу вверх.
3. **Ствол (`CORE.md` ≤ 3600 символов + `PERSONA.md` ≤ 800 символов + `cards/`)**:
   - `CORE.md` и `PERSONA.md` инжектятся в системный промпт каждого хода (причём стабильно внутри суток, чтобы не сбрасывать prompt cache провайдера!).
   - `cards/{contacts,projects,decisions,ideas,notes}/<slug>.md` — типизированные карточки со схемой frontmatter (`Compiled Truth` наверху + append-only `## Log` и `## History`, куда код автоматически архивирует старые значения с датой).
4. **Ночной цикл (`memory-night` в 04:00 + `Brain`)**:
   - `night.ts` ведёт 4 детерминированных шага (День → Карточки → Связи → CORE), где модель выдаёт структурированный JSON по Zod-схеме, а запись на диск и коммиты в Git выполняет только код.
   - `brain.ts` без участия LLM проверяет целостность вики-ссылок, размер файлов и пушит бэкап Vault в удалённый Git с ретраями.

### 2.5. Мульти-провайдерный слой моделей (`agent/provider.ts`)

Поддерживаются 6 режимов подключения без привязки к одному облаку:

- **OpenCode Go** (с кастомным `User-Agent: kira/<ver>` и `x-opencode-session` для сохранения кэша)
- **Ollama Cloud**
- **OpenRouter** (300+ моделей)
- **OpenAI ChatGPT Plus/Pro (`codex`)** — вход через OAuth (`kira login`), работает по личной подписке без API-ключа
- **Claude Pro/Max (`claude`)** — адаптер поверх локального `claude` CLI с ротацией и удержанием приватного рабочего каталога сессии для сохранения prompt cache
- **Custom** — любой локальный или корпоративный OpenAI-совместимый сервер (vLLM, LiteLLM и т.д.)

### 2.6. Проактивность, Помощники и Безопасность

- **Helper (`agent/tools/helper.ts`)** — делегирование долгих задач (>3 шагов или до 45 минут) в фоновый суб-ход с явным списком разрешённых действий `may` и виджетом обратного отсчёта в чате.
- **Proactive (`Watch`, `Brief`, `Insight`)** — часовой присмотр за почтой/чатами без расхода токенов при отсутствии новостей (`Watch`), двухразовый обзор дня (`Brief`) и ежедневная генерация черновиков полезных плагинов (`Insight`).
- **Двойной контур безопасности (`security-gate.ts` + `secret-redaction`)**:
  - На входе: закрытый по умолчанию `TELEGRAM_ALLOWED_USER_IDS`, санитайзер prompt-инъекций для веб-страниц, поиска, голосовых и пересылок.
  - На выходе (`Outbox`): автоматическая вырезка токенов, ключей и секретов из любых исходящих сообщений и диагностических пакетов (`kira diagnose`).
- **Атомарный иммутабельный апдейтер v2 (`scripts/lib/version-store.ts`)** — каждая версия собирается в `~/kira/versions/<ver>-<sha12>/` со своим `Custom layer` (`data/custom/`), проверяется пробным стартом и переключается атомарным перебросом симлинка `current` (мгновенный откат `kira rollback`).

---

## 3. Карта ребрендинга: `Iva` / `Ева` → `Kira` («Кира — личный агент»)

| Компонент                                         | Было (`iva-agent`)                                                                | Стало (`kira-agent`)                                                            |
| :------------------------------------------------ | :-------------------------------------------------------------------------------- | :------------------------------------------------------------------------------ |
| **Название проекта и репо**                       | `iva` / `smixs/iva-agent`                                                         | `kira-agent` / `AlexeyMihaylovDev/kira-agent`                                   |
| **Позиционирование**                              | Iva — персональный AI-ассистент                                                   | **Кира — личный агент** (`Kira — personal agent`)                               |
| **Персона агента (`instructions.md`, `i18n.ts`)** | `You are **Iva**, a personal agent...` / `Привет, я Iva — твой личный ассистент.` | `You are **Kira**, a personal agent...` / `Привет, я Кира — твой личный агент.` |
| **CLI-команда и бинарь**                          | `iva` (`bin/iva.mjs`)                                                             | `kira` (`bin/kira.mjs`)                                                         |
| **Внутренние пакеты**                             | `@iva/*`                                                                          | `@kira/*`                                                                       |
| **Systemd / Launchd юниты**                       | `iva.service`, `iva-telegram-poll.service`, `iva-brain.*`, `app.iva.*`            | `kira.service`, `kira-telegram-poll.service`, `kira-brain.*`, `app.kira.*`      |
| **Переменные окружения**                          | `IVA_PORT`, `IVA_BETA`, `IVA_PLUGIN_STATS`, `IVA_INSTALL_DIR`                     | `KIRA_PORT`, `KIRA_BETA`, `KIRA_PLUGIN_STATS`, `KIRA_INSTALL_DIR`               |
| **Служебные маркеры и заголовки**                 | `<!-- iva:silent -->`, `<!-- iva:none -->`, `x-iva-turn`, `sh.iva`                | `<!-- kira:silent -->`, `<!-- kira:none -->`, `x-kira-turn`, `sh.kira`          |
| **Телеметрия плагинов**                           | Отправка имени плагина на `iva-agent.com`                                         | Отключена по умолчанию для приватности личного агента                           |
| **Бренд и логотипы (`docs/brand/`)**              | SVG-логотипы `IVA`                                                                | Новые векторные логотипы `KIRA`                                                 |
