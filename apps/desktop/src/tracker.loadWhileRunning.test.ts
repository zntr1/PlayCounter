// @vitest-environment happy-dom
import type { Session } from "@playcounter/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { invokeMock } = vi.hoisted(() => ({ invokeMock: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({
  invoke: invokeMock,
  convertFileSrc: (value: string) => value,
}));
vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn(async () => () => {}),
  emit: vi.fn(async () => {}),
}));
vi.mock("@tauri-apps/api/app", () => ({
  getVersion: vi.fn(async () => "1.8.0"),
}));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn(), save: vi.fn() }));

import {
  createPersistedPayload,
  persistAppState,
  readPersistedRecord,
  restorePersistedText,
  STORAGE_KEY,
} from "./persistence";
import {
  createDefaultSettings,
  useAppStore,
  type ExeCacheEntry,
} from "./store";
import { applyLanguage } from "./i18n";
import {
  hydrate,
  initializeTracker,
  loadSavedDataWhileRunning,
  stopTrackerForReset,
} from "./tracker";

// docs/accounts-plan.md, "Step 2". Another PC's changes are put into the
// saved data, and the app loads it with the function that loads it at a
// start. Rule 2: what belongs to this run stays: the page the player is on,
// a running session, an open journal. Rule 8: a setting from the other PC
// works at once: language, formats, theme, hotkeys.

const hadesSession: Session = {
  id: 1,
  gameId: 119171,
  source: "igdb",
  gameName: "Hades",
  exeName: "Hades.exe",
  startedAt: "2026-11-20T18:00:00.000Z",
  endedAt: "2026-11-20T18:30:00.000Z",
  durationSeconds: 1800,
};
const mystery = {
  exeName: "mystery.exe",
  state: "unmatched",
  lastCheckedAt: "2026-11-22T09:00:00.000Z",
  trackedSeconds: 60,
  runningSince: "2026-11-22T10:00:00.000Z",
} as ExeCacheEntry;

type Saved = Record<string, unknown>;
/** What the app would save right now, as it is stored. */
const savedNow = () =>
  JSON.parse(
    JSON.stringify(createPersistedPayload(useAppStore.getState())),
  ) as Saved;
const settingsOf = (saved: Saved) => saved.settings as Saved;

/** The app as it runs: started from saved data, then used for a while. */
function appThatRuns() {
  localStorage.clear();
  restorePersistedText(null);
  useAppStore.setState(useAppStore.getInitialState(), true);
  useAppStore.setState({
    installUuid: "22222222-2222-4222-8222-222222222222",
    recentSessions: [hadesSession],
    personalShelves: [{ id: "s1", name: "Roguelikes" }],
    settings: { ...createDefaultSettings(), startView: "games" },
  } as never);
  persistAppState(useAppStore.getState());
  hydrate();
}

beforeEach(() => {
  invokeMock.mockReset();
  invokeMock.mockResolvedValue(null);
  appThatRuns();
});

describe("saved data is loaded into the app while it runs", () => {
  it("shows what another PC changed", () => {
    const saved = savedNow();
    loadSavedDataWhileRunning({
      ...saved,
      personalShelves: [{ id: "s1", name: "Roguelites" }],
      sessions: [
        hadesSession,
        { ...hadesSession, id: 2, startedAt: "2026-11-21T18:00:00.000Z" },
      ],
    });

    const state = useAppStore.getState();
    expect(state.personalShelves).toEqual([{ id: "s1", name: "Roguelites" }]);
    // Newest first, as after a start.
    expect(state.recentSessions.map((session) => session.id)).toEqual([2, 1]);
  });

  // docs/unlimited-sessions-plan.md, step 7: with 25,000 sessions, one from
  // another PC made the window stand still, because all were worked out anew.
  it("keeps the sessions that did not change, and takes the one that did", () => {
    const second = {
      ...hadesSession,
      id: 2,
      startedAt: "2026-11-21T18:00:00.000Z",
      note: "Theseus",
    };
    loadSavedDataWhileRunning({
      ...savedNow(),
      sessions: [second, hadesSession],
    });
    const before = useAppStore.getState().recentSessions;

    loadSavedDataWhileRunning({
      ...savedNow(),
      sessions: [{ ...second, note: "Elysium" }, hadesSession],
    });
    const after = useAppStore.getState().recentSessions;
    expect(after.map(({ id, note }) => [id, note])).toEqual([
      [2, "Elysium"],
      [1, undefined],
    ]);
    expect(after[1]).toBe(before[1]);
  });

  it("keeps the page the player is on, a running session and an open journal", () => {
    const playing = [
      { ...hadesSession, id: 9, endedAt: null, durationSeconds: null },
    ] as never;
    const journal = { gameName: "Hades" } as never;
    useAppStore.setState({
      activeView: "history",
      activeSessions: playing,
      journalTarget: journal,
    });

    loadSavedDataWhileRunning({
      ...savedNow(),
      personalShelves: [{ id: "s1", name: "Roguelites" }],
    });

    const state = useAppStore.getState();
    expect(state.personalShelves).toEqual([{ id: "s1", name: "Roguelites" }]);
    expect(state.activeView).toBe("history");
    expect(state.activeSessions).toBe(playing);
    expect(state.journalTarget).toBe(journal);
  });

  it("keeps counting an app that runs: its open window stays open", () => {
    useAppStore.setState({ exeCache: new Map([["mystery.exe", mystery]]) });

    loadSavedDataWhileRunning({
      ...savedNow(),
      personalShelves: [{ id: "s1", name: "Roguelites" }],
    });

    expect(useAppStore.getState().exeCache.get("mystery.exe")).toMatchObject({
      trackedSeconds: 60,
      runningSince: "2026-11-22T10:00:00.000Z",
    });
    // A start of the app closes it: nothing ran while the app was closed.
    hydrate();
    expect(
      useAppStore.getState().exeCache.get("mystery.exe")?.runningSince,
    ).toBeUndefined();
  });

  it("makes a setting from the other PC work at once: language, theme, hotkeys", async () => {
    const saved = savedNow();
    loadSavedDataWhileRunning({
      ...saved,
      settings: {
        ...settingsOf(saved),
        language: "de",
        theme: "light",
        quickNoteHotkey: "Ctrl+Alt+N",
      },
    });

    expect(useAppStore.getState().settings).toMatchObject({
      language: "de",
      theme: "light",
      quickNoteHotkey: "Ctrl+Alt+N",
    });
    await vi.waitFor(() => expect(document.documentElement.lang).toBe("de"));
    expect(document.documentElement.dataset.theme).toBe("light");
    await vi.waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith(
        "set_global_hotkey",
        expect.objectContaining({ shortcut: "Ctrl+Alt+N" }),
      ),
    );
  });

  it("leaves the hotkeys alone when none of them changed", async () => {
    const saved = savedNow();
    loadSavedDataWhileRunning({
      ...saved,
      settings: { ...settingsOf(saved), theme: "light" },
    });
    await Promise.resolve();
    expect(
      invokeMock.mock.calls.filter(
        ([command]) => command === "set_global_hotkey",
      ),
    ).toEqual([]);
  });

  it("puts a setting the other PC removed back to how PlayCounter starts", () => {
    expect(useAppStore.getState().settings.startView).toBe("games");
    const saved = savedNow();
    const { startView: _startView, ...settings } = settingsOf(saved);

    loadSavedDataWhileRunning({ ...saved, settings });

    expect(useAppStore.getState().settings.startView).toBe(
      createDefaultSettings().startView,
    );
  });

  it("saves what it loaded, so a start of the app finds the same", () => {
    loadSavedDataWhileRunning({
      ...savedNow(),
      personalShelves: [{ id: "s1", name: "Roguelites" }],
    });
    expect(readPersistedRecord().personalShelves).toEqual([
      { id: "s1", name: "Roguelites" },
    ]);
  });

  it("leaves the app and its saved data as they were when the data cannot be loaded", () => {
    const before = localStorage.getItem(STORAGE_KEY);
    const saved = savedNow();
    const breaking = vi
      .spyOn(useAppStore, "setState")
      .mockImplementationOnce(() => {
        throw new Error("loading broke");
      });

    expect(() =>
      loadSavedDataWhileRunning({
        ...saved,
        personalShelves: [{ id: "s1", name: "Roguelites" }],
        settings: { ...settingsOf(saved), language: "de" },
      }),
    ).toThrow("loading broke");
    breaking.mockRestore();

    expect(localStorage.getItem(STORAGE_KEY)).toBe(before);
    expect(useAppStore.getState().personalShelves).toEqual([
      { id: "s1", name: "Roguelikes" },
    ]);
    expect(document.documentElement.lang).not.toBe("de");
  });

  it("updates tray labels and status after a newly picked language finishes loading", async () => {
    invokeMock.mockResolvedValue(null);
    await initializeTracker();
    try {
      invokeMock.mockClear();
      useAppStore.getState().setLanguage("fr");
      await vi.waitFor(() => {
        expect(invokeMock).toHaveBeenCalledWith("set_tray_labels", {
          open: "Ouvrir PlayCounter",
          quit: "Quitter PlayCounter",
        });
        expect(invokeMock).toHaveBeenCalledWith("update_tray_now_playing", {
          status: "Aucun jeu actif",
        });
      });
    } finally {
      await stopTrackerForReset();
      await applyLanguage("en");
    }
  });
});

// A game added on the iPhone comes without its files: the phone knows none.
// The PC asks for them as "Add game" does, so it needs no Level up.
describe("a game another device added", () => {
  const hellblade = {
    gameId: 160785,
    igdbId: 7603,
    source: "igdb",
    name: "Hellblade",
    coverUrl: "hellblade.jpg",
    addedAt: "2026-12-13T20:39:51.113Z",
  };
  const jedi = {
    ...hellblade,
    gameId: 157505,
    igdbId: 74701,
    name: "Jedi: Fallen Order",
  };
  const files: Record<number, string> = {
    160785: "HellbladeGame.exe",
    157505: "starwarsjedifallenorder.exe",
  };
  let asked: number[];
  let failing: Set<number>;

  beforeEach(() => {
    asked = [];
    failing = new Set();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        if (!String(input).endsWith("/api/library/reverse-resolve")) {
          return Response.json({ error: "not found" }, { status: 404 });
        }
        const { gameId } = JSON.parse(String(init?.body)) as { gameId: number };
        asked.push(gameId);
        if (failing.has(gameId)) {
          return Response.json({ error: "broken" }, { status: 500 });
        }
        const game = [hellblade, jedi].find((it) => it.gameId === gameId)!;
        return Response.json({
          game: { ...game, id: gameId },
          executables: [
            {
              platform: "windows",
              kind: "exe",
              value: files[gameId],
              provenance: "igdb",
              verified: true,
            },
          ],
        });
      }),
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  const fileOf = (exeName: string) =>
    useAppStore.getState().exeCache.get(exeName.toLowerCase());

  it("gets the files the server knows right away", async () => {
    loadSavedDataWhileRunning({
      ...savedNow(),
      playcounterLibrary: [hellblade, jedi],
    });

    await vi.waitFor(() => {
      expect(fileOf("HellbladeGame.exe")).toMatchObject({
        state: "matched",
        igdbId: 7603,
        identifierSource: "igdb",
      });
      expect(fileOf("starwarsjedifallenorder.exe")).toMatchObject({
        state: "matched",
        igdbId: 74701,
      });
    });
  });

  it("gets them also when the lookup for another game fails", async () => {
    failing.add(hellblade.gameId);
    loadSavedDataWhileRunning({
      ...savedNow(),
      playcounterLibrary: [hellblade, jedi],
    });

    await vi.waitFor(() =>
      expect(fileOf("starwarsjedifallenorder.exe")).toBeDefined(),
    );
    expect(fileOf("HellbladeGame.exe")).toBeUndefined();
  });

  it("asks nothing for a game that was here, or that came with its file", async () => {
    useAppStore.setState({
      playcounterLibrary: new Map([["igdb#7603", hellblade]]),
    } as never);
    loadSavedDataWhileRunning({
      ...savedNow(),
      playcounterLibrary: [hellblade, jedi],
      exeCache: [
        {
          exeName: files[jedi.gameId],
          state: "matched",
          gameId: jedi.gameId,
          igdbId: jedi.igdbId,
          gameName: jedi.name,
          coverUrl: jedi.coverUrl,
          source: "igdb",
          lastCheckedAt: "2026-12-13T20:39:51.113Z",
        },
      ],
    });

    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(useAppStore.getState().playcounterLibrary.size).toBe(2);
    expect(asked).toEqual([]);
  });
});
