import type { StoreApi } from "zustand";
import {
  getGameJournal,
  personalGameIdentity,
} from "@playcounter/core/gameIdentity";
import type { GameIdentityRef } from "@playcounter/core/gameTypes";
import { gameSecondsRefFromKey } from "@playcounter/core/gameSeconds";
import {
  NAME_LIMIT,
  defaultPlaythroughTime,
  writeJournal,
  type GameJournal,
  type Playthrough,
  type PlaythroughCompletion,
} from "@playcounter/core/personalLibrary";
import { sameData } from "@playcounter/core/sameData";
import type { PersonalLibraryState } from "./personalLibraryStore";

type RunId = string | null;
export type PlaythroughChange =
  | {
      kind: "start";
      source: RunId;
      name: string;
      sessions: number[];
      finishPrevious?: string;
      completion?: PlaythroughCompletion;
    }
  | {
      kind: "finish";
      source: RunId;
      date: string;
      completion?: PlaythroughCompletion;
    }
  | { kind: "resume"; source: RunId; includeLive?: boolean }
  | { kind: "move"; source: RunId; target: RunId; session: number };

export type ChangePlaythrough = (
  game: GameIdentityRef,
  change: PlaythroughChange,
) => { id: RunId; undo: () => boolean } | null;

type State = PersonalLibraryState;

type CompletionPatch = Partial<Pick<Playthrough, "completedAt" | "completion">>;

/** A status edit keeps the exact timestamp. Reopening clears both fields. */
export function updateCompletion<T extends CompletionPatch>(
  run: T,
  patch: CompletionPatch,
): T {
  const next = { ...run };
  if (patch.completedAt !== undefined) next.completedAt = patch.completedAt;
  if (!next.completedAt) delete next.completion;
  else if (patch.completion) next.completion = patch.completion;
  else if (!run.completedAt) next.completion = "finished";
  return next;
}

export function journalHistory(state: State, game: GameIdentityRef) {
  const identity = personalGameIdentity(state);
  const key = identity(game);
  const matches = (s: GameIdentityRef) => identity(s) === key;
  const recent = state.recentSessions.filter(matches);
  const live = state.activeSessions.filter(matches);
  const archived = Object.entries(state.archivedGameSeconds).reduce(
    (total, [k, seconds]) => {
      const ref = gameSecondsRefFromKey(k);
      return total + (ref && matches(ref) ? Math.max(0, seconds) : 0);
    },
    0,
  );
  const journal = getGameJournal(state, game);
  const unassigned = defaultPlaythroughTime(
    journal,
    recent,
    archived,
    state.archivedPlaythroughSeconds,
  );
  return { journal, identity, recent, live, unassigned };
}

type Assignment = { id: number; startedAt: string; playthroughId?: string };
function reassign<T extends Assignment>(
  list: T[],
  destinations: Map<number, RunId>,
) {
  if (destinations.size === 0) return list;
  let changed = false;
  const next = list.map((s) => {
    if (!destinations.has(s.id)) return s;
    changed = true;
    const { playthroughId: _, ...rest } = s;
    const id = destinations.get(s.id);
    return (id ? { ...rest, playthroughId: id } : rest) as T;
  });
  return changed ? next : list;
}

// Only a requested split, move or live-session switch changes assignments.
// Finishing and reopening a playthrough preserve its identity, including null.
export function playthroughChanges(
  set: StoreApi<State>["setState"],
  get: () => State,
  save: () => void,
): ChangePlaythrough {
  return (game, change) => {
    const state = get();
    const { journal, identity, recent, live, unassigned } = journalHistory(
      state,
      game,
    );
    const all = [...live, ...recent];
    const { source } = change;
    const original = journal.playthroughs.find((p) => p.id === source);
    if (source !== null && !original) return null;
    const sourceRows = all.filter((s) => (s.playthroughId ?? null) === source);
    const next: GameJournal = {
      ...journal,
    };
    const moves = new Map<number, RunId>();
    let id = source;
    function finish(
      date: string,
      completion: PlaythroughCompletion = "finished",
      left = sourceRows,
    ) {
      if (
        !Number.isFinite(Date.parse(date)) ||
        left.some((s) => "checkpointedAt" in s) ||
        (source === null && !left.length && !unassigned.archivedSeconds)
      )
        return false;
      if (source === null) {
        next.defaultPlaythrough = {
          ...journal.defaultPlaythrough,
          completedAt: date,
          completion,
        };
      } else {
        next.playthroughs = journal.playthroughs.map((p) =>
          p.id === source ? { ...p, completedAt: date, completion } : p,
        );
        if (next.activePlaythroughId === source)
          next.activePlaythroughId = null;
      }
      return true;
    }
    switch (change.kind) {
      case "start": {
        const selected = new Set(change.sessions);
        const entries = sourceRows.filter((s) => selected.has(s.id));
        if (!change.name.trim() || entries.length !== selected.size)
          return null;
        if (
          change.finishPrevious &&
          !finish(
            change.finishPrevious,
            change.completion,
            sourceRows.filter((s) => !selected.has(s.id)),
          )
        )
          return null;
        // Only carry the initial note along when explicitly moving the
        // entire history of a game that has no saved default run yet.
        const carryNote =
          source === null &&
          !journal.defaultPlaythrough &&
          entries.length > 0 &&
          entries.length === sourceRows.length &&
          !unassigned.archivedSeconds;
        id = crypto.randomUUID();
        const createdAt = entries.reduce(
          (first, s) => (s.startedAt < first ? s.startedAt : first),
          new Date().toISOString(),
        );
        next.playthroughs = [
          ...next.playthroughs,
          {
            id,
            name: change.name.trim().slice(0, NAME_LIMIT),
            note: carryNote ? journal.note : "",
            completedAt: null,
            createdAt,
          },
        ];
        if (carryNote) next.note = "";
        for (const row of entries) moves.set(row.id, id);
        next.activePlaythroughId = id;
        break;
      }
      case "finish":
        if (!finish(change.date, change.completion)) return null;
        break;
      case "resume":
        if (source === null) {
          if (journal.defaultPlaythrough?.completedAt)
            next.defaultPlaythrough = updateCompletion(
              journal.defaultPlaythrough,
              { completedAt: null },
            );
        } else {
          next.playthroughs = journal.playthroughs.map((p) =>
            p.id === source ? updateCompletion(p, { completedAt: null }) : p,
          );
        }
        next.activePlaythroughId = source;
        if (change.includeLive)
          for (const row of live) moves.set(row.id, source);
        break;
      case "move":
        if (
          !sourceRows.some((s) => s.id === change.session) ||
          (change.target !== null &&
            !next.playthroughs.some((p) => p.id === change.target))
        )
          return null;
        id = change.target;
        moves.set(change.session, id);
        break;
    }
    // Guard against overlapping session ids, including those from an import.
    const starts = new Map(
      all.filter((s) => moves.has(s.id)).map((s) => [s.id, s.startedAt]),
    );
    const distinct = (rows: Assignment[]) => {
      const seen = new Set<number>();
      for (const row of rows) {
        if (!moves.has(row.id)) continue;
        if (seen.has(row.id) || starts.get(row.id) !== row.startedAt)
          return false;
        seen.add(row.id);
      }
      return seen.size === moves.size;
    };
    if (!distinct([...state.activeSessions, ...state.recentSessions]))
      return null;
    const reverse = new Map(
      all
        .filter((s) => moves.has(s.id))
        .map((s) => [s.id, s.playthroughId ?? null]),
    );
    set({
      gameJournals: writeJournal(state.gameJournals, next, identity),
      recentSessions: reassign(state.recentSessions, moves),
      activeSessions: reassign(state.activeSessions, moves),
    });
    save();
    const created = change.kind === "start" ? id : null;
    return {
      id,
      undo: () => {
        // Keep later edits to sessions, favorites, shelves and other games.
        // Refuse to orphan a new session or replace an edit received via sync.
        const now = get();
        const current = getGameJournal(now, game);
        const resolve = personalGameIdentity(now);
        const sessions = [...now.activeSessions, ...now.recentSessions];
        if (
          current.activePlaythroughId !== next.activePlaythroughId ||
          current.note !== next.note ||
          !sameData(current.defaultPlaythrough, next.defaultPlaythrough) ||
          !sameData(current.playthroughs, next.playthroughs) ||
          !distinct(sessions) ||
          sessions.some((s) =>
            moves.has(s.id)
              ? resolve(s) !== resolve(game) ||
                (s.playthroughId ?? null) !== moves.get(s.id)
              : created !== null && s.playthroughId === created,
          ) ||
          (created && now.archivedPlaythroughSeconds[created] !== undefined)
        )
          return false;
        const { defaultPlaythrough: _, ...rest } = current;
        set({
          gameJournals: writeJournal(
            now.gameJournals,
            {
              ...rest,
              ...(journal.defaultPlaythrough
                ? { defaultPlaythrough: journal.defaultPlaythrough }
                : {}),
              note: journal.note,
              playthroughs: journal.playthroughs,
              activePlaythroughId: journal.activePlaythroughId,
            },
            resolve,
          ),
          recentSessions: reassign(now.recentSessions, reverse),
          activeSessions: reassign(now.activeSessions, reverse),
        });
        save();
        return true;
      },
    };
  };
}
