import type { GameAchievement } from "@playcounter/shared";
import { Lock, Square, Trophy, X } from "lucide-react";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type MutableRefObject,
  type ReactNode,
  type WheelEvent as ReactWheelEvent,
} from "react";
import { useShallow } from "zustand/react/shallow";
import { coverQualityOf, upgradeCoverUrl } from "../../coverArt";
import {
  CONSOLE_INPUT_EVENT,
  CONTROLLER_MODE_EVENT,
  selectControllerItem,
} from "../../controllerBridge";
import type { ControllerAction } from "../../controllerInput";
import {
  loadConsoleLogos,
  useConsoleLogo,
} from "../../consoleMode/consoleLogos";
import {
  columnLeft,
  consoleBackdrop,
  posterSlot,
  UP_NEXT_COUNT,
  type ConsoleBackdrop as Backdrop,
} from "../../consoleMode/consoleLayout";
import {
  preloadOrder,
  setPreloadWanted,
} from "../../consoleMode/consolePreload";
import { closeConsoleMode } from "../../consoleMode/consoleModeState";
import {
  consoleGameKey,
  consoleShelves,
  type ConsoleShelf,
} from "../../consoleMode/consoleShelves";
import { useConsoleAchievements } from "../../consoleMode/useConsoleAchievements";
import {
  loadGameDetails,
  useGameDetails,
  type GameDetailsState,
} from "../../gameDetails";
import { appLocale, formatNumericDate, getT } from "../../i18n";
import { igdbTerm } from "../../igdbTerms";
import { ownGamesFromState, type GameSummary } from "@playcounter/core/library/ownGames";
import { gameStatusLabel } from "@playcounter/core/personalLibrary";
import {
  coverOverride,
  markCoverUnavailable,
  useCoverUrl,
  usePickedBanner,
} from "../../pickedCovers";
import { currentPlatform } from "../../platform";
import { HIDDEN_DIGITS, sessionTimeHidden } from "../../playtimeVisibility";
import { returnToRunningGame } from "../../returnToGame";
import { playedSeconds } from "@playcounter/core/sessionTime";
import {
  customHeroArtKey,
  selectLibraryExeCache,
  useAppStore,
  type ActiveSession,
} from "../../store";
import { stopGameTimer } from "../../tracker";
import { cn } from "../cn";
import { formatDuration } from "../components";
import { ControllerButtonGlyph } from "../ControllerButtonGlyph";
import { useLibraryJournalLookup } from "../LibraryOrganization";
import { useLibraryLaunchLock } from "../libraryLaunchLock";
import { SoftLight } from "../SoftLight";
import { formatLiveTimer } from "../LiveTimerPill";
import { useDialogFocus, useEscapeKey } from "../primitives";
import {
  useCloseGameSteps,
  type CloseGameAction,
} from "../views/games/CloseGameDialog";
import { useHeroLauncher } from "../views/games/useHeroLauncher";
import "./consoleMode.css";

const t = getT("console");

/* Console mode (docs/console-mode-plan.md, variant C · Poster): the library
   for a TV and a pad. One big poster, the game's logo, facts and summary
   beside it, the next covers below, the game's wide art behind. It covers
   the whole app in fullscreen; the title bar button opens it. */

const gameKey = consoleGameKey;

/** The game's details, never the last game's: right after a switch the hook
 *  still holds the previous answer for one render. */
function useOwnGameDetails(game: GameSummary): GameDetailsState {
  const details = useGameDetails(game.igdbId);
  return details.status === "ready" && details.details.igdbId !== game.igdbId
    ? { status: "loading" }
    : details;
}

function sessionOf(game: GameSummary, sessions: readonly ActiveSession[]) {
  return sessions.find((session) =>
    game.aliases.some(
      (alias) =>
        session.gameId === alias.gameId &&
        (session.source ?? null) === alias.source,
    ),
  );
}

function shelfName(shelf: ConsoleShelf) {
  switch (shelf.id) {
    case "recent":
      return t("Recently played");
    case "inProgress":
      return t("In progress");
    case "favorites":
      return t("Favorites");
    case "added":
      return t("Recently added");
    case "all":
      return t("All games");
    default:
      return shelf.name ?? "";
  }
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** "Today", "Yesterday", "3 days ago", then the date. */
function lastPlayedText(game: GameSummary, nowMs: number) {
  const playedMs = Date.parse(game.lastPlayedAt);
  if (
    !Number.isFinite(playedMs) ||
    (!game.hasLastPlayedEvidence &&
      game.sessionCount === 0 &&
      game.totalSeconds <= 0)
  )
    return t("Not played yet");
  const startOfToday = new Date(nowMs);
  startOfToday.setHours(0, 0, 0, 0);
  const days = Math.ceil((startOfToday.getTime() - playedMs) / DAY_MS);
  if (days > 30) return formatNumericDate(playedMs);
  const text = new Intl.RelativeTimeFormat(appLocale(), {
    numeric: "auto",
  }).format(-Math.max(0, days), "day");
  return text.charAt(0).toLocaleUpperCase(appLocale()) + text.slice(1);
}

function useWindowSize() {
  const [size, setSize] = useState(() => ({
    width: window.innerWidth,
    height: window.innerHeight,
  }));
  useEffect(() => {
    const update = () =>
      setSize({ width: window.innerWidth, height: window.innerHeight });
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);
  return size;
}

function useNow(stepMs: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), stepMs);
    return () => window.clearInterval(timer);
  }, [stepMs]);
  return now;
}

/** True while the pad drives the app; keys and the mouse end it. */
function useControllerMode() {
  const [active, setActive] = useState(
    () =>
      document.documentElement.getAttribute("data-controller-mode") === "true",
  );
  useEffect(() => {
    const listener = (event: Event) =>
      setActive(
        Boolean((event as CustomEvent<{ active: boolean }>).detail?.active),
      );
    window.addEventListener(CONTROLLER_MODE_EVENT, listener);
    return () => window.removeEventListener(CONTROLLER_MODE_EVENT, listener);
  }, []);
  return active;
}

/** The library as My Games builds it, rebuilt when what it is made of changes. */
function useConsoleGames() {
  const parts = useAppStore(
    useShallow((state) => [
      state.recentSessions,
      state.activeSessions,
      state.archivedGameSeconds,
      state.blacklist,
      state.userIgnoredProcesses,
      selectLibraryExeCache(state),
      state.scopedExeLinks,
      state.rejectedGameFiles,
      state.gameMetadata,
      state.libraryImports,
      state.libraryInstalls,
      state.playcounterLibrary,
      state.playtimeAdjustments,
      state.emulatorMappings,
      state.launchTargets,
      state.manualLaunchTargets,
      state.emulatorAutoLaunchTargets,
      state.emulatorManualLaunchTargets,
    ]),
  );
  return useMemo(
    () => ownGamesFromState(useAppStore.getState()),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    parts,
  );
}

export function ConsoleMode() {
  const games = useConsoleGames();
  const journalFor = useLibraryJournalLookup();
  const personalShelves = useAppStore((state) => state.personalShelves);
  const launchingEnabled = useAppStore(
    (state) => state.settings.gameLaunchingEnabled === true,
  );
  const shelves = useMemo(
    () => consoleShelves(games, journalFor, personalShelves),
    [games, journalFor, personalShelves],
  );
  const [shelfId, setShelfId] = useState<string>("recent");
  const shelfIndex = Math.max(
    0,
    shelves.findIndex((shelf) => shelf.id === shelfId),
  );
  const shelf = shelves[shelfIndex] as ConsoleShelf | undefined;
  const list = shelf?.games ?? [];
  // The selection follows the game, not the place: a game that starts moves
  // to the front of Recently played and stays selected.
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const found = selectedKey
    ? list.findIndex((game) => gameKey(game) === selectedKey)
    : -1;
  const index = found >= 0 ? found : 0;
  const game = list[index];

  const [leaving, setLeaving] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const activeSessions = useAppStore((state) => state.activeSessions);

  const move = useCallback(
    (step: number) => {
      const next = list[Math.max(0, Math.min(list.length - 1, index + step))];
      if (next) setSelectedKey(gameKey(next));
    },
    [index, list],
  );
  const switchShelf = useCallback(
    (step: number) => {
      if (shelves.length === 0) return;
      const next =
        shelves[(shelfIndex + step + shelves.length) % shelves.length];
      setShelfId(next.id);
      setSelectedKey(next.games[0] ? gameKey(next.games[0]) : null);
    },
    [shelfIndex, shelves],
  );

  // Play/Stop and Details live in the stage, which owns the launcher; the
  // pad and the keys reach them through these.
  const playRef = useRef<() => void>(() => {});
  const stopRef = useRef<() => void>(() => {});

  const handle = useCallback(
    (action: ControllerAction) => {
      switch (action) {
        case "left":
          move(-1);
          return;
        case "right":
          move(1);
          return;
        case "previousTab":
          switchShelf(-1);
          return;
        case "nextTab":
          switchShelf(1);
          return;
        case "confirm":
          playRef.current();
          return;
        case "stopGame":
          stopRef.current();
          return;
        case "openDetails":
          if (game) setDetailsOpen(true);
          return;
        case "back":
        case "toggleFullscreen":
          setLeaving(true);
          return;
        case "reveal": {
          const running = useAppStore
            .getState()
            .activeSessions.find((entry) => !entry.timer && !entry.console);
          if (!running) return;
          const targetShelf = shelves.find((entry) =>
            entry.games.some((candidate) => sessionOf(candidate, [running])),
          );
          const targetGame = targetShelf?.games.find((candidate) =>
            sessionOf(candidate, [running]),
          );
          if (targetShelf && targetGame) {
            setShelfId(targetShelf.id);
            setSelectedKey(gameKey(targetGame));
          }
          return;
        }
        default:
          return;
      }
    },
    [game, move, shelves, switchShelf],
  );

  useEffect(() => {
    const listener = (event: Event) =>
      handle(
        (event as CustomEvent<{ action: ControllerAction }>).detail.action,
      );
    window.addEventListener(CONSOLE_INPUT_EVENT, listener);
    return () => window.removeEventListener(CONSOLE_INPUT_EVENT, listener);
  }, [handle]);

  // Keys, before the app's own keyboard navigation sees them. A dialog on
  // top (Details, Leave?, closing a game) handles its keys itself.
  useEffect(() => {
    const keys: Record<string, ControllerAction> = {
      ArrowLeft: "left",
      ArrowRight: "right",
      Enter: "confirm",
      " ": "confirm",
      i: "openDetails",
      I: "openDetails",
      q: "previousTab",
      Q: "previousTab",
      PageUp: "previousTab",
      e: "nextTab",
      E: "nextTab",
      PageDown: "nextTab",
      Escape: "back",
    };
    const listener = (event: KeyboardEvent) => {
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      if (event.ctrlKey || event.altKey || event.metaKey) return;
      const action = keys[event.key];
      if (!action) return;
      // A button the keyboard went to (Tab) clicks itself: Enter on Leave
      // leaves, it doesn't start the game. After a mouse click the button
      // shows no focus, and Enter plays again.
      if (
        action === "confirm" &&
        event.target instanceof HTMLButtonElement &&
        event.target.matches(":focus-visible")
      )
        return;
      event.preventDefault();
      event.stopPropagation();
      handle(action);
    };
    window.addEventListener("keydown", listener, true);
    return () => window.removeEventListener("keydown", listener, true);
  }, [handle]);

  const wheelAt = useRef(0);
  const onWheel = (event: ReactWheelEvent) => {
    if (detailsOpen || leaving) return;
    const now = Date.now();
    if (now - wheelAt.current < 180) return;
    wheelAt.current = now;
    move((event.deltaY || event.deltaX) > 0 ? 1 : -1);
  };

  // In the background, the art of the games further on loads ahead: when
  // console mode starts and whenever the poster moves (preloadOrder). Facts
  // come in one request per 100 games, logos per 12, pictures two at a time,
  // the ones next to the poster first.
  const endpoint = useAppStore((state) => state.settings.apiEndpoint);
  useEffect(() => {
    let current = true;
    const ahead = preloadOrder(shelves, shelfIndex, index);
    for (let first = 0; first < ahead.length; first += 12)
      loadConsoleLogos(
        ahead.slice(first, first + 12).map((entry) => entry.igdbId),
      );
    const state = useAppStore.getState();
    const covers = new Map<GameSummary, string>();
    const arts = new Map<GameSummary, string | null>();
    // The order is the games' order; a banner joins it when its game's facts
    // arrive. Cover first: it is the poster and the light under the banner.
    const publish = () => {
      if (!current) return;
      setPreloadWanted(
        ahead.flatMap((entry) => [covers.get(entry), arts.get(entry)]),
      );
    };
    for (const entry of ahead) {
      const cover = upgradeCoverUrl(
        coverOverride(state, { ...entry, gameName: entry.name }) ??
          entry.coverUrl,
        "sharpest",
      );
      covers.set(entry, cover);
      const picked = state.customHeroArt[customHeroArtKey(entry)];
      if (picked) {
        arts.set(entry, picked);
      } else if (entry.igdbId) {
        void loadGameDetails(entry.igdbId, endpoint)
          .then((details) => {
            arts.set(
              entry,
              consoleBackdrop(
                undefined,
                details ? { status: "ready", details } : { status: "empty" },
                cover,
              ).art,
            );
            publish();
          })
          .catch(() => {});
      }
    }
    publish();
    return () => {
      current = false;
    };
  }, [endpoint, index, shelfIndex, shelves]);

  const canLaunch = currentPlatform() === "windows" && launchingEnabled;

  // The app behind turns inert; the focus comes here, not to nowhere, and
  // goes back to what had it (the title bar button) when console mode closes.
  const rootRef = useRef<HTMLDivElement>(null);
  // Layout effect: read the focus before the browser drops it from the
  // now inert title bar.
  useLayoutEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    rootRef.current?.focus({ preventScroll: true });
    return () => {
      // After the frame: the app behind is not inert any more.
      requestAnimationFrame(() => {
        if (
          document.activeElement === document.body &&
          previous?.isConnected &&
          previous !== document.body
        )
          previous.focus({ preventScroll: true });
      });
    };
  }, []);

  return (
    <div
      ref={rootRef}
      tabIndex={-1}
      role="region"
      className="console-mode"
      aria-label={t("Console mode")}
      onWheel={onWheel}
    >
      <ConsoleTopBar
        shelves={shelves}
        shelfIndex={shelfIndex}
        games={games}
        onShelf={(id) => {
          const next = shelves.find((entry) => entry.id === id);
          setShelfId(id);
          setSelectedKey(next?.games[0] ? gameKey(next.games[0]) : null);
        }}
        onLeave={() => setLeaving(true)}
      />
      {!canLaunch || !game ? (
        <ConsoleEmpty launching={canLaunch} />
      ) : (
        <ConsoleStage
          game={game}
          list={list}
          index={index}
          onSelect={(entry) => setSelectedKey(gameKey(entry))}
          playRef={playRef}
          stopRef={stopRef}
          onDetails={() => setDetailsOpen(true)}
        />
      )}
      <ConsoleHints
        runningKind={(() => {
          const active = game ? sessionOf(game, activeSessions) : undefined;
          if (!active) return null;
          if (active.timer) return "timer";
          if (active.console) return "console";
          return currentPlatform() === "windows" ? "pc" : null;
        })()}
      />
      {detailsOpen && game ? (
        <ConsoleDetails game={game} onClose={() => setDetailsOpen(false)} />
      ) : null}
      {leaving ? (
        <ConsoleLeaveQuestion
          onStay={() => setLeaving(false)}
          onLeave={() => void closeConsoleMode()}
        />
      ) : null}
    </div>
  );
}

function ConsoleTopBar({
  shelves,
  shelfIndex,
  games,
  onShelf,
  onLeave,
}: {
  shelves: ConsoleShelf[];
  shelfIndex: number;
  games: GameSummary[];
  onShelf: (id: string) => void;
  onLeave: () => void;
}) {
  const now = useNow(1000);
  const controller = useControllerMode();
  const activeSessions = useAppStore((state) => state.activeSessions);
  const running = activeSessions.find((session) => !session.console);
  const runningGame = running
    ? games.find((entry) => sessionOf(entry, [running]))
    : undefined;
  return (
    <header className="console-top">
      <img
        className="console-logo-mark"
        src="/brand/playcounter-logo-on-dark.svg"
        alt="PlayCounter"
      />
      {shelves.length > 1 ? (
        <nav className="console-shelves" aria-label={t("Shelves")}>
          {controller ? (
            <ControllerButtonGlyph button="LB" size="small" />
          ) : (
            <kbd>Q</kbd>
          )}
          {shelves.map((shelf, position) => (
            <button
              key={shelf.id}
              type="button"
              className={cn(
                "console-shelf",
                position === shelfIndex && "is-on",
              )}
              aria-current={position === shelfIndex ? "true" : undefined}
              onClick={() => onShelf(shelf.id)}
            >
              {shelfName(shelf)}
            </button>
          ))}
          {controller ? (
            <ControllerButtonGlyph button="RB" size="small" />
          ) : (
            <kbd>E</kbd>
          )}
        </nav>
      ) : null}
      <div className="console-top-right">
        {running && runningGame ? (
          !running.timer && currentPlatform() === "windows" ? (
            <button
              type="button"
              className="console-running is-clickable"
              aria-label={t("{{game}} is running", { game: runningGame.name })}
              title={t("Return to game")}
              onClick={() =>
                void returnToRunningGame(running.id, runningGame.name)
              }
            >
              <i className={cn(running.pausedAt !== undefined && "is-paused")} />
              <span>{runningGame.name}</span>
              <span className="console-running-time">
                {sessionTimeHidden()
                  ? `${HIDDEN_DIGITS}:${HIDDEN_DIGITS}:${HIDDEN_DIGITS}`
                  : formatLiveTimer(playedSeconds(running, now))}
              </span>
            </button>
          ) : (
            <div
              className="console-running"
              aria-label={t("{{game}} is running", { game: runningGame.name })}
            >
              <i className={cn(running.pausedAt !== undefined && "is-paused")} />
              <span>{runningGame.name}</span>
              <span className="console-running-time">
                {sessionTimeHidden()
                  ? `${HIDDEN_DIGITS}:${HIDDEN_DIGITS}:${HIDDEN_DIGITS}`
                  : formatLiveTimer(playedSeconds(running, now))}
              </span>
            </div>
          )
        ) : null}
        <span className="console-clock">
          {new Date(now).toLocaleTimeString(appLocale(), {
            hour: "2-digit",
            minute: "2-digit",
          })}
        </span>
        <button
          type="button"
          className="console-leave"
          aria-label={t("Leave console mode")}
          title={t("Leave console mode")}
          onClick={onLeave}
        >
          <X size={20} strokeWidth={2} />
        </button>
      </div>
    </header>
  );
}

function ConsoleEmpty({ launching }: { launching: boolean }) {
  return (
    <div className="console-empty">
      {launching ? (
        <>
          <h2>{t("No games ready to launch yet")}</h2>
          <p>
            {t("Console mode shows the games PlayCounter can start.")}{" "}
            {t("Set a launch file for a game in My Games to see it here.")}
          </p>
        </>
      ) : currentPlatform() === "windows" ? (
        <>
          <h2>{t("Game launching is turned off")}</h2>
          <p>
            {t(
              "Turn on “Launch games directly” in Settings to play from console mode.",
            )}
          </p>
        </>
      ) : (
        <>
          <h2>{t("Console mode starts games on Windows only")}</h2>
          <p>
            {t(
              "On this computer, PlayCounter tracks your games but does not start them.",
            )}
          </p>
        </>
      )}
    </div>
  );
}

function ConsoleStage({
  game,
  list,
  index,
  onSelect,
  playRef,
  stopRef,
  onDetails,
}: {
  game: GameSummary;
  list: GameSummary[];
  index: number;
  onSelect: (game: GameSummary) => void;
  playRef: MutableRefObject<() => void>;
  stopRef: MutableRefObject<() => void>;
  onDetails: () => void;
}) {
  const { width, height } = useWindowSize();
  const now = useNow(30_000);
  const { launchingGameKey, acquireLaunchLock, releaseLaunchLock } =
    useLibraryLaunchLock();
  const launcher = useHeroLauncher(game, {
    launchKey: "console-mode",
    launchBlocked:
      launchingGameKey !== null && launchingGameKey !== "console-mode",
    onAcquireLaunch: acquireLaunchLock,
    onReleaseLaunch: releaseLaunchLock,
  });
  const activeSessions = useAppStore((state) => state.activeSessions);
  const session = sessionOf(game, activeSessions);
  const canReturn = Boolean(
    session &&
      !session.timer &&
      !session.console &&
      currentPlatform() === "windows",
  );
  const canStopTimer = Boolean(session?.timer);
  const [closeRequest, setCloseRequest] = useState<ActiveSession | null>(null);

  const stop = () => {
    if (!session) return;
    if (session.timer) void stopGameTimer(session.id);
    else if (!session.console) setCloseRequest(session);
  };
  const play = () => {
    if (canReturn && session) void returnToRunningGame(session.id, game.name);
    else if (canStopTimer) stop();
    else if (!session && launcher.canLaunch && !launcher.launching)
      void launcher.launch();
  };
  useLayoutEffect(() => {
    playRef.current = play;
    stopRef.current = stop;
  });

  const details = useOwnGameDetails(game);
  const ready = details.status === "ready" ? details.details : null;
  const logo = useConsoleLogo(game.igdbId);
  const [brokenLogo, setBrokenLogo] = useState<string | null>(null);
  const achievements = useConsoleAchievements(game);
  const picked = usePickedBanner(game);
  const cover = useCoverUrl({ ...game, gameName: game.name }, game.coverUrl);
  const backdrop = consoleBackdrop(
    picked,
    details,
    upgradeCoverUrl(cover, "sharpest"),
  );

  const left = columnLeft(width, height);
  const firstRow = posterSlot(1, width, height);
  const facts: Array<[string, string]> = [
    [formatDuration(game.totalSeconds), t("Playtime")],
    [lastPlayedText(game, now), t("Last played")],
  ];
  if (achievements && achievements.total > 0)
    facts.push([
      t("{{unlocked}} of {{total}}", {
        unlocked: achievements.unlocked,
        total: achievements.total,
      }),
      t("Achievements"),
    ]);
  const byline = [
    ready?.developers?.[0],
    ready?.releaseYear ? String(ready.releaseYear) : undefined,
    ready?.genres?.[0] ? igdbTerm(ready.genres[0]) : undefined,
  ].filter((part): part is string => Boolean(part));

  const shown = list.slice(Math.max(0, index - 1), index + UP_NEXT_COUNT + 2);

  return (
    <>
      <ConsoleBackdrop backdrop={backdrop} selection={gameKey(game)} />
      <div className="console-covers">
        {shown.map((entry) => {
          const offset = list.indexOf(entry) - index;
          return (
            <ConsoleCover
              key={gameKey(entry)}
              game={entry}
              slot={posterSlot(offset, width, height)}
              selected={offset === 0}
              running={Boolean(sessionOf(entry, activeSessions))}
              onClick={() => (offset === 0 ? play() : onSelect(entry))}
            />
          );
        })}
      </div>
      <section
        key={gameKey(game)}
        className="console-info"
        style={{
          left,
          top: height * 0.17,
          width: Math.min(width - left - width * 0.06, width * 0.42),
        }}
      >
        <div className="console-title">
          {logo && logo !== brokenLogo ? (
            <img
              key={logo}
              className="console-logo"
              src={logo}
              alt={game.name}
              onError={() => setBrokenLogo(logo)}
            />
          ) : (
            <h1 className="console-name">{game.name}</h1>
          )}
        </div>
        <dl className="console-facts">
          {facts.map(([value, label]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        {ready?.summary ? (
          <p className="console-summary">{ready.summary}</p>
        ) : null}
        {byline.length > 0 ? (
          <p className="console-byline">
            {byline.map((part) => (
              <span key={part}>{part}</span>
            ))}
          </p>
        ) : null}
        <div className="console-actions">
          <button
            type="button"
            className={cn("console-play", canStopTimer && "is-running")}
            onClick={play}
            disabled={
              !canReturn &&
              !canStopTimer &&
              (Boolean(session) || !launcher.canLaunch || launcher.launching)
            }
          >
            {canReturn ? (
              <>
                <KeyLabel pad="A" keyName={t("Enter")} />
                {t("Return to game")}
              </>
            ) : canStopTimer ? (
              <>
                <KeyLabel pad="A" keyName={t("Enter")} />
                {t("Stop")}
              </>
            ) : session ? (
              t("Playing")
            ) : launcher.launching ? (
              t("Starting…")
            ) : (
              <>
                <KeyLabel pad="A" keyName={t("Enter")} />
                {t("Play")}
              </>
            )}
          </button>
          {canReturn ? (
            <button
              type="button"
              className="console-stop-button"
              onClick={stop}
            >
              <StopKeyLabel />
              {t("Stop")}
            </button>
          ) : null}
          <button
            type="button"
            className="console-details-button"
            onClick={onDetails}
          >
            <KeyLabel pad="Y" keyName="I" />
            {t("Details")}
          </button>
        </div>
      </section>
      {list.length > index + 1 ? (
        <p
          className="console-up-next"
          style={{ left, top: firstRow.y - height * 0.045 }}
        >
          {t("Up next")}
        </p>
      ) : null}
      {closeRequest ? (
        <ConsoleCloseGame
          session={closeRequest}
          onClose={() => setCloseRequest(null)}
        />
      ) : null}
    </>
  );
}

/** Two moves closer together than this: the player races through the shelf. */
const RACING_MS = 260;

/** Whether the player stopped at this game: at once after a single move,
 *  after a short pause while racing. */
function useSettled(selection: string) {
  const [settled, setSettled] = useState(selection);
  const last = useRef({ selection, at: -Infinity });
  useEffect(() => {
    if (last.current.selection === selection) return;
    const now = performance.now();
    const racing = now - last.current.at < RACING_MS;
    last.current = { selection, at: now };
    if (!racing) {
      setSettled(selection);
      return;
    }
    const timer = window.setTimeout(() => setSettled(selection), RACING_MS);
    return () => window.clearTimeout(timer);
  }, [selection]);
  return settled === selection;
}

/** Behind the selected game: its own cover as a dim light, its banner over
 *  it once the banner has loaded. A switch fades the last game's pictures
 *  out at once; nothing of it stays behind the next game. Games the player
 *  races past show no banner: each is a large picture in the GPU's memory,
 *  gone before its fade is over. */
function ConsoleBackdrop({
  backdrop,
  selection,
}: {
  backdrop: Backdrop;
  selection: string;
}) {
  const settled = useSettled(selection);
  return (
    <div className="console-backdrop" aria-hidden>
      <FadeLayers url={backdrop.ambient} className="console-ambient" light />
      <FadeLayers
        url={settled ? backdrop.art : null}
        className="console-art"
      />
      <div className="console-shade" />
    </div>
  );
}

/** One picture at a time: the current one shows once loaded, the ones
 *  before it fade out and are dropped. */
function FadeLayers({
  url,
  className,
  light = false,
}: {
  url: string | null;
  className: string;
  /** As blurred light, not as a picture. */
  light?: boolean;
}) {
  const [layers, setLayers] = useState<Array<{ url: string; loaded: boolean }>>(
    [],
  );
  useEffect(() => {
    if (url)
      setLayers((current) =>
        current.some((layer) => layer.url === url)
          ? current
          : [...current.slice(-2), { url, loaded: false }],
      );
    const drop = window.setTimeout(
      () =>
        setLayers((current) => current.filter((layer) => layer.url === url)),
      600,
    );
    return () => window.clearTimeout(drop);
  }, [url]);
  return (
    <>
      {layers.map((layer) => {
        const props = {
          src: layer.url,
          className: cn(
            className,
            layer.url === url && layer.loaded && "is-shown",
          ),
          onLoad: () =>
            setLayers((current) =>
              current.map((entry) =>
                entry.url === layer.url ? { ...entry, loaded: true } : entry,
              ),
            ),
          onError: () => markCoverUnavailable(layer.url),
        };
        return light ? (
          <SoftLight
            key={layer.url}
            {...props}
            blur={80}
            colors="saturate(1.4) brightness(0.45)"
            top={0.2}
          />
        ) : (
          <img key={layer.url} alt="" {...props} />
        );
      })}
    </>
  );
}

/** The room the glow needs around a cover; the same as in .console-cover-glow. */
const GLOW_SPREAD = 120;

function ConsoleCover({
  game,
  slot,
  selected,
  running,
  onClick,
}: {
  game: GameSummary;
  slot: ReturnType<typeof posterSlot>;
  selected: boolean;
  running: boolean;
  onClick: () => void;
}) {
  const original = useAppStore(
    (state) => coverQualityOf(state.settings) === "original",
  );
  const stored = useCoverUrl({ ...game, gameName: game.name }, game.coverUrl);
  // Every cover may become the poster, so all load at poster sharpness.
  const url = upgradeCoverUrl(stored, original ? "original" : "sharpest");
  const base = 200;
  const scale = (slot.height * 2) / 3 / base;
  const style: CSSProperties = {
    transform: `translate(${slot.x}px, ${slot.y}px) scale(${scale})`,
    opacity: slot.visible ? (selected ? 1 : 0.8) : 0,
    pointerEvents: slot.visible ? "auto" : "none",
    ["--ring" as string]: `${3 / scale}px`,
  };
  return (
    <button
      type="button"
      className={cn(
        "console-cover",
        selected && "is-selected",
        running && "is-running",
      )}
      style={style}
      aria-label={game.name}
      tabIndex={-1}
      onClick={onClick}
    >
      <span className="console-cover-glow" aria-hidden>
        {url ? (
          <SoftLight
            src={url}
            blur={48}
            colors="saturate(1.6)"
            spread={GLOW_SPREAD}
          />
        ) : null}
      </span>
      <span className="console-cover-art">
        {url ? (
          <img src={url} alt="" onError={() => markCoverUnavailable(url)} />
        ) : (
          <span className="console-cover-name">{game.name}</span>
        )}
      </span>
      {running ? (
        <span
          className="console-cover-playing"
          style={{ fontSize: `${1 / scale}em` }}
        >
          <i />
          {t("Playing")}
        </span>
      ) : null}
    </button>
  );
}

function ConsoleHints({
  runningKind,
}: {
  runningKind: "pc" | "timer" | "console" | null;
}) {
  const controller = useControllerMode();
  const primaryLabel =
    runningKind === "pc"
      ? t("Return to game")
      : runningKind === "timer"
        ? t("Stop")
        : t("Play");
  const items: Array<[ReactNode, string]> = controller
    ? [
        [
          <ControllerButtonGlyph key="d" button="DPAD" size="small" />,
          t("Browse"),
        ],
        [
          <ControllerButtonGlyph key="a" button="A" size="small" />,
          primaryLabel,
        ],
        ...(runningKind === "pc"
          ? ([
              [
                <ControllerButtonGlyph key="x" button="X" size="small" />,
                t("Stop"),
              ],
            ] as Array<[ReactNode, string]>)
          : []),
        [
          <ControllerButtonGlyph key="y" button="Y" size="small" />,
          t("Details"),
        ],
        [<ControllerButtonGlyph key="b" button="B" size="small" />, t("Leave")],
      ]
    : [
        [<kbd key="d">← →</kbd>, t("Browse")],
        [<kbd key="a">{t("Enter")}</kbd>, primaryLabel],
        [<kbd key="y">I</kbd>, t("Details")],
        [<kbd key="b">{t("Esc")}</kbd>, t("Leave")],
      ];
  return (
    <footer className="console-hints">
      {items.map(([glyph, label]) => (
        <span key={label}>
          {glyph}
          {label}
        </span>
      ))}
    </footer>
  );
}

function ConsoleDetails({
  game,
  onClose,
}: {
  game: GameSummary;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEscapeKey(onClose, ref);
  useDialogFocus(ref);
  const journalFor = useLibraryJournalLookup();
  const journal = journalFor({ ...game, gameName: game.name });
  const details = useOwnGameDetails(game);
  const ready = details.status === "ready" ? details.details : null;
  const achievements = useConsoleAchievements(game);
  const controller = useControllerMode();
  const now = useNow(30_000);
  const { launchingGameKey, acquireLaunchLock, releaseLaunchLock } =
    useLibraryLaunchLock();
  const launcher = useHeroLauncher(game, {
    launchKey: "console-mode:details",
    launchBlocked: launchingGameKey !== null,
    onAcquireLaunch: acquireLaunchLock,
    onReleaseLaunch: releaseLaunchLock,
  });
  const via = {
    steam: "Steam",
    xbox: "Xbox",
    epic: "Epic Games",
    direct: t("Game file"),
  }[launcher.launchVia];
  const rows: Array<[string, string]> = [
    [t("Playtime"), formatDuration(game.totalSeconds)],
    [t("Sessions"), game.sessionCount.toLocaleString(appLocale())],
    [t("Last played"), lastPlayedText(game, now)],
    [
      t("Status"),
      journal.status ? gameStatusLabel(journal.status) : t("No status"),
    ],
  ];
  if (game.sessionCount > 0)
    rows.push([
      t("Average session"),
      formatDuration(Math.round(game.totalSeconds / game.sessionCount)),
    ]);
  rows.push([t("Starts with"), via]);
  return (
    <>
      <div className="console-sheet-back" onClick={onClose} aria-hidden />
      <div
        ref={ref}
        className="console-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="console-sheet-title"
      >
        <button
          type="button"
          // "absolute" as a class too: the controller ring's rule (styles.css)
          // gives a selected item position: relative unless it has it.
          className="console-sheet-close absolute"
          aria-label={t("Close")}
          onClick={onClose}
          data-autofocus
          data-controller-item="dialog-action"
        >
          <X size={20} strokeWidth={2} />
        </button>
        <div className="console-sheet-body" data-controller-scroll>
          <h2 id="console-sheet-title">{game.name}</h2>
          <dl>
            {rows.map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          {ready?.summary ? (
            <p className="console-sheet-summary">{ready.summary}</p>
          ) : null}
          {achievements && achievements.total > 0 ? (
            <section className="console-sheet-achievements">
              <div className="console-sheet-bar">
                <div>
                  <span>{t("Achievements")}</span>
                  <span>
                    {t("{{unlocked}} of {{total}}", {
                      unlocked: achievements.unlocked,
                      total: achievements.total,
                    })}
                  </span>
                </div>
                <div className="console-sheet-track">
                  <div
                    style={{
                      width: `${Math.round((achievements.unlocked / achievements.total) * 100)}%`,
                    }}
                  />
                </div>
              </div>
              <ul>
                {achievements.list.map((achievement) => (
                  <ConsoleAchievement
                    key={achievement.id}
                    achievement={achievement}
                  />
                ))}
              </ul>
            </section>
          ) : null}
        </div>
        {controller && achievements && achievements.total > 0 ? (
          <div className="console-sheet-hints">
            <span>
              <ControllerButtonGlyph button="RIGHT_STICK" size="small" />
              {t("Scroll")}
            </span>
            <span>
              <ControllerButtonGlyph button="B" size="small" />
              {t("Close")}
            </span>
          </div>
        ) : null}
      </div>
    </>
  );
}

/** One achievement in Details, as the Achievements tab shows it: a hidden
 *  one keeps its secret until it is unlocked. */
function ConsoleAchievement({ achievement }: { achievement: GameAchievement }) {
  const [iconFailed, setIconFailed] = useState(false);
  const concealed = achievement.hidden && !achievement.unlocked;
  const icon = achievement.unlocked
    ? achievement.iconUrl
    : (achievement.lockedIconUrl ?? achievement.iconUrl);
  // 0 / 100 is not started: Xbox sends it for every locked achievement.
  const progress =
    !achievement.unlocked && !concealed && achievement.progress?.current
      ? achievement.progress
      : undefined;
  return (
    <li className={cn(achievement.unlocked && "is-unlocked")}>
      <span className="console-achievement-icon">
        {icon && !iconFailed && !concealed ? (
          <img
            src={icon}
            alt=""
            loading="lazy"
            decoding="async"
            onError={() => setIconFailed(true)}
            className={cn(
              // One icon only (Xbox): grey it out while locked.
              !achievement.unlocked && !achievement.lockedIconUrl && "is-grey",
            )}
          />
        ) : achievement.unlocked ? (
          <Trophy size={18} />
        ) : (
          <Lock size={16} />
        )}
      </span>
      <div>
        <h3>{concealed ? t("Hidden achievement") : achievement.name}</h3>
        <p>
          {concealed
            ? t("Unlock it to see what it is.")
            : achievement.description}
        </p>
        {progress ? (
          <span className="console-achievement-progress">
            <span aria-hidden>
              <span
                style={{
                  width: `${Math.min(100, (progress.current / progress.target) * 100)}%`,
                }}
              />
            </span>
            {progress.current.toLocaleString(appLocale())} /{" "}
            {progress.target.toLocaleString(appLocale())}
          </span>
        ) : null}
      </div>
      {achievement.unlocked ? (
        <span className="console-achievement-date">
          {achievement.unlockedAt
            ? t("Unlocked {{date}}", {
                date: formatNumericDate(achievement.unlockedAt),
              })
            : t("Unlocked, date unknown")}
        </span>
      ) : null}
    </li>
  );
}

/** The pad's button while a pad drives the app, else the key. */
function KeyLabel({ pad, keyName }: { pad: "A" | "B" | "Y"; keyName: string }) {
  const controller = useControllerMode();
  return controller ? (
    <span className="console-key">
      <ControllerButtonGlyph button={pad} size="small" />
    </span>
  ) : (
    <kbd className="console-key">{keyName}</kbd>
  );
}

/** Stop in console mode: X / Square while a pad drives the app, else ■. */
function StopKeyLabel() {
  const controller = useControllerMode();
  return controller ? (
    <span className="console-key">
      <ControllerButtonGlyph button="X" size="small" />
    </span>
  ) : (
    <Square size={14} fill="currentColor" aria-hidden />
  );
}

/** "Leave console mode?" in console mode's own look: big, centred, the same
 *  pill buttons as Play and Details. B (Esc) stays, A (Enter) leaves. */
function ConsoleLeaveQuestion({
  onStay,
  onLeave,
}: {
  onStay: () => void;
  onLeave: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEscapeKey(onStay, ref);
  useDialogFocus(ref);
  return (
    <div className="console-question-back" onClick={onStay}>
      <div
        ref={ref}
        className="console-question"
        role="dialog"
        aria-modal="true"
        aria-labelledby="console-leave-title"
        onClick={(event) => event.stopPropagation()}
      >
        <h2 id="console-leave-title">{t("Leave console mode?")}</h2>
        <p>{t("PlayCounter goes back to its normal view.")}</p>
        <div className="console-question-actions">
          {/* B closes the question, so B is Stay. The pad's ring never
              lands on Stay: A always means Leave. */}
          <button
            type="button"
            className="console-details-button"
            data-controller-ignore
            onClick={onStay}
          >
            <KeyLabel pad="B" keyName={t("Esc")} />
            {t("Stay")}
          </button>
          <button
            type="button"
            className="console-play"
            data-autofocus
            data-controller-item="dialog-action"
            onClick={onLeave}
          >
            <KeyLabel pad="A" keyName={t("Enter")} />
            {t("Leave")}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Stopping a running game, in console mode's own look. The steps and texts
 *  are My Games' (useCloseGameSteps). As on a console, A confirms the step
 *  (Stop game, Force stop, OK) and B cancels; the pad's ring never lands on
 *  Cancel. Getting here already took one A, so a game never stops on a
 *  single stray press. */
function ConsoleCloseGame({
  session,
  onClose,
}: {
  session: ActiveSession;
  onClose: () => void;
}) {
  const { step, title, body, actions } = useCloseGameSteps({
    sessions: [session],
    onClose,
  });
  const ref = useRef<HTMLDivElement>(null);
  useEscapeKey(onClose, ref);
  useDialogFocus(ref);
  const firstStep = useRef(true);
  useEffect(() => {
    if (firstStep.current) {
      firstStep.current = false;
      return;
    }
    selectControllerItem(
      ref.current?.querySelector<HTMLElement>("[data-autofocus]"),
    );
  }, [step.kind]);
  const confirm = actions.find((action) => !action.safe);
  const pad = (action: CloseGameAction) =>
    action === confirm || (!confirm && action.tone === "primary") ? "A" : "B";
  return (
    <div className="console-question-back" onClick={onClose}>
      <div
        ref={ref}
        className="console-question"
        role="dialog"
        aria-modal="true"
        aria-labelledby="console-close-title"
        onClick={(event) => event.stopPropagation()}
      >
        <h2 id="console-close-title">{title}</h2>
        {body.map((paragraph) => (
          <p key={paragraph}>{paragraph}</p>
        ))}
        <div className="console-question-actions">
          {[...actions].reverse().map((action) => {
            const button = pad(action);
            return (
              <button
                key={action.label}
                type="button"
                className={cn(
                  action.tone === "danger"
                    ? "console-danger"
                    : action.tone === "primary"
                      ? "console-play"
                      : "console-details-button",
                )}
                data-autofocus={button === "A" || !confirm ? true : undefined}
                data-controller-item="dialog-action"
                data-controller-ignore={
                  confirm && action !== confirm ? true : undefined
                }
                onClick={action.onClick}
              >
                <KeyLabel
                  pad={button}
                  keyName={button === "A" ? t("Enter") : t("Esc")}
                />
                {action.label}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
