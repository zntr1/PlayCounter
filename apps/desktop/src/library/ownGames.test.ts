import type { Session } from "@playcounter/shared";
import { beforeEach, expect, it } from "vitest";
import { useAppStore } from "../store";
import type { LibraryImportEntry } from "@playcounter/core/library/types";
import { ownGamesFromState } from "@playcounter/core/library/ownGames";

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
