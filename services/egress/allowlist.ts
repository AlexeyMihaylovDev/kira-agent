// Список адресов, куда kira-core может выходить через egress-прокси (ADR-0005).
// Строится ТОЛЬКО из несекретных переменных окружения контейнера kira-egress;
// kira-core на него не влияет: ядро — сторона, которую ограничивают.

export interface EgressTarget {
  readonly host: string;
  readonly port: number;
}

// API, которыми Кира пользуется штатно. Каждый требует ключа, и данные уходят
// только в аккаунт владельца ключа: это не «свободный интернет». Остаточный риск
// (загрузка в аккаунт атакующего с его ключом) записан в ADR-0005.
export const DEFAULT_EGRESS_HOSTS: readonly string[] = [
  // Telegram Bot API (ответы, файлы, кнопки).
  "api.telegram.org",
  // Провайдеры моделей.
  "api.anthropic.com",
  "api.openai.com",
  "auth.openai.com",
  "chatgpt.com",
  "openrouter.ai",
  "opencode.ai",
  "ollama.com",
  // Подписка Claude через CLI (MODEL_PROVIDER=claude): вход и обновление токена.
  "claude.ai",
  "platform.claude.com",
  "console.anthropic.com",
  // Поиск (web_search), голос, эмбеддинги памяти.
  "api.tavily.com",
  "api.search.brave.com",
  "api.exa.ai",
  "api.parallel.ai",
  "api.deepgram.com",
  "api.jina.ai",
  "api.deepinfra.com",
];

// Переменные, чьи адреса владелец задал сам (свой эндпоинт модели, локальная
// Ollama, свой эмбеддер, прокси присмотра) — разрешаются автоматически.
export const URL_ENV_KEYS: readonly string[] = [
  "CUSTOM_BASE_URL",
  "OLLAMA_BASE_URL",
  "MEMORY_EMBED_URL",
  "TELEGRAM_WATCH_URL",
];

const HOST_RE = /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)*[a-z0-9-]+$/u;

function defaultPort(protocol: string): number {
  return protocol === "http:" ? 80 : 443;
}

/** `host`, `host:port` или URL → цель; null, если разобрать нельзя. */
export function parseTarget(raw: string): EgressTarget | null {
  const text = raw.trim().toLowerCase();
  if (!text) return null;
  if (text.includes("://")) {
    try {
      const url = new URL(text);
      if (url.protocol !== "http:" && url.protocol !== "https:") return null;
      const host = url.hostname.replace(/^\[|\]$/gu, "");
      if (!host) return null;
      return {
        host,
        port: url.port ? Number(url.port) : defaultPort(url.protocol),
      };
    } catch {
      return null;
    }
  }
  const m = /^([^:]+)(?::(\d{1,5}))?$/u.exec(text);
  if (!m || !HOST_RE.test(m[1])) return null;
  const port = m[2] ? Number(m[2]) : 443;
  if (port < 1 || port > 65535) return null;
  return { host: m[1], port };
}

export class EgressAllowlist {
  private readonly entries: ReadonlySet<string>;

  constructor(targets: readonly EgressTarget[]) {
    this.entries = new Set(targets.map((t) => `${t.host}:${t.port}`));
  }

  /** Точное совпадение имени и порта: без поддоменов и без подстрок. */
  allows(host: string, port: number): boolean {
    const h = host.trim().toLowerCase().replace(/\.$/u, "");
    return this.entries.has(`${h}:${port}`);
  }

  list(): string[] {
    return [...this.entries].sort();
  }
}

/**
 * Собирает список из env контейнера kira-egress:
 * - KIRA_EGRESS_DEFAULTS=off — без встроенного списка (только явно заданное);
 * - адреса из URL_ENV_KEYS;
 * - KIRA_EGRESS_ALLOW — через запятую `host`, `host:port` или URL
 *   (например, `github.com` для ночного git push vault по https).
 */
export function buildAllowlist(
  env: NodeJS.ProcessEnv = process.env,
): EgressAllowlist {
  const targets: EgressTarget[] = [];
  if ((env.KIRA_EGRESS_DEFAULTS ?? "").trim().toLowerCase() !== "off") {
    for (const host of DEFAULT_EGRESS_HOSTS) targets.push({ host, port: 443 });
  }
  for (const key of URL_ENV_KEYS) {
    const value = env[key];
    if (!value) continue;
    const t = parseTarget(value);
    if (t) targets.push(t);
  }
  for (const item of (env.KIRA_EGRESS_ALLOW ?? "").split(",")) {
    const t = parseTarget(item);
    if (t) targets.push(t);
  }
  return new EgressAllowlist(targets);
}
