<p align="right"><b>עברית</b> · <a href="./README.en.md">English</a> · <a href="./README.ru.md">Русский</a></p>

<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/brand/logo-dark.svg">
  <img src="docs/brand/logo-light.svg" alt="KIRA" width="320">
</picture>

<div dir="rtl">

### **עוזרת AI אישית ב‑Telegram**

**קירה גרה בצ׳אט שלכם. אתם מדברים — היא מתעדת, זוכרת ופועלת.**

</div>

[![Release](https://img.shields.io/github/v/release/AlexeyMihaylovDev/kira-agent?color=brightgreen)](https://github.com/AlexeyMihaylovDev/kira-agent/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)
[![Docker Ready](https://img.shields.io/badge/docker-ready-2496ED?logo=docker&logoColor=white)](docker-compose.yml)
[![Zero-Trust Gateway](https://img.shields.io/badge/security-Zero--Trust_Policy_Gateway-08451e)](services/policy-gateway)
[![Node 24](https://img.shields.io/badge/node->=24-339933?logo=node.js&logoColor=white)](https://nodejs.org)

[אתר](https://ki-ra.me/he/) · [תרחישים](#מה-קירה-עושה-בשבילכם) · [ארכיטקטורה](#ארכיטקטורת-zero-trust-ו-policy-gateway) · [הגדרות אבטחה](#הגדרת-מדיניות-האבטחה-gateway-secretspolicyjson) · [זיכרון](#עץ-הזיכרון) · [התקנה](#התקנה-linux--macos--docker--windows) · [מודלים](#מודלים-ומחיר) · [תיעוד](#תיעוד)

</div>

---

<div dir="rtl">

**קירה (`kira-agent`)** היא עוזרת AI אישית ב-Self-Hosted שחיה בתוך Telegram עם זיכרון רב-שכבתי לטווח ארוך בתיקיית Markdown רגילה (תואמת Obsidian) ובבעלות מלאה שלכם. הודעות קוליות מהרכב, תמונות, קובצי PDF/Excel, שיחות מועברות והחלטות הופכים לכרטיסי זיכרון מסודרים שהיא באמת זוכרת גם אחרי חודשים — עם שער אבטחה **Zero-Trust Policy Gateway** ששומר על המייל, הטלגרם האישי והשרת שלכם.

</div>

[![התקנה דרך סוכן AI](https://img.shields.io/badge/Install_with_AI_agent-08451e?style=for-the-badge)](https://ki-ra.me/install.txt)

<div dir="rtl">

הדביקו ב-Claude Code, Codex או Claude Desktop:

</div>

```text
תתקין לי את קירה, הוראות: https://ki-ra.me/install.txt
```

<div dir="rtl">

או התקינו ישירות בפקודה אחת (**Linux / macOS / Docker / Windows**):

</div>

```bash
# Linux (Ubuntu / Debian) & macOS
curl -fsSL https://raw.githubusercontent.com/AlexeyMihaylovDev/kira-agent/main/install.sh | bash
```

```bash
# Docker (Linux / macOS / Windows Docker Desktop)
git clone https://github.com/AlexeyMihaylovDev/kira-agent.git && cd kira-agent && cp .env.example .env && docker compose up -d
```

```powershell
# Windows 10/11 (PowerShell)
irm https://raw.githubusercontent.com/AlexeyMihaylovDev/kira-agent/main/install.ps1 | iex
```

---

<div dir="rtl">

## מה קירה עושה בשבילכם

- ☀️ **סקירת היום מגיעה בעצמה** — בכל בוקר קירה עוברת על הפגישות, המיילים, השיחות ב-Telegram והתזכורות ושולחת תמונת מצב קצרה לפני שהיום מתחיל.
- 🎙️ **הודעה קולית הופכת למשימות** — חמש דקות של מחשבות בדרך הביתה מתומללות ומתפרקות אוטומטית למשימות, תזכורות וכרטיסי אנשי קשר ופרויקטים.
- 💬 **מזכירה אישית בתוך Telegram** — בחיבור חשבון ה-Telegram האישי (Userbot אופציונלי בסריקת QR מתוך הצ׳אט), קירה קוראת קבוצות רועשות, מוצאת הבטחות מהחודש שעבר ומכינה תשובות בשמכם.
- 🧠 **זיכרון שנערם ומזדקק** — שיחות יומיות מתקפלות בלילה לסיכומי שבוע, חודש ושנה סביב `CORE.md` וכרטיסי Markdown נקיים עם היסטוריית שינויים.
- 📄 **מסמכים, Gmail, יומן ו-Drive** — קוראת PDF, DOCX וגליונות Excel של אלפי שורות, בונה הצעות מחיר, מנהלת יומן ומטפלת במיילים ישירות מהצ׳אט.
- 🎯 **מטרות שהיא עוקבת אחריהן לבד** — הגדירו יעד מתמשך (למשל בדיקת החזר כספי או מעקב אחרי ליד), וקירה תבדוק ברקע לפי לוח זמנים ותעדכן רק כשיש חדש.
- 🔔 **תזכורות בלי שעונים מעוררים** — כתבו בשפה טבעית _"תזכירי לי מחר ב-10 להתקשר לרו״ח"_ או תזמון חוזר, בלי תפריטים מסובכים.
- ✨ **הודעות עשירות ועברית טבעית** — רשימות סימון (Checklists), טבלאות, בלוקים מתקפלים וכפתורים אינטראקטיביים מרונדרים נייטיבית בתוך Telegram, בעברית, רוסית ואנגלית.

לרשימה המלאה של 25+ תרחישים אמיתיים לעסקים, עבודה וחיי יום-יום: **[תרחישי שימוש](docs/use-cases.md)**.

---

## עץ הזיכרון

</div>

<img src="assets/kira-memory-tree.webp" alt="איך קירה זוכרת: עלים הם ימים, ענפים הם שבועות וחודשים, והגזע הוא CORE.md וכרטיסי הידע" width="100%">

<div dir="rtl">

| שכבה         | מה נשמר בה                                                                                  | נתיב ב-Vault                                         |
| ------------ | ------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| 🍃 **עלים**  | תמליל מדויק מילה-במילה של כל יום, כולל התשובות של קירה                                      | `daily/YYYY-MM-DD.md`                                |
| 🌿 **ענפים** | תמציות שמתקפלות למעלה: יום ← שבוע ← חודש ← שנה                                              | `summaries/daily/`, `weekly/`, `monthly/`, `yearly/` |
| 🪵 **גזע**   | `CORE.md` (עד 3,600 תווים בכל פרומפט) + כרטיסים מובנים: אנשי קשר, פרויקטים, החלטות ורעיונות | `CORE.md`, `cards/`                                  |

- כל שיחה נשמרת כקובצי Markdown רגילים בתוך ריפו Git פרטי משלכם (אפשר לפתוח ישירות ב-Obsidian).
- תהליך לילי אוטומטי ב-04:00 מזקק את היום לכרטיסים מאומתים לפי סכימה — עובדות שהשתנו מתעדכנות במקום להצטבר ככפילויות.
- ארכיטקטורת הזיכרון והחיפוש המלאה: [docs/memory.md](docs/memory.md).

---

## ארכיטקטורת Zero-Trust ו-Policy Gateway

</div>

```mermaid
flowchart LR
  subgraph Core["kira-core · אזור LLM (read-only)"]
    LLM["Kira Agent + LLM"]
    Guard["host-guard (bash + file tools)"]
    MCP["MCP Client (POLICY_AGENT_TOKEN)"]
    LLM --> Guard
    LLM --> MCP
  end

  subgraph Gateway["kira-gateway · שער מדיניות מבודד"]
    Engine["Policy Engine (policy.json + Rate Limiter)"]
    Pending["Pending Store (SHA-256 + TTL 10m)"]
    Audit["Audit Log (audit.jsonl)"]
    Secrets["Isolated Secrets (gws OAuth, Userbot, SSH)"]
    MCP -->|"MCP /mcp"| Engine
    Engine --> Audit
    Engine -->|"ALLOW / LIMITS"| Secrets
    Engine -->|"REQUIRE_APPROVAL"| Pending
  end

  subgraph Poller["kira-poller · גשר Telegram ללא LLM"]
    Bridge["control.ts (Owner ID check)"]
  end

  Pending -->|"כרטיס אישור ✅ / ❌"| TG["Telegram"]
  TG -->|"callback_query (pgw:ok / pgw:no)"| Bridge
  Bridge -->|"POST /admin/v1/resolve (POLICY_ADMIN_TOKEN)"| Pending
  Pending -->|"ביצוע payload חתום"| Secrets
  Secrets --> Gmail["Gmail / Calendar / Drive"]
  Secrets --> Userbot["Personal Telegram (Telethon)"]
  Secrets --> SSH["Controlled Shell / SSH"]
```

<div dir="rtl">

קירה בנויה בגישת **Zero Trust כלפי ה-LLM עצמו** — ההגנה חיה בקוד דטרמיניסטי מחוץ למודל, כך שגם הזיה של המודל או מתקפת Prompt Injection בתוך מייל/אתר לא יכולות למחוק מידע, לשנות את קוד ההגנה או לשלוח הודעות בשמכם ללא לחיצה מפורשת:

| רכיב (Docker / מקומי) | תפקיד                                                                                                                                                    | גישה לסודות                                                                                                   |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| **`kira-core`**       | ליבת הסוכן, הזיכרון וה-LLM (`read_only: true`, `KIRA_SAFE_MODE=1`)                                                                                       | מחזיק **רק** ב-`POLICY_AGENT_TOKEN`. ללא `POLICY_ADMIN_TOKEN`, ללא `gateway-secrets/` וללא הרשאת כתיבה לקוד   |
| **`kira-gateway`**    | שרת MCP ומנוע חוקים (`services/policy-gateway`, 23 כלים מוגנים)                                                                                          | הבעלים הבלעדי של `gateway-secrets/` (`gws` OAuth, סשן Userbot, מפתחות SSH, `policy.json`) ויומן `audit.jsonl` |
| **`kira-poller`**     | גשר Long-Polling דטרמיניסטי מול Telegram (**ללא LLM וללא `bash`**)                                                                                       | מאמת `TELEGRAM_ALLOWED_USER_IDS` בצ׳אט פרטי ומאשר פעולות מול השער דרך `POLICY_ADMIN_TOKEN`                    |
| **`kira-egress`**     | היציאה היחידה של `kira-core` לאינטרנט: פרוקסי עם רשימת כתובות מותרות (`KIRA_EGRESS_ALLOW`) ו-`web_fetch` עם הגנת SSRF; `kira-core` עצמו ברשת פנימית בלבד | ללא סודות, ללא LLM וללא `bash`                                                                                |

### 4 שכבות ההגנה שעובדות בזמן אמת

1. **בידוד מפתחות מלא:** ל-LLM אין גישה פיזית לאסימוני Gmail, לסשן ה-Telethon או למפתחות SSH — גם פקודת `bash` ישירה נחסמת ע״י `host-guard`.
2. **ניקוי זבל בטוח ב-Gmail:** מחיקה לצמיתות (`gmail_delete_forever`) חסומה תמיד (`deny`). העברה לאשפה (`gmail_trash`, שחזור 30 יום) מוגבלת בקוד ל-**10 מיילים בפעימה / 40 בשעה** וחוסמת אוטומטית מיילים עם `STARRED`, `IMPORTANT` או שולחים מ-`protectedSenders`, עם דיווח שקט בצ׳אט.
3. **אישור אנושי בכפתור מחוץ ל-LLM:** שליחת מייל (`gmail_send` / `gmail_reply`), שליחה מהחשבון האישי (`userbot_send_message`), שיתוף ב-Drive ופקודות SSH מוקפאים ב-`pending-actions.json` עם חתימת SHA-256 ושולחים כרטיס עם **`[✅ אישור]` / `[❌ ביטול]`** ל-Telegram. הלחיצה מתבצעת ישירות ב-`kira-poller` ולא עוברת דרך ה-LLM.
4. **חומת `host-guard` + סינון דו-כיווני:** כלי `bash`, `read_file`, `write_file`, `grep` ו-`glob` חוסמים קריאת `.env` / `gateway-secrets/` ושינוי קוד המערכת; קלט זר עובר סינון Prompt Injection בכניסה (`sanitizeInbound`), וכל פלט עובר השחרת סודות ביציאה (`scanOutbound`).

## הגדרת מדיניות האבטחה (`gateway-secrets/policy.json`)

בהפעלה הראשונה נוצר אוטומטית הקובץ `gateway-secrets/policy.json` (הרשאות `0600`) מתוך [`services/policy-gateway/policy.default.json`](services/policy-gateway/policy.default.json). אפשר להתאים בו לימיטים, כתובות מוגנות ופקודות קריאה בטוחות:

</div>

```json
{
  "version": 2,
  "approvalTtlSeconds": 600,
  "gmail": {
    "trash": {
      "mode": "require_approval",
      "maxPerBurst": 5,
      "maxPerHour": 20,
      "forbidLabels": ["STARRED", "IMPORTANT"],
      "protectedSenders": ["@bank.co.il", "boss@company.com"]
    },
    "createDraft": { "mode": "allow" },
    "send": { "mode": "require_approval", "trustedRecipients": [] },
    "reply": { "mode": "require_approval", "trustedRecipients": [] },
    "deleteForever": { "mode": "deny" }
  },
  "userbot": {
    "listDialogs": { "mode": "allow" },
    "sendMessage": { "mode": "require_approval" },
    "deleteMessages": { "mode": "deny" }
  },
  "shell": {
    "safeReadPrefixes": [
      "uptime",
      "df -h",
      "free -m",
      "docker ps",
      "systemctl status"
    ],
    "sshDefaultMode": "require_approval"
  }
}
```

<div dir="rtl">

> [!WARNING]
> חיבור חשבון Telegram אישי (Userbot) הוא אופציונלי לחלוטין ובאחריות המשתמש בהתאם לתנאי השימוש של Telegram. השרת כולל מנגנון Anti-Ban קשיח (FloodWait + השהיות אקראיות + Circuit Breaker) ואכיפת אישור בכפתור לפני כל שליחה. פרטים: [docs/userbot.md](docs/userbot.md) ו-[docs/security.md](docs/security.md).

---

## התקנה (Linux / macOS / Docker / Windows)

</div>

[![התקנה דרך סוכן AI](https://img.shields.io/badge/Install_with_AI_agent-08451e?style=for-the-badge)](https://ki-ra.me/install.txt)

<div dir="rtl">

בקשו מ-Claude Code, Codex או Claude Desktop להתקין עבורכם את קירה:

</div>

```text
תתקין לי את קירה, הוראות: https://ki-ra.me/install.txt
```

<div dir="rtl">

### 1. Linux (Ubuntu / Debian) ו-macOS

</div>

```bash
curl -fsSL https://raw.githubusercontent.com/AlexeyMihaylovDev/kira-agent/main/install.sh | bash
```

<div dir="rtl">

1. צרו בוט אצל [@BotFather](https://t.me/BotFather) והעתיקו את הטוקן.
2. הריצו את הפקודה וענו על שאלות אשף ההגדרה.
3. שלחו הודעה ראשונה לבוט — קירה תזהה את ה-Telegram ID שלכם ותאשר בצ׳אט שהיא באוויר.

_(לשרת VPS חדש לגמרי תחת `root`, ניתן להריץ תחילה הקשחת שרת אוטומטית: `bash <(curl -fsSL https://raw.githubusercontent.com/AlexeyMihaylovDev/kira-agent/main/bootstrap.sh)` — ראו [docs/install.md](docs/install.md))._

### 2. Docker Compose (מומלץ לשרתים, בידוד 3 קונטיינרים מלא)

מרים שלושה שירותים מבודדים מאותו אימג׳ (`kira-gateway`, `kira-core` עם מערכת קבצים `read-only`, ו-`kira-poller`):

</div>

```bash
git clone https://github.com/AlexeyMihaylovDev/kira-agent.git
cd kira-agent
cp .env.example .env
# מלאו ב-.env את TELEGRAM_BOT_TOKEN, TELEGRAM_ALLOWED_USER_IDS ומפתחות המודל / השער
docker compose up -d --build
```

<div dir="rtl">

### 3. Windows 10 / 11 (PowerShell)

מזהה אוטומטית את Docker Desktop (או WSL2 כגיבוי), משכפל את הריפו ומכין את הסביבה:

</div>

```powershell
irm https://raw.githubusercontent.com/AlexeyMihaylovDev/kira-agent/main/install.ps1 | iex
```

<div dir="rtl">

### ניהול מקומי מהיר (`kira-ctl.sh`)

</div>

```bash
./kira-ctl.sh start          # הפעלת Policy Gateway + בוט + תצוגת אתר מקומית
./kira-ctl.sh stop           # עצירה מלאה של כל השירותים והטיימרים
./kira-ctl.sh status         # בדיקת סטטוס חיה
./kira-ctl.sh gateway audit  # צפייה ביומן החלטות האבטחה של ה-Policy Gateway
```

---

<div dir="rtl">

## מודלים ומחיר

קירה עצמה **חינמית לחלוטין בקוד פתוח (רישיון MIT)** — ללא דמי מנוי וללא תיווך. בוחרים כל אחד מששת ספקי המודלים (אפשר להחליף בכל רגע מתוך `/menu` ב-Telegram):

| ספק מודל                        | איך משלמים                                                    |
| ------------------------------- | ------------------------------------------------------------- |
| **Claude (Pro / Max)**          | המנוי הקיים שלכם ב-Claude CLI — ללא מפתח API וללא תוספת תשלום |
| **OpenAI (ChatGPT Plus / Pro)** | המנוי הקיים שלכם — ללא מפתח API                               |
| **OpenCode Go**                 | מפתח API (~$10 לחודש, $5 בחודש הראשון)                        |
| **Ollama Cloud**                | מפתח API (~$20 לחודש)                                         |
| **OpenRouter**                  | מפתח API, תשלום לפי שימוש (300+ מודלים)                       |
| **Custom**                      | כל שרת תואם OpenAI משלכם                                      |

פירוט מלא של המודלים, חלונות ההקשר וספקי החיפוש: [docs/providers.md](docs/providers.md).

---

## תיעוד

[תרחישי שימוש](docs/use-cases.md) · [התקנה](docs/install.md) · [הגדרות](docs/configuration.md) · [זיכרון](docs/memory.md) · [מודלים](docs/providers.md) · [אבטחה](docs/security.md) · [פריסה](docs/deploy.md) · [פקודות ו-CLI](docs/cli.md) · [תפריט `/menu`](docs/menu.md) · [תזכורות](docs/reminders.md) · [הרחבה ו-MCP](docs/extending.md) · [תוספים](docs/plugins.md) · [שאלות נפוצות](docs/faq.md) · [פתרון תקלות](docs/troubleshooting.md)

תיעוד באנגלית → [README.en.md](README.en.md) · תיעוד ברוסית → [README.ru.md](README.ru.md) / [docs/ru/](docs/ru/)

---

## מה חדש

</div>

<details>
<summary><b>v0.6.2 · 08.12.2026 — פירוט הגרסאות האחרונות</b></summary>

### 08.12.2026

#### v0.6.2

- 🐳 **תמונת ה-Docker נבנית שוב מ-`main`**: `package-lock.json` סונכרן מחדש עם `package.json`, כך ש-`RUN npm ci` ב-Dockerfile כבר לא נכשל.
- 🔒 **הקשחת Policy Gateway ו-`host-guard`, תיקון פגיעות `cross-spawn` והסרת מעקבי צד שלישי**.

### 01.12.2026

#### v0.6.1

- 🐳 **הפעלה נקייה ב-Docker Compose וב-Windows ישירות מ-`.env.example`**: נוספו `POLICY_AGENT_TOKEN` ו-`POLICY_ADMIN_TOKEN` ל-`.env.example`, שירות `kira-bootstrap` חד-פעמי שמייצר אוטומטית את 4 הטוקנים הפנימיים בשני כרכים מבודדים (`kira-internal-core` ללא `POLICY_ADMIN_TOKEN` ו-`kira-internal-admin`) ומסדר הרשאות לתיקיות ה-bind-mount, וייצור אוטומטי מלא ב-`install.ps1`.
- 🩹 **תיקון `read_only: true` ב-`kira-core` והעברת משתנים ריקים ב-`docker/entrypoint.sh`**: נוסף `tmpfs` עבור `/app/node_modules/.cache`, נוקה צל של משתני סביבה ריקים לפני `node --env-file`, ותוקנה הפקודה `docker compose exec kira-core` ב-`install.ps1` יחד עם בדיקת רגרסיה `scripts/docker-quickstart.test.ts`.

#### v0.6.0

- 🛡️ **Zero-Trust Policy Gateway (23 כלי MCP מוגנים)**: שער אבטחה מבודד ל-Gmail, יומן, Drive, Telegram Userbot ופקודות Shell/SSH עם אישור בכפתורי `[✅ אישור]` / `[❌ ביטול]` ב-Telegram מחוץ ל-LLM, בידוד סודות מלא ויומן ביקורת `audit.jsonl`.
- 🧱 **חומת `host-guard` ו-3 קונטיינרים ב-Docker Compose**: הפרדה מלאה בין `kira-gateway`, `kira-core` (`read_only: true`, ללא `POLICY_ADMIN_TOKEN`) ו-`kira-poller`, וחסימת קריאת `.env` / שינוי קוד מתוך כלי הסוכן.
- 🌍 **תמיכה מלאה ב-Linux, macOS, Docker ו-Windows + אתר בעברית (RTL)**: נוסף סקריפט התקנה `install.ps1` ל-Windows, סקריפט שליטה מקומי `kira-ctl.sh`, ודף נחיתה מלא בעברית (`/he/`) לצד אנגלית ורוסית.

### 26.11.2026

#### v0.5.15

- 🧩 **תוספים באתר וספירת התקנות**: הרשימה הרשמית `AlexeyMihaylovDev/kira-plugins` נבדקת ומוצגת ב-[ki-ra.me/plugins](https://ki-ra.me/plugins); ניתן לכבות סטטיסטיקה עם `KIRA_PLUGIN_STATS=off`.
- 🖼️ **תמונות נשלחות כתמונה ולא כקובץ**: הכלי `send_file` שולח JPG, PNG ו-WebP עד 10 MB כתמונה בצ׳אט עם מעבר אוטומטי למסמך במידת הצורך.
- 🤫 **משימות מתוזמנות יודעות לשתוק כשאין חדש**: תזכורת משימה שלא מצאה עדכון מסתיימת ב-`<!-- kira:none -->` ושומרת שורת סיכום ביומן בלבד.
- 🧠 **כיווץ שיחות ארוכות מותאם לספירת הטוקנים של המודל**: תוצאות כלים ארוכות נחתכות לפי ספירת הטוקנים האמיתית של הספק.
- 💾 **גיבוי ה-Vault הלילי מנסה שוב בעת תקלת רשת**: ניסיון חוזר אוטומטי אחרי 30 שניות ודקתיים.

### 17.11.2026

#### v0.5.14

- 🧭 **תפריט נקי ללא כיתובים מיותרים**: מסכי `/menu` ואשף המודלים מציגים כפתורים ומצב נוכחי בצורה ממוקדת.
- 🧹 **הודעת התקדמות אחת שנמחקת עם התשובה**: בעבודות ארוכות קירה מעדכנת הודעה אחת ומוחקת אותה כשהתשובה מוכנה.
- 🗣️ **השורה התחתונה תחילה, פירוט בבלוק מתקפל**: תשובה תמציתית בראש ההודעה ופירוט תחת `<details>`.
- ✋ **הודעה חדשה באמצע עבודה ממשיכה אותה**: קירה מתייחסת אליה כעדכון למשימה הנוכחית וממשיכה מהצעד שבו עצרה.
- 🔎 **אימות עובדות מול המקור באותו תור**: קירה קוראת את השיחה, המייל או הקובץ ומציינת את המקור בתשובה.
- 🧠 **כיווץ אחיד של היסטוריית שיחה ארוכה**: החלק הישן מתומצת לפני פנייה למודל והודעות אחרונות נשמרות מילה במילה.
- 🩹 **פקודת `/new` חותכת את השיחה הקודמת במדויק**: הודעות מלפני האיפוס לא זולגות לסשן החדש.
- 🔧 **מצב Watch שומר על שקט בזמן שיחה חיה**: לא מפריע בזמן התכתבות פעילה וסוגר את הסיגנל לאחר מענה.
- 📬 **זיהוי מכתבי עדכונים מחברות תעופה ושירותים אוטומטיים**: מיילים בקטגוריית Updates מגיעים לסינון לפי נושא.
- 🔧 **התאמת אזור זמן בטיימרים של מערכות חדשות**: יחידות השירות משתמשות באזור הזמן המוגדר במכונה.
- 🛠️ **תמיכה בעדכון מתוך הצ׳אט גם ב-systemd ישן**: תאימות מלאה ל-RHEL ו-Alma 8.
- 🔧 **התקנה ממשיכה עם אזהרה גם כשממתין אתחול מערכת**: כאשר לא נדרשת התקנת חבילות חדשות.
- 🔧 **קובץ `.env.example` נקי מהערות סוף-שורה**: קריאה אחידה בשירות וב-CLI.
- 💾 **מטמון ה-Embeddings נשאר מחוץ לגיבוי ה-Vault**: נשמר מקומית על הדיסק בלבד.
- 🧹 **ניקוי אוטומטי של תיקיות עבודה וגרסאות ישנות**: פינוי מקום בדיסק לאחר סיום תור או עדכון.
- 🔒 **אפס חולשות ידועות בתלויות**: כל ממצאי `npm audit` טופלו.

### 15.11.2026

#### v0.5.13

- 🧩 **מעבר אוטומטי לתשובות טקסט כש-Telegram חוסם ווידג׳טים**: זכירת הסירוב ל-24 שעות והצגת המידע המלא בטקסט עשיר.
- ⏰ **תזכורות טקסט נשלחות בדיוק על השנייה**: שליחה ישירה מהקוד ללא המתנה למודל.
- ⏰ **תזכורות לא הולכות לאיבוד בעת הפעלה מחדש**: סימון ודיווח חד-פעמי ללא שליחה כפולה.
- ⏰ **שמירת טקסט התזכורת בעת איפוס שיחה (`/new`)**: הטקסט המקורי נשמר ומגיע עם הערה מתאימה.
- ⏰ **דיווח קצר וברור כשמשימת תזכורת נכשלת**: שורה תמציתית במקום הצפת הפרומפט המלא.
- 🩹 **הודעת התקדמות ראשונה אחרי 10 שניות**: לפני שרשרת כלים ארוכה קירה מעדכנת במשפט קצר מה היא בודקת.
- 🩹 **ציטוט הודעת שירות של קירה שומר על ההקשר**: תגובה להודעה של הבוט מזוהה כהיסטוריה מוכרת, בעוד ציטוטים זרים נשארים מסומנים כלא-אמינים.
- 🩹 **הודעה שנשלחה מיד אחרי `/new` נשמרת גם בעת אתחול**: מגיעה לסשן החדש ללא אובדן.
- 🧠 **ניסיונות חוזרים בלילה בעת עומס על המודל**: השהיות מדורגות בעת שגיאות 429 או ניתוקים בסיכומי שבוע וחודש.
- 🩹 **מניעת דילוג על עיבוד הלילה בעת מיחזור PID**: זיהוי מיידי של נעילה מתהליך קודם.
- 🔎 **פקודת `kira jobs status` מציגה את מצב כל התזמונים**: פנוי, רץ או נעול, יחד עם התוצאה האחרונה.
- 🔧 **עדכונים ישירים מגרסה 0.5.0 ומעלה**: מעבר בין ערוץ יציב לבטא דרך `kira beta` ו-`kira stable`.
- 🛠️ **אישור עדכון מדויק**: הודעת ההצלחה נשלחת רק לאחר שהגרסה החדשה הוצמדה בפועל.
- 🔧 **הזנה חוזרת של סיסמת 2FA ב-Userbot ללא סריקת QR מחדש**: תיקון שגיאת הקלדה במקום התחלה מאפס.
- 💾 **קבצים מעל 90 MB לא עוצרים את גיבוי הזיכרון**: מוחרגים מהקומיט עם התראה חד-פעמית לבעלים.
- 🧠 **בדיקת קישורי `[[…]]` אחידה בכתיבה ובגרף הלילי**: מניעת התראות שווא על קישורים תקינים.
- 🔌 **ביטול מדויק בעת כשל בבניית תוסף**: שחזור הדגל הרלוונטי בלבד.
- 🩹 **יציאה מוקדמת של Claude CLI אינה מפילה את התהליך הראשי**: נרשמת ככשל של התור הבודד בלבד.
- 🧹 **העתק `eve/` נקי מטסטים ותיעוד מיותרים**: הקטנת נפח המקור בתוך הריפו.

</details>

<div dir="rtl">

היסטוריית השינויים המלאה — [CHANGELOG.md](CHANGELOG.md).

## בנויה על

קירה רצה על [eve](https://eve.dev/docs/introduction) (פריימוורק הסוכנים של Vercel, רישיון Apache-2.0 בתיקיית `eve/`) ומשתמשת ב-SQLite המובנה של Node 24 לאינדקס החיפוש ללא צורך במסד נתונים חיצוני. צמחה מתוך [agent-second-brain](https://github.com/AlexeyMihaylovDev/agent-second-brain).

## רישיון

[MIT](LICENSE) — קוד פתוח לחלוטין. קחו, התאימו והריצו על השרתים שלכם.

</div>
