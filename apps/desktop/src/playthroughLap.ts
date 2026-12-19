import type { Session } from "@playcounter/shared";
import { addCounts, withCounts } from "@playcounter/core/counters";
import {
  getGameJournal,
  personalGameIdentity,
} from "@playcounter/core/gameIdentity";
import {
  SESSION_NOTE_LIMIT,
  playthroughName,
  writeJournal,
  type GameJournal,
} from "@playcounter/core/personalLibrary";
import { sameData } from "@playcounter/core/sameData";
import { historyWithSession, type ActiveSession, type AppState } from "./store";
import { getT } from "./i18n";
import { journalHistory } from "./playthroughChanges";

const t = getT("dialogs");

export type LapKind = "session" | "playthrough";

// The default counts as the first run once it has history. Also advance past
// the highest automatic name when a player has deleted a run in the middle.
function nextLapName(journal: GameJournal, hasDefault: boolean) {
  const name = (number: number) => t("Playthrough {{number}}", { number });
  let highest = 0;
  for (const run of [journal.defaultPlaythrough, ...journal.playthroughs]) {
    const n = Number(run?.name?.match(/\d+/)?.[0]);
    if (Number.isSafeInteger(n + 1) && n > highest && name(n) === run?.name)
      highest = n;
  }
  return name(
    highest
      ? Math.max(highest, journal.playthroughs.length) + 1
      : journal.playthroughs.length + (hasDefault ? 2 : 1),
  );
}

function storedHistory(state: AppState) {
  const {
    recentSessions,
    archivedSeconds,
    archivedGameSeconds,
    archivedConsoleSeconds,
    archivedPhoneGames,
    archivedCounts,
    archivedPlaythroughSeconds,
  } = state;
  return {
    recentSessions,
    archivedSeconds,
    archivedGameSeconds,
    archivedConsoleSeconds,
    archivedPhoneGames,
    archivedCounts,
    archivedPlaythroughSeconds,
  };
}

// This is one state transition. A lap never runs the game's exit, achievement,
// process detection or launch paths, even when the running session changes id.
export function prepareLap(
  state: AppState,
  kind: LapKind,
  previous: ActiveSession,
  saved: Session & { endedAt: string },
  nextId: number,
  carryMs: number,
) {
  const at = saved.endedAt;
  const journal = getGameJournal(state, previous);
  // The live session can be assigned to a different playthrough than the
  // one selected for future launches. A restart keeps both choices intact.
  const run =
    kind === "playthrough"
      ? {
          id: crypto.randomUUID(),
          name: nextLapName(
            journal,
            !previous.playthroughId ||
              !!(
                journal.defaultPlaythrough ||
                journal.note ||
                journalHistory(state, previous).unassigned.seconds
              ),
          ),
          createdAt: at,
          completedAt: null,
          note: "",
        }
      : null;
  const next = run
    ? {
        ...journal,
        playthroughs: [...journal.playthroughs, run],
        activePlaythroughId: run.id,
      }
    : null;
  const {
    note: _note,
    counts: _counts,
    lastCounterId: _last,
    pausedMs: _paused,
    resumedAt: _resumed,
    ...game
  } = previous;
  const live: ActiveSession = {
    ...game,
    id: nextId,
    ...(run ? { playthroughId: run.id } : {}),
    startedAt: at,
    checkpointedAt: at,
    lapCarryMs: carryMs,
    ...(previous.pausedAt ? { pausedAt: at } : {}),
  };
  const history = historyWithSession(state, saved);
  // At the history limit the split folded the oldest session into totals.
  // Undo must also bring that session back, provided nothing else changed.
  const before =
    history.recentSessions.length <= state.recentSessions.length
      ? storedHistory(state)
      : undefined;
  const patch = {
    ...history,
    ...(next
      ? {
          gameJournals: writeJournal(
            state.gameJournals,
            next,
            personalGameIdentity(state),
          ),
        }
      : {}),
    activeSessions: state.activeSessions.map((s) =>
      s.id === previous.id ? live : s,
    ),
  };
  return {
    patch,
    name: run?.name ?? playthroughName(journal, previous.playthroughId ?? null),
    undo(now: AppState): Partial<AppState> | null {
      const current = getGameJournal(now, previous);
      const active = now.activeSessions.find((s) => s.id === nextId);
      const old = now.recentSessions.find((s) => s.id === previous.id);
      if (
        !active ||
        active.startedAt !== at ||
        active.playthroughId !== live.playthroughId ||
        !sameData(old, saved) ||
        (before && !sameData(storedHistory(now), history)) ||
        now.recentSessions.some((s) => s.id === nextId) ||
        now.activeSessions.some((s) => s.id === previous.id)
      )
        return null;
      // Only a new playthrough would be removed by undo. An existing one
      // may have many other sessions and may have been renamed meanwhile.
      if (
        run &&
        next &&
        (current.activePlaythroughId !== run.id ||
          !sameData(current.playthroughs, next.playthroughs) ||
          now.archivedPlaythroughSeconds[run.id] !== undefined ||
          now.recentSessions.some((s) => s.playthroughId === run.id) ||
          now.activeSessions.some(
            (s) => s.id !== nextId && s.playthroughId === run.id,
          ))
      )
        return null;

      // Preserve time, pauses, counts and notes added after the click.
      const note = [previous.note, active.note].filter(Boolean).join("\n");
      if (previous.note && active.note && note.length > SESSION_NOTE_LIMIT)
        return null;
      const samePause = previous.pausedAt && active.pausedAt === at;
      const priorPause =
        previous.pausedAt && !samePause
          ? Date.parse(at) - Date.parse(previous.pausedAt)
          : 0;
      const pausedMs =
        (previous.pausedMs ?? 0) + priorPause + (active.pausedMs ?? 0);
      const { lapCarryMs: _carry, playthroughId: _run, ...rest } = active;
      const restored = withCounts<ActiveSession>(
        {
          ...rest,
          id: previous.id,
          startedAt: previous.startedAt,
          ...(previous.playthroughId
            ? { playthroughId: previous.playthroughId }
            : {}),
          ...(previous.lapCarryMs !== undefined
            ? { lapCarryMs: previous.lapCarryMs }
            : {}),
          ...(samePause ? { pausedAt: previous.pausedAt } : {}),
          ...(pausedMs ? { pausedMs } : {}),
          ...(previous.resumedAt && !active.resumedAt
            ? { resumedAt: previous.resumedAt }
            : {}),
          ...(note ? { note } : {}),
          ...(previous.lastCounterId && !active.lastCounterId
            ? { lastCounterId: previous.lastCounterId }
            : {}),
        },
        addCounts(previous.counts, active.counts),
      );
      return {
        ...(next
          ? {
              gameJournals: writeJournal(
                now.gameJournals,
                {
                  ...current,
                  activePlaythroughId: journal.activePlaythroughId,
                  playthroughs: journal.playthroughs,
                },
                personalGameIdentity(now),
              ),
            }
          : {}),
        ...(before ?? {
          recentSessions: now.recentSessions.filter(
            (s) => s.id !== previous.id,
          ),
        }),
        activeSessions: now.activeSessions.map((s) =>
          s.id === nextId ? restored : s,
        ),
      };
    },
  };
}
