import type { Session } from "@playcounter/shared";
import { archiveCounts, type ArchivedCounts } from "./counters";
import {
  gameSecondsRefFromKey,
  gameSecondsKey,
  isConsoleSession,
} from "./gameSeconds";
import { archivePlaythroughSeconds } from "./personalLibrary";

/** Phone games can have no other library entry. Keep their identity when
 * the last session leaves History, including custom games without IGDB. */
export type ArchivedPhoneGame = {
  seconds: number;
  gameName: string;
  coverUrl: string;
  igdbId?: number;
  lastPlayedAt: string;
};
export type ArchivedPhoneGames = Record<string, ArchivedPhoneGame>;

export function mergePhoneGame(
  before: ArchivedPhoneGame | undefined,
  row: ArchivedPhoneGame,
): ArchivedPhoneGame {
  if (!before) return row;
  const latest =
    Date.parse(before.lastPlayedAt) > Date.parse(row.lastPlayedAt)
      ? before
      : row;
  return { ...latest, seconds: before.seconds + row.seconds };
}

export function readPhoneArchive(raw: unknown): ArchivedPhoneGames {
  const games: ArchivedPhoneGames = {};
  if (!raw || typeof raw !== "object") return games;
  for (const [key, row] of Object.entries(raw)) {
    if (
      !gameSecondsRefFromKey(key) ||
      !row ||
      !Number.isFinite(row.seconds) ||
      row.seconds <= 0 ||
      typeof row.gameName !== "string" ||
      typeof row.coverUrl !== "string" ||
      typeof row.lastPlayedAt !== "string" ||
      !Number.isFinite(Date.parse(row.lastPlayedAt))
    )
      continue;
    games[key] = {
      seconds: row.seconds,
      gameName: row.gameName,
      coverUrl: row.coverUrl,
      lastPlayedAt: row.lastPlayedAt,
      ...(Number.isSafeInteger(row.igdbId) && row.igdbId > 0
        ? { igdbId: row.igdbId }
        : {}),
    };
  }
  return games;
}

/* Sessions past the stored limit live on as totals per game. */

export function foldSessionsIntoArchive(
  archivedSeconds: number,
  currentGameSeconds: Record<string, number>,
  sessions: Session[],
  currentPlaythroughSeconds: Record<string, number> = {},
  currentConsoleSeconds: Record<string, number> = {},
  currentCounts: ArchivedCounts = {},
  currentPhoneGames: ArchivedPhoneGames = {},
) {
  const archivedGameSeconds = { ...currentGameSeconds };
  const archivedConsoleSeconds = { ...currentConsoleSeconds };
  let archivedPhoneGames = currentPhoneGames;
  for (const session of sessions) {
    const seconds = Math.max(0, session.durationSeconds ?? 0);
    archivedSeconds += seconds;
    const key = gameSecondsKey(session);
    archivedGameSeconds[key] = (archivedGameSeconds[key] ?? 0) + seconds;
    if (seconds > 0 && session.origin === "iphone") {
      if (archivedPhoneGames === currentPhoneGames)
        archivedPhoneGames = { ...currentPhoneGames };
      archivedPhoneGames[key] = mergePhoneGame(archivedPhoneGames[key], {
        seconds,
        gameName: session.gameName ?? "",
        coverUrl: session.coverUrl ?? "",
        ...(session.igdbId ? { igdbId: session.igdbId } : {}),
        lastPlayedAt: session.endedAt ?? session.startedAt,
      });
    }
    if (seconds > 0 && isConsoleSession(session))
      archivedConsoleSeconds[key] =
        (archivedConsoleSeconds[key] ?? 0) + seconds;
  }
  return {
    archivedSeconds,
    archivedGameSeconds,
    archivedPlaythroughSeconds: archivePlaythroughSeconds(
      currentPlaythroughSeconds,
      sessions,
    ),
    archivedConsoleSeconds,
    archivedPhoneGames,
    archivedCounts: archiveCounts(currentCounts, sessions),
  };
}
