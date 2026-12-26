import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(),
  convertFileSrc: (value: string) => value,
}));
vi.mock("@tauri-apps/api/app", () => ({ getVersion: vi.fn() }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn(), save: vi.fn() }));

import { ownGamesFromState } from "@playcounter/core/library/ownGames";
import { STORAGE_KEY } from "../persistence";
import { useAppStore } from "../store";
import { hydrate } from "../tracker";
import {
  addLibrary,
  type AddOptions,
} from "@playcounter/core/account/addLibrary";
import {
  addPreview,
  addsNothing,
  leaveOutGames,
  numbersWithout,
} from "@playcounter/core/account/addPreview";
import { newOwnList } from "@playcounter/core/ownTierList";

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

// Phil, 2026-12-26: a PC that signs out and in again is not asked to add "+0".
describe("whether there is anything to ask", () => {
  it("is nothing when the account has all of the added library", () => {
    const there = account();
    expect(addsNothing(preview(there, structuredClone(there)))).toBe(true);
    expect(addsNothing(preview(there, {}))).toBe(true);
  });

  it("is something with one session more", () => {
    const there = account();
    const added = {
      ...there,
      sessions: [
        ...(there.sessions as unknown[]),
        session(HADES, 1, october(22)),
      ],
    };
    expect(addsNothing(preview(there, added))).toBe(false);
  });

  it("is something when only a note, a shelf or a game without time is new", () => {
    const there = account();
    const journal = {
      game: { ...HADES, source: "igdb" },
      playthroughs: [],
      shelfIds: [],
    };
    const note = { "igdb#200": { ...journal, note: "Try the spear" } };
    expect(addsNothing(preview(there, { gameJournals: note }))).toBe(false);
    const shelf = {
      gameJournals: { "igdb#200": { ...journal, shelfIds: ["s9"] } },
      personalShelves: [{ id: "s9", name: "Cozy" }],
    };
    expect(addsNothing(preview(there, shelf))).toBe(false);
    const game = {
      playcounterLibrary: [
        { gameId: 3, igdbId: 300, source: "igdb", name: "Stardew Valley" },
      ],
    };
    expect(addsNothing(preview(there, game))).toBe(false);
  });
});

// Phil, 2026-12-26: what changes the account is said, also when no number
// moves.
describe("what else comes along", () => {
  const nothing = { lists: [], shelves: [], decided: [], details: [] };
  const hades = (more: Saved) => ({
    gameJournals: {
      "igdb#200": {
        game: { ...HADES, source: "igdb" },
        playthroughs: [],
        shelfIds: [],
        ...more,
      },
    },
  });
  const list = newOwnList("l1", "Soulslikes", october(1));

  it.each<[string, Saved, object]>([
    ["a tier list", { tierLists: [list] }, { lists: ["Soulslikes"] }],
    [
      "a shelf without a game",
      { personalShelves: [{ id: "s9", name: "Cozy" }] },
      { shelves: ["Cozy"] },
    ],
    ["a tier", hades({ tier: "S" }), { decided: ["igdb#200"] }],
    ["a status", hades({ status: "finished" }), { decided: ["igdb#200"] }],
    ["the heart", hades({ favorite: true }), { decided: ["igdb#200"] }],
    [
      "a counter",
      hades({ counters: [{ id: "c1", name: "Deaths" }] }),
      { details: ["igdb#200"] },
    ],
    [
      "a playthrough",
      hades({ playthroughs: [{ id: "p1", name: "New Game+" }] }),
      { details: ["igdb#200"] },
    ],
    [
      "a cover",
      { customCoverArt: { "igdb#200": "https://covers.test/own.jpg" } },
      { details: ["igdb#200"] },
    ],
  ])("says %s", (_what, added, also) => {
    const shown = preview(account(), added);
    expect(shown.games).toEqual([]);
    expect(shown.also).toEqual({ ...nothing, ...also });
    expect(addsNothing(shown)).toBe(false);
  });

  it("does not say what the account has, or decided later", () => {
    const there = {
      ...account(),
      ...hades({ tier: "S", tierAt: october(9), counters: [{ id: "c1" }] }),
      tierLists: [list],
    };
    const same = preview(there, structuredClone(there));
    expect(same.also).toEqual(nothing);
    expect(addsNothing(same)).toBe(true);
    const older = preview(there, hades({ tier: "F", tierAt: october(2) }));
    expect(older.also).toEqual(nothing);
  });

  it("leaves a shelf with a game to the game's row", () => {
    const shown = preview(account(), laptop());
    expect(shown.also.shelves).toEqual([]);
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

// docs/account-merge-plan.md, "Step 7": every game in the window is ticked,
// and a game the player unticks is left out.
describe("games left out", () => {
  /** The row keys of the games with these names, as the window has them. */
  function keysOf(shown: ReturnType<typeof preview>, ...names: string[]) {
    const keys = names.map(
      (name) => shown.games.find((game) => game.name === name)?.key,
    );
    expect(keys.every(Boolean), names.join(", ")).toBe(true);
    return new Set(keys as string[]);
  }

  /** What the account would be with these games of `added` left out. */
  function joinedWithout(
    there: Saved,
    added: Saved,
    names: string[],
    options: AddOptions = {},
  ) {
    const all = addLibrary(there, added, options);
    const shown = addPreview(
      { there, joined: all.saved, report: all.report },
      added,
    );
    const leftOut = keysOf(shown, ...names);
    const kept = leaveOutGames(added, leftOut, all.saved);
    const joined = addLibrary(there, kept.saved, options);
    return { shown, leftOut, kept, joined };
  }

  const sessionsOf = (saved: Saved, gameId: number) =>
    (saved.sessions as { id: number; gameId: number }[])
      .filter((item) => item.gameId === gameId)
      .map((item) => item.id);

  /** The laptop with more of Stardew Valley than sessions: a Steam entry, a
   *  correction, a file, a game added by hand, a picked cover and banner,
   *  and an emulator game. */
  function laptopWithEverything(): Saved {
    return {
      ...laptop(),
      libraryImports: [
        {
          provider: "steam",
          externalId: "413150",
          gameId: 3,
          igdbId: 300,
          source: "igdb",
          name: "Stardew Valley",
          coverUrl: "https://covers.test/stardew.jpg",
          importedAt: "2026-10-01T12:00:00.000Z",
          lastReadAt: "2026-10-01T12:00:00.000Z",
          providerSeconds: 12 * H,
          linkedExeNames: ["Stardew Valley.exe"],
          linkedExeSources: ["igdb"],
        },
      ],
      playtimeAdjustments: { "igdb:3": 5 * H },
      exeCache: [
        {
          exeName: "Stardew Valley.exe",
          state: "matched",
          gameId: 3,
          igdbId: 300,
          source: "igdb",
          gameName: "Stardew Valley",
          coverUrl: "",
          lastCheckedAt: october(1),
        },
        {
          exeName: "Hades.exe",
          state: "matched",
          gameId: 2,
          igdbId: 200,
          source: "igdb",
          gameName: "Hades",
          coverUrl: "",
          lastCheckedAt: october(1),
        },
      ],
      playcounterLibrary: [
        {
          gameId: 3,
          igdbId: 300,
          source: "igdb",
          name: "Stardew Valley",
          coverUrl: "",
          addedAt: october(1),
        },
      ],
      customCoverArt: { "igdb#300": "https://covers.test/picked.jpg" },
      customHeroArt: { "igdb#300": "https://covers.test/banner.jpg" },
      emulatorMappings: [
        {
          contentKey: "switch:stardew",
          emulatorId: "ryujinx",
          label: "Ryujinx",
          contentKind: "title-id",
          contentValue: "0100E65002BB8000",
          display: "Stardew Valley",
          trust: "strong",
          decision: "game",
          gameId: 3,
          igdbId: 300,
          gameName: "Stardew Valley",
          source: "igdb",
          confidence: "user",
          decidedAt: october(1),
          lastSeenAt: october(1),
        },
      ],
    };
  }

  // Rule 2 and 3: a game the account has stays as the account has it.
  it("adds nothing of this PC for a game the account has: its sessions, note and shelves stay the account's", () => {
    const { joined } = joinedWithout(account(), laptop(), ["Hades"]);
    // The account's two Hades sessions, none of the laptop's.
    expect(sessionsOf(joined.saved, 2)).toHaveLength(2);
    expect(
      (joined.saved.gameJournals as Record<string, unknown>)["igdb#200"],
    ).toMatchObject({ note: "Bow build", shelfIds: ["s1"] });
    // The rest of the laptop is added.
    expect(sessionsOf(joined.saved, 3)).toHaveLength(5);
    expect(sessionsOf(joined.saved, 1)).toHaveLength(3);
  });

  // Rule 3: a game only this PC has is not in the library afterwards.
  it("leaves a game only this PC has out of the library entirely", () => {
    const there = account();
    const { joined } = joinedWithout(there, laptop(), ["Stardew Valley"]);
    expect(sessionsOf(joined.saved, 3)).toEqual([]);
    expect(
      (joined.saved.gameJournals as Record<string, unknown>)["igdb#300"],
    ).toBeUndefined();
    const after = addPreview(
      { there, joined: joined.saved, report: joined.report },
      laptop(),
    );
    expect(after.games.map((game) => game.name)).not.toContain(
      "Stardew Valley",
    );
    // Hades and Elden Ring, as before.
    expect(after.after.games).toBe(2);
  });

  // Rule 2: everything of the game, not only its sessions.
  it("leaves out its launcher entry, correction, files, the game added by hand, its picked cover and banner, and its emulator game", () => {
    const { joined } = joinedWithout(account(), laptopWithEverything(), [
      "Stardew Valley",
    ]);
    const saved = joined.saved;
    const imports = (saved.libraryImports ?? []) as { externalId: string }[];
    expect(imports.map((entry) => entry.externalId)).toEqual(["1245620"]);
    expect(saved.playtimeAdjustments ?? {}).toEqual({});
    expect(
      ((saved.exeCache ?? []) as { exeName: string }[]).map(
        (entry) => entry.exeName,
      ),
    ).toEqual(["Hades.exe"]);
    expect(saved.playcounterLibrary ?? []).toEqual([]);
    expect(saved.customCoverArt ?? {}).toEqual({});
    expect(saved.customHeroArt ?? {}).toEqual({});
    expect(saved.emulatorMappings ?? []).toEqual([]);
  });

  it("names the launcher entries it took out", () => {
    const { kept } = joinedWithout(account(), laptopWithEverything(), [
      "Stardew Valley",
    ]);
    expect(kept.imports).toEqual([
      expect.objectContaining({ provider: "steam", externalId: "413150" }),
    ]);
  });

  // Rule 4.
  it("does not add a shelf this PC brings only for games that are left out; a shelf with a kept game, or with no game, is added", () => {
    const added: Saved = {
      ...laptop(),
      personalShelves: [
        { id: "s9", name: "Cozy" },
        { id: "s8", name: "Farming" },
        { id: "s7", name: "Someday" },
      ],
    };
    const journals = added.gameJournals as Record<
      string,
      Record<string, unknown>
    >;
    journals["igdb#300"] = { ...journals["igdb#300"], shelfIds: ["s9", "s8"] };
    const { joined } = joinedWithout(account(), added, ["Stardew Valley"]);
    expect(
      (joined.saved.personalShelves as { name: string }[]).map(
        (shelf) => shelf.name,
      ),
    ).toEqual(["Roguelikes", "Cozy", "Someday"]);
  });

  // Rule 2: none of its folded time.
  it("adds none of its folded time: this PC's totals lose its hours", () => {
    const added: Saved = {
      ...laptop(),
      installUuid: "22222222-2222-4222-8222-222222222222",
      archivedSeconds: 50 * H,
      archivedGameSeconds: { "igdb:3": 20 * H, "igdb:2": 30 * H },
      archivedPlaythroughSeconds: { "pt-stardew": 20 * H },
    };
    const journals = added.gameJournals as Record<
      string,
      Record<string, unknown>
    >;
    journals["igdb#300"] = {
      ...journals["igdb#300"],
      playthroughs: [{ id: "pt-stardew", name: "Year 1" }],
    };
    const { joined } = joinedWithout(account(), added, ["Stardew Valley"]);
    expect(joined.folded?.totals).toEqual({
      archivedSeconds: 30 * H,
      archivedGameSeconds: { "igdb:2": 30 * H },
      archivedPlaythroughSeconds: {},
    });
  });

  // Rule 9: what the app tracked while the window was open.
  it("also leaves out a session of the game that ended after the window was shown", () => {
    const there = account();
    const added = laptop();
    const all = addLibrary(there, added);
    const shown = addPreview(
      { there, joined: all.saved, report: all.report },
      added,
    );
    const later = {
      ...added,
      sessions: [
        session(STARDEW, 1, "2026-12-02T18:00:00.000Z"),
        ...(added.sessions as unknown[]),
      ],
    };
    const kept = leaveOutGames(
      later,
      keysOf(shown, "Stardew Valley"),
      all.saved,
    );
    expect(sessionsOf(kept.saved, 3)).toEqual([]);
    expect(sessionsOf(kept.saved, 2)).toHaveLength(2);
  });

  it("changes nothing when nothing is left out", () => {
    const there = account();
    const added = laptopWithEverything();
    const all = addLibrary(there, added);
    expect(leaveOutGames(added, new Set(), all.saved)).toEqual({
      saved: added,
      imports: [],
    });
  });

  // Rule 5: the numbers on top count only the ticked games.
  it.each([
    [["Stardew Valley"]],
    [["Hades"]],
    [["Elden Ring"]],
    [["Stardew Valley", "Hades"]],
    [["Stardew Valley", "Hades", "Elden Ring"]],
  ])("shows on top the numbers of the library joined without %j", (names) => {
    const there = account();
    const added = laptopWithEverything();
    const { shown, leftOut, joined } = joinedWithout(there, added, names);
    const truth = addPreview(
      { there, joined: joined.saved, report: joined.report },
      added,
    );
    expect(numbersWithout(shown, leftOut)).toEqual(truth.after);
  });
});

// docs/account-merge-plan.md, "Step 7": the covers flow into the account's
// picture.
describe("the account's picture", () => {
  it("is the picture its player picked, with the part they picked", () => {
    const there: Saved = {
      ...account(),
      profile: {
        picture: {
          game: {
            gameId: 2,
            source: "igdb",
            igdbId: 200,
            name: "Hades",
            coverUrl: "https://covers.test/hades.jpg",
          },
          x: 40,
          y: 30,
          zoom: 1.5,
        },
      },
    };
    expect(preview(there, laptop()).picture).toEqual({
      coverUrl: "https://covers.test/hades.jpg",
      crop: { x: 40, y: 30, zoom: 1.5 },
    });
  });

  it("is the cover of the account's most played game when its player picked none", () => {
    expect(preview(account(), laptop()).picture).toEqual({
      coverUrl: "https://covers.test/elden.jpg",
      crop: { x: 50, y: 22, zoom: 1 },
    });
  });

  it("is none for an account without a game that has a cover", () => {
    expect(preview({}, laptop()).picture).toBeNull();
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
