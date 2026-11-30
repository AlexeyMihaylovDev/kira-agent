import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

export interface UserbotAdapterOptions {
  readonly secretsDir: string;
  readonly upstreamUrl?: string;
}

function resolveUserbotToken(secretsDir: string): string {
  if (process.env.GATEWAY_USERBOT_TOKEN) {
    return process.env.GATEWAY_USERBOT_TOKEN.trim();
  }
  const secretTokenFile = join(secretsDir, "telegram-userbot.token");
  if (existsSync(secretTokenFile)) {
    return readFileSync(secretTokenFile, "utf8").trim();
  }
  if (process.env.TELEGRAM_MCP_TOKEN) {
    return process.env.TELEGRAM_MCP_TOKEN.trim();
  }
  return "";
}

const TOOL_MAP: Readonly<Record<string, string>> = {
  userbot_list_dialogs: "get_dialogs",
  userbot_get_messages: "get_messages",
  userbot_search: "search_messages",
  userbot_send_message: "send_message",
  userbot_reply: "reply_to_message",
  userbot_forward: "forward_message",
};

export async function executeUserbotTool(
  toolName: string,
  args: Readonly<Record<string, unknown>>,
  opts: UserbotAdapterOptions,
): Promise<unknown> {
  const upstreamTool = TOOL_MAP[toolName];
  if (!upstreamTool) {
    throw new Error(`Unsupported or blocked userbot tool: ${toolName}`);
  }

  const port = process.env.TELEGRAM_MCP_PORT ?? "8724";
  const url =
    opts.upstreamUrl ??
    process.env.USERBOT_MCP_URL ??
    `http://127.0.0.1:${port}/mcp`;
  const token = resolveUserbotToken(opts.secretsDir);

  const client = new Client({
    name: "kira-policy-gateway",
    version: "1.0.0",
  });
  const transport = new StreamableHTTPClientTransport(new URL(url), {
    requestInit: token
      ? { headers: { Authorization: `Bearer ${token}` } }
      : undefined,
  });

  try {
    await client.connect(transport);
    const mappedArgs: Record<string, unknown> =
      toolName === "userbot_send_message"
        ? { chat_id: args.chat, message: args.text }
        : toolName === "userbot_reply"
          ? {
              chat_id: args.chat,
              message_id: args.messageId,
              message: args.text,
            }
          : toolName === "userbot_forward"
            ? {
                from_chat_id: args.fromChat,
                message_id: args.messageId,
                to_chat_id: args.toChat,
              }
            : toolName === "userbot_get_messages"
              ? {
                  chat_id: args.chat,
                  limit: typeof args.limit === "number" ? args.limit : 20,
                }
              : toolName === "userbot_search"
                ? {
                    query: args.query,
                    ...(args.chat ? { chat_id: args.chat } : {}),
                    limit: typeof args.limit === "number" ? args.limit : 20,
                  }
                : {
                    limit: typeof args.limit === "number" ? args.limit : 20,
                  };

    const res = await client.callTool({
      name: upstreamTool,
      arguments: mappedArgs,
    });
    return res;
  } finally {
    await client.close().catch(() => {});
  }
}
