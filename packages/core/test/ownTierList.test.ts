import { describe, expect, it } from "vitest";
import {
  addGames,
  conflictCopy,
  copyOfficialList,
  duplicateList,
  fitsAccount,
  groupLists,
  newOwnList,
  ownListGame,
  parseOwnTierList,
  placeGame,
  removeGame,
  sameList,
  setCategory,
  setTiers,
  tierSlots,
  unrankedOf,
  type OwnTierList,
} from "../src/ownTierList";
import { MAX_RECORD_BYTES, utf8Length } from "../src/account/changes";
import { LIST_FORMAT, type OnlineList } from "../src/onlineList";

// Written from docs/online-konten/umsetzungsplan.md, section 4 ("Eigene
// Listen in der App").

const NOW = "2026-12-23T20:00:00.000Z";
const cover = (id: string) =>
  `https://images.igdb.com/igdb/image/upload/t_cover_big/${id}.jpg`;

const wotlk = ownListGame({
  igdbId: 960,
  gameId: 960,
  source: "igdb",
  name: "Wrath of the Lich King",
  coverUrl: cover("co1"),
});
const legion = ownListGame({
  igdbId: 961,
  gameId: 961,
  source: "igdb",
  name: "Legion",
  coverUrl: cover("co2"),
});
const homemade = ownListGame({
  gameId: -7,
  source: "custom",
  name: "My own game",
  coverUrl: "http://asset.localhost/C%3A%5CUsers%5Cphil%5Ccover.png",
});

const list = (): OwnTierList => ({
  ...newOwnList("list-1", "WoW again?", NOW),
  tiers: [
    { id: "s", name: "At once", color: "#fda4af" },
    { id: "a", name: "Maybe", color: "#fdba74" },
    { id: "b", name: "Once is enough", color: "#fde68a" },
  ],
  games: [wotlk, legion, homemade],
  places: { s: [legion.key, wotlk.key] },
});

describe("a game on a list", () => {
  it("is named by its IGDB id", () => {
    expect(wotlk).toMatchObject({ key: "igdb:960", igdbId: 960 });
  });

  it("keeps a key of its own and its name when it is only on this PC, and no file or path", () => {
    expect(homemade).toEqual({ key: "custom:-7", name: "My own game" });
  });
});

describe("a game whose IGDB id isn't known", () => {
  it("never looks like the game that has its number as IGDB id", () => {
    const unknown = ownListGame({ gameId: 960, source: "igdb", name: "X" });
    expect(unknown.key).not.toBe(wotlk.key);
    expect(unknown.igdbId).toBeUndefined();
  });
});

describe("filling a list", () => {
  it("puts a game into a tier at a place, moves it and takes it back", () => {
    let next = placeGame(list(), homemade.key, "s", 1);
    expect(next.places.s).toEqual([legion.key, homemade.key, wotlk.key]);
    next = placeGame(next, legion.key, "s");
    expect(next.places.s).toEqual([homemade.key, wotlk.key, legion.key]);
    next = placeGame(next, homemade.key, null);
    expect(unrankedOf(next)).toEqual([homemade]);
    expect(next.places.s).toEqual([wotlk.key, legion.key]);
  });

  it("adds a game once and leaves its place alone when it comes again", () => {
    const again = addGames(list(), [{ game: legion, tier: "b" }]);
    expect(again).toEqual(list());
  });

  it("adds games with the tier they bring when the list has it, else without one", () => {
    const start = { ...list(), games: [], places: {} };
    const next = addGames(start, [
      { game: wotlk, tier: "a" },
      { game: legion, tier: "gone" },
    ]);
    expect(next.places.a).toEqual([wotlk.key]);
    expect(unrankedOf(next)).toEqual([legion]);
  });

  it("removes a game from the list and its tier", () => {
    const next = removeGame(list(), legion.key);
    expect(next.games).toEqual([wotlk, homemade]);
    expect(next.places.s).toEqual([wotlk.key]);
  });

  it("puts the games of a removed tier back to Unranked", () => {
    const next = setTiers(list(), list().tiers.slice(1));
    expect(unrankedOf(next)).toEqual([wotlk, legion, homemade]);
    expect(next.places).toEqual({});
  });
});

describe("the tiers a list can have", () => {
  it("offers a removed usual tier again at its old place", () => {
    const start = newOwnList("x", "X", NOW);
    const without = setTiers(
      start,
      start.tiers.filter((tier) => tier.id !== "c"),
    );
    const slots = tierSlots(without);
    expect(slots.map(({ tier }) => tier.id).join("")).toBe("sabcdf");
    expect(
      slots.filter(({ used }) => !used).map(({ tier }) => tier.id),
    ).toEqual(["c"]);
  });

  it("offers a list with tiers of its own more, up to six, each in a colour of its own", () => {
    const own = setTiers(list(), [
      { id: "goty", name: "GOTY", color: "#fda4af" },
      { id: "s", name: "Fine", color: "#7dd3fc" },
    ]);
    const slots = tierSlots(own);
    expect(slots).toHaveLength(6);
    expect(new Set(slots.map(({ tier }) => tier.id)).size).toBe(6);
    expect(new Set(slots.map(({ tier }) => tier.color)).size).toBe(6);
  });
});

// Phil, 2026-12-26: the player's own lists fold out under categories.
describe("categories", () => {
  const named = (id: string, category?: string, updatedAt = NOW) => ({
    ...list(),
    id,
    updatedAt,
    ...(category ? { category } : {}),
  });

  it("sets one, trimmed and spelled like the one there is, and takes it away", () => {
    const others = [named("a", "Music")];
    expect(setCategory(list(), " MUSIC ", others).category).toBe("Music");
    expect(setCategory(list(), "New", others).category).toBe("New");
    expect("category" in setCategory(named("b", "Music"), " ", others)).toBe(
      false,
    );
    const same = named("b", "Music");
    expect(setCategory(same, "Music", others)).toBe(same);
  });

  it("groups by category, by name, the last changed list first", () => {
    const { categories, loose } = groupLists([
      named("old", "Music", "2026-01-01"),
      named("free"),
      named("jrpg", "JRPGs"),
      // Another PC spelled it differently.
      named("new", "music", "2026-02-01"),
    ]);
    expect(
      categories.map(({ name, lists }) => [name, lists.map(({ id }) => id)]),
    ).toEqual([
      ["JRPGs", ["jrpg"]],
      ["music", ["new", "old"]],
    ]);
    expect(loose.map(({ id }) => id)).toEqual(["free"]);
  });

  it("is a difference between two versions, and stays with the list when read", () => {
    expect(sameList(list(), { ...list(), category: "Music" })).toBe(false);
    const saved = named("a", "Music");
    expect(parseOwnTierList(saved)).toBe(saved);
    const read = parseOwnTierList({ ...list(), category: 7 });
    expect(read).toEqual(list());
    expect("category" in read!).toBe(false);
  });
});

describe("copies", () => {
  it("duplicates into a list of its own", () => {
    const copy = duplicateList(list(), "list-2", "Copy", NOW);
    expect(copy).toMatchObject({
      id: "list-2",
      name: "Copy",
      games: list().games,
      places: list().places,
    });
    // Changing one doesn't change the other.
    const before = list();
    const changed = placeGame(copy, legion.key, null);
    expect(changed.places.s).toEqual([wotlk.key]);
    expect(before.places.s).toEqual([legion.key, wotlk.key]);
  });

  it("takes an Official List with its games, categories and the player's places", () => {
    const official: OnlineList = {
      format: LIST_FORMAT,
      origin: { source: "official", id: "wow", edition: 2 },
      title: { en: "WoW", de: "WoW auf Deutsch" },
      question: "Again?",
      tiers: [
        { id: "yes", name: { en: "Yes", de: "Ja" }, color: "#fda4af" },
        { id: "no", name: "No", color: "#a1a1aa" },
      ],
      games: [
        { igdbId: 960, name: "WotLK", coverUrl: cover("co1") },
        {
          igdbId: 961,
          name: "Legion",
          displayName: "Legion (2016)",
          year: 2016,
          coverUrl: cover("co2"),
        },
      ],
    };
    const copy = copyOfficialList(
      official,
      { tiers: [[1], []], skipped: [0] },
      { id: "mine", name: "My WoW", language: "de", now: NOW },
    );
    expect(copy.tiers.map((tier) => tier.name)).toEqual(["Ja", "No"]);
    expect(copy.places).toEqual({ yes: ["igdb:961"] });
    expect(copy.games.map((game) => game.name)).toEqual([
      "WotLK",
      "Legion (2016)",
    ]);
    expect(copy.origin).toEqual(official.origin);
    expect(parseOwnTierList(copy)).toBe(copy);
  });
});

describe("two PCs changed the same list", () => {
  it("makes a list of its own of this PC's change, marked as the copy", () => {
    const copy = conflictCopy(list());
    expect(copy.id).not.toBe("list-1");
    expect(copy.copyOf).toBe("list-1");
    expect(copy.places).toEqual(list().places);
  });

  it("makes the same copy again when it is asked again", () => {
    expect(conflictCopy(list()).id).toBe(conflictCopy(list()).id);
    const other = placeGame(list(), homemade.key, "a");
    expect(conflictCopy(other).id).not.toBe(conflictCopy(list()).id);
  });

  it("does not take the time of the last change for a difference", () => {
    expect(sameList(list(), { ...list(), updatedAt: "2027-01-01" })).toBe(true);
    expect(sameList(list(), { ...list(), name: "Other" })).toBe(false);
  });
});

describe("reading a saved list", () => {
  it("gives back the very list when nothing is wrong with it", () => {
    const saved = list();
    expect(parseOwnTierList(saved)).toBe(saved);
  });

  it("drops what it cannot use and keeps the rest", () => {
    const saved = {
      ...list(),
      games: [
        wotlk,
        { key: "igdb:5" },
        { ...legion, coverUrl: "file:///C:/secret.png" },
        wotlk,
      ],
      places: { s: ["igdb:5", wotlk.key, wotlk.key], gone: [legion.key] },
    };
    const read = parseOwnTierList(saved)!;
    expect(read.games.map((game) => game.key)).toEqual([wotlk.key, legion.key]);
    expect(read.games[1].coverUrl).toBeUndefined();
    expect(read.places).toEqual({ s: [wotlk.key] });
  });

  it("refuses what is no list, and a format it does not know", () => {
    for (const wrong of [
      null,
      "x",
      { ...list(), id: "" },
      { ...list(), name: " " },
      { ...list(), tiers: [] },
      { ...list(), format: 2 },
    ])
      expect(parseOwnTierList(wrong)).toBeNull();
  });
});

describe("the size an account takes", () => {
  it("fits a few hundred games, and says no before a list gets too large", () => {
    const many = (count: number) =>
      addGames(
        newOwnList("big", "Big", NOW),
        Array.from({ length: count }, (_unused, index) => ({
          game: ownListGame({
            igdbId: index + 1,
            gameId: index + 1,
            source: "igdb",
            name: `Ein ziemlich langer Spielname Nummer ${index}`,
            coverUrl: cover(`co${index}`),
          }),
        })),
      );
    expect(fitsAccount(many(300))).toBe(true);
    expect(fitsAccount(many(1_000))).toBe(false);

    // The largest one that fits still does with every game in a tier, and so
    // does its copy after a conflict.
    let count = 300;
    while (fitsAccount(many(count + 1))) count += 1;
    const full = many(count).games.reduce(
      (list, game) => placeGame(list, game.key, "s"),
      many(count),
    );
    expect(fitsAccount(full)).toBe(true);
    expect(utf8Length(JSON.stringify(conflictCopy(full)))).toBeLessThan(
      MAX_RECORD_BYTES,
    );
  });
});
