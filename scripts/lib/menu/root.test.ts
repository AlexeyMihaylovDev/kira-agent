/* eslint-disable @typescript-eslint/no-floating-promises -- Node's test runner owns registration promises. */
import test from "node:test";
import assert from "node:assert/strict";

import root from "./root.ts";

// Rich-кнопка живёт строкой в markdown: подпись и callback_data достаём из тега, порядок
// пар «кнопка — пояснение» и есть прежний порядок рядов.
const buttonsOf = (text: string): Array<[string, string]> =>
  [
    ...text.matchAll(
      /<tg-button[^>]*data="([^"]+)"[^>]*>([^<]*)<\/tg-button>/g,
    ),
  ].map((match) => [match[2], match[1]] as [string, string]);

function makeCtx(lang: string) {
  return {
    tr: (en: string, ru: string) => (lang === "ru" ? ru : en),
  };
}

const englishButtons = [
  ["🧠 Model", "kira_menu:mdl"],
  ["🤔 Thinking", "kira_menu:thk"],
  ["🔍 Search", "kira_menu:srch:o"],
  ["💬 Rich replies", "kira_menu:rich:o"],
  ["🎤 Voice", "kira_menu:voice:o"],
  ["🌐 Language", "kira_menu:lang:o"],
  ["🎭 Character", "kira_menu:chr:o"],
  ["💾 Memory", "kira_menu:core:o"],
  ["📡 Userbot", "kira_menu:ub:o"],
  ["🔗 Google", "kira_menu:gws:o"],
  ["⏰ Timers", "kira_menu:cron:o"],
  ["🔔 Notices", "kira_menu:ntc:o"],
  ["🧩 Skills", "kira_menu:sk:o"],
  ["📊 Status", "kira_menu:st:o"],
  ["🔀 New messages", "kira_menu:turn:o"],
  ["🛠 Maintenance", "kira_menu:svc:o"],
  ["✖ Close", "kira_menu:r:x"],
];

const russianButtons = [
  ["🧠 Модель", "kira_menu:mdl"],
  ["🤔 Размышления", "kira_menu:thk"],
  ["🔍 Поиск", "kira_menu:srch:o"],
  ["💬 Богатые ответы", "kira_menu:rich:o"],
  ["🎤 Голос", "kira_menu:voice:o"],
  ["🌐 Язык", "kira_menu:lang:o"],
  ["🎭 Характер", "kira_menu:chr:o"],
  ["💾 Память", "kira_menu:core:o"],
  ["📡 Userbot", "kira_menu:ub:o"],
  ["🔗 Google", "kira_menu:gws:o"],
  ["⏰ Кроны", "kira_menu:cron:o"],
  ["🔔 Уведомления", "kira_menu:ntc:o"],
  ["🧩 Скиллы", "kira_menu:sk:o"],
  ["📊 Статус", "kira_menu:st:o"],
  ["🔀 Новые сообщения", "kira_menu:turn:o"],
  ["🛠 Обслуживание", "kira_menu:svc:o"],
  ["✖ Закрыть", "kira_menu:r:x"],
];

test("root preserves English button order, callbacks, and close action", () => {
  const state = { page: 3 };
  const view = root.render(state, makeCtx("en"));

  assert.match(view.text, /^# ⚙️ Settings$/m);
  assert.deepEqual(buttonsOf(view.text), englishButtons);
  // Каждая кнопка — своя строка-абзац с пояснением «кнопка — что она делает».
  assert.equal(view.text.match(/<tg-button /g)?.length, englishButtons.length);
  assert.equal(
    view.text.match(/\n\n<tg-button /g)?.length,
    englishButtons.length,
  );
  assert.deepEqual(state, { page: 3 });
});

test("root translates labels without changing callback routing", () => {
  const view = root.render({}, makeCtx("ru"));

  assert.match(view.text, /^# ⚙️ Настройки$/m);
  assert.deepEqual(buttonsOf(view.text), russianButtons);
  assert.deepEqual(
    buttonsOf(view.text).map(([, callback]) => callback),
    englishButtons.map(([, callback]) => callback),
  );
});

test("root exposes the top-level screen contract", () => {
  assert.equal(root.parent, null);
  assert.equal(root.on("ignored", [], {}, makeCtx("en")), undefined);
});
