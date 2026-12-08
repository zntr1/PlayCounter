import { isWindowsPcPlatform } from "@playcounter/shared";

// i18n-exempt: IGDB platform proper names and hardware abbreviations
const SHORT_PLATFORM_LABELS: Readonly<Record<string, string>> = {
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
  "legacy mobile device": "Mobile",
  "n-gage": "N-Gage",
  "windows phone": "Windows Phone",
  "web browser": "Web",
  "google stadia": "Stadia",
};

export function shortPlatformLabel(platform: string): string {
  const trimmed = platform.trim();
  if (!trimmed) return "";
  return SHORT_PLATFORM_LABELS[trimmed.toLowerCase()] ?? trimmed;
}

export type FormattedSearchPlatforms = {
  /** Compact comma-separated summary with PC first, e.g. "PC, Xbox, +2". */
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
    const label = shortPlatformLabel(raw);
    if (!label) continue;
    const key = label.toLowerCase();
    if (seenShort.has(key)) continue;
    seenShort.add(key);
    shortLabels.push(label);
  }
  if (shortLabels.length === 0) return null;

  const limit = Math.max(1, maxVisible);
  const visible = shortLabels.slice(0, limit);
  const hiddenCount = shortLabels.length - visible.length;
  const summary =
    hiddenCount > 0
      ? `${visible.join(", ")}, +${hiddenCount}`
      : visible.join(", ");

  return {
    summary,
    tooltip: orderedRaw.join(", "),
    hasPc: pcEntries.length > 0,
  };
}
