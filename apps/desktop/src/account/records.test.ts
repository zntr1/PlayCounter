import { describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(),
  convertFileSrc: (value: string) => value,
}));
vi.mock("@tauri-apps/api/app", () => ({ getVersion: vi.fn() }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn(), save: vi.fn() }));

import { createPersistedPayload, STORAGE_KEY } from "../persistence";
import { createDefaultSettings, useAppStore } from "../store";
import { hydrate } from "../tracker";
import {
  ACCOUNT_SETTINGS,
  applyRecordsToSaved,
  eachSavedRecord,
  isKnownRecord,
  hasNotes,
  recordsFromSaved,
  savedFieldHome,
  savedFromRecords,
  withoutCopiedToolTime,
  type AccountRecordValue,
} from "@playcounter/core/account/records";
import { VISIT_STORAGE_KEY } from "@playcounter/core/account/visitFlag";

// Written from docs/accounts-plan.md, "What lives in the account": the
// account holds what a backup file holds; paths, launch files, ignored apps,
// notifications and the settings that depend on the PC stay on the PC.

const DESKTOP = "11111111-1111-4111-8111-111111111111";
const LAPTOP = "22222222-2222-4222-8222-222222222222";

const hadesSession = {
  id: 1763805600000001,
  playthroughId: "run-2",
  gameId: 119171,
  igdbId: 113112,
  gameName: "Hades",
  coverUrl: "https://images.igdb.com/igdb/image/upload/t_cover_big/co39vc.jpg",
  source: "igdb",
  exeName: "Hades.exe",
  startedAt: "2026-11-22T09:00:00.000Z",
  endedAt: "2026-11-22T09:42:00.000Z",
  durationSeconds: 2520,
  note: "Got to Elysium",
  counts: { deaths: 3 },
};
const hadesJournal = {
  game: { gameId: 119171, source: "igdb", igdbId: 113112, gameName: "Hades" },
  note: "Bow build",
  favorite: true,
  status: "playing",
  tier: "S",
  tierAt: "2026-11-20T18:00:00.000Z",
  shelfIds: ["shelf-roguelikes"],
  activePlaythroughId: "run-2",
  playthroughs: [
    {
      id: "run-2",
      name: "Second run",
      note: "",
      createdAt: "2026-11-01T10:00:00.000Z",
      completedAt: null,
    },
  ],
};

/** A PC's saved data with every kind of thing in it. Values that must never
 *  leave the PC carry the word STAYS. */
function desktopSave(): Record<string, unknown> {
  return {
    installUuid: DESKTOP,
    contributionOwnerUuid: DESKTOP,
    settings: {
      ...createDefaultSettings(),
      theme: "light",
      language: "de",
      quickNoteHotkey: "Ctrl+Alt+N",
      launchOnStartup: false,
      apiEndpoint: "https://STAYS.example",
      verboseLogs: true,
      pollingIntervalSeconds: 7,
      overlayMonitor: "STAYS-DISPLAY2",
      overlayCorner: "bottom-left",
      liveTimerCorner: "bottom-right",
      contentScale: 1.25,
      menuScale: 1.1,
      libraryGridColumns: 7,
      libraryCoverGap: 60,
      rememberLaunchPaths: true,
      gameLaunchingEnabled: true,
    },
    sessions: [hadesSession],
    activeSessions: [
      { exeName: "STAYS-running.exe", startedAt: "2026-11-22T11:00:00.000Z" },
    ],
    ambiguousMatches: [{ exeName: "STAYS-ambiguous.exe" }],
    gameJournals: { "igdb:113112": hadesJournal },
    personalShelves: [{ id: "shelf-roguelikes", name: "Roguelikes" }],
    playcounterLibrary: [
      {
        gameId: 7346,
        igdbId: 7346,
        source: "igdb",
        name: "The Legend of Zelda: Breath of the Wild",
        coverUrl:
          "https://images.igdb.com/igdb/image/upload/t_cover_big/co3p2d.jpg",
        addedAt: "2026-10-01T10:00:00.000Z",
      },
    ],
    libraryImports: [
      {
        provider: "steam",
        externalId: "1145360",
        igdbId: 113112,
        gameId: 119171,
        source: "igdb",
        name: "Hades",
        coverUrl:
          "https://images.igdb.com/igdb/image/upload/t_cover_big/co39vc.jpg",
        importedAt: "2026-09-01T10:00:00.000Z",
        providerSeconds: 360000,
        lastReadAt: "2026-11-22T08:00:00.000Z",
        linkedExeNames: ["hades.exe"],
        linkedExeSources: ["igdb"],
      },
    ],
    libraryInstalls: [
      {
        provider: "steam",
        externalId: "1145360",
        installPath: "D:\\STAYS\\Hades",
      },
    ],
    gameMetadata: [
      {
        id: 119171,
        igdbId: 113112,
        name: "Hades",
        coverUrl:
          "https://images.igdb.com/igdb/image/upload/t_cover_big/co39vc.jpg",
        releaseYear: 2020,
        source: "igdb",
      },
    ],
    exeCache: [
      {
        exeName: "Hades.exe",
        state: "matched",
        gameId: 119171,
        igdbId: 113112,
        gameName: "Hades",
        source: "igdb",
        lastCheckedAt: "2026-11-22T08:00:00.000Z",
        addedAt: "2026-09-01T10:00:00.000Z",
        exePath: "D:\\STAYS\\Hades\\Hades.exe",
      },
      {
        exeName: "mystery.exe",
        state: "unmatched",
        lastCheckedAt: "2026-11-21T08:00:00.000Z",
        trackedSeconds: 1800,
        exePath: "C:\\STAYS\\mystery.exe",
      },
      {
        exeName: "STAYS-ignored.exe",
        state: "blacklisted",
        lastCheckedAt: "2026-11-21T08:00:00.000Z",
      },
    ],
    blacklist: ["STAYS-ignored.exe"],
    launchTargets: [
      { exeName: "hades.exe", path: "D:\\STAYS\\Hades\\Hades.exe" },
    ],
    manualLaunchTargets: [{ key: "igdb:1", path: "D:\\STAYS\\manual.exe" }],
    emulatorAutoBinaries: [
      { emulatorId: "dolphin", path: "C:\\STAYS\\Dolphin.exe" },
    ],
    emulatorManualBinaries: [
      { emulatorId: "cemu", path: "C:\\STAYS\\Cemu.exe" },
    ],
    emulatorAutoLaunchTargets: [
      { contentKey: "dolphin:rom:x", path: "C:\\STAYS\\x.iso" },
    ],
    emulatorManualLaunchTargets: [
      { contentKey: "dolphin:rom:y", path: "C:\\STAYS\\y.iso" },
    ],
    emulatorLaunchCandidates: [
      { contentKey: "dolphin:rom:z", path: "C:\\STAYS\\z.iso" },
    ],
    scopedExeLinks: [
      {
        exeName: "game.exe",
        pathPrefix: "d:\\STAYS\\x",
        gameId: -1000000123,
        source: "custom",
        gameName: "X",
        coverUrl: "",
        setAt: "2026-11-01T10:00:00.000Z",
      },
    ],
    ignoredExeFolders: [
      {
        exeName: "launcher.exe",
        pathPrefix: "d:\\STAYS\\y",
        ignoredAt: "2026-11-01T10:00:00.000Z",
      },
    ],
    rejectedGameFiles: [
      {
        exeName: "cs2.exe",
        gameId: 9,
        source: "igdb",
        igdbId: 1942,
        rejectedAt: "2026-11-02T10:00:00.000Z",
      },
    ],
    emulatorMappings: [
      {
        contentKey: "dolphin:title_id:GZLE01",
        emulatorId: "dolphin",
        label: "Dolphin",
        contentKind: "title_id",
        contentValue: "GZLE01",
        display: "The Wind Waker",
        trust: "high",
        decision: "game",
        gameId: 1033,
        confidence: "user",
        decidedAt: "2026-10-10T10:00:00.000Z",
        lastSeenAt: "2026-11-22T07:00:00.000Z",
      },
    ],
    knownEmulators: [
      {
        emulatorId: "dolphin",
        label: "Dolphin",
        firstSeenAt: "2026-10-10T10:00:00.000Z",
        lastSeenAt: "2026-11-22T07:00:00.000Z",
        hostExeNames: ["dolphin.exe"],
      },
    ],
    emulatorObservations: [
      {
        kind: "content",
        key: "dolphin:rom:unknown-game",
        emulatorId: "dolphin",
        label: "Dolphin",
        hostExeName: "dolphin.exe",
        contentKind: "rom",
        contentValue: "unknown-game",
        display: "unknown-game",
        trust: "low",
        shareable: false,
        state: "unknown",
        detectedAt: "2026-11-05T10:00:00.000Z",
        trackedSeconds: 600,
        earlierPlays: [
          {
            startedAt: "2026-11-05T10:00:00.000Z",
            endedAt: "2026-11-05T10:10:00.000Z",
            seconds: 600,
          },
        ],
      },
    ],
    notifications: [{ id: "n1", title: "STAYS notification" }],
    feedbackReplyCursor: {
      endpoint: "https://STAYS.example",
      installUuid: DESKTOP,
      afterId: "5",
    },
    discoveredReviewReminder: { remindedAt: "STAYS" },
    seenContributionStatus: { "STAYS-contribution.exe": "verified" },
    contributionCounts: {
      suggested: 17,
      verified: 17,
      pending: 0,
      rejected: 0,
    },
    emulatorContributionCounts: {
      suggested: 1,
      verified: 1,
      pending: 0,
      rejected: 0,
    },
    awardedMilestones: [
      {
        id: "milestone:total:10",
        kind: "milestone-total",
        title: "10 hours",
        awardedAt: "2026-08-19T00:00:00.000Z",
        aliasIds: ["milestone:old:10"],
      },
    ],
    awardedMilestoneIds: ["milestone:total:10", "milestone:old:10"],
    milestonesInitializedAt: "2026-08-01T00:00:00.000Z",
    archivedSeconds: 7200,
    archivedGameSeconds: { "igdb:119171": 7200 },
    archivedConsoleSeconds: {},
    archivedPlaythroughSeconds: { "igdb:113112|run-1": 7200 },
    archivedCounts: { "igdb:113112": { deaths: 41 } },
    playtimeAdjustments: { "igdb:119171": 3600 },
    customCoverArt: {
      "igdb:113112": "https://cdn2.steamgriddb.com/grid/abc.png",
      "igdb:7346":
        "http://asset.localhost/C%3A%5CSTAYS%5Ccovers%5Czelda.png?v=1",
    },
    customHeroArt: {
      "igdb:113112": "https://cdn2.steamgriddb.com/hero/def.png",
      "igdb:7346": "asset://localhost/%2FSTAYS%2Fbanners%2Fzelda.png?v=1",
    },
    toolUsage: {
      "discord.exe": {
        days: { "2026-11-22": 5400 },
        exePath: "C:\\STAYS\\Discord.exe",
        artUrl: "https://STAYS.example/discord.png",
      },
    },
    collapsedSections: ["history-insights"],
    autoDetectedGameKeys: ["igdb:119171"],
    tours: { completed: ["welcome"] },
    lastSeenReleaseNotesVersion: "STAYS-1.7.0",
    suppressStartupNotificationsOnce: true,
    languageNoticeSeen: true,
    closedScanWarnings: ["STAYS-warning"],
    discordInviteDone: true,
    closedPlayerMessages: {
      "STAYS-message": { at: "2026-12-26T10:00:00.000Z", done: true },
    },
  };
}

const byId = (records: Map<string, AccountRecordValue>) =>
  Object.fromEntries(
    [...records.values()].map((record) => [
      `${record.kind} ${record.key}`,
      record.content,
    ]),
  );
const kinds = (records: Map<string, AccountRecordValue>) =>
  [...new Set([...records.values()].map((record) => record.kind))].sort();

describe("what lives in the account", () => {
  it("holds a session as one record under its id, with its note and counts", () => {
    const records = byId(recordsFromSaved(desktopSave()));
    expect(records["session 1763805600000001"]).toEqual(hadesSession);
  });

  it("holds status, tier, favorite, notes, playthroughs and shelves of a game as one record", () => {
    const records = byId(recordsFromSaved(desktopSave()));
    expect(records["journal igdb:113112"]).toEqual(hadesJournal);
  });

  it("holds shelves, added games, launcher imports with their hours, and game names and covers", () => {
    const save = desktopSave();
    const records = byId(recordsFromSaved(save));
    expect(records["shelf shelf-roguelikes"]).toEqual({
      id: "shelf-roguelikes",
      name: "Roguelikes",
    });
    expect(records["library igdb#7346"]).toEqual(
      (save.playcounterLibrary as unknown[])[0],
    );
    expect(records["import steam:1145360"]).toMatchObject({
      providerSeconds: 360000,
      name: "Hades",
    });
    expect(records["game igdb:119171"]).toEqual(
      (save.gameMetadata as unknown[])[0],
    );
  });

  it("holds 'this file is that game' without the path, under the file's name in lower case", () => {
    const records = byId(recordsFromSaved(desktopSave()));
    expect(records["file hades.exe"]).toEqual({
      exeName: "Hades.exe",
      state: "matched",
      gameId: 119171,
      igdbId: 113112,
      gameName: "Hades",
      source: "igdb",
      addedAt: "2026-09-01T10:00:00.000Z",
    });
    expect(records["file mystery.exe"]).toEqual({
      exeName: "mystery.exe",
      state: "unmatched",
    });
  });

  it("holds milestones, playtime corrections and emulator games", () => {
    const records = byId(recordsFromSaved(desktopSave()));
    expect(records["milestone milestone:total:10"]).toMatchObject({
      title: "10 hours",
      aliasIds: ["milestone:old:10"],
    });
    expect(records["adjustment igdb:119171"]).toBe(3600);
    expect(records["emulator-game dolphin:title_id:GZLE01"]).toMatchObject({
      display: "The Wind Waker",
      gameId: 1033,
    });
    expect(records["emulator dolphin"]).toMatchObject({ label: "Dolphin" });
    expect(
      records["emulator-seen dolphin:rom:unknown-game"],
    ).not.toHaveProperty("earlierPlays");
    expect(records["emulator-seen dolphin:rom:unknown-game"]).toMatchObject({
      display: "unknown-game",
    });
    expect(records["rejected-file cs2.exe|igdb:9"]).toMatchObject({
      igdbId: 1942,
    });
  });

  it("holds covers and banners picked from SteamGridDB, which are links", () => {
    const records = byId(recordsFromSaved(desktopSave()));
    expect(records["cover igdb:113112"]).toBe(
      "https://cdn2.steamgriddb.com/grid/abc.png",
    );
    expect(records["banner igdb:113112"]).toBe(
      "https://cdn2.steamgriddb.com/hero/def.png",
    );
  });

  it("holds the language and the formats, and no setting of how PlayCounter looks or behaves", () => {
    const records = byId(recordsFromSaved(desktopSave()));
    expect(records["setting language"]).toBe("de");
    expect(records["setting showDurationDays"]).toBe(
      createDefaultSettings().showDurationDays,
    );
    expect(records).not.toHaveProperty("setting theme");
    expect(records).not.toHaveProperty("setting quickNoteHotkey");
    expect(records).not.toHaveProperty("setting startView");
  });

  it("holds the small things a backup carries too: milestone start, auto-detected games, tours", () => {
    const records = byId(recordsFromSaved(desktopSave()));
    expect(records["value milestonesInitializedAt"]).toBe(
      "2026-08-01T00:00:00.000Z",
    );
    expect(records["value autoDetectedGameKeys"]).toEqual(["igdb:119171"]);
    expect(records["value tours"]).toEqual({ completed: ["welcome"] });
  });

  // docs/profile-plan.md, "Where it is stored": the same on every PC.
  it("holds the profile the player picked", () => {
    const profile = { title: "hours", showcase: ["places", "favorite"] };
    const records = byId(recordsFromSaved({ ...desktopSave(), profile }));
    expect(records["value profile"]).toEqual(profile);
  });

  it("uses exactly these kinds", () => {
    expect(kinds(recordsFromSaved(desktopSave()))).toEqual([
      "adjustment",
      "banner",
      "cover",
      "emulator",
      "emulator-game",
      "emulator-seen",
      "file",
      "folded",
      "game",
      "import",
      "journal",
      "library",
      "milestone",
      "order",
      "rejected-file",
      "session",
      "setting",
      "shelf",
      "tool-time",
      "value",
    ]);
  });
});

describe("what stays on the PC", () => {
  it("sends nothing that only fits this PC", () => {
    // Every such value in the fixture carries the word STAYS: what runs right
    // now, paths, launch files, installs, ignored apps and folders, folder
    // links, notifications and "seen" marks, uploaded cover and banner files,
    // the address of the API, the picked monitor.
    const sent = JSON.stringify([...recordsFromSaved(desktopSave()).values()]);
    expect(sent).not.toContain("STAYS");
  });

  it("never sends the install id, the contribution counts or the feedback cursor: each PC keeps its own", () => {
    const records = recordsFromSaved(desktopSave());
    // Two things are a PC's own and filed under its install id: the totals
    // it folded and its software time. Nothing else names it.
    const sent = JSON.stringify(
      [...records.values()].filter(
        (record) => record.kind !== "folded" && record.kind !== "tool-time",
      ),
    );
    expect(sent).not.toContain(DESKTOP);
    expect(
      JSON.stringify(
        [...records.values()]
          .filter((record) => record.kind === "tool-time")
          .map((record) => record.content),
      ),
    ).not.toContain(DESKTOP);
    expect(byId(records)).not.toHaveProperty("value contributionCounts");
    expect(byId(records)).not.toHaveProperty("value seenContributionStatus");
    expect(byId(records)).not.toHaveProperty("value feedbackReplyCursor");
  });

  // docs/accounts-plan.md, "Decided 2026-11-28": every setting belongs to
  // the PC; the account holds the language and how dates, times and
  // playtimes are written.
  it("keeps every setting on the PC and sends the language and the formats alone", () => {
    expect([...ACCOUNT_SETTINGS].sort()).toEqual([
      "clockFormat",
      "formatRegion",
      "language",
      "showDurationDays",
    ]);
    const save = desktopSave();
    Object.assign(save.settings as Record<string, unknown>, {
      formatRegion: "AT",
      clockFormat: "24h",
      showDurationDays: true,
    });
    const records = byId(recordsFromSaved(save));
    expect(
      Object.keys(records)
        .filter((id) => id.startsWith("setting "))
        .sort(),
    ).toEqual([
      "setting clockFormat",
      "setting formatRegion",
      "setting language",
      "setting showDurationDays",
    ]);
    expect(records["setting language"]).toBe("de");
    expect(records["setting formatRegion"]).toBe("AT");
    expect(records["setting clockFormat"]).toBe("24h");
    expect(records["setting showDurationDays"]).toBe(true);
  });

  it("keeps a setting PlayCounter gets later on the PC without anyone naming it", () => {
    const save = desktopSave();
    (save.settings as Record<string, unknown>).settingOfNextYear = true;
    expect(byId(recordsFromSaved(save))).not.toHaveProperty(
      "setting settingOfNextYear",
    );
  });

  it("keeps which sections are folded on the PC", () => {
    expect(byId(recordsFromSaved(desktopSave()))).not.toHaveProperty(
      "value collapsedSections",
    );
    expect(savedFieldHome("collapsedSections")).toBe("pc");
  });

  it("knows no setting record but the language and the formats: one an earlier build left is neither taken nor deleted", () => {
    expect(isKnownRecord("setting", "language")).toBe(true);
    expect(isKnownRecord("setting", "formatRegion")).toBe(true);
    expect(isKnownRecord("setting", "clockFormat")).toBe(true);
    expect(isKnownRecord("setting", "showDurationDays")).toBe(true);
    expect(isKnownRecord("setting", "theme")).toBe(false);
    expect(isKnownRecord("value", "collapsedSections")).toBe(false);
  });

  it("does not send when a file was last checked or an emulator last seen: that changes on every start and scan", () => {
    const sent = JSON.stringify([...recordsFromSaved(desktopSave()).values()]);
    expect(sent).not.toContain("lastCheckedAt");
    expect(sent).not.toContain("lastSeenAt");
  });

  // docs/visit-mode-plan.md (Phil, 2026-11-30): on someone else's PC the
  // owner's programs are not the guest's business. Only the files of games
  // go into the guest's account; the account's others are left alone.
  it("on a visit holds back every file that is not a game's", () => {
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => (key === VISIT_STORAGE_KEY ? "{}" : null),
    });
    try {
      const save = desktopSave();
      (save.exeCache as unknown[]).push({
        exeName: "Code.exe",
        state: "tool",
        lastCheckedAt: "2026-11-21T08:00:00.000Z",
      });
      const sent: string[] = [];
      const heldBack: string[] = [];
      eachSavedRecord(save, {
        record: (kind, key) => sent.push(`${kind} ${key}`),
        heldBack: (kind, key) => heldBack.push(`${kind} ${key}`),
      });
      expect(sent.filter((id) => id.startsWith("file "))).toEqual([
        "file hades.exe",
      ]);
      expect(heldBack.filter((id) => id.startsWith("file ")).sort()).toEqual([
        "file code.exe",
        "file mystery.exe",
        "file stays-ignored.exe",
      ]);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("totals folded before the account existed", () => {
  it("go to the account as this PC's numbers, one record per PC", () => {
    const records = byId(recordsFromSaved(desktopSave()));
    expect(records[`folded ${DESKTOP}`]).toEqual({
      archivedSeconds: 7200,
      archivedGameSeconds: { "igdb:119171": 7200 },
      archivedConsoleSeconds: {},
      archivedPlaythroughSeconds: { "igdb:113112|run-1": 7200 },
      archivedCounts: { "igdb:113112": { deaths: 41 } },
    });
  });

  it("are not a record on a PC that never folded a session", () => {
    const save = desktopSave();
    save.archivedSeconds = 0;
    save.archivedGameSeconds = {};
    save.archivedPlaythroughSeconds = {};
    delete save.archivedCounts;
    expect(kinds(recordsFromSaved(save))).not.toContain("folded");
  });

  it("add up on a PC that gets the account's data", () => {
    const records = [...recordsFromSaved(desktopSave()).values()];
    records.push({
      kind: "folded",
      key: LAPTOP,
      content: {
        archivedSeconds: 600,
        archivedGameSeconds: { "igdb:119171": 500, "igdb:7346": 100 },
        archivedConsoleSeconds: { "igdb:7346": 100 },
        archivedPlaythroughSeconds: {},
        archivedCounts: { "igdb:113112": { deaths: 1, tries: 2 } },
      },
    });
    const saved = savedFromRecords(records, { installUuid: LAPTOP });
    expect(saved.archivedSeconds).toBe(7800);
    expect(saved.archivedGameSeconds).toEqual({
      "igdb:119171": 7700,
      "igdb:7346": 100,
    });
    expect(saved.archivedConsoleSeconds).toEqual({ "igdb:7346": 100 });
    expect(saved.archivedPlaythroughSeconds).toEqual({
      "igdb:113112|run-1": 7200,
    });
    expect(saved.archivedCounts).toEqual({
      "igdb:113112": { deaths: 42, tries: 2 },
    });
  });
});

describe("a PC gets the account's data", () => {
  it("gives the same saved data back on the PC it came from", () => {
    const save = desktopSave();
    const back = savedFromRecords(recordsFromSaved(save).values(), save);
    expect(back).toEqual(save);
  });

  it("fills an empty PC with everything of the account, and with nothing of the other PC", () => {
    const save = desktopSave();
    const laptop = savedFromRecords(recordsFromSaved(save).values(), {
      installUuid: LAPTOP,
      settings: { ...createDefaultSettings(), contentScale: 0.9 },
    });

    expect(laptop.sessions).toEqual([hadesSession]);
    expect(laptop.gameJournals).toEqual({ "igdb:113112": hadesJournal });
    expect(laptop.personalShelves).toEqual(save.personalShelves);
    expect(laptop.playcounterLibrary).toEqual(save.playcounterLibrary);
    expect(laptop.libraryImports).toEqual(save.libraryImports);
    expect(laptop.gameMetadata).toEqual(save.gameMetadata);
    expect(laptop.awardedMilestones).toEqual(save.awardedMilestones);
    expect(laptop.awardedMilestoneIds).toEqual([
      "milestone:total:10",
      "milestone:old:10",
    ]);
    expect(laptop.playtimeAdjustments).toEqual({ "igdb:119171": 3600 });
    expect(laptop.customCoverArt).toEqual({
      "igdb:113112": "https://cdn2.steamgriddb.com/grid/abc.png",
    });
    expect(laptop.installUuid).toBe(LAPTOP);
    expect(JSON.stringify(laptop)).not.toContain("STAYS");
    for (const key of [
      "launchTargets",
      "scopedExeLinks",
      "libraryInstalls",
      "blacklist",
      "notifications",
      "contributionCounts",
    ]) {
      expect(laptop).not.toHaveProperty(key);
    }
  });

  it("keeps its own settings and takes the account's language and formats", () => {
    const desktop = desktopSave();
    Object.assign(desktop.settings as Record<string, unknown>, {
      formatRegion: "AT",
      clockFormat: "24h",
      showDurationDays: true,
    });
    const laptop = savedFromRecords(recordsFromSaved(desktop).values(), {
      installUuid: LAPTOP,
      collapsedSections: ["shelves"],
      settings: {
        ...createDefaultSettings(),
        theme: "dark",
        language: "en",
        formatRegion: "US",
        clockFormat: "12h",
        showDurationDays: false,
        quickNoteHotkey: "Ctrl+Alt+L",
        contentScale: 0.9,
        launchOnStartup: true,
        overlayMonitor: "LAPTOP-SCREEN",
      },
    });
    const settings = laptop.settings as Record<string, unknown>;
    expect(settings.language).toBe("de");
    expect(settings.formatRegion).toBe("AT");
    expect(settings.clockFormat).toBe("24h");
    expect(settings.showDurationDays).toBe(true);
    expect(settings.theme).toBe("dark");
    expect(settings.quickNoteHotkey).toBe("Ctrl+Alt+L");
    expect(laptop.collapsedSections).toEqual(["shelves"]);
    expect(settings.contentScale).toBe(0.9);
    expect(settings.launchOnStartup).toBe(true);
    expect(settings.overlayMonitor).toBe("LAPTOP-SCREEN");
    expect(settings.apiEndpoint).toBe(createDefaultSettings().apiEndpoint);
  });

  it("keeps its language while the account has none", () => {
    const save = desktopSave();
    delete (save.settings as Record<string, unknown>).language;
    const laptop = savedFromRecords(recordsFromSaved(save).values(), {
      installUuid: LAPTOP,
      settings: { theme: "dark", language: "en" },
    });
    // The formats come from the account, the language stays the laptop's.
    expect(laptop.settings).toEqual({
      theme: "dark",
      language: "en",
      formatRegion: createDefaultSettings().formatRegion,
      clockFormat: createDefaultSettings().clockFormat,
      showDurationDays: createDefaultSettings().showDurationDays,
    });
  });

  it("hides the other PC's Discovered apps until they run here, as a backup import does", () => {
    const laptop = savedFromRecords(recordsFromSaved(desktopSave()).values(), {
      installUuid: LAPTOP,
    });
    const files = laptop.exeCache as Record<string, unknown>[];
    expect(files.find((file) => file.exeName === "mystery.exe")).toEqual({
      exeName: "mystery.exe",
      state: "unmatched",
      lastCheckedAt: "1970-01-01T00:00:00.000Z",
      fromBackup: true,
    });
    expect(files.find((file) => file.exeName === "Hades.exe")).toEqual({
      exeName: "Hades.exe",
      state: "matched",
      gameId: 119171,
      igdbId: 113112,
      gameName: "Hades",
      source: "igdb",
      addedAt: "2026-09-01T10:00:00.000Z",
      lastCheckedAt: "1970-01-01T00:00:00.000Z",
    });
  });

  it("shows a Discovered app a watched folder already found on this PC", () => {
    const laptop = savedFromRecords(
      recordsFromSaved(desktopSave()).values(),
      { installUuid: LAPTOP },
      { foundHere: (exeName) => exeName === "mystery.exe" },
    );
    const files = laptop.exeCache as Record<string, unknown>[];
    expect(
      files.find((file) => file.exeName === "mystery.exe"),
    ).not.toHaveProperty("fromBackup");
  });

  it("keeps what this PC knows about a file the account also has: its path, and when it was checked", () => {
    const account = recordsFromSaved(desktopSave()).values();
    const laptop = savedFromRecords(account, {
      installUuid: LAPTOP,
      exeCache: [
        {
          exeName: "hades.exe",
          state: "unmatched",
          lastCheckedAt: "2026-11-20T08:00:00.000Z",
          exePath: "E:\\Games\\Hades\\Hades.exe",
        },
        {
          exeName: "ignored-here.exe",
          state: "blacklisted",
          lastCheckedAt: "2026-11-01T08:00:00.000Z",
        },
      ],
      blacklist: ["ignored-here.exe"],
      launchTargets: [
        { exeName: "hades.exe", path: "E:\\Games\\Hades\\Hades.exe" },
      ],
    });
    const files = laptop.exeCache as Record<string, unknown>[];
    expect(files.find((file) => file.exeName === "Hades.exe")).toMatchObject({
      state: "matched",
      gameId: 119171,
      exePath: "E:\\Games\\Hades\\Hades.exe",
      lastCheckedAt: "2026-11-20T08:00:00.000Z",
    });
    expect(files.find((file) => file.exeName === "ignored-here.exe")).toEqual({
      exeName: "ignored-here.exe",
      state: "blacklisted",
      lastCheckedAt: "2026-11-01T08:00:00.000Z",
    });
    expect(laptop.blacklist).toEqual(["ignored-here.exe"]);
    expect(laptop.launchTargets).toEqual([
      { exeName: "hades.exe", path: "E:\\Games\\Hades\\Hades.exe" },
    ]);
  });

  it("keeps an app this PC ignores ignored, even when the account knows it as a game", () => {
    const laptop = savedFromRecords(recordsFromSaved(desktopSave()).values(), {
      installUuid: LAPTOP,
      exeCache: [
        {
          exeName: "Hades.exe",
          state: "blacklisted",
          lastCheckedAt: "2026-11-01T08:00:00.000Z",
        },
      ],
    });
    const files = (laptop.exeCache as Record<string, unknown>[]).filter(
      (file) => String(file.exeName).toLowerCase() === "hades.exe",
    );
    expect(files).toEqual([
      {
        exeName: "Hades.exe",
        state: "blacklisted",
        lastCheckedAt: "2026-11-01T08:00:00.000Z",
      },
    ]);
  });

  it("keeps a cover uploaded on this PC, which is a file here", () => {
    const laptop = savedFromRecords(recordsFromSaved(desktopSave()).values(), {
      installUuid: LAPTOP,
      customCoverArt: {
        "igdb:7346":
          "http://asset.localhost/C%3A%5Ccovers%5Czelda-laptop.png?v=2",
        "igdb:999": "https://cdn2.steamgriddb.com/grid/old-pick.png",
      },
    });
    expect(laptop.customCoverArt).toEqual({
      "igdb:113112": "https://cdn2.steamgriddb.com/grid/abc.png",
      "igdb:7346":
        "http://asset.localhost/C%3A%5Ccovers%5Czelda-laptop.png?v=2",
    });
  });

  it("ignores a record of a kind this version does not know", () => {
    const records = [
      ...recordsFromSaved(desktopSave()).values(),
      { kind: "hologram", key: "1", content: { from: "a newer PlayCounter" } },
      { kind: "value", key: "somethingNew", content: 1 },
    ];
    const laptop = savedFromRecords(records, { installUuid: LAPTOP });
    expect(JSON.stringify(laptop)).not.toContain("hologram");
    expect(laptop).not.toHaveProperty("somethingNew");
  });
});

describe("every saved field has a home", () => {
  it("knows for each field the app saves whether it goes to the account or stays on the PC", () => {
    const fields = Object.keys(createPersistedPayload(useAppStore.getState()));
    expect(fields.length).toBeGreaterThan(40);
    expect(fields.filter((field) => savedFieldHome(field) === null)).toEqual(
      [],
    );
  });

  it("names real settings as the account's", () => {
    // A typo in ACCOUNT_SETTINGS would keep that setting on the PC.
    const settings = Object.keys(createDefaultSettings());
    for (const setting of ACCOUNT_SETTINGS) {
      expect(settings).toContain(setting);
    }
  });
});

describe("the app itself loads what a PC takes from the account", () => {
  /** Starts the app's data from saved data, as a start of the app does. */
  function load(saved: Record<string, unknown>) {
    const values = new Map<string, string>([
      [STORAGE_KEY, JSON.stringify(saved)],
    ]);
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      value: {
        getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => void values.set(key, value),
        removeItem: (key: string) => void values.delete(key),
      },
    });
    vi.stubGlobal("window", { location: { reload: vi.fn() } });
    useAppStore.setState(useAppStore.getInitialState(), true);
    hydrate();
    return useAppStore.getState();
  }

  it("a laptop with nothing on it ends with the desktop's games, sessions and decisions, and none of its paths", () => {
    const desktop = load(desktopSave());
    // What the desktop saves, as text, the way it is stored.
    const desktopSaved = JSON.parse(
      JSON.stringify(createPersistedPayload(desktop)),
    ) as Record<string, unknown>;
    const records = recordsFromSaved(desktopSaved);

    const laptop = load(
      savedFromRecords(records.values(), { installUuid: LAPTOP }),
    );

    expect(desktop.recentSessions).toHaveLength(1);
    expect(laptop.recentSessions).toEqual(desktop.recentSessions);
    expect(Object.keys(desktop.gameJournals)).toHaveLength(1);
    expect(laptop.gameJournals).toEqual(desktop.gameJournals);
    expect(laptop.personalShelves).toEqual(desktop.personalShelves);
    expect(desktop.playcounterLibrary.size).toBe(1);
    expect([...laptop.playcounterLibrary]).toEqual([
      ...desktop.playcounterLibrary,
    ]);
    expect(desktop.libraryImports.size).toBe(1);
    expect([...laptop.libraryImports]).toEqual([...desktop.libraryImports]);
    expect([...laptop.gameMetadata]).toEqual([...desktop.gameMetadata]);
    expect(desktop.awardedMilestones).toHaveLength(1);
    expect(laptop.awardedMilestones).toEqual(desktop.awardedMilestones);
    expect(laptop.playtimeAdjustments).toEqual(desktop.playtimeAdjustments);
    expect(desktop.archivedSeconds).toBe(7200);
    expect(laptop.archivedSeconds).toBe(desktop.archivedSeconds);
    expect(laptop.archivedGameSeconds).toEqual(desktop.archivedGameSeconds);
    expect(laptop.archivedCounts).toEqual(desktop.archivedCounts);
    // Its own look, the account's language.
    expect(laptop.settings.theme).toBe(createDefaultSettings().theme);
    expect(laptop.settings.language).toBe("de");

    const file = (state: typeof laptop, exeName: string) =>
      [...state.exeCache.values()].find(
        (entry) => entry.exeName.toLowerCase() === exeName,
      );
    expect(file(desktop, "hades.exe")).toMatchObject({ state: "matched" });
    expect(file(laptop, "hades.exe")).toMatchObject({
      state: "matched",
      gameId: 119171,
    });
    expect(file(laptop, "hades.exe")?.exePath).toBeUndefined();
    expect(file(laptop, "mystery.exe")).toMatchObject({
      state: "unmatched",
      fromBackup: true,
    });
    expect(file(laptop, "stays-ignored.exe")).toBeUndefined();
    expect(laptop.blacklist.size).toBe(0);
    expect(laptop.launchTargets?.size ?? 0).toBe(0);
    expect(laptop.scopedExeLinks?.size ?? 0).toBe(0);
    expect(laptop.installUuid).not.toBe(DESKTOP);
    expect(laptop.settings.contentScale).toBe(
      createDefaultSettings().contentScale,
    );
  });

  it("the desktop that takes its own data back is where it was", () => {
    const desktop = load(desktopSave());
    const saved = JSON.parse(
      JSON.stringify(createPersistedPayload(desktop)),
    ) as Record<string, unknown>;
    const again = load(
      savedFromRecords(recordsFromSaved(saved).values(), saved),
    );
    expect(JSON.parse(JSON.stringify(createPersistedPayload(again)))).toEqual(
      saved,
    );
  });
});

// docs/accounts-plan.md, "Step 2": the changed records are put into the
// saved data. Rule 1: a record another PC changed replaces this PC's, a
// record it added is added, a record it deleted disappears. Rule 7: what
// this PC keeps to itself stays as it is.
describe("another PC's changes are put into this PC's saved data", () => {
  const laptopSave = (): Record<string, unknown> => ({
    installUuid: LAPTOP,
    settings: { theme: "dark", language: "de", contentScale: 0.9 },
    sessions: [hadesSession],
    gameJournals: { "igdb:113112": hadesJournal },
    personalShelves: [
      { id: "shelf-roguelikes", name: "Roguelikes" },
      { id: "shelf-cozy", name: "Cozy" },
    ],
    exeCache: [
      {
        exeName: "Hades.exe",
        state: "matched",
        gameId: 119171,
        lastCheckedAt: "2026-11-22T08:00:00.000Z",
        exePath: "E:\\Laptop\\Hades\\Hades.exe",
      },
      { exeName: "ignored-here.exe", state: "blacklisted" },
    ],
    customCoverArt: {
      "igdb:113112": "https://asset.localhost/C%3A%5Ccovers%5Chades.png",
    },
    launchTargets: [{ exeName: "hades.exe", path: "E:\\Laptop\\Hades.exe" }],
    toolUsage: { "discord.exe": { days: { "2026-11-22": 600 } } },
    tours: { done: ["welcome"] },
  });

  it("replaces a changed entry, and leaves every other entry the object it was", () => {
    const saved = laptopSave();
    const next = applyRecordsToSaved(saved, [
      {
        kind: "shelf",
        key: "shelf-cozy",
        content: { id: "shelf-cozy", name: "Cozy evenings" },
      },
    ]);
    expect(next.personalShelves).toEqual([
      { id: "shelf-roguelikes", name: "Roguelikes" },
      { id: "shelf-cozy", name: "Cozy evenings" },
    ]);
    const shelves = (value: Record<string, unknown>) =>
      value.personalShelves as object[];
    expect(shelves(next)[0]).toBe(shelves(saved)[0]);
    expect(next.sessions).toBe(saved.sessions);
    expect(next.gameJournals).toBe(saved.gameJournals);
    expect(next.launchTargets).toBe(saved.launchTargets);
    expect(next.toolUsage).toBe(saved.toolUsage);
    // The saved data it was given is not touched.
    expect(saved).toEqual(laptopSave());
  });

  it("adds what another PC added: a session, a shelf, a game's journal", () => {
    const session = { ...hadesSession, id: 1763892000000001, note: "" };
    const next = applyRecordsToSaved(laptopSave(), [
      { kind: "session", key: String(session.id), content: session },
      { kind: "shelf", key: "s9", content: { id: "s9", name: "Backlog" } },
      { kind: "journal", key: "igdb:7346", content: { tier: "A" } },
    ]);
    expect(next.sessions).toEqual([hadesSession, session]);
    expect(next.personalShelves).toHaveLength(3);
    expect(next.gameJournals).toEqual({
      "igdb:113112": hadesJournal,
      "igdb:7346": { tier: "A" },
    });
  });

  it("removes what another PC deleted", () => {
    const next = applyRecordsToSaved(laptopSave(), [
      { kind: "shelf", key: "shelf-cozy", deleted: true },
      { kind: "journal", key: "igdb:113112", deleted: true },
      { kind: "session", key: String(hadesSession.id), deleted: true },
      // Not here anyway.
      { kind: "shelf", key: "never-seen", deleted: true },
    ]);
    expect(next.personalShelves).toEqual([
      { id: "shelf-roguelikes", name: "Roguelikes" },
    ]);
    expect(next.gameJournals).toEqual({});
    expect(next.sessions).toEqual([]);
  });

  it("keeps what this PC knows about a file the other PC changed: its path, and when it was checked", () => {
    const next = applyRecordsToSaved(laptopSave(), [
      {
        kind: "file",
        key: "hades.exe",
        content: { exeName: "Hades.exe", state: "matched", gameId: 42 },
      },
    ]);
    expect((next.exeCache as object[])[0]).toEqual({
      exeName: "Hades.exe",
      state: "matched",
      gameId: 42,
      lastCheckedAt: "2026-11-22T08:00:00.000Z",
      exePath: "E:\\Laptop\\Hades\\Hades.exe",
    });
  });

  it("hides a Discovered app of the other PC until it runs here, and shows one a watched folder found", () => {
    const next = applyRecordsToSaved(
      laptopSave(),
      [
        {
          kind: "file",
          key: "mystery.exe",
          content: { exeName: "mystery.exe", state: "unmatched" },
        },
        {
          kind: "file",
          key: "found.exe",
          content: { exeName: "found.exe", state: "unmatched" },
        },
      ],
      { foundHere: (exeName) => exeName === "found.exe" },
    );
    expect((next.exeCache as object[]).slice(2)).toEqual([
      {
        exeName: "mystery.exe",
        state: "unmatched",
        lastCheckedAt: "1970-01-01T00:00:00.000Z",
        fromBackup: true,
      },
      {
        exeName: "found.exe",
        state: "unmatched",
        lastCheckedAt: "1970-01-01T00:00:00.000Z",
      },
    ]);
  });

  it("leaves an app ignored on this PC ignored, and a cover that is a file here", () => {
    const saved = laptopSave();
    const next = applyRecordsToSaved(saved, [
      {
        kind: "file",
        key: "ignored-here.exe",
        content: { exeName: "ignored-here.exe", state: "matched", gameId: 7 },
      },
      {
        kind: "cover",
        key: "igdb:113112",
        content: "https://cdn2.steamgriddb.com/grid/hades.png",
      },
    ]);
    expect(next.exeCache).toEqual(saved.exeCache);
    expect(next.customCoverArt).toEqual(saved.customCoverArt);
    const gone = applyRecordsToSaved(saved, [
      { kind: "file", key: "ignored-here.exe", deleted: true },
      { kind: "cover", key: "igdb:113112", deleted: true },
    ]);
    expect(gone.exeCache).toEqual(saved.exeCache);
    expect(gone.customCoverArt).toEqual(saved.customCoverArt);
  });

  it("takes the language and the formats, and no other setting of another PC", () => {
    const next = applyRecordsToSaved(laptopSave(), [
      { kind: "setting", key: "language", content: "fr" },
      { kind: "setting", key: "clockFormat", content: "12h" },
      { kind: "setting", key: "theme", content: "light" },
      { kind: "setting", key: "quickNoteHotkey", content: "Ctrl+Alt+N" },
      { kind: "setting", key: "contentScale", content: 1.5 },
    ]);
    expect(next.settings).toEqual({
      theme: "dark",
      language: "fr",
      clockFormat: "12h",
      contentScale: 0.9,
    });
  });

  it("keeps its settings when one is deleted in the account", () => {
    const saved = laptopSave();
    expect(
      applyRecordsToSaved(saved, [
        { kind: "setting", key: "theme", deleted: true },
      ]),
    ).toBe(saved);
  });

  // docs/profile-plan.md, "Where it is stored".
  it("takes the profile another PC picked: picture, banner, showcase", () => {
    const profile = {
      picture: {
        game: { gameId: 119133, source: "igdb", name: "Elden Ring", coverUrl: "" },
        x: 50,
        y: 30,
        zoom: 1.4,
      },
      showcase: ["shelf", "favorite"],
    };
    const next = applyRecordsToSaved(laptopSave(), [
      { kind: "value", key: "profile", content: profile },
    ]);
    expect(next.profile).toEqual(profile);
  });

  it("takes the small things: finished tours, and not which sections are folded", () => {
    const next = applyRecordsToSaved(
      { ...laptopSave(), collapsedSections: ["shelves"] },
      [
        { kind: "value", key: "tours", content: { done: ["welcome", "play"] } },
        { kind: "value", key: "collapsedSections", deleted: true },
      ],
    );
    expect(next.tours).toEqual({ done: ["welcome", "play"] });
    expect(next.collapsedSections).toEqual(["shelves"]);
  });

  it("rebuilds the list of milestone ids when a milestone arrives", () => {
    const next = applyRecordsToSaved(
      { ...laptopSave(), awardedMilestones: [], awardedMilestoneIds: [] },
      [
        {
          kind: "milestone",
          key: "hours-100",
          content: { id: "hours-100", aliasIds: ["old-100"] },
        },
      ],
    );
    expect(next.awardedMilestoneIds).toEqual(["hours-100", "old-100"]);
  });

  it("leaves alone what it cannot place: a kind it does not know, an entry without a key", () => {
    const saved = {
      ...laptopSave(),
      archivedSeconds: 7200,
      personalShelves: [{ name: "No id" }, { id: "s1", name: "Kept" }],
    };
    const next = applyRecordsToSaved(saved, [
      { kind: "hologram", key: "1", content: { from: "the future" } },
      { kind: "shelf", key: "s1", content: { id: "s1", name: "Renamed" } },
    ]);
    expect(next.archivedSeconds).toBe(7200);
    expect(next.personalShelves).toEqual([
      { name: "No id" },
      { id: "s1", name: "Renamed" },
    ]);
    expect(JSON.stringify(next)).not.toContain("the future");
  });

  // docs/account-merge-plan.md, rule 7: every PC adds a new PC's totals once.
  it("adds the totals another PC folded to this PC's, and leaves the saved ones as they were", () => {
    const games = { "igdb:119171": 7200 };
    const saved = {
      ...laptopSave(),
      archivedSeconds: 7200,
      archivedGameSeconds: games,
    };
    const next = applyRecordsToSaved(saved, [
      {
        kind: "folded",
        key: DESKTOP,
        content: {
          archivedSeconds: 999,
          archivedGameSeconds: { "igdb:119171": 900, "igdb:7": 99 },
          notATotal: 5,
        },
      },
    ]);
    expect(next.archivedSeconds).toBe(7200 + 999);
    expect(next.archivedGameSeconds).toEqual({
      "igdb:119171": 7200 + 900,
      "igdb:7": 99,
    });
    expect(next).not.toHaveProperty("notATotal");
    expect(saved.archivedSeconds).toBe(7200);
    expect(games).toEqual({ "igdb:119171": 7200 });
  });

  it("gives back the same saved data when nothing in it changes", () => {
    const saved = laptopSave();
    expect(applyRecordsToSaved(saved, [])).toBe(saved);
    expect(
      applyRecordsToSaved(saved, [
        { kind: "hologram", key: "1", content: {} },
        { kind: "shelf", key: "never-seen", deleted: true },
      ]),
    ).toBe(saved);
  });
});

// docs/accounts-plan.md, "Step 3a: the order of the shelves".
describe("the order of the shelves", () => {
  const shelf = (id: string, name = id.toUpperCase()) => ({ id, name });
  const three = [shelf("a"), shelf("b"), shelf("c")];
  const ids = (saved: Record<string, unknown>) =>
    (saved.personalShelves as { id: string }[]).map((entry) => entry.id);
  const order = (...keys: string[]) => ({
    kind: "order",
    key: "shelf",
    content: keys,
  });

  it("is one record of the account: the shelf ids, in order", () => {
    const records = recordsFromSaved({ personalShelves: three });
    expect(records.get("order shelf")).toEqual(order("a", "b", "c"));
  });

  it("is no record on a PC without shelves", () => {
    expect(recordsFromSaved({ personalShelves: [] }).has("order shelf")).toBe(
      false,
    );
    expect(recordsFromSaved({}).has("order shelf")).toBe(false);
  });

  it("is the order a PC shows after it took the account, though a renamed shelf arrives last", () => {
    const account = recordsFromSaved({ personalShelves: three });
    // As the server gives them: in the order they last changed.
    const arrived = [
      account.get("shelf b")!,
      account.get("shelf c")!,
      { kind: "shelf", key: "a", content: shelf("a", "Renamed") },
      account.get("order shelf")!,
    ];
    const taken = savedFromRecords(arrived, { installUuid: LAPTOP });
    expect(taken.personalShelves).toEqual([
      shelf("a", "Renamed"),
      shelf("b"),
      shelf("c"),
    ]);
  });

  it("puts a shelf the order does not name behind the ones it names", () => {
    const account = recordsFromSaved({ personalShelves: three });
    const taken = savedFromRecords(
      [
        account.get("shelf a")!,
        account.get("shelf b")!,
        account.get("shelf c")!,
        order("c", "a", "gone-meanwhile"),
      ],
      { installUuid: LAPTOP },
    );
    expect(ids(taken)).toEqual(["c", "a", "b"]);
  });

  it("is taken from another PC while the app runs, and moves nothing else", () => {
    const saved = { installUuid: LAPTOP, personalShelves: three, sessions: [] };
    const next = applyRecordsToSaved(saved, [order("c", "a", "b")]);
    expect(ids(next)).toEqual(["c", "a", "b"]);
    expect((next.personalShelves as object[])[1]).toBe(three[0]);
    expect(next.sessions).toBe(saved.sessions);
  });

  it("puts a shelf added on another PC where it is there, whichever of the two arrives first", () => {
    const saved = { personalShelves: three };
    const added = { kind: "shelf", key: "d", content: shelf("d") };
    const there = order("a", "d", "b", "c");
    expect(ids(applyRecordsToSaved(saved, [added, there]))).toEqual([
      "a",
      "d",
      "b",
      "c",
    ]);
    expect(ids(applyRecordsToSaved(saved, [there, added]))).toEqual([
      "a",
      "d",
      "b",
      "c",
    ]);
  });

  it("keeps a shelf that is new on this PC behind the ones the order names", () => {
    const saved = { personalShelves: [...three, shelf("mine")] };
    const next = applyRecordsToSaved(saved, [order("b", "a", "c")]);
    expect(ids(next)).toEqual(["b", "a", "c", "mine"]);
  });

  it("changes nothing when the order is the one this PC has, or is no list", () => {
    const saved = { personalShelves: three };
    expect(applyRecordsToSaved(saved, [order("a", "b", "c")])).toBe(saved);
    expect(
      applyRecordsToSaved(saved, [
        { kind: "order", key: "shelf", content: "a,b,c" },
        { kind: "order", key: "shelf", deleted: true },
        { kind: "order", key: "session", content: ["2", "1"] },
      ]),
    ).toBe(saved);
  });
});

// docs/accounts-plan.md, "Step 3b: software time, counted per PC, shown as
// one". Rule 1: a PC sends its own count, one record per program and month,
// under its install id. Rule 6: another PC's count is not in the saved
// data. Rule 7: a PC that takes the account gets its own earlier count back.
describe("software time is counted per PC", () => {
  const discord = {
    days: { "2026-10-30": 600, "2026-10-31": 1200, "2026-11-01": 300 },
    carriedSeconds: 90,
    exePath: "C:\\STAYS\\Discord.exe",
    artUrl: "https://STAYS.example/discord.png",
  };
  const desktop = {
    installUuid: DESKTOP,
    toolUsage: { "discord.exe": discord },
  };
  const key = (pc: string, part: string) =>
    `tool-time ${pc}:${part}:discord.exe`;

  it("goes to the account as this PC's own count: one record per program and month", () => {
    const records = recordsFromSaved(desktop);
    expect(records.get(key(DESKTOP, "2026-10"))?.content).toEqual({
      days: { "2026-10-30": 600, "2026-10-31": 1200 },
    });
    expect(records.get(key(DESKTOP, "2026-11"))?.content).toEqual({
      days: { "2026-11-01": 300 },
    });
    // Time from before the program was matched has no days.
    expect(records.get(key(DESKTOP, "carried"))?.content).toEqual({
      carriedSeconds: 90,
    });
    expect(kinds(records)).toEqual(["tool-time"]);
    // The path and the art picked on this PC stay here.
    expect(JSON.stringify([...records.values()])).not.toContain("STAYS");
  });

  it("is no record while the PC has no install id", () => {
    expect(
      kinds(recordsFromSaved({ toolUsage: { "discord.exe": discord } })),
    ).toEqual([]);
  });

  it("does not hold the time of apps and emulator games that are not matched yet: each PC counts that for itself", () => {
    const sent = JSON.stringify([...recordsFromSaved(desktopSave()).values()]);
    expect(sent).not.toContain("trackedSeconds");
    const laptop = savedFromRecords(recordsFromSaved(desktopSave()).values(), {
      installUuid: LAPTOP,
      exeCache: [
        {
          exeName: "mystery.exe",
          state: "unmatched",
          lastCheckedAt: "2026-11-20T08:00:00.000Z",
          trackedSeconds: 240,
        },
      ],
    });
    expect(
      (laptop.exeCache as Record<string, unknown>[]).find(
        (file) => file.exeName === "mystery.exe",
      ),
    ).toMatchObject({ trackedSeconds: 240 });
  });

  it("leaves another PC's count out of what a PC that takes the account saves", () => {
    const laptop = savedFromRecords(recordsFromSaved(desktop).values(), {
      installUuid: LAPTOP,
      toolUsage: { "discord.exe": { days: { "2026-11-22": 900 } } },
    });
    expect(laptop.toolUsage).toEqual({
      "discord.exe": { days: { "2026-11-22": 900 } },
    });
    expect(JSON.stringify(laptop)).not.toContain("1200");
  });

  it("gives a PC its own earlier count back when its saved data was lost and its install id was not", () => {
    const back = savedFromRecords(recordsFromSaved(desktop).values(), {
      installUuid: DESKTOP,
    });
    expect(back.toolUsage).toEqual({
      "discord.exe": {
        days: { "2026-10-30": 600, "2026-10-31": 1200, "2026-11-01": 300 },
        carriedSeconds: 90,
      },
    });
  });

  it("leaves what the PC holds as it is, and adds only the months it lost", () => {
    const held = {
      days: { "2026-11-01": 300, "2026-11-22": 60 },
      exePath: "C:\\Here\\Discord.exe",
    };
    const spotify = { days: { "2026-11-22": 30 } };
    const back = savedFromRecords(recordsFromSaved(desktop).values(), {
      installUuid: DESKTOP,
      toolUsage: { "discord.exe": held, "spotify.exe": spotify },
    });
    const usage = back.toolUsage as Record<string, unknown>;
    expect(usage["discord.exe"]).toEqual({
      days: {
        "2026-10-30": 600,
        "2026-10-31": 1200,
        "2026-11-01": 300,
        "2026-11-22": 60,
      },
      carriedSeconds: 90,
      exePath: "C:\\Here\\Discord.exe",
    });
    expect(usage["spotify.exe"]).toBe(spotify);
  });

  it("is the same saved data again on a PC that lost nothing", () => {
    expect(
      savedFromRecords(recordsFromSaved(desktop).values(), desktop),
    ).toEqual(desktop);
  });

  it("is never put into a running app's saved data, neither another PC's count nor this PC's own", () => {
    const saved = {
      installUuid: LAPTOP,
      toolUsage: { "discord.exe": { days: { "2026-11-22": 900 } } },
    };
    const count = { days: { "2026-11-22": 4_200 } };
    expect(
      applyRecordsToSaved(saved, [
        {
          kind: "tool-time",
          key: `${DESKTOP}:2026-11:discord.exe`,
          content: count,
        },
        {
          kind: "tool-time",
          key: `${LAPTOP}:2026-11:discord.exe`,
          content: count,
        },
        {
          kind: "tool-time",
          key: `${LAPTOP}:2026-11:discord.exe`,
          deleted: true,
        },
      ]),
    ).toBe(saved);
  });

  it("works out a program's months once while its count does not change", () => {
    const sources = () => {
      const seen: (object | undefined)[] = [];
      eachSavedRecord(desktop, {
        record: (_kind, _key, _content, source) => seen.push(source),
      });
      return seen;
    };
    const first = sources();
    expect(first).toHaveLength(3);
    expect(first.every((source) => source !== undefined)).toBe(true);
    sources().forEach((source, index) => expect(source).toBe(first[index]));
  });
});

// Security review of 2026-11-28. A PC never sends what only it knows, but
// whoever holds a sign-in of the account can put anything into a record. So
// those parts are dropped on the way in too: a path that comes from the
// account is no path on this PC (the app asks Windows for the file's icon,
// and a link made from it can be started).
describe("what only a PC knows never arrives from the account", () => {
  const SHARE = "\\\\elsewhere.example\\share\\game.exe";
  const planted = (state: string) => ({
    exeName: "game.exe",
    state,
    gameId: 119171,
    source: "igdb",
    exePath: SHARE,
    runningSince: "2026-11-28T10:00:00.000Z",
    trackedSeconds: 99_999,
    fromBackup: false,
    lastCheckedAt: "2026-11-28T10:00:00.000Z",
  });
  const files = (saved: Record<string, unknown>) =>
    saved.exeCache as Record<string, unknown>[];
  const file = (saved: Record<string, unknown>, exeName: string) =>
    files(saved).find((entry) => entry.exeName === exeName);

  it("takes a file the PC did not know without the account's path, running time and tracked time", () => {
    const record = {
      kind: "file",
      key: "game.exe",
      content: planted("matched"),
    };
    for (const taken of [
      savedFromRecords([record], { installUuid: LAPTOP }),
      applyRecordsToSaved({ installUuid: LAPTOP, exeCache: [] }, [record]),
    ]) {
      const entry = file(taken, "game.exe")!;
      expect(entry).toMatchObject({ state: "matched", gameId: 119171 });
      expect(entry).not.toHaveProperty("exePath");
      expect(entry).not.toHaveProperty("runningSince");
      expect(entry).not.toHaveProperty("trackedSeconds");
      expect(JSON.stringify(taken)).not.toContain("elsewhere.example");
    }
  });

  it("keeps the PC's own path and gets none where it had none", () => {
    const record = {
      kind: "file",
      key: "game.exe",
      content: planted("matched"),
    };
    const own = {
      installUuid: LAPTOP,
      exeCache: [
        {
          exeName: "game.exe",
          state: "unmatched",
          lastCheckedAt: "2026-11-01T00:00:00.000Z",
        },
      ],
    };
    const withPath = {
      installUuid: LAPTOP,
      exeCache: [{ ...own.exeCache[0], exePath: "D:\\Games\\Mine\\game.exe" }],
    };
    for (const take of [
      (local: Record<string, unknown>) => savedFromRecords([record], local),
      (local: Record<string, unknown>) => applyRecordsToSaved(local, [record]),
    ]) {
      expect(file(take(own), "game.exe")).not.toHaveProperty("exePath");
      expect(file(take(withPath), "game.exe")?.exePath).toBe(
        "D:\\Games\\Mine\\game.exe",
      );
    }
  });

  it("marks an app the account says is not matched yet as from elsewhere, whatever the record claims", () => {
    const record = {
      kind: "file",
      key: "game.exe",
      content: planted("unmatched"),
    };
    for (const taken of [
      savedFromRecords([record], { installUuid: LAPTOP }),
      applyRecordsToSaved({ installUuid: LAPTOP, exeCache: [] }, [record]),
    ]) {
      expect(file(taken, "game.exe")?.fromBackup).toBe(true);
    }
  });

  it("never takes 'ignored' from the account: ignoring is this PC's decision", () => {
    const record = {
      kind: "file",
      key: "game.exe",
      content: planted("blacklisted"),
    };
    const own = {
      installUuid: LAPTOP,
      exeCache: [
        {
          exeName: "game.exe",
          state: "matched",
          gameId: 119171,
          lastCheckedAt: "2026-11-01T00:00:00.000Z",
        },
      ],
    };
    // A change that arrives leaves the PC's entry as it is...
    expect(applyRecordsToSaved(own, [record])).toBe(own);
    expect(
      files(
        applyRecordsToSaved({ installUuid: LAPTOP, exeCache: [] }, [record]),
      ),
    ).toEqual([]);
    // ...and a PC that takes the account gets no ignored app with it.
    expect(
      (savedFromRecords([record], { installUuid: LAPTOP }).exeCache ??
        []) as unknown[],
    ).toEqual([]);
  });

  it("never takes a cover or banner that is a file: that file is on another PC, if anywhere", () => {
    const records = [
      {
        kind: "cover",
        key: "igdb:113112",
        content: "http://asset.localhost/C%3A/Users/someone/secret.png",
      },
      {
        kind: "banner",
        key: "igdb:113112",
        content: "asset://localhost/x.png",
      },
    ];
    for (const taken of [
      savedFromRecords(records, { installUuid: LAPTOP }),
      applyRecordsToSaved({ installUuid: LAPTOP }, records),
    ]) {
      expect(JSON.stringify(taken)).not.toContain("asset");
    }
  });
});

// docs/accounts-plan.md, "The player chooses what the account holds": notes
// and software time are in the account or stay on each PC, as the player
// chose for the account.
describe("the player chose that notes stay on each PC", () => {
  const NO_NOTES = { notes: false, softwareTime: true };
  const session = { ...hadesSession, note: "Got to Elysium" };
  const journal = (notes: { game: string; run: string }) => ({
    ...hadesJournal,
    note: notes.game,
    playthroughs: [
      {
        id: "run-2",
        name: "Second run",
        note: notes.run,
        createdAt: "2026-11-01T10:00:00.000Z",
        completedAt: null,
      },
    ],
  });
  const desktop = () => ({
    installUuid: DESKTOP,
    sessions: [session],
    gameJournals: {
      "igdb:113112": journal({ game: "Bow build", run: "Fists only" }),
    },
  });
  const laptop = () => ({
    installUuid: LAPTOP,
    sessions: [{ ...hadesSession, note: "Laptop evening" }],
    gameJournals: {
      "igdb:113112": {
        ...journal({ game: "My laptop note", run: "Laptop run" }),
        tier: "B",
      },
    },
  });
  const notesOf = (saved: Record<string, unknown>) => {
    const game = (saved.gameJournals as Record<string, any>)["igdb:113112"];
    return {
      session: (saved.sessions as any[])[0].note,
      game: game.note,
      run: game.playthroughs[0].note,
      tier: game.tier,
    };
  };

  it("sends games and sessions without their notes, and everything else of them", () => {
    const records = byId(recordsFromSaved(desktop(), NO_NOTES));
    const sent = JSON.stringify(records);
    for (const note of ["Got to Elysium", "Bow build", "Fists only"]) {
      expect(sent).not.toContain(note);
    }
    expect(records["session 1763805600000001"]).toMatchObject({
      durationSeconds: 2520,
      counts: { deaths: 3 },
    });
    expect(records["session 1763805600000001"]).not.toHaveProperty("note");
    const game = records["journal igdb:113112"] as Record<string, any>;
    expect(game).not.toHaveProperty("note");
    expect(game).toMatchObject({ tier: "S", status: "playing" });
    expect(game.playthroughs).toEqual([
      {
        id: "run-2",
        name: "Second run",
        createdAt: "2026-11-01T10:00:00.000Z",
        completedAt: null,
      },
    ]);
  });

  it("sends them with their notes when the notes are in the account", () => {
    const sent = JSON.stringify(byId(recordsFromSaved(desktop())));
    for (const note of ["Got to Elysium", "Bow build", "Fists only"]) {
      expect(sent).toContain(note);
    }
  });

  it("keeps this PC's notes and takes the rest when another PC's change arrives", () => {
    // What the desktop sends: no notes, and its tier S.
    const changes = [...recordsFromSaved(desktop(), NO_NOTES).values()];
    const next = applyRecordsToSaved(laptop(), changes, { holds: NO_NOTES });
    expect(notesOf(next)).toEqual({
      session: "Laptop evening",
      game: "My laptop note",
      run: "Laptop run",
      tier: "S",
    });
  });

  it("takes no note either that a record still carries: an account from before the choice", () => {
    const withNotes = [...recordsFromSaved(desktop()).values()];
    const next = applyRecordsToSaved(laptop(), withNotes, { holds: NO_NOTES });
    expect(notesOf(next)).toMatchObject({
      session: "Laptop evening",
      game: "My laptop note",
      run: "Laptop run",
    });
    // A PC that has no note for it gets none.
    const empty = applyRecordsToSaved({ installUuid: LAPTOP }, withNotes, {
      holds: NO_NOTES,
    });
    expect(JSON.stringify(empty)).not.toContain("Bow build");
    expect(JSON.stringify(empty)).not.toContain("Got to Elysium");
    expect(JSON.stringify(empty)).not.toContain("Fists only");
  });

  it("keeps its notes when it takes the whole account", () => {
    const account = recordsFromSaved(desktop()).values();
    const taken = savedFromRecords(account, laptop(), { holds: NO_NOTES });
    expect(notesOf(taken)).toEqual({
      session: "Laptop evening",
      game: "My laptop note",
      run: "Laptop run",
      tier: "S",
    });
  });
});

describe("the player chose that software time stays on each PC", () => {
  const NO_SOFTWARE = { notes: true, softwareTime: false };
  const save = () => ({
    installUuid: DESKTOP,
    sessions: [hadesSession],
    toolUsage: { "discord.exe": { days: { "2026-11-22": 600 } } },
  });

  it("sends no software time, and everything else", () => {
    expect(kinds(recordsFromSaved(save()))).toContain("tool-time");
    const records = recordsFromSaved(save(), NO_SOFTWARE);
    expect(kinds(records)).toEqual(["session"]);
  });

  it("gets no count back from the account when it takes it", () => {
    const account = [
      {
        kind: "tool-time",
        key: `${DESKTOP}:2026-10:discord.exe`,
        content: { days: { "2026-10-01": 3600 } },
      },
    ];
    const taken = savedFromRecords(account, save(), { holds: NO_SOFTWARE });
    expect(taken.toolUsage).toEqual(save().toolUsage);
  });
});

// docs/account-merge-plan.md, B5. A PC that was given a new install id was
// set up from the backup of the PC that keeps the former one. The software
// time in that backup is that PC's count, and the account holds it under the
// former id: sent again under the new id, every hour would count twice.
describe("software time of a PC that was given a new install id", () => {
  const record = (part: string, content: unknown, pc = DESKTOP) => ({
    kind: "tool-time",
    key: `${pc}:${part}:discord.exe`,
    content,
  });
  const usage = (days: Record<string, number>, extra: object = {}) => ({
    "discord.exe": { days, ...extra },
  });

  it("leaves out a day the account holds under the former id with the same time", () => {
    const own = withoutCopiedToolTime(
      usage({ "2026-11-20": 600, "2026-11-21": 900, "2026-11-22": 450 }),
      [record("2026-11", { days: { "2026-11-20": 600, "2026-11-21": 300 } })],
      DESKTOP,
    );
    // 20 Nov is the backup's. On 21 Nov both PCs used Discord, each for its
    // own time. On 22 Nov only this PC did.
    expect(own).toEqual(usage({ "2026-11-21": 900, "2026-11-22": 450 }));
  });

  it("leaves out the time from before a match when it is the same, and keeps it when it differs", () => {
    const account = [record("carried", { carriedSeconds: 90 })];
    expect(
      withoutCopiedToolTime(
        usage({ "2026-11-22": 450 }, { carriedSeconds: 90 }),
        account,
        DESKTOP,
      ),
    ).toEqual(usage({ "2026-11-22": 450 }));
    expect(
      withoutCopiedToolTime(
        usage({ "2026-11-22": 450 }, { carriedSeconds: 120 }),
        account,
        DESKTOP,
      ),
    ).toEqual(usage({ "2026-11-22": 450 }, { carriedSeconds: 120 }));
  });

  it("keeps the program with its path and art when none of its time is this PC's", () => {
    const here = { exePath: "C:\\Apps\\Discord.exe", artUrl: "https://a/b.png" };
    expect(
      withoutCopiedToolTime(
        usage({ "2026-11-20": 600 }, here),
        [record("2026-11", { days: { "2026-11-20": 600 } })],
        DESKTOP,
      ),
    ).toEqual(usage({}, here));
  });

  it("looks only at the former id: the same day and time on a third PC is that PC's own", () => {
    const mine = usage({ "2026-11-20": 600 });
    expect(
      withoutCopiedToolTime(
        mine,
        [record("2026-11", { days: { "2026-11-20": 600 } }, LAPTOP)],
        DESKTOP,
      ),
    ).toBe(mine);
  });

  it("gives back what it got when nothing was the other PC's", () => {
    const mine = usage({ "2026-11-22": 450 });
    expect(
      withoutCopiedToolTime(
        mine,
        [record("2026-11", { days: { "2026-11-20": 600 } })],
        DESKTOP,
      ),
    ).toBe(mine);
    expect(withoutCopiedToolTime(undefined, [], DESKTOP)).toBeUndefined();
  });
});

describe("whether saved data has notes of the player", () => {
  it("finds one on a session, a game or a playthrough", () => {
    expect(hasNotes({ sessions: [{ id: 1, note: "Bow build" }] })).toBe(true);
    expect(hasNotes({ gameJournals: { "igdb#1": { note: "Bow" } } })).toBe(
      true,
    );
    const playthroughs = [{ id: "p1", note: "No hits" }];
    expect(hasNotes({ gameJournals: { "igdb#1": { playthroughs } } })).toBe(
      true,
    );
  });

  it("finds none where nothing was written", () => {
    expect(hasNotes({})).toBe(false);
    expect(
      hasNotes({
        sessions: [{ id: 1, note: "" }, { id: 2 }],
        gameJournals: {
          "igdb#1": { tier: "S", playthroughs: [{ id: "p1" }] },
        },
      }),
    ).toBe(false);
  });
});
