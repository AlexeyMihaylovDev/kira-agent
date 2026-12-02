/* eslint-disable @typescript-eslint/no-floating-promises -- Node test runner owns registrations. */
import assert from "node:assert/strict";
import test from "node:test";
import { detectUserLang, thinkingLabel, widgetLabel } from "./user-lang.ts";

test("detectUserLang detects Hebrew, Russian, Ukrainian, English, Arabic, and CJK", () => {
  assert.equal(detectUserLang("מה השעה עכשיו בתל אביב?"), "he");
  assert.equal(detectUserLang("Привет, проверь почту"), "ru");
  assert.equal(detectUserLang("Привіт, перевір будь ласка пошту"), "uk");
  assert.equal(detectUserLang("Check my Gmail inbox please"), "en");
  assert.equal(detectUserLang("مرحبا، كيف حالك اليوم؟"), "ar");
  assert.equal(detectUserLang("今天天气怎么样？"), "zh");
  assert.equal(detectUserLang("今日の天気を教えて"), "ja");
  assert.equal(detectUserLang("오늘 날씨 알려줘"), "ko");
});

test("detectUserLang keeps Hebrew or Russian when English tech terms or URLs are mixed in", () => {
  assert.equal(
    detectUserLang("תבדוק לי Docker Compose ב-Firebase https://ki-ra.me/he/"),
    "he",
  );
  assert.equal(
    detectUserLang("проверь `docker compose up -d` и Firebase Hosting"),
    "ru",
  );
  assert.equal(detectUserLang("Check https://ki-ra.me/he/ status"), "en");
});

test("detectUserLang detects major Latin-script European languages", () => {
  assert.equal(detectUserLang("Hola, ¿puedes revisar mi correo?"), "es");
  assert.equal(
    detectUserLang("Bonjour, pouvez-vous vérifier mes emails merci"),
    "fr",
  );
  assert.equal(detectUserLang("Hallo, kannst du mir heute helfen?"), "de");
  assert.equal(detectUserLang("Olá, você pode verificar isso hoje?"), "pt");
  assert.equal(
    detectUserLang("Merhaba, bugün nasıl yardımcı olabilirsin?"),
    "tr",
  );
  assert.equal(detectUserLang("Cześć, czy możesz mi dzisiaj pomóc?"), "pl");
});

test("detectUserLang returns undefined for emojis, numbers, commands, and bare URLs", () => {
  assert.equal(detectUserLang("👍🔥"), undefined);
  assert.equal(detectUserLang("12345"), undefined);
  assert.equal(detectUserLang("/menu"), undefined);
  assert.equal(detectUserLang("https://ki-ra.me/he/"), undefined);
  assert.equal(detectUserLang(""), undefined);
});

test("thinkingLabel and widgetLabel return localized text per detected language", () => {
  assert.equal(thinkingLabel("he"), "חושבת…");
  assert.equal(widgetLabel("he"), "ווידג׳ט…");
  assert.equal(thinkingLabel("en"), "Thinking…");
  assert.equal(widgetLabel("en"), "Widget…");
  assert.equal(thinkingLabel("ru"), "Думаю…");
  assert.equal(widgetLabel("ru"), "Виджет…");
  assert.equal(thinkingLabel("es"), "Pensando…");
  assert.equal(thinkingLabel("de"), "Denke nach…");
});
