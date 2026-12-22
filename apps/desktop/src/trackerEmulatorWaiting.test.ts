// An emulator game counts from the moment it runs, not from the moment the
// player (or the server) says which game it is.
import type { Game } from "@playcounter/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { invokeMock } = vi.hoisted(() => ({ invokeMock: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({
  convertFileSrc: (value: string) => value,
  invoke: invokeMock,
}));
vi.mock("@tauri-apps/api/app", () => ({ getVersion: async () => "1.9.0" }));

import { useAppStore } from "./store";
import { needsPick } from "./emulators/resolve";
import {
  forgetEmulatorMapping,
  hydrate,
  persist,
  resumeSession,
  pauseSession,
  scanProcessesNow,
  selectEmulatorGame,
  stopTrackerForReset,
} from "./tracker";
import { resetSleepWatch } from "./sleepGap";

const START = Date.parse("2026-12-20T18:00:00.000Z");
const POKEMON: Game = {
  id: 42,
  igdbId: 42,
  name: "Pokémon FireRed Version",
  coverUrl: "",
  source: "igdb",
};
const KEY = "mgba:rom:pokemon fire";

const storage = new Map<string, string>();
let processes: unknown[] = [];
let answer: () => unknown;

const mgba = (game: string | null, pid = 7) => ({
  exeName: "mGBA.exe",
  exePath: "C:/mGBA/mGBA.exe",
  pid,
  startedAtUnix: 1,
  emulatorId: "mgba",
  windowTitle: game ? `mGBA - ${game} (60 fps) - 0.10.5` : "mGBA - 0.10.5",
});
const iso = (seconds: number) => new Date(START + seconds * 1000).toISOString();
const active = () => useAppStore.getState().activeSessions;
const history = () =>
  useAppStore
    .getState()
    .recentSessions.map(({ startedAt, durationSeconds }) => ({
      startedAt,
      durationSeconds,
    }));

/** Lets the clock run to `seconds` after the start, with a scan on the way
 *  every five seconds and one at the end. */
async function runTo(seconds: number) {
  const until = START + seconds * 1000;
  while (Date.now() < until) {
    vi.setSystemTime(Math.min(until, Date.now() + 5_000));
    await scanProcessesNow();
  }
}

/** The game is unloaded at `seconds`; two scans in a row have to say so. */
async function unloadAt(seconds: number) {
  await runTo(seconds - 10);
  processes = [mgba(null)];
  await runTo(seconds);
}

beforeEach(async () => {
  vi.useFakeTimers();
  vi.setSystemTime(START);
  vi.stubGlobal("window", globalThis);
  vi.stubGlobal("navigator", { userAgent: "Windows", platform: "Win32" });
  storage.clear();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => void storage.set(key, value),
    removeItem: (key: string) => void storage.delete(key),
  });
  answer = () => ({ results: [], matches: [] });
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json(answer())),
  );
  invokeMock.mockReset();
  invokeMock.mockImplementation(async (command: string) =>
    command === "scan_processes" ? processes : undefined,
  );
  resetSleepWatch();
  useAppStore.setState({
    ...useAppStore.getInitialState(),
    backendHealth: { status: "online", checkedAt: iso(0), detail: null },
  });
  processes = [mgba("POKEMON FIRE")];
  await scanProcessesNow();
  expect(
    useAppStore.getState().emulatorObservations.map((item) => item.key),
  ).toEqual([KEY]);
});

afterEach(async () => {
  await stopTrackerForReset();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("time before an emulator game is known", () => {
  it.each([
    [45, 30],
    [59, 90],
    [60, 90],
    [75, 25],
    [600, 300],
  ])(
    "picked after %i s and played %i s longer is one session",
    async (waited, played) => {
      await runTo(waited);
      await selectEmulatorGame(KEY, POKEMON);
      expect(history()).toEqual([]);
      expect(active()).toEqual([
        expect.objectContaining({ gameId: 42, startedAt: iso(0) }),
      ]);
      await unloadAt(waited + played);
      expect(active()).toEqual([]);
      expect(history()).toEqual([
        { startedAt: iso(0), durationSeconds: waited + played },
      ]);
    },
  );

  it("counts from the start when the server names the game later", async () => {
    await runTo(50);
    answer = () => ({
      matches: [],
      results: [{ key: KEY, confidence: "probable", game: POKEMON }],
    });
    // The next lookup is due after the retry interval.
    await runTo(45 * 60);
    expect(active()).toEqual([
      expect.objectContaining({ gameId: 42, startedAt: iso(0) }),
    ]);
    expect(history()).toEqual([]);
  });

  it("is one session when the server answers just after the pick", async () => {
    await runTo(40);
    let release!: (response: Response) => void;
    const held = new Promise<Response>((resolve) => (release = resolve));
    vi.mocked(fetch).mockImplementation(async (url) =>
      String(url).endsWith("/api/emulator/resolve")
        ? held
        : Response.json({ matches: [] }),
    );
    // The next lookup is due.
    useAppStore.setState({
      emulatorObservations: useAppStore
        .getState()
        .emulatorObservations.map((item) =>
          item.kind === "content"
            ? { ...item, lastCheckedAt: undefined }
            : item,
        ),
    });
    vi.setSystemTime(START + 45_000);
    const scanning = scanProcessesNow();
    await vi.waitFor(() =>
      expect(
        vi
          .mocked(fetch)
          .mock.calls.filter(([url]) =>
            String(url).endsWith("/api/emulator/resolve"),
          ).length,
      ).toBeGreaterThan(1),
    );
    vi.setSystemTime(START + 47_000);
    await selectEmulatorGame(KEY, POKEMON);
    release(Response.json({ results: [] }));
    await scanning;
    await unloadAt(80);
    expect(history()).toEqual([{ startedAt: iso(0), durationSeconds: 80 }]);
  });

  it("keeps an earlier play apart from the running one", async () => {
    await unloadAt(200);
    await runTo(1000);
    processes = [mgba("POKEMON FIRE")];
    await runTo(1040);
    await selectEmulatorGame(KEY, POKEMON);
    expect(active()).toEqual([
      expect.objectContaining({ startedAt: iso(1005) }),
    ]);
    expect(history()).toEqual([{ startedAt: iso(0), durationSeconds: 200 }]);
  });

  it("keeps every play at its own time, picked during a later one or after it", async () => {
    for (const pickedDuring of [true, false]) {
      await stopTrackerForReset();
      resetSleepWatch();
      useAppStore.setState({
        emulatorObservations: [],
        emulatorMappings: new Map(),
        recentSessions: [],
        activeSessions: [],
      });
      vi.setSystemTime(START);
      processes = [mgba("POKEMON FIRE")];
      await scanProcessesNow();
      await unloadAt(80);
      await runTo(200);
      processes = [mgba("POKEMON FIRE")];
      await runTo(240);
      if (pickedDuring) await selectEmulatorGame(KEY, POKEMON);
      await unloadAt(275);
      await runTo(300);
      if (!pickedDuring) await selectEmulatorGame(KEY, POKEMON);
      expect(active()).toEqual([]);
      const plays = useAppStore
        .getState()
        .recentSessions.map(({ startedAt, endedAt, durationSeconds }) => ({
          startedAt,
          endedAt,
          durationSeconds,
        }))
        .sort((a, b) => a.startedAt.localeCompare(b.startedAt));
      expect(plays).toEqual([
        { startedAt: iso(0), endedAt: iso(80), durationSeconds: 80 },
        { startedAt: iso(205), endedAt: iso(275), durationSeconds: 70 },
      ]);
    }
  });

  it("puts time an older version only added up before the plays it knows", async () => {
    await unloadAt(80);
    useAppStore.setState({
      emulatorObservations: useAppStore
        .getState()
        .emulatorObservations.map((item) =>
          item.kind === "content"
            ? { ...item, trackedSeconds: (item.trackedSeconds ?? 0) + 600 }
            : item,
        ),
    });
    await selectEmulatorGame(KEY, POKEMON);
    expect(history()).toEqual(
      expect.arrayContaining([
        { startedAt: iso(0), durationSeconds: 80 },
        { startedAt: iso(-600), durationSeconds: 600 },
      ]),
    );
    expect(history()).toHaveLength(2);
  });

  it("keeps the time of a hundred plays when there are more", async () => {
    for (let index = 0; index < 104; index += 1) {
      processes = [mgba("POKEMON FIRE")];
      await runTo(index * 100 + 60);
      processes = [mgba(null)];
      await runTo(index * 100 + 100);
    }
    const [seen] = useAppStore.getState().emulatorObservations;
    const tracked = seen.kind === "content" ? seen.trackedSeconds : 0;
    await selectEmulatorGame(KEY, POKEMON);
    expect(history()).toHaveLength(101);
    expect(
      history().reduce((sum, entry) => sum + (entry.durationSeconds ?? 0), 0),
    ).toBe(tracked);
  });

  it("leaves a sleep out", async () => {
    await runTo(120);
    vi.setSystemTime(START + 3_720_000);
    await scanProcessesNow();
    await runTo(3_780);
    await selectEmulatorGame(KEY, POKEMON);
    await unloadAt(3_840);
    expect(history()).toEqual([{ startedAt: iso(0), durationSeconds: 240 }]);
  });

  it("still leaves a pause out", async () => {
    await runTo(45);
    await selectEmulatorGame(KEY, POKEMON);
    pauseSession(active()[0].id);
    await runTo(105);
    resumeSession(active()[0].id);
    await unloadAt(165);
    expect(history()).toEqual([{ startedAt: iso(0), durationSeconds: 105 }]);
  });

  it("credits a game picked after it was closed as before", async () => {
    await unloadAt(90);
    await runTo(300);
    await selectEmulatorGame(KEY, POKEMON);
    expect(active()).toEqual([]);
    expect(history().map((entry) => entry.durationSeconds)).toEqual([90]);
  });

  it("adds only what an open session of the same game does not count", async () => {
    await runTo(100);
    processes = [mgba("POKEMON FIRE"), mgba("POKEMON FIRE (USA)", 8)];
    await runTo(110);
    await selectEmulatorGame("mgba:rom:pokemon fire (usa)", POKEMON);
    expect(active()).toEqual([
      expect.objectContaining({ startedAt: iso(105) }),
    ]);
    await runTo(200);
    await selectEmulatorGame(KEY, POKEMON);
    expect(active()).toHaveLength(1);
    expect(history()).toEqual([{ startedAt: iso(0), durationSeconds: 105 }]);
  });

  it("does not count the time PlayCounter was closed", async () => {
    await runTo(100);
    persist();
    await stopTrackerForReset();
    vi.setSystemTime(START + 4_000_000);
    resetSleepWatch();
    hydrate();
    await scanProcessesNow();
    await runTo(4_045);
    await selectEmulatorGame(KEY, POKEMON);
    expect(active()).toEqual([
      expect.objectContaining({ startedAt: iso(4_000) }),
    ]);
    const [earlier] = history();
    expect(earlier.startedAt).toBe(iso(0));
    expect(earlier.durationSeconds).toBeGreaterThanOrEqual(60);
    expect(earlier.durationSeconds).toBeLessThanOrEqual(100);
  });
});

describe("a game the player told PlayCounter to forget", () => {
  const seen = () => {
    const [item] = useAppStore.getState().emulatorObservations;
    return item?.kind === "content" ? item : undefined;
  };
  const isLinked = () => useAppStore.getState().emulatorMappings.has(KEY);
  const known = { key: KEY, confidence: "curated", game: POKEMON };

  beforeEach(async () => {
    await runTo(60);
    await selectEmulatorGame(KEY, POKEMON);
    answer = () => ({ matches: [], results: [known] });
  });

  it("is asked about while it runs, with the server's game as a suggestion", async () => {
    await runTo(120);
    await forgetEmulatorMapping(KEY);
    await runTo(200);
    expect(isLinked()).toBe(false);
    expect(active()).toEqual([]);
    expect(seen()).toMatchObject({ state: "ambiguous", candidates: [POKEMON] });
    expect(needsPick(seen()!)).toBe(true);

    await selectEmulatorGame(KEY, { ...POKEMON, id: 43, igdbId: 43 });
    await runTo(230);
    expect(active()).toEqual([
      expect.objectContaining({ gameId: 43, startedAt: iso(120) }),
    ]);
  });

  it("is asked about when it runs again, also after a restart", async () => {
    await unloadAt(120);
    await forgetEmulatorMapping(KEY);
    await runTo(200);
    expect(isLinked()).toBe(false);
    // Nothing to pick for a game that is not played.
    expect(needsPick(seen()!)).toBe(false);

    persist();
    await stopTrackerForReset();
    useAppStore.setState({ emulatorObservations: [] });
    resetSleepWatch();
    hydrate();
    processes = [mgba("POKEMON FIRE")];
    await runTo(300);
    expect(isLinked()).toBe(false);
    expect(active()).toEqual([]);
    expect(seen()).toMatchObject({ state: "ambiguous", candidates: [POKEMON] });
    expect(needsPick(seen()!)).toBe(true);
    // Closed without a pick: its time waits.
    await unloadAt(400);
    expect(needsPick(seen()!)).toBe(true);
  });

  it("stays forgotten when PlayCounter closes during the lookup", async () => {
    await unloadAt(120);
    await forgetEmulatorMapping(KEY);
    useAppStore.setState({
      emulatorObservations: [{ ...seen()!, state: "resolving" }],
    });
    persist();
    await stopTrackerForReset();
    useAppStore.setState({ emulatorObservations: [] });
    hydrate();
    expect(seen()).toMatchObject({ autoResolve: false });
  });

  it("is searched by hand when the server does not know it", async () => {
    answer = () => ({ matches: [], results: [] });
    await forgetEmulatorMapping(KEY);
    await runTo(120);
    expect(isLinked()).toBe(false);
    expect(seen()).toMatchObject({ state: "unknown" });
    expect(needsPick(seen()!)).toBe(true);
  });
});
