// Перехват нажатия кнопок [✅ Подтвердить] / [❌ Отмена] на карточке Policy Gateway.
// Исполняется детерминированно внутри процесса telegram-poll (вне LLM и вне eve):
// 1. Сюда доходит только владелец из TELEGRAM_ALLOWED_USER_IDS в личном чате (проверяет control.ts).
// 2. Вызывает /admin/v1/actions/:id/resolve с POLICY_ADMIN_TOKEN, которого нет у процесса LLM.
// 3. Обновляет сообщение в Telegram, убирая inline-клавиатуру и дописывая итог.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { log, ROOT } from "./config.ts";
import { edit, reply, tg } from "./transport.ts";

export type PolicyDecisionKind = "approve" | "deny";

export interface ParsedPolicyCallback {
  readonly actionId: string;
  readonly decision: PolicyDecisionKind;
}

export interface PolicyTapInput {
  readonly actionId: string;
  readonly decision: PolicyDecisionKind;
  readonly actorId: string;
  readonly chatId: number;
  readonly messageId?: number;
  readonly originalText?: string;
}

export type PolicyTapOutcome = "resolved" | "conflict" | "error";

export interface PolicyTapDeps {
  readonly gatewayUrl?: string;
  readonly adminToken?: string;
  readonly fetchImpl?: typeof fetch;
  readonly editMessageAndClearButtonsImpl?: (
    chatId: number,
    messageId: number,
    text: string,
  ) => Promise<boolean>;
  readonly replyImpl?: (chatId: number, text: string) => Promise<unknown>;
}

const CALLBACK_RE = /^pgw:(ok|no):([a-f0-9]{12})$/u;

export function parsePolicyCallback(data: string): ParsedPolicyCallback | null {
  const match = CALLBACK_RE.exec(data);
  if (!match) return null;
  return {
    decision: match[1] === "ok" ? "approve" : "deny",
    actionId: match[2],
  };
}

async function defaultEditAndClearButtons(
  chatId: number,
  messageId: number,
  text: string,
): Promise<boolean> {
  try {
    const res = (await tg("editMessageText", {
      chat_id: chatId,
      message_id: messageId,
      text,
      reply_markup: { inline_keyboard: [] },
    })) as { ok?: boolean };
    if (res?.ok) return true;
  } catch {
    // Fallback to plain edit helper below.
  }
  try {
    await edit(chatId, messageId, text);
    return true;
  } catch {
    return false;
  }
}

function resolveLocalAdminToken(): string {
  if (process.env.POLICY_ADMIN_TOKEN) {
    return process.env.POLICY_ADMIN_TOKEN.trim();
  }
  const tokenFile = join(ROOT, "gateway-secrets", "policy-admin.token");
  if (existsSync(tokenFile)) {
    try {
      return readFileSync(tokenFile, "utf8").trim();
    } catch {
      return "";
    }
  }
  return "";
}

export async function handlePolicyApprovalTap(
  tap: PolicyTapInput,
  deps: PolicyTapDeps = {},
): Promise<PolicyTapOutcome> {
  const baseUrl = (
    deps.gatewayUrl ??
    process.env.POLICY_GATEWAY_URL ??
    `http://127.0.0.1:${process.env.POLICY_GATEWAY_PORT ?? "8725"}`
  ).replace(/\/+$/u, "");
  const adminToken = (deps.adminToken ?? resolveLocalAdminToken()).trim();
  const fetchFn = deps.fetchImpl ?? fetch;
  const editCard =
    deps.editMessageAndClearButtonsImpl ?? defaultEditAndClearButtons;
  const say = deps.replyImpl ?? ((c: number, t: string) => reply(c, t));

  if (!adminToken) {
    log("policy tap failed: POLICY_ADMIN_TOKEN is not set");
    await say(
      tap.chatId,
      "⚠️ POLICY_ADMIN_TOKEN не настроен в мосте Telegram — подтверждение отклонено.",
    );
    return "error";
  }

  try {
    const res = await fetchFn(
      `${baseUrl}/admin/v1/actions/${tap.actionId}/resolve`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          decision: tap.decision,
          actorId: tap.actorId,
        }),
      },
    );
    const payload = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      message?: string;
      error?: string;
    };
    const statusLine =
      payload.message ??
      payload.error ??
      (res.ok ? "✅ Обработано" : `⚠️ Ошибка шлюза (${res.status})`);

    const updatedText = tap.originalText
      ? `${tap.originalText}\n\n━━━━━━━━━━━━━━\n${statusLine}`
      : statusLine;

    if (typeof tap.messageId === "number") {
      const edited = await editCard(tap.chatId, tap.messageId, updatedText);
      if (!edited) await say(tap.chatId, statusLine);
    } else {
      await say(tap.chatId, statusLine);
    }

    if (res.status === 409) return "conflict";
    return res.ok ? "resolved" : "error";
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    log("policy tap gateway request error:", msg);
    await say(
      tap.chatId,
      `⚠️ Не удалось связаться с Policy Gateway: ${msg.slice(0, 180)}`,
    );
    return "error";
  }
}
