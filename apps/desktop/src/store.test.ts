import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  canCancelCommunitySuggestion,
  canSuggestCustomGameToCommunity,
  canSwitchApprovedSuggestionToCommunity,
  canonicalGameKey,
  createGameIdentityResolver,
  createLibraryExeCacheSelector,
  findPendingCommunitySuggestionEntry,
  resolvedCanonicalGameKey,
  useAppStore,
  useProcessScan,
  useRuntimeLog,
  withAddedAt,
  type ExeCacheEntry,
} from "./store";
import { MAX_STORED_SESSIONS } from "@playcounter/core/sessionPersistence";
import { manualLaunchTargetKey } from "@playcounter/core/gameLaunch";
import {
  DISCOVERED_REVIEW_REMINDER_ID,
  evaluateDiscoveredReviewReminder,
} from "./discoveredReminder";

describe("custom game community suggestion eligibility", () => {
  it("allows a new suggestion after the previous one was rejected", () => {
    expect(
      canSuggestCustomGameToCommunity({
        source: "custom",
        exeName: "Palworld.exe",
        communitySuggestionId: 84,
        communitySuggestionStatus: "rejected",
      }),
    ).toBe(true);
  });

  it("does not allow duplicate actions while a suggestion is pending or approved", () => {
    for (const status of ["pending", "verified"] as const) {
      expect(
        canSuggestCustomGameToCommunity({
          source: "custom",
          exeName: "Palworld.exe",
          communitySuggestionId: 84,
          communitySuggestionStatus: status,
        }),
      ).toBe(false);
    }
  });

  it("only allows cancellation while a custom game suggestion is pending", () => {
    expect(
      canCancelCommunitySuggestion({
        source: "custom",
        exeName: "Palworld.exe",
        communitySuggestionId: 84,
        communitySuggestionStatus: "pending",
      }),
    ).toBe(true);
    expect(
      canCancelCommunitySuggestion({
        source: "custom",
        exeName: "Legacy.exe",
        communitySuggestionId: 85,
        communitySuggestionVerified: false,
      }),
    ).toBe(true);

    for (const status of ["verified", "rejected"] as const) {
      expect(
        canCancelCommunitySuggestion({
          source: "custom",
          exeName: "Palworld.exe",
          communitySuggestionId: 84,
          communitySuggestionStatus: status,
        }),
      ).toBe(false);
    }
    expect(
      canCancelCommunitySuggestion({
        source: "custom",
        exeName: "Palworld.exe",
      }),
    ).toBe(false);
    expect(
      canCancelCommunitySuggestion({
        source: "community",
        exeName: "Palworld.exe",
        communitySuggestionId: 84,
        communitySuggestionStatus: "pending",
      }),
    ).toBe(false);
  });

  it("finds the exact pending executable on a grouped library card", () => {
    const exeCache = new Map([
      [
        "primary.exe",
        {
          exeName: "Primary.exe",
          state: "matched" as const,
          source: "custom" as const,
          lastCheckedAt: "2026-08-23T00:00:00.000Z",
        },
      ],
      [
        "pending.exe",
        {
          exeName: "Pending.exe",
          state: "matched" as const,
          source: "custom" as const,
          communitySuggestionId: 42,
          communitySuggestionStatus: "pending" as const,
          lastCheckedAt: "2026-08-23T00:00:00.000Z",
        },
      ],
      [
        "later.exe",
        {
          exeName: "Later.exe",
          state: "matched" as const,
          source: "custom" as const,
          communitySuggestionId: 84,
          communitySuggestionStatus: "pending" as const,
          lastCheckedAt: "2026-08-23T00:00:00.000Z",
        },
      ],
    ]);

    expect(
      findPendingCommunitySuggestionEntry(
        ["Primary.exe", "Pending.exe", "Later.exe"],
        exeCache,
      ),
    ).toEqual({
      ref: { kind: "exe", key: "pending.exe" },
      exeName: "Pending.exe",
      gameId: 42,
    });
    expect(
      findPendingCommunitySuggestionEntry(["Primary.exe"], exeCache),
    ).toBeNull();
  });
});

describe("approved community suggestion switch", () => {
  const approvedSuggestion = {
    communitySuggestionId: 42,
    communitySuggestionVerified: true,
  };

  it("is offered only while the game is still custom", () => {
    expect(
      canSwitchApprovedSuggestionToCommunity({
        ...approvedSuggestion,
        source: "custom",
      }),
    ).toBe(true);
    expect(
      canSwitchApprovedSuggestionToCommunity({
        ...approvedSuggestion,
        source: "community",
      }),
    ).toBe(false);
    expect(
      canSwitchApprovedSuggestionToCommunity({
        ...approvedSuggestion,
        source: "igdb",
      }),
    ).toBe(false);
  });

  it("is not offered before approval", () => {
    expect(
      canSwitchApprovedSuggestionToCommunity({
        source: "custom",
        communitySuggestionId: 42,
        communitySuggestionVerified: false,
      }),
    ).toBe(false);
  });
});

beforeEach(() => {
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: { getItem: () => null, setItem: vi.fn() },
  });
  useAppStore.setState({
    installUuid: null,
    contributionOwnerUuid: null,
    seenContributionStatus: {},
    contributionCounts: { suggested: 0, verified: 0, pending: 0, rejected: 0 },
    notifications: [],
    discoveredReviewReminder: null,
    awardedMilestones: [],
    archivedSeconds: 0,
    archivedGameSeconds: {},
    playtimeAdjustments: {},
    collapsedSections: [],
    autoDetectedGameKeys: [],
    ignoredProcesses: new Set(),
    userIgnoredProcesses: new Set(),
    launchTargets: new Map(),
    manualLaunchTargets: new Map(),
    emulatorAutoBinaries: new Map(),
    emulatorManualBinaries: new Map(),
    emulatorAutoLaunchTargets: new Map(),
    emulatorManualLaunchTargets: new Map(),
    emulatorLaunchCandidates: new Map(),
    settings: {
      ...useAppStore.getState().settings,
      desktopOverlaysEnabled: true,
      overlayFirstDetections: true,
      overlaySessionStarts: true,
      overlaySessionSummaries: true,
      overlayMilestones: true,
      overlayActionRequired: true,
      overlayDiscoveries: false,
      rememberLaunchPaths: true,
      gameLaunchingEnabled: false,
      controllerNavigationEnabled: false,
    },
  });
});

describe("launch target state", () => {
  it("defaults launcher control to off", () => {
    expect(useAppStore.getState().settings).toMatchObject({
      rememberLaunchPaths: true,
      gameLaunchingEnabled: false,
      controllerNavigationEnabled: false,
    });
  });

  it("forgets every launch path and blocks new ones when storage is disabled", () => {
    const owner = { gameId: 42, source: "igdb" as const };
    const executable = {
      exeName: "Game.exe",
      path: String.raw`C:\Games\Game.exe`,
      owner,
    };
    const emulatorBinary = {
      emulatorId: "dolphin",
      exePath: String.raw`C:\Emulators\Dolphin.exe`,
      setAt: "auto",
    };
    const emulatorTarget = {
      contentKey: "dolphin:rom:game.rvz",
      emulatorId: "dolphin",
      filePath: String.raw`D:\Games\Game.rvz`,
      setAt: "auto",
    };
    useAppStore.getState().setLaunchTarget(executable);
    useAppStore.getState().setManualLaunchTarget(executable);
    useAppStore.getState().setEmulatorAutoBinary(emulatorBinary);
    useAppStore.getState().setEmulatorManualBinary(emulatorBinary);
    useAppStore.getState().setEmulatorAutoLaunchTarget(emulatorTarget);
    useAppStore.getState().setEmulatorManualLaunchTarget(emulatorTarget);
    useAppStore
      .getState()
      .setEmulatorLaunchCandidates([
        { ...emulatorTarget, displayName: "Game.rvz" },
      ]);
    useAppStore.getState().setLauncherSetting("gameLaunchingEnabled", true);
    useAppStore
      .getState()
      .setLauncherSetting("controllerNavigationEnabled", true);

    useAppStore.getState().setLauncherSetting("rememberLaunchPaths", false);

    expect(useAppStore.getState().settings).toMatchObject({
      rememberLaunchPaths: false,
      gameLaunchingEnabled: false,
      controllerNavigationEnabled: false,
    });
    expect(useAppStore.getState().launchTargets.size).toBe(0);
    expect(useAppStore.getState().manualLaunchTargets.size).toBe(0);
    expect(useAppStore.getState().emulatorAutoBinaries.size).toBe(0);
    expect(useAppStore.getState().emulatorManualBinaries.size).toBe(0);
    expect(useAppStore.getState().emulatorAutoLaunchTargets.size).toBe(0);
    expect(useAppStore.getState().emulatorManualLaunchTargets.size).toBe(0);
    expect(useAppStore.getState().emulatorLaunchCandidates.size).toBe(0);

    useAppStore.getState().setLaunchTarget(executable);
    useAppStore.getState().setManualLaunchTarget(executable);
    useAppStore.getState().setEmulatorAutoBinary(emulatorBinary);
    useAppStore.getState().setEmulatorManualBinary(emulatorBinary);
    useAppStore.getState().setEmulatorAutoLaunchTarget(emulatorTarget);
    useAppStore.getState().setEmulatorManualLaunchTarget(emulatorTarget);
    useAppStore
      .getState()
      .setEmulatorLaunchCandidates([
        { ...emulatorTarget, displayName: "Game.rvz" },
      ]);
    expect(useAppStore.getState().launchTargets.size).toBe(0);
    expect(useAppStore.getState().manualLaunchTargets.size).toBe(0);
    expect(useAppStore.getState().emulatorAutoBinaries.size).toBe(0);
    expect(useAppStore.getState().emulatorManualBinaries.size).toBe(0);
    expect(useAppStore.getState().emulatorAutoLaunchTargets.size).toBe(0);
    expect(useAppStore.getState().emulatorManualLaunchTargets.size).toBe(0);
    expect(useAppStore.getState().emulatorLaunchCandidates.size).toBe(0);
  });

  it("keys targets case-insensitively", () => {
    useAppStore.getState().setLaunchTarget({
      exeName: "Game.exe",
      path: String.raw`C:\Games\Game.exe`,
      owner: { gameId: 42, source: "igdb" },
    });
    expect(useAppStore.getState().launchTargets.has("game.exe")).toBe(true);

    useAppStore.getState().removeLaunchTarget("GAME.EXE");
    expect(useAppStore.getState().launchTargets.size).toBe(0);
  });

  it("stores manual targets by owner and replaces every alias atomically", () => {
    const oldOwner = { gameId: -1, source: "custom" as const };
    const currentOwner = { gameId: 42, source: "community" as const };
    const aliases = [oldOwner, currentOwner];
    useAppStore.getState().setManualLaunchTarget({
      exeName: "OldLauncher.exe",
      path: String.raw`C:\Games\OldLauncher.exe`,
      owner: oldOwner,
    });

    useAppStore.getState().setManualLaunchTarget(
      {
        exeName: "Launcher.exe",
        path: String.raw`D:\Games\Launcher.exe`,
        owner: currentOwner,
      },
      aliases,
    );

    expect(useAppStore.getState().manualLaunchTargets.size).toBe(1);
    expect(
      useAppStore
        .getState()
        .manualLaunchTargets.has(manualLaunchTargetKey(oldOwner)),
    ).toBe(false);
    expect(
      useAppStore
        .getState()
        .manualLaunchTargets.get(manualLaunchTargetKey(currentOwner)),
    ).toMatchObject({ exeName: "Launcher.exe" });
  });

  it("allows different games to use the same launcher basename", () => {
    const firstOwner = { gameId: 1, source: "igdb" as const };
    const secondOwner = { gameId: 2, source: "igdb" as const };
    for (const [owner, path] of [
      [firstOwner, String.raw`C:\First\Launcher.exe`],
      [secondOwner, String.raw`D:\Second\Launcher.exe`],
    ] as const) {
      useAppStore.getState().setManualLaunchTarget({
        exeName: "Launcher.exe",
        path,
        owner,
      });
    }

    expect(useAppStore.getState().manualLaunchTargets.size).toBe(2);
  });

  it("forgets regular executable paths without clearing emulator paths", () => {
    const owner = { gameId: 42, source: "igdb" as const };
    useAppStore.getState().setManualLaunchTarget({
      exeName: "Launcher.exe",
      path: String.raw`C:\Games\Launcher.exe`,
      owner,
    });
    expect(useAppStore.getState().manualLaunchTargets.size).toBe(1);

    useAppStore.getState().setLaunchTarget({
      exeName: "Game.exe",
      path: String.raw`C:\Games\Game.exe`,
      owner,
    });
    useAppStore.getState().setEmulatorAutoBinary({
      emulatorId: "dolphin",
      exePath: String.raw`C:\Emulators\Dolphin.exe`,
      setAt: "auto",
    });

    useAppStore.getState().forgetExecutableLaunchTargets();

    expect(useAppStore.getState().launchTargets.size).toBe(0);
    expect(useAppStore.getState().manualLaunchTargets.size).toBe(0);
    expect(useAppStore.getState().emulatorAutoBinaries.size).toBe(1);
  });

  it("keeps learned emulator paths sticky and lets manual choices win", () => {
    const automatic = {
      emulatorId: "dolphin",
      exePath: String.raw`C:\Auto\Dolphin.exe`,
      setAt: "auto",
    };
    useAppStore.getState().setEmulatorAutoBinary(automatic);
    useAppStore.getState().setEmulatorAutoBinary({
      ...automatic,
      exePath: String.raw`C:\Other\Dolphin.exe`,
    });
    expect(useAppStore.getState().emulatorAutoBinaries.get("dolphin")).toBe(
      automatic,
    );

    useAppStore.getState().setEmulatorManualBinary({
      ...automatic,
      exePath: String.raw`D:\Manual\Dolphin.exe`,
      setAt: "manual",
    });
    expect(useAppStore.getState().emulatorAutoBinaries.size).toBe(1);
    expect(useAppStore.getState().emulatorManualBinaries.size).toBe(1);

    const owner = { gameId: 42, source: "igdb" as const };
    useAppStore.getState().setLaunchTarget({
      exeName: "Game.exe",
      path: String.raw`C:\Games\Game.exe`,
      owner,
    });
    useAppStore.getState().setEmulatorAutoLaunchTarget({
      contentKey: "dolphin:rom:game.rvz",
      emulatorId: "dolphin",
      filePath: String.raw`D:\Games\Game.rvz`,
      setAt: "auto",
    });
    useAppStore.getState().setEmulatorManualLaunchTarget({
      contentKey: "dolphin:title_id:game",
      emulatorId: "dolphin",
      filePath: String.raw`D:\Games\Other Game.rvz`,
      setAt: "manual",
    });
    useAppStore.getState().setEmulatorLaunchCandidates([
      {
        contentKey: "dolphin:rom:candidate.rvz",
        emulatorId: "dolphin",
        filePath: String.raw`D:\Games\Candidate.rvz`,
        displayName: "Candidate.rvz",
        setAt: "candidate",
      },
    ]);

    useAppStore.getState().forgetEmulatorLaunchTargets();

    expect(useAppStore.getState().emulatorAutoBinaries.size).toBe(0);
    expect(useAppStore.getState().emulatorManualBinaries.size).toBe(0);
    expect(useAppStore.getState().emulatorAutoLaunchTargets.size).toBe(0);
    expect(useAppStore.getState().emulatorManualLaunchTargets.size).toBe(0);
    expect(useAppStore.getState().emulatorLaunchCandidates.size).toBe(0);
    expect(useAppStore.getState().launchTargets.size).toBe(1);
  });

  it("keeps launching opt-in and turns controller control off with it", () => {
    useAppStore
      .getState()
      .setLauncherSetting("controllerNavigationEnabled", true);
    expect(useAppStore.getState().settings.controllerNavigationEnabled).toBe(
      false,
    );

    useAppStore.getState().setLauncherSetting("gameLaunchingEnabled", true);
    useAppStore
      .getState()
      .setLauncherSetting("controllerNavigationEnabled", true);
    expect(useAppStore.getState().settings).toMatchObject({
      gameLaunchingEnabled: true,
      controllerNavigationEnabled: true,
    });

    useAppStore.getState().setLauncherSetting("gameLaunchingEnabled", false);
    expect(useAppStore.getState().settings).toMatchObject({
      gameLaunchingEnabled: false,
      controllerNavigationEnabled: false,
    });
  });
});

describe("desktop overlay settings", () => {
  it("persists the chosen monitor with the notification settings", async () => {
    useAppStore.getState().setOverlayMonitor("display-two");
    await Promise.resolve();
    const saved = vi.mocked(globalThis.localStorage.setItem).mock.calls.at(-1);
    expect(JSON.parse(saved![1]).settings.overlayMonitor).toBe("display-two");
    useAppStore.getState().setOverlayMonitor("primary");
    await Promise.resolve();
  });

  it("defaults notifications on with discoveries, playthrough names, notes, and note actions off", () => {
    expect(useAppStore.getInitialState().settings).toMatchObject({
      desktopOverlaysEnabled: true,
      overlayMonitor: "primary",
      overlayFirstDetections: true,
      overlaySessionStarts: true,
      overlayPlaythroughNames: false,
      overlayGameNotes: false,
      overlayUpdateNote: false,
      overlaySessionSummaries: true,
      overlayMilestones: true,
      overlayActionRequired: true,
      overlayDiscoveries: false,
    });
  });
});

describe("automatic detection identity", () => {
  it("records every alias on the first detection", () => {
    expect(
      useAppStore
        .getState()
        .recordAutomaticDetection(["igdb#900", "community:41"]),
    ).toBe(true);
    expect(useAppStore.getState().autoDetectedGameKeys).toEqual([
      "igdb#900",
      "community:41",
    ]);
  });

  it("widens partially overlapping aliases without reporting another first", async () => {
    useAppStore.setState({ autoDetectedGameKeys: ["community:41"] });
    expect(
      useAppStore
        .getState()
        .recordAutomaticDetection(["igdb#900", "community:41"]),
    ).toBe(false);
    expect(useAppStore.getState().autoDetectedGameKeys).toContain("igdb#900");
    await Promise.resolve();
    expect(globalThis.localStorage.setItem).toHaveBeenCalled();

    expect(
      useAppStore.getState().recordAutomaticDetection(["igdb#900", "igdb:900"]),
    ).toBe(false);
  });

  it("records detections independently from the overlay master", () => {
    useAppStore.setState((state) => ({
      settings: { ...state.settings, desktopOverlaysEnabled: false },
    }));
    expect(useAppStore.getState().recordAutomaticDetection(["custom:-1"])).toBe(
      true,
    );
    expect(useAppStore.getState().autoDetectedGameKeys).toEqual(["custom:-1"]);
  });

  it("carries a known local identity forward when a game is rekeyed", () => {
    useAppStore.setState({ autoDetectedGameKeys: ["custom:-1"] });
    useAppStore
      .getState()
      .carryAutoDetectedGameKey("custom:-1", "community:42");
    expect(useAppStore.getState().autoDetectedGameKeys).toEqual([
      "custom:-1",
      "community:42",
    ]);
  });
});

describe("section collapse preferences", () => {
  it("toggles sections independently", () => {
    useAppStore.getState().toggleSectionCollapsed("history.timeline");
    expect(useAppStore.getState().collapsedSections).toEqual([
      "history.timeline",
    ]);

    useAppStore.getState().toggleSectionCollapsed("achievements.total");
    expect(useAppStore.getState().collapsedSections).toEqual([
      "history.timeline",
      "achievements.total",
    ]);

    useAppStore.getState().toggleSectionCollapsed("history.timeline");
    expect(useAppStore.getState().collapsedSections).toEqual([
      "achievements.total",
    ]);
  });
});

describe("toasts", () => {
  it("stacks at most two, so quick Ignore clicks keep the button free", () => {
    useAppStore.setState({ toasts: [] });
    for (const exeName of ["Steam.exe", "Discord.exe", "Spotify.exe"]) {
      useAppStore
        .getState()
        .addToast({ tone: "success", title: `${exeName} ignored` });
    }
    const titles = useAppStore.getState().toasts.map((toast) => toast.title);
    expect(titles).toHaveLength(2);
    expect(titles).toEqual(
      expect.arrayContaining(["Spotify.exe ignored", "Discord.exe ignored"]),
    );
  });
});

describe("ignored process sharing preference", () => {
  it("updates and persists automatic sharing", async () => {
    const originalSettings = useAppStore.getState().settings;
    try {
      useAppStore.getState().setAutoShareIgnoredProcesses(true);

      expect(useAppStore.getState().settings.autoShareIgnoredProcesses).toBe(
        true,
      );
      await Promise.resolve();
      expect(globalThis.localStorage.setItem).toHaveBeenCalled();
    } finally {
      useAppStore.setState({ settings: originalSettings });
    }
  });
});

describe("My Games presentation settings", () => {
  it("persists card size, sort, and badge visibility independently", async () => {
    const originalSettings = useAppStore.getState().settings;
    try {
      useAppStore.getState().setMyGamesCardSize("list");
      useAppStore.getState().setMyGamesSortKey("name");
      useAppStore.getState().setMyGamesShowOriginBadges(false);
      useAppStore.getState().setMyGamesShowMatchBadges(true);

      expect(useAppStore.getState().settings).toMatchObject({
        libraryCardSize: "list",
        librarySortKey: "name",
        libraryShowOriginBadges: false,
        libraryShowMatchBadges: true,
      });
      await Promise.resolve();
      expect(globalThis.localStorage.setItem).toHaveBeenCalled();
    } finally {
      useAppStore.setState({ settings: originalSettings });
    }
  });

  it("persists the summary row toggle and the chosen cards", async () => {
    const originalSettings = useAppStore.getState().settings;
    try {
      useAppStore.getState().setMyGamesShowStatCards(false);
      useAppStore.getState().setMyGamesStatCards(["games", "installed"]);

      expect(useAppStore.getState().settings).toMatchObject({
        libraryShowStatCards: false,
        libraryStatCards: ["games", "installed"],
      });
      await Promise.resolve();
      expect(globalThis.localStorage.setItem).toHaveBeenCalled();
    } finally {
      useAppStore.setState({ settings: originalSettings });
    }
  });

  it("keeps the importer provider in session state", () => {
    const originalProvider = useAppStore.getState().libraryImportProvider;
    const originalSettings = useAppStore.getState().settings;
    useAppStore.getState().setLibraryImportProvider("steam");
    expect(useAppStore.getState().libraryImportProvider).toBe("steam");
    expect(useAppStore.getState().settings).toBe(originalSettings);
    useAppStore.setState({ libraryImportProvider: originalProvider });
  });
});

describe("ignored emulator settings", () => {
  it("normalizes, de-duplicates, and restores emulator ids", () => {
    const originalSettings = useAppStore.getState().settings;
    try {
      useAppStore.setState({
        settings: { ...originalSettings, ignoredEmulatorIds: [] },
      });
      useAppStore.getState().setEmulatorIgnoredSetting("DOSBox", true);
      useAppStore.getState().setEmulatorIgnoredSetting("dosbox", true);
      expect(useAppStore.getState().settings.ignoredEmulatorIds).toEqual([
        "dosbox",
      ]);

      useAppStore.getState().setEmulatorIgnoredSetting("dosbox", false);
      expect(useAppStore.getState().settings.ignoredEmulatorIds).toEqual([]);
    } finally {
      useAppStore.setState({ settings: originalSettings });
    }
  });
});

describe("discovered review reminder attention", () => {
  const oldReminder = {
    notifiedAt: "2026-08-01T00:00:00.000Z",
    notifiedCount: 12,
  };
  const unreadCard = {
    id: DISCOVERED_REVIEW_REMINDER_ID,
    kind: "discovered-review" as const,
    title: "🧹 12 apps are waiting for review",
    createdAt: oldReminder.notifiedAt,
  };

  it("anchors the cooldown when an unread reminder is read", () => {
    const before = Date.now();
    useAppStore.setState({
      notifications: [unreadCard],
      discoveredReviewReminder: oldReminder,
    });

    useAppStore.getState().markAllNotificationsRead();

    const state = useAppStore.getState();
    const readAt = state.notifications[0]?.readAt;
    expect(readAt).toBeTruthy();
    expect(state.discoveredReviewReminder).toEqual({
      notifiedAt: readAt,
      notifiedCount: 12,
    });
    expect(Date.parse(readAt ?? "")).toBeGreaterThanOrEqual(before);
  });

  it("does not move the cooldown when an already-read card is viewed again", () => {
    useAppStore.setState({
      notifications: [{ ...unreadCard, readAt: "2026-08-02T00:00:00.000Z" }],
      discoveredReviewReminder: oldReminder,
    });

    useAppStore.getState().markAllNotificationsRead();

    expect(useAppStore.getState().discoveredReviewReminder).toEqual(
      oldReminder,
    );
  });

  it("anchors dismiss and clear only while the reminder card is present", () => {
    useAppStore.setState({
      notifications: [unreadCard],
      discoveredReviewReminder: oldReminder,
    });
    useAppStore.getState().dismissNotification(DISCOVERED_REVIEW_REMINDER_ID);
    const dismissed = useAppStore.getState().discoveredReviewReminder;
    expect(Date.parse(dismissed?.notifiedAt ?? "")).toBeGreaterThan(
      Date.parse(oldReminder.notifiedAt),
    );

    useAppStore.setState({
      notifications: [unreadCard],
      discoveredReviewReminder: oldReminder,
    });
    useAppStore.getState().clearNotifications();
    const cleared = useAppStore.getState().discoveredReviewReminder;
    expect(Date.parse(cleared?.notifiedAt ?? "")).toBeGreaterThan(
      Date.parse(oldReminder.notifiedAt),
    );

    useAppStore.setState({
      notifications: [],
      discoveredReviewReminder: oldReminder,
    });
    useAppStore.getState().clearNotifications();
    expect(useAppStore.getState().discoveredReviewReminder).toEqual(
      oldReminder,
    );
  });

  it("does not immediately re-fire when an old unread card is read and dismissed", () => {
    const overdue = evaluateDiscoveredReviewReminder({
      count: 12,
      reminder: oldReminder,
      cardState: "unread",
      canFire: true,
      now: new Date("2026-08-10T00:00:00.000Z"),
    });
    expect(overdue.notification).toBeNull();

    useAppStore.setState({
      notifications: [unreadCard],
      discoveredReviewReminder: oldReminder,
    });
    useAppStore.getState().markAllNotificationsRead();
    useAppStore.getState().dismissNotification(DISCOVERED_REVIEW_REMINDER_ID);
    const anchored = useAppStore.getState().discoveredReviewReminder;
    const nextScan = evaluateDiscoveredReviewReminder({
      count: 12,
      reminder: anchored,
      cardState: "absent",
      canFire: true,
      now: new Date(Date.parse(anchored?.notifiedAt ?? "") + 1_000),
    });

    expect(nextScan.notification).toBeNull();
  });

  it("upserts a refreshed reminder as unread", () => {
    useAppStore.setState({
      notifications: [{ ...unreadCard, readAt: "2026-08-02T00:00:00.000Z" }],
    });

    useAppStore.getState().addNotification({
      ...unreadCard,
      createdAt: "2026-08-03T00:00:00.000Z",
    });

    expect(useAppStore.getState().notifications).toEqual([
      { ...unreadCard, createdAt: "2026-08-03T00:00:00.000Z" },
    ]);
  });
});

describe("contribution identity", () => {
  it("clears only contribution-scoped state when the resolved UUID changes", () => {
    useAppStore.setState({
      contributionOwnerUuid: "old",
      seenContributionStatus: { suggestion: "verified" },
      contributionCounts: {
        suggested: 1,
        verified: 1,
        pending: 0,
        rejected: 0,
      },
      emulatorContributionCounts: {
        suggested: 2,
        verified: 1,
        pending: 1,
        rejected: 0,
      },
      notifications: [
        {
          id: "suggestion-verified:test",
          kind: "suggestion-verified",
          title: "Verified",
          createdAt: "2026-08-09T00:00:00.000Z",
        },
        {
          id: "milestone:total:10",
          kind: "milestone-total",
          title: "10 hours",
          createdAt: "2026-08-09T00:00:00.000Z",
        },
      ],
      awardedMilestones: [
        {
          id: "milestone:total:10",
          kind: "milestone-total",
          title: "10 hours",
          awardedAt: "2026-08-09T00:00:00.000Z",
        },
      ],
      archivedSeconds: 3600,
    });

    useAppStore.getState().adoptInstallIdentity("new");
    const state = useAppStore.getState();
    expect(state.installUuid).toBe("new");
    expect(state.contributionOwnerUuid).toBe("new");
    expect(state.seenContributionStatus).toEqual({});
    expect(state.contributionCounts.suggested).toBe(0);
    expect(state.emulatorContributionCounts.suggested).toBe(0);
    expect(state.notifications.map((item) => item.id)).toEqual([
      "milestone:total:10",
    ]);
    expect(state.awardedMilestones.map((item) => item.id)).toEqual([
      "milestone:total:10",
    ]);
    expect(state.archivedSeconds).toBe(3600);
  });

  it("keeps contribution state when the UUID matches", () => {
    useAppStore.setState({
      contributionOwnerUuid: "same",
      seenContributionStatus: { suggestion: "pending" },
      contributionCounts: {
        suggested: 1,
        verified: 0,
        pending: 1,
        rejected: 0,
      },
    });
    useAppStore.getState().adoptInstallIdentity("same");
    expect(useAppStore.getState().seenContributionStatus).toEqual({
      suggestion: "pending",
    });
  });
});

describe("game seconds state", () => {
  it("moves archive and adjustment buckets into the destination", () => {
    useAppStore.setState({
      archivedGameSeconds: { "custom:-1": 120, "community:42": 30 },
      playtimeAdjustments: { "custom:-1": -60, "community:42": 10 },
    });
    useAppStore.getState().rekeyGameSeconds("custom:-1", "community:42");
    expect(useAppStore.getState().archivedGameSeconds).toEqual({
      "community:42": 150,
    });
    expect(useAppStore.getState().playtimeAdjustments).toEqual({
      "community:42": -50,
    });
  });

  it("clears archive and adjustment buckets and updates the archive total", () => {
    useAppStore.setState({
      archivedSeconds: 180,
      archivedGameSeconds: { "community:42": 120, "igdb:7": 60 },
      playtimeAdjustments: { "community:42": -60, "igdb:7": 30 },
    });
    useAppStore.getState().clearGameSeconds(["community:42"]);
    expect(useAppStore.getState()).toMatchObject({
      archivedSeconds: 60,
      archivedGameSeconds: { "igdb:7": 60 },
      playtimeAdjustments: { "igdb:7": 30 },
    });
  });

  it("keeps lifetime increasing when a new session exceeds the retained cap", () => {
    const sessions = Array.from({ length: MAX_STORED_SESSIONS }, (_, index) => {
      const startedAt = new Date(Date.UTC(2026, 0, 1, 0, index)).toISOString();
      return {
        id: index,
        gameId: 1,
        source: "community" as const,
        exeName: "game.exe",
        startedAt,
        endedAt: new Date(Date.parse(startedAt) + 60_000).toISOString(),
        durationSeconds: 60,
      };
    });
    useAppStore.setState({ recentSessions: sessions });
    const before = sessions.length * 60;
    const startedAt = new Date(Date.UTC(2026, 5, 1)).toISOString();
    useAppStore.getState().addSession({
      id: MAX_STORED_SESSIONS,
      gameId: 1,
      source: "community",
      exeName: "game.exe",
      startedAt,
      endedAt: new Date(Date.parse(startedAt) + 60_000).toISOString(),
      durationSeconds: 60,
    });
    const state = useAppStore.getState();
    const lifetime =
      state.archivedSeconds +
      state.recentSessions.reduce(
        (total, session) => total + (session.durationSeconds ?? 0),
        0,
      );
    expect(state.recentSessions).toHaveLength(MAX_STORED_SESSIONS);
    expect(lifetime).toBe(before + 60);
  });
});

describe("canonical game identity", () => {
  it("uses igdbId across sources and falls back to the local pair", () => {
    expect(canonicalGameKey({ gameId: 1, source: "igdb", igdbId: 12345 })).toBe(
      "igdb#12345",
    );
    expect(canonicalGameKey({ gameId: 7, source: "community" })).toBe(
      "community:7",
    );
  });

  it("resolves legacy records from metadata and exe cache", () => {
    const resolveIgdbId = createGameIdentityResolver(
      new Map([
        [
          "igdb:1",
          {
            id: 1,
            igdbId: 12345,
            name: "Game",
            coverUrl: "",
            source: "igdb" as const,
          },
        ],
      ]),
      new Map([
        [
          "game.exe",
          {
            exeName: "Game.exe",
            state: "matched" as const,
            gameId: 7,
            igdbId: 12345,
            source: "community" as const,
            lastCheckedAt: "2026-08-09T00:00:00.000Z",
          },
        ],
      ]),
    );
    expect(
      resolvedCanonicalGameKey({ gameId: 1, source: "igdb" }, resolveIgdbId),
    ).toBe("igdb#12345");
    expect(
      resolvedCanonicalGameKey(
        { gameId: 7, source: "community" },
        resolveIgdbId,
      ),
    ).toBe("igdb#12345");
  });

  it("isolates a cached game when a reset database reuses its numeric id", () => {
    const resolveIgdbId = createGameIdentityResolver(
      new Map([
        [
          "community:31",
          {
            id: 31,
            igdbId: 378504,
            name: "Higher or Lower: Spotify Edition",
            coverUrl: "spotify-cover",
            source: "community" as const,
          },
        ],
      ]),
      new Map([
        [
          "project_plague-wingdk-shipping.exe",
          {
            exeName: "Project_Plague-WinGDK-Shipping.exe",
            state: "matched" as const,
            gameId: 31,
            igdbId: 378504,
            gameName: "Wuchang: Fallen Feathers",
            coverUrl: "wuchang-cover",
            source: "community" as const,
            lastCheckedAt: "2026-07-09T00:00:00.000Z",
          },
        ],
        [
          "spotify.exe",
          {
            exeName: "Spotify.exe",
            state: "matched" as const,
            gameId: -1444898014,
            igdbId: 378504,
            gameName: "Higher or Lower: Spotify Edition",
            coverUrl: "spotify-cover",
            source: "custom" as const,
            lastCheckedAt: "2026-08-16T00:00:00.000Z",
          },
        ],
      ]),
    );

    expect(
      resolvedCanonicalGameKey(
        {
          gameId: 31,
          igdbId: 378504,
          gameName: "Wuchang: Fallen Feathers",
          coverUrl: "wuchang-cover",
          source: "community",
        },
        resolveIgdbId,
      ),
    ).toBe("community:31");
    expect(
      resolvedCanonicalGameKey(
        {
          gameId: -1444898014,
          igdbId: 378504,
          gameName: "Higher or Lower: Spotify Edition",
          coverUrl: "spotify-cover",
          source: "custom",
        },
        resolveIgdbId,
      ),
    ).toBe("igdb#378504");
  });

  it("does not reinterpret named history from stale metadata alone", () => {
    const resolveIgdbId = createGameIdentityResolver(
      new Map([
        [
          "community:31",
          {
            id: 31,
            igdbId: 378504,
            name: "Higher or Lower: Spotify Edition",
            coverUrl: "spotify-cover",
            source: "community" as const,
          },
        ],
      ]),
      new Map(),
    );

    expect(
      resolvedCanonicalGameKey(
        {
          gameId: 31,
          gameName: "Wuchang: Fallen Feathers",
          source: "community",
        },
        resolveIgdbId,
      ),
    ).toBe("community:31");
  });
});

describe("exe added date", () => {
  const matched = (overrides: Partial<ExeCacheEntry> = {}): ExeCacheEntry => ({
    exeName: "Hades.exe",
    state: "matched",
    gameId: 7,
    gameName: "Hades",
    source: "igdb",
    lastCheckedAt: "2026-09-27T12:00:00.000Z",
    ...overrides,
  });

  it("dates an exe when it first becomes a game", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-09-27T12:00:00.000Z"));
    try {
      expect(withAddedAt(matched(), undefined).addedAt).toBe(
        "2026-09-27T12:00:00.000Z",
      );
      expect(
        withAddedAt(matched(), {
          exeName: "Hades.exe",
          state: "unmatched",
          lastCheckedAt: "2026-09-01T12:00:00.000Z",
        }).addedAt,
      ).toBe("2026-09-27T12:00:00.000Z");
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the first date, or none, when a match is rewritten", () => {
    const first = "2026-09-01T12:00:00.000Z";
    expect(
      withAddedAt(matched({ gameId: 8 }), matched({ addedAt: first })).addedAt,
    ).toBe(first);
    expect(withAddedAt(matched(), matched()).addedAt).toBeUndefined();
  });

  it("never dates software, Discovered or ignored entries", () => {
    for (const state of ["tool", "unmatched", "blacklisted"] as const) {
      expect(
        withAddedAt(matched({ state }), undefined).addedAt,
      ).toBeUndefined();
    }
  });

  it("stamps through setExeCacheEntry", () => {
    useAppStore.setState({ exeCache: new Map() });
    useAppStore.getState().setExeCacheEntry(matched());
    expect(
      useAppStore.getState().exeCache.get("hades.exe")?.addedAt,
    ).toBeDefined();
  });
});

describe("emulator observations", () => {
  const notice = {
    kind: "host-notice" as const,
    key: "dolphin:host:dolphin.exe",
    emulatorId: "dolphin",
    label: "Dolphin",
    hostExeName: "Dolphin.exe",
    reason: "title-not-parsable" as const,
    detectedAt: "2026-08-20T18:06:13.896Z",
    dismissedAt: "2026-08-20T18:06:18.300Z",
    endedAt: "2026-08-20T18:06:18.889Z",
  };

  beforeEach(() => {
    useAppStore.setState(useAppStore.getInitialState(), true);
  });

  it("stays the same when a scan rebuilds observations that did not change, so nothing that reads them renders again", () => {
    const { setEmulatorObservations } = useAppStore.getState();
    setEmulatorObservations([notice]);
    const before = useAppStore.getState().emulatorObservations;
    const listener = vi.fn();
    const unsubscribe = useAppStore.subscribe(listener);

    setEmulatorObservations([{ ...notice }]);

    expect(useAppStore.getState().emulatorObservations).toBe(before);
    expect(listener).not.toHaveBeenCalled();
    unsubscribe();
  });

  it("takes a changed observation and keeps the unchanged ones as they were", () => {
    const { setEmulatorObservations } = useAppStore.getState();
    const other = { ...notice, key: "cemu:host:cemu.exe", emulatorId: "cemu" };
    setEmulatorObservations([notice, other]);
    const [keptBefore] = useAppStore.getState().emulatorObservations;

    setEmulatorObservations([
      { ...notice },
      { ...other, endedAt: "2026-12-06T12:00:00.000Z" },
    ]);

    const [kept, changed] = useAppStore.getState().emulatorObservations;
    expect(kept).toBe(keptBefore);
    expect(changed.endedAt).toBe("2026-12-06T12:00:00.000Z");
  });

  it("drops an observation that is gone", () => {
    const { setEmulatorObservations } = useAppStore.getState();
    setEmulatorObservations([notice]);
    setEmulatorObservations([]);
    expect(useAppStore.getState().emulatorObservations).toEqual([]);
  });
});

describe("store writes that change nothing", () => {
  const mapping = {
    contentKey: "dolphin:game-id:GALE01",
    emulatorId: "dolphin",
    label: "Dolphin",
    contentKind: "title_id" as const,
    contentValue: "GALE01",
    display: "Super Smash Bros. Melee",
    trust: "recognized" as const,
    decision: "game" as const,
    gameId: 1,
    gameName: "Super Smash Bros. Melee",
    confidence: "curated" as const,
    decidedAt: "2026-12-06T14:00:00.000Z",
    lastSeenAt: "2026-12-06T14:31:05.000Z",
  };
  const emulator = {
    emulatorId: "dolphin",
    label: "Dolphin",
    firstSeenAt: "2026-12-06T14:00:00.000Z",
    lastSeenAt: "2026-12-06T14:31:05.000Z",
    hostExeNames: ["Dolphin.exe"],
  };

  beforeEach(() => {
    useAppStore.setState(useAppStore.getInitialState(), true);
  });

  function writes(action: () => void) {
    const listener = vi.fn();
    const unsubscribe = useAppStore.subscribe(listener);
    action();
    unsubscribe();
    return listener.mock.calls.length;
  }

  it("leaves an emulator game alone when a scan only sees it again within the same minute", () => {
    const { setEmulatorMapping } = useAppStore.getState();
    setEmulatorMapping(mapping);
    expect(
      writes(() =>
        setEmulatorMapping({
          ...mapping,
          lastSeenAt: "2026-12-06T14:31:55.000Z",
        }),
      ),
    ).toBe(0);
    expect(
      useAppStore.getState().emulatorMappings.get(mapping.contentKey)
        ?.lastSeenAt,
    ).toBe(mapping.lastSeenAt);
  });

  it("notes when an emulator game was seen in a new minute, and any other change at once", () => {
    const { setEmulatorMapping } = useAppStore.getState();
    setEmulatorMapping(mapping);
    setEmulatorMapping({ ...mapping, lastSeenAt: "2026-12-06T14:32:00.000Z" });
    expect(
      useAppStore.getState().emulatorMappings.get(mapping.contentKey)
        ?.lastSeenAt,
    ).toBe("2026-12-06T14:32:00.000Z");
    setEmulatorMapping({
      ...mapping,
      lastSeenAt: "2026-12-06T14:32:10.000Z",
      decision: "ignored",
    });
    expect(
      useAppStore.getState().emulatorMappings.get(mapping.contentKey),
    ).toMatchObject({
      decision: "ignored",
      lastSeenAt: "2026-12-06T14:32:10.000Z",
    });
  });

  it("leaves a known emulator alone when a scan only sees it again within the same minute", () => {
    const { setKnownEmulator } = useAppStore.getState();
    setKnownEmulator(emulator);
    expect(
      writes(() =>
        setKnownEmulator({
          ...emulator,
          firstSeenAt: "2026-12-06T14:31:50.000Z",
          lastSeenAt: "2026-12-06T14:31:50.000Z",
        }),
      ),
    ).toBe(0);
  });

  it("notes a known emulator's new minute and a new program file", () => {
    const { setKnownEmulator } = useAppStore.getState();
    setKnownEmulator(emulator);
    setKnownEmulator({ ...emulator, lastSeenAt: "2026-12-06T14:32:00.000Z" });
    expect(useAppStore.getState().knownEmulators.get("dolphin")).toMatchObject({
      lastSeenAt: "2026-12-06T14:32:00.000Z",
      firstSeenAt: emulator.firstSeenAt,
    });
    setKnownEmulator({
      ...emulator,
      lastSeenAt: "2026-12-06T14:32:01.000Z",
      hostExeNames: ["DolphinQt.exe"],
    });
    expect(
      useAppStore.getState().knownEmulators.get("dolphin")?.hostExeNames,
    ).toEqual(["Dolphin.exe", "DolphinQt.exe"]);
  });

  it("removing an ambiguous match that is not there changes nothing", () => {
    expect(
      writes(() => useAppStore.getState().removeAmbiguousMatch("game.exe")),
    ).toBe(0);
  });
});

describe("the program list as the library reads it", () => {
  const matched: ExeCacheEntry = {
    exeName: "hades.exe",
    state: "matched",
    gameId: 7,
    source: "igdb",
    gameName: "Hades",
    coverUrl: "cover-a",
    lastCheckedAt: "2026-12-01T10:00:00.000Z",
  };
  // A program in Discovered: seen, but no game yet.
  const discovered: ExeCacheEntry = {
    exeName: "notepad.exe",
    state: "unmatched",
    lastCheckedAt: "2026-12-06T09:00:00.000Z",
  };
  const list = (...entries: ExeCacheEntry[]) =>
    new Map(entries.map((entry) => [entry.exeName, entry]));
  const stateOf = (exeCache: Map<string, ExeCacheEntry>) => ({ exeCache });

  it("stays the same list while a Discovered program starts counting, saves its time and stops", () => {
    const read = createLibraryExeCacheSelector();
    const first = list(matched, discovered);
    expect(read(stateOf(first))).toBe(first);

    const started = list(matched, {
      ...discovered,
      runningSince: "2026-12-06T15:00:00.000Z",
    });
    expect(read(stateOf(started))).toBe(first);

    const saved = list(matched, {
      ...discovered,
      trackedSeconds: 60,
      runningSince: "2026-12-06T15:01:00.000Z",
    });
    expect(read(stateOf(saved))).toBe(first);

    const stopped = list(matched, { ...discovered, trackedSeconds: 95 });
    expect(read(stateOf(stopped))).toBe(first);
  });

  it.each<[string, ExeCacheEntry[], ExeCacheEntry[]]>([
    [
      "a file is matched",
      [matched, discovered],
      [
        matched,
        {
          ...discovered,
          state: "matched",
          gameId: 9,
          source: "igdb",
          gameName: "Notepad Quest",
        },
      ],
    ],
    [
      "a program is added",
      [matched, discovered],
      [matched, discovered, { ...discovered, exeName: "paint.exe" }],
    ],
    ["a program is removed", [matched, discovered], [matched]],
    [
      "a matched file's cover changes",
      [matched, discovered],
      [{ ...matched, coverUrl: "cover-b" }, discovered],
    ],
    [
      "the folder of a Discovered program is learned",
      [matched, discovered],
      [matched, { ...discovered, exePath: "C:/Apps/notepad.exe" }],
    ],
    [
      "a Discovered program from a backup runs on this PC",
      [matched, { ...discovered, fromBackup: true }],
      [matched, discovered],
    ],
    [
      "a Discovered program is checked again",
      [matched, discovered],
      [matched, { ...discovered, lastCheckedAt: "2026-12-06T15:00:00.000Z" }],
    ],
    [
      "a Discovered program gets a pending suggestion",
      [matched, discovered],
      [
        matched,
        {
          ...discovered,
          pendingCommunityGame: {
            id: 3,
            name: "Notepad Quest",
            coverUrl: "",
            source: "community",
          },
        },
      ],
    ],
  ])("is a new list when %s", (_change, before, after) => {
    const read = createLibraryExeCacheSelector();
    const first = list(...before);
    const next = list(...after);
    expect(read(stateOf(first))).toBe(first);
    expect(read(stateOf(next))).toBe(next);
  });

  it("hands out the store's current list at the next real change after keeping the earlier one", () => {
    const read = createLibraryExeCacheSelector();
    const first = list(matched, discovered);
    read(stateOf(first));
    for (const minute of [1, 2, 3]) {
      const saved = list(matched, {
        ...discovered,
        trackedSeconds: minute * 60,
        runningSince: `2026-12-06T15:0${minute}:00.000Z`,
      });
      expect(read(stateOf(saved))).toBe(first);
    }
    const changed = list(
      { ...matched, coverUrl: "cover-b" },
      {
        ...discovered,
        trackedSeconds: 240,
        runningSince: "2026-12-06T15:04:00.000Z",
      },
    );
    expect(read(stateOf(changed))).toBe(changed);
    // Time saved after that is again no reason for a new list.
    const savedAgain = list(changed.get("hades.exe")!, {
      ...discovered,
      trackedSeconds: 300,
      runningSince: "2026-12-06T15:05:00.000Z",
    });
    expect(read(stateOf(savedAgain))).toBe(changed);
  });

  it("is a new list when the same entries come in another order", () => {
    const read = createLibraryExeCacheSelector();
    const first = list(matched, discovered);
    const reordered = list(discovered, matched);
    expect(read(stateOf(first))).toBe(first);
    expect(read(stateOf(reordered))).toBe(reordered);
  });

  it("gives the same answer when asked twice about the same list", () => {
    const read = createLibraryExeCacheSelector();
    const first = list(matched, discovered);
    const saved = list(matched, { ...discovered, trackedSeconds: 60 });
    read(stateOf(first));
    expect(read(stateOf(saved))).toBe(first);
    expect(read(stateOf(saved))).toBe(first);
  });
});

describe("the runtime log", () => {
  beforeEach(() => {
    useAppStore.setState(useAppStore.getInitialState(), true);
    useRuntimeLog.setState({ entries: [] });
  });

  const log = (message: string) =>
    useAppStore.getState().addRuntimeLogEntry(message);
  const messages = () =>
    useRuntimeLog.getState().entries.map((entry) => entry.message);

  it("takes a line without a write to the app's store", () => {
    const listener = vi.fn();
    const unsubscribe = useAppStore.subscribe(listener);
    log("process scan found 212 programs");
    log("no change");
    unsubscribe();

    expect(listener).not.toHaveBeenCalled();
    expect(messages()).toEqual([
      "no change",
      "process scan found 212 programs",
    ]);
  });

  it("gives every line its own id and the time it was written", () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-12-06T20:15:00.000Z"));
      log("first");
      vi.setSystemTime(new Date("2026-12-06T20:15:05.000Z"));
      log("second");
    } finally {
      vi.useRealTimers();
    }
    const [second, first] = useRuntimeLog.getState().entries;
    expect(first).toMatchObject({
      message: "first",
      at: "2026-12-06T20:15:00.000Z",
    });
    expect(second).toMatchObject({
      message: "second",
      at: "2026-12-06T20:15:05.000Z",
    });
    expect(second.id).not.toBe(first.id);
  });

  it("keeps the newest 300 lines", () => {
    for (let line = 1; line <= 305; line += 1) log(`line ${line}`);
    expect(messages()).toHaveLength(300);
    expect(messages()[0]).toBe("line 305");
    expect(messages().at(-1)).toBe("line 6");
  });
});

describe("process scan store and coalesced persistSoon", () => {
  beforeEach(() => {
    useAppStore.setState(useAppStore.getInitialState(), true);
    useProcessScan.setState({
      processes: [],
      lastProcessScanAt: null,
      lastProcessScanError: null,
    });
  });

  it("writes process snapshots and scan errors without notifying useAppStore", () => {
    const listener = vi.fn();
    const unsubscribe = useAppStore.subscribe(listener);
    useAppStore
      .getState()
      .setProcesses([{ exeName: "Game.exe", exePath: null, pid: 1 }]);
    useAppStore.getState().setProcessScanError("temporary error");
    unsubscribe();

    expect(listener).not.toHaveBeenCalled();
    expect(useProcessScan.getState().processes).toHaveLength(1);
    expect(useProcessScan.getState().lastProcessScanError).toBe(
      "temporary error",
    );
  });

  it("coalesces multiple persistSoon calls in one microtask and skips redundant store updates", async () => {
    const values = new Map<string, string>();
    const setItem = vi.fn((key: string, value: string) => {
      values.set(key, value);
    });
    vi.stubGlobal("localStorage", {
      get length() {
        return values.size;
      },
      key: (index: number) => [...values.keys()][index] ?? null,
      getItem: (key: string) => values.get(key) ?? null,
      setItem,
      removeItem: (key: string) => {
        values.delete(key);
      },
      clear: () => {
        values.clear();
      },
    });
    try {
      const listener = vi.fn();
      const unsubscribe = useAppStore.subscribe(listener);
      useAppStore.getState().toggleSectionCollapsed("a");
      useAppStore.getState().toggleSectionCollapsed("b");
      expect(listener).toHaveBeenCalledTimes(2);

      // Flush the queued microtask: one write, zero extra store notifications.
      await Promise.resolve();
      unsubscribe();

      expect(setItem).toHaveBeenCalledTimes(1);
      expect(listener).toHaveBeenCalledTimes(2);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
