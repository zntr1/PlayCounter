// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { playedSeconds } from "@playcounter/core/sessionTime";
import { entryDuration } from "./ui/journalTimeline";
import { setPlaytimeShown } from "./playtimeVisibility";
import { MAX_STORED_SESSIONS } from "@playcounter/core/sessionPersistence";
import {
  recordsFromSaved,
  savedFromRecords,
} from "@playcounter/core/account/records";
import {
  getGameJournal,
  resolvedCanonicalGameKey,
  useAppStore,
  type ActiveSession,
} from "./store";
import {
  startNextPlaythrough,
  startLapFromHotkey,
  restartSession,
  pauseSession,
  resumeSession,
  stopGameTimer,
} from "./tracker";
import { createPersistedPayload } from "./persistence";
import { validateBackupData } from "./backupValidation";
import { screenshotsBySession } from "./screenshots";
import { linkedMediaBySession, type LinkedMedia } from "./media";
import {
  emitOverlayEvent,
  showCurrentSessionOverlay,
  showLapOverlay,
} from "./desktopOverlayBridge";
import { schedulePostGameAchievementRefresh } from "./achievements/backgroundRefresh";

vi.mock("@tauri-apps/api/core", () => ({
  convertFileSrc: (path: string) => path,
  invoke: vi.fn().mockResolvedValue(null),
}));
vi.mock("./desktopOverlayBridge", async (original) => ({
  ...(await original<typeof import("./desktopOverlayBridge")>()),
  emitOverlayEvent: vi.fn(),
  showLapOverlay: vi.fn(),
  showCurrentSessionOverlay: vi.fn(),
}));
vi.mock("./achievements/backgroundRefresh", () => ({
  schedulePostGameAchievementRefresh: vi.fn(),
}));

const state = useAppStore.getState;
const startedAt = "2026-03-19T13:00:00.000Z";
const start = Date.parse(startedAt);
const game: ActiveSession = {
  id: 8,
  gameId: -7,
  source: "custom",
  gameName: "Example",
  coverUrl: "",
  exeName: "example.exe",
  startedAt,
  checkpointedAt: startedAt,
};
const live = () => state().activeSessions[0];
const journal = () => getGameJournal(state(), game);
const at = (ms: number) => vi.setSystemTime(start + ms);
const total = () =>
  state().recentSessions.reduce((sum, s) => sum + (s.durationSeconds ?? 0), 0) +
  state().activeSessions.reduce(
    (sum, s) => sum + playedSeconds(s, Date.now()),
    0,
  );
beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers();
  vi.clearAllMocks();
  at(45000);
  useAppStore.setState(useAppStore.getInitialState(), true);
  useAppStore.setState({ activeSessions: [game] });
});
afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

it("cuts exactly at the press, keeping notes, counts, pictures and clips on the correct side of a pause", () => {
  state().updateGameJournal(game, { note: "Build" });
  const id = state().createPlaythrough(game, "Playthrough 2")!;
  useAppStore.setState({
    activeSessions: [
      {
        ...game,
        playthroughId: id,
        pausedMs: 180000,
        note: "Boss",
        counts: { deaths: 4 },
        lastCounterId: "deaths",
      },
    ],
  });
  at(225400);
  const seen: number[] = [];
  const off = useAppStore.subscribe(() => seen.push(total()));
  expect(startNextPlaythrough(game.id)).toBe("Started Playthrough 3");
  off();
  expect(new Set(seen)).toEqual(new Set([45]));
  const saved = state().recentSessions[0];
  expect(saved).toMatchObject({
    id: game.id,
    playthroughId: id,
    durationSeconds: 45,
    note: "Boss",
    counts: { deaths: 4 },
    endedAt: new Date().toISOString(),
  });
  expect(live().id).not.toBe(game.id);
  expect(live()).toMatchObject({
    startedAt: saved.endedAt,
    checkpointedAt: saved.endedAt,
    exeName: game.exeName,
    playthroughId: journal().activePlaythroughId,
  });
  expect(live().counts).toBeUndefined();
  expect(live().note).toBeUndefined();
  expect(live().pausedMs).toBeUndefined();
  expect(live().lastCounterId).toBeUndefined();
  expect(journal()).toMatchObject({
    note: "Build",
    playthroughs: [
      { name: "Playthrough 2", completedAt: null },
      { name: "Playthrough 3", completedAt: null },
    ],
  });
  expect(emitOverlayEvent).not.toHaveBeenCalled();
  expect(schedulePostGameAchievementRefresh).not.toHaveBeenCalled();
  const shot = (delta: number): LinkedMedia => ({
    gameKey: resolvedCanonicalGameKey(game),
    folder: game.gameName,
    path: String(delta),
    name: "clip",
    bytes: 1,
    modifiedMs: 1,
    previewPath: null,
    caption: null,
    takenAtMs: Date.now() + delta,
    mediaKind: "video",
    mediaSource: "linked-file",
    sourceFolder: "",
    durationSeconds: 3,
    missing: false,
  });
  const pics = [shot(-1), shot(0), shot(1)];
  const spans = [saved, live()];
  for (const map of [
    screenshotsBySession(pics, spans, Date.now() + 10),
    linkedMediaBySession(pics, spans, Date.now() + 10),
  ]) {
    expect(map.get(game.id)).toEqual([pics[0]]);
    expect(map.get(live().id)).toEqual(pics.slice(1));
  }
});

it("keeps fractions and sub-minute laps through a real timer stop, backup and sync", async () => {
  useAppStore.setState({ activeSessions: [{ ...game, timer: true }] });
  at(12400);
  startNextPlaythrough(game.id);
  expect(journal().playthroughs[0].name).toBe("Playthrough 2");
  expect(journal().defaultPlaythrough).toBeUndefined();
  startNextPlaythrough(live().id);
  expect(journal().playthroughs).toHaveLength(1);
  at(23800);
  startNextPlaythrough(live().id);
  expect(journal().playthroughs[1].name).toBe("Playthrough 3");
  expect(total()).toBe(23);
  at(33200);
  expect(total()).toBe(33);
  await stopGameTimer(live().id);
  expect(total()).toBe(33);
  expect(state().recentSessions.map((s) => s.durationSeconds)).toEqual([
    10, 11, 12,
  ]);
  expect(
    state().recentSessions.every(
      (s) => s.origin === "manual" && s.playthroughLap,
    ),
  ).toBe(true);
  const saved = {
    ...createPersistedPayload(state()),
    installUuid: "11111111-1111-4111-8111-111111111111",
  };
  validateBackupData(saved, "data");
  const restored = savedFromRecords(recordsFromSaved(saved).values(), {});
  expect(restored.sessions).toHaveLength(3);
  expect(restored.gameJournals).toEqual(saved.gameJournals);
  state().addSession({
    ...state().recentSessions[0],
    id: 99,
    playthroughLap: undefined,
  });
  expect(state().recentSessions).toHaveLength(3);
});

it("restores the original running session on undo with later time, notes and counts", () => {
  useAppStore.setState({
    activeSessions: [{ ...game, note: "Before", counts: { deaths: 2 } }],
  });
  startNextPlaythrough(game.id);
  const undo = state().toasts[0].action!;
  at(52000);
  pauseSession(live().id);
  at(57000);
  resumeSession(live().id);
  state().setSessionNote(live().id, "After");
  useAppStore.setState({
    activeSessions: [
      { ...live(), counts: { deaths: 3 }, lastCounterId: "deaths" },
    ],
  });
  at(65000);
  expect(total()).toBe(60);
  undo.run();
  expect(total()).toBe(60);
  expect(live()).toMatchObject({
    id: game.id,
    startedAt,
    note: "Before\nAfter",
    counts: { deaths: 5 },
    pausedMs: 5000,
  });
  expect(live().playthroughId).toBeUndefined();
  expect(state().recentSessions).toEqual([]);
  expect(journal().playthroughs).toEqual([]);
});

it("keeps a pause open across a lap and undo", () => {
  pauseSession(game.id);
  at(87000);
  startNextPlaythrough(game.id);
  expect(live().pausedAt).toBe(new Date().toISOString());
  expect(total()).toBe(45);
  at(92000);
  state().toasts[0].action!.run();
  expect(live().pausedAt).toBe(new Date(start + 45000).toISOString());
  resumeSession(game.id);
  at(100000);
  expect(total()).toBe(53);
});

it("advances beyond the highest existing number and refuses stale undo after a later edit", () => {
  state().createPlaythrough(game, "Playthrough 7");
  startNextPlaythrough(game.id);
  const id = live().playthroughId!;
  expect(journal().playthroughs.at(-1)?.name).toBe("Playthrough 8");
  state().updatePlaythrough(game, id, { note: "Keep me" });
  state().toasts[0].action!.run();
  expect(journal().playthroughs.at(-1)?.note).toBe("Keep me");
  expect(live().playthroughId).toBe(id);
});

it("uses the live timer target for the hotkey and leaves other sessions alone", () => {
  const consoleGame = {
    ...game,
    gameId: -12,
    id: 12,
    console: "PS5" as const,
    startedAt: new Date(start + 30000).toISOString(),
  };
  useAppStore.setState({ activeSessions: [game, consoleGame] });
  startLapFromHotkey("playthrough");
  expect(showLapOverlay).toHaveBeenCalledWith(game, "Started Playthrough 2");
  expect(state().activeSessions[1]).toBe(consoleGame);
  useAppStore.setState({ activeSessions: [] });
  startLapFromHotkey("playthrough");
  expect(showCurrentSessionOverlay).toHaveBeenCalledOnce();
});

it("folds old history at the storage limit without losing time", () => {
  const recentSessions = Array.from(
    { length: MAX_STORED_SESSIONS },
    (_, i) => ({
      ...game,
      id: 100 + i,
      startedAt: new Date(start - (i + 1) * 60000).toISOString(),
      endedAt: new Date(start - i * 60000).toISOString(),
      durationSeconds: 60,
    }),
  );
  useAppStore.setState({ recentSessions });
  startNextPlaythrough(game.id);
  expect(state().recentSessions).toHaveLength(MAX_STORED_SESSIONS);
  expect(state().archivedSeconds).toBe(60);
  expect(total() + state().archivedSeconds).toBe(MAX_STORED_SESSIONS * 60 + 45);
  state().toasts[0].action!.run();
  expect(state().archivedSeconds).toBe(0);
  expect(state().recentSessions).toEqual(recentSessions);
});

it("saves each speedrun as a session and keeps the selected playthrough, note and future destination", () => {
  const speedrun = state().createPlaythrough(game, "Speedrun")!;
  state().updatePlaythrough(game, speedrun, { note: "Any%" });
  const casual = state().createPlaythrough(game, "Casual")!;
  useAppStore.setState({
    activeSessions: [
      { ...game, playthroughId: speedrun, note: "Boss", counts: { deaths: 1 } },
    ],
  });
  const journals = state().gameJournals;
  expect(restartSession(game.id)).toBe("New session started · Speedrun");
  const secondId = live().id;
  expect(secondId).not.toBe(game.id);
  expect(live().playthroughId).toBe(speedrun);
  expect(live().note).toBeUndefined();
  expect(live().counts).toBeUndefined();
  expect(playedSeconds(live(), Date.now())).toBe(0);
  expect(state().recentSessions[0]).toMatchObject({
    id: game.id,
    playthroughId: speedrun,
    durationSeconds: 45,
    note: "Boss",
    counts: { deaths: 1 },
  });
  at(62000);
  startLapFromHotkey("session");
  expect(showLapOverlay).toHaveBeenCalledWith(
    expect.objectContaining({ id: secondId }),
    "New session started · Speedrun",
  );
  expect(state().gameJournals).toBe(journals);
  expect(journal().activePlaythroughId).toBe(casual);
  expect(live().playthroughId).toBe(speedrun);
  expect(state().recentSessions.map((s) => s.playthroughId)).toEqual([
    speedrun,
    speedrun,
  ]);
  expect(state().recentSessions.map((s) => s.durationSeconds)).toEqual([
    17, 45,
  ]);
  expect(total()).toBe(62);
  expect(emitOverlayEvent).not.toHaveBeenCalled();
  expect(schedulePostGameAchievementRefresh).not.toHaveBeenCalled();
  state().updatePlaythrough(game, speedrun, { name: "PB attempts" });
  at(65500);
  state().toasts[0].action!.run();
  expect(state().recentSessions).toHaveLength(1);
  expect(live().id).toBe(secondId);
  expect(playedSeconds(live(), Date.now())).toBe(20);
  expect(journal().playthroughs[0]).toMatchObject({
    name: "PB attempts",
    note: "Any%",
    completedAt: null,
  });
  expect(journal().activePlaythroughId).toBe(casual);
  expect(total()).toBe(65);
});

it("restarts an unassigned session without creating a journal, even while paused", () => {
  pauseSession(game.id);
  at(60000);
  startLapFromHotkey("session");
  expect(live().pausedAt).toBe(new Date().toISOString());
  expect(live().playthroughId).toBeUndefined();
  expect(state().recentSessions[0].playthroughId).toBeUndefined();
  expect(state().gameJournals).toEqual({});
  expect(state().recentSessions[0].durationSeconds).toBe(45);
  at(90000);
  expect(total()).toBe(45);
  resumeSession(live().id);
  at(94000);
  expect(total()).toBe(49);
  state().toasts[0].action!.run();
  expect(state().gameJournals).toEqual({});
  expect(live().id).toBe(game.id);
  expect(total()).toBe(49);
});

it("shows seconds for long attempts and respects hidden playtime", () => {
  at(2734000);
  restartSession(game.id);
  const saved = state().recentSessions[0];
  expect(entryDuration(saved, Date.now(), false)).toBe("45:34");
  expect(entryDuration(live(), Date.now(), false)).toBe("00:00");
  try {
    setPlaytimeShown("session");
    expect(entryDuration(saved, Date.now(), false)).not.toMatch(/\d/);
  } finally {
    setPlaytimeShown("all");
  }
});

it("keeps a custom run in the sequence when a player switches from sessions to playthroughs", () => {
  state().createPlaythrough(game, "Playthrough 1");
  const speedrun = state().createPlaythrough(game, "Speedrun")!;
  useAppStore.setState({
    activeSessions: [{ ...game, playthroughId: speedrun }],
  });
  restartSession(game.id);
  at(63000);
  startNextPlaythrough(live().id);
  expect(journal().playthroughs.map((p) => p.name)).toEqual([
    "Playthrough 1",
    "Speedrun",
    "Playthrough 3",
  ]);
});

it("allows a new session after a new playthrough and undoes both in reverse order", () => {
  startNextPlaythrough(game.id);
  const firstLap = live();
  const undoFirst = state().toasts[0].action!;
  at(50000);
  restartSession(firstLap.id);
  const undoSecond = state().toasts[0].action!;
  expect(journal().playthroughs).toHaveLength(1);
  expect(live().playthroughId).toBe(firstLap.playthroughId);
  at(53000);
  undoSecond.run();
  expect(live().id).toBe(firstLap.id);
  undoFirst.run();
  expect(journal().playthroughs).toHaveLength(0);
  expect(live().id).toBe(game.id);
  expect(state().recentSessions).toEqual([]);
  expect(total()).toBe(53);
});
