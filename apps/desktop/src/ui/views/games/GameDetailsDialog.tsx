import { isVisiting } from "@playcounter/core/account/visitFlag";
import type { GameSource, LibraryProviderId } from "@playcounter/shared";
import {
  ArrowRight,
  BarChart3,
  BookOpen,
  Building2,
  CalendarDays,
  ChevronDown,
  CircleDot,
  Clock3,
  Download,
  ExternalLink,
  Film,
  Flag,
  FolderOpen,
  Gamepad2,
  Smartphone,
  Hourglass,
  Skull,
  Info,
  Loader2,
  Medal,
  MoveRight,
  Pin,
  Play,
  Star,
  Trash2,
  Trophy,
  Users,
  UserRound,
  WifiOff,
  X,
  type LucideIcon,
} from "lucide-react";
import { useMemo, useRef, useState, type ReactNode } from "react";
import clsx from "clsx";
import { invoke } from "@tauri-apps/api/core";
import {
  gameStatusLabel,
  journalNote,
  playthroughName,
} from "@playcounter/core/personalLibrary";
import { useGameDetails, type GameDetailsState } from "../../../gameDetails";
import {
  markCoverUnavailable,
  useCoverUrl,
  usePickedBanner,
} from "../../../pickedCovers";
import { playsOnConsole } from "@playcounter/core/library/importProfiles";
import {
  accountReadings,
  EARLIER_IMPORT,
} from "@playcounter/core/library/accountReadings";
import { scopedExeLinkKey } from "@playcounter/core/library/scopedLinks";
import type {
  AccountReading,
  ScopedExeLink,
} from "@playcounter/core/library/types";
import type { LocalLinkRef } from "../../../localLinks";
import {
  canCancelCommunitySuggestion,
  canonicalGameKey,
  fileMatchSource,
  gameMetadataKey,
  selectLibraryExeCache,
  useAppStore,
  type ExeCacheEntry,
  type GameIdentityRef,
} from "../../../store";
import { removeLauncherAccount, removeOwnGameFile } from "../../../tracker";
import { ArtImage } from "../../ArtImage";
import { artSrcSet } from "../../artSrcSet";
import { heroArtwork } from "../../GameBanner";
import { GameCover } from "../../GameCover";
import { ExeIcon } from "../../ExeIcon";
import { Button, IconButton, Modal } from "../../primitives";
import { ContextMenu, ContextMenuItem, useAnchoredMenu } from "../../ContextMenu";
import { GameTierMenuItems } from "../../GameJournalActions";
import { GameStatusIcon } from "../../GameStatusIcon";
import { suggestRecap } from "../../journalTimeline";
import { useGameJournal } from "../../useGameJournal";
import { GAME_STATUS_LIST, TIER_TONES } from "../../journalStyles";
import {
  formatDuration,
  GameProvenanceBadges,
  ProviderBadge,
  SourceBadge,
  communitySuggestionApproval,
} from "../../components";
import {
  libraryProviders,
  hasUnknownProviderPlaytime,
  isOffPcOnlyGame,
  mobileOrigin,
  PLAYCOUNTER_MOBILE,
} from "../../providerLibrary";
import { summarizeGameSessions } from "../../gameDetailsStats";
import { useHeroLauncher } from "./useHeroLauncher";
import { canReportFile, fileRunStatus, listGameFiles } from "./gameFiles";
import { achievementSources, GameAchievementsTab } from "./GameAchievementsTab";
import { Figure, Panel, SkeletonBar, SourceTag } from "./detailsPanels";
import {
  GameScreenshotsTab,
  MediaDropOverlay,
  ScreenshotStrip,
  useDetailsScreenshots,
} from "./GameScreenshots";
import { linkDroppedMediaPaths } from "../../../media";
import { useFileDrop } from "../../useFileDrop";
import { HowLongToBeatTab } from "./HowLongToBeatTab";
import { GameCountersTab } from "./GameCountersTab";
import {
  GamePlaythroughsTab,
  type PlaythroughTargetOptions,
} from "./GamePlaythroughsTab";
import type { GameSummary } from "../MyGamesView";
import { emitTourEvent } from "../../tour/TourUI";
import { tourSessionsForGame } from "../../tour/tourDemoGame";
import { tourCounters, tourDemoDetails } from "../../tour/tourDemoDetails";
import {
  PersonalLibraryContext,
  useLibraryPractice,
  usePersonalLibraryApi,
  usePersonalLibraryState,
} from "../../PersonalLibraryContext";
import { appLanguage, formatNumericDate, getT } from "../../../i18n";
import { igdbTerm } from "../../../igdbTerms";
import { TabBumperHint } from "../../TabBumperHint";

const t = getT("games");
const dialogsT = getT("dialogs");

/* The game details dialog ────────────────────────────────────────────────────
   A hero header (the same artwork the library banner shows) with the cover,
   title, genres and IGDB rating, then two tabs. "General" answers "what is
   this game and how much have I played it"; "Files" answers "which file names
   and emulator matches are known for it and where did it come from".
   Anything deeper about sessions lives in History, one click away.

   The IGDB half degrades quietly: loading, offline and "no IGDB entry" are
   normal states here, not errors worth a toast. */

const PROVIDER_LABEL: Record<LibraryProviderId, string> = {
  steam: "Steam",
  xbox: "Xbox",
  battlenet: "Battle.net",
  epic: "Epic Games",
  gog: "GOG",
  playstation: "PlayStation",
  nintendo: "Nintendo",
};

function providerIdLabels(): Record<LibraryProviderId, string> {
  return {
    steam: t("Steam AppID"),
    xbox: t("Xbox title ID"),
    battlenet: t("Battle.net product"),
    epic: t("Epic app name"),
    gog: t("GOG ID"),
    playstation: t("PlayStation ID"),
    nintendo: t("Nintendo title ID"),
  };
}

/** Remove on an account line, waiting for the player's yes
 *  (docs/remove-account-hours-plan.md). account: other accounts stay on the
 *  launcher. launcher: it was the last one, so the launcher leaves the game.
 *  game: nothing else keeps the game in My Games. */
type AccountRemoval = {
  provider: LibraryProviderId;
  externalId: string;
  accountKey: string;
  account: string;
  seconds: number;
  kind: "account" | "launcher" | "game";
};

export type DetailsTab =
  | "general"
  | "playthroughs"
  | "howLongToBeat"
  | "screenshots"
  | "files"
  | "achievements"
  | "counters";

function formatDate(value: string | null | undefined) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return formatNumericDate(date);
}

function Row({
  label,
  value,
  nested = false,
}: {
  label: string;
  value: ReactNode;
  /** A part of the row above it, such as one account's hours. */
  nested?: boolean;
}) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 py-1.5">
      <span
        className={
          nested
            ? "min-w-0 break-all pl-3 text-xs text-text-faint"
            : "text-xs uppercase tracking-wider text-text-faint"
        }
      >
        {label}
      </span>
      <span className="min-w-0 break-all text-right text-sm text-text">
        {value}
      </span>
    </div>
  );
}

function Chips({ values }: { values: readonly string[] }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {values.map((value) => (
        <span
          key={value}
          className="rounded-full border border-border bg-surface px-2.5 py-1 text-xs text-text-muted"
        >
          {value}
        </span>
      ))}
    </div>
  );
}

/** Your own tier beside IGDB's rating, so the two never read as one. */
export function TierTile({ game }: { game: GameIdentityRef }) {
  const journal = useGameJournal(game);
  const menu = useAnchoredMenu();
  return (
    <>
      <button
        ref={menu.anchorRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={menu.open}
        onClick={menu.toggle}
        className="flex shrink-0 items-center gap-3 rounded-lg border border-border bg-surface/80 px-3 py-2 backdrop-blur transition hover:border-accent/40 hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
      >
        {journal.tier ? (
          <>
            <span className="max-w-[4.5rem] text-left text-[11px] leading-tight text-text-muted">
              {t("Your tier")}
            </span>
            <span
              className={`font-mono text-2xl font-bold ${TIER_TONES[journal.tier]}`}
            >
              {journal.tier}
            </span>
          </>
        ) : (
          <span className="flex items-center gap-2 py-1.5 text-sm font-semibold text-text-muted">
            <Medal size={15} />
            {t("Set tier")}
          </span>
        )}
      </button>
      <ContextMenu
        open={menu.open}
        position={menu.position}
        anchorRef={menu.anchorRef}
        onClose={menu.close}
      >
        <GameTierMenuItems game={game} onClose={menu.close} />
      </ContextMenu>
    </>
  );
}

/** Compact status picker pill for the Game Details header. */
function HeaderStatusPill({ game }: { game: GameIdentityRef }) {
  const journal = useGameJournal(game);
  const update = usePersonalLibraryState((s) => s.updateGameJournal);
  const libraryApi = usePersonalLibraryApi();
  const menu = useAnchoredMenu();
  const label = journal.status
    ? gameStatusLabel(journal.status)
    : dialogsT("Status");
  return (
    <>
      <button
        ref={menu.anchorRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={menu.open}
        onClick={menu.toggle}
        className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface/80 px-2.5 py-1 text-xs font-semibold text-text backdrop-blur transition hover:border-accent/40 hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
      >
        {journal.status ? (
          <GameStatusIcon status={journal.status} size={13} />
        ) : (
          <CircleDot size={13} className="text-text-muted" />
        )}
        <span>{label}</span>
        <ChevronDown size={12} className="text-text-faint" />
      </button>
      <ContextMenu
        open={menu.open}
        position={menu.position}
        anchorRef={menu.anchorRef}
        onClose={menu.close}
      >
        {GAME_STATUS_LIST.map((status) => (
          <ContextMenuItem
            key={status}
            selected={journal.status === status}
            onClick={() => {
              menu.close();
              update(game, { status });
              if (
                status === "finished" &&
                journal.status !== status &&
                !journal.playthroughs.length
              ) {
                suggestRecap(libraryApi.getState, game);
              }
            }}
          >
            <GameStatusIcon
              status={status}
              className="mr-2 inline-block align-middle"
            />
            {gameStatusLabel(status)}
          </ContextMenuItem>
        ))}
        {journal.status ? (
          <ContextMenuItem
            icon={X}
            onClick={() => {
              menu.close();
              update(game, { status: null });
            }}
          >
            {dialogsT("Clear status")}
          </ContextMenuItem>
        ) : null}
      </ContextMenu>
    </>
  );
}

/** Star button tile beside Tier in the Game Details header. */
function FavoriteTile({ game }: { game: GameIdentityRef }) {
  const journal = useGameJournal(game);
  const update = usePersonalLibraryState((s) => s.updateGameJournal);
  const label = journal.favorite
    ? dialogsT("Remove from Favorites")
    : dialogsT("Add to Favorites");
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={journal.favorite}
      title={label}
      onClick={() => update(game, { favorite: !journal.favorite })}
      className={clsx(
        "flex shrink-0 items-center justify-center rounded-lg border px-3 py-2 backdrop-blur transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60",
        journal.favorite
          ? "border-favorite/40 bg-surface/85 text-favorite hover:border-favorite/65 hover:bg-surface-hover"
          : "border-border bg-surface/80 text-text-muted hover:border-accent/40 hover:bg-surface-hover hover:text-favorite",
      )}
    >
      <Star
        size={19}
        fill={journal.favorite ? "currentColor" : "none"}
        aria-hidden="true"
      />
    </button>
  );
}

export function GameDetailsDialog({
  game,
  launchKey,
  launchBlocked,
  onAcquireLaunch,
  onReleaseLaunch,
  onClose,
  onMoveToPlayCounter,
  onDemoHistory,
  onReportFile,
  initialTab = "general",
  playthroughTarget,
}: {
  game: GameSummary;
  /** "achievements" falls back to General for a game without them. */
  initialTab?: DetailsTab;
  /** Deep-link target when opening the Playthroughs tab. */
  playthroughTarget?: PlaythroughTargetOptions;
  /** Own lock key, distinct from the opener's, so closing the dialog never
   *  releases a launch the card or banner still has in flight. */
  launchKey: string;
  launchBlocked: boolean;
  onAcquireLaunch: (key: string) => boolean;
  onReleaseLaunch: (key: string) => void;
  onClose: () => void;
  onMoveToPlayCounter?: () => void;
  onDemoHistory?: () => void;
  /** "Report" on one file: the report picker opens for that file. */
  onReportFile?: (exeName: string) => void;
}) {
  const demo = game.kind === "tour-demo";
  const practice = useLibraryPractice();
  const gameRef = useMemo(
    () => ({ ...game, gameName: game.name }),
    [game],
  );
  const journal = useGameJournal(gameRef);
  const showDurationDays = useAppStore(
    (state) => state.settings.showDurationDays,
  );
  const realSessions = useAppStore((state) => state.recentSessions);
  const realScopedExeLinks = useAppStore((state) => state.scopedExeLinks);
  const realExeCache = useAppStore(selectLibraryExeCache);
  const sessions = useMemo(
    () => (demo ? tourSessionsForGame(game) : realSessions),
    [demo, game, realSessions],
  );
  const exeCache = useMemo(
    () => (demo ? new Map<string, ExeCacheEntry>() : realExeCache),
    [demo, realExeCache],
  );
  const scopedExeLinks = useMemo(
    () => (demo ? new Map<string, ScopedExeLink>() : realScopedExeLinks),
    [demo, realScopedExeLinks],
  );
  const launchTargets = useAppStore((state) => state.launchTargets);
  // How each file ran here, so the user sees which one is really theirs.
  const gameFiles = useMemo(
    () => listGameFiles(game, exeCache, scopedExeLinks, launchTargets),
    [game, exeCache, scopedExeLinks, launchTargets],
  );
  const setActiveView = useAppStore((state) => state.setActiveView);
  const setHistoryQuery = useAppStore((state) => state.setHistoryQuery);
  const setHistoryGameKey = useAppStore((state) => state.setHistoryGameKey);
  const addToast = useAppStore((state) => state.addToast);
  const pickedArt = usePickedBanner(game);
  const coverUrl = useCoverUrl(gameRef, game.coverUrl);
  // The sample game of the guides shows bundled facts, times and
  // achievements like a well-known game; nothing is asked from anywhere.
  const sample = useMemo(
    () => (demo ? tourDemoDetails(game) : null),
    [demo, game.gameId],
  );
  const realDetails = useGameDetails(
    demo || practice ? undefined : game.igdbId,
  );
  const details: GameDetailsState = sample
    ? { status: "ready", details: sample.details }
    : realDetails;
  const sampleResetToken = useAppStore((state) => state.demoResetToken);
  // Release year already known from matching, so the title line is never empty
  // while the details request is in flight.
  const cachedReleaseYear = useAppStore((state) =>
    game.source === "igdb" || game.source === "community"
      ? state.gameMetadata.get(
          gameMetadataKey({ id: game.gameId, source: game.source }),
        )?.releaseYear
      : undefined,
  );
  const realLauncher = useHeroLauncher(game, {
    launchKey,
    launchBlocked,
    onAcquireLaunch,
    onReleaseLaunch,
  });
  const launcher =
    demo || practice
      ? {
          ...realLauncher,
          canLaunch: false,
          canInstall: false,
          canReturnToGame: false,
          launchTargets: [],
        }
      : realLauncher;
  // The store's own achievements: only games with a Steam or Xbox entry.
  const gameAchievementSources = useMemo(
    () => achievementSources(game),
    [game],
  );
  const [tab, setTab] = useState<DetailsTab>(() =>
    initialTab === "achievements" && !gameAchievementSources.length
      ? "general"
      : initialTab,
  );
  const [localPlaythroughTarget, setLocalPlaythroughTarget] = useState<
    PlaythroughTargetOptions | undefined
  >(playthroughTarget);
  const [seenTargetKey, setSeenTargetKey] = useState(
    playthroughTarget?.requestKey,
  );
  if (playthroughTarget && playthroughTarget.requestKey !== seenTargetKey) {
    setSeenTargetKey(playthroughTarget.requestKey);
    setLocalPlaythroughTarget(playthroughTarget);
    if (initialTab === "playthroughs") setTab("playthroughs");
  }
  const tabRefs = useRef<Record<DetailsTab, HTMLButtonElement | null>>({
    general: null,
    playthroughs: null,
    howLongToBeat: null,
    screenshots: null,
    files: null,
    achievements: null,
    counters: null,
  });

  function flushNote() {
    if (document.activeElement?.id === "journal-note") {
      (document.activeElement as HTMLTextAreaElement).blur();
    }
  }

  function handleClose() {
    flushNote();
    onClose();
  }

  function changeTab(next: DetailsTab) {
    flushNote();
    setTab(next);
  }

  function openPlaythroughsTab(options?: {
    playthroughId?: string | null;
    editNote?: boolean;
  }) {
    setLocalPlaythroughTarget({
      playthroughId: options?.playthroughId,
      editNote: options?.editNote,
      requestKey: Date.now(),
    });
    changeTab("playthroughs");
  }

  const activeRunId = journal.activePlaythroughId ?? null;
  const activeRunNote = journalNote(journal, activeRunId);
  const activeRunName = playthroughName(journal, activeRunId);
  const playthroughCount =
    journal.playthroughs.length > 0
      ? journal.playthroughs.length +
        (journal.activePlaythroughId === null ||
        Boolean(journal.defaultPlaythrough) ||
        Boolean(journal.note) ||
        sessions.some(
          (s) =>
            !s.playthroughId &&
            game.aliases.some(
              (alias) =>
                alias.gameId === s.gameId &&
                alias.source === (s.source ?? null),
            ),
        )
          ? 1
          : 0)
      : 0;

  const stats = useMemo(
    () =>
      summarizeGameSessions(sessions, {
        gameKey: game.historyGameKey,
        archivedSeconds: game.archivedSeconds,
        nowMs: Date.now(),
      }),
    [game.archivedSeconds, game.historyGameKey, sessions],
  );
  // The library summary already selects the newest local or provider date.
  // Without play evidence its timestamp is only the date the game was added.
  const hasLastPlayedEvidence =
    game.hasLastPlayedEvidence || game.sessionCount > 0;
  const lastPlayedAt = hasLastPlayedEvidence
    ? game.lastPlayedAt
    : stats.lastPlayedAt;
  const hasPlayed =
    hasLastPlayedEvidence ||
    stats.sessionCount > 0 ||
    game.recordedSeconds > 0 ||
    game.totalSeconds > 0 ||
    game.libraryImports.some(({ entry }) => entry.providerSeconds === null);

  // Only this game's folders: two games can both run a Game.exe.
  const scopedByExe = useMemo(() => {
    const byExe = new Map<string, ScopedExeLink[]>();
    for (const link of scopedExeLinks.values()) {
      if (
        !game.aliases.some(
          (alias) =>
            alias.gameId === link.gameId && alias.source === link.source,
        )
      ) {
        continue;
      }
      const key = link.exeName.toLowerCase();
      byExe.set(key, [...(byExe.get(key) ?? []), link]);
    }
    return byExe;
  }, [game.aliases, scopedExeLinks]);

  // This game's name link for a file, if it has one.
  const ownsLink = (link: { gameId?: number; source?: GameSource | null }) =>
    game.aliases.some(
      (alias) =>
        alias.gameId === link.gameId && alias.source === (link.source ?? null),
    );

  // Remove on an account line: everything that account brought to the game
  // goes, after the player's yes (docs/remove-account-hours-plan.md, Q1 A).
  const [removal, setRemoval] = useState<AccountRemoval | null>(null);
  const accountLabel = (reading: AccountReading) =>
    reading.name ??
    (reading.key === EARLIER_IMPORT
      ? t("Earlier import")
      : t("Unnamed account"));

  function askRemoval(
    imported: GameSummary["libraryImports"][number],
    reading: AccountReading,
  ) {
    const lastAccount = accountReadings(imported.entry).length === 1;
    const lastSource =
      game.libraryImports.length === 1 &&
      game.recordedSeconds <= 0 &&
      game.activeStartedAt === undefined;
    setRemoval({
      provider: imported.provider,
      externalId: imported.externalId,
      accountKey: reading.key,
      account: accountLabel(reading),
      seconds: reading.seconds ?? 0,
      kind: !lastAccount ? "account" : lastSource ? "game" : "launcher",
    });
  }

  function confirmRemoval(chosen: AccountRemoval) {
    const result = removeLauncherAccount(game, {
      provider: chosen.provider,
      externalId: chosen.externalId,
      accountKey: chosen.accountKey,
    });
    setRemoval(null);
    if (result === "game") onClose();
  }

  const removeAccountButton = (title: string, onClick: () => void) =>
    demo ? null : (
      <Button
        variant="ghost"
        icon={Trash2}
        title={title}
        onClick={onClick}
        className="shrink-0 px-2 py-1 text-xs"
      >
        {t("Remove")}
      </Button>
    );

  // "Remove" on the user's own file: it stops counting for this game here.
  // A file the database matched would only come back the next time it runs.
  function removeFile(ref: LocalLinkRef, exeName: string) {
    const removed = removeOwnGameFile(ref);
    addToast(
      removed
        ? {
            tone: "success",
            title: t("{{exeName}} removed", { exeName }),
            detail: t(
              "It no longer counts for {{name}} on this PC. If it runs again, it shows up in Discovered.",
              { name: game.name },
            ),
          }
        : {
            tone: "info",
            title: t("{{exeName}} not removed", { exeName }),
            detail: t(
              "Close the game or cancel its community suggestion first.",
            ),
          },
    );
  }

  const importedProviders = libraryProviders(game.libraryImports);
  const offPcOnly = isOffPcOnlyGame(game);
  const mobileOnly = game.mobile && offPcOnly;
  const duration = (seconds: number) =>
    formatDuration(Math.max(0, seconds), showDurationDays);
  const resolved = details.status === "ready" ? details.details : null;
  // Every real game has a canonical key even before its first PlayCounter
  // session (when historyGameKey is still null), so media linking & actions
  // work on imported/unplayed games too.
  const visiting = isVisiting();
  const mediaGameKey = demo || visiting
    ? null
    : (game.historyGameKey ??
      canonicalGameKey({
        gameId: game.gameId,
        igdbId: game.igdbId,
        source: game.source,
        gameName: game.name,
      }));
  // The player's own pictures and IGDB's (GameScreenshots).
  const screenshots = useDetailsScreenshots(
    mediaGameKey,
    game.name,
    visiting ? undefined : resolved?.screenshotUrls,
  );
  const artwork = heroArtwork(demo ? undefined : pickedArt, resolved);
  const igdbUrl =
    resolved?.igdbUrl ??
    `https://www.igdb.com/search?type=1&q=${encodeURIComponent(game.name)}`;
  // IGDB's exact date when the details load, otherwise the year the match
  // already carries, so the line under the title is filled in immediately and
  // does not depend on the details request succeeding.
  const releaseLabel =
    (resolved?.releaseDate ? formatDate(resolved.releaseDate) : null) ??
    (resolved?.releaseYear ?? cachedReleaseYear)?.toString() ??
    null;
  const fileCount =
    game.exeNames.length +
    game.emulatorLabels.length +
    game.libraryImports.length +
    (game.mobile ? 1 : 0);

  async function openOnIgdb() {
    if (demo) {
      emitTourEvent(
        "demo.action-completed",
        t("This is a sample. A real game's IGDB link opens its database page."),
      );
      return;
    }
    try {
      await invoke("open_external_url", { url: igdbUrl });
    } catch (error) {
      addToast({
        tone: "error",
        title: t("Could not open IGDB"),
        detail: error instanceof Error ? error.message : String(error),
      });
    }
  }

  async function revealPath(path: string) {
    if (demo) return;
    try {
      await invoke("reveal_executable", { path });
    } catch (error) {
      addToast({
        tone: "error",
        title: t("Could not open the game file"),
        detail: error instanceof Error ? error.message : String(error),
      });
    }
  }

  const draggedMedia = useFileDrop(
    !demo && Boolean(mediaGameKey),
    (paths) => {
      if (!mediaGameKey) return;
      void linkDroppedMediaPaths(mediaGameKey, paths)
        .then(({ linkedFiles, linkedFolders }) => {
          const total = linkedFiles + linkedFolders;
          if (!total) {
            addToast({
              tone: "error",
              title: t("No supported media files found"),
              detail: t(
                "Drop images (.jpg, .png, .webp, .gif) or videos (.mp4, .mkv, .webm, .mov).",
              ),
            });
            return;
          }
          setTab("screenshots");
          addToast({
            tone: "success",
            title:
              linkedFolders > 0 && linkedFiles === 0
                ? t("Folder linked")
                : t("Linked {{count}} items", { count: total }),
            detail: t("Your files stay right where they are."),
          });
        })
        .catch((error) => {
          console.error("drop media failed", error);
          addToast({
            tone: "error",
            title: t("Could not link files"),
          });
        });
    },
    { allowInDialog: true },
  );

  function showHistory() {
    if (demo) {
      onDemoHistory?.();
      return;
    }
    // The game shows as a chip in the search box, so no search text.
    setHistoryQuery("");
    setHistoryGameKey(game.historyGameKey, game.name);
    setActiveView("history");
    onClose();
  }

  function selectTab(next: DetailsTab) {
    changeTab(next);
    tabRefs.current[next]?.focus();
  }

  function handleTabKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const index = tabs.findIndex(({ id }) => id === tab);
    const step = event.key === "ArrowRight" ? 1 : -1;
    selectTab(tabs[(index + step + tabs.length) % tabs.length].id);
  }

  const launchTitle = launcher.canReturnToGame
    ? t("Return to game")
    : launcher.hasActiveSession
      ? t("Already running")
      : launcher.launching
        ? t("Starting…")
        : launchBlocked
          ? t("Another game is starting")
          : launcher.launchLabel;

  const tabs: Array<{ id: DetailsTab; label: string; icon: LucideIcon }> = [
    { id: "general", label: t("General"), icon: Info },
    {
      id: "playthroughs",
      label: dialogsT("Playthroughs"),
      icon: BookOpen,
    },
    ...(gameAchievementSources.length
      ? [
          {
            id: "achievements" as const,
            label: t("Achievements"),
            icon: Trophy,
          },
        ]
      : []),
    { id: "howLongToBeat", label: t("How long to beat"), icon: Hourglass },
    // Tour sample cards don't link local media; real games always show Media.
    ...(visiting || (demo && !screenshots.all.length)
      ? []
      : [{ id: "screenshots" as const, label: t("Media"), icon: Film }]),
    {
      id: "files",
      label: mobileOnly ? t("Origin") : t("Files"),
      icon: mobileOnly ? Smartphone : FolderOpen,
    },
    // The second sample game of the guides has nothing to count.
    ...(demo && !sample
      ? []
      : [{ id: "counters" as const, label: t("Counters"), icon: Skull }]),
  ];

  const header = (
    // Only the artwork layer clips: the badge popover hangs below the header
    // and must be free to overlap the body.
    <div className="relative isolate z-10 shrink-0 border-b border-border bg-surface">
      {/* Artwork sits behind everything; the shade keeps the left half
          readable and the bottom fades into the panel so the tabs read. */}
      <div aria-hidden className="absolute inset-0 overflow-hidden">
        {/* The blurred cover: placeholder while the art loads, backdrop of a
            game without art. */}
        {coverUrl ? (
          <GameCover
            src={coverUrl}
            alt=""
            loading="eager"
            data-no-shimmer
            className="hero-backdrop absolute inset-0 h-full w-full scale-125 object-cover blur-3xl saturate-150"
          />
        ) : null}
        {artwork ? (
          <ArtImage
            key={artwork}
            src={artwork}
            srcSet={artSrcSet(artwork)}
            sizes="1024px"
            decoding="async"
            onError={() => markCoverUnavailable(artwork)}
            className="library-hero-art absolute inset-0 h-full w-full object-cover object-[72%_0%]"
          />
        ) : null}
        <div className="library-hero-shade absolute inset-0" />
        <div className="absolute inset-x-0 bottom-0 h-2/5 bg-gradient-to-t from-surface via-surface/70 to-transparent" />
      </div>

      <IconButton
        icon={X}
        aria-label={t("Close")}
        onClick={handleClose}
        className="absolute right-4 top-4 z-10 bg-bg/40 backdrop-blur"
      />

      <div className="game-details-heading relative grid gap-5 px-5 pt-5 sm:grid-cols-[150px_minmax(0,1fr)] sm:px-6 sm:pt-6">
        <div className="hidden sm:block">
          {coverUrl ? (
            // Always the larger art here: one image, opened deliberately.
            <GameCover
              src={coverUrl}
              highRes
              large
              alt=""
              className="aspect-[3/4] w-full rounded-lg object-cover shadow-card-hover ring-1 ring-white/10"
            />
          ) : (
            <div className="grid aspect-[3/4] w-full place-items-center rounded-lg border border-border bg-surface/80 text-xs text-text-faint backdrop-blur">
              {t("No cover")}
            </div>
          )}
        </div>

        <div className="flex min-w-0 flex-col">
          {/* Title on the left, your tier and IGDB's rating on the right:
              the tabs below get the whole width, so they never wrap. */}
          <div className="flex items-start gap-4 pr-12">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.22em] text-accent-ink">
                <Gamepad2 size={13} />
                {t("Game details")}
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-2">
                <h2
                  id="game-details-title"
                  className="break-words font-serif text-[32px] font-bold leading-[1.1] tracking-tight text-text drop-shadow-md"
                >
                  {game.name}
                </h2>
                <GameProvenanceBadges
                  sources={game.sources}
                  emulatorSources={game.emulatorSources}
                  approval={
                    game.emulatorApproval ??
                    communitySuggestionApproval({
                      suggestionId: game.communitySuggestionId,
                      verified: game.communitySuggestionVerified,
                      status: game.communitySuggestionStatus,
                    })
                  }
                  providers={importedProviders}
                  mobile={mobileOrigin(game)}
                  emulatorIds={game.emulatorIds}
                  unknownDurationProviders={importedProviders.filter(
                    (provider) =>
                      hasUnknownProviderPlaytime(game.libraryImports, provider),
                  )}
                />
              </div>
              {(releaseLabel || (!demo && !practice)) ? (
                <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-text-muted">
                  {releaseLabel ? (
                    <span className="flex items-center gap-2">
                      <CalendarDays size={15} />
                      {t("Released {{releaseLabel}}", { releaseLabel })}
                    </span>
                  ) : null}
                  {!demo && !practice ? (
                    <HeaderStatusPill game={gameRef} />
                  ) : null}
                </div>
              ) : null}
            </div>
            <div className="flex shrink-0 items-stretch gap-2">
              {!demo && !practice ? (
                <>
                  <FavoriteTile game={gameRef} />
                  <TierTile game={gameRef} />
                </>
              ) : null}
              {resolved?.rating !== undefined ? (
                <div
                  className="flex shrink-0 items-center gap-3 rounded-lg border border-border bg-surface/80 px-3 py-2 backdrop-blur"
                  title={t("IGDB user rating")}
                >
                  <div className="text-[11px] leading-tight text-text-muted">
                    IGDB
                    <br />
                    {t("Rating")}
                  </div>
                  <div className="font-mono text-2xl font-bold text-text">
                    {resolved.rating}
                  </div>
                </div>
              ) : null}
            </div>
          </div>

          {/* One line: in a narrow window the row scrolls sideways instead
              of breaking a tab's name over several lines. */}
          <div className="mt-auto pt-5">
            <div
              role="tablist"
              aria-label={t("Game details sections")}
              onKeyDown={handleTabKeyDown}
              className="flex gap-1 overflow-x-auto [scrollbar-width:none]"
            >
              <TabBumperHint button="LB" />
              {tabs.map(({ id, label, icon: Icon }) => {
                const selected = tab === id;
                return (
                  <button
                    key={id}
                    ref={(element) => {
                      tabRefs.current[id] = element;
                    }}
                    type="button"
                    role="tab"
                    id={`game-details-tab-${id}`}
                    aria-selected={selected}
                    data-autofocus={
                      selected &&
                      !(tab === "playthroughs" && localPlaythroughTarget?.editNote)
                        ? true
                        : undefined
                    }
                    aria-controls={`game-details-panel-${id}`}
                    data-tour={demo ? `demo-details-tab-${id}` : undefined}
                    tabIndex={selected ? 0 : -1}
                    onClick={() => changeTab(id)}
                    className={clsx(
                      "relative inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-t-lg px-4 py-2.5 text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/60",
                      selected
                        ? "bg-surface/80 text-accent-ink backdrop-blur after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:bg-accent"
                        : "text-text-muted hover:bg-surface/50 hover:text-text",
                    )}
                  >
                    <Icon size={15} />
                    {label}
                    {(id === "files" && !mobileOnly) ||
                    id === "screenshots" ||
                    (id === "playthroughs" && playthroughCount > 1) ? (
                      <span
                        className={clsx(
                          "font-mono text-[11px] tabular-nums",
                          selected ? "text-accent-ink/80" : "text-text-faint",
                        )}
                      >
                        {id === "files"
                          ? fileCount
                          : id === "screenshots"
                            ? screenshots.totalCount
                            : playthroughCount}
                      </span>
                    ) : null}
                  </button>
                );
              })}
              <TabBumperHint button="RB" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );

  const aboutBody =
    !game.igdbId && !sample ? (
      // Community entries added before suggestions carried an IGDB id - and
      // custom games - have no IGDB identity to look anything up with. Saying
      // so beats hiding the panel, which just looks like it failed.
      <p className="text-sm text-text-muted">
        {game.source === "custom"
          ? t(
              "You added this game yourself, so it isn't linked to the game database. “Open on IGDB” will search by name instead.",
            )
          : t(
              "This game is not linked to an IGDB entry yet, so there is nothing to show here. Open on IGDB searches by name instead.",
            )}
      </p>
    ) : details.status === "loading" ? (
      <div
        className="grid gap-2"
        role="status"
        aria-label={t("Loading details")}
      >
        <SkeletonBar className="h-3 w-full" />
        <SkeletonBar className="h-3 w-full" />
        <SkeletonBar className="h-3 w-2/3" />
      </div>
    ) : details.status === "offline" ? (
      <p className="flex items-center gap-2 text-sm text-text-muted">
        <WifiOff size={14} />
        {t("Details need a connection to the PlayCounter database.")}
      </p>
    ) : details.status === "error" ? (
      <p className="text-sm text-text-muted">
        {t(
          "Details could not be loaded right now. Your summary below comes from this PC and is unaffected.",
        )}
      </p>
    ) : resolved ? (
      <div className="grid gap-4">
        {resolved.summary ? (
          <div>
            {/* IGDB only has English descriptions. */}
            <p
              lang="en"
              className="whitespace-pre-line text-sm leading-6 text-text-muted"
            >
              {resolved.summary}
            </p>
            {appLanguage() !== "en" ? (
              <p className="mt-1 text-xs text-text-faint">
                {t("Only available in English")}
              </p>
            ) : null}
          </div>
        ) : (
          <p className="text-sm text-text-muted">
            {t("The database has no description for this game yet.")}
          </p>
        )}
        {(
          [
            [t("Genres"), resolved.genres.map(igdbTerm)],
            [t("Modes"), resolved.gameModes.map(igdbTerm)],
            [t("Platforms"), resolved.platforms],
          ] as const
        )
          .filter(([, values]) => values.length > 0)
          .map(([label, values]) => (
            <div key={label} className="flex flex-wrap items-center gap-2">
              <span className="w-20 shrink-0 text-[11px] font-medium uppercase tracking-wider text-text-faint">
                {label}
              </span>
              <Chips values={values} />
            </div>
          ))}
      </div>
    ) : (
      <p className="text-sm text-text-muted">
        {t("The database has no description for this game yet.")}
      </p>
    );

  const generalTab = (
    // minmax(0,1fr): the screenshot strip scrolls inside the dialog
    // instead of widening every panel to its full length.
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      {!demo && !practice && activeRunNote ? (
        <div className="journal-sticky flex flex-wrap items-center justify-between gap-3 px-4 py-3 pr-6">
          <button
            type="button"
            onClick={() =>
              openPlaythroughsTab({
                playthroughId: activeRunId,
                editNote: true,
              })
            }
            className="min-w-0 flex-1 rounded text-left transition hover:text-accent-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
          >
            <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-accent-ink">
              <Pin size={12} className="shrink-0 rotate-[22deg]" />
              <span className="truncate">{activeRunName}</span>
            </div>
            <p className="mt-1 line-clamp-2 whitespace-pre-wrap break-words text-sm text-text">
              {activeRunNote}
            </p>
          </button>
          <Button
            variant="secondary"
            icon={ArrowRight}
            onClick={() =>
              openPlaythroughsTab({ playthroughId: activeRunId })
            }
            className="shrink-0"
          >
            {dialogsT("Playthroughs")}
          </Button>
        </div>
      ) : null}
      <Panel
        title={t("About this game")}
        icon={Info}
        action={
          <SourceTag
            label={t("Source: IGDB")}
            onClick={() => void openOnIgdb()}
          />
        }
      >
        {aboutBody}
      </Panel>

      <Panel title={t("Your summary")} icon={Gamepad2}>
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
          <Figure
            icon={Clock3}
            label={t("Total playtime")}
            value={duration(game.totalSeconds)}
          />
          <Figure
            icon={Users}
            label={t("Sessions")}
            value={String(Math.max(game.sessionCount, stats.sessionCount))}
          />
          <Figure
            icon={CalendarDays}
            label={t("First played")}
            value={formatDate(stats.firstPlayedAt) ?? "-"}
          />
          <Figure
            icon={CalendarDays}
            label={t("Last played")}
            value={
              formatDate(lastPlayedAt) ??
              (hasPlayed ? t("Unknown") : t("Never"))
            }
          />
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          {launcher.canLaunch ? (
            // Same weight as the banner's Play: the one thing to do here.
            <Button
              variant="primary"
              icon={launcher.launching ? Loader2 : Play}
              disabled={
                launcher.launching ||
                (!launcher.canReturnToGame &&
                  (launcher.hasActiveSession || launchBlocked))
              }
              title={launchTitle}
              aria-label={
                launcher.canReturnToGame
                  ? `${t("Return to game")}: ${game.name}`
                  : `${launcher.launchLabel}: ${game.name}`
              }
              onClick={() =>
                void (launcher.canReturnToGame
                  ? launcher.returnToGame()
                  : launcher.launch())
              }
              className="library-hero-play h-12 rounded-lg px-7 text-[15px] font-semibold shadow-[0_8px_24px_rgb(var(--color-accent)/0.35)]"
            >
              {launcher.canReturnToGame
                ? t("Return to game")
                : launcher.hasActiveSession
                  ? t("Running")
                  : launcher.launching
                    ? t("Starting…")
                    : launcher.launchLabel}
            </Button>
          ) : launcher.canInstall ? (
            <Button
              variant="primary"
              icon={Download}
              aria-label={t("Install {{name}} in Steam", { name: game.name })}
              onClick={() => void launcher.install()}
              className="library-hero-play h-12 rounded-lg px-7 text-[15px] font-semibold shadow-[0_8px_24px_rgb(var(--color-accent)/0.35)]"
            >
              {t("Install in Steam")}
            </Button>
          ) : null}
          <Button
            icon={ExternalLink}
            onClick={() => void openOnIgdb()}
            className="h-12 rounded-lg px-5 font-normal"
          >
            {t("Open on IGDB")}
          </Button>
          {game.historyGameKey ? (
            <Button
              icon={BarChart3}
              onClick={showHistory}
              className="ml-auto h-12 rounded-lg px-5 font-normal"
            >
              {t("Show in History")}
            </Button>
          ) : null}
        </div>
      </Panel>

      <ScreenshotStrip
        shots={screenshots}
        gameName={game.name}
        onShowAll={() => setTab("screenshots")}
      />

      {resolved &&
      (resolved.developers.length > 0 || resolved.publishers.length > 0) ? (
        <div className="flex flex-wrap items-center justify-center gap-x-8 gap-y-3 px-2 pt-1">
          {resolved.developers.length > 0 ? (
            <div className="flex items-center gap-3">
              <UserRound size={20} className="text-text-faint" />
              <div>
                <div className="text-xs text-text-faint">{t("Developer")}</div>
                <div className="text-sm text-text">
                  {resolved.developers.join(", ")}
                </div>
              </div>
            </div>
          ) : null}
          {resolved.developers.length > 0 && resolved.publishers.length > 0 ? (
            <div className="hidden h-8 w-px bg-border sm:block" />
          ) : null}
          {resolved.publishers.length > 0 ? (
            <div className="flex items-center gap-3">
              <Building2 size={20} className="text-text-faint" />
              <div>
                <div className="text-xs text-text-faint">{t("Publisher")}</div>
                <div className="text-sm text-text">
                  {resolved.publishers.join(", ")}
                </div>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );

  const filesTab = (
    <div className="grid gap-4">
      {offPcOnly ? null : (
        <Panel title={t("Known file matches")} icon={FolderOpen}>
          {game.exeNames.length === 0 && game.emulatorLabels.length === 0 ? (
            <p className="text-sm text-text-muted">
              {t(
                "No file names or emulator matches are saved for this game yet. PlayCounter can look for a match when you run the game.",
              )}
            </p>
          ) : (
            <div className="grid gap-2">
              <p className="text-sm text-text-muted">
                {t(
                  "These matches help PlayCounter recognize the game when it runs. They do not confirm that it is currently installed.",
                )}
              </p>
              {game.exeNames.map((exeName) => {
                const scoped = scopedByExe.get(exeName.toLowerCase()) ?? [];
                const target = launcher.launchTargets.find(
                  (entry) =>
                    entry.exeName.toLowerCase() === exeName.toLowerCase(),
                );
                const cached = exeCache.get(exeName.toLowerCase());
                const facts = gameFiles.find(
                  (file) => file.exeName === exeName,
                );
                const nameLink =
                  cached?.state === "matched" && ownsLink(cached)
                    ? cached
                    : undefined;
                // Who matched the file: IGDB, the community, or the user.
                const fileSource = fileMatchSource(nameLink ?? scoped[0] ?? {});
                // Only the user's own file can be removed, and not while a
                // suggestion for it waits for review.
                const removable = (
                  link: Parameters<typeof canCancelCommunitySuggestion>[0],
                ) =>
                  !demo &&
                  link.source === "custom" &&
                  !canCancelCommunitySuggestion(link);
                const removeButton = (ref: LocalLinkRef) => (
                  <Button
                    variant="ghost"
                    icon={Trash2}
                    disabled={launcher.hasActiveSession}
                    title={
                      launcher.hasActiveSession
                        ? t("Close the game first")
                        : t("Stop counting {{exeName}} for {{name}}", {
                            exeName,
                            name: game.name,
                          })
                    }
                    onClick={() => removeFile(ref, exeName)}
                    className="shrink-0 px-2 py-1 text-xs"
                  >
                    {t("Remove")}
                  </Button>
                );
                return (
                  <div
                    key={exeName}
                    className="rounded-lg border border-border bg-surface px-3 py-2.5"
                  >
                    <div className="flex items-center gap-2">
                      <ExeIcon
                        exePath={target?.path ?? null}
                        className="h-4 w-4 shrink-0"
                        fallback={
                          <Gamepad2
                            size={15}
                            className="shrink-0 text-text-faint"
                          />
                        }
                      />
                      <span className="min-w-0 truncate font-mono text-sm text-text">
                        {exeName}
                      </span>
                      <span className="ml-auto flex shrink-0 items-center gap-3">
                        <SourceBadge source={fileSource} variant="text" />
                        <span className="text-[11px] uppercase tracking-wider text-text-faint">
                          {scoped.length > 0
                            ? t("Matches in folder")
                            : t("Matches by name")}
                        </span>
                        {nameLink && removable(nameLink)
                          ? removeButton({
                              kind: "exe",
                              key: exeName.toLowerCase(),
                            })
                          : null}
                        {onReportFile && facts && canReportFile(facts) ? (
                          <Button
                            variant="ghost"
                            icon={Flag}
                            title={t(
                              "Report {{exeName}} as a wrong match for {{name}}",
                              { exeName, name: game.name },
                            )}
                            onClick={() => onReportFile(exeName)}
                            className="shrink-0 px-2 py-1 text-xs"
                          >
                            {t("Report")}
                          </Button>
                        ) : null}
                      </span>
                    </div>
                    {facts && !demo ? (
                      <div className="mt-1 text-xs text-text-muted">
                        {fileRunStatus(facts)}
                      </div>
                    ) : null}
                    {scoped.map((link) => {
                      const key = scopedExeLinkKey(
                        link.exeName,
                        link.pathPrefix,
                      );
                      return (
                        <div
                          key={link.pathPrefix}
                          className="mt-1.5 flex items-center gap-2"
                        >
                          <span className="min-w-0 flex-1 break-all text-xs text-text-faint">
                            {t("Tracking folder: {{pathPrefix}}", {
                              pathPrefix: link.pathPrefix,
                            })}
                          </span>
                          {key && removable(link)
                            ? removeButton({ kind: "scoped", key })
                            : null}
                        </div>
                      );
                    })}
                    {target ? (
                      <div className="mt-1.5 flex items-center gap-2">
                        <span className="min-w-0 flex-1 break-all text-xs text-text-muted">
                          {t("Saved launch path: {{path}}", {
                            path: target.path,
                          })}
                        </span>
                        <Button
                          icon={FolderOpen}
                          className="shrink-0 px-2 py-1 text-xs"
                          onClick={() => void revealPath(target.path)}
                        >
                          {t("Show")}
                        </Button>
                      </div>
                    ) : null}
                  </div>
                );
              })}
              {game.emulatorLabels.map((label, index) => (
                <div
                  key={`${label}-${index}`}
                  className="rounded-lg border border-border bg-surface px-3 py-2.5"
                >
                  <div className="flex items-center gap-2">
                    <Gamepad2 size={15} className="shrink-0 text-text-faint" />
                    <span className="text-sm text-text">{label}</span>
                    <span className="ml-auto text-[11px] uppercase tracking-wider text-text-faint">
                      {t("Emulator")}
                    </span>
                  </div>
                  {game.emulatorContentKeys[index] ? (
                    <div className="mt-1.5 break-all font-mono text-xs text-text-faint">
                      {game.emulatorContentKeys[index]}
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </Panel>
      )}

      {game.mobile || game.libraryImports.length > 0 ? (
        <Panel
          title={t("Where it came from")}
          icon={CalendarDays}
          action={
            onMoveToPlayCounter ? (
              <Button icon={MoveRight} onClick={onMoveToPlayCounter}>
                {t("Move to PlayCounter")}
              </Button>
            ) : undefined
          }
        >
          <div className="grid gap-3">
            {game.mobile ? (
              <div className="rounded-lg border border-border bg-surface px-3 py-2">
                <div className="flex items-center gap-2 text-sm font-semibold text-text">
                  <img
                    src={PLAYCOUNTER_MOBILE.iconUrl}
                    alt=""
                    className="h-[22px] w-[22px] shrink-0"
                  />
                  {PLAYCOUNTER_MOBILE.label}
                </div>
                {game.phoneSeconds ? (
                  <Row
                    label={t("Recorded on iPhone")}
                    value={duration(game.phoneSeconds)}
                  />
                ) : (
                  <p className="mt-1 text-xs text-text-muted">
                    {t("Marked as a mobile game")}
                  </p>
                )}
              </div>
            ) : null}
            {game.libraryImports.map((entry) => (
              <div
                key={`${entry.provider}:${entry.externalId}`}
                className="rounded-lg border border-border bg-surface px-3 py-2"
              >
                {/* The launcher's own mark, so the source is recognisable
                    before reading a word of it. */}
                <div className="flex items-center gap-2 border-b border-border pb-2">
                  <ProviderBadge provider={entry.provider} variant="mark" />
                  <span className="text-sm font-semibold text-text">
                    {PROVIDER_LABEL[entry.provider]}
                  </span>
                </div>
                <div className="divide-y divide-border">
                  <Row
                    label={providerIdLabels()[entry.provider]}
                    value={
                      <span className="font-mono">{entry.externalId}</span>
                    }
                  />
                  <Row
                    label={t("{{provider}} playtime", {
                      provider: PROVIDER_LABEL[entry.provider],
                    })}
                    value={
                      entry.entry.providerSeconds === null ? (
                        entry.provider === "battlenet" ? (
                          t("Not available")
                        ) : (
                          t("Not reported")
                        )
                      ) : (
                        <span className="flex items-center justify-end gap-2">
                          {duration(entry.entry.providerSeconds)}
                          {/* No account line before accounts were known:
                              Remove sits here (D4). */}
                          {!entry.entry.accounts &&
                          entry.entry.providerSeconds > 0
                            ? removeAccountButton(
                                t("Remove {{launcher}} from {{name}}", {
                                  launcher: PROVIDER_LABEL[entry.provider],
                                  name: game.name,
                                }),
                                () =>
                                  askRemoval(
                                    entry,
                                    accountReadings(entry.entry)[0],
                                  ),
                              )
                            : null}
                        </span>
                      )
                    }
                  />
                  {/* The total above is the sum of its accounts' hours. */}
                  {entry.entry.accounts?.map((reading) => (
                    <Row
                      key={reading.key}
                      nested
                      label={accountLabel(reading)}
                      value={
                        reading.seconds === null ? (
                          t("Not reported")
                        ) : (
                          <span className="flex items-center justify-end gap-2">
                            {duration(reading.seconds)}
                            {reading.seconds > 0
                              ? removeAccountButton(
                                  t("Remove {{account}} from {{name}}", {
                                    account: accountLabel(reading),
                                    name: game.name,
                                  }),
                                  () => askRemoval(entry, reading),
                                )
                              : null}
                          </span>
                        )
                      }
                    />
                  ))}
                  <Row
                    label={t("Imported")}
                    value={formatDate(entry.entry.importedAt) ?? t("Unknown")}
                  />
                  {/* A PlayStation copy is never installed on this PC. */}
                  {playsOnConsole(entry.provider) ? null : (
                    <Row
                      label={t("Installed here")}
                      value={entry.installed ? t("Yes") : t("No")}
                    />
                  )}
                  {entry.install?.installPath ? (
                    <Row
                      label={t("Install folder")}
                      value={
                        <span className="font-mono text-xs">
                          {entry.install.installPath}
                        </span>
                      }
                    />
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        </Panel>
      ) : null}
    </div>
  );

  const removalDialog = removal ? (
    <Modal
      size="sm"
      labelId="remove-launcher-account-title"
      title={
        removal.kind === "account"
          ? t("Remove {{account}} from {{name}}?", {
              account: removal.account,
              name: game.name,
            })
          : removal.kind === "launcher"
            ? t("Remove {{launcher}} from {{name}}?", {
                launcher: PROVIDER_LABEL[removal.provider],
                name: game.name,
              })
            : t("Remove {{name}} from My Games?", { name: game.name })
      }
      icon={Trash2}
      onClose={() => setRemoval(null)}
      footer={
        <div className="flex justify-end gap-2">
          <Button onClick={() => setRemoval(null)}>{t("Cancel")}</Button>
          <Button variant="danger" onClick={() => confirmRemoval(removal)}>
            {t("Remove")}
          </Button>
        </div>
      }
    >
      <p className="text-sm text-text-muted">
        {removal.kind === "account"
          ? t(
              "{{duration}} from this account won't count toward {{name}} anymore. Import the account again anytime to restore it.",
              { duration: duration(removal.seconds), name: game.name },
            )
          : removal.kind === "launcher"
            ? t(
                "Playtime, achievements, and launching from {{launcher}} will be removed from {{name}}. Import the account again to restore them.",
                {
                  launcher: PROVIDER_LABEL[removal.provider],
                  name: game.name,
                },
              )
            : t(
                "{{name}} was only imported from this {{launcher}} account and has no tracked playtime in PlayCounter. Import the account again to bring it back.",
                {
                  name: game.name,
                  launcher: PROVIDER_LABEL[removal.provider],
                },
              )}
      </p>
    </Modal>
  ) : null;

  return (
    <Modal
      dataTour={
        demo ? "demo-game-details" : practice ? "demo-journal" : undefined
      }
      backdropDataTour={practice || demo ? "demo-library-modal" : undefined}
      className="game-details-dialog max-w-6xl"
      // As tall as the tab shown (90vh at most, then it scrolls), with its
      // top edge fixed: switching tabs or a tab loading only moves the bottom.
      anchor="top"
      size="xl"
      labelId="game-details-title"
      title={game.name}
      header={header}
      onClose={handleClose}
    >
      <div
        role="tabpanel"
        id={`game-details-panel-${tab}`}
        aria-labelledby={`game-details-tab-${tab}`}
        data-tour={demo ? `demo-details-panel-${tab}` : undefined}
      >
        {tab === "general" ? (
          generalTab
        ) : tab === "playthroughs" ? (
          <GamePlaythroughsTab
            game={gameRef}
            target={localPlaythroughTarget}
            artwork={artwork ?? coverUrl}
            readyDetails={resolved}
            demo={demo}
            onCloseDialog={handleClose}
            onDemoHistory={onDemoHistory}
          />
        ) : tab === "howLongToBeat" ? (
          <HowLongToBeatTab
            game={game}
            details={details}
            sessions={sessions}
            demo={demo}
            onOpenIgdb={() => void openOnIgdb()}
          />
        ) : tab === "screenshots" && !visiting ? (
          <GameScreenshotsTab
            shots={screenshots}
            gameKey={mediaGameKey}
            gameName={game.name}
            demo={demo}
          />
        ) : tab === "files" ? (
          filesTab
        ) : tab === "counters" ? (
          sample ? (
            // The sample's counters live in a library of their own.
            <PersonalLibraryContext.Provider
              key={sampleResetToken}
              value={tourCounters().store}
            >
              <GameCountersTab game={game} />
            </PersonalLibraryContext.Provider>
          ) : (
            <GameCountersTab game={game} />
          )
        ) : (
          <GameAchievementsTab sources={gameAchievementSources} />
        )}
      </div>
      {removalDialog}
      {draggedMedia ? (
        <MediaDropOverlay gameName={game.name} paths={draggedMedia} />
      ) : null}
    </Modal>
  );
}
