/* The order inside a tier (docs/tier-list-plan.md). A game's place is the
   optional `tierPos` of its journal: small first. Games without one come
   after the placed ones, most played first. */

import { GAME_TIERS, type GameTier } from "./personalLibrary";

/** Placed games first, small first. 0 when neither has a place: the caller
 *  then puts the most played first. */
export function comparePositions(left?: number, right?: number) {
  if (left === undefined) return right === undefined ? 0 : 1;
  if (right === undefined) return -1;
  return left - right;
}

export type TierRowEntry = { key: string; tierPos?: number };

/**
 * The places to write when `moved` lands right before `before` (null: at
 * the end) in `row`, a tier's games in the order they show (placed first).
 *
 * The first drop in a tier nobody ordered numbers the whole row 1, 2, 3 …
 * in the order it shows; a game put into the tier later (card menu, Details)
 * has no place and so stays at the end. After that mostly one write: the
 * middle between the two neighbours. Landing among those later games gives
 * the ones up to the drop a place too, so their order holds. When the gap
 * between two neighbours is used up, the placed games are numbered again.
 */
export function placement(
  row: readonly TierRowEntry[],
  moved: string,
  before: string | null,
): Map<string, number> {
  const rest = row.filter((entry) => entry.key !== moved);
  const found =
    before === null ? -1 : rest.findIndex((entry) => entry.key === before);
  const at = found < 0 ? rest.length : found;
  const firstUnplaced = rest.findIndex((entry) => entry.tierPos === undefined);
  const placed = firstUnplaced < 0 ? rest.length : firstUnplaced;
  const writes = new Map<string, number>();
  const numbered = (keys: string[]) => {
    keys.forEach((key, index) => writes.set(key, index + 1));
    return writes;
  };
  const keys = (entries: readonly TierRowEntry[]) =>
    entries.map((entry) => entry.key);

  if (placed === 0) {
    return numbered([
      ...keys(rest.slice(0, at)),
      moved,
      ...keys(rest.slice(at)),
    ]);
  }
  if (at > placed) {
    let place = placed > 0 ? rest[placed - 1].tierPos! : 0;
    for (const entry of rest.slice(placed, at)) writes.set(entry.key, ++place);
    writes.set(moved, place + 1);
    return writes;
  }

  const previous = at > 0 ? rest[at - 1].tierPos! : undefined;
  const next = at < placed ? rest[at].tierPos! : undefined;
  const place =
    previous === undefined
      ? next! - 1
      : next === undefined
        ? previous + 1
        : (previous + next) / 2;
  if (
    (previous === undefined || place > previous) &&
    (next === undefined || place < next)
  ) {
    writes.set(moved, place);
    return writes;
  }
  return numbered([
    ...keys(rest.slice(0, at)),
    moved,
    ...keys(rest.slice(at, placed)),
  ]);
}

/** What the Tier list page needs of a game. */
export type TierGame = {
  key: string;
  name: string;
  seconds: number;
  tier?: GameTier;
  tierPos?: number;
  lastPlayedAt?: string;
};

/** Every tier's games in the player's order; the games without a place most
 *  played first, then A to Z. */
export function tierRows<T extends TierGame>(
  games: readonly T[],
): Record<GameTier, T[]> {
  const rows = Object.fromEntries(
    GAME_TIERS.map((tier) => [tier, [] as T[]]),
  ) as Record<GameTier, T[]>;
  for (const game of games) if (game.tier) rows[game.tier].push(game);
  for (const tier of GAME_TIERS)
    rows[tier].sort(
      (left, right) =>
        comparePositions(left.tierPos, right.tierPos) ||
        right.seconds - left.seconds ||
        left.name.localeCompare(right.name),
    );
  return rows;
}

export type UnrankedSort = "played" | "recent" | "name";

const lastPlayed = (game: TierGame) => Date.parse(game.lastPlayedAt ?? "") || 0;

/** The games without a tier. Never played ones only when asked for: an
 *  imported library would bury the games worth ranking. */
export function unrankedGames<T extends TierGame>(
  games: readonly T[],
  sort: UnrankedSort,
  search: string,
  neverPlayed: boolean,
): T[] {
  const needle = search.trim().toLocaleLowerCase();
  const order = {
    played: (left: T, right: T) => right.seconds - left.seconds,
    recent: (left: T, right: T) => lastPlayed(right) - lastPlayed(left),
    name: () => 0,
  }[sort];
  return games
    .filter(
      (game) =>
        !game.tier &&
        (neverPlayed || game.seconds > 0) &&
        game.name.toLocaleLowerCase().includes(needle),
    )
    .sort(
      (left, right) =>
        order(left, right) || left.name.localeCompare(right.name),
    );
}

/** How many unranked games were never played (the toggle's number). */
export function neverPlayedUnranked(games: readonly TierGame[]) {
  return games.filter((game) => !game.tier && game.seconds <= 0).length;
}
