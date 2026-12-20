import { useMemo, useRef } from "react";
import type { JournalTarget } from "@playcounter/core/personalLibrary";
import type { GameSummary } from "@playcounter/core/library/ownGames";
import { getSessionGameKey } from "@playcounter/core/historyStats";
import type { PersonalLibraryState } from "../personalLibraryStore";
import {
  createGameIdentityResolver,
  resolvedCanonicalGameKey,
} from "../store";
import {
  usePersonalLibraryApi,
  usePersonalLibraryState,
} from "./PersonalLibraryContext";
import { timeline } from "./journalTimeline";
import { GameDetailsDialog } from "./views/games/GameDetailsDialog";
import {
  SessionPlaythroughPicker,
  type PlaythroughTargetOptions,
} from "./views/games/GamePlaythroughsTab";

export { SessionPlaythroughPicker };

/** Builds a fallback GameSummary when GameDetailsDialog opens for a game
 *  outside My Games (e.g. a practice tour or an untracked History game). */
export function summaryForJournalGame(
  state: PersonalLibraryState,
  game: JournalTarget["game"],
): GameSummary {
  const { ordered, recent, live } = timeline(state, game, Date.now());
  const totalSeconds = ordered.reduce((sum, run) => sum + run.seconds, 0);
  const archivedSeconds = ordered.reduce((sum, run) => sum + run.archived, 0);
  const sessionSeconds = Math.max(0, totalSeconds - archivedSeconds);
  const newest = live[0] ?? recent[0];
  const resolveIgdbId = createGameIdentityResolver(
    state.gameMetadata,
    state.exeCache,
    state.libraryImports,
  );
  const historyGameKey = recent[0]
    ? getSessionGameKey(recent[0], resolveIgdbId)
    : resolvedCanonicalGameKey(game, resolveIgdbId);
  const source = game.source ?? null;
  return {
    kind: "tracked",
    gameId: game.gameId,
    igdbId: game.igdbId,
    name: game.gameName ?? "Game",
    coverUrl: game.coverUrl ?? "",
    source,
    sources: source ? [source] : [],
    aliases: [{ gameId: game.gameId, source }],
    totalSeconds,
    sessionSeconds,
    archivedSeconds,
    adjustmentSeconds: 0,
    recordedSeconds: totalSeconds,
    sessionCount: recent.length + live.length,
    historyGameKey,
    lastPlayedAt: newest?.startedAt ?? new Date().toISOString(),
    hasLastPlayedEvidence: Boolean(newest),
    exeNames: [],
    emulatorLabels: [],
    emulatorIds: [],
    emulatorContentKeys: [],
    libraryImports: [],
    providerFloorSeconds: 0,
  };
}

/** The library and the practice guides open the same tab for a session.
 *  Keep the session's playthrough selected even when starting on General. */
export function journalDetailsTarget(target: JournalTarget, requestKey: number) {
  const journal: PlaythroughTargetOptions = {
    playthroughId: target.playthroughId,
    editNote: target.tab === "note",
    create: target.create,
    fromSessionId: target.fromSessionId,
    requestKey,
  };
  return {
    tab: target.tab === "general" ? "general" : "playthroughs",
    journal,
  } as const;
}

/** Standalone host for practice tours and tests where My Games is not mounted. */
export function GameJournalHost() {
  const target = usePersonalLibraryState((s) => s.journalTarget);
  return target ? (
    <StandaloneJournalDetails
      key={`${target.game.source}:${target.game.gameId}`}
      target={target}
    />
  ) : null;
}

function StandaloneJournalDetails({ target }: { target: JournalTarget }) {
  const api = usePersonalLibraryApi();
  const seqRef = useRef(0);
  const seenTargetRef = useRef<JournalTarget | null>(null);
  if (seenTargetRef.current !== target) {
    seenTargetRef.current = target;
    seqRef.current += 1;
  }
  const { tab, journal } = useMemo(
    () => journalDetailsTarget(target, seqRef.current),
    [target],
  );
  const summary = useMemo(
    () => summaryForJournalGame(api.getState(), target.game),
    [api, target.game],
  );
  return (
    <GameDetailsDialog
      game={summary}
      initialTab={tab}
      playthroughTarget={journal}
      launchKey="journal-host"
      launchBlocked={true}
      onAcquireLaunch={() => false}
      onReleaseLaunch={() => {}}
      onClose={() => api.getState().openGameJournal(null)}
    />
  );
}
