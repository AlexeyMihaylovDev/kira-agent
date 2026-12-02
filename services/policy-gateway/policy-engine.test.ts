/* eslint-disable @typescript-eslint/no-floating-promises -- Node test runner owns registrations. */
import assert from "node:assert/strict";
import test from "node:test";
import {
  defaultPolicyConfig,
  PolicyEngine,
  SlidingRateLimiter,
  type PolicyConfig,
} from "./policy-engine.ts";

test("gmail_delete_forever and userbot_delete_messages are unconditionally denied", () => {
  const engine = new PolicyEngine(defaultPolicyConfig());
  const delGmail = engine.evaluateTool("gmail_delete_forever", {
    messageId: "m1",
  });
  assert.equal(delGmail.verdict, "deny");

  const delUserbot = engine.evaluateTool("userbot_delete_messages", {
    chat: "@friend",
  });
  assert.equal(delUserbot.verdict, "deny");
});

test("gmail_trash enforces maxPerBurst, maxPerHour, STARRED, and protectedSenders", () => {
  const base = defaultPolicyConfig();
  const cfg: PolicyConfig = {
    ...base,
    gmail: {
      ...base.gmail,
      trash: {
        ...base.gmail.trash,
        maxPerBurst: 3,
        maxPerHour: 5,
        forbidLabels: ["STARRED"],
        protectedSenders: ["@bank.com", "boss@company.io"],
      },
    },
  };
  const engine = new PolicyEngine(cfg, new SlidingRateLimiter());
  const now = 1_700_000_000_000;

  // Protected label STARRED -> denied
  const starred = engine.evaluateGmailTrash(
    [
      {
        id: "1",
        from: "promo@shop.com",
        subject: "Receipt",
        labelIds: ["INBOX", "STARRED"],
      },
    ],
    now,
  );
  assert.equal(starred.verdict, "deny");

  // Protected sender -> denied
  const bank = engine.evaluateGmailTrash(
    [
      {
        id: "2",
        from: "Security <alerts@bank.com>",
        subject: "OTP",
        labelIds: ["INBOX"],
      },
    ],
    now,
  );
  assert.equal(bank.verdict, "deny");

  // Burst > 3 -> denied
  const burst = engine.evaluateGmailTrash(
    [1, 2, 3, 4].map((n) => ({
      id: `m${n}`,
      from: "spam@ads.example",
      subject: `Ad ${n}`,
      labelIds: ["INBOX"],
    })),
    now,
  );
  assert.equal(burst.verdict, "deny");

  // Valid batch of 3 -> allow_with_notice
  const ok1 = engine.evaluateGmailTrash(
    [1, 2, 3].map((n) => ({
      id: `m${n}`,
      from: "spam@ads.example",
      subject: `Ad ${n}`,
      labelIds: ["INBOX"],
    })),
    now,
  );
  assert.equal(ok1.verdict, "allow_with_notice");

  // Next batch of 3 within same hour exceeds maxPerHour=5 -> denied
  const overHour = engine.evaluateGmailTrash(
    [4, 5, 6].map((n) => ({
      id: `m${n}`,
      from: "spam@ads.example",
      subject: `Ad ${n}`,
      labelIds: ["INBOX"],
    })),
    now + 10_000,
  );
  assert.equal(overHour.verdict, "deny");

  // After 1 hour + 1s -> allowed again
  const afterHour = engine.evaluateGmailTrash(
    [4, 5].map((n) => ({
      id: `m${n}`,
      from: "spam@ads.example",
      subject: `Ad ${n}`,
      labelIds: ["INBOX"],
    })),
    now + 3_601_000,
  );
  assert.equal(afterHour.verdict, "allow_with_notice");
});

test("outbound sends require approval while read-only and draft tools are allowed", () => {
  const engine = new PolicyEngine(defaultPolicyConfig());
  assert.equal(engine.evaluateTool("gmail_list", {}).verdict, "allow");
  assert.equal(
    engine.evaluateTool("gmail_create_draft", {
      to: "a@b.com",
      subject: "Hi",
      body: "Draft",
    }).verdict,
    "allow",
  );
  assert.equal(
    engine.evaluateTool("gmail_send", {
      to: "client@corp.com",
      subject: "Joke",
      body: "Haha",
    }).verdict,
    "require_approval",
  );
  assert.equal(
    engine.evaluateTool("userbot_send_message", {
      chat: "@colleague",
      text: "Hello",
    }).verdict,
    "require_approval",
  );
});

test("shell_exec allows clean read-only commands, requires approval on mutations, and denies destructive commands", () => {
  const engine = new PolicyEngine(defaultPolicyConfig());
  assert.equal(
    engine.evaluateTool("shell_exec", { command: "df -h" }).verdict,
    "allow",
  );
  // Shell metacharacter injection attempt on a safe prefix -> escalates to require_approval
  assert.equal(
    engine.evaluateTool("shell_exec", { command: "df -h; whoami" }).verdict,
    "require_approval",
  );
  // Argument file-read trick on a safe prefix (e.g. `date -f /etc/passwd`) -> requires approval, never auto-allowed
  assert.equal(
    engine.evaluateTool("shell_exec", { command: "date -f /etc/passwd" })
      .verdict,
    "require_approval",
  );
  // Attempting to read .env or .kira-internal via shell_exec -> unconditionally denied
  assert.equal(
    engine.evaluateTool("shell_exec", { command: "date -f /app/.env" }).verdict,
    "deny",
  );
  // Destructive command -> deny
  assert.equal(
    engine.evaluateTool("shell_exec", { command: "rm -rf /" }).verdict,
    "deny",
  );
  assert.equal(
    engine.evaluateTool("ssh_exec", {
      host: "prod-1",
      command: "systemctl restart nginx",
    }).verdict,
    "require_approval",
  );
});
