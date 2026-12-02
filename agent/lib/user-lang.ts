// Detects the language of the user's latest message so temporary Telegram draft
// indicators ("Thinking…", "Widget…") match the language the user actually writes in,
// regardless of the global AGENT_LANGUAGE setting.
import { getLang } from "./i18n.ts";

export type StatusLang =
  | "en"
  | "ru"
  | "he"
  | "uk"
  | "ar"
  | "es"
  | "fr"
  | "de"
  | "it"
  | "pt"
  | "tr"
  | "pl"
  | "zh"
  | "ja"
  | "ko"
  | "el"
  | "ka";

const STATUS_LABELS: Record<
  StatusLang,
  { readonly thinking: string; readonly widget: string }
> = {
  en: { thinking: "Thinking…", widget: "Widget…" },
  ru: { thinking: "Думаю…", widget: "Виджет…" },
  he: { thinking: "חושבת…", widget: "ווידג׳ט…" },
  uk: { thinking: "Думаю…", widget: "Віджет…" },
  ar: { thinking: "أفكر…", widget: "أداة…" },
  es: { thinking: "Pensando…", widget: "Widget…" },
  fr: { thinking: "Réflexion…", widget: "Widget…" },
  de: { thinking: "Denke nach…", widget: "Widget…" },
  it: { thinking: "Sto pensando…", widget: "Widget…" },
  pt: { thinking: "Pensando…", widget: "Widget…" },
  tr: { thinking: "Düşünüyorum…", widget: "Widget…" },
  pl: { thinking: "Myślę…", widget: "Widget…" },
  zh: { thinking: "思考中…", widget: "组件…" },
  ja: { thinking: "考えています…", widget: "ウィジェット…" },
  ko: { thinking: "생각 중…", widget: "위젯…" },
  el: { thinking: "Σκέφτομαι…", widget: "Widget…" },
  ka: { thinking: "ვფიქრობ…", widget: "Widget…" },
};

export function isStatusLang(value: unknown): value is StatusLang {
  return typeof value === "string" && value in STATUS_LABELS;
}

function stripNoise(raw: string): string {
  return raw
    .replace(/```[\s\S]*?```/gu, " ")
    .replace(/`[^`]*`/gu, " ")
    .replace(/https?:\/\/\S+/giu, " ")
    .replace(/(^|\s)[/@][A-Za-z0-9_]+/gu, " ")
    .replace(/\[[^\]]{1,40}\]/gu, " ")
    .trim();
}

function countMatches(text: string, re: RegExp): number {
  return text.match(re)?.length ?? 0;
}

const LATIN_STOPWORDS: ReadonlyArray<readonly [StatusLang, RegExp]> = [
  [
    "es",
    /\b(?:que|para|por|con|como|pero|hola|gracias|buenos|dias|días|esta|está|esto|quiero|puedes|necesito|ayuda|hacer)\b/giu,
  ],
  [
    "fr",
    /\b(?:bonjour|merci|pour|avec|dans|mais|comme|cette|sont|vous|nous|pouvez|besoin|aide|faire|salut|tout|très)\b/giu,
  ],
  [
    "de",
    /\b(?:hallo|danke|bitte|nicht|und|oder|aber|wie|was|kannst|ich|mein|meine|hilfe|machen|heute|morgen|über)\b/giu,
  ],
  [
    "pt",
    /\b(?:olá|ola|obrigado|obrigada|você|voce|para|como|pode|preciso|ajuda|fazer|tudo|bem|não|nao|hoje)\b/giu,
  ],
  [
    "it",
    /\b(?:ciao|grazie|perché|perche|come|puoi|questo|questa|sono|fare|aiuto|oggi|domani|buongiorno|bene)\b/giu,
  ],
  [
    "tr",
    /\b(?:merhaba|teşekkür|tesekkur|lütfen|lutfen|nasıl|nasil|nedir|için|icin|yardım|yardim|bugün|bugun)\b/giu,
  ],
  [
    "pl",
    /\b(?:cześć|czesc|dziękuję|dziekuje|proszę|prosze|możesz|mozesz|jak|jest|pomoc|dzisiaj|jutro|wszystko)\b/giu,
  ],
];

/**
 * Best-effort language detection from a user message.
 * Returns `undefined` when the message contains no natural-language signal
 * (e.g., pure emojis, numbers, commands, or URLs) so callers can preserve the
 * chat's previously detected language or fall back to `getLang()`.
 */
export function detectUserLang(raw: string): StatusLang | undefined {
  const cleaned = stripNoise(raw);
  if (!cleaned) return undefined;

  const he = countMatches(cleaned, /[\u0590-\u05FF]/gu);
  const cyr = countMatches(cleaned, /[\u0400-\u04FF]/gu);
  const ar = countMatches(cleaned, /[\u0600-\u06FF]/gu);
  const kana = countMatches(cleaned, /[\u3040-\u30FF]/gu);
  const han = countMatches(cleaned, /[\u4E00-\u9FFF]/gu);
  const hangul = countMatches(cleaned, /[\uAC00-\uD7AF]/gu);
  const greek = countMatches(cleaned, /[\u0370-\u03FF]/gu);
  const georgian = countMatches(cleaned, /[\u10A0-\u10FF]/gu);
  const latin = countMatches(cleaned, /[A-Za-zÀ-ÖØ-öø-ÿĀ-ž]/gu);

  // Non-Latin scripts win even when English tech words ("Docker", "Firebase", "Gmail")
  // are mixed into a Hebrew, Russian, Arabic, or CJK sentence.
  const nonLatin: Array<readonly [StatusLang, number]> = [
    ["he", he],
    [
      /[\u0404\u0406\u0407\u0490\u0454\u0456\u0457\u0491]/u.test(cleaned)
        ? "uk"
        : "ru",
      cyr,
    ],
    ["ar", ar],
    ["ja", kana > 0 ? kana + han : 0],
    ["zh", kana === 0 ? han : 0],
    ["ko", hangul],
    ["el", greek],
    ["ka", georgian],
  ];
  nonLatin.sort((a, b) => b[1] - a[1]);
  const [topNonLatin, topCount] = nonLatin[0];
  if (topCount >= 2 || (topCount >= 1 && latin === 0)) return topNonLatin;

  if (latin < 2) return undefined;

  // High-confidence diacritics for Latin-script languages.
  if (/[ğşıİ]/u.test(cleaned)) return "tr";
  if (/[ąćęłńśźżĄĆĘŁŃŚŹŻ]/u.test(cleaned)) return "pl";
  if (/[äöüßÄÖÜ]/u.test(cleaned)) return "de";
  if (/[ñ¿¡]/u.test(cleaned)) return "es";
  if (/[ãõçÃÕ]/u.test(cleaned)) return "pt";

  let bestLatin: StatusLang | undefined;
  let bestScore = 0;
  for (const [lang, pattern] of LATIN_STOPWORDS) {
    const hits = countMatches(cleaned, pattern);
    if (hits > bestScore) {
      bestScore = hits;
      bestLatin = lang;
    }
  }
  if (bestLatin && bestScore >= 2) return bestLatin;

  return "en";
}

export function thinkingLabel(lang?: StatusLang): string {
  const resolved = lang ?? getLang();
  return STATUS_LABELS[resolved].thinking;
}

export function widgetLabel(lang?: StatusLang): string {
  const resolved = lang ?? getLang();
  return STATUS_LABELS[resolved].widget;
}
