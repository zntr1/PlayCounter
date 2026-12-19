// @vitest-environment happy-dom
import { beforeEach, expect, it } from "vitest";
import {
  recordsFromSaved,
  savedFromRecords,
} from "@playcounter/core/account/records";
import { validateBackupData } from "./backupValidation";
import {
  emptyJournal,
  mergeJournals,
  playthroughCompletionDates,
  playthroughName,
} from "@playcounter/core/personalLibrary";
import { createPersistedPayload } from "./persistence";
import { getGameJournal, useAppStore } from "./store";
import { journalHistory } from "./playthroughChanges";
import { hltbRuns } from "./howLongToBeat";

const game = { gameId: -12, source: "custom" as const, gameName: "Test" };
const state = useAppStore.getState;
const journal = () => getGameJournal(state(), game);
const one = (id: number) => ({
  ...game,
  id,
  exeName: "game.exe",
  startedAt: `2026-03-0${id}T12:00:00Z`,
  endedAt: `2026-03-0${id}T13:00:00Z`,
  durationSeconds: 3600,
  note: "Note " + id,
  counts: { deaths: id },
});
const date = "2026-03-03T12:00:00.000Z";
const other = { ...one(4), gameId: -13 };
beforeEach(() => {
  localStorage.clear();
  useAppStore.setState(useAppStore.getInitialState(), true);
  useAppStore.setState({
    recentSessions: [other, one(3), one(2), one(1)],
    archivedGameSeconds: { "custom:-12": 123, "custom:-13": 456 },
    archivedCounts: {
      "custom:-12": { ":deaths": 4 },
      "custom:-13": { ":deaths": 8 },
    },
  });
  state().updateGameJournal(game, { note: "Goal", status: "playing" });
});

it("finishes the default in place without rewriting sessions, archives, counts or the game note", () => {
  const before = state();
  const result = state().changePlaythrough(game, {
    kind: "finish",
    source: null,
    date,
  })!;
  expect(result.id).toBeNull();
  expect(journal()).toMatchObject({
    status: "playing",
    note: "Goal",
    activePlaythroughId: null,
    defaultPlaythrough: { completedAt: date },
    playthroughs: [],
  });
  expect(state().archivedPlaythroughSeconds).toBe(
    before.archivedPlaythroughSeconds,
  );
  expect(state().archivedCounts).toBe(before.archivedCounts);
  expect(state().recentSessions).toBe(before.recentSessions);
  expect(journalHistory(state(), game).unassigned.seconds).toBe(3 * 3600 + 123);
  useAppStore.setState({ recentSessions: [one(5), ...state().recentSessions] });
  expect(journalHistory(state(), game).unassigned.seconds).toBe(4 * 3600 + 123);
  expect(journal().defaultPlaythrough?.completedAt).toBe(date);
  state().updateGameJournal(game, { favorite: true });
  state().setSessionNote(2, "Later edit");
  expect(result.undo()).toBe(true);
  expect(journal()).not.toHaveProperty("defaultPlaythrough");
  expect(journal()).toMatchObject({
    favorite: true,
    note: "Goal",
    playthroughs: [],
  });
  expect(state().recentSessions.map((s) => s.playthroughId)).toEqual(
    Array(5).fill(undefined),
  );
  expect(state().recentSessions.find((s) => s.id === 2)?.note).toBe(
    "Later edit",
  );
  expect(state().archivedPlaythroughSeconds).toEqual({});
  expect(state().archivedCounts["custom:-12"]).toEqual({ ":deaths": 4 });
});

it("preserves a completed default with only archived time when another playthrough is active", () => {
  useAppStore.setState({ recentSessions: [] });
  const active = state().createPlaythrough(game, "Replay");
  const result = state().changePlaythrough(game, {
    kind: "finish",
    source: null,
    date,
  })!;
  expect(result.id).toBeNull();
  expect(journal().activePlaythroughId).toBe(active);
  expect(journalHistory(state(), game).unassigned.archivedSeconds).toBe(123);
  expect(state().archivedCounts["custom:-12"]).toEqual({ ":deaths": 4 });
  state().updatePlaythrough(game, null, { name: "First" });
  const merged = mergeJournals(emptyJournal(game), journal());
  expect(playthroughName(merged, null)).toBe("First");
  expect(playthroughCompletionDates(merged)).toEqual([date]);
  expect(result.undo()).toBe(false);
  expect(journal().defaultPlaythrough).toEqual({
    name: "First",
    completedAt: date,
    completion: "finished",
  });
});

it("keeps the pinned note with a selection spanning the whole first playthrough", () => {
  useAppStore.setState({ archivedGameSeconds: {}, archivedCounts: {} });
  const result = state().changePlaythrough(game, {
    kind: "start",
    source: null,
    sessions: [1, 2, 3],
    name: "Solo",
  })!;
  expect(journal()).toMatchObject({
    note: "",
    activePlaythroughId: result.id,
    playthroughs: [
      { id: result.id, name: "Solo", note: "Goal", completedAt: null },
    ],
  });
  expect(result.undo()).toBe(true);
  expect(journal().note).toBe("Goal");
});

it("splits a nonconsecutive selection and finishes the remainder in one reversible edit", () => {
  const before = state();
  const result = state().changePlaythrough(game, {
    kind: "start",
    source: null,
    sessions: [1, 3],
    name: "Co-op",
    finishPrevious: date,
  })!;
  expect(journal()).toMatchObject({
    defaultPlaythrough: { completedAt: date },
    note: "Goal",
    playthroughs: [{ id: result.id, name: "Co-op", completedAt: null }],
    activePlaythroughId: result.id,
  });
  expect(state().recentSessions.map((s) => s.playthroughId)).toEqual([
    undefined,
    result.id,
    undefined,
    result.id,
  ]);
  expect(state().archivedPlaythroughSeconds).toBe(
    before.archivedPlaythroughSeconds,
  );
  expect(journalHistory(state(), game).unassigned.seconds).toBe(3600 + 123);
  expect(result.undo()).toBe(true);
  expect(state().recentSessions).toEqual(before.recentSessions);
  expect(state().gameJournals).toEqual(before.gameJournals);
});

it("preserves both halves of a split in backups and account records", () => {
  const result = state().changePlaythrough(game, {
    kind: "start",
    source: null,
    sessions: [3],
    name: "Second",
    finishPrevious: date,
    completion: "completed",
  })!;
  state().changePlaythrough(game, {
    kind: "finish",
    source: result.id,
    date,
    completion: "completed",
  });
  const saved = {
    ...createPersistedPayload(state()),
    installUuid: "11111111-1111-4111-8111-111111111111",
  };
  validateBackupData(saved, "data");
  const restored = savedFromRecords(recordsFromSaved(saved).values(), {});
  expect(journal().defaultPlaythrough).toEqual({
    completedAt: date,
    completion: "completed",
  });
  expect(journal().playthroughs[0].completion).toBe("completed");
  expect(restored.gameJournals).toEqual(saved.gameJournals);
  expect(restored.sessions).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        id: 3,
        playthroughId: result.id,
        note: "Note 3",
      }),
      expect.objectContaining({
        id: 2,
        counts: { deaths: 2 },
      }),
    ]),
  );
  expect(restored.sessions).not.toContainEqual(
    expect.objectContaining({ id: 2, playthroughId: expect.anything() }),
  );
  expect(restored.archivedGameSeconds).toEqual(state().archivedGameSeconds);
  expect(restored.archivedCounts).toEqual(state().archivedCounts);
});

it("keeps ticking live time and counts, and does not roll back a later destination", () => {
  const running = {
    ...game,
    id: 9,
    exeName: "game.exe",
    coverUrl: "",
    startedAt: date,
    checkpointedAt: date,
  };
  useAppStore.setState({ activeSessions: [running] });
  expect(
    state().changePlaythrough(game, {
      kind: "finish",
      source: null,
      date,
    }),
  ).toBeNull();
  const split = state().changePlaythrough(game, {
    kind: "start",
    name: "Speedrun",
    source: null,
    sessions: [9],
  })!;
  expect(state().activeSessions[0].playthroughId).toBe(split.id);
  useAppStore.setState({
    activeSessions: [
      {
        ...state().activeSessions[0],
        counts: { deaths: 4 },
        checkpointedAt: "2026-03-03T12:01:00Z",
      },
    ],
  });
  expect(split.undo()).toBe(true);
  expect(state().activeSessions[0].counts).toEqual({ deaths: 4 });
  const again = state().changePlaythrough(game, {
    kind: "start",
    source: null,
    sessions: [9],
    name: "Co-op",
  })!;
  state().assignSessionPlaythrough(1, again.id);
  expect(again.undo()).toBe(false);
  expect(state().recentSessions.at(-1)?.playthroughId).toBe(again.id);
});

it("rejects cross-game, stale and conflicting moves without partially applying the edit", () => {
  const before = state();
  for (const sessions of [
    [1, 4],
    [1, 99],
  ]) {
    expect(
      state().changePlaythrough(game, {
        kind: "start",
        source: null,
        sessions,
        name: "Bad",
      }),
    ).toBeNull();
    expect(state()).toBe(before);
  }
  const id = state().createPlaythrough(game, "Run")!;
  state().assignSessionPlaythrough(1, id);
  expect(
    state().changePlaythrough(game, {
      kind: "start",
      source: null,
      sessions: [1],
      name: "Bad",
    }),
  ).toBeNull();
  expect(
    state().changePlaythrough(game, {
      kind: "move",
      source: id,
      session: 1,
      target: "missing",
    }),
  ).toBeNull();
  expect(
    state().changePlaythrough(game, {
      kind: "move",
      source: id,
      session: 1,
      target: null,
    }),
  ).not.toBeNull();
  expect(journal().activePlaythroughId).toBe(id);
});

it("keeps a default completion with its own date across merges, reopening and undo", () => {
  state().changePlaythrough(game, {
    kind: "finish",
    source: null,
    date,
    completion: "completed",
  });
  const completed = journal();
  const resumed = state().changePlaythrough(game, {
    kind: "resume",
    source: null,
  })!;
  expect(journal().defaultPlaythrough).toEqual({ completedAt: null });
  expect(mergeJournals(journal(), completed).defaultPlaythrough).toEqual({
    completedAt: null,
  });
  expect(resumed.undo()).toBe(true);
  expect(journal().defaultPlaythrough).toEqual({
    completedAt: date,
    completion: "completed",
  });
  state().updatePlaythrough(game, null, { completion: "finished" });
  expect(journal().defaultPlaythrough).toEqual({
    completedAt: date,
    completion: "finished",
  });
});

it("does not turn a later session into a second completion when the game was marked finished", () => {
  state().updateGameJournal(game, { status: "finished" });
  const saved = state().changePlaythrough(game, {
    kind: "finish",
    date,
    source: null,
  })!;
  const runs = hltbRuns({
    journal: journal(),
    gameSessions: [one(5), ...journalHistory(state(), game).recent],
    gameTotalSeconds: 4 * 3600 + 123,
    archivedPlaythroughSeconds: state().archivedPlaythroughSeconds,
  });
  expect(runs).toHaveLength(1);
  expect(runs[0]).toMatchObject({ id: null, finished: true, finishedAt: date });
  const resumed = state().changePlaythrough(game, {
    kind: "resume",
    source: null,
  })!;
  expect(saved.undo()).toBe(false);
  expect(journal().defaultPlaythrough?.completedAt).toBeNull();
  expect(
    hltbRuns({
      journal: journal(),
      gameSessions: journalHistory(state(), game).recent,
      gameTotalSeconds: 3 * 3600 + 123,
      archivedPlaythroughSeconds: {},
    })[0].finished,
  ).toBe(false);
  expect(resumed.undo()).toBe(true);
  expect(journal().defaultPlaythrough?.completedAt).toBe(date);
});
