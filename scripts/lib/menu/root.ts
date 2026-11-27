// Корневой экран /menu: одна rich-карта — заголовок, затем строка с кнопкой на каждый
// раздел. Пояснения к рядам убраны по решению владельца 2026-09-22: экран — только
// заголовок и кнопки. Все кнопки несут либо навигацию (o-верб к под-экрану), либо
// хендофф (mdl/thk), либо закрытие (r:x) — их целиком обрабатывает движок, поэтому on()
// тут пустой.
//
// Правило репо: ни одной module-level const с переведённой строкой — все подписи собираются
// в render() через ctx.tr, иначе язык замёрзнет до рестарта.
import { button, type RichButtonStyle } from "../telegram-buttons.ts";
import { menuStyle } from "../telegram-buttons.ts";

interface RootContext {
  tr: (english: string, russian: string) => string;
}

type RootState = Record<string, unknown>;

export default {
  parent: null,
  render(_state: RootState, ctx: RootContext) {
    const T = ctx.tr;
    const item = (label: string, data: string, style?: RichButtonStyle) =>
      button(label, data, style);
    const text = [
      `# ${T("⚙️ Settings", "⚙️ Настройки")}`,
      item(T("🧠 Model", "🧠 Модель"), "kira_menu:mdl"),
      item(T("🤔 Thinking", "🤔 Размышления"), "kira_menu:thk"),
      item(T("🔍 Search", "🔍 Поиск"), "kira_menu:srch:o"),
      item(T("💬 Rich replies", "💬 Богатые ответы"), "kira_menu:rich:o"),
      item(T("🎤 Voice", "🎤 Голос"), "kira_menu:voice:o"),
      item(T("🌐 Language", "🌐 Язык"), "kira_menu:lang:o"),
      item(T("🎭 Character", "🎭 Характер"), "kira_menu:chr:o"),
      item(T("💾 Memory", "💾 Память"), "kira_menu:core:o"),
      item(T("📡 Userbot", "📡 Userbot"), "kira_menu:ub:o"),
      item(T("🔗 Google", "🔗 Google"), "kira_menu:gws:o"),
      item(T("⏰ Timers", "⏰ Кроны"), "kira_menu:cron:o"),
      item(T("🔔 Notices", "🔔 Уведомления"), "kira_menu:ntc:o"),
      item(T("🧩 Skills", "🧩 Скиллы"), "kira_menu:sk:o"),
      item(T("📊 Status", "📊 Статус"), "kira_menu:st:o"),
      item(T("🔀 New messages", "🔀 Новые сообщения"), "kira_menu:turn:o"),
      item(T("🛠 Maintenance", "🛠 Обслуживание"), "kira_menu:svc:o"),
      // Новое (rich) меню носит внизу выход в старое: кому не зашло, вернётся одним тапом.
      ...(menuStyle() === "rich"
        ? [
            item(
              T("◀︎ Classic menu", "◀︎ Старое меню"),
              "kira_menu:svc:menu:classic",
            ),
          ]
        : []),
      item(T("✖ Close", "✖ Закрыть"), "kira_menu:r:x", "danger"),
    ];
    return { text: text.join("\n\n") };
  },
  on(...args: unknown[]) {
    void args;
  },
};
