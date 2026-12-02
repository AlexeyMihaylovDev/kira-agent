import { defineDynamic, defineInstructions } from "eve/instructions";
import { resolveLang } from "../lib/i18n.ts";

// Язык ответов агента следует за настройкой интерфейса в /menu: кнопка пишет
// data/settings.json на лету, поэтому язык модели пересчитывается КАЖДЫЙ турн, а не
// захватывается на загрузке модуля (иначе замёрзнет до рестарта): resolveLang читает
// файл без кэша, в отличие от getLang. Персона в instructions.md остаётся
// языково-нейтральной — это по-прежнему единственный источник правды о языке вывода.

function languageMarkdown(): string {
  const rule =
    resolveLang() === "en"
      ? "Reply in English by default. Always match the language of the user's latest message — for BOTH short intermediate status updates before tool calls AND your final reply (never write status lines in Russian or another language when the user writes in English, Hebrew, etc.)."
      : "Отвечай по-русски по умолчанию. Если пользователь пишет на другом языке — всегда подстраивайся под язык его последнего сообщения, включая короткие промежуточные статусы перед вызовом инструментов и финальный ответ (не пиши промежуточные статусы по-русски, если пользователь пишет на иврите, английском или другом языке).";
  return `## Язык / Language\n${rule}`;
}

export default defineDynamic({
  events: {
    // turn.started — перечитывается каждый турн, чтобы смена языка в /menu применялась
    // со следующего сообщения без рестарта.
    "turn.started": () => defineInstructions({ markdown: languageMarkdown() }),
  },
});
