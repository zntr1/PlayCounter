import { afterEach, describe, expect, it } from "vitest";
import { resolveLanguage } from "./appLanguages";
import {
  appLanguage,
  appLocale,
  applyFormats,
  applyLanguage,
  formatNumericDate,
  formatNumericDateTime,
  formatRegions,
  formattingLocale,
  getT,
  isLanguageLoaded,
  setSystemDatePattern,
} from "./i18n";

afterEach(async () => {
  setSystemDatePattern(null);
  applyFormats(null, "auto");
  await applyLanguage("en");
});

describe("language selection", () => {
  it.each([
    ["pt-BR", "pt-BR"],
    ["pt-PT", "pt-BR"],
    ["es-MX", "es"],
    ["es-ES", "es"],
    ["zh-CN", "zh-CN"],
    ["zh-SG", "zh-CN"],
    ["zh-Hans", "zh-CN"],
    ["zh-Hans-TW", "zh-CN"],
    ["zh", "zh-CN"],
    ["fr-FR", "fr"],
    ["fr-CA", "fr"],
    ["pl-PL", "pl"],
    ["ru-RU", "ru"],
  ])("resolves system locale %s to %s", (locale, language) => {
    expect(resolveLanguage("system", [locale])).toBe(language);
  });

  it.each(["zh-TW", "zh-HK", "zh-MO", "zh-Hant", "zh-Hant-CN"])(
    "continues to the next preferred language for %s",
    (locale) => {
      expect(resolveLanguage("system", [locale, "es-MX"])).toBe("es");
      expect(resolveLanguage("system", [locale])).toBe("en");
    },
  );

  it("honors a saved choice over the system language", () => {
    expect(resolveLanguage("pt-BR", ["de-DE"])).toBe("pt-BR");
    expect(resolveLanguage("zh-CN", ["zh-TW"])).toBe("zh-CN");
  });

  it("keeps regional language choices in date and number formatting", () => {
    expect(formattingLocale("pt-BR", "pt-PT")).toBe("pt-BR");
    expect(formattingLocale("zh-CN", "zh-TW")).toBe("zh-CN");
    expect(formattingLocale("es", "es-MX")).toBe("es-MX");
    expect(formattingLocale("en", "de-DE")).toBe("en-DE");
  });
});

describe("registered translations", () => {
  it("loads only requested locales on demand", () => {
    expect(isLanguageLoaded("en")).toBe(true);
    expect(isLanguageLoaded("ru")).toBe(false);
  });

  it("keeps the latest language when switches overlap", async () => {
    const first = applyLanguage("pl");
    const second = applyLanguage("fr");
    await Promise.all([first, second]);
    expect(appLanguage()).toBe("fr");
    expect(getT("shell")("My Games")).toBe("Mes jeux");
  });

  it.each([
    ["pt-BR", "Meus jogos"],
    ["zh-CN", "我的游戏"],
    ["es", "Mis juegos"],
    ["fr", "Mes jeux"],
    ["pl", "Moje gry"],
    ["ru", "Мои игры"],
  ] as const)("switches the app to %s", async (language, label) => {
    await applyLanguage(language);
    expect(appLanguage()).toBe(language);
    expect(getT("shell")("My Games")).toBe(label);
  });

  it("uses Brazilian Portuguese singular, plural and million forms", async () => {
    await applyLanguage("pt-BR");
    const t = getT("common");
    expect(t("{{count}} sessions", { count: 1 })).toBe("1 sessão");
    expect(t("{{count}} sessions", { count: 2 })).toBe("2 sessões");
    expect(t("{{count}} sessions", { count: 1_000_000 })).toBe(
      "1000000 sessões",
    );
    expect(appLocale()).toBe("pt-BR");
  });

  it("uses Spanish singular, plural and million forms", async () => {
    await applyLanguage("es");
    const t = getT("common");
    expect(t("{{count}} sessions", { count: 1 })).toBe("1 sesión");
    expect(t("{{count}} sessions", { count: 2 })).toBe("2 sesiones");
    expect(t("{{count}} sessions", { count: 1_000_000 })).toBe(
      "1000000 sesiones",
    );
  });

  it("uses the Chinese form for every count and retains interpolation", async () => {
    await applyLanguage("zh-CN");
    const t = getT("common");
    for (const count of [0, 1, 2, 1_000_000]) {
      expect(t("{{count}} sessions", { count })).toBe(`${count} 次游玩`);
    }
    expect(
      getT("native")("Could not open Epic Games: {{error}}", {
        error: "test error",
      }),
    ).toContain("test error");
    expect(appLocale()).toBe("zh-CN");
  });

  it.each([
    ["ru", ["1 сессия", "2 сессии", "5 сессий", "21 сессия", "1000000 сессий"]],
    ["pl", ["1 sesja", "2 sesje", "5 sesji", "21 sesji", "1000000 sesji"]],
  ] as const)(
    "uses the %s one, few and many forms",
    async (language, expected) => {
      await applyLanguage(language);
      const t = getT("common");
      expect(
        [1, 2, 5, 21, 1_000_000].map((count) =>
          t("{{count}} sessions", { count }),
        ),
      ).toEqual(expected);
    },
  );
});

describe("format region and clock, regardless of language", () => {
  // Saturday, 7 November 2026, 21:14.
  const sample = new Date(2026, 10, 7, 21, 14);
  const show = () =>
    [
      sample.toLocaleDateString(appLocale(), {
        weekday: "short",
        month: "short",
        day: "numeric",
      }),
      sample.toLocaleTimeString(appLocale(), {
        hour: "numeric",
        minute: "2-digit",
      }),
      (1234.5).toLocaleString(appLocale()),
    ].join(" · ");

  it("writes dates and numbers the way the picked country does, in the app's language", async () => {
    await applyLanguage("en");
    applyFormats("DE", "auto");
    expect(appLocale()).toBe("en-DE");
    expect(show()).toBe("Sat, 7 Nov · 21:14 · 1.234,5");
    applyFormats("US", "auto");
    expect(show()).toMatch(/^Sat, Nov 7 · 9:14\sPM · 1,234\.5$/);
  });

  it("switches between 24-hour and 12-hour times in every language", async () => {
    await applyLanguage("de");
    applyFormats(null, "12h");
    expect(show()).toMatch(/9:14\sPM/);
    await applyLanguage("en");
    applyFormats("US", "24h");
    expect(show()).toContain("21:14");
    // Switching the language keeps the clock.
    await applyLanguage("fr");
    expect(show()).toContain("21:14");
    applyFormats(null, "12h");
    expect(show()).toMatch(/9:14\sPM/);
  });

  it("falls back to automatic when the language has no such country", () => {
    // Windows' engine knows no German written the American way.
    expect(
      formattingLocale("de", "en-US", { region: "US", clock: "auto" }),
    ).toBe(formattingLocale("de", "en-US"));
    expect(
      formattingLocale("en", "de-DE", { region: "US", clock: "auto" }),
    ).toBe("en-US");
  });

  it("offers only the countries a language can write dates for", () => {
    expect(formatRegions("de")).toEqual(
      expect.arrayContaining(["DE", "AT", "CH"]),
    );
    expect(formatRegions("de")).not.toContain("US");
    expect(formatRegions("en")).toEqual(
      expect.arrayContaining(["US", "GB", "DE", "AU", "CA"]),
    );
    expect(formatRegions("pt-BR")).toEqual(
      expect.arrayContaining(["BR", "PT"]),
    );
    // Simplified Chinese never gets Traditional characters in its dates.
    expect(formatRegions("zh-CN")).toContain("CN");
    expect(formatRegions("zh-CN")).not.toContain("TW");
    expect(formatRegions("zh-CN")).not.toContain("HK");
  });
});

describe("dates in numbers", () => {
  // Saturday, 7 November 2026, 21:14.
  const sample = new Date(2026, 10, 7, 21, 14);

  it.each([
    ["en", "DE", "07.11.2026"],
    ["en", "US", "11/07/2026"],
    ["en", "GB", "07/11/2026"],
    ["en", "SE", "2026-11-07"],
    ["en", "AT", "07.11.2026"],
    ["de", "CH", "07.11.2026"],
    ["pt-BR", "PT", "07/11/2026"],
  ] as const)(
    "writes them like the picked country, not like the app language: %s + %s = %s",
    async (language, region, expected) => {
      await applyLanguage(language);
      applyFormats(region, "auto");
      expect(formatNumericDate(sample)).toBe(expected);
    },
  );

  it("follows the computer's own date format when the region is automatic", async () => {
    await applyLanguage("en");
    setSystemDatePattern("dd.MM.yyyy");
    expect(formatNumericDate(sample)).toBe("07.11.2026");
    setSystemDatePattern("M/d/yyyy");
    expect(formatNumericDate(sample)).toBe("11/7/2026");
    setSystemDatePattern("yyyy-MM-dd");
    expect(formatNumericDate(sample)).toBe("2026-11-07");
    setSystemDatePattern("d. M. yy");
    expect(formatNumericDate(sample)).toBe("7. 11. 26");
    setSystemDatePattern("dd'/'MM'/'yyyy");
    expect(formatNumericDate(sample)).toBe("07/11/2026");
  });

  it("lets a picked country win over the computer's format", () => {
    setSystemDatePattern("dd.MM.yyyy");
    applyFormats("US", "auto");
    expect(formatNumericDate(sample)).toBe("11/07/2026");
  });

  it("ignores a computer format with words and uses the computer's country", () => {
    const byCountry = formatNumericDate(sample);
    setSystemDatePattern("dddd, d MMMM yyyy");
    expect(formatNumericDate(sample)).toBe(byCountry);
    expect(byCountry).toMatch(/^[\d./ -]+$/);
  });

  it("treats a country the language can't take as automatic, like the Settings menu shows", async () => {
    setSystemDatePattern("dd.MM.yyyy");
    await applyLanguage("de");
    applyFormats("US", "auto");
    expect(formatNumericDate(sample)).toBe("07.11.2026");
  });

  it("puts the time after the date, with the clock setting", () => {
    setSystemDatePattern("dd.MM.yyyy");
    applyFormats(null, "24h");
    expect(formatNumericDateTime(sample)).toBe("07.11.2026 21:14:00");
    applyFormats(null, "12h");
    // English in the US writes PM, English in Germany pm.
    expect(formatNumericDateTime(sample)).toMatch(
      /^07\.11\.2026 9:14:00\spm$/i,
    );
  });
});
