// The server answers late: what the player did in the meantime counts, not
// what was true when PlayCounter asked.
import type { Game } from "@playcounter/shared";
import type { EmulatorMapping } from "@playcounter/core/emulators/types";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { invokeMock } = vi.hoisted(() => ({ invokeMock: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({
  convertFileSrc: (value: string) => value,
  invoke: invokeMock,
}));
vi.mock("@tauri-apps/api/app", () => ({ getVersion: async () => "1.9.0" }));

import { useAppStore, type ExeCacheEntry } from "./store";
import {
  applyLocalLinkGameMatch,
  cancelCommunitySuggestion,
  forgetEmulatorMapping,
  ignoreEmulatorContent,
  scanProcessesNow,
  selectAmbiguousMatch,
  selectEmulatorGame,
  shareEmulatorMapping,
  stopTrackerForReset,
  submitLocalLinkToCommunity,
} from "./tracker";

const KEY = "mgba:rom:pokemon fire";
const NOW = "2026-12-20T18:00:00.000Z";
const game = (id: number, name: string): Game => ({
  id,
  igdbId: id,
  name,
  coverUrl: "",
  source: "igdb",
});
const SHARED = game(20, "Shared game");
const NEWER = game(30, "Newer choice");

const storage = new Map<string, string>();
let processes: unknown[] = [];
const mgba = () => ({
  exeName: "mGBA.exe",
  exePath: "C:/mGBA/mGBA.exe",
  pid: 7,
  startedAtUnix: 1,
  emulatorId: "mgba",
  windowTitle: "mGBA - POKEMON FIRE (60 fps) - 0.10.5",
});
const mapped = (): EmulatorMapping => ({
  contentKey: KEY,
  emulatorId: "mgba",
  label: "mGBA",
  contentKind: "rom",
  contentValue: "pokemon fire",
  display: "POKEMON FIRE",
  trust: "recognized",
  decision: "game",
  gameId: SHARED.id,
  igdbId: SHARED.igdbId,
  gameName: SHARED.name,
  coverUrl: "",
  source: "igdb",
  confidence: "user",
  shareable: true,
  decidedAt: NOW,
  lastSeenAt: NOW,
});

/** Holds back the answer to one request until the test gives it. */
function holdAnswer(path: string) {
  let answer!: (response: Response) => void;
  let fail!: (error: Error) => void;
  const held = new Promise<Response>((resolve, reject) => {
    answer = resolve;
    fail = reject;
  });
  let asked!: () => void;
  const wasAsked = new Promise<void>((resolve) => (asked = resolve));
  vi.stubGlobal(
    "fetch",
    vi.fn((input: RequestInfo | URL) => {
      if (!String(input).endsWith(path)) {
        return Promise.resolve(Response.json({ results: [], matches: [] }));
      }
      asked();
      return held;
    }),
  );
  return {
    wasAsked,
    answer: (body: unknown, status = 200) =>
      answer(Response.json(body, { status })),
    fail: () => fail(new Error("Late failure")),
  };
}

beforeEach(() => {
  vi.stubGlobal("window", globalThis);
  vi.stubGlobal("navigator", { userAgent: "Windows", platform: "Win32" });
  storage.clear();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => void storage.set(key, value),
    removeItem: (key: string) => void storage.delete(key),
  });
  processes = [];
  invokeMock.mockReset();
  invokeMock.mockImplementation(async (command: string) =>
    command === "scan_processes" ? processes : undefined,
  );
  useAppStore.setState({
    ...useAppStore.getInitialState(),
    installUuid: "550e8400-e29b-41d4-a716-446655440000",
    backendHealth: { status: "online", checkedAt: NOW, detail: null },
  });
});

afterEach(async () => {
  await stopTrackerForReset();
  vi.unstubAllGlobals();
});

describe("sharing an emulator game", () => {
  const link = () => useAppStore.getState().emulatorMappings.get(KEY);

  describe.each(["pending", "rejected", "already_curated"])(
    "answered with %s",
    (status) => {
      async function shareWhile(change: () => unknown) {
        useAppStore.setState({ emulatorMappings: new Map([[KEY, mapped()]]) });
        const server = holdAnswer("/api/emulator/suggestions");
        const sharing = shareEmulatorMapping(KEY);
        await server.wasAsked;
        await change();
        server.answer({ status });
        await sharing;
      }

      it("keeps the game picked in the meantime", async () => {
        await shareWhile(() => selectEmulatorGame(KEY, NEWER));
        expect(link()).toMatchObject({ decision: "game", gameId: 30 });
        expect(link()?.share).toBeUndefined();
        expect(useAppStore.getState().notifications).toEqual([]);
      });

      it("keeps a link forgotten", async () => {
        await shareWhile(() => forgetEmulatorMapping(KEY));
        expect(link()).toBeUndefined();
        expect(useAppStore.getState().notifications).toEqual([]);
      });

      it("keeps the content ignored", async () => {
        await shareWhile(() => ignoreEmulatorContent(KEY));
        expect(link()).toMatchObject({ decision: "ignored" });
        expect(link()?.gameId).toBeUndefined();
        expect(link()?.share).toBeUndefined();
      });

      it("keeps what else changed on the same link", async () => {
        const lastSeenAt = "2026-12-20T18:05:00.000Z";
        await shareWhile(() =>
          useAppStore.getState().setEmulatorMapping({
            ...mapped(),
            lastSeenAt,
          }),
        );
        expect(link()).toMatchObject({
          gameId: 20,
          lastSeenAt,
          share: { status, gameId: 20 },
        });
      });
    },
  );
});

describe("a server that cannot do something yet", () => {
  function serve(answers: Record<string, () => Response>) {
    const asked: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        asked.push(String(input));
        const path = Object.keys(answers).find((it) =>
          String(input).startsWith(it),
        );
        return path
          ? answers[path]()
          : Response.json({ results: [], matches: [] });
      }),
    );
    return asked;
  }
  const useServer = (apiEndpoint: string) =>
    useAppStore.setState({
      settings: { ...useAppStore.getState().settings, apiEndpoint },
    });
  const servers = {
    "https://old.example.test": () => Response.json({}, { status: 404 }),
    "https://new.example.test": () =>
      Response.json({ status: "pending", ok: true }),
  };

  it("does not stop sharing on another one", async () => {
    const asked = serve(servers);
    useServer("https://old.example.test");
    useAppStore.setState({ emulatorMappings: new Map([[KEY, mapped()]]) });
    expect(await shareEmulatorMapping(KEY)).toEqual({ kind: "unavailable" });
    expect(await shareEmulatorMapping(KEY)).toEqual({ kind: "unavailable" });
    expect(asked).toHaveLength(1);
    useServer("https://new.example.test");
    expect(await shareEmulatorMapping(KEY)).toMatchObject({ kind: "shared" });
  });

  it("does not stop taking a suggestion back on another one", async () => {
    const asked = serve({
      ...servers,
      "https://new.example.test": () => Response.json({ status: "cancelled" }),
    });
    useServer("https://old.example.test");
    useAppStore.getState().setExeCacheEntry({
      exeName: "Mine.exe",
      state: "matched",
      gameId: -42,
      gameName: "Mine",
      source: "custom",
      communitySuggestionId: 42,
      lastCheckedAt: NOW,
    });
    const cancel = () => cancelCommunitySuggestion("Mine.exe", 42);
    expect(await cancel()).toEqual({ kind: "unavailable" });
    expect(await cancel()).toEqual({ kind: "unavailable" });
    expect(asked).toHaveLength(1);
    useServer("https://new.example.test");
    expect(await cancel()).toEqual({ kind: "cancelled" });
  });
});

describe("sharing a normal game", () => {
  const ref = { kind: "exe", key: "dots.exe" } as const;
  const custom = (): ExeCacheEntry => ({
    exeName: "dots.exe",
    state: "matched",
    gameId: -5,
    igdbId: SHARED.igdbId,
    gameName: SHARED.name,
    coverUrl: "",
    source: "custom",
    lastCheckedAt: NOW,
  });
  const link = () => useAppStore.getState().exeCache.get("dots.exe");

  describe.each([
    ["the game is known", { igdbGame: SHARED }],
    ["the match was approved before", { id: 7, verified: true }],
    ["it went to review", { id: 7 }],
    ["it was rejected before", { id: 7, rejected: true }],
    ["the request failed", null],
  ])("when %s", (_name, body) => {
    async function shareWhile(change: () => unknown) {
      useAppStore.setState({ exeCache: new Map([["dots.exe", custom()]]) });
      const server = holdAnswer("/api/community/suggestions");
      const sharing = submitLocalLinkToCommunity(ref);
      await server.wasAsked;
      await change();
      const changed = link();
      if (body) server.answer(body);
      else server.fail();
      await sharing;
      return changed;
    }

    it("keeps the game picked in the meantime", async () => {
      const changed = await shareWhile(() =>
        applyLocalLinkGameMatch(ref, NEWER),
      );
      expect(changed).toMatchObject({ gameId: 30, source: "igdb" });
      expect(link()).toEqual(changed);
    });

    it("keeps another Custom game picked in the meantime", async () => {
      const changed = await shareWhile(() =>
        useAppStore.getState().setExeCacheEntry({
          ...custom(),
          igdbId: NEWER.igdbId,
          gameName: NEWER.name,
        }),
      );
      expect(changed).toMatchObject({ igdbId: 30, source: "custom" });
      expect(link()).toEqual(changed);
    });

    it("keeps a removed link removed", async () => {
      await shareWhile(() => useAppStore.setState({ exeCache: new Map() }));
      expect(link()).toBeUndefined();
    });
  });
});

describe("a lookup answered after emulator detection was turned off", () => {
  const answer = {
    matches: [],
    results: [{ key: KEY, confidence: "probable", game: SHARED }],
  };
  async function scanWhile(change: () => void) {
    processes = [mgba()];
    const server = holdAnswer("/api/emulator/resolve");
    const scanning = scanProcessesNow();
    await server.wasAsked;
    change();
    server.answer(answer);
    await scanning;
  }

  it("links and tracks the game when nothing changed", async () => {
    await scanWhile(() => undefined);
    expect(useAppStore.getState().emulatorMappings.has(KEY)).toBe(true);
    expect(useAppStore.getState().activeSessions).toHaveLength(1);
  });

  it.each([
    [
      "detection is off",
      () =>
        useAppStore.getState().setEmulatorSetting("emulatorDetection", false),
    ],
    [
      "online lookup is off",
      () =>
        useAppStore
          .getState()
          .setEmulatorSetting("emulatorContentLookup", false),
    ],
    [
      "this emulator is ignored",
      () => useAppStore.getState().setEmulatorIgnoredSetting("mgba", true),
    ],
  ])("changes nothing when %s", async (_name, change) => {
    await scanWhile(change);
    expect(useAppStore.getState().emulatorMappings.size).toBe(0);
    expect(useAppStore.getState().activeSessions).toEqual([]);
    expect(useAppStore.getState().recentSessions).toEqual([]);
  });

  it("doesn't ask again without the rejected game", async () => {
    processes = [
      mgba(),
      { ...mgba(), pid: 8, windowTitle: "mGBA - METROID (60 fps) - 0.10.5" },
    ];
    const server = holdAnswer("/api/emulator/resolve");
    const scanning = scanProcessesNow();
    await server.wasAsked;
    useAppStore.getState().setEmulatorSetting("emulatorDetection", false);
    server.answer({ issues: [{ path: "items.0.contentValue" }] }, 400);
    await scanning;
    const lookups = vi
      .mocked(fetch)
      .mock.calls.filter(([url]) =>
        String(url).endsWith("/api/emulator/resolve"),
      );
    expect(lookups).toHaveLength(1);
  });

  it("doesn't start a game that was already linked", async () => {
    const other = { ...mgba(), pid: 8, emulatorId: "mgba" };
    useAppStore.setState({ emulatorMappings: new Map([[KEY, mapped()]]) });
    processes = [
      mgba(),
      { ...other, windowTitle: "mGBA - METROID (60 fps) - 0.10.5" },
    ];
    const server = holdAnswer("/api/emulator/resolve");
    const scanning = scanProcessesNow();
    await server.wasAsked;
    useAppStore.getState().setEmulatorSetting("emulatorDetection", false);
    server.answer({ results: [], matches: [] });
    await scanning;
    expect(useAppStore.getState().activeSessions).toEqual([]);
  });
});

describe("a game picked while a scan waits for the server", () => {
  const sessions = () =>
    useAppStore
      .getState()
      .activeSessions.map(({ id, gameId }) => ({ id, gameId }));
  const finished = () => useAppStore.getState().recentSessions;
  /** A second program the server has to be asked about. */
  const metroid = () => ({
    ...mgba(),
    pid: 8,
    windowTitle: "mGBA - METROID (60 fps) - 0.10.5",
  });
  const program = (exeName: string, pid: number) => ({
    exeName,
    exePath: `C:/Games/${exeName}`,
    pid,
    startedAtUnix: 1,
  });

  async function scanWhile(
    path: string,
    change: () => unknown,
    body: unknown = { results: [], matches: [] },
  ) {
    const server = holdAnswer(path);
    const scanning = scanProcessesNow();
    await server.wasAsked;
    await change();
    const picked = sessions();
    server.answer(body);
    await scanning;
    await scanProcessesNow();
    return picked;
  }

  it.each([
    ["nothing", undefined],
    ["another game", SHARED],
  ])("keeps its session when the server names %s", async (_name, named) => {
    processes = [mgba()];
    const picked = await scanWhile(
      "/api/emulator/resolve",
      () => selectEmulatorGame(KEY, NEWER),
      {
        results: named
          ? [{ key: KEY, confidence: "curated", game: named }]
          : [],
      },
    );
    expect(picked).toEqual([expect.objectContaining({ gameId: NEWER.id })]);
    expect(sessions()).toEqual(picked);
    expect(finished()).toEqual([]);
  });

  it("keeps the session of a corrected game while another one is looked up", async () => {
    useAppStore.setState({ emulatorMappings: new Map([[KEY, mapped()]]) });
    processes = [mgba()];
    await scanProcessesNow();
    const [before] = sessions();
    processes = [mgba(), metroid()];
    await scanWhile("/api/emulator/resolve", () =>
      selectEmulatorGame(KEY, NEWER),
    );
    expect(sessions()).toEqual([{ id: before.id, gameId: NEWER.id }]);
    expect(finished()).toEqual([]);
  });

  it.each([
    ["forgotten", () => forgetEmulatorMapping(KEY)],
    ["ignored", () => ignoreEmulatorContent(KEY)],
  ])("does not start a game that was %s", async (_name, change) => {
    useAppStore.setState({ emulatorMappings: new Map([[KEY, mapped()]]) });
    processes = [mgba(), metroid()];
    await scanWhile("/api/emulator/resolve", change);
    expect(sessions()).toEqual([]);
  });

  it("keeps the session of a normal game as well", async () => {
    useAppStore.getState().setAmbiguousMatch({
      ...program("Race.exe", 9),
      candidates: [SHARED, NEWER],
      detectedAt: new Date().toISOString(),
      lastCheckedAt: new Date().toISOString(),
    });
    processes = [program("Race.exe", 9), program("Other.exe", 10)];
    const picked = await scanWhile("/api/match-processes", () =>
      selectAmbiguousMatch("Race.exe", NEWER),
    );
    expect(picked).toEqual([expect.objectContaining({ gameId: NEWER.id })]);
    expect(sessions()).toEqual(picked);
    expect(finished()).toEqual([]);
  });

  it("keeps a normal game removed", async () => {
    useAppStore.getState().setExeCacheEntry({
      exeName: "Race.exe",
      state: "matched",
      gameId: SHARED.id,
      igdbId: SHARED.igdbId,
      gameName: SHARED.name,
      coverUrl: "",
      source: "igdb",
      lastCheckedAt: new Date().toISOString(),
    });
    processes = [program("Race.exe", 9), program("Other.exe", 10)];
    const server = holdAnswer("/api/match-processes");
    const scanning = scanProcessesNow();
    await server.wasAsked;
    useAppStore.setState({ exeCache: new Map() });
    server.answer({ matches: [] });
    await scanning;
    expect(sessions()).toEqual([]);
  });
});
