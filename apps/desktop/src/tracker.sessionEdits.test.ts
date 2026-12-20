import type { Session } from "@playcounter/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("@tauri-apps/api/core", () => ({
  convertFileSrc: (value: string) => value,
  invoke: vi.fn(),
}));
import { recordId, recordsFromSaved } from "@playcounter/core/account/records";
import {
  COUNTER_LIMIT,
  counterTallies,
  journalCounters,
} from "@playcounter/core/counters";
import { milestoneMetrics } from "@playcounter/core/milestones";
import { MAX_STORED_SESSIONS } from "@playcounter/core/sessionPersistence";
import { readPersistedRecord } from "./persistence";
import {
  createGameIdentityResolver,
  getGameJournal,
  useAppStore,
} from "./store";
import {
  combineHistorySessions,
  editHistorySession,
  splitHistorySession,
} from "./tracker";

// Edit, split and combine store like a new session: sorted newest first, the
// oldest beyond the limit archived, and every total follows.

const H = 3600;
const at = (time: string, day = "2026-10-20") =>
  Date.parse(`${day}T${time}:00.000Z`);

let nextId = 1;
function session(start: string, end: string, day?: string): Session {
  return {
    id: nextId++,
    gameId: 7,
    source: "community",
    gameName: "Hollow Knight",
    exeName: "hollow_knight.exe",
    startedAt: new Date(at(start, day)).toISOString(),
    endedAt: new Date(at(end, day)).toISOString(),
    durationSeconds: (at(end, day) - at(start, day)) / 1000,
  };
}

/** The game's total My Games shows, in hours. */
function shownHours() {
  const state = useAppStore.getState();
  return milestoneMetrics({
    sessions: state.recentSessions,
    archivedSeconds: state.archivedSeconds,
    archivedGameSeconds: state.archivedGameSeconds,
    playtimeAdjustments: state.playtimeAdjustments,
    resolveIgdbId: createGameIdentityResolver(
      state.gameMetadata,
      state.exeCache,
      state.libraryImports,
    ),
    verifiedContributions: 0,
  }).games.get("community:7")?.hours;
}

const ids = () => useAppStore.getState().recentSessions.map((s) => s.id);

beforeEach(() => {
  useAppStore.setState(useAppStore.getInitialState(), true);
  const saved = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => saved.set(key, value),
    removeItem: (key: string) => saved.delete(key),
  });
});
afterEach(() => vi.unstubAllGlobals());

describe("changing History sessions", () => {
  it("edits a session, sorts it again and changes the total", () => {
    const early = session("10:00", "11:00");
    const late = session("20:00", "21:00");
    useAppStore.setState({ recentSessions: [late, early] });

    editHistorySession(early.id, { startMs: at("22:00"), endMs: at("23:30") });

    expect(ids()).toEqual([early.id, late.id]);
    expect(shownHours()).toBe(2.5);
  });

  it("saves only the corrected counts and updates game and playthrough totals", () => {
    const early = session("10:00", "11:00");
    const late = session("20:00", "21:00");
    const run = useAppStore.getState().createPlaythrough(early, "Steel Soul")!;
    const wins = useAppStore.getState().addGameCounter(early, "Wins")!;
    early.playthroughId = run;
    early.counts = { deaths: 7, [wins]: 1 };
    early.note = "First boss";
    late.counts = { deaths: 4 };
    const archived = { [`${run}:deaths`]: 10 };
    useAppStore.setState({
      recentSessions: [late, early],
      archivedCounts: { "community:7": archived },
    });

    editHistorySession(early.id, null, { deaths: 2 });
    const corrected = { ...early, counts: { deaths: 2, [wins]: 1 } };
    const state = useAppStore.getState();
    expect(state.recentSessions).toEqual([late, corrected]);
    expect(shownHours()).toBe(2);
    expect(
      counterTallies({
        sessions: state.recentSessions,
        archived: Object.values(state.archivedCounts),
        playthroughId: run,
        sessionId: early.id,
      }).get("deaths"),
    ).toMatchObject({
      session: 2,
      playthrough: 12,
      all: 16,
      best: { count: 4 },
    });
    const saved = readPersistedRecord();
    expect(saved.sessions).toEqual([late, corrected]);
    const key = recordId("session", String(early.id));
    expect(recordsFromSaved(saved).get(key)?.content).toEqual(corrected);

    editHistorySession(early.id, null, { deaths: 0, [wins]: 0 });
    expect(useAppStore.getState().recentSessions[1]).not.toHaveProperty(
      "counts",
    );
    expect(
      recordsFromSaved(readPersistedRecord()).get(key)?.content,
    ).not.toHaveProperty("counts");
  });

  it("publishes new game counters and only this session's values together", () => {
    const early = session("10:00", "11:00");
    const late = session("20:00", "21:00");
    useAppStore.setState({ recentSessions: [late, early] });
    const observed: boolean[] = [];
    const unsubscribe = useAppStore.subscribe((state) => {
      const wins = journalCounters(getGameJournal(state, late)).find(
        (c) => c.name === "Wins",
      );
      observed.push(!!wins && state.recentSessions[1].counts?.[wins.id] === 7);
    });
    const saved = editHistorySession(
      early.id,
      { startMs: at("10:15"), endMs: at("11:00") },
      { deaths: 4 },
      [
        { name: " Wins ", value: 7, shown: false },
        { name: "Misses", value: 0, shown: true },
      ],
    );
    unsubscribe();
    expect(saved).toBe(true);
    expect(observed.length).toBeGreaterThan(0);
    expect(observed.every(Boolean)).toBe(true);
    const state = useAppStore.getState();
    const counters = journalCounters(getGameJournal(state, late));
    expect(counters).toMatchObject([
      { id: "deaths" },
      { name: "Wins", shown: false },
      { name: "Misses", shown: true },
    ]);
    const counts = { deaths: 4, [counters[1].id]: 7 };
    expect(state.recentSessions[0]).toEqual(late);
    expect(state.recentSessions[1].durationSeconds).toBe(45 * 60);
    expect(state.recentSessions[1].counts).toEqual(counts);
    const records = recordsFromSaved(readPersistedRecord());
    expect(
      records.get(recordId("journal", "community:7"))?.content,
    ).toMatchObject({ counters });
    expect(
      records.get(recordId("session", String(early.id)))?.content,
    ).toMatchObject({ counts });
  });

  it("rejects the entire edit for duplicates, missing sessions or invalid values", () => {
    const early = session("10:00", "11:00");
    useAppStore.setState({ recentSessions: [early] });
    const initial = useAppStore.getState();
    const wins = { name: "Wins", value: 1, shown: false };
    for (const invalid of [
      { ...wins, name: " WINS " },
      { ...wins, name: "deaths" },
      { ...wins, name: " " },
      { ...wins, name: "Lost", value: -1 },
    ]) {
      expect(
        editHistorySession(early.id, null, { deaths: 4 }, [wins, invalid]),
      ).toBe(false);
    }
    expect(editHistorySession(-100, null, {}, [wins])).toBe(false);
    expect(editHistorySession(early.id, null, { removed: 1 }, [wins])).toBe(
      false,
    );
    const tooMany = Array.from({ length: COUNTER_LIMIT }, (_, n) => ({
      ...wins,
      name: `Counter ${n}`,
    }));
    expect(editHistorySession(early.id, null, {}, tooMany)).toBe(false);
    expect(useAppStore.getState()).toBe(initial);
  });

  it("splits a session, removes the break and changes the total", () => {
    const whole = session("14:00", "20:00");
    useAppStore.setState({ recentSessions: [whole] });

    splitHistorySession(whole.id, { startMs: at("15:00"), endMs: at("19:00") });

    const sessions = useAppStore.getState().recentSessions;
    expect(sessions).toHaveLength(2);
    expect(sessions[0]).toMatchObject({
      id: whole.id,
      durationSeconds: H,
    });
    expect(sessions[1]!.id).not.toBe(whole.id);
    expect(sessions[1]!.durationSeconds).toBe(H);
    expect(shownHours()).toBe(2);
  });

  it("combines two sessions, counting the gap in the total", () => {
    const first = session("20:00", "21:10");
    const second = session("21:13", "22:30");
    useAppStore.setState({ recentSessions: [second, first] });

    combineHistorySessions(first.id, second.id);

    expect(ids()).toEqual([second.id]);
    expect(shownHours()).toBe(2.5);
  });

  it("archives the oldest session when a split goes over the limit", () => {
    const sessions = Array.from({ length: MAX_STORED_SESSIONS }, (_, index) =>
      session(
        "10:00",
        "11:00",
        new Date(at("00:00", "2020-01-01") + index * 86_400_000)
          .toISOString()
          .slice(0, 10),
      ),
    ).reverse();
    const oldest = sessions.at(-1)!;
    const newest = sessions[0]!;
    useAppStore.setState({ recentSessions: sessions });

    splitHistorySession(newest.id, {
      startMs: Date.parse(newest.startedAt) + 20 * 60_000,
      endMs: Date.parse(newest.startedAt) + 30 * 60_000,
    });

    const state = useAppStore.getState();
    expect(state.recentSessions).toHaveLength(MAX_STORED_SESSIONS);
    expect(state.recentSessions.some((s) => s.id === oldest.id)).toBe(false);
    expect(state.archivedSeconds).toBe(H);
    expect(state.archivedGameSeconds).toEqual({ "community:7": H });
    // Only the 10-minute break is gone from the total.
    expect(shownHours()).toBeCloseTo(MAX_STORED_SESSIONS - 10 / 60, 6);
  });
});
