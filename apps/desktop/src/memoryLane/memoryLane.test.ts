// @vitest-environment happy-dom
import type { DiscoverGame, DiscoverGamesResponse } from "@playcounter/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ownGamesFromState } from "@playcounter/core/library/ownGames";
import { STORAGE_KEY } from "../persistence";
import { useAppStore } from "../store";
import { hydrate } from "../tracker";
import {
  answerNotPlayed,
  answerPlayed,
  setFoundHours,
  takeBackNotPlayed,
  takeBackPlayed,
} from "./answers";
import { checkpointDue, fillDeck, isNewCard, platformPageUrl } from "./deck";
import { LANE_PLATFORMS, laneLifetime, platformEras } from "./platforms";
import { suggestedHours, timeToBeatSuggestions } from "./timeSuggestions";

/* Memory lane, from the sentences of docs/nostalgia-discover-plan.md. */

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn().mockResolvedValue(undefined),
  convertFileSrc: (value: string) => value,
}));

const PORTAL_2: DiscoverGame = {
  id: 11,
  igdbId: 72,
  name: "Portal 2",
  coverUrl: "https://images.igdb.com/igdb/image/upload/t_cover_big/co1rs4.jpg",
  source: "igdb",
  releaseYear: 2011,
};
const HALO_3: DiscoverGame = {
  id: 12,
  igdbId: 987,
  name: "Halo 3",
  coverUrl: "https://images.igdb.com/igdb/image/upload/t_cover_big/co1xhc.jpg",
  source: "igdb",
  releaseYear: 2007,
};

let storage: Map<string, string>;
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  storage = new Map();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  });
  // The server knows no file for these games; linking finds nothing.
  fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.endsWith("/api/library/reverse-resolve"))
      return Response.json({ error: "Game not found" }, { status: 404 });
    return Response.json({ games: [] });
  });
  vi.stubGlobal("fetch", fetchMock);
  useAppStore.setState(useAppStore.getInitialState(), true);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const cardOf = (name: string) =>
  ownGamesFromState(useAppStore.getState()).find((game) => game.name === name);

function restart() {
  useAppStore.setState(useAppStore.getInitialState(), true);
  hydrate();
}

describe("answers", () => {
  it("Played adds the game to My Games without a file", () => {
    answerPlayed(PORTAL_2);
    const card = cardOf("Portal 2");
    expect(card).toBeDefined();
    expect(card?.exeNames ?? []).toEqual([]);
  });

  it("Played asks the server for the game's known files, like Add game", async () => {
    answerPlayed(PORTAL_2);
    await vi.waitFor(() =>
      expect(
        fetchMock.mock.calls.some(([url]) =>
          String(url).endsWith("/api/library/reverse-resolve"),
        ),
      ).toBe(true),
    );
  });

  it("Undo of Played takes the game out of My Games again", () => {
    answerPlayed(PORTAL_2);
    takeBackPlayed(PORTAL_2);
    expect(cardOf("Portal 2")).toBeUndefined();
  });

  it("hours count toward the game's total, and My History gets no session", () => {
    answerPlayed(PORTAL_2);
    setFoundHours(PORTAL_2, 50);
    expect(cardOf("Portal 2")?.totalSeconds).toBe(50 * 3600);
    expect(useAppStore.getState().recentSessions).toEqual([]);
  });

  it("taking the hours away again leaves the game without hours", () => {
    answerPlayed(PORTAL_2);
    setFoundHours(PORTAL_2, 50);
    setFoundHours(PORTAL_2, null);
    expect(cardOf("Portal 2")?.totalSeconds).toBe(0);
  });

  it("a game answered Not played is remembered after a restart", () => {
    answerNotPlayed(HALO_3);
    restart();
    expect(useAppStore.getState().memoryLaneNotPlayed).toEqual([987]);
    expect(JSON.parse(storage.get(STORAGE_KEY)!).memoryLaneNotPlayed).toEqual([
      987,
    ]);
  });

  it("Undo of Not played forgets the answer", () => {
    answerNotPlayed(HALO_3);
    takeBackNotPlayed(HALO_3);
    restart();
    expect(useAppStore.getState().memoryLaneNotPlayed).toEqual([]);
  });
});

describe("which games show", () => {
  const isNew = () => isNewCard(useAppStore.getState());

  it("a game already in My Games never shows as a card", () => {
    answerPlayed(PORTAL_2);
    expect(isNew()(PORTAL_2)).toBe(false);
    expect(isNew()(HALO_3)).toBe(true);
  });

  it("a game from a launcher import is in My Games too", () => {
    useAppStore.setState({
      libraryImports: new Map([
        [
          "steam:620",
          {
            provider: "steam",
            externalId: "620",
            title: "Portal 2",
            igdbId: 72,
            gameId: 11,
            source: "igdb",
            playtimeSeconds: 3600,
          } as never,
        ],
      ]),
    });
    expect(isNew()(PORTAL_2)).toBe(false);
  });

  it("a game answered Not played never shows again, also after a restart", () => {
    answerNotPlayed(HALO_3);
    restart();
    expect(isNew()(HALO_3)).toBe(false);
  });

  it("Skip writes nothing, so the game shows again in the next round", () => {
    // Skip is no call at all: nothing to remember.
    restart();
    expect(isNew()(HALO_3)).toBe(true);
  });
});

describe("the deck", () => {
  const page = (
    games: DiscoverGame[],
    nextOffset: number | null,
  ): DiscoverGamesResponse => ({ games, nextOffset });
  const many = (from: number, count: number) =>
    Array.from({ length: count }, (_, index) => ({
      ...HALO_3,
      id: from + index,
      igdbId: from + index,
      name: `Game ${from + index}`,
    }));

  it("fetches the next page when fewer than 10 cards are left", async () => {
    const fetchPage = vi.fn(async (offset: number) =>
      page(many(offset, 50), offset + 50),
    );
    const first = await fillDeck(
      { cards: [], index: 0, nextOffset: 0 },
      fetchPage,
      () => true,
    );
    expect(fetchPage).toHaveBeenCalledTimes(1);
    expect(first.cards).toHaveLength(50);
    const later = await fillDeck(
      { ...first, index: 41 },
      fetchPage,
      () => true,
    );
    expect(fetchPage).toHaveBeenLastCalledWith(50);
    expect(later.cards).toHaveLength(100);
  });

  it("goes on to the next page when a whole page was answered before", async () => {
    const fetchPage = vi.fn(async (offset: number) =>
      page(many(offset, 50), offset < 100 ? offset + 50 : null),
    );
    const deck = await fillDeck(
      { cards: [], index: 0, nextOffset: 0 },
      fetchPage,
      (game) => game.igdbId! >= 60,
    );
    expect(deck.cards[0].igdbId).toBe(60);
    expect(deck.cards.length).toBeGreaterThanOrEqual(10);
  });

  it("stops when the server has no more games", async () => {
    const fetchPage = vi.fn(async () => page(many(1, 3), null));
    const deck = await fillDeck(
      { cards: [], index: 0, nextOffset: 0 },
      fetchPage,
      () => true,
    );
    expect(deck.nextOffset).toBeNull();
    const again = await fillDeck(deck, fetchPage, () => true);
    expect(fetchPage).toHaveBeenCalledTimes(1);
    expect(again.cards).toHaveLength(3);
  });

  it("never shows one game twice", async () => {
    const fetchPage = vi.fn(async (offset: number) =>
      page(many(offset === 0 ? 1 : 40, 50), offset === 0 ? 50 : null),
    );
    const deck = await fillDeck(
      { cards: [], index: 45, nextOffset: 0 },
      fetchPage,
      () => true,
    );
    const ids = deck.cards.map((card) => card.igdbId);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('asks "Keep going?" after every 10th answer, but not when no game is left', () => {
    expect(checkpointDue(9, true)).toBe(false);
    expect(checkpointDue(10, true)).toBe(true);
    expect(checkpointDue(20, true)).toBe(true);
    expect(checkpointDue(10, false)).toBe(false);
    expect(checkpointDue(0, true)).toBe(false);
  });
});

describe("the pick", () => {
  const xbox360 = LANE_PLATFORMS.find((platform) => platform.key === "x360")!;
  const pc = LANE_PLATFORMS.find((platform) => platform.key === "pc")!;

  it("picking a console sets the years to its lifetime", () => {
    expect(laneLifetime(xbox360, 2026)).toEqual({ from: 2005, to: 2016 });
  });

  it("a console still sold today runs to this year", () => {
    const switch1 = LANE_PLATFORMS.find(
      (platform) => platform.key === "switch",
    )!;
    expect(laneLifetime(switch1, 2026)).toEqual({ from: 2017, to: 2026 });
  });

  it('"Everything out by 2012" asks for every game up to 2012 on that platform', () => {
    const url = new URL(
      platformPageUrl("https://api.example", {
        platform: xbox360,
        from: 2007,
        to: 2012,
        scope: "upTo",
        order: "known",
        seed: 1,
        offset: 0,
      }),
    );
    expect(url.pathname).toBe("/api/discover/platform");
    expect(url.searchParams.get("platform")).toBe("12");
    expect(url.searchParams.get("to")).toBe("2012");
    expect(url.searchParams.has("from")).toBe(false);
    expect(url.searchParams.get("order")).toBe("known");
  });

  it('"Only out 2007–2012" also sets the start', () => {
    const url = new URL(
      platformPageUrl("https://api.example/", {
        platform: xbox360,
        from: 2007,
        to: 2012,
        scope: "within",
        order: "random",
        seed: 42,
        offset: 50,
      }),
    );
    expect(url.searchParams.get("from")).toBe("2007");
    expect(url.searchParams.get("order")).toBe("random");
    expect(url.searchParams.get("seed")).toBe("42");
    expect(url.searchParams.get("offset")).toBe("50");
  });

  it("groups the platforms by when they came out, PC on its own", () => {
    const eras = platformEras();
    expect(eras.map((era) => era.platforms.map((p) => p.key)[0])).toEqual([
      "pc",
      "nes",
      "ps2",
      "3ds",
      "ps5",
    ]);
    // Release order within an era.
    for (const era of eras.slice(1)) {
      const starts = era.platforms.map((platform) => platform.start);
      expect(starts).toEqual([...starts].sort((a, b) => a - b));
    }
    expect(eras.flatMap((era) => era.platforms)).toHaveLength(
      LANE_PLATFORMS.length,
    );
    expect(pc.end).toBeNull();
  });
});

describe("time-to-beat suggestions", () => {
  it("rounds 2 h+ to whole hours, 1–2 h to half hours, and under 1 h to quarter hours", () => {
    expect(suggestedHours(32_400)).toBe(9);
    expect(suggestedHours(31_320)).toBe(9); // 8.7 h
    expect(suggestedHours(5_400)).toBe(1.5);
    expect(suggestedHours(4_200)).toBe(1); // 1.17 h
    expect(suggestedHours(2_700)).toBe(0.75);
    expect(suggestedHours(300)).toBe(0.25); // minimum 15 min
  });

  it("returns distinct IGDB paces shortest first and drops missing or duplicate hour picks", () => {
    expect(timeToBeatSuggestions(undefined)).toEqual([]);
    expect(
      timeToBeatSuggestions({
        hastilySeconds: 31_320, // 9 h
        normallySeconds: 54_000, // 15 h
        completelySeconds: 79_200, // 22 h
        count: 420,
      }),
    ).toEqual([
      { pace: "hastily", hours: 9, seconds: 31_320 },
      { pace: "normally", hours: 15, seconds: 54_000 },
      { pace: "completely", hours: 22, seconds: 79_200 },
    ]);

    // When two paces round to the same hour, only one chip is kept so clicking never selects two.
    expect(
      timeToBeatSuggestions({
        hastilySeconds: 29_500, // 8.19 h -> 8 h
        normallySeconds: 30_200, // 8.39 h -> 8 h
        completelySeconds: 54_000, // 15 h
        count: 3,
      }).map((entry) => [entry.pace, entry.hours]),
    ).toEqual([
      ["hastily", 8],
      ["completely", 15],
    ]);
  });
});
