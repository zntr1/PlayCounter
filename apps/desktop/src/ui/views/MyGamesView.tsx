import { LIBRARY_PROVIDER_LABELS } from "@playcounter/shared";
import {
  CustomizeSection,
  LibraryCardControls,
  LibraryLayoutControls,
  OptionRow,
} from "../LibraryAppearanceControls";
import { PlayCounterAnimatedIcon } from "../../brand/PlayCounterAnimatedIcon";
import {
  PersonalLibraryContext,
  useLibraryPractice,
  usePersonalLibraryState,
} from "../PersonalLibraryContext";
import {
  publishLibraryHeroArt,
  publishLibrarySources,
  useLibrarySources,
} from "../librarySources";
import { GameBanner } from "../GameBanner";
import { useLibraryLaunchLock } from "../libraryLaunchLock";
import { ArtPickerDialog } from "../ArtPickerDialog";
import { pickedCover, pickedCoverKey, useCoverUrl } from "../../pickedCovers";
import { matchesFeaturedGame, pickFeaturedGame } from "./games/featuredGame";
import clsx from "clsx";
import {
  AlertTriangle,
  Ban,
  BookOpen,
  CalendarDays,
  Clipboard,
  Check,
  CheckSquare,
  ChevronsUp,
  Clock3,
  ClockPlus,
  Download,
  ExternalLink,
  EyeOff,
  Flag,
  FolderOpen,
  FolderSearch,
  Gamepad2,
  Grid2X2,
  Grid3X3,
  History,
  ImagePlus,
  Info,
  LayoutGrid,
  PanelTop,
  List,
  Loader2,
  MoreHorizontal,
  MoveRight,
  Palette,
  Pencil,
  Replace,
  Pin,
  PinOff,
  Play,
  Plus,
  RotateCcw,
  Search,
  Send,
  Settings2,
  SlidersHorizontal,
  Square,
  Timer,
  Trash2,
  Trophy,
  UsersRound,
  WifiOff,
  X,
} from "lucide-react";
import {
  Fragment,
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { Trans } from "react-i18next";
import {
  acceptCommunityUpgrade,
  addManualSession,
  applyGameMatch,
  applyDatabaseGameToFolderLinks,
  applyLocalLinkGameMatch,
  applyKnownGameMatch,
  cancelCommunitySuggestion,
  changeCustomGameLocally,
  clearCustomGameCover,
  convertLocalSuggestionToCommunity,
  dismissCommunityUpgrade,
  doNotTrackGame,
  findGameMatches,
  forgetLaunchTarget,
  forgetManualLaunchTarget,
  forgetEmulatorLaunchTarget,
  confirmEmulatorLaunchCandidate,
  launchGame,
  launchEmulatorGame,
  convertToCustomGame,
  hydrateGameMetadata,
  markCommunitySuggestionRejected,
  renameCustomGame,
  revealGameExecutable,
  reportNegativeMatch,
  scanProcessesNow,
  sendSharedFileGame,
  chooseLaunchTarget,
  chooseEmulatorLaunchFile,
  linkKnownGameFiles,
  linkServerKnownFiles,
  persist,
  setGamePlaytime,
  startGameTimer,
  stopGameTimer,
  setCustomGameCover,
  setPickedBannerFile,
  setPickedCoverFile,
  suggestTrackedGameToCommunity,
  submitLocalLinkToCommunity,
  untrackGame,
  verifyLaunchTargetsThrottled,
  type GameAliasRef,
  rejectFileForGame,
} from "../../tracker";
import { sentForReviewDetail } from "../sharedFileReview";
import {
  canSuggestCustomGameToCommunity,
  fileMatchSource,
  canSwitchApprovedSuggestionToCommunity,
  createGameIdentityResolver,
  customHeroArtKey,
  findPendingCommunitySuggestionEntry,
  gameMetadataKey,
  resolvedCanonicalGameKey,
  useAppStore,
  useIsOffline,
  type ActiveSession,
  type ExeCacheEntry,
  type GameMetadata,
  type LaunchTarget,
  type PendingCommunitySuggestionTarget,
} from "../../store";
import { CommunitySuggestionForm } from "./DiscoveredView";
import { formatClock } from "./ActiveGameHero";
import { playedMs, playedSeconds } from "../../sessionTime";
import { matchesProcessPatternSet } from "../../ignoredProcessPatterns";
import { gameSecondsKeys } from "../../gameSeconds";
import { useCommunityGameCorrection } from "../useCommunityGameCorrection";
import {
  adjustmentSecondsFor,
  effectiveTotalSeconds,
} from "../../playtimeAdjustments";
import { recordedSecondsByGame } from "../../milestones";
import {
  launcherPlaytimes,
  providerFloorKey,
  providerFloorRecord,
  providerFloors,
  providerFloorsByKey,
  providerFloorsForProvider,
} from "../../library/playtimeFloor";
import { commitLibraryImports } from "../../library/commit";
import { notifyFolderIgnored } from "./folderIgnoredToast";
import { isGenericExeName } from "../../library/exeCandidates";
import { MoveToPlayCounterDialog } from "./games/MoveToPlayCounterDialog";
import { AddGameDialog } from "../AddGameDialog";
import { SuggestToCommunityDialog } from "../SuggestToCommunityDialog";
import { LibraryMatchOffer } from "../LibraryMatchOffer";
import { LevelUpAllDialog } from "../LevelUpAllDialog";
import { collectLevelUpOffers } from "../levelUpOffers";
import {
  dismissLibraryMatchOffer,
  dismissPlayCounterMatchOffer,
  useLibraryMatchOffers,
} from "../../library/matchOffers";
import { checkPlayCounterGameForMatches } from "../../library/knownGameFiles";
import {
  checkLibraryImportForMatches,
  type LibraryExecutableMatch,
} from "../../library/recheck";
import { forgetUninstalledLibraryInstalls } from "../../library/installRecheck";
import { hideToTrayWhenGameStarts } from "../../hideToTrayOnLaunch";
import {
  libraryLaunchErrorMessage,
  shouldForgetLibraryInstallOnLaunchError,
} from "../../library/launchErrors";
import {
  libraryEntryKey,
  type LibraryImportEntry,
  type LibraryInstallEntry,
  type PlayCounterLibraryEntry,
} from "../../library/types";
import { listLocalLinks, type LocalLink } from "../../localLinks";
import {
  GameMatchBadges,
  GameOriginBadges,
  GameProvenanceBadges,
  Panel,
  ProviderBadge,
  EmulatorBadge,
  SourceBadge,
  communitySuggestionApproval,
  formatDuration,
} from "../components";
import {
  Button,
  ContextMenu,
  ContextMenuSubmenu,
  ContextMenuItem,
  ContextMenuSeparator,
  IconButton,
  Input,
  Modal,
  useAnchoredMenu,
  useContextMenu,
  Select,
} from "../primitives";
import {
  initialMatchSelection,
  isSameGame,
  sortMatchCandidates,
} from "./matchCheckModel";
import { ReportWrongMatchDialog } from "../ReportWrongMatchDialog";
import { ignoreAppAsSoftware, SoftwareDialog } from "../SoftwareDialog";
import { notifyFileRemovedFromGame } from "../fileRemovedFromGameToast";
import { exeProductName, peekExeDetails } from "../exeDetails";
import { GameDetailsDialog, type DetailsTab } from "./games/GameDetailsDialog";
import {
  type GameDetailsRequest,
  useGameDetailsRequest,
} from "../openGameDetails";
import { achievementSources } from "./games/GameAchievementsTab";
import { isRejectedGameFile } from "../../rejectedGameFiles";
import { PickGameFileDialog } from "./games/GameFileList";
import {
  canCheckFile,
  canConvertFile,
  canReportFile,
  listGameFiles,
} from "./games/gameFiles";
import { GameCover } from "../GameCover";
import { localDateTimeValue } from "../dateTimeInput";
import { GameJournalBadges, GameJournalMenu } from "../GameJournalActions";
import {
  LibraryBulkActions,
  SelectableLibraryCard,
} from "../LibraryBulkActions";
import {
  librarySelectionKey,
  useLibrarySelection,
} from "../useLibrarySelection";
import { useGameJournal } from "../useGameJournal";
import { useLibrarySessionState } from "../useLibrarySessionState";
import {
  LibraryOrganizationToolbar,
  countShelfGames,
  matchesShelf,
  useLibraryJournalLookup,
} from "../LibraryOrganization";
import {
  useLibraryGameDrag,
  libraryGameDragSourceProps,
  type StartLibraryGameDrag,
} from "../libraryGameDrag";
import { LibraryGameDropHint } from "../LibraryGameDropHint";
import { useEscapeClearsSearch } from "../useEscapeClearsSearch";
import {
  defaultPlaythroughName,
  journalHiddenIn,
  matchesLibraryFilters,
  normalizeLibraryFilters,
  shelfHides,
  type LibraryFilters,
  type PersonalShelf,
} from "../../personalLibrary";
import { CancelCommunitySuggestionDialog } from "../CancelCommunitySuggestionDialog";
import type {
  ContributionStatus,
  Game,
  GameSource,
  IdentifierFlagReason,
  LibraryFeaturedGame,
  LibraryProviderId,
} from "@playcounter/shared";
import {
  TOUR_DEMO_GAME,
  TOUR_DEMO_EMULATOR,
  TOUR_GTA_GAME_ID,
  TOUR_SAMPLE_ART,
  sampleStageForStep,
  stepAsksForSampleEntry,
  tourSampleMatches,
  tourSessionsForGame,
} from "../tour/tourDemoGame";
import { emitTourEvent, tourDoneFlash, useTourDemo } from "../tour/TourUI";
import { findTour } from "../tour/tourDefinitions";
import { cn } from "../cn";
import { createLibraryTourStore } from "../tour/libraryTourStore";
import { TourSampleSearch } from "../tour/TourSampleSearch";
import { StatsPractice } from "../tour/TourStatsPractice";
import { GameJournalHost } from "../GameJournalDialog";
import {
  LAST_PLAYED_PROMOTION_DELAY_MS,
  compareMyGames,
  earliestAddedAt,
  mergeLastPlayedEvidence,
  shouldPromoteActiveGame,
  type MyGamesSortKey,
} from "../myGamesSort";
import {
  addedLabel,
  isShownAsNew,
  markLaunchedGameSeen,
  newGameKey,
  newRowGames,
  NOTHING_SEEN,
} from "../newGamesRow";
import { NewGamesRow } from "./games/NewGamesRow";
import {
  isTourDemoLibraryGame,
  type LibraryGameKind,
} from "../libraryGameKind";
import { CommunityLevelUpButton } from "../CommunityLevelUpButton";
import { LaunchKeyHint } from "./games/LaunchKeyHint";
import { DetailsKeyButton } from "./games/DetailsKeyButton";
import { controllerButtonName } from "../ControllerButtonGlyph";
import { CloseGameDialog } from "./games/CloseGameDialog";
import { CloseKeyHint } from "./games/CloseKeyHint";
import { useControllerKind } from "../../controllerKind";
import {
  findManualLaunchTarget,
  launchErrorDetail,
  launchErrorMessage,
  launchTargetsForGame,
} from "../../gameLaunch";
import {
  emulatorLaunchErrorMessage,
  resolveEmulatorLaunchTarget,
} from "../../emulatorLaunch";
import { adapterFor } from "../../emulators/registry";
import { isLaunchable, launchableEmulatorMappings } from "../../launchable";
import {
  emulatorMappingProvenance,
  emulatorSessionProvenance,
  type EmulatorMatchProvenance,
} from "../../emulators/provenance";
import { currentPlatform } from "../../platform";
import {
  CONTROLLER_DETAILS_EVENT,
  CONTROLLER_LIBRARY_VIEW_EVENT,
} from "../../controllerBridge";
import { nextControllerLibraryView } from "../../controllerInput";
import {
  hasUnknownProviderPlaytime,
  isConsoleOnlyGame,
  libraryProviders,
  trackingUnavailableMessage,
} from "../providerLibrary";
import { myGamesLayout } from "../myGamesLayout";
import {
  filterByLibraryTab,
  hasEmptyProviderTabs,
  resolveLibraryTab,
  visibleLibraryTabs,
} from "../libraryTabs";
import {
  libraryStatCards,
  libraryStatDefinitionsForKind,
  resolveLibraryStatCardIds,
  summarizeLibraryStats,
  toggleLibraryStatCardIds,
  type LibraryStatCard,
} from "../myGamesStats";
import {
  importableProviderTabs,
  isImportableProviderTabConfig,
  providerTabConfig,
  providerTabConfigs,
  type ImportableProviderTabConfig,
} from "../libraryProviderTabs";
import {
  COVER_GAP,
  coverGapStyle,
  type MyGamesCardSize,
} from "../myGamesPresentation";
import { useCoverGlow } from "../useCoverGlow";
import { useLibraryGridColumns } from "../useLibraryGridColumns";
import { useLibraryRenderWindow } from "../useLibraryRenderWindow";
import { libraryContextActions } from "../gameLibraryActions";
import { appLocale, formatNumericDate, getT } from "../../i18n";
import { useGameSortFacts } from "../../gameSortFacts";
import { nativeText } from "../../nativeText";

const t = getT("myGames");

type SortKey = MyGamesSortKey;
type ViewMode = MyGamesCardSize;

/** The library search: a game's name or the emulator it runs in. */
function matchesLibrarySearch(
  game: Pick<GameSummary, "name" | "emulatorLabels">,
  needle: string,
) {
  return (
    game.name.toLowerCase().includes(needle) ||
    game.emulatorLabels.some((label) => label.toLowerCase().includes(needle))
  );
}

function sortOptions(): Array<{ key: SortKey; label: string }> {
  return [
    { key: "recent", label: t("Last played") },
    { key: "added", label: t("Recently added") },
    { key: "playtime", label: t("Most played") },
    { key: "name", label: t("Name") },
    { key: "sessions", label: t("Sessions") },
    { key: "tier", label: t("Tier") },
    { key: "timeToBeat", label: t("Shortest main story") },
    { key: "rating", label: t("IGDB rating") },
  ];
}

/** The library's sort menu; the tier guide's practice library shows it too. */
export function MyGamesSortSelect({
  value,
  onChange,
  dataTour,
}: {
  value: SortKey;
  onChange: (key: SortKey) => void;
  dataTour?: string;
}) {
  return (
    <Select
      aria-label={t("Sort games")}
      data-tour={dataTour}
      value={value}
      onChange={(event) => onChange(event.target.value as SortKey)}
      className="h-9 rounded-lg !py-0 font-medium"
    >
      {sortOptions().map((option) => (
        <option key={option.key} value={option.key}>
          {t("Sort: {{label}}", { label: option.label })}
        </option>
      ))}
    </Select>
  );
}

const GTA_V_TOUR_COVER = "/tour/gta-v-cover.webp";
const DEMO_LAUNCH_MS = 2_500;
// One empty list, so a hidden New games row never changes identity.
const NO_NEW_GAMES: GameSummary[] = [];

export type GameSummary = {
  kind: LibraryGameKind;
  gameId: number;
  igdbId?: number;
  name: string;
  coverUrl: string;
  source: GameSource | null;
  sources: GameSource[];
  emulatorSources?: GameSource[];
  emulatorApproval?: EmulatorMatchProvenance["approval"];
  hasExplicitIdentifierSource?: boolean;
  aliases: GameAliasRef[];
  communitySuggestionId?: number;
  communitySuggestionVerified?: boolean;
  communitySuggestionStatus?: ContributionStatus;
  communitySuggestionNote?: string;
  communitySuggestionExeName?: string;
  communityUpgradeExeName?: string;
  communityUpgradeGameName?: string;
  totalSeconds: number;
  sessionSeconds: number;
  archivedSeconds: number;
  adjustmentSeconds: number;
  recordedSeconds: number;
  sessionCount: number;
  historyGameKey: string | null;
  lastPlayedAt: string;
  hasLastPlayedEvidence?: boolean;
  activeStartedAt?: string;
  /** A session runs right now (activeStartedAt waits 30 seconds). */
  playingNow?: boolean;
  addedAt?: string;
  exeNames: string[];
  /** Per file (lowercase): its last real run as this game on this PC. */
  exeLastRanAt?: Record<string, string>;
  /** Files (lowercase) running as this game right now. */
  exeRunningNow?: string[];
  emulatorLabels: string[];
  emulatorIds: string[];
  emulatorContentKeys: string[];
  libraryImports: Array<{
    provider: LibraryProviderId;
    externalId: string;
    installed: boolean;
    entry: LibraryImportEntry;
    install?: LibraryInstallEntry;
  }>;
  providerFloorSeconds: number;
  /** PlayCounter time since the launcher read, added on top of it. */
  trackedSinceImportSeconds?: number;
  /** Play can start it; see isLaunchable. Absent on tour sample games. */
  launchable?: boolean;
};

type PendingRemoval = {
  gameId: number;
  source: GameSource | null;
  name: string;
  sessionCount: number;
  aliases: GameAliasRef[];
  libraryImports: GameSummary["libraryImports"];
} | null;

type PendingStopTracking = {
  gameId: number;
  source: GameSource;
  name: string;
  exeNames: string[];
  emulatorLabels: string[];
  sessionCount: number;
  aliases: GameAliasRef[];
} | null;

// The sample of the guides: found by its game file and matched by the
// community, like a game PlayCounter picked up by itself. In every guide, so
// its menu has what such a real card's menu has.
function makeTourDemoGame(
  addedSeconds: number,
  addedSessions: number,
  showSourceBadges: boolean,
  adjustmentSeconds = 0,
  /** The "Custom games" guide: a game file the player named, so its menu has
   *  Change Game…, Suggest to Community and Check for Matches. */
  custom = false,
): GameSummary {
  const totalSeconds = 7_200 + addedSeconds;
  return {
    kind: "tour-demo",
    gameId: TOUR_DEMO_GAME.gameId,
    name: TOUR_DEMO_GAME.name,
    coverUrl: TOUR_DEMO_GAME.coverUrl,
    source: custom ? "custom" : "community",
    sources: custom
      ? ["custom"]
      : showSourceBadges
        ? ["community", "igdb", "custom"]
        : ["community"],
    aliases: [],
    totalSeconds: totalSeconds + adjustmentSeconds,
    sessionSeconds: totalSeconds,
    archivedSeconds: 0,
    adjustmentSeconds,
    recordedSeconds: totalSeconds,
    sessionCount: 3 + addedSessions,
    historyGameKey: null,
    lastPlayedAt: new Date().toISOString(),
    exeNames: [TOUR_DEMO_GAME.exeName],
    emulatorLabels: [],
    emulatorIds: [],
    emulatorContentKeys: [],
    libraryImports: [],
    providerFloorSeconds: 0,
  };
}

export function makeCoreTourDemoGames(): GameSummary[] {
  const now = Date.now();
  return [
    {
      kind: "tour-demo",
      gameId: TOUR_DEMO_GAME.gameId,
      name: TOUR_DEMO_GAME.name,
      coverUrl: TOUR_DEMO_GAME.coverUrl,
      source: "community",
      sources: ["community"],
      aliases: [],
      totalSeconds: 894_720,
      sessionSeconds: 894_720,
      archivedSeconds: 0,
      adjustmentSeconds: 0,
      recordedSeconds: 894_720,
      sessionCount: 127,
      historyGameKey: null,
      lastPlayedAt: new Date(now - 3_600_000).toISOString(),
      exeNames: [TOUR_DEMO_GAME.exeName],
      emulatorLabels: [],
      emulatorIds: [],
      emulatorContentKeys: [],
      libraryImports: [],
      providerFloorSeconds: 0,
    },
    {
      kind: "tour-demo",
      gameId: TOUR_GTA_GAME_ID,
      name: "Grand Theft Auto V",
      coverUrl: GTA_V_TOUR_COVER,
      source: "igdb",
      sources: ["igdb"],
      aliases: [],
      totalSeconds: 310_320,
      sessionSeconds: 310_320,
      archivedSeconds: 0,
      adjustmentSeconds: 0,
      recordedSeconds: 310_320,
      sessionCount: 46,
      historyGameKey: null,
      lastPlayedAt: new Date(now - 86_400_000).toISOString(),
      exeNames: ["GTA5.exe"],
      emulatorLabels: [],
      emulatorIds: [],
      emulatorContentKeys: [],
      libraryImports: [],
      providerFloorSeconds: 0,
    },
  ];
}

/** A sample card's own library: Favorites, Status, Tier, Shelves and the
 *  journal work on it like on a real card, and nothing reaches the player's. */
function createSampleLibrary(game: GameSummary) {
  const library = createLibraryTourStore(useAppStore.getState().settings);
  library.setState({ recentSessions: tourSessionsForGame(game) });
  return library;
}

/** Where a sample's game file would be: only shown, never opened. */
function sampleLaunchPath(game: GameSummary) {
  const exeName = game.exeNames[0];
  if (!exeName || game.emulatorIds.length > 0) return null;
  return game.gameId === TOUR_DEMO_GAME.gameId
    ? TOUR_DEMO_GAME.exePath
    : `C:\\Games\\${game.name}\\${exeName}`; // i18n-exempt: sample path
}

function matchedEntriesByGame(
  entries: ExeCacheEntry[],
  resolveIgdbId: ReturnType<typeof createGameIdentityResolver>,
) {
  const byGameId = new Map<string, ExeCacheEntry[]>();

  for (const entry of entries) {
    if (entry.state !== "matched" || !entry.gameId) continue;
    const key = resolvedCanonicalGameKey(
      {
        gameId: entry.gameId,
        source: entry.source,
        igdbId: entry.igdbId,
        gameName: entry.gameName,
        coverUrl: entry.coverUrl,
      },
      resolveIgdbId,
    );
    const grouped = byGameId.get(key) ?? [];
    grouped.push(entry);
    byGameId.set(key, grouped);
  }

  return byGameId;
}

function fallbackGameName(exeName: string) {
  return exeName.replace(/\.exe$/i, "");
}

function isDatabaseSource(source: GameSource | null | undefined) {
  return source === "igdb" || source === "community";
}

// Windows file names ignore case: cs2.exe and CS2.exe are one file, listed
// once. The spelling seen first stays; sessions come first, so it is the name
// the file ran as.
function hasExeName(exeNames: readonly string[], exeName: string) {
  const key = exeName.toLowerCase();
  return exeNames.some((name) => name.toLowerCase() === key);
}

function sourceRank(source: GameSource | null | undefined) {
  return source === "igdb" ? 0 : source === "community" ? 1 : 2;
}

function formatLastPlayed(value: string) {
  const date = new Date(value);
  return `${formatNumericDate(date)} ${date.toLocaleTimeString(appLocale(), {
    hour: "2-digit",
    minute: "2-digit",
  })}`;
}

function formatGameActivity(game: GameSummary) {
  return game.hasLastPlayedEvidence || game.sessionCount > 0
    ? t("Last played {{lastPlayed}}", {
        lastPlayed: formatLastPlayed(game.lastPlayedAt),
      })
    : t("Added {{lastPlayed}}", {
        lastPlayed: formatLastPlayed(game.lastPlayedAt),
      });
}

/* The summary used to be three big cards between the toolbar and the first
   row of covers, which pushed the games themselves below the fold. It is one
   chip beside the library's title now: the game count first, then whichever
   numbers the user picked, divided like a segmented control. My History is
   where these numbers are actually explored, so each segment only carries its
   long label as a tooltip. The count is the "Games" card itself: it keeps the
   first segment rather than repeating further down the row. */
function LibrarySummaryChip({
  countLabel,
  count,
  countTitle,
  showCount,
  cards,
  showDurationDays,
}: {
  countLabel: string;
  /** The number "games" agrees with. */
  count: number;
  countTitle: string;
  showCount: boolean;
  cards: readonly LibraryStatCard[];
  showDurationDays: boolean;
}) {
  const stats = cards.filter((card) => card.id !== "games");
  if (!showCount && stats.length === 0) return null;
  return (
    // Stretched segments keep the dividers aligned; a long custom summary
    // can wrap without pushing the toolbar outside its content column.
    <div className="flex min-h-7 max-w-full flex-wrap items-stretch divide-x divide-border/70 rounded-2xl border border-border/70 bg-surface text-xs">
      {showCount ? (
        <span
          title={countTitle}
          className="flex min-h-[26px] items-center gap-1 whitespace-nowrap px-2.5 text-text-muted"
        >
          <span className="font-mono font-semibold tabular-nums text-text">
            {countLabel}
          </span>
          {t("games", { count })}
        </span>
      ) : null}
      {stats.map((card) => (
        <span
          key={card.id}
          title={card.label}
          className="library-summary-stat flex min-h-[26px] items-center gap-1 whitespace-nowrap px-2.5 text-text-muted"
        >
          <span className="font-mono font-semibold tabular-nums text-text">
            {card.format === "duration"
              ? formatDuration(card.value, showDurationDays)
              : card.value}
          </span>
          {card.short}
        </span>
      ))}
    </div>
  );
}

function playButtonState(
  gameName: string,
  launching: boolean,
  hasActiveSession: boolean,
  launchBlocked: boolean,
) {
  if (launching) {
    return {
      ariaLabel: t("Starting {{gameName}}", { gameName }),
      title: t("Starting…"),
      disabled: true,
      loading: true,
    };
  }
  if (hasActiveSession) {
    return {
      ariaLabel: t("{{gameName}} is already running", { gameName }),
      title: t("Already running"),
      disabled: true,
      loading: false,
    };
  }
  if (launchBlocked) {
    return {
      ariaLabel: t(
        "Play {{gameName}} (unavailable, another game is starting)",
        { gameName },
      ),
      title: t("Another game is starting"),
      disabled: true,
      loading: false,
    };
  }
  return {
    ariaLabel: t("Play {{gameName}}", { gameName }),
    title: t("Play"),
    disabled: false,
    loading: false,
  };
}

function activeDurationSeconds(activeSession: ActiveSession) {
  return Math.round(
    playedMs(activeSession, Date.parse(activeSession.checkpointedAt)) / 1000,
  );
}

export function MyGamesView({
  renderContent = true,
  parked = false,
}: {
  renderContent?: boolean;
  // In the tray: drop the cards and banner but keep shelf, filters and tab.
  parked?: boolean;
}) {
  const [shelfSelection, setShelfSelection] = useState("all");
  const [libraryFilters, setLibraryFilters] = useState<LibraryFilters>({});
  const [filtersOpen, setFiltersOpen] = useState(false);
  const personalShelves = useAppStore((s) => s.personalShelves);
  const savePersonalShelf = useAppStore((s) => s.savePersonalShelf);
  const journalFor = useLibraryJournalLookup();
  const tourDemo = useTourDemo();
  const [demoPlaytime, setDemoPlaytime] = useState({
    addedSeconds: 0,
    addedSessions: 0,
    adjustmentSeconds: 0,
  });
  const [pendingRemoval, setPendingRemoval] = useState<PendingRemoval>(null);
  const [pendingStopTracking, setPendingStopTracking] =
    useState<PendingStopTracking>(null);
  const [pendingBulkMove, setPendingBulkMove] = useState<{
    games: GameSummary[];
    skippedCount: number;
  } | null>(null);
  const [addingGame, setAddingGame] = useState(false);
  // The "Add a game yourself" guide practises the dialog on bundled titles.
  // Its steps say whether the dialog is open, so a step reached from anywhere
  // finds it as it needs it.
  const addGameSample = tourDemo.active && tourDemo.tourId === "add-game";
  const addGameStep = useAppStore((state) =>
    state.activeTour?.tourId === "add-game"
      ? findTour("add-game")?.steps[state.activeTour.stepIndex]?.id
      : undefined,
  );
  useEffect(() => {
    if (addGameStep === undefined) return;
    setAddingGame(addGameStep === "search" || addGameStep === "result");
  }, [addGameStep]);
  const [levelingUp, setLevelingUp] = useState(false);
  const isOffline = useIsOffline();
  const query = useAppStore((state) => state.libraryQuery);
  const setQuery = useAppStore((state) => state.setLibraryQuery);
  const selectShelf = useCallback((id: string) => {
    setShelfSelection(id);
    const saved = useAppStore
      .getState()
      .personalShelves.find((s) => s.id === id)?.filters;
    const { source, search = "", ...filters } = saved ?? {};
    setLibraryFilters(filters);
    useAppStore.getState().setLibraryQuery(search);
    // Regular shelves narrow the current library. Only an explicitly saved
    // source filter should switch to another library.
    if (source) useAppStore.getState().setLibraryTab(source);
  }, []);
  const customizeMenu = useAnchoredMenu();
  const showHero = useAppStore(
    (state) => state.settings.libraryShowHero !== false,
  );
  const setMyGamesShowHero = useAppStore((state) => state.setMyGamesShowHero);
  const showNewRow = useAppStore(
    (state) => state.settings.libraryShowNewRow !== false,
  );
  const setMyGamesShowNewRow = useAppStore(
    (state) => state.setMyGamesShowNewRow,
  );
  const newRowCollapsed = useAppStore(
    (state) => state.settings.libraryNewRowCollapsed === true,
  );
  const setMyGamesNewRowCollapsed = useAppStore(
    (state) => state.setMyGamesNewRowCollapsed,
  );
  const newGamesSeenAt = useAppStore(
    (state) => state.settings.libraryNewGamesSeenAt ?? null,
  );
  const setMyGamesNewGamesSeenAt = useAppStore(
    (state) => state.setMyGamesNewGamesSeenAt,
  );
  const newGamesSeenOneByOne = useAppStore(
    (state) => state.settings.libraryNewGamesSeen ?? NOTHING_SEEN.seenGames,
  );
  const markNewGamesSeen = useAppStore((state) => state.markNewGamesSeen);
  const newGamesSeen = useMemo(
    () => ({ seenAt: newGamesSeenAt, seenGames: newGamesSeenOneByOne }),
    [newGamesSeenAt, newGamesSeenOneByOne],
  );
  const featuredSetting = useAppStore(
    (state) => state.settings.libraryFeaturedGame ?? null,
  );
  const setLibraryFeaturedGame = useAppStore(
    (state) => state.setLibraryFeaturedGame,
  );
  const [recentSortNow, setRecentSortNow] = useState(() => Date.now());
  const { launchingGameKey, acquireLaunchLock, releaseLaunchLock } =
    useLibraryLaunchLock();
  const {
    recentSessions: sessions,
    activeSessions,
    archivedGameSeconds,
    archivedConsoleSeconds,
  } = useLibrarySessionState();
  const libraryTab = useAppStore((state) => state.libraryTab);
  const setLibraryTab = useAppStore((state) => state.setLibraryTab);
  const setLibraryImportProvider = useAppStore(
    (state) => state.setLibraryImportProvider,
  );
  const setActiveView = useAppStore((state) => state.setActiveView);
  const playtimeAdjustments = useAppStore((state) => state.playtimeAdjustments);
  const exeCache = useAppStore((state) => state.exeCache);
  const scopedExeLinks = useAppStore((state) => state.scopedExeLinks);
  const rejectedGameFiles = useAppStore((state) => state.rejectedGameFiles);
  const libraryImports = useAppStore((state) => state.libraryImports);
  const playcounterLibrary = useAppStore((state) => state.playcounterLibrary);
  const libraryInstalls = useAppStore((state) => state.libraryInstalls);
  const hydratedGameMetadata = useAppStore((state) => state.gameMetadata);
  const emulatorMappings = useAppStore((state) => state.emulatorMappings);
  const launchTargets = useAppStore((state) => state.launchTargets);
  const manualLaunchTargets = useAppStore((state) => state.manualLaunchTargets);
  const emulatorAutoLaunchTargets = useAppStore(
    (state) => state.emulatorAutoLaunchTargets,
  );
  const emulatorManualLaunchTargets = useAppStore(
    (state) => state.emulatorManualLaunchTargets,
  );
  const showDurationDays = useAppStore(
    (state) => state.settings.showDurationDays,
  );
  const cardSize = useAppStore(
    (state) => state.settings.libraryCardSize ?? "grid",
  );
  const gridColumns = useAppStore(
    (state) => state.settings.libraryGridColumns ?? null,
  );
  const gridLayout = useLibraryGridColumns(
    cardSize,
    tourDemo.active ? 3 : gridColumns,
  );
  const sortKey = useAppStore(
    (state) => state.settings.librarySortKey ?? "recent",
  );
  const showOrigin = useAppStore(
    (state) => state.settings.libraryShowOriginBadges !== false,
  );
  const showMatch = useAppStore(
    (state) => state.settings.libraryShowMatchBadges !== false,
  );
  const showStatus = useAppStore(
    (state) => state.settings.libraryShowStatusBadges !== false,
  );
  const showNotes = useAppStore(
    (state) => state.settings.libraryShowNoteBadges !== false,
  );
  const showTiers = useAppStore(
    (state) => state.settings.libraryShowTierBadges !== false,
  );
  const showTrackingWarnings = useAppStore(
    (state) => state.settings.libraryShowTrackingWarnings !== false,
  );
  const setMyGamesCardSize = useAppStore((state) => state.setMyGamesCardSize);
  const setMyGamesGridColumns = useAppStore(
    (state) => state.setMyGamesGridColumns,
  );
  const setMyGamesSortKey = useAppStore((state) => state.setMyGamesSortKey);
  const setMyGamesShowOriginBadges = useAppStore(
    (state) => state.setMyGamesShowOriginBadges,
  );
  const setMyGamesShowMatchBadges = useAppStore(
    (state) => state.setMyGamesShowMatchBadges,
  );
  const setMyGamesShowStatusBadges = useAppStore(
    (state) => state.setMyGamesShowStatusBadges,
  );
  const setMyGamesShowNoteBadges = useAppStore(
    (state) => state.setMyGamesShowNoteBadges,
  );
  const setMyGamesShowTierBadges = useAppStore(
    (state) => state.setMyGamesShowTierBadges,
  );
  const setMyGamesShowTrackingWarnings = useAppStore(
    (state) => state.setMyGamesShowTrackingWarnings,
  );
  // The Covers view's own badge choices: off until turned on there.
  const coversShowOrigin = useAppStore(
    (state) => state.settings.libraryCoversShowOriginBadges === true,
  );
  const coversShowMatch = useAppStore(
    (state) => state.settings.libraryCoversShowMatchBadges === true,
  );
  const coversShowStatus = useAppStore(
    (state) => state.settings.libraryCoversShowStatusBadges === true,
  );
  const coversShowNotes = useAppStore(
    (state) => state.settings.libraryCoversShowNoteBadges === true,
  );
  const coversShowTiers = useAppStore(
    (state) => state.settings.libraryCoversShowTierBadges === true,
  );
  const setMyGamesCoversBadge = useAppStore(
    (state) => state.setMyGamesCoversBadge,
  );
  const coverSpotlight = useAppStore(
    (state) => state.settings.libraryCoverSpotlight === true,
  );
  const setMyGamesCoverSpotlight = useAppStore(
    (state) => state.setMyGamesCoverSpotlight,
  );
  const coverGap = useAppStore((state) => state.settings.libraryCoverGap);
  const setMyGamesCoverGap = useAppStore((state) => state.setMyGamesCoverGap);
  const showStatCards = useAppStore(
    (state) => state.settings.libraryShowStatCards !== false,
  );
  const showShelves = useAppStore(
    (state) => state.settings.libraryShowShelves !== false,
  );
  const setMyGamesShowShelves = useAppStore(
    (state) => state.setMyGamesShowShelves,
  );
  const selectedShelf = showShelves
    ? personalShelves.find((shelf) => shelf.id === shelfSelection)
    : undefined;
  const editShelfFilters = filtersOpen && Boolean(selectedShelf);
  const sourceBeforeFilterEdit = useRef(libraryTab);
  const changeFiltersOpen = useCallback(
    (open: boolean, saved = false) => {
      if (open)
        sourceBeforeFilterEdit.current = useAppStore.getState().libraryTab;
      if (!open && selectedShelf) {
        selectShelf(selectedShelf.id);
        const savedSource = useAppStore
          .getState()
          .personalShelves.find((shelf) => shelf.id === selectedShelf.id)
          ?.filters?.source;
        if (!saved && !savedSource)
          useAppStore.getState().setLibraryTab(sourceBeforeFilterEdit.current);
      }
      setFiltersOpen(open);
    },
    [selectedShelf, selectShelf],
  );
  // A search started outside My Games widens the library to every game: the
  // shelf, source and filters left over from last time would otherwise hide
  // the very results the search was after. The text itself is kept.
  const libraryScopeReset = useAppStore((state) => state.libraryScopeReset);
  const lastScopeReset = useRef(libraryScopeReset);
  useEffect(() => {
    if (libraryScopeReset === lastScopeReset.current) return;
    lastScopeReset.current = libraryScopeReset;
    setShelfSelection("all");
    setLibraryFilters({});
    setFiltersOpen(false);
  }, [libraryScopeReset]);
  const clearLibraryFilters = useCallback(() => {
    setLibraryFilters({});
    setQuery("");
    setLibraryTab("all");
  }, [setLibraryTab, setQuery]);
  const statCardSetting = useAppStore(
    (state) => state.settings.libraryStatCards,
  );
  const setMyGamesShowStatCards = useAppStore(
    (state) => state.setMyGamesShowStatCards,
  );
  const setMyGamesStatCards = useAppStore((state) => state.setMyGamesStatCards);
  const showProviderTabs = useAppStore(
    (state) => state.settings.libraryShowProviderTabs !== false,
  );
  const hideEmptyProviderTabs = useAppStore(
    (state) => state.settings.libraryHideEmptyProviderTabs === true,
  );
  const statCardIds = useMemo(
    () => resolveLibraryStatCardIds({ libraryStatCards: statCardSetting }),
    [statCardSetting],
  );
  // Guides point at the Standard card's buttons, so a guide shows those.
  const view: ViewMode =
    tourDemo.active && cardSize === "covers" ? "grid" : cardSize;
  const coverGlow = useCoverGlow(view === "covers");
  // Cards in the Covers view follow its own choices.
  const cardShowOrigin = view === "covers" ? coversShowOrigin : showOrigin;
  const cardShowMatch = view === "covers" ? coversShowMatch : showMatch;
  const gameLaunchingEnabled = useAppStore(
    (state) => state.settings.gameLaunchingEnabled === true,
  );
  const userIgnoredProcesses = useAppStore(
    (state) => state.userIgnoredProcesses,
  );
  const blacklist = useAppStore((state) => state.blacklist);
  const addToast = useAppStore((state) => state.addToast);
  const removeLibraryImport = useAppStore((state) => state.removeLibraryImport);
  const resolveIgdbId = useMemo(
    () =>
      createGameIdentityResolver(
        hydratedGameMetadata,
        exeCache,
        libraryImports,
      ),
    [exeCache, hydratedGameMetadata, libraryImports],
  );
  const providerFloorByGame = useMemo(
    () => providerFloorsByKey(providerFloors(libraryImports.values())),
    [libraryImports],
  );
  // Counted like the import snapshot, so time since the import is the same
  // on every screen.
  const recordedByGame = useMemo(
    () =>
      recordedSecondsByGame({
        sessions,
        archivedGameSeconds,
        archivedConsoleSeconds,
        resolveIgdbId,
      }),
    [archivedConsoleSeconds, archivedGameSeconds, resolveIgdbId, sessions],
  );
  const localLinks = useMemo(
    () => listLocalLinks(exeCache, scopedExeLinks),
    [exeCache, scopedExeLinks],
  );

  useEffect(() => {
    void hydrateGameMetadata(
      sessions.map((session) => ({
        gameId: session.gameId,
        source: session.source,
      })),
    );
  }, [sessions]);

  useEffect(() => {
    if (!renderContent) return;
    setDemoPlaytime({
      addedSeconds: 0,
      addedSessions: 0,
      adjustmentSeconds: 0,
    });
    setLibraryTab("all");
    // The sample sits under All games: no shelf chip of the player's stays
    // selected next to it.
    if (tourDemo.active) {
      setShelfSelection("all");
      setLibraryFilters({});
      setFiltersOpen(false);
    }
  }, [renderContent, tourDemo.active, tourDemo.resetToken]);

  // Hovering a card with Shift held shows its CardShiftPanel.
  useEffect(() => {
    const setShiftHeld = (held: boolean) => {
      document.body.classList.toggle("shift-held", held);
    };
    const syncFromKey = (event: KeyboardEvent) => setShiftHeld(event.shiftKey);
    const clearShift = () => setShiftHeld(false);
    window.addEventListener("keydown", syncFromKey);
    window.addEventListener("keyup", syncFromKey);
    window.addEventListener("blur", clearShift);
    return () => {
      window.removeEventListener("keydown", syncFromKey);
      window.removeEventListener("keyup", syncFromKey);
      window.removeEventListener("blur", clearShift);
      clearShift();
    };
  }, []);

  useEffect(() => {
    const toggleControllerCardSize = () => {
      setMyGamesCardSize(nextControllerLibraryView(cardSize));
      requestAnimationFrame(() => {
        document
          .querySelector<HTMLElement>('[data-controller-selected="true"]')
          ?.scrollIntoView({ block: "center", inline: "nearest" });
      });
    };
    window.addEventListener(
      CONTROLLER_LIBRARY_VIEW_EVENT,
      toggleControllerCardSize,
    );
    return () =>
      window.removeEventListener(
        CONTROLLER_LIBRARY_VIEW_EVENT,
        toggleControllerCardSize,
      );
  }, [cardSize, setMyGamesCardSize]);

  useEffect(() => {
    if (tourDemo.active || !gameLaunchingEnabled) return;
    void verifyLaunchTargetsThrottled("my-games");
  }, [gameLaunchingEnabled, tourDemo.active]);

  useEffect(() => {
    const nowMs = Date.now();
    const nextPromotionAt = activeSessions.reduce<number | null>(
      (nearest, session) => {
        const promotionAt =
          Date.parse(session.startedAt) + LAST_PLAYED_PROMOTION_DELAY_MS;
        if (!Number.isFinite(promotionAt) || promotionAt <= nowMs) {
          return nearest;
        }
        return nearest === null ? promotionAt : Math.min(nearest, promotionAt);
      },
      null,
    );
    if (nextPromotionAt === null) return;

    const timer = window.setTimeout(
      () => setRecentSortNow(Date.now()),
      Math.max(0, nextPromotionAt - nowMs) + 10,
    );
    return () => window.clearTimeout(timer);
  }, [activeSessions, recentSortNow]);

  // The quick add box reads the same places through myGamesKeys
  // (library/myGamesKeys.ts): a new place here goes there too.
  const ownGames = useMemo(() => {
    const ignoredExeNames = new Set([...userIgnoredProcesses, ...blacklist]);
    const isIgnored = (exeName: string) =>
      matchesProcessPatternSet(exeName, ignoredExeNames);
    // "It doesn't belong to <game>": its sessions stay in History, but the file
    // is no longer listed as the game's.
    const isRejectedFor = (summary: GameSummary, exeName: string) =>
      rejectedGameFiles.length > 0 &&
      [
        {
          gameId: summary.gameId,
          source: summary.source,
          igdbId: summary.igdbId,
        },
        ...summary.aliases,
      ].some((game) => isRejectedGameFile(rejectedGameFiles, exeName, game));
    const metadata = matchedEntriesByGame(
      [
        ...exeCache.values(),
        ...[...scopedExeLinks.values()].map<ExeCacheEntry>((link) => ({
          exeName: link.exeName,
          state: "matched",
          gameId: link.gameId,
          igdbId: link.igdbId,
          gameName: link.gameName,
          coverUrl: link.coverUrl,
          source: link.source,
          identifierSource: link.identifierSource,
          pendingCommunityGame: link.pendingCommunityGame,
          communitySuggestionId: link.communitySuggestionId,
          communitySuggestionVerified: link.communitySuggestionVerified,
          communitySuggestionStatus: link.communitySuggestionStatus,
          communitySuggestionNote: link.communitySuggestionNote,
          shareState: link.shareState,
          lastCheckedAt: link.setAt,
          addedAt: link.setAt,
        })),
      ].filter((entry) => !isIgnored(entry.exeName)),
      resolveIgdbId,
    );
    const summaries = new Map<string, GameSummary>();
    const summariesWithPlayEvidence = new Set<string>();

    const mergeEmulatorProvenance = (
      summary: GameSummary,
      provenance: EmulatorMatchProvenance,
    ) => {
      if (provenance.source) {
        summary.emulatorSources ??= [];
        if (!summary.emulatorSources.includes(provenance.source)) {
          summary.emulatorSources.push(provenance.source);
        }
      }
      summary.emulatorApproval ??= provenance.approval;
    };

    const addAlias = (
      summary: GameSummary,
      gameId: number,
      source: GameSource | null | undefined,
      identifierSource?: GameSource | null,
    ) => {
      const normalizedSource = source ?? null;
      if (
        !summary.aliases.some(
          (alias) =>
            alias.gameId === gameId && alias.source === normalizedSource,
        )
      ) {
        summary.aliases.push({ gameId, source: normalizedSource });
      }
      const badgeSource =
        identifierSource === undefined
          ? summary.hasExplicitIdentifierSource
            ? null
            : source
          : identifierSource;
      if (badgeSource && !summary.sources.includes(badgeSource)) {
        summary.sources.push(badgeSource);
        summary.sources.sort(
          (left, right) => sourceRank(left) - sourceRank(right),
        );
      }
      const primary = [...summary.aliases].sort(
        (left, right) => sourceRank(left.source) - sourceRank(right.source),
      )[0];
      if (primary) {
        summary.gameId = primary.gameId;
        summary.source = primary.source;
      }
    };

    const mergeEntry = (summary: GameSummary, entry: ExeCacheEntry) => {
      summary.addedAt = earliestAddedAt(summary.addedAt, entry.addedAt);
      if (entry.gameId !== undefined) {
        // A card with files is badged by who matched each file, never by the
        // metadata source its sessions would lend it. A file matched while
        // running has no identifierSource: its source is who matched it.
        if (!summary.hasExplicitIdentifierSource) {
          summary.sources = [];
          summary.hasExplicitIdentifierSource = true;
        }
        addAlias(
          summary,
          entry.gameId,
          entry.source,
          fileMatchSource(entry) ?? null,
        );
      }
      summary.igdbId ??= entry.igdbId;
      if (!hasExeName(summary.exeNames, entry.exeName)) {
        if (entry.source === summary.source)
          summary.exeNames.unshift(entry.exeName);
        else summary.exeNames.push(entry.exeName);
      }
      summary.communitySuggestionId ??= entry.communitySuggestionId;
      summary.communitySuggestionVerified ??= entry.communitySuggestionVerified;
      summary.communitySuggestionStatus ??= entry.communitySuggestionStatus;
      summary.communitySuggestionNote ??= entry.communitySuggestionNote;
      if (canSwitchApprovedSuggestionToCommunity(entry)) {
        summary.communitySuggestionExeName ??= entry.exeName;
      }
      if (entry.communityUpgradeGame) {
        summary.communityUpgradeExeName ??= entry.exeName;
        summary.communityUpgradeGameName ??= entry.communityUpgradeGame.name;
      }
    };

    const createSummary = (params: {
      gameId: number;
      igdbId?: number;
      name: string;
      coverUrl: string;
      source?: GameSource | null;
      lastPlayedAt: string;
      exeName: string;
      historyGameKey?: string | null;
    }): GameSummary => ({
      kind: "tracked",
      gameId: params.gameId,
      igdbId: params.igdbId,
      name: params.name,
      coverUrl: params.coverUrl,
      source: params.source ?? null,
      // Identity aliases and match badges are collected independently below.
      sources: [],
      aliases: [{ gameId: params.gameId, source: params.source ?? null }],
      totalSeconds: 0,
      sessionSeconds: 0,
      archivedSeconds: 0,
      adjustmentSeconds: 0,
      recordedSeconds: 0,
      sessionCount: 0,
      historyGameKey: params.historyGameKey ?? null,
      lastPlayedAt: params.lastPlayedAt,
      exeNames: params.exeName ? [params.exeName] : [],
      emulatorLabels: [],
      emulatorIds: [],
      emulatorContentKeys: [],
      libraryImports: [],
      providerFloorSeconds: 0,
    });

    for (const session of sessions) {
      if (isIgnored(session.exeName)) continue;
      // Sony's id of the copy (PPSA04609_00) stands where the file would: a
      // console session adds no file name and no file badge.
      const consoleSession = session.origin === "playstation";

      const hydratedMeta =
        session.source === "igdb" || session.source === "community"
          ? hydratedGameMetadata.get(
              gameMetadataKey({ id: session.gameId, source: session.source }),
            )
          : (hydratedGameMetadata.get(`igdb:${session.gameId}`) ??
            hydratedGameMetadata.get(`community:${session.gameId}`));
      const resolvedSource = session.source ?? hydratedMeta?.source ?? null;
      const resolvedIgdbId = resolveIgdbId(
        session.gameId,
        resolvedSource,
        session.gameName,
      );
      const igdbId =
        resolvedIgdbId === null
          ? undefined
          : (session.igdbId ??
            hydratedMeta?.igdbId ??
            resolvedIgdbId ??
            undefined);
      const summaryKey = resolvedCanonicalGameKey({
        gameId: session.gameId,
        source: resolvedSource,
        igdbId,
        gameName: session.gameName,
        coverUrl: session.coverUrl,
      });
      const gameEntries = metadata.get(summaryKey) ?? [];
      const gameMeta =
        gameEntries.find(
          (entry) =>
            entry.exeName.toLowerCase() === session.exeName.toLowerCase(),
        ) ?? gameEntries[0];
      let existing = summaries.get(summaryKey);
      const endedOrStartedAt = session.endedAt ?? session.startedAt;

      if (!existing) {
        existing = createSummary({
          gameId: session.gameId,
          igdbId,
          name:
            session.gameName ??
            gameMeta?.gameName ??
            hydratedMeta?.name ??
            fallbackGameName(session.exeName),
          coverUrl:
            session.coverUrl ??
            gameMeta?.coverUrl ??
            hydratedMeta?.coverUrl ??
            "",
          source: resolvedSource,
          lastPlayedAt: endedOrStartedAt,
          exeName: consoleSession ? "" : session.exeName,
          historyGameKey: summaryKey,
        });
        summaries.set(summaryKey, existing);
      }
      addAlias(
        existing,
        session.gameId,
        session.source,
        session.emulator || consoleSession ? null : undefined,
      );
      if (session.source !== resolvedSource) {
        addAlias(
          existing,
          session.gameId,
          resolvedSource,
          session.emulator || consoleSession ? null : undefined,
        );
      }
      for (const entry of gameEntries) mergeEntry(existing, entry);
      existing.addedAt = earliestAddedAt(existing.addedAt, session.startedAt);
      existing.sessionSeconds += session.durationSeconds ?? 0;
      existing.sessionCount += 1;
      // Proof a file ran here. A manual session only borrows a file name, and
      // an emulator session names the emulator, not a file of this game.
      if (
        session.origin !== "manual" &&
        session.origin !== "playstation" &&
        !session.emulator
      ) {
        const exeKey = session.exeName.toLowerCase();
        existing.exeLastRanAt ??= {};
        const previous = existing.exeLastRanAt[exeKey];
        if (
          previous === undefined ||
          Date.parse(endedOrStartedAt) > Date.parse(previous)
        ) {
          existing.exeLastRanAt[exeKey] = endedOrStartedAt;
        }
      }
      existing.historyGameKey = summaryKey;
      existing.communitySuggestionId ??=
        session.communitySuggestionId ?? gameMeta?.communitySuggestionId;
      existing.communitySuggestionVerified ??=
        session.communitySuggestionVerified ??
        gameMeta?.communitySuggestionVerified;
      existing.communitySuggestionStatus ??=
        session.communitySuggestionStatus ??
        gameMeta?.communitySuggestionStatus;
      existing.communitySuggestionNote ??=
        session.communitySuggestionNote ?? gameMeta?.communitySuggestionNote;
      if (
        canSwitchApprovedSuggestionToCommunity({
          source: session.source ?? gameMeta?.source,
          communitySuggestionId:
            session.communitySuggestionId ?? gameMeta?.communitySuggestionId,
          communitySuggestionVerified:
            session.communitySuggestionVerified ??
            gameMeta?.communitySuggestionVerified,
        })
      ) {
        existing.communitySuggestionExeName ??= session.exeName;
      }
      if (Date.parse(endedOrStartedAt) > Date.parse(existing.lastPlayedAt)) {
        existing.lastPlayedAt = endedOrStartedAt;
      }
      summariesWithPlayEvidence.add(summaryKey);
      if (!consoleSession && !hasExeName(existing.exeNames, session.exeName)) {
        existing.exeNames.push(session.exeName);
      }
      if (session.emulator) {
        mergeEmulatorProvenance(
          existing,
          emulatorSessionProvenance(
            session,
            emulatorMappings.get(session.emulator.contentKey),
          ),
        );
        const label = `${session.emulator.label} · ${session.emulator.display}`;
        if (!existing.emulatorLabels.includes(label)) {
          existing.emulatorLabels.push(label);
        }
        if (!existing.emulatorIds.includes(session.emulator.emulatorId)) {
          existing.emulatorIds.push(session.emulator.emulatorId);
        }
      }
    }

    const activeSecondsBySummary = new Map<GameSummary, number>();
    for (const activeSession of activeSessions) {
      if (isIgnored(activeSession.exeName)) continue;

      const activeSeconds = activeDurationSeconds(activeSession);
      const promoteForRecentSort = shouldPromoteActiveGame(
        activeSession.startedAt,
        recentSortNow,
      );
      const hydratedMeta =
        activeSession.source === "igdb" || activeSession.source === "community"
          ? hydratedGameMetadata.get(
              gameMetadataKey({
                id: activeSession.gameId,
                source: activeSession.source,
              }),
            )
          : (hydratedGameMetadata.get(`igdb:${activeSession.gameId}`) ??
            hydratedGameMetadata.get(`community:${activeSession.gameId}`));
      const resolvedSource =
        activeSession.source ?? hydratedMeta?.source ?? null;
      const resolvedIgdbId = resolveIgdbId(
        activeSession.gameId,
        resolvedSource,
        activeSession.gameName,
      );
      const igdbId =
        resolvedIgdbId === null
          ? undefined
          : (activeSession.igdbId ??
            hydratedMeta?.igdbId ??
            resolvedIgdbId ??
            undefined);
      const summaryKey = resolvedCanonicalGameKey({
        gameId: activeSession.gameId,
        source: resolvedSource,
        igdbId,
        gameName: activeSession.gameName,
        coverUrl: activeSession.coverUrl,
      });
      const gameEntries = metadata.get(summaryKey) ?? [];
      const previousLibraryTimestamp = gameEntries.reduce<string | null>(
        (latest, entry) =>
          latest === null ||
          Date.parse(entry.lastCheckedAt) > Date.parse(latest)
            ? entry.lastCheckedAt
            : latest,
        null,
      );
      let existing = summaries.get(summaryKey);

      if (!existing) {
        existing = createSummary({
          gameId: activeSession.gameId,
          igdbId,
          name: activeSession.gameName || hydratedMeta?.name || "",
          coverUrl: activeSession.coverUrl || hydratedMeta?.coverUrl || "",
          source: resolvedSource,
          lastPlayedAt:
            promoteForRecentSort || previousLibraryTimestamp === null
              ? activeSession.checkpointedAt
              : previousLibraryTimestamp,
          exeName: activeSession.console ? "" : activeSession.exeName,
        });
        summaries.set(summaryKey, existing);
      }
      // As for saved sessions: Sony's copy id is no file of the game.
      addAlias(
        existing,
        activeSession.gameId,
        activeSession.source,
        activeSession.emulator || activeSession.console ? null : undefined,
      );
      if (activeSession.source !== resolvedSource) {
        addAlias(
          existing,
          activeSession.gameId,
          resolvedSource,
          activeSession.emulator || activeSession.console ? null : undefined,
        );
      }
      for (const entry of gameEntries) {
        mergeEntry(existing, entry);
      }
      existing.addedAt = earliestAddedAt(
        existing.addedAt,
        activeSession.startedAt,
      );
      // Not new any more from the first second: it is being played.
      existing.playingNow = true;
      existing.sessionSeconds += activeSeconds;
      activeSecondsBySummary.set(
        existing,
        (activeSecondsBySummary.get(existing) ?? 0) + activeSeconds,
      );
      // A timer only borrows the file name; the file is not running.
      if (
        !activeSession.emulator &&
        !activeSession.timer &&
        !activeSession.console
      ) {
        existing.exeRunningNow ??= [];
        existing.exeRunningNow.push(activeSession.exeName.toLowerCase());
      }
      if (promoteForRecentSort) {
        existing.lastPlayedAt = activeSession.checkpointedAt;
        summariesWithPlayEvidence.add(summaryKey);
        if (
          existing.activeStartedAt === undefined ||
          Date.parse(activeSession.startedAt) >
            Date.parse(existing.activeStartedAt)
        ) {
          existing.activeStartedAt = activeSession.startedAt;
        }
      }
      existing.communitySuggestionId ??= activeSession.communitySuggestionId;
      existing.communitySuggestionVerified ??=
        activeSession.communitySuggestionVerified;
      existing.communitySuggestionStatus ??=
        activeSession.communitySuggestionStatus;
      existing.communitySuggestionNote ??=
        activeSession.communitySuggestionNote;
      if (canSwitchApprovedSuggestionToCommunity(activeSession)) {
        existing.communitySuggestionExeName ??= activeSession.exeName;
      }
      if (
        !activeSession.console &&
        !hasExeName(existing.exeNames, activeSession.exeName)
      ) {
        existing.exeNames.push(activeSession.exeName);
      }
      if (activeSession.emulator) {
        mergeEmulatorProvenance(
          existing,
          emulatorSessionProvenance(
            activeSession,
            emulatorMappings.get(activeSession.emulator.contentKey),
          ),
        );
        const label = `${activeSession.emulator.label} · ${activeSession.emulator.display}`;
        if (!existing.emulatorLabels.includes(label)) {
          existing.emulatorLabels.push(label);
        }
        if (!existing.emulatorIds.includes(activeSession.emulator.emulatorId)) {
          existing.emulatorIds.push(activeSession.emulator.emulatorId);
        }
      }
    }

    for (const [summaryKey, gameEntries] of metadata) {
      for (const gameMeta of gameEntries) {
        if (gameMeta.gameId === undefined) continue;
        let summary = summaries.get(summaryKey);
        if (!summary) {
          summary = createSummary({
            gameId: gameMeta.gameId,
            igdbId: gameMeta.igdbId,
            name: gameMeta.gameName ?? fallbackGameName(gameMeta.exeName),
            coverUrl: gameMeta.coverUrl ?? "",
            source: gameMeta.source,
            lastPlayedAt: gameMeta.lastCheckedAt,
            exeName: gameMeta.exeName,
          });
          summaries.set(summaryKey, summary);
        }
        mergeEntry(summary, gameMeta);
      }
    }

    for (const entry of playcounterLibrary.values()) {
      const summaryKey = `igdb#${entry.igdbId}`;
      let summary = summaries.get(summaryKey);
      if (!summary) {
        summary = createSummary({
          gameId: entry.gameId,
          igdbId: entry.igdbId,
          name: entry.name,
          coverUrl: entry.coverUrl,
          source: entry.source,
          lastPlayedAt: entry.lastPlayedAt ?? entry.addedAt,
          exeName: "",
          historyGameKey: summaryKey,
        });
        summaries.set(summaryKey, summary);
      }
      addAlias(summary, entry.gameId, entry.source, null);
      summary.addedAt = earliestAddedAt(summary.addedAt, entry.addedAt);
      for (const alias of entry.aliases ?? []) {
        addAlias(summary, alias.gameId, alias.source, null);
      }
      if (entry.lastPlayedAt) {
        summary.lastPlayedAt = mergeLastPlayedEvidence(
          summary.lastPlayedAt,
          entry.lastPlayedAt,
          summariesWithPlayEvidence.has(summaryKey),
        );
        summariesWithPlayEvidence.add(summaryKey);
      }
    }

    for (const entry of libraryImports.values()) {
      const summaryKey = `igdb#${entry.igdbId}`;
      let summary = summaries.get(summaryKey);
      if (!summary) {
        summary = createSummary({
          gameId: entry.gameId,
          igdbId: entry.igdbId,
          name: entry.name,
          coverUrl: entry.coverUrl,
          source: null,
          lastPlayedAt: entry.providerLastPlayedAt ?? entry.importedAt,
          exeName: entry.linkedExeNames[0] ?? "",
          historyGameKey: summaryKey,
        });
        summaries.set(summaryKey, summary);
      }
      summary.addedAt = earliestAddedAt(summary.addedAt, entry.importedAt);
      if (entry.providerLastPlayedAt) {
        summary.lastPlayedAt = mergeLastPlayedEvidence(
          summary.lastPlayedAt,
          entry.providerLastPlayedAt,
          summariesWithPlayEvidence.has(summaryKey),
        );
        summariesWithPlayEvidence.add(summaryKey);
      }
      if (
        !summary.aliases.some(
          (alias) =>
            alias.gameId === entry.gameId && alias.source === entry.source,
        )
      ) {
        summary.aliases.push({ gameId: entry.gameId, source: entry.source });
      }
      for (const source of entry.linkedExeSources) {
        addAlias(summary, entry.gameId, entry.source, source);
      }
      if (summary.source === null) {
        summary.gameId = entry.gameId;
        summary.source = entry.source;
      }
      summary.igdbId = entry.igdbId;
      summary.name ||= entry.name;
      summary.coverUrl ||= entry.coverUrl;
      for (const exeName of entry.linkedExeNames) {
        if (!hasExeName(summary.exeNames, exeName)) {
          summary.exeNames.push(exeName);
        }
      }
      if (
        !summary.libraryImports.some(
          (item) =>
            item.provider === entry.provider &&
            item.externalId === entry.externalId,
        )
      ) {
        const key = libraryEntryKey(entry.provider, entry.externalId);
        const install = libraryInstalls.get(key);
        summary.libraryImports.push({
          provider: entry.provider,
          externalId: entry.externalId,
          installed: Boolean(install),
          entry,
          install,
        });
      }
    }

    for (const mapping of emulatorMappings.values()) {
      if (
        mapping.decision !== "game" ||
        mapping.gameId === undefined ||
        !adapterFor(mapping.emulatorId)?.launch
      ) {
        continue;
      }
      const source = mapping.source ?? null;
      const summaryKey = resolvedCanonicalGameKey(
        {
          gameId: mapping.gameId,
          source,
          igdbId: mapping.igdbId,
          gameName: mapping.gameName,
          coverUrl: mapping.coverUrl,
        },
        resolveIgdbId,
      );
      let summary = summaries.get(summaryKey);
      if (!summary) {
        summary = createSummary({
          gameId: mapping.gameId,
          igdbId: mapping.igdbId,
          name: mapping.gameName ?? mapping.display,
          coverUrl: mapping.coverUrl ?? "",
          source,
          lastPlayedAt: mapping.lastSeenAt,
          exeName: "",
          historyGameKey: summaryKey,
        });
        summaries.set(summaryKey, summary);
      }
      addAlias(summary, mapping.gameId, source, null);
      summary.addedAt = earliestAddedAt(summary.addedAt, mapping.decidedAt);
      mergeEmulatorProvenance(summary, emulatorMappingProvenance(mapping));
      if (!summary.emulatorContentKeys.includes(mapping.contentKey)) {
        summary.emulatorContentKeys.push(mapping.contentKey);
      }
      if (!summary.emulatorIds.includes(mapping.emulatorId)) {
        summary.emulatorIds.push(mapping.emulatorId);
      }
      const label = `${mapping.label} · ${mapping.display}`;
      if (!summary.emulatorLabels.includes(label)) {
        summary.emulatorLabels.push(label);
      }
    }

    const consumedKeys = new Set<string>();
    for (const summary of summaries.values()) {
      if (rejectedGameFiles.length > 0) {
        summary.exeNames = summary.exeNames.filter(
          (exeName) => !isRejectedFor(summary, exeName),
        );
      }
      // Native/imported evidence can coexist with an emulator route for the
      // same game. Keep both; never add IGDB merely for the metadata namespace.
      const emulatorSources = summary.emulatorSources ?? [];
      summary.emulatorSources = emulatorSources.filter(
        (source) => !summary.sources.includes(source),
      );
      summary.sources = [
        ...new Set([...summary.sources, ...emulatorSources]),
      ].sort((left, right) => sourceRank(left) - sourceRank(right));
      const keys = gameSecondsKeys(summary.aliases).filter((key) => {
        if (consumedKeys.has(key)) return false;
        consumedKeys.add(key);
        return true;
      });
      summary.archivedSeconds = keys.reduce(
        (total, key) => total + Math.max(0, archivedGameSeconds[key] ?? 0),
        0,
      );
      summary.adjustmentSeconds = adjustmentSecondsFor(
        playtimeAdjustments,
        keys,
      );
      summary.recordedSeconds =
        summary.sessionSeconds + summary.archivedSeconds;
      const summaryKey = providerFloorKey(summary);
      summary.hasLastPlayedEvidence = summariesWithPlayEvidence.has(summaryKey);
      const providerFloor = providerFloorByGame[summaryKey];
      summary.providerFloorSeconds = providerFloor?.seconds ?? 0;
      summary.trackedSinceImportSeconds = recordedByGame.secondsSinceRead(
        providerFloor,
        activeSecondsBySummary.get(summary) ?? 0,
      );
      summary.totalSeconds = effectiveTotalSeconds(
        summary.recordedSeconds,
        summary.adjustmentSeconds,
        summary.providerFloorSeconds,
        summary.trackedSinceImportSeconds,
      );
      summary.launchable = isLaunchable(summary, {
        launchTargets,
        manualLaunchTargets,
        exeCache,
        scopedExeLinks,
        emulatorMappings,
        emulatorAutoLaunchTargets,
        emulatorManualLaunchTargets,
      });
    }

    return [...summaries.values()].sort((left, right) =>
      compareMyGames(left, right, "recent"),
    );
  }, [
    activeSessions,
    archivedGameSeconds,
    blacklist,
    exeCache,
    emulatorAutoLaunchTargets,
    emulatorManualLaunchTargets,
    emulatorMappings,
    hydratedGameMetadata,
    launchTargets,
    libraryImports,
    libraryInstalls,
    manualLaunchTargets,
    playcounterLibrary,
    playtimeAdjustments,
    providerFloorByGame,
    recentSortNow,
    recordedByGame,
    rejectedGameFiles,
    resolveIgdbId,
    scopedExeLinks,
    sessions,
    userIgnoredProcesses,
  ]);

  const demoGames = useMemo<GameSummary[]>(() => {
    if (!tourDemo.active) return [];
    if (tourDemo.tourId === "core") return makeCoreTourDemoGames();
    if (tourDemo.tourId === "emulators")
      return [
        {
          ...makeCoreTourDemoGames()[0],
          gameId: TOUR_DEMO_EMULATOR.gameId,
          name: TOUR_DEMO_EMULATOR.gameName,
          coverUrl: TOUR_DEMO_EMULATOR.coverUrl,
          source: "igdb",
          sources: ["igdb"],
          totalSeconds: 24000,
          sessionSeconds: 24000,
          recordedSeconds: 24000,
          sessionCount: 5,
          emulatorIds: ["dolphin"],
          emulatorLabels: ["Dolphin"],
          exeNames: ["dolphin.exe"],
        },
      ];
    return [
      makeTourDemoGame(
        demoPlaytime.addedSeconds,
        demoPlaytime.addedSessions,
        tourDemo.tourId === "source-badges",
        demoPlaytime.adjustmentSeconds,
        tourDemo.tourId === "custom-games",
      ),
    ];
  }, [demoPlaytime, tourDemo.active, tourDemo.tourId]);
  // While a guide shows its sample, My Games shows the sample only: the
  // grid, the numbers beside the title, the shelf chips and the sources.
  // The player's own games stay out of it, the running one included.
  const sampleOnly = tourDemo.active;
  const games = sampleOnly ? demoGames : ownGames;

  // Details opened outside the grid (Now Playing's "Counters", the banner).
  // Not on the game's card, which may not be built yet or is hidden by a
  // search, filter, tab or shelf: a copy of the card without the card
  // (detailsOnly) opens it, so it has every action the card's Details has.
  const detailsRequest = useGameDetailsRequest((state) => state.request);
  const [detailsHost, setDetailsHost] = useState<
    (GameDetailsRequest & { id: number; open: boolean }) | null
  >(null);
  useEffect(() => {
    if (!detailsRequest) return;
    // Taken once: coming back to My Games later doesn't open it again.
    useGameDetailsRequest.setState({ request: null });
    setDetailsHost((current) => ({
      ...detailsRequest,
      id: (current?.id ?? 0) + 1,
      open: true,
    }));
  }, [detailsRequest]);
  useEffect(() => {
    // Opened once. When the copy is built again (back from the tray, the
    // first visit to My Games), Details stays closed.
    if (detailsHost?.open) setDetailsHost({ ...detailsHost, open: false });
  }, [detailsHost]);
  const detailsGame = useMemo(
    () =>
      detailsHost
        ? ownGames.find((game) =>
            game.aliases.some(
              (alias) =>
                alias.gameId === detailsHost.gameId &&
                alias.source === detailsHost.source,
            ),
          )
        : undefined,
    [detailsHost, ownGames],
  );
  useEffect(() => {
    // Not in the library: nothing to open, and nothing to open later either.
    if (detailsHost && !detailsGame) setDetailsHost(null);
  }, [detailsHost, detailsGame]);

  const isCoreTourDemo = tourDemo.active && tourDemo.tourId === "core";
  const allLibraryGames = games;
  // Only shelves empty across the full library should preview every game.
  const allShelfCounts = useMemo(
    () => countShelfGames(games, journalFor, personalShelves),
    [games, journalFor, personalShelves],
  );
  // Apply shelf rules before the source selection so every badge describes
  // the games available in that source within the current view.
  const shelfGames = useMemo(() => {
    const savedFilterSelected = personalShelves.some(
      (s) => s.id === shelfSelection && s.filters,
    );
    // Filters stand in for the shelf's own membership while there is a filter
    // set to preview, and an empty shelf previews the whole library so the
    // drawer has something to narrow. Cleared back to "any" on a shelf that
    // holds games, they describe nothing: the shelf means its games again.
    const previewFilters =
      (savedFilterSelected || editShelfFilters) &&
      (Object.keys(normalizeLibraryFilters(libraryFilters)).length > 0 ||
        (allShelfCounts[shelfSelection] ?? 0) === 0);
    return games.filter((game) => {
      const journal = journalFor({ ...game, gameName: game.name });
      return (
        (previewFilters
          ? matchesShelf(game, journal, "all", personalShelves)
          : matchesShelf(game, journal, shelfSelection, personalShelves)) &&
        matchesLibraryFilters(game, journal, libraryFilters, recentSortNow)
      );
    });
  }, [
    games,
    journalFor,
    shelfSelection,
    personalShelves,
    editShelfFilters,
    libraryFilters,
    recentSortNow,
    allShelfCounts,
  ]);
  const libraryMatchOffers = useLibraryMatchOffers((state) => state.offers);
  const playcounterMatchOffers = useLibraryMatchOffers(
    (state) => state.playcounterOffers,
  );
  // Every Level up and Match found in the library, whatever tab is open.
  const levelUpOffers = useMemo(
    () =>
      collectLevelUpOffers(
        games,
        exeCache,
        libraryMatchOffers,
        playcounterMatchOffers,
      ),
    [games, exeCache, libraryMatchOffers, playcounterMatchOffers],
  );
  const matchingGames = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return needle
      ? shelfGames.filter((game) => matchesLibrarySearch(game, needle))
      : shelfGames;
  }, [query, shelfGames]);
  const platform = currentPlatform();
  const providerTabGames = useMemo(
    () =>
      providerTabConfigs().map((config) => ({
        config,
        games: filterByLibraryTab(games, config.id),
      })),
    [games],
  );
  const providerTabInputs = useMemo(
    () =>
      providerTabGames.map(({ config, games: providerGames }) => ({
        provider: config.id,
        label: config.label,
        importSupported:
          config.import.kind === "builtin" &&
          config.import.platforms.includes(platform),
        gameCount: providerGames.length,
      })),
    [platform, providerTabGames],
  );
  const unimportedGames = useMemo(
    () => filterByLibraryTab(games, "unimported"),
    [games],
  );
  const hasImportedGames = providerTabInputs.some(
    (provider) => provider.gameCount > 0,
  );
  // Tab visibility and import prompts still depend on the full library:
  // a shelf with no matches must not hide a source or imply it was never imported.
  const tabs = visibleLibraryTabs({
    showProviders: showProviderTabs,
    hideEmptyProviders: hideEmptyProviderTabs,
    allTabCount: allLibraryGames.length,
    unimportedGameCount: unimportedGames.length,
    providers: providerTabInputs,
  }).map((tab) => ({
    ...tab,
    count:
      tab.id === "all" && sampleOnly
        ? demoGames.length
        : filterByLibraryTab(matchingGames, tab.id).length,
  }));
  const activeLibraryTab = resolveLibraryTab(libraryTab, tabs);
  useEffect(() => {
    if (libraryTab !== activeLibraryTab) setLibraryTab(activeLibraryTab);
  }, [activeLibraryTab, libraryTab, setLibraryTab]);
  const activeTabDescriptor = tabs.find((tab) => tab.id === activeLibraryTab);
  const activeProviderConfig =
    activeTabDescriptor?.kind === "provider"
      ? providerTabConfig(activeTabDescriptor.id)
      : undefined;
  const activeImportableProviderConfig = isImportableProviderTabConfig(
    activeProviderConfig,
  )
    ? activeProviderConfig
    : undefined;
  const sourceGames = useMemo(() => {
    if (activeLibraryTab === "all") return games;
    if (activeLibraryTab === "unimported") return unimportedGames;
    return (
      providerTabGames.find((entry) => entry.config.id === activeLibraryTab)
        ?.games ?? []
    );
  }, [activeLibraryTab, games, providerTabGames, unimportedGames]);
  const shelfCounts = useMemo(
    () =>
      sourceGames === games
        ? allShelfCounts
        : countShelfGames(sourceGames, journalFor, personalShelves),
    [sourceGames, games, allShelfCounts, journalFor, personalShelves],
  );
  const tabGames = useMemo(
    () => filterByLibraryTab(shelfGames, activeLibraryTab),
    [shelfGames, activeLibraryTab],
  );
  const activeTabKind = activeTabDescriptor?.kind ?? "all";
  const statTabLabel =
    activeProviderConfig?.label ??
    (activeTabKind === "unimported" ? "PlayCounter" : t("All games"));
  const availableStatDefinitions = useMemo(
    () => libraryStatDefinitionsForKind(activeTabKind),
    [activeTabKind],
  );
  // The whole library's IGDB ids, as one string so the list keeps its
  // identity while the games only change their playtime.
  const sortFactsKey = useMemo(
    () =>
      [
        ...new Set(
          ownGames.flatMap((game) => (game.igdbId ? [game.igdbId] : [])),
        ),
      ]
        .sort((left, right) => left - right)
        .join(","),
    [ownGames],
  );
  const sortFactsIds = useMemo(
    () => (sortFactsKey ? sortFactsKey.split(",").map(Number) : []),
    [sortFactsKey],
  );
  const sortFacts = useGameSortFacts(
    sortFactsIds,
    !sampleOnly && (sortKey === "timeToBeat" || sortKey === "rating"),
  );
  const displayedGames = useMemo(() => {
    const sorted = filterByLibraryTab(matchingGames, activeLibraryTab);
    if (
      sortKey === "tier" ||
      sortKey === "timeToBeat" ||
      sortKey === "rating"
    ) {
      // Not on the game summary: the tier lives in the journal, the Main
      // story time and the rating in the loaded sort facts.
      return sorted
        .map((game) => {
          const facts = game.igdbId ? sortFacts.get(game.igdbId) : undefined;
          return {
            game,
            value: {
              ...game,
              tier:
                sortKey === "tier"
                  ? journalFor({ ...game, gameName: game.name }).tier
                  : undefined,
              mainStorySeconds: facts?.mainStorySeconds,
              rating: facts?.rating,
            },
          };
        })
        .sort((left, right) => compareMyGames(left.value, right.value, sortKey))
        .map((entry) => entry.game);
    }
    sorted.sort((left, right) => compareMyGames(left, right, sortKey));
    return sorted;
  }, [activeLibraryTab, matchingGames, sortKey, journalFor, sortFacts]);
  // Counted from what the library actually shows, search included, so the
  // numbers never contradict the count sitting right next to them.
  const statCards = useMemo(() => {
    if (!showStatCards || statCardIds.length === 0) return [];
    const metrics = summarizeLibraryStats(
      tourDemo.active ? demoGames : displayedGames,
      {
        provider: activeProviderConfig?.id,
        providerFloorSeconds: activeProviderConfig
          ? providerFloorRecord(
              providerFloorsForProvider(
                libraryImports.values(),
                activeProviderConfig.id,
              ),
            )
          : undefined,
        nowMs: recentSortNow,
      },
    );
    return libraryStatCards(statCardIds, metrics, {
      kind: activeTabKind,
      providerLabel: activeProviderConfig?.label,
    });
  }, [
    activeProviderConfig,
    activeTabKind,
    libraryImports,
    recentSortNow,
    showStatCards,
    statCardIds,
    displayedGames,
    demoGames,
    tourDemo.active,
  ]);
  const bulkSelection = useLibrarySelection(
    displayedGames,
    `${activeLibraryTab}\u0000${query}\u0000${shelfSelection}\u0000${JSON.stringify(libraryFilters)}\u0000${editShelfFilters}`,
    !tourDemo.active,
  );
  // Selection mode and the filter panel take Escape before the search does.
  const libraryVisible = useAppStore((state) => state.activeView === "games");
  const clearQuery = useCallback(() => setQuery(""), [setQuery]);
  useEscapeClearsSearch(
    Boolean(query) && libraryVisible && !bulkSelection.active && !filtersOpen,
    clearQuery,
  );
  const libraryDrag = useLibraryGameDrag(
    bulkSelection.selectedGames,
    bulkSelection.finish,
  );
  const selectedLauncherGames = useMemo(
    () =>
      displayedGames.filter(
        (game) =>
          bulkSelection.selected.has(librarySelectionKey(game)) &&
          game.libraryImports.length > 0,
      ),
    [displayedGames, bulkSelection.selected],
  );
  // The guide opens All games (see the effect above); on another source
  // there is no sample to show.
  const demoForTab = activeLibraryTab === "all" ? demoGames : [];
  const libraryGames = sampleOnly ? demoForTab : tabGames;
  const visibleGames = sampleOnly ? demoForTab : displayedGames;
  const layout = myGamesLayout({
    libraryGameCount: allLibraryGames.length,
    tabs,
    requestedTab: libraryTab,
    activeTabGameCount: sampleOnly ? demoForTab.length : sourceGames.length,
    visibleGameCount: visibleGames.length,
    importSupported: importableProviderTabs(platform).length > 0,
  });
  const hidesNew = personalShelves.some((shelf) => shelfHides(shelf, "new"));
  // The banner is always one of the player's games (hidden during a guide).
  const defaultFeatured = useMemo(
    () =>
      pickFeaturedGame(
        hidesNew
          ? ownGames.filter(
              (game) =>
                !journalHiddenIn(
                  journalFor({ ...game, gameName: game.name }),
                  personalShelves,
                  "new",
                ),
            )
          : ownGames,
        featuredSetting,
      ),
    [featuredSetting, ownGames, hidesNew, journalFor, personalShelves],
  );
  const featured = useMemo(() => {
    const shelfPin = selectedShelf?.featuredGame;
    const pinned = shelfPin
      ? ownGames.find((game) => matchesFeaturedGame(game, shelfPin))
      : undefined;
    return pinned ? { game: pinned, pinned: true } : defaultFeatured;
  }, [defaultFeatured, ownGames, selectedShelf?.featuredGame]);
  const shelfBannerPinned = Boolean(
    featured &&
    selectedShelf?.featuredGame &&
    matchesFeaturedGame(featured.game, selectedShelf.featuredGame),
  );
  const heroVisible =
    renderContent &&
    !parked &&
    showHero &&
    layout.panel !== "empty-library" &&
    featured !== null &&
    // The banner is the player's own; a sample's "Pin to banner" answers with
    // a sample result instead.
    !sampleOnly;
  // The New row holds the new games of what the list shows: tab, shelf and
  // filters. "Recently added" already puts them first, and search results
  // are short enough to show them (docs/new-games-row-plan.md).
  const newRowAllowed =
    renderContent &&
    !parked &&
    showNewRow &&
    !tourDemo.active &&
    sortKey !== "added" &&
    !query.trim();
  // Switched off or not shown: not even the check for new games runs.
  const newGames = useMemo(
    () =>
      newRowAllowed
        ? newRowGames(
            hidesNew
              ? displayedGames.filter(
                  (game) =>
                    !journalHiddenIn(
                      journalFor({ ...game, gameName: game.name }),
                      personalShelves,
                      "new",
                    ),
                )
              : displayedGames,
            Date.now(),
            newGamesSeen,
          )
        : NO_NEW_GAMES,
    [
      newRowAllowed,
      displayedGames,
      newGamesSeen,
      hidesNew,
      journalFor,
      personalShelves,
    ],
  );
  const newRowVisible = newRowAllowed && newGames.length > 0;
  // Under All games: how many games the open source, filters and search
  // would show if no shelf hid them, and which shelves those are.
  const hiddenHint = useMemo(() => {
    if (
      shelfSelection !== "all" ||
      tourDemo.active ||
      !personalShelves.some((shelf) => shelfHides(shelf, "all"))
    )
      return null;
    const needle = query.trim().toLowerCase();
    const shelfIds = new Set<string>();
    let count = 0;
    for (const game of filterByLibraryTab(games, activeLibraryTab)) {
      const journal = journalFor({ ...game, gameName: game.name });
      if (
        !journalHiddenIn(journal, personalShelves, "all") ||
        !matchesLibraryFilters(game, journal, libraryFilters, recentSortNow) ||
        (needle && !matchesLibrarySearch(game, needle))
      )
        continue;
      count += 1;
      for (const id of journal.shelfIds) shelfIds.add(id);
    }
    if (!count) return null;
    return {
      count,
      searching: Boolean(needle),
      shelves: personalShelves.filter(
        (shelf) => shelfIds.has(shelf.id) && shelfHides(shelf, "all"),
      ),
    };
  }, [
    activeLibraryTab,
    games,
    journalFor,
    libraryFilters,
    personalShelves,
    query,
    recentSortNow,
    shelfSelection,
    tourDemo.active,
  ]);
  useEffect(() => {
    publishLibrarySources({
      tabs,
      activeTab: activeLibraryTab,
      gameCount: sampleOnly ? demoGames.length : matchingGames.length,
      visible: layout.showTabs,
      canHideEmptySources:
        hasImportedGames && hasEmptyProviderTabs(providerTabInputs),
      heroVisible,
      heroArt: heroVisible ? useLibrarySources.getState().heroArt : null,
      featured: defaultFeatured,
      ready: true,
      nowArt: useLibrarySources.getState().nowArt,
    });
  });
  useEffect(
    () => () =>
      publishLibrarySources({
        ...useLibrarySources.getState(),
        heroVisible: false,
      }),
    [],
  );
  // Parking unmounts the cards and the scroll sentinel; leaving the tray
  // starts a fresh window whose observer watches the new sentinel.
  const renderWindowKey = `${activeLibraryTab}\u0000${query}\u0000${sortKey}\u0000${view}\u0000${shelfSelection}\u0000${JSON.stringify(libraryFilters)}\u0000${parked}`;
  const renderWindow = useLibraryRenderWindow(
    renderWindowKey,
    visibleGames.length,
  );
  const renderedGames = visibleGames.slice(0, renderWindow.limit);

  const demoNotice = useCallback(
    () =>
      addToast({
        tone: "info",
        title: t("Tutorial game"),
        detail: t("The sample exists only for this guide - nothing was saved."),
      }),
    [addToast],
  );
  const requestRemoval = useCallback(
    (game: GameSummary) => {
      if (isTourDemoLibraryGame(game)) {
        demoNotice();
        return;
      }
      setPendingRemoval({
        gameId: game.gameId,
        source: game.source,
        name: game.name,
        sessionCount: game.sessionCount,
        aliases: game.aliases,
        libraryImports: game.libraryImports,
      });
    },
    [demoNotice],
  );
  const requestStopTracking = useCallback((game: GameSummary) => {
    if (!game.source || isTourDemoLibraryGame(game)) return;
    setPendingStopTracking({
      gameId: game.gameId,
      source: game.source,
      name: game.name,
      exeNames: game.exeNames,
      emulatorLabels: game.emulatorLabels,
      sessionCount: game.sessionCount,
      aliases: game.aliases,
    });
  }, []);

  const detailsCard =
    detailsHost && detailsGame ? (
      <GameLibraryCard
        key={detailsHost.id}
        detailsOnly={{ tab: detailsHost.tab, open: detailsHost.open }}
        game={detailsGame}
        localLinks={localLinks}
        launchKey="details-host"
        launchBlocked={launchingGameKey !== null}
        onAcquireLaunch={acquireLaunchLock}
        onReleaseLaunch={releaseLaunchLock}
        showDurationDays={showDurationDays}
        showOrigin={cardShowOrigin}
        showMatch={cardShowMatch}
        showTrackingWarning={showTrackingWarnings}
        view={view}
        onRemove={requestRemoval}
        onStopTracking={detailsGame.source ? requestStopTracking : undefined}
        onDragGame={libraryDrag.start}
        selectionMode={false}
        selected={false}
        onToggleSelection={bulkSelection.toggleGame}
      />
    ) : null;

  // Other views can request the shared library data without mounting cards.
  // Once My Games has been opened, App keeps its content mounted as before,
  // except while the window is parked in the tray.
  if (parked) return null;
  // The banner on another page opens Details there.
  if (!renderContent) return detailsCard;

  return (
    <div ref={bulkSelection.rootRef} onKeyDown={bulkSelection.onKeyDown}>
      {tourDemo.active && tourDemo.tourId === "source-badges" ? (
        <div
          data-tour="demo-origin-examples"
          className="mb-4 grid gap-3 rounded-xl border border-border bg-surface p-4 text-sm"
        >
          <h3 className="font-semibold">
            {t("Badge examples: recognition and origin")}
          </h3>
          <div
            data-tour="demo-match-examples"
            className="flex flex-wrap items-center gap-3"
          >
            <span className="text-text-muted">{t("File match")}</span>
            <SourceBadge source="community" dataTour="demo-legend-community" />
            <SourceBadge source="igdb" dataTour="demo-legend-igdb" />
            {/* A custom match, as it is added, sent and approved. */}
            <span
              data-tour="demo-legend-custom"
              className="inline-flex flex-wrap items-center gap-3"
            >
              <SourceBadge source="custom" />
              <SourceBadge source="custom" approval="pending" />
              <SourceBadge source="custom" approval="approved" />
            </span>
          </div>
          <div
            data-tour="demo-launcher-examples"
            className="flex flex-wrap items-center gap-3"
          >
            <span className="text-text-muted">{t("Launcher origin")}</span>
            <ProviderBadge provider="steam" />
            <ProviderBadge provider="xbox" />
            <ProviderBadge provider="battlenet" />
            <ProviderBadge provider="epic" />
            <ProviderBadge provider="gog" />
            <ProviderBadge provider="playstation" />
            <ProviderBadge provider="nintendo" />
            <span className="text-text-muted">{t("Emulator")}</span>
            <EmulatorBadge emulatorId="dolphin" label="Dolphin" />
          </div>
          <p className="text-xs text-text-muted">
            {t(
              "An origin badge describes where a game came from. A file match explains how it was recognized. Neither alone proves a launch file is saved on this PC.",
            )}
          </p>
        </div>
      ) : null}
      <LibraryGameDropHint
        hint={libraryDrag.hint}
        onDismiss={libraryDrag.dismissHint}
      />
      {layout.panel === "empty-library" ? (
        <EmptyLibraryPanel
          platform={platform}
          onAddGame={() => setAddingGame(true)}
        />
      ) : (
        <>
          {heroVisible && featured ? (
            <GameBanner
              key={`${selectedShelf?.id ?? "all"}:${featured.game.source ?? "unknown"}:${featured.game.gameId}`}
              game={featured.game}
              pinned={selectedShelf ? shelfBannerPinned : featured.pinned}
              shelfName={selectedShelf?.name}
              onArtworkChange={publishLibraryHeroArt}
              launchKey="library-hero"
              launchBlocked={launchingGameKey !== null}
              onAcquireLaunch={acquireLaunchLock}
              onReleaseLaunch={releaseLaunchLock}
              onPin={() => {
                const featuredGame = {
                  gameId: featured.game.gameId,
                  source: featured.game.source,
                  igdbId: featured.game.igdbId,
                };
                if (selectedShelf)
                  savePersonalShelf({ ...selectedShelf, featuredGame });
                else setLibraryFeaturedGame(featuredGame);
              }}
              onUnpin={() => {
                if (selectedShelf)
                  savePersonalShelf({ ...selectedShelf, featuredGame: null });
                else setLibraryFeaturedGame(null);
              }}
              onHide={() => setMyGamesShowHero(false)}
            />
          ) : null}

          {newRowVisible ? (
            <NewGamesRow
              games={newGames}
              collapsed={newRowCollapsed}
              onCollapsedChange={setMyGamesNewRowCollapsed}
              onMarkAllSeen={() =>
                setMyGamesNewGamesSeenAt(new Date(Date.now()).toISOString())
              }
              onMarkSeen={(games) =>
                markNewGamesSeen(games.map((game) => newGameKey(game)))
              }
              onHide={() => {
                setMyGamesShowNewRow(false);
                addToast({
                  tone: "info",
                  title: t("New games row hidden"),
                  detail: t(
                    "Turn it back on in Customize, next to the view buttons.",
                  ),
                });
              }}
              renderCard={(game) => {
                const cardKey = `new:${
                  game.igdbId !== undefined
                    ? `igdb#${game.igdbId}`
                    : `${game.source ?? "unknown"}:${game.gameId}`
                }`;
                return (
                  <MemoizedGameLibraryCard
                    key={cardKey}
                    launchKey={cardKey}
                    launchBlocked={launchingGameKey !== null}
                    onAcquireLaunch={acquireLaunchLock}
                    onReleaseLaunch={releaseLaunchLock}
                    onDragGame={libraryDrag.start}
                    selectionMode={bulkSelection.active}
                    selected={bulkSelection.selected.has(
                      librarySelectionKey(game),
                    )}
                    onToggleSelection={bulkSelection.toggleGame}
                    game={game}
                    bannerShelf={selectedShelf}
                    localLinks={localLinks}
                    showDurationDays={showDurationDays}
                    showOrigin={showOrigin}
                    showMatch={showMatch}
                    showTrackingWarning={showTrackingWarnings}
                    view="grid"
                    compact
                    onMarkSeen={markNewGamesSeen}
                    onRemove={requestRemoval}
                    onStopTracking={
                      game.source ? requestStopTracking : undefined
                    }
                  />
                );
              }}
            />
          ) : null}

          <div className="grid gap-5">
            <div data-tour="games-toolbar" className="grid gap-3">
              <LibraryOrganizationToolbar
                showShelves={showShelves}
                selection={shelfSelection}
                onSelect={selectShelf}
                filters={libraryFilters}
                onFiltersChange={({ source, search, ...filters }) => {
                  setLibraryFilters(filters);
                  if (source !== undefined) setLibraryTab(source);
                  if (search !== undefined) setQuery(search);
                }}
                expanded={filtersOpen}
                onExpandedChange={changeFiltersOpen}
                onClearFilters={clearLibraryFilters}
                source={activeLibraryTab}
                query={query}
                counts={shelfCounts}
                leading={
                  <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
                    <h2 className="shrink-0 truncate text-[22px] font-bold tracking-tight text-text">
                      {activeProviderConfig
                        ? activeProviderConfig.headline
                        : activeTabKind === "unimported"
                          ? t("PlayCounter games")
                          : t("All games")}
                    </h2>
                    <LibrarySummaryChip
                      countLabel={
                        visibleGames.length === libraryGames.length
                          ? String(visibleGames.length)
                          : `${visibleGames.length} / ${libraryGames.length}`
                      }
                      count={libraryGames.length}
                      countTitle={
                        activeProviderConfig
                          ? t(
                              "{{visible}} of {{total}} tracked {{provider}} games",
                              {
                                visible: visibleGames.length,
                                total: libraryGames.length,
                                provider: activeProviderConfig.label,
                              },
                            )
                          : t("{{visible}} of {{total}} tracked games", {
                              visible: visibleGames.length,
                              total: libraryGames.length,
                            })
                      }
                      // Turning the whole summary off leaves the plain count:
                      // "Games" is a choice among the numbers, not a way to
                      // lose the count while the rest of the row is hidden.
                      showCount={
                        !showStatCards || statCardIds.includes("games")
                      }
                      cards={statCards}
                      showDurationDays={showDurationDays}
                    />
                    {/* The empty tab has its own big import callout; two
                        buttons for the same thing would only compete. */}
                    {layout.panel !== "provider-empty" &&
                    activeImportableProviderConfig?.import.platforms.includes(
                      platform,
                    ) ? (
                      <Button
                        variant="secondary"
                        icon={Download}
                        data-controller-item="view-link"
                        onClick={() => {
                          setLibraryImportProvider(
                            activeImportableProviderConfig.id,
                          );
                          setActiveView("import");
                        }}
                        className="h-8 shrink-0 rounded-lg px-2.5 text-[13px]"
                      >
                        {activeImportableProviderConfig.importCtaLabel}
                      </Button>
                    ) : null}
                    {levelUpOffers.length > 0 && !tourDemo.active ? (
                      <Button
                        variant="secondary"
                        icon={ChevronsUp}
                        data-controller-item="view-link"
                        title={t(
                          "Switch every game with an approved suggestion or a found match",
                        )}
                        onClick={() => setLevelingUp(true)}
                        className="h-8 shrink-0 rounded-lg px-2.5 text-[13px]"
                      >
                        {t("Level up all ({{count}})", {
                          count: levelUpOffers.length,
                        })}
                      </Button>
                    ) : null}
                    <Button
                      variant="secondary"
                      icon={Plus}
                      data-controller-item="view-link"
                      data-tour="demo-add-game-button"
                      disabled={
                        tourDemo.active
                          ? tourDemo.tourId !== "add-game"
                          : isOffline
                      }
                      title={
                        isOffline
                          ? t("Needs a connection")
                          : t("Add a game by name, with or without its .exe")
                      }
                      onClick={() => setAddingGame(true)}
                      className="h-8 shrink-0 rounded-lg px-2.5 text-[13px]"
                    >
                      {t("Add game")}
                    </Button>
                  </div>
                }
                selectionAction={
                  <Button
                    variant={bulkSelection.active ? "primary" : "secondary"}
                    icon={CheckSquare}
                    data-library-select=""
                    aria-label={t("Select games")}
                    aria-pressed={bulkSelection.active}
                    title={
                      bulkSelection.active
                        ? t("Exit selection mode (Esc)")
                        : t("Select games to set their status")
                    }
                    data-controller-item="library-option"
                    disabled={
                      tourDemo.active ||
                      (!displayedGames.length && !bulkSelection.active)
                    }
                    onClick={bulkSelection.toggleMode}
                    className="h-9 shrink-0"
                  >
                    {bulkSelection.active ? t("Selecting") : t("Select")}
                  </Button>
                }
                trailing={
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <MyGamesSortSelect
                      value={sortKey}
                      onChange={setMyGamesSortKey}
                    />
                    <div className="flex h-9 items-center gap-0.5 rounded-lg border border-border bg-surface p-0.5">
                      <button
                        type="button"
                        aria-label={t("Grid view")}
                        aria-pressed={view === "grid"}
                        title={t("Standard cards")}
                        onClick={() => setMyGamesCardSize("grid")}
                        className={clsx(
                          "grid h-full w-8 place-items-center rounded-md transition",
                          view === "grid"
                            ? "bg-accent text-accent-fg"
                            : "text-text-muted hover:bg-surface-hover hover:text-text",
                        )}
                      >
                        <LayoutGrid size={15} />
                      </button>
                      <button
                        type="button"
                        aria-label={t("Large card view")}
                        aria-pressed={view === "large"}
                        title={t("Large cards")}
                        onClick={() => setMyGamesCardSize("large")}
                        className={clsx(
                          "grid h-full w-8 place-items-center rounded-md transition",
                          view === "large"
                            ? "bg-accent text-accent-fg"
                            : "text-text-muted hover:bg-surface-hover hover:text-text",
                        )}
                      >
                        <Grid2X2 size={16} />
                      </button>
                      <button
                        type="button"
                        aria-label={t("Covers view")}
                        aria-pressed={view === "covers"}
                        title={t("Covers")}
                        onClick={() => setMyGamesCardSize("covers")}
                        className={clsx(
                          "grid h-full w-8 place-items-center rounded-md transition",
                          view === "covers"
                            ? "bg-accent text-accent-fg"
                            : "text-text-muted hover:bg-surface-hover hover:text-text",
                        )}
                      >
                        <Grid3X3 size={15} />
                      </button>
                      <button
                        type="button"
                        aria-label={t("List view")}
                        aria-pressed={view === "list"}
                        title={t("List")}
                        onClick={() => setMyGamesCardSize("list")}
                        className={clsx(
                          "grid h-full w-8 place-items-center rounded-md transition",
                          view === "list"
                            ? "bg-accent text-accent-fg"
                            : "text-text-muted hover:bg-surface-hover hover:text-text",
                        )}
                      >
                        <List size={15} />
                      </button>
                    </div>
                    <IconButton
                      ref={customizeMenu.anchorRef}
                      icon={Settings2}
                      aria-label={t("Customize library view")}
                      title={t("Customize")}
                      aria-haspopup="true"
                      aria-expanded={customizeMenu.open}
                      aria-controls="library-customize"
                      data-controller-item="library-customize"
                      data-tour="library-customize"
                      onClick={customizeMenu.toggle}
                      className="h-9 w-9 rounded-lg"
                    />
                  </div>
                }
              />

              <ContextMenu
                open={customizeMenu.open}
                position={{
                  x: customizeMenu.position.x - 400 + 36,
                  y: customizeMenu.position.y,
                }}
                onClose={customizeMenu.close}
                anchorRef={customizeMenu.anchorRef}
              >
                <div
                  id="library-customize"
                  role="group"
                  aria-label={t("Customize library view")}
                  className="w-[400px] max-w-[calc(100vw-2rem)]"
                >
                  <header className="flex items-center gap-3 border-b border-border px-4 pb-3 pt-3.5">
                    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-accent/20 bg-accent-tint text-accent-ink">
                      <Settings2 size={18} />
                    </span>
                    <div className="min-w-0">
                      <h2 className="text-base font-bold text-text">
                        {t("Customize Library")}
                      </h2>
                      <p className="text-xs text-text-faint">
                        {t("Adjust how your library looks and behaves.")}
                      </p>
                    </div>
                  </header>
                  <div className="grid gap-3 p-3">
                    <CustomizeSection
                      icon={PanelTop}
                      title={t("Layout")}
                      hint={t("The main structure of your library.")}
                    >
                      <OptionRow
                        id="library-show-hero"
                        label={t("Hero banner")}
                        help={t("The featured game above your library.")}
                        checked={showHero}
                        onChange={setMyGamesShowHero}
                      />
                      <OptionRow
                        id="library-show-new-row"
                        label={t("New games row")}
                        help={t(
                          "Games you added in the last 7 days and haven't played yet, above your library.",
                        )}
                        checked={showNewRow}
                        onChange={setMyGamesShowNewRow}
                      />
                      <LibraryLayoutControls
                        view={view}
                        gridLayout={gridLayout}
                        showShelves={showShelves}
                        setMyGamesGridColumns={setMyGamesGridColumns}
                        setMyGamesShowShelves={setMyGamesShowShelves}
                      />
                      {view === "covers" ? (
                        <div className="py-2.5">
                          <label
                            htmlFor="library-cover-gap"
                            className="text-[13px] font-medium text-text"
                          >
                            {t("Space between covers")}
                          </label>
                          <p
                            id="library-cover-gap-help"
                            className="text-xs leading-4 text-text-faint"
                          >
                            {t("How much room the covers get around them.")}
                          </p>
                          <input
                            id="library-cover-gap"
                            type="range"
                            min={COVER_GAP.min}
                            max={COVER_GAP.max}
                            step={COVER_GAP.step}
                            value={coverGapStyle(coverGap).columnGap}
                            aria-describedby="library-cover-gap-help"
                            data-controller-item="library-option"
                            onChange={(event) =>
                              setMyGamesCoverGap(
                                event.currentTarget.valueAsNumber,
                              )
                            }
                            className="pc-range mt-2 w-full"
                            style={
                              {
                                "--range-progress": `${
                                  ((coverGapStyle(coverGap).columnGap -
                                    COVER_GAP.min) /
                                    (COVER_GAP.max - COVER_GAP.min)) *
                                  100
                                }%`,
                              } as CSSProperties
                            }
                          />
                        </div>
                      ) : null}
                      {view === "covers" ? (
                        <OptionRow
                          id="library-cover-spotlight"
                          label={t("Spotlight on hover")}
                          help={t(
                            "The other covers step back while you point at one.",
                          )}
                          checked={coverSpotlight}
                          onChange={setMyGamesCoverSpotlight}
                        />
                      ) : null}
                      <OptionRow
                        id="library-show-stats"
                        label={t("Summary numbers")}
                        help={t(
                          "The line of numbers beside the library title.",
                        )}
                        checked={showStatCards}
                        onChange={setMyGamesShowStatCards}
                      />
                      {showStatCards ? (
                        <fieldset className="py-2.5">
                          <legend className="text-[13px] font-medium text-text">
                            {t("Numbers on the {{statTabLabel}} tab", {
                              statTabLabel,
                            })}
                          </legend>
                          <p className="text-xs leading-4 text-text-faint">
                            {t("The game count always keeps the first slot.")}
                          </p>
                          <div className="mt-2 grid gap-1 sm:grid-cols-2">
                            {availableStatDefinitions.map((definition) => {
                              const checked = statCardIds.includes(
                                definition.id,
                              );
                              return (
                                <label
                                  key={definition.id}
                                  title={definition.help}
                                  className="flex items-center gap-2 rounded-md px-2 py-1.5 text-[13px] text-text transition hover:bg-surface-hover"
                                >
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    data-controller-item="library-option"
                                    onChange={(event) =>
                                      setMyGamesStatCards(
                                        toggleLibraryStatCardIds(
                                          statCardIds,
                                          definition.id,
                                          event.target.checked,
                                        ),
                                      )
                                    }
                                    className="h-4 w-4 shrink-0 rounded border-border accent-accent"
                                  />
                                  <span className="min-w-0 truncate">
                                    {definition.label({
                                      kind: activeTabKind,
                                      providerLabel:
                                        activeProviderConfig?.label,
                                    })}
                                  </span>
                                </label>
                              );
                            })}
                          </div>
                        </fieldset>
                      ) : null}
                    </CustomizeSection>

                    <CustomizeSection
                      icon={LayoutGrid}
                      title={t("Card details")}
                      hint={t("What each game card shows.")}
                    >
                      {view === "covers" ? (
                        <LibraryCardControls
                          showOrigin={coversShowOrigin}
                          showMatch={coversShowMatch}
                          showStatus={coversShowStatus}
                          showNotes={coversShowNotes}
                          showTiers={coversShowTiers}
                          showTrackingWarnings={showTrackingWarnings}
                          setMyGamesShowOriginBadges={(value) =>
                            setMyGamesCoversBadge(
                              "libraryCoversShowOriginBadges",
                              value,
                            )
                          }
                          setMyGamesShowMatchBadges={(value) =>
                            setMyGamesCoversBadge(
                              "libraryCoversShowMatchBadges",
                              value,
                            )
                          }
                          setMyGamesShowStatusBadges={(value) =>
                            setMyGamesCoversBadge(
                              "libraryCoversShowStatusBadges",
                              value,
                            )
                          }
                          setMyGamesShowNoteBadges={(value) =>
                            setMyGamesCoversBadge(
                              "libraryCoversShowNoteBadges",
                              value,
                            )
                          }
                          setMyGamesShowTierBadges={(value) =>
                            setMyGamesCoversBadge(
                              "libraryCoversShowTierBadges",
                              value,
                            )
                          }
                          setMyGamesShowTrackingWarnings={
                            setMyGamesShowTrackingWarnings
                          }
                          coversView
                        />
                      ) : (
                        <LibraryCardControls
                          showOrigin={showOrigin}
                          showMatch={showMatch}
                          showStatus={showStatus}
                          showNotes={showNotes}
                          showTiers={showTiers}
                          showTrackingWarnings={showTrackingWarnings}
                          setMyGamesShowOriginBadges={
                            setMyGamesShowOriginBadges
                          }
                          setMyGamesShowMatchBadges={setMyGamesShowMatchBadges}
                          setMyGamesShowStatusBadges={
                            setMyGamesShowStatusBadges
                          }
                          setMyGamesShowNoteBadges={setMyGamesShowNoteBadges}
                          setMyGamesShowTierBadges={setMyGamesShowTierBadges}
                          setMyGamesShowTrackingWarnings={
                            setMyGamesShowTrackingWarnings
                          }
                        />
                      )}
                    </CustomizeSection>
                  </div>
                </div>
              </ContextMenu>
            </div>

            <div
              id="library-tabpanel"
              role={layout.showTabs ? "tabpanel" : undefined}
              aria-labelledby={
                layout.showTabs ? `library-tab-${activeLibraryTab}` : undefined
              }
              className="grid gap-5"
            >
              <p className="sr-only" aria-live="polite">
                {layout.panel === "provider-empty" && activeProviderConfig
                  ? t(
                      "No {{label}} games imported yet. Use Import from {{label}} to add them.",
                      { label: activeProviderConfig.label },
                    )
                  : layout.panel === "unimported-empty"
                    ? t("No games outside your imported libraries yet.")
                    : activeProviderConfig
                      ? t("Showing {{count}} {{provider}} games.", {
                          count: visibleGames.length,
                          provider: activeProviderConfig.label,
                        })
                      : t("Showing {{count}} games.", {
                          count: visibleGames.length,
                        })}
              </p>

              <LibraryBulkActions
                active={bulkSelection.active}
                count={bulkSelection.selected.size}
                total={displayedGames.length}
                onSelectAll={bulkSelection.selectAll}
                onClear={bulkSelection.clear}
                onDone={bulkSelection.finish}
                onStatus={bulkSelection.applyStatus}
                onTier={bulkSelection.applyTier}
                onShelf={bulkSelection.applyShelf}
                onNewShelf={bulkSelection.newShelf}
                moveToPlayCounterCount={selectedLauncherGames.length}
                onMoveToPlayCounter={() =>
                  setPendingBulkMove({
                    games: selectedLauncherGames,
                    skippedCount:
                      bulkSelection.selected.size -
                      selectedLauncherGames.length,
                  })
                }
              />

              {layout.panel === "provider-empty" &&
              activeImportableProviderConfig ? (
                <ProviderImportCallout
                  config={activeImportableProviderConfig}
                />
              ) : layout.panel === "unimported-empty" ? (
                <Panel className="px-6 py-12 text-center">
                  <h3 className="text-lg font-semibold text-text">
                    {t("Everything here came from an import")}
                  </h3>
                  <p className="mx-auto mt-2 max-w-lg text-sm leading-6 text-text-muted">
                    {t(
                      "Games PlayCounter finds on its own show up here: a disc install, a game file you started yourself, an emulator, or anything you added by hand.",
                    )}
                  </p>
                </Panel>
              ) : layout.panel === "no-search-results" ? (
                <Panel className="px-4 py-12 text-center text-sm text-text-muted">
                  {selectedShelf &&
                  !selectedShelf.filters &&
                  !filtersOpen &&
                  !allShelfCounts[selectedShelf.id] &&
                  !query &&
                  !Object.keys(libraryFilters).length ? (
                    <div className="mx-auto grid max-w-md justify-items-center gap-3">
                      <h3 className="font-semibold text-text">
                        {t("This shelf is empty")}
                      </h3>
                      <p>
                        {t(
                          "Drag games onto this shelf, or save filters so it fills itself.",
                        )}
                      </p>
                      <Button
                        icon={SlidersHorizontal}
                        onClick={() => changeFiltersOpen(true)}
                      >
                        {t("Add filters")}
                      </Button>
                    </div>
                  ) : query ? (
                    <>{t("No games match “{{query}}”.", { query })}</>
                  ) : showShelves ? (
                    t("No games match this shelf and these filters yet.")
                  ) : (
                    t("No games match these filters yet.")
                  )}
                </Panel>
              ) : (
                <>
                  <div
                    ref={gridLayout.gridRef}
                    style={
                      tourDemo.active && cardSize !== "list"
                        ? {
                            gridTemplateColumns: `repeat(${Math.min(gridLayout.columns, 2)}, minmax(0, 260px))`,
                          }
                        : view === "covers"
                          ? // The space the player picked (Customize).
                            { ...gridLayout.style, ...coverGapStyle(coverGap) }
                          : gridLayout.style
                    }
                    data-tour={isCoreTourDemo ? "core-library-demo" : undefined}
                    data-cover-spotlight={
                      view === "covers" && coverSpotlight ? "" : undefined
                    }
                    onPointerOver={coverGlow.onPointerOver}
                    onPointerLeave={coverGlow.onPointerLeave}
                    onFocus={coverGlow.onFocus}
                    onBlur={coverGlow.onBlur}
                    className={clsx(
                      "grid",
                      view === "grid" &&
                        "grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-[repeat(auto-fill,minmax(216px,1fr))]",
                      view === "large" &&
                        "grid-cols-1 gap-6 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-[repeat(auto-fill,minmax(300px,1fr))]",
                      // At most 4 per row; the gaps come from the style.
                      // `relative` for the glow (useCoverGlow).
                      view === "covers" &&
                        "relative grid-cols-2 sm:grid-cols-3 xl:grid-cols-4",
                      view === "list" && "gap-3",
                    )}
                  >
                    {coverGlow.layer}
                    {renderedGames.map((game) => {
                      const isDemo = isTourDemoLibraryGame(game);
                      const cardKey = isDemo
                        ? `tour-demo-${game.gameId}-${tourDemo.resetToken}`
                        : game.igdbId !== undefined
                          ? `igdb#${game.igdbId}`
                          : `${game.source ?? "unknown"}:${game.gameId}`;
                      return (
                        <MemoizedGameLibraryCard
                          key={cardKey}
                          launchKey={cardKey}
                          launchBlocked={launchingGameKey !== null}
                          onAcquireLaunch={acquireLaunchLock}
                          onReleaseLaunch={releaseLaunchLock}
                          onDragGame={libraryDrag.start}
                          selectionMode={!isDemo && bulkSelection.active}
                          selected={bulkSelection.selected.has(
                            librarySelectionKey(game),
                          )}
                          onToggleSelection={bulkSelection.toggleGame}
                          game={game}
                          bannerShelf={selectedShelf}
                          localLinks={localLinks}
                          demo={isDemo}
                          onDemoPlaytimeLogged={
                            isDemo
                              ? (durationSeconds) =>
                                  setDemoPlaytime((current) => ({
                                    ...current,
                                    addedSeconds:
                                      current.addedSeconds + durationSeconds,
                                    addedSessions: current.addedSessions + 1,
                                  }))
                              : undefined
                          }
                          onDemoTotalAdjusted={
                            isDemo
                              ? (total) =>
                                  setDemoPlaytime((current) => ({
                                    ...current,
                                    adjustmentSeconds:
                                      total - 7200 - current.addedSeconds,
                                  }))
                              : undefined
                          }
                          showDurationDays={showDurationDays}
                          showOrigin={cardShowOrigin}
                          showMatch={cardShowMatch}
                          showTrackingWarning={showTrackingWarnings}
                          view={view}
                          onRemove={requestRemoval}
                          onStopTracking={
                            !isDemo && game.source
                              ? requestStopTracking
                              : undefined
                          }
                        />
                      );
                    })}
                  </div>
                  {renderWindow.hasMore ? (
                    <div
                      ref={renderWindow.sentinelRef}
                      className="flex justify-center py-2"
                    >
                      <Button
                        variant="ghost"
                        data-controller-item="library-option"
                        loading={renderWindow.pending}
                        onClick={renderWindow.loadMore}
                      >
                        {t("Show more games")}
                      </Button>
                    </div>
                  ) : null}
                </>
              )}
              {hiddenHint ? (
                <p
                  data-library-hidden-hint=""
                  className="mt-6 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-[12.5px] text-text-faint"
                >
                  <EyeOff size={13} aria-hidden="true" className="shrink-0" />
                  <span data-library-hidden-hint-text="">
                    {hiddenHint.searching
                      ? t("{{count}} more matches are hidden here by:", {
                          count: hiddenHint.count,
                        })
                      : t("{{count}} games are hidden here by:", {
                          count: hiddenHint.count,
                        })}
                  </span>
                  {hiddenHint.shelves.map((shelf) => (
                    <button
                      key={shelf.id}
                      type="button"
                      className="rounded text-text-muted underline decoration-text-faint underline-offset-2 transition-colors hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                      onClick={() => {
                        // With the shelf row off, its shelf could not show.
                        if (!showShelves) setMyGamesShowShelves(true);
                        selectShelf(shelf.id);
                      }}
                    >
                      {shelf.name}
                    </button>
                  ))}
                </p>
              ) : null}
            </div>
          </div>
        </>
      )}
      {addingGame ? (
        <AddGameDialog
          libraryIgdbIds={
            new Set(
              addGameSample
                ? []
                : ownGames.flatMap((game) => game.igdbId ?? []),
            )
          }
          sample={
            addGameSample
              ? {
                  prefilled: addGameStep === "result",
                  onDone: () => {
                    setAddingGame(false);
                    emitTourEvent("demo.step-completed");
                  },
                }
              : undefined
          }
          onClose={() => setAddingGame(false)}
        />
      ) : null}
      {levelingUp ? (
        <LevelUpAllDialog
          offers={levelUpOffers}
          onCancel={() => setLevelingUp(false)}
          onDone={({ applied, missed }) => {
            setLevelingUp(false);
            if (applied > 0) {
              addToast({
                tone: "success",
                title:
                  applied === 1
                    ? t("1 game leveled up")
                    : t("{{applied}} games leveled up", { applied }),
              });
            }
            if (missed.length > 0) {
              addToast({
                tone: "info",
                title: t("No match right now"),
                detail: t(
                  "{{join}} kept their current state. Check again later.",
                  { join: missed.join(", ") },
                ),
              });
            }
          }}
        />
      ) : null}
      {detailsCard}
      {pendingBulkMove ? (
        <MoveToPlayCounterDialog
          games={pendingBulkMove.games}
          skippedCount={pendingBulkMove.skippedCount}
          onClose={() => setPendingBulkMove(null)}
          onMoved={bulkSelection.finish}
        />
      ) : null}
      {pendingRemoval ? (
        <RemoveGameDialog
          game={pendingRemoval}
          onCancel={() => setPendingRemoval(null)}
          onConfirm={(removeHistory) => {
            for (const entry of pendingRemoval.libraryImports) {
              removeLibraryImport(entry.provider, entry.externalId);
            }
            untrackGame(
              pendingRemoval.gameId,
              pendingRemoval.source,
              removeHistory,
              pendingRemoval.aliases,
            );
            addToast({
              tone: "success",
              title: removeHistory
                ? t("Removed from library and history cleared")
                : t("Removed from library"),
              detail: removeHistory
                ? t("{{name}} was removed from your library and history.", {
                    name: pendingRemoval.name,
                  })
                : t(
                    "{{name}} was removed from your library. History was kept.",
                    { name: pendingRemoval.name },
                  ),
            });
            setPendingRemoval(null);
          }}
        />
      ) : null}
      {pendingStopTracking ? (
        <StopTrackingDialog
          game={pendingStopTracking}
          onCancel={() => setPendingStopTracking(null)}
          onConfirm={(clearHistory) => {
            const game = pendingStopTracking;
            setPendingStopTracking(null);
            void doNotTrackGame(
              game.gameId,
              game.source,
              game.exeNames,
              clearHistory,
              game.aliases,
            )
              .then(() => {
                addToast({
                  tone: "success",
                  title: clearHistory
                    ? t("Game ignored and history cleared")
                    : t("Game ignored"),
                  detail: clearHistory
                    ? t(
                        "{{name}} will be ignored from now on. Existing history was cleared.",
                        { name: game.name },
                      )
                    : t(
                        "{{name}} will be ignored from now on. History was kept.",
                        { name: game.name },
                      ),
                });
              })
              .catch((error) => {
                addToast({
                  tone: "error",
                  title: t("Could not ignore game"),
                  detail: formatError(error),
                });
              });
          }}
        />
      ) : null}
    </div>
  );
}

function EmptyLibraryPanel({
  platform,
  onAddGame,
}: {
  platform: ReturnType<typeof currentPlatform>;
  onAddGame: () => void;
}) {
  const isOffline = useIsOffline();
  const setActiveView = useAppStore((state) => state.setActiveView);
  const setLibraryImportProvider = useAppStore(
    (state) => state.setLibraryImportProvider,
  );
  const importProviders = importableProviderTabs(platform);

  return (
    <Panel className="overflow-hidden text-center">
      <div className="bg-gradient-to-b from-accent/[0.06] to-transparent px-6 py-10 sm:px-10 sm:py-12">
        <img
          src="/brand/playcounter-mark.svg"
          alt=""
          aria-hidden="true"
          className="mx-auto h-16 w-16 object-contain"
        />
        <h2 className="mt-5 text-2xl font-semibold tracking-tight text-text sm:text-3xl">
          {t("No games detected yet")}
        </h2>
        <p className="mx-auto mt-3 max-w-xl text-sm leading-6 text-text-muted sm:text-base sm:leading-7">
          {t(
            "Start a game from any launcher or a standalone install. Keep PlayCounter running, and it will add recognized games here and track your playtime automatically.",
          )}
        </p>
        <Button
          variant="primary"
          icon={Plus}
          className="mx-auto mt-6"
          data-controller-item="view-link"
          disabled={isOffline}
          title={
            isOffline
              ? t("Needs a connection")
              : t("Add a game by name, with or without its .exe")
          }
          onClick={onAddGame}
        >
          {t("Or add a game manually")}
        </Button>
      </div>
      {importProviders.length > 0 ? (
        <div className="border-t border-border/60 px-6 py-6">
          <Button
            variant="secondary"
            icon={UsersRound}
            className="mx-auto mb-4"
            data-controller-item="view-link"
            onClick={() => setActiveView("accounts")}
          >
            {getT("accounts")("Manage accounts")}
          </Button>
          <p className="text-sm text-text-muted">
            {t(
              "You can also import games and past playtime. It's completely optional.",
            )}
          </p>
          <div className="mt-4 flex flex-wrap justify-center gap-3">
            {importProviders.map((config) => (
              <Button
                key={config.id}
                variant="secondary"
                data-controller-item="view-link"
                onClick={() => {
                  setLibraryImportProvider(config.id);
                  setActiveView("import");
                }}
              >
                {config.iconUrl ? (
                  <img
                    src={config.iconUrl}
                    alt=""
                    aria-hidden="true"
                    className="h-4 w-4 shrink-0 object-contain"
                  />
                ) : null}
                {config.firstImportCtaLabel}
              </Button>
            ))}
          </div>
        </div>
      ) : null}
    </Panel>
  );
}

function ProviderImportCallout({
  config,
}: {
  config: ImportableProviderTabConfig;
}) {
  const setActiveView = useAppStore((state) => state.setActiveView);
  const setLibraryImportProvider = useAppStore(
    (state) => state.setLibraryImportProvider,
  );

  return (
    <Panel className="px-6 py-12 text-center">
      {config.iconUrl ? (
        <img
          src={config.iconUrl}
          alt=""
          aria-hidden="true"
          className="mx-auto h-10 w-10"
        />
      ) : null}
      <h3 className="mt-4 text-lg font-semibold text-text">
        {config.emptyTitle}
      </h3>
      <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-text-muted">
        {config.emptyBody}
      </p>
      <Button
        variant="secondary"
        icon={UsersRound}
        className="mx-auto mt-6"
        data-controller-item="view-link"
        onClick={() => setActiveView("accounts")}
      >
        {getT("accounts")("Manage accounts")}
      </Button>
      <Button
        variant="primary"
        icon={Download}
        className="mx-auto mt-6"
        data-controller-item="view-link"
        onClick={() => {
          setLibraryImportProvider(config.id);
          setActiveView("import");
        }}
      >
        {config.firstImportCtaLabel}
      </Button>
    </Panel>
  );
}

function LaunchStartingOverlay({
  gameName,
  detected,
  compact = false,
}: {
  gameName: string;
  detected: boolean;
  compact?: boolean;
}) {
  // Game cards isolate their stacking contexts so this local overlay cannot
  // paint over context menus portalled to document.body.
  return (
    <div
      role="status"
      aria-live="polite"
      className="absolute inset-0 z-[70] flex items-center justify-center rounded-xl bg-bg/85 p-4 backdrop-blur-sm"
    >
      <div
        className={clsx(
          "flex min-w-0 max-w-full items-center rounded-xl border border-accent/50 bg-surface/95 text-center shadow-raised",
          compact ? "gap-3 px-4 py-2.5" : "flex-col gap-3 px-6 py-5",
        )}
      >
        <PlayCounterAnimatedIcon size={compact ? 40 : 64} />
        <div className={clsx("min-w-0 max-w-full", compact && "text-left")}>
          <div className="max-w-64 whitespace-normal break-words text-sm font-bold text-text">
            {t("Starting {{gameName}}…", { gameName })}
          </div>
          <div className="mt-1 text-xs text-text-muted">
            {detected
              ? t("Game detected · finishing startup")
              : t("Waiting for Windows to open the game")}
          </div>
        </div>
      </div>
    </div>
  );
}

export function GameLibraryCard({
  game: originalGame,
  bannerShelf,
  localLinks,
  launchKey,
  launchBlocked,
  onAcquireLaunch,
  onReleaseLaunch,
  showDurationDays,
  showOrigin,
  showMatch,
  showTrackingWarning,
  view,
  onRemove,
  onStopTracking,
  onDemoPlaytimeLogged,
  onDemoTotalAdjusted,
  onDragGame,
  selectionMode,
  selected,
  onToggleSelection,
  demo = false,
  compact = false,
  onMarkSeen,
  detailsOnly,
}: {
  game: GameSummary;
  bannerShelf?: PersonalShelf;
  localLinks: readonly LocalLink[];
  launchKey: string;
  launchBlocked: boolean;
  onAcquireLaunch: (gameKey: string) => boolean;
  onReleaseLaunch: (gameKey: string) => void;
  showDurationDays: boolean;
  showOrigin: boolean;
  showMatch: boolean;
  showTrackingWarning: boolean;
  view: ViewMode;
  onRemove: (game: GameSummary) => void;
  onStopTracking?: (game: GameSummary) => void;
  onDemoPlaytimeLogged?: (durationSeconds: number) => void;
  onDemoTotalAdjusted?: (seconds: number) => void;
  onDragGame: StartLibraryGameDrag;
  selectionMode: boolean;
  selected: boolean;
  onToggleSelection: (key: string, range: boolean) => void;
  demo?: boolean;
  /** The New row's small card: cover, launcher icon, name, the added date
   *  and the card's button. No badges, warnings, playtime or hover buttons.
   *  Grid view only. */
  compact?: boolean;
  /** The New row's ×: this game is seen, it leaves the row and its badge. */
  onMarkSeen?: (gameKeys: readonly string[]) => void;
  /** No card, only its dialogs: Details opened outside the grid (Now
   *  Playing, the banner) with every action the card's own has. `open`:
   *  Details opens on `tab` when this is built. */
  detailsOnly?: { tab: DetailsTab; open: boolean };
}) {
  const [demoTotal, setDemoTotal] = useState<number | null>(null);
  const [demoIdentity, setDemoIdentity] = useState<{
    name: string;
    source: GameSource;
  } | null>(null);
  // Sessions logged on a sample whose list does not count them itself (the
  // practice library).
  const [demoLogged, setDemoLogged] = useState({ seconds: 0, sessions: 0 });
  const game = useMemo(() => {
    if (!demo) return originalGame;
    const recordedSeconds = originalGame.recordedSeconds + demoLogged.seconds;
    return {
      ...originalGame,
      ...(demoIdentity
        ? { ...demoIdentity, sources: [demoIdentity.source] }
        : {}),
      totalSeconds: originalGame.totalSeconds + demoLogged.seconds,
      sessionSeconds: originalGame.sessionSeconds + demoLogged.seconds,
      recordedSeconds,
      sessionCount: originalGame.sessionCount + demoLogged.sessions,
      ...(demoTotal !== null
        ? {
            totalSeconds: demoTotal,
            adjustmentSeconds: demoTotal - recordedSeconds,
          }
        : {}),
    };
  }, [demo, demoTotal, demoIdentity, demoLogged, originalGame]);
  const libraryPractice = useLibraryPractice();
  // The two kinds of sample cards: one in My Games while a guide with a
  // sample game runs, and the cards of the practice library.
  const guideSample = demo && !libraryPractice;
  // Favorites, Status, Tier, Shelves and the journal of a sample in My Games
  // live in a library of its own, thrown away with the card. The practice
  // library brings its own.
  const [sampleLibrary] = useState(() =>
    guideSample ? createSampleLibrary(originalGame) : null,
  );
  const openLibraryJournal = usePersonalLibraryState((s) => s.openGameJournal);
  const openGameJournal: typeof openLibraryJournal = (target) =>
    sampleLibrary
      ? sampleLibrary.getState().openGameJournal(target)
      : openLibraryJournal(target);
  const controllerKind = useControllerKind();
  // The tour walks through both halves, so its demo card always shows them.
  const originVisible = guideSample || showOrigin;
  const matchVisible = guideSample || showMatch;
  const averageSeconds = Math.round(
    game.sessionSeconds / Math.max(1, game.sessionCount),
  );
  const isList = view === "list";
  const isLarge = view === "large";
  // Only the cover; name, playtime and the buttons show on hover.
  const isCovers = view === "covers";
  const footerSize = isLarge
    ? "h-12 text-sm"
    : compact
      ? "h-8 text-[11.5px]"
      : "h-10 text-xs";
  const footerIconSize = isLarge ? 16 : compact ? 13 : 14;
  // The New row has its own heading, so its cards' names sit one level below.
  const NameHeading = compact ? "h3" : "h2";
  const addToast = useAppStore((state) => state.addToast);
  const setActiveView = useAppStore((state) => state.setActiveView);
  const setHistoryQuery = useAppStore((state) => state.setHistoryQuery);
  const setHistoryGameKey = useAppStore((state) => state.setHistoryGameKey);
  const removeLibraryInstall = useAppStore(
    (state) => state.removeLibraryInstall,
  );
  const [demoAction, setDemoAction] = useState<
    "history" | "matching" | "remove" | "ignore" | "launch" | null
  >(null);
  const [demoRemoved, setDemoRemoved] = useState(false);
  // A sample's cover and banner picks (Covers and banners guide): only this
  // card remembers them, nothing is saved.
  const [demoArt, setDemoArt] = useState<{
    cover: string | null;
    banner: string | null;
  }>({ cover: null, banner: null });
  // What a sample entry answered, shown on the card until the next one.
  const [sampleResult, setSampleResult] = useState<string | null>(null);
  // The game file a sample pretends to have been started from.
  const [demoLaunchPath, setDemoLaunchPath] = useState<string | null>(() =>
    demo ? sampleLaunchPath(originalGame) : null,
  );
  // A sample's own timer (Playtime › Start timer): when it was started.
  const [sampleTimerStartedAt, setSampleTimerStartedAt] = useState<
    string | null
  >(null);
  const activeTour = useAppStore((state) => state.activeTour);
  const launchTourDemo = demo && activeTour?.tourId === "launch-games";
  // The running guide's step, and what it needs from the sample in My Games:
  // read from the step itself, never from its number (sampleStageForStep).
  const tourStep = useMemo(
    () =>
      guideSample && activeTour
        ? findTour(activeTour.tourId)?.steps[activeTour.stepIndex]
        : undefined,
    [guideSample, activeTour?.tourId, activeTour?.stepIndex],
  );
  const stage = useMemo(() => sampleStageForStep(tourStep), [tourStep]);
  // The restore step needs a picked cover to restore: entered from anywhere,
  // the sample has one.
  useEffect(() => {
    if (!guideSample || !stepAsksForSampleEntry(tourStep, "restore-cover"))
      return;
    setDemoArt((current) =>
      current.cover === null
        ? { ...current, cover: TOUR_SAMPLE_ART.covers[0].url }
        : current,
    );
  }, [guideSample, tourStep]);
  const setLibraryFeaturedGame = useAppStore(
    (state) => state.setLibraryFeaturedGame,
  );
  const saveBannerShelf = useAppStore((state) => state.savePersonalShelf);
  const featuredInBanner = useAppStore((state) => {
    const featured = bannerShelf
      ? bannerShelf.featuredGame
      : state.settings.libraryFeaturedGame;
    return Boolean(featured && matchesFeaturedGame(game, featured));
  });
  const contextMenu = useContextMenu();
  const gameDragProps = libraryGameDragSourceProps(
    {
      gameId: game.gameId,
      source: game.source,
      igdbId: game.igdbId,
      gameName: game.name,
      coverUrl: game.coverUrl,
    },
    onDragGame,
    guideSample || (selectionMode && !selected),
  );
  const cardRef = useRef<HTMLElement | null>(null);
  const coverInputRef = useRef<HTMLInputElement | null>(null);
  const [coverBusy, setCoverBusy] = useState(false);
  const bannerInputRef = useRef<HTMLInputElement | null>(null);
  const [bannerBusy, setBannerBusy] = useState(false);
  const [showAddPlaytime, setShowAddPlaytime] = useState(
    () => stage.logSession,
  );
  const [showAdjustPlaytime, setShowAdjustPlaytime] = useState(false);
  const [showMatchCheck, setShowMatchCheck] = useState(false);
  const [settingLaunchFile, setSettingLaunchFile] = useState(false);
  const [confirmShareOpen, setConfirmShareOpen] = useState(false);
  const libraryMatchOffers = useLibraryMatchOffers((state) => state.offers);
  const playcounterMatchOffers = useLibraryMatchOffers(
    (state) => state.playcounterOffers,
  );
  const playcounterLibrary = useAppStore((state) => state.playcounterLibrary);
  // Added by hand or moved away from its launcher.
  const playcounterEntry = useMemo(
    () =>
      game.igdbId === undefined
        ? undefined
        : [...playcounterLibrary.values()].find(
            (entry) => entry.igdbId === game.igdbId,
          ),
    [game.igdbId, playcounterLibrary],
  );
  const [showDetails, setShowDetails] = useState(
    detailsOnly?.open ?? stage.details !== null,
  );
  // "Achievements" in the card menu opens Details on that tab.
  const [detailsTab, setDetailsTab] = useState<DetailsTab>(
    detailsOnly?.tab ?? stage.details ?? "general",
  );
  const openDetails = (tab: DetailsTab = "general") => {
    setDetailsTab(tab);
    setShowDetails(true);
  };
  // Y / Triangle on the selected card (controllerBridge). Every view builds
  // its own card root, so the listener moves with the view.
  useEffect(() => {
    const card = cardRef.current;
    if (!card) return;
    const openFromController = () => {
      setDetailsTab("general");
      setShowDetails(true);
    };
    card.addEventListener(CONTROLLER_DETAILS_EVENT, openFromController);
    return () =>
      card.removeEventListener(CONTROLLER_DETAILS_EVENT, openFromController);
  }, [view]);
  // A sample always has the entry: its Details carries sample achievements.
  const hasGameAchievements = useMemo(
    () => demo || achievementSources(game).length > 0,
    [demo, game],
  );
  const [showMoveToPlayCounter, setShowMoveToPlayCounter] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  // The one file Report, Convert or Check match is about (see flowExeName).
  const [matchFile, setMatchFile] = useState<string | null>(null);
  const [filePick, setFilePick] = useState<"check" | "convert" | null>(null);
  const [softwareOpen, setSoftwareOpen] = useState(false);
  const [cancelSuggestionTarget, setCancelSuggestionTarget] =
    useState<PendingCommunitySuggestionTarget | null>(null);
  const apiEndpoint = useAppStore((state) => state.settings.apiEndpoint);
  const ignoredProcesses = useAppStore((state) => state.ignoredProcesses);
  const isOffline = useIsOffline();
  const [shareOpen, setShareOpen] = useState(false);
  // The database search either shares the file or, for "Change Game", only
  // relinks it on this PC.
  const [searchMode, setSearchMode] = useState<"share" | "change">("share");
  const [showConvert, setShowConvert] = useState(false);
  const [convertName, setConvertName] = useState("");
  const [showRename, setShowRename] = useState(false);
  const [showArtPicker, setShowArtPicker] = useState(false);
  const [artPickerTab, setArtPickerTab] = useState<"banner" | "cover">(
    "banner",
  );
  const [renameName, setRenameName] = useState("");
  const [launching, setLaunching] = useState(false);
  // Close game, or "Close A and start B?" when `start` is set.
  const [closeRequest, setCloseRequest] = useState<{
    sessions: ActiveSession[];
    start?: () => void;
  } | null>(null);

  /** Puts away what a sample has open, except what `keep` names. */
  const closeDemoDialogs = (
    keep: { logSession?: boolean; details?: boolean } = {},
  ) => {
    setDemoAction(null);
    if (!keep.details) setShowDetails(false);
    setShowConvert(false);
    setShowRename(false);
    setReportOpen(false);
    setFilePick(null);
    setShowAdjustPlaytime(false);
    if (!keep.logSession) setShowAddPlaytime(false);
    setShowMatchCheck(false);
    setShowArtPicker(false);
    setDemoRemoved(false);
    setSampleResult(null);
    setSampleTimerStartedAt(null);
    sampleLibrary?.getState().openGameJournal(null);
    sampleEntry.current = null;
  };

  // The entry of the card a sample action started from ("details",
  // "log-session", …). Done on a step that rings it, it finishes the step.
  // Every entry sets it where it is clicked.
  const sampleEntry = useRef<string | null>(null);
  const taskJustDone = useRef(false);
  const startSample = (entry: string) => {
    if (!demo) return;
    sampleEntry.current = entry;
    setSampleResult(null);
  };
  /** A sample action is done. Its message goes to the guide's card and, with
   *  `onCard`, onto the sample card. */
  const finishSample = (message?: string, onCard = true) => {
    const entry = sampleEntry.current;
    sampleEntry.current = null;
    if (message) {
      if (onCard) setSampleResult(message);
      emitTourEvent("demo.action-completed", message);
    }
    if (guideSample && entry && stepAsksForSampleEntry(tourStep, entry)) {
      // The step moves on: the next stage waits while its card says "Done".
      if (
        tourStep?.advanceOn?.type === "event" &&
        tourStep.advanceOn.name === "demo.step-completed"
      )
        taskJustDone.current = true;
      emitTourEvent("demo.step-completed", message);
    }
  };
  /** "Log missed session", from the menu or the cover's clock button.
   *  Opening the dialog is what a step ringing either one asks for. */
  // On a sample the dialog itself is the exercise: closing it or logging a
  // session finishes the step that asked for it, opening it does not.
  const openLogSession = (entry: string) => {
    startSample(entry);
    setShowAddPlaytime(true);
  };
  /** A sample shows every entry a real card has. One that cannot work on a
   *  sample answers with this. */
  const sampleOnly = (entry: string, label: string) => {
    contextMenu.close();
    startSample(entry);
    finishSample(
      t("Sample: nothing was changed. “{{entry}}” works on your own games.", {
        entry: label,
      }),
    );
  };
  /** The `data-tour` name of an entry, on samples only. */
  const sampleName = (name: string) => (demo ? name : undefined);
  /** Favorites, Status, Tier, Shelves and the journal of a sample in My Games
   *  read and write its own library, never the player's. */
  const inSampleLibrary = (node: React.ReactNode) =>
    sampleLibrary ? (
      <PersonalLibraryContext.Provider value={sampleLibrary}>
        {node}
      </PersonalLibraryContext.Provider>
    ) : (
      node
    );
  /** What the last sample action answered, on the card. */
  const sampleResultNote = (className: string) =>
    sampleResult ? (
      <p
        role="status"
        data-tour="demo-action-result"
        className={cn(
          "rounded-md border border-accent/30 bg-accent-tint px-2 py-1.5 text-[11px] leading-4 text-accent-ink",
          className,
        )}
      >
        {sampleResult}
      </p>
    ) : null;
  // "New shelf" of a sample in My Games: the shelf editor belongs to the
  // player's library, so the sample answers instead.
  const answerNewShelf = useRef(() => {});
  answerNewShelf.current = () => sampleOnly("new-shelf", t("New shelf"));
  useEffect(
    () =>
      sampleLibrary?.subscribe((state) => {
        if (!state.newShelfRequest) return;
        state.openNewShelf(null);
        answerNewShelf.current();
      }),
    [sampleLibrary],
  );

  // The sample in My Games follows the guide. On every step it puts away
  // what was opened on the step before and opens what the new step needs:
  // its menu, a flyout, a dialog (sampleStageForStep). After a finished task
  // it waits while the guide's card says "Done", so the result stays in view.
  const menuOpen = useRef(false);
  menuOpen.current = contextMenu.open;
  useEffect(() => {
    if (!guideSample || !tourStep) return;
    let frame = 0;
    let timer = 0;
    const setStage = () => {
      taskJustDone.current = false;
      closeDemoDialogs({
        logSession: stage.logSession,
        details: stage.details !== null,
      });
      if (stage.logSession) setShowAddPlaytime(true);
      if (stage.details) openDetails(stage.details);
      if (!stage.menu) {
        contextMenu.close();
        return;
      }
      // A menu the player opened stays where it is.
      if (menuOpen.current) return;
      frame = requestAnimationFrame(() => {
        const rect = cardRef.current?.getBoundingClientRect();
        if (!rect) return;
        contextMenu.openAt({
          x: rect.left + rect.width / 2,
          y: rect.top + Math.min(rect.height / 2, 160),
        });
      });
    };
    // Right away, so nothing of the step before is left over when the new
    // step starts (its view may be another one).
    // What the task opened stays a moment in any case: the player sees it
    // open before it goes.
    if (taskJustDone.current)
      timer = window.setTimeout(setStage, Math.max(tourDoneFlash.ms, 100));
    else setStage();
    return () => {
      window.clearTimeout(timer);
      cancelAnimationFrame(frame);
    };
  }, [guideSample, activeTour?.tourId, tourStep?.id]);

  // A sample's timer counts on the card only; no session is started.
  const sampleTimerSession = useMemo<ActiveSession | undefined>(
    () =>
      sampleTimerStartedAt
        ? {
            id: game.gameId,
            gameId: game.gameId,
            gameName: game.name,
            exeName: game.exeNames[0] ?? "",
            coverUrl: game.coverUrl,
            startedAt: sampleTimerStartedAt,
            checkpointedAt: sampleTimerStartedAt,
            timer: true,
          }
        : undefined,
    [game, sampleTimerStartedAt],
  );
  const hasRealSession = useAppStore((state) =>
    state.activeSessions.some((session) =>
      game.aliases.some(
        (alias) =>
          session.gameId === alias.gameId &&
          (session.source ?? null) === alias.source,
      ),
    ),
  );
  const hasActiveSession = hasRealSession || sampleTimerSession !== undefined;
  const realTimerSession = useAppStore((state) =>
    state.activeSessions.find(
      (session) =>
        session.timer &&
        game.aliases.some(
          (alias) =>
            session.gameId === alias.gameId &&
            (session.source ?? null) === alias.source,
        ),
    ),
  );
  const timerSession = sampleTimerSession ?? realTimerSession;
  // The game runs on this PC (not a timer), so it can be closed. Only the
  // id: a checkpoint of the running session must not re-render the card.
  const runningSessionId = useAppStore(
    (state) =>
      state.activeSessions.find(
        (session) =>
          !session.timer &&
          !session.console &&
          game.aliases.some(
            (alias) =>
              session.gameId === alias.gameId &&
              (session.source ?? null) === alias.source,
          ),
      )?.id,
  );
  // A sample's Play shows "Starting…" like a real launch, then says on the
  // card what happened: nothing was started.
  useEffect(() => {
    if (!launching || !demo) return;
    const timeout = window.setTimeout(() => {
      setLaunching(false);
      const message = t("Sample launch complete. No program was started.");
      emitTourEvent("mygames.demo-launch-attempted", message);
      finishSample(message);
    }, DEMO_LAUNCH_MS);
    return () => window.clearTimeout(timeout);
  }, [demo, launching]);
  useEffect(() => {
    if (!launching || hasActiveSession || demo) return;
    const timeout = window.setTimeout(() => {
      setLaunching(false);
      onReleaseLaunch(launchKey);
      addToast({
        tone: "info",
        title: t("Launch request sent"),
        detail: t(
          "{{name}} has not appeared in PlayCounter yet. It may still be starting or waiting on its own launcher.",
          { name: game.name },
        ),
      });
    }, 8_000);
    return () => window.clearTimeout(timeout);
  }, [
    addToast,
    demo,
    game.name,
    hasActiveSession,
    launchKey,
    launching,
    onReleaseLaunch,
  ]);
  useEffect(() => {
    if (!launching || !hasActiveSession || demo) return;
    const timeout = window.setTimeout(() => {
      setLaunching(false);
      onReleaseLaunch(launchKey);
    }, 10_000);
    return () => window.clearTimeout(timeout);
  }, [hasActiveSession, launchKey, launching, onReleaseLaunch]);
  useEffect(
    () => () => onReleaseLaunch(launchKey),
    [launchKey, onReleaseLaunch],
  );
  const launchTargets = useAppStore((state) => state.launchTargets);
  const manualLaunchTargets = useAppStore((state) => state.manualLaunchTargets);
  const emulatorMappings = useAppStore((state) => state.emulatorMappings);
  const emulatorAutoLaunchTargets = useAppStore(
    (state) => state.emulatorAutoLaunchTargets,
  );
  const emulatorManualLaunchTargets = useAppStore(
    (state) => state.emulatorManualLaunchTargets,
  );
  const emulatorLaunchCandidates = useAppStore(
    (state) => state.emulatorLaunchCandidates,
  );
  const exeCache = useAppStore((state) => state.exeCache);
  const scopedExeLinks = useAppStore((state) => state.scopedExeLinks);
  const launcherEnabled = useAppStore(
    (state) => state.settings.gameLaunchingEnabled === true,
  );
  const installInSteamEnabled = useAppStore(
    (state) => state.settings.showInstallInSteam === true,
  );
  const isWindows = currentPlatform() === "windows";
  const canLaunchExecutables = isWindows && launcherEnabled;
  const canConfigureLaunch =
    canLaunchExecutables &&
    game.exeNames.some((exeName) => /\.exe$/i.test(exeName));
  const manualTarget = useMemo(
    () => findManualLaunchTarget(game.aliases, manualLaunchTargets),
    [game.aliases, manualLaunchTargets],
  );
  const autoLaunchTargets = useMemo(
    () =>
      launchTargetsForGame({
        exeNames: game.exeNames,
        aliases: game.aliases,
        launchTargets,
        exeCache,
        scopedExeLinks,
      }),
    [exeCache, game.aliases, game.exeNames, launchTargets, scopedExeLinks],
  );
  const ownedLaunchTargets = useMemo(() => {
    if (!manualTarget) return autoLaunchTargets;
    const manualKey = manualTarget.exeName.toLowerCase();
    return [
      manualTarget,
      ...autoLaunchTargets.filter(
        (target) => target.exeName.toLowerCase() !== manualKey,
      ),
    ];
  }, [autoLaunchTargets, manualTarget]);
  const primaryLaunchTarget = ownedLaunchTargets[0];
  const steamImportEntry = game.libraryImports.find(
    (entry) => entry.provider === "steam",
  );
  const steamLaunchEntry = game.libraryImports.find(
    (entry) => entry.provider === "steam" && entry.installed,
  );
  const xboxImportEntry = game.libraryImports.find(
    (entry) => entry.provider === "xbox",
  );
  const xboxLaunchEntry = game.libraryImports.find(
    (entry) => entry.provider === "xbox" && entry.installed,
  );
  const battleNetImportEntry = game.libraryImports.find(
    (entry) => entry.provider === "battlenet",
  );
  const epicImportEntry = game.libraryImports.find(
    (entry) => entry.provider === "epic",
  );
  const epicLaunchEntry = game.libraryImports.find(
    (entry) => entry.provider === "epic" && entry.installed,
  );
  const gogImportEntry = game.libraryImports.find(
    (entry) => entry.provider === "gog",
  );
  const gogLaunchEntry = game.libraryImports.find(
    (entry) => entry.provider === "gog" && entry.installed,
  );
  const importedProviders = libraryProviders(game.libraryImports);
  const unknownDurationProviders = importedProviders.filter((provider) =>
    hasUnknownProviderPlaytime(game.libraryImports, provider),
  );
  const communityApproval =
    game.emulatorApproval ??
    communitySuggestionApproval({
      suggestionId: game.communitySuggestionId,
      verified: game.communitySuggestionVerified,
      status: game.communitySuggestionStatus,
    });
  const steamActions = libraryContextActions({
    demo,
    isWindows,
    launcherEnabled,
    hasImport: Boolean(steamImportEntry),
    installed: Boolean(steamLaunchEntry),
  });
  const xboxActions = libraryContextActions({
    demo,
    isWindows,
    launcherEnabled,
    hasImport: Boolean(xboxImportEntry),
    installed: Boolean(xboxLaunchEntry),
  });
  const epicActions = libraryContextActions({
    demo,
    isWindows,
    launcherEnabled,
    hasImport: Boolean(epicImportEntry),
    installed: Boolean(epicLaunchEntry),
  });
  const gameEmulatorMappings = useMemo(
    () =>
      launchableEmulatorMappings(game.emulatorContentKeys, emulatorMappings),
    [emulatorMappings, game.emulatorContentKeys],
  );
  const primaryEmulatorMapping =
    gameEmulatorMappings.length === 1 ? gameEmulatorMappings[0] : undefined;
  const primaryEmulatorTarget = primaryEmulatorMapping
    ? resolveEmulatorLaunchTarget(
        primaryEmulatorMapping.contentKey,
        emulatorAutoLaunchTargets,
        emulatorManualLaunchTargets,
      )
    : undefined;
  const primaryEmulatorCandidate = primaryEmulatorMapping
    ? emulatorLaunchCandidates.get(primaryEmulatorMapping.contentKey)
    : undefined;
  const hasPrimaryLaunchTarget = isLaunchable(game, {
    launchTargets,
    manualLaunchTargets,
    exeCache,
    scopedExeLinks,
    emulatorMappings,
    emulatorAutoLaunchTargets,
    emulatorManualLaunchTargets,
  });
  // A sample has Play and Launch options like a real card found by its game
  // file: in the launch guide always, elsewhere when the player lets
  // PlayCounter launch games. Its file is a made-up path; nothing is started.
  const sampleLaunch =
    demo &&
    sampleLaunchPath(originalGame) !== null &&
    (launchTourDemo || canLaunchExecutables);
  // The files Launch options lists: a sample's made-up one, or the real ones.
  const launchFiles = useMemo<LaunchTarget[]>(
    () =>
      !demo
        ? ownedLaunchTargets
        : sampleLaunch && demoLaunchPath
          ? [
              {
                exeName: game.exeNames[0] ?? "",
                path: demoLaunchPath,
                owner: { gameId: game.gameId, source: game.source },
              },
            ]
          : [],
    [demo, sampleLaunch, demoLaunchPath, game, ownedLaunchTargets],
  );
  const showPlayButton =
    (sampleLaunch && Boolean(demoLaunchPath)) ||
    (!demo && canLaunchExecutables && hasPrimaryLaunchTarget);
  // An imported Steam game that is no longer installed offers Steam's
  // installer where Play would be.
  const showInstallInSteam =
    installInSteamEnabled &&
    !showPlayButton &&
    !demo &&
    canLaunchExecutables &&
    Boolean(steamImportEntry) &&
    !steamLaunchEntry;
  const showLaunchFooter =
    showPlayButton ||
    showInstallInSteam ||
    sampleLaunch ||
    (!demo &&
      canLaunchExecutables &&
      (canConfigureLaunch || gameEmulatorMappings.length > 0));
  const showLaunchNote = !showLaunchFooter && !demo && canLaunchExecutables;
  // A game that only comes from PlayStation plays on the console: no file to
  // pick, look for or warn about on this PC.
  const consoleOnly = isConsoleOnlyGame(game);
  // No known .exe: an Xbox game opens in Xbox; any other database game gets
  // its .exe picked here and checked like in Add game.
  const showOpenInXbox = showLaunchNote && xboxActions.showOpenInLauncher;
  const launchFileGame: GameMetadata | null =
    game.igdbId !== undefined && game.source !== "custom"
      ? {
          id: game.gameId,
          igdbId: game.igdbId,
          name: game.name,
          coverUrl: game.coverUrl,
          source: game.source ?? "igdb",
        }
      : null;
  const showPickLaunchFile =
    showLaunchNote &&
    !showOpenInXbox &&
    !consoleOnly &&
    launchFileGame !== null;
  const launchFileDialog =
    settingLaunchFile && launchFileGame ? (
      <AddGameDialog
        forGame={launchFileGame}
        onClose={() => setSettingLaunchFile(false)}
      />
    ) : null;
  const basePlayState = playButtonState(
    game.name,
    launching,
    hasActiveSession,
    // A sample starts nothing, so no real launch holds it back.
    !demo && launchBlocked,
  );
  const playState =
    xboxLaunchEntry && !manualTarget
      ? {
          ...basePlayState,
          ariaLabel: t("Play {{name}} on Xbox", { name: game.name }),
          title: t("Play on Xbox"),
        }
      : steamLaunchEntry && !primaryLaunchTarget && !primaryEmulatorTarget
        ? {
            ...basePlayState,
            ariaLabel: t("Play {{name}} in Steam", { name: game.name }),
            title: t("Play in Steam"),
          }
        : epicLaunchEntry && !primaryLaunchTarget && !primaryEmulatorTarget
          ? {
              ...basePlayState,
              ariaLabel: t("Play {{name}} in Epic Games", { name: game.name }),
              title: t("Play in Epic Games"),
            }
          : basePlayState;
  const playButtonRunning = !launching && hasActiveSession;
  const controllerNavigable = !demo && !selectionMode && canLaunchExecutables;
  const closableSessionId =
    showPlayButton && playButtonRunning && controllerNavigable
      ? runningSessionId
      : undefined;
  const canCloseGame = closableSessionId !== undefined;
  const coverRunning = isCovers && (canCloseGame || playButtonRunning);
  const handleCloseGame = () => {
    const session = useAppStore
      .getState()
      .activeSessions.find((active) => active.id === closableSessionId);
    if (session) setCloseRequest({ sessions: [session] });
  };
  const closeGameDialog = closeRequest ? (
    <CloseGameDialog
      sessions={closeRequest.sessions}
      nextGameName={closeRequest.start ? game.name : undefined}
      onStart={closeRequest.start}
      onClose={() => setCloseRequest(null)}
    />
  ) : null;
  const canEditCover = game.source === "custom";
  const storedCover = useCoverUrl(
    { ...game, gameName: game.name },
    game.coverUrl,
  );
  const shownCover = demo && demoArt.cover ? demoArt.cover : storedCover;
  const coverPicked = useAppStore(
    (state) =>
      pickedCover(state, { ...game, gameName: game.name }) !== undefined,
  );
  const primaryExeName = game.exeNames[0];
  const primaryExeEntry = primaryExeName
    ? exeCache.get(primaryExeName.toLowerCase())
    : undefined;
  // Every file of the card, with who matched it and how it ran here. Report,
  // Convert and Check match act on the one file the user picks, never on the
  // first file for being first: the server must learn which file is wrong.
  // The user's own files are changed or removed, not reported.
  const gameFiles = useMemo(
    () => listGameFiles(game, exeCache, scopedExeLinks, launchTargets),
    [game, exeCache, scopedExeLinks, launchTargets],
  );
  const databaseFiles = gameFiles.filter((file) =>
    isDatabaseSource(file.source),
  );
  const reportableFiles = gameFiles.filter(canReportFile);
  const convertibleFiles = gameFiles.filter(canConvertFile);
  const checkableFiles = gameFiles.filter(canCheckFile);
  const canReportMatch = demo
    ? isDatabaseSource(game.source)
    : reportableFiles.length > 0;
  const canConvertToCustom = demo
    ? isDatabaseSource(game.source)
    : convertibleFiles.length > 0;
  const primaryLocalLink = useMemo(
    () =>
      localLinks.find(
        (link) =>
          game.exeNames.some(
            (exeName) => exeName.toLowerCase() === link.exeName.toLowerCase(),
          ) &&
          game.aliases.some(
            (alias) =>
              alias.gameId === link.gameId && alias.source === link.source,
          ),
      ),
    [game.aliases, game.exeNames, localLinks],
  );
  // The file the open flow is about: the picked one for Report, Convert and
  // Check match; the user's own file for Suggest and Change game. The server
  // request and the change on this PC both go to this file.
  const flowExeName = matchFile ?? primaryLocalLink?.exeName ?? primaryExeName;
  const flowKey = flowExeName?.toLowerCase();
  const ownsLink = (link: { gameId: number; source: GameSource | null }) =>
    game.aliases.some(
      (alias) => alias.gameId === link.gameId && alias.source === link.source,
    );
  const flowLocalLink = matchFile
    ? localLinks.find(
        (link) => link.exeName.toLowerCase() === flowKey && ownsLink(link),
      )
    : primaryLocalLink;
  const flowExeEntry = flowKey ? exeCache.get(flowKey) : undefined;
  const flowFolderLink = flowKey
    ? [...scopedExeLinks.values()].find(
        (link) => link.exeName.toLowerCase() === flowKey && ownsLink(link),
      )
    : undefined;
  // The game that file counts for. A card can hold the database game and the
  // user's own Custom file at once; questions about a file are answered by
  // this, not by the card's first source.
  const flowFileGame =
    flowExeEntry?.state === "matched" && flowExeEntry.gameId !== undefined
      ? { gameId: flowExeEntry.gameId, source: flowExeEntry.source ?? null }
      : flowFolderLink
        ? { gameId: flowFolderLink.gameId, source: flowFolderLink.source }
        : { gameId: game.gameId, source: game.source };
  const shareTarget = flowLocalLink?.ref ?? flowExeName;
  const pendingCommunitySuggestion = useMemo(
    () =>
      findPendingCommunitySuggestionEntry(
        game.exeNames,
        exeCache,
        scopedExeLinks,
        game.aliases,
      ),
    [exeCache, game.aliases, game.exeNames, scopedExeLinks],
  );
  const canSuggestToCommunity = canSuggestCustomGameToCommunity({
    source: primaryLocalLink?.source ?? primaryExeEntry?.source ?? game.source,
    exeName: primaryLocalLink?.exeName ?? primaryExeName,
    communitySuggestionId:
      primaryLocalLink?.communitySuggestionId ??
      primaryExeEntry?.communitySuggestionId ??
      game.communitySuggestionId,
    communitySuggestionStatus:
      primaryLocalLink?.communitySuggestionStatus ??
      primaryExeEntry?.communitySuggestionStatus ??
      game.communitySuggestionStatus,
  });

  // The user's own file can get another game here, as long as no suggestion
  // for it waits for review (cancel that first).
  const canChangeGame = demo
    ? game.source === "custom"
    : primaryLocalLink !== undefined && !pendingCommunitySuggestion;
  // The game's files, in the name's tooltip.
  const exeLabel =
    game.exeNames.filter(Boolean).join(", ") || game.emulatorLabels.join(", ");
  const newGamesSeenAt = useAppStore(
    (state) => state.settings.libraryNewGamesSeenAt ?? null,
  );
  const newGamesSeenOneByOne = useAppStore(
    (state) => state.settings.libraryNewGamesSeen ?? NOTHING_SEEN.seenGames,
  );
  const isNew = isShownAsNew(game, Date.now(), {
    seenAt: newGamesSeenAt,
    seenGames: newGamesSeenOneByOne,
  });
  const localDisplayedSeconds = Math.max(
    0,
    game.recordedSeconds + game.adjustmentSeconds,
  );
  const playtimeTitle =
    game.libraryImports.length > 0
      ? t(
          "Launchers combined: {{duration}} · played since the import: {{duration2}} · PlayCounter: {{duration3}} · shown: {{duration4}}.",
          {
            duration: formatDuration(
              game.providerFloorSeconds,
              showDurationDays,
            ),
            duration2: formatDuration(
              game.trackedSinceImportSeconds ?? 0,
              showDurationDays,
            ),
            duration3: formatDuration(localDisplayedSeconds, showDurationDays),
            duration4: formatDuration(game.totalSeconds, showDurationDays),
          },
        )
      : undefined;
  const trackingUnavailable =
    game.exeNames.length === 0 && game.emulatorContentKeys.length === 0;
  const offeredImport = game.libraryImports.find(
    (item) =>
      libraryMatchOffers.get(libraryEntryKey(item.provider, item.externalId))
        ?.entry === item.entry,
  );
  const matchCheckImportEntry =
    offeredImport ??
    steamImportEntry ??
    xboxImportEntry ??
    battleNetImportEntry ??
    epicImportEntry ??
    gogImportEntry;
  const libraryMatchOffer =
    !demo && trackingUnavailable && offeredImport
      ? libraryMatchOffers.get(
          libraryEntryKey(offeredImport.provider, offeredImport.externalId),
        )
      : undefined;
  // A PlayCounter game without a file checks like a launcher game.
  const playcounterMatchEntry =
    trackingUnavailable && !matchCheckImportEntry && !consoleOnly
      ? playcounterEntry
      : undefined;
  const playcounterMatchOffer =
    !demo && playcounterMatchEntry
      ? playcounterMatchOffers.get(playcounterMatchEntry.igdbId)
      : undefined;
  const matchOffer = libraryMatchOffer ?? playcounterMatchOffer;
  const libraryMatchPrompt = matchOffer ? (
    <LibraryMatchOffer
      gameName={game.name}
      executableMatches={matchOffer.executableMatches}
      onCover={!isList}
      onReview={() => setShowMatchCheck(true)}
      onDismiss={() =>
        libraryMatchOffer
          ? dismissLibraryMatchOffer(
              libraryEntryKey(
                libraryMatchOffer.entry.provider,
                libraryMatchOffer.entry.externalId,
              ),
            )
          : dismissPlayCounterMatchOffer(matchOffer.entry.igdbId)
      }
    />
  ) : null;
  const checksLibraryGame = Boolean(
    trackingUnavailable && (matchCheckImportEntry || playcounterMatchEntry),
  );
  const canCheckMatches = Boolean(
    (game.source && (demo ? game.exeNames[0] : checkableFiles.length > 0)) ||
    checksLibraryGame,
  );
  // The New row's small cards carry no badges or warnings (Phil, 2026-11-03).
  const trackingWarningVisible =
    showTrackingWarning &&
    trackingUnavailable &&
    !matchOffer &&
    !consoleOnly &&
    !compact;
  const trackingWarningMessage = trackingUnavailableMessage(
    importedProviders,
    canCheckMatches,
  );
  const showLaunchActions =
    sampleLaunch ||
    (!demo &&
      (canConfigureLaunch ||
        (canLaunchExecutables && gameEmulatorMappings.length > 0)));
  const showLaunchOptions =
    showLaunchActions ||
    steamActions.showOpenInLauncher ||
    xboxActions.showOpenInLauncher ||
    epicActions.showOpenInLauncher ||
    (!demo && isWindows && Boolean(battleNetImportEntry));
  const canMoveToPlayCounter = !demo && game.libraryImports.length > 0;
  const showMatchingActions =
    canMoveToPlayCounter ||
    canCheckMatches ||
    Boolean(
      game.source &&
      game.exeNames[0] &&
      (pendingCommunitySuggestion ||
        canSuggestToCommunity ||
        canReportMatch ||
        canChangeGame),
    );

  const demoNotice = () =>
    addToast({
      tone: "info",
      title: t("Tutorial game"),
      detail: t("The sample exists only for this guide - nothing was saved."),
    });

  function submitRename() {
    const name = renameName.trim();
    if (!name) return;
    if (demo) {
      setDemoIdentity({ name, source: "custom" });
      setShowRename(false);
      finishSample(
        t("Sample renamed to {{name}}. Nothing was saved.", { name }),
      );
      return;
    }
    renameCustomGame(game.gameId, name);
    addToast({
      tone: "success",
      title: t("Game renamed"),
      detail: t("The custom game is now called {{name}}.", { name }),
    });
    setShowRename(false);
  }

  // Report, Convert and Check match: the file comes first. With one file that
  // fits there is nothing to ask.
  function openReport(exeName?: string) {
    setMatchFile(
      exeName ??
        (reportableFiles.length === 1 ? reportableFiles[0].exeName : null),
    );
    setReportOpen(true);
  }

  function openMatchCheck() {
    // A sample has its one file and bundled matches (tourSampleMatches).
    if (!checksLibraryGame && !demo) {
      if (checkableFiles.length > 1) {
        setFilePick("check");
        return;
      }
      setMatchFile(checkableFiles[0]?.exeName ?? null);
    }
    setShowMatchCheck(true);
  }

  function openConvert() {
    if (!demo && convertibleFiles.length > 1) {
      setFilePick("convert");
      return;
    }
    setMatchFile(demo ? null : (convertibleFiles[0]?.exeName ?? null));
    setConvertName(game.name);
    setShowConvert(true);
  }

  function pickFile(exeName: string) {
    const purpose = filePick;
    setFilePick(null);
    setMatchFile(exeName);
    if (purpose === "convert") {
      setConvertName(game.name);
      setShowConvert(true);
    } else {
      setShowMatchCheck(true);
    }
  }

  const filePickList =
    filePick === "convert"
      ? {
          action: t("Convert to custom game"),
          files: convertibleFiles,
          canPick: canConvertFile,
        }
      : {
          action: t("Check for matches"),
          files: checkableFiles,
          canPick: canCheckFile,
        };

  function submitConvertToCustom() {
    const exeName = flowExeName;
    const name = convertName.trim();
    if (!exeName || !name) return;
    if (demo) {
      setDemoIdentity({ name, source: "custom" });
      setShowConvert(false);
      finishSample(
        t(
          "Sample converted to {{name}}. Its time is kept and nothing is shared.",
          { name },
        ),
      );
      return;
    }
    convertToCustomGame(exeName, name);
    addToast({
      tone: "success",
      title: t("Converted to custom game"),
      detail: t("{{exeName}} is now tracked as {{name}}.", { exeName, name }),
    });
    setShowConvert(false);
  }

  const handleApplyMatch = (match: Game, pendingCommunity: boolean) => {
    if (demo) {
      setDemoIdentity({ name: match.name, source: match.source });
      setShowMatchCheck(false);
      finishSample(
        t("Match applied to the sample. Nothing was saved to your library."),
      );
      return;
    }
    const exeName = flowExeName;
    if (!exeName) return;
    if (pendingCommunity && match.source === "community") {
      suggestTrackedGameToCommunity(
        shareTarget ?? exeName,
        match.name,
        match.coverUrl,
        match.id,
        false,
        match.igdbId,
      );
    } else {
      if (flowLocalLink?.ref.kind === "scoped") {
        applyLocalLinkGameMatch(flowLocalLink.ref, match);
      } else {
        applyKnownGameMatch(exeName, match);
      }
    }
    void linkServerKnownFiles(match);
    addToast({
      tone: "success",
      title: t("Match applied"),
      detail: t("{{name}} is now tracked as {{name2}}.", {
        name: game.name,
        name2: match.name,
      }),
    });
    setShowMatchCheck(false);
  };

  async function handleNegativeReport(exeName: string) {
    if (!exeName) return;
    setReportOpen(false);
    setShowMatchCheck(false);
    // Game.exe is ignored in this game's folders only.
    const folderFiles = [...scopedExeLinks.values()]
      .filter(
        (link) =>
          link.exeName.toLowerCase() === exeName.toLowerCase() &&
          game.aliases.some(
            (alias) =>
              alias.gameId === link.gameId && alias.source === link.source,
          ),
      )
      .map((link) => link.exePath ?? `${link.pathPrefix}\\${link.exeName}`);
    const outcome = await reportNegativeMatch(exeName, folderFiles);
    if (outcome.folder) {
      notifyFolderIgnored(exeName, outcome.folder, addToast);
      return;
    }
    if (!outcome.localBlockApplied) {
      addToast({
        tone: "error",
        title: t("Could not ignore {{exeName}}", { exeName }),
        detail: t("PlayCounter could not ignore it on this PC. Try again."),
      });
      return;
    }
    if (!outcome.ignoreFileUpdated) {
      addToast({
        tone: "error",
        title: t("{{exeName}} ignored", { exeName }),
        detail: t(
          "It comes back when you restart PlayCounter - the ignore file could not be saved.",
        ),
      });
      return;
    }
    if (outcome.report === "failed" || outcome.report === "skipped") {
      addToast({
        tone: "info",
        title: t("Fixed on this PC"),
        detail: t("The community report could not be sent."),
      });
      return;
    }
    addToast({
      tone: "success",
      title: t("Wrong match reported"),
      detail:
        outcome.report === "already_reviewed"
          ? t(
              "{{exeName}} is no longer tracked here. Your earlier report was already reviewed.",
              { exeName },
            )
          : t(
              "{{exeName}} is no longer tracked here. Your report is queued for review.",
              { exeName },
            ),
    });
  }

  // "It doesn't belong to <game>": the picked file (matchFile) leaves this game.
  async function handleNotThisGame(exeName: string) {
    setReportOpen(false);
    if (!exeName) return;
    const outcome = await rejectFileForGame(exeName, {
      gameId: flowFileGame.gameId,
      source: flowFileGame.source,
      igdbId: flowExeEntry?.igdbId ?? flowFolderLink?.igdbId ?? game.igdbId,
      aliases: game.aliases,
    });
    notifyFileRemovedFromGame(exeName, game.name, outcome, addToast);
  }

  function handleIgnoreApp(exeName: string) {
    setReportOpen(false);
    if (!exeName) return;
    void ignoreAppAsSoftware(
      exeName,
      useAppStore.getState().launchTargets.get(exeName.toLowerCase())?.path,
      addToast,
    );
  }

  const correction = useCommunityGameCorrection({
    exeName: flowExeName ?? "",
    targetKey:
      typeof shareTarget === "string"
        ? shareTarget
        : shareTarget
          ? `${shareTarget.kind}:${shareTarget.key}`
          : "",
    resultInstruction: t("Pick the right game."),
    onKnownGame: (matchedGame) => {
      if (!shareTarget) return;
      applyLocalLinkGameMatch(shareTarget, matchedGame);
      closeShare();
      addToast({
        tone: "success",
        title: t("Already in IGDB"),
        detail: t(
          "{{name}} is a known IGDB match for {{flowExeName}} and was applied directly.",
          { name: matchedGame.name, flowExeName },
        ),
      });
    },
    onRejected: (id, reviewNote, { selection }) => {
      if (!shareTarget) return;
      suggestTrackedGameToCommunity(
        shareTarget,
        selection.name,
        selection.coverUrl,
        id,
        false,
        selection.igdbId,
      );
      markCommunitySuggestionRejected(shareTarget, reviewNote);
      closeShare();
      addToast({
        tone: "info",
        title: t("Suggestion already reviewed"),
        detail: reviewNote ?? t("This suggestion was not accepted."),
      });
    },
    onSuggested: (id, verified, { selection }) => {
      if (!shareTarget) return;
      suggestTrackedGameToCommunity(
        shareTarget,
        selection.name,
        selection.coverUrl,
        id,
        verified,
        selection.igdbId,
      );
      closeShare();
      addToast({
        tone: "success",
        title: t("Suggested to community"),
        detail: t(
          "Your community suggestion was submitted for {{flowExeName}}.",
          { flowExeName },
        ),
      });
    },
  });

  function closeShare() {
    setShareOpen(false);
    setSearchMode("share");
    correction.reset();
  }

  function openChangeGame() {
    contextMenu.close();
    setMatchFile(null);
    setSearchMode("change");
    correction.setSearch(game.name);
    setShareOpen(true);
  }

  function changeGameNow() {
    const selection = correction.selection;
    if (!selection?.coverUrl || !primaryLocalLink) return;
    const changed = changeCustomGameLocally(primaryLocalLink.ref, {
      ...selection,
      coverUrl: selection.coverUrl,
    });
    closeShare();
    if (!changed) return;
    void linkServerKnownFiles(changed);
    addToast({
      tone: "success",
      title: t("Game changed"),
      detail: t(
        "{{exeName}} now counts for {{name}} on this PC. Nothing was sent.",
        { exeName: primaryLocalLink.exeName, name: changed.name },
      ),
    });
  }

  // Game.exe and co.: the database search moves only this game's folders,
  // and the pick goes to review from them.
  const sharedFileSearch = isGenericExeName(flowExeName ?? "");

  function openSearch() {
    if (!sharedFileSearch) {
      setShareOpen(true);
      return;
    }
    correction.setSearch(game.name);
    setShareOpen(true);
  }

  async function applySearchedGameToFolders() {
    const selection = correction.selection;
    if (!selection?.coverUrl || !flowExeName) return;
    const applied = applyDatabaseGameToFolderLinks(flowExeName, game.aliases, {
      ...selection,
      coverUrl: selection.coverUrl,
    });
    closeShare();
    if (!applied) {
      addToast({
        tone: "info",
        title: t("Nothing to change"),
        detail: t(
          "{{flowExeName}} is not linked to a folder for {{name}} yet. Start the game once, then pick the right one.",
          { flowExeName, name: game.name },
        ),
      });
      return;
    }
    void linkServerKnownFiles(applied);
    const sent = await sendSharedFileGame(flowExeName, applied);
    addToast({
      tone: "success",
      title: t("Match applied"),
      detail: sent
        ? sentForReviewDetail(flowExeName, applied.name)
        : t("{{name}} is now tracked as {{name2}} on this PC.", {
            name: game.name,
            name2: applied.name,
          }),
    });
  }

  // A Custom game that already names its database game is sent as it is,
  // after one confirmation. The search is only for one without a database
  // game, or one the community turned down before.
  const canShareDirectly =
    primaryLocalLink !== undefined &&
    primaryLocalLink.communitySuggestionId === undefined &&
    Boolean(primaryLocalLink.gameName) &&
    primaryLocalLink.igdbId !== undefined;

  function handleShareAction() {
    setMatchFile(null);
    if (canShareDirectly) setConfirmShareOpen(true);
    else setShareOpen(true);
  }

  async function shareLinkNow() {
    setConfirmShareOpen(false);
    if (!primaryLocalLink) return;
    const outcome = await submitLocalLinkToCommunity(primaryLocalLink.ref);
    if (outcome.kind === "failed") {
      addToast({
        tone: "error",
        title: t("Could not share executable"),
        detail: outcome.error,
      });
      return;
    }
    addToast({
      tone: outcome.kind === "rejected" ? "info" : "success",
      title:
        outcome.kind === "already-known"
          ? t("Known match applied")
          : outcome.kind === "rejected"
            ? t("Suggestion already reviewed")
            : t("Suggested to community"),
      detail: t("{{exeName}} remains linked to {{name}} on this PC.", {
        exeName: primaryLocalLink.exeName,
        name: game.name,
      }),
    });
  }

  function handleCancelSuggestion(target: PendingCommunitySuggestionTarget) {
    setCancelSuggestionTarget(null);
    void cancelCommunitySuggestion(target.ref, target.gameId).then(
      (outcome) => {
        if (outcome.kind === "cancelled") {
          addToast({
            tone: "success",
            title: t("Suggestion cancelled"),
            detail: t(
              "{{name}} is back to a private custom game. You can suggest it again anytime.",
              { name: game.name },
            ),
          });
        } else if (outcome.kind === "not-pending") {
          addToast({
            tone: "info",
            title: t("Suggestion changed"),
            detail: t(
              "This suggestion is no longer pending and could not be cancelled.",
            ),
          });
        } else if (outcome.kind === "not-owner") {
          addToast({
            tone: "info",
            title: t("Can't cancel automatically"),
            detail: t(
              "PlayCounter can't verify this suggestion as yours, so it remains in review.",
            ),
          });
        } else if (outcome.kind === "unavailable") {
          addToast({
            tone: "info",
            title: t("Not available yet"),
            detail: t(
              "This server does not support cancelling suggestions yet. Try again later.",
            ),
          });
        } else if (outcome.kind === "offline") {
          addToast({
            tone: "error",
            title: t("You're offline"),
            detail: t("Reconnect and try cancelling again."),
          });
        } else {
          addToast({
            tone: "error",
            title: t("Could not cancel suggestion"),
            detail: outcome.error,
          });
        }
      },
    );
  }

  const handleShowHistory = () => {
    if (demo) {
      contextMenu.close();
      setDemoAction("history");
      return;
    }
    setHistoryQuery(game.name);
    setHistoryGameKey(game.historyGameKey);
    setActiveView("history");
    contextMenu.close();
  };

  const handleStartTimer = () => {
    contextMenu.close();
    if (demo) {
      startSample("start-timer");
      setSampleTimerStartedAt(new Date().toISOString());
      finishSample(
        t(
          "Sample timer started. Stop it from the same menu; on your own games also in Now Playing.",
        ),
      );
      return;
    }
    startGameTimer({
      gameId: game.gameId,
      igdbId: game.igdbId,
      gameName: game.name,
      coverUrl: game.coverUrl,
      source: game.source,
      exeName: game.exeNames[0] ?? "",
      communitySuggestionId: game.communitySuggestionId,
      communitySuggestionVerified: game.communitySuggestionVerified,
      communitySuggestionStatus: game.communitySuggestionStatus,
      communitySuggestionNote: game.communitySuggestionNote,
    });
  };

  /** A session lands on a sample: in the list that counts its sessions, or
   *  on the card itself. */
  const addSampleSession = (durationSeconds: number) => {
    if (demoTotal !== null) setDemoTotal(demoTotal + durationSeconds);
    if (onDemoPlaytimeLogged) onDemoPlaytimeLogged(durationSeconds);
    else
      setDemoLogged((current) => ({
        seconds: current.seconds + durationSeconds,
        sessions: current.sessions + 1,
      }));
  };

  const handleStopSampleTimer = () => {
    contextMenu.close();
    if (!sampleTimerSession) return;
    startSample("stop-timer");
    const seconds = playedSeconds(sampleTimerSession, Date.now());
    setSampleTimerStartedAt(null);
    if (seconds > 0) addSampleSession(seconds);
    finishSample(
      t(
        "Sample timer stopped after {{time}}. On your own games that time becomes a session.",
        { time: formatClock(seconds) },
      ),
    );
  };

  const handleAddPlaytime = (
    durationSeconds: number,
    endedAt: string,
    playthroughId?: string,
  ) => {
    if (demo) {
      setShowAddPlaytime(false);
      addSampleSession(durationSeconds);
      addToast({
        tone: "success",
        title: t("Tutorial session added"),
        detail: t(
          "{{duration}} was added to the sample. It now shows {{duration2}} across {{sessionCount}} sessions. Nothing was saved.",
          {
            duration: formatDuration(durationSeconds, showDurationDays),
            duration2: formatDuration(
              game.totalSeconds + durationSeconds,
              showDurationDays,
            ),
            sessionCount: game.sessionCount + 1,
          },
        ),
      });
      emitTourEvent("mygames.demo-session-logged");
      // The card itself shows the result: its playtime and sessions grew.
      finishSample(undefined);
      return;
    }
    addManualSession({
      gameId: game.gameId,
      igdbId: game.igdbId,
      gameName: game.name,
      coverUrl: game.coverUrl,
      source: game.source,
      exeName: game.exeNames[0] ?? "",
      durationSeconds,
      endedAt,
      playthroughId,
      communitySuggestionId: game.communitySuggestionId,
      communitySuggestionVerified: game.communitySuggestionVerified,
      communitySuggestionStatus: game.communitySuggestionStatus,
      communitySuggestionNote: game.communitySuggestionNote,
    });
    addToast({
      tone: "success",
      title: t("Playtime added"),
      detail: t("{{duration}} added to {{name}}.", {
        duration: formatDuration(durationSeconds, showDurationDays),
        name: game.name,
      }),
    });
    setShowAddPlaytime(false);
  };

  const handleAdjustPlaytime = (targetSeconds: number) => {
    if (demo) {
      setShowAdjustPlaytime(false);
      if (onDemoTotalAdjusted) onDemoTotalAdjusted(targetSeconds);
      else setDemoTotal(targetSeconds);
      finishSample(
        t("Sample total updated to {{duration}}. No session was added.", {
          duration: formatDuration(targetSeconds),
        }),
      );
      return;
    }
    try {
      setGamePlaytime({
        gameId: game.gameId,
        igdbId: game.igdbId,
        gameName: game.name,
        coverUrl: game.coverUrl,
        source: game.source,
        exeName: game.exeNames[0] ?? "",
        targetSeconds,
        communitySuggestionId: game.communitySuggestionId,
        communitySuggestionVerified: game.communitySuggestionVerified,
        communitySuggestionStatus: game.communitySuggestionStatus,
        communitySuggestionNote: game.communitySuggestionNote,
        aliases: game.aliases,
      });
      addToast({
        tone: "success",
        title: t("Playtime adjusted"),
        detail: t(
          "{{name}} now has {{duration}} of playtime. History was not changed.",
          {
            name: game.name,
            duration: formatDuration(targetSeconds, showDurationDays),
          },
        ),
      });
      setShowAdjustPlaytime(false);
    } catch (error) {
      addToast({
        tone: "error",
        title: t("Could not adjust playtime"),
        detail: formatError(error),
      });
    }
  };

  async function saveCover(file: File | Blob | null) {
    if (!file || coverBusy) return;

    setCoverBusy(true);
    try {
      if (canEditCover) {
        await setCustomGameCover(game.gameId, file);
      } else {
        await setPickedCoverFile(
          pickedCoverKey(useAppStore.getState(), {
            ...game,
            gameName: game.name,
          }),
          file,
        );
      }
      addToast({
        tone: "success",
        title: t("Cover updated"),
        detail: t("{{name}} now uses the selected cover.", { name: game.name }),
      });
    } catch (error) {
      addToast({
        tone: "error",
        title: t("Cover update failed"),
        detail: formatError(error),
      });
    } finally {
      setCoverBusy(false);
      if (coverInputRef.current) coverInputRef.current.value = "";
    }
  }

  // Any game can carry its own banner, also one IGDB and SteamGridDB do not
  // know; it is stored like a SteamGridDB pick.
  async function saveBanner(file: File | Blob | null) {
    if (!file || bannerBusy) return;

    setBannerBusy(true);
    try {
      await setPickedBannerFile(customHeroArtKey(game), file);
      addToast({
        tone: "success",
        title: t("Banner updated"),
        detail: t("{{name}} now uses the selected banner.", {
          name: game.name,
        }),
      });
    } catch (error) {
      addToast({
        tone: "error",
        title: t("Banner update failed"),
        detail: formatError(error),
      });
    } finally {
      setBannerBusy(false);
      if (bannerInputRef.current) bannerInputRef.current.value = "";
    }
  }

  /** Paste cover and Paste banner: the first image on the clipboard. */
  async function pasteArt(kind: "cover" | "banner") {
    contextMenu.close();
    if (!navigator.clipboard?.read) {
      addToast({
        tone: "error",
        title: t("Clipboard unavailable"),
        detail: t("This system does not expose image clipboard access."),
      });
      return;
    }

    try {
      const items = await navigator.clipboard.read();
      for (const item of items) {
        const imageType = item.types.find((type) => type.startsWith("image/"));
        if (!imageType) continue;
        const image = await item.getType(imageType);
        await (kind === "cover" ? saveCover(image) : saveBanner(image));
        return;
      }

      addToast({
        tone: "error",
        title: t("No image in clipboard"),
        detail:
          kind === "cover"
            ? t("Copy an image, then try Paste cover again.")
            : t("Copy an image, then try Paste banner again."),
      });
    } catch (error) {
      addToast({
        tone: "error",
        title:
          kind === "cover" ? t("Paste cover failed") : t("Paste banner failed"),
        detail: formatError(error),
      });
    }
  }

  function handleResetPickedCover() {
    useAppStore.getState().setCustomCoverArt(
      pickedCoverKey(useAppStore.getState(), {
        ...game,
        gameName: game.name,
      }),
      null,
    );
    addToast({
      tone: "info",
      title: t("Cover reset"),
      detail: t("{{name}} is back to its automatic cover.", {
        name: game.name,
      }),
    });
    contextMenu.close();
  }

  function handleClearCover() {
    clearCustomGameCover(game.gameId);
    addToast({
      tone: "success",
      title: t("Cover removed"),
      detail: t("{{name}} no longer uses a custom cover.", { name: game.name }),
    });
    contextMenu.close();
  }

  function openMenuBelow(element: HTMLElement) {
    const rect = element.getBoundingClientRect();
    contextMenu.openAt({ x: rect.left, y: rect.bottom + 6 });
  }

  function openDemoMenu(element: HTMLElement) {
    const card = element.closest("article") ?? element;
    const rect = card.getBoundingClientRect();
    contextMenu.openAt({
      x: rect.left + rect.width / 2,
      y: rect.top + Math.min(rect.height / 2, 160),
    });
  }

  /** Play while another game runs asks "Close A and start B?" first. */
  function askToCloseOtherGames(start: () => void) {
    if (demo) return false;
    const others = useAppStore
      .getState()
      .activeSessions.filter(
        (session) =>
          !session.timer &&
          !session.console &&
          !game.aliases.some(
            (alias) =>
              session.gameId === alias.gameId &&
              (session.source ?? null) === alias.source,
          ),
      );
    if (others.length === 0) return false;
    setCloseRequest({ sessions: others, start });
    return true;
  }

  async function handleLaunch(
    target = primaryLaunchTarget,
    alongsideOthers = false,
  ) {
    contextMenu.close();
    if (demo) {
      // The entry it came from (Play, Launch options › Play) is set there.
      // Show the usual Starting… state first; the sample finishes on a timer.
      if (demoLaunchPath) {
        setLaunching(true);
        return;
      }
      const message = t(
        "This sample has no saved launch file. Set one in Launch options to restore Play.",
      );
      emitTourEvent("mygames.demo-launch-attempted", message);
      finishSample(message);
      return;
    }
    if (!target) {
      addToast({
        tone: "info",
        title: t("No launch file saved"),
        detail: canConfigureLaunch
          ? t(
              "Start {{name}} normally once, or set its launch file from the right-click menu.",
              { name: game.name },
            )
          : t(
              "{{name}} does not have a Windows .exe that PlayCounter can launch directly. Use its normal launcher.",
              { name: game.name },
            ),
      });
      return;
    }
    if (hasActiveSession) {
      addToast({
        tone: "info",
        title: t("{{name}} is already running", { name: game.name }),
        detail: t("PlayCounter is already tracking this game."),
      });
      return;
    }
    if (launching || launchBlocked) {
      addToast({
        tone: "info",
        title: t("A game is already starting"),
        detail: t("Wait for PlayCounter to finish the current launch first."),
      });
      return;
    }
    if (
      !alongsideOthers &&
      askToCloseOtherGames(() => void handleLaunch(target, true))
    ) {
      return;
    }
    if (!onAcquireLaunch(launchKey)) {
      addToast({
        tone: "info",
        title: t("A game is already starting"),
        detail: t("Wait for PlayCounter to finish the current launch first."),
      });
      return;
    }
    setLaunching(true);
    let keepLaunchFeedback = false;
    try {
      const outcome = await launchGame(target);
      if (outcome === "busy") {
        addToast({
          tone: "info",
          title: t("{{name}} is starting", { name: game.name }),
          detail: t("PlayCounter already sent the launch request."),
        });
        return;
      }
      keepLaunchFeedback = true;
      hideToTrayWhenGameStarts(game.aliases);
      markLaunchedGameSeen(game);
      void scanProcessesNow().catch((error) =>
        console.warn("post-launch process scan failed", error),
      );
    } catch (error) {
      const message = launchErrorMessage(error, game.name);
      addToast({ tone: "error", ...message });
      void forgetUninstalledLibraryInstalls(error, game.libraryImports);
    } finally {
      if (!keepLaunchFeedback) {
        setLaunching(false);
        onReleaseLaunch(launchKey);
      }
    }
  }

  async function handleEmulatorLaunch(
    mapping: (typeof gameEmulatorMappings)[number],
    alongsideOthers = false,
  ) {
    contextMenu.close();
    if (hasActiveSession) {
      addToast({
        tone: "info",
        title: t("{{name}} is already running", { name: game.name }),
        detail: t("PlayCounter is already tracking this game."),
      });
      return;
    }
    if (
      !alongsideOthers &&
      !launching &&
      !launchBlocked &&
      askToCloseOtherGames(() => void handleEmulatorLaunch(mapping, true))
    ) {
      return;
    }
    if (launching || launchBlocked || !onAcquireLaunch(launchKey)) {
      addToast({
        tone: "info",
        title: t("A game is already starting"),
        detail: t("Wait for PlayCounter to finish the current launch first."),
      });
      return;
    }

    setLaunching(true);
    let keepLaunchFeedback = false;
    try {
      const outcome = await launchEmulatorGame(mapping);
      if (outcome.kind === "busy") {
        addToast({
          tone: "info",
          title: t("{{name}} is starting", { name: game.name }),
          detail: t("PlayCounter already sent the launch request."),
        });
        return;
      }
      if (outcome.kind === "hostRunning") {
        addToast({
          tone: "info",
          title: t("{{label}} is still busy", { label: mapping.label }),
          detail: t(
            "Stop the current emulated game first. PlayCounter only replaces {{label}} automatically when it is safely idle.",
            { label: mapping.label },
          ),
        });
        return;
      }
      keepLaunchFeedback = true;
      hideToTrayWhenGameStarts(game.aliases);
      markLaunchedGameSeen(game);
      void scanProcessesNow().catch((error) =>
        console.warn("post-launch process scan failed", error),
      );
    } catch (error) {
      addToast({
        tone: "error",
        ...emulatorLaunchErrorMessage(error, game.name),
      });
    } finally {
      if (!keepLaunchFeedback) {
        setLaunching(false);
        onReleaseLaunch(launchKey);
      }
    }
  }

  /** Starts an installed game through the launcher it was imported from. */
  async function handleLauncherLaunch(
    providerId: "steam" | "xbox" | "epic" | "gog",
    entry: { externalId: string } | undefined,
    alongsideOthers = false,
  ) {
    if (!entry) return;
    contextMenu.close();
    if (hasActiveSession) {
      addToast({
        tone: "info",
        title: t("{{name}} is already running", { name: game.name }),
        detail: t("PlayCounter is already tracking this game."),
      });
      return;
    }
    if (
      !alongsideOthers &&
      !launching &&
      !launchBlocked &&
      askToCloseOtherGames(
        () => void handleLauncherLaunch(providerId, entry, true),
      )
    ) {
      return;
    }
    if (launching || launchBlocked || !onAcquireLaunch(launchKey)) {
      addToast({
        tone: "info",
        title: t("A game is already starting"),
        detail: t("Wait for PlayCounter to finish the current launch first."),
      });
      return;
    }
    setLaunching(true);
    let keepLaunchFeedback = false;
    try {
      const provider = await import("../../library/providers").then((module) =>
        module.loadLibraryProvider(providerId),
      );
      await provider.launch(entry.externalId);
      keepLaunchFeedback = true;
      hideToTrayWhenGameStarts(game.aliases);
      markLaunchedGameSeen(game);
      void scanProcessesNow().catch((error) =>
        console.warn("post-launch process scan failed", error),
      );
    } catch (error) {
      if (shouldForgetLibraryInstallOnLaunchError(error)) {
        removeLibraryInstall(providerId, entry.externalId);
      }
      addToast({
        tone: "error",
        ...libraryLaunchErrorMessage(
          error,
          game.name,
          LIBRARY_PROVIDER_LABELS[providerId],
        ),
      });
    } finally {
      if (!keepLaunchFeedback) {
        setLaunching(false);
        onReleaseLaunch(launchKey);
      }
    }
  }

  const handleSteamLaunch = () =>
    handleLauncherLaunch("steam", steamLaunchEntry);
  const handleXboxLaunch = () => handleLauncherLaunch("xbox", xboxLaunchEntry);
  const handleEpicLaunch = () => handleLauncherLaunch("epic", epicLaunchEntry);
  // GOG games start their own start file; GOG GALAXY is not involved.
  const handleGogLaunch = () => handleLauncherLaunch("gog", gogLaunchEntry);

  async function handleInstallInSteam() {
    if (!steamImportEntry) return;
    contextMenu.close();
    try {
      const provider = await import("../../library/providers").then((module) =>
        module.loadLibraryProvider("steam"),
      );
      await provider.launch(steamImportEntry.externalId, "install");
    } catch (error) {
      addToast({
        tone: "error",
        title: t("Could not open {{name}} in Steam", { name: game.name }),
        detail: launchErrorDetail(error),
      });
    }
  }

  async function handleOpenInSteam() {
    if (!steamImportEntry) return;
    contextMenu.close();
    try {
      const provider = await import("../../library/providers").then((module) =>
        module.loadLibraryProvider("steam"),
      );
      await provider.launch(steamImportEntry.externalId, "store");
    } catch (error) {
      addToast({
        tone: "error",
        title: t("Could not open {{name}} in Steam", { name: game.name }),
        detail: launchErrorDetail(error),
      });
    }
  }
  async function handleOpenBattleNet() {
    if (!battleNetImportEntry) return;
    contextMenu.close();
    try {
      const { loadLibraryProvider } = await import("../../library/providers");
      const provider = await loadLibraryProvider("battlenet");
      await provider.launch(battleNetImportEntry.externalId, "store");
    } catch (error) {
      addToast({
        tone: "error",
        title: t("Could not open Battle.net"),
        detail:
          error instanceof Error
            ? error.message
            : t("Check that Battle.net is installed on this PC."),
      });
    }
  }

  async function handleOpenEpic() {
    if (!epicImportEntry) return;
    contextMenu.close();
    try {
      const { loadLibraryProvider } = await import("../../library/providers");
      const provider = await loadLibraryProvider("epic");
      await provider.launch(epicImportEntry.externalId, "store");
    } catch (error) {
      addToast({
        tone: "error",
        title: t("Could not open Epic Games"),
        detail: formatError(error),
      });
    }
  }

  async function handleOpenXboxApp() {
    if (!xboxImportEntry) return;
    contextMenu.close();
    try {
      const provider = await import("../../library/providers").then((module) =>
        module.loadLibraryProvider("xbox"),
      );
      await provider.launch(xboxImportEntry.externalId, "store");
    } catch (error) {
      addToast({
        tone: "error",
        title: t("Could not open the Xbox app"),
        detail: formatError(error),
      });
    }
  }

  async function handleSetEmulatorLaunchFile(
    mapping: (typeof gameEmulatorMappings)[number],
  ) {
    contextMenu.close();
    try {
      const target = await chooseEmulatorLaunchFile(mapping);
      if (!target) return;
      addToast({
        tone: "success",
        title: t("Launch file saved"),
        detail: t("{{name}} can now be started with {{label}}.", {
          name: game.name,
          label: mapping.label,
        }),
      });
    } catch (error) {
      addToast({
        tone: "error",
        title: t("Launch file not set"),
        detail: formatError(error),
      });
    }
  }

  function handleConfirmEmulatorCandidate(
    mapping: (typeof gameEmulatorMappings)[number],
  ) {
    contextMenu.close();
    const target = confirmEmulatorLaunchCandidate(mapping.contentKey);
    addToast(
      target
        ? {
            tone: "success",
            title: t("Detected launch file confirmed"),
            detail: t("{{name}} can now be started with {{label}}.", {
              name: game.name,
              label: mapping.label,
            }),
          }
        : {
            tone: "error",
            title: t("Detected file is no longer available"),
            detail: t(
              "Start {{name}} again or select its game file manually.",
              { name: game.name },
            ),
          },
    );
  }

  function handleForgetEmulatorLaunchFile(
    mapping: (typeof gameEmulatorMappings)[number],
  ) {
    contextMenu.close();
    forgetEmulatorLaunchTarget(mapping.contentKey);
    addToast({
      tone: "info",
      title: t("Launch file forgotten"),
      detail: t("Start {{name}} once or select its game file again.", {
        name: game.name,
      }),
    });
  }

  function handlePreferredLaunch() {
    if (demo) {
      startSample("play");
      void handleLaunch();
    } else if (manualTarget) {
      void handleLaunch(manualTarget);
    } else if (xboxLaunchEntry) {
      void handleXboxLaunch();
    } else if (primaryLaunchTarget) {
      void handleLaunch(primaryLaunchTarget);
    } else if (primaryEmulatorMapping && primaryEmulatorTarget) {
      void handleEmulatorLaunch(primaryEmulatorMapping);
    } else if (steamLaunchEntry) {
      void handleSteamLaunch();
    } else if (epicLaunchEntry) {
      void handleEpicLaunch();
    } else if (gogLaunchEntry) {
      void handleGogLaunch();
    } else {
      void handleLaunch();
    }
  }

  function handleLaunchFooterClick(element: HTMLElement) {
    if (sampleLaunch && !demoLaunchPath) {
      startSample("launch-file");
      setDemoAction("launch");
      return;
    }
    if (showPlayButton) {
      handlePreferredLaunch();
    } else if (showInstallInSteam) {
      void handleInstallInSteam();
    } else if (primaryEmulatorMapping && primaryEmulatorCandidate) {
      handleConfirmEmulatorCandidate(primaryEmulatorMapping);
    } else if (primaryEmulatorMapping) {
      void handleSetEmulatorLaunchFile(primaryEmulatorMapping);
    } else if (gameEmulatorMappings.length > 1) {
      openDemoMenu(element);
    } else {
      void handleSetLaunchFile();
    }
  }

  async function handleSetLaunchFile() {
    contextMenu.close();
    if (demo) {
      // No file picker on a sample: a dialog with its made-up file instead.
      startSample("launch-file");
      setDemoAction("launch");
      return;
    }
    try {
      const target = await chooseLaunchTarget(
        game.exeNames,
        {
          gameId: game.gameId,
          source: game.source,
        },
        game.aliases,
      );
      if (!target) return;
      addToast({
        tone: "success",
        title: t("Launch file saved"),
        detail: t("{{name}} can now be started from My Games.", {
          name: game.name,
        }),
      });
    } catch (error) {
      addToast({
        tone: "error",
        title: t("Launch file not set"),
        detail: formatError(error),
      });
    }
  }

  function handleForgetLaunchFile() {
    contextMenu.close();
    if (demo) {
      startSample("forget-launch-file");
      setDemoLaunchPath(null);
      finishSample(
        t("Sample launch path forgotten. Game history is unchanged."),
      );
      return;
    }
    if (!primaryLaunchTarget) return;
    if (manualTarget && primaryLaunchTarget === manualTarget) {
      forgetManualLaunchTarget(manualTarget.owner);
    } else {
      forgetLaunchTarget(primaryLaunchTarget.exeName);
    }
    addToast({
      tone: "info",
      title: t("Launch file forgotten"),
      detail: t("Start {{name}} once, or set its launch file again.", {
        name: game.name,
      }),
    });
  }

  async function handleOpenInExplorer() {
    contextMenu.close();
    if (demo) return sampleOnly("open-explorer", t("Open in Explorer"));
    if (!primaryLaunchTarget) return;
    try {
      await revealGameExecutable(primaryLaunchTarget);
    } catch (error) {
      addToast({
        tone: "error",
        title: t("Could not open the game file"),
        detail: formatError(error),
      });
    }
  }

  const requestMoveToPlayCounter = () => {
    contextMenu.close();
    setShowDetails(false);
    setShowMoveToPlayCounter(true);
  };
  const renderDetailsDialog = () =>
    showArtPicker ? (
      <ArtPickerDialog
        game={{
          gameId: game.gameId,
          source: game.source,
          igdbId: game.igdbId,
          name: game.name,
          canEditCover,
        }}
        initialTab={artPickerTab}
        sample={
          demo
            ? {
                current: demoArt,
                onPick: (tab, url) => {
                  setDemoArt((current) => ({ ...current, [tab]: url }));
                  finishSample(
                    tab === "cover"
                      ? t(
                          "Sample cover picked. Nothing was saved to your library.",
                        )
                      : t(
                          "Sample banner picked. Nothing was saved to your library.",
                        ),
                  );
                },
                onRestore: (tab) => {
                  setDemoArt((current) => ({ ...current, [tab]: null }));
                  finishSample(
                    tab === "cover"
                      ? t(
                          "Sample cover restored. Nothing was saved to your library.",
                        )
                      : t(
                          "Sample banner restored. Nothing was saved to your library.",
                        ),
                  );
                },
              }
            : undefined
        }
        onClose={() => setShowArtPicker(false)}
      />
    ) : showMoveToPlayCounter ? (
      <MoveToPlayCounterDialog
        games={[game]}
        onClose={() => setShowMoveToPlayCounter(false)}
      />
    ) : showDetails ? (
      <GameDetailsDialog
        // A guide's step can ask for another tab while Details is open.
        key={demo ? detailsTab : undefined}
        game={game}
        initialTab={detailsTab}
        launchKey={`${launchKey}:details`}
        launchBlocked={launchBlocked}
        onAcquireLaunch={onAcquireLaunch}
        onReleaseLaunch={onReleaseLaunch}
        onClose={() => {
          setShowDetails(false);
          // Looked at and closed: that is what a guide asks for.
          finishSample();
        }}
        onDemoHistory={() => {
          setShowDetails(false);
          setDemoAction("history");
        }}
        onMoveToPlayCounter={
          !demo && game.libraryImports.length > 0
            ? requestMoveToPlayCounter
            : undefined
        }
        onReportFile={
          demo
            ? undefined
            : (exeName) => {
                setShowDetails(false);
                openReport(exeName);
              }
        }
      />
    ) : null;

  // One menu for real cards and for both kinds of sample cards: an entry
  // added here shows on the samples too. On a sample, an entry runs its
  // sample version, or answers with sampleOnly when it cannot work there.
  // Every entry carries a `data-tour` name on samples, so a guide can ring it
  // (MyGamesSampleMenu.test.tsx compares the menus).
  const renderContextMenu = () => {
    if (!contextMenu.open) return null;
    // The flyouts of the practice library carry its menu's name: the guide
    // lets clicks through there without listing each one.
    const flyoutName = (name: string) =>
      libraryPractice ? "demo-library-menu" : sampleName(name);
    const journalMenu = (
      <GameJournalMenu
        heading={false}
        game={{ ...game, gameName: game.name }}
        onClose={contextMenu.close}
      />
    );
    const pinLabel =
      bannerShelf && !demo
        ? featuredInBanner
          ? t("Use library banner")
          : t("Pin to shelf banner")
        : featuredInBanner
          ? t("Unpin from banner")
          : t("Pin to banner");
    return (
      <ContextMenu
        open={contextMenu.open}
        position={contextMenu.position}
        onClose={contextMenu.close}
        returnFocusRef={contextMenu.anchorRef}
        ariaLabel={t("{{game}} actions", { game: game.name })}
        className="min-w-56"
        dataTour={
          libraryPractice
            ? "demo-library-menu"
            : sampleName("demo-context-menu")
        }
        // Focus on the first entry would close the flyout a guide's step
        // opened (see stage.flyout).
        focusFirstItem={!stage.flyout}
      >
        {showPlayButton ? (
          <ContextMenuItem
            icon={Play}
            dataTour={sampleName("demo-menu-play")}
            disabled={hasActiveSession || launching || (!demo && launchBlocked)}
            onClick={handlePreferredLaunch}
          >
            {t("Play")}
          </ContextMenuItem>
        ) : showInstallInSteam ? (
          <ContextMenuItem
            icon={Download}
            onClick={() => void handleInstallInSteam()}
          >
            {t("Install in Steam")}
          </ContextMenuItem>
        ) : null}
        <ContextMenuItem
          icon={Info}
          dataTour={sampleName("demo-menu-details")}
          onClick={() => {
            contextMenu.close();
            startSample("details");
            openDetails();
          }}
        >
          {t("Open Details")}
        </ContextMenuItem>
        {hasGameAchievements ? (
          <ContextMenuItem
            icon={Trophy}
            dataTour={sampleName("demo-menu-achievements")}
            onClick={() => {
              contextMenu.close();
              startSample("achievements");
              openDetails("achievements");
            }}
          >
            {t("Achievements")}
          </ContextMenuItem>
        ) : null}
        <ContextMenuItem
          dataTour={sampleName("demo-menu-show-history")}
          icon={History}
          onClick={() => {
            startSample("show-history");
            handleShowHistory();
          }}
        >
          {t("Show History")}
        </ContextMenuItem>
        <ContextMenuItem
          icon={featuredInBanner ? PinOff : Pin}
          dataTour={sampleName("demo-menu-pin-banner")}
          onClick={() => {
            // The banner above My Games is the player's own.
            if (demo) return sampleOnly("pin-banner", pinLabel);
            contextMenu.close();
            const featuredGame = featuredInBanner
              ? null
              : {
                  gameId: game.gameId,
                  source: game.source,
                  igdbId: game.igdbId,
                };
            if (bannerShelf) saveBannerShelf({ ...bannerShelf, featuredGame });
            else setLibraryFeaturedGame(featuredGame);
          }}
        >
          {pinLabel}
        </ContextMenuItem>
        <ContextMenuSeparator />
        {inSampleLibrary(journalMenu)}
        <ContextMenuSeparator />
        {showLaunchOptions ? (
          <ContextMenuSubmenu
            label={t("Launch options")}
            icon={FolderSearch}
            defaultOpen={stage.flyout === "demo-launch-menu"}
            dataTour={sampleName("demo-menu-launch-options")}
            menuDataTour={flyoutName("demo-launch-menu")}
          >
            {steamActions.showOpenInLauncher ? (
              <>
                {steamActions.showPlayInLauncher ? (
                  <ContextMenuItem
                    icon={Play}
                    disabled={hasActiveSession || launching || launchBlocked}
                    onClick={() => void handleSteamLaunch()}
                  >
                    {t("Play in Steam")}
                  </ContextMenuItem>
                ) : null}
                <ContextMenuItem
                  icon={ExternalLink}
                  onClick={() => void handleOpenInSteam()}
                >
                  {t("Open in Steam")}
                </ContextMenuItem>
              </>
            ) : null}
            {xboxActions.showOpenInLauncher ? (
              <>
                {xboxActions.showPlayInLauncher ? (
                  <ContextMenuItem
                    icon={Play}
                    disabled={hasActiveSession || launching || launchBlocked}
                    onClick={() => void handleXboxLaunch()}
                  >
                    {t("Play on Xbox")}
                  </ContextMenuItem>
                ) : null}
                <ContextMenuItem
                  icon={ExternalLink}
                  onClick={() => void handleOpenXboxApp()}
                >
                  {t("Open Xbox app")}
                </ContextMenuItem>
              </>
            ) : null}
            {!demo && isWindows && battleNetImportEntry ? (
              <>
                <ContextMenuItem
                  icon={ExternalLink}
                  onClick={() => void handleOpenBattleNet()}
                >
                  {t("Open Battle.net")}
                </ContextMenuItem>
              </>
            ) : null}
            {epicActions.showOpenInLauncher ? (
              <>
                {epicActions.showPlayInLauncher ? (
                  <ContextMenuItem
                    icon={Play}
                    disabled={hasActiveSession || launching || launchBlocked}
                    onClick={() => void handleEpicLaunch()}
                  >
                    {t("Play in Epic Games")}
                  </ContextMenuItem>
                ) : null}
                <ContextMenuItem
                  icon={ExternalLink}
                  onClick={() => void handleOpenEpic()}
                >
                  {t("Open Epic Games")}
                </ContextMenuItem>
              </>
            ) : null}
            {showPickLaunchFile ? (
              <ContextMenuItem
                icon={FolderSearch}
                onClick={() => {
                  contextMenu.close();
                  setSettingLaunchFile(true);
                }}
              >
                {t("Set launch file…")}
              </ContextMenuItem>
            ) : null}
            {(demo ? sampleLaunch : canConfigureLaunch) ? (
              <>
                {launchFiles.map((target) => {
                  const blocked = !demo && launchBlocked;
                  return (
                    <ContextMenuItem
                      key={target.exeName.toLowerCase()}
                      icon={Play}
                      dataTour={sampleName("demo-menu-launch-play")}
                      disabled={hasActiveSession || launching || blocked}
                      title={
                        hasActiveSession
                          ? t("Already running")
                          : launching
                            ? t("Starting…")
                            : blocked
                              ? t("Another game is starting")
                              : undefined
                      }
                      onClick={() => {
                        startSample("launch-play");
                        void handleLaunch(target);
                      }}
                    >
                      {launchFiles.length > 1
                        ? t("Play ({{exeName}})", {
                            exeName: target.exeName,
                          })
                        : t("Play")}
                    </ContextMenuItem>
                  );
                })}
                <ContextMenuItem
                  icon={FolderSearch}
                  dataTour={sampleName("demo-menu-launch-file")}
                  onClick={() => void handleSetLaunchFile()}
                >
                  {launchFiles.length > 0
                    ? t("Change launch file…")
                    : t("Set launch file…")}
                </ContextMenuItem>
                {launchFiles[0] ? (
                  <ContextMenuItem
                    icon={FolderOpen}
                    dataTour={sampleName("demo-menu-open-explorer")}
                    title={launchFiles[0].path}
                    onClick={() => void handleOpenInExplorer()}
                  >
                    {t("Open in Explorer")}
                  </ContextMenuItem>
                ) : null}
                {launchFiles.length > 0 ? (
                  <ContextMenuItem
                    icon={Trash2}
                    dataTour={sampleName("demo-menu-forget-launch-file")}
                    onClick={handleForgetLaunchFile}
                  >
                    {t("Forget launch file")}
                  </ContextMenuItem>
                ) : null}
              </>
            ) : null}
            {!demo &&
            canLaunchExecutables &&
            gameEmulatorMappings.length > 0 ? (
              <>
                {gameEmulatorMappings.map((mapping) => {
                  const target = resolveEmulatorLaunchTarget(
                    mapping.contentKey,
                    emulatorAutoLaunchTargets,
                    emulatorManualLaunchTargets,
                  );
                  const candidate = emulatorLaunchCandidates.get(
                    mapping.contentKey,
                  );
                  return (
                    <Fragment key={mapping.contentKey}>
                      {target ? (
                        <ContextMenuItem
                          icon={Play}
                          disabled={
                            hasActiveSession || launching || launchBlocked
                          }
                          onClick={() => void handleEmulatorLaunch(mapping)}
                        >
                          {t("Play with {{label}} · {{display}}", {
                            label: mapping.label,
                            display: mapping.display,
                          })}
                        </ContextMenuItem>
                      ) : candidate ? (
                        <ContextMenuItem
                          icon={Check}
                          onClick={() =>
                            handleConfirmEmulatorCandidate(mapping)
                          }
                        >
                          {t("Use detected {{displayName}}", {
                            displayName: candidate.displayName,
                          })}
                        </ContextMenuItem>
                      ) : null}
                      <ContextMenuItem
                        icon={FolderSearch}
                        onClick={() =>
                          void handleSetEmulatorLaunchFile(mapping)
                        }
                      >
                        {target
                          ? t("Change {{emulator}} game file…", {
                              emulator: mapping.label,
                            })
                          : t("Set {{emulator}} game file…", {
                              emulator: mapping.label,
                            })}
                      </ContextMenuItem>
                      {target ? (
                        <ContextMenuItem
                          icon={Trash2}
                          onClick={() =>
                            handleForgetEmulatorLaunchFile(mapping)
                          }
                        >
                          {t("Forget {{label}} game file", {
                            label: mapping.label,
                          })}
                        </ContextMenuItem>
                      ) : null}
                    </Fragment>
                  );
                })}
              </>
            ) : null}
          </ContextMenuSubmenu>
        ) : null}
        <ContextMenuSubmenu
          label={t("Playtime")}
          defaultOpen={stage.flyout === "demo-playtime-menu"}
          icon={Clock3}
          dataTour={sampleName("demo-menu-playtime")}
          menuDataTour={flyoutName("demo-playtime-menu")}
        >
          <ContextMenuItem
            dataTour={sampleName("demo-menu-log-session")}
            icon={ClockPlus}
            onClick={() => {
              contextMenu.close();
              openLogSession("log-session");
            }}
          >
            {t("Log missed session")}
          </ContextMenuItem>
          <ContextMenuItem
            dataTour={sampleName("demo-menu-adjust-playtime")}
            icon={Clock3}
            onClick={() => {
              contextMenu.close();
              startSample("adjust-playtime");
              setShowAdjustPlaytime(true);
            }}
          >
            {t("Adjust total playtime")}
          </ContextMenuItem>
          {timerSession ? (
            <StopTimerMenuItem
              session={timerSession}
              dataTour={sampleName("demo-menu-stop-timer")}
              onClick={() => {
                if (demo) return handleStopSampleTimer();
                contextMenu.close();
                void stopGameTimer(timerSession.id);
              }}
            />
          ) : !hasActiveSession ? (
            <ContextMenuItem
              icon={Timer}
              dataTour={sampleName("demo-menu-start-timer")}
              onClick={handleStartTimer}
            >
              {t("Start timer")}
            </ContextMenuItem>
          ) : null}
        </ContextMenuSubmenu>
        <ContextMenuSubmenu
          label={t("Appearance")}
          icon={Palette}
          defaultOpen={stage.flyout === "demo-appearance-menu"}
          dataTour={sampleName("demo-menu-appearance")}
          menuDataTour={flyoutName("demo-appearance-menu")}
        >
          {canEditCover ? (
            <ContextMenuItem
              dataTour={sampleName("demo-menu-rename")}
              icon={Pencil}
              onClick={() => {
                contextMenu.close();
                startSample("rename");
                setRenameName(game.name);
                setShowRename(true);
              }}
            >
              {t("Rename Game")}
            </ContextMenuItem>
          ) : null}
          {/* Artwork of a sample is bundled: each entry answers with a
              sample result. */}
          <ContextMenuItem
            icon={ImagePlus}
            dataTour={sampleName("demo-menu-choose-banner")}
            onClick={() => {
              startSample("choose-banner");
              contextMenu.close();
              setArtPickerTab("banner");
              setShowArtPicker(true);
            }}
          >
            {t("Choose banner…")}
          </ContextMenuItem>
          <ContextMenuItem
            icon={ImagePlus}
            dataTour={sampleName("demo-menu-upload-banner")}
            onClick={() => {
              if (demo) return sampleOnly("upload-banner", t("Upload banner"));
              contextMenu.close();
              bannerInputRef.current?.click();
            }}
          >
            {t("Upload banner")}
          </ContextMenuItem>
          <ContextMenuItem
            icon={Clipboard}
            dataTour={sampleName("demo-menu-paste-banner")}
            onClick={() =>
              demo
                ? sampleOnly("paste-banner", t("Paste banner"))
                : void pasteArt("banner")
            }
          >
            {t("Paste banner")}
          </ContextMenuItem>
          <ContextMenuItem
            icon={ImagePlus}
            dataTour={sampleName("demo-menu-choose-cover")}
            onClick={() => {
              startSample("choose-cover");
              contextMenu.close();
              setArtPickerTab("cover");
              setShowArtPicker(true);
            }}
          >
            {t("Choose cover…")}
          </ContextMenuItem>
          <ContextMenuItem
            icon={ImagePlus}
            dataTour={sampleName("demo-menu-upload-cover")}
            onClick={() => {
              if (demo) return sampleOnly("upload-cover", t("Upload cover"));
              contextMenu.close();
              coverInputRef.current?.click();
            }}
          >
            {t("Upload cover")}
          </ContextMenuItem>
          <ContextMenuItem
            dataTour={sampleName("demo-menu-paste-cover")}
            icon={Clipboard}
            onClick={() =>
              demo
                ? sampleOnly("paste-cover", t("Paste Cover"))
                : void pasteArt("cover")
            }
          >
            {t("Paste Cover")}
          </ContextMenuItem>
          {canEditCover && game.coverUrl ? (
            <ContextMenuItem
              dataTour={sampleName("demo-menu-delete-cover")}
              icon={Trash2}
              onClick={() =>
                demo
                  ? sampleOnly("delete-cover", t("Delete Cover"))
                  : handleClearCover()
              }
            >
              {t("Delete Cover")}
            </ContextMenuItem>
          ) : !canEditCover &&
            (coverPicked || (demo && demoArt.cover !== null)) ? (
            <ContextMenuItem
              icon={RotateCcw}
              dataTour={sampleName("demo-menu-restore-cover")}
              onClick={() => {
                if (!demo) return handleResetPickedCover();
                contextMenu.close();
                startSample("restore-cover");
                setDemoArt((current) => ({ ...current, cover: null }));
                finishSample(
                  t(
                    "Sample cover restored. Nothing was saved to your library.",
                  ),
                );
              }}
            >
              {t("Restore Cover")}
            </ContextMenuItem>
          ) : null}
        </ContextMenuSubmenu>
        {showMatchingActions ? (
          <ContextMenuSubmenu
            label={t("Matching")}
            icon={Search}
            defaultOpen={stage.flyout === "demo-matching-menu"}
            dataTour={sampleName("demo-menu-matching")}
            menuDataTour={flyoutName("demo-matching-menu")}
          >
            {canCheckMatches ? (
              <ContextMenuItem
                dataTour={sampleName("demo-menu-check-matches")}
                icon={Search}
                onClick={() => {
                  contextMenu.close();
                  startSample("check-matches");
                  openMatchCheck();
                }}
              >
                {t("Check for Matches")}
              </ContextMenuItem>
            ) : null}
            {canChangeGame ? (
              <ContextMenuItem
                icon={Replace}
                dataTour={sampleName("demo-menu-change-game")}
                onClick={() => {
                  if (!demo) return openChangeGame();
                  // The bundled sample search, never the real one.
                  contextMenu.close();
                  startSample("change-game");
                  setDemoAction("matching");
                }}
              >
                {t("Change Game…")}
              </ContextMenuItem>
            ) : null}
            {game.source && game.exeNames[0] ? (
              <>
                {pendingCommunitySuggestion ? (
                  <ContextMenuItem
                    icon={RotateCcw}
                    onClick={() => {
                      contextMenu.close();
                      setCancelSuggestionTarget(pendingCommunitySuggestion);
                    }}
                  >
                    {t("Cancel Suggestion")}
                  </ContextMenuItem>
                ) : canSuggestToCommunity ? (
                  <ContextMenuItem
                    dataTour={sampleName("demo-menu-suggest-community")}
                    icon={Send}
                    onClick={() => {
                      contextMenu.close();
                      if (demo) {
                        startSample("suggest-community");
                        setDemoAction("matching");
                        return;
                      }
                      void handleShareAction();
                    }}
                  >
                    {t("Suggest to Community")}
                  </ContextMenuItem>
                ) : null}
                {canReportMatch ? (
                  <>
                    <ContextMenuItem
                      dataTour={sampleName("demo-menu-report-match")}
                      icon={Flag}
                      onClick={() => {
                        contextMenu.close();
                        startSample("report-match");
                        openReport();
                      }}
                    >
                      {t("Report Wrong Match")}
                    </ContextMenuItem>
                    {canConvertToCustom ? (
                      <ContextMenuItem
                        dataTour={sampleName("demo-menu-convert-custom")}
                        icon={Gamepad2}
                        onClick={() => {
                          contextMenu.close();
                          startSample("convert-custom");
                          openConvert();
                        }}
                      >
                        {t("Convert to Custom Game")}
                      </ContextMenuItem>
                    ) : null}
                  </>
                ) : null}
              </>
            ) : null}
            {canMoveToPlayCounter ? (
              <ContextMenuItem
                icon={MoveRight}
                onClick={requestMoveToPlayCounter}
              >
                {t("Move to PlayCounter")}
              </ContextMenuItem>
            ) : null}
          </ContextMenuSubmenu>
        ) : null}
        <ContextMenuSeparator />
        {onStopTracking || demo ? (
          <ContextMenuItem
            dataTour={sampleName("demo-menu-ignore")}
            icon={Ban}
            onClick={() => {
              if (demo) {
                startSample("ignore");
                setDemoAction("ignore");
              } else onStopTracking?.(game);
              contextMenu.close();
            }}
          >
            {t("Ignore Game")}
          </ContextMenuItem>
        ) : null}
        <ContextMenuItem
          dataTour={sampleName("demo-menu-remove")}
          icon={Trash2}
          danger
          onClick={() => {
            if (demo) {
              startSample("remove");
              setDemoAction("remove");
            } else onRemove(game);
            contextMenu.close();
          }}
        >
          {t("Remove from Library")}
        </ContextMenuItem>
      </ContextMenu>
    );
  };

  // Looked at and closed: what a step that rings Show History asks for.
  const closeDemoAction = () => {
    setDemoAction(null);
    finishSample();
  };
  const renderDemoAction = () => {
    if (!demo || !demoAction) return null;
    if (demoAction === "matching")
      return (
        <TourSampleSearch
          exeName={game.exeNames[0] ?? TOUR_DEMO_GAME.exeName}
          onClose={() => setDemoAction(null)}
          onConfirm={(choice) => {
            // A game the player added stays their own after Change Game….
            setDemoIdentity({
              name: choice.name,
              source: originalGame.source === "custom" ? "custom" : "igdb",
            });
            setDemoAction(null);
            finishSample(
              t(
                "Sample reviewed as {{name}}. Nothing was submitted or saved to your library.",
                { name: choice.name },
              ),
            );
          }}
        />
      );
    if (demoAction === "ignore")
      return (
        <StopTrackingDialog
          demo
          game={{
            gameId: game.gameId,
            source: game.source ?? "community",
            name: game.name,
            exeNames: game.exeNames,
            emulatorLabels: game.emulatorLabels,
            sessionCount: game.sessionCount,
            aliases: game.aliases,
          }}
          onCancel={() => setDemoAction(null)}
          onConfirm={(clearHistory) => {
            setDemoAction(null);
            setDemoRemoved(true);
            finishSample(
              clearHistory
                ? t(
                    "Sample ignored and its history cleared. Nothing on this PC was blocked.",
                  )
                : t(
                    "Sample ignored. Its history is kept, and nothing on this PC was blocked.",
                  ),
            );
          }}
        />
      );
    if (demoAction === "remove")
      return (
        <RemoveGameDialog
          demo
          game={game}
          onCancel={() => setDemoAction(null)}
          onConfirm={(clearHistory) => {
            setDemoAction(null);
            setDemoRemoved(true);
            finishSample(
              clearHistory
                ? t(
                    "Sample removed together with its history, notes, playthroughs, and shelf membership.",
                  )
                : t(
                    "Sample removed. Its history, notes, playthroughs, and shelf membership are kept.",
                  ),
            );
          }}
        />
      );
    return (
      <Modal
        dataTour="demo-game-action-dialog"
        backdropDataTour="demo-library-modal"
        labelId="demo-game-action-title"
        size="xl"
        title={
          demoAction === "history"
            ? t("Sample history")
            : t("Sample launch file")
        }
        onClose={closeDemoAction}
        footer={
          <Button data-tour="demo-game-action-done" onClick={closeDemoAction}>
            {t("Done")}
          </Button>
        }
      >
        {demoAction === "history" ? (
          <StatsPractice game={game} />
        ) : (
          <div className="grid gap-4 text-sm">
            <p className="break-all">
              {demoLaunchPath ?? t("No launch file saved for this sample.")}
            </p>
            <p className="text-text-muted">
              {t(
                "Choose a sample file or forget it. A real file picker would let you select the game's executable; this practice never opens or starts a program.",
              )}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                onClick={() => {
                  setDemoLaunchPath(TOUR_DEMO_GAME.exePath);
                  emitTourEvent(
                    "demo.action-completed",
                    t(
                      "Sample launch file selected. The path is local to this exercise.",
                    ),
                  );
                }}
              >
                {t("Use sample {{file}}", { file: TOUR_DEMO_GAME.exeName })}
              </Button>
              <Button
                disabled={!demoLaunchPath}
                onClick={() => {
                  setDemoLaunchPath(null);
                  emitTourEvent(
                    "demo.action-completed",
                    t(
                      "Sample launch path forgotten. Game history is unchanged.",
                    ),
                  );
                }}
              >
                {t("Forget sample file")}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    );
  };

  const demoCardProps = demo
    ? {
        "data-tour": "demo-game-card",
        "data-tour-game-id": game.gameId,
        onKeyDown: libraryPractice
          ? (event: React.KeyboardEvent<HTMLElement>) => {
              if (
                event.key === "ContextMenu" ||
                (event.shiftKey && event.key === "F10")
              ) {
                event.preventDefault();
                const rect = event.currentTarget.getBoundingClientRect();
                contextMenu.openAt({ x: rect.left + 20, y: rect.top + 40 });
              }
            }
          : undefined,
      }
    : {};

  // The card's dialogs, in both layouts. Alone (detailsOnly) they are the
  // Details that Now Playing and the banner open, with every action.
  const renderDialogs = () => (
    <>
      {renderContextMenu()}
      {renderDetailsDialog()}
      {launchFileDialog}
      {closeGameDialog}
      {renderDemoAction()}
      {sampleLibrary ? (
        // The sample's own journal, opened from its menu or cover.
        <PersonalLibraryContext.Provider value={sampleLibrary}>
          <GameJournalHost />
        </PersonalLibraryContext.Provider>
      ) : null}
      {showAddPlaytime ? (
        <AddPlaytimeDialog
          game={game}
          demo={demo}
          onCancel={() => {
            setShowAddPlaytime(false);
            if (demo) finishSample();
          }}
          onConfirm={handleAddPlaytime}
        />
      ) : null}
      {showAdjustPlaytime ? (
        <AdjustPlaytimeDialog
          game={game}
          disabled={hasActiveSession}
          onCancel={() => setShowAdjustPlaytime(false)}
          onConfirm={handleAdjustPlaytime}
        />
      ) : null}
      {showMatchCheck ? (
        checksLibraryGame ? (
          <LibraryImportMatchCheckDialog
            apiEndpoint={apiEndpoint}
            entry={matchCheckImportEntry?.entry}
            install={matchCheckImportEntry?.install}
            playcounterGame={playcounterMatchEntry}
            ignoredProcesses={ignoredProcesses}
            offeredExecutableMatches={matchOffer?.executableMatches}
            onCancel={() => setShowMatchCheck(false)}
            onApplied={(executableNames) => {
              setShowMatchCheck(false);
              addToast({
                tone: "success",
                title: t("Match applied"),
                detail: t("{{join}} will now be tracked as {{name}}.", {
                  join: executableNames.join(", "),
                  name: game.name,
                }),
              });
            }}
          />
        ) : (
          <MatchCheckDialog
            game={game}
            // A sample checks its one file against bundled matches; nothing
            // is looked up, and the player's own files play no part.
            sampleMatches={demo ? tourSampleMatches() : undefined}
            exeName={demo ? (game.exeNames[0] ?? "") : (flowExeName ?? "")}
            current={
              demo ? { gameId: game.gameId, source: game.source } : flowFileGame
            }
            onCancel={() => setShowMatchCheck(false)}
            onApply={handleApplyMatch}
            onReport={() => {
              setShowMatchCheck(false);
              if (demo) startSample("report-match");
              openReport(demo ? undefined : flowExeName);
            }}
            onSearchCommunity={
              demo
                ? () => {
                    setShowMatchCheck(false);
                    setDemoAction("matching");
                  }
                : canSuggestToCommunity || sharedFileSearch
                  ? () => {
                      setShowMatchCheck(false);
                      openSearch();
                    }
                  : undefined
            }
          />
        )
      ) : null}
      {reportOpen ? (
        <ReportWrongMatchDialog
          demo={demo}
          exeName={demo ? (game.exeNames[0] ?? "") : (matchFile ?? "")}
          gameName={game.name}
          coverUrl={shownCover}
          files={demo ? undefined : databaseFiles}
          onPickFile={setMatchFile}
          onCancel={() => setReportOpen(false)}
          onDifferentGame={() => {
            setReportOpen(false);
            if (demo) setDemoAction("matching");
            else if (sharedFileSearch) openSearch();
            else setShareOpen(true);
          }}
          onNotAGame={(exeName) => {
            if (demo) {
              setReportOpen(false);
              setDemoRemoved(true);
              finishSample(t("Sample ignored. No anonymous report was sent."));
            } else void handleNegativeReport(exeName);
          }}
          // A sample offers every answer the real dialog has; each one ends
          // with a sample result and changes nothing.
          onSoftware={() => {
            setReportOpen(false);
            if (!demo) return setSoftwareOpen(true);
            finishSample(
              t(
                "Sample counted as an app. On your own games its time moves to the Software page.",
              ),
            );
          }}
          onIgnoreApp={(exeName) => {
            if (!demo) return handleIgnoreApp(exeName);
            setReportOpen(false);
            setDemoRemoved(true);
            finishSample(
              t("Sample ignored as an app. Nothing was reported or blocked."),
            );
          }}
          onNotThisGame={(exeName) => {
            if (!demo) return void handleNotThisGame(exeName);
            setReportOpen(false);
            finishSample(
              t(
                "{{file}} no longer counts for the sample. Nothing was reported or saved.",
                { file: exeName },
              ),
            );
          }}
        />
      ) : null}
      {softwareOpen && flowExeName ? (
        <SoftwareDialog
          exeName={flowExeName}
          suggestedName={exeProductName(
            peekExeDetails(
              useAppStore
                .getState()
                .launchTargets.get(flowExeName.toLowerCase())?.path,
            ),
            flowExeName,
          )}
          tracked={{ gameName: game.name }}
          isOffline={isOffline}
          onClose={() => setSoftwareOpen(false)}
        />
      ) : null}
      {cancelSuggestionTarget ? (
        <CancelCommunitySuggestionDialog
          gameName={game.name}
          exeName={cancelSuggestionTarget.exeName}
          isOffline={isOffline}
          onCancel={() => setCancelSuggestionTarget(null)}
          onConfirm={() => handleCancelSuggestion(cancelSuggestionTarget)}
        />
      ) : null}
      {confirmShareOpen && primaryLocalLink ? (
        <SuggestToCommunityDialog
          gameName={primaryLocalLink.gameName ?? game.name}
          exeName={primaryLocalLink.exeName}
          isOffline={isOffline}
          onCancel={() => setConfirmShareOpen(false)}
          onConfirm={() => void shareLinkNow()}
        />
      ) : null}
      {shareOpen ? (
        <CommunitySuggestionForm
          candidates={correction.candidates}
          exeName={flowExeName ?? ""}
          hasMore={correction.hasMore}
          message={correction.message}
          search={correction.search}
          selection={correction.selection}
          state={correction.state}
          isOffline={isOffline}
          onApplyCandidate={correction.applyCandidate}
          onCancel={closeShare}
          onLoadMore={correction.loadMore}
          onSearch={correction.searchFirstPage}
          onSearchChange={correction.setSearch}
          onSearchOptionsChange={correction.resetResults}
          localOnly={!sharedFileSearch && searchMode === "change"}
          localAction={
            !sharedFileSearch && searchMode === "change"
              ? t("Change game")
              : undefined
          }
          onSubmit={() =>
            sharedFileSearch
              ? void applySearchedGameToFolders()
              : searchMode === "change"
                ? changeGameNow()
                : void correction.submit()
          }
        />
      ) : null}
      {filePick ? (
        <PickGameFileDialog
          action={filePickList.action}
          gameName={game.name}
          files={filePickList.files}
          canPick={filePickList.canPick}
          onPick={pickFile}
          onCancel={() => setFilePick(null)}
        />
      ) : null}
      {showConvert ? (
        <GameNameDialog
          demo={demo}
          title={t("Convert to a custom game")}
          subtitle={
            demo || !flowExeName ? game.name : `${game.name} · ${flowExeName}`
          }
          description={t(
            "Use this when the database match is wrong and the real game is not in any database. Recorded playtime stays with the game; the change is only on this PC.",
          )}
          confirmLabel={t("Convert to custom")}
          name={convertName}
          onNameChange={setConvertName}
          onCancel={() => setShowConvert(false)}
          onConfirm={submitConvertToCustom}
        />
      ) : null}
      {showRename ? (
        <GameNameDialog
          demo={demo}
          title={t("Rename game")}
          subtitle={game.name}
          description={t(
            "Changes the display name of this custom game everywhere, including recorded sessions.",
          )}
          confirmLabel={t("Rename")}
          name={renameName}
          onNameChange={setRenameName}
          onCancel={() => setShowRename(false)}
          onConfirm={submitRename}
        />
      ) : null}
    </>
  );

  if (detailsOnly) return renderDialogs();

  if (demoRemoved)
    return (
      <div
        data-tour="demo-action-result"
        className="rounded-xl border border-border bg-surface p-4"
      >
        <p role="status" className="mb-3 text-sm">
          {t("Sample removed from this practice library.")}
        </p>
        <Button onClick={() => setDemoRemoved(false)}>
          {t("Restore sample card")}
        </Button>
      </div>
    );

  if (!isList) {
    // Under the card, or one rounded button on the cover in the Covers view.
    // With the controller's Details button beside it, the footer is a row in
    // which it keeps its full width first (flex-auto, see .details-key-hint).
    const footerShape = isCovers
      ? "covers-hover-button min-w-0 flex-auto overflow-hidden whitespace-nowrap rounded-lg px-2"
      : clsx(
          "border-t",
          footerSize,
          controllerNavigable ? "min-w-0 flex-auto px-2" : "shrink-0",
        );
    // Running and the session's time on the left, a square Stop flush at the
    // right edge. No padding on the row itself: it left a green strip beside
    // Stop. No transition on Stop either (see the Play footer below).
    const launchFooter = canCloseGame ? (
      <div
        className={clsx(
          "flex min-w-0 flex-auto items-stretch overflow-hidden font-semibold",
          isCovers
            ? "covers-hover-button whitespace-nowrap rounded-lg bg-success-tint"
            : clsx(
                "border-t border-success-border/45 bg-gradient-to-r from-success-tint/90 to-success-tint/35",
                footerSize,
              ),
        )}
      >
        <span className="flex min-w-0 flex-1 items-center justify-center gap-2 px-2 text-success">
          <span className="relative flex h-2.5 w-2.5 shrink-0 items-center justify-center">
            <span className="absolute inline-flex h-full w-full rounded-full bg-success opacity-50" />
            <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-success shadow-[0_0_6px_rgb(var(--color-success)/0.8)]" />
          </span>
          <span className="min-w-0 truncate">{t("Running")}</span>
          <RunningSessionClock sessionId={closableSessionId} />
        </span>
        <button
          type="button"
          data-controller-stop
          aria-label={t("Stop {{name}}", { name: game.name })}
          title={t("Stop game")}
          onClick={handleCloseGame}
          className={clsx(
            "flex shrink-0 items-center justify-center text-danger hover:bg-danger-solid hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-danger/60",
            isCovers
              ? "covers-hover-more bg-black/25"
              : clsx(
                  "border-l border-success-border/30 bg-bg/40",
                  isLarge ? "w-12" : compact ? "w-8" : "w-10",
                ),
          )}
        >
          <CloseKeyHint size={isLarge ? 14 : compact ? 11 : 12} />
        </button>
      </div>
    ) : showLaunchFooter ? (
      <button
        type="button"
        aria-label={
          showPlayButton
            ? playState.ariaLabel
            : showInstallInSteam
              ? t("Install {{name}} in Steam", { name: game.name })
              : primaryEmulatorCandidate
                ? t(
                    "Confirm {{file}} as the {{emulator}} game file for {{game}}",
                    {
                      file: primaryEmulatorCandidate.displayName,
                      emulator: primaryEmulatorMapping?.label ?? t("emulator"),
                      game: game.name,
                    },
                  )
                : gameEmulatorMappings.length > 1
                  ? t("Choose an emulator launch option for {{name}}", {
                      name: game.name,
                    })
                  : t("Set launch file for {{name}}", { name: game.name })
        }
        title={
          showPlayButton
            ? playState.title
            : showInstallInSteam
              ? t("Install in Steam")
              : primaryEmulatorCandidate
                ? t("Confirm {{displayName}} for {{name}}", {
                    displayName: primaryEmulatorCandidate.displayName,
                    name: game.name,
                  })
                : gameEmulatorMappings.length > 1
                  ? t("Choose emulator game…")
                  : t("Set launch file…")
        }
        data-tour={sampleName("demo-launch-play")}
        disabled={showPlayButton && playState.disabled}
        onClick={(event) => handleLaunchFooterClick(event.currentTarget)}
        // No transition: WebView2 painted the full hover fill for one
        // frame at the end of the fade-out, which read as a flicker.
        className={clsx(
          "flex items-center justify-center gap-2 font-semibold disabled:cursor-not-allowed",
          footerShape,
          !showPlayButton && !showInstallInSteam
            ? isCovers
              ? "bg-white/15 text-white hover:bg-white/25"
              : "border-border text-text-faint hover:bg-surface-hover hover:text-text-muted"
            : playButtonRunning
              ? "border-success-border bg-success-tint text-success disabled:opacity-100"
              : isCovers
                ? "bg-accent text-accent-fg hover:bg-accent-hover"
                : "border-accent/30 bg-accent-tint text-accent-ink hover:bg-accent hover:text-accent-fg",
        )}
      >
        {showInstallInSteam ? (
          <>
            <Download size={footerIconSize} />
            {t("Install in Steam")}
          </>
        ) : !showPlayButton ? (
          <>
            {primaryEmulatorCandidate ? (
              <>
                <Check size={footerIconSize} className="shrink-0" />
                <span className="min-w-0 truncate">
                  {t("Use {{displayName}}", {
                    displayName: primaryEmulatorCandidate.displayName,
                  })}
                </span>
              </>
            ) : (
              <>
                <FolderSearch size={footerIconSize} />
                {gameEmulatorMappings.length > 1
                  ? t("Choose emulator game")
                  : t("Set launch file")}
              </>
            )}
          </>
        ) : playButtonRunning ? (
          <>
            <span className="relative flex h-2.5 w-2.5 items-center justify-center">
              <span className="absolute inline-flex h-full w-full rounded-full bg-success opacity-50" />
              <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-success shadow-[0_0_6px_rgb(var(--color-success)/0.8)]" />
            </span>
            {t("Running")}
          </>
        ) : playState.loading ? (
          <>
            <Loader2 size={footerIconSize} className="animate-spin" />
            {t("Starting…")}
          </>
        ) : (
          <>
            {/* The selected card swaps the play icon for the key that
                launches it, so the button doubles as the button hint. */}
            <Play
              size={footerIconSize}
              className={clsx(
                controllerNavigable &&
                  "group-data-[controller-selected=true]:hidden",
              )}
            />
            {controllerNavigable ? <LaunchKeyHint /> : null}
            {t("Play")}
          </>
        )}
      </button>
    ) : showOpenInXbox || showPickLaunchFile ? (
      <button
        type="button"
        title={
          showOpenInXbox
            ? t("Open {{name}} in the Xbox app", { name: game.name })
            : t("Pick the .exe that starts {{name}}", { name: game.name })
        }
        onClick={() =>
          showOpenInXbox ? void handleOpenXboxApp() : setSettingLaunchFile(true)
        }
        className={clsx(
          "flex items-center justify-center gap-2 font-semibold transition",
          footerShape,
          isCovers
            ? "bg-white/15 text-white hover:bg-white/25"
            : "border-border text-text-faint hover:bg-surface-hover hover:text-text-muted",
        )}
      >
        {showOpenInXbox ? (
          <>
            <ExternalLink size={footerIconSize} />
            {t("Open in Xbox")}
          </>
        ) : (
          <>
            <FolderSearch size={footerIconSize} />
            {t("Set launch file")}
          </>
        )}
      </button>
    ) : showLaunchNote ? (
      <div
        title={t("PlayCounter can't launch this game directly")}
        className={clsx(
          "flex items-center justify-center gap-2",
          footerShape,
          isCovers
            ? "bg-white/10 text-white/70"
            : "border-border text-text-faint",
        )}
      >
        <Info size={footerIconSize} />
        {t("Not launchable")}
      </div>
    ) : null;
    // Y / Triangle beside Play (or whatever the card offers) on the selected
    // card.
    const detailsKey = controllerNavigable ? (
      <DetailsKeyButton
        gameName={game.name}
        onClick={() => openDetails()}
        className={
          isCovers
            ? "covers-hover-button rounded-lg bg-white/15 px-2 text-white hover:bg-white/25"
            : clsx(
                "border-l border-t border-border px-2 text-text-muted hover:bg-surface-hover hover:text-text",
                footerSize,
              )
        }
      />
    ) : null;
    const communityUpgradePrompt =
      game.communityUpgradeExeName && !compact ? (
        <div className="mt-3 flex flex-col gap-2 border-t border-border/50 pt-3">
          <div
            className="truncate text-[11px] font-semibold text-success"
            title={t("Found in database: {{communityUpgradeGameName}}", {
              communityUpgradeGameName: game.communityUpgradeGameName,
            })}
          >
            {t("Match found: {{game}}", {
              game: game.communityUpgradeGameName ?? "",
            })}
          </div>
          <div className="flex gap-2">
            <Button
              variant="primary"
              title={t(
                "Track this exe as {{communityUpgradeGameName}} from now on",
                { communityUpgradeGameName: game.communityUpgradeGameName },
              )}
              onClick={() => {
                acceptCommunityUpgrade(game.communityUpgradeExeName!);
                addToast({
                  tone: "success",
                  title: t("Match applied"),
                  detail: t("{{name}} now uses {{communityUpgradeGameName}}.", {
                    name: game.name,
                    communityUpgradeGameName: game.communityUpgradeGameName,
                  }),
                });
              }}
              className="flex-1 px-0 py-1 text-[11px]"
            >
              {t("Use match")}
            </Button>
            <Button
              variant="secondary"
              title={t("Keep the custom game and never show this match again")}
              onClick={() =>
                dismissCommunityUpgrade(game.communityUpgradeExeName!)
              }
              className="px-2 py-1 text-[11px]"
            >
              {t("Keep custom")}
            </Button>
          </div>
        </div>
      ) : null;
    const levelUpPrompt =
      game.communitySuggestionExeName && !game.communityUpgradeExeName ? (
        <CommunityLevelUpButton
          gameName={game.name}
          variant="cover-card"
          onLevelUp={() => {
            convertLocalSuggestionToCommunity(game.communitySuggestionExeName!);
            addToast({
              tone: "success",
              title: t("Community match applied"),
              detail: t("{{name}} now uses the approved community match.", {
                name: game.name,
              }),
            });
          }}
        />
      ) : null;
    // Anything to do: a dot on the cover, the reason in the hover layer.
    const coverAttention = trackingWarningVisible
      ? t("New sessions won't be tracked yet")
      : game.communityUpgradeExeName
        ? t("Match found: {{game}}", {
            game: game.communityUpgradeGameName ?? "",
          })
        : libraryMatchPrompt
          ? t("Match found")
          : levelUpPrompt
            ? t("Suggestion approved")
            : primaryEmulatorCandidate && primaryEmulatorMapping
              ? t("Action required")
              : null;
    const coverLayer = (
      <>
        {!selectionMode ? (
          // A click on the cover opens its Details.
          <button
            type="button"
            aria-label={t("Open details for {{name}}", { name: game.name })}
            onClick={() => openDetails()}
            className="absolute inset-0 z-10 cursor-pointer focus-visible:outline-none"
          />
        ) : null}
        {/* One row top left: Running, then the badges the player turned on
            for Covers (Customize > Card details; all off at first). Top,
            because the hover layer takes the bottom. Clear of the dot. Under
            Spotlight's shade (z-26), so they step back with their cover. */}
        <div className="covers-badges pointer-events-none absolute left-2 right-8 top-2 z-[24] flex flex-wrap items-center gap-1">
          {coverRunning ? (
            <span
              data-cover-running
              className="pointer-events-none inline-flex items-center gap-1.5 rounded-full bg-black/80 py-[3px] pl-[7px] pr-2 text-[10px] font-bold uppercase tracking-[0.05em] text-success"
            >
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-success shadow-[0_0_6px_rgb(var(--color-success)/0.8)]" />
              {t("Running")}
            </span>
          ) : null}
          {matchVisible && !selectionMode ? (
            <GameProvenanceBadges
              className="pointer-events-auto drop-shadow-md"
              sources={game.sources}
              emulatorSources={game.emulatorSources}
              approval={communityApproval}
              providers={importedProviders}
              emulatorIds={game.emulatorIds}
              unknownDurationProviders={unknownDurationProviders}
              describeOrigins={originVisible}
            />
          ) : null}
          {inSampleLibrary(
            <GameJournalBadges
              game={{ ...game, gameName: game.name }}
              covers
            />,
          )}
        </div>
        {coverAttention ? (
          <span
            data-cover-attention
            role="img"
            aria-label={
              trackingWarningVisible ? trackingWarningMessage : coverAttention
            }
            title={coverAttention}
            className="pointer-events-none absolute right-2 top-2 z-30 h-3 w-3 rounded-full bg-warning shadow-[0_0_0_2px_rgb(0_0_0/0.65),0_0_10px_rgb(var(--color-warning)/0.55)]"
          />
        ) : null}
        {!selectionMode ? (
          // Sizes grow with the tile (styles.css, .covers-hover*).
          <div className="covers-hover pointer-events-none absolute inset-x-0 bottom-0 z-20 flex max-h-full flex-col justify-end bg-gradient-to-b from-black/0 via-black/70 to-black/90 opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-has-[:focus-visible]:opacity-100 group-data-[controller-selected=true]:opacity-100 [&_button]:pointer-events-auto">
            <div className="flex min-w-0 items-center gap-1.5">
              {originVisible ? (
                <GameOriginBadges
                  className="shrink-0"
                  providers={importedProviders}
                  emulatorIds={game.emulatorIds}
                  unknownDurationProviders={unknownDurationProviders}
                />
              ) : null}
              <NameHeading
                className="covers-hover-name line-clamp-2 min-w-0 flex-1 font-bold leading-tight text-white"
                title={exeLabel ? `${game.name} (${exeLabel})` : game.name}
              >
                {game.name}
              </NameHeading>
              {isNew ? <NewGameBadge /> : null}
            </div>
            <div className="covers-hover-meta flex min-w-0 flex-wrap items-baseline gap-x-1.5 font-medium text-white/70">
              <span
                title={playtimeTitle}
                className="covers-hover-time whitespace-nowrap font-mono font-bold tracking-tight text-white"
              >
                {formatDuration(game.totalSeconds, showDurationDays)}
              </span>
              <span>{t("in")}</span>
              <button
                type="button"
                disabled={game.sessionCount === 0}
                onClick={handleShowHistory}
                className="truncate underline decoration-white/40 underline-offset-2 hover:text-white disabled:no-underline"
                aria-label={t(
                  "Show {{count}} sessions for {{game}} in history",
                  { count: game.sessionCount, game: game.name },
                )}
              >
                {t("{{count}} sessions", { count: game.sessionCount })}
              </button>
            </div>
            {trackingWarningVisible ? (
              <p className="covers-hover-meta mt-0.5 flex items-start gap-1 font-semibold leading-tight text-warning">
                <AlertTriangle size={12} className="mt-px shrink-0" />
                {t("New sessions won't be tracked yet")}
              </p>
            ) : null}
            {communityUpgradePrompt}
            {libraryMatchPrompt ? (
              <div className="mt-1.5">{libraryMatchPrompt}</div>
            ) : null}
            {levelUpPrompt ? (
              <div className="mt-1.5">{levelUpPrompt}</div>
            ) : null}
            <div className="details-key-row mt-2 flex gap-1.5">
              {launchFooter}
              {detailsKey}
              <button
                type="button"
                aria-label={t("More actions for {{name}}", { name: game.name })}
                aria-haspopup="menu"
                title={t("More")}
                onClick={(event) => openMenuBelow(event.currentTarget)}
                className="covers-hover-more grid shrink-0 place-items-center rounded-lg bg-white/15 text-white hover:bg-white/25"
              >
                <MoreHorizontal size={15} />
              </button>
            </div>
          </div>
        ) : null}
        {/* The light edge over the cover, and Spotlight's shade. */}
        <span aria-hidden="true" className="covers-edge" />
        <span aria-hidden="true" className="covers-dim" />
      </>
    );
    return (
      <SelectableLibraryCard
        selectionMode={selectionMode}
        selected={selected}
        gameName={game.name}
        onToggleSelection={(range) =>
          onToggleSelection(librarySelectionKey(game), range)
        }
        ref={cardRef}
        {...gameDragProps}
        {...(selectionMode ? {} : contextMenu.props)}
        {...demoCardProps}
        data-controller-item={controllerNavigable ? "game-card" : undefined}
        aria-busy={launching}
        tabIndex={libraryPractice ? 0 : controllerNavigable ? -1 : undefined}
        aria-label={
          controllerNavigable
            ? launching
              ? t("{{game}}, starting", { game: game.name })
              : canCloseGame
                ? t("{{game}}, running, press {{button}} to stop", {
                    game: game.name,
                    button: controllerButtonName(controllerKind, "X"),
                  })
                : hasPrimaryLaunchTarget
                  ? t("{{game}}, press {{button}}, Space or Enter to play", {
                      game: game.name,
                      button: controllerButtonName(controllerKind, "A"),
                    })
                  : t("{{game}}, no launch file saved", { game: game.name })
            : undefined
        }
        // The card never moves on hover: a moving edge slides out from under
        // the pointer.
        className={clsx(
          "game-library-card group relative isolate flex flex-col overflow-hidden transition duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-bg data-[controller-selected=true]:z-20 data-[controller-selected=true]:scale-[1.04] data-[controller-selected=true]:border-accent data-[controller-selected=true]:brightness-110 data-[controller-selected=true]:shadow-card-hover data-[controller-selected=true]:outline data-[controller-selected=true]:outline-2 data-[controller-selected=true]:outline-offset-[7px] data-[controller-selected=true]:outline-white/80 data-[controller-selected=true]:ring-[7px] data-[controller-selected=true]:ring-accent data-[controller-selected=true]:ring-offset-4 data-[controller-selected=true]:ring-offset-bg",
          // Covers: depth from soft shadows and the light edge (.covers-edge);
          // hover brightens the edge, no amber ring. Amber is keyboard focus,
          // green a running game.
          isCovers
            ? clsx(
                "covers-tile rounded-[10px] bg-surface-hover",
                coverRunning
                  ? "shadow-[0_0_22px_rgb(var(--color-success)/0.32)] ring-2 ring-success"
                  : "shadow-cover hover:shadow-cover-lit has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent",
              )
            : clsx(
                "border border-border/70 bg-surface shadow-raised hover:border-accent/80 hover:shadow-card-hover",
                compact ? "rounded-[10px]" : "rounded-xl",
              ),
        )}
      >
        {controllerNavigable ? (
          <button
            type="button"
            tabIndex={-1}
            aria-hidden="true"
            data-controller-launch="game"
            disabled={launching || launchBlocked}
            className="hidden"
            onClick={handlePreferredLaunch}
          />
        ) : null}
        {launching ? (
          <LaunchStartingOverlay
            gameName={game.name}
            detected={hasActiveSession}
          />
        ) : null}
        {/* The cover is absolute inside this box so the 3:4 ratio wins. A
            percentage height against an aspect-ratio box is indefinite, so a
            cover in another ratio (SteamGridDB grids are 2:3) would otherwise
            stretch the whole card. */}
        <div
          className={clsx(
            "relative aspect-[3/4] w-full shrink-0 bg-surface-hover",
            isCovers && "covers-box",
          )}
        >
          {!compact && !isCovers
            ? inSampleLibrary(
                <GameJournalBadges game={{ ...game, gameName: game.name }} />,
              )
            : null}
          {shownCover ? (
            // Covers: at least Sharp, since the cover is all the tile shows
            // and 4 per row make it big; it doesn't zoom on hover.
            <GameCover
              src={shownCover}
              alt=""
              large
              highRes={isCovers}
              draggable={false}
              className={clsx(
                "game-card-cover-image absolute inset-0 h-full w-full object-cover",
                !isCovers &&
                  "transition-transform duration-500 group-hover:scale-105",
              )}
            />
          ) : (
            <div className="grid h-full place-items-center text-xs text-text-faint">
              {t("No cover")}
            </div>
          )}

          {/* Match seals top left. Origin coins sit beside the game name, so the
              right column is just the tracking warning and the hover actions. */}
          {matchVisible && !selectionMode && !compact && !isCovers ? (
            <GameProvenanceBadges
              className="peer/provenance absolute left-2 top-2 z-40 drop-shadow-md"
              sources={game.sources}
              emulatorSources={game.emulatorSources}
              approval={communityApproval}
              providers={importedProviders}
              emulatorIds={game.emulatorIds}
              unknownDurationProviders={unknownDurationProviders}
              describeOrigins={originVisible}
              dataTourPrefix={demo ? "demo-source" : undefined}
            />
          ) : null}

          {trackingWarningVisible && !isCovers ? (
            <div className="peer/tracking-warning group/tracking-warning absolute right-2 top-2 z-40">
              <span
                role="img"
                tabIndex={0}
                aria-label={trackingWarningMessage}
                title={t("New sessions won't be tracked yet")}
                className="grid h-8 w-8 cursor-help place-items-center rounded-full border border-warning-border bg-warning-tint text-warning shadow-raised outline-none transition hover:brightness-110 focus-visible:ring-2 focus-visible:ring-warning focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
              >
                <AlertTriangle size={16} />
              </span>
              <div
                role="tooltip"
                className="pointer-events-none invisible absolute right-0 top-full mt-2 w-52 translate-y-1 rounded-md border border-warning-border bg-surface px-3 py-2 text-left opacity-0 shadow-raised transition group-hover/tracking-warning:visible group-hover/tracking-warning:translate-y-0 group-hover/tracking-warning:opacity-100 group-focus-within/tracking-warning:visible group-focus-within/tracking-warning:translate-y-0 group-focus-within/tracking-warning:opacity-100"
              >
                <div className="text-xs font-semibold text-warning">
                  {t("New sessions won't be tracked yet")}
                </div>
                <div className="mt-1 text-[11px] leading-4 text-text-muted">
                  {trackingWarningMessage}
                </div>
              </div>
            </div>
          ) : null}

          {/* The New row's ×, shown on hover. */}
          {compact && onMarkSeen && !selectionMode ? (
            <button
              type="button"
              aria-label={t("Mark as seen")}
              title={t("Mark as seen")}
              onClick={() => onMarkSeen([newGameKey(game)])}
              className="absolute right-1.5 top-1.5 z-40 grid h-6 w-6 place-items-center rounded-full border border-white/20 bg-black/75 text-white opacity-0 shadow-raised transition hover:border-transparent hover:bg-accent hover:text-accent-fg focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent group-hover:opacity-100"
            >
              <X size={13} strokeWidth={2.5} />
            </button>
          ) : null}

          {/* Hover Actions - Top Right (constructive first, destructive last).
              The New row's small cards keep them in the right-click menu. */}
          {!selectionMode && !compact && !isCovers ? (
            <div
              className={clsx(
                "game-card-hover-actions absolute right-2 z-30 flex translate-x-2 flex-col gap-1.5 opacity-0 transition-all duration-200 group-hover:translate-x-0 group-hover:opacity-100 focus-within:translate-x-0 focus-within:opacity-100 peer-hover/provenance:pointer-events-none peer-hover/provenance:!opacity-0",
                trackingWarningVisible &&
                  "peer-focus-within/tracking-warning:pointer-events-none peer-focus-within/tracking-warning:!opacity-0 peer-hover/tracking-warning:pointer-events-none peer-hover/tracking-warning:!opacity-0",
                trackingWarningVisible ? "top-12" : "top-2",
                // A step about these buttons shows them without the pointer.
                (launchTourDemo || stage.hoverButtons) &&
                  "translate-x-0 opacity-100",
              )}
            >
              <IconButton
                icon={Info}
                data-tour={sampleName("demo-card-details")}
                aria-label={t("Open details for {{name}}", { name: game.name })}
                title={t("Open details")}
                onClick={() => {
                  startSample("details");
                  openDetails();
                }}
                className="bg-bg text-text-muted shadow-raised border-bg hover:bg-accent hover:border-accent hover:text-accent-fg"
              />
              <IconButton
                icon={BookOpen}
                data-tour={sampleName("demo-card-journal")}
                aria-label={t("Open journal for {{name}}", {
                  name: game.name,
                })}
                title={t("Journal")}
                onClick={() =>
                  openGameJournal({
                    game: { ...game, gameName: game.name },
                    tab: "note",
                  })
                }
                className="bg-bg text-text-muted shadow-raised border-bg hover:bg-accent hover:border-accent hover:text-accent-fg"
              />
              <IconButton
                icon={ClockPlus}
                data-tour={sampleName("demo-card-log-session")}
                aria-label={t("Log a missed session for {{name}}", {
                  name: game.name,
                })}
                title={t("Log missed session")}
                onClick={() => openLogSession("log-session")}
                className="bg-bg text-text-muted shadow-raised border-bg hover:bg-accent hover:border-accent hover:text-accent-fg"
              />
              <IconButton
                icon={MoreHorizontal}
                data-tour={sampleName("demo-card-more")}
                aria-label={t("More actions for {{name}}", { name: game.name })}
                aria-haspopup="menu"
                title={t("More")}
                onClick={(event) => openMenuBelow(event.currentTarget)}
                className="bg-bg text-text-muted shadow-raised border-bg hover:bg-accent hover:border-accent hover:text-accent-fg"
              />
            </div>
          ) : null}

          {libraryMatchPrompt && !isCovers ? (
            <div className="absolute inset-x-2 bottom-2 z-30">
              {libraryMatchPrompt}
            </div>
          ) : null}
          {levelUpPrompt && !isCovers ? (
            <div className="absolute inset-x-2 bottom-2 z-30 drop-shadow-lg">
              {levelUpPrompt}
            </div>
          ) : null}
          {isCovers ? coverLayer : null}
          <CardShiftPanel
            game={game}
            compact={compact}
            showDurationDays={showDurationDays}
          />
        </div>
        <input
          ref={coverInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className="hidden"
          disabled={coverBusy}
          onChange={(event) => {
            void saveCover(event.currentTarget.files?.[0] ?? null);
          }}
        />
        <input
          ref={bannerInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className="hidden"
          disabled={bannerBusy}
          onChange={(event) => {
            void saveBanner(event.currentTarget.files?.[0] ?? null);
          }}
        />

        {/* Info Panel Below Cover */}
        {isCovers ? null : (
          <div
            className={clsx(
              "flex flex-1 flex-col border-t border-border bg-surface",
              isLarge ? "p-4" : compact ? "px-2.5 pb-2 pt-2" : "p-3",
            )}
          >
            <div
              className={clsx(
                "flex min-w-0 items-center",
                compact ? "gap-1.5" : "gap-2",
              )}
            >
              {/* Origin leads the name: where the game came from, then what it is */}
              {originVisible ? (
                <GameOriginBadges
                  providers={importedProviders}
                  emulatorIds={game.emulatorIds}
                  unknownDurationProviders={
                    compact ? [] : unknownDurationProviders
                  }
                />
              ) : null}
              <NameHeading
                className={clsx(
                  "min-w-0 flex-1 truncate font-semibold text-text",
                  isLarge
                    ? "text-lg"
                    : compact
                      ? "text-[13.5px]"
                      : "text-[15px]",
                )}
                title={exeLabel ? `${game.name} (${exeLabel})` : game.name}
              >
                {game.name}
              </NameHeading>
              {/* Everything in the New row is new: no badge there. */}
              {isNew && !compact ? <NewGameBadge /> : null}
            </div>
            {compact ? (
              <div className="mt-0.5 truncate text-[11.5px] text-text-muted">
                {addedLabel(game.addedAt, Date.now())}
              </div>
            ) : (
              <div
                data-tour={demo ? "demo-playtime-result" : undefined}
                className="mt-1 flex min-w-0 flex-wrap items-baseline gap-x-1.5"
              >
                <span
                  title={playtimeTitle}
                  className={clsx(
                    "whitespace-nowrap font-mono font-bold tracking-tight text-text",
                    isLarge ? "text-xl" : "text-lg",
                  )}
                >
                  {formatDuration(game.totalSeconds, showDurationDays)}
                </span>
                {/* "in 35 sessions" moves to its own line rather than being cut. */}
                <span className="flex min-w-0 items-baseline gap-1.5">
                  <span className="text-[11px] font-medium text-text-muted">
                    {t("in")}
                  </span>
                  <button
                    type="button"
                    disabled={game.sessionCount === 0}
                    onClick={handleShowHistory}
                    className="truncate text-[11px] font-medium text-text-muted underline decoration-text-faint underline-offset-2 transition-colors hover:text-accent-ink disabled:no-underline"
                    aria-label={t(
                      "Show {{count}} sessions for {{game}} in history",
                      {
                        count: game.sessionCount,
                        game: game.name,
                      },
                    )}
                  >
                    {t("{{count}} sessions", { count: game.sessionCount })}
                  </button>
                </span>
              </div>
            )}
            {sampleResultNote("mt-2")}

            {/* Persistent Community Prompts */}
            {communityUpgradePrompt}
          </div>
        )}
        {primaryEmulatorCandidate &&
        primaryEmulatorMapping &&
        !compact &&
        !isCovers ? (
          <button
            type="button"
            title={t(
              "Confirm {{displayName}} as the {{label}} game file for {{name}}",
              {
                displayName: primaryEmulatorCandidate.displayName,
                label: primaryEmulatorMapping.label,
                name: game.name,
              },
            )}
            onClick={() =>
              handleConfirmEmulatorCandidate(primaryEmulatorMapping)
            }
            className="flex items-center gap-2 border-t border-warning-border bg-warning-tint px-3 py-2 text-left text-warning transition hover:brightness-110"
          >
            <AlertTriangle size={14} className="shrink-0" />
            <span className="min-w-0">
              <span className="block text-[10px] font-bold uppercase tracking-wide">
                {t("Action required")}
              </span>
              <span className="block truncate text-xs">
                {t("Confirm {{displayName}} to enable Play", {
                  displayName: primaryEmulatorCandidate.displayName,
                })}
              </span>
            </span>
          </button>
        ) : null}
        {isCovers ? null : detailsKey ? (
          <div className="details-key-row flex shrink-0">
            {launchFooter}
            {detailsKey}
          </div>
        ) : (
          launchFooter
        )}
        {renderDialogs()}
      </SelectableLibraryCard>
    );
  }

  // List View
  return (
    <SelectableLibraryCard
      selectionMode={selectionMode}
      selected={selected}
      gameName={game.name}
      onToggleSelection={(range) =>
        onToggleSelection(librarySelectionKey(game), range)
      }
      ref={cardRef}
      {...gameDragProps}
      {...(selectionMode ? {} : contextMenu.props)}
      {...demoCardProps}
      data-controller-item={controllerNavigable ? "game-card" : undefined}
      aria-busy={launching}
      tabIndex={libraryPractice ? 0 : controllerNavigable ? -1 : undefined}
      aria-label={
        controllerNavigable
          ? launching
            ? t("{{game}}, starting", { game: game.name })
            : canCloseGame
              ? t("{{game}}, running, press {{button}} to stop", {
                  game: game.name,
                  button: controllerButtonName(controllerKind, "X"),
                })
              : hasPrimaryLaunchTarget
                ? t("{{game}}, press {{button}}, Space or Enter to play", {
                    game: game.name,
                    button: controllerButtonName(controllerKind, "A"),
                  })
                : t("{{game}}, no launch file saved", { game: game.name })
          : undefined
      }
      className="game-library-card group relative isolate rounded-xl border border-border/70 bg-surface shadow-raised transition duration-200 hover:border-accent/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-bg data-[controller-selected=true]:z-20 data-[controller-selected=true]:scale-[1.025] data-[controller-selected=true]:border-accent data-[controller-selected=true]:brightness-110 data-[controller-selected=true]:shadow-card-hover data-[controller-selected=true]:outline data-[controller-selected=true]:outline-2 data-[controller-selected=true]:outline-offset-[7px] data-[controller-selected=true]:outline-white/80 data-[controller-selected=true]:ring-[7px] data-[controller-selected=true]:ring-accent data-[controller-selected=true]:ring-offset-4 data-[controller-selected=true]:ring-offset-bg"
    >
      {controllerNavigable ? (
        <button
          type="button"
          tabIndex={-1}
          aria-hidden="true"
          data-controller-launch="game"
          disabled={launching || launchBlocked}
          className="hidden"
          onClick={handlePreferredLaunch}
        />
      ) : null}
      {launching ? (
        <LaunchStartingOverlay
          gameName={game.name}
          detected={hasActiveSession}
          compact
        />
      ) : null}
      <div className="grid grid-cols-[72px_minmax(0,1fr)_auto] items-center gap-4 p-3">
        <div className="relative w-[72px] shrink-0">
          {inSampleLibrary(
            <GameJournalBadges
              game={{ ...game, gameName: game.name }}
              compact
            />,
          )}
          {shownCover ? (
            <GameCover
              src={shownCover}
              alt=""
              draggable={false}
              className="aspect-[3/4] w-full rounded-lg object-cover"
            />
          ) : (
            <div className="grid aspect-[3/4] w-full place-items-center rounded-lg bg-surface-hover text-xs text-text-faint">
              {t("No cover")}
            </div>
          )}
          {game.communitySuggestionExeName && !game.communityUpgradeExeName ? (
            <div className="absolute inset-x-1 bottom-1 z-20 drop-shadow-md">
              <CommunityLevelUpButton
                gameName={game.name}
                variant="cover-list"
                onLevelUp={() => {
                  convertLocalSuggestionToCommunity(
                    game.communitySuggestionExeName!,
                  );
                  addToast({
                    tone: "success",
                    title: t("Community match applied"),
                    detail: t(
                      "{{name}} now uses the approved community match.",
                      { name: game.name },
                    ),
                  });
                }}
              />
            </div>
          ) : null}
        </div>

        <div className="min-w-0 py-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2
              className="truncate text-base font-semibold text-text"
              title={exeLabel ? `${game.name} (${exeLabel})` : game.name}
            >
              {game.name}
            </h2>
            {isNew ? <NewGameBadge /> : null}
            {matchVisible ? (
              <GameMatchBadges
                variant="label"
                sources={game.sources}
                emulatorSources={game.emulatorSources}
                approval={communityApproval}
                dataTourPrefix={demo ? "demo-source" : undefined}
              />
            ) : null}
            {originVisible ? (
              <GameOriginBadges
                variant="label"
                providers={importedProviders}
                emulatorIds={game.emulatorIds}
                unknownDurationProviders={unknownDurationProviders}
              />
            ) : null}
          </div>
          <div className="mt-1.5 flex items-center gap-3 text-xs text-text-faint">
            <div className="flex items-center gap-1.5">
              <Clock3 size={13} />
              <span>{formatGameActivity(game)}</span>
            </div>
            <span className="h-1 w-1 rounded-full bg-border" />
            <span className="truncate font-mono">
              {game.exeNames.filter(Boolean).join(", ") ||
                game.emulatorLabels.join(", ")}
            </span>
          </div>
          {sampleResultNote("mt-2 w-fit max-w-full")}

          {primaryEmulatorCandidate && primaryEmulatorMapping ? (
            <button
              type="button"
              title={t(
                "Confirm {{displayName}} as the {{label}} game file for {{name}}",
                {
                  displayName: primaryEmulatorCandidate.displayName,
                  label: primaryEmulatorMapping.label,
                  name: game.name,
                },
              )}
              onClick={() =>
                handleConfirmEmulatorCandidate(primaryEmulatorMapping)
              }
              className="mt-2 inline-flex max-w-full items-center gap-1.5 rounded-md border border-warning-border bg-warning-tint px-2 py-1 text-xs font-medium text-warning transition hover:brightness-110"
            >
              <AlertTriangle size={13} className="shrink-0" />
              <span className="truncate">
                {t("Action required: confirm {{displayName}}", {
                  displayName: primaryEmulatorCandidate.displayName,
                })}
              </span>
            </button>
          ) : null}

          {libraryMatchPrompt}
          {game.communityUpgradeExeName ? (
            <div className="mt-3 flex gap-2">
              <Button
                variant="secondary"
                title={t(
                  "Track this exe as {{communityUpgradeGameName}} from now on",
                  { communityUpgradeGameName: game.communityUpgradeGameName },
                )}
                onClick={() => {
                  acceptCommunityUpgrade(game.communityUpgradeExeName!);
                  addToast({
                    tone: "success",
                    title: t("Match applied"),
                    detail: t(
                      "{{name}} now uses {{communityUpgradeGameName}}.",
                      {
                        name: game.name,
                        communityUpgradeGameName: game.communityUpgradeGameName,
                      },
                    ),
                  });
                }}
                className="max-w-64 border-success-border bg-success-tint px-3 py-1 text-xs text-success"
              >
                <span className="truncate">
                  {t("Use match: {{game}}", {
                    game: game.communityUpgradeGameName ?? "",
                  })}
                </span>
              </Button>
              <Button
                variant="secondary"
                title={t(
                  "Keep the custom game and never show this match again",
                )}
                onClick={() =>
                  dismissCommunityUpgrade(game.communityUpgradeExeName!)
                }
                className="px-3 py-1 text-xs"
              >
                {t("Keep custom")}
              </Button>
            </div>
          ) : null}
        </div>

        <div className="flex items-center gap-3 pr-2 lg:gap-6">
          <div
            data-tour={demo ? "demo-playtime-result" : undefined}
            className={clsx(
              "grid-cols-3 gap-6",
              demo ? "grid" : "hidden sm:grid",
            )}
          >
            <div className="text-right">
              <div className="text-[11px] font-medium uppercase tracking-wide text-text-faint">
                {t("Playtime")}
              </div>
              <div className="mt-0.5 font-mono text-sm font-semibold text-text">
                <span title={playtimeTitle}>
                  {formatDuration(game.totalSeconds, showDurationDays)}
                </span>
              </div>
            </div>
            <div className="text-right">
              <div className="text-[11px] font-medium uppercase tracking-wide text-text-faint">
                {t("Sessions")}
              </div>
              <div className="mt-0.5 font-mono text-sm font-semibold text-text">
                {game.sessionCount}
              </div>
            </div>
            <div className="text-right">
              <div className="text-[11px] font-medium uppercase tracking-wide text-text-faint">
                {t("Average")}
              </div>
              <div className="mt-0.5 font-mono text-sm font-semibold text-text">
                {formatDuration(averageSeconds, showDurationDays)}
              </div>
            </div>
          </div>

          {controllerNavigable ? (
            <DetailsKeyButton
              gameName={game.name}
              onClick={() => openDetails()}
              className="h-9 rounded-lg border border-border px-2.5 text-sm text-text-muted hover:bg-surface-hover hover:text-text"
            />
          ) : null}
          {showPlayButton ? (
            <IconButton
              aria-label={playState.ariaLabel}
              title={playState.title}
              data-tour={sampleName("demo-launch-play")}
              disabled={playState.disabled}
              onClick={handlePreferredLaunch}
              className={clsx(
                "shrink-0",
                playButtonRunning
                  ? "border-success-border bg-success-tint disabled:opacity-100"
                  : "border-accent/30 bg-accent-tint text-accent-ink hover:border-accent hover:bg-accent hover:text-accent-fg",
              )}
            >
              {playButtonRunning ? (
                <span className="relative flex h-2.5 w-2.5 items-center justify-center">
                  <span className="absolute inline-flex h-full w-full rounded-full bg-success opacity-50" />
                  <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-success shadow-[0_0_6px_rgb(var(--color-success)/0.8)]" />
                </span>
              ) : playState.loading ? (
                <Loader2 size={15} className="animate-spin" />
              ) : controllerNavigable ? (
                <>
                  <Play
                    size={15}
                    className="group-data-[controller-selected=true]:hidden"
                  />
                  <LaunchKeyHint compact />
                </>
              ) : (
                <Play size={15} />
              )}
            </IconButton>
          ) : showInstallInSteam ? (
            <IconButton
              icon={Download}
              aria-label={t("Install {{name}} in Steam", { name: game.name })}
              title={t("Install in Steam")}
              onClick={() => void handleInstallInSteam()}
              className="shrink-0 border-accent/30 bg-accent-tint text-accent-ink hover:border-accent hover:bg-accent hover:text-accent-fg"
            />
          ) : null}
          {canCloseGame ? (
            <IconButton
              data-controller-stop
              aria-label={t("Stop {{name}}", { name: game.name })}
              title={t("Stop game")}
              onClick={handleCloseGame}
              className="border-danger/50 bg-danger/10 text-danger hover:border-danger-solid hover:bg-danger-solid hover:text-white"
            >
              <CloseKeyHint size={11} />
            </IconButton>
          ) : null}

          {!selectionMode ? (
            <div
              className={clsx(
                "flex flex-col gap-1.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100",
                (launchTourDemo || stage.hoverButtons) && "opacity-100",
              )}
            >
              <IconButton
                icon={ClockPlus}
                data-tour={sampleName("demo-card-log-session")}
                aria-label={t("Log a missed session for {{name}}", {
                  name: game.name,
                })}
                title={t("Log missed session")}
                onClick={() => openLogSession("log-session")}
              />
              <IconButton
                icon={MoreHorizontal}
                data-tour={sampleName("demo-card-more")}
                aria-label={t("More actions for {{name}}", { name: game.name })}
                aria-haspopup="menu"
                title={t("More")}
                onClick={(event) => openMenuBelow(event.currentTarget)}
              />
            </div>
          ) : null}
        </div>
      </div>
      <input
        ref={coverInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        disabled={coverBusy}
        onChange={(event) => {
          void saveCover(event.currentTarget.files?.[0] ?? null);
        }}
      />
      <input
        ref={bannerInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        disabled={bannerBusy}
        onChange={(event) => {
          void saveBanner(event.currentTarget.files?.[0] ?? null);
        }}
      />
      {renderDialogs()}
    </SelectableLibraryCard>
  );
}

const MemoizedGameLibraryCard = memo(GameLibraryCard);

// The running session's time on its card. It reads the session and ticks on
// its own, so a checkpoint or the second hand re-renders only this span, not
// the card. A pause stops it (playedSeconds).
function RunningSessionClock({
  sessionId,
}: {
  sessionId?: ActiveSession["id"];
}) {
  const session = useAppStore((state) =>
    state.activeSessions.find((active) => active.id === sessionId),
  );
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  if (!session) return null;
  return (
    <>
      <span aria-hidden="true" className="shrink-0 opacity-55">
        ·
      </span>
      <span className="shrink-0 font-mono tabular-nums tracking-tight">
        {formatClock(playedSeconds(session, now))}
      </span>
    </>
  );
}

// Counts while the Playtime menu is open; menus only render while open.
function StopTimerMenuItem({
  session,
  onClick,
  dataTour,
}: {
  session: ActiveSession;
  onClick: () => void;
  dataTour?: string;
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  return (
    <ContextMenuItem
      icon={Square}
      dataTour={dataTour}
      className="tabular-nums [&>svg]:fill-current"
      onClick={onClick}
    >
      {t("Stop timer · {{time}}", {
        time: formatClock(playedSeconds(session, now)),
      })}
    </ContextMenuItem>
  );
}

function NewGameBadge() {
  return (
    <span
      title={t("Added in the last 7 days, not played yet")}
      className="shrink-0 rounded-full bg-accent/20 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-accent-ink"
    >
      {t("New")}
    </span>
  );
}

/* Shift + hover on a card (docs/shift-hover-plan.md): each launcher's
   playtime for a game from two or more launchers, otherwise when it was last
   played. Always rendered; styles.css shows it while Shift is held. */
function CardShiftPanel({
  game,
  compact,
  showDurationDays,
}: {
  game: GameSummary;
  /** The New row's small card: a 12-hour time would wrap at 13px. */
  compact: boolean;
  showDurationDays: boolean;
}) {
  const launchers = launcherPlaytimes(
    game.libraryImports.map((item) => item.entry),
  );
  const shell = clsx(
    "game-card-shift-view pointer-events-none absolute z-40 hidden flex-col rounded-[10px] border border-white/10 bg-bg/90 py-1 shadow-[0_8px_24px_rgb(0_0_0/0.45)] backdrop-blur-sm",
    compact ? "inset-x-1.5 bottom-1.5 px-2" : "inset-x-2 bottom-2 px-2.5",
  );
  if (launchers.length < 2) {
    // The list view's rule and format ("Last played …" / "Added …").
    const played = game.hasLastPlayedEvidence || game.sessionCount > 0;
    return (
      <div className={shell}>
        <div className="py-1">
          <div className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-text-faint">
            <Clock3 size={12} aria-hidden="true" />
            {played ? t("Last played") : t("Added")}
          </div>
          <div
            className={clsx(
              "font-mono font-semibold text-text",
              compact ? "text-xs" : "text-[13px]",
            )}
          >
            {formatLastPlayed(game.lastPlayedAt)}
          </div>
        </div>
      </div>
    );
  }
  // What PlayCounter adds on top of the launchers, so the rows add up to the
  // card's total (before Set total).
  const onTopSeconds =
    effectiveTotalSeconds(
      game.recordedSeconds,
      0,
      game.providerFloorSeconds,
      game.trackedSinceImportSeconds,
    ) - game.providerFloorSeconds;
  const row =
    "flex min-h-[28px] items-center gap-2 border-t border-white/10 text-[12.5px] first:border-t-0";
  return (
    <div className={shell}>
      {launchers.map(({ provider, seconds }) => (
        <div key={provider} className={row}>
          <ProviderBadge provider={provider} variant="mark" />
          <span className="min-w-0 flex-1 truncate text-text/85">
            {LIBRARY_PROVIDER_LABELS[provider]}
          </span>
          {seconds === null ? (
            <span className="shrink-0 text-xs text-text-faint">
              {provider === "battlenet"
                ? t("Not available")
                : t("Not reported")}
            </span>
          ) : (
            <span className="shrink-0 font-mono font-semibold text-text">
              {formatDuration(seconds, showDurationDays)}
            </span>
          )}
        </div>
      ))}
      {onTopSeconds >= 60 ? (
        <div className={row}>
          <img
            src="/brand/playcounter-mark-small.svg"
            alt=""
            className="h-[22px] w-[22px] shrink-0 object-contain"
          />
          <span className="min-w-0 flex-1 truncate text-text-muted">
            PlayCounter
          </span>
          <span className="shrink-0 font-mono font-semibold text-text-muted">
            +{formatDuration(onTopSeconds, showDurationDays)}
          </span>
        </div>
      ) : null}
    </div>
  );
}

function GameMetric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border border-border bg-bg px-3 py-2">
      <div className="text-xs text-text-faint">{label}</div>
      <div className="mt-1 truncate font-mono text-sm font-medium text-text">
        {value}
      </div>
    </div>
  );
}

function StopTrackingDialog({
  game,
  onCancel,
  onConfirm,
  demo = false,
}: {
  game: Exclude<PendingStopTracking, null>;
  onCancel: () => void;
  onConfirm: (clearHistory: boolean) => void;
  demo?: boolean;
}) {
  return (
    <Modal
      dataTour={demo ? "demo-ignore-dialog" : undefined}
      backdropDataTour={demo ? "demo-library-modal" : undefined}
      size="sm"
      labelId="stop-tracking-dialog-title"
      eyebrow={t("My Games")}
      title={t("Ignore this game?")}
      subtitle={game.name}
      icon={Ban}
      onClose={onCancel}
      footer={
        // One full-width row per button: the labels are long in some languages.
        <div className="grid gap-2">
          <Button variant="danger" onClick={() => onConfirm(true)}>
            {game.sessionCount > 0
              ? t("Ignore + delete {{count}} sessions", {
                  count: game.sessionCount,
                })
              : t("Ignore + clear history")}
          </Button>
          <Button variant="secondary" onClick={() => onConfirm(false)}>
            {t("Ignore game")}
          </Button>
          <Button variant="ghost" onClick={onCancel} data-autofocus>
            {t("Cancel")}
          </Button>
        </div>
      }
    >
      <p className="text-sm leading-6 text-text-muted">
        {game.emulatorLabels.length > 0
          ? t(
              "PlayCounter will ignore this local emulator-content mapping from now on. The emulator itself remains detectable.",
            )
          : t(
              "PlayCounter ignores this game's file from now on - it will never be tracked again. You can undo this anytime under Discovered → Ignored.",
            )}
      </p>
      {game.sessionCount > 0 ? (
        <p className="mt-2 text-sm leading-6 text-text-muted">
          {t(
            "{{count}} completed sessions can be kept in My History or cleared now. Clearing also deletes the game's notes and playthroughs and takes it off your shelves.",
            { count: game.sessionCount },
          )}
        </p>
      ) : null}
      <div className="mt-4 rounded-xl border border-border bg-bg px-3 py-2 text-xs text-text-faint">
        {game.exeNames.filter(Boolean).join(", ") ||
          game.emulatorLabels.join(", ")}
      </div>
    </Modal>
  );
}

function RemoveGameDialog({
  game,
  onCancel,
  onConfirm,
  demo = false,
}: {
  game: Exclude<PendingRemoval, null>;
  onCancel: () => void;
  onConfirm: (removeHistory: boolean) => void;
  demo?: boolean;
}) {
  return (
    <Modal
      dataTour={demo ? "demo-remove-dialog" : undefined}
      backdropDataTour={demo ? "demo-library-modal" : undefined}
      size="sm"
      labelId="remove-game-dialog-title"
      eyebrow={t("My Games")}
      title={t("Remove from library?")}
      subtitle={game.name}
      icon={Trash2}
      onClose={onCancel}
      footer={
        // One full-width row per button: the labels are long in some languages.
        <div className="grid gap-2">
          <Button variant="danger" onClick={() => onConfirm(true)}>
            {game.sessionCount > 0
              ? t("Remove + delete {{count}} sessions", {
                  count: game.sessionCount,
                })
              : t("Remove + clear history")}
          </Button>
          <Button variant="secondary" onClick={() => onConfirm(false)}>
            {t("Remove")}
          </Button>
          <Button variant="ghost" onClick={onCancel}>
            {t("Cancel")}
          </Button>
        </div>
      }
    >
      <p className="text-sm leading-6 text-text-muted">
        {t(
          "The game and its file match are removed, and a running session stops. PlayCounter will detect it again the next time you play, use Ignore game if you want it gone for good.",
        )}
      </p>
      <p className="mt-2 text-sm leading-6 text-text-muted">
        {t(
          "Your history, notes, playthroughs and shelves are kept and come back if the game is detected again, unless you delete them here.",
        )}
      </p>
    </Modal>
  );
}

function AddPlaytimeDialog({
  game,
  demo,
  onCancel,
  onConfirm,
}: {
  game: GameSummary;
  demo?: boolean;
  onCancel: () => void;
  onConfirm: (
    durationSeconds: number,
    endedAt: string,
    playthroughId?: string,
  ) => void;
}) {
  const journal = useGameJournal({ ...game, gameName: game.name });
  const [playthroughId, setPlaythroughId] = useState("");
  const [hours, setHours] = useState("");
  const [minutes, setMinutes] = useState("");
  const [dateValue, setDateValue] = useState(() =>
    localDateTimeValue(new Date()),
  );

  const durationSeconds =
    (Math.max(0, Number(hours) || 0) * 60 + Math.max(0, Number(minutes) || 0)) *
    60;
  const parsedDate = new Date(dateValue);
  const dateInvalid = Number.isNaN(parsedDate.getTime());
  const canSubmit = durationSeconds >= 1 && !dateInvalid;

  const handleSubmit = () => {
    if (!canSubmit) return;
    onConfirm(
      durationSeconds,
      parsedDate.toISOString(),
      playthroughId || undefined,
    );
  };

  return (
    <Modal
      size="sm"
      labelId="log-session-title"
      eyebrow={t("History")}
      title={t("Log a missed session")}
      subtitle={game.name}
      icon={ClockPlus}
      onClose={onCancel}
      dataTour={demo ? "demo-log-session-dialog" : undefined}
      backdropDataTour={demo ? "demo-log-session-backdrop" : undefined}
      footer={
        <div className="grid gap-2 sm:grid-cols-2">
          <Button
            data-tour={demo ? "demo-log-session-confirm" : undefined}
            variant="primary"
            icon={ClockPlus}
            onClick={handleSubmit}
            disabled={!canSubmit}
          >
            {t("Log session")}
          </Button>
          <Button variant="ghost" onClick={onCancel}>
            {t("Cancel")}
          </Button>
        </div>
      }
    >
      <p className="text-sm leading-6 text-text-muted">
        {t(
          "Use this when PlayCounter missed a session you actually played. Choose how long you played and when the session ended.",
        )}
      </p>

      <div className="mt-4 flex gap-3 rounded-xl border border-accent/20 bg-accent-tint px-3.5 py-3 text-sm">
        <History size={17} className="mt-0.5 shrink-0 text-accent-ink" />
        <div>
          <div className="font-semibold text-text">{t("Added to History")}</div>
          <p className="mt-0.5 leading-5 text-text-muted">
            {t(
              "This session will affect dates, streaks, and other play stats.",
            )}
          </p>
        </div>
      </div>

      <div className="mt-5 rounded-xl border border-border bg-bg/60 p-4">
        {!demo ? (
          <label className="mb-4 grid gap-2 text-sm text-text-muted">
            {t("Playthrough")}
            <Select
              aria-label={t("Manual session playthrough")}
              value={playthroughId}
              onChange={(event) => setPlaythroughId(event.target.value)}
            >
              <option value="">{defaultPlaythroughName()}</option>
              {journal.playthroughs.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
          </label>
        ) : null}
        <div className="mb-3">
          <h3 className="text-sm font-semibold text-text">
            {t("Session length")}
          </h3>
          <p className="mt-0.5 text-xs text-text-faint">
            {t("Enter the time you played in this session.")}
          </p>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <label className="grid gap-1.5 text-xs font-medium text-text-muted">
            {t("Hours")}
            <Input
              type="number"
              min={0}
              inputMode="numeric"
              value={hours}
              onChange={(event) => setHours(event.target.value)}
              placeholder="0"
              data-autofocus
            />
          </label>
          <label className="grid gap-1.5 text-xs font-medium text-text-muted">
            {t("Minutes")}
            <Input
              type="number"
              min={0}
              max={59}
              inputMode="numeric"
              value={minutes}
              onChange={(event) => setMinutes(event.target.value)}
              placeholder="0"
            />
          </label>
        </div>

        <label className="mt-4 grid gap-1.5 text-xs font-medium text-text-muted">
          <span className="inline-flex items-center gap-1.5">
            <CalendarDays size={13} />
            {t("When did the session end?")}
          </span>
          <Input
            type="datetime-local"
            value={dateValue}
            max={localDateTimeValue(new Date())}
            onChange={(event) => setDateValue(event.target.value)}
            className="w-full"
          />
        </label>
      </div>

      <p className="mt-3 text-xs leading-5 text-text-faint">
        {t(
          "Only know the game's total time? Use Adjust total playtime instead. It will not create a History entry.",
        )}
      </p>
    </Modal>
  );
}

function AdjustPlaytimeDialog({
  game,
  disabled,
  onCancel,
  onConfirm,
}: {
  game: GameSummary;
  disabled: boolean;
  onCancel: () => void;
  onConfirm: (targetSeconds: number) => void;
}) {
  const [hours, setHours] = useState(() =>
    Math.floor(game.totalSeconds / 3600).toString(),
  );
  const [minutes, setMinutes] = useState(() =>
    Math.floor((game.totalSeconds % 3600) / 60).toString(),
  );
  const hoursNumber = Number(hours);
  const minutesNumber = Number(minutes);
  const valuesValid =
    Number.isInteger(hoursNumber) &&
    hoursNumber >= 0 &&
    Number.isInteger(minutesNumber) &&
    minutesNumber >= 0 &&
    minutesNumber <= 59;
  const targetSeconds = valuesValid
    ? (hoursNumber * 60 + minutesNumber) * 60
    : 0;

  return (
    <Modal
      dataTour={game.kind === "tour-demo" ? "demo-adjust-dialog" : undefined}
      backdropDataTour={
        game.kind === "tour-demo" ? "demo-library-modal" : undefined
      }
      size="sm"
      labelId="adjust-playtime-title"
      eyebrow={t("Library total")}
      title={t("Adjust total playtime")}
      subtitle={game.name}
      icon={Clock3}
      onClose={onCancel}
      footer={
        <>
          <div className="grid gap-2 sm:grid-cols-2">
            <Button
              variant="primary"
              icon={Clock3}
              type="submit"
              form="adjust-playtime-form"
              disabled={!valuesValid || disabled}
            >
              {t("Save total")}
            </Button>
            <Button type="button" variant="ghost" onClick={onCancel}>
              {t("Cancel")}
            </Button>
          </div>
          {game.adjustmentSeconds !== 0 ? (
            <Button
              type="button"
              variant="ghost"
              icon={RotateCcw}
              className="mt-2 w-full"
              disabled={disabled}
              onClick={() =>
                onConfirm(
                  effectiveTotalSeconds(
                    game.recordedSeconds,
                    0,
                    game.providerFloorSeconds,
                    game.trackedSinceImportSeconds,
                  ),
                )
              }
            >
              {t("Reset to recorded time")}
            </Button>
          ) : null}
        </>
      }
    >
      <p className="text-sm leading-6 text-text-muted">
        {t(
          "Already played this game before using PlayCounter? Enter the full playtime shown by Steam or another launcher. You can also use this to correct a total that is wrong.",
        )}
      </p>

      <div className="mt-4 flex gap-3 rounded-xl border border-border bg-bg/60 px-3.5 py-3 text-sm">
        <History size={17} className="mt-0.5 shrink-0 text-text-faint" />
        <div>
          <div className="font-semibold text-text">
            {t("History stays unchanged")}
          </div>
          <p className="mt-0.5 leading-5 text-text-muted">
            {t("No session is added, edited, or removed.")}
          </p>
        </div>
      </div>

      <div className="mt-5 overflow-hidden rounded-xl border border-border bg-bg/60 text-sm">
        <div className="flex items-center justify-between gap-3 px-4 py-2.5 text-text-muted">
          <span>{t("Time from sessions")}</span>
          <span className="font-mono font-medium text-text">
            {formatDuration(game.recordedSeconds)}
          </span>
        </div>
        {game.providerFloorSeconds > 0 ? (
          <div className="flex items-center justify-between gap-3 border-t border-border px-4 py-2.5 text-text-muted">
            <span>{t("Launchers combined + played since the import")}</span>
            <span className="font-mono font-medium text-text">
              {formatDuration(
                game.providerFloorSeconds +
                  (game.trackedSinceImportSeconds ?? 0),
              )}
            </span>
          </div>
        ) : null}
        {game.adjustmentSeconds !== 0 ? (
          <div className="flex items-center justify-between gap-3 border-t border-border px-4 py-2.5 text-text-muted">
            <span>{t("Current adjustment")}</span>
            <span className="font-mono font-medium text-text">
              {game.adjustmentSeconds > 0 ? "+" : "−"}
              {formatDuration(Math.abs(game.adjustmentSeconds))}
            </span>
          </div>
        ) : null}
        <div className="flex items-center justify-between gap-3 border-t border-accent/20 bg-accent-tint px-4 py-3">
          <span className="font-semibold text-text">{t("Current total")}</span>
          <span className="font-mono text-base font-bold text-accent-ink">
            {formatDuration(game.totalSeconds)}
          </span>
        </div>
      </div>

      {disabled ? (
        <div className="mt-4 rounded-xl border border-warning-border bg-warning-tint px-3.5 py-3 text-sm leading-5 text-warning">
          {t("Stop the active session before changing the total.")}
        </div>
      ) : null}

      <form
        id="adjust-playtime-form"
        className="mt-5"
        onSubmit={(event) => {
          event.preventDefault();
          if (valuesValid && !disabled) onConfirm(targetSeconds);
        }}
      >
        <div className="rounded-xl border border-border bg-bg/60 p-4">
          <div className="mb-3">
            <h3 className="text-sm font-semibold text-text">
              {t("New total")}
            </h3>
            <p className="mt-0.5 text-xs text-text-faint">
              {t("Enter the full total, not only the hours that are missing.")}
            </p>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label className="grid gap-1.5 text-xs font-medium text-text-muted">
              {t("Hours")}
              <Input
                type="number"
                min={0}
                step={1}
                inputMode="numeric"
                value={hours}
                onChange={(event) => setHours(event.target.value)}
                data-autofocus
              />
            </label>
            <label className="grid gap-1.5 text-xs font-medium text-text-muted">
              {t("Minutes")}
              <Input
                type="number"
                min={0}
                max={59}
                step={1}
                inputMode="numeric"
                value={minutes}
                onChange={(event) => setMinutes(event.target.value)}
              />
            </label>
          </div>
        </div>

        {valuesValid && targetSeconds < game.recordedSeconds ? (
          <div className="mt-3 rounded-xl border border-warning-border bg-warning-tint px-3.5 py-3 text-sm leading-5 text-warning">
            {t(
              "This total is lower than your recorded sessions. Those sessions will still stay in History.",
            )}
          </div>
        ) : null}
      </form>
    </Modal>
  );
}

type GameMatchCheck =
  | {
      kind: "found";
      executableNames: string[];
      executableMatches: LibraryExecutableMatch[];
      apply: () => void;
    }
  | { kind: "needs_install" | "needs_file"; executableNames: string[] }
  | { kind: "unsupported" | "not_found" };

/** A launcher game's check, or a PlayCounter game's when there is no
 *  launcher entry. */
async function checkGameForMatches(input: {
  apiEndpoint: string;
  entry?: LibraryImportEntry;
  install?: LibraryInstallEntry;
  playcounterGame?: PlayCounterLibraryEntry;
  ignoredProcesses: ReadonlySet<string>;
  signal: AbortSignal;
}): Promise<GameMatchCheck> {
  if (input.entry) {
    const result = await checkLibraryImportForMatches({
      apiEndpoint: input.apiEndpoint,
      entry: input.entry,
      install: input.install,
      ignoredProcesses: input.ignoredProcesses,
      signal: input.signal,
    });
    if (result.kind !== "found") return result;
    return {
      kind: "found",
      executableNames: result.executableNames,
      executableMatches: result.executableMatches,
      apply: () => void commitLibraryImports([result.commit]),
    };
  }
  if (!input.playcounterGame) return { kind: "not_found" };
  const result = await checkPlayCounterGameForMatches({
    apiEndpoint: input.apiEndpoint,
    game: input.playcounterGame,
    signal: input.signal,
  });
  if (result.kind !== "found") return result;
  return {
    kind: "found",
    executableNames: result.files.map((file) => file.exeName),
    executableMatches: result.executableMatches,
    apply: () => {
      linkKnownGameFiles(result.files, result.game);
      persist();
    },
  };
}

function LibraryImportMatchCheckDialog({
  apiEndpoint,
  entry,
  install,
  playcounterGame,
  ignoredProcesses,
  offeredExecutableMatches,
  onCancel,
  onApplied,
}: {
  apiEndpoint: string;
  entry?: LibraryImportEntry;
  install?: LibraryInstallEntry;
  /** Checked when there is no launcher `entry`. */
  playcounterGame?: PlayCounterLibraryEntry;
  ignoredProcesses: ReadonlySet<string>;
  offeredExecutableMatches?: readonly LibraryExecutableMatch[];
  onCancel: () => void;
  onApplied: (executableNames: string[]) => void;
}) {
  const providerLabel = entry
    ? (providerTabConfig(entry.provider)?.label ?? entry.provider)
    : "PlayCounter";
  const gameName = entry?.name ?? playcounterGame?.name ?? "";
  const isOffline = useIsOffline();
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<GameMatchCheck | null>(null);
  const [error, setError] = useState("");
  const [applying, setApplying] = useState(false);
  const checking = !result && !error && !isOffline;
  // The startup offer is a preview only; applying still requires a fresh result.
  const executableMatches =
    result?.kind === "found"
      ? result.executableMatches
      : checking
        ? (offeredExecutableMatches ?? [])
        : [];
  const showingMatch = executableMatches.length > 0;

  useEffect(() => {
    if (isOffline) return;
    let cancelled = false;
    const controller = new AbortController();
    setResult(null);
    setError("");
    void checkGameForMatches({
      apiEndpoint,
      entry,
      install,
      playcounterGame,
      ignoredProcesses,
      signal: controller.signal,
    })
      .then((next) => {
        if (!cancelled) setResult(next);
      })
      .catch((cause) => {
        if (!cancelled) setError(formatError(cause));
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [
    apiEndpoint,
    attempt,
    entry,
    ignoredProcesses,
    install,
    isOffline,
    playcounterGame,
  ]);

  function applyMatch() {
    if (isOffline || applying || result?.kind !== "found") return;
    setApplying(true);
    setError("");
    try {
      result.apply();
      onApplied(result.executableNames);
    } catch (cause) {
      setError(formatError(cause));
      setApplying(false);
    }
  }

  const retry = () => setAttempt((value) => value + 1);
  const footer = (
    <div className="grid gap-2 sm:grid-cols-2">
      <Button
        variant={showingMatch ? "primary" : "secondary"}
        icon={showingMatch ? Check : Search}
        className="h-10"
        loading={checking || applying}
        aria-busy={checking || applying}
        disabled={isOffline}
        onClick={result?.kind === "found" ? applyMatch : retry}
      >
        {showingMatch
          ? t("Use matches", { count: executableMatches.length })
          : checking
            ? t("Checking…")
            : t("Check again")}
      </Button>
      <Button
        variant="ghost"
        className="h-10"
        disabled={applying}
        onClick={onCancel}
      >
        {showingMatch || checking ? t("Cancel") : t("Close")}
      </Button>
    </div>
  );

  return (
    <Modal
      size="md"
      labelId="library-match-check-title"
      eyebrow={t("{{providerLabel}} executable", { providerLabel })}
      title={t("Check matches for {{name}}", { name: gameName })}
      subtitle={
        !entry
          ? undefined
          : entry.provider === "battlenet"
            ? t("{{provider}} product {{id}}", {
                provider: providerLabel,
                id: entry.externalId,
              })
            : entry.provider === "steam"
              ? t("{{provider}} AppID {{id}}", {
                  provider: providerLabel,
                  id: entry.externalId,
                })
              : entry.provider === "epic"
                ? t("{{provider}} app name {{id}}", {
                    provider: providerLabel,
                    id: entry.externalId,
                  })
                : entry.provider === "gog"
                  ? t("{{provider}} ID {{id}}", {
                      provider: providerLabel,
                      id: entry.externalId,
                    })
                  : t("{{provider}} Title ID {{id}}", {
                      provider: providerLabel,
                      id: entry.externalId,
                    })
      }
      icon={Search}
      onClose={onCancel}
      footer={footer}
    >
      <p className="text-sm leading-6 text-text-muted">
        {t(
          "Checks whether IGDB or the approved Community database now knows an executable for this {{providerLabel}} game.",
          { providerLabel },
        )}
      </p>

      <div
        className={clsx(
          "mt-3 max-h-60 overflow-y-auto break-words rounded-xl border px-3 py-2.5 text-sm",
          isOffline
            ? "border-warning-border bg-warning-tint text-warning"
            : error
              ? "border-danger-border bg-danger-tint text-danger"
              : showingMatch
                ? "border-success-border/35 bg-bg/60 text-success"
                : result?.kind === "needs_install" ||
                    result?.kind === "needs_file" ||
                    result?.kind === "unsupported"
                  ? "border-warning-border bg-warning-tint text-warning"
                  : "border-border bg-bg/60 text-text-muted",
        )}
        role="status"
        aria-live="polite"
        aria-busy={checking}
      >
        {isOffline ? (
          <div className="flex items-center gap-2 font-medium">
            <WifiOff size={17} className="shrink-0" />{" "}
            {t("Checking the database needs an internet connection.")}
          </div>
        ) : error ? (
          <>
            <div className="font-semibold">{t("The match check failed")}</div>
            <div className="mt-1 text-text-muted">{error}</div>
          </>
        ) : showingMatch ? (
          <>
            <div className="flex items-center gap-2 font-semibold">
              <Check size={18} className="shrink-0" />{" "}
              {executableMatches.length === 1
                ? t("Executable match found")
                : t("Executable matches found")}
            </div>
            <ul className="mt-1.5 space-y-1.5">
              {executableMatches.map((match) => (
                <li
                  key={match.name.toLowerCase()}
                  className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1.5"
                >
                  <span className="min-w-0 max-w-full break-words font-mono text-xs leading-5 text-text">
                    {match.name}
                  </span>
                  <GameMatchBadges sources={match.sources} variant="label" />
                </li>
              ))}
            </ul>
            {checking ? (
              <span className="sr-only">
                {t("Confirming the latest match…")}
              </span>
            ) : null}
          </>
        ) : !result ? (
          <div className="flex items-center gap-2">
            <Loader2 size={18} className="shrink-0 animate-spin" />
            {t("Checking IGDB and community databases…")}
          </div>
        ) : result.kind === "needs_install" ? (
          <>
            <div className="font-semibold">
              {t("Local confirmation required")}
            </div>
            <p className="mt-1 leading-5 text-text-muted">
              {t(
                "The database knows {{join}}, but the filename can't be linked globally. Install the game and run a {{providerLabel}} scan so PlayCounter can safely scope it to that folder.",
                { join: result.executableNames.join(", "), providerLabel },
              )}
            </p>
          </>
        ) : result.kind === "needs_file" ? (
          <>
            <div className="font-semibold">
              {t("Local confirmation required")}
            </div>
            <p className="mt-1 leading-5 text-text-muted">
              {t(
                "The database knows {{join}}, but that name can't be linked on its own. Use Set launch file to pick the file on this PC.",
                { join: result.executableNames.join(", ") },
              )}
            </p>
          </>
        ) : result.kind === "unsupported" ? (
          <>
            {t(
              "This PlayCounter backend does not support {{providerLabel}} executable checks yet.",
              { providerLabel },
            )}
          </>
        ) : (
          <>
            <div className="font-semibold text-text">
              {t("No match found yet")}
            </div>
            <p className="mt-1 leading-5">
              {t(
                "There is still no approved executable for this {{providerLabel}} game. You can check again after a Community suggestion has been approved.",
                { providerLabel },
              )}
            </p>
          </>
        )}
      </div>
    </Modal>
  );
}

function MatchCheckDialog({
  game,
  exeName,
  current,
  onCancel,
  onApply,
  onReport,
  onSearchCommunity,
  sampleMatches,
}: {
  game: GameSummary;
  /** The file being checked, picked by the user when the card has more. */
  exeName: string;
  /** The game that file counts for now. */
  current: { gameId: number; source: GameSource | null };
  onCancel: () => void;
  onApply: (match: Game, pendingCommunity: boolean) => void;
  /** "Report wrong match…": the full report picker for this file. */
  onReport: () => void;
  onSearchCommunity?: () => void;
  /** A guide's sample: these are the results, nothing is looked up. */
  sampleMatches?: Game[];
}) {
  const sample = sampleMatches !== undefined;
  // A sample's bundled results need no connection.
  const isOffline = useIsOffline() && !sample;
  const [state, setState] = useState<"loading" | "error" | "done">("loading");
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState("");
  const [candidates, setCandidates] = useState<Game[]>([]);
  const [hiddenCount, setHiddenCount] = useState(0);
  const [selection, setSelection] = useState<Game | null>(null);
  const [pendingCommunityGameIds, setPendingCommunityGameIds] = useState<
    ReadonlySet<number>
  >(new Set());
  const [flaggedIdentifier, setFlaggedIdentifier] = useState<{
    reason: IdentifierFlagReason;
  }>();

  const isPendingCommunityMatch = (match: Game) =>
    match.source === "community" && pendingCommunityGameIds.has(match.id);
  const isCurrentMatch = (match: Game) =>
    isSameGame(match, { id: current.gameId, source: current.source });

  useEffect(() => {
    if (isOffline) return;
    let cancelled = false;
    setState("loading");
    setError("");
    void (async () => {
      try {
        const {
          games,
          hiddenCount: hidden,
          pendingCommunityGameIds: pendingIds,
          flaggedIdentifier: flag,
        } = sampleMatches
          ? {
              games: sampleMatches,
              hiddenCount: 0,
              pendingCommunityGameIds: undefined,
              flaggedIdentifier: undefined,
            }
          : await findGameMatches(exeName);
        if (cancelled) return;
        const pendingIdSet = new Set(pendingIds ?? []);
        setCandidates(sortMatchCandidates(games));
        setHiddenCount(hidden ?? 0);
        setPendingCommunityGameIds(pendingIdSet);
        setFlaggedIdentifier(flag);
        // A single combined IGDB/community result is preselected so applying
        // is one click - unless it is what the exe already uses. An ambiguous
        // set requires an explicit pick.
        setSelection(initialMatchSelection(games, current));
        setState("done");
      } catch (err) {
        if (cancelled) return;
        setError(formatError(err));
        setState("error");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [attempt, exeName, current.gameId, current.source, isOffline]);

  const nothingToSwitchTo =
    state === "done" && hiddenCount === 0 && candidates.every(isCurrentMatch);

  const footer = (
    <div className="grid gap-3">
      {/* In the footer: with 30 matches the end of the list is far away. */}
      {state === "done" && hiddenCount > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-sm text-text-muted">
          <span>
            {t(
              "Showing the first {{count}} of {{count2}} games that use this file name.",
              {
                count: candidates.length,
                count2: (candidates.length + hiddenCount).toLocaleString(
                  appLocale(),
                ),
              },
            )}
          </span>
          {onSearchCommunity && !isOffline ? (
            <button
              type="button"
              onClick={onSearchCommunity}
              className="inline-flex items-center gap-1.5 rounded-md px-1.5 py-0.5 font-medium text-accent-ink transition hover:bg-accent-tint focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
            >
              <Search size={14} />
              {t("Search for yours")}
            </button>
          ) : null}
        </div>
      ) : null}
      {selection ? (
        <p className="text-xs text-text-muted">
          <Trans
            t={t}
            i18nKey="<game>{{game}}</game> will be used for {{file}} on this PC."
            values={{ game: selection.name, file: exeName }}
            components={{ game: <strong className="text-text" /> }}
          />
        </p>
      ) : null}
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button
          variant={nothingToSwitchTo ? "primary" : "ghost"}
          icon={nothingToSwitchTo ? Check : undefined}
          onClick={onCancel}
        >
          {current.source === "custom"
            ? t("Keep custom game")
            : t("Keep current match")}
        </Button>
        {/* Only the current match came back: keeping it is the answer. */}
        {nothingToSwitchTo ? null : (
          <Button
            variant="primary"
            icon={Check}
            data-tour={sample ? "demo-match-check-use" : undefined}
            disabled={!selection || isOffline || isCurrentMatch(selection)}
            onClick={() => {
              if (selection && !isCurrentMatch(selection))
                onApply(selection, isPendingCommunityMatch(selection));
            }}
          >
            {t("Use this match")}
          </Button>
        )}
      </div>
      <div className="border-t border-border pt-3">
        {/* None of these: the same choices as Report wrong match. */}
        <Button variant="ghost" icon={Flag} onClick={onReport}>
          {t("Report wrong match…")}
        </Button>
      </div>
    </div>
  );

  return (
    <Modal
      dataTour={sample ? "demo-match-check-dialog" : undefined}
      backdropDataTour={sample ? "demo-library-modal" : undefined}
      size="md"
      labelId="match-check-title"
      eyebrow={t("Database match")}
      title={t("Check matches for {{name}}", { name: game.name })}
      subtitle={exeName}
      icon={state === "loading" && !isOffline ? Loader2 : Search}
      iconSpin={state === "loading" && !isOffline}
      onClose={onCancel}
      footer={footer}
    >
      <p className="text-sm leading-6 text-text-muted">
        <Trans
          t={t}
          i18nKey="Looks <file>{{file}}</file> up in IGDB and in approved community matches. Picking one changes it on this PC only."
          values={{ file: exeName }}
          components={{
            file: <span className="font-mono font-medium text-text" />,
          }}
        />
      </p>

      {flaggedIdentifier ? (
        <div className="mt-4 flex gap-3 rounded-xl border border-warning-border bg-warning-tint p-4 text-sm text-warning">
          <AlertTriangle size={18} className="mt-0.5 shrink-0" />
          <span>
            {flaggedIdentifier.reason === "not_a_game"
              ? t(
                  "Apps that are not games use this file name too, so PlayCounter no longer picks a game automatically.",
                )
              : t(
                  "Several games use this file name, so PlayCounter no longer picks a game automatically.",
                )}
          </span>
        </div>
      ) : null}

      <div className="mt-5" role="status" aria-live="polite">
        {isOffline ? (
          <div className="rounded-xl border border-warning-border bg-warning-tint p-5 text-sm text-warning">
            <div className="flex items-center gap-2 font-medium">
              <WifiOff size={17} />{" "}
              {t("Checking the database needs an internet connection.")}
            </div>
            <Button
              className="mt-3"
              variant="secondary"
              onClick={() => setAttempt((value) => value + 1)}
            >
              {t("Try again")}
            </Button>
          </div>
        ) : state === "loading" ? (
          <div className="grid gap-2" aria-busy>
            {Array.from({ length: 3 }, (_, index) => (
              <div
                key={index}
                className="h-[88px] animate-pulse rounded-xl border border-border bg-surface-hover"
              />
            ))}
            <span className="sr-only">
              {t("Checking IGDB and community databases…")}
            </span>
          </div>
        ) : state === "error" ? (
          <div className="rounded-xl border border-danger-border bg-danger-tint p-5 text-sm text-danger">
            <div className="font-medium">{t("Match check failed")}</div>
            <div className="mt-1">{error}</div>
            <Button
              className="mt-3"
              variant="secondary"
              onClick={() => setAttempt((value) => value + 1)}
            >
              {t("Try again")}
            </Button>
          </div>
        ) : candidates.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border bg-bg/60 p-6 text-center text-sm text-text-muted">
            <div className="font-medium text-text">
              {t("No database match for {{exeName}}.", { exeName })}
            </div>
            {current.source === "custom" ? (
              <div className="mt-1">
                {t("{{name}} stays a custom game.", { name: game.name })}
              </div>
            ) : null}
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <Button
                variant="secondary"
                icon={RotateCcw}
                onClick={() => setAttempt((value) => value + 1)}
              >
                {t("Check again")}
              </Button>
              {onSearchCommunity ? (
                <Button
                  variant="primary"
                  icon={Search}
                  onClick={onSearchCommunity}
                >
                  {t("Search the database")}
                </Button>
              ) : null}
            </div>
          </div>
        ) : (
          <div className="grid gap-2">
            {candidates.map((match) => {
              const selected = selection ? isSameGame(selection, match) : false;
              const current = isCurrentMatch(match);
              const content = (
                <>
                  {match.coverUrl ? (
                    <img
                      src={match.coverUrl}
                      alt=""
                      className="h-16 w-12 shrink-0 rounded-md bg-surface-hover object-cover"
                    />
                  ) : (
                    <span className="grid h-16 w-12 shrink-0 place-items-center rounded-md bg-surface-hover text-text-faint">
                      <Gamepad2 size={20} />
                    </span>
                  )}
                  <span className="min-w-0 flex-1">
                    <span
                      className="block truncate font-semibold text-text"
                      title={match.name}
                    >
                      {match.name}
                    </span>
                    <span className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      <SourceBadge source={match.source} />
                      {match.releaseYear ? (
                        <span className="text-xs text-text-faint">
                          {match.releaseYear}
                        </span>
                      ) : null}
                      {current ? (
                        <span className="rounded border border-border bg-surface-hover px-1.5 py-0.5 text-[11px] font-medium text-text-muted">
                          {t("Current match")}
                        </span>
                      ) : null}
                      {isPendingCommunityMatch(match) ? (
                        <span
                          title={t(
                            "Someone suggested this match and it is still being reviewed. Until it is approved, it only counts on this PC.",
                          )}
                          className="rounded border border-warning-border bg-warning-tint px-1.5 py-0.5 text-[11px] font-medium text-warning"
                        >
                          {t("In review")}
                        </span>
                      ) : null}
                    </span>
                  </span>
                  {selected ? (
                    <Check size={18} className="shrink-0 text-accent-ink" />
                  ) : null}
                </>
              );
              const className = clsx(
                "flex min-w-0 items-center gap-3 rounded-xl border p-3 text-left transition",
                current
                  ? "border-border bg-surface-hover/60 opacity-75"
                  : selected
                    ? "border-accent bg-accent/10 ring-1 ring-accent"
                    : "border-border bg-bg hover:border-accent/40 hover:bg-surface-hover",
              );
              return current ? (
                <div key={`${match.source}:${match.id}`} className={className}>
                  {content}
                </div>
              ) : (
                <button
                  key={`${match.source}:${match.id}`}
                  type="button"
                  aria-pressed={selected}
                  className={className}
                  onClick={() => setSelection(selected ? null : match)}
                >
                  {content}
                </button>
              );
            })}
          </div>
        )}
      </div>
    </Modal>
  );
}

function GameNameDialog({
  title,
  subtitle,
  description,
  confirmLabel,
  name,
  onNameChange,
  onCancel,
  onConfirm,
  demo = false,
}: {
  title: string;
  subtitle: string;
  description: string;
  confirmLabel: string;
  name: string;
  onNameChange: (value: string) => void;
  onCancel: () => void;
  onConfirm: () => void;
  demo?: boolean;
}) {
  return (
    <Modal
      dataTour={demo ? "demo-game-name-dialog" : undefined}
      backdropDataTour={demo ? "demo-library-modal" : undefined}
      size="sm"
      labelId="game-name-dialog-title"
      eyebrow={t("Custom game")}
      title={title}
      subtitle={subtitle}
      icon={Pencil}
      onClose={onCancel}
      footer={
        <div className="grid gap-2 sm:grid-cols-2">
          <Button
            variant="primary"
            type="submit"
            form="game-name-form"
            disabled={!name.trim()}
          >
            {confirmLabel}
          </Button>
          <Button variant="ghost" onClick={onCancel}>
            {t("Cancel")}
          </Button>
        </div>
      }
    >
      <p className="mt-2 text-sm text-text-muted">{description}</p>

      <form
        id="game-name-form"
        className="mt-4"
        onSubmit={(event) => {
          event.preventDefault();
          onConfirm();
        }}
      >
        <label className="grid gap-1.5 text-xs font-medium text-text-muted">
          {t("Game name")}
          <Input
            value={name}
            onChange={(event) => onNameChange(event.target.value)}
            maxLength={120}
            data-autofocus
            placeholder={t("e.g. Stardew Valley (modded)")}
          />
        </label>
      </form>
    </Modal>
  );
}

function formatError(error: unknown) {
  return nativeText(error instanceof Error ? error.message : String(error));
}
