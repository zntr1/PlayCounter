import { describe, expect, it } from "vitest";
import type { GameSummary } from "@playcounter/core/library/ownGames";
import type {
  GameJournal,
  PersonalShelf,
} from "@playcounter/core/personalLibrary";
import type { GameIdentityRef } from "../store";
import { consoleShelves } from "./consoleShelves";

/* docs/console-mode-plan.md, "What the player sees" 3: the shelves in the top
   bar, their order, and which games each one shows. */

function game(
  gameId: number,
  name: string,
  extra: Partial<GameSummary> = {},
): GameSummary {
  return {
    kind: "game",
    gameId,
    name,
    coverUrl: "",
    source: null,
    sources: [],
    aliases: [{ gameId, source: null }],
    totalSeconds: 3600,
    sessionSeconds: 3600,
    archivedSeconds: 0,
    adjustmentSeconds: 0,
    recordedSeconds: 3600,
    sessionCount: 1,
    historyGameKey: null,
    lastPlayedAt: "2026-11-01T12:00:00.000Z",
    exeNames: [],
    emulatorLabels: [],
    emulatorIds: [],
    emulatorContentKeys: [],
    libraryImports: [],
    providerFloorSeconds: 0,
    launchable: true,
    ...extra,
  } as GameSummary;
}

function journals(
  entries: Record<number, Partial<GameJournal>>,
): (ref: GameIdentityRef) => GameJournal {
  return (ref) => ({
    game: ref,
    note: "",
    favorite: false,
    status: null,
    shelfIds: [],
    activePlaythroughId: null,
    playthroughs: [],
    ...entries[ref.gameId],
  });
}

const ids = (games: readonly GameSummary[]) => games.map((g) => g.gameId);

describe("console mode shelves", () => {
  const eldenRing = game(1, "Elden Ring", {
    lastPlayedAt: "2026-12-04T20:00:00.000Z",
    addedAt: "2026-01-10T00:00:00.000Z",
  });
  const hades = game(2, "Hades II", {
    lastPlayedAt: "2026-12-02T20:00:00.000Z",
    addedAt: "2026-11-20T00:00:00.000Z",
  });
  const balatro = game(3, "Balatro", {
    lastPlayedAt: "2026-08-01T20:00:00.000Z",
    addedAt: "2025-05-01T00:00:00.000Z",
  });
  const rpgShelf: PersonalShelf = { id: "rpg", name: "RPGs" };
  const couchShelf: PersonalShelf = { id: "couch", name: "Couch" };

  it("lists Recently played, In progress, Favorites, Recently added, the player's own shelves in their order, then All games", () => {
    const shelves = consoleShelves(
      [eldenRing, hades, balatro],
      journals({
        1: { status: "playing", favorite: true, shelfIds: ["rpg"] },
        3: { shelfIds: ["couch"] },
      }),
      [rpgShelf, couchShelf],
    );

    expect(shelves.map((shelf) => shelf.id)).toEqual([
      "recent",
      "inProgress",
      "favorites",
      "added",
      "shelf:rpg",
      "shelf:couch",
      "all",
    ]);
    expect(shelves.find((s) => s.id === "shelf:rpg")?.name).toBe("RPGs");
    expect(ids(shelves.find((s) => s.id === "inProgress")!.games)).toEqual([1]);
    expect(ids(shelves.find((s) => s.id === "favorites")!.games)).toEqual([1]);
    expect(ids(shelves.find((s) => s.id === "shelf:couch")!.games)).toEqual([
      3,
    ]);
  });

  it("leaves out a shelf with no games", () => {
    const shelves = consoleShelves([eldenRing, hades], journals({}), [
      rpgShelf,
    ]);

    expect(shelves.map((shelf) => shelf.id)).toEqual([
      "recent",
      "added",
      "all",
    ]);
  });

  it("shows no game without a launch file, in any shelf", () => {
    const noFile = game(4, "Cyberpunk 2077", {
      launchable: false,
      addedAt: "2026-12-01T00:00:00.000Z",
    });
    const shelves = consoleShelves(
      [eldenRing, noFile],
      journals({ 4: { status: "playing", favorite: true, shelfIds: ["rpg"] } }),
      [rpgShelf],
    );

    for (const shelf of shelves) expect(ids(shelf.games)).not.toContain(4);
    expect(shelves.map((shelf) => shelf.id)).not.toContain("shelf:rpg");
  });

  it("keeps a game a hidden shelf keeps out of All games out of Recently played, In progress, Recently added and All games, as My Games does", () => {
    const secret: PersonalShelf = {
      id: "secret",
      name: "Secret",
      hiddenIn: ["all"],
    };
    const shelves = consoleShelves(
      [eldenRing, hades],
      journals({ 2: { status: "playing", shelfIds: ["secret"] } }),
      [secret],
    );

    for (const id of ["recent", "added", "all"]) {
      expect(ids(shelves.find((s) => s.id === id)!.games)).toEqual([1]);
    }
    expect(shelves.map((s) => s.id)).not.toContain("inProgress");
    // The shelf the player filled still shows what is on it.
    expect(ids(shelves.find((s) => s.id === "shelf:secret")!.games)).toEqual([
      2,
    ]);
  });

  it("shows no tab for a shelf the player took out of console mode, hand-filled or from filters; its games stay on the other tabs", () => {
    const shelves = consoleShelves(
      [eldenRing, hades],
      journals({ 1: { shelfIds: ["rpg"] } }),
      [
        { ...rpgShelf, hideConsoleTab: true },
        {
          id: "played",
          name: "Played",
          filters: { played: "played" },
          hideConsoleTab: true,
        },
        couchShelf,
      ],
    );

    expect(shelves.map((shelf) => shelf.id)).toEqual([
      "recent",
      "added",
      "all",
    ]);
    expect(ids(shelves.find((s) => s.id === "all")!.games)).toEqual([1, 2]);
    expect(ids(shelves.find((s) => s.id === "recent")!.games)).toEqual([1, 2]);
  });

  it("puts a running game first in Recently played, then the rest by last played", () => {
    const running = game(3, "Balatro", {
      lastPlayedAt: "2026-08-01T20:00:00.000Z",
      activeStartedAt: "2026-12-05T10:00:00.000Z",
      playingNow: true,
    });
    const shelves = consoleShelves(
      [balatro, hades, eldenRing].map((g) => (g.gameId === 3 ? running : g)),
      journals({}),
      [],
    );

    expect(ids(shelves[0].games)).toEqual([3, 1, 2]);
  });

  it("leaves games never played out of Recently played; All games has them", () => {
    const unplayed = game(5, "ARC Raiders", {
      totalSeconds: 0,
      sessionSeconds: 0,
      recordedSeconds: 0,
      sessionCount: 0,
      lastPlayedAt: "",
    });
    const shelves = consoleShelves([eldenRing, unplayed], journals({}), []);

    expect(ids(shelves.find((s) => s.id === "recent")!.games)).toEqual([1]);
    expect(ids(shelves.find((s) => s.id === "all")!.games)).toEqual([5, 1]);
  });

  it("orders Recently added by the date the game joined, newest first, and All games by name", () => {
    const shelves = consoleShelves(
      [eldenRing, hades, balatro],
      journals({}),
      [],
    );

    expect(ids(shelves.find((s) => s.id === "added")!.games)).toEqual([
      2, 1, 3,
    ]);
    expect(ids(shelves.find((s) => s.id === "all")!.games)).toEqual([3, 1, 2]);
  });
});
