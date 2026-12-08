function escapeHtml(raw: string): string {
  return raw
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function resolveOwnerChatId(
  env: NodeJS.ProcessEnv = process.env,
): string | null {
  const allowed = (env.TELEGRAM_ALLOWED_USER_IDS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return allowed[0] ?? null;
}

// Предел Bot API на текст одного сообщения — 4096 символов после разбора разметки.
// Считаем по длине HTML (она всегда не меньше видимой) и держим запас.
const CARD_HTML_BUDGET = 3900;
const CHUNK_HTML_BUDGET = 3600;

// Невидимые и меняющие направление символы (zero-width, bidi-override, soft hyphen)
// позволяют спрятать часть текста или переставить его визуально. В карточке
// подтверждения они показываются явно, чтобы владелец видел ровно то, что уйдёт.
const INVISIBLE_RE =
  /[\u00AD\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/gu;

export function revealInvisible(raw: string): string {
  return raw.replace(
    INVISIBLE_RE,
    (ch) =>
      `⟦U+${ch.codePointAt(0)?.toString(16).toUpperCase().padStart(4, "0")}⟧`,
  );
}

/**
 * Режет текст на куски, каждый из которых после HTML-экранирования не длиннее budget.
 * Режем по границам строк, где можно; сущность (&amp; и т. п.) никогда не рвётся.
 */
export function splitEscaped(text: string, budget: number): string[] {
  const chunks: string[] = [];
  let current = "";
  const pushLine = (raw: string): void => {
    const piece = escapeHtml(raw);
    if (current.length + piece.length > budget && current) {
      chunks.push(current);
      current = "";
    }
    if (piece.length <= budget) {
      current += piece;
      return;
    }
    for (const ch of raw) {
      const esc = escapeHtml(ch);
      if (current.length + esc.length > budget) {
        chunks.push(current);
        current = "";
      }
      current += esc;
    }
  };
  for (const line of text.split(/(?<=\n)/u)) pushLine(line);
  if (current || chunks.length === 0) chunks.push(current);
  return chunks;
}

export interface ApprovalCardInput {
  readonly actionId: string;
  readonly toolName: string;
  readonly title: string;
  readonly fields: ReadonlyArray<readonly [string, string]>;
  readonly fullText?: { readonly label: string; readonly text: string };
  readonly ttlSeconds: number;
}

/**
 * Собирает сообщения карточки подтверждения. Последний элемент — сама карточка (к ней
 * крепятся кнопки), предыдущие — полный текст частями, если в одну карточку он не влез.
 * Ничего не обрезается: владелец видит весь текст письма / сообщения / команды.
 */
export function renderApprovalMessages(input: ApprovalCardInput): string[] {
  const ttlMin = Math.round(input.ttlSeconds / 60);
  const head = [
    `🛡 <b>Запрос подтверждения (Policy Gateway)</b>`,
    `<b>Действие:</b> ${escapeHtml(revealInvisible(input.title))}`,
    `<b>Инструмент:</b> <code>${escapeHtml(input.toolName)}</code>`,
  ];
  const footer = `<i>ID: <code>${escapeHtml(input.actionId)}</code> · истекает через ${ttlMin} мин.</i>`;
  const fieldLines = input.fields
    .map(
      ([k, v]) => `<b>${escapeHtml(k)}:</b> ${escapeHtml(revealInvisible(v))}`,
    )
    .join("\n");

  const full = input.fullText;
  const fullBody = full ? revealInvisible(full.text) : "";
  const fullBlock = full
    ? fullBody.length === 0
      ? `<b>${escapeHtml(full.label)}:</b> <i>(пусто)</i>`
      : `<b>${escapeHtml(full.label)}</b> (${fullBody.length} симв., целиком):\n<blockquote expandable>${escapeHtml(fullBody)}</blockquote>`
    : "";

  const single = [...head, fieldLines, fullBlock, footer]
    .filter(Boolean)
    .join("\n\n");
  if (single.length <= CARD_HTML_BUDGET) return [single];

  // Не влезло: детали (поля + полный текст) уходят отдельными сообщениями перед
  // карточкой, каждое — в раскрываемой цитате; в карточке — ссылка на них.
  const detailsPlain = [
    ...input.fields.map(([k, v]) => `${k}: ${revealInvisible(v)}`),
    ...(full
      ? ["", `${full.label} (${fullBody.length} симв.):`, fullBody]
      : []),
  ].join("\n");
  const parts = splitEscaped(detailsPlain, CHUNK_HTML_BUDGET);
  const total = parts.length;
  const pre = parts.map(
    (chunk, i) =>
      `📄 <b>Детали запроса</b> <code>${escapeHtml(input.actionId)}</code> — часть ${i + 1}/${total}\n<blockquote expandable>${chunk}</blockquote>`,
  );
  const card = [
    ...head,
    `<b>Детали целиком</b> — в ${total} сообщ. выше (ID <code>${escapeHtml(input.actionId)}</code>, части 1–${total}). Подтверждайте только после того, как прочитали их.`,
    footer,
  ].join("\n\n");
  return [...pre, card];
}

async function postTelegram(
  fetchFn: typeof fetch,
  botToken: string,
  payload: Record<string, unknown>,
): Promise<{ ok: boolean; messageId?: number; error?: string }> {
  const res = await fetchFn(
    `https://api.telegram.org/bot${botToken}/sendMessage`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    },
  );
  const body = (await res.json()) as {
    ok?: boolean;
    description?: string;
    result?: { message_id?: number };
  };
  if (!res.ok || !body.ok) {
    return {
      ok: false,
      error: body.description ?? `Telegram HTTP ${res.status}`,
    };
  }
  return { ok: true, messageId: body.result?.message_id };
}

export async function sendApprovalCardToOwner(params: {
  readonly botToken: string;
  readonly chatId: string;
  readonly actionId: string;
  readonly toolName: string;
  readonly title: string;
  readonly fields: ReadonlyArray<readonly [string, string]>;
  readonly fullText?: { readonly label: string; readonly text: string };
  readonly ttlSeconds: number;
  readonly fetchImpl?: typeof fetch;
}): Promise<{
  readonly ok: boolean;
  readonly messageId?: number;
  readonly error?: string;
}> {
  const fetchFn = params.fetchImpl ?? fetch;
  const messages = renderApprovalMessages(params);
  const card = messages[messages.length - 1];
  try {
    // Части с полным текстом — до карточки. Если хоть одна не ушла, карточку с
    // кнопками не шлём: подтверждать то, чего владелец не видел, нельзя (fail-closed).
    for (const text of messages.slice(0, -1)) {
      const sent = await postTelegram(fetchFn, params.botToken, {
        chat_id: params.chatId,
        text,
        parse_mode: "HTML",
      });
      if (!sent.ok) {
        return {
          ok: false,
          error: `не удалось отправить полный текст: ${sent.error ?? "?"}`,
        };
      }
    }
    return await postTelegram(fetchFn, params.botToken, {
      chat_id: params.chatId,
      text: card,
      parse_mode: "HTML",
      reply_markup: {
        inline_keyboard: [
          [
            {
              text: "✅ Подтвердить",
              callback_data: `pgw:ok:${params.actionId}`,
            },
            {
              text: "❌ Отмена",
              callback_data: `pgw:no:${params.actionId}`,
            },
          ],
        ],
      },
    });
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function sendPlainNoticeToOwner(params: {
  readonly botToken: string;
  readonly chatId: string;
  readonly text: string;
  readonly fetchImpl?: typeof fetch;
}): Promise<void> {
  const fetchFn = params.fetchImpl ?? fetch;
  try {
    await fetchFn(
      `https://api.telegram.org/bot${params.botToken}/sendMessage`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          chat_id: params.chatId,
          text: params.text,
          disable_notification: true,
        }),
      },
    );
  } catch {
    // Non-fatal audit notification failure.
  }
}
