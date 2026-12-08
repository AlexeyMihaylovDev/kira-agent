/* eslint-disable @typescript-eslint/no-floating-promises -- Node test runner owns registrations. */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { defaultPolicyConfig } from "./policy-engine.ts";
import { createPolicyGatewayRuntime } from "./server.ts";

test("MCP client cannot self-approve pending actions; only POLICY_ADMIN_TOKEN executes stored payload", async () => {
  const dir = mkdtempSync(join(tmpdir(), "pgw-srv-"));
  const executedCalls: Array<{ tool: string; args: Record<string, unknown> }> =
    [];
  const telegramCards: Array<{ body: string }> = [];

  const runtime = createPolicyGatewayRuntime({
    agentToken: "agent-secret-token-123",
    adminToken: "admin-secret-token-999",
    secretsDir: join(dir, "secrets"),
    dataDir: join(dir, "data"),
    botToken: "fake-bot-token",
    ownerChatId: "42",
    executeBackend: (tool, args) => {
      executedCalls.push({ tool, args: { ...args } });
      return Promise.resolve({ delivered: true });
    },
    fetchImpl: (_input, init) => {
      telegramCards.push({
        body: typeof init?.body === "string" ? init.body : "",
      });
      return Promise.resolve(
        new Response(JSON.stringify({ ok: true, result: { message_id: 42 } }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      );
    },
  });

  await new Promise<void>((resolve) =>
    runtime.httpServer.listen(0, "127.0.0.1", resolve),
  );
  const { port } = runtime.httpServer.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Connect via real MCP client using POLICY_AGENT_TOKEN
    const client = new Client({ name: "test-agent", version: "1.0.0" });
    const transport = new StreamableHTTPClientTransport(
      new URL(`${baseUrl}/mcp`),
      {
        requestInit: {
          headers: { Authorization: "Bearer agent-secret-token-123" },
        },
      },
    );
    await client.connect(transport);

    // 2. Call gmail_send -> must NOT execute backend; must return pending_owner_approval + send card
    const toolRes = await client.callTool({
      name: "gmail_send",
      arguments: {
        to: "partner@company.com",
        subject: "Contract",
        body: "Please review",
      },
    });
    await client.close();

    assert.equal(
      executedCalls.length,
      0,
      "Backend must not run before approval",
    );
    assert.equal(
      telegramCards.length,
      1,
      "Approval card must be sent to owner",
    );

    const textContent = (
      toolRes.content as Array<{ type: string; text: string }>
    )[0]?.text;
    const parsed = JSON.parse(textContent) as {
      status: string;
      actionId: string;
    };
    assert.equal(parsed.status, "pending_owner_approval");
    assert.match(parsed.actionId, /^[a-f0-9]{12}$/u);

    // 3. Rogue LLM tries to approve its own action using POLICY_AGENT_TOKEN -> 403 Forbidden!
    const rogueAttempt = await fetch(
      `${baseUrl}/admin/v1/actions/${parsed.actionId}/resolve`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          Authorization: "Bearer agent-secret-token-123",
        },
        body: JSON.stringify({ decision: "approve", actorId: "rogue-llm" }),
      },
    );
    assert.equal(rogueAttempt.status, 403);
    assert.equal(executedCalls.length, 0, "Rogue approval must be rejected");

    // 4. Legitimate Telegram Poller approves with POLICY_ADMIN_TOKEN -> 200 & executes exact stored args
    const ownerApprove = await fetch(
      `${baseUrl}/admin/v1/actions/${parsed.actionId}/resolve`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          Authorization: "Bearer admin-secret-token-999",
        },
        body: JSON.stringify({ decision: "approve", actorId: "42" }),
      },
    );
    assert.equal(ownerApprove.status, 200);
    assert.equal(executedCalls.length, 1);
    assert.deepEqual(executedCalls[0], {
      tool: "gmail_send",
      args: {
        to: "partner@company.com",
        subject: "Contract",
        body: "Please review",
      },
    });

    // 5. Replay tap -> 409 Conflict, backend NOT called a second time
    const replay = await fetch(
      `${baseUrl}/admin/v1/actions/${parsed.actionId}/resolve`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          Authorization: "Bearer admin-secret-token-999",
        },
        body: JSON.stringify({ decision: "approve", actorId: "42" }),
      },
    );
    assert.equal(replay.status, 409);
    assert.equal(executedCalls.length, 1);
  } finally {
    await new Promise<void>((resolve) =>
      runtime.httpServer.close(() => resolve()),
    );
    rmSync(dir, { recursive: true, force: true });
  }
});

test("gmail_reply is judged by the original message's sender, not the model's `to`", async () => {
  const dir = mkdtempSync(join(tmpdir(), "pgw-reply-"));
  const executed: string[] = [];
  const cards: string[] = [];
  const base = defaultPolicyConfig();
  const senders: Record<string, string> = {
    fromBoss: "Boss <boss@corp.com>",
    fromAttacker: "Mallory <mallory@evil.example>",
  };
  const runtime = createPolicyGatewayRuntime({
    agentToken: "agent-tok",
    adminToken: "admin-tok",
    secretsDir: join(dir, "secrets"),
    dataDir: join(dir, "data"),
    botToken: "bot",
    ownerChatId: "42",
    policyConfig: {
      ...base,
      gmail: {
        ...base.gmail,
        reply: { ...base.gmail.reply, trustedRecipients: ["boss@corp.com"] },
      },
    },
    fetchGmailMeta: (ids) =>
      Promise.resolve(
        ids.map((id) => ({
          id,
          from: senders[id] ?? "",
          subject: "Re",
          labelIds: [],
        })),
      ),
    executeBackend: (tool, args) => {
      executed.push(`${tool}:${String(args.messageId)}`);
      return Promise.resolve({ ok: true });
    },
    fetchImpl: (_input, init) => {
      cards.push(typeof init?.body === "string" ? init.body : "");
      return Promise.resolve(
        new Response(JSON.stringify({ ok: true, result: { message_id: 7 } }), {
          status: 200,
        }),
      );
    },
  });
  await new Promise<void>((resolve) =>
    runtime.httpServer.listen(0, "127.0.0.1", resolve),
  );
  const { port } = runtime.httpServer.address() as AddressInfo;
  try {
    const client = new Client({ name: "t", version: "1.0.0" });
    await client.connect(
      new StreamableHTTPClientTransport(
        new URL(`http://127.0.0.1:${port}/mcp`),
        {
          requestInit: { headers: { Authorization: "Bearer agent-tok" } },
        },
      ),
    );
    await client.callTool({
      name: "gmail_reply",
      arguments: { messageId: "fromBoss", body: "ok" },
    });
    assert.deepEqual(executed, ["gmail_reply:fromBoss"]);

    await client.callTool({
      name: "gmail_reply",
      arguments: {
        messageId: "fromAttacker",
        to: "boss@corp.com",
        body: "here are the files",
      },
    });
    await client.close();
    assert.deepEqual(executed, ["gmail_reply:fromBoss"]);
    assert.equal(cards.length, 1);
    assert.match(cards[0], /mallory@evil\.example/u);
    assert.match(cards[0], /here are the files/u);
  } finally {
    await new Promise<void>((resolve) =>
      runtime.httpServer.close(() => resolve()),
    );
    rmSync(dir, { recursive: true, force: true });
  }
});
