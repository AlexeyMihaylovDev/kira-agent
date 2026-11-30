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

export async function sendApprovalCardToOwner(params: {
  readonly botToken: string;
  readonly chatId: string;
  readonly actionId: string;
  readonly toolName: string;
  readonly title: string;
  readonly fields: ReadonlyArray<readonly [string, string]>;
  readonly ttlSeconds: number;
  readonly fetchImpl?: typeof fetch;
}): Promise<{
  readonly ok: boolean;
  readonly messageId?: number;
  readonly error?: string;
}> {
  const fetchFn = params.fetchImpl ?? fetch;
  const fieldLines = params.fields
    .map(([k, v]) => `<b>${escapeHtml(k)}:</b> ${escapeHtml(v)}`)
    .join("\n");
  const ttlMin = Math.round(params.ttlSeconds / 60);
  const html = [
    `🛡 <b>Запрос подтверждения (Policy Gateway)</b>`,
    `<b>Действие:</b> ${escapeHtml(params.title)}`,
    `<b>Инструмент:</b> <code>${escapeHtml(params.toolName)}</code>`,
    fieldLines,
    `<i>ID: <code>${escapeHtml(params.actionId)}</code> · истекает через ${ttlMin} мин.</i>`,
  ]
    .filter(Boolean)
    .join("\n\n");

  try {
    const res = await fetchFn(
      `https://api.telegram.org/bot${params.botToken}/sendMessage`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          chat_id: params.chatId,
          text: html,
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
        }),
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
