// Which PC a session was played on: docs/session-pc-plan.md, rules 1 to 13.
import type { Session } from "@playcounter/shared";
import { VISIT_STORAGE_KEY } from "@playcounter/core/account/visitFlag";
import { contentHash } from "@playcounter/core/account/hash";
import {
  applyRecordsToSaved,
  recordsFromSaved,
  savedFromRecords,
} from "@playcounter/core/account/records";
import { MAX_STORED_SESSIONS } from "@playcounter/core/sessionPersistence";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { invokeMock, openMock } = vi.hoisted(() => ({
  invokeMock: vi.fn(),
  openMock: vi.fn(),
}));
vi.mock("@tauri-apps/api/core", () => ({
  convertFileSrc: (value: string) => value,
  invoke: invokeMock,
}));
vi.mock("@tauri-apps/api/app", () => ({ getVersion: async () => "1.8.4" }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: openMock }));
vi.mock("./persistence", async (original) => ({
  ...(await original<typeof import("./persistence")>()),
  suspendPersistenceForReset: vi.fn(),
}));

import { exportLocalData, importLocalData } from "./backup";
import { validateBackupData } from "./backupValidation";
import { reconcileEmulatorReadings } from "./emulators/resolve";
import { commitLibraryImports } from "./library/commit";
import { createPersistedPayload, readPersistedRecord } from "./persistence";
import { combineSessions, editSession, splitSession } from "./sessionEdits";
import { useAppStore, type ExeCacheEntry } from "./store";
import { loadThisPc } from "./thisPc";
import {
  addDatabaseGameLocally,
  addManualSession,
  endConsoleSession,
  hydrate,
  persist,
  recheckExecutable,
  scanProcessesNow,
  seeConsoleSession,
  selectAmbiguousMatch,
  selectEmulatorGame,
  startConsoleSession,
  startGameTimer,
  stopGameTimer,
} from "./tracker";

const HADES = {
  id: 42,
  igdbId: 42,
  name: "Hades",
  coverUrl: "",
  source: "igdb" as const,
};
const START = "2026-12-13T18:00:00.000Z";
const CONTENT = "dosbox:program:game.exe";

const storage = new Map<string, string>();
let processes: unknown[] = [];
let computer: string | undefined;
let backupFile = "";

const at = (minutes: number) =>
  vi.setSystemTime(Date.parse(START) + minutes * 60_000);
const sessions = () => useAppStore.getState().recentSessions;

/** The app starts on the PC Windows calls `name`. */
async function startOn(name: string | undefined) {
  computer = name;
  await loadThisPc();
}

function waiting(overrides: Partial<ExeCacheEntry> = {}): ExeCacheEntry {
  return {
    exeName: "Hades.exe",
    state: "unmatched",
    lastCheckedAt: START,
    trackedSeconds: 7200,
    ...overrides,
  };
}

function waitingEmulatorGame() {
  return {
    kind: "content" as const,
    key: CONTENT,
    emulatorId: "dosbox",
    label: "DOSBox",
    hostExeName: "dosbox.exe",
    contentKind: "program" as const,
    contentValue: "game.exe",
    display: "GAME.EXE",
    trust: "recognized" as const,
    shareable: true,
    state: "unknown" as const,
    detectedAt: START,
    endedAt: START,
    trackedSeconds: 7200,
  };
}

function played(overrides: Partial<Session> = {}): Session {
  return {
    id: 1,
    gameId: 42,
    igdbId: 42,
    gameName: "Hades",
    source: "igdb",
    exeName: "Hades.exe",
    startedAt: "2026-12-12T18:00:00.000Z",
    endedAt: "2026-12-12T19:00:00.000Z",
    durationSeconds: 3600,
    ...overrides,
  };
}

/** The player says Hades.exe is Hades. */
function matchByHand() {
  addDatabaseGameLocally("Hades.exe", "C:/Games/Hades.exe", {
    igdbId: 42,
    name: "Hades",
    coverUrl: "",
  });
}

/** Runs Hades.exe from now on for `minutes`. */
async function play(minutes: number) {
  const from = Date.now();
  processes = [{ exeName: "Hades.exe", exePath: "C:/Games/Hades.exe", pid: 7 }];
  await scanProcessesNow();
  // In steps: a long jump of the clock is taken for a PC that slept.
  for (let minute = 1; minute <= minutes; minute += 1) {
    vi.setSystemTime(from + minute * 60_000);
    await scanProcessesNow();
  }
  processes = [];
  await scanProcessesNow();
}

/** The library as it is now, saved to a file and imported on this PC. */
async function moveByBackupTo(name: string) {
  persist();
  await exportLocalData();
  storage.clear();
  await importLocalData();
  hydrate();
  await startOn(name);
}

beforeEach(async () => {
  vi.useFakeTimers();
  at(0);
  vi.stubGlobal("window", globalThis);
  vi.stubGlobal("navigator", {
    userAgent: "Mozilla/5.0 (Windows NT 10.0)",
    platform: "Win32",
  });
  storage.clear();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => void storage.set(key, value),
    removeItem: (key: string) => void storage.delete(key),
  });
  vi.stubGlobal("location", { reload: vi.fn() });
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ matches: [] })),
  );
  processes = [];
  openMock.mockResolvedValue("backup.json");
  invokeMock.mockReset();
  invokeMock.mockImplementation(
    async (command: string, args?: { contents?: string; value?: string }) => {
      if (command === "account_device_name") return computer;
      if (command === "scan_processes") return processes;
      if (command === "pick_and_read_json_file") return backupFile;
      if (command === "adopt_install_uuid") return args?.value;
      if (typeof args?.contents === "string") {
        backupFile = args.contents;
        return "backup.json";
      }
      return undefined;
    },
  );
  useAppStore.setState({
    ...useAppStore.getInitialState(),
    backendHealth: { status: "online", checkedAt: START, detail: null },
  });
  await startOn("DESKTOP-7F3K2");
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("a session remembers the PC that recorded it", () => {
  it("rule 1: a tracked session gets this PC's computer name", async () => {
    matchByHand();
    await play(10);
    expect(sessions()).toHaveLength(1);
    expect(sessions()[0]).toMatchObject({
      gameName: "Hades",
      durationSeconds: 600,
      pc: "DESKTOP-7F3K2",
    });
  });

  it("stores no name when Windows gives none", async () => {
    await startOn(undefined);
    matchByHand();
    await play(10);
    expect(sessions()).toHaveLength(1);
    expect(sessions()[0]).not.toHaveProperty("pc");
  });

  it("rule 2: a file this PC counted, matched afterwards", () => {
    useAppStore.getState().setExeCacheEntry(waiting());
    matchByHand();
    expect(sessions()).toEqual([
      expect.objectContaining({ durationSeconds: 7200, pc: "DESKTOP-7F3K2" }),
    ]);
  });

  it("rule 2: an emulator game this PC counted, matched afterwards", async () => {
    useAppStore.setState({ emulatorObservations: [waitingEmulatorGame()] });
    await selectEmulatorGame(CONTENT, HADES);
    expect(sessions()).toEqual([
      expect.objectContaining({ durationSeconds: 7200, pc: "DESKTOP-7F3K2" }),
    ]);
  });

  it("rule 2: a game picked from several", () => {
    useAppStore.setState({
      ambiguousMatches: [
        {
          exeName: "Hades.exe",
          exePath: "C:/Games/Hades.exe",
          candidates: [],
          detectedAt: "2026-12-13T16:00:00.000Z",
          endedAt: "2026-12-13T17:00:00.000Z",
        },
      ],
    });
    selectAmbiguousMatch("Hades.exe", HADES);
    expect(sessions()).toEqual([
      expect.objectContaining({ durationSeconds: 3600, pc: "DESKTOP-7F3K2" }),
    ]);
  });

  const steamImport = () =>
    commitLibraryImports([
      {
        entry: {
          provider: "steam",
          externalId: "1145360",
          igdbId: 42,
          gameId: 42,
          source: "igdb",
          name: "Hades",
          coverUrl: "",
          importedAt: START,
          lastReadAt: START,
          providerSeconds: null,
          linkedExeNames: ["Hades.exe"],
          linkedExeSources: ["igdb"],
        },
        metadata: { ...HADES },
        exeCacheEntries: [
          {
            exeName: "Hades.exe",
            state: "matched",
            gameId: 42,
            igdbId: 42,
            gameName: "Hades",
            coverUrl: "",
            source: "igdb",
            lastCheckedAt: START,
          },
        ],
        scopedLinks: [],
      },
    ]);

  it("rule 2: a launcher import that matches a file this PC counted", () => {
    useAppStore.getState().setExeCacheEntry(waiting());
    steamImport();
    expect(sessions()).toEqual([
      expect.objectContaining({ durationSeconds: 7200, pc: "DESKTOP-7F3K2" }),
    ]);
  });

  describe("rule 3: time that came in with a backup", () => {
    it("names no PC when the file is matched on the new PC", async () => {
      useAppStore.getState().setExeCacheEntry(waiting());
      await moveByBackupTo("LAPTOP");
      matchByHand();
      expect(sessions()).toHaveLength(1);
      expect(sessions()[0]).toMatchObject({ durationSeconds: 7200 });
      expect(sessions()[0]).not.toHaveProperty("pc");
    });

    it("names none either when the new PC counted more on top, and a check with the server came in between", async () => {
      useAppStore.getState().setExeCacheEntry(waiting());
      await moveByBackupTo("LAPTOP");
      vi.stubGlobal(
        "fetch",
        vi.fn(async () =>
          Response.json({ matches: [{ key: "hades.exe", game: null }] }),
        ),
      );
      await play(10);
      await recheckExecutable("Hades.exe");
      matchByHand();
      expect(sessions()).toHaveLength(1);
      expect(sessions()[0]).toMatchObject({ durationSeconds: 7800 });
      expect(sessions()[0]).not.toHaveProperty("pc");
    });

    it("names none when the game waited for the community's approval in between", async () => {
      useAppStore
        .getState()
        .setExeCacheEntry(
          waiting({ lastCheckedAt: "2026-11-01T00:00:00.000Z" }),
        );
      await moveByBackupTo("LAPTOP");
      vi.stubGlobal(
        "fetch",
        vi.fn(async () =>
          Response.json({
            matches: [
              {
                key: "hades.exe",
                game: null,
                pendingCommunityGame: { ...HADES, source: "community" },
              },
            ],
          }),
        ),
      );
      await play(2);
      expect(
        useAppStore.getState().exeCache.get("hades.exe")?.pendingCommunityGame,
      ).toBeDefined();
      matchByHand();
      expect(sessions()).toHaveLength(1);
      expect(sessions()[0]).not.toHaveProperty("pc");
    });

    it("keeps the mark while the emulator game runs on the new PC", () => {
      const { observations } = reconcileEmulatorReadings({
        readings: [
          {
            pid: 12,
            startedAtUnix: 21,
            exeName: "dosbox.exe",
            emulatorId: "dosbox",
            label: "DOSBox",
            reading: {
              state: "content",
              content: {
                kind: "program",
                value: "game.exe",
                display: "GAME.EXE",
                trust: "recognized",
                shareable: true,
                volatile: true,
              },
            },
          },
        ],
        observations: [{ ...waitingEmulatorGame(), countedElsewhere: true }],
        mappings: new Map(),
        runtime: new Map(),
        now: Date.parse(START),
        lookupEnabled: false,
        retryMs: 60_000,
      });
      expect(observations).toEqual([
        expect.objectContaining({
          key: CONTENT,
          trackedSeconds: 7200,
          countedElsewhere: true,
        }),
      ]);
    });

    it("names none for an emulator game", async () => {
      useAppStore.setState({ emulatorObservations: [waitingEmulatorGame()] });
      await moveByBackupTo("LAPTOP");
      await selectEmulatorGame(CONTENT, HADES);
      expect(sessions()).toHaveLength(1);
      expect(sessions()[0]).not.toHaveProperty("pc");
    });

    it("names none when a launcher import matches the file", async () => {
      useAppStore.getState().setExeCacheEntry(waiting());
      await moveByBackupTo("LAPTOP");
      steamImport();
      expect(sessions()).toHaveLength(1);
      expect(sessions()[0]).not.toHaveProperty("pc");
    });

    // Imported by a version that did not mark the time yet. Until the app
    // runs here, all its time is the other PC's.
    it("names none for a backup imported before the update", async () => {
      useAppStore.getState().setExeCacheEntry(waiting({ fromBackup: true }));
      persist();
      hydrate();
      await play(10);
      matchByHand();
      expect(sessions()).toHaveLength(1);
      expect(sessions()[0].durationSeconds).toBe(7800);
      expect(sessions()[0]).not.toHaveProperty("pc");
    });

    it("names this PC when that backup brought the app without time", async () => {
      useAppStore
        .getState()
        .setExeCacheEntry(
          waiting({ fromBackup: true, trackedSeconds: undefined }),
        );
      persist();
      hydrate();
      await play(10);
      matchByHand();
      expect(sessions()).toEqual([
        expect.objectContaining({
          durationSeconds: 600,
          pc: "DESKTOP-7F3K2",
        }),
      ]);
    });

    it("says nothing about a file nobody had counted yet", async () => {
      useAppStore
        .getState()
        .setExeCacheEntry(waiting({ trackedSeconds: undefined }));
      await moveByBackupTo("LAPTOP");
      await play(10);
      matchByHand();
      expect(sessions()).toEqual([
        expect.objectContaining({ durationSeconds: 600, pc: "LAPTOP" }),
      ]);
    });

    it("rule 4: the next session of that game names the new PC", async () => {
      useAppStore.getState().setExeCacheEntry(waiting());
      await moveByBackupTo("LAPTOP");
      matchByHand();
      at(60);
      await play(10);
      expect(sessions().map((session) => session.pc)).toEqual([
        "LAPTOP",
        undefined,
      ]);
    });
  });

  it("rule 5: none for a session entered by hand", () => {
    addManualSession({
      gameId: 42,
      gameName: "Hades",
      coverUrl: "",
      source: "igdb",
      exeName: "Hades.exe",
      endedAt: START,
      durationSeconds: 7200,
    });
    expect(sessions()).toHaveLength(1);
    expect(sessions()[0]).not.toHaveProperty("pc");
  });

  it("rule 5: none for a session timed by hand", async () => {
    startGameTimer({
      gameId: 42,
      gameName: "Hades",
      coverUrl: "",
      source: "igdb",
      exeName: "Hades.exe",
    });
    at(10);
    await stopGameTimer(useAppStore.getState().activeSessions[0].id);
    expect(sessions()).toHaveLength(1);
    expect(sessions()[0]).toMatchObject({ origin: "manual" });
    expect(sessions()[0]).not.toHaveProperty("pc");
  });

  it("rule 6: none for a PlayStation session", async () => {
    const id = startConsoleSession({
      gameId: 42,
      gameName: "Hades",
      coverUrl: "",
      source: "igdb",
      titleId: "PPSA03420_00",
      platform: "PS5",
    })!;
    at(10);
    seeConsoleSession(id);
    await endConsoleSession(id);
    expect(sessions()).toHaveLength(1);
    expect(sessions()[0]).toMatchObject({ console: "PS5" });
    expect(sessions()[0]).not.toHaveProperty("pc");
  });

  it("rule 7: none on a visit", async () => {
    storage.set(VISIT_STORAGE_KEY, "{}");
    matchByHand();
    await play(10);
    expect(sessions()).toHaveLength(1);
    expect(sessions()[0]).not.toHaveProperty("pc");
  });

  it("rule 8: a session from before stays as it was, so it is not sent again", () => {
    const before = played();
    useAppStore.setState({ recentSessions: [before] });
    persist();
    hydrate();
    expect(sessions()[0]).not.toHaveProperty("pc");
    expect(contentHash(sessions()[0])).toBe(contentHash(before));
  });

  it("rule 12: no request names the PC", async () => {
    matchByHand();
    await play(10);
    expect(sessions()[0].pc).toBe("DESKTOP-7F3K2");
    // An unknown program is asked about; so is the game's file, anew.
    processes = [{ exeName: "Other.exe", exePath: "C:/Other.exe", pid: 8 }];
    await scanProcessesNow();
    await recheckExecutable("Hades.exe");
    const calls = vi.mocked(fetch).mock.calls;
    expect(calls.length).toBeGreaterThan(0);
    expect(JSON.stringify(calls)).not.toContain("DESKTOP-7F3K2");
  });
});

describe("rules 9 and 10: changing sessions in My History", () => {
  const first = played({ id: 1, pc: "DESKTOP-7F3K2" });
  const second = played({
    id: 2,
    startedAt: "2026-12-12T19:05:00.000Z",
    endedAt: "2026-12-12T20:00:00.000Z",
    durationSeconds: 3300,
    pc: "DESKTOP-7F3K2",
  });
  const time = (iso: string) => Date.parse(iso);

  it("editing the time keeps the PC", () => {
    const [edited] = editSession([first], 1, {
      startMs: time("2026-12-12T18:10:00.000Z"),
      endMs: time("2026-12-12T19:00:00.000Z"),
    });
    expect(edited).toMatchObject({ durationSeconds: 3000, pc: first.pc });
  });

  it("splitting gives both parts the PC", () => {
    const parts = splitSession(
      [first],
      1,
      {
        startMs: time("2026-12-12T18:20:00.000Z"),
        endMs: time("2026-12-12T18:30:00.000Z"),
      },
      9,
    );
    expect(parts.map((part) => part.pc)).toEqual([first.pc, first.pc]);
  });

  it("combining two of the same PC keeps it", () => {
    expect(combineSessions([second, first], 1, 2)[0].pc).toBe(first.pc);
  });

  it("combining keeps the PC however its name is written", () => {
    const combined = combineSessions(
      [played({ ...second, pc: "Laptop" }), played({ ...first, pc: "LAPTOP" })],
      1,
      2,
    )[0];
    expect(combined.pc).toBe("Laptop");
  });

  it.each([
    ["two different PCs", "DESKTOP-7F3K2", "LAPTOP"],
    ["only the earlier one", "DESKTOP-7F3K2", undefined],
    ["only the later one", undefined, "LAPTOP"],
  ])("combining names none when they name %s", (_, earlier, later) => {
    const combined = combineSessions(
      [played({ ...second, pc: later }), played({ ...first, pc: earlier })],
      1,
      2,
    )[0];
    expect(combined.durationSeconds).toBe(7200);
    expect(combined).not.toHaveProperty("pc");
  });
});

describe("rule 11: the PC survives", () => {
  const named = played({ pc: "DESKTOP-7F3K2" });

  it("a restart", () => {
    useAppStore.setState({ recentSessions: [named] });
    persist();
    useAppStore.setState({ recentSessions: [] });
    hydrate();
    expect(sessions()).toEqual([named]);
  });

  it("a backup and its import on another PC", async () => {
    useAppStore.setState({ recentSessions: [named] });
    await moveByBackupTo("LAPTOP");
    expect(sessions()[0].pc).toBe("DESKTOP-7F3K2");
  });

  it("the sync, to a PC that takes the account and to one that hears of it", () => {
    const records = [...recordsFromSaved({ sessions: [named] }).values()];
    for (const saved of [
      savedFromRecords(records, {}),
      applyRecordsToSaved({ sessions: [] }, records),
    ]) {
      expect(saved.sessions).toEqual([named]);
    }
  });

  it("not the fold of a session past the newest 2,500: its time counts as before", () => {
    const list = Array.from({ length: MAX_STORED_SESSIONS + 1 }, (_, index) =>
      played({
        id: index + 1,
        startedAt: new Date(
          Date.parse(START) - index * 7_200_000,
        ).toISOString(),
        pc: "LAPTOP",
      }),
    );
    useAppStore.setState({ recentSessions: list });
    storage.set(
      "playcounter:v1",
      JSON.stringify({
        ...createPersistedPayload(useAppStore.getState()),
        sessions: list,
        archivedSeconds: 0,
        archivedGameSeconds: {},
      }),
    );
    hydrate();
    expect(sessions()).toHaveLength(MAX_STORED_SESSIONS);
    expect(useAppStore.getState().archivedSeconds).toBe(3600);
    expect(
      JSON.stringify(readPersistedRecord().archivedGameSeconds),
    ).not.toContain("LAPTOP");
  });
});

describe("rule 13: a PC that is no usable name is dropped, the session stays", () => {
  it.each([
    ["a number", 7],
    ["empty", ""],
    ["blank", "   "],
    ["with a control character", "DESK\u0007TOP"],
    ["longer than 64 characters", "X".repeat(65)],
  ])("%s", (_, pc) => {
    storage.set(
      "playcounter:v1",
      JSON.stringify({
        ...createPersistedPayload(useAppStore.getState()),
        sessions: [{ ...played(), pc }],
      }),
    );
    hydrate();
    expect(sessions()).toEqual([played()]);
    expect(sessions()[0]).not.toHaveProperty("pc");
  });

  it("keeps a name of 64 characters, with letters of any language", () => {
    const pc = "Büro-ПК-电脑-" + "x".repeat(53);
    expect(pc).toHaveLength(64);
    useAppStore.setState({ recentSessions: [played({ pc })] });
    persist();
    hydrate();
    expect(sessions()[0].pc).toBe(pc);
  });
});

describe("the mark of time another PC counted", () => {
  const file = waiting({ countedElsewhere: true });

  it("is not sent to the account, and not taken from it", () => {
    const saved = {
      exeCache: [file],
      emulatorObservations: [
        { ...waitingEmulatorGame(), countedElsewhere: true },
      ],
    };
    const records = [...recordsFromSaved(saved).values()];
    expect(records).toHaveLength(2);
    expect(JSON.stringify(records)).not.toContain("countedElsewhere");
    const planted = records.map((record) => ({
      ...record,
      content: { ...(record.content as object), countedElsewhere: true },
    }));
    expect(JSON.stringify(savedFromRecords(planted, {}))).not.toContain(
      "countedElsewhere",
    );
    // The PC's own mark stays when the account's entry arrives.
    expect(JSON.stringify(applyRecordsToSaved(saved, records))).toContain(
      "countedElsewhere",
    );
  });

  it("is valid in a backup, and nonsense is not", () => {
    const data = { sessions: [], exeCache: [file] };
    const full = {
      ...createPersistedPayload(useAppStore.getState()),
      notifications: [],
    };
    expect(() =>
      validateBackupData({ ...full, ...data }, "data"),
    ).not.toThrow();
    expect(() =>
      validateBackupData(
        { ...full, sessions: [], exeCache: [{ ...file, countedElsewhere: 1 }] },
        "data",
      ),
    ).toThrow("countedElsewhere");
  });

  it("goes with the time when the file is ignored", async () => {
    useAppStore.getState().setExeCacheEntry(file);
    useAppStore.setState({ userIgnoredProcesses: new Set(["hades.exe"]) });
    await scanProcessesNow();
    const entry = useAppStore.getState().exeCache.get("hades.exe");
    expect(entry?.trackedSeconds).toBeUndefined();
    expect(entry).not.toHaveProperty("countedElsewhere");
  });
});
