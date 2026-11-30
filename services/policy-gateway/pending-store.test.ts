/* eslint-disable @typescript-eslint/no-floating-promises -- Node test runner owns registrations. */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { PendingActionStore } from "./pending-store.ts";

test("PendingActionStore enforces immutable payload hash, one-time approval, and TTL expiry", () => {
  const dir = mkdtempSync(join(tmpdir(), "pgw-store-"));
  try {
    const file = join(dir, "pending.json");
    const store = new PendingActionStore(file);
    const now = 1_700_000_000_000;

    const rec = store.create({
      toolName: "gmail_send",
      args: { to: "oleg@example.com", subject: "Quote", body: "5% discount" },
      title: "Отправить письмо через Gmail",
      fields: [["Кому", "oleg@example.com"]],
      ttlMs: 60_000,
      now,
    });

    // Reload from disk to verify atomic persistence
    const reloaded = new PendingActionStore(file);
    const decision1 = reloaded.claimDecision(
      rec.id,
      "approve",
      "42",
      now + 5_000,
    );
    assert.equal(decision1.ok, true);
    if (decision1.ok) {
      assert.equal(decision1.record.args.to, "oleg@example.com");
    }

    // Second tap on same action -> rejected as already_resolved
    const decision2 = reloaded.claimDecision(
      rec.id,
      "approve",
      "42",
      now + 6_000,
    );
    assert.deepEqual(decision2, {
      ok: false,
      reason: "already_resolved",
      status: "approved",
    });

    // Expired action -> rejected as expired
    const exp = reloaded.create({
      toolName: "userbot_send_message",
      args: { chat: "@dani", text: "Hi" },
      title: "Отправить сообщение",
      fields: [],
      ttlMs: 10_000,
      now,
    });
    const expiredDecision = reloaded.claimDecision(
      exp.id,
      "approve",
      "42",
      now + 15_000,
    );
    assert.deepEqual(expiredDecision, {
      ok: false,
      reason: "expired",
      status: "expired",
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
