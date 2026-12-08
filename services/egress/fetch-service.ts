// Сервис web_fetch для kira-core. Штатный web_fetch eve ходит в сеть сам (свой
// undici-агент с DNS-проверкой на приватные адреса) и мимо HTTP-прокси, поэтому в
// изолированном ядре он выполняется здесь, в kira-egress: тот же код eve, та же
// SSRF-защита (https-only, отсев приватных адресов, 5 МБ, таймаут), но снаружи ядра.
// Доступно только то, что умеет сам тул: GET страницы по https. Тела запроса,
// методов, заголовков и произвольных портов нет — это не туннель для bash.
import { createServer, type Server } from "node:http";

export interface WebFetchRequest {
  readonly url: string;
  readonly format?: "markdown" | "text" | "html";
  readonly timeout?: number;
}

export type WebFetchExecutor = (
  input: WebFetchRequest,
  signal: AbortSignal,
) => Promise<unknown>;

export interface WebFetchServiceOptions {
  readonly execute: WebFetchExecutor;
  readonly maxInFlight?: number;
  readonly log?: (line: Record<string, unknown>) => void;
}

const MAX_BODY_BYTES = 16 * 1024;
const MAX_URL_LENGTH = 4096;
const FORMATS = new Set(["markdown", "text", "html"]);

export function parseWebFetchRequest(
  raw: unknown,
): WebFetchRequest | { error: string } {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return { error: "ожидается JSON-объект" };
  }
  const obj = raw as Record<string, unknown>;
  const extra = Object.keys(obj).filter(
    (k) => k !== "url" && k !== "format" && k !== "timeout",
  );
  if (extra.length > 0) return { error: `лишние поля: ${extra.join(", ")}` };
  if (typeof obj.url !== "string" || !obj.url) {
    return { error: "url обязателен" };
  }
  if (obj.url.length > MAX_URL_LENGTH) {
    return { error: `url длиннее ${MAX_URL_LENGTH} символов` };
  }
  if (
    obj.format !== undefined &&
    (typeof obj.format !== "string" || !FORMATS.has(obj.format))
  ) {
    return { error: "format: markdown | text | html" };
  }
  if (
    obj.timeout !== undefined &&
    (typeof obj.timeout !== "number" || !Number.isFinite(obj.timeout))
  ) {
    return { error: "timeout — число секунд" };
  }
  return {
    url: obj.url,
    ...(obj.format !== undefined
      ? { format: obj.format as WebFetchRequest["format"] }
      : {}),
    ...(obj.timeout !== undefined ? { timeout: obj.timeout } : {}),
  };
}

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return "(invalid)";
  }
}

export function createWebFetchService(options: WebFetchServiceOptions): Server {
  const maxInFlight = options.maxInFlight ?? 8;
  const log =
    options.log ??
    ((line) => process.stdout.write(`${JSON.stringify({ webFetch: line })}\n`));
  let inFlight = 0;

  return createServer((req, res) => {
    const send = (status: number, body: unknown): void => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    if (req.method === "GET" && req.url === "/healthz") {
      send(200, { ok: true });
      return;
    }
    if (req.method !== "POST" || req.url !== "/fetch") {
      send(404, { ok: false, error: "POST /fetch" });
      return;
    }
    if (inFlight >= maxInFlight) {
      send(503, { ok: false, error: "kira-egress: слишком много запросов" });
      return;
    }

    const chunks: Buffer[] = [];
    let size = 0;
    let aborted = false;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        aborted = true;
        send(413, { ok: false, error: "тело запроса слишком большое" });
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (aborted) return;
      let parsed: WebFetchRequest | { error: string };
      try {
        parsed = parseWebFetchRequest(
          JSON.parse(Buffer.concat(chunks).toString("utf8")),
        );
      } catch {
        parsed = { error: "тело — не JSON" };
      }
      if ("error" in parsed) {
        send(400, { ok: false, error: parsed.error });
        return;
      }
      const input = parsed;
      const controller = new AbortController();
      res.on("close", () => {
        if (!res.writableFinished) controller.abort();
      });
      inFlight += 1;
      options
        .execute(input, controller.signal)
        .then((result) => {
          log({ host: hostOf(input.url), verdict: "ok" });
          send(200, { ok: true, result });
        })
        .catch((err: unknown) => {
          const message = err instanceof Error ? err.message : String(err);
          log({ host: hostOf(input.url), verdict: "error" });
          send(200, { ok: false, error: message });
        })
        .finally(() => {
          inFlight -= 1;
        });
    });
  });
}
