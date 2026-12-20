import type {
  LiveAction,
  LiveStatePayload,
  LiveStateResponse,
} from "@playcounter/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AccountApiError } from "@playcounter/core/account/api";
import type { ActiveSession } from "@playcounter/core/gameTypes";
import { setAccountSession } from "./account/session";
import { createPhoneCompanion } from "./phoneCompanion";
import { useAppStore } from "./store";

// The running game on the player's iPhone (ios-app-plan.md in the iOS repo,
// 4.3): told only when an iPhone is there, and each tap done once.

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async () => undefined),
  convertFileSrc: (path: string) => path,
}));

const NOW = Date.parse("2026-12-12T18:00:00.000Z");
const initial = useAppStore.getState();

const session = (more: Partial<ActiveSession> = {}): ActiveSession => ({
  id: 7,
  gameId: 1001,
  gameName: "Elden Ring",
  exeName: "eldenring.exe",
  coverUrl: "https://images.igdb.com/x.jpg",
  source: "igdb",
  startedAt: new Date(NOW - 60_000).toISOString(),
  checkpointedAt: new Date(NOW).toISOString(),
  ...more,
});

/** The server: what it was told, and what it gives the PC to do. */
function server() {
  const told: LiveStatePayload[] = [];
  let asked = 0;
  let wanted = true;
  let failing: Error | null = null;
  let waiting: LiveAction[] = [];
  let wake: (() => void) | null = null;
  const answer = (): LiveStateResponse => {
    if (failing) throw failing;
    return { wanted };
  };
  return {
    told,
    asked: () => asked,
    want: (value: boolean) => (wanted = value),
    fail: (error: Error | null) => (failing = error),
    act(...actions: LiveAction[]) {
      waiting.push(...actions);
      wake?.();
    },
    liveWanted: async () => {
      asked += 1;
      return answer();
    },
    liveState: async (state: LiveStatePayload) => {
      const reply = answer();
      told.push(state);
      waiting = waiting.filter((it) => !state.applied.includes(it.opId));
      return reply;
    },
    liveActions: async () => {
      if (waiting.length === 0) {
        await new Promise<void>((resolve) => (wake = resolve));
        wake = null;
      }
      return { actions: [...waiting] };
    },
  };
}

const signIn = (holds = { notes: true, softwareTime: false }) =>
  setAccountSession({
    accountId: "a",
    email: "phil@example.com",
    displayName: null,
    since: "",
    deviceId: "d",
    deviceName: "PC",
    holds,
  });

let companion: ReturnType<typeof createPhoneCompanion> | null = null;
const pause = vi.fn();
const resume = vi.fn();
const start = (api: ReturnType<typeof server>) => {
  companion = createPhoneCompanion(api, { pause, resume });
};
const play = (...sessions: ActiveSession[]) =>
  useAppStore.setState({ activeSessions: sessions });
const count = (delta = 1, opId = "op-1"): LiveAction => ({
  opId,
  sessionId: 7,
  type: "count",
  counterId: "deaths",
  delta,
});

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  const values = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key),
    clear: () => values.clear(),
  });
  useAppStore.setState(initial, true);
  signIn();
});
afterEach(() => {
  companion?.dispose();
  companion = null;
  setAccountSession(null);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("what runs on this PC", () => {
  it("is told with every change, and every half minute", async () => {
    const api = server();
    start(api);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(api.asked()).toBe(0);
    play(session());
    await vi.advanceTimersByTimeAsync(1_000);
    expect(api.told).toHaveLength(1);
    expect(api.told[0].sessions).toMatchObject([
      {
        id: 7,
        gameName: "Elden Ring",
        paused: false,
        counters: [{ id: "deaths", name: "Deaths", count: 0, total: 0 }],
      },
    ]);
    // A scan writes its checkpoint: nothing new for the iPhone.
    for (let i = 0; i < 5; i++) {
      play(session({ checkpointedAt: new Date(Date.now()).toISOString() }));
      await vi.advanceTimersByTimeAsync(2_000);
    }
    expect(api.told).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(25_000);
    expect(api.told).toHaveLength(2);
    play(session({ counts: { deaths: 1 } }));
    await vi.advanceTimersByTimeAsync(600);
    expect(api.told.at(-1)!.sessions[0].counters[0]).toMatchObject({
      count: 1,
      total: 1,
    });
    play();
    await vi.advanceTimersByTimeAsync(600);
    expect(api.told.at(-1)!.sessions).toEqual([]);
    const requests = api.told.length;
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(api.told).toHaveLength(requests);
  });

  it("sends a corrected total without changing the running count", async () => {
    const api = server();
    play(session({ counts: { deaths: 2 } }));
    start(api);
    await vi.advanceTimersByTimeAsync(600);
    useAppStore.setState({
      recentSessions: [
        {
          ...session({ id: 6, counts: { deaths: 8 } }),
          startedAt: new Date(NOW - 120_000).toISOString(),
          endedAt: new Date(NOW - 60_000).toISOString(),
          durationSeconds: 60,
        },
      ],
    });
    await vi.advanceTimersByTimeAsync(600);
    expect(api.told.at(-1)!.sessions[0].counters[0]).toMatchObject({
      count: 2,
      total: 10,
    });
  });

  it("says a pause with the time it was dated back to", async () => {
    const api = server();
    play(
      session({
        pausedAt: new Date(NOW - 20_000).toISOString(),
        pauseKind: "away",
      }),
    );
    start(api);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(api.told[0].sessions[0]).toMatchObject({
      playedMs: 40_000,
      paused: true,
      pauseKind: "away",
    });
  });

  it("stays here without an account, and without an iPhone", async () => {
    const api = server();
    setAccountSession(null);
    play(session());
    start(api);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(api.asked()).toBe(0);

    api.want(false);
    signIn();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(api.asked()).toBe(1);
    expect(api.told).toEqual([]);
    // Signed in on the iPhone meanwhile.
    api.want(true);
    await vi.advanceTimersByTimeAsync(70_000);
    expect(api.asked()).toBe(2);
    expect(api.told).toHaveLength(1);
  });

  it("leaves a server alone that does not know it", async () => {
    const api = server();
    api.fail(new AccountApiError(404, "Not found"));
    play(session());
    start(api);
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(api.asked()).toBe(1);
  });

  it("is told again after the server could not be reached", async () => {
    const api = server();
    api.fail(new TypeError("Failed to fetch"));
    play(session());
    start(api);
    await vi.advanceTimersByTimeAsync(12_000);
    expect(api.told).toEqual([]);
    api.fail(null);
    await vi.advanceTimersByTimeAsync(6_000);
    expect(api.told).toHaveLength(1);
  });

  it("keeps notes here when the account holds none", async () => {
    const api = server();
    signIn({ notes: false, softwareTime: false });
    play(session({ note: "A secret" }));
    start(api);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(JSON.stringify(api.told)).not.toContain("secret");
  });

  it("leaves out what a shelf keeps out of Now Playing", async () => {
    const api = server();
    useAppStore.setState({
      personalShelves: [
        { id: "quiet", name: "Quiet", hiddenIn: ["nowPlaying"] },
      ],
      gameJournals: {
        "igdb:1001": {
          game: { gameId: 1001, source: "igdb", gameName: "Elden Ring" },
          note: "",
          favorite: false,
          status: null,
          shelfIds: ["quiet"],
          activePlaythroughId: null,
          playthroughs: [],
        },
      },
    });
    play(session(), session({ id: 8, gameId: 2, gameName: "Hades" }));
    start(api);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(api.told[0].sessions.map((it) => it.gameName)).toEqual(["Hades"]);
  });
});

describe("what the player taps on the iPhone", () => {
  const counted = () =>
    useAppStore.getState().activeSessions[0].counts?.deaths ?? 0;

  it("is counted here, once, and said back at once", async () => {
    const api = server();
    play(session({ counts: { deaths: 3 } }));
    start(api);
    await vi.advanceTimersByTimeAsync(1_000);
    api.act(count(2));
    await vi.advanceTimersByTimeAsync(50);
    expect(counted()).toBe(5);
    expect(api.told.at(-1)).toMatchObject({
      applied: ["op-1"],
      sessions: [{ counters: [{ count: 5 }] }],
    });
    // Nothing is asked in circles afterwards.
    const requests = api.told.length;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(api.told.length - requests).toBeLessThanOrEqual(1);
  });

  it("is not counted again when the answer got lost", async () => {
    const api = server();
    play(session());
    start(api);
    await vi.advanceTimersByTimeAsync(1_000);
    api.fail(new TypeError("Failed to fetch"));
    api.act(count());
    await vi.advanceTimersByTimeAsync(20_000);
    expect(counted()).toBe(1);
    api.fail(null);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(counted()).toBe(1);
    expect(api.told.at(-1)!.sessions[0].counters[0].count).toBe(1);
  });

  it("pauses, resumes and writes the note", async () => {
    const api = server();
    play(session());
    start(api);
    await vi.advanceTimersByTimeAsync(1_000);
    api.act(
      { opId: "a", sessionId: 7, type: "pause" },
      { opId: "b", sessionId: 7, type: "resume" },
      { opId: "c", sessionId: 7, type: "note", text: "The lift" },
    );
    await vi.advanceTimersByTimeAsync(50);
    expect(pause).toHaveBeenCalledWith(7);
    expect(resume).toHaveBeenCalledWith(7);
    expect(useAppStore.getState().activeSessions[0].note).toBe("The lift");
  });

  it("does nothing for a session that is over or a counter that is gone", async () => {
    const api = server();
    play(session());
    start(api);
    await vi.advanceTimersByTimeAsync(1_000);
    api.act(
      { ...count(1, "x"), sessionId: 99 },
      { opId: "y", sessionId: 7, type: "count", counterId: "gone", delta: 1 },
    );
    await vi.advanceTimersByTimeAsync(50);
    expect(useAppStore.getState().activeSessions[0].counts).toBeUndefined();
    expect(api.told.at(-1)!.applied).toEqual(["x", "y"]);
  });
});
