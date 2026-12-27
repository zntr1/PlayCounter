/* Which sessions went from a library on purpose (docs/unlimited-sessions-
   plan.md, step 2). The account sync deletes only those; any other session
   that the account has and the library lacks comes back.

   Up to version 1.10.0 a library kept its newest 2,500 sessions and folded
   the older ones into totals. The sync guessed from what was missing. */

/** Sessions the player removed, by id, until this account has the deletes. */
export type RemovedSessions = { accountId: string; ids: number[] };

/** `sessionRule` of a library that never folds sessions into totals and
 *  writes down what is removed. */
export const SESSION_RULE = 2;

export function readRemovedSessions(value: unknown): RemovedSessions | null {
  if (typeof value !== "object" || value === null) return null;
  const { accountId, ids } = value as Record<string, unknown>;
  if (typeof accountId !== "string" || !accountId || !Array.isArray(ids)) {
    return null;
  }
  return { accountId, ids: ids.filter((id) => typeof id === "number") };
}

/** What it means that a session of the account is missing in a library. */
export type MissingSessions =
  /** It was removed when it is noted here (by record key). */
  | { noted: ReadonlySet<string> }
  /** A library from before the notes: it was removed, unless the library has
   *  totals and the session is older than all in it. Then it is in those.
   *  `removed`: noted since the update, before the first sync. */
  | { hasTotals: boolean; removed?: ReadonlySet<string> };

export function missingSessions(
  saved: Record<string, unknown>,
): MissingSessions {
  const removed = new Set(
    readRemovedSessions(saved.removedSessions)?.ids.map(String),
  );
  if (saved.sessionRule === SESSION_RULE) return { noted: removed };
  const { archivedSeconds } = saved;
  return {
    removed,
    hasTotals: typeof archivedSeconds === "number" && archivedSeconds > 0,
  };
}
