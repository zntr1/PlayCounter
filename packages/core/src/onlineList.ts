/* A tier list anyone can fill in (docs/online-konten/umsetzungsplan.md,
   sections 2 and 3): the list itself, a player's result on it, the result as
   a link, and two results side by side. The website's Official Lists use it;
   lists of players' own are meant to use the same format. */

/** Raised when a reader of the old format could not read the new one. */
export const LIST_FORMAT = 1;

/** One text for every language, or one per language with English as the one
 *  every other falls back to. */
export type ListText = string | ({ en: string } & Record<string, string>);

export type ListTier = {
  id: string;
  name: ListText;
  /** #rrggbb */
  color: string;
};

export type ListGame = {
  igdbId: number;
  name: string;
  /** Shown instead of the name, e.g. one entry for two editions. */
  displayName?: string;
  year?: number;
  /** On images.igdb.com. Only a player's own list can be without. */
  coverUrl?: string;
};

export type OnlineList = {
  format: typeof LIST_FORMAT;
  /** Where the list comes from. A published edition never changes: result
   *  links name its games and categories by their place. */
  origin: {
    source: "official" | "community" | "share";
    id: string;
    edition: number;
  };
  title: ListText;
  /** A player's own list has none. */
  question?: ListText;
  /** In this order; any number of them. */
  tiers: ListTier[];
  games: ListGame[];
};

export function listText(text: ListText, language: string) {
  return typeof text === "string" ? text : (text[language] ?? text.en);
}

export const gameTitle = (game: ListGame) => game.displayName ?? game.name;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isFilled = (value: unknown): value is string =>
  typeof value === "string" && value.trim() !== "";
const isText = (value: unknown): value is ListText =>
  isFilled(value) ||
  (isRecord(value) &&
    isFilled(value.en) &&
    Object.values(value).every(isFilled));
const isId = (value: unknown): value is number =>
  Number.isSafeInteger(value) && (value as number) > 0;
const allDifferent = (values: readonly unknown[]) =>
  new Set(values).size === values.length;

export function isListTier(value: unknown): value is ListTier {
  return (
    isRecord(value) &&
    isFilled(value.id) &&
    isText(value.name) &&
    typeof value.color === "string" &&
    /^#[0-9a-f]{6}$/i.test(value.color)
  );
}

function isGame(value: unknown): value is ListGame {
  return (
    isRecord(value) &&
    isId(value.igdbId) &&
    isFilled(value.name) &&
    (value.displayName === undefined || isFilled(value.displayName)) &&
    (value.year === undefined || isId(value.year)) &&
    (value.coverUrl === undefined ||
      (typeof value.coverUrl === "string" &&
        /^https:\/\/images\.igdb\.com\/[\w./-]+$/.test(value.coverUrl)))
  );
}

/** The list, or null when it is none this version can show. */
export function parseOnlineList(value: unknown): OnlineList | null {
  if (!isRecord(value) || value.format !== LIST_FORMAT) return null;
  const { origin, title, question, tiers, games } = value;
  const own = isRecord(origin) && origin.source === "share";
  if (
    !isRecord(origin) ||
    !["official", "community", "share"].includes(origin.source as string) ||
    !isFilled(origin.id) ||
    !isId(origin.edition) ||
    !isText(title) ||
    !(isText(question) || (own && question === undefined)) ||
    !Array.isArray(tiers) ||
    !tiers.length ||
    !tiers.every(isListTier) ||
    !allDifferent(tiers.map((tier) => tier.id)) ||
    !Array.isArray(games) ||
    !games.length ||
    games.length > MAX_GAMES ||
    !games.every((game) => isGame(game) && (own || game.coverUrl)) ||
    !allDifferent(games.map((game) => game.igdbId))
  )
    return null;
  return value as OnlineList;
}

/* A result ──────────────────────────────────────────────────────────────── */

/** Where a player put the games. A game is its place in the list's `games`,
 *  a category its place in `tiers`. */
export type ListResult = {
  /** Per category its games, best first. */
  tiers: number[][];
  /** Games the player doesn't know. */
  skipped: number[];
};

export const emptyResult = (list: OnlineList): ListResult => ({
  tiers: list.tiers.map(() => []),
  skipped: [],
});

/** The game's category, or null without one. */
export function placeOf(result: ListResult, game: number): number | null {
  const tier = result.tiers.findIndex((row) => row.includes(game));
  return tier < 0 ? null : tier;
}

export const rankedCount = (result: ListResult) =>
  result.tiers.reduce((sum, row) => sum + row.length, 0);

const without = (result: ListResult, game: number): ListResult => ({
  tiers: result.tiers.map((row) => row.filter((entry) => entry !== game)),
  skipped: result.skipped.filter((entry) => entry !== game),
});

/** `game` into a category at a place among its other games (none: at the
 *  end); null takes it back to the games without a category. */
export function moveGame(
  result: ListResult,
  game: number,
  tier: number | null,
  at = Number.POSITIVE_INFINITY,
): ListResult {
  const next = without(result, game);
  if (tier !== null) next.tiers[tier].splice(at, 0, game);
  return next;
}

export function skipGame(result: ListResult, game: number): ListResult {
  const next = without(result, game);
  return { ...next, skipped: [...next.skipped, game] };
}

/** What the API gives for a link to a player's own list (SharedTierList in
 *  packages/shared): the list, and its places unless it is a template. Null
 *  when it is none this version can show. */
export function parseSharedList(
  value: unknown,
): { list: OnlineList; result: ListResult | null } | null {
  if (!isRecord(value) || value.kind !== "tier-list") return null;
  const list = parseOnlineList(value.list);
  if (list?.origin.source !== "share") return null;
  const { places } = value;
  if (places === undefined) return { list, result: null };
  if (
    !Array.isArray(places) ||
    places.length !== list.tiers.length ||
    !places.every(Array.isArray)
  )
    return null;
  const placed: unknown[] = places.flat();
  if (
    !placed.length ||
    !allDifferent(placed) ||
    !placed.every(
      (game) => Number.isInteger(game) && list.games[game as number],
    )
  )
    return null;
  return { list, result: { tiers: places as number[][], skipped: [] } };
}

/* The result as text ────────────────────────────────────────────────────────
   format - skipped - category 1 - category 2 - … - number of placed games
   Every game takes two characters. Only numbers fit in, so nobody can put a
   text of their own into a link. The number at the end tells a link that lost
   a part, and keeps "-" from being its last character: chat apps cut that
   off. */

const RESULT_FORMAT = "1";
const RADIX = 36;
/** What two characters can name. */
const MAX_GAMES = RADIX * RADIX;

const encodeGames = (games: readonly number[]) =>
  games.map((game) => game.toString(RADIX).padStart(2, "0")).join("");

export function encodeResult(result: ListResult): string {
  return [
    RESULT_FORMAT,
    encodeGames(result.skipped),
    ...result.tiers.map(encodeGames),
    rankedCount(result).toString(RADIX),
  ].join("-");
}

/** The result a link or a kept draft holds; null when it is broken or none
 *  of this list. A link without a placed game is none; a draft may be. */
export function parseResult(
  text: string,
  list: OnlineList,
  draft = false,
): ListResult | null {
  if (!/^[0-9a-z-]+$/.test(text)) return null;
  const parts = text.split("-");
  if (parts.length !== list.tiers.length + 3 || parts[0] !== RESULT_FORMAT)
    return null;
  const rows = parts
    .slice(1, -1)
    .map((part) =>
      part.length % 2
        ? null
        : (part.match(/../g) ?? []).map((game) => Number.parseInt(game, RADIX)),
    );
  if (!rows.every((row) => row !== null)) return null;
  const games = rows.flat();
  if (!allDifferent(games) || games.some((game) => game >= list.games.length))
    return null;
  const [skipped, ...tiers] = rows;
  const result = { tiers, skipped };
  const ranked = rankedCount(result);
  if (parts[parts.length - 1] !== ranked.toString(RADIX)) return null;
  return ranked || draft ? result : null;
}

/* Two results ───────────────────────────────────────────────────────────── */

export type ComparedGame = {
  game: number;
  mine: number;
  theirs: number;
  /** Categories between the two. */
  distance: number;
};

/** The games both rated, the biggest difference first, and how many of them
 *  are in the same category. */
export function compareResults(mine: ListResult, theirs: ListResult) {
  const games: ComparedGame[] = [];
  mine.tiers.forEach((row, tier) => {
    for (const game of row) {
      const other = placeOf(theirs, game);
      if (other !== null)
        games.push({
          game,
          mine: tier,
          theirs: other,
          distance: Math.abs(tier - other),
        });
    }
  });
  games.sort(
    (left, right) => right.distance - left.distance || left.game - right.game,
  );
  return { games, same: games.filter((game) => !game.distance).length };
}
