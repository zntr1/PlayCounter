import { describe, expect, it } from "vitest";
import {
  compareResults,
  emptyResult,
  encodeResult,
  moveGame,
  parseOnlineList,
  parseResult,
  placeOf,
  skipGame,
  type ListResult,
  type OnlineList,
} from "../src/onlineList";

// docs/online-konten/umsetzungsplan.md, sections 2 and 3: the list format, the
// result link and the comparison.

const list = (games = 5, tiers = 3): OnlineList => ({
  format: 1,
  origin: { source: "official", id: "test-list", edition: 2 },
  title: { en: "Test" },
  question: { en: "Which one?" },
  tiers: Array.from({ length: tiers }, (_, index) => ({
    id: `t${index + 1}`,
    name: { en: `Tier ${index + 1}` },
    color: "#fda4af",
  })),
  games: Array.from({ length: games }, (_, index) => ({
    igdbId: 100 + index,
    name: `Game ${index}`,
    coverUrl: `https://images.igdb.com/igdb/image/upload/t_cover_big/co${index}.jpg`,
  })),
});

const result = (tiers: number[][], skipped: number[] = []): ListResult => ({
  tiers,
  skipped,
});

describe("the result link", () => {
  it("brings back every placement, its order and what was skipped", () => {
    const mine = result([[3, 0], [], [4]], [1]);
    expect(parseResult(encodeResult(mine), list())).toEqual(mine);
  });

  it("holds only numbers and letters of numbers: no text can be put in", () => {
    expect(encodeResult(result([[3, 0], [], [4]], [1]))).toMatch(
      /^[0-9a-z-]+$/,
    );
  });

  it("ends with a character chat apps keep in the link", () => {
    expect(encodeResult(result([[0], [], []]))).toMatch(/[0-9a-z]$/);
  });

  it("takes about 200 characters for 100 games", () => {
    const games = Array.from({ length: 100 }, (_, index) => index);
    const text = encodeResult(
      result([games.slice(0, 50), games.slice(50), []]),
    );
    expect(text.length).toBeLessThan(220);
    expect(parseResult(text, list(100))?.tiers[1]).toHaveLength(50);
  });

  it.each([
    ["nothing", ""],
    ["other text", "hello"],
    ["markup", "<script>"],
    ["a format nobody knows", "9--00----1"],
    ["a category too many", "1--00----1"],
    ["a category too few", "1--00--1"],
    ["a game the list does not have", "1--05---1"],
    ["the same game twice", "1--0000---2"],
    ["a game both skipped and placed", "1-00-00---1"],
    ["half a game", "1--000---1"],
    ["a link cut off at its end", "1--000102--"],
    ["a link that lost games", "1--00---3"],
    ["nothing placed", "1-----0"],
  ])("is not a result: %s", (_, text) => {
    expect(parseResult(text, list())).toBeNull();
  });

  it("keeps a draft that only skipped a game, when asked to", () => {
    const draft = result([[], [], []], [2]);
    expect(parseResult(encodeResult(draft), list())).toBeNull();
    expect(parseResult(encodeResult(draft), list(), true)).toEqual(draft);
  });
});

describe("sorting", () => {
  it("puts a game into a category at a place", () => {
    const start = result([[0, 1], [], []]);
    expect(moveGame(start, 2, 0, 1).tiers[0]).toEqual([0, 2, 1]);
    expect(start.tiers[0]).toEqual([0, 1]);
  });

  it("puts it at the end without a place", () => {
    expect(moveGame(result([[0, 1], [], []]), 2, 0).tiers[0]).toEqual([
      0, 1, 2,
    ]);
  });

  it("moves a game between categories and inside one", () => {
    expect(moveGame(result([[0, 1, 2], [], []]), 0, 0, 2).tiers[0]).toEqual([
      1, 2, 0,
    ]);
    expect(moveGame(result([[0, 1], [2], []]), 0, 1, 0).tiers).toEqual([
      [1],
      [0, 2],
      [],
    ]);
  });

  it("takes a game back, and brings a skipped one back", () => {
    expect(moveGame(result([[0], [], []]), 0, null).tiers[0]).toEqual([]);
    expect(moveGame(result([[], [], []], [0]), 0, null).skipped).toEqual([]);
    expect(moveGame(result([[], [], []], [0]), 0, 1)).toEqual(
      result([[], [0], []]),
    );
  });

  it("skips a game, and takes it out of its category for that", () => {
    expect(skipGame(result([[0, 1], [], []]), 0)).toEqual(
      result([[1], [], []], [0]),
    );
    expect(skipGame(result([[], [], []], [0]), 0).skipped).toEqual([0]);
  });

  it("says where a game is", () => {
    const mine = result([[0], [], [3]], [1]);
    expect([0, 3, 1, 2].map((game) => placeOf(mine, game))).toEqual([
      0,
      2,
      null,
      null,
    ]);
    expect(emptyResult(list())).toEqual(result([[], [], []]));
  });
});

describe("the comparison", () => {
  it("counts only the games both rated", () => {
    const both = compareResults(
      result([[0, 1], [], [2]], [3]),
      result([[0], [3], [4]], [1]),
    );
    expect(both.games.map((game) => game.game)).toEqual([0]);
  });

  it("shows the biggest differences first, then the list's order", () => {
    const { games, same } = compareResults(
      result([[0, 1, 2, 3], [], []]),
      result([[3], [0, 2], [1]]),
    );
    expect(games).toEqual([
      { game: 1, mine: 0, theirs: 2, distance: 2 },
      { game: 0, mine: 0, theirs: 1, distance: 1 },
      { game: 2, mine: 0, theirs: 1, distance: 1 },
      { game: 3, mine: 0, theirs: 0, distance: 0 },
    ]);
    expect(same).toBe(1);
  });

  it("is empty when the two have no game in common", () => {
    expect(
      compareResults(result([[0], [], []]), result([[1], [], []])).games,
    ).toEqual([]);
  });
});

describe("the list format", () => {
  it("reads a list as it is", () => {
    expect(parseOnlineList(list())).toEqual(list());
  });

  it("keeps a display name of its own", () => {
    const own = list();
    own.games[0].displayName = "Pokémon Red / Blue";
    expect(parseOnlineList(own)?.games[0].displayName).toBe(
      "Pokémon Red / Blue",
    );
  });

  it.each<[string, (value: OnlineList) => unknown]>([
    ["a newer format", (value) => ({ ...value, format: 2 })],
    ["no origin", ({ origin: _, ...value }) => value],
    [
      "an origin nobody knows",
      (value) => ({ ...value, origin: { ...value.origin, source: "x" } }),
    ],
    [
      "edition 0",
      (value) => ({ ...value, origin: { ...value.origin, edition: 0 } }),
    ],
    ["no categories", (value) => ({ ...value, tiers: [] })],
    [
      "the same category twice",
      (value) => ({ ...value, tiers: [value.tiers[0], value.tiers[0]] }),
    ],
    [
      "a colour that is none",
      (value) => ({ ...value, tiers: [{ ...value.tiers[0], color: "red;}" }] }),
    ],
    ["no games", (value) => ({ ...value, games: [] })],
    [
      "the same game twice",
      (value) => ({ ...value, games: [value.games[0], value.games[0]] }),
    ],
    [
      "a cover from elsewhere",
      (value) => ({
        ...value,
        games: [{ ...value.games[0], coverUrl: "https://evil.example/a.jpg" }],
      }),
    ],
    ["no English title", (value) => ({ ...value, title: { de: "Test" } })],
    ["no object", () => "list"],
  ])("refuses %s", (_, change) => {
    expect(parseOnlineList(change(list()))).toBeNull();
  });
});
