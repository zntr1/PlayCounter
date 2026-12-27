import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Session } from "@playcounter/shared";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(),
  convertFileSrc: (value: string) => value,
}));
vi.mock("@tauri-apps/api/app", () => ({ getVersion: vi.fn() }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn(), save: vi.fn() }));

import { commitLibraryImports } from "../library/commit";
import { providerFloors } from "@playcounter/core/library/playtimeFloor";
import type {
  AccountReading,
  LibraryImportCommit,
  LibraryImportEntry,
} from "@playcounter/core/library/types";
import { milestoneMetrics } from "@playcounter/core/milestones";
import { createPersistedPayload, STORAGE_KEY } from "../persistence";
import { createGameIdentityResolver, useAppStore } from "../store";
import { hydrate } from "../tracker";
import { addLibrary } from "@playcounter/core/account/addLibrary";

// Written from docs/account-merge-plan.md, "Part A: a second library is added
// to the account", "Which data is taken from both". `there` is the library
// that is there (the account's at a sign-in, the PC's at an import), `added`
// the one that is added. Nothing of `there` is ever lost.

type Saved = Record<string, unknown>;
const H = 3600;
const DESKTOP = "11111111-1111-4111-8111-111111111111";
const LAPTOP = "22222222-2222-4222-8222-222222222222";

let nextId = 1;
/** A session of Elden Ring (game 1, IGDB 100) unless said otherwise. */
function session(
  hours: number,
  startedAt: string,
  more: Partial<Session> = {},
): Session {
  const started = Date.parse(startedAt);
  return {
    id: nextId++,
    gameId: 1,
    igdbId: 100,
    source: "igdb",
    gameName: "Elden Ring",
    exeName: "eldenring.exe",
    startedAt,
    endedAt: new Date(started + hours * H * 1000).toISOString(),
    durationSeconds: hours * H,
    ...more,
  };
}
const sessionsOf = (saved: Saved) => saved.sessions as Session[];
const ids = (saved: Saved) =>
  sessionsOf(saved)
    .map((item) => item.id)
    .sort((left, right) => left - right);

beforeEach(() => {
  nextId = 1;
});

describe("sessions", () => {
  it("adds a session the library does not have, with its counts and its note", () => {
    const there = { sessions: [session(1, "2026-11-01T18:00:00.000Z")] };
    const played = session(2, "2026-10-05T18:00:00.000Z", {
      note: "Margit down",
      counts: { deaths: 12 },
    });

    const { saved, report } = addLibrary(there, { sessions: [played] });

    expect(ids(saved)).toEqual([1, 2]);
    expect(sessionsOf(saved).find((item) => item.id === 2)).toEqual(played);
    expect(report.kinds.session).toMatchObject({ added: 1, same: 0 });
    expect(report.sessionSeconds).toBe(2 * H);
  });

  it("keeps the newest first, as the app saves them", () => {
    const there = { sessions: [session(1, "2026-11-01T18:00:00.000Z")] };
    const added = {
      sessions: [
        session(1, "2026-11-20T18:00:00.000Z"),
        session(1, "2026-10-05T18:00:00.000Z"),
      ],
    };
    expect(
      sessionsOf(addLibrary(there, added).saved).map((item) => item.id),
    ).toEqual([2, 1, 3]);
  });

  it("holds a session with the same id once, and the one that is there stays", () => {
    const original = session(1, "2026-11-01T18:00:00.000Z");
    const there = {
      sessions: [{ ...original, note: "edited on the desktop" }],
    };
    const added = { sessions: [{ ...original, note: "edited on the laptop" }] };

    const { saved, report } = addLibrary(there, added);

    expect(sessionsOf(saved)).toEqual([
      { ...original, note: "edited on the desktop" },
    ]);
    expect(report.kinds.session).toMatchObject({ added: 0, same: 1 });
    expect(report.sessionSeconds).toBe(0);
  });

  // A PC keeps its newest sessions and folds the rest into its totals. An
  // older backup of that PC still lists them: their time is counted already.
  it("does not add a session again that the library folded into its totals", () => {
    const kept = session(1, "2026-11-01T18:00:00.000Z");
    const folded = session(3, "2025-03-01T18:00:00.000Z");
    const there = { sessions: [kept], archivedSeconds: 3 * H };

    const {
      saved,
      report,
      folded: totals,
    } = addLibrary(
      there,
      { sessions: [kept, folded], archivedSeconds: 9 * H, installUuid: LAPTOP },
      { held: new Set([`session ${folded.id}`]) },
    );

    expect(sessionsOf(saved)).toEqual([kept]);
    expect(report.kinds.session).toMatchObject({ added: 0, same: 2 });
    expect(report.sessionSeconds).toBe(0);
    // A library that shares sessions with this one: its totals cannot be
    // told apart either.
    expect(totals).toBeNull();
    expect(saved.archivedSeconds).toBe(3 * H);
  });

  it("names the hours it adds per game", () => {
    const hades = { gameId: 2, igdbId: 200, gameName: "Hades" };
    const { report } = addLibrary(
      { sessions: [] },
      {
        sessions: [
          session(2, "2026-10-05T18:00:00.000Z"),
          session(3, "2026-10-06T18:00:00.000Z"),
          session(1, "2026-10-07T18:00:00.000Z", hades),
        ],
      },
    );
    expect(report.sessionsByGame).toEqual([
      { key: "igdb:1", name: "Elden Ring", sessions: 2, seconds: 5 * H },
      { key: "igdb:2", name: "Hades", sessions: 1, seconds: 1 * H },
    ]);
  });

  describe("PlayStation play two running PCs both saw", () => {
    const live = { origin: "playstation" as const, console: "PS5" as const };

    it("is one session, the longer", () => {
      const seenHere = session(2, "2026-11-01T18:00:00.000Z", live);
      // The laptop noticed five minutes later and saw it end later.
      const seenThere = session(2.5, "2026-11-01T18:05:00.000Z", live);

      const { saved, report } = addLibrary(
        { sessions: [seenHere] },
        { sessions: [seenThere] },
      );

      expect(sessionsOf(saved)).toEqual([seenThere]);
      expect(report.consoleSessionsJoined).toBe(1);
      expect(report.kinds.session.added).toBe(0);
    });

    it("keeps the one that is there when it is the longer", () => {
      const seenHere = session(3, "2026-11-01T18:00:00.000Z", live);
      const seenThere = session(2, "2026-11-01T18:05:00.000Z", live);
      expect(
        sessionsOf(
          addLibrary({ sessions: [seenHere] }, { sessions: [seenThere] }).saved,
        ),
      ).toEqual([seenHere]);
    });

    it("finds it among several of that game, also one that was just added", () => {
      const first = session(1, "2026-11-01T18:00:00.000Z", live);
      const second = session(1, "2026-11-02T18:00:00.000Z", live);
      const onPc = session(1, "2026-11-01T18:00:00.000Z");
      // The laptop saw the second evening longer, and so did a third PC
      // whose session came to the laptop.
      const longer = session(2, "2026-11-02T18:00:00.000Z", live);
      const longest = session(3, "2026-11-02T18:00:00.000Z", live);

      const { saved, report } = addLibrary(
        { sessions: [second, onPc, first] },
        { sessions: [longer, longest] },
      );

      expect(sessionsOf(saved)).toEqual([longest, onPc, first]);
      expect(report.consoleSessionsJoined).toBe(2);
    });

    it("keeps two that do not overlap, and two of different games", () => {
      const evening = session(2, "2026-11-01T18:00:00.000Z", live);
      const nextDay = session(2, "2026-11-02T18:00:00.000Z", live);
      const otherGame = session(2, "2026-11-01T18:30:00.000Z", {
        ...live,
        gameId: 2,
        igdbId: 200,
        gameName: "Hades",
      });
      expect(
        ids(
          addLibrary(
            { sessions: [evening] },
            { sessions: [nextDay, otherGame] },
          ).saved,
        ),
      ).toEqual([1, 2, 3]);
    });
  });

  it("adds sessions timed or logged by hand as they are, also at the same time", () => {
    const logged = { origin: "manual" as const };
    const here = session(2, "2026-11-01T18:00:00.000Z", logged);
    const elsewhere = session(2, "2026-11-01T18:00:00.000Z", logged);
    expect(
      ids(addLibrary({ sessions: [here] }, { sessions: [elsewhere] }).saved),
    ).toEqual([1, 2]);
  });

  it("adds sessions tracked on two PCs at the same time: both ran", () => {
    const here = session(2, "2026-11-01T18:00:00.000Z");
    const elsewhere = session(2, "2026-11-01T18:30:00.000Z");
    expect(
      ids(addLibrary({ sessions: [here] }, { sessions: [elsewhere] }).saved),
    ).toEqual([1, 2]);
  });
});

/* Launcher hours, through the app: each PC's library is made the way the app
   makes it (sessions, a launcher import), the two are joined, and the joined
   library is loaded as at a start. The hours are the ones every screen
   shows (milestoneMetrics, as in importedPlaytimeGrows.test.ts). */
describe("launcher hours", () => {
  const steamEntry: LibraryImportEntry = {
    provider: "steam",
    externalId: "1245620",
    gameId: 1,
    igdbId: 100,
    source: "igdb",
    name: "Elden Ring",
    coverUrl: "",
    importedAt: "2026-11-10T12:00:00.000Z",
    lastReadAt: "2026-11-10T12:00:00.000Z",
    providerSeconds: 100 * H,
    linkedExeNames: ["eldenring.exe"],
    linkedExeSources: ["igdb"],
  };
  const STEAM_A = { key: "a".repeat(32), name: "phil" };
  const STEAM_B = { key: "b".repeat(32), name: "phil-alt" };

  /** Steam is read: `hours` at `readAt`, by a launcher account when named. */
  function steamRead(
    hours: number,
    readAt: string,
    account?: { key: string; name: string },
  ): LibraryImportCommit {
    const reading: AccountReading | undefined = account && {
      ...account,
      seconds: hours * H,
      readAt,
    };
    return {
      entry: {
        ...steamEntry,
        providerSeconds: hours * H,
        importedAt: readAt,
        lastReadAt: readAt,
        ...(reading ? { accounts: [reading] } : {}),
      },
      metadata: {
        id: 1,
        igdbId: 100,
        name: "Elden Ring",
        coverUrl: "",
        source: "igdb",
      },
      exeCacheEntries: [],
      scopedLinks: [],
    };
  }

  function play(hours: number, startedAt: string) {
    useAppStore.setState((state) => ({
      recentSessions: [session(hours, startedAt), ...state.recentSessions],
    }));
  }

  /** A PC's library as it is saved, after `use` played and imported on it. */
  function library(installUuid: string, use: () => void): Saved {
    useAppStore.setState(useAppStore.getInitialState(), true);
    useAppStore.setState({ installUuid });
    use();
    return JSON.parse(
      JSON.stringify(createPersistedPayload(useAppStore.getState())),
    ) as Saved;
  }

  /** Loads a saved library as a start does. */
  function load(saved: Saved) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
    useAppStore.setState(useAppStore.getInitialState(), true);
    hydrate();
  }

  /** Elden Ring's hours, as every screen shows them. */
  function shownHours() {
    const state = useAppStore.getState();
    return milestoneMetrics({
      sessions: state.recentSessions,
      archivedSeconds: state.archivedSeconds,
      archivedGameSeconds: state.archivedGameSeconds,
      archivedConsoleSeconds: state.archivedConsoleSeconds,
      playtimeAdjustments: state.playtimeAdjustments,
      providerFloors: providerFloors(state.libraryImports.values()),
      resolveIgdbId: createGameIdentityResolver(
        state.gameMetadata,
        state.exeCache,
        state.libraryImports,
      ),
      verifiedContributions: 0,
    }).games.get("igdb#100")?.hours;
  }

  /** The hours after `added` joined `there`, loaded as at a start. */
  function joinedHours(there: Saved, added: Saved) {
    load(addLibrary(there, added).saved);
    return shownHours();
  }

  beforeEach(() => {
    const items = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (key: string, value: string) => items.set(key, value),
      removeItem: (key: string) => items.delete(key),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  describe("the laptop never imported: Steam 100 h on the desktop, 30 h tracked on the laptop before", () => {
    const desktop = () =>
      library(DESKTOP, () => {
        play(20, "2026-11-20T12:00:00.000Z");
        commitLibraryImports([steamRead(100, "2026-11-28T12:00:00.000Z")]);
      });
    const laptop = () =>
      library(LAPTOP, () => {
        play(18, "2026-10-05T12:00:00.000Z");
        play(12, "2026-10-12T12:00:00.000Z");
      });

    it("shows 100 h, not 130 h, when the laptop is added to the desktop's account", () => {
      const there = desktop();
      expect(shownHours()).toBe(100);
      expect(joinedHours(there, laptop())).toBe(100);
    });

    it("shows 100 h when the account was the laptop's and the desktop is added", () => {
      expect(joinedHours(laptop(), desktop())).toBe(100);
    });

    it("counts 2 h played after the read on top: 102 h", () => {
      const there = desktop();
      const added = library(LAPTOP, () => {
        play(18, "2026-10-05T12:00:00.000Z");
        play(12, "2026-10-12T12:00:00.000Z");
        play(2, "2026-11-29T12:00:00.000Z");
      });
      expect(joinedHours(there, added)).toBe(102);
      // And what is played after the join counts as before.
      play(1, "2026-12-01T12:00:00.000Z");
      expect(shownHours()).toBe(103);
    });

    it("holds one entry for the Steam game", () => {
      const { saved } = addLibrary(desktop(), laptop());
      expect(saved.libraryImports).toHaveLength(1);
    });
  });

  describe("the same Steam account on both: 100 h read on the desktop, 90 h read earlier on the laptop, 3 h tracked between", () => {
    const desktop = () =>
      library(DESKTOP, () => {
        commitLibraryImports([
          steamRead(100, "2026-11-28T12:00:00.000Z", STEAM_A),
        ]);
      });
    const laptop = () =>
      library(LAPTOP, () => {
        commitLibraryImports([
          steamRead(90, "2026-11-10T12:00:00.000Z", STEAM_A),
        ]);
        play(3, "2026-11-15T12:00:00.000Z");
      });

    it("shows 100 h: the later read holds the 3 h", () => {
      const added = laptop();
      expect(shownHours()).toBe(93);
      expect(joinedHours(desktop(), added)).toBe(100);
    });

    it("shows 100 h whichever of the two made the account", () => {
      expect(joinedHours(laptop(), desktop())).toBe(100);
    });

    it("holds one entry and one account, with the higher number", () => {
      const { saved } = addLibrary(desktop(), laptop());
      const entries = saved.libraryImports as LibraryImportEntry[];
      expect(entries).toHaveLength(1);
      expect(entries[0].providerSeconds).toBe(100 * H);
      expect(entries[0].accounts).toHaveLength(1);
      expect(entries[0].lastReadAt).toBe("2026-11-28T12:00:00.000Z");
      expect(entries[0].importedAt).toBe("2026-11-10T12:00:00.000Z");
    });
  });

  it("adds the hours of two Steam accounts: 100 h and 20 h are 120 h", () => {
    const desktop = library(DESKTOP, () => {
      commitLibraryImports([
        steamRead(100, "2026-11-28T12:00:00.000Z", STEAM_A),
      ]);
    });
    const laptop = library(LAPTOP, () => {
      commitLibraryImports([
        steamRead(20, "2026-11-10T12:00:00.000Z", STEAM_B),
      ]);
    });
    expect(joinedHours(desktop, laptop)).toBe(120);
    expect(joinedHours(laptop, desktop)).toBe(120);
  });

  it("counts what each of two Steam accounts played after its own read", () => {
    const desktop = library(DESKTOP, () => {
      commitLibraryImports([
        steamRead(100, "2026-11-28T12:00:00.000Z", STEAM_A),
      ]);
    });
    const laptop = library(LAPTOP, () => {
      commitLibraryImports([
        steamRead(20, "2026-11-10T12:00:00.000Z", STEAM_B),
      ]);
      // After the laptop's read, before the desktop's: the other account's
      // read does not hold it.
      play(3, "2026-11-15T12:00:00.000Z");
    });
    expect(joinedHours(desktop, laptop)).toBe(123);
  });

  it("takes the higher of the two when the laptop played a copy Steam never saw: Steam 2 h, 31 h tracked", () => {
    const desktop = library(DESKTOP, () => {
      play(1, "2026-11-20T12:00:00.000Z");
      commitLibraryImports([steamRead(2, "2026-11-28T12:00:00.000Z")]);
    });
    const laptop = library(LAPTOP, () => {
      play(30, "2026-10-05T12:00:00.000Z");
    });
    expect(joinedHours(desktop, laptop)).toBe(31);
  });

  it("counts a session both libraries have once: a laptop set up from the desktop's backup, 5 h played on it since", () => {
    const desktop = library(DESKTOP, () => {
      play(20, "2026-11-20T12:00:00.000Z");
      commitLibraryImports([steamRead(100, "2026-11-28T12:00:00.000Z")]);
    });
    // The laptop starts from the desktop's backup file and is played on.
    load(desktop);
    play(5, "2026-11-30T12:00:00.000Z");
    expect(shownHours()).toBe(105);
    const laptop = JSON.parse(
      JSON.stringify(createPersistedPayload(useAppStore.getState())),
    ) as Saved;

    expect(ids(addLibrary(desktop, laptop).saved)).toHaveLength(2);
    expect(joinedHours(desktop, laptop)).toBe(105);
    expect(joinedHours(laptop, desktop)).toBe(105);
  });

  it("keeps hours that count on top of Steam's when the laptop was set up from the desktop's backup", () => {
    const desktop = library(DESKTOP, () => {
      play(10, "2026-11-01T12:00:00.000Z");
      commitLibraryImports([steamRead(40, "2026-11-10T12:00:00.000Z")]);
      // 6 h of a copy Steam does not see: Steam still says 40 h afterwards.
      play(6, "2026-11-12T12:00:00.000Z");
      commitLibraryImports([steamRead(40, "2026-11-20T12:00:00.000Z")]);
    });
    expect(shownHours()).toBe(46);
    load(desktop);
    const laptop = JSON.parse(
      JSON.stringify(createPersistedPayload(useAppStore.getState())),
    ) as Saved;

    expect(joinedHours(desktop, laptop)).toBe(46);
  });

  it("takes a launcher game only one side has as it is", () => {
    const desktop = library(DESKTOP, () => {
      play(4, "2026-11-20T12:00:00.000Z");
    });
    const laptop = library(LAPTOP, () => {
      play(5, "2026-11-01T12:00:00.000Z");
      commitLibraryImports([
        steamRead(50, "2026-11-10T12:00:00.000Z", STEAM_A),
      ]);
      play(2, "2026-11-12T12:00:00.000Z");
    });
    expect(shownHours()).toBe(52);
    // The desktop's 4 h were played after the laptop's read.
    expect(joinedHours(desktop, laptop)).toBe(56);
  });

  it("leaves a launcher game alone when the added library has nothing of it", () => {
    const desktop = library(DESKTOP, () => {
      play(20, "2026-11-20T12:00:00.000Z");
      commitLibraryImports([steamRead(100, "2026-11-28T12:00:00.000Z")]);
    });
    const { saved } = addLibrary(desktop, {
      installUuid: LAPTOP,
      sessions: [
        session(3, "2026-10-01T12:00:00.000Z", {
          gameId: 2,
          igdbId: 200,
          gameName: "Hades",
        }),
      ],
    });
    // The very entry: nothing to send again for it.
    expect(saved.libraryImports).toEqual(desktop.libraryImports);
  });
});

describe("what was decided per game", () => {
  const journal = (more: Record<string, unknown> = {}) => ({
    game: { gameId: 1, source: "igdb", igdbId: 100 },
    note: "",
    favorite: false,
    status: null,
    shelfIds: [],
    activePlaythroughId: null,
    playthroughs: [],
    ...more,
  });
  const joined = (there: object, added: object) =>
    (
      addLibrary(
        { gameJournals: { "igdb#100": there } },
        { gameJournals: { "igdb#100": added } },
      ).saved.gameJournals as Record<string, Record<string, unknown>>
    )["igdb#100"];

  it("takes the journal of a game only the added library decided about", () => {
    const { saved, report } = addLibrary(
      { gameJournals: {} },
      { gameJournals: { "igdb#100": journal({ tier: "S" }) } },
    );
    expect(saved.gameJournals).toEqual({ "igdb#100": journal({ tier: "S" }) });
    expect(report.kinds.journal.added).toBe(1);
  });

  it("keeps both notes when they differ: the one that is there first, a blank line, the added one", () => {
    expect(
      joined(journal({ note: "Bow build" }), journal({ note: "Try the spear" }))
        .note,
    ).toBe("Bow build\n\nTry the spear");
  });

  it("keeps a note once when both wrote the same, and the only one when one side wrote", () => {
    expect(
      joined(journal({ note: "Bow build" }), journal({ note: "Bow build" }))
        .note,
    ).toBe("Bow build");
    expect(joined(journal(), journal({ note: "Try the spear" })).note).toBe(
      "Try the spear",
    );
    expect(joined(journal({ note: "Bow build" }), journal()).note).toBe(
      "Bow build",
    );
  });

  it("says how many notes it joined", () => {
    const { report } = addLibrary(
      { gameJournals: { "igdb#100": journal({ note: "Bow build" }) } },
      { gameJournals: { "igdb#100": journal({ note: "Try the spear" }) } },
    );
    expect(report.notesJoined).toBe(1);
  });

  it("is a favorite when either says so", () => {
    expect(joined(journal(), journal({ favorite: true })).favorite).toBe(true);
    expect(joined(journal({ favorite: true }), journal()).favorite).toBe(true);
    expect(joined(journal(), journal()).favorite).toBe(false);
  });

  describe("status and tier, both set", () => {
    const march = "2026-03-01T10:00:00.000Z";
    const june = "2026-06-01T10:00:00.000Z";

    it("takes the one set later", () => {
      expect(
        joined(
          journal({ status: "in-progress", statusAt: march }),
          journal({ status: "finished", statusAt: june }),
        ),
      ).toMatchObject({ status: "finished", statusAt: june });
      expect(
        joined(
          journal({ status: "finished", statusAt: june }),
          journal({ status: "in-progress", statusAt: march }),
        ),
      ).toMatchObject({ status: "finished", statusAt: june });
      expect(
        joined(
          journal({ tier: "B", tierAt: march }),
          journal({ tier: "S", tierAt: june }),
        ),
      ).toMatchObject({ tier: "S", tierAt: june });
    });

    it("takes the one with a date over the one without: that one is older", () => {
      expect(
        joined(
          journal({ status: "in-progress" }),
          journal({ status: "finished", statusAt: march }),
        ),
      ).toMatchObject({ status: "finished", statusAt: march });
      expect(
        joined(journal({ tier: "S", tierAt: march }), journal({ tier: "B" })),
      ).toMatchObject({ tier: "S", tierAt: march });
    });

    // docs/tier-list-plan.md: the place in the tier goes with the tier.
    it("takes the place in the tier from the side whose tier it takes", () => {
      expect(
        joined(
          journal({ tier: "B", tierAt: march, tierPos: 4 }),
          journal({ tier: "S", tierAt: june, tierPos: 1 }),
        ),
      ).toMatchObject({ tier: "S", tierPos: 1 });
      expect(
        joined(
          journal({ tier: "B", tierAt: march, tierPos: 4 }),
          journal({ tier: "S", tierAt: june }),
        ),
      ).not.toHaveProperty("tierPos");
      expect(
        joined(
          journal({ tier: "S", tierAt: june, tierPos: 4 }),
          journal({ tier: "B", tierAt: march, tierPos: 1 }),
        ),
      ).toMatchObject({ tier: "S", tierPos: 4 });
    });

    it("keeps the one that is there when neither has a date", () => {
      const result = joined(
        journal({ status: "in-progress", tier: "A" }),
        journal({ status: "finished", tier: "S" }),
      );
      expect(result).toMatchObject({ status: "in-progress", tier: "A" });
    });
  });

  it("takes a status or a tier only one side set", () => {
    expect(
      joined(
        journal({ tier: "A", tierAt: "2026-06-01T10:00:00.000Z" }),
        journal({ status: "finished", statusAt: "2026-03-01T10:00:00.000Z" }),
      ),
    ).toMatchObject({
      tier: "A",
      tierAt: "2026-06-01T10:00:00.000Z",
      status: "finished",
      statusAt: "2026-03-01T10:00:00.000Z",
    });
  });

  it("is on the shelves of both", () => {
    const shelf = (id: string) => ({ id, name: id });
    const { saved } = addLibrary(
      {
        personalShelves: [shelf("roguelikes"), shelf("backlog")],
        gameJournals: {
          "igdb#100": journal({ shelfIds: ["roguelikes", "backlog"] }),
        },
      },
      {
        personalShelves: [shelf("backlog"), shelf("co-op")],
        gameJournals: {
          "igdb#100": journal({ shelfIds: ["backlog", "co-op"] }),
        },
      },
    );
    expect(
      (saved.gameJournals as Record<string, { shelfIds: string[] }>)["igdb#100"]
        .shelfIds,
    ).toEqual(["roguelikes", "backlog", "co-op"]);
  });

  it("has the playthroughs of both; the same one stays as it is there, with both notes", () => {
    const first = {
      id: "p1",
      name: "First run",
      note: "Strength build",
      createdAt: "2026-03-01T10:00:00.000Z",
      completedAt: null,
    };
    const second = {
      id: "p2",
      name: "NG+",
      note: "",
      createdAt: "2026-06-01T10:00:00.000Z",
      completedAt: null,
    };
    expect(
      joined(
        journal({ playthroughs: [first], activePlaythroughId: "p1" }),
        journal({
          playthroughs: [
            { ...first, name: "Run 1", note: "Level vigor" },
            second,
          ],
          activePlaythroughId: "p2",
        }),
      ),
    ).toMatchObject({
      playthroughs: [
        { ...first, note: "Strength build\n\nLevel vigor" },
        second,
      ],
      activePlaythroughId: "p1",
    });
  });

  it("has the counters of both; the same one stays as it is there", () => {
    const deaths = {
      id: "deaths",
      shown: false,
      createdAt: "1970-01-01T00:00:00.000Z",
    };
    const wins = {
      id: "c-1",
      name: "Wins",
      shown: true,
      createdAt: "2026-06-01T10:00:00.000Z",
    };
    expect(
      joined(
        journal({ counters: [deaths] }),
        journal({ counters: [{ ...deaths, shown: true }, wins] }),
      ).counters,
    ).toEqual([deaths, wins]);
    // No counters set on one side means the ones every game starts with.
    expect(
      joined(journal(), journal({ counters: [deaths, wins] })).counters,
    ).toEqual([deaths, wins]);
  });
});

describe("shelves", () => {
  const shelf = (id: string, name: string, more: object = {}) => ({
    id,
    name,
    ...more,
  });
  const onShelves = (...shelfIds: string[]) => ({
    game: { gameId: 1, source: "igdb", igdbId: 100 },
    note: "",
    favorite: false,
    status: null,
    shelfIds,
    activePlaythroughId: null,
    playthroughs: [],
  });

  it("has the shelves of both, the added ones behind the ones that are there", () => {
    const { saved, report } = addLibrary(
      { personalShelves: [shelf("s1", "Roguelikes"), shelf("s2", "Backlog")] },
      { personalShelves: [shelf("s3", "Co-op"), shelf("s1", "Rogue-likes")] },
    );
    expect(saved.personalShelves).toEqual([
      shelf("s1", "Roguelikes"),
      shelf("s2", "Backlog"),
      shelf("s3", "Co-op"),
    ]);
    expect(report.kinds.shelf).toMatchObject({ added: 1, same: 1 });
  });

  it("makes two shelves with the same name one, the one that is there, with the games of both", () => {
    const { saved, report } = addLibrary(
      {
        personalShelves: [shelf("s1", "Backlog", { hiddenIn: ["all"] })],
        gameJournals: { "igdb#100": onShelves("s1") },
      },
      {
        personalShelves: [shelf("x9", " backlog ")],
        gameJournals: {
          "igdb#100": onShelves("x9"),
          "igdb#200": onShelves("x9"),
        },
      },
    );
    expect(saved.personalShelves).toEqual([
      shelf("s1", "Backlog", { hiddenIn: ["all"] }),
    ]);
    const journals = saved.gameJournals as Record<
      string,
      { shelfIds: string[] }
    >;
    expect(journals["igdb#100"].shelfIds).toEqual(["s1"]);
    expect(journals["igdb#200"].shelfIds).toEqual(["s1"]);
    expect(report.shelvesJoined).toEqual(["Backlog"]);
  });
});

describe("lists that are simply both", () => {
  it("has the games added by hand, the names and covers, the emulator games and the files that are no game of both", () => {
    const { saved } = addLibrary(
      {
        playcounterLibrary: [{ igdbId: 100, gameId: 1, name: "Elden Ring" }],
        gameMetadata: [{ source: "igdb", id: 1, name: "Elden Ring" }],
        emulatorMappings: [{ contentKey: "gba:zelda", emulatorId: "mgba" }],
        knownEmulators: [{ emulatorId: "mgba" }],
        rejectedGameFiles: [{ exeName: "tool.exe", source: "igdb", gameId: 1 }],
        customCoverArt: { "igdb:1": "https://cdn.example/er-there.jpg" },
      },
      {
        playcounterLibrary: [
          { igdbId: 100, gameId: 1, name: "ELDEN RING" },
          { igdbId: 200, gameId: 2, name: "Hades" },
        ],
        gameMetadata: [
          { source: "igdb", id: 1, name: "ELDEN RING" },
          { source: "igdb", id: 2, name: "Hades" },
        ],
        emulatorMappings: [{ contentKey: "gba:metroid", emulatorId: "mgba" }],
        knownEmulators: [{ emulatorId: "mgba" }, { emulatorId: "dolphin" }],
        rejectedGameFiles: [
          { exeName: "Tool.exe", source: "igdb", gameId: 1 },
          { exeName: "other.exe", source: "igdb", gameId: 2 },
        ],
        customCoverArt: {
          "igdb:1": "https://cdn.example/er-added.jpg",
          "igdb:2": "https://cdn.example/hades.jpg",
        },
        customHeroArt: { "igdb:2": "https://cdn.example/hades-wide.jpg" },
      },
    );
    expect(saved.playcounterLibrary).toEqual([
      { igdbId: 100, gameId: 1, name: "Elden Ring" },
      { igdbId: 200, gameId: 2, name: "Hades" },
    ]);
    expect(saved.gameMetadata).toEqual([
      { source: "igdb", id: 1, name: "Elden Ring" },
      { source: "igdb", id: 2, name: "Hades" },
    ]);
    expect(saved.emulatorMappings).toEqual([
      { contentKey: "gba:zelda", emulatorId: "mgba" },
      { contentKey: "gba:metroid", emulatorId: "mgba" },
    ]);
    expect(saved.knownEmulators).toEqual([
      { emulatorId: "mgba" },
      { emulatorId: "dolphin" },
    ]);
    expect(saved.rejectedGameFiles).toEqual([
      { exeName: "tool.exe", source: "igdb", gameId: 1 },
      { exeName: "other.exe", source: "igdb", gameId: 2 },
    ]);
    expect(saved.customCoverArt).toEqual({
      "igdb:1": "https://cdn.example/er-there.jpg",
      "igdb:2": "https://cdn.example/hades.jpg",
    });
    expect(saved.customHeroArt).toEqual({
      "igdb:2": "https://cdn.example/hades-wide.jpg",
    });
  });

  describe("this file is that game", () => {
    const file = (exeName: string, gameId: number, gameName: string) => ({
      exeName,
      state: "matched",
      gameId,
      source: "igdb",
      gameName,
      lastCheckedAt: "2026-11-01T10:00:00.000Z",
    });

    it("has the files of both", () => {
      const { saved } = addLibrary(
        { exeCache: [file("eldenring.exe", 1, "Elden Ring")] },
        { exeCache: [file("Hades.exe", 2, "Hades")] },
      );
      expect(saved.exeCache).toEqual([
        file("eldenring.exe", 1, "Elden Ring"),
        file("Hades.exe", 2, "Hades"),
      ]);
    });

    it("keeps the one that is there when a file points to two games, and says so", () => {
      const { saved, report } = addLibrary(
        { exeCache: [file("Game.exe", 1, "Elden Ring")] },
        { exeCache: [file("game.exe", 2, "Hades")] },
      );
      expect(saved.exeCache).toEqual([file("Game.exe", 1, "Elden Ring")]);
      expect(report.filesElsewhere).toEqual([
        { exeName: "Game.exe", there: "Elden Ring", added: "Hades" },
      ]);
    });

    it("says nothing when both point a file to the same game", () => {
      const { report } = addLibrary(
        { exeCache: [file("eldenring.exe", 1, "Elden Ring")] },
        { exeCache: [file("eldenring.exe", 1, "ELDEN RING")] },
      );
      expect(report.filesElsewhere).toEqual([]);
    });
  });

  describe("milestones", () => {
    const milestone = (id: string, awardedAt: string) => ({
      id,
      kind: "milestone",
      title: id,
      awardedAt,
    });

    it("has the milestones of both, and the earlier day for one both have", () => {
      const { saved } = addLibrary(
        {
          awardedMilestones: [
            milestone("milestone:total:10", "2026-06-01T10:00:00.000Z"),
            milestone("milestone:total:50", "2026-07-01T10:00:00.000Z"),
          ],
          awardedMilestoneIds: ["milestone:total:10", "milestone:total:50"],
        },
        {
          awardedMilestones: [
            milestone("milestone:total:10", "2026-03-01T10:00:00.000Z"),
            milestone("milestone:total:50", "2026-08-01T10:00:00.000Z"),
            milestone("milestone:total:100", "2026-09-01T10:00:00.000Z"),
          ],
        },
      );
      expect(saved.awardedMilestones).toEqual([
        milestone("milestone:total:10", "2026-03-01T10:00:00.000Z"),
        milestone("milestone:total:50", "2026-07-01T10:00:00.000Z"),
        milestone("milestone:total:100", "2026-09-01T10:00:00.000Z"),
      ]);
      expect(saved.awardedMilestoneIds).toEqual([
        "milestone:total:10",
        "milestone:total:50",
        "milestone:total:100",
      ]);
    });
  });
});

describe("corrections", () => {
  it("takes a correction only the added library has", () => {
    const { saved, report } = addLibrary(
      { playtimeAdjustments: { "igdb:1": 5 * H } },
      { playtimeAdjustments: { "igdb:2": 40 * H } },
    );
    expect(saved.playtimeAdjustments).toEqual({
      "igdb:1": 5 * H,
      "igdb:2": 40 * H,
    });
    expect(report.kinds.adjustment.added).toBe(1);
    expect(report.correctionsNotTaken).toEqual([]);
  });

  it("keeps the one that is there when both corrected a game, and lists the other with its hours", () => {
    const { saved, report } = addLibrary(
      { playtimeAdjustments: { "igdb:1": 80 * H } },
      { playtimeAdjustments: { "igdb:1": 50 * H } },
    );
    expect(saved.playtimeAdjustments).toEqual({ "igdb:1": 80 * H });
    expect(report.correctionsNotTaken).toEqual([
      { key: "igdb:1", seconds: 50 * H },
    ]);
  });

  it("lists nothing when both hold the same correction", () => {
    const { report } = addLibrary(
      { playtimeAdjustments: { "igdb:1": 80 * H } },
      { playtimeAdjustments: { "igdb:1": 80 * H } },
    );
    expect(report.correctionsNotTaken).toEqual([]);
  });

  // "hours typed in before the first launcher read": the higher of the two
  // counts (milestones.ts, moveAdjustmentsOnTop).
  it("does not count Steam hours twice that the added library had typed in by hand", () => {
    const steam = {
      provider: "steam",
      externalId: "1245620",
      gameId: 1,
      igdbId: 100,
      source: "igdb",
      name: "Elden Ring",
      coverUrl: "",
      importedAt: "2026-11-28T12:00:00.000Z",
      lastReadAt: "2026-11-28T12:00:00.000Z",
      providerSeconds: 100 * H,
      recordedSecondsAtRead: 0,
      linkedExeNames: [],
      linkedExeSources: [],
    };
    const { saved } = addLibrary(
      { libraryImports: [steam] },
      {
        // 10 h tracked, and "Set total" to 50 h: the Steam hours by hand.
        sessions: [session(10, "2026-10-05T12:00:00.000Z")],
        playtimeAdjustments: { "igdb:1": 40 * H },
      },
    );
    // 100 h from Steam hold the 10 h; nothing is left of the 40 h on top.
    expect(saved.playtimeAdjustments).toEqual({});
  });
});

describe("totals of sessions that left History", () => {
  const totals = (hours: number) => ({
    archivedSeconds: hours * H,
    archivedGameSeconds: { "igdb:1": hours * H },
    archivedConsoleSeconds: {},
    archivedPlaythroughSeconds: { "igdb#100|": hours * H },
    archivedCounts: { "igdb:1": { deaths: 7 } },
  });

  it("adds the totals of a PC that has nothing in common with the library, and hands them out as that PC's own", () => {
    const { saved, folded, report } = addLibrary(
      {
        installUuid: DESKTOP,
        ...totals(100),
        sessions: [session(1, "2026-11-01T18:00:00.000Z")],
      },
      {
        installUuid: LAPTOP,
        ...totals(50),
        sessions: [session(1, "2026-11-02T18:00:00.000Z")],
      },
    );
    expect(saved.archivedSeconds).toBe(150 * H);
    expect(saved.archivedGameSeconds).toEqual({ "igdb:1": 150 * H });
    expect(saved.archivedPlaythroughSeconds).toEqual({ "igdb#100|": 150 * H });
    expect(saved.archivedCounts).toEqual({ "igdb:1": { deaths: 14 } });
    expect(folded).toEqual({ installUuid: LAPTOP, totals: totals(50) });
    expect(report.foldedNotAddedSeconds).toBe(0);
  });

  it("hands out nothing for a library without totals", () => {
    const { folded } = addLibrary(
      { installUuid: DESKTOP, ...totals(100) },
      { installUuid: LAPTOP, archivedSeconds: 0, archivedGameSeconds: {} },
    );
    expect(folded).toBeNull();
  });

  it("does not add the totals of a library that shares sessions with this one, and says how many hours that is", () => {
    const shared = session(1, "2026-11-01T18:00:00.000Z");
    const { saved, folded, report } = addLibrary(
      { installUuid: DESKTOP, ...totals(100), sessions: [shared] },
      { installUuid: LAPTOP, ...totals(120), sessions: [shared] },
    );
    expect(saved.archivedSeconds).toBe(100 * H);
    expect(saved.archivedGameSeconds).toEqual({ "igdb:1": 100 * H });
    expect(folded).toBeNull();
    expect(report.foldedNotAddedSeconds).toBe(120 * H);
  });

  it("does not add totals the library already holds for that install", () => {
    const { saved, folded, report } = addLibrary(
      { installUuid: DESKTOP, ...totals(100) },
      { installUuid: LAPTOP, ...totals(50) },
      { totalsHeld: new Set([LAPTOP]) },
    );
    expect(saved.archivedSeconds).toBe(100 * H);
    expect(folded).toBeNull();
    expect(report.foldedNotAddedSeconds).toBe(50 * H);
  });

  // docs/account-merge-plan.md, B5: the added library's PC had the install
  // id of a PC of this library, so it was set up from that PC's backup. The
  // account gave it a new id, and its sessions may all be gone since.
  it("does not add the totals of a PC that had the install id of a PC of this library", () => {
    const { saved, folded, report } = addLibrary(
      { installUuid: DESKTOP, ...totals(100) },
      { installUuid: LAPTOP, ...totals(100) },
      { sharesInstall: true },
    );
    expect(saved.archivedSeconds).toBe(100 * H);
    expect(folded).toBeNull();
    expect(report.foldedNotAddedSeconds).toBe(100 * H);
  });
});

describe("software time", () => {
  it("keeps a day this PC has as it is and takes a day only the added library has", () => {
    const { saved } = addLibrary(
      {
        toolUsage: {
          "discord.exe": {
            exePath: "C:\\Discord\\Discord.exe",
            days: { "2026-11-01": 600, "2026-11-02": 900 },
          },
        },
      },
      {
        toolUsage: {
          "discord.exe": {
            days: { "2026-11-02": 300, "2026-10-30": 1200 },
            carriedSeconds: 60,
          },
          "spotify.exe": { days: { "2026-10-30": 500 } },
        },
      },
    );
    expect(saved.toolUsage).toEqual({
      "discord.exe": {
        exePath: "C:\\Discord\\Discord.exe",
        days: { "2026-11-01": 600, "2026-11-02": 900, "2026-10-30": 1200 },
        carriedSeconds: 60,
      },
      "spotify.exe": { days: { "2026-10-30": 500 } },
    });
  });

  it("never copies another PC's tool exePath while keeping chosen tool artUrl when adding software", () => {
    const artUrl = "https://cdn2.steamgriddb.com/grid/tool.png";
    const { saved } = addLibrary(
      {},
      {
        toolUsage: {
          "evil.exe": {
            exePath: String.raw`\\attacker\share\evil.exe`,
            artUrl,
            days: { "2026-11-01": 120 },
            carriedSeconds: 30,
          },
        },
      },
    );
    expect(saved.toolUsage).toEqual({
      "evil.exe": {
        artUrl,
        days: { "2026-11-01": 120 },
        carriedSeconds: 30,
      },
    });
  });
});

describe("what is not merged", () => {
  it("keeps the settings, the install id, the folders and what runs of the library that is there", () => {
    const there = {
      installUuid: DESKTOP,
      settings: { language: "de", theme: "dark" },
      launchTargets: [{ exeName: "eldenring.exe", path: "D:\\ER\\er.exe" }],
      blacklist: ["tool.exe"],
      tours: { done: ["welcome"] },
      profile: { banner: null },
      milestonesInitializedAt: "2026-05-01T10:00:00.000Z",
      autoDetectedGameKeys: ["igdb:1"],
    };
    const { saved } = addLibrary(there, {
      installUuid: LAPTOP,
      settings: { language: "en", theme: "light" },
      launchTargets: [{ exeName: "hades.exe", path: "E:\\Hades.exe" }],
      blacklist: ["other.exe"],
      tours: { done: [] },
      profile: { banner: { y: 30 } },
      milestonesInitializedAt: "2026-09-01T10:00:00.000Z",
      autoDetectedGameKeys: ["igdb:2", "igdb:1"],
      activeSessions: [{ id: 99 }],
    });
    expect(saved).toMatchObject({
      installUuid: DESKTOP,
      settings: { language: "de", theme: "dark" },
      launchTargets: there.launchTargets,
      blacklist: ["tool.exe"],
      tours: { done: ["welcome"] },
      profile: { banner: null },
      milestonesInitializedAt: "2026-05-01T10:00:00.000Z",
    });
    expect(saved.activeSessions).toBeUndefined();
    // Which games were found by themselves: of both.
    expect(saved.autoDetectedGameKeys).toEqual(["igdb:1", "igdb:2"]);
  });

  it("changes nothing in the library that is there when the added one is empty", () => {
    const there = {
      installUuid: DESKTOP,
      sessions: [session(1, "2026-11-01T18:00:00.000Z")],
      gameJournals: { "igdb#100": { note: "Bow build" } },
      personalShelves: [{ id: "s1", name: "Backlog" }],
      playtimeAdjustments: { "igdb:1": 5 * H },
    };
    const { saved, report } = addLibrary(there, {});
    expect(saved).toEqual(there);
    expect(Object.values(report.kinds).every((kind) => kind.added === 0)).toBe(
      true,
    );
  });
});

// docs/account-merge-plan.md, "What was deleted in the account".
describe("what was deleted in the account", () => {
  const gone = session(1, "2026-10-01T18:00:00.000Z");
  const kept = session(1, "2026-10-02T18:00:00.000Z");
  const added = {
    sessions: [gone, kept],
    gameJournals: { "igdb#200": { note: "Hades" } },
    personalShelves: [{ id: "s9", name: "Dropped" }],
    libraryImports: [
      {
        provider: "steam",
        externalId: "7",
        gameId: 7,
        igdbId: 700,
        source: "igdb",
        name: "Removed game",
        coverUrl: "",
        importedAt: "2026-11-10T12:00:00.000Z",
        lastReadAt: "2026-11-10T12:00:00.000Z",
        providerSeconds: 5 * H,
        linkedExeNames: [],
        linkedExeSources: [],
      },
    ],
  };
  const deleted = new Set([
    `session ${gone.id}`,
    "journal igdb#200",
    "shelf s9",
    "import steam:7",
  ]);

  it("stays deleted at a sign-in, and the report says how many", () => {
    const { saved, report } = addLibrary({}, added, { deleted });
    expect(sessionsOf(saved)).toEqual([kept]);
    expect(saved.gameJournals ?? {}).toEqual({});
    expect(saved.personalShelves ?? []).toEqual([]);
    expect(saved.libraryImports ?? []).toEqual([]);
    expect(report.kinds.session).toMatchObject({ added: 1, deleted: 1 });
    expect(report.kinds.journal.deleted).toBe(1);
    expect(report.kinds.shelf.deleted).toBe(1);
    expect(report.kinds.import.deleted).toBe(1);
  });

  it("comes back with an imported file, and the report says so", () => {
    const { saved, report } = addLibrary({}, added, {
      deleted,
      bringBackDeleted: true,
    });
    expect(ids(saved)).toEqual([gone.id, kept.id]);
    expect(saved.gameJournals).toEqual({ "igdb#200": { note: "Hades" } });
    expect(saved.personalShelves).toEqual([{ id: "s9", name: "Dropped" }]);
    expect(saved.libraryImports).toHaveLength(1);
    expect(report.kinds.session).toMatchObject({ added: 2, cameBack: 1 });
    expect(report.kinds.journal.cameBack).toBe(1);
    expect(report.kinds.shelf.cameBack).toBe(1);
    expect(report.kinds.import.cameBack).toBe(1);
  });

  // For the window: which games lose or get back sessions.
  it("names the sessions that stay deleted, by game", () => {
    const { report } = addLibrary({}, added, { deleted });
    expect(report.sessionsNotTaken).toEqual([
      { key: "igdb:1", name: "Elden Ring", sessions: 1, seconds: 1 * H },
    ]);
    expect(report.sessionsCameBack).toEqual([]);
  });

  it("names the sessions that come back, by game", () => {
    const { report } = addLibrary({}, added, {
      deleted,
      bringBackDeleted: true,
    });
    expect(report.sessionsCameBack).toEqual([
      { key: "igdb:1", name: "Elden Ring", sessions: 1, seconds: 1 * H },
    ]);
    expect(report.sessionsNotTaken).toEqual([]);
  });
});
