// Клиент сервиса web_fetch в kira-egress (services/egress/fetch-service.ts).
// В Docker ядро не имеет прямого выхода в интернет (ADR-0005), а штатный web_fetch
// eve ходит в сеть сам, мимо прокси, — поэтому запрос выполняет kira-egress тем же
// кодом eve. Ответ и ошибки возвращаются в форме фреймворка: результат или исключение
// с текстом причины, — обёртка тула и её гейт работают как прежде.

export function remoteWebFetchUrl(
  env: NodeJS.ProcessEnv = process.env,
): string | null {
  const raw = env.KIRA_WEB_FETCH_URL?.trim();
  return raw ? raw.replace(/\/+$/u, "") : null;
}

export async function remoteWebFetch(
  baseUrl: string,
  input: unknown,
  signal?: AbortSignal,
  fetchImpl: typeof fetch = fetch,
): Promise<unknown> {
  let res: Response;
  try {
    res = await fetchImpl(`${baseUrl}/fetch`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
      ...(signal ? { signal } : {}),
    });
  } catch (err) {
    throw new Error(
      `сервис web_fetch (kira-egress) недоступен: ${err instanceof Error ? err.message : String(err)}`,
      { cause: err },
    );
  }
  let body: { ok?: boolean; result?: unknown; error?: string };
  try {
    body = (await res.json()) as typeof body;
  } catch {
    throw new Error(`сервис web_fetch ответил HTTP ${res.status} без JSON`);
  }
  if (body.ok === true) return body.result;
  throw new Error(body.error ?? `сервис web_fetch ответил HTTP ${res.status}`);
}
