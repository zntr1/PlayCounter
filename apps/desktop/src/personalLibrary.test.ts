import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Session } from "@playcounter/shared";
import {
  createGameIdentityResolver,
  getGameJournal,
  personalGameIdentity,
  reconcileSessionPlaythroughs,
  useAppStore,
  type ActiveSession,
  type GameIdentityRef,
} from "./store";
import { getSessionGameKey } from "@playcounter/core/historyStats";
import {
  archivePlaythroughSeconds,
  defaultPlaythroughTime,
  emptyJournal,
  hiddenGameKeys,
  journalKeysByGame,
  journalNote,
  matchesLibraryFilters,
  normalizeLibraryFilters,
  playthroughSeconds,
  readJournal,
  type FilterableLibraryGame,
  type ShelfHidePlace,
} from "@playcounter/core/personalLibrary";
import {
  createPersistedPayload,
  persistAppState,
  STORAGE_KEY,
} from "./persistence";
import { MAX_STORED_SESSIONS } from "@playcounter/core/sessionPersistence";
import { createTransferData } from "./backup";
import { validateBackupData } from "./backupValidation";

const game = {
  gameId: 42,
  source: "igdb" as const,
  igdbId: 123,
  gameName: "Campaign",
};
const other = {
  gameId: 42,
  source: "community" as const,
  gameName: "Different game",
};
const session = (id = 1, playthroughId?: string): Session => ({
  ...game,
  id,
  playthroughId,
  exeName: "game.exe",
  startedAt: new Date(id * 120000).toISOString(),
  endedAt: new Date(id * 120000 + 90000).toISOString(),
  durationSeconds: 90,
});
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

describe("personal game journals", () => {
  it("finds a journal under the game's new identity once a link reveals it", () => {
    const community = {
      gameId: 7,
      source: "community" as const,
      gameName: "Seven",
    };
    const database = {
      gameId: 100,
      source: "igdb" as const,
      igdbId: 100,
      gameName: "Seven",
    };
    useAppStore.getState().updateGameJournal(community, { favorite: true });
    expect(getGameJournal(useAppStore.getState(), database).favorite).toBe(
      false,
    );

    useAppStore.setState({
      exeCache: new Map([
        [
          "seven.exe",
          {
            exeName: "seven.exe",
            state: "matched",
            gameId: 7,
            source: "community",
            igdbId: 100,
            gameName: "Seven",
            lastCheckedAt: "2026-10-31T12:00:00.000Z",
          },
        ],
      ]),
    });
    expect(getGameJournal(useAppStore.getState(), database).favorite).toBe(
      true,
    );
  });

  it("keeps new and cleared playthrough notes empty while preserving the default note", () => {
    useAppStore
      .getState()
      .updateGameJournal(game, { note: "Default reminder" });
    const id = useAppStore.getState().createPlaythrough(game, "Replay")!;
    const readNote = () =>
      journalNote(getGameJournal(useAppStore.getState(), game));

    expect(readNote()).toBe("");
    useAppStore
      .getState()
      .updatePlaythrough(game, id, { note: "Replay reminder" });
    expect(readNote()).toBe("Replay reminder");
    useAppStore.getState().updatePlaythrough(game, id, { note: "" });
    expect(readNote()).toBe("");

    useAppStore.getState().setActivePlaythrough(game, null);
    expect(readNote()).toBe("Default reminder");
  });

  it("keeps existing and running sessions unchanged when selecting or creating a playthrough", () => {
    const first = useAppStore.getState().createPlaythrough(game, "First run")!;
    const running: ActiveSession = {
      ...session(2, first),
      gameName: game.gameName,
      coverUrl: "",
      checkpointedAt: new Date().toISOString(),
    };
    useAppStore.setState({
      recentSessions: [session(1)],
      activeSessions: [running],
    });
    const second = useAppStore.getState().createPlaythrough(game, "Co-op")!;
    expect(
      getGameJournal(useAppStore.getState(), game).activePlaythroughId,
    ).toBe(second);
    expect(
      useAppStore.getState().recentSessions[0].playthroughId,
    ).toBeUndefined();
    expect(useAppStore.getState().activeSessions[0].playthroughId).toBe(first);
    expect(
      useAppStore.getState().assignSessionPlaythrough(running.id, second),
    ).toBe(true);
    expect(useAppStore.getState().activeSessions[0]).toEqual({
      ...running,
      playthroughId: second,
    });
  });

  it("rejects cross-game assignments even when numeric game ids collide", () => {
    const id = useAppStore
      .getState()
      .createPlaythrough(other, "Other campaign")!;
    useAppStore.setState({ recentSessions: [session()] });
    expect(useAppStore.getState().assignSessionPlaythrough(1, id)).toBe(false);
    expect(useAppStore.getState().recentSessions[0]).toEqual(session());
  });

  it("only replaces the session collection that changes and skips unchanged assignments", async () => {
    const state = useAppStore.getState();
    const replay = state.createPlaythrough(game, "Replay")!;
    useAppStore.setState({
      recentSessions: [session(1)],
      activeSessions: [
        {
          ...session(2),
          gameName: game.gameName,
          coverUrl: "",
          checkpointedAt: new Date().toISOString(),
        },
      ],
    });
    await Promise.resolve();
    const history = useAppStore.getState().recentSessions;
    expect(state.assignSessionPlaythrough(2, replay)).toBe(true);
    expect(useAppStore.getState().recentSessions).toBe(history);
    await Promise.resolve();
    expect(useAppStore.getState().recentSessions).toBe(history);
    const running = useAppStore.getState().activeSessions;
    expect(state.assignSessionPlaythrough(1, replay)).toBe(true);
    expect(useAppStore.getState().activeSessions).toBe(running);
    await Promise.resolve();
    vi.mocked(localStorage.setItem).mockClear();
    const listener = vi.fn();
    const unsubscribe = useAppStore.subscribe(listener);
    expect(state.assignSessionPlaythrough(1, replay)).toBe(true);
    await Promise.resolve();
    expect(listener).not.toHaveBeenCalled();
    expect(localStorage.setItem).not.toHaveBeenCalled();
    unsubscribe();
  });

  it("completes and reopens without moving time; deletion unassigns and keeps game totals", () => {
    const id = useAppStore.getState().createPlaythrough(game, "First run")!;
    useAppStore.setState({
      recentSessions: [session(1, id)],
      archivedSeconds: 600,
      archivedGameSeconds: { "igdb:42": 600 },
      archivedPlaythroughSeconds: { [id]: 600 },
    });
    useAppStore
      .getState()
      .updatePlaythrough(game, id, { completedAt: "2026-09-13T12:00:00Z" });
    expect(
      getGameJournal(useAppStore.getState(), game).activePlaythroughId,
    ).toBeNull();
    useAppStore.getState().setActivePlaythrough(game, id);
    expect(
      getGameJournal(useAppStore.getState(), game).activePlaythroughId,
    ).toBeNull();
    useAppStore.getState().updatePlaythrough(game, id, { completedAt: null });
    useAppStore.getState().setActivePlaythrough(game, id);
    expect(
      playthroughSeconds(
        id,
        useAppStore.getState().recentSessions,
        useAppStore.getState().archivedPlaythroughSeconds,
      ),
    ).toBe(690);
    useAppStore.getState().deletePlaythrough(game, id);
    expect(useAppStore.getState()).toMatchObject({
      archivedSeconds: 600,
      archivedGameSeconds: { "igdb:42": 600 },
      archivedPlaythroughSeconds: {},
      recentSessions: [{ durationSeconds: 90, playthroughId: undefined }],
    });
  });

  it("preserves annotations and playthroughs when provider identities merge or local ids change", () => {
    useAppStore.getState().updateGameJournal(game, { note: "Keep this note" });
    const id = useAppStore.getState().createPlaythrough(game, "First run")!;
    const alias = {
      gameId: -5,
      source: "custom" as const,
      igdbId: 123,
      gameName: game.gameName,
    };
    useAppStore.getState().updateGameJournal(alias, { favorite: true });
    expect(Object.keys(useAppStore.getState().gameJournals)).toEqual([
      "custom:-5",
    ]);
    expect(getGameJournal(useAppStore.getState(), game)).toMatchObject({
      note: "Keep this note",
      favorite: true,
      playthroughs: [{ id }],
    });
    useAppStore.getState().rekeyGameSeconds("custom:-5", "community:99");
    expect(
      getGameJournal(useAppStore.getState(), {
        gameId: 99,
        source: "community",
      }),
    ).toMatchObject({
      note: "Keep this note",
      favorite: true,
      playthroughs: [{ id }],
    });
  });

  it("unassigns sessions moved to another game by a partial match correction", () => {
    const id = useAppStore.getState().createPlaythrough(game, "First run")!;
    const original = session(1, id);
    const corrected = { ...session(2, id), ...other, igdbId: undefined };
    useAppStore.setState({ recentSessions: [original, corrected] });
    const result = reconcileSessionPlaythroughs(useAppStore.getState());
    expect(result.recentSessions).toEqual([
      original,
      { ...corrected, playthroughId: undefined },
    ]);
  });

  it("removes shelf memberships when deleting a shelf without removing annotations", () => {
    const shelf = useAppStore
      .getState()
      .savePersonalShelf({ name: "Weekend" })!;
    useAppStore
      .getState()
      .updateGameJournal(game, { note: "Next quest", shelfIds: [shelf] });
    useAppStore.getState().deletePersonalShelf(shelf);
    expect(getGameJournal(useAppStore.getState(), game)).toMatchObject({
      note: "Next quest",
      shelfIds: [],
    });
  });

  it("persists only game identity, never device fields passed by a library card", () => {
    useAppStore.getState().updateGameJournal(
      {
        ...game,
        libraryImports: [{ installPath: "C:/Private/Library" }],
        exePath: "C:/Private/Game.exe",
      } as typeof game,
      { note: "Private note" },
    );
    const saved = createPersistedPayload(useAppStore.getState());
    expect(JSON.stringify(saved.gameJournals)).not.toContain("Private/Library");
    expect(JSON.stringify(saved.gameJournals)).not.toContain("exePath");
  });
});

describe("bulk progress status", () => {
  it("saves a batch once, resolves duplicate identities, and preserves journals and time", async () => {
    const state = useAppStore.getState();
    const shelfId = state.savePersonalShelf({ name: "Weekend" })!;
    state.updateGameJournal(game, {
      note: "Keep",
      favorite: true,
      shelfIds: [shelfId],
    });
    const run = state.createPlaythrough(game, "Replay")!;
    state.updateGameJournal(other, { status: "finished" });
    useAppStore.setState({ recentSessions: [session(1, run)] });
    const before = getGameJournal(useAppStore.getState(), game);
    const sessionsBefore = useAppStore.getState().recentSessions;
    await Promise.resolve();
    vi.mocked(localStorage.setItem).mockClear();
    const listener = vi.fn();
    const unsubscribe = useAppStore.subscribe(listener);
    const alias = { ...game, gameId: -5, source: "custom" as const };
    const changes = state.setGameStatuses([game, alias, other], "finished");
    expect(changes).toEqual([
      { game: before.game, before: null, after: "finished" },
    ]);
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
    await Promise.resolve();
    expect(localStorage.setItem).toHaveBeenCalledTimes(1);
    expect(getGameJournal(useAppStore.getState(), alias)).toEqual({
      ...before,
      game: expect.objectContaining(alias),
      status: "finished",
      statusAt: expect.any(String),
    });
    expect(useAppStore.getState().recentSessions).toEqual(sessionsBefore);
    expect(Object.keys(useAppStore.getState().gameJournals)).toHaveLength(2);
    expect(
      JSON.parse(localStorage.getItem(STORAGE_KEY)!).gameJournals["igdb:42"]
        .status,
    ).toBe("finished");
  });

  it("assigns the requested status consistently and clears it only explicitly", async () => {
    const state = useAppStore.getState();
    state.setGameStatuses([game, other], "finished");
    const journals = useAppStore.getState().gameJournals;
    await Promise.resolve();
    vi.mocked(localStorage.setItem).mockClear();
    expect(state.setGameStatuses([game, other], "finished")).toEqual([]);
    expect(useAppStore.getState().gameJournals).toBe(journals);
    await Promise.resolve();
    expect(localStorage.setItem).not.toHaveBeenCalled();
    const changes = state.setGameStatuses([game, other], null);
    expect(changes).toHaveLength(2);
    expect(getGameJournal(useAppStore.getState(), game).status).toBeNull();
    expect(state.undoGameStatuses(changes)).toBe(2);
    expect(getGameJournal(useAppStore.getState(), other).status).toBe(
      "finished",
    );
  });

  it("consolidates previously separate journals when their game identities become linked", () => {
    const alias = { ...game, gameId: -5, source: "custom" as const };
    useAppStore.setState({
      gameJournals: {
        "igdb:42": {
          ...emptyJournal(game),
          status: "finished",
          note: "Original note",
        },
        "custom:-5": {
          ...emptyJournal(alias),
          status: "on-hold",
          note: "Import note",
          favorite: true,
        },
      },
    });
    useAppStore.getState().setGameStatuses([game, alias], "finished");
    expect(Object.keys(useAppStore.getState().gameJournals)).toEqual([
      "igdb:42",
    ]);
    expect(getGameJournal(useAppStore.getState(), alias)).toMatchObject({
      status: "finished",
      favorite: true,
      note: "Original note\n\nImport note",
    });
  });

  it("undoes just the batch statuses and skips subsequent status changes or removed journals", () => {
    const state = useAppStore.getState();
    const removed = { ...game, gameId: 80, igdbId: 800 };
    state.updateGameJournal(game, { status: "on-hold" });
    const changes = state.setGameStatuses([game, other, removed], "finished");
    state.updateGameJournal(game, {
      note: "Written after the batch",
      favorite: true,
    });
    state.updateGameJournal(other, { status: "playing" });
    const journals = { ...useAppStore.getState().gameJournals };
    delete journals["igdb:80"];
    useAppStore.setState({ gameJournals: journals });
    expect(state.undoGameStatuses(changes)).toBe(1);
    expect(getGameJournal(useAppStore.getState(), game)).toMatchObject({
      status: "on-hold",
      note: "Written after the batch",
      favorite: true,
    });
    expect(getGameJournal(useAppStore.getState(), other).status).toBe(
      "playing",
    );
    expect(useAppStore.getState().gameJournals["igdb:80"]).toBeUndefined();
    expect(state.undoGameStatuses(changes)).toBe(0);
  });
});

// docs/profile-plan.md, "Finished in 2026": a status gets the date it was
// set, as a tier does.
describe("the date of a status", () => {
  const journal = () => getGameJournal(useAppStore.getState(), game);
  const recent = (value: string | undefined) =>
    value !== undefined && Math.abs(Date.parse(value) - Date.now()) < 5_000;

  it("is set when the status changes, from the journal and from the card menu", () => {
    useAppStore.getState().updateGameJournal(game, { status: "playing" });
    expect(recent(journal().statusAt)).toBe(true);
    useAppStore.setState({
      gameJournals: {
        "igdb:42": {
          ...journal(),
          statusAt: "2026-01-05T10:00:00.000Z",
        },
      },
    });
    useAppStore.getState().setGameStatuses([game], "finished");
    expect(journal().status).toBe("finished");
    expect(recent(journal().statusAt)).toBe(true);
  });

  it("stays when the status stays, and when something else changes", () => {
    useAppStore.setState({
      gameJournals: {
        "igdb:42": {
          ...emptyJournal(game),
          status: "finished",
          statusAt: "2026-01-05T10:00:00.000Z",
        },
      },
    });
    const state = useAppStore.getState();
    state.setGameStatuses([game], "finished");
    state.updateGameJournal(game, { status: "finished", note: "Done" });
    state.updateGameJournal(game, { favorite: true });
    expect(journal().statusAt).toBe("2026-01-05T10:00:00.000Z");
  });

  it("goes with the status when it is cleared", () => {
    useAppStore.getState().updateGameJournal(game, { status: "finished" });
    useAppStore.getState().setGameStatuses([game], null);
    expect(journal().status).toBeNull();
    expect(journal()).not.toHaveProperty("statusAt");
  });

  it("comes back with the status an undo brings back", () => {
    useAppStore.setState({
      gameJournals: {
        "igdb:42": {
          ...emptyJournal(game),
          status: "finished",
          statusAt: "2025-04-01T10:00:00.000Z",
        },
      },
    });
    const state = useAppStore.getState();
    const changes = state.setGameStatuses([game], "on-hold");
    expect(state.undoGameStatuses(changes)).toBe(1);
    expect(journal()).toMatchObject({
      status: "finished",
      statusAt: "2025-04-01T10:00:00.000Z",
    });
  });

  it("is kept in backups", () => {
    useAppStore.getState().updateGameJournal(game, { status: "finished" });
    expect(journal().statusAt).toBeDefined();
    const data = createTransferData(
      createPersistedPayload(useAppStore.getState()),
    );
    expect(() => validateBackupData(data, "data")).not.toThrow();
    expect(
      (data.gameJournals as Record<string, { statusAt?: string }>)["igdb:42"]
        .statusAt,
    ).toBe(journal().statusAt);
  });
});

describe("bulk shelf assignment", () => {
  it("saves once, deduplicates linked games, and preserves other journal and session data", async () => {
    const state = useAppStore.getState();
    const originalShelf = state.savePersonalShelf({ name: "Weekend" })!;
    const target = state.savePersonalShelf({ name: "Co-op" })!;
    state.updateGameJournal(game, {
      note: "Keep this note",
      status: "on-hold",
      favorite: true,
      shelfIds: [originalShelf],
    });
    const run = state.createPlaythrough(game, "Replay")!;
    state.updateGameJournal(other, { shelfIds: [target] });
    useAppStore.setState({ recentSessions: [session(1, run)] });
    const before = getGameJournal(useAppStore.getState(), game);
    const otherBefore = useAppStore.getState().gameJournals["community:42"];
    const sessions = useAppStore.getState().recentSessions;
    const alias = { ...game, gameId: -5, source: "custom" as const };
    await Promise.resolve();
    vi.mocked(localStorage.setItem).mockClear();
    const listener = vi.fn();
    const unsubscribe = useAppStore.subscribe(listener);
    expect(state.addGamesToShelf([game, alias, other], target)).toBe(1);
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
    await Promise.resolve();
    expect(localStorage.setItem).toHaveBeenCalledTimes(1);
    expect(getGameJournal(useAppStore.getState(), game)).toEqual({
      ...before,
      shelfIds: [originalShelf, target],
    });
    expect(useAppStore.getState().gameJournals["community:42"]).toBe(
      otherBefore,
    );
    expect(useAppStore.getState().recentSessions).toEqual(sessions);
    expect(Object.keys(useAppStore.getState().gameJournals)).toHaveLength(2);
    expect(
      JSON.parse(localStorage.getItem(STORAGE_KEY)!).gameJournals["igdb:42"]
        .shelfIds,
    ).toEqual([originalShelf, target]);

    const journals = useAppStore.getState().gameJournals;
    vi.mocked(localStorage.setItem).mockClear();
    expect(state.addGamesToShelf([alias, game, other], target)).toBe(0);
    expect(useAppStore.getState().gameJournals).toBe(journals);
    await Promise.resolve();
    expect(localStorage.setItem).not.toHaveBeenCalled();
  });

  it("adds Favorites, preserves linked notes, and rejects automatic or unavailable shelves", () => {
    const state = useAppStore.getState();
    const alias = { ...game, gameId: -5, source: "custom" as const };
    useAppStore.setState({
      gameJournals: {
        "igdb:42": { ...emptyJournal(game), note: "Original note" },
        "custom:-5": {
          ...emptyJournal(alias),
          note: "Import note",
          status: "finished",
        },
      },
    });
    expect(state.addGamesToShelf([game, alias, other], "favorites")).toBe(2);
    expect(getGameJournal(useAppStore.getState(), game)).toMatchObject({
      favorite: true,
      note: "Original note\n\nImport note",
      status: "finished",
    });
    expect(Object.keys(useAppStore.getState().gameJournals)).toHaveLength(2);
    const automatic = state.savePersonalShelf({
      name: "Unplayed",
      filters: { played: "unplayed" },
    })!;
    const journals = useAppStore.getState().gameJournals;
    for (const shelfId of [automatic, "deleted", "all"])
      expect(state.addGamesToShelf([game, other], shelfId)).toBe(0);
    expect(useAppStore.getState().gameJournals).toBe(journals);
  });
});

describe("durable playthrough time", () => {
  it("keeps default time through the session cap and returns deleted playthrough time to it", () => {
    const readDefault = () => {
      const state = useAppStore.getState();
      return defaultPlaythroughTime(
        getGameJournal(state, game),
        state.recentSessions,
        state.archivedGameSeconds["igdb:42"] ?? 0,
        state.archivedPlaythroughSeconds,
      );
    };
    useAppStore.setState({
      recentSessions: Array.from({ length: MAX_STORED_SESSIONS }, (_, i) =>
        session(i + 1),
      ),
    });
    const initialSeconds = MAX_STORED_SESSIONS * 90;
    expect(readDefault().seconds).toBe(initialSeconds);
    const replay = useAppStore.getState().createPlaythrough(game, "Replay")!;
    expect(readDefault().seconds).toBe(initialSeconds);
    useAppStore.getState().addSession(session(MAX_STORED_SESSIONS + 1, replay));
    expect(readDefault()).toEqual({
      seconds: initialSeconds,
      archivedSeconds: 90,
    });
    useAppStore.setState({
      archivedSeconds: 590,
      archivedGameSeconds: { "igdb:42": 590 },
      archivedPlaythroughSeconds: { [replay]: 500 },
    });
    expect(readDefault()).toEqual({
      seconds: initialSeconds,
      archivedSeconds: 90,
    });
    useAppStore.getState().deletePlaythrough(game, replay);
    expect(readDefault()).toEqual({
      seconds: initialSeconds + 590,
      archivedSeconds: 590,
    });
    expect(
      useAppStore.getState().recentSessions.every((s) => !s.playthroughId),
    ).toBe(true);
    const data = createTransferData(
      createPersistedPayload(useAppStore.getState()),
    );
    expect(() => validateBackupData(data, "data")).not.toThrow();
    expect(data.sessions).toEqual(useAppStore.getState().recentSessions);
  });

  it("keeps totals through the session cap and storage quota fallback", () => {
    const id = useAppStore.getState().createPlaythrough(game, "First run")!;
    const history = Array.from({ length: MAX_STORED_SESSIONS }, (_, i) =>
      session(i + 1, id),
    );
    useAppStore.setState({ recentSessions: history });
    useAppStore.getState().addSession(session(MAX_STORED_SESSIONS + 1, id));
    let state = useAppStore.getState();
    expect(state.archivedPlaythroughSeconds[id]).toBe(90);
    expect(
      playthroughSeconds(
        id,
        state.recentSessions,
        state.archivedPlaythroughSeconds,
      ),
    ).toBe((MAX_STORED_SESSIONS + 1) * 90);
    for (const _text of ["plain", "packed"])
      vi.mocked(localStorage.setItem).mockImplementationOnce(() => {
        throw new DOMException("full", "QuotaExceededError");
      });
    const result = persistAppState(state);
    expect(result.status).toBe("trimmed");
    expect(
      playthroughSeconds(
        id,
        result.sessions,
        result.archivedPlaythroughSeconds,
      ),
    ).toBe((MAX_STORED_SESSIONS + 1) * 90);
    expect(
      JSON.parse(localStorage.getItem(STORAGE_KEY)!).archivedPlaythroughSeconds[
        id
      ],
    ).toBe(result.archivedPlaythroughSeconds[id]);
  });

  it("archives overflow passed directly to persistence rather than losing the excess time", () => {
    const id = useAppStore.getState().createPlaythrough(game, "First run")!;
    useAppStore.setState({
      recentSessions: Array.from({ length: MAX_STORED_SESSIONS + 3 }, (_, i) =>
        session(i + 1, id),
      ),
    });
    const payload = createPersistedPayload(useAppStore.getState());
    expect(payload.sessions).toHaveLength(MAX_STORED_SESSIONS);
    expect(payload.archivedPlaythroughSeconds[id]).toBe(270);
    expect(payload.archivedSeconds).toBe(270);
  });

  it("transfers complete journals in backups and rejects broken references", () => {
    const id = useAppStore.getState().createPlaythrough(game, "First run")!;
    useAppStore.getState().updateGameJournal(game, { status: "not-planned" });
    useAppStore.getState().savePersonalShelf({
      name: "Not planned",
      filters: { status: "not-planned" },
    });
    useAppStore
      .getState()
      .updatePlaythrough(game, id, { note: "Northern ruins" });
    useAppStore.setState({
      recentSessions: [session(1, id)],
      archivedPlaythroughSeconds: archivePlaythroughSeconds({}, [
        session(2, id),
      ]),
    });
    const data = createTransferData(
      createPersistedPayload(useAppStore.getState()),
    );
    expect(() => validateBackupData(data, "data")).not.toThrow();
    expect(data.gameJournals).toEqual(useAppStore.getState().gameJournals);
    expect(data.personalShelves).toEqual(
      useAppStore.getState().personalShelves,
    );
    // Backups from before shelf pinning was removed still import normally.
    expect(() =>
      validateBackupData(
        {
          ...data,
          personalShelves: useAppStore
            .getState()
            .personalShelves.map((shelf) => ({ ...shelf, pinned: true })),
        },
        "data",
      ),
    ).not.toThrow();
    expect(() =>
      validateBackupData(
        { ...data, sessions: [session(1, "missing")] },
        "data",
      ),
    ).toThrow("playthroughId");
    expect(() =>
      validateBackupData(
        { ...data, archivedPlaythroughSeconds: { missing: 90 } },
        "data",
      ),
    ).toThrow("archivedPlaythroughSeconds");
    expect(() => validateBackupData({}, "data")).not.toThrow();
  });
});

describe("game tiers", () => {
  it("sets, replaces and clears a tier with the date it was set", () => {
    useAppStore.getState().setGameTier(game, "A");
    const rated = getGameJournal(useAppStore.getState(), game);
    expect(rated.tier).toBe("A");
    expect(Number.isFinite(Date.parse(rated.tierAt!))).toBe(true);

    useAppStore.getState().setGameTier(game, "S");
    expect(getGameJournal(useAppStore.getState(), game).tier).toBe("S");

    useAppStore.getState().setGameTier(game, null);
    const cleared = getGameJournal(useAppStore.getState(), game);
    expect("tier" in cleared).toBe(false);
    expect("tierAt" in cleared).toBe(false);
  });

  it("keeps the tier when identities merge or local ids change", () => {
    const alias = {
      gameId: -5,
      source: "custom" as const,
      igdbId: 123,
      gameName: game.gameName,
    };
    useAppStore.getState().setGameTier(game, "B");
    useAppStore.getState().updateGameJournal(alias, { favorite: true });
    expect(getGameJournal(useAppStore.getState(), alias)).toMatchObject({
      tier: "B",
      favorite: true,
    });
    useAppStore.getState().rekeyGameSeconds("custom:-5", "community:99");
    expect(
      getGameJournal(useAppStore.getState(), {
        gameId: 99,
        source: "community",
      }).tier,
    ).toBe("B");
  });

  it("transfers tiers in backups and rejects unknown letters", () => {
    useAppStore.getState().setGameTier(game, "F");
    const data = createTransferData(
      createPersistedPayload(useAppStore.getState()),
    );
    expect(() => validateBackupData(data, "data")).not.toThrow();
    expect(data.gameJournals).toEqual(useAppStore.getState().gameJournals);
    const [key, journal] = Object.entries(data.gameJournals!)[0];
    expect(() =>
      validateBackupData(
        { ...data, gameJournals: { [key]: { ...journal, tier: "E" } } },
        "data",
      ),
    ).toThrow("tier");
  });

  // docs/tier-list-plan.md: the place in a tier is an optional number.
  it("transfers the place in a tier in backups and rejects one that is not a number", () => {
    useAppStore.getState().setGameTier(game, "F");
    useAppStore.getState().placeInTier(game, "F", [], null);
    const data = createTransferData(
      createPersistedPayload(useAppStore.getState()),
    );
    expect(() => validateBackupData(data, "data")).not.toThrow();
    const [key, journal] = Object.entries(data.gameJournals!)[0];
    expect(journal.tierPos).toBe(1);
    expect(() =>
      validateBackupData(
        { ...data, gameJournals: { [key]: { ...journal, tierPos: "1" } } },
        "data",
      ),
    ).toThrow("tierPos");
  });

  it("keeps the place in a tier of the journal it takes the tier from when identities merge", () => {
    const alias = {
      gameId: -5,
      source: "custom" as const,
      igdbId: 123,
      gameName: game.gameName,
    };
    const journals = {
      "igdb:42": { ...emptyJournal(game), tier: "S" as const, tierPos: 3 },
      "custom:-5": { ...emptyJournal(alias), tier: "B" as const, tierPos: 1 },
    };
    useAppStore.setState({ gameJournals: journals });
    expect(getGameJournal(useAppStore.getState(), game)).toMatchObject({
      tier: "S",
      tierPos: 3,
    });
    useAppStore.setState({
      gameJournals: {
        "igdb:42": { ...emptyJournal(game), tier: "S" as const },
        "custom:-5": journals["custom:-5"],
      },
    });
    expect(getGameJournal(useAppStore.getState(), game)).not.toHaveProperty(
      "tierPos",
    );
    useAppStore.setState({
      gameJournals: {
        "igdb:42": emptyJournal(game),
        "custom:-5": journals["custom:-5"],
      },
    });
    expect(getGameJournal(useAppStore.getState(), game)).toMatchObject({
      tier: "B",
      tierPos: 1,
    });
  });
});

describe("saved library filters", () => {
  it("preserves a shelf banner during partial edits and clears it explicitly", () => {
    const state = useAppStore.getState();
    const featuredGame = { gameId: 42, source: "igdb" as const, igdbId: 123 };
    const id = state.savePersonalShelf({ name: "Weekend", featuredGame })!;
    state.savePersonalShelf({
      id,
      name: "Weekends",
      filters: { played: "played" },
    });
    expect(useAppStore.getState().personalShelves[0]).toMatchObject({
      name: "Weekends",
      featuredGame,
      filters: { played: "played" },
    });
    state.setViewShowHero("history", true);
    state.setViewShowHero("settings", true);
    state.setViewShowHero("settings", false);
    const data = createTransferData(
      createPersistedPayload(useAppStore.getState()),
    );
    expect(() => validateBackupData(data, "data")).not.toThrow();
    expect(data.settings).toMatchObject({
      viewShowHero: { history: true, settings: false },
    });
    state.savePersonalShelf({
      ...useAppStore.getState().personalShelves[0],
      featuredGame: null,
    });
    expect(useAppStore.getState().personalShelves[0]).toMatchObject({
      featuredGame: null,
      filters: { played: "played" },
    });
  });

  const candidate: FilterableLibraryGame = {
    name: "RPG",
    totalSeconds: 0,
    lastPlayedAt: "",
    emulatorIds: ["pcsx2"],
    libraryImports: [
      { provider: "xbox", installed: true, entry: { providerSeconds: null } },
    ],
  };
  it("keeps manual memberships while saving filters to an existing shelf, including through other shelf edits and backups", () => {
    const state = useAppStore.getState();
    const shelf = state.savePersonalShelf({ name: "Weekend" })!;
    const additional = state.savePersonalShelf({ name: "Co-op" })!;
    state.updateGameJournal(game, { note: "Keep this", shelfIds: [shelf] });
    expect(
      state.savePersonalShelf({
        id: shelf,
        name: "Weekend",
        filters: { status: "none", source: "all", search: "  " },
      }),
    ).toBe(shelf);
    expect(useAppStore.getState().personalShelves).toHaveLength(2);
    expect(useAppStore.getState().personalShelves[0].filters).toEqual({
      status: "none",
    });
    state.updateGameJournal(game, {
      shelfIds: [shelf, additional],
      note: "Updated later",
    });
    expect(getGameJournal(useAppStore.getState(), game).shelfIds).toEqual([
      shelf,
      additional,
    ]);
    // The automatic shelf cannot gain new manual memberships through another edit.
    state.updateGameJournal(other, { shelfIds: [shelf, additional] });
    expect(getGameJournal(useAppStore.getState(), other).shelfIds).toEqual([
      additional,
    ]);
    const data = createTransferData(
      createPersistedPayload(useAppStore.getState()),
    );
    expect(() => validateBackupData(data, "data")).not.toThrow();
    state.savePersonalShelf({ id: shelf, name: "Weekend", filters: undefined });
    expect(getGameJournal(useAppStore.getState(), game)).toMatchObject({
      note: "Updated later",
      shelfIds: [shelf, additional],
    });
    expect(useAppStore.getState().personalShelves[0].filters).toBeUndefined();
    expect(() =>
      validateBackupData({ ...data, personalShelves: [] }, "data"),
    ).toThrow("shelfIds");
  });

  it("normalizes inactive rules while preserving filters for not-installed games", () => {
    expect(
      normalizeLibraryFilters({
        source: "all",
        search: "  ",
        favorite: false,
        installed: false,
      }),
    ).toEqual({ installed: false });
    expect(
      normalizeLibraryFilters({ search: "  RPG  ", source: "steam" }),
    ).toEqual({ search: "RPG", source: "steam" });
    expect(normalizeLibraryFilters({ source: "steam" })).toEqual({
      source: "steam",
    });
  });
  it("filters unassigned games and retains the No status rule in saved shelves and backups", () => {
    const journal = emptyJournal(game);
    expect(matchesLibraryFilters(candidate, journal, { status: "none" })).toBe(
      true,
    );
    expect(
      matchesLibraryFilters(
        candidate,
        { ...journal, status: "not-planned" },
        { status: "none" },
      ),
    ).toBe(false);
    useAppStore.getState().savePersonalShelf({
      name: "Unsorted",
      filters: { status: "none", source: "xbox" },
    });
    const data = createTransferData(
      createPersistedPayload(useAppStore.getState()),
    );
    expect(data.personalShelves).toEqual([
      expect.objectContaining({ filters: { status: "none", source: "xbox" } }),
    ]);
    expect(() => validateBackupData(data, "data")).not.toThrow();
    expect(() =>
      validateBackupData(
        {
          ...data,
          gameJournals: { "igdb:42": { ...journal, status: "none" } },
        },
        "data",
      ),
    ).toThrow("status");
  });
  it("filters by one tier or by no tier, and keeps the rule in saved shelves and backups", () => {
    const journal = emptyJournal(game);
    const rated = { ...journal, tier: "S" as const };
    expect(matchesLibraryFilters(candidate, rated, { tier: "S" })).toBe(true);
    expect(matchesLibraryFilters(candidate, rated, { tier: "A" })).toBe(false);
    expect(matchesLibraryFilters(candidate, journal, { tier: "S" })).toBe(
      false,
    );
    expect(matchesLibraryFilters(candidate, journal, { tier: "none" })).toBe(
      true,
    );
    expect(matchesLibraryFilters(candidate, rated, { tier: "none" })).toBe(
      false,
    );
    expect(normalizeLibraryFilters({ tier: "S" })).toEqual({ tier: "S" });
    useAppStore.getState().savePersonalShelf({
      name: "S tier",
      filters: { tier: "S" },
    });
    const data = createTransferData(
      createPersistedPayload(useAppStore.getState()),
    );
    expect(data.personalShelves).toEqual([
      expect.objectContaining({ filters: { tier: "S" } }),
    ]);
    expect(() => validateBackupData(data, "data")).not.toThrow();
    expect(() =>
      validateBackupData(
        {
          ...data,
          personalShelves: [
            {
              ...useAppStore.getState().personalShelves[0],
              filters: { tier: "E" },
            },
          ],
        },
        "data",
      ),
    ).toThrow("tier");
  });
  it("filters launchable games by the Play check, not by launcher imports", () => {
    const journal = emptyJournal(game);
    const importedOnly = { ...candidate, launchable: false };
    const exeOnly = { ...candidate, libraryImports: [], launchable: true };
    expect(
      matchesLibraryFilters(importedOnly, journal, { installed: true }),
    ).toBe(false);
    expect(
      matchesLibraryFilters(importedOnly, journal, { installed: false }),
    ).toBe(true);
    expect(matchesLibraryFilters(exeOnly, journal, { installed: true })).toBe(
      true,
    );
    expect(matchesLibraryFilters(exeOnly, journal, { installed: false })).toBe(
      false,
    );
  });
  it("does not call unknown provider time unplayed", () => {
    expect(
      matchesLibraryFilters(
        { ...candidate, launchable: true },
        emptyJournal(game),
        {
          installed: true,
          played: "unplayed",
        },
      ),
    ).toBe(false);
    const known = {
      ...candidate,
      launchable: true,
      libraryImports: [
        { provider: "steam", installed: true, entry: { providerSeconds: 0 } },
      ],
    };
    expect(
      matchesLibraryFilters(known, emptyJournal(game), {
        installed: true,
        played: "unplayed",
      }),
    ).toBe(true);
  });
  it("excludes never-played games from old last-played filters and combines rules", () => {
    const now = Date.parse("2026-09-13T12:00:00Z");
    const journal = {
      ...emptyJournal(game),
      favorite: true,
      status: "on-hold" as const,
    };
    expect(
      matchesLibraryFilters(candidate, journal, { lastPlayedDays: 180 }, now),
    ).toBe(false);
    const played = {
      ...candidate,
      totalSeconds: 3600,
      lastPlayedAt: "2025-01-01T12:00:00Z",
    };
    expect(
      matchesLibraryFilters(
        { ...played, hasLastPlayedEvidence: false },
        journal,
        { lastPlayedDays: 180 },
        now,
      ),
    ).toBe(false);
    expect(
      matchesLibraryFilters(
        played,
        journal,
        {
          favorite: true,
          status: "on-hold",
          lastPlayedDays: 180,
          emulator: "pcsx2",
          source: "xbox",
        },
        now,
      ),
    ).toBe(true);
    expect(
      matchesLibraryFilters(played, journal, { source: "steam" }, now),
    ).toBe(false);
  });
});

// docs/hidden-shelves-plan.md, "Data" and decision 1.
describe("hidden shelves", () => {
  const shelf = (id: string) =>
    useAppStore.getState().personalShelves.find((entry) => entry.id === id)!;

  it("keeps a shelf's hidden places through edits and backups, without unknown or doubled places", () => {
    const state = useAppStore.getState();
    const id = state.savePersonalShelf({
      name: "Private",
      hiddenIn: ["history", "all", "history", "everywhere" as ShelfHidePlace],
    })!;
    expect([...(shelf(id).hiddenIn ?? [])].sort()).toEqual(["all", "history"]);

    // A rename or a banner pin leaves the places alone.
    state.savePersonalShelf({ id, name: "Secret" });
    state.savePersonalShelf({
      ...shelf(id),
      featuredGame: { gameId: 42, source: "igdb" },
    });
    expect([...(shelf(id).hiddenIn ?? [])].sort()).toEqual(["all", "history"]);

    // No place left: the shelf hides nothing and stores nothing.
    state.savePersonalShelf({ ...shelf(id), hiddenIn: [] });
    expect(shelf(id)).not.toHaveProperty("hiddenIn");

    state.savePersonalShelf({ ...shelf(id), hiddenIn: ["nowPlaying"] });
    const data = createTransferData(
      createPersistedPayload(useAppStore.getState()),
    );
    expect(() => validateBackupData(data, "data")).not.toThrow();
    expect(
      (data.personalShelves as Array<{ hiddenIn?: string[] }>)[0].hiddenIn,
    ).toEqual(["nowPlaying"]);
    expect(() =>
      validateBackupData(
        {
          ...data,
          personalShelves: [{ id, name: "Secret", hiddenIn: ["everywhere"] }],
        },
        "data",
      ),
    ).toThrow();
  });

  it("keeps a shelf out of console mode through edits and backups; shown again it stores nothing", () => {
    const state = useAppStore.getState();
    const id = state.savePersonalShelf({ name: "Work", hideConsoleTab: true })!;
    expect(shelf(id).hideConsoleTab).toBe(true);

    // A rename or a banner pin leaves it alone.
    state.savePersonalShelf({ id, name: "Office" });
    state.savePersonalShelf({
      ...shelf(id),
      featuredGame: { gameId: 42, source: "igdb" },
    });
    expect(shelf(id).hideConsoleTab).toBe(true);

    const data = createTransferData(
      createPersistedPayload(useAppStore.getState()),
    );
    expect(() => validateBackupData(data, "data")).not.toThrow();
    expect(
      (data.personalShelves as Array<{ hideConsoleTab?: boolean }>)[0]
        .hideConsoleTab,
    ).toBe(true);

    state.savePersonalShelf({ ...shelf(id), hideConsoleTab: false });
    expect(shelf(id)).not.toHaveProperty("hideConsoleTab");
  });

  it("hides a game wherever any of its shelves hides it, under the key History uses, and not while that shelf fills itself from filters", () => {
    const state = useAppStore.getState();
    const coop = state.savePersonalShelf({ name: "Co-op" })!;
    const hiding = state.savePersonalShelf({
      name: "Private",
      hiddenIn: ["history"],
    })!;
    state.updateGameJournal(game, { shelfIds: [coop, hiding] });
    const keys = (place: ShelfHidePlace) => {
      const current = useAppStore.getState();
      return hiddenGameKeys(
        current.gameJournals,
        current.personalShelves,
        personalGameIdentity(current),
        place,
      );
    };
    const current = useAppStore.getState();
    const historyKey = getSessionGameKey(
      session(),
      createGameIdentityResolver(
        current.gameMetadata,
        current.exeCache,
        current.libraryImports,
      ),
    );
    expect(keys("history")).toEqual(new Set([historyKey]));
    expect(keys("all").size).toBe(0);

    // Saved filters pause the hiding; removing them brings it back.
    state.savePersonalShelf({
      ...shelf(hiding),
      filters: { played: "played" },
    });
    expect(keys("history").size).toBe(0);
    state.savePersonalShelf({ ...shelf(hiding), filters: undefined });
    expect(keys("history")).toEqual(new Set([historyKey]));
  });
});

describe("reading the journals of many games", () => {
  const hades = {
    gameId: 42,
    source: "igdb" as const,
    igdbId: 42,
    gameName: "Hades",
  };
  // The same game, added by hand before the database knew it.
  const hadesByHand = {
    gameId: -5,
    source: "custom" as const,
    igdbId: 42,
    gameName: "Hades",
  };
  const celeste = {
    gameId: 7,
    source: "community" as const,
    gameName: "Celeste",
  };
  const withoutJournal = {
    gameId: 99,
    source: "igdb" as const,
    gameName: "Nobody",
  };
  const journals = {
    "igdb:42": {
      ...emptyJournal(hades),
      status: "finished" as const,
      note: "Original note",
    },
    "custom:-5": {
      ...emptyJournal(hadesByHand),
      status: "on-hold" as const,
      note: "Import note",
      favorite: true,
    },
    "community:7": { ...emptyJournal(celeste), favorite: true },
  };
  const identity = (ref: GameIdentityRef) =>
    ref.igdbId !== undefined
      ? `igdb#${ref.igdbId}`
      : `${ref.source ?? "unknown"}:${ref.gameId}`;

  it("gives the same journal with the index as without it", () => {
    const index = journalKeysByGame(journals, identity);
    for (const asked of [hades, hadesByHand, celeste, withoutJournal]) {
      expect(readJournal(journals, asked, identity, index)).toEqual(
        readJournal(journals, asked, identity),
      );
    }
    // Two records that are one game: the one asked for directly comes first.
    expect(readJournal(journals, hades, identity, index)).toMatchObject({
      status: "finished",
      favorite: true,
      note: "Original note\n\nImport note",
    });
    expect(readJournal(journals, hadesByHand, identity, index)).toMatchObject({
      status: "on-hold",
      favorite: true,
      note: "Import note\n\nOriginal note",
    });
    expect(readJournal(journals, withoutJournal, identity, index)).toEqual(
      emptyJournal(withoutJournal),
    );
  });

  it("gives the same journal when the same game is read again and again", () => {
    const index = journalKeysByGame(journals, identity);
    const first = readJournal(journals, hadesByHand, identity, index);
    readJournal(journals, hades, identity, index);
    expect(readJournal(journals, hadesByHand, identity, index)).toEqual(first);
    expect(index.get("igdb#42")).toEqual(["igdb:42", "custom:-5"]);
  });

  it("asks each journal whose it is once, however many games are read", () => {
    const asked: GameIdentityRef[] = [];
    const counting = (ref: GameIdentityRef) => {
      asked.push(ref);
      return identity(ref);
    };
    const index = journalKeysByGame(journals, counting);
    for (let round = 0; round < 50; round += 1) {
      for (const game of [hades, celeste, withoutJournal]) {
        readJournal(journals, game, counting, index);
      }
    }
    for (const record of Object.values(journals)) {
      expect(asked.filter((ref) => ref === record.game)).toHaveLength(1);
    }
  });

  it("reads a changed journal at once, and another game's as before", () => {
    useAppStore.getState().updateGameJournal(hades, { favorite: true });
    useAppStore.getState().updateGameJournal(celeste, { note: "Chapter 7" });
    expect(getGameJournal(useAppStore.getState(), hades).favorite).toBe(true);

    useAppStore.getState().updateGameJournal(hades, { favorite: false });
    expect(getGameJournal(useAppStore.getState(), hades).favorite).toBe(false);
    expect(getGameJournal(useAppStore.getState(), celeste).note).toBe(
      "Chapter 7",
    );

    useAppStore.getState().updateGameJournal(celeste, { note: "Summit" });
    expect(getGameJournal(useAppStore.getState(), celeste).note).toBe("Summit");
    expect(getGameJournal(useAppStore.getState(), withoutJournal)).toEqual(
      emptyJournal(withoutJournal),
    );
  });
});
