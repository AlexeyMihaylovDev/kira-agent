/* eslint-disable @typescript-eslint/no-floating-promises -- Node test runner owns registrations. */
import assert from "node:assert/strict";
import test from "node:test";
import {
  renderApprovalMessages,
  revealInvisible,
  sendApprovalCardToOwner,
  splitEscaped,
} from "./telegram-notify.ts";

const base = {
  actionId: "a1b2c3d4e5f6",
  toolName: "gmail_send",
  title: "Отправить письмо через Gmail",
  fields: [["Кому", "x@y.com"]] as const,
  ttlSeconds: 600,
};

function unescape(html: string): string {
  return html
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&amp;", "&");
}

function quotedText(messages: readonly string[]): string {
  return messages
    .flatMap((m) =>
      [...m.matchAll(/<blockquote expandable>([\s\S]*?)<\/blockquote>/gu)].map(
        (x) => unescape(x[1]),
      ),
    )
    .join("");
}

test("a body that fits is shown whole in one card inside an expandable quote", () => {
  const body = `Здравствуйте!\n${"x".repeat(1500)}\n<b>не разметка</b> & хвост`;
  const msgs = renderApprovalMessages({
    ...base,
    fullText: { label: "Текст письма", text: body },
  });
  assert.equal(msgs.length, 1);
  assert.ok(msgs[0].length <= 4096);
  assert.equal(quotedText(msgs), body);
  assert.match(msgs[0], /&lt;b&gt;не разметка/u);
});

test("a long body is never truncated: it goes in parts before the card", () => {
  const body = Array.from(
    { length: 400 },
    (_, i) => `line ${i} <&> ${"y".repeat(30)}`,
  ).join("\n");
  const msgs = renderApprovalMessages({
    ...base,
    fullText: { label: "Текст письма", text: body },
  });
  assert.ok(msgs.length >= 4);
  for (const m of msgs) assert.ok(m.length <= 4096, `too long: ${m.length}`);
  assert.ok(quotedText(msgs.slice(0, -1)).endsWith(body));
  const card = msgs[msgs.length - 1];
  assert.match(card, /Детали целиком/u);
  assert.match(card, /a1b2c3d4e5f6/u);
});

test("invisible and bidi characters are made visible on the card", () => {
  assert.equal(revealInvisible("a‮b​c"), "a⟦U+202E⟧b⟦U+200B⟧c");
  const msgs = renderApprovalMessages({
    ...base,
    fullText: { label: "Текст", text: "ok‮gnp.exe" },
  });
  assert.match(msgs[0], /⟦U\+202E⟧/u);
});

test("splitEscaped never splits an HTML entity and respects the budget", () => {
  const parts = splitEscaped("&".repeat(50), 12);
  for (const p of parts) {
    assert.ok(p.length <= 12);
    assert.match(p, /^(?:&amp;)+$/u);
  }
  assert.equal(parts.join("").length, 50 * 5);
});

test("if a body part fails to send, no approval card with buttons is sent", async () => {
  const sent: string[] = [];
  let n = 0;
  const res = await sendApprovalCardToOwner({
    ...base,
    botToken: "t",
    chatId: "1",
    fullText: { label: "Текст письма", text: "z\n".repeat(5000) },
    fetchImpl: (_url, init) => {
      sent.push(typeof init?.body === "string" ? init.body : "");
      n += 1;
      const ok = n === 1;
      return Promise.resolve(
        new Response(
          JSON.stringify(
            ok
              ? { ok: true, result: { message_id: n } }
              : { ok: false, description: "boom" },
          ),
          { status: ok ? 200 : 400 },
        ),
      );
    },
  });
  assert.equal(res.ok, false);
  assert.ok(sent.every((b) => !b.includes("pgw:ok:")));
});

test("the card with buttons is the last message and returns its id", async () => {
  const bodies: string[] = [];
  const res = await sendApprovalCardToOwner({
    ...base,
    botToken: "t",
    chatId: "1",
    fullText: { label: "Текст письма", text: "q\n".repeat(5000) },
    fetchImpl: (_url, init) => {
      bodies.push(typeof init?.body === "string" ? init.body : "");
      return Promise.resolve(
        new Response(
          JSON.stringify({ ok: true, result: { message_id: bodies.length } }),
          { status: 200 },
        ),
      );
    },
  });
  assert.equal(res.ok, true);
  assert.equal(res.messageId, bodies.length);
  assert.ok(bodies.length > 1);
  assert.ok(bodies.at(-1)?.includes("pgw:ok:a1b2c3d4e5f6"));
  assert.ok(bodies.slice(0, -1).every((b) => !b.includes("pgw:ok:")));
});
