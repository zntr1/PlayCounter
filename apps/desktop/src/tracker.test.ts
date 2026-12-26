import type { Contribution, Game, Session } from "@playcounter/shared";
import type { EmulatorMapping } from "@playcounter/core/emulators/types";
import type { AccountServer } from "./account/http";
import { configureAccountRuntime } from "./account/runtime";
import { setAccountSession } from "./account/session";
import { rateLimitedFetch } from "./rateLimitedFetch";
import { validateBackupData } from "./backupValidation";
import * as overlayBridge from "./desktopOverlayBridge";
import { applyLanguage } from "./i18n";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const { invokeMock, openMock } = vi.hoisted(() => ({
  invokeMock: vi.fn(),
  openMock: vi.fn(),
}));
vi.mock("@tauri-apps/api/core", () => ({
  convertFileSrc: (value: string) => value,
  invoke: invokeMock,
}));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: openMock }));
import {
  findManualLaunchTarget,
  manualLaunchTargetKey,
} from "@playcounter/core/gameLaunch";
import { buildLibraryImportCommit } from "./library/importPlan";
import { fileIgnoreHistory } from "./library/fileIgnoreHistory";
import * as thisPc from "./thisPc";
import {
  INSTALL_PRESENCE_RETRY_COOLDOWN_MS,
  INSTALL_PRESENCE_SUCCESS_COOLDOWN_MS,
} from "./installPresence";
import type { LibraryImportEntry } from "@playcounter/core/library/types";
import {
  createGameIdentityResolver,
  resolvedCanonicalGameKey,
  useAppStore,
  useProcessScan,
  useRuntimeLog,
  useToolUsage,
  type ExeCacheEntry,
} from "./store";
import {
  backfillLibraryExecutableCache,
  addManualSession,
  applyGameMatch,
  applyCommunitySuggestionOutcome,
  applyContributionMarkers,
  cancelCommunitySuggestion,
  checkBackendHealth,
  chooseEmulatorLaunchFile,
  chooseLaunchTarget,
  clearLocalLibrary,
  convertLocalSuggestionToCommunity,
  dismissAmbiguousMatch,
  evaluateAndStoreMilestones,
  forgetManualLaunchTarget,
  forgetImportedLibraryData,
  hydrate,
  hydrateGameMetadata,
  findGameMatches,
  ignoreDiscoveredProcess,
  ignoreTrackedProcessLocally,
  launchGame,
  launchEmulatorGame,
  resetEmulatorLaunchGuardForTests,
  normalizePersistedLibraryImport,
  suggestIgnoredProcess,
  persist,
  pollContributions,
  recheckExecutable,
  removeGameHistory,
  reportNegativeMatch,
  revealGameExecutable,
  resolveCachedProcess,
  scanProcessesNow,
  selectAmbiguousMatch,
  selectEmulatorGame,
  shareEmulatorMapping,
  startEmulatorGame,
  setGamePlaytime,
  submitLocalLinkToCommunity,
  suggestTrackedGameToCommunity,
  untrackGame,
  verifyLaunchTargets,
  adoptFolderGame,
  noteFolderExecutable,
} from "./tracker";
import { libraryEntryKey } from "@playcounter/core/library/types";
import { readPersistedRecord } from "./persistence";

// What a restart loads: the last write of every key, read the way PlayCounter
// reads it.
function readSavedState() {
  const written = new Map(vi.mocked(localStorage.setItem).mock.calls);
  vi.mocked(localStorage.getItem).mockImplementation(
    (key: string) => written.get(key) ?? null,
  );
  return readPersistedRecord();
}

function entry(overrides: Partial<ExeCacheEntry> = {}): ExeCacheEntry {
  return {
    exeName: "Game.exe",
    state: "matched",
    gameId: -1,
    gameName: "Game",
    coverUrl: "cover",
    source: "custom",
    lastCheckedAt: "2026-08-09T00:00:00.000Z",
    ...overrides,
  };
}

function contribution(overrides: Partial<Contribution> = {}): Contribution {
  return {
    platform: "windows",
    kind: "exe",
    value: "Game.exe",
    gameId: 42,
    gameName: "Game",
    coverUrl: "cover",
    status: "rejected",
    reviewNote: "Wrong game",
    createdAt: "2026-08-09T00:00:00.000Z",
    ...overrides,
  };
}

function emulatorMapping(
  overrides: Partial<EmulatorMapping> = {},
): EmulatorMapping {
  return {
    contentKey: "dosbox:program:doom3.exe",
    emulatorId: "dosbox",
    label: "DOSBox",
    contentKind: "program",
    contentValue: "doom3.exe",
    display: "Private presentation title",
    trust: "recognized",
    decision: "game",
    gameId: 42,
    gameName: "Doom 3",
    source: "igdb",
    confidence: "user",
    shareable: true,
    decidedAt: "2026-08-20T09:00:00.000Z",
    lastSeenAt: "2026-08-20T10:00:00.000Z",
    ...overrides,
  };
}

describe("playthrough tracking", () => {
  it.each([false, true])(
    "snapshots the active playthrough and persists a session correction (named=%s)",
    async (named) => {
      const overlayEvent = vi.spyOn(overlayBridge, "emitOverlayEvent");
      vi.useFakeTimers();
      try {
        vi.setSystemTime(new Date("2026-09-13T10:00:00Z"));
        const game = {
          gameId: -1,
          source: "custom" as const,
          gameName: "Game",
        };
        useAppStore.getState().setExeCacheEntry(entry());
        const first = named
          ? useAppStore.getState().createPlaythrough(game, "First run")!
          : undefined;
        let running = true;
        invokeMock.mockImplementation(async (command: string) =>
          command === "scan_processes"
            ? running
              ? [
                  {
                    exeName: "Game.exe",
                    exePath: "C:\\Games\\Game.exe",
                    pid: 9871,
                  },
                ]
              : []
            : undefined,
        );
        await scanProcessesNow();
        const active = useAppStore.getState().activeSessions[0];
        expect(active.playthroughId).toBe(first);
        expect(overlayEvent).toHaveBeenCalledWith(
          expect.objectContaining({
            type: "session-started",
            playthroughName: named ? "First run" : "Default playthrough",
          }),
        );
        const second = useAppStore
          .getState()
          .createPlaythrough(game, "Replay")!;
        expect(useAppStore.getState().activeSessions[0].playthroughId).toBe(
          first,
        );
        useAppStore.getState().assignSessionPlaythrough(active.id, second);
        vi.setSystemTime(new Date("2026-09-13T10:03:00Z"));
        running = false;
        await scanProcessesNow();
        await scanProcessesNow();
        expect(useAppStore.getState().recentSessions).toEqual([
          expect.objectContaining({
            id: active.id,
            playthroughId: second,
            durationSeconds: 180,
          }),
        ]);
        expect(useAppStore.getState().activeSessions).toHaveLength(0);
        expect(overlayEvent).toHaveBeenCalledWith(
          expect.objectContaining({
            type: "session-ended",
            playthroughName: "Replay",
          }),
        );
      } finally {
        overlayEvent.mockRestore();
        vi.useRealTimers();
      }
    },
  );

  it("keeps a session note through checkpoints, a restart and the session's end", async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-09-13T10:00:00Z"));
      useAppStore.getState().setExeCacheEntry(entry());
      let running = true;
      invokeMock.mockImplementation(async (command: string) =>
        command === "scan_processes"
          ? running
            ? [
                {
                  exeName: "Game.exe",
                  exePath: "C:\\Games\\Game.exe",
                  pid: 9871,
                },
              ]
            : []
          : undefined,
      );
      await scanProcessesNow();
      const active = useAppStore.getState().activeSessions[0];
      expect(useAppStore.getState().setSessionNote(active.id, "Boss 2")).toBe(
        true,
      );
      // A checkpoint rewrites the session from the tracker's copy.
      vi.setSystemTime(new Date("2026-09-13T10:02:00Z"));
      await scanProcessesNow();
      expect(useAppStore.getState().activeSessions[0]).toMatchObject({
        note: "Boss 2",
      });
      expect(
        Date.parse(useAppStore.getState().activeSessions[0].checkpointedAt),
      ).toBe(Date.parse("2026-09-13T10:02:00Z"));
      persist();
      expect(readSavedState()).toMatchObject({
        activeSessions: [{ note: "Boss 2" }],
      });
      running = false;
      vi.setSystemTime(new Date("2026-09-13T10:03:00Z"));
      await scanProcessesNow();
      await scanProcessesNow();
      expect(useAppStore.getState().recentSessions).toEqual([
        expect.objectContaining({ id: active.id, note: "Boss 2" }),
      ]);
      expect(() =>
        validateBackupData(
          { sessions: useAppStore.getState().recentSessions },
          "backup",
        ),
      ).not.toThrow();
      expect(() =>
        validateBackupData({ sessions: [{ ...active, note: 7 }] }, "backup"),
      ).toThrow();
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([false, true])(
    "hydrates the assignment captured before a crash (named=%s)",
    (named) => {
      const game = { gameId: -1, source: "custom" as const, gameName: "Game" };
      const first = named
        ? useAppStore.getState().createPlaythrough(game, "First run")!
        : undefined;
      useAppStore.getState().createPlaythrough(game, "Replay");
      const active = {
        ...game,
        id: 7,
        exeName: "Game.exe",
        coverUrl: "",
        playthroughId: first,
        startedAt: "2026-09-13T10:00:00Z",
        checkpointedAt: "2026-09-13T10:01:00Z",
      };
      vi.mocked(localStorage.getItem).mockReturnValue(
        JSON.stringify({
          gameJournals: useAppStore.getState().gameJournals,
          activeSessions: [active],
        }),
      );
      hydrate();
      expect(useAppStore.getState().activeSessions[0].playthroughId).toBe(
        first,
      );
      expect(
        useAppStore.getState().activeSessions[0].recoveredFromCheckpoint,
      ).toBe(true);
    },
  );
});

beforeEach(() => {
  vi.stubGlobal("window", globalThis);
  vi.stubGlobal("navigator", {
    userAgent: "Mozilla/5.0 (Windows NT 10.0)",
    platform: "Win32",
  });
  invokeMock.mockReset();
  openMock.mockReset();
  resetEmulatorLaunchGuardForTests();
  useRuntimeLog.setState({ entries: [] });
  useProcessScan.setState({
    processes: [],
    lastProcessScanAt: null,
    lastProcessScanError: null,
  });
  useToolUsage.setState({ toolUsage: {} });
  invokeMock.mockImplementation(async (command: string) => {
    if (command === "set_user_ignored_process") {
      return {
        processes: ["game.exe"],
        userProcesses: ["game.exe"],
        userFilePath: "ignored-processes.txt",
      };
    }
    if (command === "scan_processes") return [];
    return undefined;
  });
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: { setItem: vi.fn(), getItem: vi.fn(() => null) },
  });
  useAppStore.setState({
    gameJournals: {},
    personalShelves: [],
    archivedPlaythroughSeconds: {},
    journalTarget: null,
    exeCache: new Map(),
    libraryImports: new Map(),
    libraryInstalls: new Map(),
    scopedExeLinks: new Map(),
    launchTargets: new Map(),
    manualLaunchTargets: new Map(),
    emulatorAutoBinaries: new Map(),
    emulatorManualBinaries: new Map(),
    emulatorAutoLaunchTargets: new Map(),
    emulatorManualLaunchTargets: new Map(),
    emulatorLaunchCandidates: new Map(),
    activeSessions: [],
    ambiguousMatches: [],
    emulatorMappings: new Map(),
    emulatorObservations: [],
    recentSessions: [],
    gameMetadata: new Map(),
    archivedSeconds: 0,
    archivedGameSeconds: {},
    playtimeAdjustments: {},
    blacklist: new Set(),
    ignoredProcesses: new Set(),
    userIgnoredProcesses: new Set(),
    installUuid: null,
    installPresenceMarker: null,
    contributionOwnerUuid: null,
    seenContributionStatus: {},
    contributionCounts: {
      suggested: 0,
      verified: 0,
      pending: 0,
      rejected: 0,
    },
    emulatorContributionCounts: {
      suggested: 0,
      verified: 0,
      pending: 0,
      rejected: 0,
    },
    notifications: [],
    toasts: [],
    awardedMilestones: [],
    milestonesInitializedAt: null,
    suppressStartupNotificationsOnce: false,
    suppressContributionNotificationsOnce: false,
    backendHealth: {
      status: "online",
      checkedAt: "2026-08-09T00:00:00.000Z",
      detail: null,
    },
    settings: {
      ...useAppStore.getState().settings,
      rememberLaunchPaths: true,
      gameLaunchingEnabled: true,
      controllerNavigationEnabled: false,
    },
  });
});

describe("a scan with nothing new", () => {
  it("never writes to the app's store while processes and runtime log update", async () => {
    useAppStore.getState().setExeCacheEntry(entry());
    invokeMock.mockImplementation(async (command: string) =>
      command === "scan_processes"
        ? [
            { exeName: "Game.exe", exePath: "C:/Games/Game.exe", pid: 9871 },
            { exeName: "chrome.exe", exePath: "C:/Apps/chrome.exe", pid: 9873 },
          ]
        : undefined,
    );
    await scanProcessesNow();
    await scanProcessesNow();
    const linesBefore = useRuntimeLog.getState().entries.length;

    // Every write to the app's store runs every selector of every card.
    const listener = vi.fn();
    const unsubscribe = useAppStore.subscribe(listener);
    await scanProcessesNow();
    unsubscribe();

    expect(listener).toHaveBeenCalledTimes(0);
    expect(useProcessScan.getState().processes).toHaveLength(2);
    expect(useRuntimeLog.getState().entries.length).toBeGreaterThan(
      linesBefore,
    );
    expect(useAppStore.getState().activeSessions).toEqual([
      expect.objectContaining({ gameName: "Game" }),
    ]);
  });

  it("credits running software without writing to the app's store", async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-12-07T10:00:00.000Z"));
      useAppStore.setState({
        settings: { ...useAppStore.getState().settings, trackTools: true },
      });
      useAppStore.getState().setExeCacheEntry({
        exeName: "Discord.exe",
        state: "tool",
        gameId: 7,
        gameName: "Discord",
        coverUrl: "",
        source: "community",
        lastCheckedAt: "2026-12-07T09:00:00.000Z",
      });
      invokeMock.mockImplementation(async (command: string) =>
        command === "scan_processes"
          ? [{ exeName: "Discord.exe", exePath: "C:/Apps/Discord.exe", pid: 1 }]
          : undefined,
      );
      await scanProcessesNow();

      const listener = vi.fn();
      const unsubscribe = useAppStore.subscribe(listener);
      vi.setSystemTime(new Date("2026-12-07T10:00:05.000Z"));
      await scanProcessesNow();
      unsubscribe();

      expect(listener).toHaveBeenCalledTimes(0);
      expect(
        useToolUsage.getState().toolUsage["discord.exe"]?.days["2026-12-07"],
      ).toBe(5);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("PCSX2 tracking integration", () => {
  const firstKey = "pcsx2:rom:final fantasy x.chd";
  const secondKey = "pcsx2:rom:ratchet & clank.iso";
  const firstFile = String.raw`D:\PS2\Final Fantasy X.chd`;
  const secondFile = String.raw`D:\PS2\Ratchet & Clank.iso`;

  function configure(rememberLaunchPaths = true) {
    useAppStore.setState({
      knownEmulators: new Map(),
      settings: {
        ...useAppStore.getState().settings,
        emulatorDetection: true,
        emulatorContentLookup: false,
        ignoredEmulatorIds: [],
        rememberLaunchPaths,
      },
      emulatorMappings: new Map([
        [
          firstKey,
          emulatorMapping({
            emulatorId: "pcsx2",
            label: "PCSX2",
            contentKey: firstKey,
            contentKind: "rom",
            contentValue: "final fantasy x.chd",
            display: "Final Fantasy X.chd",
            gameName: "Final Fantasy X",
            detectionSource: "open_file_handle",
          }),
        ],
        [
          secondKey,
          emulatorMapping({
            emulatorId: "pcsx2",
            label: "PCSX2",
            contentKey: secondKey,
            contentKind: "rom",
            contentValue: "ratchet & clank.iso",
            display: "Ratchet & Clank.iso",
            gameId: 43,
            gameName: "Ratchet & Clank",
            detectionSource: "open_file_handle",
          }),
        ],
      ]),
    });
    let openFiles = [firstFile];
    invokeMock.mockImplementation(async (command: string) => {
      if (command === "scan_processes")
        return [
          {
            exeName: "pcsx2-qt.exe",
            exePath: String.raw`C:\Emulators\pcsx2-qt.exe`,
            emulatorId: "pcsx2",
            pid: 9801,
            startedAtUnix: 10,
            commandLine: [firstFile],
            openFiles,
            windowTitle: openFiles.length ? "Custom title" : "PCSX2 v2.4.0",
          },
        ];
      if (command === "verify_emulator_content_paths")
        return openFiles.map((path) => ({ path, status: "ok" }));
      return undefined;
    });
    return (files: string[]) => {
      openFiles = files;
    };
  }

  it("starts the mapped game, switches in the same PID and ends after game shutdown", async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-09-12T10:00:00Z"));
      const setFiles = configure();
      await scanProcessesNow();
      expect(useAppStore.getState().activeSessions).toEqual([
        expect.objectContaining({
          gameId: 42,
          emulator: expect.objectContaining({
            emulatorId: "pcsx2",
            contentKey: firstKey,
          }),
        }),
      ]);
      expect(
        useAppStore.getState().emulatorAutoLaunchTargets.get(firstKey),
      ).toMatchObject({ filePath: firstFile });
      expect(useAppStore.getState().knownEmulators.has("pcsx2")).toBe(true);
      expect(useAppStore.getState().exeCache.has("pcsx2-qt.exe")).toBe(false);

      vi.setSystemTime(new Date("2026-09-12T10:01:00Z"));
      setFiles([secondFile]);
      await scanProcessesNow();
      // The native session reconciler also has a short process-exit grace.
      await scanProcessesNow();
      expect(
        useAppStore
          .getState()
          .activeSessions.some((session) => session.gameId === 43),
      ).toBe(true);
      expect(
        useAppStore
          .getState()
          .activeSessions.some((session) => session.gameId === 42),
      ).toBe(false);
      expect(
        useAppStore.getState().emulatorAutoLaunchTargets.get(secondKey),
      ).toMatchObject({ filePath: secondFile });

      vi.setSystemTime(new Date("2026-09-12T10:02:00Z"));
      setFiles([]);
      await scanProcessesNow();
      await scanProcessesNow();
      await scanProcessesNow();
      expect(useAppStore.getState().activeSessions).toEqual([]);
      expect(useAppStore.getState().recentSessions).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            gameId: 42,
            emulator: expect.objectContaining({ emulatorId: "pcsx2" }),
          }),
          expect.objectContaining({
            gameId: 43,
            emulator: expect.objectContaining({ emulatorId: "pcsx2" }),
          }),
        ]),
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps tracking a running emulator game while scans in the same minute leave its records alone", async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-09-12T10:00:05Z"));
      const setFiles = configure();
      await scanProcessesNow();
      const first = useAppStore.getState();
      expect(first.activeSessions).toEqual([
        expect.objectContaining({ gameId: 42 }),
      ]);
      const sessionId = first.activeSessions[0].id;
      expect(first.emulatorMappings.get(firstKey)?.lastSeenAt).toBe(
        "2026-09-12T10:00:05.000Z",
      );

      // The next scans in the same minute: still tracked, nothing replaced.
      for (const second of ["10", "15", "55"]) {
        vi.setSystemTime(new Date(`2026-09-12T10:00:${second}Z`));
        await scanProcessesNow();
        const state = useAppStore.getState();
        expect(state.activeSessions.map((session) => session.id)).toEqual([
          sessionId,
        ]);
        expect(state.emulatorMappings).toBe(first.emulatorMappings);
        expect(state.knownEmulators).toBe(first.knownEmulators);
      }

      // A scan in the next minute moves "last seen" on.
      vi.setSystemTime(new Date("2026-09-12T10:01:00Z"));
      await scanProcessesNow();
      const later = useAppStore.getState();
      expect(later.activeSessions.map((session) => session.id)).toEqual([
        sessionId,
      ]);
      expect(later.emulatorMappings.get(firstKey)?.lastSeenAt).toBe(
        "2026-09-12T10:01:00.000Z",
      );
      expect(later.knownEmulators.get("pcsx2")?.lastSeenAt).toBe(
        "2026-09-12T10:01:00.000Z",
      );

      // The game closes: its session ends with the whole time it ran.
      vi.setSystemTime(new Date("2026-09-12T10:01:30Z"));
      setFiles([]);
      await scanProcessesNow();
      await scanProcessesNow();
      await scanProcessesNow();
      expect(useAppStore.getState().activeSessions).toEqual([]);
      const ended = useAppStore
        .getState()
        .recentSessions.find((session) => session.id === sessionId);
      expect(ended).toMatchObject({
        gameId: 42,
        startedAt: "2026-09-12T10:00:05.000Z",
      });
      expect(ended?.durationSeconds).toBeGreaterThanOrEqual(55);
    } finally {
      vi.useRealTimers();
    }
  });

  it("tracks with path storage disabled and stops when PCSX2 is ignored", async () => {
    configure(false);
    await scanProcessesNow();
    expect(
      useAppStore
        .getState()
        .activeSessions.some((session) => session.gameId === 42),
    ).toBe(true);
    expect(useAppStore.getState().emulatorAutoLaunchTargets.size).toBe(0);
    expect(useAppStore.getState().emulatorAutoBinaries.size).toBe(0);
    useAppStore.getState().setEmulatorIgnoredSetting("pcsx2", true);
    await scanProcessesNow();
    await scanProcessesNow();
    await scanProcessesNow();
    expect(useAppStore.getState().activeSessions).toEqual([]);
    expect(useAppStore.getState().emulatorMappings.has(firstKey)).toBe(true);
    expect(useAppStore.getState().knownEmulators.has("pcsx2")).toBe(true);
    useAppStore.getState().setEmulatorIgnoredSetting("pcsx2", false);
    await scanProcessesNow();
    expect(
      useAppStore
        .getState()
        .activeSessions.some((session) => session.gameId === 42),
    ).toBe(true);
  });

  it("persists and restores the PCSX2 mapping and loaded-file provenance", async () => {
    configure();
    await scanProcessesNow();
    persist();
    const record = readSavedState();
    expect(record).toHaveProperty("emulatorMappings");
    expect(record).toHaveProperty("knownEmulators");
    expect(() =>
      validateBackupData(
        {
          emulatorMappings: record.emulatorMappings,
          knownEmulators: record.knownEmulators,
        },
        "backup",
      ),
    ).not.toThrow();
    useAppStore.setState({
      emulatorMappings: new Map(),
      knownEmulators: new Map(),
    });
    hydrate();
    expect(useAppStore.getState().emulatorMappings.get(firstKey)).toMatchObject(
      { detectionSource: "open_file_handle", gameName: "Final Fantasy X" },
    );
    expect(useAppStore.getState().knownEmulators.has("pcsx2")).toBe(true);
  });
});

it.each([
  [
    "project64",
    "Project64.exe",
    "Banjo-Kazooie - Project64 3.0.1",
    "banjo-kazooie",
    null,
  ],
  [
    "snes9x",
    "snes9x-x64.exe",
    "Chrono Trigger - Snes9x 1.63",
    "chrono trigger",
    null,
  ],
  ["mesen", "Mesen.exe", "Mesen - Mega Man 2", "mega man 2", null],
  ["vita3k", "Vita3K.exe", "Gravity Rush (PCSA00011)", "pcsa00011", null],
  ["xemu", "xemu.exe", null, "fable", "D:/Xbox/Fable.xiso.iso"],
  [
    "flycast",
    "flycast.exe",
    "Flycast - Shenmue",
    "shenmue",
    "D:/Dreamcast/Shenmue.chd",
  ],
] as const)(
  "tracks a mapped game and stops while %s stays open",
  async (emulatorId, exeName, title, contentValue, disc) => {
    await scanProcessesNow();
    await scanProcessesNow();
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-12-10T12:00:00Z"));
      const contentKind = emulatorId === "vita3k" ? "title_id" : "rom";
      const contentKey = [emulatorId, contentKind, contentValue].join(":");
      const mapping = emulatorMapping({
        emulatorId,
        contentKey,
        contentKind,
        contentValue,
        label: emulatorId,
        display: contentValue,
        gameName: contentValue,
      });
      useAppStore.setState({
        emulatorMappings: new Map([[contentKey, mapping]]),
        settings: {
          ...useAppStore.getState().settings,
          emulatorDetection: true,
          emulatorContentLookup: false,
          rememberLaunchPaths: true,
          ignoredEmulatorIds: [],
        },
      });
      let running = true;
      invokeMock.mockImplementation(async (command: string) => {
        if (command === "verify_emulator_content_paths")
          return disc ? [{ path: disc, status: "ok" }] : [];
        if (command !== "scan_processes") return undefined;
        return [
          {
            exeName,
            emulatorId,
            exePath: "C:/Emulators/" + exeName,
            pid: 7200,
            startedAtUnix: 10,
            commandLine: disc ? [disc] : [],
            windowTitle: running ? title : null,
            openFiles: running && disc ? [disc] : [],
          },
        ];
      });
      await scanProcessesNow();
      if (disc) {
        expect(
          useAppStore.getState().emulatorAutoLaunchTargets.get(contentKey),
        ).toMatchObject({ filePath: disc });
      }
      const emulator = expect.objectContaining({ emulatorId, contentKey });
      expect(useAppStore.getState().activeSessions).toEqual([
        expect.objectContaining({ gameId: 42, emulator }),
      ]);
      expect(useAppStore.getState().exeCache.has(exeName.toLowerCase())).toBe(
        false,
      );
      vi.setSystemTime(new Date("2026-12-10T12:03:00Z"));
      running = false;
      await scanProcessesNow();
      await scanProcessesNow();
      await scanProcessesNow();
      expect(useAppStore.getState().activeSessions).toEqual([]);
      expect(useAppStore.getState().recentSessions).toEqual([
        expect.objectContaining({ gameId: 42, durationSeconds: 180, emulator }),
      ]);
    } finally {
      vi.useRealTimers();
    }
  },
);

describe("BlueStacks tracking integration", () => {
  const key = "bluestacks:title_id:com.kiloo.subwaysurf";
  type App = { package: string; label: string | null; category: string | null };
  // As the scanner reports them: Subway Surfers with name and category from
  // BlueStacks' app list, the home screen without.
  const subway: App = {
    package: "com.kiloo.subwaysurf",
    label: "Subway Surf",
    category: "Arcade",
  };
  const home: App = {
    package: "com.uncube.launcher3",
    label: null,
    category: null,
  };

  // The tracker keeps a closed emulator's game for one more scan. Two scans
  // without BlueStacks end what the test before left running.
  beforeEach(async () => {
    await scanProcessesNow();
    await scanProcessesNow();
  });

  /** One BlueStacks player; the returned function changes the app in front. */
  function runBlueStacks(first: App | null, emulatorContentLookup = false) {
    useAppStore.setState({
      knownEmulators: new Map(),
      settings: {
        ...useAppStore.getState().settings,
        emulatorDetection: true,
        emulatorContentLookup,
        ignoredEmulatorIds: [],
      },
    });
    let foregroundApp = first;
    invokeMock.mockImplementation(async (command: string) =>
      command === "scan_processes"
        ? [
            {
              exeName: "HD-Player.exe",
              exePath: String.raw`C:\Program Files\BlueStacks_nxt\HD-Player.exe`,
              emulatorId: "bluestacks",
              pid: 29836,
              startedAtUnix: 10,
              commandLine: null,
              windowTitle: null,
              foregroundApp,
            },
          ]
        : undefined,
    );
    return (next: App | null) => {
      foregroundApp = next;
    };
  }

  function mapSubwaySurfers() {
    useAppStore.setState({
      emulatorMappings: new Map([
        [
          key,
          emulatorMapping({
            emulatorId: "bluestacks",
            label: "BlueStacks",
            contentKey: key,
            contentKind: "title_id",
            contentValue: "com.kiloo.subwaysurf",
            display: "Subway Surf",
            gameName: "Subway Surfers",
            detectionSource: "activity_log",
          }),
        ],
      ]),
    });
  }

  it("counts the game in front and stops on the home screen", async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-11-10T21:07:00Z"));
      mapSubwaySurfers();
      const show = runBlueStacks(subway);
      await scanProcessesNow();
      expect(useAppStore.getState().activeSessions).toEqual([
        expect.objectContaining({
          gameId: 42,
          emulator: expect.objectContaining({
            emulatorId: "bluestacks",
            contentKey: key,
          }),
        }),
      ]);
      expect(useAppStore.getState().knownEmulators.has("bluestacks")).toBe(
        true,
      );
      // HD-Player.exe is the emulator, not a game, and nothing to launch yet.
      expect(useAppStore.getState().exeCache.has("hd-player.exe")).toBe(false);
      expect(useAppStore.getState().emulatorAutoBinaries.size).toBe(0);

      vi.setSystemTime(new Date("2026-11-10T21:10:00Z"));
      show(home);
      await scanProcessesNow();
      await scanProcessesNow();
      await scanProcessesNow();
      expect(useAppStore.getState().activeSessions).toEqual([]);
      expect(useAppStore.getState().recentSessions).toEqual([
        expect.objectContaining({
          gameId: 42,
          durationSeconds: 180,
          emulator: expect.objectContaining({ emulatorId: "bluestacks" }),
        }),
      ]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("asks the API with the package and the app's name and tracks the game it finds", async () => {
    runBlueStacks(subway, true);
    const fetchMock = vi.fn(async (input: RequestInfo | URL) =>
      Response.json(
        String(input).endsWith("/api/emulator/resolve")
          ? {
              results: [
                {
                  key,
                  confidence: "probable",
                  game: {
                    id: 77,
                    igdbId: 1,
                    name: "Subway Surfers",
                    source: "igdb",
                    coverUrl: "",
                  },
                },
              ],
            }
          : {},
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    await scanProcessesNow();
    await scanProcessesNow();

    const requests = fetchMock.mock.calls.filter(([url]) =>
      String(url).endsWith("/api/emulator/resolve"),
    );
    expect(requests).toHaveLength(1);
    const [, init] = requests[0] as unknown as [unknown, RequestInit];
    expect(JSON.parse(String(init.body))).toEqual({
      items: [
        {
          key,
          emulatorId: "bluestacks",
          contentKind: "title_id",
          contentValue: "com.kiloo.subwaysurf",
          searchHint: "Subway Surf",
        },
      ],
    });
    expect(useAppStore.getState().activeSessions).toEqual([
      expect.objectContaining({
        gameId: 77,
        emulator: expect.objectContaining({ contentKey: key }),
      }),
    ]);
    expect(useAppStore.getState().emulatorMappings.get(key)).toMatchObject({
      gameName: "Subway Surfers",
      detectionSource: "activity_log",
    });

    // The mapping survives a restart and is valid in a backup.
    persist();
    const record = readSavedState();
    expect(() =>
      validateBackupData(
        {
          emulatorMappings: record.emulatorMappings,
          knownEmulators: record.knownEmulators,
        },
        "backup",
      ),
    ).not.toThrow();
    useAppStore.setState({ emulatorMappings: new Map() });
    hydrate();
    expect(useAppStore.getState().emulatorMappings.get(key)).toMatchObject({
      detectionSource: "activity_log",
    });
  });

  it("says no game is detected while BlueStacks' log names no app", async () => {
    mapSubwaySurfers();
    runBlueStacks(null);
    await scanProcessesNow();
    expect(useAppStore.getState().activeSessions).toEqual([]);
    expect(useAppStore.getState().emulatorObservations).toEqual([
      expect.objectContaining({
        kind: "host-notice",
        emulatorId: "bluestacks",
        reason: "no-signal",
      }),
    ]);
  });
});

describe("persisted library imports", () => {
  it("accepts an Xbox import with unknown provider playtime", () => {
    expect(
      normalizePersistedLibraryImport({
        provider: "xbox",
        externalId: "1234",
        igdbId: 133430,
        gameId: 42,
        source: "igdb",
        name: "Forza Horizon 5",
        coverUrl: "cover",
        importedAt: "2026-09-01T00:00:00.000Z",
        providerSeconds: null,
        lastReadAt: "2026-09-01T00:00:00.000Z",
        linkedExeNames: [],
      }),
    ).toMatchObject({
      provider: "xbox",
      externalId: "1234",
      providerSeconds: null,
    });
  });

  it("restores a source badge for legacy imports with an executable", () => {
    expect(
      normalizePersistedLibraryImport({
        provider: "steam",
        externalId: "1232580",
        igdbId: 131645,
        gameId: 9002,
        source: "igdb",
        name: "Knock on the Coffin Lid",
        coverUrl: "cover",
        importedAt: "2026-08-30T14:56:31.380Z",
        providerSeconds: 6000,
        lastReadAt: "2026-08-30T14:56:31.380Z",
        linkedExeNames: ["Knock.exe"],
      }),
    ).toMatchObject({
      linkedExeNames: ["knock.exe"],
      linkedExeSources: ["igdb"],
    });
  });

  it("hydrates Xbox installs and scoped executable links", () => {
    vi.mocked(localStorage.getItem).mockReturnValue(
      JSON.stringify({
        settings: {
          rememberLaunchPaths: true,
          gameLaunchingEnabled: true,
        },
        awardedMilestones: [],
        autoDetectedGameKeys: [],
        libraryInstalls: [
          {
            provider: "xbox",
            externalId: "1234",
            installPath: String.raw`C:\XboxGames\Example Game\Content`,
            scannedAt: "2026-09-02T00:00:00.000Z",
          },
        ],
        scopedExeLinks: [
          {
            exeName: "Game.exe",
            pathPrefix: String.raw`c:\xboxgames\example game\content`,
            gameId: 42,
            source: "custom",
            igdbId: 133430,
            gameName: "Example Game",
            coverUrl: "cover",
            provider: "xbox",
            externalId: "1234",
            setAt: "2026-09-02T00:00:00.000Z",
          },
        ],
      }),
    );

    hydrate();

    expect([...useAppStore.getState().libraryInstalls.values()]).toEqual([
      expect.objectContaining({ provider: "xbox", externalId: "1234" }),
    ]);
    expect([...useAppStore.getState().scopedExeLinks.values()]).toEqual([
      expect.objectContaining({
        provider: "xbox",
        externalId: "1234",
        exeName: "Game.exe",
      }),
    ]);
  });

  it("repairs an upgraded Xbox suggestion to community-only provenance", () => {
    vi.mocked(localStorage.getItem).mockReturnValue(
      JSON.stringify({
        settings: {
          rememberLaunchPaths: true,
          gameLaunchingEnabled: true,
        },
        awardedMilestones: [],
        autoDetectedGameKeys: [],
        libraryImports: [
          {
            provider: "xbox",
            externalId: "1234",
            igdbId: 133430,
            gameId: 9,
            source: "igdb",
            name: "Example Game",
            coverUrl: "cover",
            importedAt: "2026-09-02T00:00:00.000Z",
            providerSeconds: 0,
            lastReadAt: "2026-09-02T00:00:00.000Z",
            linkedExeNames: ["ExampleGame.exe"],
            linkedExeSources: ["custom"],
          },
        ],
        exeCache: [
          {
            exeName: "ExampleGame.exe",
            state: "matched",
            gameId: 42,
            igdbId: 133430,
            gameName: "Example Game",
            coverUrl: "cover",
            source: "community",
            lastCheckedAt: "2026-09-02T00:00:00.000Z",
            communitySuggestionId: 42,
            communitySuggestionVerified: true,
            communitySuggestionStatus: "verified",
          },
        ],
      }),
    );

    hydrate();

    const state = useAppStore.getState();
    expect(state.exeCache.get("examplegame.exe")).toMatchObject({
      source: "community",
      identifierSource: "community",
    });
    expect(state.libraryImports.get("xbox:1234")?.linkedExeSources).toEqual([
      "community",
    ]);
    expect(state.scopedExeLinks.size).toBe(0);
  });
});
describe("Steam AppID executable decisions", () => {
  it("uses Knock.exe from the resolved Steam game without a picker query", () => {
    const commit = buildLibraryImportCommit({
      scanned: {
        externalId: "1232580",
        name: "Knock on the Coffin Lid",
        playtimeSeconds: 6_000,
        installed: false,
        executables: [],
      },
      resolved: {
        key: "steam:1232580",
        status: "resolved",
        game: {
          id: 9002,
          igdbId: 131645,
          name: "Knock on the Coffin Lid",
          coverUrl: "cover",
          source: "igdb",
        },
        executables: [
          {
            platform: "windows",
            kind: "exe",
            value: "knock.exe",
            provenance: "igdb",
            verified: true,
            ambiguous: true,
          },
        ],
      },
      now: "2026-09-02T00:00:00.000Z",
    });
    const cached = commit?.exeCacheEntries[0];
    expect(cached).toBeDefined();
    if (!cached) return;

    expect(
      resolveCachedProcess(
        { exeName: "Knock.exe", exePath: null },
        new Map([["knock.exe", cached]]),
        new Map(),
        Date.now(),
        30 * 24 * 60 * 60 * 1_000,
      ),
    ).toEqual({
      state: "matched",
      via: "cache",
      game: {
        id: 9002,
        igdbId: 131645,
        name: "Knock on the Coffin Lid",
        coverUrl: "cover",
        source: "igdb",
      },
    });
  });
  it("backfills the local Knock.exe decision for an existing import", () => {
    const imported = normalizePersistedLibraryImport({
      provider: "steam",
      externalId: "1232580",
      igdbId: 131645,
      gameId: 9002,
      source: "igdb",
      name: "Knock on the Coffin Lid",
      coverUrl: "cover",
      importedAt: "2026-08-30T14:56:31.380Z",
      providerSeconds: 6_000,
      lastReadAt: "2026-08-30T14:56:31.380Z",
      linkedExeNames: ["knock.exe"],
    });
    expect(imported).not.toBeNull();
    if (!imported) return;
    const cache = new Map<string, ExeCacheEntry>();

    expect(backfillLibraryExecutableCache(cache, [imported])).toBe(true);
    expect(
      resolveCachedProcess(
        { exeName: "Knock.exe", exePath: null },
        cache,
        new Map(),
        Date.now(),
        30 * 24 * 60 * 60 * 1_000,
      ),
    ).toMatchObject({
      state: "matched",
      via: "cache",
      game: { id: 9002, igdbId: 131645, name: "Knock on the Coffin Lid" },
    });
  });

  it("does not create a global backfill over a scoped library link", () => {
    const imported = normalizePersistedLibraryImport({
      provider: "xbox",
      externalId: "1234",
      igdbId: 133430,
      gameId: 9,
      source: "igdb",
      name: "Example Game",
      coverUrl: "cover",
      importedAt: "2026-09-02T00:00:00.000Z",
      providerSeconds: 0,
      lastReadAt: "2026-09-02T00:00:00.000Z",
      linkedExeNames: ["Game.exe"],
      linkedExeSources: ["custom"],
    });
    expect(imported).not.toBeNull();
    if (!imported) return;
    const cache = new Map<string, ExeCacheEntry>();

    expect(
      backfillLibraryExecutableCache(
        cache,
        [imported],
        [
          {
            exeName: "Game.exe",
            pathPrefix: String.raw`c:\xboxgames\example game\content`,
            gameId: 42,
            source: "community",
            identifierSource: "community",
            igdbId: 133430,
            gameName: "Example Game",
            coverUrl: "cover",
            provider: "xbox",
            externalId: "1234",
            setAt: "2026-09-02T00:00:00.000Z",
          },
        ],
      ),
    ).toBe(false);
    expect(cache.size).toBe(0);
  });
});

describe("provider-scoped library cleanup", () => {
  const imported = (
    provider: LibraryImportEntry["provider"],
    externalId: string,
    gameId: number,
    exeName: string,
  ): LibraryImportEntry => ({
    provider,
    externalId,
    igdbId: gameId + 1_000,
    gameId,
    source: "igdb",
    name: `${provider} game`,
    coverUrl: "cover",
    importedAt: "2026-09-02T00:00:00.000Z",
    providerSeconds: 3_600,
    lastReadAt: "2026-09-02T00:00:00.000Z",
    linkedExeNames: [exeName],
    linkedExeSources: ["igdb"],
  });

  it("forgets one provider without removing the other or recorded sessions", () => {
    const steam = imported("steam", "10", 1, "SteamGame.exe");
    const xbox = imported("xbox", "20", 2, "XboxGame.exe");
    const session: Session = {
      id: 1,
      gameId: 2,
      igdbId: xbox.igdbId,
      gameName: xbox.name,
      source: "igdb",
      exeName: "XboxGame.exe",
      startedAt: "2026-09-02T00:00:00.000Z",
      endedAt: "2026-09-02T01:00:00.000Z",
      durationSeconds: 3_600,
    };
    useAppStore.setState({
      libraryImports: new Map([
        ["steam:10", steam],
        ["xbox:20", xbox],
      ]),
      libraryInstalls: new Map([
        [
          "steam:10",
          {
            provider: "steam",
            externalId: "10",
            installPath: String.raw`C:\Steam\SteamGame`,
            scannedAt: "2026-09-02T00:00:00.000Z",
          },
        ],
      ]),
      scopedExeLinks: new Map([
        [
          "steamgame.exe|c:\\steam\\steamgame",
          {
            exeName: "SteamGame.exe",
            pathPrefix: String.raw`c:\steam\steamgame`,
            gameId: steam.gameId,
            source: "igdb",
            identifierSource: "igdb",
            igdbId: steam.igdbId,
            gameName: steam.name,
            coverUrl: steam.coverUrl,
            provider: "steam",
            externalId: steam.externalId,
            setAt: steam.lastReadAt,
          },
        ],
      ]),
      exeCache: new Map([
        [
          "steamgame.exe",
          entry({
            exeName: "SteamGame.exe",
            gameId: steam.gameId,
            igdbId: steam.igdbId,
            source: "igdb",
            libraryProvider: "steam",
            libraryExternalId: steam.externalId,
          }),
        ],
        [
          "xboxgame.exe",
          entry({
            exeName: "XboxGame.exe",
            gameId: xbox.gameId,
            igdbId: xbox.igdbId,
            source: "igdb",
            libraryProvider: "xbox",
            libraryExternalId: xbox.externalId,
          }),
        ],
      ]),
      launchTargets: new Map([
        [
          "steamgame.exe",
          {
            exeName: "SteamGame.exe",
            path: String.raw`C:\Steam\SteamGame\SteamGame.exe`,
            owner: { gameId: steam.gameId, source: "igdb" },
          },
        ],
        [
          "xboxgame.exe",
          {
            exeName: "XboxGame.exe",
            path: String.raw`C:\Xbox\XboxGame.exe`,
            owner: { gameId: xbox.gameId, source: "igdb" },
          },
        ],
      ]),
      recentSessions: [session],
    });

    forgetImportedLibraryData("steam");

    let state = useAppStore.getState();
    expect([...state.libraryImports.keys()]).toEqual(["xbox:20"]);
    expect(state.libraryInstalls.size).toBe(0);
    expect(state.scopedExeLinks.size).toBe(0);
    expect([...state.exeCache.keys()]).toEqual(["xboxgame.exe"]);
    expect([...state.launchTargets.keys()]).toEqual(["xboxgame.exe"]);
    expect(state.recentSessions).toEqual([session]);

    forgetImportedLibraryData("xbox");

    state = useAppStore.getState();
    expect(state.libraryImports.size).toBe(0);
    expect(state.exeCache.size).toBe(0);
    expect(state.launchTargets.size).toBe(0);
    expect(state.recentSessions).toEqual([session]);
  });
});

describe("tracker request deadlines", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("keeps 429 in diagnostics without leaving a raw runtime warning, then retries tracking", async () => {
    useAppStore.setState({
      settings: {
        ...useAppStore.getState().settings,
        apiEndpoint: "https://tracker-warning.example",
      },
    });
    invokeMock.mockResolvedValue([{ exeName: "Game.exe", exePath: null }]);
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(null, { status: 429, headers: { "Retry-After": "20" } }),
      )
      .mockResolvedValueOnce(
        Response.json({
          matches: [
            {
              key: "game.exe",
              game: { id: 42, name: "Game", source: "igdb", coverUrl: "" },
            },
          ],
        }),
      );
    vi.stubGlobal("fetch", fetchMock);
    await scanProcessesNow();
    expect(useAppStore.getState().runtimeError).toBeNull();
    expect(
      useAppStore
        .getState()
        .apiRequestLog.some((item) => item.detail === "429 Too Many Requests"),
    ).toBe(true);
    expect(useAppStore.getState().exeCache.has("game.exe")).toBe(false);
    await vi.advanceTimersByTimeAsync(20_000);
    await scanProcessesNow();
    expect(useAppStore.getState().activeSessions[0]?.gameId).toBe(42);
  });

  function stalledBody(_input: RequestInfo | URL, init?: RequestInit) {
    return Promise.resolve({
      ok: true,
      status: 200,
      statusText: "OK",
      json: () =>
        new Promise((_resolve, reject) => {
          init!.signal!.addEventListener(
            "abort",
            () => reject(init!.signal!.reason),
            { once: true },
          );
        }),
    } as Response);
  }

  it("times out a stalled match lookup body", async () => {
    vi.stubGlobal("fetch", vi.fn(stalledBody));
    const lookup = findGameMatches("Game.exe");
    const assertion = expect(lookup).rejects.toMatchObject({
      name: "TimeoutError",
    });
    await vi.advanceTimersByTimeAsync(8_000);
    await assertion;
    expect(vi.getTimerCount()).toBe(0);
  });

  it("releases the scan queue after a stalled body and tracks the next result", async () => {
    invokeMock.mockResolvedValue([{ exeName: "Game.exe", exePath: null }]);
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockImplementationOnce(stalledBody)
      .mockResolvedValueOnce(
        Response.json({
          matches: [
            {
              key: "game.exe",
              game: { id: 42, name: "Game", source: "igdb", coverUrl: "" },
            },
          ],
        }),
      );
    vi.stubGlobal("fetch", fetchMock);
    const first = scanProcessesNow();
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const queued = scanProcessesNow();
    await vi.advanceTimersByTimeAsync(8_000);
    await Promise.all([first, queued]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(
      invokeMock.mock.calls.filter(([command]) => command === "scan_processes"),
    ).toHaveLength(2);
    expect(useAppStore.getState().activeSessions[0]?.gameId).toBe(42);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("times out a stalled health body and can reconnect on the next check", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockImplementationOnce(stalledBody)
      .mockResolvedValueOnce(Response.json({ ok: true }));
    vi.stubGlobal("fetch", fetchMock);
    const health = checkBackendHealth();
    await vi.advanceTimersByTimeAsync(2_500);
    await health;
    expect(useAppStore.getState().backendHealth).toMatchObject({
      status: "offline",
      detail: "PlayCounter couldn't reach its server in time.",
    });
    await checkBackendHealth();
    expect(useAppStore.getState().backendHealth.status).toBe("online");
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("same-name process instances", () => {
  it.each([true, false])(
    "tracks and ends path-scoped games independently (PIDs available: %s)",
    async (withPids) => {
      const processes = ["One", "Two"].map((folder, index) => ({
        exeName: "Game.exe",
        exePath: `C:\\Games\\${folder}\\Game.exe`,
        ...(withPids ? { pid: 100 + index } : {}),
      }));
      useAppStore.setState({
        scopedExeLinks: new Map(
          ["One", "Two"].map((folder, index) => [
            folder,
            {
              exeName: "Game.exe",
              pathPrefix: `C:\\Games\\${folder}`,
              gameId: 42 + index,
              igdbId: 42 + index,
              gameName: folder,
              source: "igdb" as const,
              coverUrl: "cover",
              provider: "steam" as const,
              externalId: String(index),
              setAt: "2026-09-07T00:00:00.000Z",
            },
          ]),
        ),
      });
      invokeMock.mockImplementation(async (command: string) =>
        command === "scan_processes" ? processes : undefined,
      );

      await scanProcessesNow();
      expect(useProcessScan.getState().processes).toHaveLength(2);
      expect(
        useAppStore
          .getState()
          .activeSessions.map((session) => session.gameId)
          .sort(),
      ).toEqual([42, 43]);
      expect(useAppStore.getState().exeCache.size).toBe(0);
      const secondSession = useAppStore
        .getState()
        .activeSessions.find((session) => session.gameId === 43)!;

      processes.shift();
      await scanProcessesNow();
      expect(useAppStore.getState().activeSessions).toMatchObject([
        { id: secondSession.id, gameId: 43 },
      ]);
    },
  );

  it.each([null, String.raw`C:\Games\Game.exe`])(
    "keeps every PID but queries and counts the game once (path: %s)",
    async (exePath) => {
      const processes = [100, 101].map((pid) => ({
        exeName: "Game.exe",
        exePath,
        pid,
      }));
      invokeMock.mockImplementation(async (command: string) =>
        command === "scan_processes" ? [...processes, processes[0]] : undefined,
      );
      const fetchMock = vi.fn().mockResolvedValue(
        Response.json({
          matches: [
            {
              key: "game.exe",
              game: { id: 42, name: "Game", source: "igdb", coverUrl: "" },
            },
          ],
        }),
      );
      vi.stubGlobal("fetch", fetchMock);

      await scanProcessesNow();
      expect(
        useProcessScan
          .getState()
          .processes.map((process) => process.pid)
          .sort(),
      ).toEqual([100, 101]);
      expect(useAppStore.getState().activeSessions).toHaveLength(1);
      const sessionId = useAppStore.getState().activeSessions[0].id;
      const matchRequests = fetchMock.mock.calls.filter(([url]) =>
        String(url).endsWith("/api/match-processes"),
      );
      expect(matchRequests).toHaveLength(1);
      expect(JSON.parse(matchRequests[0][1].body).processes).toEqual([
        {
          key: "game.exe",
          identifiers: [
            { platform: "windows", kind: "exe", value: "Game.exe" },
          ],
        },
      ]);

      processes.shift();
      await scanProcessesNow();
      expect(useAppStore.getState().activeSessions).toMatchObject([
        { id: sessionId, gameId: 42 },
      ]);
    },
  );
});

describe("install presence wiring", () => {
  it("recovers health from offline even while other API routes are cooling down", async () => {
    const endpoint = "https://health-recovery.example";
    useAppStore.setState({
      settings: { ...useAppStore.getState().settings, apiEndpoint: endpoint },
      backendHealth: {
        status: "offline",
        checkedAt: null,
        detail: "Disconnected",
      },
    });
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(null, { status: 429, headers: { "Retry-After": "20" } }),
      )
      .mockResolvedValue(Response.json({ ok: true }));
    vi.stubGlobal("fetch", fetchMock);
    await rateLimitedFetch(`${endpoint}/api/library/resolve`);
    await checkBackendHealth();
    expect(useAppStore.getState().backendHealth.status).toBe("online");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[1][0])).toBe(`${endpoint}/health`);
  });

  it("restores offline state instead of leaving a throttled health check stuck reconnecting", async () => {
    const health = {
      status: "offline" as const,
      checkedAt: null,
      detail: "Disconnected",
    };
    useAppStore.setState({
      settings: {
        ...useAppStore.getState().settings,
        apiEndpoint: "https://old-health.example",
      },
      backendHealth: health,
    });
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          new Response(null, { status: 429, headers: { "Retry-After": "20" } }),
        ),
    );
    await checkBackendHealth();
    expect(useAppStore.getState().backendHealth).toEqual(health);
  });

  it("does not mark an online backend offline when it is throttling", async () => {
    useAppStore.setState({
      settings: {
        ...useAppStore.getState().settings,
        apiEndpoint: "https://health-throttled.example",
      },
      backendHealth: { status: "online", checkedAt: null, detail: null },
    });
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        new Response(null, { status: 429, headers: { "Retry-After": "20" } }),
      );
    vi.stubGlobal("fetch", fetchMock);
    await checkBackendHealth();
    await checkBackendHealth();
    expect(useAppStore.getState().backendHealth.status).toBe("online");
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  const installUuid = "550e8400-e29b-41d4-a716-446655440000";
  const apiEndpoint = "https://api.playcounter.test";
  it("reports presence after a successful health check and keeps the marker in memory", async () => {
    useAppStore.setState({
      installUuid,
      installPresenceMarker: null,
      settings: { ...useAppStore.getState().settings, apiEndpoint },
    });
    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, _init?: RequestInit) => {
        if (String(input).endsWith("/health")) {
          return {
            ok: true,
            status: 200,
            statusText: "OK",
            json: async () => ({ ok: true }),
          } as Response;
        }
        return { ok: true, status: 204, statusText: "No Content" } as Response;
      },
    );
    vi.stubGlobal("fetch", fetchMock);

    await checkBackendHealth();

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const presenceCall = fetchMock.mock.calls[1];
    expect(String(presenceCall[0])).toBe(`${apiEndpoint}/api/install-presence`);
    expect(JSON.parse(String(presenceCall[1]?.body))).toEqual({
      installUuid,
    });
    expect(useAppStore.getState().installPresenceMarker).toMatchObject({
      endpoint: apiEndpoint,
      installUuid,
      kind: "success",
    });
    expect(globalThis.localStorage.setItem).not.toHaveBeenCalled();
  });

  it("reports again on startup despite a recent persisted heartbeat", async () => {
    // Hydration pins the endpoint to the configured build environment.
    hydrate();
    const startupEndpoint = useAppStore.getState().settings.apiEndpoint;
    vi.mocked(localStorage.getItem).mockReturnValue(
      JSON.stringify({
        installUuid,
        settings: useAppStore.getState().settings,
        installPresenceMarker: {
          endpoint: startupEndpoint,
          installUuid,
          kind: "success",
          sentAt: new Date().toISOString(),
        },
      }),
    );
    hydrate();
    expect(useAppStore.getState().installPresenceMarker).toBeNull();
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => ({
      ok: true,
      status: String(input).endsWith("/health") ? 200 : 204,
      json: async () => ({ ok: true }),
    }));
    vi.stubGlobal("fetch", fetchMock);

    await checkBackendHealth();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[1][0])).toBe(
      `${startupEndpoint}/api/install-presence`,
    );
    persist();
    const saved = JSON.parse(vi.mocked(localStorage.setItem).mock.lastCall![1]);
    expect(saved.installUuid).toBe(installUuid);
    expect(saved).not.toHaveProperty("installPresenceMarker");
  });

  it("renews hourly, retries failed heartbeats, and resumes after a long sleep", async () => {
    vi.useFakeTimers();
    try {
      useAppStore.setState({
        installUuid,
        settings: { ...useAppStore.getState().settings, apiEndpoint },
      });
      let presenceOk = true;
      const presence = vi.fn(async () => ({
        ok: presenceOk,
        status: presenceOk ? 204 : 503,
      }));
      vi.stubGlobal(
        "fetch",
        vi.fn(async (input: RequestInfo | URL) =>
          String(input).endsWith("/health")
            ? { ok: true, json: async () => ({ ok: true }) }
            : presence(),
        ),
      );

      await checkBackendHealth();
      expect(presence).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(
        INSTALL_PRESENCE_SUCCESS_COOLDOWN_MS - 1,
      );
      await checkBackendHealth();
      expect(presence).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1);
      presenceOk = false;
      await checkBackendHealth();
      expect(presence).toHaveBeenCalledTimes(2);
      expect(useAppStore.getState().installPresenceMarker?.kind).toBe("retry");
      expect(useAppStore.getState().backendHealth.status).toBe("online");
      await checkBackendHealth();
      expect(presence).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(INSTALL_PRESENCE_RETRY_COOLDOWN_MS);
      presenceOk = true;
      await checkBackendHealth();
      expect(presence).toHaveBeenCalledTimes(3);
      expect(useAppStore.getState().installPresenceMarker?.kind).toBe(
        "success",
      );
      vi.setSystemTime(Date.now() + 12 * 60 * 60 * 1000);
      await checkBackendHealth();
      expect(presence).toHaveBeenCalledTimes(4);
    } finally {
      vi.useRealTimers();
    }
  });

  it("coalesces concurrent presence requests", async () => {
    useAppStore.setState({
      installUuid,
      settings: { ...useAppStore.getState().settings, apiEndpoint },
    });
    let complete!: (value: { ok: boolean; status: number }) => void;
    const pending = new Promise<{ ok: boolean; status: number }>((resolve) => {
      complete = resolve;
    });
    const presence = vi.fn(() => pending);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) =>
        String(input).endsWith("/health")
          ? { ok: true, json: async () => ({ ok: true }) }
          : presence(),
      ),
    );
    const first = checkBackendHealth();
    const second = checkBackendHealth();
    await vi.waitFor(() => expect(presence).toHaveBeenCalledTimes(1));
    complete({ ok: true, status: 204 });
    await Promise.all([first, second]);
    expect(presence).toHaveBeenCalledTimes(1);
  });

  it("keeps a fresh marker quiet but bypasses it for a changed endpoint", async () => {
    useAppStore.setState({
      installUuid,
      installPresenceMarker: {
        endpoint: apiEndpoint,
        installUuid,
        sentAt: new Date().toISOString(),
        kind: "success",
      },
      settings: { ...useAppStore.getState().settings, apiEndpoint },
    });
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => ({
      ok: true,
      status: String(input).endsWith("/health") ? 200 : 204,
      statusText: "OK",
      json: async () => ({ ok: true }),
    })) as ReturnType<typeof vi.fn>;
    vi.stubGlobal("fetch", fetchMock);

    await checkBackendHealth();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    useAppStore.setState({
      settings: {
        ...useAppStore.getState().settings,
        apiEndpoint: "https://other.playcounter.test",
      },
    });
    await checkBackendHealth();
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(String(fetchMock.mock.calls[2][0])).toBe(
      "https://other.playcounter.test/api/install-presence",
    );
  });
});

describe("game launching", () => {
  const target = {
    exeName: "Game.exe",
    path: String.raw`C:\Games\Game.exe`,
    owner: { gameId: 42, source: "igdb" as const },
  };

  it("accepts a differently-named manual launcher", async () => {
    openMock.mockResolvedValueOnce(String.raw`C:\Games\Launcher.exe`);

    await expect(
      chooseLaunchTarget(["Game.exe"], target.owner),
    ).resolves.toMatchObject({
      exeName: "Launcher.exe",
      path: String.raw`C:\Games\Launcher.exe`,
    });
    expect(useAppStore.getState().launchTargets.size).toBe(0);
    expect(
      useAppStore
        .getState()
        .manualLaunchTargets.get(manualLaunchTargetKey(target.owner)),
    ).toMatchObject({ exeName: "Launcher.exe" });
  });

  it("keeps identical launcher basenames independent between games", async () => {
    const secondOwner = { gameId: 84, source: "igdb" as const };
    openMock
      .mockResolvedValueOnce(String.raw`C:\First\Launcher.exe`)
      .mockResolvedValueOnce(String.raw`D:\Second\Launcher.exe`);

    await chooseLaunchTarget(["Game.exe"], target.owner);
    await chooseLaunchTarget(["OtherGame.exe"], secondOwner);

    expect(useAppStore.getState().manualLaunchTargets.size).toBe(2);
    expect(
      useAppStore
        .getState()
        .manualLaunchTargets.get(manualLaunchTargetKey(target.owner))?.path,
    ).toBe(String.raw`C:\First\Launcher.exe`);
    expect(
      useAppStore
        .getState()
        .manualLaunchTargets.get(manualLaunchTargetKey(secondOwner))?.path,
    ).toBe(String.raw`D:\Second\Launcher.exe`);
  });

  it("replaces and forgets a manual launcher stored under an older alias", async () => {
    const oldOwner = { gameId: -1, source: "custom" as const };
    const aliases = [oldOwner, target.owner];
    useAppStore.getState().setManualLaunchTarget({
      exeName: "OldLauncher.exe",
      path: String.raw`C:\Games\OldLauncher.exe`,
      owner: oldOwner,
    });
    openMock.mockResolvedValueOnce(String.raw`C:\Games\NewLauncher.exe`);

    await chooseLaunchTarget(["Game.exe"], target.owner, aliases);
    const selected = findManualLaunchTarget(
      aliases,
      useAppStore.getState().manualLaunchTargets,
    );
    expect(selected?.path).toBe(String.raw`C:\Games\NewLauncher.exe`);
    expect(
      useAppStore
        .getState()
        .manualLaunchTargets.has(manualLaunchTargetKey(oldOwner)),
    ).toBe(false);

    if (!selected) throw new Error("Expected a manual launcher");
    forgetManualLaunchTarget(selected.owner);
    expect(useAppStore.getState().manualLaunchTargets.size).toBe(0);
  });

  it("invokes the native launcher", async () => {
    const firstTarget = {
      ...target,
      path: String.raw`C:\Games\First.exe`,
    };
    await launchGame(firstTarget);
    expect(invokeMock).toHaveBeenCalledWith("launch_executable", {
      path: firstTarget.path,
    });
  });

  // Each test starts its own path: a started path is held for a while
  // against double starts.
  it("sends the game's startup arguments to the native launcher", async () => {
    const withArguments = { ...target, path: String.raw`C:\Games\Args.exe` };
    await launchGame(withArguments, "-dx11 -nomovie");
    expect(invokeMock).toHaveBeenCalledWith("launch_executable", {
      path: withArguments.path,
      args: "-dx11 -nomovie",
    });
  });

  it("sends no arguments when the field holds only spaces", async () => {
    const blank = { ...target, path: String.raw`C:\Games\Blank.exe` };
    await launchGame(blank, "   ");
    const call = invokeMock.mock.calls.find(
      ([command]) => command === "launch_executable",
    );
    expect(call?.[1]).toEqual({ path: blank.path });
    expect(call?.[1]).not.toHaveProperty("args");
  });

  it("reveals a saved game executable in Explorer", async () => {
    await revealGameExecutable(target);
    expect(invokeMock).toHaveBeenCalledWith("reveal_executable", {
      path: target.path,
    });
  });

  it("launches a Dolphin game with the resolved emulator and content files", async () => {
    const contentKey = "dolphin:rom:the sims 2.rvz";
    const mapping = emulatorMapping({
      contentKey,
      emulatorId: "dolphin",
      label: "Dolphin",
      contentKind: "rom",
      contentValue: "the sims 2.rvz",
      display: "The Sims 2.rvz",
    });
    const binary = {
      emulatorId: "dolphin",
      exePath: String.raw`C:\Emulators\Dolphin.exe`,
      setAt: "2026-08-24T00:00:00.000Z",
    };
    const content = {
      emulatorId: "dolphin",
      contentKey,
      filePath: String.raw`D:\Games\The Sims 2.rvz`,
      setAt: "2026-08-24T00:00:00.000Z",
    };
    useAppStore.setState({
      emulatorMappings: new Map([[contentKey, mapping]]),
      emulatorAutoBinaries: new Map([["dolphin", binary]]),
      emulatorAutoLaunchTargets: new Map([[contentKey, content]]),
    });
    invokeMock.mockResolvedValueOnce({ kind: "spawned" });

    await expect(launchEmulatorGame(mapping)).resolves.toEqual({
      kind: "spawned",
    });
    expect(invokeMock).toHaveBeenCalledWith("launch_emulator_content", {
      request: {
        emulatorId: "dolphin",
        exePath: binary.exePath,
        contentPath: content.filePath,
      },
    });
  });

  describe("starting an emulator game directly", () => {
    const binary = {
      emulatorId: "dolphin",
      exePath: String.raw`C:\Emulators\Dolphin.exe`,
      setAt: "2026-08-24T00:00:00.000Z",
    };
    const pickedFile = String.raw`D:\Games\The Sims 2.rvz`;

    function configureDolphin() {
      useAppStore.setState({
        emulatorAutoBinaries: new Map([["dolphin", binary]]),
      });
    }

    function configureMappedDolphinGame() {
      const contentKey = "dolphin:rom:other-game.rvz";
      const mapping = emulatorMapping({
        contentKey,
        emulatorId: "dolphin",
        label: "Dolphin",
        contentKind: "rom",
        contentValue: "other-game.rvz",
        display: "Other Game.rvz",
      });
      useAppStore.setState({
        emulatorAutoBinaries: new Map([["dolphin", binary]]),
        emulatorAutoLaunchTargets: new Map([
          [
            contentKey,
            {
              emulatorId: "dolphin",
              contentKey,
              filePath: String.raw`D:\Games\Other Game.rvz`,
              setAt: "2026-08-24T00:00:00.000Z",
            },
          ],
        ]),
      });
      return mapping;
    }

    it("returns busy before opening the picker when the emulator is guarded", async () => {
      const mapping = configureMappedDolphinGame();
      let finishLaunch!: (outcome: {
        kind: "hostRunning";
        instanceCount: number;
      }) => void;
      invokeMock.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finishLaunch = resolve;
          }),
      );

      const first = launchEmulatorGame(mapping);
      await expect(startEmulatorGame("dolphin")).resolves.toEqual({
        kind: "busy",
      });
      expect(openMock).not.toHaveBeenCalled();

      finishLaunch({ kind: "hostRunning", instanceCount: 1 });
      await first;
    });

    it("requires direct launching to be enabled", async () => {
      useAppStore.getState().setLauncherSetting("gameLaunchingEnabled", false);

      await expect(startEmulatorGame("dolphin")).rejects.toThrow("Enable");
      expect(openMock).not.toHaveBeenCalled();
    });

    it("requires the emulator program before opening the picker", async () => {
      await expect(startEmulatorGame("dolphin")).rejects.toThrow(
        "Start Dolphin once so PlayCounter can find its program automatically",
      );
      expect(openMock).not.toHaveBeenCalled();
    });

    it("re-checks the guard after the picker closes", async () => {
      const mapping = configureMappedDolphinGame();
      let concurrentLaunch!: ReturnType<typeof launchEmulatorGame>;
      let finishLaunch!: (outcome: {
        kind: "hostRunning";
        instanceCount: number;
      }) => void;
      invokeMock.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finishLaunch = resolve;
          }),
      );
      openMock.mockImplementationOnce(() => {
        concurrentLaunch = launchEmulatorGame(mapping);
        return Promise.resolve(pickedFile);
      });

      await expect(startEmulatorGame("dolphin")).resolves.toEqual({
        kind: "busy",
      });
      expect(invokeMock).toHaveBeenCalledTimes(1);

      finishLaunch({ kind: "hostRunning", instanceCount: 1 });
      await concurrentLaunch;
    });

    it("rejects an unsupported file type", async () => {
      configureDolphin();
      openMock.mockResolvedValueOnce(String.raw`D:\Games\notes.txt`);

      await expect(startEmulatorGame("dolphin")).rejects.toThrow(
        "Pick a supported Dolphin game file",
      );
      expect(invokeMock).not.toHaveBeenCalledWith(
        "launch_emulator_content",
        expect.anything(),
      );
    });

    it("returns null without launching when the picker is cancelled", async () => {
      configureDolphin();
      openMock.mockResolvedValueOnce(null);

      await expect(startEmulatorGame("dolphin")).resolves.toBeNull();
      expect(invokeMock).not.toHaveBeenCalledWith(
        "launch_emulator_content",
        expect.anything(),
      );
    });

    it("starts a game directly from a picked file", async () => {
      configureDolphin();
      openMock.mockResolvedValueOnce(pickedFile);
      invokeMock.mockResolvedValueOnce({ kind: "spawned" });

      await expect(startEmulatorGame("dolphin")).resolves.toEqual({
        kind: "spawned",
      });
      expect(openMock).toHaveBeenCalledWith({
        multiple: false,
        directory: false,
        filters: [
          {
            name: "Dolphin content",
            extensions: expect.arrayContaining(["rvz", "iso"]),
          },
        ],
      });
      expect(invokeMock).toHaveBeenCalledWith("launch_emulator_content", {
        request: {
          emulatorId: "dolphin",
          exePath: binary.exePath,
          contentPath: pickedFile,
        },
      });
    });

    it("starts a dropped file without opening the picker", async () => {
      configureDolphin();
      invokeMock.mockResolvedValueOnce({ kind: "spawned" });

      await expect(startEmulatorGame("dolphin", pickedFile)).resolves.toEqual({
        kind: "spawned",
      });
      expect(openMock).not.toHaveBeenCalled();
      expect(invokeMock).toHaveBeenCalledWith("launch_emulator_content", {
        request: {
          emulatorId: "dolphin",
          exePath: binary.exePath,
          contentPath: pickedFile,
        },
      });
    });

    it("rejects a dropped file the emulator does not open", async () => {
      configureDolphin();

      await expect(
        startEmulatorGame("dolphin", String.raw`D:\Games\notes.txt`),
      ).rejects.toThrow("Pick a supported Dolphin game file");
      expect(invokeMock).not.toHaveBeenCalledWith(
        "launch_emulator_content",
        expect.anything(),
      );
    });

    it("does not record the picked path in runtime diagnostics", async () => {
      configureDolphin();
      openMock.mockResolvedValueOnce(pickedFile);
      invokeMock.mockResolvedValueOnce({ kind: "spawned" });

      await startEmulatorGame("dolphin");

      const messages = useRuntimeLog
        .getState()
        .entries.map((entry) => entry.message);
      expect(messages.some((message) => message.includes(pickedFile))).toBe(
        false,
      );
      expect(
        messages.some((message) => message.includes("emulator=dolphin")),
      ).toBe(true);
    });

    function configurePickedLaunch(
      emulatorId = "cemu",
      exeName = "Cemu.exe",
      filePath = String.raw`D:\Games\renamed-dump.wua`,
    ) {
      const host = {
        emulatorId,
        exeName,
        exePath: `C:\\Emulators\\${exeName}`,
        pid: 8765,
        startedAtUnix: Math.floor(Date.now() / 1000),
        commandLine: [] as string[],
        windowTitle: null as string | null,
      };
      useAppStore.setState({
        settings: {
          ...useAppStore.getState().settings,
          emulatorDetection: true,
          emulatorContentLookup: false,
          ignoredEmulatorIds: [],
        },
        emulatorAutoBinaries: new Map([
          [
            emulatorId,
            {
              emulatorId,
              exePath: host.exePath,
              setAt: new Date().toISOString(),
            },
          ],
        ]),
      });
      openMock.mockResolvedValueOnce(filePath);
      invokeMock.mockImplementation(async (command: string) => {
        if (command === "launch_emulator_content")
          return { kind: "spawned", pid: 8765 };
        if (command === "scan_processes") return [host];
        return undefined;
      });
      return { host, filePath };
    }

    const cemuTitle =
      "Cemu 2.6 - FPS: 60 [Vulkan] [TitleId: 00050000-101c9500] The Legend of Zelda: Breath of the Wild [EU v208]";
    const cemuKey = "cemu:title_id:00050000101c9500";

    it.each([
      ["cemu", "Cemu.exe", "wua", cemuTitle, cemuKey],
      [
        "project64",
        "Project64.exe",
        "z64",
        "Mario Kart 64 (U) - Project64 3.0.1",
        "project64:rom:mario kart 64 (u)",
      ],
      [
        "snes9x",
        "snes9x-x64.exe",
        "sfc",
        "Super Metroid - Snes9x 1.63",
        "snes9x:rom:super metroid",
      ],
      ["mesen", "Mesen.exe", "nes", "Mesen - Zelda", "mesen:rom:zelda"],
      [
        "rpcs3",
        "rpcs3.exe",
        "iso",
        "FPS: 59.94 | Vulkan | 0.0.38-18000 | Demon's Souls [BLUS30443]",
        "rpcs3:title_id:blus30443",
      ],
      [
        "ppsspp",
        "PPSSPPWindows64.exe",
        "iso",
        "PPSSPP v1.18.1 - ULUS10336 : CRISIS CORE -FINAL FANTASY VII-",
        "ppsspp:title_id:ulus10336",
      ],
      [
        "ryujinx",
        "Ryujinx.exe",
        "nsp",
        "Ryujinx 1.3.2 - Super Mario Odyssey v1.3.0 (0100000000010000) (64-bit)",
        "ryujinx:title_id:0100000000010000",
      ],
      [
        "eden",
        "eden.exe",
        "nsp",
        "Eden | v0.0.4 | msvc-19.44 | Celeste (64-Bit) | AMD",
        "eden:rom:celeste",
      ],
      [
        "yuzu",
        "yuzu.exe",
        "nsp",
        "yuzu 1734 | Celeste (64-bit) | 1.0.0 | AMD",
        "yuzu:rom:celeste",
      ],
      [
        "suyu",
        "suyu.exe",
        "nsp",
        "suyu | v0.0.3-master | Celeste (64-bit) | AMD",
        "suyu:rom:celeste",
      ],
      [
        "azahar",
        "azahar.exe",
        "3ds",
        "Azahar 2126.2 | Pokémon X",
        "azahar:rom:pokémon x",
      ],
      [
        "xenia",
        "xenia_canary.exe",
        "iso",
        "Xenia-canary (canary_experimental@534aeb6 on 2026-10-22) | [4D5307E6 v0.0.0.11] Halo 3 <Vulkan>",
        "xenia:title_id:4d5307e6",
      ],
      [
        "shadps4",
        "shadPS4.exe",
        "zar",
        "shadPS4 v0.12.5 | CUSA00900 - Bloodborne™ <01.09>",
        "shadps4:title_id:cusa00900",
      ],
      [
        "mgba",
        "mGBA.exe",
        "gba",
        "mGBA - POKEMON FIRE (60 fps) - 0.10.5",
        "mgba:rom:pokemon fire",
      ],
    ])(
      "saves the picked %s file after loading even without readable arguments or a database match",
      async (id, exe, extension, title, key) => {
        const { host, filePath } = configurePickedLaunch(
          id,
          exe,
          `D:\\Games\\renamed-dump.${extension}`,
        );
        await startEmulatorGame(id);
        await scanProcessesNow();
        expect(useAppStore.getState().emulatorManualLaunchTargets.size).toBe(0);
        host.windowTitle = title;
        await scanProcessesNow();
        expect(
          useAppStore.getState().emulatorManualLaunchTargets.get(key),
        ).toMatchObject({ filePath, emulatorId: id });
        expect(useAppStore.getState().emulatorLaunchCandidates.size).toBe(0);
        persist();
        const payload = JSON.parse(
          vi.mocked(localStorage.setItem).mock.calls.at(-1)![1],
        );
        expect(payload.emulatorManualLaunchTargets).toContainEqual(
          expect.objectContaining({ contentKey: key, filePath }),
        );
        useAppStore.setState({ emulatorManualLaunchTargets: new Map() });
        vi.mocked(localStorage.getItem).mockReturnValue(
          JSON.stringify(payload),
        );
        hydrate();
        expect(
          useAppStore.getState().emulatorManualLaunchTargets.get(key),
        ).toMatchObject({ filePath });
        expect(
          useRuntimeLog
            .getState()
            .entries.some((entry) => entry.message.includes(filePath)),
        ).toBe(false);
      },
    );

    it.each([
      [
        "vita3k",
        "Vita3K.exe",
        "D:/Vita/ux0/app/PCSE00120/eboot.bin",
        "Persona 4 Golden (PCSE00120)",
        "vita3k:title_id:pcse00120",
      ],
      ["xemu", "xemu.exe", "D:/Xbox/Halo.xiso.iso", null, "xemu:rom:halo"],
      [
        "flycast",
        "flycast.exe",
        "D:/DC/Sonic Adventure.chd",
        "Flycast - Sonic Adventure",
        "flycast:rom:sonic adventure",
      ],
    ])(
      "remembers the installed or mounted game for %s",
      async (id, exe, path, title, key) => {
        const { host, filePath } = configurePickedLaunch(id, exe, path);
        await startEmulatorGame(id);
        Object.assign(host, {
          windowTitle: title,
          openFiles: id === "vita3k" ? undefined : [filePath],
        });
        await scanProcessesNow();
        expect(
          useAppStore.getState().emulatorManualLaunchTargets.get(key),
        ).toMatchObject({
          filePath,
          emulatorId: id,
        });
      },
    );

    it("saves the picked melonDS file once melonDS lists it as its newest ROM", async () => {
      const { host, filePath } = configurePickedLaunch(
        "melonds",
        "melonDS.exe",
        String.raw`D:\Games\Mario Kart DS (USA).nds`,
      );
      await startEmulatorGame("melonds");
      Object.assign(host, {
        windowTitle: "[60/60] melonDS 1.1",
        recentFile: filePath,
      });
      await scanProcessesNow();
      expect(
        useAppStore
          .getState()
          .emulatorManualLaunchTargets.get("melonds:rom:mario kart ds (usa)"),
      ).toMatchObject({ filePath, emulatorId: "melonds" });
    });

    it("uses a picked path only for the first game in the launched process", async () => {
      const { host, filePath } = configurePickedLaunch();
      await startEmulatorGame("cemu");
      host.windowTitle = cemuTitle;
      await scanProcessesNow();
      host.windowTitle = cemuTitle
        .replace("101c9500", "1010ed00")
        .replace(
          "The Legend of Zelda: Breath of the Wild",
          "Super Mario 3D World",
        );
      await scanProcessesNow();
      expect([
        ...useAppStore.getState().emulatorManualLaunchTargets.values(),
      ]).toEqual([expect.objectContaining({ contentKey: cemuKey, filePath })]);
    });

    it.each([
      "wrong process",
      "recycled pid",
      "expired",
      "library cleared",
      "storage disabled",
      "host running",
      "failed",
    ])("does not save a selected file for %s", async (reason) => {
      const { host } = configurePickedLaunch();
      if (reason === "host running")
        invokeMock.mockResolvedValueOnce({
          kind: "hostRunning",
          instanceCount: 1,
        });
      if (reason === "failed")
        invokeMock.mockRejectedValueOnce(new Error("Launch failed"));
      if (reason === "failed")
        await expect(startEmulatorGame("cemu")).rejects.toThrow(
          "Launch failed",
        );
      else await startEmulatorGame("cemu");
      host.windowTitle = cemuTitle;
      if (reason === "wrong process") host.pid += 1;
      if (reason === "recycled pid") host.startedAtUnix += 60;
      if (reason === "library cleared") clearLocalLibrary();
      if (reason === "storage disabled")
        useAppStore.getState().setLauncherSetting("rememberLaunchPaths", false);
      const now = Date.now();
      const clock =
        reason === "expired"
          ? vi.spyOn(Date, "now").mockReturnValue(now + 121_000)
          : undefined;
      try {
        await scanProcessesNow();
        expect(useAppStore.getState().emulatorManualLaunchTargets.size).toBe(0);
      } finally {
        clock?.mockRestore();
      }
    });
  });

  it("stores a manually selected Dolphin game file", async () => {
    const mapping = emulatorMapping({
      contentKey: "dolphin:title_id:g4op69",
      emulatorId: "dolphin",
      label: "Dolphin",
      contentKind: "title_id",
      contentValue: "g4op69",
      display: "The Sims 2: Pets",
    });
    openMock.mockResolvedValueOnce(String.raw`D:\Games\The Sims 2 Pets.rvz`);

    await expect(chooseEmulatorLaunchFile(mapping)).resolves.toMatchObject({
      contentKey: mapping.contentKey,
      emulatorId: "dolphin",
      filePath: String.raw`D:\Games\The Sims 2 Pets.rvz`,
    });
    expect(
      useAppStore
        .getState()
        .emulatorManualLaunchTargets.get(mapping.contentKey),
    ).toMatchObject({ filePath: String.raw`D:\Games\The Sims 2 Pets.rvz` });
  });

  it("requires the launcher feature to be enabled", async () => {
    useAppStore.getState().setLauncherSetting("gameLaunchingEnabled", false);
    await expect(launchGame(target)).rejects.toThrow("Enable");
    expect(invokeMock).not.toHaveBeenCalledWith("launch_executable", {
      path: target.path,
    });
  });

  it("forgets only genuinely missing targets", async () => {
    useAppStore.getState().setLaunchTarget(target);
    invokeMock.mockRejectedValueOnce({ kind: "notFound", message: "Gone" });
    await expect(launchGame(target)).rejects.toMatchObject({
      kind: "notFound",
    });
    expect(useAppStore.getState().launchTargets.has("game.exe")).toBe(false);

    useAppStore.getState().setLaunchTarget(target);
    invokeMock.mockRejectedValueOnce({
      kind: "unreadable",
      message: "Drive unavailable",
    });
    await expect(launchGame(target)).rejects.toMatchObject({
      kind: "unreadable",
    });
    expect(useAppStore.getState().launchTargets.get("game.exe")).toEqual(
      target,
    );

    invokeMock.mockRejectedValueOnce({
      kind: "notAFile",
      message: "Not a program",
    });
    await expect(launchGame(target)).rejects.toMatchObject({
      kind: "notAFile",
    });
    expect(useAppStore.getState().launchTargets.has("game.exe")).toBe(false);
  });

  it("forgets a failed manual launcher without removing the auto target", async () => {
    const manual = {
      ...target,
      exeName: "Launcher.exe",
      path: String.raw`C:\Games\Launcher.exe`,
    };
    useAppStore.getState().setLaunchTarget(target);
    useAppStore.getState().setManualLaunchTarget(manual);
    invokeMock.mockRejectedValueOnce({ kind: "notFound", message: "Gone" });

    await expect(launchGame(manual)).rejects.toMatchObject({
      kind: "notFound",
    });
    expect(useAppStore.getState().manualLaunchTargets.size).toBe(0);
    expect(useAppStore.getState().launchTargets.get("game.exe")).toEqual(
      target,
    );
  });

  it("suppresses concurrent launch requests", async () => {
    const raceTarget = {
      ...target,
      exeName: "Race.exe",
      path: String.raw`C:\Games\Race.exe`,
    };
    let finishLaunch!: () => void;
    invokeMock.mockImplementationOnce(
      () => new Promise<void>((resolve) => (finishLaunch = resolve)),
    );

    const first = launchGame(raceTarget);
    await expect(launchGame(raceTarget)).resolves.toBe("busy");
    expect(invokeMock).toHaveBeenCalledTimes(1);
    finishLaunch();
    await expect(first).resolves.toBe("launched");
  });

  it("captures a resolved process path without churning identical scans", async () => {
    useAppStore.setState({
      exeCache: new Map([["game.exe", entry({ gameId: 42, source: "igdb" })]]),
    });
    invokeMock.mockImplementation(async (command: string) => {
      if (command === "scan_processes") {
        return [
          {
            exeName: "Game.exe",
            exePath: String.raw`C:\Games\Game.exe`,
            pid: 123,
          },
        ];
      }
      return undefined;
    });

    await scanProcessesNow();
    const first = useAppStore.getState().launchTargets.get("game.exe");
    expect(first).toEqual(target);
    await scanProcessesNow();
    expect(useAppStore.getState().launchTargets.get("game.exe")).toBe(first);
  });

  it("learns Dolphin.exe and an exact ISO path while launching is disabled", async () => {
    useAppStore.getState().setLauncherSetting("gameLaunchingEnabled", false);
    const contentKey = "dolphin:rom:the sims 2.rvz";
    useAppStore.setState({
      emulatorMappings: new Map([
        [
          contentKey,
          emulatorMapping({
            contentKey,
            emulatorId: "dolphin",
            label: "Dolphin",
            contentKind: "rom",
            contentValue: "the sims 2.rvz",
            display: "The Sims 2.rvz",
          }),
        ],
      ]),
    });
    const exePath = String.raw`C:\Emulators\Dolphin.exe`;
    const filePath = String.raw`D:\Games\The Sims 2.rvz`;
    invokeMock.mockImplementation(async (command: string) => {
      if (command === "scan_processes") {
        return [
          {
            exeName: "Dolphin.exe",
            exePath,
            pid: 123,
            startedAtUnix: 10,
            emulatorId: "dolphin",
            commandLine: [`--exec=${filePath}`],
            windowTitle: null,
          },
        ];
      }
      if (command === "verify_emulator_content_paths") {
        return [{ path: filePath, status: "ok" }];
      }
      return undefined;
    });

    await scanProcessesNow();

    expect(
      useAppStore.getState().emulatorAutoBinaries.get("dolphin"),
    ).toMatchObject({
      exePath,
    });
    expect(
      useAppStore.getState().emulatorAutoLaunchTargets.get(contentKey),
    ).toMatchObject({ filePath });
    expect(useAppStore.getState().emulatorLaunchCandidates.size).toBe(0);
  });

  it("learns the file opened later in Dolphin without a redundant confirmation", async () => {
    const contentKey = "dolphin:title_id:g4op69";
    useAppStore.setState({
      emulatorMappings: new Map([
        [
          contentKey,
          emulatorMapping({
            contentKey,
            emulatorId: "dolphin",
            label: "Dolphin",
            contentKind: "title_id",
            contentValue: "g4op69",
            display: "The Sims 2: Pets",
          }),
        ],
      ]),
    });
    const filePath = String.raw`D:\Games\The Sims 2 Pets.rvz`;
    let running = true;
    invokeMock.mockImplementation(async (command: string) => {
      if (command === "scan_processes") {
        return running
          ? [
              {
                exeName: "Dolphin.exe",
                exePath: String.raw`C:\Emulators\Dolphin.exe`,
                pid: 123,
                startedAtUnix: 10,
                emulatorId: "dolphin",
                commandLine: [],
                windowTitle:
                  "Dolphin 2606 | JIT64 SC | Vulkan | HLE | The Sims 2: Pets (G4OP69)",
                openFiles: [filePath],
              },
            ]
          : [];
      }
      if (command === "verify_emulator_content_paths") {
        return [{ path: filePath, status: "ok" }];
      }
      return undefined;
    });

    await scanProcessesNow();

    expect(
      useAppStore.getState().emulatorAutoLaunchTargets.get(contentKey),
    ).toMatchObject({ filePath });
    expect(useAppStore.getState().emulatorLaunchCandidates.size).toBe(0);

    running = false;
    await scanProcessesNow();
    expect(
      useAppStore.getState().emulatorAutoLaunchTargets.get(contentKey),
    ).toMatchObject({ filePath });
    expect(useAppStore.getState().emulatorLaunchCandidates.size).toBe(0);
  });

  it("uses the existing mapping while a PlayCounter-launched Dolphin window is still starting", async () => {
    const contentKey = "dolphin:title_id:g4op69";
    const filePath = String.raw`D:\Games\Sims 2, The - Pets (Europe) (En,Fr,De).rvz`;
    const mapping = emulatorMapping({
      contentKey,
      emulatorId: "dolphin",
      label: "Dolphin",
      contentKind: "title_id",
      contentValue: "g4op69",
      display: "The Sims 2: Pets",
      gameName: "The Sims 2: Pets",
    });
    useAppStore.setState({
      emulatorMappings: new Map([[contentKey, mapping]]),
      emulatorAutoLaunchTargets: new Map([
        [
          contentKey,
          {
            contentKey,
            emulatorId: "dolphin",
            filePath,
            setAt: "2026-08-24T00:00:00.000Z",
          },
        ],
      ]),
      emulatorObservations: [
        {
          kind: "content",
          key: "dolphin:rom:sims 2, the - pets (europe) (en,fr,de).rvz",
          emulatorId: "dolphin",
          label: "Dolphin",
          hostExeName: "Dolphin.exe",
          contentKind: "rom",
          contentValue: "sims 2, the - pets (europe) (en,fr,de).rvz",
          display: "Sims 2, The - Pets (Europe) (En,Fr,De).rvz",
          trust: "recognized",
          shareable: true,
          state: "unknown",
          detectedAt: "2026-08-24T00:00:00.000Z",
        },
      ],
    });
    invokeMock.mockImplementation(async (command: string) => {
      if (command === "scan_processes") {
        return [
          {
            exeName: "Dolphin.exe",
            exePath: String.raw`C:\Emulators\Dolphin.exe`,
            pid: 123,
            startedAtUnix: 10,
            emulatorId: "dolphin",
            commandLine: ["--batch", `--exec=${filePath}`],
            windowTitle: null,
            openFiles: [filePath],
          },
        ];
      }
      return undefined;
    });

    await scanProcessesNow();

    expect(useAppStore.getState().emulatorObservations).toEqual([]);
    expect(useAppStore.getState().activeSessions).toHaveLength(1);
    expect(useAppStore.getState().activeSessions[0]).toMatchObject({
      gameName: "The Sims 2: Pets",
      emulator: {
        emulatorId: "dolphin",
        contentKey,
      },
    });
  });

  it("uses the existing mapping while a PlayCounter-launched DOSBox game is still starting", async () => {
    const contentKey = "dosbox:program:doom";
    const filePath = String.raw`D:\Games\Doom\DOOM.EXE`;
    const mapping = emulatorMapping({
      contentKey,
      emulatorId: "dosbox",
      label: "DOSBox",
      contentKind: "program",
      contentValue: "doom",
      display: "DOOM",
      gameName: "Doom",
    });
    useAppStore.setState({
      emulatorMappings: new Map([[contentKey, mapping]]),
      emulatorAutoLaunchTargets: new Map([
        [
          contentKey,
          {
            contentKey,
            emulatorId: "dosbox",
            filePath,
            setAt: "2026-08-24T00:00:00.000Z",
          },
        ],
      ]),
      emulatorObservations: [
        {
          kind: "content",
          key: "dosbox:program:doom.exe",
          emulatorId: "dosbox",
          label: "DOSBox",
          hostExeName: "DOSBox.exe",
          contentKind: "program",
          contentValue: "doom.exe",
          display: "DOOM.EXE",
          trust: "recognized",
          shareable: true,
          state: "unknown",
          detectedAt: "2026-08-24T00:00:00.000Z",
        },
      ],
    });
    invokeMock.mockImplementation(async (command: string) => {
      if (command === "scan_processes") {
        return [
          {
            exeName: "DOSBox.exe",
            exePath: String.raw`C:\Emulators\DOSBox.exe`,
            pid: 123,
            startedAtUnix: 10,
            emulatorId: "dosbox",
            commandLine: [filePath, "-exit"],
            windowTitle: null,
          },
        ];
      }
      return undefined;
    });

    await scanProcessesNow();

    expect(useAppStore.getState().emulatorObservations).toEqual([]);
    expect(useAppStore.getState().activeSessions).toHaveLength(1);
    expect(useAppStore.getState().activeSessions[0]).toMatchObject({
      gameName: "Doom",
      emulator: {
        emulatorId: "dosbox",
        contentKey,
      },
    });
  });

  it("learns a relative DOSBox program from the process working directory", async () => {
    const contentKey = "dosbox:program:wolf3d";
    const workingDirectory = String.raw`C:\Users\phili\Downloads\dosbox\wolf3d`;
    const filePath = `${workingDirectory}\\WOLF3D.EXE`;
    useAppStore.setState({
      emulatorMappings: new Map([
        [
          contentKey,
          emulatorMapping({
            contentKey,
            emulatorId: "dosbox",
            label: "DOSBox",
            contentKind: "program",
            contentValue: "wolf3d",
            display: "WOLF3D",
            gameName: "Wolfenstein 3D",
          }),
        ],
      ]),
    });
    invokeMock.mockImplementation(async (command: string) => {
      if (command === "scan_processes") {
        return [
          {
            exeName: "DOSBox.exe",
            exePath: String.raw`C:\Program Files (x86)\DOSBox-0.74-3\DOSBox.exe`,
            pid: 123,
            startedAtUnix: 10,
            emulatorId: "dosbox",
            commandLine: ["WOLF3D.EXE", "--exit"],
            workingDirectory,
            windowTitle:
              "DOSBox 0.74-3, Cpu speed: max 100% cycles, Frameskip 0, Program: WOLF3D",
          },
        ];
      }
      if (command === "verify_emulator_content_paths") {
        return [{ path: filePath, status: "ok" }];
      }
      return undefined;
    });

    await scanProcessesNow();

    expect(
      useAppStore.getState().emulatorAutoLaunchTargets.get(contentKey),
    ).toMatchObject({ filePath });
    expect(useAppStore.getState().emulatorLaunchCandidates.size).toBe(0);
  });

  it("does not learn executable paths from temporary folders", async () => {
    useAppStore.setState({
      exeCache: new Map([
        ["gg5.exe", entry({ exeName: "gg5.exe", gameId: 42, source: "igdb" })],
      ]),
    });
    invokeMock.mockImplementation(async (command: string) => {
      if (command === "scan_processes") {
        return [
          {
            exeName: "gg5.exe",
            exePath: String.raw`C:\Users\Me\AppData\Local\Temp\extract\gg5.exe`,
            pid: 123,
          },
        ];
      }
      return undefined;
    });

    await scanProcessesNow();
    expect(useAppStore.getState().launchTargets.has("gg5.exe")).toBe(false);
  });

  it("learns executable paths while launching is disabled", async () => {
    useAppStore.getState().setLauncherSetting("gameLaunchingEnabled", false);
    useAppStore.setState({
      exeCache: new Map([["game.exe", entry({ gameId: 42, source: "igdb" })]]),
    });
    invokeMock.mockImplementation(async (command: string) => {
      if (command === "scan_processes") {
        return [
          {
            exeName: "Game.exe",
            exePath: target.path,
            pid: 123,
          },
        ];
      }
      return undefined;
    });

    await scanProcessesNow();
    expect(useAppStore.getState().launchTargets.get("game.exe")).toEqual(
      target,
    );
  });

  it("does not learn executable paths when path storage is disabled", async () => {
    useAppStore.getState().setLauncherSetting("rememberLaunchPaths", false);
    useAppStore.setState({
      exeCache: new Map([["game.exe", entry({ gameId: 42, source: "igdb" })]]),
    });
    invokeMock.mockImplementation(async (command: string) => {
      if (command === "scan_processes") {
        return [
          {
            exeName: "Game.exe",
            exePath: target.path,
            pid: 123,
          },
        ];
      }
      return undefined;
    });

    await scanProcessesNow();
    expect(useAppStore.getState().launchTargets.size).toBe(0);
  });

  it("prunes verified missing targets but keeps inaccessible ones", async () => {
    const inaccessible = {
      ...target,
      exeName: "NetworkGame.exe",
      path: String.raw`Z:\Games\NetworkGame.exe`,
    };
    useAppStore.getState().setLaunchTarget(target);
    useAppStore.getState().setLaunchTarget(inaccessible);
    invokeMock.mockResolvedValueOnce([
      { path: target.path, status: "missing" },
      { path: inaccessible.path, status: "unreadable" },
    ]);

    await expect(verifyLaunchTargets("test")).resolves.toBe(1);
    expect(useAppStore.getState().launchTargets.has("game.exe")).toBe(false);
    expect(useAppStore.getState().launchTargets.get("networkgame.exe")).toEqual(
      inaccessible,
    );
  });

  it("prunes stale manual launchers independently", async () => {
    const manual = {
      ...target,
      exeName: "Launcher.exe",
      path: String.raw`C:\Games\Launcher.exe`,
    };
    useAppStore.getState().setLaunchTarget(target);
    useAppStore.getState().setManualLaunchTarget(manual);
    invokeMock.mockResolvedValueOnce([
      { path: target.path, status: "ok" },
      { path: manual.path, status: "missing" },
    ]);

    await expect(verifyLaunchTargets("manual-test")).resolves.toBe(1);
    expect(useAppStore.getState().manualLaunchTargets.size).toBe(0);
    expect(useAppStore.getState().launchTargets.get("game.exe")).toEqual(
      target,
    );
  });

  it("verifies saved paths while launching is disabled", async () => {
    useAppStore.getState().setLaunchTarget(target);
    useAppStore.getState().setLauncherSetting("gameLaunchingEnabled", false);
    invokeMock.mockResolvedValueOnce([{ path: target.path, status: "ok" }]);

    await expect(verifyLaunchTargets("test-disabled")).resolves.toBe(0);
    expect(invokeMock).toHaveBeenCalledWith("verify_launch_paths", {
      paths: [target.path],
    });
    expect(useAppStore.getState().launchTargets.get("game.exe")).toEqual(
      target,
    );
  });

  it("does not verify paths when path storage is disabled", async () => {
    useAppStore.getState().setLauncherSetting("rememberLaunchPaths", false);
    useAppStore.setState({
      launchTargets: new Map([["game.exe", target]]),
    });

    await expect(verifyLaunchTargets("test-storage-disabled")).resolves.toBe(0);
    expect(invokeMock).not.toHaveBeenCalledWith(
      "verify_launch_paths",
      expect.anything(),
    );
  });

  describe("launcher installs", () => {
    const install = (provider: "steam" | "xbox", externalId: string) => ({
      provider,
      externalId,
      installPath: `D:\\Games\\${externalId}`,
      scannedAt: "2026-09-25T12:00:00.000Z",
    });

    it("forgets uninstalled games and keeps ones it cannot check", async () => {
      useAppStore.getState().setLauncherSetting("gameLaunchingEnabled", true);
      useAppStore.getState().setLibraryInstall(install("steam", "730"));
      useAppStore.getState().setLibraryInstall(install("steam", "440"));
      useAppStore.getState().setLibraryInstall(install("xbox", "123"));
      invokeMock.mockImplementation(async (command: string) =>
        command === "library_verify_installs"
          ? [
              { provider: "steam", externalId: "730", status: "missing" },
              { provider: "steam", externalId: "440", status: "unreadable" },
              { provider: "xbox", externalId: "123", status: "ok" },
            ]
          : [],
      );

      await expect(verifyLaunchTargets("installs")).resolves.toBe(1);
      expect(invokeMock).toHaveBeenCalledWith("library_verify_installs", {
        installs: [
          {
            provider: "steam",
            externalId: "730",
            installPath: String.raw`D:\Games\730`,
          },
          {
            provider: "steam",
            externalId: "440",
            installPath: String.raw`D:\Games\440`,
          },
          {
            provider: "xbox",
            externalId: "123",
            installPath: String.raw`D:\Games\123`,
          },
        ],
      });
      expect([...useAppStore.getState().libraryInstalls.keys()]).toEqual([
        libraryEntryKey("steam", "440"),
        libraryEntryKey("xbox", "123"),
      ]);
    });

    it("leaves installs alone while launching is disabled", async () => {
      useAppStore.getState().setLauncherSetting("gameLaunchingEnabled", false);
      useAppStore.getState().setLibraryInstall(install("steam", "730"));

      await expect(verifyLaunchTargets("installs-disabled")).resolves.toBe(0);
      expect(invokeMock).not.toHaveBeenCalledWith(
        "library_verify_installs",
        expect.anything(),
      );
      expect(useAppStore.getState().libraryInstalls.size).toBe(1);
    });
  });

  it("captures an ambiguous executable for only the selected local game", () => {
    useAppStore.getState().setLauncherSetting("gameLaunchingEnabled", false);
    useAppStore.setState({
      ambiguousMatches: [
        {
          exeName: "Mixtape.exe",
          exePath: String.raw`C:\Games\Mixtape.exe`,
          candidates: [],
          detectedAt: "2026-08-20T10:00:00.000Z",
          endedAt: "2026-08-20T10:01:00.000Z",
        },
      ],
    });

    selectAmbiguousMatch("Mixtape.exe", {
      id: 7,
      name: "Mixtape",
      coverUrl: "cover",
      source: "igdb",
    });

    expect(useAppStore.getState().launchTargets.get("mixtape.exe")).toEqual({
      exeName: "Mixtape.exe",
      path: String.raw`C:\Games\Mixtape.exe`,
      owner: { gameId: 7, source: "igdb" },
    });
  });

  it("does not retain an ambiguous executable when path storage is disabled", () => {
    useAppStore.getState().setLauncherSetting("rememberLaunchPaths", false);
    useAppStore.setState({
      ambiguousMatches: [
        {
          exeName: "Mixtape.exe",
          exePath: String.raw`C:\Games\Mixtape.exe`,
          candidates: [],
          detectedAt: "2026-08-20T10:00:00.000Z",
          endedAt: "2026-08-20T10:01:00.000Z",
        },
      ],
    });

    selectAmbiguousMatch("Mixtape.exe", {
      id: 7,
      name: "Mixtape",
      coverUrl: "cover",
      source: "igdb",
    });

    expect(useAppStore.getState().launchTargets.size).toBe(0);
  });
});

describe("games found in watched folders", () => {
  const found = {
    id: 42,
    igdbId: 42,
    name: "Celeste",
    coverUrl: "",
    source: "igdb" as const,
  };

  it("adds a found game with its launch file, keeping an existing one", () => {
    adoptFolderGame(
      "Celeste.exe",
      String.raw`D:\Games\Celeste\Celeste.exe`,
      found,
    );
    expect(useAppStore.getState().exeCache.get("celeste.exe")).toMatchObject({
      state: "matched",
      gameId: 42,
    });
    expect(useAppStore.getState().launchTargets.get("celeste.exe")?.path).toBe(
      String.raw`D:\Games\Celeste\Celeste.exe`,
    );

    adoptFolderGame("Celeste.exe", String.raw`E:\Copy\Celeste.exe`, found);
    expect(useAppStore.getState().launchTargets.get("celeste.exe")?.path).toBe(
      String.raw`D:\Games\Celeste\Celeste.exe`,
    );
  });

  it("notes an unclear find once, without touching a known file", () => {
    noteFolderExecutable("Tool.exe");
    expect(useAppStore.getState().exeCache.get("tool.exe")?.state).toBe(
      "unmatched",
    );

    adoptFolderGame("Known.exe", String.raw`D:\Games\Known\Known.exe`, found);
    noteFolderExecutable("Known.exe");
    expect(useAppStore.getState().exeCache.get("known.exe")?.state).toBe(
      "matched",
    );
  });
});

describe("local library reset", () => {
  it("clears every library data source and preserves app identity and preferences", () => {
    const settings = useAppStore.getState().settings;
    const completedSession: Session = {
      id: 1,
      gameId: 42,
      gameName: "Doom 3",
      coverUrl: "cover",
      source: "igdb",
      exeName: "Doom3.exe",
      startedAt: "2026-08-20T09:00:00.000Z",
      endedAt: "2026-08-20T10:00:00.000Z",
      durationSeconds: 3600,
    };

    useAppStore.setState({
      installUuid: "install-id",
      settings,
      blacklist: new Set(["ignored.exe"]),
      contributionCounts: {
        suggested: 2,
        verified: 1,
        pending: 0,
        rejected: 1,
      },
      knownEmulators: new Map([
        [
          "dosbox",
          {
            emulatorId: "dosbox",
            label: "DOSBox",
            firstSeenAt: "2026-08-20T09:00:00.000Z",
            lastSeenAt: "2026-08-20T10:00:00.000Z",
            hostExeNames: ["dosbox.exe"],
          },
        ],
      ]),
      exeCache: new Map([["doom3.exe", entry({ gameId: 42, source: "igdb" })]]),
      recentSessions: [completedSession],
      activeSessions: [
        {
          id: 2,
          gameId: 42,
          gameName: "Doom 3",
          coverUrl: "cover",
          source: "igdb",
          exeName: "Doom3.exe",
          startedAt: "2026-08-20T11:00:00.000Z",
          checkpointedAt: "2026-08-20T11:00:00.000Z",
        },
      ],
      ambiguousMatches: [
        {
          exeName: "game.exe",
          exePath: null,
          candidates: [],
          detectedAt: "2026-08-20T11:00:00.000Z",
        },
      ],
      emulatorMappings: new Map([
        ["dosbox:program:doom3.exe", emulatorMapping()],
      ]),
      emulatorObservations: [
        {
          kind: "host-notice",
          key: "dosbox:host",
          emulatorId: "dosbox",
          label: "DOSBox",
          hostExeName: "dosbox.exe",
          reason: "no-signal",
          detectedAt: "2026-08-20T11:00:00.000Z",
        },
      ],
      gameMetadata: new Map([
        [
          "igdb:42",
          {
            id: 42,
            name: "Doom 3",
            coverUrl: "cover",
            source: "igdb",
          },
        ],
      ]),
      archivedSeconds: 7200,
      archivedGameSeconds: { "igdb:42": 7200 },
      playtimeAdjustments: { "igdb:42": 600 },
      autoDetectedGameKeys: ["igdb:42"],
      manualLaunchTargets: new Map([
        [
          "42:igdb",
          {
            exeName: "Launcher.exe",
            path: String.raw`C:\Games\Launcher.exe`,
            owner: { gameId: 42, source: "igdb" },
          },
        ],
      ]),
    });

    expect(clearLocalLibrary()).toEqual({
      matches: 1,
      sessions: 1,
      activeSessions: 1,
      emulatorMappings: 1,
    });

    const state = useAppStore.getState();
    expect(state).toMatchObject({
      installUuid: "install-id",
      settings,
      archivedSeconds: 0,
      archivedGameSeconds: {},
      playtimeAdjustments: {},
      autoDetectedGameKeys: [],
    });
    expect(state.blacklist).toEqual(new Set(["ignored.exe"]));
    expect(state.manualLaunchTargets.size).toBe(0);
    expect(state.contributionCounts).toMatchObject({ verified: 1 });
    expect(state.knownEmulators.has("dosbox")).toBe(true);
    expect(state.exeCache.size).toBe(0);
    expect(state.recentSessions).toEqual([]);
    expect(state.activeSessions).toEqual([]);
    expect(state.ambiguousMatches).toEqual([]);
    expect(state.emulatorMappings.size).toBe(0);
    expect(state.emulatorObservations).toEqual([]);
    expect(state.gameMetadata.size).toBe(0);
    expect(globalThis.localStorage.setItem).toHaveBeenCalled();
  });
});

describe("post-import notification baseline", () => {
  it("records reached achievements without delivering notifications", () => {
    useAppStore.setState({
      recentSessions: [
        {
          id: 1,
          gameId: 7,
          gameName: "Game",
          source: "community",
          exeName: "Game.exe",
          startedAt: "2026-08-09T00:00:00.000Z",
          endedAt: "2026-08-09T10:00:00.000Z",
          durationSeconds: 10 * 3600,
        },
      ],
      milestonesInitializedAt: "2026-08-01T00:00:00.000Z",
      notifications: [],
      toasts: [],
    });

    const delivered = evaluateAndStoreMilestones({
      now: new Date("2026-08-19T00:00:00.000Z"),
      suppressNotifications: true,
    });

    expect(delivered).toEqual([]);
    expect(
      useAppStore.getState().awardedMilestones.map((item) => item.id),
    ).toEqual(expect.arrayContaining(["milestone:total:10"]));
    expect(useAppStore.getState().notifications).toEqual([]);
    expect(useAppStore.getState().toasts).toEqual([]);
  });

  it("baselines contribution transitions and achievements silently", async () => {
    const verified = contribution({
      status: "verified",
      reviewNote: undefined,
      reviewedAt: "2026-08-18T00:00:00.000Z",
    });
    useAppStore.setState({
      installUuid: "550e8400-e29b-41d4-a716-446655440000",
      seenContributionStatus: {},
      contributionCounts: {
        suggested: 0,
        verified: 0,
        pending: 0,
        rejected: 0,
      },
      milestonesInitializedAt: "2026-08-01T00:00:00.000Z",
      suppressContributionNotificationsOnce: true,
      notifications: [],
      toasts: [],
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        status: 200,
        statusText: "OK",
        json: async () => ({
          items: [verified],
          counts: { suggested: 1, verified: 1, pending: 0, rejected: 0 },
        }),
      })),
    );

    await pollContributions("interval");

    const state = useAppStore.getState();
    expect(Object.values(state.seenContributionStatus)).toEqual(["verified"]);
    expect(state.contributionCounts.verified).toBe(1);
    expect(state.suppressContributionNotificationsOnce).toBe(false);
    expect(state.awardedMilestones.map((item) => item.id)).toContain(
      "milestone:verified:1",
    );
    expect(state.notifications).toEqual([]);
    expect(state.toasts).toEqual([]);
  });

  it("keeps the contribution baseline pending while the API is offline", async () => {
    useAppStore.setState({
      installUuid: "550e8400-e29b-41d4-a716-446655440000",
      suppressContributionNotificationsOnce: true,
      backendHealth: {
        status: "offline",
        checkedAt: "2026-08-19T00:00:00.000Z",
        detail: "offline",
      },
    });
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await pollContributions("startup");

    expect(fetchMock).not.toHaveBeenCalled();
    expect(useAppStore.getState().suppressContributionNotificationsOnce).toBe(
      true,
    );
  });
});

// docs/account-facts-plan.md: a signed-in PC's contributions are the
// account's, those of all its PCs.
describe("contributions through the account", () => {
  const installUuid = "550e8400-e29b-41d4-a716-446655440000";
  const counts = (verified: number) => ({
    suggested: verified,
    verified,
    pending: 0,
    rejected: 0,
  });

  function signedIn(answer: () => unknown) {
    const contributions = vi.fn(async () => answer());
    configureAccountRuntime({
      server: { contributions } as unknown as AccountServer,
    });
    setAccountSession({
      accountId: "account-1",
      email: "phil@example.com",
      displayName: "Phil",
      since: "2026-08-25T09:36:36.527Z",
      deviceId: "device-desktop",
      deviceName: "DESKTOP",
    });
    return contributions;
  }

  beforeEach(() => {
    useAppStore.setState({
      installUuid,
      seenContributionStatus: {},
      contributionCounts: counts(0),
      milestonesInitializedAt: "2026-08-01T00:00:00.000Z",
      notifications: [],
      toasts: [],
    });
  });

  afterEach(() => {
    setAccountSession(null);
  });

  /** What the PC told about contributions; milestones aside. */
  const told = () =>
    useAppStore
      .getState()
      .notifications.filter((item) => item.kind.startsWith("suggestion-"));

  it("asks the account, not this install, while the PC is signed in", async () => {
    const contributions = signedIn(() => ({
      items: [contribution({ status: "verified", reviewNote: undefined })],
      counts: counts(7),
      emulator: { items: [], counts: counts(2) },
    }));
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await pollContributions("interval");

    expect(contributions).toHaveBeenCalledOnce();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(useAppStore.getState().contributionCounts.verified).toBe(7);
    expect(useAppStore.getState().emulatorContributionCounts?.verified).toBe(2);
  });

  it("asks this install again once the PC is signed out", async () => {
    const contributions = signedIn(() => ({ items: [], counts: counts(7) }));
    setAccountSession(null);
    const fetchMock = vi.fn(async (_url: string) => ({
      ok: true,
      status: 200,
      statusText: "OK",
      json: async () => ({ items: [], counts: counts(1) }),
    }));
    vi.stubGlobal("fetch", fetchMock);

    await pollContributions("interval");

    expect(contributions).not.toHaveBeenCalled();
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain(
      `/api/community/contributions?installUuid=${installUuid}`,
    );
    expect(useAppStore.getState().contributionCounts.verified).toBe(1);
  });

  it("tells nothing of another PC's contributions this PC never saw, but a change of one it saw", async () => {
    const seenPending = contribution({
      value: "Seen.exe",
      gameId: 7,
      gameName: "Seen",
      status: "pending",
      reviewNote: undefined,
      elsewhere: true,
    });
    signedIn(() => ({
      items: [
        // Approved long ago on the laptop: this PC never saw it.
        contribution({
          value: "Old.exe",
          gameId: 5,
          gameName: "Old",
          status: "verified",
          reviewNote: undefined,
          elsewhere: true,
        }),
        seenPending,
      ],
      counts: counts(1),
    }));
    await pollContributions("interval");
    expect(told()).toEqual([]);

    signedIn(() => ({
      items: [{ ...seenPending, status: "verified" }],
      counts: counts(2),
    }));
    await pollContributions("interval");

    expect(told()).toHaveLength(1);
    expect(JSON.stringify(told())).toContain("Seen");
  });

  it("still tells of this PC's own contribution once it is approved", async () => {
    signedIn(() => ({
      items: [
        contribution({
          value: "Mine.exe",
          gameId: 9,
          gameName: "Mine",
          status: "verified",
          reviewNote: undefined,
        }),
      ],
      counts: counts(1),
    }));

    await pollContributions("interval");

    expect(told()).toHaveLength(1);
  });
});

describe("emulator contribution polling", () => {
  const installUuid = "550e8400-e29b-41d4-a716-446655440000";
  const contentKey = "dosbox:program:doom.exe";
  const mapping: EmulatorMapping = {
    contentKey,
    emulatorId: "dosbox",
    label: "DOSBox",
    contentKind: "program",
    contentValue: "doom.exe",
    display: "DOOM.EXE",
    trust: "recognized",
    decision: "game",
    gameId: 42,
    gameName: "Doom",
    coverUrl: "cover",
    source: "igdb",
    confidence: "user",
    shareable: true,
    share: {
      status: "pending",
      gameId: 42,
      submittedAt: "2026-08-20T10:00:00.000Z",
    },
    decidedAt: "2026-08-20T10:00:00.000Z",
    lastSeenAt: "2026-08-20T10:00:00.000Z",
  };

  it("notifies, reconciles state, and awards the separate ladder", async () => {
    useAppStore.setState({
      installUuid,
      emulatorMappings: new Map([[contentKey, mapping]]),
      milestonesInitializedAt: "2026-08-01T00:00:00.000Z",
    });
    const status = { current: "verified" as "verified" | "rejected" };
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        status: 200,
        statusText: "OK",
        json: async () => ({
          items: [],
          counts: { suggested: 0, verified: 0, pending: 0, rejected: 0 },
          emulator: {
            items: [
              {
                emulatorId: "dosbox",
                contentKind: "program",
                contentValue: "doom.exe",
                gameId: 42,
                gameName: "Doom",
                coverUrl: "cover",
                status: status.current,
                reviewNote:
                  status.current === "rejected" ? "Wrong game" : undefined,
                reviewedAt: "2026-08-21T10:00:00.000Z",
                createdAt: "2026-08-20T10:00:00.000Z",
              },
            ],
            counts: {
              suggested: 1,
              verified: status.current === "verified" ? 1 : 0,
              pending: 0,
              rejected: status.current === "rejected" ? 1 : 0,
            },
          },
        }),
      })),
    );

    await pollContributions("emulator-test");
    let state = useAppStore.getState();
    expect(state.emulatorContributionCounts.verified).toBe(1);
    expect(state.emulatorMappings.get(contentKey)?.share?.status).toBe(
      "verified",
    );
    expect(
      state.notifications.filter((item) => item.kind === "suggestion-verified"),
    ).toHaveLength(1);
    expect(state.awardedMilestones.map((item) => item.id)).toContain(
      "milestone:emulator:1",
    );
    expect(state.awardedMilestones.map((item) => item.id)).not.toContain(
      "milestone:verified:1",
    );

    await pollContributions("emulator-repeat");
    expect(
      useAppStore
        .getState()
        .notifications.filter((item) => item.kind === "suggestion-verified"),
    ).toHaveLength(1);

    status.current = "rejected";
    await pollContributions("emulator-rejected");
    state = useAppStore.getState();
    expect(state.emulatorMappings.get(contentKey)?.share?.status).toBe(
      "rejected",
    );
    expect(
      state.notifications.some((item) => item.kind === "suggestion-rejected"),
    ).toBe(true);
    expect(state.awardedMilestones.map((item) => item.id)).not.toContain(
      "milestone:emulator:1",
    );
  });

  it("preserves emulator state when an older API omits the block", async () => {
    useAppStore.setState({
      installUuid,
      emulatorMappings: new Map([[contentKey, mapping]]),
      emulatorContributionCounts: {
        suggested: 1,
        verified: 1,
        pending: 0,
        rejected: 0,
      },
      awardedMilestones: [
        {
          id: "milestone:emulator:1",
          kind: "milestone-emulator",
          title: "Your first emulator match was approved",
          awardedAt: "2026-08-20T10:00:00.000Z",
        },
      ],
      milestonesInitializedAt: "2026-08-01T00:00:00.000Z",
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        status: 200,
        statusText: "OK",
        json: async () => ({
          items: [],
          counts: { suggested: 0, verified: 0, pending: 0, rejected: 0 },
        }),
      })),
    );

    await pollContributions("legacy-api");

    const state = useAppStore.getState();
    expect(state.emulatorContributionCounts.verified).toBe(1);
    expect(state.emulatorMappings.get(contentKey)?.share?.status).toBe(
      "pending",
    );
    expect(state.awardedMilestones.map((item) => item.id)).toContain(
      "milestone:emulator:1",
    );
  });
});

describe("ignored process suggestions", () => {
  const installUuid = "550e8400-e29b-41d4-a716-446655440000";

  it("user-ignores locally and sends minimal, platform-scoped evidence", async () => {
    const cached = entry({
      exeName: "Service.exe",
      state: "unmatched",
      gameId: undefined,
      gameName: undefined,
    });
    useAppStore.setState({
      installUuid,
      exeCache: new Map([["service.exe", cached]]),
      settings: {
        ...useAppStore.getState().settings,
        autoShareIgnoredProcesses: true,
      },
    });
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => ({
      ok: true,
      status: 200,
      statusText: "OK",
      json: async () => ({ status: "recorded" }),
    }));
    vi.stubGlobal("fetch", fetchMock);

    const outcome = await ignoreDiscoveredProcess("Service.exe");

    expect(outcome).toEqual({
      localBlockApplied: true,
      ignoreFileUpdated: true,
      suggestion: {
        kind: "suggested",
        status: "recorded",
      },
    });
    expect(invokeMock).toHaveBeenCalledWith("set_user_ignored_process", {
      exeName: "Service.exe",
      ignored: true,
    });
    expect(useAppStore.getState().blacklist.has("service.exe")).toBe(true);
    expect(useAppStore.getState().exeCache.has("service.exe")).toBe(false);
    expect(globalThis.localStorage.setItem).toHaveBeenCalled();
    const request = fetchMock.mock.calls.find(([url]) =>
      String(url).endsWith("/api/community/ignored-processes"),
    );
    expect(JSON.parse(String(request?.[1]?.body))).toEqual({
      exeName: "Service.exe",
      platform: "windows",
      installUuid,
    });
  });

  it("only user-ignores locally when automatic sharing is disabled", async () => {
    useAppStore.setState({
      installUuid,
      settings: {
        ...useAppStore.getState().settings,
        autoShareIgnoredProcesses: false,
      },
    });
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await expect(ignoreDiscoveredProcess("Service.exe")).resolves.toEqual({
      localBlockApplied: true,
      ignoreFileUpdated: true,
      suggestion: { kind: "disabled" },
    });
    expect(invokeMock).toHaveBeenCalledWith("set_user_ignored_process", {
      exeName: "Service.exe",
      ignored: true,
    });
    expect(useAppStore.getState().blacklist.has("service.exe")).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("protects matched games and pickers", async () => {
    useAppStore.setState({
      installUuid,
      exeCache: new Map([["game.exe", entry({ source: "igdb" })]]),
    });
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await expect(suggestIgnoredProcess("Game.exe")).resolves.toEqual({
      localBlockApplied: true,
      ignoreFileUpdated: true,
      suggestion: { kind: "not_eligible", reason: "matched_game" },
    });
    expect(fetchMock).not.toHaveBeenCalled();

    useAppStore.setState({
      blacklist: new Set(),
      ambiguousMatches: [
        {
          exeName: "Picker.exe",
          exePath: null,
          candidates: [],
          detectedAt: "2026-08-16T20:00:00.000Z",
        },
      ],
    });
    await expect(suggestIgnoredProcess("Picker.exe")).resolves.toEqual({
      localBlockApplied: true,
      ignoreFileUpdated: true,
      suggestion: { kind: "not_eligible", reason: "ambiguous_picker" },
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("still user-ignores locally when suggestions are unavailable offline", async () => {
    useAppStore.setState({
      installUuid,
      backendHealth: {
        status: "offline",
        checkedAt: "2026-08-16T20:00:00.000Z",
        detail: "unreachable",
      },
    });
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await expect(suggestIgnoredProcess("Service.exe")).resolves.toEqual({
      localBlockApplied: true,
      ignoreFileUpdated: true,
      suggestion: { kind: "skipped", reason: "offline" },
    });
    expect(invokeMock).toHaveBeenCalledWith("set_user_ignored_process", {
      exeName: "Service.exe",
      ignored: true,
    });
    expect(useAppStore.getState().blacklist.has("service.exe")).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("keeps the local user-ignore when submitting the suggestion fails", async () => {
    useAppStore.setState({ installUuid });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: false,
        status: 404,
        statusText: "Not Found",
      })),
    );

    await expect(suggestIgnoredProcess("Service.exe")).resolves.toEqual({
      localBlockApplied: true,
      ignoreFileUpdated: true,
      suggestion: { kind: "failed" },
    });
    expect(useAppStore.getState().blacklist.has("service.exe")).toBe(true);
    expect(invokeMock).toHaveBeenCalledWith("set_user_ignored_process", {
      exeName: "Service.exe",
      ignored: true,
    });
  });

  it("still submits the suggestion when the user ignore file cannot be updated", async () => {
    useAppStore.setState({ installUuid });
    invokeMock.mockImplementation(async (command: string) => {
      if (command === "set_user_ignored_process") throw new Error("locked");
      if (command === "scan_processes") return [];
      return undefined;
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        status: 200,
        statusText: "OK",
        json: async () => ({ status: "recorded" }),
      })),
    );

    await expect(suggestIgnoredProcess("Service.exe")).resolves.toEqual({
      localBlockApplied: true,
      ignoreFileUpdated: false,
      suggestion: {
        kind: "suggested",
        status: "recorded",
      },
    });
    expect(useAppStore.getState().blacklist.has("service.exe")).toBe(true);
  });

  it("shares one in-flight request between concurrent callers", async () => {
    useAppStore.setState({ installUuid });
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const fetchMock = vi.fn(async () => {
      await gate;
      return {
        ok: true,
        status: 200,
        statusText: "OK",
        json: async () => ({ status: "recorded" }),
      };
    });
    vi.stubGlobal("fetch", fetchMock);

    const first = suggestIgnoredProcess("Service.exe");
    const second = suggestIgnoredProcess("Service.exe");
    release();
    const [left, right] = await Promise.all([first, second]);
    expect(left).toEqual(right);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("negative match reports", () => {
  const installUuid = "550e8400-e29b-41d4-a716-446655440000";
  const activeSession = {
    id: 10,
    gameId: 42,
    gameName: "Wrong game",
    exeName: "WrongGame.exe",
    coverUrl: "cover",
    source: "igdb" as const,
    startedAt: "2026-08-09T10:00:00.000Z",
    checkpointedAt: "2026-08-09T10:01:00.000Z",
  };
  const historySession: Session = {
    id: 11,
    gameId: 42,
    gameName: "Wrong game",
    exeName: "WrongGame.exe",
    coverUrl: "cover",
    source: "igdb",
    startedAt: "2026-08-08T10:00:00.000Z",
    endedAt: "2026-08-08T10:01:00.000Z",
    durationSeconds: 60,
  };

  function seedMatchedGame() {
    useAppStore.setState({
      installUuid,
      exeCache: new Map([
        [
          "wronggame.exe",
          entry({
            exeName: "WrongGame.exe",
            gameId: 42,
            gameName: "Wrong game",
            source: "igdb",
          }),
        ],
      ]),
      activeSessions: [activeSession],
      recentSessions: [historySession],
    });
  }

  it("blocks locally, stops the active session, and sends mapped evidence", async () => {
    seedMatchedGame();
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => ({
      ok: true,
      status: 200,
      statusText: "OK",
      json: async () => ({ status: "recorded", flagged: false }),
    }));
    vi.stubGlobal("fetch", fetchMock);

    const outcome = await reportNegativeMatch("WrongGame.exe");

    expect(outcome).toEqual({
      localBlockApplied: true,
      ignoreFileUpdated: true,
      report: "recorded",
    });
    expect(useAppStore.getState().blacklist.has("wronggame.exe")).toBe(true);
    expect(useAppStore.getState().exeCache.has("wronggame.exe")).toBe(false);
    expect(useAppStore.getState().activeSessions).toEqual([]);
    expect(useAppStore.getState().recentSessions).toEqual([historySession]);
    expect(invokeMock).toHaveBeenCalledWith("set_user_ignored_process", {
      exeName: "WrongGame.exe",
      ignored: true,
    });
    const reportRequest = fetchMock.mock.calls.find(([url]) =>
      String(url).endsWith("/api/community/identifier-reports"),
    );
    expect(reportRequest).toBeDefined();
    expect(JSON.parse(String(reportRequest?.[1]?.body))).toEqual({
      exeName: "WrongGame.exe",
      reason: "not_a_game",
      installUuid,
      gameId: 42,
      gameSource: "igdb",
    });
  });

  it.each([true, false])(
    "deletes only confirmed runs of this game's file and persists the rest (report=%s)",
    async (report) => {
      seedMatchedGame();
      const pc = vi.spyOn(thisPc, "thisPcName").mockReturnValue("DESKTOP");
      try {
        const selected = { ...historySession, id: 12, pc: "desktop" };
        const changed = { ...historySession, id: 13 };
        const keep: Session[] = [
          { ...historySession, id: 14, exeName: "ActualGame.exe" },
          { ...historySession, id: 15, gameId: 55 },
          { ...historySession, id: 16, pc: "Laptop" },
          { ...historySession, id: 17, origin: "manual" },
          { ...historySession, id: 18, origin: "playstation" },
          { ...historySession, id: 19, origin: "iphone" },
        ];
        useAppStore.setState({
          installUuid: null,
          recentSessions: [historySession, selected, changed, ...keep],
          archivedGameSeconds: { "igdb:42": 120 },
        });
        const exe = "WrongGame.exe";
        const history = fileIgnoreHistory(
          useAppStore.getState(),
          activeSession,
          exe,
          thisPc.thisPcName(),
        );
        expect(history?.sessions).toEqual([historySession, selected, changed]);
        keep.push(
          { ...changed, note: "Edited" },
          { ...historySession, id: 20 },
        );
        useAppStore.setState({
          recentSessions: [historySession, selected, ...keep],
        });
        if (report) await reportNegativeMatch(exe, [], history);
        else await ignoreTrackedProcessLocally(exe, null, history);

        const state = useAppStore.getState();
        expect(state.blacklist.has("wronggame.exe")).toBe(true);
        expect(state.activeSessions).toEqual([]);
        expect(state.recentSessions).toEqual(keep);
        expect(state.archivedGameSeconds).toEqual({ "igdb:42": 120 });
        expect(readSavedState()).toMatchObject({
          sessions: keep.map(({ id }) => ({ id })),
        });
      } finally {
        pc.mockRestore();
      }
    },
  );

  it("keeps the local block and report when the ignore-file write fails", async () => {
    seedMatchedGame();
    invokeMock.mockImplementation(async (command: string) => {
      if (command === "set_user_ignored_process") {
        throw new Error("file locked");
      }
      if (command === "scan_processes") {
        return [{ exeName: "WrongGame.exe", exePath: null }];
      }
      return undefined;
    });
    const fetchMock = vi.fn(async (url: string) => {
      if (url.endsWith("/api/community/identifier-reports")) {
        return {
          ok: true,
          status: 200,
          statusText: "OK",
          json: async () => ({ status: "recorded", flagged: false }),
        };
      }
      return {
        ok: true,
        status: 200,
        statusText: "OK",
        json: async () => ({
          matches: [
            {
              key: "wronggame.exe",
              game: {
                id: 42,
                name: "Wrong game",
                coverUrl: "",
                source: "igdb",
              },
            },
          ],
        }),
      };
    });
    vi.stubGlobal("fetch", fetchMock);

    const outcome = await reportNegativeMatch("WrongGame.exe");
    await vi.waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith("scan_processes"),
    );

    expect(outcome).toEqual({
      localBlockApplied: true,
      ignoreFileUpdated: false,
      report: "recorded",
    });
    expect(useAppStore.getState().blacklist.has("wronggame.exe")).toBe(true);
    expect(useAppStore.getState().exeCache.has("wronggame.exe")).toBe(false);
    expect(useAppStore.getState().activeSessions).toEqual([]);
    expect(
      fetchMock.mock.calls.filter(([url]) =>
        String(url).endsWith("/api/match-processes"),
      ),
    ).toHaveLength(0);
  });

  it("dismisses and ignores an uncertain picker without sending a report", async () => {
    useAppStore.setState({
      installUuid,
      ambiguousMatches: [
        {
          exeName: "Game.exe",
          exePath: null,
          candidates: [
            {
              id: 42,
              name: "Possible game",
              coverUrl: "",
              source: "igdb",
            },
          ],
          detectedAt: "2026-08-09T10:00:00.000Z",
        },
      ],
    });
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const outcome = await dismissAmbiguousMatch("Game.exe");
    await vi.waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith("scan_processes"),
    );

    expect(outcome).toEqual({
      localBlockApplied: true,
      ignoreFileUpdated: true,
    });
    expect(useAppStore.getState().ambiguousMatches).toEqual([]);
    expect(useAppStore.getState().blacklist.has("game.exe")).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns flag metadata from a manual match lookup", async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      statusText: "OK",
      json: async () => ({
        matches: [
          {
            key: "game.exe",
            game: null,
            ambiguousGames: [
              {
                id: 42,
                name: "Possible game",
                coverUrl: "",
                source: "igdb",
              },
            ],
            flaggedIdentifier: { reason: "not_a_game" },
          },
        ],
      }),
    }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(findGameMatches("Game.exe")).resolves.toEqual({
      games: [
        {
          id: 42,
          name: "Possible game",
          coverUrl: "",
          source: "igdb",
        },
      ],
      flaggedIdentifier: { reason: "not_a_game" },
    });
  });

  it("returns pending community alternatives so a mistaken correction can be reverted", async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      statusText: "OK",
      json: async () => ({
        matches: [
          {
            key: "palworld.exe",
            game: null,
            pendingCommunityGames: [
              {
                id: 42,
                igdbId: 100,
                name: "Palworld",
                coverUrl: "palworld.jpg",
                source: "community",
              },
              {
                id: 84,
                igdbId: 200,
                name: "Warcraft III",
                coverUrl: "warcraft.jpg",
                source: "community",
              },
            ],
          },
        ],
      }),
    }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(findGameMatches("Palworld.exe")).resolves.toEqual({
      games: [
        {
          id: 42,
          igdbId: 100,
          name: "Palworld",
          coverUrl: "palworld.jpg",
          source: "community",
        },
        {
          id: 84,
          igdbId: 200,
          name: "Warcraft III",
          coverUrl: "warcraft.jpg",
          source: "community",
        },
      ],
      pendingCommunityGameIds: [42, 84],
    });
  });

  it("does not offer the current in-review correction as a community match", async () => {
    useAppStore.setState({
      exeCache: new Map([
        [
          "palworld.exe",
          entry({
            exeName: "Palworld.exe",
            gameId: -123,
            igdbId: 200,
            gameName: "Warcraft III: The Frozen Throne",
            coverUrl: "warcraft.jpg",
            communitySuggestionId: 84,
            communitySuggestionVerified: false,
            communitySuggestionStatus: "pending",
          }),
        ],
      ]),
    });
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      statusText: "OK",
      json: async () => ({
        matches: [
          {
            key: "palworld.exe",
            game: {
              id: 42,
              igdbId: 100,
              name: "Palworld",
              coverUrl: "palworld.jpg",
              source: "community",
            },
            pendingCommunityGames: [
              {
                id: 84,
                igdbId: 200,
                name: "Warcraft III: The Frozen Throne",
                coverUrl: "warcraft.jpg",
                source: "community",
              },
            ],
          },
        ],
      }),
    }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(findGameMatches("Palworld.exe")).resolves.toEqual({
      games: [
        {
          id: 42,
          igdbId: 100,
          name: "Palworld",
          coverUrl: "palworld.jpg",
          source: "community",
        },
      ],
    });
  });

  it("locally switches an in-review correction back to an earlier community candidate", () => {
    useAppStore.setState({
      exeCache: new Map([
        [
          "palworld.exe",
          entry({
            exeName: "Palworld.exe",
            gameId: -123,
            igdbId: 200,
            gameName: "Warcraft III",
            coverUrl: "warcraft.jpg",
            communitySuggestionId: 84,
            communitySuggestionVerified: false,
            communitySuggestionStatus: "pending",
          }),
        ],
      ]),
    });

    suggestTrackedGameToCommunity(
      "Palworld.exe",
      "Palworld",
      "palworld.jpg",
      42,
      false,
      100,
    );

    expect(useAppStore.getState().exeCache.get("palworld.exe")).toMatchObject({
      state: "matched",
      source: "custom",
      igdbId: 100,
      gameName: "Palworld",
      coverUrl: "palworld.jpg",
      communitySuggestionId: 42,
      communitySuggestionVerified: false,
      communitySuggestionStatus: "pending",
      pendingCommunityGame: {
        id: 42,
        igdbId: 100,
        name: "Palworld",
        coverUrl: "palworld.jpg",
        source: "community",
      },
    });
  });
});

describe("game metadata hydration", () => {
  it("does not loop when metadata has no IGDB identity", async () => {
    const session: Session = {
      id: 1,
      gameId: 987654,
      gameName: "Legacy community game",
      coverUrl: "",
      source: "community",
      exeName: "Legacy.exe",
      startedAt: "2026-08-09T00:00:00.000Z",
      endedAt: "2026-08-09T00:02:00.000Z",
      durationSeconds: 120,
    };
    const sessions = [session];
    useAppStore.setState({ recentSessions: sessions });
    vi.stubGlobal("window", globalThis);
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      statusText: "OK",
      json: async () => ({
        games: [
          {
            id: 987654,
            name: "Legacy community game",
            coverUrl: "",
            source: "community",
          },
        ],
      }),
    }));
    vi.stubGlobal("fetch", fetchMock);

    await hydrateGameMetadata([
      { gameId: session.gameId, source: session.source },
    ]);
    await hydrateGameMetadata([
      { gameId: session.gameId, source: session.source },
    ]);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(useAppStore.getState().recentSessions).toBe(sessions);
  });

  it("keeps unchanged persisted session references stable", () => {
    const session: Session = {
      id: 2,
      gameId: 42,
      gameName: "Game",
      coverUrl: "",
      source: "igdb",
      exeName: "Game.exe",
      startedAt: "2026-08-09T00:00:00.000Z",
      endedAt: "2026-08-09T00:02:00.000Z",
      durationSeconds: 120,
    };
    const sessions = [session];
    useAppStore.setState({ recentSessions: sessions });

    persist();

    expect(useAppStore.getState().recentSessions).toBe(sessions);
  });

  it("repairs a cached game corrupted by a reused server id", async () => {
    const reusedGameId = 310031;
    const wrongIgdbId = 378504;
    const wuchangSession: Session = {
      id: 31,
      gameId: reusedGameId,
      igdbId: wrongIgdbId,
      gameName: "Wuchang: Fallen Feathers",
      coverUrl: "wuchang-cover",
      source: "community",
      exeName: "Project_Plague-WinGDK-Shipping.exe",
      startedAt: "2026-08-08T00:00:00.000Z",
      endedAt: "2026-08-08T01:00:00.000Z",
      durationSeconds: 3600,
    };
    useAppStore.setState({
      gameMetadata: new Map([
        [
          `community:${reusedGameId}`,
          {
            id: reusedGameId,
            igdbId: wrongIgdbId,
            name: "Higher or Lower: Spotify Edition",
            coverUrl: "spotify-cover",
            source: "community",
          },
        ],
      ]),
      exeCache: new Map([
        [
          "project_plague-wingdk-shipping.exe",
          entry({
            exeName: "Project_Plague-WinGDK-Shipping.exe",
            gameId: reusedGameId,
            igdbId: wrongIgdbId,
            gameName: "Wuchang: Fallen Feathers",
            coverUrl: "wuchang-cover",
            source: "community",
          }),
        ],
      ]),
      activeSessions: [
        {
          id: wuchangSession.id,
          gameId: wuchangSession.gameId,
          igdbId: wuchangSession.igdbId,
          gameName: wuchangSession.gameName!,
          coverUrl: wuchangSession.coverUrl!,
          source: wuchangSession.source,
          exeName: wuchangSession.exeName,
          startedAt: wuchangSession.startedAt,
          checkpointedAt: wuchangSession.startedAt,
        },
      ],
      recentSessions: [wuchangSession],
    });
    const fetchMock = vi.fn(async (_input: RequestInfo | URL) =>
      Promise.resolve({
        ok: true,
        status: 200,
        statusText: "OK",
        json: async () => ({ games: [] }),
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await hydrateGameMetadata([]);

    const state = useAppStore.getState();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).toContain(`ids=${reusedGameId}`);
    expect(state.gameMetadata.has(`community:${reusedGameId}`)).toBe(false);
    expect(
      state.exeCache.get("project_plague-wingdk-shipping.exe")?.igdbId,
    ).toBeUndefined();
    expect(state.activeSessions[0].igdbId).toBeUndefined();
    expect(state.recentSessions[0].igdbId).toBeUndefined();

    const resolveIgdbId = createGameIdentityResolver(
      state.gameMetadata,
      state.exeCache,
    );
    expect(
      resolvedCanonicalGameKey(state.recentSessions[0], resolveIgdbId),
    ).toBe(`community:${reusedGameId}`);
  });
});

describe("contribution marker repair", () => {
  it("updates a scoped custom link without creating a global basename mapping", () => {
    const key = "game.exe|c:\\steam\\game";
    const repaired = applyContributionMarkers(
      {
        exeCache: new Map(),
        scopedExeLinks: new Map([
          [
            key,
            {
              exeName: "game.exe",
              pathPrefix: "C:\\Steam\\Game",
              gameId: -42,
              igdbId: 123,
              gameName: "Game",
              coverUrl: "cover",
              source: "custom" as const,
              provider: "steam" as const,
              externalId: "10",
              setAt: "2026-08-23T00:00:00.000Z",
              communitySuggestionId: 42,
              communitySuggestionStatus: "pending" as const,
            },
          ],
        ]),
      },
      [contribution({ status: "verified", reviewNote: undefined })],
    );

    expect(repaired.exeCache.size).toBe(0);
    expect(repaired.scopedExeLinks.get(key)).toMatchObject({
      communitySuggestionId: 42,
      communitySuggestionStatus: "verified",
      communitySuggestionVerified: true,
      pathPrefix: "C:\\Steam\\Game",
    });
  });

  it("repairs the sole matching markerless custom game", () => {
    const repaired = applyContributionMarkers(
      new Map([["game.exe", entry()]]),
      [contribution()],
    ).get("game.exe");
    expect(repaired?.communitySuggestionId).toBe(42);
    expect(repaired?.communitySuggestionStatus).toBe("rejected");
    expect(repaired?.communitySuggestionNote).toBe("Wrong game");
  });

  it("does not clobber an existing marker", () => {
    const existing = entry({ communitySuggestionId: 7 });
    const repaired = applyContributionMarkers(
      new Map([["game.exe", existing]]),
      [contribution()],
    ).get("game.exe");
    expect(repaired).toBe(existing);
  });

  it("does not repair a repurposed exe whose game name differs", () => {
    const existing = entry({ gameName: "Different Game" });
    const repaired = applyContributionMarkers(
      new Map([["game.exe", existing]]),
      [contribution()],
    ).get("game.exe");
    expect(repaired).toBe(existing);
  });

  it("does not choose between two viable contributions for one exe", () => {
    const existing = entry();
    const repaired = applyContributionMarkers(
      new Map([["game.exe", existing]]),
      [contribution(), contribution({ gameId: 43 })],
    ).get("game.exe");
    expect(repaired).toBe(existing);
  });
});

describe("imported local link sharing", () => {
  const key = "dots.exe|c:\\steam\\game";
  const link = {
    exeName: "dots.exe",
    pathPrefix: "C:\\Steam\\Game",
    gameId: -42,
    igdbId: 123,
    gameName: "Game",
    coverUrl: "cover",
    source: "custom" as const,
    identifierSource: "custom" as const,
    provider: "steam" as const,
    externalId: "10",
    setAt: "2026-08-23T00:00:00.000Z",
    shareState: "unshared" as const,
  };

  it.each([false, true])(
    "ignores late sharing replies after import cancellation (reject=%s)",
    async (reject) => {
      useAppStore.setState({ scopedExeLinks: new Map([[key, link]]) });
      const controller = new AbortController();
      let finish!: () => void;
      const fetchMock = vi.fn(
        () =>
          new Promise<Response>((resolve, fail) => {
            finish = () =>
              reject
                ? fail(new Error("Late failure"))
                : resolve(
                    new Response(JSON.stringify({ id: 42, verified: true })),
                  );
          }),
      );
      vi.stubGlobal("fetch", fetchMock);
      const pending = submitLocalLinkToCommunity(
        { kind: "scoped", key },
        { origin: "library_import" },
        controller.signal,
      );
      const assertion = expect(pending).rejects.toMatchObject({
        name: "AbortError",
      });
      controller.abort();
      finish();
      await assertion;
      expect(useAppStore.getState().scopedExeLinks.get(key)).toBe(link);
    },
  );

  it("submits the known identity and keeps the resulting marker scoped", async () => {
    const installUuid = "550e8400-e29b-41d4-a716-446655440000";
    useAppStore.setState({
      installUuid,
      scopedExeLinks: new Map([[key, link]]),
      settings: {
        ...useAppStore.getState().settings,
        apiEndpoint: "https://api.playcounter.test",
      },
    });
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, _init?: RequestInit) =>
        Promise.resolve(
          new Response(JSON.stringify({ id: 42, verified: false }), {
            status: 200,
          }),
        ),
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      submitLocalLinkToCommunity({ kind: "scoped", key }),
    ).resolves.toEqual({ kind: "submitted" });

    const state = useAppStore.getState();
    expect(state.exeCache.has("dots.exe")).toBe(false);
    expect(state.scopedExeLinks.get(key)).toMatchObject({
      pathPrefix: link.pathPrefix,
      communitySuggestionId: 42,
      communitySuggestionStatus: "pending",
      shareState: undefined,
    });
    expect(
      JSON.parse(String((fetchMock.mock.calls[0][1] as RequestInit).body)),
    ).toEqual({
      exeName: "dots.exe",
      name: "Game",
      coverUrl: "cover",
      igdbId: 123,
      installUuid,
      origin: "my_games",
    });
  });

  it("applies a previously approved match without creating a Level up marker", async () => {
    useAppStore.setState({
      scopedExeLinks: new Map([[key, link]]),
      settings: {
        ...useAppStore.getState().settings,
        apiEndpoint: "https://api.playcounter.test",
      },
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Promise.resolve(
          new Response(JSON.stringify({ id: 42, verified: true }), {
            status: 200,
          }),
        ),
      ),
    );

    await expect(
      submitLocalLinkToCommunity({ kind: "scoped", key }),
    ).resolves.toEqual({ kind: "already-known" });

    expect(useAppStore.getState().scopedExeLinks.get(key)).toMatchObject({
      gameId: 42,
      igdbId: 123,
      source: "community",
      identifierSource: "community",
      communitySuggestionId: undefined,
      communitySuggestionVerified: undefined,
      communitySuggestionStatus: undefined,
    });
  });

  // A Steam import links War of Dots' Game.exe to its folder as a Custom
  // game. 1.4.0 sent Game.exe for review like any file (pending suggestion
  // #1335), and approving it would have matched every Game.exe to War of
  // Dots. It now goes with the shared-file mark, and approving it only adds
  // a choice (docs/shared-file-suggestions-plan.md).
  it.each(["Game.exe", "javaw.exe"])(
    "sends an imported %s with the shared-file mark and keeps its folder link",
    async (exeName) => {
      const genericKey = `${exeName.toLowerCase()}|c:\\steam\\war of dots`;
      const generic = {
        ...link,
        exeName,
        pathPrefix: "C:\\Steam\\War of Dots",
        gameName: "War of Dots",
      };
      useAppStore.setState({
        scopedExeLinks: new Map([[genericKey, generic]]),
        settings: {
          ...useAppStore.getState().settings,
          apiEndpoint: "https://api.playcounter.test",
        },
      });
      const fetchMock = vi.fn(
        async (_input: RequestInfo | URL, _init?: RequestInit) =>
          Response.json({ id: 42, verified: false }),
      );
      vi.stubGlobal("fetch", fetchMock);

      await expect(
        submitLocalLinkToCommunity({ kind: "scoped", key: genericKey }),
      ).resolves.toEqual({ kind: "submitted" });

      expect(
        JSON.parse(String((fetchMock.mock.calls[0][1] as RequestInit).body)),
      ).toMatchObject({ exeName, name: "War of Dots", sharedFile: true });
      const state = useAppStore.getState();
      expect(state.scopedExeLinks.get(genericKey)).toMatchObject({
        pathPrefix: generic.pathPrefix,
        communitySuggestionId: 42,
      });
      expect(state.exeCache.has(exeName.toLowerCase())).toBe(false);
    },
  );

  it("sends nothing for a Custom game that names no database game", async () => {
    // The server takes a game suggestion only with its IGDB id.
    const unnamed = {
      exeName: "dots.exe",
      state: "matched" as const,
      gameId: -42,
      gameName: "Game",
      coverUrl: "",
      source: "custom" as const,
      identifierSource: "custom" as const,
      lastCheckedAt: "2026-08-23T00:00:00.000Z",
      shareState: "failed" as const,
    };
    useAppStore.setState({ exeCache: new Map([["dots.exe", unnamed]]) });
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      submitLocalLinkToCommunity({ kind: "exe", key: "dots.exe" }),
    ).resolves.toEqual({ kind: "not-applicable" });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(useAppStore.getState().exeCache.get("dots.exe")).toBe(unnamed);
  });

  it("keeps the local link and exposes retry state when submission fails", async () => {
    useAppStore.setState({ scopedExeLinks: new Map([[key, link]]) });
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));

    await expect(
      submitLocalLinkToCommunity({ kind: "scoped", key }),
    ).resolves.toEqual({ kind: "failed", error: "offline" });

    expect(useAppStore.getState().scopedExeLinks.get(key)).toMatchObject({
      gameId: -42,
      igdbId: 123,
      shareState: "failed",
    });
  });

  it("converts an approved scoped suggestion to its community game", () => {
    const scopedKey = "dots.exe|c:\\steam\\game";
    useAppStore.setState({
      scopedExeLinks: new Map([
        [
          scopedKey,
          {
            ...link,
            communitySuggestionId: 42,
            communitySuggestionVerified: true,
            communitySuggestionStatus: "verified" as const,
          },
        ],
      ]),
      libraryImports: new Map([
        [
          "steam:10",
          {
            provider: "steam" as const,
            externalId: "10",
            igdbId: 123,
            gameId: 9,
            source: "igdb" as const,
            name: "Game",
            coverUrl: "cover",
            importedAt: "2026-08-23T00:00:00.000Z",
            providerSeconds: 0,
            lastReadAt: "2026-08-23T00:00:00.000Z",
            linkedExeNames: ["Dots.exe"],
            linkedExeSources: ["custom" as const],
          },
        ],
      ]),
    });

    convertLocalSuggestionToCommunity("Dots.exe");

    expect(useAppStore.getState().scopedExeLinks.get(scopedKey)).toMatchObject({
      gameId: 42,
      source: "community",
      identifierSource: "community",
      communitySuggestionId: 42,
      communitySuggestionVerified: true,
    });
    expect(
      useAppStore.getState().libraryImports.get("steam:10")?.linkedExeSources,
    ).toEqual(["community"]);
  });
});

describe("rejected contribution reconciliation", () => {
  it("retains contribution markers and does not replay approval after a server merge", async () => {
    const verified = contribution({
      gameId: 33,
      mergedFromGameIds: [467],
      status: "verified",
    });
    const seenKey = `windows:exe:${verified.value.toLowerCase()}:467`;
    useAppStore.setState({
      installUuid: "550e8400-e29b-41d4-a716-446655440000",
      seenContributionStatus: { [seenKey]: "verified" },
      contributionCounts: {
        suggested: 1,
        verified: 1,
        pending: 0,
        rejected: 0,
      },
      exeCache: new Map([
        [
          verified.value.toLowerCase(),
          entry({
            communitySuggestionId: 467,
            communitySuggestionStatus: "verified",
            communitySuggestionVerified: true,
          }),
        ],
      ]),
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        status: 200,
        statusText: "OK",
        json: async () => ({
          items: [verified],
          counts: { suggested: 1, verified: 1, pending: 0, rejected: 0 },
        }),
      })),
    );
    await pollContributions("after community merge");
    expect(
      useAppStore.getState().exeCache.get(verified.value.toLowerCase()),
    ).toMatchObject({
      communitySuggestionId: 33,
      communitySuggestionVerified: true,
      communitySuggestionStatus: "verified",
    });
    expect(
      useAppStore
        .getState()
        .notifications.filter((item) => item.kind === "suggestion-verified"),
    ).toEqual([]);
  });

  it.each([false, true])(
    "does not infer rejection from a missing suggestion (other match: %s)",
    (otherMatch) => {
      const pending = entry({
        communitySuggestionId: 467,
        communitySuggestionVerified: false,
        communitySuggestionStatus: "pending",
      });
      useAppStore.setState({ exeCache: new Map([["game.exe", pending]]) });
      const games: Game[] = otherMatch
        ? [{ id: 33, name: "Game", source: "community", coverUrl: "old-cover" }]
        : [];
      expect(applyCommunitySuggestionOutcome("Game.exe", games, [])).toBe(
        "inconclusive",
      );
      expect(useAppStore.getState().exeCache.get("game.exe")).toBe(pending);
    },
  );

  it("allows a rejected suggestion to become approved", () => {
    useAppStore.setState({
      exeCache: new Map([
        [
          "game.exe",
          entry({
            communitySuggestionId: 42,
            communitySuggestionVerified: false,
            communitySuggestionStatus: "rejected",
            communitySuggestionNote: "Old note",
          }),
        ],
      ]),
    });
    const approved: Game = {
      id: 42,
      igdbId: 12345,
      name: "Game",
      coverUrl: "cover",
      source: "community",
    };
    expect(applyCommunitySuggestionOutcome("Game.exe", [approved], [])).toBe(
      "approved",
    );
    expect(
      useAppStore.getState().exeCache.get("game.exe")
        ?.communitySuggestionStatus,
    ).toBe("verified");
    expect(useAppStore.getState().exeCache.get("game.exe")?.igdbId).toBe(12345);
  });

  it("leaves an already rejected suggestion unchanged when still absent", () => {
    const rejected = entry({
      communitySuggestionId: 42,
      communitySuggestionVerified: false,
      communitySuggestionStatus: "rejected",
      communitySuggestionNote: "Keep this note",
    });
    useAppStore.setState({ exeCache: new Map([["game.exe", rejected]]) });
    expect(applyCommunitySuggestionOutcome("Game.exe", [], [])).toBe(
      "rejected",
    );
    expect(useAppStore.getState().exeCache.get("game.exe")).toBe(rejected);
  });

  it("teaches a legacy pending custom entry its IGDB identity", () => {
    useAppStore.setState({
      exeCache: new Map([
        [
          "game.exe",
          entry({
            communitySuggestionId: 42,
            communitySuggestionStatus: "pending",
          }),
        ],
      ]),
      activeSessions: [
        {
          id: 1,
          gameId: -1,
          gameName: "Game",
          exeName: "Game.exe",
          coverUrl: "cover",
          source: "custom",
          startedAt: "2026-08-09T00:00:00.000Z",
          checkpointedAt: "2026-08-09T00:01:00.000Z",
        },
      ],
      recentSessions: [
        {
          id: 2,
          gameId: -1,
          gameName: "Game",
          exeName: "Game.exe",
          source: "custom",
          startedAt: "2026-08-08T00:00:00.000Z",
          endedAt: "2026-08-08T01:00:00.000Z",
          durationSeconds: 3600,
        },
      ],
    });
    const pending: Game = {
      id: 42,
      igdbId: 12345,
      name: "Game",
      coverUrl: "cover",
      source: "community",
    };

    expect(applyCommunitySuggestionOutcome("Game.exe", [], [pending])).toBe(
      "pending",
    );
    expect(useAppStore.getState().exeCache.get("game.exe")?.igdbId).toBe(12345);
    expect(useAppStore.getState().activeSessions[0].igdbId).toBe(12345);
    expect(useAppStore.getState().recentSessions[0].igdbId).toBe(12345);
  });
});

describe("canonical alias actions", () => {
  it("carries identity through a running game match rewrite", () => {
    useAppStore.setState({
      exeCache: new Map([["game.exe", entry({ gameId: 7 })]]),
      activeSessions: [
        {
          id: 1,
          gameId: 7,
          gameName: "Game",
          exeName: "Game.exe",
          coverUrl: "cover",
          source: "custom",
          startedAt: "2026-08-09T00:00:00.000Z",
          checkpointedAt: "2026-08-09T00:01:00.000Z",
        },
      ],
    });

    applyGameMatch("Game.exe", {
      id: 10,
      igdbId: 12345,
      name: "Game",
      coverUrl: "cover",
      source: "igdb",
    });
    expect(useAppStore.getState().activeSessions[0]).toMatchObject({
      gameId: 10,
      igdbId: 12345,
      source: "igdb",
    });
  });

  it("untracks and adjusts all pairs represented by one merged card", () => {
    const aliases = [
      { gameId: 1, source: "igdb" as const },
      { gameId: 7, source: "community" as const },
    ];
    const sessions = aliases
      .map((alias, index) => ({
        id: index + 1,
        gameId: alias.gameId,
        igdbId: 12345,
        gameName: "Game",
        exeName: index === 0 ? "Game.exe" : "GameShipping.exe",
        source: alias.source,
        startedAt: `2026-08-0${index + 1}T00:00:00.000Z`,
        endedAt: `2026-08-0${index + 1}T01:00:00.000Z`,
        durationSeconds: 3600,
      }))
      .reverse();
    useAppStore.setState({
      recentSessions: sessions,
      exeCache: new Map([
        ["game.exe", entry({ gameId: 1, source: "igdb", igdbId: 12345 })],
        [
          "gameshipping.exe",
          entry({
            exeName: "GameShipping.exe",
            gameId: 7,
            source: "community",
            igdbId: 12345,
          }),
        ],
      ]),
    });
    useAppStore.getState().setManualLaunchTarget({
      exeName: "Launcher.exe",
      path: String.raw`C:\Games\Launcher.exe`,
      owner: aliases[1],
    });

    setGamePlaytime({
      gameId: 1,
      igdbId: 12345,
      gameName: "Game",
      coverUrl: "cover",
      source: "igdb",
      exeName: "Game.exe",
      targetSeconds: 3600,
      aliases,
    });
    expect(useAppStore.getState().recentSessions).toEqual(sessions);
    expect(useAppStore.getState().playtimeAdjustments).toEqual({
      "igdb:1": -3600,
    });

    untrackGame(1, "igdb", true, aliases);
    expect(useAppStore.getState().exeCache.size).toBe(0);
    expect(useAppStore.getState().recentSessions).toEqual([]);
    expect(useAppStore.getState().playtimeAdjustments).toEqual({});
    expect(useAppStore.getState().manualLaunchTargets.size).toBe(0);
  });

  it("stores an archive-aware adjustment without inventing a session", () => {
    useAppStore.setState({
      archivedSeconds: 3600,
      archivedGameSeconds: { "community:7": 3600 },
    });

    setGamePlaytime({
      gameId: 7,
      gameName: "Game",
      coverUrl: "cover",
      source: "community",
      exeName: "Game.exe",
      targetSeconds: 1800,
    });

    expect(useAppStore.getState().recentSessions).toEqual([]);
    expect(useAppStore.getState().playtimeAdjustments).toEqual({
      "community:7": -1800,
    });
  });

  it("refuses adjustments while the game is active", () => {
    useAppStore.setState({
      activeSessions: [
        {
          id: 1,
          gameId: 7,
          gameName: "Game",
          coverUrl: "cover",
          exeName: "Game.exe",
          source: "community",
          startedAt: "2026-08-09T00:00:00.000Z",
          checkpointedAt: "2026-08-09T00:01:00.000Z",
        },
      ],
    });

    expect(() =>
      setGamePlaytime({
        gameId: 7,
        gameName: "Game",
        coverUrl: "cover",
        source: "community",
        exeName: "Game.exe",
        targetSeconds: 3600,
      }),
    ).toThrow("Stop the active session");
    expect(useAppStore.getState().playtimeAdjustments).toEqual({});
  });

  it("keeps archived and adjusted time when untracking without history removal", () => {
    useAppStore.setState({
      archivedSeconds: 3600,
      archivedGameSeconds: { "community:7": 3600 },
      playtimeAdjustments: { "community:7": 600 },
      exeCache: new Map([
        ["game.exe", entry({ gameId: 7, source: "community" })],
      ]),
    });

    untrackGame(7, "community", false);

    expect(useAppStore.getState()).toMatchObject({
      archivedSeconds: 3600,
      archivedGameSeconds: { "community:7": 3600 },
      playtimeAdjustments: { "community:7": 600 },
    });
  });

  it("marks a manually logged session without treating it as an adjustment", () => {
    addManualSession({
      gameId: 7,
      gameName: "Game",
      coverUrl: "cover",
      source: "community",
      exeName: "Game.exe",
      durationSeconds: 600,
      endedAt: "2026-08-09T01:00:00.000Z",
    });

    expect(useAppStore.getState().recentSessions[0]).toMatchObject({
      origin: "manual",
      durationSeconds: 600,
    });
    expect(useAppStore.getState().playtimeAdjustments).toEqual({});
  });

  it("clears retained, archived, and adjusted time together", () => {
    useAppStore.setState({
      recentSessions: [
        {
          id: 1,
          gameId: 7,
          source: "community",
          exeName: "Game.exe",
          startedAt: "2026-08-09T00:00:00.000Z",
          endedAt: "2026-08-09T01:00:00.000Z",
          durationSeconds: 3600,
        },
      ],
      archivedSeconds: 1800,
      archivedGameSeconds: { "community:7": 1800 },
      playtimeAdjustments: { "community:7": -900 },
    });

    removeGameHistory(7, [{ gameId: 7, source: "community" }]);

    expect(useAppStore.getState()).toMatchObject({
      recentSessions: [],
      archivedSeconds: 0,
      archivedGameSeconds: {},
      playtimeAdjustments: {},
    });
  });

  it("revokes the only game's playtime achievements when adjusted to zero", () => {
    const awardedAt = "2026-08-09T20:00:00.000Z";
    const playtimeAwards = [
      {
        id: "milestone:total:10",
        kind: "milestone-total" as const,
        title: "You've played 10 hours in total",
        awardedAt,
      },
      {
        id: "milestone:game:community:7:10",
        kind: "milestone-game" as const,
        title: "10 hours played in Game",
        awardedAt,
      },
      {
        id: "milestone:month:2026-08:10",
        kind: "milestone-month" as const,
        title: "10 hours played in August 2026",
        awardedAt,
      },
    ];
    useAppStore.setState({
      recentSessions: [
        {
          id: 1,
          gameId: 7,
          gameName: "Game",
          source: "community",
          exeName: "Game.exe",
          startedAt: "2026-08-09T00:00:00.000Z",
          endedAt: "2026-08-09T20:00:00.000Z",
          durationSeconds: 20 * 3600,
        },
      ],
      awardedMilestones: playtimeAwards,
      milestonesInitializedAt: "2026-08-01T00:00:00.000Z",
      notifications: playtimeAwards.map((award) => ({
        id: award.id,
        kind: award.kind,
        title: award.title,
        createdAt: award.awardedAt,
      })),
      toasts: [],
    });

    setGamePlaytime({
      gameId: 7,
      gameName: "Game",
      coverUrl: "cover",
      source: "community",
      exeName: "Game.exe",
      targetSeconds: 0,
    });

    const state = useAppStore.getState();
    expect(state.awardedMilestones.map((item) => item.id)).toEqual([
      "milestone:month:2026-08:10",
    ]);
    expect(state.notifications.map((item) => item.id)).toEqual([
      "milestone:month:2026-08:10",
    ]);
    expect(state.toasts).toEqual([]);
  });

  it("revokes playtime achievements after deleting all history", () => {
    useAppStore.setState({
      recentSessions: [
        {
          id: 1,
          gameId: 7,
          gameName: "Game",
          source: "community",
          exeName: "Game.exe",
          startedAt: "2026-08-09T00:00:00.000Z",
          endedAt: "2026-08-09T20:00:00.000Z",
          durationSeconds: 20 * 3600,
        },
      ],
      awardedMilestones: [
        {
          id: "milestone:total:10",
          kind: "milestone-total",
          title: "You've played 10 hours in total",
          awardedAt: "2026-08-09T20:00:00.000Z",
        },
        {
          id: "milestone:game:community:7:10",
          kind: "milestone-game",
          title: "10 hours played in Game",
          awardedAt: "2026-08-09T20:00:00.000Z",
        },
      ],
      milestonesInitializedAt: "2026-08-01T00:00:00.000Z",
    });

    removeGameHistory(7, [{ gameId: 7, source: "community" }]);

    expect(useAppStore.getState().awardedMilestones).toEqual([]);
  });

  it("awards achievements immediately for a manually added session", () => {
    useAppStore.setState({
      milestonesInitializedAt: "2026-08-01T00:00:00.000Z",
    });

    addManualSession({
      gameId: 7,
      gameName: "Game",
      coverUrl: "cover",
      source: "community",
      exeName: "Game.exe",
      durationSeconds: 10 * 3600,
      endedAt: "2026-08-09T20:00:00.000Z",
    });

    expect(
      useAppStore.getState().awardedMilestones.map((item) => item.id),
    ).toEqual(
      expect.arrayContaining([
        "milestone:total:10",
        "milestone:game:community:7:10",
      ]),
    );
  });
});

describe("emulator mapping replacement", () => {
  it("moves active and completed sessions for the same content to the new game", async () => {
    const contentKey = "dosbox:program:game.exe";
    const mapping: EmulatorMapping = {
      contentKey,
      emulatorId: "dosbox",
      label: "DOSBox",
      contentKind: "program",
      contentValue: "GAME.EXE",
      display: "GAME.EXE",
      trust: "recognized",
      decision: "game",
      gameId: 1,
      gameName: "Old game",
      coverUrl: "old-cover",
      source: "igdb",
      confidence: "user",
      shareable: true,
      share: {
        status: "pending",
        gameId: 1,
        submittedAt: "2026-08-20T09:00:00.000Z",
      },
      decidedAt: "2026-08-20T09:00:00.000Z",
      lastSeenAt: "2026-08-20T10:00:00.000Z",
    };
    useAppStore.setState({
      emulatorMappings: new Map([[contentKey, mapping]]),
      emulatorObservations: [],
      activeSessions: [
        {
          id: 100,
          gameId: 1,
          gameName: "Old game",
          exeName: "",
          coverUrl: "old-cover",
          source: "igdb",
          startedAt: "2026-08-20T10:00:00.000Z",
          checkpointedAt: "2026-08-20T10:01:00.000Z",
          emulator: {
            emulatorId: "dosbox",
            label: "DOSBox",
            contentKey,
            display: "GAME.EXE",
            trust: "recognized",
          },
        },
      ],
      recentSessions: [
        {
          id: 101,
          gameId: 1,
          gameName: "Old game",
          exeName: "",
          coverUrl: "old-cover",
          source: "igdb",
          startedAt: "2026-08-19T10:00:00.000Z",
          endedAt: "2026-08-19T10:06:00.000Z",
          durationSeconds: 360,
          emulator: {
            emulatorId: "dosbox",
            label: "DOSBox",
            contentKey,
            display: "GAME.EXE",
            trust: "recognized",
          },
        },
        {
          id: 102,
          gameId: 1,
          gameName: "Old game",
          exeName: "",
          coverUrl: "old-cover",
          source: "igdb",
          startedAt: "2026-08-18T10:00:00.000Z",
          endedAt: "2026-08-18T10:03:00.000Z",
          durationSeconds: 180,
          emulator: {
            emulatorId: "dosbox",
            label: "DOSBox",
            contentKey: "dosbox:program:other.exe",
            display: "OTHER.EXE",
            trust: "recognized",
          },
        },
      ],
    });

    await selectEmulatorGame(contentKey, {
      id: 2,
      name: "New game",
      coverUrl: "new-cover",
      source: "igdb",
    });

    const state = useAppStore.getState();
    expect(state.activeSessions).toHaveLength(1);
    expect(state.activeSessions[0]).toMatchObject({
      id: 100,
      gameId: 2,
      gameName: "New game",
      coverUrl: "new-cover",
      startedAt: "2026-08-20T10:00:00.000Z",
      checkpointedAt: "2026-08-20T10:01:00.000Z",
    });
    expect(state.recentSessions[0]).toMatchObject({
      id: 101,
      gameId: 2,
      gameName: "New game",
      durationSeconds: 360,
    });
    expect(state.recentSessions[1]).toMatchObject({
      id: 102,
      gameId: 1,
      gameName: "Old game",
      durationSeconds: 180,
    });
    expect(state.emulatorMappings.get(contentKey)?.gameName).toBe("New game");
    expect(state.emulatorMappings.get(contentKey)?.share).toBeUndefined();
    expect(
      state.emulatorObservations.some((item) => item.key === contentKey),
    ).toBe(false);
  });
});

describe("emulator mapping sharing", () => {
  it("sends only the normalized identity, game id and install id", async () => {
    const contentKey = "dosbox:program:doom3.exe";
    useAppStore.setState({
      installUuid: "550e8400-e29b-41d4-a716-446655440000",
      emulatorMappings: new Map([[contentKey, emulatorMapping()]]),
    });
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, _init?: RequestInit) =>
        new Response(JSON.stringify({ status: "pending" }), { status: 200 }),
    );
    vi.stubGlobal("fetch", fetchMock);

    expect(await shareEmulatorMapping(contentKey)).toMatchObject({
      kind: "shared",
      share: { status: "pending", gameId: 42 },
    });
    const body = JSON.parse(
      String((fetchMock.mock.calls[0][1] as RequestInit).body),
    );
    expect(Object.keys(body).sort()).toEqual([
      "contentKind",
      "contentValue",
      "emulatorId",
      "gameId",
      "installUuid",
    ]);
    expect(body).not.toHaveProperty("display");
    expect(body).toMatchObject({
      emulatorId: "dosbox",
      contentKind: "program",
      contentValue: "doom3.exe",
      gameId: 42,
    });
  });

  it("delivers an already-rejected response through standard notifications", async () => {
    const contentKey = "dosbox:program:doom3.exe";
    useAppStore.setState({
      installUuid: "550e8400-e29b-41d4-a716-446655440000",
      emulatorMappings: new Map([[contentKey, emulatorMapping()]]),
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              status: "rejected",
              reviewNote: "Wrong executable",
            }),
            { status: 200 },
          ),
      ),
    );

    expect(await shareEmulatorMapping(contentKey)).toMatchObject({
      kind: "shared",
      share: { status: "rejected" },
    });
    const state = useAppStore.getState();
    expect(state.notifications).toEqual([
      expect.objectContaining({
        kind: "suggestion-rejected",
        body: expect.stringContaining("Feedback: Wrong executable"),
      }),
    ]);
    expect(state.toasts).toEqual([
      expect.objectContaining({ title: "Doom 3 suggestion not approved" }),
    ]);
  });

  it("does not request sharing for local-only mappings", async () => {
    const contentKey = "dosbox:folder:private";
    useAppStore.setState({
      installUuid: "550e8400-e29b-41d4-a716-446655440000",
      emulatorMappings: new Map([
        [
          contentKey,
          {
            contentKey,
            emulatorId: "dosbox",
            label: "DOSBox",
            contentKind: "folder",
            contentValue: "private",
            display: "Private",
            trust: "recognized",
            decision: "game",
            gameId: 42,
            gameName: "Game",
            source: "igdb",
            confidence: "user",
            shareable: false,
            decidedAt: "2026-08-20T09:00:00.000Z",
            lastSeenAt: "2026-08-20T10:00:00.000Z",
          },
        ],
      ]),
    });
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    expect(await shareEmulatorMapping(contentKey)).toEqual({
      kind: "skipped",
      reason: "not-shareable",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("community suggestion cancellation", () => {
  const installUuid = "550e8400-e29b-41d4-a716-446655440000";

  function pendingEntry(
    exeName: string,
    suggestionId: number,
    gameId = -suggestionId,
  ) {
    return entry({
      exeName,
      gameId,
      gameName: "Pending Game",
      communitySuggestionId: suggestionId,
      communitySuggestionVerified: false,
      communitySuggestionStatus: "pending",
      pendingCommunityGame: {
        id: suggestionId,
        name: "Pending Game",
        coverUrl: "cover",
        source: "community",
      },
    });
  }

  function contributionsResponse(items: Contribution[]) {
    return new Response(
      JSON.stringify({
        items,
        counts: {
          suggested: items.length,
          verified: items.filter((item) => item.status === "verified").length,
          pending: items.filter((item) => item.status === "pending").length,
          rejected: items.filter((item) => item.status === "rejected").length,
        },
      }),
      { status: 200 },
    );
  }

  it("clears only the exact pending marker and preserves local game data", async () => {
    const activeSession = {
      id: 1,
      gameId: -42,
      gameName: "Pending Game",
      exeName: "Mine.exe",
      coverUrl: "cover",
      source: "custom" as const,
      startedAt: "2026-08-23T10:00:00.000Z",
      checkpointedAt: "2026-08-23T10:01:00.000Z",
      communitySuggestionId: 42,
      communitySuggestionStatus: "pending" as const,
    };
    const recentSession: Session = {
      id: 2,
      gameId: -42,
      gameName: "Pending Game",
      exeName: "Mine.exe",
      coverUrl: "cover",
      source: "custom",
      startedAt: "2026-08-22T10:00:00.000Z",
      endedAt: "2026-08-22T11:00:00.000Z",
      durationSeconds: 3600,
      communitySuggestionId: 42,
      communitySuggestionStatus: "pending",
    };
    const sibling = pendingEntry("Sibling.exe", 84, -84);
    useAppStore.setState({
      installUuid,
      exeCache: new Map([
        ["mine.exe", pendingEntry("Mine.exe", 42)],
        ["sibling.exe", sibling],
      ]),
      activeSessions: [activeSession],
      recentSessions: [recentSession],
    });
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, _init?: RequestInit) =>
        Promise.resolve(
          new Response(JSON.stringify({ status: "cancelled" }), {
            status: 200,
          }),
        ),
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(cancelCommunitySuggestion("Mine.exe", 42)).resolves.toEqual({
      kind: "cancelled",
    });

    const state = useAppStore.getState();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(
      JSON.parse(String((fetchMock.mock.calls[0][1] as RequestInit).body)),
    ).toEqual({ exeName: "Mine.exe", gameId: 42, installUuid });
    expect(state.exeCache.get("mine.exe")).toMatchObject({
      gameId: -42,
      gameName: "Pending Game",
      source: "custom",
    });
    expect(
      state.exeCache.get("mine.exe")?.communitySuggestionId,
    ).toBeUndefined();
    expect(state.exeCache.get("sibling.exe")).toBe(sibling);
    expect(state.activeSessions[0]).toMatchObject({
      gameId: -42,
      gameName: "Pending Game",
    });
    expect(state.activeSessions[0].communitySuggestionId).toBeUndefined();
    expect(state.recentSessions[0].durationSeconds).toBe(3600);
    expect(state.recentSessions[0].communitySuggestionId).toBeUndefined();
  });

  it("does not send a request when the captured game identity is stale", async () => {
    useAppStore.setState({
      installUuid,
      exeCache: new Map([["mine.exe", pendingEntry("Mine.exe", 43)]]),
    });
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await expect(cancelCommunitySuggestion("Mine.exe", 42)).resolves.toEqual({
      kind: "not-pending",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("cancels only the selected scoped link", async () => {
    const key = "game.exe|c:\\steam\\one";
    const siblingKey = "game.exe|c:\\steam\\two";
    const scoped = (pathPrefix: string, gameId: number) => ({
      exeName: "game.exe",
      pathPrefix,
      gameId: -gameId,
      igdbId: gameId,
      gameName: `Game ${gameId}`,
      coverUrl: "cover",
      source: "custom" as const,
      provider: "steam" as const,
      externalId: String(gameId),
      setAt: "2026-08-23T00:00:00.000Z",
      communitySuggestionId: gameId,
      communitySuggestionStatus: "pending" as const,
    });
    const sibling = scoped("C:\\Steam\\Two", 84);
    useAppStore.setState({
      installUuid,
      scopedExeLinks: new Map([
        [key, scoped("C:\\Steam\\One", 42)],
        [siblingKey, sibling],
      ]),
    });
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, _init?: RequestInit) =>
        Promise.resolve(
          new Response(JSON.stringify({ status: "cancelled" }), {
            status: 200,
          }),
        ),
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      cancelCommunitySuggestion({ kind: "scoped", key }, 42),
    ).resolves.toEqual({ kind: "cancelled" });

    const state = useAppStore.getState();
    expect(
      JSON.parse(String((fetchMock.mock.calls[0][1] as RequestInit).body)),
    ).toEqual({ exeName: "game.exe", gameId: 42, installUuid });
    expect(
      state.scopedExeLinks.get(key)?.communitySuggestionId,
    ).toBeUndefined();
    expect(state.scopedExeLinks.get(siblingKey)).toBe(sibling);
    expect(state.exeCache.has("game.exe")).toBe(false);
  });

  it("suppresses stale pending polls until the server confirms absence", async () => {
    const pending = contribution({
      value: "Race.exe",
      gameId: 142,
      gameName: "Pending Game",
      status: "pending",
      reviewNote: undefined,
    });
    useAppStore.setState({
      installUuid,
      exeCache: new Map([["race.exe", pendingEntry("Race.exe", 142)]]),
    });

    let resolveOldPoll!: (response: Response) => void;
    const oldPoll = new Promise<Response>((resolve) => {
      resolveOldPoll = resolve;
    });
    const fetchMock = vi
      .fn()
      .mockImplementationOnce(() => oldPoll)
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ status: "cancelled" }), { status: 200 }),
      )
      .mockResolvedValueOnce(contributionsResponse([pending]))
      .mockResolvedValueOnce(contributionsResponse([]))
      .mockResolvedValueOnce(contributionsResponse([pending]));
    vi.stubGlobal("fetch", fetchMock);

    const inFlightPoll = pollContributions("before cancel");
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    await cancelCommunitySuggestion("Race.exe", 142);
    resolveOldPoll(contributionsResponse([pending]));
    await inFlightPoll;
    expect(
      useAppStore.getState().exeCache.get("race.exe")?.communitySuggestionId,
    ).toBeUndefined();

    await pollContributions("eventually consistent");
    expect(
      useAppStore.getState().exeCache.get("race.exe")?.communitySuggestionId,
    ).toBeUndefined();

    await pollContributions("cancel observed");
    expect(
      useAppStore.getState().exeCache.get("race.exe")?.communitySuggestionId,
    ).toBeUndefined();

    await pollContributions("new pending row");
    expect(
      useAppStore.getState().exeCache.get("race.exe")?.communitySuggestionId,
    ).toBe(142);
  });

  it("lets an exact successful re-suggestion retire the stale-poll guard", async () => {
    const pending = contribution({
      value: "Again.exe",
      gameId: 242,
      gameName: "Pending Game",
      status: "pending",
      reviewNote: undefined,
    });
    useAppStore.setState({
      installUuid,
      exeCache: new Map([["again.exe", pendingEntry("Again.exe", 242)]]),
    });
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ status: "cancelled" }), { status: 200 }),
      )
      .mockResolvedValueOnce(contributionsResponse([pending]));
    vi.stubGlobal("fetch", fetchMock);

    await cancelCommunitySuggestion("Again.exe", 242);
    suggestTrackedGameToCommunity(
      "Again.exe",
      "Pending Game",
      "cover",
      242,
      false,
    );
    await pollContributions("after re-suggestion");

    expect(
      useAppStore.getState().exeCache.get("again.exe")
        ?.communitySuggestionStatus,
    ).toBe("pending");
  });

  it("handles idempotent, ownership, and no-longer-pending responses", async () => {
    useAppStore.setState({
      installUuid,
      exeCache: new Map([["missing.exe", pendingEntry("Missing.exe", 442)]]),
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify({ status: "not_found" }), {
            status: 200,
          }),
      ),
    );
    await expect(
      cancelCommunitySuggestion("Missing.exe", 442),
    ).resolves.toEqual({ kind: "cancelled" });
    expect(
      useAppStore.getState().exeCache.get("missing.exe")?.communitySuggestionId,
    ).toBeUndefined();

    useAppStore.setState({
      exeCache: new Map([["owned.exe", pendingEntry("Owned.exe", 443)]]),
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify({ status: "not_owner" }), {
            status: 200,
          }),
      ),
    );
    await expect(cancelCommunitySuggestion("Owned.exe", 443)).resolves.toEqual({
      kind: "not-owner",
    });
    expect(
      useAppStore.getState().exeCache.get("owned.exe")?.communitySuggestionId,
    ).toBe(443);

    useAppStore.setState({
      exeCache: new Map([["reviewed.exe", pendingEntry("Reviewed.exe", 444)]]),
    });
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ status: "not_pending" }), {
          status: 200,
        }),
      )
      .mockResolvedValueOnce(contributionsResponse([]));
    vi.stubGlobal("fetch", fetchMock);
    await expect(
      cancelCommunitySuggestion("Reviewed.exe", 444),
    ).resolves.toEqual({ kind: "not-pending" });
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(
      useAppStore.getState().exeCache.get("reviewed.exe")
        ?.communitySuggestionId,
    ).toBe(444);
  });

  it("memoizes an older server that does not support cancellation", async () => {
    useAppStore.setState({
      installUuid,
      exeCache: new Map([
        ["legacy-one.exe", pendingEntry("Legacy-One.exe", 342)],
        ["legacy-two.exe", pendingEntry("Legacy-Two.exe", 343)],
      ]),
    });
    const fetchMock = vi.fn(async () => new Response(null, { status: 404 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      cancelCommunitySuggestion("Legacy-One.exe", 342),
    ).resolves.toEqual({ kind: "unavailable" });
    await expect(
      cancelCommunitySuggestion("Legacy-Two.exe", 343),
    ).resolves.toEqual({ kind: "unavailable" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("Discovered app paths", () => {
  it("remembers where an unknown app runs from and keeps it through a re-check", async () => {
    useAppStore.getState().setExeCacheEntry({
      exeName: "Tool.exe",
      state: "unmatched",
      lastCheckedAt: new Date().toISOString(),
    });
    invokeMock.mockImplementation(async (command: string) =>
      command === "scan_processes"
        ? [{ exeName: "Tool.exe", exePath: "C:/Apps/Tool.exe", pid: 7 }]
        : undefined,
    );

    await scanProcessesNow();
    expect(useAppStore.getState().exeCache.get("tool.exe")?.exePath).toBe(
      "C:/Apps/Tool.exe",
    );

    // The app stopped, so only the re-check itself can keep the path.
    invokeMock.mockImplementation(async (command: string) =>
      command === "scan_processes" ? [] : undefined,
    );
    const fetchMock = vi.fn(async () =>
      Response.json({ matches: [{ key: "tool.exe", game: null }] }),
    );
    vi.stubGlobal("fetch", fetchMock);
    await recheckExecutable("Tool.exe");
    expect(fetchMock).toHaveBeenCalled();
    expect(useAppStore.getState().exeCache.get("tool.exe")?.exePath).toBe(
      "C:/Apps/Tool.exe",
    );
  });

  it("keeps an app from a backup hidden through a re-check until it runs here", async () => {
    useAppStore.getState().setExeCacheEntry({
      exeName: "Tool.exe",
      state: "unmatched",
      lastCheckedAt: new Date().toISOString(),
      trackedSeconds: 360_000,
      fromBackup: true,
    });
    invokeMock.mockImplementation(async (command: string) =>
      command === "scan_processes" ? [] : undefined,
    );
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({ matches: [{ key: "tool.exe", game: null }] }),
      ),
    );
    await recheckExecutable("Tool.exe");
    expect(useAppStore.getState().exeCache.get("tool.exe")?.fromBackup).toBe(
      true,
    );

    invokeMock.mockImplementation(async (command: string) =>
      command === "scan_processes"
        ? [{ exeName: "Tool.exe", exePath: "C:/Apps/Tool.exe", pid: 7 }]
        : undefined,
    );
    await scanProcessesNow();
    const entry = useAppStore.getState().exeCache.get("tool.exe");
    expect(entry?.fromBackup).toBeUndefined();
    expect(entry?.trackedSeconds).toBe(360_000);
  });

  it("shows an app from a backup once a watched folder finds it here", () => {
    useAppStore.getState().setExeCacheEntry({
      exeName: "Tool.exe",
      state: "unmatched",
      lastCheckedAt: new Date().toISOString(),
      fromBackup: true,
    });
    noteFolderExecutable("Tool.exe");
    expect(
      useAppStore.getState().exeCache.get("tool.exe")?.fromBackup,
    ).toBeUndefined();
  });
});

describe("start page", () => {
  it.each([
    ["games", "games"],
    ["now", "now"],
    [undefined, "now"],
    ["junk", "now"],
  ])("opens %s as %s", (startView, expected) => {
    useAppStore.setState({ activeView: "settings" });
    vi.mocked(localStorage.getItem).mockReturnValue(
      JSON.stringify({ settings: { startView } }),
    );
    hydrate();
    expect(useAppStore.getState().activeView).toBe(expected);
  });
});

describe("match lookup errors", () => {
  afterEach(async () => {
    await applyLanguage("en");
  });

  function failMatchLookup() {
    useAppStore.setState({
      runtimeError: null,
      backendHealth: {
        status: "online",
        detail: "Backend health check passed",
        checkedAt: "2026-11-10T12:00:00.000Z",
      },
      settings: {
        ...useAppStore.getState().settings,
        apiEndpoint: "https://match-error.example",
      },
    });
    invokeMock.mockResolvedValue([{ exeName: "Game.exe", exePath: null }]);
    vi.stubGlobal(
      "fetch",
      vi
        .fn<typeof fetch>()
        .mockRejectedValueOnce(new TypeError("Failed to fetch"))
        .mockResolvedValueOnce(Response.json({ ok: true })),
    );
  }

  it.each(["en", "de", "zh-CN"])(
    "goes away once the server answers again (%s)",
    async (language) => {
      await applyLanguage(language);
      failMatchLookup();
      await scanProcessesNow();
      expect(useAppStore.getState().runtimeError).toContain("Failed to fetch");

      await checkBackendHealth();

      expect(useAppStore.getState().backendHealth.status).toBe("online");
      expect(useAppStore.getState().runtimeError).toBeNull();
    },
  );

  it("leaves other errors when the server answers again", async () => {
    failMatchLookup();
    await scanProcessesNow();
    useAppStore
      .getState()
      .setRuntimeError("Process scan failed: Access is denied.");

    await checkBackendHealth();

    expect(useAppStore.getState().runtimeError).toBe(
      "Process scan failed: Access is denied.",
    );
  });
});
