/* A player's own tier list (docs/online-konten/umsetzungsplan.md, section 4):
   saved under a name, kept apart from "My ratings". It has the tiers and
   games of the list format (onlineList.ts) and, unlike an Official List, can
   change at any time; so a game is named by its key, not by its place.

   Every function gives back the same list when nothing changes. */

import { MAX_RECORD_BYTES, utf8Length } from "./account/changes";
import { contentHash } from "./account/hash";
import {
  gameTitle,
  isListTier,
  LIST_FORMAT,
  listText,
  type ListResult,
  type ListTier,
  type OnlineList,
} from "./onlineList";

/** The account's kind of record for these lists (account/records.ts). */
export const OWN_TIER_LIST_KIND = "tier-list";
/** What the page offers; the format itself has no limit. */
export const MAX_TIERS = 6;
export const LIST_NAME_LIMIT = 60;
export const CATEGORY_LIMIT = 40;

export type OwnListTier = ListTier & { name: string };

export type OwnListGame = {
  /** "igdb:<IGDB id>"; a game without one keeps the app's own number, under a
   *  name that can't be taken for an IGDB id. */
  key: string;
  igdbId?: number;
  name: string;
  /** On images.igdb.com. Any other cover comes from the library. */
  coverUrl?: string;
};

export type OwnTierList = {
  format: typeof LIST_FORMAT;
  id: string;
  name: string;
  /** The player's own word for a group of lists, only for the page's menu;
   *  a link never holds it. */
  category?: string;
  createdAt: string;
  updatedAt: string;
  tiers: OwnListTier[];
  games: OwnListGame[];
  /** Per tier its games' keys, best first. A tier without games has none. */
  places: Record<string, string[]>;
  /** The Official List it was copied from. */
  origin?: OnlineList["origin"];
  /** A second version of this list, kept because it was changed in two
   *  places. Gone once the player keeps both. */
  copyOf?: string;
};

/** The usual tiers. */
export const DEFAULT_TIERS: readonly OwnListTier[] = [
  { id: "s", name: "S", color: "#fda4af" },
  { id: "a", name: "A", color: "#fdba74" },
  { id: "b", name: "B", color: "#fde68a" },
  { id: "c", name: "C", color: "#bef264" },
  { id: "d", name: "D", color: "#7dd3fc" },
  { id: "f", name: "F", color: "#a1a1aa" },
];

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isFilled = (value: unknown): value is string =>
  typeof value === "string" && value.trim() !== "";
const isListCover = (value: unknown): value is string =>
  typeof value === "string" &&
  /^https:\/\/images\.igdb\.com\/[\w./-]+$/.test(value);

/** A game of the library or the catalog, as a list keeps it. */
export function ownListGame(game: {
  gameId: number;
  source?: string | null;
  igdbId?: number;
  name: string;
  coverUrl?: string;
}): OwnListGame {
  return {
    key:
      game.igdbId === undefined
        ? `${game.source && game.source !== "igdb" ? game.source : "game"}:${game.gameId}`
        : `igdb:${game.igdbId}`,
    ...(game.igdbId === undefined ? {} : { igdbId: game.igdbId }),
    name: game.name,
    ...(isListCover(game.coverUrl) ? { coverUrl: game.coverUrl } : {}),
  };
}

export const newOwnList = (
  id: string,
  name: string,
  now: string,
): OwnTierList => ({
  format: LIST_FORMAT,
  id,
  name,
  createdAt: now,
  updatedAt: now,
  tiers: [...DEFAULT_TIERS],
  games: [],
  places: {},
});

/* What is on it ─────────────────────────────────────────────────────────── */

export function tierOf(list: OwnTierList, key: string): string | null {
  return (
    list.tiers.find((tier) => list.places[tier.id]?.includes(key))?.id ?? null
  );
}

/** The games without a tier, in the order they were added. */
export function unrankedOf(list: OwnTierList): OwnListGame[] {
  const placed = new Set(Object.values(list.places).flat());
  return list.games.filter((game) => !placed.has(game.key));
}

export const rankedOf = (list: OwnTierList) =>
  Object.values(list.places).reduce((sum, keys) => sum + keys.length, 0);

/** Places without the tiers that hold no game. */
const filledPlaces = (places: Record<string, string[]>) =>
  Object.fromEntries(Object.entries(places).filter(([, keys]) => keys.length));

/** `key` into a tier at a place among its other games (none: at the end);
 *  null takes it back to the games without a tier. */
export function placeGame(
  list: OwnTierList,
  key: string,
  tier: string | null,
  at = Number.POSITIVE_INFINITY,
): OwnTierList {
  if (!list.games.some((game) => game.key === key)) return list;
  const places = Object.fromEntries(
    Object.entries(list.places).map(([id, keys]) => [
      id,
      keys.filter((entry) => entry !== key),
    ]),
  );
  if (tier !== null && list.tiers.some((entry) => entry.id === tier)) {
    const row = [...(places[tier] ?? [])];
    row.splice(at, 0, key);
    places[tier] = row;
  }
  return { ...list, places: filledPlaces(places) };
}

/** Adds the games the list doesn't have. One that brings a tier the list
 *  has goes to its end, every other one waits without a tier. */
export function addGames(
  list: OwnTierList,
  added: readonly { game: OwnListGame; tier?: string }[],
): OwnTierList {
  const known = new Set(list.games.map((game) => game.key));
  const tiers = new Set(list.tiers.map((tier) => tier.id));
  const games = [...list.games];
  const places = Object.fromEntries(
    Object.entries(list.places).map(([id, keys]) => [id, [...keys]]),
  );
  for (const { game, tier } of added) {
    if (known.has(game.key)) continue;
    known.add(game.key);
    games.push(game);
    if (tier !== undefined && tiers.has(tier))
      (places[tier] ??= []).push(game.key);
  }
  return games.length === list.games.length ? list : { ...list, games, places };
}

export function removeGame(list: OwnTierList, key: string): OwnTierList {
  const next = placeGame(list, key, null);
  return next === list
    ? list
    : { ...next, games: next.games.filter((game) => game.key !== key) };
}

/** Every game waits without a tier again. */
export const resetList = (list: OwnTierList): OwnTierList =>
  rankedOf(list) ? { ...list, places: {} } : list;

/** Other tiers. The games of one that is gone wait without a tier again. */
export function setTiers(
  list: OwnTierList,
  tiers: readonly OwnListTier[],
): OwnTierList {
  const kept = new Set(tiers.map((tier) => tier.id));
  return {
    ...list,
    tiers: [...tiers],
    places: Object.fromEntries(
      Object.entries(list.places).filter(([id]) => kept.has(id)),
    ),
  };
}

/** The tiers a list has and could have, up to six. A list with the usual
 *  ones gets a missing one back at its old place. */
export function tierSlots(
  list: OwnTierList,
): { tier: OwnListTier; used: boolean }[] {
  const mine = new Map(list.tiers.map((tier) => [tier.id, tier]));
  const usual = new Set(DEFAULT_TIERS.map((tier) => tier.id));
  if (list.tiers.every((tier) => usual.has(tier.id)))
    return DEFAULT_TIERS.map((tier) => ({
      tier: mine.get(tier.id) ?? tier,
      used: mine.has(tier.id),
    }));
  const taken = new Set(list.tiers.map((tier) => tier.color));
  const colors = DEFAULT_TIERS.map((tier) => tier.color).filter(
    (color) => !taken.has(color),
  );
  return [
    ...list.tiers.map((tier) => ({ tier, used: true })),
    ...DEFAULT_TIERS.filter((tier) => !mine.has(tier.id))
      .slice(0, Math.max(0, MAX_TIERS - list.tiers.length))
      .map((tier, index) => ({
        tier: { ...tier, color: colors[index] ?? tier.color },
        used: false,
      })),
  ];
}

/* Categories ─────────────────────────────────────────────────────────────── */

const sameWord = (left: string, right: string) =>
  left.toLocaleLowerCase() === right.toLocaleLowerCase();

/** The list in a category; an empty name takes it out. `lists` are the
 *  player's: a category they have already keeps its spelling. */
export function setCategory(
  list: OwnTierList,
  name: string,
  lists: readonly OwnTierList[],
): OwnTierList {
  const typed = name.trim();
  const category =
    lists.find((entry) => entry.category && sameWord(entry.category, typed))
      ?.category ?? typed;
  if (category === (list.category ?? "")) return list;
  const { category: _category, ...rest } = list;
  return category ? { ...rest, category } : rest;
}

/** The lists by category, the categories by name; `loose` have none. The
 *  one changed last comes first. */
export function groupLists(lists: readonly OwnTierList[], locale?: string) {
  const categories: { name: string; lists: OwnTierList[] }[] = [];
  const loose: OwnTierList[] = [];
  for (const list of [...lists].sort((left, right) =>
    right.updatedAt.localeCompare(left.updatedAt),
  )) {
    const { category } = list;
    if (!category) {
      loose.push(list);
      continue;
    }
    const known = categories.find(({ name }) => sameWord(name, category));
    if (known) known.lists.push(list);
    else categories.push({ name: category, lists: [list] });
  }
  categories.sort((left, right) => left.name.localeCompare(right.name, locale));
  return { categories, loose };
}

/* Copies ────────────────────────────────────────────────────────────────── */

export function duplicateList(
  list: OwnTierList,
  id: string,
  name: string,
  now: string,
): OwnTierList {
  const { copyOf: _copyOf, ...rest } = list;
  return { ...rest, id, name, createdAt: now, updatedAt: now };
}

/** An Official List with what the player ranked on it, as a list of the
 *  player's own. */
export function copyOfficialList(
  list: OnlineList,
  result: ListResult,
  options: { id: string; name: string; language: string; now: string },
): OwnTierList {
  const games = list.games.map((game) =>
    ownListGame({ ...game, gameId: game.igdbId, name: gameTitle(game) }),
  );
  return {
    ...newOwnList(options.id, options.name, options.now),
    tiers: list.tiers.map(({ id, name, color }) => ({
      id,
      name: listText(name, options.language),
      color,
    })),
    games,
    places: filledPlaces(
      Object.fromEntries(
        list.tiers.map((tier, index) => [
          tier.id,
          result.tiers[index].map((game) => games[game].key),
        ]),
      ),
    ),
    origin: list.origin,
  };
}

/* Two versions of one list ──────────────────────────────────────────────── */

/** Whether both are the same list to the player: the time of the last
 *  change alone is no difference. */
export function sameList(left: unknown, right: unknown): boolean {
  const mark = (value: unknown) =>
    contentHash(isRecord(value) ? { ...value, updatedAt: undefined } : value);
  return mark(left) === mark(right);
}

/** An id made from content: the same content gives the same id. */
function idFrom(content: unknown) {
  const hex = [0, 1, 2]
    .map((part) =>
      Number.parseInt(contentHash([part, content]), 36)
        .toString(16)
        .padStart(14, "0"),
    )
    .join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(12, 15)}-8${hex.slice(15, 18)}-${hex.slice(18, 30)}`;
}

/** `list` as a list of its own beside the version that keeps the id. Asked
 *  again for the same version (a sync that broke off, a backup imported
 *  twice), it is the same copy. `held` gives what an id holds or is about to
 *  hold (null: it is being deleted): a copy that was changed since is another
 *  list, and this version gets the next id. */
export function conflictCopy(
  list: OwnTierList,
  held: (id: string) => readonly unknown[] = () => [],
): OwnTierList {
  const plain = (value: unknown) =>
    isRecord(value) ? { ...value, id: undefined, copyOf: undefined } : value;
  let id = idFrom({ ...list, updatedAt: undefined });
  while (!held(id).every((other) => sameList(plain(other), plain(list))))
    id = idFrom(id);
  return { ...list, id, copyOf: list.id };
}

/* Saved lists ───────────────────────────────────────────────────────────── */

/** Room for a new name, new tiers and the mark of a second version. */
const SPARE_BYTES = 2_000;

/** Whether the account takes the list, also once every game has a tier.
 *  Asked before games are added, also without an account: the player may
 *  sign in later. */
export const fitsAccount = (list: OwnTierList) =>
  utf8Length(JSON.stringify(list)) +
    utf8Length(JSON.stringify(unrankedOf(list).map((game) => game.key))) <=
  MAX_RECORD_BYTES - SPARE_BYTES;

/** The list a save, a backup or the account holds. What can't be used of it
 *  is left out; null when there is no list in it. The very object when
 *  nothing is wrong with it. */
export function parseOwnTierList(value: unknown): OwnTierList | null {
  if (
    !isRecord(value) ||
    value.format !== LIST_FORMAT ||
    !isFilled(value.id) ||
    !isFilled(value.name) ||
    !Array.isArray(value.tiers) ||
    !Array.isArray(value.games) ||
    !isRecord(value.places)
  )
    return null;
  let clean = true;
  const drop = () => {
    clean = false;
    return [];
  };

  const tierIds = new Set<string>();
  const tiers = value.tiers.flatMap((tier: unknown) => {
    if (
      !isListTier(tier) ||
      typeof tier.name !== "string" ||
      tierIds.has(tier.id)
    )
      return drop();
    tierIds.add(tier.id);
    return [tier as OwnListTier];
  });
  if (!tiers.length) return null;

  const keys = new Set<string>();
  const games = value.games.flatMap((game: unknown) => {
    if (
      !isRecord(game) ||
      !isFilled(game.key) ||
      !isFilled(game.name) ||
      keys.has(game.key)
    )
      return drop();
    keys.add(game.key);
    const { igdbId, coverUrl, ...rest } = game;
    const idFits =
      igdbId === undefined ||
      (Number.isSafeInteger(igdbId) && (igdbId as number) > 0);
    const coverFits = coverUrl === undefined || isListCover(coverUrl);
    if (idFits && coverFits) return [game as OwnListGame];
    clean = false;
    return [
      {
        ...rest,
        ...(idFits && igdbId !== undefined ? { igdbId } : {}),
        ...(coverFits && coverUrl !== undefined ? { coverUrl } : {}),
      } as OwnListGame,
    ];
  });

  const placed = new Set<string>();
  const places: Record<string, string[]> = {};
  for (const [tier, row] of Object.entries(value.places)) {
    if (!tierIds.has(tier) || !Array.isArray(row)) {
      clean = false;
      continue;
    }
    places[tier] = row.filter((key: unknown): key is string => {
      const fits = typeof key === "string" && keys.has(key) && !placed.has(key);
      if (fits) placed.add(key);
      else clean = false;
      return fits;
    });
  }

  const { category, ...others } = value;
  if (category !== undefined && !isFilled(category)) clean = false;

  if (
    clean &&
    typeof value.createdAt === "string" &&
    typeof value.updatedAt === "string"
  )
    return value as OwnTierList;
  const since = (time: unknown) =>
    typeof time === "string" ? time : new Date(0).toISOString();
  return {
    ...(others as OwnTierList),
    ...(isFilled(category) ? { category } : {}),
    createdAt: since(value.createdAt),
    updatedAt: since(value.updatedAt),
    tiers,
    games,
    places,
  };
}

/** The lists of saved data, every id once. */
export function readOwnTierLists(value: unknown): OwnTierList[] {
  const ids = new Set<string>();
  return (Array.isArray(value) ? value : []).flatMap((entry: unknown) => {
    const list = parseOwnTierList(entry);
    if (!list || ids.has(list.id)) return [];
    ids.add(list.id);
    return [list];
  });
}
