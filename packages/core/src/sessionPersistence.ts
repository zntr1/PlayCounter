import { sessionStartMs } from "./historyStats";

export const MIN_SESSION_DURATION_SECONDS = 60;

export function isPersistableSession(session: {
  durationSeconds: number | null;
  playthroughLap?: true;
}) {
  const duration = session.durationSeconds ?? 0;
  return (
    duration >= MIN_SESSION_DURATION_SECONDS ||
    (session.playthroughLap === true && duration > 0)
  );
}

export function filterPersistableSessions<
  T extends { durationSeconds: number | null },
>(sessions: T[]): T[] {
  return sessions.filter(isPersistableSession);
}

/** The sessions that are kept, newest first. */
export function normalizeSessions<
  T extends { durationSeconds: number | null; startedAt: string },
>(sessions: T[]): T[] {
  return filterPersistableSessions(sessions).sort(
    (left, right) => sessionStartMs(right) - sessionStartMs(left),
  );
}
