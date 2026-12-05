import type { ClockFormat } from "@playcounter/shared";
import i18next from "i18next";
import { initReactI18next } from "react-i18next";
import enAccounts from "./locales/en/accounts.json";
import enAchievements from "./locales/en/achievements.json";
import enCommon from "./locales/en/common.json";
import enDialogs from "./locales/en/dialogs.json";
import enDiscovered from "./locales/en/discovered.json";
import enEmulators from "./locales/en/emulators.json";
import enGames from "./locales/en/games.json";
import enHistory from "./locales/en/history.json";
import enIgdb from "./locales/en/igdb.json";
import enImport from "./locales/en/import.json";
import enMyGames from "./locales/en/myGames.json";
import enNative from "./locales/en/native.json";
import enNowPlaying from "./locales/en/nowPlaying.json";
import enOverlays from "./locales/en/overlays.json";
import enSettings from "./locales/en/settings.json";
import enShell from "./locales/en/shell.json";
import enSoftware from "./locales/en/software.json";
import enMemoryLane from "./locales/en/memoryLane.json";
import enConsole from "./locales/en/console.json";
import enTour from "./locales/en/tour.json";
import enTracker from "./locales/en/tracker.json";
import enWeb from "./locales/en/web.json";
import deAccounts from "./locales/de/accounts.json";
import deAchievements from "./locales/de/achievements.json";
import deCommon from "./locales/de/common.json";
import deDialogs from "./locales/de/dialogs.json";
import deDiscovered from "./locales/de/discovered.json";
import deEmulators from "./locales/de/emulators.json";
import deGames from "./locales/de/games.json";
import deHistory from "./locales/de/history.json";
import deIgdb from "./locales/de/igdb.json";
import deImport from "./locales/de/import.json";
import deMyGames from "./locales/de/myGames.json";
import deNative from "./locales/de/native.json";
import deNowPlaying from "./locales/de/nowPlaying.json";
import deOverlays from "./locales/de/overlays.json";
import deSettings from "./locales/de/settings.json";
import deShell from "./locales/de/shell.json";
import deSoftware from "./locales/de/software.json";
import deMemoryLane from "./locales/de/memoryLane.json";
import deConsole from "./locales/de/console.json";
import deTour from "./locales/de/tour.json";
import deTracker from "./locales/de/tracker.json";
import deWeb from "./locales/de/web.json";
import ptBRAccounts from "./locales/pt-BR/accounts.json";
import ptBRAchievements from "./locales/pt-BR/achievements.json";
import ptBRCommon from "./locales/pt-BR/common.json";
import ptBRDialogs from "./locales/pt-BR/dialogs.json";
import ptBRDiscovered from "./locales/pt-BR/discovered.json";
import ptBREmulators from "./locales/pt-BR/emulators.json";
import ptBRGames from "./locales/pt-BR/games.json";
import ptBRHistory from "./locales/pt-BR/history.json";
import ptBRIgdb from "./locales/pt-BR/igdb.json";
import ptBRImport from "./locales/pt-BR/import.json";
import ptBRMyGames from "./locales/pt-BR/myGames.json";
import ptBRNative from "./locales/pt-BR/native.json";
import ptBRNowPlaying from "./locales/pt-BR/nowPlaying.json";
import ptBROverlays from "./locales/pt-BR/overlays.json";
import ptBRSettings from "./locales/pt-BR/settings.json";
import ptBRShell from "./locales/pt-BR/shell.json";
import ptBRSoftware from "./locales/pt-BR/software.json";
import ptBRMemoryLane from "./locales/pt-BR/memoryLane.json";
import ptBRConsole from "./locales/pt-BR/console.json";
import ptBRTour from "./locales/pt-BR/tour.json";
import ptBRTracker from "./locales/pt-BR/tracker.json";
import ptBRWeb from "./locales/pt-BR/web.json";
import zhCNAccounts from "./locales/zh-CN/accounts.json";
import zhCNAchievements from "./locales/zh-CN/achievements.json";
import zhCNCommon from "./locales/zh-CN/common.json";
import zhCNDialogs from "./locales/zh-CN/dialogs.json";
import zhCNDiscovered from "./locales/zh-CN/discovered.json";
import zhCNEmulators from "./locales/zh-CN/emulators.json";
import zhCNGames from "./locales/zh-CN/games.json";
import zhCNHistory from "./locales/zh-CN/history.json";
import zhCNIgdb from "./locales/zh-CN/igdb.json";
import zhCNImport from "./locales/zh-CN/import.json";
import zhCNMyGames from "./locales/zh-CN/myGames.json";
import zhCNNative from "./locales/zh-CN/native.json";
import zhCNNowPlaying from "./locales/zh-CN/nowPlaying.json";
import zhCNOverlays from "./locales/zh-CN/overlays.json";
import zhCNSettings from "./locales/zh-CN/settings.json";
import zhCNShell from "./locales/zh-CN/shell.json";
import zhCNSoftware from "./locales/zh-CN/software.json";
import zhCNMemoryLane from "./locales/zh-CN/memoryLane.json";
import zhCNConsole from "./locales/zh-CN/console.json";
import zhCNTour from "./locales/zh-CN/tour.json";
import zhCNTracker from "./locales/zh-CN/tracker.json";
import zhCNWeb from "./locales/zh-CN/web.json";
import esAccounts from "./locales/es/accounts.json";
import esAchievements from "./locales/es/achievements.json";
import esCommon from "./locales/es/common.json";
import esDialogs from "./locales/es/dialogs.json";
import esDiscovered from "./locales/es/discovered.json";
import esEmulators from "./locales/es/emulators.json";
import esGames from "./locales/es/games.json";
import esHistory from "./locales/es/history.json";
import esIgdb from "./locales/es/igdb.json";
import esImport from "./locales/es/import.json";
import esMyGames from "./locales/es/myGames.json";
import esNative from "./locales/es/native.json";
import esNowPlaying from "./locales/es/nowPlaying.json";
import esOverlays from "./locales/es/overlays.json";
import esSettings from "./locales/es/settings.json";
import esShell from "./locales/es/shell.json";
import esSoftware from "./locales/es/software.json";
import esMemoryLane from "./locales/es/memoryLane.json";
import esConsole from "./locales/es/console.json";
import esTour from "./locales/es/tour.json";
import esTracker from "./locales/es/tracker.json";
import esWeb from "./locales/es/web.json";
import ruAccounts from "./locales/ru/accounts.json";
import ruAchievements from "./locales/ru/achievements.json";
import ruCommon from "./locales/ru/common.json";
import ruDialogs from "./locales/ru/dialogs.json";
import ruDiscovered from "./locales/ru/discovered.json";
import ruEmulators from "./locales/ru/emulators.json";
import ruGames from "./locales/ru/games.json";
import ruHistory from "./locales/ru/history.json";
import ruIgdb from "./locales/ru/igdb.json";
import ruImport from "./locales/ru/import.json";
import ruMyGames from "./locales/ru/myGames.json";
import ruNative from "./locales/ru/native.json";
import ruNowPlaying from "./locales/ru/nowPlaying.json";
import ruOverlays from "./locales/ru/overlays.json";
import ruSettings from "./locales/ru/settings.json";
import ruShell from "./locales/ru/shell.json";
import ruSoftware from "./locales/ru/software.json";
import ruMemoryLane from "./locales/ru/memoryLane.json";
import ruConsole from "./locales/ru/console.json";
import ruTour from "./locales/ru/tour.json";
import ruTracker from "./locales/ru/tracker.json";
import ruWeb from "./locales/ru/web.json";
import plAccounts from "./locales/pl/accounts.json";
import plAchievements from "./locales/pl/achievements.json";
import plCommon from "./locales/pl/common.json";
import plDialogs from "./locales/pl/dialogs.json";
import plDiscovered from "./locales/pl/discovered.json";
import plEmulators from "./locales/pl/emulators.json";
import plGames from "./locales/pl/games.json";
import plHistory from "./locales/pl/history.json";
import plIgdb from "./locales/pl/igdb.json";
import plImport from "./locales/pl/import.json";
import plMyGames from "./locales/pl/myGames.json";
import plNative from "./locales/pl/native.json";
import plNowPlaying from "./locales/pl/nowPlaying.json";
import plOverlays from "./locales/pl/overlays.json";
import plSettings from "./locales/pl/settings.json";
import plShell from "./locales/pl/shell.json";
import plSoftware from "./locales/pl/software.json";
import plMemoryLane from "./locales/pl/memoryLane.json";
import plConsole from "./locales/pl/console.json";
import plTour from "./locales/pl/tour.json";
import plTracker from "./locales/pl/tracker.json";
import plWeb from "./locales/pl/web.json";
import frAccounts from "./locales/fr/accounts.json";
import frAchievements from "./locales/fr/achievements.json";
import frCommon from "./locales/fr/common.json";
import frDialogs from "./locales/fr/dialogs.json";
import frDiscovered from "./locales/fr/discovered.json";
import frEmulators from "./locales/fr/emulators.json";
import frGames from "./locales/fr/games.json";
import frHistory from "./locales/fr/history.json";
import frIgdb from "./locales/fr/igdb.json";
import frImport from "./locales/fr/import.json";
import frMyGames from "./locales/fr/myGames.json";
import frNative from "./locales/fr/native.json";
import frNowPlaying from "./locales/fr/nowPlaying.json";
import frOverlays from "./locales/fr/overlays.json";
import frSettings from "./locales/fr/settings.json";
import frShell from "./locales/fr/shell.json";
import frSoftware from "./locales/fr/software.json";
import frMemoryLane from "./locales/fr/memoryLane.json";
import frConsole from "./locales/fr/console.json";
import frTour from "./locales/fr/tour.json";
import frTracker from "./locales/fr/tracker.json";
import frWeb from "./locales/fr/web.json";
import {
  isAppLanguage,
  resolveLanguage,
  systemLocales,
  type AppLanguage,
} from "./appLanguages";

export {
  APP_LANGUAGES,
  isAppLanguage,
  resolveLanguage,
  type AppLanguage,
} from "./appLanguages";

/* PlayCounter's language. Texts live in src/locales/<language>/<area>.json,
   one file per area. The key is the English text itself, so code reads
   t("Ignore this app?"). English is the source: every language has the same
   keys, and a key a language lacks shows in English. Changing an English
   text changes its key, so every translation of it has to be redone.
   boot.json is the exception: the startup screen reads it directly. */

/** The Settings value: "system" follows the computer's language. */
export type LanguageSetting = "system" | AppLanguage;

/** Each language in its own language, so anyone finds theirs, even in an app
 *  they can't read. */
export const LANGUAGE_NAMES: Record<AppLanguage, string> = {
  en: "English",
  de: "Deutsch",
  "pt-BR": "Português (Brasil)",
  "zh-CN": "中文（简体）",
  es: "Español",
  fr: "Français",
  pl: "Polski",
  ru: "Русский",
};

const resources = {
  en: {
    accounts: enAccounts,
    achievements: enAchievements,
    common: enCommon,
    dialogs: enDialogs,
    discovered: enDiscovered,
    emulators: enEmulators,
    games: enGames,
    history: enHistory,
    igdb: enIgdb,
    import: enImport,
    myGames: enMyGames,
    native: enNative,
    nowPlaying: enNowPlaying,
    overlays: enOverlays,
    settings: enSettings,
    shell: enShell,
    software: enSoftware,
    memoryLane: enMemoryLane,
    console: enConsole,
    tour: enTour,
    tracker: enTracker,
    web: enWeb,
  },
  de: {
    accounts: deAccounts,
    achievements: deAchievements,
    common: deCommon,
    dialogs: deDialogs,
    discovered: deDiscovered,
    emulators: deEmulators,
    games: deGames,
    history: deHistory,
    igdb: deIgdb,
    import: deImport,
    myGames: deMyGames,
    native: deNative,
    nowPlaying: deNowPlaying,
    overlays: deOverlays,
    settings: deSettings,
    shell: deShell,
    software: deSoftware,
    memoryLane: deMemoryLane,
    console: deConsole,
    tour: deTour,
    tracker: deTracker,
    web: deWeb,
  },
  "pt-BR": {
    accounts: ptBRAccounts,
    achievements: ptBRAchievements,
    common: ptBRCommon,
    dialogs: ptBRDialogs,
    discovered: ptBRDiscovered,
    emulators: ptBREmulators,
    games: ptBRGames,
    history: ptBRHistory,
    igdb: ptBRIgdb,
    import: ptBRImport,
    myGames: ptBRMyGames,
    native: ptBRNative,
    nowPlaying: ptBRNowPlaying,
    overlays: ptBROverlays,
    settings: ptBRSettings,
    shell: ptBRShell,
    software: ptBRSoftware,
    memoryLane: ptBRMemoryLane,
    console: ptBRConsole,
    tour: ptBRTour,
    tracker: ptBRTracker,
    web: ptBRWeb,
  },
  "zh-CN": {
    accounts: zhCNAccounts,
    achievements: zhCNAchievements,
    common: zhCNCommon,
    dialogs: zhCNDialogs,
    discovered: zhCNDiscovered,
    emulators: zhCNEmulators,
    games: zhCNGames,
    history: zhCNHistory,
    igdb: zhCNIgdb,
    import: zhCNImport,
    myGames: zhCNMyGames,
    native: zhCNNative,
    nowPlaying: zhCNNowPlaying,
    overlays: zhCNOverlays,
    settings: zhCNSettings,
    shell: zhCNShell,
    software: zhCNSoftware,
    memoryLane: zhCNMemoryLane,
    console: zhCNConsole,
    tour: zhCNTour,
    tracker: zhCNTracker,
    web: zhCNWeb,
  },
  es: {
    accounts: esAccounts,
    achievements: esAchievements,
    common: esCommon,
    dialogs: esDialogs,
    discovered: esDiscovered,
    emulators: esEmulators,
    games: esGames,
    history: esHistory,
    igdb: esIgdb,
    import: esImport,
    myGames: esMyGames,
    native: esNative,
    nowPlaying: esNowPlaying,
    overlays: esOverlays,
    settings: esSettings,
    shell: esShell,
    software: esSoftware,
    memoryLane: esMemoryLane,
    console: esConsole,
    tour: esTour,
    tracker: esTracker,
    web: esWeb,
  },
  ru: {
    accounts: ruAccounts,
    achievements: ruAchievements,
    common: ruCommon,
    dialogs: ruDialogs,
    discovered: ruDiscovered,
    emulators: ruEmulators,
    games: ruGames,
    history: ruHistory,
    igdb: ruIgdb,
    import: ruImport,
    myGames: ruMyGames,
    native: ruNative,
    nowPlaying: ruNowPlaying,
    overlays: ruOverlays,
    settings: ruSettings,
    shell: ruShell,
    software: ruSoftware,
    memoryLane: ruMemoryLane,
    console: ruConsole,
    tour: ruTour,
    tracker: ruTracker,
    web: ruWeb,
  },
  pl: {
    accounts: plAccounts,
    achievements: plAchievements,
    common: plCommon,
    dialogs: plDialogs,
    discovered: plDiscovered,
    emulators: plEmulators,
    games: plGames,
    history: plHistory,
    igdb: plIgdb,
    import: plImport,
    myGames: plMyGames,
    native: plNative,
    nowPlaying: plNowPlaying,
    overlays: plOverlays,
    settings: plSettings,
    shell: plShell,
    software: plSoftware,
    memoryLane: plMemoryLane,
    console: plConsole,
    tour: plTour,
    tracker: plTracker,
    web: plWeb,
  },
  fr: {
    accounts: frAccounts,
    achievements: frAchievements,
    common: frCommon,
    dialogs: frDialogs,
    discovered: frDiscovered,
    emulators: frEmulators,
    games: frGames,
    history: frHistory,
    igdb: frIgdb,
    import: frImport,
    myGames: frMyGames,
    native: frNative,
    nowPlaying: frNowPlaying,
    overlays: frOverlays,
    settings: frSettings,
    shell: frShell,
    software: frSoftware,
    memoryLane: frMemoryLane,
    console: frConsole,
    tour: frTour,
    tracker: frTracker,
    web: frWeb,
  },
};

type Namespace = keyof (typeof resources)["en"];

declare module "i18next" {
  interface CustomTypeOptions {
    defaultNS: "settings";
    keySeparator: false;
    nsSeparator: false;
    resources: (typeof resources)["en"];
  }
}

void i18next.use(initReactI18next).init({
  resources,
  lng: "en",
  fallbackLng: "en",
  defaultNS: "settings",
  // Keys are English sentences: dots and colons are part of the key.
  keySeparator: false,
  nsSeparator: false,
  // React escapes text when it renders it.
  interpolation: { escapeValue: false },
  // Every text ships with the app, so the first render already has them.
  initAsync: false,
});

// {{count, number}} in a text formats like the rest of the app.
i18next.services.formatter?.add("number", (value, _language, options) =>
  Number(value).toLocaleString(appLocale(), options),
);

/** The text function for one area's file, e.g. `const t = getT("myGames")`
 *  at the top of a module. It reads the current language on every call. */
export function getT<N extends Namespace>(namespace: N) {
  return i18next.getFixedT(null, namespace);
}

/** The Format region and Clock settings: a country (ISO code) whose way of
 *  writing dates and numbers to use, and 24-hour or 12-hour times. */
export type FormatPreferences = { region: string | null; clock: ClockFormat };

const AUTOMATIC_FORMATS: FormatPreferences = { region: null, clock: "auto" };
let formats = AUTOMATIC_FORMATS;
let currentLocale = formattingLocale("en", systemLocales()[0]);

/** Locale for dates and numbers. Pass it to every toLocale…() and Intl call so
 *  they follow PlayCounter's language and format settings, not the
 *  computer's. */
export function appLocale() {
  return currentLocale;
}

let systemDatePattern: ((date: Date) => string) | null = null;

/** The computer's own short date format, e.g. "dd.MM.yyyy" from Windows.
 *  Automatic dates in numbers use it. One with words (month or weekday
 *  names) is ignored: the computer's country decides then. */
export function setSystemDatePattern(pattern: string | null | undefined) {
  systemDatePattern = pattern ? readDatePattern(pattern) : null;
}

const NUMERIC_DATE = {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
} as const;

/** A date in numbers, the way the format region's country writes it in its
 *  own language: 07.11.2026 for Germany, 11/07/2026 for the US, 2026-11-07
 *  for Sweden, whatever language the texts are in. Automatic follows the
 *  computer's own date format. */
export function formatNumericDate(value: Date | number | string) {
  const date = value instanceof Date ? value : new Date(value);
  // A country the language can't take counts as Automatic, as Settings shows.
  const region =
    formats.region && formatRegions(appLanguage()).includes(formats.region)
      ? formats.region
      : null;
  if (region)
    return date.toLocaleDateString(countryLocale(region), NUMERIC_DATE);
  if (systemDatePattern) return systemDatePattern(date);
  const system = systemLocales()[0];
  let systemRegion: string | undefined;
  try {
    systemRegion = system ? new Intl.Locale(system).region : undefined;
  } catch {
    systemRegion = undefined;
  }
  return date.toLocaleDateString(
    systemRegion ? countryLocale(systemRegion) : appLocale(),
    NUMERIC_DATE,
  );
}

/** The same, with the time of day after it: "07.11.2026 21:14:00". */
export function formatNumericDateTime(value: Date | number | string) {
  const date = value instanceof Date ? value : new Date(value);
  return `${formatNumericDate(date)} ${date.toLocaleTimeString(appLocale())}`;
}

/** The country's main language with the country, in Latin digits: "DE" is
 *  de-DE, "CH" de-CH, "CA" en-CA. */
function countryLocale(region: string) {
  try {
    const own = new Intl.Locale(`und-${region}`).maximize();
    return `${own.language}-${region}-u-nu-latn`;
  } catch {
    return appLocale();
  }
}

const pad = (value: number) => String(value).padStart(2, "0");

// Windows' date pictures that are pure numbers. Words (ddd, MMM) and eras (g)
// make a pattern unreadable here.
const DATE_PARTS: Record<string, (date: Date) => string> = {
  d: (date) => String(date.getDate()),
  dd: (date) => pad(date.getDate()),
  M: (date) => String(date.getMonth() + 1),
  MM: (date) => pad(date.getMonth() + 1),
  y: (date) => String(date.getFullYear() % 100),
  yy: (date) => pad(date.getFullYear() % 100),
  yyyy: (date) => String(date.getFullYear()),
  yyyyy: (date) => String(date.getFullYear()).padStart(5, "0"),
};

function readDatePattern(pattern: string) {
  const parts: Array<string | ((date: Date) => string)> = [];
  for (let index = 0; index < pattern.length; ) {
    const char = pattern[index];
    if (char === "'") {
      const end = pattern.indexOf("'", index + 1);
      if (end < 0) return null;
      parts.push(pattern.slice(index + 1, end));
      index = end + 1;
    } else if (/[A-Za-z]/.test(char)) {
      let length = 1;
      while (pattern[index + length] === char) length += 1;
      const part = DATE_PARTS[char.repeat(length)];
      if (!part) return null;
      parts.push(part);
      index += length;
    } else {
      parts.push(char);
      index += 1;
    }
  }
  if (!parts.some((part) => typeof part === "function")) return null;
  return (date: Date) =>
    parts
      .map((part) => (typeof part === "string" ? part : part(date)))
      .join("");
}

/** Switches date, time and number formats to the Format region and Clock
 *  settings, keeping the language. */
export function applyFormats(
  region: string | null | undefined,
  clock: ClockFormat | undefined,
) {
  formats = { region: region ?? null, clock: clock ?? "auto" };
  currentLocale = formattingLocale(appLanguage(), systemLocales()[0], formats);
}

/** The language the app's texts are in right now. */
export function appLanguage(): AppLanguage {
  return isAppLanguage(i18next.language) ? i18next.language : "en";
}

/** The language "system" stands for on this computer. */
export function systemLanguage() {
  return resolveLanguage("system", systemLocales());
}

/** The locale dates and numbers use. A picked format region wins when the
 *  language can be written that way (English + Germany = en-DE: English
 *  words, day first, a 24-hour clock and 1.234,5); otherwise the app language
 *  takes the computer's region. A picked clock overrides the region's. */
export function formattingLocale(
  language: AppLanguage,
  systemLocale: string | undefined,
  preferences: FormatPreferences = AUTOMATIC_FORMATS,
) {
  const picked = preferences.region
    ? regionLocale(language, preferences.region)
    : null;
  return withClock(
    picked ?? automaticLocale(language, systemLocale),
    preferences.clock,
  );
}

function regionLocale(language: AppLanguage, region: string) {
  return formatRegions(language).includes(region)
    ? `${new Intl.Locale(language).language}-${region}`
    : null;
}

function withClock(locale: string, clock: ClockFormat) {
  if (clock === "auto") return locale;
  try {
    return new Intl.Locale(locale, {
      hourCycle: clock === "12h" ? "h12" : "h23",
    }).toString();
  } catch {
    return locale;
  }
}

// ISO 3166 country codes. Intl can't list regions, so they are spelled out.
const REGION_CODES =
  "AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW".split(
    " ",
  );
const regionsByLanguage = new Map<AppLanguage, string[]>();

/** The countries whose way of writing dates and numbers this language can
 *  take, as ISO codes. The browser engine knows only some pairs: English
 *  goes with most countries, German with Germany, Austria and Switzerland.
 *  Same script only, so Simplified Chinese never gets Traditional dates. */
export function formatRegions(language: AppLanguage) {
  const known = regionsByLanguage.get(language);
  if (known) return known;
  let regions: string[] = [];
  try {
    const base = new Intl.Locale(language);
    const script = base.maximize().script;
    regions = REGION_CODES.filter((region) => {
      const tag = `${base.language}-${region}`;
      try {
        return (
          new Intl.DateTimeFormat(tag).resolvedOptions().locale === tag &&
          new Intl.Locale(tag).maximize().script === script
        );
      } catch {
        return false;
      }
    });
  } catch {
    regions = [];
  }
  regionsByLanguage.set(language, regions);
  return regions;
}

/** The app language with the computer's region: English on a German PC is
 *  en-DE. Languages with an explicit region keep it, e.g. Brazilian
 *  Portuguese. */
function automaticLocale(
  language: AppLanguage,
  systemLocale: string | undefined,
) {
  if (!systemLocale) return language;
  try {
    const app = new Intl.Locale(language);
    const system = new Intl.Locale(systemLocale);
    if (app.region) return language;
    if (system.language === app.language) return system.toString();
    if (!system.region) return language;
    const mixed = `${app.language}-${system.region}`;
    return new Intl.DateTimeFormat(mixed).resolvedOptions().locale === mixed
      ? mixed
      : language;
  } catch {
    return language;
  }
}

/** Monday to Sunday in the app's language: "Mon" or "Monday". */
export function weekdayNames(width: "short" | "long") {
  // 1 January 2024 was a Monday.
  return Array.from({ length: 7 }, (_, day) =>
    new Date(2024, 0, 1 + day).toLocaleDateString(appLocale(), {
      weekday: width,
    }),
  );
}

/** Switches texts, date and number formats and <html lang> to the setting. */
export function applyLanguage(setting: string | undefined) {
  const locales = systemLocales();
  const language = resolveLanguage(setting, locales);
  currentLocale = formattingLocale(language, locales[0], formats);
  if (typeof document !== "undefined") {
    document.documentElement.lang = language;
  }
  if (i18next.language !== language) void i18next.changeLanguage(language);
}
