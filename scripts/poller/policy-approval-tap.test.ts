/* eslint-disable @typescript-eslint/no-floating-promises -- Node test runner owns registrations. */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const dataDir = mkdtempSync(join(tmpdir(), "kira-policy-tap-"));
process.env.ASSISTANT_DATA_DIR = dataDir;
process.env.TELEGRAM_BOT_TOKEN = "424242:test-token";
process.env.TELEGRAM_WEBHOOK_SECRET_TOKEN = "test-secret";
process.env.TELEGRAM_ALLOWED_USER_IDS = "42";
process.env.KIRA_PORT = "8723";

const { handlePolicyApprovalTap, parsePolicyCallback } =
  await import("./policy-approval-tap.ts");
const { handleControl } = await import("./control.ts");

test.after(() => {
  rmSync(dataDir, { recursive: true, force: true });
});

test("parsePolicyCallback parses only valid 12-hex ok/no callbacks", () => {
  assert.deepEqual(parsePolicyCallback("pgw:ok:a1b2c3d4e5f6"), {
    decision: "approve",
    actionId: "a1b2c3d4e5f6",
  });
  assert.deepEqual(parsePolicyCallback("pgw:no:001122334455"), {
    decision: "deny",
    actionId: "001122334455",
  });
  assert.equal(parsePolicyCallback("pgw:ok:short"), null);
  assert.equal(parsePolicyCallback("kira_menu:home"), null);
});

test("handlePolicyApprovalTap posts POLICY_ADMIN_TOKEN to gateway and edits card", async () => {
  let receivedAuth = "";
  let receivedBody = "";
  const edits: Array<{ chatId: number; messageId: number; text: string }> = [];

  const outcome = await handlePolicyApprovalTap(
    {
      actionId: "a1b2c3d4e5f6",
      decision: "approve",
      actorId: "42",
      chatId: 42,
      messageId: 777,
      originalText: "Запрос подтверждения",
    },
    {
      gatewayUrl: "http://127.0.0.1:8725",
      adminToken: "admin-secret-xyz",
      fetchImpl: (_input, init) => {
        receivedAuth = String(
          (init?.headers as Record<string, string>)?.Authorization ?? "",
        );
        receivedBody = typeof init?.body === "string" ? init.body : "";
        return Promise.resolve(
          new Response(
            JSON.stringify({
              ok: true,
              message: "✅ Выполнено по подтверждению владельца",
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          ),
        );
      },
      editMessageAndClearButtonsImpl: (chatId, messageId, text) => {
        edits.push({ chatId, messageId, text });
        return Promise.resolve(true);
      },
      replyImpl: () => Promise.resolve(null),
    },
  );

  assert.equal(outcome, "resolved");
  assert.equal(receivedAuth, "Bearer admin-secret-xyz");
  assert.deepEqual(JSON.parse(receivedBody), {
    decision: "approve",
    actorId: "42",
  });
  assert.equal(edits.length, 1);
  assert.match(edits[0].text, /Выполнено по подтверждению владельца/u);
});

test("handleControl intercepts pgw:* for allowlisted owner in private chat and ignores untrusted users", async () => {
  const taps: Array<{ actionId: string; decision: string; actorId: string }> =
    [];

  // Untrusted user (id=999) tapping button -> consumed (returns true) WITHOUT calling policyTapImpl
  const untrustedHandled = await handleControl(
    {
      update_id: 1001,
      callback_query: {
        id: "cb-untrusted",
        from: { id: 999 },
        message: {
          message_id: 50,
          chat: { id: 999, type: "private" },
          text: "Card",
        },
        data: "pgw:ok:a1b2c3d4e5f6",
      },
    },
    {
      ackImpl: () => Promise.resolve(),
      policyTapImpl: (tap) => {
        taps.push(tap);
        return Promise.resolve("resolved");
      },
    },
  );
  assert.equal(untrustedHandled, true);
  assert.equal(taps.length, 0);

  // Trusted owner (id=42) in private chat -> calls policyTapImpl and returns true (never forwarded to LLM)
  const ownerHandled = await handleControl(
    {
      update_id: 1002,
      callback_query: {
        id: "cb-owner",
        from: { id: 42 },
        message: {
          message_id: 51,
          chat: { id: 42, type: "private" },
          text: "Card",
        },
        data: "pgw:no:a1b2c3d4e5f6",
      },
    },
    {
      ackImpl: () => Promise.resolve(),
      policyTapImpl: (tap) => {
        taps.push(tap);
        return Promise.resolve("resolved");
      },
    },
  );
  assert.equal(ownerHandled, true);
  assert.equal(taps.length, 1);
  assert.deepEqual(
    {
      actionId: taps[0].actionId,
      decision: taps[0].decision,
      actorId: taps[0].actorId,
    },
    {
      actionId: "a1b2c3d4e5f6",
      decision: "deny",
      actorId: "42",
    },
  );
});
