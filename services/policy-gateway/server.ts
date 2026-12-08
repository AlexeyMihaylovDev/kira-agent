import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { createHash, timingSafeEqual } from "node:crypto";
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import {
  executeGoogleTool,
  fetchGmailMessagesMeta,
  type GoogleAdapterOptions,
} from "./adapters/google-adapter.ts";
import { executeShellOrSshTool } from "./adapters/shell-ssh-adapter.ts";
import { executeUserbotTool } from "./adapters/userbot-adapter.ts";
import { PolicyAuditLogger } from "./audit-log.ts";
import { PendingActionStore } from "./pending-store.ts";
import {
  loadPolicyConfig,
  PolicyEngine,
  SlidingRateLimiter,
  type ApprovalFullText,
  type GmailMessageMeta,
  type PolicyConfig,
  type PolicyDecision,
} from "./policy-engine.ts";
import {
  resolveOwnerChatId,
  sendApprovalCardToOwner,
  sendPlainNoticeToOwner,
} from "./telegram-notify.ts";

export interface GatewayDependencies {
  readonly agentToken: string;
  readonly adminToken: string;
  readonly secretsDir: string;
  readonly dataDir: string;
  readonly botToken?: string;
  readonly ownerChatId?: string | null;
  readonly policyConfig?: PolicyConfig;
  readonly executeBackend?: (
    toolName: string,
    args: Readonly<Record<string, unknown>>,
  ) => Promise<unknown>;
  readonly fetchGmailMeta?: (
    messageIds: readonly string[],
  ) => Promise<GmailMessageMeta[]>;
  readonly fetchImpl?: typeof fetch;
}

function safeBearerMatch(
  header: string | undefined,
  expected: string,
): boolean {
  if (!expected || !header) return false;
  const match = /^Bearer\s+(\S+)$/iu.exec(header.trim());
  if (!match) return false;
  const a = createHash("sha256").update(match[1]).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

async function readJsonBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk)
      ? chunk
      : Buffer.from(chunk as Uint8Array);
    total += buf.byteLength;
    if (total > 1024 * 1024) throw new Error("Request body exceeds 1MB");
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  return raw ? (JSON.parse(raw) as unknown) : {};
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(body),
  });
  res.end(body);
}

function mcpText(payload: unknown, isError = false) {
  return {
    isError,
    content: [
      {
        type: "text" as const,
        text:
          typeof payload === "string"
            ? payload
            : JSON.stringify(payload, null, 2),
      },
    ],
  };
}

export function createPolicyGatewayRuntime(deps: GatewayDependencies) {
  if (!deps.agentToken || !deps.adminToken) {
    throw new Error(
      "POLICY_AGENT_TOKEN and POLICY_ADMIN_TOKEN must both be configured.",
    );
  }
  if (deps.agentToken === deps.adminToken) {
    throw new Error(
      "POLICY_AGENT_TOKEN and POLICY_ADMIN_TOKEN must be distinct secrets.",
    );
  }

  const policyPath = join(deps.secretsDir, "policy.json");
  const config = deps.policyConfig ?? loadPolicyConfig(policyPath);
  const limiter = new SlidingRateLimiter(
    join(deps.dataDir, "rate-limits.json"),
  );
  const engine = new PolicyEngine(config, limiter);
  const pending = new PendingActionStore(
    join(deps.dataDir, "pending-actions.json"),
  );
  const audit = new PolicyAuditLogger(join(deps.dataDir, "audit.jsonl"));

  const googleOpts: GoogleAdapterOptions = { secretsDir: deps.secretsDir };

  const defaultExecuteBackend = async (
    toolName: string,
    args: Readonly<Record<string, unknown>>,
  ): Promise<unknown> => {
    if (
      toolName.startsWith("gmail_") ||
      toolName.startsWith("calendar_") ||
      toolName.startsWith("drive_")
    ) {
      return executeGoogleTool(toolName, args, googleOpts);
    }
    if (toolName.startsWith("userbot_")) {
      return executeUserbotTool(toolName, args, {
        secretsDir: deps.secretsDir,
      });
    }
    if (toolName === "shell_exec" || toolName === "ssh_exec") {
      return executeShellOrSshTool(toolName, args, {
        secretsDir: deps.secretsDir,
      });
    }
    throw new Error(`No adapter registered for tool ${toolName}`);
  };

  const runBackend = deps.executeBackend ?? defaultExecuteBackend;
  const getGmailMeta =
    deps.fetchGmailMeta ??
    ((ids: readonly string[]) => fetchGmailMessagesMeta(ids, googleOpts));

  async function queueApproval(
    toolName: string,
    args: Readonly<Record<string, unknown>>,
    decision: Extract<PolicyDecision, { verdict: "require_approval" }>,
  ) {
    const { title, fields } = decision;
    const fullText: ApprovalFullText | undefined = decision.fullText;
    const rec = pending.create({
      toolName,
      args,
      title,
      fields,
      ...(fullText ? { fullText } : {}),
      ttlMs: engine.approvalTtlMs,
    });
    audit.record({
      tool: toolName,
      outcome: "queued_for_approval",
      actionId: rec.id,
      argsPreview: JSON.stringify(args),
    });

    const botToken = deps.botToken ?? process.env.TELEGRAM_BOT_TOKEN ?? "";
    const chatId = deps.ownerChatId ?? resolveOwnerChatId();
    if (botToken && chatId) {
      const sent = await sendApprovalCardToOwner({
        botToken,
        chatId,
        actionId: rec.id,
        toolName,
        title,
        fields,
        ...(fullText ? { fullText } : {}),
        ttlSeconds: Math.round(engine.approvalTtlMs / 1000),
        fetchImpl: deps.fetchImpl,
      });
      if (sent.ok && sent.messageId) {
        pending.attachTelegramMessage(rec.id, chatId, sent.messageId);
      }
    }

    return mcpText({
      status: "pending_owner_approval",
      actionId: rec.id,
      message:
        "Действие заморожено в Policy Gateway и отправлено владельцу в Telegram с кнопками [✅ Подтвердить] / [❌ Отмена]. Дождитесь решения владельца; повторно вызывать инструмент не нужно.",
    });
  }

  async function invokeGuardedTool(
    toolName: string,
    args: Readonly<Record<string, unknown>>,
  ) {
    try {
      if (toolName === "gmail_trash") {
        const ids = Array.isArray(args.messageIds)
          ? args.messageIds.map(String).filter(Boolean)
          : [];
        const metas = await getGmailMeta(ids);
        const decision = engine.evaluateGmailTrash(metas);
        if (decision.verdict === "deny") {
          audit.record({
            tool: toolName,
            outcome: "denied_by_policy",
            detail: decision.reason,
            argsPreview: JSON.stringify(args),
          });
          return mcpText(
            { ok: false, deniedByPolicy: true, error: decision.reason },
            true,
          );
        }
        if (decision.verdict === "require_approval") {
          return queueApproval(toolName, args, decision);
        }
        const out = await runBackend(toolName, args);
        if (decision.verdict === "allow_with_notice") {
          audit.record({
            tool: toolName,
            outcome: "allowed_with_notice",
            detail: decision.notice,
          });
          const botToken =
            deps.botToken ?? process.env.TELEGRAM_BOT_TOKEN ?? "";
          const chatId = deps.ownerChatId ?? resolveOwnerChatId();
          if (botToken && chatId) {
            await sendPlainNoticeToOwner({
              botToken,
              chatId,
              text: decision.notice,
              fetchImpl: deps.fetchImpl,
            });
          }
        } else {
          audit.record({ tool: toolName, outcome: "allowed" });
        }
        return mcpText(out);
      }

      // Для ответа адресат определяется исходным письмом, а не словами модели:
      // шлюз читает его сам. Ошибка чтения = адресат не проверен = только карточка.
      let replyOriginal: GmailMessageMeta | null = null;
      if (toolName === "gmail_reply" && typeof args.messageId === "string") {
        try {
          replyOriginal = (await getGmailMeta([args.messageId]))[0] ?? null;
        } catch {
          replyOriginal = null;
        }
      }
      const decision = engine.evaluateTool(toolName, args, Date.now(), {
        replyOriginal,
      });
      if (decision.verdict === "deny") {
        audit.record({
          tool: toolName,
          outcome: "denied_by_policy",
          detail: decision.reason,
          argsPreview: JSON.stringify(args),
        });
        return mcpText(
          { ok: false, deniedByPolicy: true, error: decision.reason },
          true,
        );
      }

      if (decision.verdict === "require_approval") {
        return queueApproval(toolName, args, decision);
      }

      const out = await runBackend(toolName, args);
      audit.record({ tool: toolName, outcome: "allowed" });
      return mcpText(out);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      audit.record({
        tool: toolName,
        outcome: "execution_failed",
        detail: msg,
      });
      return mcpText({ ok: false, error: msg }, true);
    }
  }

  function buildMcpServer(): McpServer {
    const mcp = new McpServer({
      name: "kira-policy-gateway",
      version: "1.0.0",
    });

    const register = (
      name: string,
      description: string,
      shape: Record<string, z.ZodType>,
    ) => {
      mcp.registerTool(
        name,
        { description, inputSchema: shape },
        (parsedArgs) => invokeGuardedTool(name, parsedArgs),
      );
    };

    // Gmail tools
    register("gmail_list", "Поиск и список писем в Gmail (read-only).", {
      query: z
        .string()
        .optional()
        .describe("Поисковый запрос Gmail, напр. is:unread"),
      maxResults: z.number().int().min(1).max(50).optional(),
    });
    register(
      "gmail_get",
      "Прочитать полное содержимое письма Gmail по messageId.",
      { messageId: z.string().min(1) },
    );
    register(
      "gmail_create_draft",
      "Создать безопасный черновик письма в Gmail Drafts (без отправки).",
      {
        to: z.string().min(1),
        subject: z.string(),
        body: z.string(),
      },
    );
    register(
      "gmail_trash",
      "Переместить письма в Корзину Gmail (обратимо 30 дней; защищённые письма и превышение лимита блокируются шлюзом).",
      {
        messageIds: z.array(z.string().min(1)).min(1).max(20),
      },
    );
    register(
      "gmail_modify_labels",
      "Добавить или снять ярлыки с писем Gmail (напр. пометить прочитанным: removeLabelIds=['UNREAD']).",
      {
        messageIds: z.array(z.string().min(1)).min(1).max(30),
        addLabelIds: z.array(z.string()).optional(),
        removeLabelIds: z.array(z.string()).optional(),
      },
    );
    register(
      "gmail_send",
      "Отправить письмо через Gmail (требует подтверждения владельца кнопкой в Telegram).",
      {
        to: z.string().min(1),
        subject: z.string(),
        body: z.string(),
      },
    );
    register(
      "gmail_reply",
      "Ответить на существующее письмо в Gmail (требует подтверждения владельца кнопкой в Telegram).",
      {
        messageId: z.string().min(1),
        to: z.string().optional(),
        body: z.string().min(1),
      },
    );

    // Calendar & Drive tools
    register(
      "calendar_list",
      "Список ближайших событий из основного Google Календаря.",
      {
        timeMin: z.string().optional().describe("ISO-8601 время начала"),
        maxResults: z.number().int().min(1).max(50).optional(),
      },
    );
    register(
      "calendar_create_event",
      "Создать событие в Google Календаре (с внешними участниками требует подтверждения).",
      {
        summary: z.string().min(1),
        start: z.string().min(1).describe("ISO-8601 с таймзоной"),
        end: z.string().min(1).describe("ISO-8601 с таймзоной"),
        description: z.string().optional(),
        attendees: z.array(z.string()).optional(),
      },
    );
    register(
      "calendar_delete_event",
      "Удалить событие из Google Календаря (требует подтверждения владельца).",
      { eventId: z.string().min(1) },
    );
    register("drive_list", "Поиск и список файлов в Google Drive.", {
      query: z.string().optional(),
      maxResults: z.number().int().min(1).max(50).optional(),
    });
    register("drive_get", "Метаданные файла в Google Drive по fileId.", {
      fileId: z.string().min(1),
    });
    register(
      "drive_upload",
      "Загрузить локальный файл в Google Drive (требует подтверждения владельца).",
      {
        filePath: z.string().min(1),
        name: z.string().optional(),
      },
    );
    register(
      "drive_share",
      "Открыть доступ к файлу в Google Drive (требует подтверждения владельца).",
      {
        fileId: z.string().min(1),
        email: z.string().optional(),
        role: z.enum(["reader", "commenter", "writer"]).optional(),
      },
    );
    register(
      "drive_trash",
      "Переместить файл Google Drive в Корзину (требует подтверждения владельца).",
      { fileId: z.string().min(1) },
    );

    // Personal Telegram Userbot tools
    register(
      "userbot_list_dialogs",
      "Список недавних диалогов личного Telegram владельца (read-only).",
      { limit: z.number().int().min(1).max(50).optional() },
    );
    register(
      "userbot_get_messages",
      "Прочитать сообщения из диалога личного Telegram владельца (read-only).",
      {
        chat: z.string().min(1),
        limit: z.number().int().min(1).max(50).optional(),
      },
    );
    register(
      "userbot_search",
      "Поиск сообщений в личном Telegram владельца (read-only).",
      {
        query: z.string().min(1),
        chat: z.string().optional(),
        limit: z.number().int().min(1).max(50).optional(),
      },
    );
    register(
      "userbot_send_message",
      "Отправить сообщение от личного аккаунта Telegram владельца (требует нажатия кнопки подтверждения).",
      {
        chat: z.string().min(1),
        text: z.string().min(1),
      },
    );
    register(
      "userbot_reply",
      "Ответить на сообщение от личного аккаунта Telegram владельца (требует нажатия кнопки подтверждения).",
      {
        chat: z.string().min(1),
        messageId: z.number().int().positive(),
        text: z.string().min(1),
      },
    );
    register(
      "userbot_forward",
      "Переслать сообщение от личного аккаунта Telegram владельца (требует нажатия кнопки подтверждения).",
      {
        fromChat: z.string().min(1),
        messageId: z.number().int().positive(),
        toChat: z.string().min(1),
      },
    );

    // Controlled Shell & SSH tools
    register(
      "shell_exec",
      "Выполнить проверенную системную команду через Policy Gateway (чтение из белого списка — сразу, остальное — по кнопке подтверждения).",
      { command: z.string().min(1) },
    );
    register(
      "ssh_exec",
      "Выполнить команду по SSH на удалённом сервере (требует нажатия кнопки подтверждения).",
      {
        host: z.string().min(1),
        command: z.string().min(1),
      },
    );

    return mcp;
  }

  async function resolvePendingAction(
    actionId: string,
    decision: "approve" | "deny",
    actorId: string,
  ): Promise<{
    readonly statusCode: number;
    readonly body: Record<string, unknown>;
  }> {
    const claimed = pending.claimDecision(actionId, decision, actorId);
    if (!claimed.ok) {
      const msg =
        claimed.reason === "expired"
          ? "⏱ Срок подтверждения истёк — действие отменено."
          : claimed.reason === "already_resolved"
            ? `ℹ️ Уже обработано ранее (статус: ${claimed.status ?? "done"}).`
            : "⚠️ Запрос подтверждения не найден или повреждён.";
      return {
        statusCode: 409,
        body: { ok: false, reason: claimed.reason, message: msg },
      };
    }

    const rec = claimed.record;
    if (decision === "deny") {
      audit.record({
        tool: rec.toolName,
        outcome: "denied_by_owner",
        actionId: rec.id,
        actor: actorId,
      });
      return {
        statusCode: 200,
        body: {
          ok: true,
          status: "denied",
          toolName: rec.toolName,
          title: rec.title,
          message: `❌ Отменено владельцем (${rec.title}). Действие не выполнялось.`,
        },
      };
    }

    try {
      const out = await runBackend(rec.toolName, rec.args);
      const summary = JSON.stringify(out).slice(0, 300);
      pending.markExecuted(rec.id, summary);
      audit.record({
        tool: rec.toolName,
        outcome: "approved_by_owner",
        actionId: rec.id,
        actor: actorId,
        detail: summary,
      });
      return {
        statusCode: 200,
        body: {
          ok: true,
          status: "executed",
          toolName: rec.toolName,
          title: rec.title,
          message: `✅ Выполнено по подтверждению владельца: ${rec.title}`,
        },
      };
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      pending.markFailed(rec.id, errMsg);
      audit.record({
        tool: rec.toolName,
        outcome: "execution_failed",
        actionId: rec.id,
        actor: actorId,
        detail: errMsg,
      });
      return {
        statusCode: 500,
        body: {
          ok: false,
          status: "failed",
          toolName: rec.toolName,
          title: rec.title,
          message: `⚠️ Ошибка при выполнении после подтверждения: ${errMsg.slice(0, 240)}`,
        },
      };
    }
  }

  const httpServer = createServer((req, res) => {
    void (async () => {
      try {
        const url = new URL(req.url ?? "/", "http://localhost");

        if (req.method === "GET" && url.pathname === "/healthz") {
          sendJson(res, 200, { ok: true, service: "kira-policy-gateway" });
          return;
        }

        if (url.pathname === "/mcp") {
          if (!safeBearerMatch(req.headers.authorization, deps.agentToken)) {
            sendJson(res, 401, { error: "Unauthorized MCP client" });
            return;
          }
          const mcp = buildMcpServer();
          const transport = new StreamableHTTPServerTransport({
            sessionIdGenerator: undefined,
          });
          res.on("close", () => {
            void transport.close();
            void mcp.close();
          });
          await mcp.connect(transport);
          const parsedBody =
            req.method === "POST" ? await readJsonBody(req) : undefined;
          await transport.handleRequest(req, res, parsedBody);
          return;
        }

        const resolveMatch =
          /^\/admin\/v1\/actions\/([a-f0-9]{12})\/resolve$/u.exec(url.pathname);
        if (req.method === "POST" && resolveMatch) {
          if (!safeBearerMatch(req.headers.authorization, deps.adminToken)) {
            sendJson(res, 403, {
              error: "Forbidden: valid POLICY_ADMIN_TOKEN required",
            });
            return;
          }
          const body = (await readJsonBody(req)) as {
            decision?: unknown;
            actorId?: unknown;
          };
          if (body.decision !== "approve" && body.decision !== "deny") {
            sendJson(res, 400, {
              error: 'decision must be "approve" or "deny"',
            });
            return;
          }
          const actorId =
            typeof body.actorId === "string" && body.actorId
              ? body.actorId
              : "owner";
          const result = await resolvePendingAction(
            resolveMatch[1],
            body.decision,
            actorId,
          );
          sendJson(res, result.statusCode, result.body);
          return;
        }

        if (req.method === "GET" && url.pathname === "/admin/v1/audit") {
          if (!safeBearerMatch(req.headers.authorization, deps.adminToken)) {
            sendJson(res, 403, {
              error: "Forbidden: valid POLICY_ADMIN_TOKEN required",
            });
            return;
          }
          const limit = Number(url.searchParams.get("limit") ?? "30");
          sendJson(res, 200, {
            ok: true,
            entries: audit.tail(Number.isFinite(limit) ? limit : 30),
          });
          return;
        }

        sendJson(res, 404, { error: "Not found" });
      } catch (err) {
        if (!res.headersSent) {
          sendJson(res, 500, {
            error: err instanceof Error ? err.message : String(err),
          });
        }
      }
    })();
  });

  return {
    httpServer,
    engine,
    pending,
    audit,
    invokeGuardedTool,
    resolvePendingAction,
  };
}

const isMain =
  process.argv[1] !== undefined &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  const host = process.env.POLICY_GATEWAY_HOST ?? "127.0.0.1";
  const port = Number(process.env.POLICY_GATEWAY_PORT ?? "8725");
  const secretsDir = resolve(
    process.env.GATEWAY_SECRETS_DIR ?? "./gateway-secrets",
  );
  const dataDir = resolve(process.env.GATEWAY_DATA_DIR ?? "./gateway-data");
  const agentToken = (process.env.POLICY_AGENT_TOKEN ?? "").trim();
  const adminToken = (process.env.POLICY_ADMIN_TOKEN ?? "").trim();

  const { httpServer } = createPolicyGatewayRuntime({
    agentToken,
    adminToken,
    secretsDir,
    dataDir,
  });

  httpServer.listen(port, host, () => {
    console.log(
      `[policy-gateway] listening at http://${host}:${port} (secrets=${secretsDir}, data=${dataDir})`,
    );
  });
}
