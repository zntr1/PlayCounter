/* The words, language and formats the core's texts use. Each app has its own
   way to translate (the desktop app's is i18n.ts), so it names its source at
   the start. The key is the English text itself: without a source, texts are
   in English. */

export type TextValues = Record<string, unknown>;

export type TextSource = {
  /** The text of one area's file in the current language. */
  translate(area: string, key: string, values?: TextValues): string;
  /** The app's language, e.g. "de". */
  language(): string;
  /** The locale for dates and numbers, e.g. "de-DE". */
  locale(): string;
};

function english(key: string, values: TextValues = {}) {
  return key.replace(
    /\{\{\s*(\w+)\s*(?:,\s*(\w+)\s*)?\}\}/g,
    (whole, name: string, format?: string) => {
      const value = values[name];
      if (value === undefined) return whole;
      return format === "number"
        ? Number(value).toLocaleString("en")
        : String(value);
    },
  );
}

const ENGLISH: TextSource = {
  translate: (_area, key, values) => english(key, values),
  language: () => "en",
  locale: () => "en",
};

let source = ENGLISH;

/** Null goes back to English. */
export function setTextSource(next: TextSource | null) {
  source = next ?? ENGLISH;
}

/** The text function for one area's file, e.g. `const t = getT("myGames")`
 *  at the top of a module. It reads the current language on every call. */
export function getT(area: string) {
  return (key: string, values?: TextValues) =>
    source.translate(area, key, values);
}

export function appLanguage() {
  return source.language();
}

/** Pass it to every toLocale…() and Intl call. */
export function appLocale() {
  return source.locale();
}
