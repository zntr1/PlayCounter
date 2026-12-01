import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(),
  convertFileSrc: (value: string) => value,
}));
vi.mock("@tauri-apps/api/app", () => ({ getVersion: vi.fn() }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn(), save: vi.fn() }));

import { ownGamesFromState } from "../library/ownGames";
import { STORAGE_KEY } from "../persistence";
import { useAppStore } from "../store";
import { hydrate } from "../tracker";
import { addLibrary, type AddOptions } from "./addLibrary";
import { addPreview } from "./addPreview";

// What the window shows before a library is added (docs/account-merge-plan.md,
// "What the player sees", as Phil cut it down on 2026-12-01): the account's
// games, playtime and sessions before and after, and one row per game that
// brings something, with its sessions, the hours its playtime grows by, its
// note and its shelves. And what does not come along.

type Saved = Record<string, unknown>;
const H = 3600;

const ELDEN = { gameId: 1, igdbId: 100, gameName: "Elden Ring" };
const HADES = { gameId: 2, igdbId: 200, gameName: "Hades" };
const STARDEW = { gameId: 3, igdbId: 300, gameName: "Stardew Valley" };

let nextId = 1;
function session(game: typeof ELDEN, hours: number, startedAt: string) {
  return {
    id: nextId++,
    ...game,
    source: "igdb",
    exeName: `${game.gameName}.exe`,
    startedAt,
    endedAt: new Date(Date.parse(startedAt) + hours * H * 1000).toISOString(),
    durationSeconds: hours * H,
  };
}
const october = (day: number) =>
  `2026-10-${String(day).padStart(2, "0")}T18:00:00.000Z`;

/** The account, made on the desktop: Hades tracked, Elden Ring from Steam. */
function account(): Saved {
  return {
    sessions: [session(HADES, 1, october(20)), session(HADES, 1, october(21))],
    libraryImports: [
      {
        provider: "steam",
        externalId: "1245620",
        gameId: 1,
        igdbId: 100,
        source: "igdb",
        name: "Elden Ring",
        coverUrl: "https://covers.test/elden.jpg",
        importedAt: "2026-11-28T12:00:00.000Z",
        lastReadAt: "2026-11-28T12:00:00.000Z",
        providerSeconds: 100 * H,
        linkedExeNames: ["eldenring.exe"],
        linkedExeSources: ["igdb"],
      },
    ],
    gameJournals: {
      "igdb#200": {
        game: { ...HADES, source: "igdb" },
        playthroughs: [],
        note: "Bow build",
        shelfIds: ["s1"],
      },
    },
    personalShelves: [{ id: "s1", name: "Roguelikes" }],
  };
}

/** The laptop, used without an account. Its 30 h of Elden Ring were played
 *  through the same Steam account: Steam's 100 h already hold them. */
function laptop(): Saved {
  return {
    sessions: [
      ...[1, 2, 3].map((day) => session(ELDEN, 10, october(day))),
      ...[4, 5].map((day) => session(HADES, 2, october(day))),
      ...[6, 7, 8, 9, 10].map((day) => session(STARDEW, 2, october(day))),
    ],
    gameJournals: {
      "igdb#200": {
        game: { ...HADES, source: "igdb" },
        playthroughs: [],
        note: "Try the spear",
        shelfIds: ["s9"],
      },
      "igdb#300": {
        game: { ...STARDEW, source: "igdb" },
        playthroughs: [],
        note: "Year 3: the community center",
        shelfIds: ["s9"],
      },
    },
    personalShelves: [{ id: "s9", name: "Cozy" }],
  };
}

function preview(there: Saved, added: Saved, options: AddOptions = {}) {
  const joined = addLibrary(there, added, options);
  return addPreview(
    { there, joined: joined.saved, report: joined.report },
    added,
  );
}

beforeEach(() => {
  nextId = 1;
});

describe("the account before and after", () => {
  it("counts games, playtime and sessions, and no hour twice", () => {
    const shown = preview(account(), laptop());
    // Hades 2 h tracked, Elden Ring 100 h from Steam.
    expect(shown.before).toEqual({
      games: 2,
      playtimeSeconds: 102 * H,
      sessions: 2,
    });
    // Elden Ring stays at 100 h, Hades 2 + 4 h, Stardew Valley 10 h.
    expect(shown.after).toEqual({
      games: 3,
      playtimeSeconds: 116 * H,
      sessions: 12,
    });
  });

  it("is unchanged when the added library has nothing the account lacks", () => {
    const shown = preview(account(), {});
    expect(shown.after).toEqual(shown.before);
    expect(shown.games).toEqual([]);
    expect(shown.notAdded).toEqual([]);
  });
});

describe("one row per game that brings something", () => {
  it("says for each game its sessions and the hours its playtime grows by, most hours first", () => {
    const shown = preview(account(), laptop());
    expect(
      shown.games.map(({ name, isNew, sessions, addedSeconds }) => ({
        name,
        isNew,
        sessions,
        addedSeconds,
      })),
    ).toEqual([
      {
        name: "Stardew Valley",
        isNew: true,
        sessions: 5,
        addedSeconds: 10 * H,
      },
      { name: "Hades", isNew: false, sessions: 2, addedSeconds: 4 * H },
      { name: "Elden Ring", isNew: false, sessions: 3, addedSeconds: 0 },
    ]);
  });

  it("adds up to what the playtime on top grows by", () => {
    const shown = preview(account(), laptop());
    expect(shown.games.reduce((sum, game) => sum + game.addedSeconds, 0)).toBe(
      shown.after.playtimeSeconds - shown.before.playtimeSeconds,
    );
  });

  it("says how long the sessions are that a launcher's hours already hold", () => {
    const shown = preview(account(), laptop());
    const elden = shown.games.find((game) => game.name === "Elden Ring");
    expect(elden).toMatchObject({ sessionSeconds: 30 * H, addedSeconds: 0 });
  });

  it("shows the note this PC brings and the shelves it puts the game on", () => {
    const shown = preview(account(), laptop());
    const byName = new Map(shown.games.map((game) => [game.name, game]));
    expect(byName.get("Stardew Valley")).toMatchObject({
      note: "Year 3: the community center",
      shelves: ["Cozy"],
    });
    // The account's own note and shelf are not news.
    expect(byName.get("Hades")).toMatchObject({
      note: "Try the spear",
      shelves: ["Cozy"],
    });
    expect(byName.get("Elden Ring")).toMatchObject({ note: null, shelves: [] });
  });

  it("shows no note and no shelf the account already has", () => {
    const there = account();
    const shown = preview(there, {
      sessions: [session(HADES, 1, october(25))],
      gameJournals: {
        "igdb#200": {
          game: { ...HADES, source: "igdb" },
          playthroughs: [],
          note: "Bow build",
          shelfIds: ["s1"],
        },
      },
      personalShelves: [{ id: "s1", name: "Roguelikes" }],
    });
    expect(shown.games).toHaveLength(1);
    expect(shown.games[0]).toMatchObject({ note: null, shelves: [] });
  });

  it("lists a game that only brings a note or a shelf, without hours", () => {
    const shown = preview(account(), {
      gameJournals: {
        "igdb#200": {
          game: { ...HADES, source: "igdb" },
          playthroughs: [],
          note: "Spear!",
        },
      },
    });
    expect(shown.games).toEqual([
      expect.objectContaining({
        name: "Hades",
        isNew: false,
        sessions: 0,
        addedSeconds: 0,
        note: "Spear!",
      }),
    ]);
  });

  it("gives a row the game's cover when the library knows one", () => {
    const shown = preview(account(), laptop());
    expect(
      shown.games.find((game) => game.name === "Elden Ring")?.coverUrl,
    ).toBe("https://covers.test/elden.jpg");
  });
});

describe("what was deleted in the account", () => {
  it("is listed as not added at a sign-in, by game", () => {
    const added = laptop();
    const gone = (added.sessions as { id: number }[])[3]; // Hades, 2 h
    const shown = preview(account(), added, {
      deleted: new Set([`session ${gone.id}`]),
    });
    expect(shown.notAdded).toEqual([
      expect.objectContaining({ name: "Hades", sessions: 1, seconds: 2 * H }),
    ]);
    const hades = shown.games.find((game) => game.name === "Hades");
    expect(hades).toMatchObject({ sessions: 1, addedSeconds: 2 * H });
  });

  it("is marked as coming back with an imported file", () => {
    const added = laptop();
    const gone = (added.sessions as { id: number }[])[3];
    const shown = preview(account(), added, {
      deleted: new Set([`session ${gone.id}`]),
      bringBackDeleted: true,
    });
    expect(shown.notAdded).toEqual([]);
    const byName = new Map(shown.games.map((game) => [game.name, game]));
    expect(byName.get("Hades")).toMatchObject({ sessions: 2, cameBack: 1 });
    expect(byName.get("Stardew Valley")).toMatchObject({ cameBack: 0 });
  });
});

describe("the numbers are the ones My Games counts", () => {
  const stored = new Map<string, string>();
  beforeEach(() => {
    stored.clear();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => void stored.set(key, value),
      removeItem: (key: string) => void stored.delete(key),
      clear: () => stored.clear(),
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    useAppStore.setState(useAppStore.getInitialState(), true);
  });

  /** Games and playtime as My Games lists them once the app loaded `saved`. */
  function inMyGames(saved: Saved) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
    useAppStore.setState(useAppStore.getInitialState(), true);
    hydrate();
    const games = ownGamesFromState(useAppStore.getState());
    return {
      games: games.length,
      playtimeSeconds: games.reduce((sum, game) => sum + game.totalSeconds, 0),
      sessions: useAppStore.getState().recentSessions.length,
    };
  }

  it("matches the app for the account and for the joined library", () => {
    const there: Saved = {
      ...account(),
      // A game added by hand and a file matched to a game, both never played.
      playcounterLibrary: [
        {
          gameId: 4,
          igdbId: 400,
          source: "igdb",
          name: "Celeste",
          coverUrl: "",
          addedAt: october(1),
        },
      ],
      exeCache: [
        {
          exeName: "tunic.exe",
          state: "matched",
          gameId: 5,
          igdbId: 500,
          source: "igdb",
          gameName: "Tunic",
          coverUrl: "",
          lastCheckedAt: october(1),
        },
      ],
    };
    const added = laptop();
    const joined = addLibrary(there, added);
    const shown = addPreview(
      { there, joined: joined.saved, report: joined.report },
      added,
    );
    expect(shown.before).toEqual(inMyGames(there));
    expect(shown.after).toEqual(inMyGames(joined.saved));
  });
});
