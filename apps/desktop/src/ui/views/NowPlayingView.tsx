import { AlertTriangle, ListChecks } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { PlayCounterAnimatedIcon } from "../../brand/PlayCounterAnimatedIcon";
import { useGameDetails } from "../../gameDetails";
import { previousMatchForSuggestion } from "../../communitySuggestion";
import { useCoverUrl, usePickedBanner } from "../../pickedCovers";
import { useLibrarySources } from "../librarySources";
import { useHiddenGameKeys } from "../useHiddenGameKeys";
import {
  createGameIdentityResolver,
  resolvedCanonicalGameKey,
  selectLibraryExeCache,
  useAppStore,
  useIsOffline,
  useProcessScan,
  type ActiveSession,
  type ExeCacheEntry,
} from "../../store";
import {
  applyKnownGameMatch,
  correctRunningGenericExe,
  ignoreTrackedProcessLocally,
  linkServerKnownFiles,
  runningExePath,
  markCommunitySuggestionRejected,
  reportNegativeMatch,
  sendSharedFileGame,
  suggestTrackedGameToCommunity,
  rejectFileForGame,
  reportSharedFile,
  stopGameTimer,
  startNextPlaythrough,
  restartSession,
  togglePauseSession,
} from "../../tracker";
import { sentForReviewDetail } from "../sharedFileReview";
import { pausedForSeconds, playedSeconds } from "@playcounter/core/sessionTime";
import { Panel } from "../components";
import { Button } from "../primitives";
import { ReportWrongMatchDialog } from "../ReportWrongMatchDialog";
import type { FileIgnoreHistory } from "../../library/fileIgnoreHistory";
import { ignoreAppAsSoftware, SoftwareDialog } from "../SoftwareDialog";
import { notifyFileRemovedFromGame } from "../fileRemovedFromGameToast";
import { notifySharedFileReported } from "../sharedFileReportToast";
import { exeProductName, peekExeDetails } from "../exeDetails";
import { TOUR_DEMO_GAME } from "../tour/tourDemoGame";
import { findTour, type TourStep } from "../tour/tourDefinitions";
import { emitTourEvent } from "../tour/tourEvents";
import { CommunitySuggestionForm } from "./CommunitySuggestionForm";
import { ActiveGameHero } from "./ActiveGameHero";
import {
  AmbiguousMatchCard,
  notifyDismissOutcome,
  notifyNegativeReportOutcome,
} from "./nowPlaying/AmbiguousMatchCard";
import { useCommunityGameCorrection } from "../useCommunityGameCorrection";
import { isGenericExeName } from "@playcounter/core/library/exeCandidates";
import {
  providerFloorsByKey,
  providerFloors as collectProviderFloors,
} from "@playcounter/core/library/playtimeFloor";
import { getT } from "../../i18n";

const t = getT("nowPlaying");
const tourT = getT("tour");

const TOUR_NOW_PLAYING_SESSION_ID = -1;
const TOUR_SESSION_ANCHOR = "now-playing-demo";
const EMPTY_EXE_CACHE: ReadonlyMap<string, ExeCacheEntry> = new Map();
const EMPTY_SECONDS: Record<string, number> = {};

/** A guide step that rings the sample session, or a part of it
 *  (`demo-session-…`), gets the sample session. A step that rings its Stop
 *  button gets it as a timer started by hand, the only session with Stop. */
export function sampleSessionForStep(
  step: Pick<TourStep, "anchor" | "anchorTargets" | "allow"> | undefined,
) {
  const names = [
    step?.anchor,
    ...(step?.anchorTargets ?? []),
    ...(step?.allow ?? []),
  ].flatMap((selector) =>
    [...(selector ?? "").matchAll(/data-tour="([^"]+)"/g)].map(
      (match) => match[1],
    ),
  );
  return {
    shown: names.some(
      (name) =>
        name === TOUR_SESSION_ANCHOR || name.startsWith("demo-session-"),
    ),
    timer: names.includes("demo-session-stop"),
  };
}

export function NowPlayingView() {
  const allActiveSessions = useAppStore((state) => state.activeSessions);
  const ambiguousMatches = useAppStore((state) => state.ambiguousMatches);
  const recentSessions = useAppStore((state) => state.recentSessions);
  const archivedGameSeconds = useAppStore((state) => state.archivedGameSeconds);
  const archivedPhoneGames = useAppStore((state) => state.archivedPhoneGames);
  const archivedConsoleSeconds = useAppStore(
    (state) => state.archivedConsoleSeconds,
  );
  const playtimeAdjustments = useAppStore((state) => state.playtimeAdjustments);
  const exeCache = useAppStore(selectLibraryExeCache);
  const gameMetadata = useAppStore((state) => state.gameMetadata);
  const libraryImports = useAppStore((state) => state.libraryImports);
  const resolveIgdbId = useMemo(
    () => createGameIdentityResolver(gameMetadata, exeCache, libraryImports),
    [exeCache, gameMetadata, libraryImports],
  );
  // A shelf can hide a game from Now Playing; the timer and tray still run.
  const hiddenKeys = useHiddenGameKeys("nowPlaying");
  const activeSessions = useMemo(
    () =>
      allActiveSessions.filter(
        (session) =>
          !session.emulator &&
          !hiddenKeys.has(resolvedCanonicalGameKey(session, resolveIgdbId)),
      ),
    [allActiveSessions, hiddenKeys, resolveIgdbId],
  );
  const providerFloorByGame = useMemo(
    () => providerFloorsByKey(collectProviderFloors(libraryImports.values())),
    [libraryImports],
  );
  const showDurationDays = useAppStore(
    (state) => state.settings.showDurationDays,
  );
  const addToast = useAppStore((state) => state.addToast);
  const setActiveView = useAppStore((state) => state.setActiveView);
  const activeTour = useAppStore((state) => state.activeTour);
  const [now, setNow] = useState(() => Date.now());
  const [tourSessionStartedAt, setTourSessionStartedAt] = useState(() =>
    new Date(Date.now() - 137_000).toISOString(),
  );
  // The sample session's own pause. It lives here, so pausing the sample
  // never reaches a real session or the saved data.
  const [tourPause, setTourPause] = useState<{
    pausedAt?: string;
    pausedMs: number;
  }>({ pausedMs: 0 });
  const [reportTarget, setReportTarget] = useState<ActiveSession | null>(null);
  const [correctionTarget, setCorrectionTarget] =
    useState<ActiveSession | null>(null);
  const [softwareTarget, setSoftwareTarget] = useState<ActiveSession | null>(
    null,
  );
  const isOffline = useIsOffline();
  const activeTourDefinition = activeTour
    ? findTour(activeTour.tourId)
    : undefined;
  const activeTourStep = activeTour
    ? activeTourDefinition?.steps[activeTour.stepIndex]
    : undefined;
  const stepSession = sampleSessionForStep(activeTourStep);
  // A guide that works with the sample session shows it on every one of its
  // steps here, also on the first one, which rings nothing yet.
  const showTourSession =
    stepSession.shown ||
    (activeTourDefinition?.steps.some(
      (step) => sampleSessionForStep(step).shown,
    ) ??
      false);
  const tourSessionIsTimer = stepSession.timer;
  const tourSession = useMemo<ActiveSession>(
    () => ({
      id: TOUR_NOW_PLAYING_SESSION_ID,
      gameId: TOUR_DEMO_GAME.gameId,
      gameName: TOUR_DEMO_GAME.name,
      exeName: TOUR_DEMO_GAME.exeName,
      coverUrl: TOUR_DEMO_GAME.coverUrl,
      startedAt: tourSessionStartedAt,
      checkpointedAt: tourSessionStartedAt,
      ...tourPause,
      ...(tourSessionIsTimer ? { timer: true } : {}),
    }),
    [tourPause, tourSessionIsTimer, tourSessionStartedAt],
  );
  const displayedActiveSessions = showTourSession
    ? [tourSession]
    : activeSessions;
  const displayedAmbiguousMatches = showTourSession ? [] : ambiguousMatches;
  const hasActivity =
    displayedActiveSessions.length > 0 || displayedAmbiguousMatches.length > 0;

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  // The first running game paints the whole view; the title bar follows.
  const leadSession = displayedActiveSessions[0];
  const leadDetails = useGameDetails(leadSession?.igdbId);
  const leadArt =
    leadDetails.status === "ready"
      ? (leadDetails.details.heroUrls?.[0] ??
        leadDetails.details.artworkUrls?.[0] ??
        leadDetails.details.screenshotUrls?.[0] ??
        null)
      : null;
  const pickedArt = usePickedBanner(leadSession);
  const leadCover = useCoverUrl(leadSession, leadSession?.coverUrl);
  const reportCover = useCoverUrl(reportTarget, reportTarget?.coverUrl);
  const nowArt = showTourSession
    ? TOUR_DEMO_GAME.coverUrl
    : (pickedArt ?? leadArt ?? (leadCover || null));
  useEffect(() => {
    useLibrarySources.setState({ nowArt });
    return () => useLibrarySources.setState({ nowArt: null });
  }, [nowArt]);

  useEffect(() => {
    if (showTourSession) {
      setTourSessionStartedAt(new Date(Date.now() - 137_000).toISOString());
    }
  }, [showTourSession]);

  // Every step starts with the sample counting, also after Back or a jump:
  // a pause left open ends here.
  const enteredTourStepAt = activeTour?.enteredStepAt;
  useEffect(() => {
    setTourPause((pause) =>
      pause.pausedAt ? { pausedMs: endedPauseMs(pause) } : pause,
    );
  }, [enteredTourStepAt]);

  function toggleTourPause() {
    if (!tourPause.pausedAt) {
      setTourPause({ ...tourPause, pausedAt: new Date().toISOString() });
      return;
    }
    setTourPause({ pausedMs: endedPauseMs(tourPause) });
    // Paused and resumed: the guide's task is done.
    emitTourEvent(
      "demo.step-completed",
      tourT("Resumed. The paused time was not counted."),
    );
  }

  function stopTourTimer() {
    emitTourEvent(
      "demo.step-completed",
      tourT("The sample timer stopped. A real one is saved to My History."),
    );
  }

  async function handleNegativeReport(
    session: ActiveSession,
    deleteHistory?: FileIgnoreHistory,
  ) {
    setReportTarget(null);
    const outcome = await reportNegativeMatch(
      session.exeName,
      [runningExePath(session)],
      deleteHistory,
    );
    notifyNegativeReportOutcome(session.exeName, outcome, addToast);
  }

  // "It doesn't belong to <game>": the running file leaves this game.
  async function handleNotThisGame(session: ActiveSession) {
    setReportTarget(null);
    const outcome = await rejectFileForGame(session.exeName, {
      gameId: session.gameId,
      source: session.source ?? null,
      igdbId: session.igdbId,
      aliases: [{ gameId: session.gameId, source: session.source ?? null }],
    });
    notifyFileRemovedFromGame(
      session.exeName,
      session.gameName,
      outcome,
      addToast,
    );
  }

  // "Several games use this file name": this folder's game is asked right away.
  async function handleSharedFile(session: ActiveSession) {
    setReportTarget(null);
    const outcome = await reportSharedFile(session.exeName, {
      gameId: session.gameId,
      source: session.source ?? null,
    });
    notifySharedFileReported(
      session.exeName,
      outcome,
      addToast,
      outcome.running,
    );
    if (outcome.running) setCorrectionTarget(session);
  }

  async function handleNotPlaying(
    session: ActiveSession,
    deleteHistory?: FileIgnoreHistory,
  ) {
    setReportTarget(null);
    const outcome = await ignoreTrackedProcessLocally(
      session.exeName,
      runningExePath(session),
      deleteHistory,
    );
    notifyDismissOutcome(session.exeName, outcome, addToast);
  }

  return (
    <>
      {!hasActivity ? (
        <Panel className="grid min-h-[360px] place-items-center rounded-2xl p-8 text-center">
          <div className="max-w-md">
            <PlayCounterAnimatedIcon
              size={96}
              playback="slow"
              className="mx-auto mb-5"
            />
            <h2 className="text-2xl font-semibold text-text">
              {t("No game detected")}
            </h2>
            <p className="mt-2 text-text-muted">
              {t("Start a game and it will appear here automatically.")}
            </p>
            <Button
              variant="ghost"
              icon={ListChecks}
              onClick={() => setActiveView("discovered")}
              className="mt-5"
            >
              {t("Game not showing up? Review unrecognized apps")}
            </Button>
          </div>
        </Panel>
      ) : (
        <div className="grid gap-5">
          {displayedActiveSessions.map((activeSession) => {
            const isTourSession =
              activeSession.id === TOUR_NOW_PLAYING_SESSION_ID;

            return (
              <ActiveGameHero
                key={resolvedCanonicalGameKey(activeSession, resolveIgdbId)}
                session={activeSession}
                elapsedSeconds={playedSeconds(activeSession, now)}
                pausedForSeconds={pausedForSeconds(activeSession, now)}
                recentSessions={isTourSession ? [] : recentSessions}
                showDurationDays={showDurationDays}
                exeCache={isTourSession ? EMPTY_EXE_CACHE : exeCache}
                resolveIgdbId={resolveIgdbId}
                archivedGameSeconds={
                  isTourSession ? EMPTY_SECONDS : archivedGameSeconds
                }
                archivedPhoneGames={isTourSession ? undefined : archivedPhoneGames}
                archivedConsoleSeconds={
                  isTourSession ? EMPTY_SECONDS : archivedConsoleSeconds
                }
                playtimeAdjustments={
                  isTourSession ? EMPTY_SECONDS : playtimeAdjustments
                }
                providerFloor={
                  isTourSession
                    ? undefined
                    : providerFloorByGame[
                        resolvedCanonicalGameKey(activeSession, resolveIgdbId)
                      ]
                }
                onReport={() => setReportTarget(activeSession)}
                onStopTimer={
                  !activeSession.timer
                    ? undefined
                    : isTourSession
                      ? stopTourTimer
                      : () => void stopGameTimer(activeSession.id)
                }
                onRestartSession={
                  isTourSession
                    ? undefined
                    : () => restartSession(activeSession.id)
                }
                onNextPlaythrough={
                  isTourSession
                    ? undefined
                    : () => startNextPlaythrough(activeSession.id)
                }
                onTogglePause={
                  isTourSession
                    ? toggleTourPause
                    : () => void togglePauseSession(activeSession.id)
                }
                showCounters={
                  !isTourSession || activeTour?.tourId === "counters"
                }
                statusLabel={t("Now playing")}
                tourAnchor={isTourSession ? TOUR_SESSION_ANCHOR : undefined}
              />
            );
          })}
          {displayedAmbiguousMatches.length > 0 ? (
            <section className="grid gap-3">
              <div className="flex items-center gap-2 px-1 pt-1">
                <AlertTriangle size={14} className="shrink-0 text-warning" />
                <h3 className="text-xs font-semibold uppercase tracking-wide text-text-faint">
                  {t("Needs your call")}
                </h3>
                <span className="rounded-full border border-warning-border bg-warning-tint px-1.5 text-[11px] font-semibold tabular-nums text-warning">
                  {displayedAmbiguousMatches.length}
                </span>
              </div>
              {displayedAmbiguousMatches.map((match) => {
                const elapsedSeconds = Math.max(
                  0,
                  Math.floor(
                    ((match.endedAt ? Date.parse(match.endedAt) : now) -
                      Date.parse(match.detectedAt)) /
                      1000,
                  ),
                );

                return (
                  <AmbiguousMatchCard
                    key={match.exeName.toLowerCase()}
                    exeName={match.exeName}
                    exePath={match.exePath}
                    candidates={match.candidates}
                    hiddenCandidateCount={match.hiddenCandidateCount}
                    elapsedSeconds={elapsedSeconds}
                    ended={Boolean(match.endedAt)}
                    flagReason={match.flagReason}
                  />
                );
              })}
            </section>
          ) : null}
        </div>
      )}
      {reportTarget ? (
        <ReportWrongMatchDialog
          exeName={reportTarget.exeName}
          gameName={reportTarget.gameName}
          historyGame={reportTarget}
          coverUrl={reportCover}
          onCancel={() => setReportTarget(null)}
          onDifferentGame={() => {
            setCorrectionTarget(reportTarget);
            setReportTarget(null);
          }}
          onNotAGame={(_, history) =>
            void handleNegativeReport(reportTarget, history)
          }
          onNotPlaying={(_, history) =>
            void handleNotPlaying(reportTarget, history)
          }
          onNotThisGame={() => void handleNotThisGame(reportTarget)}
          onSharedFile={() => void handleSharedFile(reportTarget)}
          onSoftware={() => {
            setSoftwareTarget(reportTarget);
            setReportTarget(null);
          }}
          onIgnoreApp={() => {
            setReportTarget(null);
            void ignoreAppAsSoftware(
              reportTarget.exeName,
              useProcessScan
                .getState()
                .processes.find(
                  (process) =>
                    process.exeName.toLowerCase() ===
                    reportTarget.exeName.toLowerCase(),
                )?.exePath,
              addToast,
            );
          }}
        />
      ) : null}
      {softwareTarget ? (
        <SoftwareDialog
          exeName={softwareTarget.exeName}
          suggestedName={exeProductName(
            peekExeDetails(
              useProcessScan
                .getState()
                .processes.find(
                  (process) =>
                    process.exeName.toLowerCase() ===
                    softwareTarget.exeName.toLowerCase(),
                )?.exePath,
            ),
            softwareTarget.exeName,
          )}
          tracked={{ gameName: softwareTarget.gameName }}
          isOffline={isOffline}
          onClose={() => setSoftwareTarget(null)}
        />
      ) : null}
      {correctionTarget ? (
        <TrackedGameCorrectionDialog
          session={correctionTarget}
          onClose={() => setCorrectionTarget(null)}
        />
      ) : null}
    </>
  );
}

/** A sample pause that just ended, added to the pauses before it. */
function endedPauseMs(pause: { pausedAt?: string; pausedMs: number }) {
  const ms = pause.pausedAt ? Date.now() - Date.parse(pause.pausedAt) : 0;
  return pause.pausedMs + (Number.isFinite(ms) ? Math.max(0, ms) : 0);
}

// "Wrong game?" on a tracked session: pick the right one from the database
// and apply it to the executable.
function TrackedGameCorrectionDialog({
  session,
  onClose,
}: {
  session: ActiveSession;
  onClose: () => void;
}) {
  const { exeName } = session;
  const addToast = useAppStore((state) => state.addToast);
  // Game.exe and co.: only the folder it runs from changes game. The pick
  // then goes to review from that folder.
  const sharedFile = isGenericExeName(exeName);
  const context = {
    origin: "wrong_game",
    previousMatch: previousMatchForSuggestion(session),
  } as const;
  const correction = useCommunityGameCorrection({
    exeName,
    context,
    resultInstruction: sharedFile
      ? t("Pick the game in this folder.")
      : undefined,
    onKnownGame: (game) => {
      applyKnownGameMatch(exeName, game);
      onClose();
      addToast({
        tone: "success",
        title: t("Correct match applied"),
        detail: t("{{exeName}} is now tracked as {{name}}.", {
          exeName,
          name: game.name,
        }),
      });
    },
    onRejected: (id, reviewNote, { selection }) => {
      suggestTrackedGameToCommunity(
        exeName,
        selection.name,
        selection.coverUrl,
        id,
        false,
        selection.igdbId,
      );
      markCommunitySuggestionRejected(exeName, reviewNote);
      onClose();
      addToast({
        tone: "info",
        title: t("Suggestion already reviewed"),
        detail: reviewNote ?? t("This suggestion was not accepted."),
      });
    },
    onSuggested: (id, verified, { selection }) => {
      suggestTrackedGameToCommunity(
        exeName,
        selection.name,
        selection.coverUrl,
        id,
        verified,
        selection.igdbId,
      );
      onClose();
      addToast({
        tone: "success",
        title: t("Correct game submitted"),
        detail: t(
          "{{exeName}} now uses {{name}} while the community match is reviewed.",
          { exeName, name: selection.name },
        ),
      });
    },
  });

  async function correctSharedFile() {
    const selection = correction.selection;
    if (!selection?.coverUrl) return;
    const game = correctRunningGenericExe(session, {
      ...selection,
      coverUrl: selection.coverUrl,
    });
    onClose();
    if (!game) {
      addToast({
        tone: "info",
        title: t("{{exeName}} is not running", { exeName }),
        detail: t("Start the game again, then correct it while it runs."),
      });
      return;
    }
    void linkServerKnownFiles(game);
    const sent = await sendSharedFileGame(exeName, game, context);
    addToast({
      tone: "success",
      title: t("Correct match applied"),
      detail: sent
        ? sentForReviewDetail(exeName, game.name)
        : t("{{exeName}} in this folder is now tracked as {{name}}.", {
            exeName,
            name: game.name,
          }),
    });
  }

  return (
    <CommunitySuggestionForm
      candidates={correction.candidates}
      exeName={exeName}
      hasMore={correction.hasMore}
      message={correction.message}
      search={correction.search}
      selection={correction.selection}
      state={correction.state}
      title={t("Choose the correct game")}
      isOffline={correction.isOffline}
      onApplyCandidate={correction.applyCandidate}
      onCancel={onClose}
      onLoadMore={(options) => void correction.loadMore(options)}
      onSearch={(options) => void correction.searchFirstPage(options)}
      onSearchChange={correction.setSearch}
      onSearchOptionsChange={correction.resetResults}
      onSubmit={() =>
        void (sharedFile ? correctSharedFile() : correction.submit())
      }
    />
  );
}
