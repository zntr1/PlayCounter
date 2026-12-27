import type { Session, Settings } from "@playcounter/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  listenToSaves,
  persistAppState,
  type PersistedPayload,
} from "../persistence";

// From docs/accounts-plan.md: without an account, no code path of the account
// runs. With one, the sync is told what was saved, after it was saved.

const settings: Settings = {
  launchOnStartup: true,
  showDurationDays: false,
  autoShareIgnoredProcesses: false,
  pollingIntervalSeconds: 5,
  unmatchedRetryDays: 30,
  apiEndpoint: "http://localhost",
  verboseLogs: false,
  theme: "dark",
  accentColor: null,
};

function session(index: number): Session {
  const startedAt = new Date(Date.UTC(2026, 0, 1, 0, index)).toISOString();
  return {
    id: index,
    gameId: 1,
    exeName: "game.exe",
    startedAt,
    endedAt: new Date(Date.parse(startedAt) + 60_000).toISOString(),
    durationSeconds: 60,
  };
}

function state(recentSessions: Session[]) {
  return {
    installUuid: null,
    contributionOwnerUuid: null,
    settings,
    exeCache: new Map(),
    gameMetadata: new Map(),
    recentSessions,
    activeSessions: [],
    ambiguousMatches: [],
    blacklist: new Set<string>(),
    notifications: [],
    discoveredReviewReminder: null,
    seenContributionStatus: {},
    contributionCounts: { suggested: 0, verified: 0, pending: 0, rejected: 0 },
    awardedMilestones: [],
    milestonesInitializedAt: null,
    archivedSeconds: 0,
    archivedGameSeconds: {},
    playtimeAdjustments: {},
    collapsedSections: [],
    autoDetectedGameKeys: [],
    lastSeenReleaseNotesVersion: null,
  };
}

function storage(setItem: (key: string, value: string) => void = () => {}) {
  // A new object each time: what was saved before belongs to the old one.
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: { getItem: () => null, setItem },
  });
}

afterEach(() => listenToSaves(null));

describe("telling the account sync what was saved", () => {
  it("saves as always when nobody listens", () => {
    storage();
    expect(persistAppState(state([session(1)])).status).toBe("saved");
  });

  it("hands over what was saved, once it is saved", () => {
    const order: string[] = [];
    storage(() => order.push("saved"));
    const heard: PersistedPayload[] = [];
    listenToSaves((payload) => {
      order.push("told");
      heard.push(payload);
    });
    const played = session(1);

    expect(persistAppState(state([played])).status).toBe("saved");
    expect(order).toEqual(["saved", "told"]);
    expect(heard).toHaveLength(1);
    // The very entries the app holds, so the sync can tell an unchanged one
    // without reading it again.
    expect(heard[0].sessions[0]).toBe(played);
    expect(heard[0].settings).toBe(settings);
  });

  it("says nothing when the save failed", () => {
    storage(() => {
      throw new Error("disk error");
    });
    const listener = vi.fn();
    listenToSaves(listener);
    expect(persistAppState(state([session(1)])).status).toBe("failed");
    expect(listener).not.toHaveBeenCalled();
  });

  it("still saves when the listener fails", () => {
    const setItem = vi.fn();
    storage(setItem);
    listenToSaves(() => {
      throw new Error("sync bug");
    });
    expect(persistAppState(state([session(1)])).status).toBe("saved");
    expect(setItem).toHaveBeenCalledTimes(1);
  });

  // docs/account-merge-plan.md, B1: "the save says which sessions it moved".
  it("names the sessions it moved into the totals because storage was full", () => {
    let writes = 0;
    storage(() => {
      writes += 1;
      // Neither the plain nor the packed text fits.
      if (writes <= 2) throw new DOMException("full", "QuotaExceededError");
    });
    const heard: { sessions: Session[]; moved: Session[] }[] = [];
    listenToSaves((payload, moved) => {
      heard.push({ sessions: payload.sessions, moved });
    });
    const played = Array.from({ length: 20 }, (_unused, index) =>
      session(index),
    );

    expect(persistAppState(state(played)).status).toBe("trimmed");
    expect(heard).toHaveLength(1);
    // The oldest tenth: sessions 0 and 1.
    expect(heard[0].moved.map((moved) => moved.id).sort()).toEqual([0, 1]);
    expect(heard[0].sessions).toHaveLength(18);
  });

  it("names none for a save that moved nothing", () => {
    storage();
    const moved: Session[][] = [];
    listenToSaves((_payload, sessions) => {
      moved.push(sessions);
    });
    persistAppState(state([session(1)]));
    expect(moved).toEqual([[]]);
  });

  it("stops telling once the listener is taken away, as after a sign-out", () => {
    storage();
    const listener = vi.fn();
    listenToSaves(listener);
    persistAppState(state([session(1)]));
    listenToSaves(null);
    storage();
    persistAppState(state([session(1), session(2)]));
    expect(listener).toHaveBeenCalledTimes(1);
  });
});
