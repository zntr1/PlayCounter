import type { Session } from "@playcounter/shared";
import { beforeEach, expect, it } from "vitest";
import { useAppStore } from "../store";
import type { LibraryImportEntry } from "@playcounter/core/library/types";
import { ownGamesFromState } from "@playcounter/core/library/ownGames";
import { summaryStats } from "@playcounter/core/historyStats";
import { foldSessionsIntoArchive } from "@playcounter/core/sessionArchive";
import { journalHistory } from "../playthroughChanges";
import { summarizeGameSessions } from "../ui/gameDetailsStats";
import { myGamesKeys } from "./myGamesKeys";

/* The list My Games shows, built from the app's state alone, so a page
 * without My Games (the web library) counts the same as My Games does. */

const session = (id: number, seconds: number): Session => ({
  id,
  gameId: -1,
  source: "custom",
  gameName: "Local favorite",
  exeName: "local.exe",
  startedAt: `2026-09-1${id}T10:00:00Z`,
  endedAt: `2026-09-1${id}T11:00:00Z`,
  durationSeconds: seconds,
});

const steam: LibraryImportEntry = {
  provider: "steam",
  externalId: "100",
  gameId: 1,
  igdbId: 100,
  source: "igdb",
  name: "Steam favorite",
  coverUrl: "",
  importedAt: "2026-09-13T12:00:00Z",
  lastReadAt: "2026-09-13T12:00:00Z",
  providerSeconds: 36_000,
  linkedExeNames: [],
  linkedExeSources: [],
};

beforeEach(() => {
  useAppStore.setState(useAppStore.getInitialState(), true);
});

it("has no games when nothing was played or added", () => {
  expect(ownGamesFromState(useAppStore.getState())).toEqual([]);
});

it("adds a game's sessions, folded time and adjustments into one total", () => {
  useAppStore.setState({
    recentSessions: [session(1, 3600), session(2, 1800)],
    archivedGameSeconds: { "custom:-1": 600 },
    playtimeAdjustments: { "custom:-1": 300 },
  });

  const [game] = ownGamesFromState(useAppStore.getState());

  expect(game.name).toBe("Local favorite");
  expect(game.sessionCount).toBe(2);
  expect(game.totalSeconds).toBe(3600 + 1800 + 600 + 300);
});

it("counts an imported game from the launcher's hours, as My Games does", () => {
  useAppStore.setState({
    libraryImports: new Map([["steam:100", steam]]),
  });

  const [game] = ownGamesFromState(useAppStore.getState());

  expect(game.name).toBe("Steam favorite");
  expect(game.totalSeconds).toBe(36_000);
  expect(game.libraryImports.map((item) => item.provider)).toEqual(["steam"]);
});

it("keeps all 51 GTA sessions in sync without bringing the ignored file back", () => {
  const now = Date.parse("2026-12-25T12:00:00Z");
  const recentSessions = Array.from({ length: 51 }, (_, i): Session => {
    const durationSeconds = i === 0 ? 5260 : i === 1 ? 2636 : 3600;
    const end = now - i * 86400000;
    return {
      id: i + 1,
      gameId: 1,
      igdbId: 100,
      source: "igdb",
      gameName: "GTA V Enhanced",
      exeName: i === 0 ? "GTA5_Enhanced_BE.exe" : "GTA5_Enhanced.exe",
      durationSeconds,
      startedAt: new Date(end - durationSeconds * 1000).toISOString(),
      endedAt: new Date(end).toISOString(),
    };
  });
  useAppStore.setState({
    recentSessions,
    userIgnoredProcesses: new Set(["gta5_enhanced_be.exe"]),
  });
  const state = useAppStore.getState();
  const [game] = ownGamesFromState(state);
  expect(game).toMatchObject({
    sessionCount: 51,
    totalSeconds: 184296,
    lastPlayedAt: recentSessions[0].endedAt,
    exeNames: ["GTA5_Enhanced.exe"],
  });
  expect(Object.keys(game.exeLastRanAt!)).toEqual(["gta5_enhanced.exe"]);
  expect(summaryStats(recentSessions, now)).toMatchObject({
    sessionCount: game.sessionCount,
    totalSeconds: game.totalSeconds,
  });
  expect(
    summarizeGameSessions(recentSessions, {
      gameKey: game.historyGameKey,
      nowMs: now,
    }),
  ).toMatchObject({
    sessionCount: game.sessionCount,
    trackedSeconds: game.totalSeconds,
  });
  const journal = journalHistory(state, game);
  expect(journal.recent).toHaveLength(game.sessionCount);
  expect(journal.unassigned.seconds).toBe(game.totalSeconds);

  const [archived] = ownGamesFromState({
    ...state,
    ...foldSessionsIntoArchive(0, {}, recentSessions.slice(0, 1)),
    recentSessions: recentSessions.slice(1),
  });
  expect(archived.totalSeconds).toBe(game.totalSeconds);
  expect(archived.sessionCount).toBe(50);
});

it("keeps an ignored-only game out of My Games and quick add until restored", () => {
  const recentSessions = [session(1, 600)];
  useAppStore.setState({ recentSessions, blacklist: new Set(["local.exe"]) });
  const state = useAppStore.getState();
  expect(ownGamesFromState(state)).toEqual([]);
  expect(myGamesKeys(state).size).toBe(0);
  expect(state.recentSessions).toEqual(recentSessions);
  const [restored] = ownGamesFromState({ ...state, blacklist: new Set() });
  expect(restored).toMatchObject({ sessionCount: 1, totalSeconds: 600 });
});

it("counts ignored history on an imported game without relisting a blocked file", () => {
  const run: Session = {
    ...session(1, 600),
    gameId: steam.gameId,
    igdbId: steam.igdbId,
    gameName: steam.name,
    source: "igdb",
  };
  const imported = {
    ...steam,
    providerSeconds: 0,
    linkedExeNames: ["local.exe", "other.exe"],
  };
  useAppStore.setState({
    recentSessions: [run],
    userIgnoredProcesses: new Set(["local*.exe"]),
    libraryImports: new Map([["steam:100", imported]]),
  });
  const [game] = ownGamesFromState(useAppStore.getState());
  expect(game).toMatchObject({
    sessionCount: 1,
    totalSeconds: 600,
    exeNames: ["other.exe"],
    lastPlayedAt: run.endedAt,
    hasLastPlayedEvidence: true,
  });
});
