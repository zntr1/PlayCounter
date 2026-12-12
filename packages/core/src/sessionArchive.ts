import type { Session } from "@playcounter/shared";
import { archiveCounts, type ArchivedCounts } from "./counters";
import { gameSecondsKey, isConsoleSession } from "./gameSeconds";
import { archivePlaythroughSeconds } from "./personalLibrary";

/* Sessions past the stored limit live on as totals per game. */

export function foldSessionsIntoArchive(
  archivedSeconds: number,
  currentGameSeconds: Record<string, number>,
  sessions: Session[],
  currentPlaythroughSeconds: Record<string, number> = {},
  currentConsoleSeconds: Record<string, number> = {},
  currentCounts: ArchivedCounts = {},
) {
  const archivedGameSeconds = { ...currentGameSeconds };
  const archivedConsoleSeconds = { ...currentConsoleSeconds };
  for (const session of sessions) {
    const seconds = Math.max(0, session.durationSeconds ?? 0);
    archivedSeconds += seconds;
    const key = gameSecondsKey(session);
    archivedGameSeconds[key] = (archivedGameSeconds[key] ?? 0) + seconds;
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
    archivedCounts: archiveCounts(currentCounts, sessions),
  };
}
