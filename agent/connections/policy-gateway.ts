// Подключение к Kira Universal Policy Gateway (services/policy-gateway/server.ts):
// единый защищённый шлюз для Gmail / Google Календаря / Drive, личного Telegram (userbot)
// и контролируемых системных/SSH команд. Агент получает ТОЛЬКО POLICY_AGENT_TOKEN
// и не видит ни OAuth-токенов, ни сессии Telethon, ни POLICY_ADMIN_TOKEN.
import { defineMcpClientConnection } from "eve/connections";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { dataDir } from "#lib/data-dir.ts";

const gatewayBaseUrl = (
  process.env.POLICY_GATEWAY_URL ??
  `http://127.0.0.1:${process.env.POLICY_GATEWAY_PORT ?? "8725"}`
).replace(/\/+$/u, "");

function resolveAgentToken(): string {
  if (process.env.POLICY_AGENT_TOKEN) {
    return process.env.POLICY_AGENT_TOKEN.trim();
  }
  try {
    return readFileSync(join(dataDir(), "policy-agent.token"), "utf8").trim();
  } catch {
    return "";
  }
}

export default defineMcpClientConnection({
  url: `${gatewayBaseUrl}/mcp`,
  description:
    "Kira Policy Gateway: защищённый доступ к Gmail (поиск, чтение, черновики, Корзина с лимитами, отправка по кнопке подтверждения), " +
    "Google Календарю и Drive, личному Telegram владельца (userbot) и проверенным системным/SSH командам. " +
    "Когда инструмент возвращает status='pending_owner_approval', сообщи владельцу, что карточка с кнопками [✅ Подтвердить] / [❌ Отмена] уже отправлена в Telegram.",
  auth: {
    getToken: () => Promise.resolve({ token: resolveAgentToken() }),
  },
});
