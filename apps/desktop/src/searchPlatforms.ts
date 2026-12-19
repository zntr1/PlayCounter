import { isWindowsPcPlatform } from "@playcounter/shared";

export type SearchPlatformTerm = "Mobile" | "Web";

// Hardware and brand names stay as manufacturers/IGDB write them.
const SHORT_PLATFORM_BRANDS: Readonly<Record<string, string>> = {
  "pc (microsoft windows)": "PC",
  mac: "Mac",
  linux: "Linux",
  dos: "DOS",
  playstation: "PS1",
  "playstation 2": "PS2",
  "playstation 3": "PS3",
  "playstation 4": "PS4",
  "playstation 5": "PS5",
  "playstation portable": "PSP",
  "playstation vita": "PS Vita",
  xbox: "Xbox",
  "xbox 360": "Xbox 360",
  "xbox one": "Xbox One",
  "xbox series x|s": "Xbox Series",
  "nintendo switch": "Switch",
  "nintendo switch 2": "Switch 2",
  "nintendo ds": "DS",
  "nintendo dsi": "DSi",
  "nintendo 3ds": "3DS",
  "new nintendo 3ds": "New 3DS",
  "nintendo 64": "N64",
  "nintendo gamecube": "GameCube",
  "nintendo entertainment system": "NES",
  "super nintendo entertainment system": "SNES",
  "game boy": "Game Boy",
  "game boy color": "GBC",
  "game boy advance": "GBA",
  wii: "Wii",
  "wii u": "Wii U",
  "sega mega drive/genesis": "Mega Drive",
  "sega saturn": "Saturn",
  dreamcast: "Dreamcast",
  "sega master system/mark iii": "Master System",
  "sega game gear": "Game Gear",
  android: "Android",
  ios: "iOS",
  "n-gage": "N-Gage",
  "windows phone": "Windows Phone",
  "google stadia": "Stadia",
};

const TRANSLATED_PLATFORM_TERMS: Readonly<Record<string, SearchPlatformTerm>> =
  {
    "legacy mobile device": "Mobile",
    "web browser": "Web",
  };

const listSeparators = new Map<string, string>();

function listSeparator(locale: string): string {
  const cached = listSeparators.get(locale);
  if (cached !== undefined) return cached;
  let separator = ", ";
  try {
    const parts = new Intl.ListFormat(locale, {
      type: "conjunction",
      style: "narrow",
    }).formatToParts(["A", "B", "C"]);
    separator = parts.find((part) => part.type === "literal")?.value ?? ", ";
  } catch {
    separator = ", ";
  }
  listSeparators.set(locale, separator);
  return separator;
}

export type FormatSearchPlatformsOptions = {
  locale?: string;
  translateTerm?: (term: SearchPlatformTerm) => string;
};

export function shortPlatformLabel(
  platform: string,
  translateTerm?: (term: SearchPlatformTerm) => string,
): string {
  const trimmed = platform.trim();
  if (!trimmed) return "";
  const key = trimmed.toLowerCase();
  const term = TRANSLATED_PLATFORM_TERMS[key];
  if (term) return translateTerm ? translateTerm(term) : term;
  return SHORT_PLATFORM_BRANDS[key] ?? trimmed;
}

export type FormattedSearchPlatforms = {
  /** Compact summary with PC first, e.g. "PC, Xbox, +2" or "PC、Xbox、+2". */
  summary: string;
  /** Full IGDB platform names in display order for tooltips. */
  tooltip: string;
  /** True when "PC (Microsoft Windows)" is among the platforms. */
  hasPc: boolean;
};

/**
 * Formats IGDB platform names for search pickers: Windows PC is always listed
 * first, names are shortened, and lists longer than `maxVisible` collapse the
 * remainder into "+N". Returns null when the API supplied no platforms.
 */
export function formatSearchPlatforms(
  platforms: readonly string[] | undefined,
  maxVisible = 2,
  options: FormatSearchPlatformsOptions = {},
): FormattedSearchPlatforms | null {
  if (!platforms || platforms.length === 0) return null;

  const uniqueRaw: string[] = [];
  const seenRaw = new Set<string>();
  for (const entry of platforms) {
    const trimmed = entry.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seenRaw.has(key)) continue;
    seenRaw.add(key);
    uniqueRaw.push(trimmed);
  }
  if (uniqueRaw.length === 0) return null;

  const pcEntries = uniqueRaw.filter(isWindowsPcPlatform);
  const otherEntries = uniqueRaw.filter((entry) => !isWindowsPcPlatform(entry));
  const orderedRaw = [...pcEntries, ...otherEntries];

  const shortLabels: string[] = [];
  const seenShort = new Set<string>();
  for (const raw of orderedRaw) {
    const label = shortPlatformLabel(raw, options.translateTerm);
    if (!label) continue;
    const key = label.toLowerCase();
    if (seenShort.has(key)) continue;
    seenShort.add(key);
    shortLabels.push(label);
  }
  if (shortLabels.length === 0) return null;

  const locale = options.locale || "en";
  const separator = listSeparator(locale);
  const limit = Math.max(1, maxVisible);
  const visible = shortLabels.slice(0, limit);
  const hiddenCount = shortLabels.length - visible.length;
  const parts =
    hiddenCount > 0
      ? [...visible, `+${hiddenCount.toLocaleString(locale)}`]
      : visible;

  return {
    summary: parts.join(separator),
    tooltip: orderedRaw.join(separator),
    hasPc: pcEntries.length > 0,
  };
}

// Suggest a platform only for an unambiguous catalog result. A phone port
// alone says nothing about which version the player owns.
const PHONE_PLATFORMS = new Set([
  "ios",
  "android",
  "windows phone",
  "legacy mobile device",
  "n-gage",
]);
export function mobilePlatformsOnly(platforms?: readonly string[]) {
  return (
    !!platforms?.length &&
    platforms.every((name) => PHONE_PLATFORMS.has(name.trim().toLowerCase()))
  );
}
