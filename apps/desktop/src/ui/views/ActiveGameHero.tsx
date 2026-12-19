import type { ArchivedPhoneGames } from "@playcounter/core/sessionArchive";
import type { GameDetails, Session } from "@playcounter/shared";
import {
  BarChart3,
  BookOpen,
  Clock3,
  Flag,
  Gamepad2,
  Pause,
  Play,
  Skull,
  Square,
  StickyNote,
  Timer,
  TimerReset,
} from "lucide-react";
import { useMemo } from "react";
import { Trans } from "react-i18next";
import { useShallow } from "zustand/react/shallow";
import { useGameDetails } from "../../gameDetails";
import { emulatorSessionProvenance } from "@playcounter/core/emulators/provenance";
import { gameSecondsKeys } from "@playcounter/core/gameSeconds";
import { isGenericExeName } from "@playcounter/core/library/exeCandidates";
import type { ProviderFloor } from "@playcounter/core/library/playtimeFloor";
import { GameCover } from "../GameCover";
import { useCoverUrl } from "../../pickedCovers";
import {
  adjustmentSecondsFor,
  effectiveTotalSeconds,
} from "@playcounter/core/playtimeAdjustments";
import { recordedSecondsByGame } from "@playcounter/core/milestones";
import {
  resolvedCanonicalGameKey,
  useAppStore,
  type ActiveSession,
  type ExeCacheEntry,
  type GameIdentityResolver,
} from "../../store";
import {
  CommunityApprovalBadge,
  SourceBadge,
  formatDuration,
} from "../components";
import { Button, IconButton } from "../primitives";
import { sessionHotkeyTooltip } from "../../hotkeyFormat";
import { shortcutsForSession } from "../../sessionHotkeys";
import { SessionPlaythroughPicker } from "../GameJournalDialog";
import { notePreview } from "../journalStyles";
import { useGameJournal } from "../useGameJournal";
import {
  defaultPlaythroughTime,
  journalNote,
  playthroughSeconds,
} from "@playcounter/core/personalLibrary";
import { getT } from "../../i18n";
import { igdbTerm } from "../../igdbTerms";
import { formatClock, playtimeHidden } from "../../playtimeVisibility";
import { NowPlayingCounters } from "../counters/CounterParts";
import {
  openGameContextMenu,
  openGameCounters,
  openGameDetails,
} from "../openGameDetails";
import { NowPlayingScreenshots } from "../SessionScreenshots";

const t = getT("nowPlaying");
const dialogsT = getT("dialogs");
const myGamesT = getT("myGames");
const settingsT = getT("settings");

type ActiveGameHeroProps = {
  session: ActiveSession;
  elapsedSeconds: number;
  recentSessions: Session[];
  showDurationDays: boolean;
  exeCache: ReadonlyMap<string, ExeCacheEntry>;
  resolveIgdbId: GameIdentityResolver;
  archivedGameSeconds: Record<string, number>;
  archivedPhoneGames?: ArchivedPhoneGames;
  /** The console part of archivedGameSeconds; none on tour cards. */
  archivedConsoleSeconds?: Record<string, number>;
  playtimeAdjustments: Record<string, number>;
  providerFloor?: ProviderFloor;
  /** "Now playing" or "Now emulating", already translated. */
  statusLabel: string;
  onReport?: () => void;
  /** Only for a timer: Stop sits next to its clock. */
  onStopTimer?: () => void;
  /** Pause / Resume next to the clock. */
  onTogglePause?: () => void;
  onNextPlaythrough?: () => void;
  onRestartSession?: () => void;
  /** How long the running pause has lasted, while paused. */
  pausedForSeconds?: number;
  /** The game's counters under the figures; absent on tour cards. */
  showCounters?: boolean;
  /** A guide's sample session: its name for a ring. The clock box, Pause
   *  and Stop then carry `demo-session-…` names of their own. */
  tourAnchor?: string;
};

/* The hero ───────────────────────────────────────────────────────────────────
   One game, one running clock. The cover sets the mood: it is painted large,
   and blurred again behind everything so the whole card takes on the game's
   palette. The session timer is the only big number; lifetime totals sit
   beside it in a smaller voice. */

const NO_CONSOLE_SECONDS: Record<string, number> = {};

export function ActiveGameHero({
  session,
  elapsedSeconds,
  recentSessions,
  showDurationDays,
  exeCache,
  resolveIgdbId,
  archivedGameSeconds,
  archivedConsoleSeconds = NO_CONSOLE_SECONDS,
  archivedPhoneGames,
  playtimeAdjustments,
  providerFloor,
  statusLabel,
  onReport,
  onStopTimer,
  onTogglePause,
  onNextPlaythrough,
  onRestartSession,
  pausedForSeconds = 0,
  showCounters = false,
  tourAnchor,
}: ActiveGameHeroProps) {
  const paused = Boolean(session.pausedAt);
  const journal = useGameJournal(session);
  const shortcuts = useAppStore((s) => shortcutsForSession(s, session.id));
  const lapLabel = settingsT("Start next playthrough");
  const restartLabel = settingsT("Restart session");
  const canSplit = !session.recoveredFromCheckpoint && elapsedSeconds >= 1;
  const provenance = useAppStore(
    useShallow((state) =>
      emulatorSessionProvenance(
        session,
        session.emulator
          ? state.emulatorMappings.get(session.emulator.contentKey)
          : undefined,
      ),
    ),
  );
  const openJournal = useAppStore((s) => s.openGameJournal);
  const archivedPlaythroughSeconds = useAppStore(
    (s) => s.archivedPlaythroughSeconds,
  );
  const playthrough = journal.playthroughs.find(
    (p) => p.id === session.playthroughId,
  );
  const activeNote = journalNote(journal, session.playthroughId ?? null);
  const sessionKey = resolvedCanonicalGameKey(session, resolveIgdbId);
  const coverUrl = useCoverUrl(session, session.coverUrl);
  // Counted like the import snapshot, so time since the import matches My
  // Games.
  const recordedByGame = useMemo(
    () =>
      recordedSecondsByGame({
        sessions: recentSessions,
        archivedGameSeconds,
        archivedConsoleSeconds,
        archivedPhoneGames,
        resolveIgdbId,
      }),
    [
      archivedConsoleSeconds,
      archivedPhoneGames,
      archivedGameSeconds,
      recentSessions,
      resolveIgdbId,
    ],
  );
  const priorSessions = recentSessions.filter(
    (entry) => resolvedCanonicalGameKey(entry, resolveIgdbId) === sessionKey,
  );
  const matchingEntries = [...exeCache.values()].filter(
    (entry) =>
      entry.state === "matched" &&
      entry.gameId !== undefined &&
      resolvedCanonicalGameKey(
        {
          gameId: entry.gameId,
          source: entry.source,
          igdbId: entry.igdbId,
          gameName: entry.gameName,
          coverUrl: entry.coverUrl,
        },
        resolveIgdbId,
      ) === sessionKey,
  );
  const sources = [
    ...new Set(
      (session.emulator
        ? [provenance.source]
        : [session.source, ...matchingEntries.map((entry) => entry.source)]
      ).filter((source): source is NonNullable<typeof source> =>
        Boolean(source),
      ),
    ),
  ].sort((left, right) => {
    const rank = (source: string) =>
      source === "igdb" ? 0 : source === "community" ? 1 : 2;
    return rank(left) - rank(right);
  });
  const suggestionEntry = matchingEntries.find(
    (entry) => entry.communitySuggestionId !== undefined,
  );
  const exeNames = [
    ...new Set([
      session.exeName,
      ...matchingEntries.map((entry) => entry.exeName),
    ]),
  ];
  const keys = gameSecondsKeys([
    { gameId: session.gameId, source: session.source },
    ...matchingEntries.map((entry) => ({
      gameId: entry.gameId!,
      source: entry.source,
    })),
    ...priorSessions.map((entry) => ({
      gameId: entry.gameId,
      source: entry.source,
    })),
  ]);
  const archivedSeconds = keys.reduce(
    (sum, key) => sum + Math.max(0, archivedGameSeconds[key] ?? 0),
    0,
  );
  const recordedSeconds =
    priorSessions.reduce(
      (sum, entry) => sum + (entry.durationSeconds ?? 0),
      0,
    ) +
    archivedSeconds +
    elapsedSeconds;
  const lifetimeSeconds = effectiveTotalSeconds(
    recordedSeconds,
    adjustmentSecondsFor(playtimeAdjustments, keys),
    providerFloor?.seconds,
    recordedByGame.secondsSinceRead(providerFloor, elapsedSeconds),
  );
  const lifetimeSessionCount = priorSessions.length + 1;
  // A Game.exe game named or picked on this PC is custom, but its folder can
  // still hold the wrong game, or no game at all. A timer runs no file.
  const canReport =
    Boolean(onReport) &&
    !session.timer &&
    !session.console &&
    (session.source === "igdb" ||
      session.source === "community" ||
      (!session.emulator && isGenericExeName(session.exeName)));
  // Decoration from IGDB, fetched once per game and shown only when it lands.
  // Loading, offline and "no entry" all leave the line empty on purpose.
  const details = useGameDetails(session.igdbId);
  const facts = details.status === "ready" ? igdbFacts(details.details) : [];

  const summary =
    details.status === "ready" ? details.details.summary : undefined;
  const runSeconds =
    (playthrough
      ? playthroughSeconds(
          playthrough.id,
          recentSessions,
          archivedPlaythroughSeconds,
        )
      : defaultPlaythroughTime(
          journal,
          priorSessions,
          archivedSeconds,
          archivedPlaythroughSeconds,
        ).seconds) + elapsedSeconds;
  const playthroughTime =
    runSeconds < 60 && !playtimeHidden()
      ? formatClock(runSeconds)
      : formatDuration(runSeconds, showDurationDays);

  return (
    <section
      className="active-hero relative overflow-hidden rounded-2xl border border-border/60 shadow-raised"
      data-tour={tourAnchor}
    >
      <div className="relative grid gap-8 p-7 sm:grid-cols-[250px_minmax(0,1fr)]">
        {tourAnchor ? (
          coverUrl ? (
            <GameCover
              src={coverUrl}
              alt=""
              loading="eager"
              highRes
              large
              className="aspect-[3/4] w-full self-start rounded-xl bg-surface-hover object-cover shadow-card-hover ring-1 ring-white/10"
            />
          ) : (
            <div className="grid aspect-[3/4] w-full self-start place-items-center rounded-xl bg-surface-hover text-text-faint ring-1 ring-white/10">
              <Gamepad2 size={36} />
            </div>
          )
        ) : (
          <button
            type="button"
            aria-label={myGamesT("Open details for {{name}}", {
              name: session.gameName,
            })}
            title={myGamesT("Open details")}
            onClick={() => openGameDetails(session)}
            onContextMenu={(event) => {
              event.preventDefault();
              // Keyboard contextmenu (ContextMenu / Shift+F10) reports (0, 0).
              const position =
                event.clientX === 0 && event.clientY === 0
                  ? (() => {
                      const rect = event.currentTarget.getBoundingClientRect();
                      return {
                        x: rect.left + rect.width / 2,
                        y: rect.top + rect.height / 2,
                      };
                    })()
                  : { x: event.clientX, y: event.clientY };
              openGameContextMenu(session, position);
            }}
            className="relative block aspect-[3/4] w-full self-start cursor-pointer overflow-hidden rounded-xl bg-surface-hover p-0 shadow-card-hover ring-1 ring-white/10 transition hover:brightness-105 hover:ring-accent/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
          >
            {coverUrl ? (
              <GameCover
                src={coverUrl}
                alt=""
                loading="eager"
                highRes
                large
                draggable={false}
                className="h-full w-full object-cover"
              />
            ) : (
              <span className="grid h-full w-full place-items-center text-text-faint">
                <Gamepad2 size={36} aria-hidden="true" />
              </span>
            )}
          </button>
        )}

        <div className="flex min-w-0 flex-col">
          <div className="flex flex-wrap items-start justify-between gap-3">
            {paused ? (
              <div className="inline-flex items-center gap-2 rounded-lg border border-warning-border/70 bg-warning-tint/70 px-3 py-1.5 text-[11px] font-bold uppercase tracking-[0.16em] text-warning">
                <Pause size={11} fill="currentColor" strokeWidth={0} />
                {t("Paused")}
              </div>
            ) : (
              <div className="inline-flex items-center gap-2 rounded-lg border border-success-border/70 bg-success-tint/70 px-3 py-1.5 text-[11px] font-bold uppercase tracking-[0.16em] text-success">
                <span className="h-1.5 w-1.5 rounded-full bg-success" />
                {statusLabel}
              </div>
            )}
            {canReport ? (
              <Button
                variant="ghost"
                icon={Flag}
                aria-label={t("Report wrong match for {{gameName}}", {
                  gameName: session.gameName,
                })}
                title={t("Report wrong match")}
                onClick={onReport}
                className="rounded-lg border border-border/60 bg-bg/40 text-text-muted backdrop-blur hover:border-warning-border hover:bg-warning-tint hover:text-warning"
              >
                {t("Something wrong?")}
              </Button>
            ) : null}
          </div>

          <h2
            className="mt-4 line-clamp-2 break-words font-serif text-[40px] font-bold leading-[1.08] tracking-tight text-text drop-shadow-md"
            title={session.gameName}
          >
            {session.gameName}
          </h2>
          {facts.length > 0 ? (
            <div className="mt-2 flex flex-wrap items-center text-[15px] text-text-muted">
              {facts.map((part, index) => (
                <span key={part} className="flex items-center">
                  {index > 0 ? (
                    <span
                      aria-hidden="true"
                      className="mx-3 h-4 w-px bg-border"
                    />
                  ) : null}
                  {part}
                </span>
              ))}
            </div>
          ) : null}

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <div className="inline-flex max-w-full items-center gap-1">
              <SessionPlaythroughPicker
                session={session}
                showDefault={!!onNextPlaythrough}
              />
              {onNextPlaythrough && (
                <IconButton
                  aria-label={lapLabel}
                  title={[
                    sessionHotkeyTooltip(
                      lapLabel,
                      shortcuts,
                      "nextPlaythroughHotkey",
                    ),
                    settingsT(
                      "Split the current session now. Time so far stays in the previous playthrough. The game keeps running.",
                    ),
                  ].join("\n")}
                  className="h-9 w-9 rounded-lg border-border/70 bg-bg/40 text-accent-ink backdrop-blur hover:border-accent/50 hover:bg-accent-tint hover:text-accent-ink"
                  disabled={!canSplit}
                  onClick={onNextPlaythrough}
                >
                  <Timer size={17} aria-hidden="true" />
                </IconButton>
              )}
            </div>
            {journal.playthroughs.length > 0 && (
              <span className="inline-flex h-9 items-center gap-2 pr-1.5 text-sm text-text-muted">
                <Trans
                  t={t}
                  i18nKey="<time>{{time}}</time> this playthrough"
                  values={{ time: playthroughTime }}
                  components={{
                    time: (
                      <span className="font-mono font-semibold tabular-nums text-text" />
                    ),
                  }}
                />
              </span>
            )}
            <Button
              variant="secondary"
              icon={BookOpen}
              onClick={() =>
                openJournal({
                  game: session,
                  tab: "playthroughs",
                  playthroughId: session.playthroughId ?? null,
                })
              }
              className="h-9 rounded-lg border-border/70 bg-bg/40 backdrop-blur"
            >
              {dialogsT("Playthroughs")}
            </Button>
            {showCounters ? (
              <Button
                variant="secondary"
                icon={Skull}
                onClick={() => openGameCounters(session)}
                className="h-9 rounded-lg border-border/70 bg-bg/40 backdrop-blur"
              >
                {t("Counters")}
              </Button>
            ) : null}
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            {sources.map((source) => (
              <SourceBadge
                key={source}
                source={source}
                approval={session.emulator ? provenance.approval : undefined}
                emulator={Boolean(session.emulator)}
              />
            ))}
            {!session.emulator && sources.includes("custom") ? (
              <CommunityApprovalBadge
                suggestionId={
                  suggestionEntry?.communitySuggestionId ??
                  session.communitySuggestionId
                }
                verified={
                  suggestionEntry?.communitySuggestionVerified ??
                  session.communitySuggestionVerified
                }
                status={
                  suggestionEntry?.communitySuggestionStatus ??
                  session.communitySuggestionStatus
                }
              />
            ) : null}
            {session.emulator ? (
              <span className="rounded-lg border border-accent/30 bg-accent/10 px-2.5 py-1 text-xs font-semibold text-accent-ink">
                {session.emulator.label} · {session.emulator.display}
              </span>
            ) : session.console ? (
              <span className="rounded-lg border border-[#0070d1]/50 bg-[#06203d] px-2.5 py-1 text-xs font-semibold text-[#8cc8ff]">
                {t("Playing on {{console}}", { console: session.console })}
              </span>
            ) : session.timer ? null : (
              <span className="truncate rounded-lg border border-border/60 bg-bg/40 px-2.5 py-1 font-mono text-[12px] font-medium tracking-wide text-text-muted backdrop-blur">
                {exeNames.join(", ")}
              </span>
            )}
          </div>

          {/* The note answers "where did I leave off?", so the hero answers it
              without asking for a click first. */}
          {activeNote ? (
            <button
              type="button"
              title={t("Open this note")}
              onClick={() =>
                openJournal({
                  game: session,
                  tab: "note",
                  playthroughId: session.playthroughId ?? null,
                })
              }
              className="mt-4 inline-flex max-w-xl items-start gap-2 self-start rounded-lg border border-border/70 bg-bg/40 px-3 py-2 text-left text-sm text-text-muted backdrop-blur transition hover:border-accent/50 hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
            >
              <StickyNote
                size={14}
                className="mt-0.5 shrink-0 text-accent-ink"
              />
              <span className="truncate">{notePreview(activeNote)}</span>
            </button>
          ) : summary ? (
            <p
              lang="en"
              className="mt-4 line-clamp-2 max-w-xl text-[15px] leading-6 text-text/80"
            >
              {summary}
            </p>
          ) : null}
          <NowPlayingScreenshots session={session} className="mt-4" />
        </div>
      </div>

      <div className="active-hero-figures relative mx-7 mb-7 grid grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)] divide-x divide-border/60 rounded-xl border border-border/60">
        <div
          className="px-6 py-4"
          data-tour={tourAnchor ? "demo-session-clock" : undefined}
        >
          <div className="flex items-center justify-between gap-3">
            <FigureLabel icon={Play}>{t("This session")}</FigureLabel>
            {paused ? (
              <span className="text-xs font-semibold tabular-nums text-warning">
                {t("paused {{time}}", { time: formatClock(pausedForSeconds) })}
              </span>
            ) : null}
          </div>
          {/* A narrow window puts the controls under the clock, so they
              never spill into Total playtime. */}
          <div className="mt-1.5 flex flex-wrap items-center gap-x-5 gap-y-2">
            <div
              className={
                paused
                  ? "font-mono text-[44px] font-bold leading-none tabular-nums tracking-tight text-text-muted"
                  : "font-mono text-[44px] font-bold leading-none tabular-nums tracking-tight text-accent-ink drop-shadow-[0_0_18px_rgb(var(--color-accent)/0.35)]"
              }
            >
              {formatClock(elapsedSeconds)}
            </div>
            <div className="flex items-center gap-2">
              {onTogglePause ? (
                <button
                  type="button"
                  aria-label={
                    paused
                      ? t("Resume the timer for {{gameName}}", {
                          gameName: session.gameName,
                        })
                      : t("Pause the timer for {{gameName}}", {
                          gameName: session.gameName,
                        })
                  }
                  title={sessionHotkeyTooltip(
                    paused ? t("Resume") : t("Pause"),
                    shortcuts,
                    "pauseTimerHotkey",
                  )}
                  data-tour={tourAnchor ? "demo-session-pause" : undefined}
                  onClick={onTogglePause}
                  className={
                    paused
                      ? "grid h-10 w-10 shrink-0 place-items-center rounded-full border border-accent bg-accent text-accent-fg shadow-[0_0_18px_rgb(var(--color-accent)/0.35)] transition hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
                      : "grid h-10 w-10 shrink-0 place-items-center rounded-full border border-accent/50 bg-accent/10 text-accent-ink transition hover:border-accent hover:bg-accent hover:text-accent-fg hover:shadow-[0_0_18px_rgb(var(--color-accent)/0.45)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
                  }
                >
                  {paused ? (
                    <Play size={15} fill="currentColor" aria-hidden="true" />
                  ) : (
                    <Pause size={15} fill="currentColor" aria-hidden="true" />
                  )}
                </button>
              ) : null}
              {onRestartSession && (
                <IconButton
                  aria-label={restartLabel}
                  title={[
                    sessionHotkeyTooltip(
                      restartLabel,
                      shortcuts,
                      "restartSessionHotkey",
                    ),
                    settingsT(
                      "Save this session and start a new one in the same playthrough. The game keeps running.",
                    ),
                  ].join("\n")}
                  disabled={!canSplit}
                  onClick={onRestartSession}
                  className="h-10 w-10 rounded-full border-border bg-bg/40 text-text-muted hover:border-accent/50 hover:bg-accent-tint hover:text-accent-ink"
                >
                  <TimerReset size={19} aria-hidden="true" />
                </IconButton>
              )}
              {onStopTimer ? (
                <button
                  type="button"
                  aria-label={t("Stop the timer for {{gameName}}", {
                    gameName: session.gameName,
                  })}
                  title={t("Stop")}
                  data-tour={tourAnchor ? "demo-session-stop" : undefined}
                  onClick={onStopTimer}
                  className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-danger/50 bg-danger/10 text-danger transition hover:border-danger-solid hover:bg-danger-solid hover:text-white hover:shadow-[0_0_18px_rgb(var(--color-danger-solid)/0.45)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-danger/60"
                >
                  <Square size={14} fill="currentColor" aria-hidden="true" />
                </button>
              ) : null}
            </div>
          </div>
          {paused && session.pauseKind === "away" ? (
            <p className="mt-2 text-xs font-medium text-warning">
              {t("Paused: you were away")}
            </p>
          ) : null}
        </div>
        <div className="px-6 py-4">
          <FigureLabel icon={Clock3}>{t("Total playtime")}</FigureLabel>
          <div className="mt-2.5 font-mono text-[34px] font-bold leading-none tabular-nums text-text">
            {formatDuration(lifetimeSeconds, showDurationDays)}
          </div>
        </div>
        <div className="px-6 py-4">
          <FigureLabel icon={BarChart3}>{t("Sessions")}</FigureLabel>
          <div className="mt-2.5 font-mono text-[34px] font-bold leading-none tabular-nums text-text">
            {lifetimeSessionCount}
          </div>
        </div>
      </div>
      {showCounters ? <NowPlayingCounters session={session} /> : null}
    </section>
  );
}

function FigureLabel({
  icon: Icon,
  children,
}: {
  icon: typeof Play;
  children: string;
}) {
  return (
    <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-text-muted">
      <Icon size={14} className="text-accent-ink" />
      {children}
    </div>
  );
}

// ["2020", "Action", "Role-playing"] - year and up to two genres, all optional.
function igdbFacts(details: GameDetails) {
  return [
    details.releaseYear?.toString() ??
      (details.releaseDate ? details.releaseDate.slice(0, 4) : null),
    ...details.genres.slice(0, 2).map(igdbTerm),
  ].filter((part): part is string => Boolean(part));
}

export { formatClock };
