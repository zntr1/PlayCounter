import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  comparePositions,
  neverPlayedUnranked,
  placement,
  tierRows,
  unrankedGames,
  type TierGame,
  type UnrankedSort,
} from "@playcounter/core/tierList";
import { getGameJournal, useAppStore, type GameIdentityRef } from "./store";

// docs/tier-list-plan.md, "Rules" and "Saved data".

const ref = (gameId: number, gameName: string): GameIdentityRef => ({
  gameId,
  source: "igdb",
  igdbId: gameId,
  gameName,
});
const elden = ref(1, "Elden Ring");
const hades = ref(2, "Hades");
const celeste = ref(3, "Celeste");
const portal = ref(4, "Portal 2");

const initial = useAppStore.getInitialState();
beforeEach(() => {
  const data = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: vi.fn((key: string, value: string) => {
      data.set(key, value);
    }),
  });
  useAppStore.setState(initial, true);
});
afterEach(async () => {
  await Promise.resolve();
  vi.unstubAllGlobals();
});

const pos = (game: GameIdentityRef) =>
  getGameJournal(useAppStore.getState(), game).tierPos;
const journal = (game: GameIdentityRef) =>
  getGameJournal(useAppStore.getState(), game);

/** A tier's games in the order the page shows them: positions first, then
 *  the most played. */
const shown = (games: { game: GameIdentityRef; seconds: number }[]) =>
  [...games]
    .sort(
      (left, right) =>
        comparePositions(pos(left.game), pos(right.game)) ||
        right.seconds - left.seconds,
    )
    .map((entry) => entry.game);

describe("the order inside a tier", () => {
  it("puts games with a position first, small first, and the rest after them", () => {
    expect(
      [undefined, 3, undefined, 1, 2].sort(
        (left, right) => comparePositions(left, right) || 0,
      ),
    ).toEqual([1, 2, 3, undefined, undefined]);
  });

  it("leaves games without a position to the caller (most played first)", () => {
    expect(comparePositions(undefined, undefined)).toBe(0);
  });
});

describe("a drop", () => {
  it("writes the middle between its two neighbours, and nothing else", () => {
    const writes = placement(
      [
        { key: "a", tierPos: 1 },
        { key: "b", tierPos: 2 },
        { key: "c", tierPos: 3 },
      ],
      "c",
      "b",
    );
    expect([...writes]).toEqual([["c", 1.5]]);
  });

  it("goes before the first or after the last placed game with one write", () => {
    const row = [
      { key: "a", tierPos: 1 },
      { key: "b", tierPos: 2 },
      { key: "c" },
    ];
    expect([...placement(row, "c", "a")]).toEqual([["c", 0]]);
    expect([...placement(row, "a", "c")]).toEqual([["a", 3]]);
  });

  it("at the very end, after games put into the tier later, places those too", () => {
    const row = [
      { key: "a", tierPos: 1 },
      { key: "b", tierPos: 2 },
      { key: "c" },
      { key: "d" },
    ];
    expect([...placement(row, "a", null)]).toEqual([
      ["c", 3],
      ["d", 4],
      ["a", 5],
    ]);
    expect([...placement(row, "a", "d")]).toEqual([
      ["c", 3],
      ["a", 4],
    ]);
  });

  it("first drag in a tier without positions: the whole row gets 1, 2, 3 … in the order it shows", () => {
    // Most played first: a, b, c, d. Dragging d between b and c.
    const writes = placement(
      [{ key: "a" }, { key: "b" }, { key: "c" }, { key: "d" }],
      "d",
      "c",
    );
    expect([...writes]).toEqual([
      ["a", 1],
      ["b", 2],
      ["d", 3],
      ["c", 4],
    ]);
  });

  it("into an empty tier gives the game place 1", () => {
    expect([...placement([], "a", null)]).toEqual([["a", 1]]);
  });

  it("renumbers when the gap between two neighbours is used up", () => {
    const tight = 1 + Number.EPSILON;
    const writes = placement(
      [
        { key: "a", tierPos: 1 },
        { key: "b", tierPos: tight },
        { key: "c", tierPos: 5 },
      ],
      "c",
      "b",
    );
    expect([...writes]).toEqual([
      ["a", 1],
      ["c", 2],
      ["b", 3],
    ]);
  });

  it("renumbers when two games share a position (two PCs dropped at the same place)", () => {
    const writes = placement(
      [
        { key: "a", tierPos: 2 },
        { key: "b", tierPos: 2 },
        { key: "c", tierPos: 9 },
      ],
      "c",
      "b",
    );
    expect([...writes]).toEqual([
      ["a", 1],
      ["c", 2],
      ["b", 3],
    ]);
  });
});

describe("placeInTier", () => {
  it("moves a game inside its tier and changes that one journal", () => {
    const state = useAppStore.getState();
    for (const game of [elden, hades, celeste]) state.setGameTier(game, "A");
    // Nobody reordered: most played first.
    const hours = [
      { game: elden, seconds: 300 },
      { game: hades, seconds: 200 },
      { game: celeste, seconds: 100 },
    ];
    state.placeInTier(celeste, "A", shown(hours), elden);
    expect(shown(hours)).toEqual([celeste, elden, hades]);

    const before = useAppStore.getState().gameJournals;
    useAppStore.getState().placeInTier(hades, "A", shown(hours), elden);
    expect(shown(hours)).toEqual([celeste, hades, elden]);
    const after = useAppStore.getState().gameJournals;
    const changed = Object.keys(after).filter(
      (key) => after[key] !== before[key],
    );
    expect(changed).toHaveLength(1);
  });

  it("moves a game from another tier, or from unranked, with a new tier date", () => {
    const state = useAppStore.getState();
    state.setGameTier(elden, "S");
    state.setGameTier(hades, "B");
    state.placeInTier(hades, "S", [elden], elden);
    state.placeInTier(portal, "S", [hades, elden], null);
    expect(journal(hades)).toMatchObject({ tier: "S" });
    expect(journal(portal)).toMatchObject({ tier: "S" });
    expect(Number.isFinite(Date.parse(journal(portal).tierAt!))).toBe(true);
    expect(
      shown([
        { game: elden, seconds: 900 },
        { game: hades, seconds: 1 },
        { game: portal, seconds: 1 },
      ]),
    ).toEqual([hades, elden, portal]);
  });

  it("keeps the tier date when the game only moves inside its tier", () => {
    const state = useAppStore.getState();
    state.setGameTier(elden, "A");
    state.setGameTier(hades, "A");
    const at = journal(hades).tierAt;
    state.placeInTier(hades, "A", [elden, hades], elden);
    expect(journal(hades).tierAt).toBe(at);
  });

  it("leaves the games a shelf hides where they are", () => {
    // The full row: elden, hidden portal, hades. The page shows elden, hades.
    const state = useAppStore.getState();
    for (const game of [elden, portal, hades]) state.setGameTier(game, "B");
    const hours = [
      { game: elden, seconds: 300 },
      { game: portal, seconds: 200 },
      { game: hades, seconds: 100 },
    ];
    state.placeInTier(hades, "B", shown(hours), elden);
    expect(shown(hours)).toEqual([hades, elden, portal]);
  });
});

describe("a tier set somewhere else", () => {
  it("puts a game newly put into a tier from the card menu at the end of that tier", () => {
    const state = useAppStore.getState();
    for (const game of [elden, hades]) state.setGameTier(game, "A");
    state.placeInTier(hades, "A", [elden, hades], elden);
    // Celeste had a place at the front of S; the menu moves it to A.
    state.setGameTier(celeste, "S");
    state.placeInTier(celeste, "S", [celeste], null);
    state.setGameTier(celeste, "A");
    expect(
      shown([
        { game: elden, seconds: 1 },
        { game: hades, seconds: 1 },
        { game: celeste, seconds: 9999 },
      ]),
    ).toEqual([hades, elden, celeste]);
  });

  it("from the selection bar does the same", () => {
    const state = useAppStore.getState();
    state.setGameTier(elden, "S");
    state.placeInTier(elden, "S", [elden], null);
    state.setGameTiers([elden], "C");
    expect(journal(elden)).toMatchObject({ tier: "C" });
    expect(pos(elden)).toBeUndefined();
  });

  it("keeps the place when the menu picks the tier the game is in", () => {
    const state = useAppStore.getState();
    state.setGameTier(elden, "S");
    state.setGameTier(hades, "S");
    state.placeInTier(hades, "S", [elden, hades], elden);
    const place = pos(hades);
    state.setGameTier(hades, "S");
    expect(pos(hades)).toBe(place);
  });

  it("takes the place away with the tier", () => {
    const state = useAppStore.getState();
    state.setGameTier(elden, "S");
    state.placeInTier(elden, "S", [elden], null);
    state.setGameTier(elden, null);
    expect(journal(elden)).not.toHaveProperty("tierPos");
    expect(journal(elden)).not.toHaveProperty("tier");
  });
});

describe("the page's lists", () => {
  const game = (
    key: string,
    hours: number,
    more: Partial<TierGame> = {},
  ): TierGame => ({ key, name: key, seconds: hours * 3600, ...more });

  it("a tier nobody has reordered keeps today's order: most played first", () => {
    const rows = tierRows([
      game("Celeste", 5, { tier: "A" }),
      game("Hades", 90, { tier: "A" }),
      game("Elden Ring", 120, { tier: "S" }),
      game("Unranked", 999),
    ]);
    expect(rows.A.map((entry) => entry.key)).toEqual(["Hades", "Celeste"]);
    expect(rows.S.map((entry) => entry.key)).toEqual(["Elden Ring"]);
    expect(rows.F).toEqual([]);
  });

  it("puts the placed games first in their order, the rest most played after them", () => {
    const rows = tierRows([
      game("Most played", 300, { tier: "B" }),
      game("Second", 1, { tier: "B", tierPos: 2 }),
      game("First", 1, { tier: "B", tierPos: 1 }),
      game("Less played", 30, { tier: "B" }),
    ]);
    expect(rows.B.map((entry) => entry.key)).toEqual([
      "First",
      "Second",
      "Most played",
      "Less played",
    ]);
  });

  it("hides never played games from Unranked until asked to show them", () => {
    const games = [
      game("Played", 2),
      game("Never played", 0),
      game("Ranked", 9, { tier: "S" }),
    ];
    expect(unrankedGames(games, "played", "", false).map((g) => g.key)).toEqual(
      ["Played"],
    );
    expect(unrankedGames(games, "played", "", true).map((g) => g.key)).toEqual([
      "Played",
      "Never played",
    ]);
    expect(neverPlayedUnranked(games)).toBe(1);
  });

  it("finds an unranked game by a part of its name, any case", () => {
    const games = [game("Hollow Knight", 2), game("Hades", 3)];
    expect(
      unrankedGames(games, "played", "hOLL", false).map((g) => g.key),
    ).toEqual(["Hollow Knight"]);
  });

  it("sorts Unranked by most played, last played or name", () => {
    const games = [
      game("Zelda", 5, { lastPlayedAt: "2026-01-01T00:00:00.000Z" }),
      game("Doom", 50, { lastPlayedAt: "2025-01-01T00:00:00.000Z" }),
      game("Celeste", 1, { lastPlayedAt: "2026-06-01T00:00:00.000Z" }),
    ];
    const keys = (sort: UnrankedSort) =>
      unrankedGames(games, sort, "", false).map((g) => g.key);
    expect(keys("played")).toEqual(["Doom", "Zelda", "Celeste"]);
    expect(keys("recent")).toEqual(["Celeste", "Zelda", "Doom"]);
    expect(keys("name")).toEqual(["Celeste", "Doom", "Zelda"]);
  });
});
