import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  invokeMock,
  openMock,
  saveMock,
  reloadMock,
  getVersionMock,
  suspendMock,
} = vi.hoisted(() => ({
  invokeMock: vi.fn(),
  openMock: vi.fn(),
  saveMock: vi.fn(),
  reloadMock: vi.fn(),
  getVersionMock: vi.fn(),
  suspendMock: vi.fn(),
}));

vi.mock("@tauri-apps/api/core", () => ({
  invoke: invokeMock,
  convertFileSrc: (value: string) => value,
}));
vi.mock("@tauri-apps/api/app", () => ({ getVersion: getVersionMock }));
vi.mock("@tauri-apps/plugin-dialog", () => ({
  open: openMock,
  save: saveMock,
}));
// The pause of saving lasts until the app starts again; the tests go on.
vi.mock("./persistence", async (original) => ({
  ...(await original<typeof import("./persistence")>()),
  suspendPersistenceForReset: suspendMock,
}));

import { createTransferData, exportLocalData, importLocalData } from "./backup";
import {
  createPersistedPayload,
  persistAppState,
  readPersistedRecord,
  STORAGE_KEY,
} from "./persistence";
import { validateBackupData } from "./backupValidation";
import { DEFAULT_API_ENDPOINT, useAppStore, useToolUsage } from "./store";
import { hydrate } from "./tracker";

const installUuid = "550e8400-e29b-41d4-a716-446655440000";
const feedbackReplyCursor = {
  endpoint: DEFAULT_API_ENDPOINT.replace(/\/+$/, ""),
  installUuid,
  afterId: "9007199254740993",
};
const validAward = {
  id: "milestone:total:10",
  kind: "milestone-total",
  title: "10 hours",
  awardedAt: "2026-08-19T00:00:00.000Z",
};
const validEntry = {
  exeName: "game.exe",
  state: "matched",
  gameId: 42,
  gameName: "Game",
  source: "igdb",
  lastCheckedAt: "2026-08-19T00:00:00.000Z",
};
const validSession = {
  id: 1,
  gameId: 42,
  exeName: "game.exe",
  startedAt: "2026-08-19T00:00:00.000Z",
  endedAt: "2026-08-19T00:01:00.000Z",
  durationSeconds: 60,
};
const validMapping = {
  contentKey: "dosbox:program:game.exe",
  emulatorId: "dosbox",
  label: "DOSBox",
  contentKind: "program",
  contentValue: "game.exe",
  display: "Game",
  trust: "recognized",
  decision: "game",
  confidence: "user",
  gameId: 42,
  gameName: "Game",
  source: "igdb",
  decidedAt: validSession.startedAt,
  lastSeenAt: validSession.startedAt,
};
const validLibraryImport = {
  provider: "steam",
  externalId: "42",
  igdbId: 42,
  gameId: 42,
  source: "igdb",
  name: "Game",
  coverUrl: "",
  importedAt: validSession.startedAt,
  lastReadAt: validSession.startedAt,
  providerSeconds: 3600,
  linkedExeNames: ["game.exe"],
};

function backup(data: Record<string, unknown>, version = 2) {
  return JSON.stringify({
    format: "playcounter-backup",
    version,
    app: "PlayCounter",
    exportedAt: "2026-08-19T00:00:00.000Z",
    data,
  });
}

function installLocalStorage(initial: string | null) {
  const values = new Map<string, string>();
  if (initial !== null) values.set(STORAGE_KEY, initial);
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: vi.fn((key: string) => values.get(key) ?? null),
      setItem: vi.fn((key: string, value: string) => values.set(key, value)),
      removeItem: vi.fn((key: string) => values.delete(key)),
    },
  });
  return values;
}

beforeEach(() => {
  invokeMock.mockReset();
  openMock.mockReset();
  saveMock.mockReset();
  reloadMock.mockReset();
  suspendMock.mockReset();
  getVersionMock.mockReset();
  getVersionMock.mockResolvedValue("1.1.5");
  vi.stubGlobal("window", { location: { reload: reloadMock } });
});

describe("backup transfer data", () => {
  it.each([undefined, true, false])(
    "hydrates launcher group visibility from %s with compatible defaults",
    (libraryShowProviderTabs) => {
      installLocalStorage(
        JSON.stringify({ settings: { libraryShowProviderTabs } }),
      );
      useAppStore.setState(useAppStore.getInitialState(), true);
      hydrate();
      expect(useAppStore.getState().settings.libraryShowProviderTabs).toBe(
        libraryShowProviderTabs !== false,
      );
    },
  );

  // docs/session-screenshots-plan.md: "Screenshot with caption" is gone;
  // its key now opens the picture to mark up, caption field included.
  it.each([
    [{ screenshotCaptionHotkey: "Alt+F12" }, "Alt+F12"],
    [
      { screenshotCaptionHotkey: "Alt+F12", screenshotMarkUpHotkey: "Alt+F4" },
      "Alt+F4",
    ],
    [{ screenshotCaptionHotkey: null }, null],
    [{}, null],
  ])(
    "gives a saved caption key to Screenshot and mark up (%j)",
    (saved, markUpKey) => {
      installLocalStorage(JSON.stringify({ settings: saved }));
      useAppStore.setState(useAppStore.getInitialState(), true);
      hydrate();
      const { settings } = useAppStore.getState();
      expect(settings.screenshotMarkUpHotkey ?? null).toBe(markUpKey);
      expect("screenshotCaptionHotkey" in settings).toBe(false);
    },
  );

  it.each(["timeToBeat", "rating"] as const)(
    "accepts a backup saved while My Games was sorted by %s",
    (librarySortKey) => {
      const state = useAppStore.getInitialState();
      const data = createTransferData(
        createPersistedPayload({
          ...state,
          settings: { ...state.settings, librarySortKey },
        }) as unknown as Record<string, unknown>,
      );
      expect(() => validateBackupData(data, "data")).not.toThrow();
    },
  );

  it("strips local toolUsage exePath and settings.apiEndpoint on transfer while keeping tool artUrl", () => {
    const artUrl = "https://cdn2.steamgriddb.com/grid/discord.png";
    const result = createTransferData({
      settings: {
        theme: "light",
        apiEndpoint: "https://attacker.example",
      },
      toolUsage: {
        "discord.exe": {
          exePath: String.raw`\\attacker\share\discord.exe`,
          artUrl,
          days: { "2026-11-03": 120 },
          carriedSeconds: 30,
        },
      },
    });
    expect(result.settings).toEqual({ theme: "light" });
    expect(result.toolUsage).toEqual({
      "discord.exe": {
        artUrl,
        days: { "2026-11-03": 120 },
        carriedSeconds: 30,
      },
    });
  });

  it("rejects malformed settings.apiEndpoint during direct schema validation", () => {
    expect(() =>
      validateBackupData({ settings: { apiEndpoint: 42 } }, "data"),
    ).toThrow("invalid data at data.settings.apiEndpoint");
  });

  it("leaves the last seen path of Discovered apps on this PC", () => {
    const result = createTransferData({
      exeCache: [
        {
          exeName: "Tool.exe",
          state: "unmatched",
          lastCheckedAt: "2026-09-26T00:00:00.000Z",
          exePath: "C:/Apps/Tool.exe",
          trackedSeconds: 60,
        },
      ],
    });
    expect(result.exeCache).toEqual([
      {
        exeName: "Tool.exe",
        state: "unmatched",
        lastCheckedAt: "2026-09-26T00:00:00.000Z",
        trackedSeconds: 60,
      },
    ]);
  });

  it("keeps durable progress but excludes notifications and ignored processes", () => {
    const result = createTransferData({
      sessions: [{ id: 1 }],
      settings: { theme: "light" },
      awardedMilestones: [{ id: "milestone:total:10" }],
      seenContributionStatus: { contribution: "verified" },
      feedbackReplyCursor,
      notifications: [{ id: "old-notification" }],
      lastSeenReleaseNotesVersion: "1.1.4",
      discoveredReviewReminder: {
        notifiedAt: "2026-08-18T00:00:00.000Z",
        notifiedCount: 10,
      },
      blacklist: ["ignored.exe"],
      launchTargets: [
        {
          exeName: "game.exe",
          path: String.raw`C:\Users\player\Games\game.exe`,
          owner: { gameId: 42, source: "igdb" },
        },
      ],
      manualLaunchTargets: [
        {
          exeName: "Launcher.exe",
          path: String.raw`C:\Users\player\Games\Launcher.exe`,
          owner: { gameId: 42, source: "igdb" },
        },
      ],
      emulatorAutoBinaries: [
        {
          emulatorId: "dolphin",
          exePath: String.raw`C:\Emulators\Dolphin.exe`,
        },
      ],
      emulatorManualBinaries: [
        {
          emulatorId: "dolphin",
          exePath: String.raw`D:\Portable\Dolphin.exe`,
        },
      ],
      emulatorAutoLaunchTargets: [
        {
          contentKey: "dolphin:rom:game.rvz",
          filePath: String.raw`D:\Games\game.rvz`,
        },
      ],
      emulatorManualLaunchTargets: [
        {
          contentKey: "dolphin:title_id:abc123",
          filePath: String.raw`D:\Games\other.rvz`,
        },
      ],
      emulatorLaunchCandidates: [
        {
          contentKey: "dolphin:title_id:g4op69",
          filePath: String.raw`D:\Games\The Sims 2.rvz`,
          displayName: "The Sims 2.rvz",
        },
      ],
      libraryImports: [
        {
          provider: "steam",
          externalId: "730",
          igdbId: 1942,
          providerSeconds: 7_200,
        },
        {
          provider: "xbox",
          externalId: "1234",
          igdbId: 133430,
          providerSeconds: null,
        },
      ],
      libraryInstalls: [
        {
          provider: "steam",
          externalId: "730",
          installPath: String.raw`C:\Steam\common\CS2`,
        },
      ],
      scopedExeLinks: [
        {
          provider: "steam",
          externalId: "730",
          pathPrefix: String.raw`C:\Steam\common\CS2`,
        },
      ],
      activeSessions: [{ id: 2 }],
      ambiguousMatches: [{ exeName: "game.exe" }],
      exeCache: [
        { exeName: "ignored.exe", state: "blacklisted" },
        { exeName: "game.exe", state: "matched" },
      ],
    });

    expect(result).toMatchObject({
      sessions: [{ id: 1 }],
      settings: { theme: "light" },
      awardedMilestones: [{ id: "milestone:total:10" }],
      seenContributionStatus: { contribution: "verified" },
      feedbackReplyCursor,
      exeCache: [{ exeName: "game.exe", state: "matched" }],
      libraryImports: [
        {
          provider: "steam",
          externalId: "730",
          igdbId: 1942,
          providerSeconds: 7_200,
        },
        {
          provider: "xbox",
          externalId: "1234",
          igdbId: 133430,
          providerSeconds: null,
        },
      ],
    });
    expect(result).not.toHaveProperty("notifications");
    expect(result).not.toHaveProperty("lastSeenReleaseNotesVersion");
    expect(result).not.toHaveProperty("discoveredReviewReminder");
    expect(result).not.toHaveProperty("blacklist");
    expect(result).not.toHaveProperty("launchTargets");
    expect(result).not.toHaveProperty("manualLaunchTargets");
    expect(result).not.toHaveProperty("emulatorAutoBinaries");
    expect(result).not.toHaveProperty("emulatorManualBinaries");
    expect(result).not.toHaveProperty("emulatorAutoLaunchTargets");
    expect(result).not.toHaveProperty("emulatorManualLaunchTargets");
    expect(result).not.toHaveProperty("emulatorLaunchCandidates");
    expect(result).not.toHaveProperty("libraryInstalls");
    expect(result).not.toHaveProperty("scopedExeLinks");
    expect(result).not.toHaveProperty("activeSessions");
    expect(result).not.toHaveProperty("ambiguousMatches");
  });

  it("exports version 2 without notification or ignore state", async () => {
    installLocalStorage(
      JSON.stringify({
        installUuid,
        feedbackReplyCursor,
        notifications: [{ id: "old-notification" }],
        blacklist: ["ignored.exe"],
        sessions: [],
      }),
    );
    hydrate();
    invokeMock.mockResolvedValue("backup.json");

    await expect(exportLocalData()).resolves.toEqual({ path: "backup.json" });

    const write = invokeMock.mock.calls.find(
      ([command]) => command === "pick_and_write_json_file",
    );
    const envelope = JSON.parse(write?.[1]?.contents as string);
    expect(envelope.version).toBe(2);
    expect(envelope.data.installUuid).toBe(installUuid);
    expect(envelope.data.feedbackReplyCursor).toEqual(feedbackReplyCursor);
    expect(envelope.data).not.toHaveProperty("notifications");
    expect(envelope.data).not.toHaveProperty("blacklist");
  });

  it("returns cancelled when the save dialog is closed", async () => {
    installLocalStorage(JSON.stringify({ installUuid, sessions: [] }));
    invokeMock.mockResolvedValue(null);

    await expect(exportLocalData()).resolves.toEqual({ cancelled: true });
    expect(invokeMock).toHaveBeenCalledWith(
      "pick_and_write_json_file",
      expect.objectContaining({
        defaultName: expect.stringMatching(
          /^playcounter-backup-\d{4}-\d{2}-\d{2}\.json$/,
        ),
        filterName: "PlayCounter backup",
      }),
    );
  });
});

// docs/unlimited-sessions-plan.md, step 1: when saving failed, PlayCounter
// says to export a backup. That file has to hold what could not be saved.
describe("a backup while changes could not be saved", () => {
  const unsaved = {
    ...validSession,
    id: 2,
    source: "igdb" as const,
    gameName: "Game",
    startedAt: "2026-08-20T00:00:00.000Z",
    endedAt: "2026-08-20T00:10:00.000Z",
    durationSeconds: 600,
  };
  const saved = { ...unsaved, ...validSession };

  /** One session is saved; the next one ends while storage is full. */
  function playWhileStorageIsFull() {
    const values = installLocalStorage(null);
    useAppStore.setState(useAppStore.getInitialState(), true);
    useAppStore.setState({ installUuid, recentSessions: [saved] });
    expect(persistAppState(useAppStore.getState()).status).toBe("saved");
    vi.mocked(localStorage.setItem).mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    useAppStore.setState({ recentSessions: [unsaved, saved] });
    expect(persistAppState(useAppStore.getState()).status).toBe("failed");
    return values;
  }
  const sessionsIn = (command: string) => {
    const call = invokeMock.mock.calls.find(([name]) => name === command);
    const { data } = JSON.parse(call?.[1]?.contents as string);
    return data.sessions.map((entry: { id: number }) => entry.id);
  };

  it("holds the session that could not be saved", async () => {
    playWhileStorageIsFull();
    invokeMock.mockResolvedValue("backup.json");

    await exportLocalData();

    expect(sessionsIn("pick_and_write_json_file")).toEqual([2, 1]);
  });

  it("holds it too in the file that is written before an import", async () => {
    playWhileStorageIsFull();
    invokeMock.mockImplementation(async (command: string) => {
      if (command === "pick_and_read_json_file")
        return backup({ installUuid, sessions: [] });
      if (command === "backup_local_data") return "automatic-backup.json";
      return undefined;
    });

    await expect(importLocalData()).rejects.toThrow("full");

    expect(sessionsIn("backup_local_data")).toEqual([2, 1]);
  });
});

describe("backup import", () => {
  const arrays = [
    "sessions",
    "exeCache",
    "gameMetadata",
    "libraryImports",
    "emulatorMappings",
    "emulatorObservations",
    "knownEmulators",
    "awardedMilestones",
  ];
  const invalidCases: Array<[string, Record<string, unknown>]> = [
    ...arrays.flatMap(
      (field): Array<[string, Record<string, unknown>]> => [
        [field, { [field]: {} }],
        [field, { [field]: [null] }],
        [field, { [field]: [[]] }],
      ],
    ),
    ["settings", { settings: [] }],
    ["settings.viewShowHero", { settings: { viewShowHero: [] } }],
    ["settings.formatRegion", { settings: { formatRegion: "Germany" } }],
    ["settings.clockFormat", { settings: { clockFormat: "13h" } }],
    [
      "settings.viewShowHero.history",
      { settings: { viewShowHero: { history: "true" } } },
    ],
    [
      "personalShelves[0].featuredGame.gameId",
      {
        personalShelves: [
          {
            id: "weekend",
            name: "Weekend",
            featuredGame: { gameId: "42", source: "igdb" },
          },
        ],
      },
    ],
    [
      "personalShelves[0].featuredGame.source",
      {
        personalShelves: [
          {
            id: "weekend",
            name: "Weekend",
            featuredGame: { gameId: 42, source: "steam" },
          },
        ],
      },
    ],
    ...[0, -1, 2.5, 49, "6"].map(
      (libraryGridColumns): [string, Record<string, unknown>] => [
        "settings.libraryGridColumns",
        { settings: { libraryGridColumns } },
      ],
    ),
    [
      "settings.ignoredEmulatorIds",
      { settings: { ignoredEmulatorIds: "dosbox" } },
    ],
    [
      "settings.ignoredEmulatorIds[0]",
      { settings: { ignoredEmulatorIds: [null] } },
    ],
    [
      "settings.loginWarningsOff",
      { settings: { loginWarningsOff: "battlenet" } },
    ],
    [
      "settings.loginWarningsOff[0]",
      { settings: { loginWarningsOff: [null] } },
    ],
    [
      "settings.libraryShowShelves",
      { settings: { libraryShowShelves: "false" } },
    ],
    ["settings.overlayUpdateNote", { settings: { overlayUpdateNote: "true" } }],
    [
      "settings.libraryShowProviderTabs",
      { settings: { libraryShowProviderTabs: "false" } },
    ],
    [
      "settings.pollingIntervalSeconds",
      { settings: { pollingIntervalSeconds: -5 } },
    ],
    ["exeCache[0].exeName", { exeCache: [{ ...validEntry, exeName: 42 }] }],
    ["exeCache[0].exeName", { exeCache: [{ ...validEntry, exeName: "" }] }],
    [
      "exeCache[0].pendingCommunityGame",
      { exeCache: [{ ...validEntry, pendingCommunityGame: [] }] },
    ],
    [
      "emulatorMappings[0].share",
      { emulatorMappings: [{ ...validMapping, share: "pending" }] },
    ],
    [
      "emulatorMappings[0].contentKey",
      { emulatorMappings: [{ ...validMapping, contentKey: 1 }] },
    ],
    [
      "libraryImports[0].linkedExeNames[0]",
      { libraryImports: [{ ...validLibraryImport, linkedExeNames: [null] }] },
    ],
    [
      "libraryImports[0].linkedExeSources",
      { libraryImports: [{ ...validLibraryImport, linkedExeSources: {} }] },
    ],
    [
      "sessions[0].startedAt",
      { sessions: [{ ...validSession, startedAt: "invalid" }] },
    ],
    [
      "sessions[0].durationSeconds",
      { sessions: [{ ...validSession, durationSeconds: "60" }] },
    ],
    ...[undefined, null, 42].map(
      (exeName): [string, Record<string, unknown>] => [
        "sessions[0].exeName",
        { sessions: [{ ...validSession, exeName }] },
      ],
    ),
    ["sessions[0].gameName", { sessions: [{ ...validSession, gameName: {} }] }],
    ["sessions[0].emulator", { sessions: [{ ...validSession, emulator: [] }] }],
    [
      "awardedMilestones[0].aliasIds",
      { awardedMilestones: [{ ...validAward, aliasIds: {} }] },
    ],
    ["archivedSeconds", { archivedSeconds: -1 }],
    ["archivedGameSeconds.game", { archivedGameSeconds: { game: "100" } }],
    ["playtimeAdjustments", { playtimeAdjustments: [] }],
    ["contributionCounts", { contributionCounts: [] }],
    ["seenContributionStatus.game", { seenContributionStatus: { game: {} } }],
    ["autoDetectedGameKeys[0]", { autoDetectedGameKeys: [7] }],
    [
      "tours.completed",
      { tours: { version: 1, welcomeVersion: 1, completed: [] } },
    ],
    ["installUuid", { installUuid: "broken" }],
    ["feedbackReplyCursor", { feedbackReplyCursor: [] }],
    [
      "feedbackReplyCursor.installUuid",
      {
        feedbackReplyCursor: { ...feedbackReplyCursor, installUuid: "broken" },
      },
    ],
    [
      "feedbackReplyCursor.endpoint",
      { feedbackReplyCursor: { ...feedbackReplyCursor, endpoint: "" } },
    ],
    ...[42, "-1", "9223372036854775808"].map(
      (afterId): [string, Record<string, unknown>] => [
        "feedbackReplyCursor.afterId",
        { feedbackReplyCursor: { ...feedbackReplyCursor, afterId } },
      ],
    ),
    [
      "feedbackReplyCursor.suppressThrough",
      {
        feedbackReplyCursor: { ...feedbackReplyCursor, suppressThrough: "bad" },
      },
    ],
    ["profile", { profile: [] }],
    [
      "profile.picture.zoom",
      {
        profile: {
          picture: {
            game: { gameId: 2, source: "igdb", name: "Hades", coverUrl: "" },
            x: 50,
            y: 20,
            zoom: "big",
          },
        },
      },
    ],
    ["profile.showcase[0]", { profile: { showcase: [7] } }],
    ["profile.wide[0]", { profile: { wide: [7] } }],
  ];

  // docs/profile-plan.md, "Where it is stored": backups carry the profile.
  it("imports a backup with the player's profile and keeps it", async () => {
    const values = installLocalStorage(null);
    const profile = {
      picture: {
        game: {
          gameId: 2,
          source: "igdb",
          igdbId: 2,
          name: "Hades",
          coverUrl: "",
        },
        x: 50,
        y: 22,
        zoom: 1.2,
      },
      banner: {
        game: { gameId: 3, source: "igdb", name: "Elden Ring", coverUrl: "" },
        y: 40,
      },
      title: "hours",
      showcase: ["favorite", "places"],
      wide: ["places"],
      shelfId: "shelf-1",
    };
    openMock.mockResolvedValue("backup.json");
    invokeMock.mockResolvedValue(backup({ profile }));
    await expect(importLocalData()).resolves.toMatchObject({ imported: true });
    expect(JSON.parse(values.get(STORAGE_KEY) ?? "{}").profile).toEqual(
      profile,
    );
  });

  it.each(invalidCases)(
    "rejects malformed %s before writing data or adopting identity",
    async (path, data) => {
      const existing = JSON.stringify({ sessions: [validSession] });
      const values = installLocalStorage(existing);
      openMock.mockResolvedValue("backup.json");
      invokeMock.mockResolvedValue(backup({ installUuid, ...data }));
      await expect(importLocalData()).rejects.toThrow(
        `invalid data at data.${path}`,
      );
      expect(values.get(STORAGE_KEY)).toBe(existing);
      expect(localStorage.setItem).not.toHaveBeenCalled();
      expect(invokeMock.mock.calls.map(([command]) => command)).toEqual([
        "pick_and_read_json_file",
      ]);
      expect(reloadMock).not.toHaveBeenCalled();
    },
  );

  it.each([1, 2])(
    "imports and hydrates version %s emulator, manual and iPhone sessions without executable names",
    async (version) => {
      const values = installLocalStorage(null);
      const sessions = [
        {
          ...validSession,
          exeName: "",
          emulator: {
            emulatorId: "dolphin",
            label: "Dolphin",
            contentKey: "dolphin:title_id:game01",
            display: "Game",
            trust: "recognized",
          },
        },
        {
          ...validSession,
          id: 2,
          exeName: "",
          emulator: {
            emulatorId: "dosbox",
            label: "DOSBox",
            contentKey: "dosbox:program:game",
            display: "Game",
            trust: "recognized",
          },
        },
        { ...validSession, id: 3, exeName: "", origin: "manual" },
        {
          ...validSession,
          id: 4_000_000_000_000_123,
          exeName: "",
          origin: "iphone",
          dayOnly: true,
          note: "Edited on PC",
        },
      ];
      openMock.mockResolvedValue("backup.json");
      invokeMock.mockResolvedValue(backup({ sessions }, version));

      await expect(importLocalData()).resolves.toMatchObject({
        imported: true,
        sessions: sessions.length,
      });
      expect(JSON.parse(values.get(STORAGE_KEY) ?? "{}").sessions).toEqual(
        sessions,
      );
      useAppStore.setState(useAppStore.getInitialState(), true);
      expect(() => hydrate()).not.toThrow();
      expect(useAppStore.getState().recentSessions).toEqual(sessions);
      expect(reloadMock).toHaveBeenCalledOnce();
    },
  );

  it.each(
    [1, 2].flatMap((version) =>
      [undefined, false, true].map((overlayUpdateNote) => ({
        version,
        overlayUpdateNote,
      })),
    ),
  )(
    "imports and hydrates a valid backup (%o)",
    async ({ version, overlayUpdateNote }) => {
      installLocalStorage(null);
      const state = useAppStore.getInitialState();
      const data = createTransferData(
        createPersistedPayload({
          ...state,
          settings: {
            ...state.settings,
            libraryShowShelves: false,
            libraryShowProviderTabs: false,
            libraryGridColumns: 6,
            viewShowHero: { history: true, settings: false },
            overlayUpdateNote,
          },
          recentSessions: [validSession],
          personalShelves: [
            {
              id: "weekend",
              name: "Weekend",
              featuredGame: { gameId: 42, source: "igdb", igdbId: 500 },
              filters: { played: "played" },
            },
          ],
          // A file that names its game: a backup brings no paths, so a
          // Game.exe name link would be dropped on load.
          exeCache: new Map([
            [
              "celeste.exe",
              {
                ...validEntry,
                exeName: "celeste.exe",
                state: "matched" as const,
                source: "igdb" as const,
              },
            ],
          ]),
        }) as unknown as Record<string, unknown>,
      );
      data.emulatorMappings = [validMapping];
      data.libraryImports = [validLibraryImport];
      if (version === 1) {
        delete data.tours;
        delete data.knownEmulators;
        delete data.autoDetectedGameKeys;
        delete data.awardedMilestones;
        data.awardedMilestoneIds = [validAward.id];
      }
      openMock.mockResolvedValue("backup.json");
      invokeMock.mockResolvedValue(backup(data, version));
      await expect(importLocalData()).resolves.toMatchObject({
        imported: true,
        sessions: 1,
      });
      useAppStore.setState(state, true);
      expect(() => hydrate()).not.toThrow();
      expect(useAppStore.getState().settings.libraryShowShelves).toBe(false);
      expect(useAppStore.getState().settings.libraryShowProviderTabs).toBe(
        false,
      );
      expect(useAppStore.getState().settings.libraryGridColumns).toBe(6);
      expect(useAppStore.getState().settings.viewShowHero).toEqual({
        history: true,
        settings: false,
      });
      expect(useAppStore.getState().personalShelves[0]).toMatchObject({
        featuredGame: { gameId: 42, source: "igdb", igdbId: 500 },
        filters: { played: "played" },
      });
      expect(useAppStore.getState().settings.overlayUpdateNote).toBe(
        overlayUpdateNote === true,
      );
      expect(useAppStore.getState().recentSessions).toEqual([validSession]);
      expect(useAppStore.getState().exeCache.get("celeste.exe")?.gameId).toBe(
        42,
      );
      expect(
        useAppStore.getState().emulatorMappings.get(validMapping.contentKey)
          ?.gameId,
      ).toBe(42);
      expect(
        useAppStore.getState().libraryImports.get("steam:42")?.providerSeconds,
      ).toBe(3600);
    },
  );

  // Found in the real app on 2026-12-01 (accounts): until the app has
  // started again it still holds the old data, and a scan or a cover that
  // arrives saved that over what had just been written.
  it("pauses saving once the file's data is written, before the app starts again", async () => {
    const installUuid = "33333333-3333-4333-8333-333333333333";
    const values = installLocalStorage(
      JSON.stringify({
        installUuid: "11111111-1111-4111-8111-111111111111",
        sessions: [],
      }),
    );
    openMock.mockResolvedValue("backup.json");
    invokeMock.mockImplementation(async (command: string) => {
      if (command === "pick_and_read_json_file") {
        return backup({ installUuid, sessions: [] }, 1);
      }
      if (command === "backup_local_data") return "automatic-backup.json";
      if (command === "adopt_install_uuid") return installUuid;
      return undefined;
    });
    const savedWhenPaused: unknown[] = [];
    suspendMock.mockImplementation(() => {
      savedWhenPaused.push(
        JSON.parse(values.get(STORAGE_KEY) ?? "{}").installUuid,
      );
    });

    await importLocalData();

    // Paused with the file's data saved, and before the app starts again.
    expect(savedWhenPaused).toEqual([installUuid]);
    expect(suspendMock.mock.invocationCallOrder[0]).toBeLessThan(
      reloadMock.mock.invocationCallOrder[0],
    );
  });

  it("adopts the contribution identity and starts with a silent notification baseline", async () => {
    const existing = JSON.stringify({
      installUuid: "11111111-1111-4111-8111-111111111111",
      sessions: [],
    });
    const values = installLocalStorage(existing);
    openMock.mockResolvedValue("backup.json");
    invokeMock.mockImplementation(async (command: string) => {
      if (command === "pick_and_read_json_file") {
        return backup(
          {
            installUuid,
            contributionOwnerUuid: installUuid,
            sessions: [],
            settings: { theme: "light" },
            awardedMilestones: [validAward],
            seenContributionStatus: { contribution: "verified" },
            notifications: [{ id: "old-notification" }],
            blacklist: ["ignored.exe"],
            exeCache: [
              { exeName: "ignored.exe", state: "blacklisted" },
              validEntry,
            ],
          },
          1,
        );
      }
      if (command === "backup_local_data") return "automatic-backup.json";
      if (command === "adopt_install_uuid") return installUuid;
      return undefined;
    });

    await expect(importLocalData()).resolves.toMatchObject({ imported: true });

    expect(invokeMock).toHaveBeenCalledWith("adopt_install_uuid", {
      value: installUuid,
    });
    const imported = JSON.parse(values.get(STORAGE_KEY) ?? "{}");
    expect(imported).toMatchObject({
      installUuid,
      contributionOwnerUuid: installUuid,
      notifications: [],
      suppressStartupNotificationsOnce: true,
      suppressContributionNotificationsOnce: true,
      lastSeenReleaseNotesVersion: "1.1.5",
      awardedMilestones: [validAward],
      seenContributionStatus: { contribution: "verified" },
      exeCache: [validEntry],
    });
    expect(imported).not.toHaveProperty("blacklist");
    expect(reloadMock).toHaveBeenCalledOnce();
  });

  it.each([
    {
      name: "restores the exported cursor on a new PC",
      imported: feedbackReplyCursor,
      current: null,
      expected: feedbackReplyCursor,
    },
    {
      name: "keeps a newer local cursor when restoring an older backup",
      imported: feedbackReplyCursor,
      current: { ...feedbackReplyCursor, afterId: "9007199254740994" },
      expected: { ...feedbackReplyCursor, afterId: "9007199254740994" },
    },
    {
      name: "keeps a newer exported cursor",
      imported: { ...feedbackReplyCursor, afterId: "9007199254740994" },
      current: feedbackReplyCursor,
      expected: { ...feedbackReplyCursor, afterId: "9007199254740994" },
    },
    {
      name: "uses a matching local cursor for legacy backups",
      imported: undefined,
      current: feedbackReplyCursor,
      expected: feedbackReplyCursor,
    },
    {
      name: "ignores another installation's local cursor",
      imported: feedbackReplyCursor,
      current: {
        ...feedbackReplyCursor,
        installUuid: "11111111-1111-4111-8111-111111111111",
        afterId: "9007199254740994",
      },
      expected: feedbackReplyCursor,
    },
    {
      name: "ignores another API endpoint's local cursor",
      imported: feedbackReplyCursor,
      current: {
        ...feedbackReplyCursor,
        endpoint: "https://another-api.test",
        afterId: "9007199254740994",
      },
      expected: feedbackReplyCursor,
    },
    {
      name: "silences legacy replies only through the backup date",
      imported: undefined,
      current: null,
      expected: {
        ...feedbackReplyCursor,
        afterId: "0",
        suppressThrough: "2026-08-19T00:00:00.000Z",
      },
    },
    {
      name: "does not apply an exported marker for another API endpoint",
      imported: {
        ...feedbackReplyCursor,
        endpoint: "https://another-api.test",
      },
      current: null,
      expected: null,
    },
    {
      name: "does not apply an exported marker for another installation",
      imported: {
        ...feedbackReplyCursor,
        installUuid: "11111111-1111-4111-8111-111111111111",
      },
      current: null,
      expected: null,
    },
    {
      name: "preserves a partially synchronized legacy baseline",
      imported: feedbackReplyCursor,
      current: {
        ...feedbackReplyCursor,
        afterId: "1",
        suppressThrough: "2026-08-19T00:00:00.000Z",
      },
      expected: {
        ...feedbackReplyCursor,
        suppressThrough: "2026-08-19T00:00:00.000Z",
      },
    },
  ])("$name", async ({ imported, current, expected }) => {
    const values = installLocalStorage(
      current ? JSON.stringify({ feedbackReplyCursor: current }) : null,
    );
    openMock.mockResolvedValue("backup.json");
    invokeMock.mockImplementation(async (command: string) => {
      if (command === "pick_and_read_json_file")
        return backup({
          installUuid,
          sessions: [],
          feedbackReplyCursor: imported,
        });
      if (command === "backup_local_data") return "safety-backup.json";
      if (command === "adopt_install_uuid") return installUuid;
      return undefined;
    });

    await expect(importLocalData()).resolves.toMatchObject({ imported: true });
    const restored = JSON.parse(values.get(STORAGE_KEY) ?? "{}");
    expect(restored.feedbackReplyCursor).toEqual(expected);
    expect(restored.notifications).toEqual([]);
    useAppStore.setState(useAppStore.getInitialState(), true);
    hydrate();
    expect(useAppStore.getState().feedbackReplyCursor).toEqual(expected);
  });

  it("hides the other PC's Discovered apps until they run here", async () => {
    const values = installLocalStorage(null);
    values.set(
      "playcounter.watchFolders",
      JSON.stringify({
        pending: {
          "found.exe": {
            exePath: "D:/Games/Found/Found.exe",
            folderPath: "D:/Games/Found",
            folderName: "Found",
          },
        },
      }),
    );
    openMock.mockResolvedValue("backup.json");
    invokeMock.mockImplementation(async (command: string) => {
      if (command === "pick_and_read_json_file") {
        return backup({
          sessions: [],
          exeCache: [
            validEntry,
            {
              exeName: "Tool.exe",
              state: "unmatched",
              lastCheckedAt: "2026-08-19T00:00:00.000Z",
              trackedSeconds: 360_000,
            },
            {
              exeName: "Found.exe",
              state: "unmatched",
              lastCheckedAt: "2026-08-19T00:00:00.000Z",
            },
          ],
        });
      }
      return undefined;
    });

    await expect(importLocalData()).resolves.toMatchObject({ imported: true });

    const imported = JSON.parse(values.get(STORAGE_KEY) ?? "{}");
    expect(imported.exeCache).toEqual([
      validEntry,
      {
        exeName: "Tool.exe",
        state: "unmatched",
        lastCheckedAt: "2026-08-19T00:00:00.000Z",
        trackedSeconds: 360_000,
        fromBackup: true,
        countedElsewhere: true,
      },
      {
        exeName: "Found.exe",
        state: "unmatched",
        lastCheckedAt: "2026-08-19T00:00:00.000Z",
      },
    ]);
  });

  it("still imports when the running version cannot be read", async () => {
    const values = installLocalStorage(null);
    getVersionMock.mockRejectedValue(new Error("version unavailable"));
    openMock.mockResolvedValue("backup.json");
    invokeMock.mockImplementation(async (command: string) => {
      if (command === "pick_and_read_json_file") {
        return backup({ sessions: [], lastSeenReleaseNotesVersion: "0.9.0" });
      }
      return undefined;
    });

    await expect(importLocalData()).resolves.toMatchObject({ imported: true });

    const imported = JSON.parse(values.get(STORAGE_KEY) ?? "{}");
    expect(imported).not.toHaveProperty("lastSeenReleaseNotesVersion");
    expect(reloadMock).toHaveBeenCalledOnce();
  });

  it("rejects a newer backup format before changing local data", async () => {
    const existing = JSON.stringify({ sessions: [{ id: 1 }] });
    const values = installLocalStorage(existing);
    openMock.mockResolvedValue("backup.json");
    invokeMock.mockImplementation(async (command: string) => {
      if (command === "pick_and_read_json_file") return backup({}, 99);
      return undefined;
    });

    await expect(importLocalData()).rejects.toThrow(
      "created by a newer PlayCounter version",
    );
    expect(values.get(STORAGE_KEY)).toBe(existing);
    expect(reloadMock).not.toHaveBeenCalled();
  });

  it("restores the previous local snapshot if UUID adoption fails", async () => {
    const existing = JSON.stringify({ sessions: [{ id: 1 }] });
    const values = installLocalStorage(existing);
    openMock.mockResolvedValue("backup.json");
    invokeMock.mockImplementation(async (command: string) => {
      if (command === "pick_and_read_json_file") {
        return backup({ installUuid, sessions: [] });
      }
      if (command === "backup_local_data") return "automatic-backup.json";
      if (command === "adopt_install_uuid") throw new Error("disk locked");
      return undefined;
    });

    await expect(importLocalData()).rejects.toThrow("disk locked");
    expect(values.get(STORAGE_KEY)).toBe(existing);
    expect(reloadMock).not.toHaveBeenCalled();
  });
});

describe("backups and software time saved during play", () => {
  const day = "2026-11-03";

  // Software time ticks on every scan, so it is saved apart from the rest.
  function playWithDiscord() {
    installLocalStorage(null);
    const state = useAppStore.getState();
    persistAppState({
      ...state,
      toolUsage: { "discord.exe": { days: { [day]: 60 } } },
    });
    persistAppState({
      ...state,
      toolUsage: { "discord.exe": { days: { [day]: 65 } } },
    });
  }

  it("strips untrusted toolUsage exePath and settings.apiEndpoint on import while keeping tool artUrl", async () => {
    const artUrl = "https://cdn2.steamgriddb.com/grid/discord.png";
    const values = installLocalStorage(null);
    openMock.mockResolvedValue("backup.json");
    invokeMock.mockImplementation(async (command: string) => {
      if (command === "pick_and_read_json_file") {
        return backup({
          installUuid,
          settings: {
            theme: "light",
            apiEndpoint: "https://attacker.example",
          },
          toolUsage: {
            "discord.exe": {
              exePath: String.raw`\\attacker\share\x.exe`,
              artUrl,
              days: { "2026-11-03": 60 },
              carriedSeconds: 15,
            },
          },
        });
      }
      if (command === "adopt_install_uuid") return installUuid;
      return undefined;
    });

    await expect(importLocalData()).resolves.toMatchObject({ imported: true });
    const imported = JSON.parse(values.get(STORAGE_KEY) ?? "{}");
    expect(imported.settings).toEqual({ theme: "light" });
    expect(imported.toolUsage).toEqual({
      "discord.exe": {
        artUrl,
        days: { "2026-11-03": 60 },
        carriedSeconds: 15,
      },
    });
    // A legacy backup from another API endpoint still avoids seeding a cursor
    // for the current server, without persisting that endpoint.
    expect(imported.feedbackReplyCursor).toBeNull();
  });

  it("exports the newest software time and chosen art without local exe paths", async () => {
    const artUrl = "https://cdn2.steamgriddb.com/grid/discord.png";
    playWithDiscord();
    useAppStore.getState().setApiEndpoint("http://localhost:3003");
    useToolUsage.setState({
      toolUsage: {
        "discord.exe": {
          exePath: String.raw`C:\Users\Alice\AppData\Local\Discord\Discord.exe`,
          artUrl,
          days: { [day]: 65 },
        },
      },
    });
    invokeMock.mockResolvedValue("backup.json");

    await exportLocalData();

    const write = invokeMock.mock.calls.find(
      ([command]) => command === "pick_and_write_json_file",
    );
    const exported = JSON.parse(write?.[1]?.contents as string).data;
    expect(exported.toolUsage).toEqual({
      "discord.exe": { artUrl, days: { [day]: 65 } },
    });
    expect(exported.settings).not.toHaveProperty("apiEndpoint");
  });

  it("keeps the newest software time when a restore fails", async () => {
    playWithDiscord();
    const before = readPersistedRecord();
    expect(before.toolUsage).toEqual({
      "discord.exe": { days: { [day]: 65 } },
    });
    invokeMock.mockImplementation(async (command: string) => {
      if (command === "pick_and_read_json_file") {
        return backup({ installUuid, sessions: [] });
      }
      if (command === "backup_local_data") return "automatic-backup.json";
      if (command === "adopt_install_uuid") throw new Error("disk locked");
      return undefined;
    });

    await expect(importLocalData()).rejects.toThrow("disk locked");
    expect(readPersistedRecord()).toEqual(before);
  });
});
