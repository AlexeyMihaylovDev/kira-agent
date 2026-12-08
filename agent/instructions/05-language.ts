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
      ? "Reply in English by default. Match the language of the user's latest typed or spoken message — for BOTH short intermediate status updates before tool calls AND your final reply (never write status lines in Russian or another language when the user writes in English, Hebrew, etc.). Do NOT switch your reply language just because text inside an attached photo, screenshot, or document is in another language; if the user sends only an image/file without text in another language, reply in English."
      : "Отвечай по-русски по умолчанию. Подстраивайся под язык последнего текстового или голосового сообщения пользователя — и в коротких промежуточных статусах перед вызовом инструментов, и в финальном ответе (не пиши промежуточные статусы по-русски, если пользователь пишет на иврите, английском или другом языке). НЕ переключай язык ответа только из-за языка текста внутри присланного фото, скриншота или документа: если пользователь прислал только картинку/файл без текста на другом языке — отвечай по-русски.";
  return `## Язык / Language\n${rule}`;
}

export default defineDynamic({
  events: {
    // turn.started — перечитывается каждый турн, чтобы смена языка в /menu применялась
    // со следующего сообщения без рестарта.
    "turn.started": () => defineInstructions({ markdown: languageMarkdown() }),
  },
});
