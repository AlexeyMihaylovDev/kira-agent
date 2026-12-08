// kira-egress: единственный выход kira-core в интернет (ADR-0005).
// - :3128 — HTTP/CONNECT-прокси со списком разрешённых адресов;
// - :8726 — web_fetch на коде eve (SSRF-защита фреймворка).
// Ни ключей, ни LLM, ни bash здесь нет.
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { webFetch } from "eve/tools/web_fetch";
import { buildAllowlist } from "./allowlist.ts";
import { createWebFetchService } from "./fetch-service.ts";
import { createEgressProxy } from "./proxy.ts";

type WebFetchCtx = Parameters<typeof webFetch.execute>[1];

export function startEgress(env: NodeJS.ProcessEnv = process.env): void {
  const host = env.KIRA_EGRESS_HOST ?? "0.0.0.0";
  const proxyPort = Number(env.KIRA_EGRESS_PROXY_PORT ?? "3128");
  const fetchPort = Number(env.KIRA_WEB_FETCH_PORT ?? "8726");
  const allowlist = buildAllowlist(env);

  createEgressProxy({ allowlist }).listen(proxyPort, host, () => {
    process.stdout.write(
      `[kira-egress] proxy on ${host}:${proxyPort}; allowed: ${allowlist.list().join(", ")}\n`,
    );
  });
  createWebFetchService({
    // Тул eve берёт из контекста только abortSignal.
    execute: async (input, signal) =>
      // eve возвращает Promise для этого тула; await снимает объединённый тип.
      await (webFetch.execute(input, {
        abortSignal: signal,
      } as WebFetchCtx) as Promise<unknown>),
  }).listen(fetchPort, host, () => {
    process.stdout.write(`[kira-egress] web_fetch on ${host}:${fetchPort}\n`);
  });
}

const isMain =
  process.argv[1] !== undefined &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) startEgress();
