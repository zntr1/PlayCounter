/**
 * Ranking helper for IGDB game search results.
 *
 * IGDB models platform-specific builds (e.g. Nintendo DS, N-Gage, Java mobile)
 * as separate games with the exact same title and often the same release year.
 * When sorting by relevance, we keep IGDB's overall ranking intact and only
 * promote Windows PC entries above non-PC entries that share the same
 * normalized title.
 */

export function isWindowsPcPlatform(platform: string): boolean {
  const normalized = platform.trim().toLowerCase();
  return normalized === "pc (microsoft windows)" || normalized === "pc";
}

export function hasWindowsPcPlatform(
  platforms: readonly string[] | undefined,
): boolean {
  return Boolean(platforms?.some(isWindowsPcPlatform));
}

export function normalizeSearchTitle(name: string): string {
  return name
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\u2018\u2019`´]/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Stably promotes entries that include "PC (Microsoft Windows)" ahead of
 * non-PC entries with the same normalized title, keeping each group in its
 * existing slots so unrelated results never move.
 */
export function prioritizePcSearchResults<
  T extends { name: string; platforms?: readonly string[] },
>(items: readonly T[]): T[] {
  if (items.length < 2) return [...items];

  const slotsByTitle = new Map<string, number[]>();
  for (let index = 0; index < items.length; index += 1) {
    const key = normalizeSearchTitle(items[index].name);
    if (!key) continue;
    const slots = slotsByTitle.get(key);
    if (slots) slots.push(index);
    else slotsByTitle.set(key, [index]);
  }

  const result = [...items];
  for (const slots of slotsByTitle.values()) {
    if (slots.length < 2) continue;
    const pc: T[] = [];
    const other: T[] = [];
    for (const slot of slots) {
      const item = items[slot];
      if (hasWindowsPcPlatform(item.platforms)) pc.push(item);
      else other.push(item);
    }
    if (pc.length === 0 || other.length === 0) continue;
    const ordered = [...pc, ...other];
    for (let i = 0; i < slots.length; i += 1) {
      result[slots[i]] = ordered[i];
    }
  }
  return result;
}
