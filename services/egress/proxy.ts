// Egress-прокси для kira-core (ADR-0005, ступень 3). Ядро стоит во внутренней сети
// Docker без выхода наружу, и единственная дорога в интернет — этот прокси:
// CONNECT (https) и обычные http-запросы, только к адресам из списка.
// Без LLM, без секретов: в контейнер kira-egress не передаются ключи.
import {
  createServer,
  request as httpRequest,
  type IncomingMessage,
  type Server,
} from "node:http";
import { connect, type Socket } from "node:net";
import type { Duplex } from "node:stream";
import type { EgressAllowlist } from "./allowlist.ts";

export interface EgressLogEntry {
  readonly kind: "connect" | "http";
  readonly host: string;
  readonly port: number;
  readonly verdict: "allowed" | "denied" | "error";
  readonly detail?: string;
}

export interface EgressProxyOptions {
  readonly allowlist: EgressAllowlist;
  readonly log?: (entry: EgressLogEntry) => void;
  /** Простой туннеля без трафика, после которого он закрывается. */
  readonly idleTimeoutMs?: number;
  /** Подмена соединения наружу (для тестов). */
  readonly connectImpl?: (port: number, host: string) => Socket;
}

const DEFAULT_IDLE_MS = 10 * 60 * 1000;

function defaultLog(entry: EgressLogEntry): void {
  process.stdout.write(`${JSON.stringify({ egress: entry })}\n`);
}

/** `host:port` из строки CONNECT; IPv6 — в квадратных скобках. */
export function parseConnectAuthority(
  authority: string,
): { host: string; port: number } | null {
  const m = /^(?:\[([^\]]+)\]|([^:[\]]+)):(\d{1,5})$/u.exec(authority.trim());
  if (!m) return null;
  const port = Number(m[3]);
  if (port < 1 || port > 65535) return null;
  return { host: (m[1] ?? m[2]).toLowerCase(), port };
}

function refuse(socket: Duplex, status: string, reason: string): void {
  const body = `${reason}\n`;
  socket.end(
    `HTTP/1.1 ${status}\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Length: ${Buffer.byteLength(body)}\r\nConnection: close\r\n\r\n${body}`,
  );
}

const HOP_BY_HOP = new Set([
  "proxy-authorization",
  "proxy-connection",
  "connection",
  "keep-alive",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
]);

export function createEgressProxy(options: EgressProxyOptions): Server {
  const log = options.log ?? defaultLog;
  const idleMs = options.idleTimeoutMs ?? DEFAULT_IDLE_MS;
  const dial = options.connectImpl ?? ((port, host) => connect(port, host));
  const denyReason =
    "kira-egress: адрес не в списке разрешённых (KIRA_EGRESS_ALLOW, ADR-0005)";

  const server = createServer((req: IncomingMessage, res) => {
    // Обрыв со стороны клиента (ECONNRESET и т. п.) не должен ронять прокси:
    // без обработчика 'error' Node завершает весь процесс, а с ним — выход ядра.
    req.on("error", () => req.destroy());
    res.on("error", () => res.destroy());
    // Обычный HTTP-прокси: абсолютный URL в строке запроса.
    let target: URL;
    try {
      target = new URL(req.url ?? "");
    } catch {
      res.writeHead(400).end("kira-egress: ожидается абсолютный http:// URL\n");
      return;
    }
    if (target.protocol !== "http:") {
      res.writeHead(400).end("kira-egress: https — только через CONNECT\n");
      return;
    }
    const host = target.hostname.replace(/^\[|\]$/gu, "").toLowerCase();
    const port = target.port ? Number(target.port) : 80;
    if (!options.allowlist.allows(host, port)) {
      log({ kind: "http", host, port, verdict: "denied" });
      res.writeHead(403, { "content-type": "text/plain; charset=utf-8" });
      res.end(`${denyReason}\n`);
      return;
    }
    log({ kind: "http", host, port, verdict: "allowed" });
    const headers: Record<string, string | string[]> = {};
    for (const [k, v] of Object.entries(req.headers)) {
      if (v !== undefined && !HOP_BY_HOP.has(k.toLowerCase())) headers[k] = v;
    }
    const upstream = httpRequest(
      {
        host,
        port,
        method: req.method,
        path: `${target.pathname}${target.search}`,
        headers,
      },
      (up) => {
        up.on("error", () => res.destroy());
        res.writeHead(up.statusCode ?? 502, up.headers);
        up.pipe(res);
      },
    );
    upstream.setTimeout(idleMs, () => upstream.destroy(new Error("idle")));
    upstream.on("error", (err) => {
      log({ kind: "http", host, port, verdict: "error", detail: err.message });
      if (!res.headersSent) res.writeHead(502);
      res.end();
    });
    res.on("close", () => upstream.destroy());
    req.pipe(upstream);
  });

  server.on("connect", (req: IncomingMessage, client: Duplex, head) => {
    // Клиент может оборвать соединение в любой момент, в том числе сразу после 403.
    client.on("error", () => client.destroy());
    const target = parseConnectAuthority(req.url ?? "");
    if (!target) {
      refuse(client, "400 Bad Request", "kira-egress: ожидается host:port");
      return;
    }
    const { host, port } = target;
    if (!options.allowlist.allows(host, port)) {
      log({ kind: "connect", host, port, verdict: "denied" });
      refuse(client, "403 Forbidden", denyReason);
      return;
    }
    const upstream = dial(port, host);
    // Клиент ушёл, пока соединялись наружу, — не держим соединение.
    client.once("close", () => upstream.destroy());
    const fail = (err: Error): void => {
      log({
        kind: "connect",
        host,
        port,
        verdict: "error",
        detail: err.message,
      });
      if (client.writable)
        refuse(client, "502 Bad Gateway", "kira-egress: upstream");
      upstream.destroy();
    };
    upstream.once("error", fail);
    upstream.once("connect", () => {
      upstream.off("error", fail);
      log({ kind: "connect", host, port, verdict: "allowed" });
      client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
      if (head.length > 0) upstream.write(head);
      upstream.pipe(client);
      client.pipe(upstream);
      upstream.setTimeout(idleMs, () => upstream.destroy());
      const close = (): void => {
        upstream.destroy();
        client.destroy();
      };
      upstream.on("error", close);
      client.on("error", close);
      upstream.on("close", close);
      client.on("close", close);
    });
  });

  server.on("clientError", (_err, socket) => {
    if (socket.writable) {
      refuse(socket, "400 Bad Request", "kira-egress: bad request");
    } else {
      socket.destroy();
    }
  });

  return server;
}
