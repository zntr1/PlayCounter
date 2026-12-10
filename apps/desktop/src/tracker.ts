import { isLibraryProvider, validLibraryExternalId } from "@playcounter/shared";
import { requestJsonResponse, requestWithTimeout } from "./requestJson";
import { RateLimitError, responseError } from "./rateLimitedFetch";
import { startLibraryImportMatchChecks } from "./library/matchOffers";
import {
  disposePostGameAchievementRefresh,
  schedulePostGameAchievementRefresh,
} from "./achievements/backgroundRefresh";
import {
  initializeHotkeys,
  disposeHotkeys,
  moveCaptionHotkey,
  setMouseHotkeyGames,
} from "./hotkeys";
import { initializeQuickNotes, disposeQuickNotes } from "./quickNote";
import { initializeQuickAdd, disposeQuickAdd } from "./quickAdd";
import { disposeCounterKeys, initializeCounterKeys } from "./counterInput";
import { disposeCounterBox, initializeCounterBox } from "./counterBox";
import { initializeScreenshots, disposeScreenshots } from "./screenshots";
import { disposeScreenshotBox, initializeScreenshotBox } from "./screenshotBox";
import {
  initializeLiveTimer,
  disposeLiveTimer,
  syncLiveTimer,
} from "./liveTimer";
import {
  initializePlaytimeReminder,
  disposePlaytimeReminder,
} from "./playtimeReminder";
import { initializeAutoPause, disposeAutoPause } from "./autoPause";
import {
  initializePlayStationLive,
  disposePlayStationLive,
} from "./playstationLive";
import {
  initializeNintendoRefresh,
  disposeNintendoRefresh,
} from "./nintendoRefresh";
import {
  initializeAutomaticBackups,
  disposeAutomaticBackups,
} from "./automaticBackups";
import { hideMainWindowToTray } from "./hideToTrayOnLaunch";
import { coverOverride } from "./pickedCovers";
import type {
  CommunityGameAlias,
  CommunityGameSuggestionPayload,
  CommunityGameSuggestionResponse,
  CommunitySuggestionCancelPayload,
  CommunitySuggestionCancelResponse,
  Contribution,
  ContributionCounts,
  ContributionStatus,
  ContributionsResponse,
  EmulatorLaunchContext,
  EmulatorContentSuggestionResponse,
  EmulatorResolveResponse,
  Game,
  GameSource,
  GameMetadataResponse,
  IdentifierFlagReason,
  IdentifierReportPayload,
  IdentifierReportResponse,
  IgnoredProcessReportPayload,
  IgnoredProcessReportResponse,
  IgnoredProcessReportStatus,
  LibraryProviderId,
  InstallPresencePayload,
  MatchProcessesResponse,
  PerFolderFilesResponse,
  Platform,
  ProcessIdentifier,
  Session,
  Settings,
} from "@playcounter/shared";
import { getVersion } from "@tauri-apps/api/app";
import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import {
  useAppStore,
  useProcessScan,
  useToolUsage,
  applyPersistedProjection,
  persistableState,
  BUILD_STAGE,
  DEFAULT_API_ENDPOINT,
  canonicalGameKey,
  canCancelCommunitySuggestion,
  fileMatchSource,
  autoDetectionKeys,
  createGameIdentityResolver,
  gameMetadataConflictsWithRef,
  gameMetadataKey,
  isOfflineStatus,
  resolvedCanonicalGameKey,
  getGameJournal,
  personalGameIdentity,
  reconcileSessionPlaythroughs,
  foldSessionsIntoArchive,
  type ActiveSession,
  type AmbiguousProcessMatch,
  type ExeCacheEntry,
  type GameMetadata,
  type LaunchTarget,
  type LaunchTargetOwner,
  type ProcessSnapshot,
} from "./store";
import {
  isVolatileLaunchPath,
  isWindowsExecutablePath,
  launchErrorKind,
  launchFileBaseName,
  manualLaunchTargetKey,
  shouldForgetLaunchTarget,
  shouldForgetOnLaunchError,
  type LaunchOutcome,
  type LaunchPathReport,
  type LaunchPathStatus,
} from "./gameLaunch";
import {
  isLaunchWay,
  type LaunchWay,
  type SavedLaunchArguments,
  type SavedLaunchWayChoice,
} from "./launchWay";
import {
  emulatorTargetCompatibility,
  isValidEmulatorBinaryPath,
  isValidEmulatorContentPath,
  resolveEmulatorBinary,
  resolveEmulatorLaunchTarget,
  shouldForgetEmulatorOnLaunchError,
  shouldForgetEmulatorPath,
  type EmulatorBinaryEntry,
  type EmulatorLaunchCandidate,
  type EmulatorLaunchOutcome,
  type EmulatorLaunchTarget,
} from "./emulatorLaunch";
import { countNeedsReview } from "./discoveredReview";
import {
  DISCOVERED_REVIEW_REMINDER_ID,
  DISCOVERED_REVIEW_REMINDER_THRESHOLD,
  discoveredReviewReminderText,
  evaluateDiscoveredReviewReminder,
  sanitizeDiscoveredReviewReminder,
} from "./discoveredReminder";
import { matchesProcessPatternSet } from "./ignoredProcessPatterns";
import { reportInstallPresence } from "./installPresence";
import { formatReportedAppVersion, readInstallSource } from "./installSource";
import { startFeedbackReplies } from "./feedbackReplies";
import { startCurrentCoverRefresh } from "./currentCovers";
import { currentPlatform } from "./platform";
import {
  evaluateMilestones,
  milestoneMetrics,
  migrateAwardedMilestones,
  parseMilestoneId,
  moveAdjustmentsOnTop,
  recordedSecondsByGame,
} from "./milestones";
import {
  contributionKey,
  contributionNotification,
  emulatorContributionKey,
  emulatorContributionNotification,
  notificationEmoji,
  normalizeFeedbackReplyCursor,
  seedEmulatorSeenStatus,
  shouldNotifyContributionTransition,
  type AppNotification,
} from "./notifications";
import {
  gameSecondsKey,
  gameSecondsKeys,
  sanitizeGameSecondsRecord,
} from "./gameSeconds";
import {
  addToolIntervals,
  carryDiscoveredSeconds,
  creditToolUsage,
  sanitizeToolUsage,
  toolIdentityKey,
  withToolArt,
  type RunningTool,
} from "./toolUsage";
import {
  effectiveTotalSeconds,
  nextAdjustmentSeconds,
} from "./playtimeAdjustments";
import {
  blockPersistenceAfterFailedLoad,
  isPersistenceSuspended,
  persistAppState,
  readPersistedRecord,
  restorePersistedText,
  STORAGE_KEY,
  writePersistedRecord,
} from "./persistence";
import { fetchAccountContributions, startAccount } from "./account/runtime";
import { useAccount } from "./account/session";
import { sanitizePersistedShape } from "./persistedShape";
import { HIDDEN_DIGITS, sessionTimeHidden } from "./playtimeVisibility";
import { normalizeCollapsedSections } from "./sectionCollapse";
import { normalizeSessions, splitStoredSessions } from "./sessionPersistence";
import {
  combineSessions,
  editSession,
  splitSession,
  type SessionTimes,
} from "./sessionEdits";
import {
  journalNote,
  playthroughName,
  sanitizePlaythroughSeconds,
  type GameJournal,
  type PersonalShelf,
} from "./personalLibrary";
import {
  sanitizeArchivedCounts,
  sanitizeCounts,
  sanitizeGameCounters,
  withCounts,
} from "./counters";
import { applyTheme, normalizeAccentColor } from "./theme";
import { resolveMyGamesPresentationSettings } from "./ui/myGamesPresentation";
import { tours } from "./ui/tour/tourDefinitions";
import { normalizeProfile } from "./account/profile";
import { normalizeTourProgress } from "./ui/tour/tourState";
import { loadExeDetails } from "./ui/exeDetails";
import { decideCollision } from "./softwareCollision";
import {
  armDesktopOverlays,
  disposeDesktopOverlays,
  emitOverlayEvent,
  initializeDesktopOverlays,
  newestSession,
  noteDiscoveredExecutable,
  showCurrentSessionOverlay,
  showPauseToggledOverlay,
} from "./desktopOverlayBridge";
import { playedMs, playedSeconds } from "./sessionTime";
import {
  noticeSleep,
  resetSleepWatch,
  skipSleepInPicker,
  skipSleepInSession,
  skipSleepInStretch,
} from "./sleepGap";
import { milestoneMetricLabel, pickTopMilestone } from "./desktopOverlays";
import {
  armControllerBridge,
  disposeControllerBridge,
  initializeControllerBridge,
} from "./controllerBridge";
import { adapterFor } from "./emulators/registry";
import {
  accumulateObservationRuntime,
  creditableSeconds,
  reconcileEmulatorReadings,
} from "./emulators/resolve";
import {
  contentKey,
  GENERIC_IDENTITY_DENYLIST,
  isShareableToken,
} from "./emulators/signals";
import {
  isShareableEmulatorMapping,
  type EmulatorShareContext,
} from "./emulators/share";
import { toPublicSnapshots } from "./emulators/publicProjection";
import { customLocalGameId } from "./library/localGameIds";
import { isGenericExeName } from "./library/exeCandidates";
import { setPerFolderFiles } from "./library/perFolderFiles";
import {
  reverseResolveLibraryGame,
  searchLibraryGames,
} from "./library/gameLookup";
import { knownGameFiles } from "./library/knownGameFiles";
import {
  gamesLinkedToExe,
  gamesPlayedWithExe,
  genericExeFolder,
  genericFolderLink,
  isInFolder,
  isInIgnoredFolder,
  localCustomGameId,
  mayBeInLinkFolder,
  moveGenericNameLinksToFolders,
} from "./library/genericExeLinks";
import type {
  AccountReading,
  IgnoredExeFolder,
  LibraryImportEntry,
  LibraryInstallEntry,
  PlayCounterLibraryEntry,
  ScopedExeLink,
} from "./library/types";
import { libraryEntryKey } from "./library/types";
import { playsOnConsole } from "./library/importProfiles";
import { forgetLauncherAutoAdd } from "./library/libraryAutoAddState";
import { removeAccountReading } from "./library/accountReadings";
import { deleteAchievementList } from "./achievements/achievementLists";
import {
  syncLibraryInstalls,
  syncLibraryInstallsThrottled,
} from "./library/libraryAutoSync";
import {
  scanWatchFolders,
  scanWatchFoldersThrottled,
  startWatchFolderLinks,
} from "./library/watchFolders";
import {
  failedOnItsFile,
  findMovedDrives,
  findMovedFiles,
  relinkMovedFolders,
  resetMovedDrives,
} from "./library/movedDrives";
import {
  isInsideFolder,
  readWatchFolders,
  restoreDismissedFolder,
} from "./library/watchFolderState";
import {
  providerFloorKey,
  providerFloors,
  providerFloorsByKey,
} from "./library/playtimeFloor";
import { normalizePlayCounterLibraryEntry } from "./library/playcounterLibrary";
import {
  normalizeWindowsDir,
  resolveScopedLink,
  scopedExeLinkKey,
} from "./library/scopedLinks";
import {
  findLocalLink,
  findLocalLinksByExe,
  listLocalLinks,
  writeLocalLink,
  type LocalLink,
  type LocalLinkRef,
} from "./localLinks";
import {
  isRejectedGameFile,
  sanitizeRejectedGameFiles,
  withoutRejectedGameFile,
} from "./rejectedGameFiles";
import type {
  EmulatorContentObservation,
  EmulatorContentSignal,
  EmulatorMapping,
  EmulatorMappingShare,
  EmulatorObservation,
  EmulatorRuntimeState,
  KnownEmulator,
  RawEmulatorSignals,
} from "./emulators/types";
import {
  appLocale,
  applyFormats,
  applyLanguage,
  formatNumericDate,
  getT,
  subscribeLanguage,
} from "./i18n";

const t = getT("tracker");

const FAKE_HISTORY_GAME_ID_BASE = -900_000_000;
const FAKE_HISTORY_SESSION_ID_BASE = -900_000_000;
const FAKE_HISTORY_EXE_PREFIX = "playcounter-fake-";
const SESSION_CHECKPOINT_INTERVAL_MS = 60_000;
// Minimum accumulated discovered runtime before it is credited to a game on
// take-over. Avoids polluting history with a few seconds of background noise.
const MIN_BACKFILL_SECONDS = 60;
// The database lists up to 10,000 games for a name like Game.exe. Only the
// first ones are shown (and saved); past them the user searches.
const MAX_MATCH_CANDIDATES = 30;
const BACKEND_HEALTH_INTERVAL_MS = 60_000;
const BACKEND_HEALTH_TIMEOUT_MS = 2_500;
const API_REQUEST_TIMEOUT_MS = 8_000;
// The match-processes API accepts at most 200 lookup items per request.
const MATCH_PROCESSES_BATCH_SIZE = 200;
export const PENDING_COMMUNITY_RETRY_MS = 5 * 60 * 1000;

type PersistedState = {
  gameJournals?: Record<string, GameJournal>;
  personalShelves?: PersonalShelf[];
  archivedPlaythroughSeconds?: Record<string, number>;
  archivedCounts?: unknown;
  installUuid?: string;
  contributionOwnerUuid?: string;
  settings?: Partial<Settings>;
  exeCache?: ExeCacheEntry[];
  launchTargets?: LaunchTarget[];
  manualLaunchTargets?: LaunchTarget[];
  launchWayChoices?: unknown[];
  launchArguments?: unknown[];
  emulatorAutoBinaries?: EmulatorBinaryEntry[];
  emulatorManualBinaries?: EmulatorBinaryEntry[];
  emulatorAutoLaunchTargets?: EmulatorLaunchTarget[];
  emulatorManualLaunchTargets?: EmulatorLaunchTarget[];
  emulatorLaunchCandidates?: EmulatorLaunchCandidate[];
  gameMetadata?: GameMetadata[];
  libraryImports?: LibraryImportEntry[];
  playcounterLibrary?: PlayCounterLibraryEntry[];
  libraryInstalls?: LibraryInstallEntry[];
  scopedExeLinks?: ScopedExeLink[];
  ignoredExeFolders?: unknown[];
  rejectedGameFiles?: unknown[];
  ambiguousMatches?: AmbiguousProcessMatch[];
  emulatorMappings?: EmulatorMapping[];
  emulatorObservations?: EmulatorObservation[];
  knownEmulators?: KnownEmulator[];
  sessions?: Session[];
  activeSession?: ActiveSession;
  activeSessions?: ActiveSession[];
  blacklist?: string[];
  notifications?: AppNotification[];
  feedbackReplyCursor?: unknown;
  discoveredReviewReminder?: unknown;
  seenContributionStatus?: Record<string, ContributionStatus>;
  contributionCounts?: ContributionCounts;
  emulatorContributionCounts?: ContributionCounts;
  awardedMilestones?: unknown;
  awardedMilestoneIds?: unknown;
  milestonesInitializedAt?: string;
  archivedSeconds?: number;
  archivedGameSeconds?: Record<string, number>;
  archivedConsoleSeconds?: Record<string, number>;
  playtimeAdjustments?: Record<string, number>;
  customHeroArt?: unknown;
  customCoverArt?: unknown;
  toolUsage?: unknown;
  collapsedSections?: unknown;
  tours?: unknown;
  profile?: unknown;
  lastSeenReleaseNotesVersion?: unknown;
  autoDetectedGameKeys?: string[];
  memoryLaneNotPlayed?: unknown;
  suppressStartupNotificationsOnce?: boolean;
  suppressContributionNotificationsOnce?: boolean;
  languageNoticeSeen?: boolean;
  battleNetPlaytimeNoticeSeen?: boolean;
  closedScanWarnings?: unknown;
  discordInviteSnoozedAt?: unknown;
  discordInviteDone?: boolean;
};

type ProcessMatch = {
  process: ProcessSnapshot;
  game: Game;
  startedAt?: string;
  emulator?: EmulatorLaunchContext;
};

export type GameAliasRef = {
  gameId: number;
  source: Game["source"] | null;
};

export type GameMatchLookup = {
  games: Game[];
  /** Matches left out after the first MAX_MATCH_CANDIDATES. */
  hiddenCount?: number;
  pendingCommunityGameIds?: number[];
  flaggedIdentifier?: { reason: IdentifierFlagReason };
};

export type NegativeReportOutcome = {
  localBlockApplied: boolean;
  ignoreFileUpdated: boolean;
  report: IdentifierReportResponse["status"] | "failed" | "skipped";
  /** Set when only this folder's copy of a generic exe (Game.exe) was
   *  ignored; nothing is reported for such a name. */
  folder?: string;
};

export type LocalProcessIgnoreOutcome = Pick<
  NegativeReportOutcome,
  "localBlockApplied" | "ignoreFileUpdated" | "folder"
>;

export type IgnoredProcessSuggestionResult =
  | {
      kind: "suggested";
      status: IgnoredProcessReportStatus;
    }
  | { kind: "disabled" }
  | { kind: "not_eligible"; reason: "matched_game" | "ambiguous_picker" }
  | { kind: "skipped"; reason: "offline" | "no_install_uuid" }
  | { kind: "failed" };

export type IgnoredProcessSuggestionOutcome = LocalProcessIgnoreOutcome & {
  suggestion: IgnoredProcessSuggestionResult;
};

export type BulkIgnoreDiscoveredItem = {
  exeName: string;
  exePath?: string | null;
};

export type BulkIgnoreDiscoveredUndoData = {
  exeNames: string[];
  folderKeys: string[];
  restoredCacheEntries: ExeCacheEntry[];
};

export type BulkIgnoreDiscoveredOutcome = {
  ignoredCount: number;
  folderIgnoredCount: number;
  ignoreFileUpdated: boolean;
  suggestedCount: number;
  undo: BulkIgnoreDiscoveredUndoData;
};

type IgnoredProcessesResponse = {
  processes: string[];
  userProcesses?: string[];
  userFilePath: string;
};

// Last time each custom game's exe was sent to the community upgrade check.
// Without this the check fires on every process scan (every few seconds) for
// the whole time a custom game is running. Not persisted; a restart re-checks
// once, which is what the startup approval recheck does anyway.
const communityUpgradeCheckedAt = new Map<string, number>();
const ignoredProcessSuggestionRequests = new Map<
  string,
  Promise<IgnoredProcessSuggestionOutcome>
>();

let initialized = false;
let startupTimer: number | undefined;
let startupWork: Promise<void> | undefined;
let readyTimer: number | undefined;
let readyWork: Promise<void> | undefined;
let backendHealthTimer: number | undefined;
let contributionsTimer: number | undefined;
let stopAccountContributions: (() => void) | undefined;
let stopFeedbackReplies: (() => void) | undefined;
let stopCurrentCoverRefresh: (() => void) | undefined;

let processTimer: number | undefined;
let trayTimer: number | undefined;
let unsubscribeTraySync: (() => void) | undefined;
let stopLibraryImportMatchChecks: (() => void) | undefined;
let nextSessionSequence = 0;
let scanInFlight: Promise<void> | undefined;
let installPresencePingInFlight: Promise<void> | undefined;
let scanQueued = false;
let canonicalBackfillDone = false;
let canonicalBackfillInFlight: Promise<boolean> | undefined;
const canonicalMetadataCheckedIds = new Set<number>();
const metadataHydrationRequests = new Map<string, Promise<boolean>>();
let emulatorRuntime = new Map<string, EmulatorRuntimeState>();
let emulatorPrivacy = { userName: "", homeDirName: "" };
let emulatorPrivacyReady = false;
let emulatorLookupUnavailableUntil = 0;
let emulatorSharingUnavailableUntil = 0;
let communityCancelUnavailableUntil = 0;
const communitySuggestionCancelGuard = new Map<
  string,
  { ref: LocalLinkRef; exeName: string; gameId: number }
>();
let lastEmulatorRunningKeys = new Set<string>();
const launchInFlight = new Map<string, number>();
const emulatorLaunchInFlight = new Map<string, number>();
// Per running game (session key), its processes in the last scan. Close game
// ends these. Sessions being closed end without the session popup.
const runningGameProcesses = new Map<string, ProcessSnapshot[]>();
const closingSessionIds = new Set<number>();
// A file explicitly picked in Start game belongs to the process we spawned.
// Keep it only until that process first identifies its content, not until a
// database match arrives (the player may switch games while choosing a match).
const pendingEmulatorLaunchFiles = new Map<
  number,
  {
    emulatorId: string;
    filePath: string;
    launchedAt: number;
    returnedAt: number;
    processStartedAt?: number;
  }
>();
let launchVerificationInFlight: Promise<number> | undefined;
let lastLaunchVerificationAt = 0;
const LAUNCH_REENTRY_GUARD_MS = 3_000;
const LAUNCH_VERIFICATION_THROTTLE_MS = 60 * 1_000;
let stopFocusLaunchVerification: (() => void) | undefined;
let savedDataUnreadable = false;
let stopWatchFolderLinks: (() => void) | undefined;

const launcherBlacklist = [
  "epicgameslauncher.exe",
  "steam.exe",
  "battle.net.exe",
  "eadesktop.exe",
  "goggalaxy.exe",
  "ubisoftconnect.exe",
];

export async function initializeTracker() {
  if (initialized || isPersistenceSuspended()) return;
  initialized = true;
  logRuntime("tracker initialize started");

  let loaded = false;
  try {
    hydrate();
    loaded = true;
  } catch (error) {
    logRuntime(`saved data failed to load: ${formatError(error)}`);
    blockPersistenceAfterFailedLoad();
  }
  // A PC with an account syncs what it just loaded; without one this does
  // nothing. Never after a failed load: that state is not the saved data.
  if (loaded) {
    void startAccount({
      ready: whenNoScanRuns,
      load: loadSavedDataWhileRunning,
    }).catch((error) =>
      logRuntime(`account sync could not start: ${formatError(error)}`),
    );
  }
  // Whatever replaced saved data that failed to load must never be saved over
  // it. Nothing runs that could save until an update, a restore or a reset.
  if (isPersistenceSuspended()) {
    useAppStore.getState().setRuntimeError(
      savedDataUnreadable
        ? t(
            "PlayCounter can't read its saved data. To protect it, tracking and saving are paused. Restore a backup with Import data in Settings, or reset PlayCounter to start over.",
          )
        : t(
            "PlayCounter couldn't load your saved data. To protect it, tracking and saving are paused. Your data is still there and an update can fix this. Please send feedback.",
          ),
      // Tracking and saving stay paused, so the message stays on screen.
      { closable: false },
    );
    return;
  }
  initializeAutomaticBackups();
  initializeDesktopOverlays();
  initializeHotkeys();
  initializeQuickNotes();
  initializeQuickAdd();
  initializeCounterKeys();
  initializeCounterBox();
  initializeLiveTimer(runningGamePids, (sessionId) => {
    togglePauseSession(sessionId);
  });
  initializeScreenshots(runningGamePids);
  initializeScreenshotBox(runningGamePids);
  initializeAutoPause({
    gamePids: runningGamePids,
    pause: (sessionId, at) => pauseSession(sessionId, { at, kind: "away" }),
    resume: (sessionId, at) => resumeSession(sessionId, { at }),
  });
  initializePlayStationLive({
    start: startConsoleSession,
    see: seeConsoleSession,
    end: endConsoleSession,
  });
  initializeNintendoRefresh();
  initializePlaytimeReminder();
  initializeControllerBridge();
  syncTrayNowPlaying();
  scheduleTraySync();
  const unsubscribeStoreTraySync = useAppStore.subscribe(
    (state, previousState) => {
      if (
        processTimer !== undefined &&
        state.settings.pollingIntervalSeconds !==
          previousState.settings.pollingIntervalSeconds
      ) {
        scheduleProcessPolling(state.settings.pollingIntervalSeconds);
      }
      if (state.activeSessions !== previousState.activeSessions) {
        syncTrayNowPlaying();
        scheduleTraySync();
      }
      if (
        state.backendHealth.status === "online" &&
        previousState.backendHealth.status !== "online" &&
        !canonicalBackfillDone
      ) {
        void backfillCanonicalGameIds();
      }
    },
  );
  // The tray texts are worded here, so send them again once a newly picked
  // language has finished loading.
  const unsubscribeLanguageTraySync = subscribeLanguage(syncTrayNowPlaying);
  unsubscribeTraySync = () => {
    unsubscribeStoreTraySync();
    unsubscribeLanguageTraySync();
  };
  logRuntime("tracker state hydrated");

  startupTimer = window.setTimeout(() => {
    startupWork = finishTrackerStartup();
  }, 1_000);
}

export async function stopTrackerForReset() {
  disposePostGameAchievementRefresh();
  window.clearTimeout(startupTimer);
  window.clearTimeout(readyTimer);
  await Promise.allSettled([startupWork, readyWork]);
  // Startup may have scheduled these while we were waiting for native work.
  window.clearTimeout(readyTimer);
  useAppStore.getState().cleanup?.();
  if (trayTimer) window.clearInterval(trayTimer);
  unsubscribeTraySync?.();
  disposeDesktopOverlays();
  disposeHotkeys();
  disposeQuickNotes();
  disposeQuickAdd();
  disposeCounterKeys();
  disposeCounterBox();
  disposeLiveTimer();
  disposeScreenshots();
  disposeScreenshotBox();
  disposeAutoPause();
  disposePlayStationLive();
  disposeNintendoRefresh();
  disposePlaytimeReminder();
  disposeControllerBridge();
  await scanInFlight;
}

async function finishTrackerStartup() {
  logRuntime("tracker deferred startup started");
  // Before the first scan, so a name new on the list rarely meets a game
  // that already started on its old name link.
  void refreshPerFolderFiles("startup");
  await loadEmulatorPrivacyContext();
  await loadIgnoredProcesses();
  scheduleProcessPolling(
    useAppStore.getState().settings.pollingIntervalSeconds,
  );
  logRuntime("tracker process polling scheduled");

  let identityResolved = false;
  try {
    const installUuid = await getInstallUuid();
    useAppStore.getState().adoptInstallIdentity(installUuid);
    persist();
    identityResolved = true;
    logRuntime("install UUID loaded");
  } catch (error) {
    logRuntime(`install UUID failed: ${formatError(error)}`);
    useAppStore
      .getState()
      .setRuntimeError(
        t("Tauri command failed: {{error}}", { error: formatError(error) }),
      );
  }

  await backfillCanonicalGameIds();
  // After the backfill, so games stamped with their IGDB id there are asked
  // about too.
  stopCurrentCoverRefresh = startCurrentCoverRefresh();

  // Recovery is decided by the next process scan, not by session age. A game
  // may have kept running for hours while PlayCounter was closed.
  scheduleBackendHealthChecks();

  logRuntime("process listener skipped; polling is active");

  stopFocusLaunchVerification = recheckLibraryOnFocus();
  stopWatchFolderLinks = startWatchFolderLinks();

  useAppStore.getState().setCleanup(() => {
    logRuntime("tracker cleanup running");
    disposePostGameAchievementRefresh();
    stopFocusLaunchVerification?.();
    stopFocusLaunchVerification = undefined;
    stopWatchFolderLinks?.();
    stopWatchFolderLinks = undefined;
    if (backendHealthTimer) window.clearInterval(backendHealthTimer);
    backendHealthTimer = undefined;
    if (contributionsTimer) window.clearInterval(contributionsTimer);
    contributionsTimer = undefined;
    stopAccountContributions?.();
    stopAccountContributions = undefined;
    stopFeedbackReplies?.();
    stopFeedbackReplies = undefined;
    stopCurrentCoverRefresh?.();
    stopCurrentCoverRefresh = undefined;
    if (processTimer) window.clearInterval(processTimer);
    processTimer = undefined;
    resetSleepWatch();
    if (trayTimer) window.clearInterval(trayTimer);
    trayTimer = undefined;
    unsubscribeTraySync?.();
    unsubscribeTraySync = undefined;
    stopLibraryImportMatchChecks?.();
    stopLibraryImportMatchChecks = undefined;
    canonicalBackfillDone = false;
    canonicalBackfillInFlight = undefined;
    canonicalMetadataCheckedIds.clear();
    metadataHydrationRequests.clear();
    emulatorRuntime.clear();
    lastEmulatorRunningKeys.clear();
    launchInFlight.clear();
    emulatorLaunchInFlight.clear();
    pendingEmulatorLaunchFiles.clear();
    launchVerificationInFlight = undefined;
    installPresencePingInFlight = undefined;
    lastLaunchVerificationAt = 0;
    resetMovedDrives();
    disposeDesktopOverlays();
    disposeHotkeys();
    disposeQuickNotes();
    disposeQuickAdd();
    disposeCounterKeys();
    disposeCounterBox();
    disposeLiveTimer();
    disposeScreenshots();
    disposeScreenshotBox();
    disposeAutoPause();
    disposePlayStationLive();
    disposeNintendoRefresh();
    disposePlaytimeReminder();
    disposeAutomaticBackups();
    disposeControllerBridge();
    initialized = false;
  });

  readyTimer = window.setTimeout(() => {
    readyWork = (async () => {
      // A disk with a new drive letter: its stored paths move before the
      // Play check below would forget them (docs/drive-letter-plan.md).
      await findMovedDrives("startup");
      const suppressStartupNotifications =
        useAppStore.getState().suppressStartupNotificationsOnce;
      if (identityResolved) {
        await pollContributions("startup", {
          suppressNotifications: suppressStartupNotifications,
        });
      }
      evaluateAndStoreMilestones({
        suppressNotifications: suppressStartupNotifications,
      });
      await recheckPendingCommunityApprovals("startup");
      await requestProcessScan("startup");
      await verifyLaunchTargets("startup");
      await syncLibraryInstalls("startup");
      await scanWatchFolders("startup");
      if (suppressStartupNotifications) {
        baselineDiscoveredReviewReminder();
        useAppStore.setState({ suppressStartupNotificationsOnce: false });
        persist();
        logRuntime("post-import notification baseline completed");
      }
      armDesktopOverlays();
      armControllerBridge();
      stopLibraryImportMatchChecks = startLibraryImportMatchChecks();
    })();
  }, 1_500);
  if (identityResolved) {
    stopFeedbackReplies = startFeedbackReplies();
    contributionsTimer = window.setInterval(
      () => void pollContributions("interval"),
      30 * 60 * 1000,
    );
    // Signed in, the contributions are the account's; signed out, this
    // install's again (docs/account-facts-plan.md).
    stopAccountContributions = useAccount.subscribe((state, before) => {
      if (state.session?.accountId !== before.session?.accountId) {
        void pollContributions("account changed");
      }
    });
  }
}

// The API target belongs to the build mode, not to imported or stale local
// settings. Dev Tools can still override it for the current run, but every
// launch starts from the endpoint compiled for local/test/prod.
function applyBuildApiEndpoint(settings: Settings): Settings {
  const current = settings.apiEndpoint?.replace(/\/+$/, "");
  const configured = DEFAULT_API_ENDPOINT.replace(/\/+$/, "");
  if (current && current !== configured) {
    logRuntime(
      `resetting ${BUILD_STAGE} API endpoint ${current} -> ${DEFAULT_API_ENDPOINT}`,
    );
  }
  return { ...settings, apiEndpoint: DEFAULT_API_ENDPOINT };
}

const positiveInteger = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value > 0;

export function normalizePersistedLibraryImport(
  value: unknown,
): LibraryImportEntry | null {
  if (!value || typeof value !== "object") return null;
  const entry = value as Partial<LibraryImportEntry>;
  if (
    !isLibraryProvider(entry.provider) ||
    !validLibraryExternalId(entry.provider, entry.externalId) ||
    !positiveInteger(entry.igdbId) ||
    !positiveInteger(entry.gameId) ||
    (entry.source !== "igdb" && entry.source !== "community") ||
    typeof entry.name !== "string" ||
    typeof entry.coverUrl !== "string" ||
    typeof entry.importedAt !== "string" ||
    typeof entry.lastReadAt !== "string" ||
    (entry.providerSeconds !== null &&
      (typeof entry.providerSeconds !== "number" ||
        !Number.isFinite(entry.providerSeconds) ||
        entry.providerSeconds < 0)) ||
    (entry.providerHasPlayedEvidence !== undefined &&
      typeof entry.providerHasPlayedEvidence !== "boolean") ||
    !Array.isArray(entry.linkedExeNames) ||
    (entry.linkedExeSources !== undefined &&
      !Array.isArray(entry.linkedExeSources))
  ) {
    return null;
  }
  const linkedExeNames = entry.linkedExeNames
    .filter((item): item is string => typeof item === "string")
    .map((item) => item.toLowerCase());
  const linkedExeSources = Array.isArray(entry.linkedExeSources)
    ? entry.linkedExeSources.filter(
        (item): item is GameSource =>
          item === "igdb" || item === "community" || item === "custom",
      )
    : [];
  if (linkedExeNames.length > 0 && linkedExeSources.length === 0) {
    linkedExeSources.push(entry.source);
  }
  const { accounts: savedAccounts, ...saved } = entry;
  const accounts = Array.isArray(savedAccounts)
    ? savedAccounts.flatMap((item) => {
        const reading = normalizeAccountReading(item);
        return reading ? [reading] : [];
      })
    : [];
  return {
    ...saved,
    providerSeconds:
      entry.providerSeconds === null
        ? null
        : Math.round(entry.providerSeconds as number),
    recordedSecondsAtRead:
      typeof entry.recordedSecondsAtRead === "number" &&
      Number.isFinite(entry.recordedSecondsAtRead) &&
      entry.recordedSecondsAtRead >= 0
        ? Math.round(entry.recordedSecondsAtRead)
        : undefined,
    linkedExeNames,
    linkedExeSources: [...new Set(linkedExeSources)],
    // A broken reading is dropped; the game and its total stay.
    ...(accounts.length > 0 ? { accounts } : {}),
  } as LibraryImportEntry;
}

/** One saved account reading, or null when it isn't one. */
function normalizeAccountReading(value: unknown): AccountReading | null {
  if (!value || typeof value !== "object") return null;
  const reading = value as Partial<Record<keyof AccountReading, unknown>>;
  const validDate = (date: unknown): date is string =>
    typeof date === "string" && Number.isFinite(Date.parse(date));
  if (
    typeof reading.key !== "string" ||
    reading.key.length === 0 ||
    reading.key.length > 64 ||
    (reading.name !== undefined &&
      reading.name !== null &&
      typeof reading.name !== "string") ||
    (reading.seconds !== null &&
      (typeof reading.seconds !== "number" ||
        !Number.isFinite(reading.seconds) ||
        reading.seconds < 0)) ||
    !validDate(reading.readAt)
  ) {
    return null;
  }
  const name =
    typeof reading.name === "string" ? reading.name.trim().slice(0, 64) : "";
  return {
    key: reading.key,
    name: name || null,
    seconds: reading.seconds === null ? null : Math.round(reading.seconds),
    ...(validDate(reading.lastPlayedAt)
      ? { lastPlayedAt: reading.lastPlayedAt }
      : {}),
    ...(typeof reading.hasPlayedEvidence === "boolean"
      ? { hasPlayedEvidence: reading.hasPlayedEvidence }
      : {}),
    readAt: reading.readAt,
  };
}

/**
 * Imports saved before PlayCounter time counted on top of launcher totals
 * have no snapshot. Sessions that started before the last read are in the
 * launcher total; archived time has no dates and counts as before, so the
 * total can only grow from what these saves showed. Returns the games it
 * filled.
 */
export function fillRecordedSecondsAtRead(
  libraryImports: Map<string, LibraryImportEntry>,
  recorded: ReturnType<typeof recordedSecondsByGame>,
) {
  const filled = new Set<string>();
  for (const [key, entry] of libraryImports) {
    if (
      entry.providerSeconds === null ||
      entry.recordedSecondsAtRead !== undefined
    )
      continue;
    const readAtMs = Date.parse(entry.lastReadAt);
    libraryImports.set(key, {
      ...entry,
      recordedSecondsAtRead: recorded.secondsFor(
        providerFloorKey(entry),
        Number.isFinite(readAtMs) ? readAtMs : Infinity,
      ),
    });
    filled.add(providerFloorKey(entry));
  }
  return filled;
}

export function backfillLibraryExecutableCache(
  exeCache: Map<string, ExeCacheEntry>,
  libraryImports: Iterable<LibraryImportEntry>,
  scopedExeLinks: Iterable<ScopedExeLink> = [],
) {
  let changed = false;
  const scopedNames = new Set(
    [...scopedExeLinks].map((entry) => entry.exeName.toLowerCase()),
  );
  for (const entry of libraryImports) {
    // A Battle.net product/variant is identified by its folder. Backups may
    // omit local paths; never reconstruct a basename-only match from them.
    if (entry.provider === "battlenet") continue;
    // A console copy has no PC file to rebuild.
    if (playsOnConsole(entry.provider)) continue;
    const identifierSource = entry.linkedExeSources.includes("igdb")
      ? "igdb"
      : entry.linkedExeSources.includes("community")
        ? "community"
        : entry.linkedExeSources.includes("custom")
          ? "custom"
          : entry.source;
    for (const exeName of entry.linkedExeNames) {
      // A generic name (Game.exe) is only ever linked to its folder.
      if (isGenericExeName(exeName)) continue;
      const key = exeName.toLowerCase();
      const existing = exeCache.get(key);
      if (existing?.state === "blacklisted") continue;
      if (existing?.state === "matched" || scopedNames.has(key)) continue;
      exeCache.set(key, {
        exeName,
        state: "matched",
        gameId: entry.gameId,
        igdbId: entry.igdbId,
        gameName: entry.name,
        coverUrl: entry.coverUrl,
        source: entry.source,
        identifierSource,
        libraryProvider: entry.provider,
        libraryExternalId: entry.externalId,
        lastCheckedAt: entry.lastReadAt,
      });
      changed = true;
    }
  }
  return changed;
}

/**
 * PlayStation imports before 2026-11-02 linked the PC version's files from
 * the database. A console copy has none: those links go. A file that ran
 * here stays, PlayCounter linked it itself. Returns whether anything changed.
 */
export function unlinkConsoleImportFiles(
  exeCache: Map<string, ExeCacheEntry>,
  libraryImports: Map<string, LibraryImportEntry>,
) {
  let changed = false;
  for (const [key, entry] of exeCache) {
    if (entry.libraryProvider && playsOnConsole(entry.libraryProvider)) {
      exeCache.delete(key);
      changed = true;
    }
  }
  for (const [key, imported] of libraryImports) {
    if (!playsOnConsole(imported.provider)) continue;
    const kept = imported.linkedExeNames.filter(
      (exeName) => exeCache.get(exeName.toLowerCase())?.state === "matched",
    );
    if (kept.length === imported.linkedExeNames.length) continue;
    const sources = new Set<GameSource>();
    for (const exeName of kept) {
      const source = fileMatchSource(exeCache.get(exeName.toLowerCase())!);
      if (source) sources.add(source);
    }
    libraryImports.set(key, {
      ...imported,
      linkedExeNames: kept,
      linkedExeSources: [...sources],
    });
    changed = true;
  }
  return changed;
}

function normalizeApprovedCommunityIdentifierSource<
  T extends {
    source?: GameSource;
    identifierSource?: GameSource;
    communitySuggestionVerified?: boolean;
    communitySuggestionStatus?: ContributionStatus;
  },
>(entry: T): T {
  return entry.source === "community" &&
    (entry.identifierSource === undefined ||
      entry.identifierSource === "custom") &&
    (entry.communitySuggestionStatus === "verified" ||
      entry.communitySuggestionVerified === true)
    ? { ...entry, identifierSource: "community" }
    : entry;
}

function reconcileLibraryImportIdentifierSources(
  libraryImports: Map<string, LibraryImportEntry>,
  exeCache: ReadonlyMap<string, ExeCacheEntry>,
  scopedExeLinks: ReadonlyMap<string, ScopedExeLink>,
) {
  let changed = false;
  for (const [key, imported] of libraryImports) {
    if (!imported.linkedExeSources.includes("custom")) continue;
    const sources = new Set<GameSource>(
      imported.linkedExeSources.filter((source) => source !== "custom"),
    );
    let unresolvedCustom = false;
    for (const linkedExeName of imported.linkedExeNames) {
      const linkedKey = linkedExeName.toLowerCase();
      const currentSources: GameSource[] = [];
      const cached = exeCache.get(linkedKey);
      if (
        cached?.state === "matched" &&
        cached.source &&
        ((cached.libraryProvider === imported.provider &&
          cached.libraryExternalId === imported.externalId) ||
          (cached.source === "community" && cached.igdbId === imported.igdbId))
      ) {
        currentSources.push(fileMatchSource(cached) ?? cached.source);
      }
      for (const scoped of scopedExeLinks.values()) {
        if (
          scoped.exeName.toLowerCase() === linkedKey &&
          scoped.provider === imported.provider &&
          scoped.externalId === imported.externalId
        ) {
          currentSources.push(fileMatchSource(scoped) ?? scoped.source);
        }
      }
      if (currentSources.length === 0) unresolvedCustom = true;
      else currentSources.forEach((source) => sources.add(source));
    }
    if (unresolvedCustom) sources.add("custom");
    const linkedExeSources = [...sources];
    if (
      linkedExeSources.length === imported.linkedExeSources.length &&
      linkedExeSources.every(
        (source, index) => source === imported.linkedExeSources[index],
      )
    ) {
      continue;
    }
    libraryImports.set(key, { ...imported, linkedExeSources });
    changed = true;
  }
  return changed;
}

/**
 * Puts the saved data into the app. `whileRunning`: the app already runs
 * (loadSavedDataWhileRunning); what belongs to this run is kept then.
 */
export function hydrate(options: { whileRunning?: boolean } = {}) {
  const running = options.whileRunning ? useAppStore.getState() : null;
  const hadPersistedStateOnStartup = running
    ? running.hadPersistedStateOnStartup
    : localStorage.getItem(STORAGE_KEY) !== null;
  const persisted = readPersisted();
  let shouldPersistAchievementMigration =
    (!Array.isArray(persisted.awardedMilestones) &&
      Array.isArray(persisted.awardedMilestoneIds) &&
      persisted.awardedMilestoneIds.length > 0) ||
    (Array.isArray(persisted.awardedMilestones) &&
      persisted.awardedMilestones.some(
        (value) =>
          value !== null &&
          typeof value === "object" &&
          (value as Record<string, unknown>).backfilled === true,
      )) ||
    !Array.isArray(persisted.autoDetectedGameKeys);
  const loadedSettings = applyBuildApiEndpoint({
    // While running the app's own settings are no base: a setting that is
    // gone from the saved data goes back to how PlayCounter starts.
    ...(running ? useAppStore.getInitialState() : useAppStore.getState())
      .settings,
    ...moveCaptionHotkey(persisted.settings),
    accentColor: normalizeAccentColor(persisted.settings?.accentColor),
    ignoredEmulatorIds: [
      ...new Set(
        (persisted.settings?.ignoredEmulatorIds ?? [])
          .filter((id): id is string => typeof id === "string")
          .map((id) => id.trim().toLowerCase())
          .filter(Boolean),
      ),
    ],
    ...resolveMyGamesPresentationSettings(persisted.settings),
  });
  const settings: Settings =
    loadedSettings.rememberLaunchPaths === false
      ? {
          ...loadedSettings,
          rememberLaunchPaths: false,
          gameLaunchingEnabled: false,
          controllerNavigationEnabled: false,
        }
      : loadedSettings.gameLaunchingEnabled === true
        ? loadedSettings
        : { ...loadedSettings, controllerNavigationEnabled: false };
  const rememberLaunchPaths = settings.rememberLaunchPaths !== false;
  const shouldPersistLaunchPathOptOut =
    !rememberLaunchPaths &&
    [
      persisted.launchTargets,
      persisted.manualLaunchTargets,
      persisted.emulatorAutoBinaries,
      persisted.emulatorManualBinaries,
      persisted.emulatorAutoLaunchTargets,
      persisted.emulatorManualLaunchTargets,
      persisted.emulatorLaunchCandidates,
    ].some((values) => Array.isArray(values) && values.length > 0);
  const blacklist = persisted.blacklist ?? [];
  const exeCache = persisted.exeCache ?? [];
  const exeCacheMap = new Map(
    exeCache.map((entry) => {
      const { runningSince: _runningSince, ...rest } = entry;
      const normalized = normalizeApprovedCommunityIdentifierSource(
        // While the app runs, an app that runs keeps its open window.
        inferSuggestionStatus(running ? entry : rest),
      );
      return [entry.exeName.toLowerCase(), normalized] as const;
    }),
  );
  function persistedLaunchTarget(value: unknown): LaunchTarget | null {
    if (!value || typeof value !== "object") return null;
    const target = value as Partial<LaunchTarget>;
    const owner = target.owner as Partial<LaunchTargetOwner> | undefined;
    const source = owner?.source;
    if (
      typeof target.exeName !== "string" ||
      !target.exeName.trim() ||
      !isWindowsExecutablePath(target.path) ||
      typeof owner?.gameId !== "number" ||
      !Number.isFinite(owner.gameId) ||
      (source !== undefined &&
        source !== null &&
        source !== "igdb" &&
        source !== "community" &&
        source !== "custom")
    ) {
      return null;
    }
    return {
      exeName: target.exeName,
      path: target.path,
      owner: { gameId: owner.gameId, source: source ?? null },
    };
  }
  const launchTargets = new Map<string, LaunchTarget>();
  if (rememberLaunchPaths) {
    for (const value of persisted.launchTargets ?? []) {
      const target = persistedLaunchTarget(value);
      if (target) launchTargets.set(target.exeName.toLowerCase(), target);
    }
  }
  const manualLaunchTargets = new Map<string, LaunchTarget>();
  if (rememberLaunchPaths) {
    for (const value of persisted.manualLaunchTargets ?? []) {
      const target = persistedLaunchTarget(value);
      if (target) {
        manualLaunchTargets.set(manualLaunchTargetKey(target.owner), target);
      }
    }
  }
  const launchWayChoices = new Map<string, LaunchWay>();
  for (const value of persisted.launchWayChoices ?? []) {
    const entry = value as Partial<SavedLaunchWayChoice>;
    if (typeof entry.key === "string" && isLaunchWay(entry.way)) {
      launchWayChoices.set(entry.key, entry.way);
    }
  }
  const launchArguments = new Map<string, string>();
  for (const value of persisted.launchArguments ?? []) {
    const entry = value as Partial<SavedLaunchArguments>;
    if (
      typeof entry.key === "string" &&
      typeof entry.args === "string" &&
      entry.args.trim()
    ) {
      launchArguments.set(entry.key, entry.args.trim());
    }
  }
  function persistedEmulatorBinary(value: unknown): EmulatorBinaryEntry | null {
    if (!value || typeof value !== "object") return null;
    const entry = value as Partial<EmulatorBinaryEntry>;
    if (
      typeof entry.emulatorId !== "string" ||
      !adapterFor(entry.emulatorId)?.launch ||
      !isValidEmulatorBinaryPath(entry.emulatorId, entry.exePath) ||
      typeof entry.setAt !== "string"
    ) {
      return null;
    }
    return {
      emulatorId: entry.emulatorId,
      exePath: entry.exePath,
      setAt: entry.setAt,
    };
  }
  function persistedEmulatorTarget(
    value: unknown,
  ): EmulatorLaunchTarget | null {
    if (!value || typeof value !== "object") return null;
    const target = value as Partial<EmulatorLaunchTarget>;
    if (
      typeof target.contentKey !== "string" ||
      !target.contentKey.startsWith(`${target.emulatorId}:`) ||
      typeof target.emulatorId !== "string" ||
      !isValidEmulatorContentPath(target.emulatorId, target.filePath) ||
      typeof target.setAt !== "string"
    ) {
      return null;
    }
    return {
      contentKey: target.contentKey,
      emulatorId: target.emulatorId,
      filePath: target.filePath,
      setAt: target.setAt,
    };
  }
  const hydrateMap = <T>(
    values: unknown[] | undefined,
    parse: (value: unknown) => T | null,
    key: (value: T) => string,
  ) => {
    const result = new Map<string, T>();
    for (const value of values ?? []) {
      const parsed = parse(value);
      if (parsed) result.set(key(parsed), parsed);
    }
    return result;
  };
  const emulatorAutoBinaries = hydrateMap(
    rememberLaunchPaths ? persisted.emulatorAutoBinaries : undefined,
    persistedEmulatorBinary,
    (entry) => entry.emulatorId,
  );
  const emulatorManualBinaries = hydrateMap(
    rememberLaunchPaths ? persisted.emulatorManualBinaries : undefined,
    persistedEmulatorBinary,
    (entry) => entry.emulatorId,
  );
  const emulatorAutoLaunchTargets = hydrateMap(
    rememberLaunchPaths ? persisted.emulatorAutoLaunchTargets : undefined,
    persistedEmulatorTarget,
    (target) => target.contentKey,
  );
  const emulatorManualLaunchTargets = hydrateMap(
    rememberLaunchPaths ? persisted.emulatorManualLaunchTargets : undefined,
    persistedEmulatorTarget,
    (target) => target.contentKey,
  );
  const emulatorLaunchCandidates = hydrateMap(
    rememberLaunchPaths ? persisted.emulatorLaunchCandidates : undefined,
    (value) => {
      const target = persistedEmulatorTarget(value);
      if (!target || !value || typeof value !== "object") return null;
      const displayName = (value as Partial<EmulatorLaunchCandidate>)
        .displayName;
      if (
        typeof displayName !== "string" ||
        !displayName.trim() ||
        displayName !== launchFileBaseName(target.filePath)
      ) {
        return null;
      }
      return { ...target, displayName };
    },
    (candidate) => candidate.contentKey,
  );
  const persistedLibraryInstall = (
    value: unknown,
  ): LibraryInstallEntry | null => {
    if (!value || typeof value !== "object") return null;
    const entry = value as Partial<LibraryInstallEntry>;
    if (
      !isLibraryProvider(entry.provider) ||
      !validLibraryExternalId(entry.provider, entry.externalId) ||
      typeof entry.installPath !== "string" ||
      !normalizeWindowsDir(entry.installPath) ||
      typeof entry.scannedAt !== "string"
    ) {
      return null;
    }
    return entry as LibraryInstallEntry;
  };
  const persistedScopedExeLink = (value: unknown): ScopedExeLink | null => {
    if (!value || typeof value !== "object") return null;
    const entry = value as Partial<ScopedExeLink>;
    if (
      (entry.provider !== undefined && !isLibraryProvider(entry.provider)) ||
      (entry.provider === undefined
        ? entry.externalId !== undefined
        : !validLibraryExternalId(entry.provider, entry.externalId)) ||
      // Launcher links always carry an IGDB id; a generic exe's link to a
      // game named on this PC (or a community game without one) has none.
      ((entry.provider !== undefined || entry.igdbId !== undefined) &&
        !positiveInteger(entry.igdbId)) ||
      (entry.exePath !== undefined &&
        !isWindowsExecutablePath(entry.exePath)) ||
      typeof entry.gameId !== "number" ||
      !Number.isFinite(entry.gameId) ||
      !entry.exeName ||
      typeof entry.pathPrefix !== "string" ||
      !normalizeWindowsDir(entry.pathPrefix) ||
      (entry.source !== "igdb" &&
        entry.source !== "community" &&
        entry.source !== "custom") ||
      typeof entry.gameName !== "string" ||
      typeof entry.coverUrl !== "string" ||
      typeof entry.setAt !== "string"
    ) {
      return null;
    }
    return normalizeApprovedCommunityIdentifierSource(entry as ScopedExeLink);
  };
  const libraryImports = hydrateMap(
    persisted.libraryImports,
    normalizePersistedLibraryImport,
    (entry) => libraryEntryKey(entry.provider, entry.externalId),
  );
  const playcounterLibrary = hydrateMap(
    persisted.playcounterLibrary,
    normalizePlayCounterLibraryEntry,
    (entry) => `igdb#${entry.igdbId}`,
  );
  const libraryInstalls = hydrateMap(
    persisted.libraryInstalls,
    persistedLibraryInstall,
    (entry) => libraryEntryKey(entry.provider, entry.externalId),
  );
  const scopedExeLinks = hydrateMap(
    persisted.scopedExeLinks,
    persistedScopedExeLink,
    (entry) => scopedExeLinkKey(entry.exeName, entry.pathPrefix)!,
  );
  const ignoredExeFolders = hydrateMap(
    persisted.ignoredExeFolders,
    (value: unknown): IgnoredExeFolder | null => {
      if (!value || typeof value !== "object") return null;
      const entry = value as Partial<IgnoredExeFolder>;
      return typeof entry.exeName === "string" &&
        isGenericExeName(entry.exeName) &&
        typeof entry.pathPrefix === "string" &&
        normalizeWindowsDir(entry.pathPrefix) &&
        typeof entry.ignoredAt === "string"
        ? {
            exeName: entry.exeName,
            pathPrefix: entry.pathPrefix,
            ignoredAt: entry.ignoredAt,
          }
        : null;
    },
    (entry) => scopedExeLinkKey(entry.exeName, entry.pathPrefix)!,
  );
  if (
    reconcileLibraryImportIdentifierSources(
      libraryImports,
      exeCacheMap,
      scopedExeLinks,
    )
  ) {
    shouldPersistAchievementMigration = true;
  }
  const unlinkedConsoleImportFiles = unlinkConsoleImportFiles(
    exeCacheMap,
    libraryImports,
  );
  const backfilledLibraryExecutableCache = backfillLibraryExecutableCache(
    exeCacheMap,
    libraryImports.values(),
    scopedExeLinks.values(),
  );
  const hydratedActiveSessions = normalizePersistedActiveSessions(persisted);
  // Saves from before folder links hold Game.exe as a name link.
  const movedGenericNameLinks = moveGenericNameLinksToFolders(
    exeCacheMap,
    scopedExeLinks,
    launchTargets,
    hydratedActiveSessions,
  );
  const gameMetadataMap = new Map(
    (persisted.gameMetadata ?? []).map((game) => [gameMetadataKey(game), game]),
  );
  const { kept: hydratedSessions, removed: hydratedOverflow } =
    splitStoredSessions(
      (persisted.sessions ?? []).map((session) =>
        session.counts === undefined
          ? inferSuggestionStatus(session)
          : withCounts(
              inferSuggestionStatus(session),
              sanitizeCounts(session.counts),
            ),
      ),
    );
  const hydratedArchive = foldSessionsIntoArchive(
    Math.max(0, persisted.archivedSeconds ?? 0),
    sanitizeGameSecondsRecord(persisted.archivedGameSeconds, { signed: false }),
    hydratedOverflow,
    sanitizePlaythroughSeconds(persisted.archivedPlaythroughSeconds),
    sanitizeGameSecondsRecord(persisted.archivedConsoleSeconds, {
      signed: false,
    }),
    sanitizeArchivedCounts(persisted.archivedCounts),
  );
  const hydratedResolver = createGameIdentityResolver(
    gameMetadataMap,
    exeCacheMap,
    libraryImports,
  );
  const gamesReadBeforeSnapshots = fillRecordedSecondsAtRead(
    libraryImports,
    recordedSecondsByGame({
      sessions: hydratedSessions,
      archivedGameSeconds: hydratedArchive.archivedGameSeconds,
      archivedConsoleSeconds: hydratedArchive.archivedConsoleSeconds,
      resolveIgdbId: hydratedResolver,
    }),
  );
  const playtimeAdjustments = sanitizeGameSecondsRecord(
    persisted.playtimeAdjustments,
    { signed: true },
  );
  if (
    moveAdjustmentsOnTop(playtimeAdjustments, gamesReadBeforeSnapshots, {
      sessions: hydratedSessions,
      archivedGameSeconds: hydratedArchive.archivedGameSeconds,
      archivedConsoleSeconds: hydratedArchive.archivedConsoleSeconds,
      providerFloors: providerFloors(libraryImports.values()),
      resolveIgdbId: hydratedResolver,
    }) ||
    gamesReadBeforeSnapshots.size > 0
  ) {
    shouldPersistAchievementMigration = true;
  }
  const autoDetectedGameKeys = (() => {
    if (Array.isArray(persisted.autoDetectedGameKeys)) {
      return [
        ...new Set(
          persisted.autoDetectedGameKeys.filter(
            (key): key is string => typeof key === "string" && Boolean(key),
          ),
        ),
      ];
    }
    const keys = new Set<string>();
    const resolver = createGameIdentityResolver(
      gameMetadataMap,
      exeCacheMap,
      libraryImports,
    );
    for (const session of hydratedSessions) {
      for (const key of autoDetectionKeys(session, resolver)) keys.add(key);
    }
    for (const entry of exeCacheMap.values()) {
      if (entry.state !== "matched" || entry.gameId === undefined) continue;
      for (const key of autoDetectionKeys(
        {
          gameId: entry.gameId,
          source: entry.source,
          igdbId: entry.igdbId,
          gameName: entry.gameName,
          coverUrl: entry.coverUrl,
        },
        resolver,
      )) {
        keys.add(key);
      }
    }
    for (const key of Object.keys(persisted.archivedGameSeconds ?? {})) {
      keys.add(key);
    }
    for (const key of Object.keys(persisted.playtimeAdjustments ?? {})) {
      keys.add(key);
    }
    return [...keys];
  })();
  const knownEmulators = new Map(
    (persisted.knownEmulators ?? []).map((emulator) => [
      emulator.emulatorId,
      emulator,
    ]),
  );
  for (const mapping of persisted.emulatorMappings ?? []) {
    if (knownEmulators.has(mapping.emulatorId)) continue;
    knownEmulators.set(mapping.emulatorId, {
      emulatorId: mapping.emulatorId,
      label: mapping.label,
      firstSeenAt: mapping.decidedAt,
      lastSeenAt: mapping.lastSeenAt,
      hostExeNames: [],
    });
  }
  const emulatorMappings = new Map(
    (persisted.emulatorMappings ?? []).map((mapping) => {
      const rawShare = mapping.share as
        | (EmulatorMappingShare & { reviewNote?: unknown })
        | undefined;
      const validStatus =
        rawShare?.status === "pending" ||
        rawShare?.status === "verified" ||
        rawShare?.status === "rejected" ||
        rawShare?.status === "already_curated";
      const share =
        validStatus &&
        typeof rawShare?.gameId === "number" &&
        rawShare.gameId > 0 &&
        typeof rawShare.submittedAt === "string"
          ? {
              status: rawShare.status,
              gameId: rawShare.gameId,
              submittedAt: rawShare.submittedAt,
              ...(typeof rawShare.curatedGameName === "string"
                ? { curatedGameName: rawShare.curatedGameName }
                : {}),
            }
          : undefined;
      if (rawShare && (!share || "reviewNote" in rawShare)) {
        shouldPersistAchievementMigration = true;
      }
      return [mapping.contentKey, { ...mapping, share }] as const;
    }),
  );
  for (const [key, candidate] of [...emulatorLaunchCandidates]) {
    const mapping = emulatorMappings.get(key);
    if (!mapping || mapping.decision !== "game") continue;
    const compatibility = emulatorTargetCompatibility(
      mapping,
      candidate.filePath,
    );
    if (!compatibility.valid || compatibility.association !== "proven") {
      continue;
    }
    if (
      !emulatorAutoLaunchTargets.has(key) &&
      !emulatorManualLaunchTargets.has(key)
    ) {
      emulatorAutoLaunchTargets.set(key, {
        contentKey: candidate.contentKey,
        emulatorId: candidate.emulatorId,
        filePath: candidate.filePath,
        setAt: candidate.setAt,
      });
    }
    emulatorLaunchCandidates.delete(key);
    shouldPersistAchievementMigration = true;
  }
  const persistedSeenContributionStatus =
    persisted.seenContributionStatus ?? {};
  const seededSeenContributionStatus = seedEmulatorSeenStatus(
    persistedSeenContributionStatus,
    emulatorMappings.values(),
  );
  if (seededSeenContributionStatus) shouldPersistAchievementMigration = true;
  logRuntime(
    `hydrate loaded cache=${exeCache.length}, blacklist=${blacklist.length}, sessions=${persisted.sessions?.length ?? 0}`,
  );
  useAppStore.setState({
    installUuid: persisted.installUuid ?? null,
    // Presence cooldowns belong to this run, so every startup reports again.
    installPresenceMarker: running ? running.installPresenceMarker : null,
    contributionOwnerUuid: persisted.contributionOwnerUuid ?? null,
    settings,
    activeView: running
      ? running.activeView
      : settings.startView === "games"
        ? "games"
        : "now",
    // At a start, open running windows were removed while constructing
    // exeCacheMap above; runtime while the app was closed must never be
    // credited.
    exeCache: exeCacheMap,
    launchTargets,
    manualLaunchTargets,
    launchWayChoices,
    launchArguments,
    emulatorAutoBinaries,
    emulatorManualBinaries,
    emulatorAutoLaunchTargets,
    emulatorManualLaunchTargets,
    emulatorLaunchCandidates,
    gameMetadata: gameMetadataMap,
    libraryImports,
    playcounterLibrary,
    libraryInstalls,
    scopedExeLinks,
    ignoredExeFolders,
    rejectedGameFiles: sanitizeRejectedGameFiles(persisted.rejectedGameFiles),
    recentSessions: hydratedSessions,
    gameJournals: sanitizeJournalCounters(persisted.gameJournals ?? {}),
    personalShelves: persisted.personalShelves ?? [],
    archivedPlaythroughSeconds: hydratedArchive.archivedPlaythroughSeconds,
    archivedCounts: hydratedArchive.archivedCounts,
    journalTarget: running ? running.journalTarget : null,
    // What runs now is what the app tracks, not what was last saved of it.
    activeSessions: running ? running.activeSessions : hydratedActiveSessions,
    // Pickers saved before the cap held every database candidate.
    ambiguousMatches: (persisted.ambiguousMatches ?? []).map((match) =>
      Array.isArray(match.candidates) &&
      match.candidates.length > MAX_MATCH_CANDIDATES
        ? {
            ...match,
            ...firstCandidates(match.candidates),
            hiddenCandidateCount:
              (match.hiddenCandidateCount ?? 0) +
              match.candidates.length -
              MAX_MATCH_CANDIDATES,
          }
        : match,
    ),
    emulatorMappings,
    knownEmulators,
    emulatorObservations: (persisted.emulatorObservations ?? []).map(
      (observation) => {
        if (running || observation.kind !== "content") return observation;
        const { runningSince: _runningSince, ...rest } = observation;
        return rest;
      },
    ),
    blacklist: new Set(blacklist.map((exe) => exe.toLowerCase())),
    notifications: persisted.notifications ?? [],
    feedbackReplyCursor: normalizeFeedbackReplyCursor(
      persisted.feedbackReplyCursor,
    ),
    discoveredReviewReminder: sanitizeDiscoveredReviewReminder(
      persisted.discoveredReviewReminder,
    ),
    seenContributionStatus:
      seededSeenContributionStatus ?? persistedSeenContributionStatus,
    contributionCounts: persisted.contributionCounts ?? {
      suggested: 0,
      verified: 0,
      pending: 0,
      rejected: 0,
    },
    emulatorContributionCounts: persisted.emulatorContributionCounts ?? {
      suggested: 0,
      verified: 0,
      pending: 0,
      rejected: 0,
    },
    awardedMilestones: migrateAwardedMilestones(persisted),
    milestonesInitializedAt: persisted.milestonesInitializedAt ?? null,
    archivedSeconds: hydratedArchive.archivedSeconds,
    archivedGameSeconds: hydratedArchive.archivedGameSeconds,
    archivedConsoleSeconds: hydratedArchive.archivedConsoleSeconds,
    playtimeAdjustments,
    customHeroArt: sanitizeCustomHeroArt(persisted.customHeroArt),
    customCoverArt: sanitizeCustomCoverArt(persisted.customCoverArt),
    collapsedSections: normalizeCollapsedSections(persisted.collapsedSections),
    autoDetectedGameKeys,
    memoryLaneNotPlayed: Array.isArray(persisted.memoryLaneNotPlayed)
      ? [
          ...new Set(
            persisted.memoryLaneNotPlayed.filter(
              (id): id is number => Number.isInteger(id) && id > 0,
            ),
          ),
        ]
      : [],
    tourProgress: normalizeTourProgress(
      persisted.tours,
      tours().map((tour) => tour.id),
    ),
    playerProfile: normalizeProfile(persisted.profile),
    lastSeenReleaseNotesVersion:
      typeof persisted.lastSeenReleaseNotesVersion === "string" &&
      persisted.lastSeenReleaseNotesVersion.trim()
        ? persisted.lastSeenReleaseNotesVersion.trim()
        : null,
    hadPersistedStateOnStartup,
    suppressStartupNotificationsOnce:
      persisted.suppressStartupNotificationsOnce === true,
    suppressContributionNotificationsOnce:
      persisted.suppressContributionNotificationsOnce === true,
    // Only people who used PlayCounter before get told it changed language.
    languageNoticeSeen:
      persisted.languageNoticeSeen === true || !hadPersistedStateOnStartup,
    battleNetPlaytimeNoticeSeen: persisted.battleNetPlaytimeNoticeSeen === true,
    closedScanWarnings: Array.isArray(persisted.closedScanWarnings)
      ? persisted.closedScanWarnings.filter(
          (warning): warning is string => typeof warning === "string",
        )
      : [],
    discordInviteSnoozedAt:
      typeof persisted.discordInviteSnoozedAt === "string" &&
      Number.isFinite(Date.parse(persisted.discordInviteSnoozedAt))
        ? persisted.discordInviteSnoozedAt
        : null,
    discordInviteDone: persisted.discordInviteDone === true,
  });
  useToolUsage.setState({ toolUsage: sanitizeToolUsage(persisted.toolUsage) });
  if (
    shouldPersistAchievementMigration ||
    shouldPersistLaunchPathOptOut ||
    backfilledLibraryExecutableCache ||
    unlinkedConsoleImportFiles ||
    movedGenericNameLinks
  ) {
    persist();
  }
}

/** Resolves once no process scan runs. */
async function whenNoScanRuns() {
  while (scanInFlight) await scanInFlight;
}

/**
 * Loads saved data into the app while it runs: another PC of the account
 * changed something (account/sync.ts). The loading is the one of a start, so
 * the app ends where a restart would. What belongs to this run stays: the
 * page, a running session, an open journal.
 *
 * Call it when no process scan runs (whenNoScanRuns): a scan that started
 * before would write its older view of the files over what was loaded.
 * Throws when the data cannot be loaded; the app and its saved data are as
 * before then.
 */
export function loadSavedDataWhileRunning(saved: Record<string, unknown>) {
  const before = useAppStore.getState().settings;
  const previous = localStorage.getItem(STORAGE_KEY);
  const incoming = (
    typeof saved.settings === "object" && saved.settings !== null
      ? saved.settings
      : {}
  ) as Partial<Settings>;
  try {
    writePersistedRecord(saved);
    // Switch first, so whatever re-renders on the change reads the new
    // language.
    applyFormats(incoming.formatRegion, incoming.clockFormat);
    void applyLanguage(incoming.language);
    hydrate({ whileRunning: true });
  } catch (error) {
    restorePersistedText(previous);
    applyFormats(before.formatRegion, before.clockFormat);
    void applyLanguage(before.language);
    throw error;
  }
  const settings = useAppStore.getState().settings as Settings &
    Record<string, unknown>;
  applyTheme(settings.theme, settings.accentColor);
  const hotkeyChanged = Object.keys({ ...before, ...settings }).some(
    (key) =>
      key.endsWith("Hotkey") &&
      settings[key] !== (before as Settings & Record<string, unknown>)[key],
  );
  if (hotkeyChanged) {
    disposeHotkeys();
    initializeHotkeys();
  }
  persist();
}

async function loadEmulatorPrivacyContext() {
  try {
    const context = await invoke<{ userName?: string; homeDirName?: string }>(
      "privacy_context",
    );
    emulatorPrivacy = {
      userName: context.userName ?? "",
      homeDirName: context.homeDirName ?? "",
    };
    emulatorPrivacyReady = true;
    logRuntime("emulator privacy context loaded");
  } catch (error) {
    emulatorPrivacy = { userName: "", homeDirName: "" };
    emulatorPrivacyReady = false;
    logRuntime(`emulator privacy context unavailable: ${formatError(error)}`);
  }
}

async function getInstallUuid() {
  const persisted = readPersisted();
  logRuntime("install UUID requesting durable Tauri identity");
  try {
    return await invoke<string>("install_uuid", {
      existing: persisted.installUuid ?? null,
    });
  } catch (error) {
    if (persisted.installUuid) {
      logRuntime("install UUID file unavailable; using persisted value");
      return persisted.installUuid;
    }
    if (typeof crypto.randomUUID === "function") {
      logRuntime("install UUID file unavailable; using local fallback");
      return crypto.randomUUID();
    }
    throw error;
  }
}

export async function reloadIgnoredProcesses() {
  logRuntime("ignored processes reload requested");
  await loadIgnoredProcesses();
  void requestProcessScan("after ignore reload");
}

async function loadIgnoredProcesses() {
  try {
    logRuntime("ignored process list loading");
    const ignored = await invoke<IgnoredProcessesResponse>("ignored_processes");
    useAppStore
      .getState()
      .setIgnoredProcesses(
        ignored.processes,
        ignored.userFilePath,
        ignored.userProcesses,
      );
    logRuntime(
      `ignored process list loaded entries=${ignored.processes.length}, userFile=${ignored.userFilePath}`,
    );
  } catch (error) {
    useAppStore.getState().setIgnoredProcesses(launcherBlacklist, null);
    logRuntime(`ignored process list failed: ${formatError(error)}`);
    useAppStore.getState().setRuntimeError(
      t("Ignored process list failed: {{error}}", {
        error: formatError(error),
      }),
    );
  }
}

export async function setUserIgnoredProcess(exeName: string, ignored: boolean) {
  logRuntime(
    `user ignored process ${ignored ? "add" : "remove"} requested ${exeName}`,
  );
  const response = await invoke<IgnoredProcessesResponse>(
    "set_user_ignored_process",
    {
      exeName,
      ignored,
    },
  );
  useAppStore
    .getState()
    .setIgnoredProcesses(
      response.processes,
      response.userFilePath,
      response.userProcesses,
    );
  logRuntime(
    `user ignored process ${ignored ? "added" : "removed"} ${exeName}`,
  );
  if (!ignored) restoreDismissedWatchFolders(exeName);
  void requestProcessScan("after ignored process update");
}

export async function setUserIgnoredProcesses(
  exeNames: readonly string[],
  ignored: boolean,
  options: { scan?: boolean } = {},
) {
  const uniqueNames = [
    ...new Map(
      exeNames
        .map((name) => name.trim())
        .filter((name) => name.length > 0)
        .map((name) => [name.toLowerCase(), name]),
    ).values(),
  ];
  if (uniqueNames.length === 0) return;
  logRuntime(
    `user ignored processes ${ignored ? "add" : "remove"} requested (${uniqueNames.length})`,
  );
  const response = await invoke<IgnoredProcessesResponse>(
    "set_user_ignored_processes",
    {
      exeNames: uniqueNames,
      ignored,
    },
  );
  useAppStore
    .getState()
    .setIgnoredProcesses(
      response.processes,
      response.userFilePath,
      response.userProcesses,
    );
  logRuntime(
    `user ignored processes ${ignored ? "added" : "removed"} (${uniqueNames.length})`,
  );
  if (!ignored) {
    for (const exeName of uniqueNames) restoreDismissedWatchFolders(exeName);
  }
  if (options.scan !== false) {
    void requestProcessScan("after ignored processes update");
  }
}

function matchesGameAlias(
  value: { gameId: number; source?: Game["source"] },
  aliases: GameAliasRef[],
) {
  return aliases.some(
    (alias) =>
      value.gameId === alias.gameId && (value.source ?? null) === alias.source,
  );
}

export async function doNotTrackGame(
  gameId: number,
  source: Game["source"] | null,
  exeNames: string[] = [],
  removeHistory = false,
  aliases: GameAliasRef[] = [{ gameId, source }],
) {
  const state = useAppStore.getState();
  const matchingExeNames = [
    ...new Set(
      [
        ...exeNames,
        ...[...state.exeCache.values()]
          .filter(
            (entry) =>
              entry.state === "matched" &&
              aliases.some(
                (alias) =>
                  entry.gameId === alias.gameId &&
                  (entry.source ?? null) === alias.source,
              ),
          )
          .map((entry) => entry.exeName),
      ].filter((exeName) => exeName.trim().length > 0),
    ),
  ];

  for (const exeName of matchingExeNames) {
    // Game.exe: only this game's folders are ignored, never the name.
    const folderFiles = [...state.scopedExeLinks.values()]
      .filter(
        (link) =>
          link.exeName.toLowerCase() === exeName.toLowerCase() &&
          matchesGameAlias(link, aliases),
      )
      .map((link) => link.exePath ?? `${link.pathPrefix}\\${link.exeName}`);
    if (ignoreExeFoldersLocally(exeName, folderFiles)) continue;
    await setUserIgnoredProcess(exeName, true);
  }
  untrackGameInternal(gameId, source, removeHistory, aliases, "ignore");
}

export async function openUserIgnoredProcessesFolder() {
  logRuntime("user ignored processes folder open requested");
  await invoke("open_user_ignored_processes_folder");
}

function recordLaunchTargets(matches: ProcessMatch[]) {
  if (useAppStore.getState().settings.rememberLaunchPaths === false) return;
  for (const { process, game } of matches) {
    if (
      !process.exeName ||
      !isWindowsExecutablePath(process.exePath) ||
      isVolatileLaunchPath(process.exePath)
    ) {
      continue;
    }
    const owner: LaunchTargetOwner = {
      gameId: game.id,
      source: game.source ?? null,
    };
    const state = useAppStore.getState();
    const existing = state.launchTargets.get(process.exeName.toLowerCase());
    if (
      existing?.path === process.exePath &&
      existing.owner.gameId === owner.gameId &&
      existing.owner.source === owner.source
    ) {
      continue;
    }
    state.setLaunchTarget({
      exeName: process.exeName,
      path: process.exePath,
      owner,
    });
  }
}

/** Starts a game's file. `args` are the game's startup arguments, passed
 *  as the player typed them; blank sends none. */
export async function launchGame(
  target: Pick<LaunchTarget, "exeName" | "path" | "owner">,
  args?: string,
): Promise<LaunchOutcome> {
  return launchGameFile(target, true, args?.trim() || undefined);
}

async function launchGameFile(
  target: Pick<LaunchTarget, "exeName" | "path" | "owner">,
  lookForMove: boolean,
  args: string | undefined,
): Promise<LaunchOutcome> {
  if (useAppStore.getState().settings.gameLaunchingEnabled !== true) {
    throw new Error(t("Enable 'Launch games directly' in Settings first."));
  }
  const key = target.path.toLowerCase();
  const now = Date.now();
  const guardedUntil = launchInFlight.get(key);
  if (guardedUntil !== undefined && guardedUntil > now) return "busy";
  launchInFlight.set(key, Number.POSITIVE_INFINITY);
  logRuntime(`game launch requested ${target.exeName}`);
  try {
    await invoke(
      "launch_executable",
      args ? { path: target.path, args } : { path: target.path },
    );
    logRuntime(`game launch started ${target.exeName}`);
    launchInFlight.set(key, Date.now() + LAUNCH_REENTRY_GUARD_MS);
    return "launched";
  } catch (error) {
    launchInFlight.delete(key);
    // The disk may have come back under a new letter while PlayCounter ran
    // (docs/drive-letter-plan.md): look there before forgetting the file.
    if (lookForMove && failedOnItsFile(error)) {
      const movedTo = (await findMovedFiles([target.path], "play")).get(key);
      if (movedTo) {
        logRuntime(`game launch file found on another drive ${target.exeName}`);
        return launchGameFile({ ...target, path: movedTo }, false, args);
      }
    }
    if (shouldForgetOnLaunchError(launchErrorKind(error))) {
      const state = useAppStore.getState();
      const exeKey = target.exeName.toLowerCase();
      const manual = state.manualLaunchTargets.get(
        manualLaunchTargetKey(target.owner),
      );
      if (
        manual?.path === target.path &&
        manual.exeName.toLowerCase() === exeKey
      ) {
        state.removeManualLaunchTarget(target.owner);
        persist();
      } else {
        const current = state.launchTargets.get(exeKey);
        if (current?.path === target.path) {
          state.removeLaunchTarget(target.exeName);
          persist();
        }
      }
    }
    logRuntime(`game launch failed ${target.exeName}: ${formatError(error)}`);
    throw error;
  }
}

export async function revealGameExecutable(
  target: Pick<LaunchTarget, "exeName" | "path">,
) {
  logRuntime(`game file reveal requested ${target.exeName}`);
  await invoke("reveal_executable", { path: target.path });
}

export async function verifyLaunchTargets(reason: string): Promise<number> {
  if (useAppStore.getState().settings.rememberLaunchPaths === false) return 0;
  try {
    if (currentPlatform() !== "windows") return 0;
  } catch {
    return 0;
  }
  if (launchVerificationInFlight) return launchVerificationInFlight;
  const state = useAppStore.getState();
  const normalTargets = [
    ...state.launchTargets.values(),
    ...state.manualLaunchTargets.values(),
  ];
  const binaryTargets = [
    ...state.emulatorAutoBinaries.values(),
    ...state.emulatorManualBinaries.values(),
  ];
  const contentTargets = [
    ...state.emulatorAutoLaunchTargets.values(),
    ...state.emulatorManualLaunchTargets.values(),
    ...state.emulatorLaunchCandidates.values(),
  ];
  // Launcher installs only matter for Play, so they are checked only while
  // PlayCounter may launch games.
  const installs =
    state.settings.gameLaunchingEnabled === true
      ? [...state.libraryInstalls.values()]
      : [];
  if (
    normalTargets.length === 0 &&
    binaryTargets.length === 0 &&
    contentTargets.length === 0 &&
    installs.length === 0
  ) {
    return 0;
  }

  launchVerificationInFlight = (async () => {
    const executablePaths = [
      ...normalTargets.map((target) => target.path),
      ...binaryTargets.map((target) => target.exePath),
    ];
    const executableReports = executablePaths.length
      ? await invoke<LaunchPathReport[]>("verify_launch_paths", {
          paths: [...new Set(executablePaths)],
        })
      : [];
    const contentReports = contentTargets.length
      ? await invoke<LaunchPathReport[]>("verify_emulator_content_paths", {
          targets: [
            ...new Map(
              contentTargets.map((target) => [
                `${target.emulatorId}:${target.filePath.toLowerCase()}`,
                { emulatorId: target.emulatorId, path: target.filePath },
              ]),
            ).values(),
          ],
        })
      : [];
    const installReports = installs.length
      ? await invoke<LibraryInstallReport[]>("library_verify_installs", {
          installs: installs.map(({ provider, externalId, installPath }) => ({
            provider,
            externalId,
            installPath,
          })),
        })
      : [];
    const staleExecutablePaths = new Set(
      executableReports
        .filter((report) => shouldForgetLaunchTarget(report.status))
        .map((report) => report.path.toLowerCase()),
    );
    const staleContentPaths = new Set(
      contentReports
        .filter((report) => shouldForgetEmulatorPath(report.status))
        .map((report) => report.path.toLowerCase()),
    );
    let pruned = 0;
    for (const target of [...useAppStore.getState().launchTargets.values()]) {
      if (!staleExecutablePaths.has(target.path.toLowerCase())) continue;
      useAppStore.getState().removeLaunchTarget(target.exeName);
      pruned += 1;
    }
    for (const target of [
      ...useAppStore.getState().manualLaunchTargets.values(),
    ]) {
      if (!staleExecutablePaths.has(target.path.toLowerCase())) continue;
      useAppStore.getState().removeManualLaunchTarget(target.owner);
      pruned += 1;
    }
    for (const target of [
      ...useAppStore.getState().emulatorAutoBinaries.values(),
    ]) {
      if (!staleExecutablePaths.has(target.exePath.toLowerCase())) continue;
      useAppStore.getState().removeEmulatorAutoBinary(target.emulatorId);
      pruned += 1;
    }
    for (const target of [
      ...useAppStore.getState().emulatorManualBinaries.values(),
    ]) {
      if (!staleExecutablePaths.has(target.exePath.toLowerCase())) continue;
      useAppStore.getState().removeEmulatorManualBinary(target.emulatorId);
      pruned += 1;
    }
    for (const target of [
      ...useAppStore.getState().emulatorAutoLaunchTargets.values(),
    ]) {
      if (!staleContentPaths.has(target.filePath.toLowerCase())) continue;
      useAppStore.getState().removeEmulatorAutoLaunchTarget(target.contentKey);
      pruned += 1;
    }
    for (const target of [
      ...useAppStore.getState().emulatorManualLaunchTargets.values(),
    ]) {
      if (!staleContentPaths.has(target.filePath.toLowerCase())) continue;
      useAppStore
        .getState()
        .removeEmulatorManualLaunchTarget(target.contentKey);
      pruned += 1;
    }
    const currentCandidates = [
      ...useAppStore.getState().emulatorLaunchCandidates.values(),
    ];
    const validCandidates = currentCandidates.filter(
      (candidate) => !staleContentPaths.has(candidate.filePath.toLowerCase()),
    );
    if (validCandidates.length !== currentCandidates.length) {
      useAppStore.getState().setEmulatorLaunchCandidates(validCandidates);
      pruned += currentCandidates.length - validCandidates.length;
    }
    for (const report of installReports) {
      if (report.status !== "missing") continue;
      const key = libraryEntryKey(report.provider, report.externalId);
      if (!useAppStore.getState().libraryInstalls.has(key)) continue;
      useAppStore
        .getState()
        .removeLibraryInstall(report.provider, report.externalId);
      pruned += 1;
    }
    if (pruned > 0) persist();
    lastLaunchVerificationAt = Date.now();
    logRuntime(
      `launch targets verified reason=${reason} checked=${normalTargets.length + binaryTargets.length + contentTargets.length + installs.length} pruned=${pruned}`,
    );
    return pruned;
  })();
  try {
    return await launchVerificationInFlight;
  } catch (error) {
    logRuntime(`launch target verification failed: ${formatError(error)}`);
    return 0;
  } finally {
    launchVerificationInFlight = undefined;
  }
}

type LibraryInstallReport = {
  provider: LibraryProviderId;
  externalId: string;
  status: LaunchPathStatus;
};

/** Nobody sees the library before the window gets focus, so that is when to
 * recheck launch sources and pick up newly installed launcher games. */
function recheckLibraryOnFocus() {
  if (typeof document === "undefined") return undefined;
  const verify = () => {
    if (useAppStore.getState().settings.gameLaunchingEnabled === true) {
      void verifyLaunchTargetsThrottled("focus");
    }
    void syncLibraryInstallsThrottled("focus");
    void scanWatchFoldersThrottled("focus");
  };
  const verifyWhenVisible = () => {
    if (document.visibilityState === "visible") verify();
  };
  window.addEventListener("focus", verify);
  document.addEventListener("visibilitychange", verifyWhenVisible);
  return () => {
    window.removeEventListener("focus", verify);
    document.removeEventListener("visibilitychange", verifyWhenVisible);
  };
}

export function verifyLaunchTargetsThrottled(reason = "my-games") {
  if (
    Date.now() - lastLaunchVerificationAt < LAUNCH_VERIFICATION_THROTTLE_MS ||
    launchVerificationInFlight
  ) {
    return launchVerificationInFlight ?? Promise.resolve(0);
  }
  return verifyLaunchTargets(reason);
}

export function forgetLaunchTarget(exeName: string) {
  useAppStore.getState().removeLaunchTarget(exeName);
  logRuntime(`launch target forgotten ${exeName}`);
  persist();
}

export function forgetManualLaunchTarget(owner: LaunchTargetOwner) {
  useAppStore.getState().removeManualLaunchTarget(owner);
  logRuntime(
    `manual launch target forgotten gameId=${owner.gameId} source=${owner.source ?? "unknown"}`,
  );
  persist();
}

export async function chooseLaunchTarget(
  exeNames: string[],
  owner: LaunchTargetOwner,
  aliases: readonly LaunchTargetOwner[] = [owner],
): Promise<LaunchTarget | null> {
  const selected = await open({
    multiple: false,
    directory: false,
    filters: [{ name: "Program", extensions: ["exe"] }],
  });
  if (typeof selected !== "string") return null;
  if (!isWindowsExecutablePath(selected)) {
    throw new Error(t("Pick an .exe file with a full Windows path."));
  }
  const baseName = launchFileBaseName(selected);
  const exeName =
    exeNames.find(
      (candidate) => candidate.toLowerCase() === baseName.toLowerCase(),
    ) ?? baseName;
  const target = { exeName, path: selected, owner };
  useAppStore.getState().setManualLaunchTarget(target, aliases);
  logRuntime(`launch target selected ${exeName}`);
  persist();
  if (isVolatileLaunchPath(selected)) {
    useAppStore.getState().addToast({
      tone: "info",
      title: t("Temporary launch file"),
      detail: t(
        "This file is in a temporary folder and may disappear. Choose an installed copy if one is available.",
      ),
    });
  }
  return target;
}

export async function chooseEmulatorBinary(
  emulatorId: string,
): Promise<EmulatorBinaryEntry | null> {
  const adapter = adapterFor(emulatorId);
  if (!adapter?.launch)
    throw new Error(t("This emulator is not launchable yet."));
  const selected = await open({
    multiple: false,
    directory: false,
    filters: [{ name: adapter.label, extensions: ["exe", "com"] }],
  });
  if (typeof selected !== "string") return null;
  if (!isValidEmulatorBinaryPath(emulatorId, selected)) {
    throw new Error(
      t("Pick a supported {{label}} program with a full Windows path.", {
        label: adapter.label,
      }),
    );
  }
  const entry = {
    emulatorId,
    exePath: selected,
    setAt: new Date().toISOString(),
  };
  useAppStore.getState().setEmulatorManualBinary(entry);
  logRuntime(`manual emulator binary selected emulator=${emulatorId}`);
  return entry;
}

export function forgetEmulatorManualBinary(emulatorId: string) {
  useAppStore.getState().removeEmulatorManualBinary(emulatorId);
  logRuntime(`manual emulator binary forgotten emulator=${emulatorId}`);
}

export async function chooseEmulatorLaunchFile(
  mapping: EmulatorMapping,
): Promise<EmulatorLaunchTarget | null> {
  const adapter = adapterFor(mapping.emulatorId);
  if (!adapter?.launch)
    throw new Error(t("This emulator is not launchable yet."));
  const selected = await open({
    multiple: false,
    directory: false,
    filters: [
      {
        name: `${adapter.label} content`,
        extensions: [...adapter.launch.fileExtensions],
      },
    ],
  });
  if (typeof selected !== "string") return null;
  if (!isValidEmulatorContentPath(mapping.emulatorId, selected)) {
    throw new Error(
      t("Pick a supported {{label}} game file with a full Windows path.", {
        label: adapter.label,
      }),
    );
  }
  const compatibility = emulatorTargetCompatibility(mapping, selected);
  if (!compatibility.valid) {
    throw new Error(
      compatibility.reason === "content-name-mismatch"
        ? t(
            "This file does not match the content PlayCounter recognized as {{display}}.",
            { display: mapping.display },
          )
        : t("This file is not supported by {{label}}.", {
            label: adapter.label,
          }),
    );
  }
  const target = {
    contentKey: mapping.contentKey,
    emulatorId: mapping.emulatorId,
    filePath: selected,
    setAt: new Date().toISOString(),
  };
  useAppStore.getState().setEmulatorManualLaunchTarget(target);
  useAppStore
    .getState()
    .setEmulatorLaunchCandidates(
      [...useAppStore.getState().emulatorLaunchCandidates.values()].filter(
        (candidate) => candidate.contentKey !== mapping.contentKey,
      ),
    );
  logRuntime(
    `manual emulator launch target selected emulator=${mapping.emulatorId} contentKey=${mapping.contentKey}`,
  );
  return target;
}

export function confirmEmulatorLaunchCandidate(contentKeyValue: string) {
  const state = useAppStore.getState();
  const candidate = state.emulatorLaunchCandidates.get(contentKeyValue);
  const mapping = state.emulatorMappings.get(contentKeyValue);
  if (!candidate || !mapping || mapping.decision !== "game") return null;
  const compatibility = emulatorTargetCompatibility(
    mapping,
    candidate.filePath,
  );
  if (!compatibility.valid) return null;
  const target: EmulatorLaunchTarget = {
    contentKey: candidate.contentKey,
    emulatorId: candidate.emulatorId,
    filePath: candidate.filePath,
    setAt: new Date().toISOString(),
  };
  state.setEmulatorManualLaunchTarget(target);
  state.setEmulatorLaunchCandidates(
    [...state.emulatorLaunchCandidates.values()].filter(
      (item) => item.contentKey !== contentKeyValue,
    ),
  );
  logRuntime(
    `detected emulator launch target confirmed emulator=${mapping.emulatorId} contentKey=${mapping.contentKey}`,
  );
  return target;
}

export function forgetEmulatorLaunchTarget(contentKeyValue: string) {
  const state = useAppStore.getState();
  state.removeEmulatorManualLaunchTarget(contentKeyValue);
  state.removeEmulatorAutoLaunchTarget(contentKeyValue);
  state.setEmulatorLaunchCandidates(
    [...state.emulatorLaunchCandidates.values()].filter(
      (candidate) => candidate.contentKey !== contentKeyValue,
    ),
  );
  logRuntime(`emulator launch target forgotten contentKey=${contentKeyValue}`);
}

function isEmulatorLaunchGuarded(emulatorId: string) {
  const guardedUntil = emulatorLaunchInFlight.get(emulatorId);
  return guardedUntil !== undefined && guardedUntil > Date.now();
}

export function resetEmulatorLaunchGuardForTests() {
  emulatorLaunchInFlight.clear();
  pendingEmulatorLaunchFiles.clear();
}

async function dispatchEmulatorLaunch(
  emulatorId: string,
  request: { emulatorId: string; exePath: string; contentPath: string },
  logContext?: string,
  lookForMove = true,
): Promise<EmulatorLaunchOutcome> {
  if (isEmulatorLaunchGuarded(emulatorId)) return { kind: "busy" };
  emulatorLaunchInFlight.set(emulatorId, Number.POSITIVE_INFINITY);
  const suffix = logContext ? ` ${logContext}` : "";
  logRuntime(`emulator launch requested emulator=${emulatorId}${suffix}`);
  try {
    const outcome = await invoke<EmulatorLaunchOutcome>(
      "launch_emulator_content",
      { request },
    );
    if (outcome.kind === "spawned") {
      emulatorLaunchInFlight.set(
        emulatorId,
        Date.now() + LAUNCH_REENTRY_GUARD_MS,
      );
      logRuntime(`emulator launch started emulator=${emulatorId}${suffix}`);
    } else {
      emulatorLaunchInFlight.delete(emulatorId);
      logRuntime(
        `emulator launch outcome=${outcome.kind} emulator=${emulatorId}${suffix}`,
      );
    }
    return outcome;
  } catch (error) {
    emulatorLaunchInFlight.delete(emulatorId);
    // The program or game file may sit on a disk with a new letter.
    if (lookForMove && failedOnItsFile(error)) {
      const moves = await findMovedFiles(
        [request.exePath, request.contentPath],
        "emulator-play",
      );
      const exePath = moves.get(request.exePath.toLowerCase());
      const contentPath = moves.get(request.contentPath.toLowerCase());
      if (exePath || contentPath) {
        logRuntime(
          `emulator launch files found on another drive emulator=${emulatorId}${suffix}`,
        );
        return dispatchEmulatorLaunch(
          emulatorId,
          {
            ...request,
            exePath: exePath ?? request.exePath,
            contentPath: contentPath ?? request.contentPath,
          },
          logContext,
          false,
        );
      }
    }
    if (shouldForgetEmulatorOnLaunchError(error)) {
      void verifyLaunchTargets("emulator-launch-error");
    }
    logRuntime(
      `emulator launch failed emulator=${emulatorId}${suffix}: ${formatError(error)}`,
    );
    throw error;
  }
}

export async function launchEmulatorGame(
  mapping: EmulatorMapping,
): Promise<EmulatorLaunchOutcome> {
  const state = useAppStore.getState();
  if (state.settings.gameLaunchingEnabled !== true) {
    throw new Error(t("Enable 'Launch games directly' in Settings first."));
  }
  const binary = resolveEmulatorBinary(
    mapping.emulatorId,
    state.emulatorAutoBinaries,
    state.emulatorManualBinaries,
  );
  const target = resolveEmulatorLaunchTarget(
    mapping.contentKey,
    state.emulatorAutoLaunchTargets,
    state.emulatorManualLaunchTargets,
  );
  if (!binary)
    throw new Error(
      t("Set the {{label}} program in Settings first.", {
        label: mapping.label,
      }),
    );
  if (!target)
    throw new Error(t("Set this emulator game's launch file first."));

  return dispatchEmulatorLaunch(
    mapping.emulatorId,
    {
      emulatorId: mapping.emulatorId,
      exePath: binary.exePath,
      contentPath: target.filePath,
    },
    `contentKey=${mapping.contentKey}`,
  );
}

export async function startEmulatorGame(
  emulatorId: string,
): Promise<EmulatorLaunchOutcome | null> {
  const state = useAppStore.getState();
  if (state.settings.gameLaunchingEnabled !== true) {
    throw new Error(t("Enable 'Launch games directly' in Settings first."));
  }
  const adapter = adapterFor(emulatorId);
  if (!adapter?.launch)
    throw new Error(t("This emulator is not launchable yet."));
  const binary = resolveEmulatorBinary(
    emulatorId,
    state.emulatorAutoBinaries,
    state.emulatorManualBinaries,
  );
  if (!binary) {
    throw new Error(
      t(
        "Start {{label}} once so PlayCounter can find its program automatically, or set its program in Settings.",
        { label: adapter.label },
      ),
    );
  }
  if (isEmulatorLaunchGuarded(emulatorId)) return { kind: "busy" };

  const selected = await open({
    multiple: false,
    directory: false,
    filters: [
      {
        name: `${adapter.label} content`,
        extensions: [...adapter.launch.fileExtensions],
      },
    ],
  });
  if (typeof selected !== "string") return null;
  if (!isValidEmulatorContentPath(emulatorId, selected)) {
    throw new Error(
      t("Pick a supported {{label}} game file with a full Windows path.", {
        label: adapter.label,
      }),
    );
  }

  const launchedAt = Date.now();
  const outcome = await dispatchEmulatorLaunch(emulatorId, {
    emulatorId,
    exePath: binary.exePath,
    contentPath: selected,
  });
  if (
    outcome.kind === "spawned" &&
    outcome.pid !== undefined &&
    useAppStore.getState().settings.rememberLaunchPaths !== false
  ) {
    pendingEmulatorLaunchFiles.set(outcome.pid, {
      emulatorId,
      filePath: selected,
      launchedAt,
      returnedAt: Date.now(),
    });
  }
  return outcome;
}

async function handleProcessSnapshot(processes: ProcessSnapshot[]) {
  const startedAt = Date.now();
  const normalized = uniqueProcesses(processes);
  const detectionEnabled =
    useAppStore.getState().settings.emulatorDetection !== false;
  const ignoredEmulatorIds = new Set(
    (useAppStore.getState().settings.ignoredEmulatorIds ?? []).map((id) =>
      id.toLowerCase(),
    ),
  );
  const hostProcesses = detectionEnabled
    ? normalized.filter(
        (process) =>
          Boolean(process.emulatorId) &&
          !ignoredEmulatorIds.has(process.emulatorId!.toLowerCase()),
      )
    : [];
  const normalProcesses = normalized.filter((process) => !process.emulatorId);
  const emulatorMatches = detectionEnabled
    ? await applyEmulatorReadings(hostProcesses)
    : disableEmulatorDetectionForScan();
  useAppStore.getState().setProcesses(toPublicSnapshots(normalized));
  // Game.exe from a disk that came back under a new letter finds its folder
  // link or ignore before this scan sorts it.
  await relinkMovedFolders(normalProcesses);

  const state = useAppStore.getState();
  // Ignoring one folder's Game.exe leaves every other Game.exe tracked.
  const ignoredHere = (process: ProcessSnapshot) =>
    isIgnoredProcess(process.exeName, state) ||
    isInIgnoredFolder(process, state.ignoredExeFolders);
  const ignored = normalProcesses.filter(ignoredHere);
  const candidates = normalProcesses.filter((process) => !ignoredHere(process));
  logRuntime(
    `scan handling total=${processes.length}, unique=${normalized.length}, ignored=${ignored.length}, candidates=${candidates.length}`,
  );
  verboseRuntime(`scan ignored: ${formatExeSample(ignored)}`);
  const matches = [...(await resolveProcesses(candidates)), ...emulatorMatches];
  recordLaunchTargets(matches);
  logRuntime(`scan resolved matches=${matches.length}`);

  const currentSessions = collapseDuplicateActiveSessions();
  const currentAmbiguous = useAppStore.getState().ambiguousMatches;
  // A game can run under several executables at once (launcher, anti-cheat
  // wrapper, client). They all resolve to the same game and share one session:
  // the first one seen starts it, and it only ends once none of them is left.
  const matchesByGame = new Map<
    string,
    {
      primary: ProcessMatch;
      processes: ProcessSnapshot[];
      targetPids: number[];
    }
  >();
  for (const match of matches) {
    const key = activeSessionKey(
      match.game.id,
      match.game.source,
      match.game.igdbId,
    );
    const pid = match.process.pid;
    const grouped = matchesByGame.get(key);
    if (!grouped) {
      matchesByGame.set(key, {
        primary: match,
        processes: [match.process],
        targetPids: pid === undefined ? [] : [pid],
      });
    } else {
      grouped.processes.push(match.process);
      if (pid !== undefined && !grouped.targetPids.includes(pid)) {
        grouped.targetPids.push(pid);
      }
    }
  }
  const nextKeys = new Set(matchesByGame.keys());
  runningGameProcesses.clear();
  for (const [key, group] of matchesByGame) {
    runningGameProcesses.set(key, group.processes);
  }
  // A game can open its window from a process that started after it did.
  syncLiveTimer();
  // A mouse hotkey acts only while one of these is in front.
  setMouseHotkeyGames(
    [...runningGameProcesses.values()]
      .flat()
      .flatMap((process) => (process.pid === undefined ? [] : [process.pid])),
  );
  // A Game.exe matched through its folder link is not the unknown Game.exe
  // that Discovered or the picker waits for; its time must not count there.
  const matchedProcesses = new Set(matches.map((match) => match.process));
  const unmatchedCandidates = candidates.filter(
    (process) => !matchedProcesses.has(process),
  );
  const runningProcessKeys = new Set(
    unmatchedCandidates.map((process) => process.exeName.toLowerCase()),
  );

  for (const current of currentSessions) {
    // A timer counts play away from this PC: no process ends it, only Stop.
    // A running exe of the same game joins it instead of opening a session.
    if (current.timer || current.console) {
      // A console session's checkpoint is its last sighting at Sony
      // (playstationLive.ts); only a timer counts on by itself.
      if (current.timer) checkpointActiveSessionIfDue(current);
      continue;
    }
    const continuingGroup = matchesByGame.get(sessionIdentityKey(current));
    if (
      continuingGroup &&
      (!current.recoveredFromCheckpoint ||
        canResumeRecoveredSession(current, continuingGroup.processes))
    ) {
      const reconciled = reconcileSessionProvenance(
        current,
        continuingGroup.primary,
      );
      checkpointActiveSessionIfDue(reconciled);
      verboseRuntime(
        `scan active session unchanged ${current.gameName} (${current.exeName})`,
      );
      continue;
    }

    logRuntime(
      `scan ${continuingGroup ? "process continuity unconfirmed" : "match ended"}; ending active session ${current.gameName} (${current.exeName})`,
    );
    await endSession(
      current,
      recoveredSessionEndAt(current),
      current.recoveredFromCheckpoint
        ? "recovered-checkpoint"
        : closingSessionIds.has(current.id)
          ? "closed-in-app"
          : "process-ended",
    );
  }

  for (const ambiguous of currentAmbiguous) {
    const cached = useAppStore
      .getState()
      .exeCache.get(ambiguous.exeName.toLowerCase());
    if (cached?.state === "matched") {
      // The exe got matched elsewhere (e.g. added as a custom game); the
      // picker is obsolete.
      useAppStore.getState().removeAmbiguousMatch(ambiguous.exeName);
      logRuntime(
        `stale ambiguity dropped for matched exe ${ambiguous.exeName}`,
      );
      continue;
    }
    if (!runningProcessKeys.has(ambiguous.exeName.toLowerCase())) {
      useAppStore.getState().setAmbiguousMatch({
        ...ambiguous,
        endedAt: ambiguous.endedAt ?? new Date().toISOString(),
      });
      logRuntime(`ambiguous match stopped running ${ambiguous.exeName}`);
    }
  }

  const activeAfterEnds = useAppStore.getState().activeSessions;
  const activeKeys = new Set(
    activeAfterEnds.map((session) => sessionIdentityKey(session)),
  );

  for (const [key, group] of matchesByGame) {
    if (!activeKeys.has(key)) {
      const match = group.primary;
      // The re-check may have made the exe software while this scan ran.
      if (
        useAppStore.getState().exeCache.get(match.process.exeName.toLowerCase())
          ?.state === "tool"
      ) {
        continue;
      }
      startSession(match.process, match.game, {
        startedAt: match.startedAt,
        emulator: match.emulator,
        origin: "automatic",
        targetPids: group.targetPids,
      });
    }
  }

  if (matches.length === 0 && currentSessions.length === 0) {
    logRuntime("scan no match; app remains idle");
  }

  accumulateUnmatchedRuntime(
    runningProcessKeys,
    new Map(
      unmatchedCandidates.map((process) => [
        processCacheKey(process),
        process.exePath,
      ]),
    ),
  );
  creditRunningTools(candidates);
  syncDiscoveredReviewReminder();

  persist();
  logRuntime(`scan complete durationMs=${Date.now() - startedAt}`);
}

let lastToolTickAt: number | undefined;

export function resetToolTickForTests() {
  lastToolTickAt = undefined;
}

// Software (Discord, launchers) is counted apart from games, see toolUsage.ts.
// Tools never start sessions, so Now Playing, history and stats stay games
// only. The first scan after start credits nothing: time while PlayCounter was
// closed is never guessed.
function creditRunningTools(processes: ProcessSnapshot[]) {
  const now = Date.now();
  const previous = lastToolTickAt;
  lastToolTickAt = now;
  const state = useAppStore.getState();
  if (state.settings.trackTools !== true) return;
  const running: RunningTool[] = [];
  for (const process of processes) {
    const exeKey = processCacheKey(process);
    const entry = state.exeCache.get(exeKey);
    if (entry?.state !== "tool" || entry.gameId === undefined) continue;
    running.push({
      toolKey: toolIdentityKey(entry),
      exeKey,
      exePath: process.exePath,
    });
  }
  const currentToolUsage = useToolUsage.getState().toolUsage;
  const toolUsage = creditToolUsage(
    currentToolUsage,
    running,
    previous ?? now,
    now,
  );
  if (toolUsage !== currentToolUsage) useToolUsage.setState({ toolUsage });
}

function syncDiscoveredReviewReminder() {
  const state = useAppStore.getState();
  const count = countNeedsReview({
    ...state,
    processes: useProcessScan.getState().processes,
  });
  if (state.suppressStartupNotificationsOnce) {
    baselineDiscoveredReviewReminder(count);
    return;
  }
  const card = state.notifications.find(
    (notification) => notification.id === DISCOVERED_REVIEW_REMINDER_ID,
  );
  const decision = evaluateDiscoveredReviewReminder({
    count,
    reminder: state.discoveredReviewReminder,
    cardState: !card ? "absent" : card.readAt ? "read" : "unread",
    canFire: !isOfflineStatus(state.backendHealth.status),
  });

  if (decision.removeNotificationId) {
    state.dismissNotification(decision.removeNotificationId);
  }
  if (decision.notification) {
    const text = discoveredReviewReminderText(count);
    state.addNotification(decision.notification);
    state.addToast({
      tone: "info",
      emoji: notificationEmoji("discovered-review"),
      title: text.title,
      detail: text.body,
    });
    logRuntime(`discovered review reminder fired count=${count}`);
  }
  if (decision.reminderChanged) {
    state.setDiscoveredReviewReminder(decision.reminder);
  }
}

function baselineDiscoveredReviewReminder(
  count = countNeedsReview({
    ...useAppStore.getState(),
    processes: useProcessScan.getState().processes,
  }),
) {
  useAppStore.setState({
    discoveredReviewReminder:
      count >= DISCOVERED_REVIEW_REMINDER_THRESHOLD
        ? {
            notifiedAt: new Date().toISOString(),
            notifiedCount: count,
          }
        : null,
  });
}

function isIgnoredProcess(
  exeName: string,
  state: { blacklist: Set<string>; ignoredProcesses: Set<string> },
) {
  return (
    matchesProcessPatternSet(exeName, state.blacklist) ||
    matchesProcessPatternSet(exeName, state.ignoredProcesses)
  );
}

function disableEmulatorDetectionForScan(): ProcessMatch[] {
  pendingEmulatorLaunchFiles.clear();
  if (
    useAppStore.getState().emulatorObservations.length > 0 ||
    emulatorRuntime.size > 0
  ) {
    useAppStore.setState({ emulatorObservations: [] });
    useAppStore.getState().setEmulatorLaunchCandidates([]);
    emulatorRuntime.clear();
    lastEmulatorRunningKeys.clear();
  }
  return [];
}

function rawEmulatorSignals(
  process: ProcessSnapshot,
): RawEmulatorSignals | null {
  if (!process.emulatorId || process.pid === undefined) return null;
  return {
    emulatorId: process.emulatorId,
    exeName: process.exeName,
    exePath: process.exePath,
    pid: process.pid,
    startedAtUnix: process.startedAtUnix ?? 0,
    args: process.commandLine ?? [],
    workingDirectory: process.workingDirectory ?? null,
    windowTitle: process.windowTitle ?? null,
    openFiles: process.openFiles ?? undefined,
    recentFile: process.recentFile ?? undefined,
    foregroundApp: process.foregroundApp ?? undefined,
  };
}

type KnownTargetAssociations = {
  byPath: Map<string, EmulatorMapping | null>;
  byAlias: Map<string, EmulatorMapping | null>;
};

function uniqueMappingSet(
  values: Map<string, EmulatorMapping | null>,
  key: string,
  mapping: EmulatorMapping,
) {
  if (!values.has(key)) {
    values.set(key, mapping);
    return;
  }
  const existing = values.get(key);
  if (existing?.contentKey !== mapping.contentKey) values.set(key, null);
}

function knownTargetAssociations(
  privateTokens: readonly string[],
): KnownTargetAssociations {
  const state = useAppStore.getState();
  const context = {
    denylist: GENERIC_IDENTITY_DENYLIST,
    privateTokens,
  };
  const byPath = new Map<string, EmulatorMapping | null>();
  const byAlias = new Map<string, EmulatorMapping | null>();
  for (const mapping of state.emulatorMappings.values()) {
    if (mapping.decision !== "game") continue;
    const adapter = adapterFor(mapping.emulatorId);
    const target = resolveEmulatorLaunchTarget(
      mapping.contentKey,
      state.emulatorAutoLaunchTargets,
      state.emulatorManualLaunchTargets,
    );
    if (!adapter?.launch || !target) continue;
    const pathKey = `${mapping.emulatorId}:${target.filePath.toLowerCase()}`;
    uniqueMappingSet(byPath, pathKey, mapping);
    const identity = adapter.launch.identifyTarget(
      { kind: "file", filePath: target.filePath },
      context,
    );
    if (!identity) continue;
    const alias = contentKey({
      emulatorId: mapping.emulatorId,
      contentKind: identity.kind,
      contentValue: identity.value,
    });
    if (alias !== mapping.contentKey) uniqueMappingSet(byAlias, alias, mapping);
  }
  return { byPath, byAlias };
}

function mappedTargetSignal(
  mapping: EmulatorMapping,
  fallback: EmulatorContentSignal | undefined,
): EmulatorContentSignal {
  return {
    kind: mapping.contentKind,
    value: mapping.contentValue,
    display: mapping.display,
    trust: mapping.trust,
    shareable:
      mapping.shareable ??
      (mapping.trust === "recognized" && mapping.contentKind !== "folder"),
    volatile: fallback?.volatile ?? false,
    detectionSource: mapping.detectionSource ?? fallback?.detectionSource,
    searchHint: fallback?.searchHint,
    shareableSearchHint: fallback?.shareableSearchHint,
  };
}

function readEmulatorSignals(
  hosts: ProcessSnapshot[],
  associations: KnownTargetAssociations,
) {
  const privateTokens = [emulatorPrivacy.userName, emulatorPrivacy.homeDirName];
  return hosts.flatMap((process) => {
    const adapter = adapterFor(process.emulatorId);
    const signals = rawEmulatorSignals(process);
    if (!adapter || !signals) return [];
    const rawReading = adapter.read(signals, {
      denylist: GENERIC_IDENTITY_DENYLIST,
      privateTokens,
    });
    const discovery = adapter.launch?.discoverTarget(signals);
    const mapping = discovery
      ? associations.byPath.get(
          `${signals.emulatorId}:${discovery.target.filePath.toLowerCase()}`,
        )
      : undefined;
    const reading = mapping
      ? {
          state: "content" as const,
          content: mappedTargetSignal(
            mapping,
            rawReading.state === "content" ? rawReading.content : undefined,
          ),
        }
      : rawReading;
    return [
      {
        pid: signals.pid,
        startedAtUnix: signals.startedAtUnix,
        exeName: signals.exeName,
        emulatorId: signals.emulatorId,
        label: adapter.label,
        reading,
      },
    ];
  });
}

function rememberStartedEmulatorFiles(hosts: ProcessSnapshot[], now: number) {
  const state = useAppStore.getState();
  if (state.settings.rememberLaunchPaths === false) {
    pendingEmulatorLaunchFiles.clear();
    return;
  }
  for (const [pid, pending] of pendingEmulatorLaunchFiles) {
    const host = hosts.find(
      (process) =>
        process.pid === pid && process.emulatorId === pending.emulatorId,
    );
    // Do not associate a recycled PID or a later game with an old launch.
    if (
      now - pending.returnedAt > 120_000 ||
      (!host && pending.processStartedAt !== undefined)
    ) {
      pendingEmulatorLaunchFiles.delete(pid);
      continue;
    }
    if (!host) continue;
    const startedAt = host.startedAtUnix;
    if (
      !startedAt ||
      startedAt < Math.floor(pending.launchedAt / 1000) ||
      startedAt > Math.floor(pending.returnedAt / 1000) ||
      (pending.processStartedAt !== undefined &&
        pending.processStartedAt !== startedAt)
    ) {
      pendingEmulatorLaunchFiles.delete(pid);
      continue;
    }
    pending.processStartedAt = startedAt;
    const signals = rawEmulatorSignals(host);
    const reading =
      signals &&
      adapterFor(pending.emulatorId)?.read(signals, {
        denylist: GENERIC_IDENTITY_DENYLIST,
        privateTokens: [emulatorPrivacy.userName, emulatorPrivacy.homeDirName],
      });
    if (!reading || reading.state !== "content") continue;
    pendingEmulatorLaunchFiles.delete(pid);
    const key = contentKey({
      emulatorId: pending.emulatorId,
      contentKind: reading.content.kind,
      contentValue: reading.content.value,
    });
    state.setEmulatorManualLaunchTarget({
      contentKey: key,
      emulatorId: pending.emulatorId,
      filePath: pending.filePath,
      setAt: new Date(now).toISOString(),
    });
    state.setEmulatorLaunchCandidates(
      [...useAppStore.getState().emulatorLaunchCandidates.values()].filter(
        (candidate) => candidate.contentKey !== key,
      ),
    );
    logRuntime(
      `selected emulator launch target saved emulator=${pending.emulatorId} contentKey=${key}`,
    );
  }
}

async function learnEmulatorContentTargets(
  hosts: ProcessSnapshot[],
  nowIso: string,
) {
  if (useAppStore.getState().settings.rememberLaunchPaths === false) return;
  const discoveries: Array<{
    candidate: EmulatorLaunchCandidate;
    association: "proven" | "requires_confirmation";
  }> = [];

  for (const host of hosts) {
    const adapter = adapterFor(host.emulatorId);
    const signals = rawEmulatorSignals(host);
    if (!adapter?.launch || !signals) continue;
    const discovery = adapter.launch.discoverTarget(signals);
    if (
      !discovery ||
      !isValidEmulatorContentPath(signals.emulatorId, discovery.target.filePath)
    ) {
      continue;
    }
    const reading = adapter.read(signals, {
      denylist: GENERIC_IDENTITY_DENYLIST,
      privateTokens: [emulatorPrivacy.userName, emulatorPrivacy.homeDirName],
    });
    if (reading.state !== "content") continue;
    const key = contentKey({
      emulatorId: signals.emulatorId,
      contentKind: reading.content.kind,
      contentValue: reading.content.value,
    });
    const state = useAppStore.getState();
    const mapping = state.emulatorMappings.get(key);
    if (!mapping || mapping.decision !== "game") continue;
    if (
      resolveEmulatorLaunchTarget(
        key,
        state.emulatorAutoLaunchTargets,
        state.emulatorManualLaunchTargets,
      )
    ) {
      continue;
    }
    const compatibility = emulatorTargetCompatibility(
      mapping,
      discovery.target.filePath,
    );
    if (!compatibility.valid) continue;
    discoveries.push({
      association: compatibility.association,
      candidate: {
        contentKey: key,
        emulatorId: signals.emulatorId,
        filePath: discovery.target.filePath,
        displayName: launchFileBaseName(discovery.target.filePath),
        setAt: nowIso,
      },
    });
  }

  if (discoveries.length === 0) {
    return;
  }
  const reports = await invoke<LaunchPathReport[]>(
    "verify_emulator_content_paths",
    {
      targets: [
        ...new Map(
          discoveries.map(({ candidate }) => [
            `${candidate.emulatorId}:${candidate.filePath.toLowerCase()}`,
            { emulatorId: candidate.emulatorId, path: candidate.filePath },
          ]),
        ).values(),
      ],
    },
  ).catch(() => []);
  const validPaths = new Set(
    reports
      .filter((report) => report.status === "ok")
      .map((report) => report.path.toLowerCase()),
  );
  const candidates = new Map(useAppStore.getState().emulatorLaunchCandidates);
  for (const discovery of discoveries) {
    if (!validPaths.has(discovery.candidate.filePath.toLowerCase())) continue;
    if (discovery.association === "proven") {
      useAppStore.getState().setEmulatorAutoLaunchTarget({
        contentKey: discovery.candidate.contentKey,
        emulatorId: discovery.candidate.emulatorId,
        filePath: discovery.candidate.filePath,
        setAt: discovery.candidate.setAt,
      });
      logRuntime(
        `emulator launch target learned emulator=${discovery.candidate.emulatorId} contentKey=${discovery.candidate.contentKey}`,
      );
      candidates.delete(discovery.candidate.contentKey);
    } else {
      const existing = candidates.get(discovery.candidate.contentKey);
      candidates.set(
        discovery.candidate.contentKey,
        existing?.filePath.toLowerCase() ===
          discovery.candidate.filePath.toLowerCase()
          ? existing
          : discovery.candidate,
      );
    }
  }
  useAppStore.getState().setEmulatorLaunchCandidates([...candidates.values()]);
}

async function applyEmulatorReadings(
  hosts: ProcessSnapshot[],
): Promise<ProcessMatch[]> {
  const state = useAppStore.getState();
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  rememberStartedEmulatorFiles(hosts, now);
  for (const host of hosts) {
    const adapter = adapterFor(host.emulatorId);
    if (!adapter || !host.emulatorId) continue;
    state.setKnownEmulator({
      emulatorId: host.emulatorId,
      label: adapter.label,
      firstSeenAt: nowIso,
      lastSeenAt: nowIso,
      hostExeNames: [host.exeName],
    });
    if (
      adapter.launch &&
      state.settings.rememberLaunchPaths !== false &&
      !state.emulatorAutoBinaries.has(host.emulatorId) &&
      isValidEmulatorBinaryPath(host.emulatorId, host.exePath) &&
      !isVolatileLaunchPath(host.exePath)
    ) {
      state.setEmulatorAutoBinary({
        emulatorId: host.emulatorId,
        exePath: host.exePath,
        setAt: nowIso,
      });
      logRuntime(`emulator binary learned emulator=${host.emulatorId}`);
    }
  }
  const lookupEnabled =
    state.settings.emulatorContentLookup !== false &&
    !isOfflineStatus(state.backendHealth.status) &&
    now >= emulatorLookupUnavailableUntil;
  const privateTokens = [emulatorPrivacy.userName, emulatorPrivacy.homeDirName];
  const associations = knownTargetAssociations(privateTokens);
  for (const runtime of emulatorRuntime.values()) {
    if (!runtime.lastContentKey) continue;
    const mapped = associations.byAlias.get(runtime.lastContentKey);
    if (mapped) runtime.lastContentKey = mapped.contentKey;
  }
  const reconciled = reconcileEmulatorReadings({
    readings: readEmulatorSignals(hosts, associations),
    observations: state.emulatorObservations.filter(
      (observation) => !associations.byAlias.get(observation.key),
    ),
    mappings: state.emulatorMappings,
    runtime: emulatorRuntime,
    now,
    lookupEnabled,
    retryMs: PENDING_COMMUNITY_RETRY_MS,
  });
  lastEmulatorRunningKeys = reconciled.runningKeys;
  useAppStore
    .getState()
    .setEmulatorObservations(
      accumulateObservationRuntime(
        reconciled.observations,
        reconciled.runningKeys,
        now,
        SESSION_CHECKPOINT_INTERVAL_MS,
      ),
    );

  const matches: ProcessMatch[] = [];
  for (const intent of reconciled.intents) {
    if (intent.type !== "match") continue;
    const refreshed = {
      ...intent.mapping,
      lastSeenAt: nowIso,
    };
    useAppStore.getState().setEmulatorMapping(refreshed);
    const match = emulatorMappingToMatch(refreshed);
    if (match) matches.push(match);
  }

  const resolveIntent = reconciled.intents.find(
    (intent) => intent.type === "resolve",
  );
  if (resolveIntent?.type !== "resolve" || !lookupEnabled) {
    await learnEmulatorContentTargets(hosts, nowIso);
    return matches;
  }

  try {
    const response = await requestJsonResponse<EmulatorResolveResponse>(
      `${state.settings.apiEndpoint}/api/emulator/resolve`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        timeoutMs: API_REQUEST_TIMEOUT_MS,
        body: JSON.stringify({ items: resolveIntent.items }),
      },
    );
    if (!response.ok) {
      if (response.status === 404 || response.status === 501) {
        emulatorLookupUnavailableUntil = Date.now() + 30 * 60_000;
      }
      throw responseError(response);
    }
    const body = response.data;
    const results = new Map(body.results.map((result) => [result.key, result]));
    for (const item of resolveIntent.items) {
      const result = results.get(item.key);
      const observation = useAppStore
        .getState()
        .emulatorObservations.find(
          (candidate): candidate is EmulatorContentObservation =>
            candidate.kind === "content" && candidate.key === item.key,
        );
      if (!observation) continue;
      if (
        result?.game &&
        (result.confidence === "curated" || result.confidence === "probable") &&
        observation.autoResolve !== false
      ) {
        const match = applyEmulatorResolution(
          observation.key,
          result.game,
          result.confidence,
          observation.trust,
        );
        if (match) matches.push(match);
        continue;
      }
      useAppStore.getState().setEmulatorObservation({
        ...observation,
        state: result?.candidates?.length ? "ambiguous" : "unknown",
        candidates: result?.candidates,
      });
    }
  } catch (error) {
    for (const item of resolveIntent.items) {
      const observation = useAppStore
        .getState()
        .emulatorObservations.find(
          (candidate): candidate is EmulatorContentObservation =>
            candidate.kind === "content" && candidate.key === item.key,
        );
      if (observation) {
        useAppStore.getState().setEmulatorObservation({
          ...observation,
          state: "unknown",
          candidates: undefined,
        });
      }
    }
    state.addApiRequestLogEntry({
      endpoint: `${state.settings.apiEndpoint}/api/emulator/resolve`,
      exeName: `Emulator: ${resolveIntent.items.length} content token(s)`,
      status: "error",
      detail: formatError(error),
    });
    verboseRuntime(`emulator resolve unavailable: ${formatError(error)}`);
  }
  await learnEmulatorContentTargets(hosts, nowIso);
  return matches;
}

function applyEmulatorResolution(
  contentKey: string,
  game: Game,
  confidence: EmulatorMapping["confidence"],
  trust: EmulatorMapping["trust"],
) {
  const state = useAppStore.getState();
  const observation = state.emulatorObservations.find(
    (candidate): candidate is EmulatorContentObservation =>
      candidate.kind === "content" && candidate.key === contentKey,
  );
  if (!observation) return null;

  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const accumulated = creditableSeconds(observation, now);
  const emulator = observationLaunchContext(observation);
  if (
    accumulated > 0 &&
    (observation.endedAt || accumulated >= MIN_BACKFILL_SECONDS)
  ) {
    const endedAt = observation.endedAt ?? nowIso;
    useAppStore.getState().addSession({
      id: createSessionId(),
      gameId: game.id,
      igdbId: game.igdbId,
      gameName: game.name,
      coverUrl: game.coverUrl,
      source: game.source,
      exeName: "",
      startedAt: new Date(
        Date.parse(endedAt) - accumulated * 1000,
      ).toISOString(),
      endedAt,
      durationSeconds: accumulated,
      emulator,
    });
  }

  const mapping: EmulatorMapping = {
    contentKey,
    emulatorId: observation.emulatorId,
    label: observation.label,
    contentKind: observation.contentKind,
    contentValue: observation.contentValue,
    display: observation.display,
    trust,
    detectionSource: observation.detectionSource,
    decision: "game",
    gameId: game.id,
    igdbId: game.igdbId,
    gameName: game.name,
    coverUrl: game.coverUrl,
    source: game.source,
    confidence,
    needsConfirmation: confidence === "probable" || trust === "weak",
    shareable: observation.shareable,
    decidedAt: nowIso,
    lastSeenAt: nowIso,
  };
  state.setEmulatorMapping(mapping);
  state.removeEmulatorObservation(contentKey);
  logRuntime(
    `emulator mapped ${observation.label} ${observation.display} -> ${game.name}`,
  );
  return observation.endedAt ? null : emulatorMappingToMatch(mapping, nowIso);
}

function emulatorMappingToMatch(
  mapping: EmulatorMapping,
  startedAt?: string,
): ProcessMatch | null {
  if (
    mapping.decision !== "game" ||
    mapping.gameId === undefined ||
    !mapping.gameName
  ) {
    return null;
  }
  return {
    process: {
      exeName: "",
      exePath: null,
      emulatorId: mapping.emulatorId,
    },
    game: {
      id: mapping.gameId,
      igdbId: mapping.igdbId,
      name: mapping.gameName,
      coverUrl: mapping.coverUrl ?? "",
      source: mapping.source ?? "igdb",
    },
    startedAt,
    emulator: mappingLaunchContext(mapping),
  };
}

function mappingLaunchContext(mapping: EmulatorMapping): EmulatorLaunchContext {
  return {
    emulatorId: mapping.emulatorId,
    label: mapping.label,
    contentKey: mapping.contentKey,
    display: mapping.display,
    trust: mapping.trust,
  };
}

function observationLaunchContext(
  observation: EmulatorContentObservation,
): EmulatorLaunchContext {
  return {
    emulatorId: observation.emulatorId,
    label: observation.label,
    contentKey: observation.key,
    display: observation.display,
    trust: observation.trust,
  };
}

function reconcileSessionProvenance(
  session: ActiveSession,
  match: ProcessMatch,
): ActiveSession {
  if (match.emulator) {
    if (session.emulator?.contentKey !== match.emulator.contentKey) {
      const updated = { ...session, emulator: match.emulator };
      updateActiveSession(updated);
      return updated;
    }
    return session;
  }
  if (session.emulator) {
    const { emulator: _emulator, ...native } = session;
    const updated = { ...native, exeName: match.process.exeName };
    updateActiveSession(updated);
    return updated;
  }
  return session;
}

type CachedResolution =
  | { state: "matched"; game: Game; via: "cache" | "scoped" }
  | { state: "skipped" }
  | { state: "query" };

async function resolveProcesses(
  processes: ProcessSnapshot[],
  options: { forceQueryKeys?: Set<string> } = {},
): Promise<ProcessMatch[]> {
  const state = useAppStore.getState();
  const now = Date.now();
  const ttlMs = state.settings.unmatchedRetryDays * 24 * 60 * 60 * 1000;
  const matches: ProcessMatch[] = [];
  const queryProcesses: ProcessSnapshot[] = [];
  const communityCheckProcesses: ProcessSnapshot[] = [];
  const ambiguousByKey = new Map(
    state.ambiguousMatches.map((match) => [match.exeName.toLowerCase(), match]),
  );
  let cacheMatchedCount = 0;
  let cacheSkippedCount = 0;
  const scopedResolvedKeys = new Set<string>();
  const unscopedSeenKeys = new Set<string>();

  for (const process of processes) {
    const existing = state.exeCache.get(process.exeName.toLowerCase());
    // Custom games are checked for a database match; community games are
    // checked because their id can change on the server when two entries for
    // one game are merged, and a matched entry is otherwise cached forever.
    // IGDB games are only checked for having become software, which is rare:
    // once per app start is enough.
    const checkedAt = communityUpgradeCheckedAt.get(processCacheKey(process));
    if (
      existing?.state === "matched" &&
      (existing.source === "custom" || existing.source === "community"
        ? now - (checkedAt ?? 0) >= PENDING_COMMUNITY_RETRY_MS
        : checkedAt === undefined)
    ) {
      communityCheckProcesses.push(process);
    }
    if (options.forceQueryKeys?.has(processCacheKey(process))) {
      queryProcesses.push(process);
      continue;
    }
    const cached = resolveCachedProcess(
      process,
      state.exeCache,
      state.scopedExeLinks,
      now,
      ttlMs,
    );
    if (cached.state === "matched") {
      // A global basename decision makes the old picker stale. A scoped
      // decision deliberately leaves it available for another running copy of
      // the same basename outside the linked install directory.
      if (cached.via === "cache") {
        state.removeAmbiguousMatch(process.exeName);
      } else {
        scopedResolvedKeys.add(processCacheKey(process));
      }
      matches.push({ process, game: cached.game });
      cacheMatchedCount += 1;
      continue;
    }
    unscopedSeenKeys.add(processCacheKey(process));
    // An unresolved ambiguity has no global exe cache entry and would
    // otherwise be re-queried on every scan. Exact scoped evidence was already
    // given first refusal above.
    const ambiguous = ambiguousByKey.get(processCacheKey(process));
    if (
      ambiguous &&
      now - Date.parse(ambiguous.lastCheckedAt ?? ambiguous.detectedAt) <
        PENDING_COMMUNITY_RETRY_MS
    ) {
      cacheSkippedCount += 1;
      continue;
    }
    if (
      cached.state === "query" ||
      // Discovered already waits for another folder's copy of this generic
      // name; this copy still gets asked when the name has games here.
      (cached.state === "skipped" && asksForLinkedGames(process))
    ) {
      queryProcesses.push(process);
    } else {
      cacheSkippedCount += 1;
    }
  }

  for (const key of scopedResolvedKeys) {
    if (unscopedSeenKeys.has(key)) continue;
    const ambiguous = ambiguousByKey.get(key);
    // A picker for another folder of a generic name still waits for its answer.
    if (
      ambiguous?.exePath &&
      isGenericExeName(ambiguous.exeName) &&
      !resolveScopedLink(
        { exeName: ambiguous.exeName, exePath: ambiguous.exePath },
        state.scopedExeLinks,
      )
    ) {
      continue;
    }
    state.removeAmbiguousMatch(key);
  }

  if (communityCheckProcesses.length > 0) {
    void checkCommunityUpgrades(communityCheckProcesses);
  }

  logRuntime(
    `match resolve cacheMatched=${cacheMatchedCount}, cacheSkipped=${cacheSkippedCount}, batchQuery=${queryProcesses.length}`,
  );
  verboseRuntime(`match batch query exes: ${formatExeSample(queryProcesses)}`);

  if (queryProcesses.length === 0) {
    logRuntime("match resolve completed without API call");
    return matches;
  }

  const resultsByExe = new Map<
    string,
    MatchProcessesResponse["matches"][number]
  >();
  for (const batch of processLookupBatches(queryProcesses)) {
    try {
      const requestStartedAt = Date.now();
      logRuntime(`match API batch request started count=${batch.length}`);
      const response = await requestJsonResponse<MatchProcessesResponse>(
        `${state.settings.apiEndpoint}/api/match-processes`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          timeoutMs: API_REQUEST_TIMEOUT_MS,
          body: JSON.stringify({ processes: batch, supportsTools: true }),
        },
      );
      if (!response.ok) throw responseError(response);

      const body = response.data;
      const matchedCount = body.matches.filter((match) => match.game).length;
      logRuntime(
        `match API batch response ok count=${body.matches.length}, matched=${matchedCount}, durationMs=${Date.now() - requestStartedAt}`,
      );
      for (const result of body.matches) {
        resultsByExe.set(result.key.toLowerCase(), result);
      }
    } catch (error) {
      logRuntime(
        `match API batch failed count=${batch.length}: ${error instanceof RateLimitError ? "429 Too Many Requests" : formatError(error)}`,
      );
      state.addApiRequestLogEntry({
        endpoint: state.settings.apiEndpoint,
        exeName: `${batch.length} executables`,
        status: "error",
        detail:
          error instanceof RateLimitError
            ? "429 Too Many Requests"
            : formatError(error),
      });
      // The live cooldown notice explains throttling and clears itself.
      // Keep pending executables uncached for a later automatic scan.
      if (error instanceof RateLimitError) break;
      if (
        state.backendHealth.status === "offline" ||
        state.backendHealth.status === "reconnecting"
      ) {
        verboseRuntime(
          "match API unavailable; leaving uncached executables pending",
        );
      } else {
        matchLookupError = t("Match API failed: {{error}}", {
          error: formatError(error),
        });
        state.setRuntimeError(matchLookupError);
      }
    }
  }

  for (const process of queryProcesses) {
    const found = resultsByExe.get(processCacheKey(process));
    // Failed batches stay uncached so a later scan can retry them.
    if (!found) continue;
    const result = withoutRejectedGames(found, process.exeName);
    if (result.game?.kind === "tool") {
      if (result.collidingGames?.length) {
        const match = await resolveCollision(
          process,
          result.game,
          result.collidingGames,
        );
        if (match) matches.push(match);
      } else {
        cacheToolResult(process.exeName, result.game);
      }
      continue;
    }
    const cachedEntry = useAppStore
      .getState()
      .exeCache.get(processCacheKey(process));
    if (cachedEntry?.state === "tool") {
      keepOrReclassifyTool(process.exeName, result.game);
      continue;
    }
    // A generic name in a new folder, with games already linked to it on
    // this PC: ask which one it is (or a new one) instead of guessing.
    if (asksForLinkedGames(process)) {
      const known = gamesKnownForExe(process.exeName);
      // A database game this PC already has comes back from the server once
      // its pair is approved: it is offered once, as this PC's game, so its
      // hours stay together.
      const knownIgdbIds = new Set(known.map((game) => game.igdbId));
      const candidates = new Map<string, Game>();
      for (const game of [
        ...known,
        ...(result.ambiguousGames ?? (result.game ? [result.game] : [])).filter(
          (game) => game.igdbId === undefined || !knownIgdbIds.has(game.igdbId),
        ),
      ]) {
        const id = `${game.source}:${game.id}`;
        if (!candidates.has(id)) candidates.set(id, game);
      }
      cacheAmbiguousMatch(process, [...candidates.values()]);
      continue;
    }
    if (result.ambiguousGames?.length) {
      cacheAmbiguousMatch(
        process,
        result.ambiguousGames,
        result.flaggedIdentifier?.reason,
      );
      continue;
    }
    const game = result.game;
    if (game) {
      linkExecutableGame(process, game);
      matches.push({ process, game });
      continue;
    }
    // Someone else's pending tool says nothing about a game for this exe.
    const pendingCommunityGame = [
      result.pendingCommunityGame,
      ...(result.pendingCommunityGames ?? []),
    ].find((game) => game && game.kind !== "tool");
    if (pendingCommunityGame) {
      cachePendingCommunityMatch(process.exeName, pendingCommunityGame);
      continue;
    }

    cacheMatchResult(process.exeName, game);
  }

  return matches;
}

async function checkCommunityUpgrades(processes: ProcessSnapshot[]) {
  const state = useAppStore.getState();
  // Recorded before the request so a failing backend is not retried on every
  // scan either; the next attempt waits a full interval.
  const now = Date.now();
  for (const process of processes) {
    communityUpgradeCheckedAt.set(processCacheKey(process), now);
  }
  const exePaths = new Map(
    processes.map((process) => [processCacheKey(process), process.exePath]),
  );
  for (const batch of processLookupBatches(processes)) {
    try {
      const response = await requestJsonResponse<MatchProcessesResponse>(
        `${state.settings.apiEndpoint}/api/match-processes`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          timeoutMs: API_REQUEST_TIMEOUT_MS,
          body: JSON.stringify({ processes: batch, supportsTools: true }),
        },
      );
      if (!response.ok) throw responseError(response);

      const body = response.data;
      for (const found of body.matches) {
        const result = withoutRejectedGames(found, found.key);
        const aliases = result.communityGameAliases;
        if (result.game?.kind === "tool") {
          await applyToolReclassification(
            result.key,
            result.game,
            result.collidingGames,
            exePaths.get(result.key.toLowerCase()) ?? null,
          );
          continue;
        }
        // IGDB matches are only re-checked for becoming software.
        const checked = useAppStore
          .getState()
          .exeCache.get(result.key.toLowerCase());
        if (
          checked?.state === "matched" &&
          (checked.source ?? "igdb") === "igdb"
        ) {
          continue;
        }
        // The surviving game can be the match or one of the picker candidates -
        // an exe that IGDB and the community both map is ambiguous by design.
        const communityGames = [
          ...(result.verifiedCommunityGames ?? []),
          result.game,
          ...(result.ambiguousGames ?? []),
        ].filter(
          (game): game is Game =>
            game?.source === "community" && game.kind !== "tool",
        );

        if (applyMergedCommunityGame(result.key, communityGames, aliases)) {
          continue;
        }

        const pendingCommunityGames = (
          result.pendingCommunityGames ??
          (result.pendingCommunityGame ? [result.pendingCommunityGame] : [])
        ).filter((game) => game.kind !== "tool");
        const suggestionOutcome = applyCommunitySuggestionOutcome(
          result.key,
          communityGames,
          pendingCommunityGames,
          aliases,
        );
        if (
          suggestionOutcome === "pending" ||
          suggestionOutcome === "approved"
        ) {
          continue;
        }
        if (result.game && result.game.source !== "custom") {
          setCommunityUpgrade(result.key, result.game, aliases);
          continue;
        }
      }
    } catch (error) {
      verboseRuntime(`community upgrade check failed: ${formatError(error)}`);
    }
  }
}

// Two community entries for one game get merged into one on the server, which
// retires one of the ids. A client still holding the retired id would keep it
// forever (a matched entry is never re-queried) and run a second session next
// to the executable that already uses the surviving id. The server names the
// retired ids for the game it just matched, so this only moves entries the
// server itself declared to be the same game - a different game that happens
// to share the title stays an upgrade offer for the user to decide.
function applyMergedCommunityGame(
  exeName: string,
  communityGames: Game[],
  aliases: CommunityGameAlias[] | undefined,
) {
  const existing = useAppStore.getState().exeCache.get(exeName.toLowerCase());
  if (
    existing?.state !== "matched" ||
    existing.source !== "community" ||
    existing.gameId === undefined
  ) {
    return false;
  }

  const survivor = survivorOfRetiredGame(existing.gameId, aliases);
  if (survivor === undefined || survivor === existing.gameId) return false;
  const game = communityGames.find((candidate) => candidate.id === survivor);
  if (!game) return false;

  logRuntime(
    `community game merged ${exeName}: ${existing.gameId} -> ${game.id} (${game.name})`,
  );
  const ownSuggestion = isOwnCommunitySuggestion(existing, game, aliases);
  applyGameMatch(exeName, game);
  // applyGameMatch drops a suggestion marker that does not name the new game;
  // here it named the retired one, so it carries over to the survivor.
  if (ownSuggestion) {
    const merged = useAppStore.getState().exeCache.get(exeName.toLowerCase());
    if (merged?.state === "matched") {
      useAppStore.getState().setExeCacheEntry({
        ...merged,
        communitySuggestionId: game.id,
        communitySuggestionVerified: true,
        communitySuggestionStatus: "verified",
        communitySuggestionNote: undefined,
      });
    }
  }
  return true;
}

// The community game a retired id was merged into, if the server declared one.
function survivorOfRetiredGame(
  gameId: number,
  aliases: CommunityGameAlias[] | undefined,
) {
  return aliases?.find((alias) => alias.mergedFromGameIds.includes(gameId))
    ?.gameId;
}

// Whether a community game is the one this entry suggested itself - directly,
// or because the suggestion's id was retired when that game absorbed it.
function isOwnCommunitySuggestion(
  entry: Pick<LocalLink, "communitySuggestionId">,
  game: Game,
  aliases: CommunityGameAlias[] | undefined,
) {
  if (
    game.source !== "community" ||
    entry.communitySuggestionId === undefined
  ) {
    return false;
  }
  return (
    entry.communitySuggestionId === game.id ||
    survivorOfRetiredGame(entry.communitySuggestionId, aliases) === game.id
  );
}

// Every executable of one pending suggestion has to share a single local game
// while it waits for approval. Executables added before their shared
// suggestion id was known still carry their own per-exe id and would each run
// their own session; this folds them onto one and moves what was recorded
// under the others.
function canonicalizeSharedCustomGames(communitySuggestionId: number) {
  const current = useAppStore.getState();
  const gameIds = listLocalLinks(current.exeCache, current.scopedExeLinks)
    .filter(
      (entry) =>
        entry.source === "custom" &&
        entry.communitySuggestionId === communitySuggestionId &&
        entry.gameId !== undefined,
    )
    .map((entry) => entry.gameId);
  if (gameIds.length < 2) return;

  const canonicalId = Math.min(...gameIds);
  const staleIds = new Set(gameIds.filter((gameId) => gameId !== canonicalId));
  if (staleIds.size === 0) return;

  const isStaleCustom = (session: Pick<Session, "gameId" | "source">) =>
    session.source === "custom" && staleIds.has(session.gameId);

  useAppStore.setState((state) => {
    const exeCache = new Map(state.exeCache);
    const scopedExeLinks = new Map(state.scopedExeLinks);
    for (const [key, entry] of exeCache) {
      if (
        entry.state === "matched" &&
        entry.source === "custom" &&
        entry.communitySuggestionId === communitySuggestionId &&
        entry.gameId !== undefined &&
        staleIds.has(entry.gameId)
      ) {
        exeCache.set(key, { ...entry, gameId: canonicalId });
      }
    }
    for (const [key, entry] of scopedExeLinks) {
      if (
        entry.source === "custom" &&
        entry.communitySuggestionId === communitySuggestionId &&
        staleIds.has(entry.gameId)
      ) {
        scopedExeLinks.set(key, { ...entry, gameId: canonicalId });
      }
    }

    return {
      exeCache,
      scopedExeLinks,
      activeSessions: dedupeSessionsByGame(
        state.activeSessions.map((session) =>
          isStaleCustom(session)
            ? { ...session, gameId: canonicalId }
            : session,
        ),
      ),
      recentSessions: state.recentSessions.map((session) =>
        isStaleCustom(session) ? { ...session, gameId: canonicalId } : session,
      ),
    };
  });
  for (const staleId of staleIds) {
    useAppStore
      .getState()
      .rekeyGameSeconds(`custom:${staleId}`, `custom:${canonicalId}`);
    useAppStore
      .getState()
      .carryAutoDetectedGameKey(`custom:${staleId}`, `custom:${canonicalId}`);
  }

  logRuntime(
    `shared suggestion ${communitySuggestionId}: merged local games ${[...staleIds].join(", ")} into ${canonicalId}`,
  );
  persist();
}

// Reconciles the local suggestion marker with the authoritative community
// result. Missing match candidates never prove rejection: title deduplication
// or an older server may hide a verified row. Only an explicit contribution
// review or suggestion response can mark a suggestion rejected.
export function applyCommunitySuggestionOutcome(
  target: string | LocalLinkRef,
  communityGames: Game[],
  pendingCommunityGames: Game[],
  aliases?: CommunityGameAlias[],
) {
  const state = useAppStore.getState();
  const ref = localLinkRef(target);
  const existing = findLocalLink(ref, state.exeCache, state.scopedExeLinks);
  if (
    existing?.source !== "custom" ||
    !existing.communitySuggestionId ||
    existing.communitySuggestionStatus === "verified" ||
    (existing.communitySuggestionStatus === undefined &&
      existing.communitySuggestionVerified)
  ) {
    return "not-applicable" as const;
  }

  const approved = communityGames.find((game) =>
    isOwnCommunitySuggestion(existing, game, aliases),
  );
  if (approved) {
    setCommunitySuggestionApproved(ref, approved);
    return "approved" as const;
  }

  const pending = pendingCommunityGames.find((game) =>
    isOwnCommunitySuggestion(existing, game, aliases),
  );
  if (pending) {
    setCommunitySuggestionMarker(ref, pending, false);
    return "pending" as const;
  }

  return existing.communitySuggestionStatus === "rejected"
    ? ("rejected" as const)
    : ("inconclusive" as const);
}

function localLinkRef(target: string | LocalLinkRef): LocalLinkRef {
  return typeof target === "string"
    ? { kind: "exe", key: target.toLowerCase() }
    : target;
}

function sessionMatchesLocalLink(
  session: Pick<Session, "exeName" | "gameId" | "source">,
  link: LocalLink,
) {
  return (
    session.exeName.toLowerCase() === link.exeName.toLowerCase() &&
    session.source === "custom" &&
    (link.ref.kind === "exe" || session.gameId === link.gameId)
  );
}

function setCommunitySuggestionRejected(
  target: string | LocalLinkRef,
  note?: string,
) {
  const ref = localLinkRef(target);
  useAppStore.setState((state) => {
    const existing = findLocalLink(ref, state.exeCache, state.scopedExeLinks);
    if (existing?.source !== "custom") {
      return {};
    }

    const maps = writeLocalLink(state, ref, {
      pendingCommunityGame: undefined,
      communitySuggestionVerified: false,
      communitySuggestionStatus: "rejected",
      communitySuggestionNote: note,
    });
    return {
      ...maps,
      activeSessions: state.activeSessions.map((session) =>
        sessionMatchesLocalLink(session, existing)
          ? {
              ...session,
              communitySuggestionVerified: false,
              communitySuggestionStatus: "rejected" as const,
              communitySuggestionNote: note,
            }
          : session,
      ),
      recentSessions: state.recentSessions.map((session) =>
        sessionMatchesLocalLink(session, existing)
          ? {
              ...session,
              communitySuggestionVerified: false,
              communitySuggestionStatus: "rejected" as const,
              communitySuggestionNote: note,
            }
          : session,
      ),
    };
  });
  const link = findLocalLink(
    ref,
    useAppStore.getState().exeCache,
    useAppStore.getState().scopedExeLinks,
  );
  logRuntime(`community suggestion rejected ${link?.exeName ?? ref.key}`);
  persist();
}

function communitySuggestionIdentityKey(ref: LocalLinkRef, gameId: number) {
  return `${ref.kind}:${ref.key}:${gameId}`;
}

function clearCommunitySuggestionMarker(ref: LocalLinkRef, gameId: number) {
  useAppStore.setState((state) => {
    const existing = findLocalLink(ref, state.exeCache, state.scopedExeLinks);
    if (
      existing?.source !== "custom" ||
      existing.communitySuggestionId !== gameId
    ) {
      return {};
    }

    const maps = writeLocalLink(state, ref, {
      pendingCommunityGame: undefined,
      communitySuggestionId: undefined,
      communitySuggestionVerified: undefined,
      communitySuggestionStatus: undefined,
      communitySuggestionNote: undefined,
    });
    const clearSession = <T extends ActiveSession | Session>(session: T): T =>
      sessionMatchesLocalLink(session, existing) &&
      session.communitySuggestionId === gameId
        ? {
            ...session,
            communitySuggestionId: undefined,
            communitySuggestionVerified: undefined,
            communitySuggestionStatus: undefined,
            communitySuggestionNote: undefined,
          }
        : session;
    return {
      ...maps,
      activeSessions: state.activeSessions.map(clearSession),
      recentSessions: state.recentSessions.map(clearSession),
    };
  });
}

export function markCommunitySuggestionRejected(
  target: string | LocalLinkRef,
  note?: string,
) {
  setCommunitySuggestionRejected(target, note);
}

function setCommunitySuggestionMarker(
  target: string | LocalLinkRef,
  game: Game,
  verified: boolean,
) {
  const ref = localLinkRef(target);
  useAppStore.setState((state) => {
    const existing = findLocalLink(ref, state.exeCache, state.scopedExeLinks);
    if (existing?.source !== "custom") {
      return {};
    }

    const maps = writeLocalLink(state, ref, {
      igdbId: game.igdbId ?? existing.igdbId,
      pendingCommunityGame: verified ? undefined : game,
      communitySuggestionId: game.id,
      communitySuggestionVerified: verified,
      communitySuggestionStatus: verified ? "verified" : "pending",
      communitySuggestionNote: undefined,
      shareState: undefined,
    });
    return {
      ...maps,
      activeSessions: state.activeSessions.map((session) =>
        sessionMatchesLocalLink(session, existing)
          ? {
              ...session,
              igdbId: game.igdbId ?? session.igdbId ?? existing.igdbId,
              communitySuggestionId: game.id,
              communitySuggestionVerified: verified,
              communitySuggestionStatus: verified ? "verified" : "pending",
              communitySuggestionNote: undefined,
            }
          : session,
      ),
      recentSessions: state.recentSessions.map((session) =>
        sessionMatchesLocalLink(session, existing)
          ? {
              ...session,
              igdbId: game.igdbId ?? session.igdbId ?? existing.igdbId,
              communitySuggestionId: game.id,
              communitySuggestionVerified: verified,
              communitySuggestionStatus: verified ? "verified" : "pending",
              communitySuggestionNote: undefined,
            }
          : session,
      ),
    };
  });

  // The server may have filed this exe under a suggestion another of the
  // game's executables already uses; both then have to share one local game.
  canonicalizeSharedCustomGames(game.id);
}

function setCommunitySuggestionApproved(
  target: string | LocalLinkRef,
  game: Game,
) {
  const ref = localLinkRef(target);
  const state = useAppStore.getState();
  const link = findLocalLink(ref, state.exeCache, state.scopedExeLinks);
  setCommunitySuggestionMarker(ref, game, true);
  logRuntime(
    `community suggestion approved ${link?.exeName ?? ref.key} -> ${game.name}`,
  );
  persist();
}

// A dismissal recorded before igdb upgrades existed has no source; those were
// always community games.
function isDismissedUpgrade(entry: ExeCacheEntry, game: Game) {
  return (
    entry.dismissedCommunityUpgradeGameId === game.id &&
    (entry.dismissedCommunityUpgradeSource ?? "community") === game.source
  );
}

// Records a database match found for a custom game. Approval of the user's own
// suggestion is only marked here; switching its source to community remains a
// deliberate user action. Other matches become upgrade offers.
function setCommunityUpgrade(
  exeName: string,
  game: Game,
  aliases?: CommunityGameAlias[],
) {
  const current = useAppStore.getState().exeCache.get(exeName.toLowerCase());
  if (
    current?.state === "matched" &&
    current.source === "custom" &&
    isOwnCommunitySuggestion(current, game, aliases)
  ) {
    setCommunitySuggestionApproved(exeName, game);
    return;
  }

  useAppStore.setState((state) => {
    const key = exeName.toLowerCase();
    const existing = state.exeCache.get(key);
    if (
      existing?.state !== "matched" ||
      existing.source !== "custom" ||
      isDismissedUpgrade(existing, game)
    ) {
      return {};
    }

    const exeCache = new Map(state.exeCache);
    // A verified match submitted by somebody else is an available upgrade,
    // not an approval of this user's suggestion. Keep those states separate so
    // the approval badge can only follow an actual pending suggestion.
    exeCache.set(key, { ...existing, communityUpgradeGame: game });
    return { exeCache };
  });
}

export function acceptCommunityUpgrade(exeName: string) {
  const existing = useAppStore.getState().exeCache.get(exeName.toLowerCase());
  const game = existing?.communityUpgradeGame;
  if (!game) return;
  applyGameMatch(exeName, game);
}

// Switches an exe's matched game (custom, igdb, or community) over to another
// database game, used by the automatic upgrade offer and the manual "check
// for matches" dialog. Rewrites the cache entry and the sessions recorded
// under the previous game.
export function applyGameMatch(exeName: string, game: Game) {
  const state = useAppStore.getState();
  const key = exeName.toLowerCase();
  const existing = state.exeCache.get(key);
  if (existing?.state !== "matched") return;
  // Another database game never inherits the file's old IGDB id: a community
  // game without one would pose as that IGDB game (details, art, merging).
  // A custom game keeps it, as Convert to custom game does.
  const otherDatabaseGame =
    game.source !== "custom" &&
    (existing.source !== game.source || existing.gameId !== game.id);
  const igdbId =
    game.igdbId ?? (otherDatabaseGame ? undefined : existing.igdbId);
  if (
    existing.source === game.source &&
    existing.gameId === game.id &&
    existing.igdbId === igdbId
  ) {
    return;
  }

  const oldGameId = existing.gameId;
  const suggestionId =
    game.source === "community" && existing.communitySuggestionId === game.id
      ? existing.communitySuggestionId
      : undefined;
  const suggestionVerified = suggestionId ? true : undefined;
  const suggestionStatus = suggestionId ? "verified" : undefined;
  state.setExeCacheEntry({
    exeName: existing.exeName,
    state: "matched",
    gameId: game.id,
    igdbId,
    gameName: game.name,
    coverUrl: game.coverUrl,
    source: game.source,
    communitySuggestionId: suggestionId,
    communitySuggestionVerified: suggestionVerified,
    communitySuggestionStatus: suggestionStatus,
    communitySuggestionNote: undefined,
    lastCheckedAt: new Date().toISOString(),
  });

  useAppStore.setState((current) => ({
    activeSessions: current.activeSessions.map((session) =>
      session.exeName.toLowerCase() === key && session.gameId === oldGameId
        ? {
            ...session,
            gameId: game.id,
            igdbId,
            gameName: game.name,
            coverUrl: game.coverUrl,
            source: game.source,
            communitySuggestionId: suggestionId,
            communitySuggestionVerified: suggestionVerified,
            communitySuggestionStatus: suggestionStatus,
            communitySuggestionNote: undefined,
          }
        : session,
    ),
    recentSessions: current.recentSessions.map((session) =>
      session.exeName.toLowerCase() === key && session.gameId === oldGameId
        ? {
            ...session,
            gameId: game.id,
            igdbId,
            gameName: game.name,
            coverUrl: game.coverUrl,
            source: game.source,
            communitySuggestionId: suggestionId,
            communitySuggestionVerified: suggestionVerified,
            communitySuggestionStatus: suggestionStatus,
            communitySuggestionNote: undefined,
          }
        : session,
    ),
  }));

  if (oldGameId !== undefined) {
    const from = `${existing.source ?? "unknown"}:${oldGameId}`;
    const to = `${game.source}:${game.id}`;
    state.rekeyGameSeconds(from, to);
    state.carryAutoDetectedGameKey(from, to);
  }

  logRuntime(`game match applied ${existing.exeName} -> ${game.name}`);
  persist();
  void requestProcessScan("after game match applied");
}

// Applies a verified server identity without widening a path-scoped choice to
// a global basename claim.
export function applyLocalLinkGameMatch(
  target: string | LocalLinkRef,
  game: Game,
) {
  const ref = localLinkRef(target);
  // The user picked this game for the file: an earlier "It doesn't belong"
  // for the pair no longer holds.
  const exeName =
    ref.kind === "exe"
      ? ref.key
      : useAppStore.getState().scopedExeLinks.get(ref.key)?.exeName;
  if (exeName) clearRejectedGameFile(exeName, game);
  if (ref.kind === "exe") {
    applyGameMatch(ref.key, game);
    return;
  }
  useAppStore.setState((state) => {
    const existing = findLocalLink(ref, state.exeCache, state.scopedExeLinks);
    if (!existing) return {};
    const maps = writeLocalLink(state, ref, {
      gameId: game.id,
      igdbId: game.igdbId ?? existing.igdbId,
      gameName: game.name,
      coverUrl: game.coverUrl,
      source: game.source,
      identifierSource: game.source,
      pendingCommunityGame: undefined,
      communitySuggestionId: undefined,
      communitySuggestionVerified: undefined,
      communitySuggestionStatus: undefined,
      communitySuggestionNote: undefined,
      shareState: undefined,
    });
    const updateSession = <T extends ActiveSession | Session>(session: T): T =>
      sessionMatchesLocalLink(session, existing)
        ? {
            ...session,
            gameId: game.id,
            igdbId: game.igdbId ?? existing.igdbId,
            gameName: game.name,
            coverUrl: game.coverUrl,
            source: game.source,
          }
        : session;
    return {
      ...maps,
      activeSessions: state.activeSessions.map(updateSession),
      recentSessions: state.recentSessions.map(updateSession),
    };
  });
  persist();
}

/**
 * "Change Game" on a Custom game: its file now counts for another database
 * game, on this PC only. The link keeps its id, so Play and the saved hours
 * stay with the file, and its sessions follow the new game. Nothing is sent;
 * an earlier review answer was about the old game, so the card can suggest
 * the new pair. Null when the file has no Custom link.
 */
export function changeCustomGameLocally(
  target: string | LocalLinkRef,
  selection: { igdbId: number; name: string; coverUrl: string },
): Game | null {
  const ref = localLinkRef(target);
  const state = useAppStore.getState();
  const existing = findLocalLink(ref, state.exeCache, state.scopedExeLinks);
  if (existing?.source !== "custom") return null;
  const game: Game = {
    id: existing.gameId,
    igdbId: selection.igdbId,
    name: selection.name,
    coverUrl: selection.coverUrl,
    source: "custom",
  };
  const moved = <T extends ActiveSession | Session>(session: T): T =>
    sessionMatchesLocalLink(session, existing)
      ? {
          ...session,
          igdbId: game.igdbId,
          gameName: game.name,
          coverUrl: game.coverUrl,
        }
      : session;
  useAppStore.setState((current) => ({
    ...writeLocalLink(current, ref, {
      igdbId: game.igdbId,
      gameName: game.name,
      coverUrl: game.coverUrl,
      pendingCommunityGame: undefined,
      communitySuggestionId: undefined,
      communitySuggestionVerified: undefined,
      communitySuggestionStatus: undefined,
      communitySuggestionNote: undefined,
      shareState: "unshared",
    }),
    activeSessions: current.activeSessions.map(moved),
    recentSessions: current.recentSessions.map(moved),
  }));
  persist();
  logRuntime(`custom game changed ${existing.exeName} -> ${game.name}`);
  void requestProcessScan("after custom game changed");
  return game;
}

// Applies a database game directly to an exe - used when a community
// suggestion turned out to be an already-known IGDB match. Handles both
// unmatched exes (Discovered) and already matched ones (library).
export function applyKnownGameMatch(
  exeName: string,
  game: Game,
  exePath?: string | null,
) {
  clearRejectedGameFile(exeName, game);
  const existing = useAppStore.getState().exeCache.get(exeName.toLowerCase());
  if (existing?.state === "matched") {
    applyGameMatch(exeName, game);
    return;
  }
  linkExecutableGame({ exeName, exePath }, game);
  persist();
  void requestProcessScan("after known game match applied");
}

/** Matches executables found in a watched folder like running processes.
 *  `supportsTools` also returns software (Steam.exe, VS Code) as tools. */
export async function lookupFolderExecutables(
  executables: readonly { exeName: string; exePath: string }[],
  options: { supportsTools?: boolean } = {},
) {
  const state = useAppStore.getState();
  const results = new Map<string, MatchProcessesResponse["matches"][number]>();
  for (const batch of processLookupBatches(
    executables.map(({ exeName, exePath }) => ({ exeName, exePath })),
  )) {
    const response = await requestJsonResponse<MatchProcessesResponse>(
      `${state.settings.apiEndpoint}/api/match-processes`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        timeoutMs: API_REQUEST_TIMEOUT_MS,
        body: JSON.stringify(
          options.supportsTools
            ? { processes: batch, supportsTools: true }
            : { processes: batch },
        ),
      },
    );
    if (!response.ok) throw responseError(response);
    for (const result of response.data.matches) {
      results.set(
        result.key.toLowerCase(),
        withoutRejectedGames(result, result.key),
      );
    }
  }
  return results;
}

/** A confident find: the game joins the library and Play gets its file. */
export function adoptFolderGame(exeName: string, exePath: string, game: Game) {
  linkExecutableGame({ exeName, exePath }, game);
  const state = useAppStore.getState();
  if (!state.launchTargets.has(exeName.toLowerCase())) {
    state.setLaunchTarget({
      exeName,
      path: exePath,
      owner: { gameId: game.id, source: game.source ?? null },
    });
  }
  persist();
  logRuntime(`watched folder game added ${exeName} -> ${game.name}`);
}

/**
 * "Add game" with a file the user picked for the game they searched.
 * "link" links the file to `game`, the server's game for it, "play" only
 * saves the file for Play (it already counts for `game`), "custom" is the
 * user's own pick that no database backs: the file gets a Custom game named
 * after `game`, as in Discovered. A Game.exe gets one for its folder only; any
 * other file can be sent by `submitLocalLinkToCommunity` now, or later by the
 * card's "Suggest to Community". `declined` is the server's other game for
 * the file, which the user turned down: the card never offers it again.
 * Play gets the picked file and replaces an older one: the user chose it.
 */
export function linkGameFileByHand(
  file: { exeName: string; exePath: string },
  game: Game,
  how: "link" | "play" | "custom",
  declined?: Game,
): LocalLinkRef | null {
  clearRejectedGameFile(file.exeName, game);
  const key = file.exeName.toLowerCase();
  let owner = game;
  let ref: LocalLinkRef | null = null;
  if (how === "custom" && genericExeFolder(file)) {
    if (game.igdbId !== undefined) {
      linkExecutableGame(
        file,
        localDatabaseGame(file.exeName, file.exePath, {
          igdbId: game.igdbId,
          name: game.name,
          coverUrl: game.coverUrl,
        }),
      );
    }
  } else if (how === "custom") {
    owner = {
      id: customGameId(file.exeName),
      igdbId: game.igdbId,
      name: game.name,
      coverUrl: game.coverUrl,
      source: "custom",
    };
    const state = useAppStore.getState();
    state.removeAmbiguousMatch(file.exeName);
    if (state.exeCache.get(key)?.state === "unmatched") {
      backfillTrackedRuntime(file.exeName, owner);
    }
    state.setExeCacheEntry({
      exeName: file.exeName,
      state: "matched",
      gameId: owner.id,
      igdbId: owner.igdbId,
      gameName: owner.name,
      coverUrl: owner.coverUrl,
      source: "custom",
      identifierSource: "custom",
      lastCheckedAt: new Date().toISOString(),
      shareState: "unshared",
      ...(declined
        ? {
            dismissedCommunityUpgradeGameId: declined.id,
            dismissedCommunityUpgradeSource: declined.source,
          }
        : {}),
    });
    ref = { kind: "exe", key };
  } else if (how === "link") {
    linkExecutableGame(file, game);
  }
  // Game.exe & co. start from their folder link; a name target would be
  // shared by every folder with the same file name.
  if (!genericExeFolder(file)) {
    useAppStore.getState().setLaunchTarget({
      exeName: file.exeName,
      path: file.exePath,
      owner: { gameId: owner.id, source: owner.source ?? null },
    });
  }
  persist();
  logRuntime(
    `game file added by hand ${file.exeName} -> ${game.name} (${how})`,
  );
  void requestProcessScan("after game file added by hand");
  return ref;
}

/** "Add game" without a file: the server's files for `game` count for it
 *  here, as after a launcher import. The badge shows who knows each file,
 *  not where the game's metadata comes from. A file that already counts for
 *  a game, or is software or ignored, stays as it is. The caller persists. */
export function linkKnownGameFiles(
  files: readonly { exeName: string; identifierSource: GameSource }[],
  game: Game,
) {
  const state = useAppStore.getState();
  for (const { exeName, identifierSource } of files) {
    const existing = state.exeCache.get(exeName.toLowerCase());
    if (existing && existing.state !== "unmatched") continue;
    if (isRejectedGameFile(state.rejectedGameFiles, exeName, game)) continue;
    cacheMatchResult(exeName, game, identifierSource);
  }
}

/**
 * After the user links a file to a database game: the server's other files
 * for that game count for it too, as after a launcher import, so its card
 * lists them all. `game` is the server's game when the caller has it; a game
 * named on this PC (Game.exe, a suggestion) is found by its IGDB id.
 * Best effort: a failed lookup changes nothing, and the files still count
 * when they run.
 */
export async function linkServerKnownFiles(game: {
  id?: number;
  igdbId?: number;
  source?: GameSource | null;
}) {
  const igdbId = game.igdbId;
  if (!igdbId) return;
  const endpoint = useAppStore.getState().settings.apiEndpoint;
  try {
    const serverId =
      game.id !== undefined &&
      (game.source === "igdb" || game.source === "community")
        ? game.id
        : (
            await searchLibraryGames(endpoint, String(igdbId), {
              mainGamesAndRemastersOnly: false,
            })
          ).find((found) => found.igdbId === igdbId)?.id;
    if (serverId === undefined) return;
    const result = await reverseResolveLibraryGame(endpoint, serverId);
    const files = knownGameFiles(result.executables);
    // A game removed while the lookup ran does not get its files back.
    if (
      files.length === 0 ||
      result.game.igdbId !== igdbId ||
      !hasLibraryGame(igdbId)
    ) {
      return;
    }
    linkKnownGameFiles(files, result.game);
    persist();
    logRuntime(
      `known files linked ${files.map((file) => file.exeName).join(", ")} -> ${result.game.name}`,
    );
  } catch (error) {
    verboseRuntime(
      `known files lookup failed for igdb ${igdbId}: ${formatError(error)}`,
    );
  }
}

function hasLibraryGame(igdbId: number) {
  const state = useAppStore.getState();
  return (
    [...state.exeCache.values()].some(
      (entry) => entry.state === "matched" && entry.igdbId === igdbId,
    ) ||
    [...state.scopedExeLinks.values()].some((link) => link.igdbId === igdbId) ||
    [...state.playcounterLibrary.values()].some(
      (entry) => entry.igdbId === igdbId,
    )
  );
}

/** An unclear find waits in Discovered like an unknown running game. */
export function noteFolderExecutable(exeName: string) {
  const state = useAppStore.getState();
  const existing = state.exeCache.get(exeName.toLowerCase());
  // A watched folder holds the file: an app from a backup is on this PC.
  if (existing?.fromBackup) {
    const { fromBackup: _fromBackup, ...rest } = existing;
    state.setExeCacheEntry(rest);
    persist();
    return;
  }
  if (existing) return;
  cacheMatchResult(exeName, null);
  persist();
}

// Manual "check for matches": runs the exe through the normal match pipeline
// and returns every database candidate found. Pending community identifiers are
// included because this is an explicit user choice, and because an earlier
// community match can otherwise become impossible to restore after the user
// submits a different-game correction for the same executable. The custom
// entry's own current suggestion is not an alternative, though: offering it
// here would present the in-review correction as a normal community match.
export async function findGameMatches(
  exeName: string,
): Promise<GameMatchLookup> {
  const state = useAppStore.getState();
  const process: ProcessSnapshot = { exeName, exePath: null };
  const response = await requestJsonResponse<MatchProcessesResponse>(
    `${state.settings.apiEndpoint}/api/match-processes`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      timeoutMs: API_REQUEST_TIMEOUT_MS,
      body: JSON.stringify({
        processes: [
          {
            key: processCacheKey(process),
            identifiers: processIdentifiers(process),
          },
        ],
      }),
    },
  );
  if (!response.ok) {
    throw responseError(response);
  }

  const body = response.data;
  const result = body.matches.find(
    (match) => match.key.toLowerCase() === processCacheKey(process),
  );
  if (!result) return { games: [] };

  const resolvedGames = [
    ...(result.game && result.game.source !== "custom" ? [result.game] : []),
    ...(result.ambiguousGames ?? []),
  ];
  const pendingCommunityGames =
    result.pendingCommunityGames ??
    (result.pendingCommunityGame ? [result.pendingCommunityGame] : []);
  const current = state.exeCache.get(exeName.toLowerCase());
  const currentSuggestionId =
    current?.state === "matched" && current.source === "custom"
      ? current.communitySuggestionId
      : undefined;
  const gamesByIdentity = new Map<string, Game>();
  for (const game of [...resolvedGames, ...pendingCommunityGames]) {
    if (
      game.source === "community" &&
      currentSuggestionId !== undefined &&
      game.id === currentSuggestionId
    ) {
      continue;
    }
    gamesByIdentity.set(`${game.source}:${game.id}`, game);
  }
  const pendingCommunityGameIds = [
    ...new Set(
      pendingCommunityGames
        .filter((game) => game.id !== currentSuggestionId)
        .map((game) => game.id),
    ),
  ];

  const games = [...gamesByIdentity.values()];
  return {
    games: games.slice(0, MAX_MATCH_CANDIDATES),
    ...(games.length > MAX_MATCH_CANDIDATES
      ? { hiddenCount: games.length - MAX_MATCH_CANDIDATES }
      : {}),
    ...(pendingCommunityGameIds.length > 0 ? { pendingCommunityGameIds } : {}),
    flaggedIdentifier: result.flaggedIdentifier,
  };
}

export async function searchEmulatorGames(
  emulatorId: string,
  query: string,
): Promise<Game[]> {
  const value = query.trim();
  if (!value) return [];
  const endpoint = useAppStore
    .getState()
    .settings.apiEndpoint.replace(/\/+$/, "");
  const response = await requestJsonResponse<GameMetadataResponse>(
    `${endpoint}/api/emulator/games/search?emulatorId=${encodeURIComponent(emulatorId)}&query=${encodeURIComponent(value)}`,
    { timeoutMs: API_REQUEST_TIMEOUT_MS },
  );
  if (!response.ok) throw responseError(response);
  return response.data.games.map((game) => ({
    ...game,
    source: game.source ?? "igdb",
  }));
}

export type EmulatorShareOutcome =
  | { kind: "shared"; share: EmulatorMappingShare }
  | {
      kind: "skipped";
      reason: "not-shareable" | "offline" | "no-install-id";
    }
  | { kind: "unavailable" }
  | { kind: "failed"; error: string };

export function emulatorShareRuntimeContext(): EmulatorShareContext {
  const state = useAppStore.getState();
  return {
    privateTokens: [emulatorPrivacy.userName, emulatorPrivacy.homeDirName],
    privacyReady: emulatorPrivacyReady,
    installUuid: state.installUuid,
    offline: isOfflineStatus(state.backendHealth.status),
    serverUnavailable: Date.now() < emulatorSharingUnavailableUntil,
  };
}

export async function shareEmulatorMapping(
  contentKey: string,
): Promise<EmulatorShareOutcome> {
  const state = useAppStore.getState();
  const mapping = state.emulatorMappings.get(contentKey);
  const context = emulatorShareRuntimeContext();
  if (!mapping || !isShareableEmulatorMapping(mapping, context)) {
    return { kind: "skipped", reason: "not-shareable" };
  }
  if (context.offline) return { kind: "skipped", reason: "offline" };
  if (!context.installUuid) {
    return { kind: "skipped", reason: "no-install-id" };
  }
  if (context.serverUnavailable) return { kind: "unavailable" };
  const existingShare =
    mapping.share?.gameId === mapping.gameId ? mapping.share : undefined;
  if (existingShare?.status === "rejected") {
    return { kind: "shared", share: existingShare };
  }

  const endpoint = `${state.settings.apiEndpoint.replace(/\/+$/, "")}/api/emulator/suggestions`;
  try {
    const response =
      await requestJsonResponse<EmulatorContentSuggestionResponse>(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        timeoutMs: API_REQUEST_TIMEOUT_MS,
        body: JSON.stringify({
          emulatorId: mapping.emulatorId,
          contentKind: mapping.contentKind,
          contentValue: mapping.contentValue,
          gameId: mapping.gameId,
          installUuid: context.installUuid,
        }),
      });
    if (response.status === 404 || response.status === 501) {
      emulatorSharingUnavailableUntil = Date.now() + 30 * 60_000;
      return { kind: "unavailable" };
    }
    if (!response.ok) {
      throw responseError(response);
    }
    const body = response.data;
    if (
      body.status !== "pending" &&
      body.status !== "rejected" &&
      body.status !== "already_curated"
    ) {
      throw new Error(t("Invalid emulator suggestion response."));
    }
    const share: EmulatorMappingShare = {
      status: body.status,
      gameId: mapping.gameId!,
      submittedAt: new Date().toISOString(),
      curatedGameName: body.game?.name,
    };
    useAppStore.getState().setEmulatorMapping({ ...mapping, share });
    if (share.status !== "already_curated") {
      const seenStatus: ContributionStatus = share.status;
      const key = emulatorContributionKey({
        emulatorId: mapping.emulatorId,
        contentKind: mapping.contentKind,
        contentValue: mapping.contentValue,
        gameId: share.gameId,
      });
      useAppStore.setState((current) => ({
        seenContributionStatus: {
          ...current.seenContributionStatus,
          [key]: seenStatus,
        },
      }));
      if (share.status === "rejected") {
        const notification = emulatorContributionNotification(
          {
            emulatorId: mapping.emulatorId,
            contentKind: mapping.contentKind,
            contentValue: mapping.contentValue,
            gameId: share.gameId,
            gameName: mapping.gameName ?? "Emulator game",
            coverUrl: mapping.coverUrl ?? "",
            status: "rejected",
            reviewNote: body.reviewNote,
            createdAt: share.submittedAt,
          },
          mapping.label,
        );
        if (notification) {
          useAppStore.getState().addNotification(notification);
          useAppStore.getState().addToast({
            tone: "info",
            emoji: notificationEmoji(notification.kind),
            title: notification.title,
            detail: notification.body,
          });
        }
      }
    }
    persist();
    state.addApiRequestLogEntry({
      endpoint,
      exeName: `Emulator: ${mapping.emulatorId} ${mapping.contentKind}`,
      status: "matched",
      detail: body.status,
    });
    return { kind: "shared", share };
  } catch (error) {
    const detail = formatError(error);
    state.addApiRequestLogEntry({
      endpoint,
      exeName: `Emulator: ${mapping.emulatorId} ${mapping.contentKind}`,
      status: "error",
      detail,
    });
    return { kind: "failed", error: detail };
  }
}

export async function selectEmulatorGame(contentKey: string, game: Game) {
  const state = useAppStore.getState();
  const existingMapping = state.emulatorMappings.get(contentKey);
  if (existingMapping) {
    const nowIso = new Date().toISOString();
    const updateSession = <T extends ActiveSession | Session>(session: T): T =>
      session.emulator?.contentKey === contentKey
        ? {
            ...session,
            gameId: game.id,
            igdbId: game.igdbId,
            gameName: game.name,
            coverUrl: game.coverUrl,
            source: game.source,
            communitySuggestionId: undefined,
            communitySuggestionVerified: undefined,
            communitySuggestionStatus: undefined,
            communitySuggestionNote: undefined,
          }
        : session;

    useAppStore.setState((current) => {
      const emulatorMappings = new Map(current.emulatorMappings);
      emulatorMappings.set(contentKey, {
        ...existingMapping,
        decision: "game",
        gameId: game.id,
        igdbId: game.igdbId,
        gameName: game.name,
        coverUrl: game.coverUrl,
        source: game.source,
        confidence: "user",
        needsConfirmation: existingMapping.trust === "weak",
        share:
          existingMapping.share?.gameId === game.id
            ? existingMapping.share
            : undefined,
        decidedAt: nowIso,
        lastSeenAt: nowIso,
      });
      return {
        emulatorMappings,
        activeSessions: dedupeSessionsByGame(
          current.activeSessions.map(updateSession),
        ),
        recentSessions: current.recentSessions.map(updateSession),
        emulatorObservations: current.emulatorObservations.filter(
          (item) => item.key !== contentKey,
        ),
      };
    });
    logRuntime(
      `emulator remapped ${existingMapping.label} ${existingMapping.display} -> ${game.name}; linked sessions reassigned`,
    );
    persist();
    void requestProcessScan("after emulator game replaced");
    return;
  }
  const observation = useAppStore
    .getState()
    .emulatorObservations.find(
      (item): item is EmulatorContentObservation =>
        item.kind === "content" && item.key === contentKey,
    );
  const match = applyEmulatorResolution(
    contentKey,
    game,
    "user",
    observation?.trust ?? "weak",
  );
  if (match) {
    startSession(match.process, match.game, {
      startedAt: match.startedAt,
      emulator: match.emulator,
      origin: "manual",
    });
  }
  persist();
  void requestProcessScan("after emulator game selected");
}

export async function addCustomEmulatorGame(contentKey: string, name: string) {
  const gameName = name.trim();
  if (!gameName) return;
  await selectEmulatorGame(contentKey, {
    id: customGameId(contentKey),
    name: gameName,
    coverUrl: "",
    source: "custom",
  });
}

export async function ignoreEmulatorContent(contentKey: string) {
  const state = useAppStore.getState();
  const mapping = state.emulatorMappings.get(contentKey);
  const observation = state.emulatorObservations.find(
    (item): item is EmulatorContentObservation =>
      item.kind === "content" && item.key === contentKey,
  );
  if (!mapping && !observation) return;
  await endActiveEmulatorRoute(contentKey);
  const now = new Date().toISOString();
  state.setEmulatorMapping({
    contentKey,
    emulatorId: mapping?.emulatorId ?? observation!.emulatorId,
    label: mapping?.label ?? observation!.label,
    contentKind: mapping?.contentKind ?? observation!.contentKind,
    contentValue: mapping?.contentValue ?? observation!.contentValue,
    display: mapping?.display ?? observation!.display,
    trust: mapping?.trust ?? observation!.trust,
    detectionSource: mapping?.detectionSource ?? observation?.detectionSource,
    shareable: mapping?.shareable ?? observation?.shareable,
    decision: "ignored",
    confidence: "user",
    decidedAt: now,
    lastSeenAt: mapping?.lastSeenAt ?? now,
  });
  state.removeEmulatorObservation(contentKey);
  persist();
  void requestProcessScan("after emulator content ignored");
}

export async function forgetEmulatorMapping(contentKey: string) {
  const state = useAppStore.getState();
  const mapping = state.emulatorMappings.get(contentKey);
  if (!mapping) return;
  await endActiveEmulatorRoute(contentKey);
  state.removeEmulatorMapping(contentKey);
  if (lastEmulatorRunningKeys.has(contentKey)) {
    state.setEmulatorObservation(observationFromMapping(mapping));
  }
  persist();
  void requestProcessScan("after emulator mapping forgotten");
}

export function confirmEmulatorMapping(contentKey: string) {
  const state = useAppStore.getState();
  const mapping = state.emulatorMappings.get(contentKey);
  if (!mapping || mapping.decision !== "game") return;
  state.setEmulatorMapping({ ...mapping, needsConfirmation: false });
  persist();
}

export function restoreEmulatorContent(contentKey: string) {
  const state = useAppStore.getState();
  const mapping = state.emulatorMappings.get(contentKey);
  if (!mapping || mapping.decision !== "ignored") return;
  state.removeEmulatorMapping(contentKey);
  persist();
  void requestProcessScan("after emulator content restored");
}

export async function setEmulatorIgnored(emulatorId: string, ignored: boolean) {
  const key = emulatorId.trim().toLowerCase();
  if (!key) return;
  const state = useAppStore.getState();
  state.setEmulatorIgnoredSetting(key, ignored);

  if (ignored) {
    state.setEmulatorObservations(
      state.emulatorObservations.filter(
        (observation) => observation.emulatorId.toLowerCase() !== key,
      ),
    );
    for (const runtimeKey of [...emulatorRuntime.keys()]) {
      if (runtimeKey.startsWith(`${key}:`)) emulatorRuntime.delete(runtimeKey);
    }
    lastEmulatorRunningKeys = new Set(
      [...lastEmulatorRunningKeys].filter(
        (contentKey) => !contentKey.startsWith(`${key}:`),
      ),
    );
    const activeSessions = state.activeSessions.filter(
      (session) => session.emulator?.emulatorId.toLowerCase() === key,
    );
    for (const session of activeSessions) {
      await endSession(session, undefined, "settings-change");
    }
    logRuntime(`emulator ignored ${key}`);
  } else {
    logRuntime(`emulator restored ${key}`);
  }

  persist();
  void requestProcessScan(`after emulator ${ignored ? "ignore" : "restore"}`);
}

export function dismissEmulatorHostNotice(key: string) {
  const state = useAppStore.getState();
  const notice = state.emulatorObservations.find(
    (item) => item.kind === "host-notice" && item.key === key,
  );
  if (!notice || notice.kind !== "host-notice") return;
  state.setEmulatorObservation({
    ...notice,
    dismissedAt: new Date().toISOString(),
  });
  persist();
}

async function endActiveEmulatorRoute(contentKey: string) {
  const active = useAppStore
    .getState()
    .activeSessions.find(
      (session) => session.emulator?.contentKey === contentKey,
    );
  if (active) await endSession(active, undefined, "route-change");
}

function observationFromMapping(
  mapping: EmulatorMapping,
): EmulatorContentObservation {
  const now = new Date().toISOString();
  return {
    kind: "content",
    key: mapping.contentKey,
    emulatorId: mapping.emulatorId,
    label: mapping.label,
    hostExeName: "",
    contentKind: mapping.contentKind,
    contentValue: mapping.contentValue,
    display: mapping.display,
    trust: mapping.trust,
    detectionSource: mapping.detectionSource,
    shareable:
      mapping.shareable === false ||
      (mapping.shareable === undefined && !emulatorPrivacyReady)
        ? false
        : isShareableToken({
            value: mapping.contentValue,
            kind: mapping.contentKind,
            trust: mapping.trust,
            privateTokens: [
              emulatorPrivacy.userName,
              emulatorPrivacy.homeDirName,
            ],
          }),
    searchHint: mapping.display,
    state: "unknown",
    detectedAt: now,
    runningSince: lastEmulatorRunningKeys.has(mapping.contentKey)
      ? now
      : undefined,
  };
}

export function convertLocalSuggestionToCommunity(exeName: string) {
  const state = useAppStore.getState();
  const key = exeName.toLowerCase();
  const existing = findLocalLinksByExe(
    exeName,
    state.exeCache,
    state.scopedExeLinks,
  ).find(
    (link) =>
      link.source === "custom" &&
      link.communitySuggestionId !== undefined &&
      link.communitySuggestionVerified === true,
  );
  if (
    !existing ||
    existing.communitySuggestionId === undefined ||
    existing.communitySuggestionVerified !== true
  ) {
    return;
  }

  const oldGameId = existing.gameId;
  const communityGame: Game = {
    id: existing.communitySuggestionId,
    igdbId: existing.igdbId,
    name: existing.gameName ?? exeName,
    coverUrl: existing.coverUrl ?? "",
    source: "community",
  };

  const lastCheckedAt = new Date().toISOString();
  const maps = writeLocalLink(
    {
      exeCache: state.exeCache,
      scopedExeLinks: state.scopedExeLinks,
    },
    existing.ref,
    {
      gameId: communityGame.id,
      igdbId: communityGame.igdbId,
      gameName: communityGame.name,
      coverUrl: communityGame.coverUrl,
      source: "community",
      identifierSource: "community",
      communitySuggestionId: existing.communitySuggestionId,
      communitySuggestionVerified: true,
      communitySuggestionStatus: "verified",
      communitySuggestionNote: undefined,
    },
  );
  if (existing.ref.kind === "exe") {
    const cacheEntry = maps.exeCache.get(existing.ref.key);
    if (cacheEntry) {
      maps.exeCache.set(existing.ref.key, { ...cacheEntry, lastCheckedAt });
    }
  }

  const libraryImports = new Map(state.libraryImports);
  reconcileLibraryImportIdentifierSources(
    libraryImports,
    maps.exeCache,
    maps.scopedExeLinks,
  );

  useAppStore.setState((current) => ({
    ...maps,
    libraryImports,
    activeSessions: current.activeSessions.map((session) =>
      session.exeName.toLowerCase() === key && session.source === "custom"
        ? {
            ...session,
            gameId: communityGame.id,
            igdbId: communityGame.igdbId,
            gameName: communityGame.name,
            coverUrl: communityGame.coverUrl,
            source: "community",
            communitySuggestionId: existing.communitySuggestionId,
            communitySuggestionVerified: true,
            communitySuggestionStatus: "verified",
            communitySuggestionNote: undefined,
          }
        : session,
    ),
    recentSessions: current.recentSessions.map((session) =>
      session.exeName.toLowerCase() === key && session.gameId === oldGameId
        ? {
            ...session,
            gameId: communityGame.id,
            igdbId: communityGame.igdbId,
            gameName: communityGame.name,
            coverUrl: communityGame.coverUrl,
            source: "community",
            communitySuggestionId: existing.communitySuggestionId,
            communitySuggestionVerified: true,
            communitySuggestionStatus: "verified",
            communitySuggestionNote: undefined,
          }
        : session,
    ),
  }));
  if (oldGameId !== undefined) {
    const from = `custom:${oldGameId}`;
    const to = `community:${communityGame.id}`;
    state.rekeyGameSeconds(from, to);
    state.carryAutoDetectedGameKey(from, to);
  }

  logRuntime(`local suggestion converted to community ${exeName}`);
  persist();
  void requestProcessScan("after local suggestion conversion");
}

export function dismissCommunityUpgrade(exeName: string) {
  useAppStore.setState((state) => {
    const key = exeName.toLowerCase();
    const existing = state.exeCache.get(key);
    const game = existing?.communityUpgradeGame;
    if (
      existing?.state !== "matched" ||
      existing.source !== "custom" ||
      !game
    ) {
      return {};
    }

    const exeCache = new Map(state.exeCache);
    exeCache.set(key, {
      ...existing,
      communityUpgradeGame: undefined,
      dismissedCommunityUpgradeGameId: game.id,
      dismissedCommunityUpgradeSource: game.source,
    });
    return { exeCache };
  });
  logRuntime(`community upgrade dismissed ${exeName}`);
  persist();
}

function cachePendingCommunityMatch(exeName: string, game: Game) {
  const state = useAppStore.getState();
  const checkedAt = new Date().toISOString();
  const existing = state.exeCache.get(exeName.toLowerCase());
  state.addApiRequestLogEntry({
    endpoint: state.settings.apiEndpoint,
    exeName,
    status: "unmatched",
    detail: `Awaiting community approval: ${game.name}`,
  });
  state.setExeCacheEntry({
    exeName,
    state: "unmatched",
    pendingCommunityGame: game,
    lastCheckedAt: checkedAt,
    // Keep accumulated discovered runtime while it awaits approval.
    trackedSeconds:
      existing?.state === "unmatched" ? existing.trackedSeconds : undefined,
    runningSince:
      existing?.state === "unmatched" ? existing.runningSince : undefined,
    exePath: existing?.state === "unmatched" ? existing.exePath : undefined,
    fromBackup:
      existing?.state === "unmatched" ? existing.fromBackup : undefined,
  });
  logRuntime(`match pending community approval ${exeName} -> ${game.name}`);
}

/** The games this PC knows for a generic exe name: linked ones first, then
 *  ones played with it whose link is gone. A file rejected for a game stays
 *  off it. */
function gamesKnownForExe(exeName: string) {
  const state = useAppStore.getState();
  return [
    ...gamesLinkedToExe(exeName, state.exeCache, state.scopedExeLinks),
    ...gamesPlayedWithExe(exeName, state.recentSessions).filter(
      (game) => !isRejectedGameFile(state.rejectedGameFiles, exeName, game),
    ),
  ];
}

/** A copy of a generic exe outside every folder link, while that name already
 *  has games here (linked, or played with it before): the picker asks which
 *  one it is. */
function asksForLinkedGames(process: ProcessSnapshot) {
  if (!genericExeFolder(process)) return false;
  const state = useAppStore.getState();
  const cached = state.exeCache.get(processCacheKey(process));
  if (cached?.state === "tool" || cached?.state === "blacklisted") return false;
  return gamesKnownForExe(process.exeName).length > 0;
}

/** The first candidates a picker shows and saves; the rest are only counted. */
function firstCandidates(candidates: readonly Game[]) {
  return candidates.length > MAX_MATCH_CANDIDATES
    ? {
        candidates: candidates.slice(0, MAX_MATCH_CANDIDATES),
        hiddenCandidateCount: candidates.length - MAX_MATCH_CANDIDATES,
      }
    : { candidates: [...candidates], hiddenCandidateCount: undefined };
}

function cacheAmbiguousMatch(
  process: ProcessSnapshot,
  candidates: Game[],
  flagReason?: IdentifierFlagReason,
) {
  const state = useAppStore.getState();
  const existing = state.ambiguousMatches.find(
    (match) => match.exeName.toLowerCase() === process.exeName.toLowerCase(),
  );
  state.setAmbiguousMatch({
    exeName: process.exeName,
    exePath: process.exePath,
    ...firstCandidates(candidates),
    detectedAt: existing?.detectedAt ?? new Date().toISOString(),
    endedAt: undefined,
    lastCheckedAt: new Date().toISOString(),
    flagReason,
  });
  if (!existing) {
    emitOverlayEvent({
      type: "choice-required",
      exeName: process.exeName,
      candidateCount: candidates.length,
      targetPids: process.pid ? [process.pid] : undefined,
    });
  }
  state.addApiRequestLogEntry({
    endpoint: state.settings.apiEndpoint,
    exeName: process.exeName,
    status: "unmatched",
    detail: `Ambiguous: ${candidates.map((game) => game.name).join(", ")}`,
  });
  logRuntime(
    `match ambiguous ${process.exeName}: ${candidates.map((game) => game.name).join(", ")}`,
  );
}

export function resolveCachedProcess(
  process: ProcessSnapshot,
  exeCache: Map<string, ExeCacheEntry>,
  scopedExeLinks: Map<string, ScopedExeLink>,
  now: number,
  ttlMs: number,
): CachedResolution {
  const exeKey = process.exeName.toLowerCase();
  const cached = exeCache.get(exeKey);

  if (cached?.state === "blacklisted") return { state: "skipped" };
  const scoped = resolveScopedLink(process, scopedExeLinks);
  if (scoped) {
    return {
      state: "matched",
      via: "scoped",
      game: {
        id: scoped.gameId,
        igdbId: scoped.igdbId,
        name: scoped.gameName,
        coverUrl: scoped.coverUrl,
        source: scoped.source,
      },
    };
  }
  if (cached?.state === "matched" && cached.gameId && cached.gameName) {
    return {
      state: "matched",
      via: "cache",
      game: {
        id: cached.gameId,
        igdbId: cached.igdbId,
        name: cached.gameName,
        coverUrl: cached.coverUrl ?? "",
        source: cached.source ?? "igdb",
      },
    };
  }
  if (cached?.state === "unmatched") {
    const checkedAt = Date.parse(cached.lastCheckedAt);
    const retryMs = cached.pendingCommunityGame
      ? PENDING_COMMUNITY_RETRY_MS
      : ttlMs;
    if (Number.isFinite(checkedAt) && now - checkedAt < retryMs) {
      return { state: "skipped" };
    }
  }
  // Tools are counted from the cache (creditRunningTools) and re-checked as
  // rarely as unmatched exes, so a reclassification still reaches them.
  if (cached?.state === "tool") {
    const checkedAt = Date.parse(cached.lastCheckedAt);
    if (Number.isFinite(checkedAt) && now - checkedAt < ttlMs) {
      return { state: "skipped" };
    }
  }

  return { state: "query" };
}

// A tool never becomes a matched game. It gets its own cache state, so Now
// Playing, the library and every stat skip it without a filter of their own.
function cacheToolResult(exeName: string, tool: Game) {
  const state = useAppStore.getState();
  const key = exeName.toLowerCase();
  const existing = state.exeCache.get(key);
  // A custom game the user created keeps winning, like over any database match.
  if (existing?.state === "matched" && existing.source === "custom") {
    verboseRuntime(
      `match cache preserved custom game ${exeName} over tool ${tool.name}`,
    );
    return;
  }
  state.removeAmbiguousMatch(exeName);
  if (existing?.state === "unmatched") {
    const openSeconds = existing.runningSince
      ? (Date.now() - Date.parse(existing.runningSince)) / 1000
      : 0;
    const discoveredSeconds =
      (existing.trackedSeconds ?? 0) +
      (Number.isFinite(openSeconds) ? Math.max(0, openSeconds) : 0);
    useToolUsage.setState((current) => ({
      toolUsage: carryDiscoveredSeconds(
        current.toolUsage,
        key,
        discoveredSeconds,
      ),
    }));
  }
  // The user's own shared tool was approved: keep its suggestion marker.
  const ownSuggestion =
    existing?.state === "tool" && existing.communitySuggestionId === tool.id;
  logRuntime(`match cache tool ${exeName} -> ${tool.name}`);
  state.setExeCacheEntry({
    exeName,
    state: "tool",
    gameId: tool.id,
    gameName: tool.name,
    coverUrl: tool.coverUrl,
    source: tool.source,
    lastCheckedAt: new Date().toISOString(),
    ...(ownSuggestion
      ? {
          communitySuggestionId: tool.id,
          communitySuggestionVerified: true,
          communitySuggestionStatus: "verified" as const,
        }
      : {}),
  });
}

// A tool was re-checked and the server no longer calls it a tool. A community
// tool follows the server when it became a game. A tool the user marked here,
// or one the server no longer knows at all, stays a tool.
function keepOrReclassifyTool(exeName: string, game: Game | null) {
  const existing = useAppStore.getState().exeCache.get(exeName.toLowerCase());
  if (existing?.state !== "tool") return;
  if (game && existing.source === "community") {
    logRuntime(`tool became a game ${exeName} -> ${game.name}`);
    cacheMatchResult(exeName, game);
    return;
  }
  useAppStore.getState().setExeCacheEntry({
    ...existing,
    lastCheckedAt: new Date().toISOString(),
  });
}

// A matched game's exe is software on the server now. With no game left on the
// exe (an admin moved the community game to the tools) it switches. When a
// game still shares the exe, only a file that names the software switches it;
// anything else stays a game, without a question, since the person has been
// tracking it as one. A switch takes the time counted as a game along. The
// user's own custom games are left alone.
async function applyToolReclassification(
  exeName: string,
  tool: Game,
  collidingGames: Game[] | undefined,
  exePath: string | null,
) {
  const isSwitchable = () => {
    const existing = useAppStore.getState().exeCache.get(exeName.toLowerCase());
    return existing?.state === "matched" && existing.source !== "custom";
  };
  if (!isSwitchable()) return;
  if (collidingGames?.length) {
    const decision = await checkCollision(exePath, tool, collidingGames);
    if (decision.kind !== "tool" || !isSwitchable()) return;
  }
  logRuntime(`game became software ${exeName} -> ${tool.name}`);
  moveGameTimeToSoftware(exeName);
  cacheToolResult(exeName, tool);
  persist();
}

async function checkCollision(
  exePath: string | null,
  tool: Game,
  games: readonly Game[],
) {
  const details = exePath ? await loadExeDetails(exePath) : null;
  return decideCollision(details, tool, games);
}

// Software and games on one exe (Code.exe is VS Code and the game Code:29).
// An exe already kept as software stays software. Otherwise the file decides,
// and when it can't, the picker asks; it offers the software only with Track
// software on.
async function resolveCollision(
  process: ProcessSnapshot,
  tool: Game,
  games: Game[],
): Promise<ProcessMatch | null> {
  const existing = useAppStore
    .getState()
    .exeCache.get(processCacheKey(process));
  if (existing?.state === "tool") {
    cacheToolResult(process.exeName, tool);
    return null;
  }
  const decision = await checkCollision(process.exePath, tool, games);
  logRuntime(
    `match collision ${process.exeName}: ${tool.name} or ${games.map((game) => game.name).join(", ")} -> ${decision.kind}`,
  );
  if (decision.kind === "tool") {
    cacheToolResult(process.exeName, tool);
    return null;
  }
  if (decision.kind === "game") {
    linkExecutableGame(process, decision.game);
    return { process, game: decision.game };
  }
  const trackTools = useAppStore.getState().settings.trackTools === true;
  // The software goes first so the candidate cap never drops it.
  cacheAmbiguousMatch(process, trackTools ? [tool, ...games] : games);
  return null;
}

// Time counted as a game for this exe moves to the software counter: every
// history session and the running one, split at local midnight. Sessions of
// the game's other exes stay. The running session is counted up to the last
// software tick, which the next scan continues from. The exe's learned launch
// path no longer starts the game.
function moveGameTimeToSoftware(exeName: string) {
  const key = exeName.toLowerCase();
  const state = useAppStore.getState();
  const isThisExe = (session: { exeName: string }) =>
    session.exeName.toLowerCase() === key;
  const intervals: Array<{ fromMs: number; toMs: number }> = [];
  for (const session of state.recentSessions.filter(isThisExe)) {
    const fromMs = Date.parse(session.startedAt);
    const seconds =
      session.durationSeconds ??
      (session.endedAt ? (Date.parse(session.endedAt) - fromMs) / 1000 : 0);
    intervals.push({ fromMs, toMs: fromMs + seconds * 1000 });
  }
  const until = lastToolTickAt ?? Date.now();
  // A timer only borrows the file name; its time is the game's.
  for (const session of state.activeSessions.filter(
    (session) => isThisExe(session) && !session.timer && !session.console,
  )) {
    // Its played time: pauses and sleep stay out, as in history.
    const fromMs = Date.parse(session.startedAt);
    intervals.push({ fromMs, toMs: fromMs + playedMs(session, until) });
    removeActiveSession(session);
  }
  useAppStore.setState((current) => ({
    recentSessions: current.recentSessions.filter(
      (session) => !isThisExe(session),
    ),
  }));
  useToolUsage.setState((current) => ({
    toolUsage: addToolIntervals(current.toolUsage, key, intervals),
  }));
  state.removeLaunchTarget(exeName);
  logRuntime(
    `game time moved to software ${exeName} sessions=${intervals.length}`,
  );
  evaluateAndStoreMilestones();
}

// The picker's time, from detection until it closed or the last software
// tick, goes to the software counter; time the PC slept stays out.
function creditAmbiguousTimeToSoftware(ambiguous: AmbiguousProcessMatch) {
  const fromMs = Date.parse(ambiguous.detectedAt);
  const toMs =
    (ambiguous.endedAt
      ? Date.parse(ambiguous.endedAt)
      : (lastToolTickAt ?? Date.now())) - (ambiguous.pausedMs ?? 0);
  useToolUsage.setState((current) => ({
    toolUsage: addToolIntervals(
      current.toolUsage,
      ambiguous.exeName.toLowerCase(),
      [{ fromMs, toMs }],
    ),
  }));
}

export type MarkAsSoftwareOutcome =
  | { kind: "local" }
  | { kind: "submitted" | "already-known" | "rejected" }
  | { kind: "failed"; error: string };

/**
 * "Track as software" in Discovered: the exe becomes a local tool at once and
 * leaves Discovered. Shared, it is filed as a tool suggestion and reviewed per
 * executable like a game. Rejected, it stays a local tool.
 */
export async function markExecutableAsSoftware(
  exeName: string,
  input: { name: string; coverUrl?: string; share: boolean },
): Promise<MarkAsSoftwareOutcome> {
  const name = input.name.trim();
  if (!name) throw new Error(t("A name is required."));
  const coverUrl = input.coverUrl?.trim() ?? "";
  cacheToolResult(exeName, {
    id: customGameId(exeName),
    name,
    coverUrl,
    source: "custom",
  });
  persist();
  void requestProcessScan("after marking software");
  // Game.exe names no app for anyone else: it is never shared.
  if (!input.share || isGenericExeName(exeName)) return { kind: "local" };

  const state = useAppStore.getState();
  const endpoint = `${state.settings.apiEndpoint.replace(/\/+$/, "")}/api/community/suggestions`;
  try {
    const payload: CommunityGameSuggestionPayload = {
      exeName,
      name,
      ...(coverUrl ? { coverUrl } : {}),
      installUuid: state.installUuid ?? undefined,
      kind: "tool",
    };
    const response = await requestJsonResponse<CommunityGameSuggestionResponse>(
      endpoint,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        timeoutMs: API_REQUEST_TIMEOUT_MS,
        body: JSON.stringify(payload),
      },
    );
    if (!response.ok) throw responseError(response);
    const result = response.data;
    if (result.id === undefined) throw new Error(t("Unexpected response"));
    const entry = useAppStore.getState().exeCache.get(exeName.toLowerCase());
    if (entry?.state !== "tool") return { kind: "submitted" };
    if (result.verified) {
      // The exe was already an approved tool; use the shared entry.
      useAppStore.getState().setExeCacheEntry({
        ...entry,
        gameId: result.id,
        source: "community",
        communitySuggestionId: result.id,
        communitySuggestionVerified: true,
        communitySuggestionStatus: "verified",
        communitySuggestionNote: undefined,
      });
      persist();
      return { kind: "already-known" };
    }
    useAppStore.getState().setExeCacheEntry({
      ...entry,
      communitySuggestionId: result.id,
      communitySuggestionVerified: false,
      communitySuggestionStatus: result.rejected ? "rejected" : "pending",
      communitySuggestionNote: result.reviewNote,
    });
    persist();
    logRuntime(
      `software suggestion ${exeName} -> ${name} id=${result.id} rejected=${Boolean(result.rejected)}`,
    );
    return { kind: result.rejected ? "rejected" : "submitted" };
  } catch (error) {
    logRuntime(`software suggestion failed ${exeName}: ${formatError(error)}`);
    return { kind: "failed", error: formatError(error) };
  }
}

/**
 * "It's software" on a tracked game or a picker: the running session ends, the
 * time counted as a game with this exe moves to the software counter, and the
 * exe becomes software like "Track as software" in Discovered. A game
 * suggestion still in review is withdrawn. No "not a game" report: the game
 * can be right, the exe name is only shared with an app.
 */
export async function markTrackedExecutableAsSoftware(
  exeName: string,
  input: { name: string; coverUrl?: string; share: boolean },
): Promise<MarkAsSoftwareOutcome> {
  if (!input.name.trim()) throw new Error(t("A name is required."));
  const state = useAppStore.getState();
  const key = exeName.toLowerCase();
  const existing = state.exeCache.get(key);
  if (
    existing?.state === "matched" &&
    existing.communitySuggestionStatus === "pending" &&
    existing.communitySuggestionId !== undefined
  ) {
    void withdrawSuggestion(existing.exeName, existing.communitySuggestionId);
  }
  const ambiguous = state.ambiguousMatches.find(
    (match) => match.exeName.toLowerCase() === key,
  );
  if (ambiguous) creditAmbiguousTimeToSoftware(ambiguous);
  moveGameTimeToSoftware(exeName);
  // Not a Discovered entry: nothing to carry, and a custom game must not keep
  // winning over the new tool.
  if (existing?.state === "matched") {
    state.setExeCacheEntry({
      exeName: existing.exeName,
      state: "unmatched",
      lastCheckedAt: new Date().toISOString(),
    });
  }
  return markExecutableAsSoftware(exeName, input);
}

/**
 * "It's an app, ignore it" on a tracked game or a picker: the exe becomes
 * software like "It's software", then is ignored on this PC like "Ignore This
 * App" on the Software page. Never shared: ignoring is not asking for the app
 * to be tracked, so no tool suggestion is filed.
 */
export async function ignoreTrackedExecutableAsSoftware(
  exeName: string,
  input: { name: string },
): Promise<void> {
  await markTrackedExecutableAsSoftware(exeName, { ...input, share: false });
  await setUserIgnoredProcess(exeName, true);
}

/** Art picked on this PC for a tool, or null to go back to the shared art
 *  or the app's icon. Kept per executable, like the hours. */
export function setToolArt(exeNames: readonly string[], artUrl: string | null) {
  useToolUsage.setState((state) => ({
    toolUsage: withToolArt(
      state.toolUsage,
      exeNames.map((exeName) => exeName.toLowerCase()),
      artUrl,
    ),
  }));
  persist();
}

/** Undoes "Track as software" for a tool marked on this PC: its executables go
 *  back to Discovered, and a suggestion still in review is withdrawn. Counted
 *  hours stay stored in case it is marked again. */
export function unmarkLocalTool(toolKey: string) {
  const lastCheckedAt = new Date().toISOString();
  const entries = [...useAppStore.getState().exeCache.values()].filter(
    (entry) =>
      entry.state === "tool" &&
      entry.source === "custom" &&
      toolIdentityKey(entry) === toolKey,
  );
  if (entries.length === 0) return;
  useAppStore.setState((state) => {
    const exeCache = new Map(state.exeCache);
    for (const entry of entries) {
      exeCache.set(entry.exeName.toLowerCase(), {
        exeName: entry.exeName,
        state: "unmatched",
        lastCheckedAt,
      });
    }
    return { exeCache };
  });
  persist();
  for (const entry of entries) {
    if (
      entry.communitySuggestionStatus === "pending" &&
      entry.communitySuggestionId !== undefined
    ) {
      void withdrawSuggestion(entry.exeName, entry.communitySuggestionId);
    }
  }
}

// "Not Software" and "It's software" take the user's claim back. The server
// removes this install's submission, and the pending identifier too when
// nobody else sent it. Best effort: offline, the suggestion simply stays in
// review.
async function withdrawSuggestion(exeName: string, gameId: number) {
  const state = useAppStore.getState();
  if (!state.installUuid || isOfflineStatus(state.backendHealth.status)) {
    return;
  }
  const endpoint = `${state.settings.apiEndpoint.replace(/\/+$/, "")}/api/community/suggestions/cancel`;
  const payload: CommunitySuggestionCancelPayload = {
    exeName,
    gameId,
    installUuid: state.installUuid,
  };
  try {
    const response =
      await requestJsonResponse<CommunitySuggestionCancelResponse>(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        timeoutMs: API_REQUEST_TIMEOUT_MS,
        body: JSON.stringify(payload),
      });
    if (!response.ok) throw responseError(response);
    logRuntime(
      `suggestion withdrawn ${exeName} -> ${gameId} status=${response.data.status}`,
    );
  } catch (error) {
    logRuntime(`suggestion withdraw failed ${exeName}: ${formatError(error)}`);
  }
}

// Shared tools wait as local "tool" entries. Approval moves them to the
// community entry; rejection keeps the local tool with the review note.
function applyToolContributions(
  exeCache: Map<string, ExeCacheEntry>,
  contributions: Contribution[],
) {
  let next = exeCache;
  for (const contribution of contributions) {
    if (contribution.gameKind !== "tool") continue;
    const key = contribution.value.toLowerCase();
    const entry = next.get(key);
    if (
      entry?.state !== "tool" ||
      entry.communitySuggestionId === undefined ||
      (entry.communitySuggestionId !== contribution.gameId &&
        !contribution.mergedFromGameIds?.includes(entry.communitySuggestionId))
    ) {
      continue;
    }
    const approved = contribution.status === "verified";
    if (next === exeCache) next = new Map(exeCache);
    next.set(key, {
      ...entry,
      communitySuggestionId: contribution.gameId,
      communitySuggestionVerified: approved,
      communitySuggestionStatus: contribution.status,
      communitySuggestionNote: contribution.reviewNote,
      ...(approved
        ? {
            gameId: contribution.gameId,
            source: "community" as const,
            gameName: contribution.gameName,
            coverUrl: contribution.coverUrl || entry.coverUrl,
          }
        : {}),
    });
  }
  return next;
}

// Folds elapsed runtime for every discovered-but-unmatched executable forward
// on each scan. Running exes accumulate; stopped exes have their open window
// closed; ignored exes have any accumulated time deleted. The accumulated time
// is later credited to a game by backfillTrackedRuntime when the exe is matched.
function accumulateUnmatchedRuntime(
  runningKeys: Set<string>,
  runningPaths: ReadonlyMap<string, string | null> = new Map(),
) {
  const state = useAppStore.getState();
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  let exeCache: Map<string, ExeCacheEntry> | null = null;
  const setEntry = (key: string, entry: ExeCacheEntry) => {
    exeCache ??= new Map(state.exeCache);
    exeCache.set(key, entry);
  };

  const isIgnored = (key: string) =>
    matchesProcessPatternSet(key, state.userIgnoredProcesses) ||
    matchesProcessPatternSet(key, state.blacklist) ||
    matchesProcessPatternSet(key, state.ignoredProcesses);

  for (const [key, entry] of state.exeCache) {
    if (entry.state !== "unmatched") continue;

    if (isIgnored(key)) {
      if (entry.trackedSeconds || entry.runningSince) {
        const { trackedSeconds: _t, runningSince: _r, ...rest } = entry;
        setEntry(key, rest);
      }
      continue;
    }

    const running = runningKeys.has(key);
    if (running) {
      let next = entry;
      // Remember where it runs from: Discovered shows the folder, icon and
      // product name after the app has stopped too.
      const exePath = runningPaths.get(key);
      if (exePath && entry.exePath !== exePath) next = { ...next, exePath };
      // It runs here: an app from a backup belongs in Discovered now.
      if (entry.fromBackup) {
        const { fromBackup: _fromBackup, ...rest } = next;
        next = rest;
      }
      if (!entry.runningSince) {
        // Open a new running window; nothing folded yet.
        next = { ...next, runningSince: nowIso };
      } else {
        const since = Date.parse(entry.runningSince);
        const elapsedMs = Number.isFinite(since) ? now - since : 0;
        // Fold at most once per checkpoint interval to avoid rewriting state on
        // every ~5s scan. The open remainder is added at read time / backfill.
        if (elapsedMs >= SESSION_CHECKPOINT_INTERVAL_MS) {
          next = {
            ...next,
            trackedSeconds: (entry.trackedSeconds ?? 0) + elapsedMs / 1000,
            runningSince: nowIso,
          };
        }
      }
      if (next !== entry) {
        setEntry(key, next);
      }
    } else if (entry.runningSince) {
      const since = Date.parse(entry.runningSince);
      const delta = Number.isFinite(since)
        ? Math.max(0, (now - since) / 1000)
        : 0;
      const { runningSince: _r, ...rest } = entry;
      setEntry(key, {
        ...rest,
        trackedSeconds: (entry.trackedSeconds ?? 0) + delta,
      });
    }
  }

  if (exeCache) useAppStore.setState({ exeCache });
}

// Credits runtime accumulated while an executable was unmatched to the game it
// was just matched to, as a single completed history session. Must be called
// with the still-unmatched cache entry present (before it is overwritten).
function backfillTrackedRuntime(exeName: string, game: Game) {
  const entry = useAppStore.getState().exeCache.get(exeName.toLowerCase());
  if (!entry) return;

  const now = Date.now();
  const openDelta = entry.runningSince
    ? Math.max(0, (now - Date.parse(entry.runningSince)) / 1000)
    : 0;
  const total = Math.round((entry.trackedSeconds ?? 0) + openDelta);
  if (total < MIN_BACKFILL_SECONDS) return;

  useAppStore.getState().addSession({
    id: createSessionId(),
    gameId: game.id,
    igdbId: game.igdbId,
    gameName: game.name,
    coverUrl: game.coverUrl,
    source: game.source,
    exeName,
    startedAt: new Date(now - total * 1000).toISOString(),
    endedAt: new Date(now).toISOString(),
    durationSeconds: total,
  });
  logRuntime(
    `backfilled discovered runtime ${exeName} -> ${game.name} seconds=${total}`,
  );
}

// A game the user said a file doesn't belong to never comes back for that
// file from the server: not as its match, not in a picker, not as a pending
// or colliding game. One game left of a picker is the match, as the server
// does it, unless the file is flagged (then it stays a picker).
function withoutRejectedGames(
  result: MatchProcessesResponse["matches"][number],
  exeName: string,
): MatchProcessesResponse["matches"][number] {
  const rejected = useAppStore.getState().rejectedGameFiles;
  if (rejected.length === 0) return result;
  const keep = (game: Game) =>
    game.kind === "tool" || !isRejectedGameFile(rejected, exeName, game);
  const ambiguousGames = result.ambiguousGames?.filter(keep);
  const single =
    ambiguousGames?.length === 1 && !result.flaggedIdentifier
      ? ambiguousGames[0]
      : undefined;
  return {
    ...result,
    game: single ?? (result.game && keep(result.game) ? result.game : null),
    ambiguousGames:
      single || !ambiguousGames?.length ? undefined : ambiguousGames,
    pendingCommunityGame:
      result.pendingCommunityGame && keep(result.pendingCommunityGame)
        ? result.pendingCommunityGame
        : undefined,
    pendingCommunityGames: result.pendingCommunityGames?.filter(keep),
    collidingGames: result.collidingGames?.filter(keep),
  };
}

// The user linked the file to the game again: an earlier "It doesn't belong"
// no longer holds. The caller persists.
function clearRejectedGameFile(exeName: string, game: Game) {
  const { rejectedGameFiles } = useAppStore.getState();
  if (!isRejectedGameFile(rejectedGameFiles, exeName, game)) return;
  useAppStore.setState({
    rejectedGameFiles: withoutRejectedGameFile(
      rejectedGameFiles,
      exeName,
      game,
    ),
  });
  logRuntime(`rejected file linked again ${exeName} -> ${game.name}`);
}

export type FileNotOfGameOutcome = {
  /** Game.exe and co.: only this game's folders lost the file. */
  folder?: boolean;
  report: NegativeReportOutcome["report"];
};

/**
 * "It doesn't belong to <game>" in the report picker. The file stops counting
 * for that game on this PC and stays off it (rejectedGameFiles), whatever the
 * server, a launcher import or a recheck says; linking it to the game again
 * undoes that. Review hears "this file isn't this game's" (wrong_game). Time
 * already counted stays in History. If the file runs, it shows up in
 * Discovered. Game.exe and co. only leave this game's folders and are never
 * reported.
 */
export async function rejectFileForGame(
  exeName: string,
  game: {
    gameId: number;
    source: GameSource | null;
    igdbId?: number;
    aliases: readonly GameAliasRef[];
  },
): Promise<FileNotOfGameOutcome> {
  const state = useAppStore.getState();
  const key = exeName.toLowerCase();
  const ownsLink = (link: { gameId?: number; source?: GameSource | null }) =>
    [{ gameId: game.gameId, source: game.source }, ...game.aliases].some(
      (alias) =>
        alias.gameId === link.gameId && alias.source === (link.source ?? null),
    );

  for (const [linkKey, link] of state.scopedExeLinks) {
    if (link.exeName.toLowerCase() === key && ownsLink(link)) {
      state.removeScopedExeLink(linkKey);
    }
  }
  if (isGenericExeName(exeName)) {
    persist();
    void requestProcessScan("after file removed from game");
    logRuntime(`generic file removed from its game's folders ${exeName}`);
    return { folder: true, report: "skipped" };
  }

  const gameSource =
    game.source === "igdb" || game.source === "community"
      ? game.source
      : undefined;
  if (gameSource) {
    useAppStore.setState((current) => ({
      rejectedGameFiles: [
        ...withoutRejectedGameFile(current.rejectedGameFiles, exeName, game),
        {
          exeName: key,
          gameId: game.gameId,
          source: gameSource,
          ...(game.igdbId ? { igdbId: game.igdbId } : {}),
          rejectedAt: new Date().toISOString(),
        },
      ],
    }));
  }
  const entry = state.exeCache.get(key);
  if (entry?.state === "matched" && ownsLink(entry)) {
    state.removeExeCacheEntry(exeName);
  }
  const launchTarget = state.launchTargets.get(key);
  if (launchTarget && ownsLink(launchTarget.owner)) {
    state.removeLaunchTarget(exeName);
  }
  useAppStore.setState((current) => {
    let libraryImports = current.libraryImports;
    for (const [importKey, imported] of current.libraryImports) {
      const sameGame =
        ownsLink(imported) ||
        (game.igdbId !== undefined && imported.igdbId === game.igdbId);
      if (
        !sameGame ||
        !imported.linkedExeNames.some((name) => name.toLowerCase() === key)
      ) {
        continue;
      }
      if (libraryImports === current.libraryImports) {
        libraryImports = new Map(current.libraryImports);
      }
      libraryImports.set(importKey, {
        ...imported,
        linkedExeNames: imported.linkedExeNames.filter(
          (name) => name.toLowerCase() !== key,
        ),
      });
    }
    return { libraryImports };
  });
  persist();
  void requestProcessScan("after file removed from game");
  logRuntime(`file removed from game ${exeName} -> ${game.gameId}`);

  const report =
    gameSource && !isOfflineStatus(state.backendHealth.status)
      ? await submitIdentifierReport(
          exeName,
          { gameId: game.gameId, gameSource },
          "wrong_game",
        )
      : "skipped";
  return { report };
}

function cacheMatchResult(
  exeName: string,
  game: Game | null,
  identifierSource?: GameSource,
) {
  const state = useAppStore.getState();
  const checkedAt = new Date().toISOString();
  const existing = state.exeCache.get(exeName.toLowerCase());

  if (existing?.state === "matched" && existing.source === "custom") {
    verboseRuntime(`match cache preserved custom game ${exeName}`);
    return;
  }

  if (!game) {
    verboseRuntime(`match cache unmatched ${exeName}`);
    state.addApiRequestLogEntry({
      endpoint: state.settings.apiEndpoint,
      exeName,
      status: "unmatched",
      detail: "No game returned",
    });
    if (!existing) noteDiscoveredExecutable(exeName);
    state.setExeCacheEntry({
      exeName,
      state: "unmatched",
      lastCheckedAt: checkedAt,
      // Preserve any runtime already accumulated for this discovered exe so a
      // periodic re-check does not reset it.
      trackedSeconds:
        existing?.state === "unmatched" ? existing.trackedSeconds : undefined,
      runningSince:
        existing?.state === "unmatched" ? existing.runningSince : undefined,
      exePath: existing?.state === "unmatched" ? existing.exePath : undefined,
      fromBackup:
        existing?.state === "unmatched" ? existing.fromBackup : undefined,
    });
    return;
  }

  logRuntime(`match cache matched ${exeName} -> ${game.name}`);
  // A resolved match supersedes any pending ambiguity picker for this exe.
  state.removeAmbiguousMatch(exeName);
  if (existing?.state === "unmatched") backfillTrackedRuntime(exeName, game);
  state.addApiRequestLogEntry({
    endpoint: state.settings.apiEndpoint,
    exeName,
    status: "matched",
    detail: game.name,
  });
  state.setExeCacheEntry({
    exeName,
    state: "matched",
    gameId: game.id,
    igdbId: game.igdbId,
    gameName: game.name,
    coverUrl: game.coverUrl,
    source: game.source,
    ...(identifierSource ? { identifierSource } : {}),
    lastCheckedAt: checkedAt,
  });
}

/**
 * Links a game to an executable. A generic name (Game.exe) is linked to the
 * folder it runs from and leaves every other folder alone; any other name is
 * linked by name.
 */
function linkExecutableGame(
  file: { exeName: string; exePath?: string | null },
  game: Game,
) {
  const link = genericFolderLink(file, game, new Date().toISOString());
  if (!link) {
    cacheMatchResult(file.exeName, game);
    return;
  }
  const state = useAppStore.getState();
  const key = file.exeName.toLowerCase();
  // Discovered's entry for this name waited for this folder: its time goes to
  // the game. An entry from another folder keeps waiting.
  const discovered = state.exeCache.get(key);
  if (
    discovered?.state === "unmatched" &&
    mayBeInLinkFolder(discovered.exePath, link)
  ) {
    backfillTrackedRuntime(file.exeName, game);
    state.removeExeCacheEntry(file.exeName);
  }
  const ambiguous = state.ambiguousMatches.find(
    (match) => match.exeName.toLowerCase() === key,
  );
  if (ambiguous && mayBeInLinkFolder(ambiguous.exePath, link)) {
    state.removeAmbiguousMatch(file.exeName);
  }
  state.setScopedExeLink(link);
  state.addApiRequestLogEntry({
    endpoint: state.settings.apiEndpoint,
    exeName: file.exeName,
    status: "matched",
    detail: `${game.name} (folder ${link.pathPrefix})`,
  });
  logRuntime(
    `match linked ${file.exeName} in ${link.pathPrefix} -> ${game.name}`,
  );
}

/**
 * A database game picked for a generic exe (Game.exe). It stays on this PC:
 * the file name tells nobody else which game it is. A game already linked to
 * another copy of the name keeps its id, so its hours stay together.
 */
export function localDatabaseGame(
  exeName: string,
  exePath: string | null | undefined,
  selection: { igdbId: number; name: string; coverUrl: string },
): Game {
  const state = useAppStore.getState();
  const linked = gamesLinkedToExe(
    exeName,
    state.exeCache,
    state.scopedExeLinks,
  ).find((game) => game.igdbId === selection.igdbId);
  return (
    linked ?? {
      id: localCustomGameId({ exeName, exePath }, customGameId(exeName)),
      igdbId: selection.igdbId,
      name: selection.name,
      coverUrl: selection.coverUrl,
      source: "custom",
    }
  );
}

/**
 * "Wrong game?" on a running Game.exe. Only the folder it runs from changes
 * game, on this PC; the name and every other folder keep theirs. Sessions
 * store no folder, so earlier hours stay where they are; the running session
 * moves to the picked game. Null when no copy of the exe is running.
 */
export function correctRunningGenericExe(
  session: Pick<ActiveSession, "id" | "exeName" | "gameId" | "source">,
  selection: { igdbId: number; name: string; coverUrl: string },
): Game | null {
  const running = runningGenericCopy(session);
  if (!running) return null;
  const game = localDatabaseGame(session.exeName, running.exePath, selection);
  // A launcher's install-folder link stays; the file's own folder is the
  // closer match and wins.
  linkExecutableGame(running, game);
  useAppStore.setState((latest) => ({
    activeSessions: latest.activeSessions.map((active) =>
      active.id === session.id
        ? {
            ...active,
            gameId: game.id,
            igdbId: game.igdbId,
            gameName: game.name,
            coverUrl: game.coverUrl,
            source: game.source,
            communitySuggestionId: undefined,
            communitySuggestionVerified: undefined,
            communitySuggestionStatus: undefined,
            communitySuggestionNote: undefined,
          }
        : active,
    ),
  }));
  logRuntime(`running ${session.exeName} corrected -> ${game.name}`);
  persist();
  void requestProcessScan("after running generic exe corrected");
  return game;
}

/** The running copy of a session's generic exe: the one whose folder link
 *  names the session's game, else any running copy. */
function runningGenericCopy(
  session: Pick<ActiveSession, "exeName" | "gameId">,
): ProcessSnapshot | undefined {
  const state = useAppStore.getState();
  const key = session.exeName.toLowerCase();
  const copies = useProcessScan
    .getState()
    .processes.filter(
      (process) =>
        process.exeName.toLowerCase() === key && genericExeFolder(process),
    );
  return (
    copies.find(
      (process) =>
        resolveScopedLink(process, state.scopedExeLinks)?.gameId ===
        session.gameId,
    ) ?? copies[0]
  );
}

/** Where a running session's Game.exe runs from, so "Not playing" and "Not a
 *  game" ignore that folder only. Null for a unique name. */
export function runningExePath(
  session: Pick<ActiveSession, "exeName" | "gameId">,
) {
  return runningGenericCopy(session)?.exePath ?? null;
}

/**
 * "Different game" or a database search in My Games for a Game.exe game.
 * Every folder link of this game moves to the picked database game, with its
 * sessions and saved hours, on this PC only; other games on the same file
 * name are untouched. Null when the game has no folder link for the exe.
 */
export function applyDatabaseGameToFolderLinks(
  exeName: string,
  owners: readonly { gameId: number; source: GameSource | null }[],
  selection: { igdbId: number; name: string; coverUrl: string },
): Game | null {
  const state = useAppStore.getState();
  const key = exeName.toLowerCase();
  const owned = [...state.scopedExeLinks].filter(
    ([, link]) =>
      link.exeName.toLowerCase() === key &&
      owners.some(
        (owner) => owner.gameId === link.gameId && owner.source === link.source,
      ),
  );
  if (owned.length === 0) return null;
  const game = localDatabaseGame(exeName, owned[0][1].exePath, selection);
  const source = game.source ?? "custom";
  const oldGames = new Map(
    owned.map(([, link]) => [`${link.source}:${link.gameId}`, link]),
  );
  const moves = (session: Pick<Session, "exeName" | "gameId" | "source">) =>
    session.exeName.toLowerCase() === key &&
    oldGames.has(`${session.source ?? "igdb"}:${session.gameId}`);
  const moved = <T extends ActiveSession | Session>(session: T): T =>
    moves(session)
      ? {
          ...session,
          gameId: game.id,
          igdbId: game.igdbId,
          gameName: game.name,
          coverUrl: game.coverUrl,
          source,
          communitySuggestionId: undefined,
          communitySuggestionVerified: undefined,
          communitySuggestionStatus: undefined,
          communitySuggestionNote: undefined,
        }
      : session;
  useAppStore.setState((current) => {
    const scopedExeLinks = new Map(current.scopedExeLinks);
    for (const [linkKey, link] of owned) {
      scopedExeLinks.set(linkKey, {
        ...link,
        gameId: game.id,
        igdbId: game.igdbId,
        gameName: game.name,
        coverUrl: game.coverUrl,
        source,
        identifierSource: undefined,
        pendingCommunityGame: undefined,
        communitySuggestionId: undefined,
        communitySuggestionVerified: undefined,
        communitySuggestionStatus: undefined,
        communitySuggestionNote: undefined,
        shareState: undefined,
      });
    }
    return {
      scopedExeLinks,
      activeSessions: current.activeSessions.map(moved),
      recentSessions: current.recentSessions.map(moved),
    };
  });
  const to = `${source}:${game.id}`;
  for (const from of oldGames.keys()) {
    if (from === to) continue;
    state.rekeyGameSeconds(from, to);
    state.carryAutoDetectedGameKey(from, to);
  }
  logRuntime(`folder links of ${exeName} moved -> ${game.name}`);
  persist();
  void requestProcessScan("after database game applied to folder links");
  return game;
}

/** Discovered's "Search & Add" for a generic exe. */
export function addDatabaseGameLocally(
  exeName: string,
  exePath: string | null | undefined,
  selection: { igdbId: number; name: string; coverUrl: string },
) {
  const game = localDatabaseGame(exeName, exePath, selection);
  clearRejectedGameFile(exeName, game);
  linkExecutableGame({ exeName, exePath }, game);
  persist();
  void requestProcessScan("after database game added locally");
  return game;
}

/** A custom game already named `gameName` on another copy of this generic
 *  exe: a moved or reinstalled game keeps its hours under one id. */
function sameNamedCustomGame(exeName: string, gameName: string) {
  const state = useAppStore.getState();
  const wanted = gameName.trim().toLowerCase();
  const linked = gamesLinkedToExe(
    exeName,
    state.exeCache,
    state.scopedExeLinks,
  ).find(
    (game) => game.source === "custom" && game.name.toLowerCase() === wanted,
  );
  if (linked) return linked;
  // Folder links stay on their PC; after a restore elsewhere the history
  // still knows the game.
  const key = exeName.toLowerCase();
  const played = state.recentSessions.find(
    (session) =>
      session.exeName.toLowerCase() === key &&
      session.source === "custom" &&
      session.gameName?.trim().toLowerCase() === wanted,
  );
  return played
    ? {
        id: played.gameId,
        igdbId: played.igdbId,
        name: played.gameName ?? gameName,
        coverUrl: played.coverUrl ?? "",
        source: "custom" as const,
      }
    : undefined;
}

type StartSessionOptions = {
  startedAt?: string;
  /** Sleep already left out since `startedAt` (an exe from the picker). */
  pausedMs?: number;
  resumedAt?: string;
  emulator?: EmulatorLaunchContext;
  origin: "automatic" | "manual";
  targetPids?: number[];
};

function startSession(
  process: ProcessSnapshot,
  game: Game,
  options: StartSessionOptions,
): ActiveSession | null {
  const sessionKey = activeSessionKey(game.id, game.source, game.igdbId);
  const alreadyRunning = useAppStore
    .getState()
    .activeSessions.some(
      (session) => sessionIdentityKey(session) === sessionKey,
    );
  if (alreadyRunning) {
    verboseRuntime(
      `session already open for ${game.name}; ${process.exeName} joins it`,
    );
    return null;
  }

  logRuntime(`session starting ${game.name} (${process.exeName})`);
  const startedAt = options.startedAt ?? new Date().toISOString();
  const cacheEntry = useAppStore
    .getState()
    .exeCache.get(process.exeName.toLowerCase());
  const session: ActiveSession = {
    id: createSessionId(),
    playthroughId:
      getGameJournal(useAppStore.getState(), {
        gameId: game.id,
        source: game.source,
        igdbId: game.igdbId,
        gameName: game.name,
      }).activePlaythroughId ?? undefined,
    gameId: game.id,
    igdbId: game.igdbId,
    gameName: game.name,
    exeName: process.exeName,
    coverUrl: game.coverUrl,
    source: game.source,
    communitySuggestionId: cacheEntry?.communitySuggestionId,
    communitySuggestionVerified: cacheEntry?.communitySuggestionVerified,
    communitySuggestionStatus: cacheEntry?.communitySuggestionStatus,
    communitySuggestionNote: cacheEntry?.communitySuggestionNote,
    startedAt,
    checkpointedAt: startedAt,
    ...(options.pausedMs ? { pausedMs: options.pausedMs } : {}),
    ...(options.resumedAt ? { resumedAt: options.resumedAt } : {}),
    emulator: options.emulator,
  };
  useAppStore.setState((state) => ({
    activeSessions: [...state.activeSessions, session],
  }));
  if (options.origin === "automatic") {
    const state = useAppStore.getState();
    const resolver = createGameIdentityResolver(
      state.gameMetadata,
      state.exeCache,
      state.libraryImports,
    );
    const firstAutoDetection = state.recordAutomaticDetection(
      autoDetectionKeys(
        {
          gameId: game.id,
          source: game.source,
          igdbId: game.igdbId,
          gameName: game.name,
          coverUrl: game.coverUrl,
        },
        resolver,
      ),
    );
    emitOverlayEvent({
      type: "session-started",
      ...sessionJournalContext(session),
      gameName: game.name,
      coverUrl: coverOverride(state, session) ?? game.coverUrl,
      firstAutoDetection,
      targetPids:
        options.targetPids ??
        (process.pid === undefined ? undefined : [process.pid]),
    });
  }
  return session;
}

export function selectAmbiguousMatch(exeName: string, game: Game) {
  clearRejectedGameFile(exeName, game);
  const state = useAppStore.getState();
  const ambiguous = state.ambiguousMatches.find(
    (match) => match.exeName.toLowerCase() === exeName.toLowerCase(),
  );
  if (!ambiguous) return;

  // The software the server knows for this exe: no sharing needed.
  if (game.kind === "tool") {
    creditAmbiguousTimeToSoftware(ambiguous);
    cacheToolResult(ambiguous.exeName, game);
    logRuntime(
      `ambiguous match selected ${ambiguous.exeName} -> software ${game.name}`,
    );
    persist();
    return;
  }

  linkExecutableGame(ambiguous, game);
  if (
    state.settings.rememberLaunchPaths !== false &&
    isWindowsExecutablePath(ambiguous.exePath) &&
    !isVolatileLaunchPath(ambiguous.exePath)
  ) {
    state.setLaunchTarget({
      exeName: ambiguous.exeName,
      path: ambiguous.exePath,
      owner: { gameId: game.id, source: game.source ?? null },
    });
  }
  state.removeAmbiguousMatch(ambiguous.exeName);
  // The picked game may already be tracked through one of its other
  // executables; then this exe joins that session instead of adding a second.
  const sessionKey = activeSessionKey(game.id, game.source, game.igdbId);
  const active = useAppStore
    .getState()
    .activeSessions.some(
      (session) => sessionIdentityKey(session) === sessionKey,
    );
  if (!active) {
    if (ambiguous.endedAt) {
      addCompletedAmbiguousSession(ambiguous, game);
    } else {
      startSession(
        { exeName: ambiguous.exeName, exePath: ambiguous.exePath },
        game,
        {
          startedAt: ambiguous.detectedAt,
          pausedMs: ambiguous.pausedMs,
          resumedAt: ambiguous.resumedAt,
          origin: "manual",
        },
      );
    }
  }
  logRuntime(`ambiguous match selected ${ambiguous.exeName} -> ${game.name}`);
  persist();
}

function addCompletedAmbiguousSession(
  ambiguous: AmbiguousProcessMatch,
  game: Game,
) {
  const endedAt = ambiguous.endedAt ?? new Date().toISOString();
  const durationSeconds = Math.max(
    1,
    Math.round(
      (Date.parse(endedAt) -
        Date.parse(ambiguous.detectedAt) -
        (ambiguous.pausedMs ?? 0)) /
        1000,
    ),
  );
  useAppStore.getState().addSession({
    id: createSessionId(),
    gameId: game.id,
    igdbId: game.igdbId,
    gameName: game.name,
    coverUrl: game.coverUrl,
    source: game.source,
    exeName: ambiguous.exeName,
    startedAt: ambiguous.detectedAt,
    endedAt,
    durationSeconds,
  });
  logRuntime(
    `ambiguous completed session added ${game.name} durationSeconds=${durationSeconds}`,
  );
}

async function submitIdentifierReport(
  exeName: string,
  gameIdentity?: Pick<IdentifierReportPayload, "gameId" | "gameSource">,
  reason: IdentifierReportPayload["reason"] = "not_a_game",
): Promise<NegativeReportOutcome["report"]> {
  const state = useAppStore.getState();
  if (!state.installUuid) return "skipped";

  const endpoint = `${state.settings.apiEndpoint}/api/community/identifier-reports`;
  try {
    const payload: IdentifierReportPayload = {
      exeName,
      reason,
      installUuid: state.installUuid,
      ...gameIdentity,
    };
    const response = await requestJsonResponse<IdentifierReportResponse>(
      endpoint,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        timeoutMs: API_REQUEST_TIMEOUT_MS,
        body: JSON.stringify(payload),
      },
    );
    if (!response.ok) {
      throw responseError(response);
    }
    const result = response.data;
    state.addApiRequestLogEntry({
      endpoint,
      exeName,
      status: "unmatched",
      detail: `Negative match report ${result.status}`,
    });
    return result.status;
  } catch (error) {
    state.addApiRequestLogEntry({
      endpoint,
      exeName,
      status: "error",
      detail: formatError(error),
    });
    logRuntime(
      `negative match report failed ${exeName}: ${formatError(error)}`,
    );
    return "failed";
  }
}

export async function reportNegativeMatch(
  exeName: string,
  /** Where the reported copies run from; Game.exe is ignored per folder. */
  exePaths: readonly (string | null | undefined)[] = [],
): Promise<NegativeReportOutcome> {
  const key = exeName.toLowerCase();
  const state = useAppStore.getState();
  const existing = state.exeCache.get(key);
  const existingSource =
    existing?.state === "matched" ? (existing.source ?? "igdb") : undefined;
  const gameIdentity =
    existing?.state === "matched" &&
    existing.gameId !== undefined &&
    (existingSource === "igdb" || existingSource === "community")
      ? { gameId: existing.gameId, gameSource: existingSource }
      : undefined;

  const localOutcome = await ignoreProcessLocally(exeName, exePaths);
  // Game.exe names no game for anyone else: it is never reported.
  const report = isGenericExeName(exeName)
    ? "skipped"
    : await submitIdentifierReport(exeName, gameIdentity);
  void requestProcessScan("after negative match report");
  logRuntime(`negative match handled ${exeName}`);
  return { ...localOutcome, report };
}

function applyLocalNameIgnore(exeName: string) {
  const key = exeName.toLowerCase();
  const state = useAppStore.getState();
  // The in-app block is synchronous and is deliberately kept even when the
  // user-ignore file update succeeds. It prevents a running process from
  // racing the async IPC call and being matched again on the next scan.
  state.toggleBlacklist(exeName, true);
  // A timer only borrows the file name; no copy of the file runs for it.
  for (const session of state.activeSessions.filter(
    (candidate) =>
      candidate.exeName.toLowerCase() === key &&
      !candidate.timer &&
      !candidate.console,
  )) {
    removeActiveSession(session);
  }
  state.removeExeCacheEntry(exeName);
  state.removeLaunchTarget(exeName);
  state.removeAmbiguousMatch(exeName);
}

async function ignoreProcessLocally(
  exeName: string,
  exePaths: readonly (string | null | undefined)[] = [],
): Promise<LocalProcessIgnoreOutcome> {
  const folderOutcome = ignoreExeFoldersLocally(exeName, exePaths);
  if (folderOutcome) return folderOutcome;
  const key = exeName.toLowerCase();
  applyLocalNameIgnore(exeName);
  persist();

  let ignoreFileUpdated = false;
  try {
    await setUserIgnoredProcess(exeName, true);
    ignoreFileUpdated = true;
  } catch (error) {
    logRuntime(
      `local process ignore-file update failed ${exeName}: ${formatError(error)}`,
    );
  }
  return {
    localBlockApplied: useAppStore.getState().blacklist.has(key),
    ignoreFileUpdated,
  };
}

/**
 * Ignores one folder's copy of a generic exe (Game.exe) on this PC. That
 * folder's link, running session, picker and Discovered entry go; every other
 * folder with the same file name keeps being tracked. Null for a unique name,
 * or when no folder is known (the whole name is ignored then, as before).
 */
function ignoreExeFoldersLocally(
  exeName: string,
  exePaths: readonly (string | null | undefined)[],
  options: { persistChanges?: boolean } = {},
): LocalProcessIgnoreOutcome | null {
  const folders = [
    ...new Set(
      exePaths.flatMap((exePath) => {
        const folder = genericExeFolder({ exeName, exePath });
        return folder ? [folder] : [];
      }),
    ),
  ];
  if (folders.length === 0) return null;
  const key = exeName.toLowerCase();
  const ignoredAt = new Date().toISOString();
  for (const folder of folders) {
    const state = useAppStore.getState();
    state.setIgnoredExeFolder({ exeName, pathPrefix: folder, ignoredAt });
    for (const [linkKey, link] of state.scopedExeLinks) {
      if (
        link.exeName.toLowerCase() !== key ||
        !isInFolder(link.pathPrefix, folder)
      ) {
        continue;
      }
      for (const session of state.activeSessions.filter(
        (active) =>
          active.exeName.toLowerCase() === key &&
          !active.timer &&
          !active.console &&
          active.gameId === link.gameId &&
          (active.source ?? "igdb") === link.source,
      )) {
        removeActiveSession(session);
      }
      state.removeScopedExeLink(linkKey);
    }
    const discovered = state.exeCache.get(key);
    if (
      discovered?.state === "unmatched" &&
      isInFolder(discovered.exePath, folder)
    ) {
      state.removeExeCacheEntry(exeName);
    }
    const ambiguous = state.ambiguousMatches.find(
      (match) => match.exeName.toLowerCase() === key,
    );
    if (ambiguous && isInFolder(ambiguous.exePath, folder)) {
      state.removeAmbiguousMatch(exeName);
    }
    const target = state.launchTargets.get(key);
    if (target && isInFolder(target.path, folder)) {
      state.removeLaunchTarget(exeName);
    }
  }
  if (options.persistChanges !== false) persist();
  logRuntime(`process ignored in folder ${exeName}: ${folders.join(", ")}`);
  return {
    localBlockApplied: true,
    ignoreFileUpdated: true,
    folder: folders[0],
  };
}

/** Undoes ignoring one folder's Game.exe. */
export function restoreIgnoredExeFolder(key: string) {
  const entry = useAppStore.getState().ignoredExeFolders.get(key);
  useAppStore.getState().removeIgnoredExeFolder(key);
  persist();
  if (entry) restoreDismissedWatchFolders(entry.exeName, entry.pathPrefix);
  void requestProcessScan("after ignored folder restored");
}

/**
 * Restore in Settings → Watch folders: the folder's file is tracked again,
 * whether its name or, for Game.exe, only this folder was ignored.
 */
export async function restoreDismissedWatchFolder(
  folderPath: string,
  exeName: string,
) {
  restoreDismissedFolder(folderPath);
  const state = useAppStore.getState();
  const key = exeName.toLowerCase();
  for (const [folderKey, entry] of state.ignoredExeFolders) {
    if (
      entry.exeName.toLowerCase() === key &&
      isInsideFolder(entry.pathPrefix, folderPath)
    ) {
      state.removeIgnoredExeFolder(folderKey);
    }
  }
  if (state.blacklist.has(key)) state.toggleBlacklist(exeName, false);
  persist();
  try {
    await setUserIgnoredProcess(exeName, false);
  } finally {
    void scanWatchFolders("folder restored");
  }
}

/**
 * A watched game folder dismissed by ignoring its file comes back once that
 * file is no longer ignored there. `exeFolder` limits it to the game folder
 * holding that folder's Game.exe.
 */
function restoreDismissedWatchFolders(exeName: string, exeFolder?: string) {
  const state = useAppStore.getState();
  const key = exeName.toLowerCase();
  if (state.userIgnoredProcesses.has(key)) return;
  const restored = readWatchFolders().dismissed.filter(
    (item) =>
      item.exeName.toLowerCase() === key &&
      (!exeFolder || isInsideFolder(exeFolder, item.folderPath)) &&
      ![...state.ignoredExeFolders.values()].some(
        (ignored) =>
          ignored.exeName.toLowerCase() === key &&
          isInsideFolder(ignored.pathPrefix, item.folderPath),
      ),
  );
  for (const item of restored) restoreDismissedFolder(item.folderPath);
  if (restored.length > 0) void scanWatchFolders("ignored file restored");
}

export async function ignoreDiscoveredProcess(
  exeName: string,
  exePath?: string | null,
): Promise<IgnoredProcessSuggestionOutcome> {
  if (
    useAppStore.getState().settings.autoShareIgnoredProcesses &&
    // Game.exe names no app for anyone else: it is never suggested.
    !isGenericExeName(exeName)
  ) {
    return suggestIgnoredProcess(exeName);
  }

  const local = await ignoreProcessLocally(exeName, [exePath]);
  void requestProcessScan("after process ignored");
  logRuntime(`process ignored locally ${exeName}`);
  return { ...local, suggestion: { kind: "disabled" } };
}

export async function ignoreDiscoveredProcesses(
  items: readonly BulkIgnoreDiscoveredItem[],
): Promise<BulkIgnoreDiscoveredOutcome> {
  const uniqueItems = [
    ...new Map(
      items
        .filter((item) => item.exeName.trim().length > 0)
        .map((item) => [item.exeName.toLowerCase(), item]),
    ).values(),
  ];
  if (uniqueItems.length === 0) {
    return {
      ignoredCount: 0,
      folderIgnoredCount: 0,
      ignoreFileUpdated: true,
      suggestedCount: 0,
      undo: { exeNames: [], folderKeys: [], restoredCacheEntries: [] },
    };
  }

  const initialState = useAppStore.getState();
  const canSuggest =
    initialState.settings.autoShareIgnoredProcesses &&
    !isOfflineStatus(initialState.backendHealth.status) &&
    Boolean(initialState.installUuid);
  const installUuid = initialState.installUuid;
  const ambiguousKeys = new Set(
    initialState.ambiguousMatches.map((match) => match.exeName.toLowerCase()),
  );

  const restoredCacheEntries: ExeCacheEntry[] = [];
  const suggestCandidates: string[] = [];
  const nameIgnoredExes: string[] = [];
  const folderKeys: string[] = [];

  for (const item of uniqueItems) {
    const key = item.exeName.toLowerCase();
    const cached = initialState.exeCache.get(key);
    if (cached?.state === "unmatched") {
      restoredCacheEntries.push(cached);
    }
    if (
      canSuggest &&
      !isGenericExeName(item.exeName) &&
      cached?.state !== "matched" &&
      !ambiguousKeys.has(key)
    ) {
      suggestCandidates.push(item.exeName);
    }

    const folderOutcome = ignoreExeFoldersLocally(
      item.exeName,
      [item.exePath],
      { persistChanges: false },
    );
    if (folderOutcome?.folder) {
      const folderKey = scopedExeLinkKey(item.exeName, folderOutcome.folder);
      if (folderKey) folderKeys.push(folderKey);
      continue;
    }

    applyLocalNameIgnore(item.exeName);
    nameIgnoredExes.push(item.exeName);
  }

  persist();

  let ignoreFileUpdated = true;
  if (nameIgnoredExes.length > 0) {
    try {
      await setUserIgnoredProcesses(nameIgnoredExes, true);
    } catch (error) {
      ignoreFileUpdated = false;
      logRuntime(
        `bulk process ignore-file update failed (${nameIgnoredExes.length}): ${formatError(error)}`,
      );
    }
  } else if (folderKeys.length > 0) {
    void requestProcessScan("after processes ignored");
  }

  let suggestedCount = 0;
  if (suggestCandidates.length > 0 && installUuid) {
    const concurrency = 4;
    let nextIndex = 0;
    const workers = Array.from(
      { length: Math.min(concurrency, suggestCandidates.length) },
      async () => {
        while (nextIndex < suggestCandidates.length) {
          const exeName = suggestCandidates[nextIndex++];
          const result = await submitIgnoredProcessReport(exeName, installUuid);
          if (result.kind === "suggested") suggestedCount++;
        }
      },
    );
    await Promise.all(workers);
  }

  logRuntime(
    `bulk processes ignored count=${nameIgnoredExes.length + folderKeys.length} folders=${folderKeys.length} suggested=${suggestedCount}`,
  );

  return {
    ignoredCount: nameIgnoredExes.length + folderKeys.length,
    folderIgnoredCount: folderKeys.length,
    ignoreFileUpdated,
    suggestedCount,
    undo: {
      exeNames: nameIgnoredExes,
      folderKeys,
      restoredCacheEntries,
    },
  };
}

export async function restoreIgnoredDiscoveredProcesses(
  undo: BulkIgnoreDiscoveredUndoData,
) {
  if (undo.exeNames.length > 0) {
    await setUserIgnoredProcesses(undo.exeNames, false, { scan: false });
  }
  const state = useAppStore.getState();
  for (const exeName of undo.exeNames) {
    if (state.blacklist.has(exeName.toLowerCase())) {
      state.toggleBlacklist(exeName, false);
    }
  }
  for (const folderKey of undo.folderKeys) {
    const entry = useAppStore.getState().ignoredExeFolders.get(folderKey);
    useAppStore.getState().removeIgnoredExeFolder(folderKey);
    if (entry) restoreDismissedWatchFolders(entry.exeName, entry.pathPrefix);
  }
  for (const entry of undo.restoredCacheEntries) {
    if (!useAppStore.getState().exeCache.has(entry.exeName.toLowerCase())) {
      useAppStore.getState().setExeCacheEntry(entry);
    }
  }
  persist();
  void requestProcessScan("after bulk ignore undone");
}

export function suggestIgnoredProcess(
  exeName: string,
): Promise<IgnoredProcessSuggestionOutcome> {
  const key = exeName.toLowerCase();
  const existing = ignoredProcessSuggestionRequests.get(key);
  if (existing) return existing;
  const request = runIgnoredProcessSuggestion(exeName, key).finally(() => {
    ignoredProcessSuggestionRequests.delete(key);
  });
  ignoredProcessSuggestionRequests.set(key, request);
  return request;
}

async function runIgnoredProcessSuggestion(
  exeName: string,
  key: string,
): Promise<IgnoredProcessSuggestionOutcome> {
  const state = useAppStore.getState();
  const cached = state.exeCache.get(key);
  const hasPicker = state.ambiguousMatches.some(
    (match) => match.exeName.toLowerCase() === key,
  );
  const blocked: IgnoredProcessSuggestionResult | null =
    cached?.state === "matched"
      ? { kind: "not_eligible", reason: "matched_game" }
      : hasPicker
        ? { kind: "not_eligible", reason: "ambiguous_picker" }
        : isOfflineStatus(state.backendHealth.status)
          ? { kind: "skipped", reason: "offline" }
          : !state.installUuid
            ? { kind: "skipped", reason: "no_install_uuid" }
            : null;

  const local = await ignoreProcessLocally(exeName);
  void requestProcessScan("after ignored process suggestion");
  const suggestion =
    blocked ??
    (await submitIgnoredProcessReport(exeName, state.installUuid as string));
  logRuntime(
    `ignored process suggestion handled ${exeName} result=${suggestion.kind}`,
  );
  return { ...local, suggestion };
}

async function submitIgnoredProcessReport(
  exeName: string,
  installUuid: string,
): Promise<IgnoredProcessSuggestionResult> {
  const state = useAppStore.getState();
  const endpoint = `${state.settings.apiEndpoint}/api/community/ignored-processes`;
  try {
    const payload: IgnoredProcessReportPayload = {
      exeName,
      platform: currentPlatform(),
      installUuid,
    };
    const response = await requestJsonResponse<IgnoredProcessReportResponse>(
      endpoint,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        timeoutMs: API_REQUEST_TIMEOUT_MS,
        body: JSON.stringify(payload),
      },
    );
    if (!response.ok) {
      throw responseError(response);
    }
    const result = response.data;
    state.addApiRequestLogEntry({
      endpoint,
      exeName,
      status: "unmatched",
      detail: `Ignored process suggestion ${result.status}`,
    });
    return {
      kind: "suggested",
      status: result.status,
    };
  } catch (error) {
    state.addApiRequestLogEntry({
      endpoint,
      exeName,
      status: "error",
      detail: formatError(error),
    });
    logRuntime(
      `ignored process suggestion failed ${exeName}: ${formatError(error)}`,
    );
    return { kind: "failed" };
  }
}

export async function dismissAmbiguousMatch(exeName: string) {
  const ambiguous = useAppStore
    .getState()
    .ambiguousMatches.find(
      (match) => match.exeName.toLowerCase() === exeName.toLowerCase(),
    );
  const outcome = await ignoreProcessLocally(exeName, [ambiguous?.exePath]);
  void requestProcessScan("after ambiguous match dismissed");
  logRuntime(`ambiguous match dismissed and ignored locally ${exeName}`);
  return outcome;
}

// "Not sure, just ignore it" on a tracked session: the user is unsure
// what the file is, so it is only ignored here and never reported.
export async function ignoreTrackedProcessLocally(
  exeName: string,
  exePath?: string | null,
) {
  const outcome = await ignoreProcessLocally(exeName, [exePath]);
  void requestProcessScan("after tracked process ignored");
  logRuntime(`tracked process ignored locally ${exeName}`);
  return outcome;
}

type SessionEndReason =
  | "process-ended"
  | "recovered-checkpoint"
  | "settings-change"
  | "route-change"
  | "timer-stopped"
  | "closed-in-app"
  | "console-ended";

async function endSession(
  session: ActiveSession,
  endedAtOverride?: string,
  reason: SessionEndReason = "process-ended",
) {
  session =
    useAppStore.getState().activeSessions.find((s) => s.id === session.id) ??
    session;
  if (
    session.playthroughId &&
    !getGameJournal(useAppStore.getState(), session).playthroughs.some(
      (p) => p.id === session.playthroughId,
    )
  )
    session = { ...session, playthroughId: undefined };
  logRuntime(`session ending ${session.gameName} (${session.exeName})`);
  const endedAt = endedAtOverride ?? new Date().toISOString();
  // Paused time is not played time; a pause still open ends here too.
  const durationSeconds = Math.max(
    1,
    Math.round(playedMs(session, Date.parse(endedAt)) / 1000),
  );
  useAppStore.getState().addSession({
    id: session.id,
    playthroughId: session.playthroughId,
    gameId: session.gameId,
    igdbId: session.igdbId,
    gameName: session.gameName,
    coverUrl: session.coverUrl,
    source: session.source,
    communitySuggestionId: session.communitySuggestionId,
    communitySuggestionVerified: session.communitySuggestionVerified,
    communitySuggestionStatus: session.communitySuggestionStatus,
    communitySuggestionNote: session.communitySuggestionNote,
    exeName: session.exeName,
    startedAt: session.startedAt,
    endedAt,
    durationSeconds,
    origin: session.timer
      ? "manual"
      : session.console
        ? "playstation"
        : undefined,
    ...(session.console ? { console: session.console } : {}),
    emulator: session.emulator,
    note: session.note,
    ...(session.counts ? { counts: session.counts } : {}),
  });
  removeActiveSession(session);
  const freshMilestones = evaluateAndStoreMilestones();
  // Every end of play: a game that exited, was closed from My Games or ended
  // while PlayCounter was closed, a timer for play on a console, and a PS5 or
  // PS4 game Sony no longer shows running.
  if (
    reason === "process-ended" ||
    reason === "closed-in-app" ||
    reason === "recovered-checkpoint" ||
    reason === "timer-stopped" ||
    reason === "console-ended"
  ) {
    schedulePostGameAchievementRefresh(session);
  }
  if (reason === "process-ended") {
    const top = pickTopMilestone(freshMilestones);
    emitOverlayEvent({
      type: "session-ended",
      sessionId: session.id,
      ...sessionJournalContext(session),
      gameName: session.gameName,
      coverUrl:
        coverOverride(useAppStore.getState(), session) ?? session.coverUrl,
      durationSeconds,
      totalSeconds: currentGameTotalSeconds(session),
      milestoneTitle: top?.title,
      milestoneMetric: top ? milestoneMetricLabel(top.id) : undefined,
      milestoneGameScoped:
        top !== null && parseMilestoneId(top.id)?.category === "game",
    });
  }
  logRuntime(
    `session ended ${session.gameName} durationSeconds=${durationSeconds}`,
  );
}

function sessionJournalContext(session: ActiveSession) {
  const state = useAppStore.getState();
  const journal = getGameJournal(state, session);
  return {
    playthroughName: playthroughName(journal, session.playthroughId ?? null),
    note:
      state.settings.overlayGameNotes === true
        ? journalNote(journal, session.playthroughId ?? null).slice(0, 180)
        : undefined,
  };
}

function scheduleBackendHealthChecks() {
  if (backendHealthTimer) window.clearInterval(backendHealthTimer);
  backendHealthTimer = undefined;
  window.setTimeout(() => void checkBackendHealth(), 1_000);
  backendHealthTimer = window.setInterval(
    () => void checkBackendHealth(),
    BACKEND_HEALTH_INTERVAL_MS,
  );
  logRuntime("backend health checks scheduled");
}

export async function checkBackendHealth() {
  const state = useAppStore.getState();
  const endpoint = state.settings.apiEndpoint.replace(/\/+$/, "");
  if (
    state.backendHealth.status === "offline" ||
    state.backendHealth.status === "reconnecting"
  ) {
    setBackendHealth("reconnecting", "Checking backend connection");
  }

  try {
    const response = await requestJsonResponse<{ ok?: boolean }>(
      `${endpoint}/health`,
      {
        cache: "no-store",
        timeoutMs: BACKEND_HEALTH_TIMEOUT_MS,
        rateLimitScope: "endpoint",
      },
    );
    // Throttling is not a loss of connectivity. Preserve the current health
    // state until the next scheduled check instead of triggering reconnects.
    if (response.status === 429) {
      state.setBackendHealth(state.backendHealth);
      return;
    }
    if (!response.ok) {
      throw responseError(response);
    }

    const body = response.data;
    // i18n-exempt: diagnostic detail of the backend health check.
    if (body.ok !== true) throw new Error("Health check returned not ok");

    setBackendHealth("online", "Backend health check passed");
    await sendInstallPresenceIfDue();
  } catch (error) {
    const detail =
      error instanceof DOMException &&
      (error.name === "AbortError" || error.name === "TimeoutError")
        ? t("Health check timed out")
        : formatError(error);
    setBackendHealth("offline", detail);
  }
}

async function sendInstallPresenceIfDue() {
  if (installPresencePingInFlight) return installPresencePingInFlight;

  installPresencePingInFlight = (async () => {
    const state = useAppStore.getState();
    const rawVersion = await getVersion().catch(() => null);
    const appVersion =
      typeof rawVersion === "string"
        ? formatReportedAppVersion(rawVersion, await readInstallSource())
        : null;
    const marker = await reportInstallPresence({
      installUuid: state.installUuid,
      apiEndpoint: state.settings.apiEndpoint,
      appVersion,
      marker: state.installPresenceMarker,
      request: async (endpoint, payload) => {
        const response = await requestWithTimeout(
          `${endpoint}/api/install-presence`,
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(payload satisfies InstallPresencePayload),
            timeoutMs: API_REQUEST_TIMEOUT_MS,
          },
          (response) => ({ ok: response.ok, status: response.status }),
        );
        return response;
      },
    });
    if (marker && marker !== state.installPresenceMarker) {
      useAppStore.getState().setInstallPresenceMarker(marker);
      logRuntime(`install presence marker updated kind=${marker.kind}`);
    }
  })();

  try {
    await installPresencePingInFlight;
  } finally {
    installPresencePingInFlight = undefined;
  }
}

// The failed match lookup shown as the runtime error, so it can go away once
// the server answers again.
let matchLookupError: string | null = null;

function setBackendHealth(
  status: "checking" | "online" | "offline" | "reconnecting",
  detail: string,
) {
  const state = useAppStore.getState();
  const previousStatus = state.backendHealth.status;
  state.setBackendHealth({
    status,
    detail,
    checkedAt: new Date().toISOString(),
  });

  if (previousStatus !== status) {
    logRuntime(`backend health ${status}: ${detail}`);
  }

  // Compared as a whole: the text is in the app's language.
  if (
    status === "online" &&
    matchLookupError !== null &&
    state.runtimeError === matchLookupError
  ) {
    state.setRuntimeError(null);
  }
}

// Time the PC slept is not played (sleepGap.ts). The scan clock starting and
// every scan request are its ticks: the polling, and also a scan that runs
// before the polling after the PC woke up.
function skipTimeAsleep() {
  const gap = noticeSleep(Date.now());
  if (!gap) return;
  logRuntime(
    `pc slept from ${new Date(gap.fromMs).toISOString()} to ${new Date(gap.toMs).toISOString()}; not counted`,
  );
  useAppStore.setState((state) => {
    const exeCache = new Map(state.exeCache);
    for (const [key, entry] of exeCache) {
      if (entry.runningSince) exeCache.set(key, skipSleepInStretch(entry, gap));
    }
    return {
      activeSessions: state.activeSessions.map((session) =>
        skipSleepInSession(session, gap),
      ),
      ambiguousMatches: state.ambiguousMatches.map((ambiguous) =>
        skipSleepInPicker(ambiguous, gap),
      ),
      emulatorObservations: state.emulatorObservations.map((observation) =>
        observation.kind === "content"
          ? skipSleepInStretch(observation, gap)
          : observation,
      ),
      exeCache,
    };
  });
  persist();
}

function scheduleProcessPolling(intervalSeconds: number) {
  skipTimeAsleep();
  if (processTimer) window.clearInterval(processTimer);
  processTimer = undefined;
  processTimer = window.setInterval(
    () => {
      void requestProcessScan("polling");
    },
    Math.max(2, intervalSeconds) * 1000,
  );
  logRuntime(`process polling intervalSeconds=${intervalSeconds}`);
}

export function persist() {
  if (isPersistenceSuspended()) return;
  let state = useAppStore.getState();
  const reconciled = reconcileSessionPlaythroughs(state);
  if (
    reconciled.activeSessions !== state.activeSessions ||
    reconciled.recentSessions !== state.recentSessions
  ) {
    useAppStore.setState(reconciled);
    state = useAppStore.getState();
  }
  const result = persistAppState(persistableState(state));
  if (result.status === "suspended") return;
  if (result.status !== "failed") {
    applyPersistedProjection(result);
  }
  if (result.status === "trimmed") {
    const oldest = result.removed.at(-1)?.startedAt;
    if (result.removed.length > 0) {
      logRuntime(
        `storage quota reached; removed ${result.removed.length} oldest sessions`,
      );
      state.addToast({
        tone: "error",
        title: t("History storage was full"),
        detail: oldest
          ? t(
              "{{count}} oldest sessions, ending around {{date}}, were archived so new data could be saved.",
              {
                count: result.removed.length,
                date: formatNumericDate(oldest),
              },
            )
          : t(
              "{{count}} oldest sessions were archived so new data could be saved.",
              { count: result.removed.length },
            ),
      });
    }
  } else if (result.status === "failed") {
    logRuntime("local persistence failed after retry");
    state.addToast({
      tone: "error",
      title: t("Changes could not be saved"),
      detail: t(
        "Local storage is unavailable or full. Your in-memory history was kept.",
      ),
    });
  }
  verboseRuntime(
    `persisted state cache=${state.exeCache.size}, sessions=${state.recentSessions.length}, blacklist=${state.blacklist.size}`,
  );
}

export function recheckUnmatched() {
  const state = useAppStore.getState();
  const previousSize = state.exeCache.size;
  const exeCache = new Map(
    [...state.exeCache].filter(([, entry]) => entry.state !== "unmatched"),
  );
  useAppStore.setState({ exeCache });
  logRuntime(
    `unmatched cache recheck requested removed=${previousSize - exeCache.size}`,
  );
  persist();
  void requestProcessScan("after unmatched recheck");
}

async function recheckPendingCommunityApprovals(reason: string) {
  const entries = [...useAppStore.getState().exeCache.values()];
  const pendingProcesses = entries
    .filter(
      (entry) => entry.state === "unmatched" && entry.pendingCommunityGame,
    )
    .map((entry) => ({ exeName: entry.exeName, exePath: null }));

  // Custom games with a not-yet-verified suggestion otherwise only re-check
  // while their exe is running; without this an approval that happened while
  // the game wasn't played would never be applied. Routed through the upgrade
  // check because resolveProcesses would overwrite the custom entry.
  const pendingCustomProcesses = entries
    .filter(
      (entry) =>
        entry.state === "matched" &&
        entry.source === "custom" &&
        entry.communitySuggestionId &&
        !entry.communitySuggestionVerified,
    )
    .map((entry) => ({ exeName: entry.exeName, exePath: null }));

  if (pendingProcesses.length === 0 && pendingCustomProcesses.length === 0) {
    return;
  }

  logRuntime(
    `pending community approval recheck ${reason} unmatched=${pendingProcesses.length}, custom=${pendingCustomProcesses.length}`,
  );
  if (pendingProcesses.length > 0) {
    await resolveProcesses(pendingProcesses, {
      forceQueryKeys: new Set(
        pendingProcesses.map((process) => processCacheKey(process)),
      ),
    });
  }
  if (pendingCustomProcesses.length > 0) {
    await checkCommunityUpgrades(pendingCustomProcesses);
  }
  persist();
}

/**
 * The file names the admin panel marks "Per folder", asked once at every start
 * (docs/per-folder-list-plan.md). The list saved at the last start counts
 * until the answer comes, and a failed request keeps it. A name new on the
 * list moves old name links to their folders, as hydrate() does on every
 * start; a game running now keeps its name link until the next start.
 */
export async function refreshPerFolderFiles(reason: string) {
  const state = useAppStore.getState();
  if (
    state.backendHealth.status === "offline" ||
    state.backendHealth.status === "reconnecting"
  ) {
    verboseRuntime(`per-folder list ${reason} skipped while offline`);
    return;
  }
  try {
    const response = await requestJsonResponse<PerFolderFilesResponse>(
      `${state.settings.apiEndpoint.replace(/\/+$/, "")}/api/identifiers/per-folder`,
      { timeoutMs: API_REQUEST_TIMEOUT_MS },
    );
    if (!response.ok) throw responseError(response);
    if (!Array.isArray(response.data?.files)) {
      logRuntime(`per-folder list ${reason} ignored: no file list`);
      return;
    }
    const added = setPerFolderFiles(response.data.files);
    if (added.length === 0) return;
    logRuntime(`per-folder list ${reason}: new ${added.join(", ")}`);
    const current = useAppStore.getState();
    const exeCache = new Map(current.exeCache);
    const scopedExeLinks = new Map(current.scopedExeLinks);
    if (
      moveGenericNameLinksToFolders(
        exeCache,
        scopedExeLinks,
        current.launchTargets,
        current.activeSessions,
      )
    ) {
      useAppStore.setState({ exeCache, scopedExeLinks });
      persist();
    }
    await requestProcessScan("per-folder list changed");
  } catch (error) {
    verboseRuntime(`per-folder list ${reason} failed: ${formatError(error)}`);
  }
}

export async function pollContributions(
  reason: string,
  options: { suppressNotifications?: boolean } = {},
) {
  const state = useAppStore.getState();
  const suppressNotifications =
    options.suppressNotifications ||
    state.suppressContributionNotificationsOnce;
  const installUuid = state.installUuid;
  if (!installUuid) return;
  if (
    state.backendHealth.status === "offline" ||
    state.backendHealth.status === "reconnecting"
  ) {
    verboseRuntime(`contributions poll ${reason} skipped while offline`);
    return;
  }

  try {
    const pollStartedAt = Date.now();
    // Signed in: the account's contributions, those of all its PCs
    // (docs/account-facts-plan.md). Otherwise this install's.
    const body =
      (await fetchAccountContributions()) ??
      (await (async () => {
        const params = new URLSearchParams({ installUuid });
        const response = await requestJsonResponse<ContributionsResponse>(
          `${state.settings.apiEndpoint}/api/community/contributions?${params}`,
          { timeoutMs: API_REQUEST_TIMEOUT_MS },
        );
        if (!response.ok) throw responseError(response);
        return response.data;
      })());
    const previous = useAppStore.getState().seenContributionStatus;
    const arrived: AppNotification[] = [];
    const seenContributionStatus = { ...previous };
    for (const contribution of body.items) {
      const key = contributionKey(contribution);
      const previousStatus =
        previous[key] ??
        contribution.mergedFromGameIds
          ?.map(
            (gameId) => previous[contributionKey({ ...contribution, gameId })],
          )
          .find((status) => status !== undefined);
      // Another PC's contribution: only a change this PC saw coming, never
      // what that PC did before this one joined the account.
      if (
        (previousStatus !== undefined || !contribution.elsewhere) &&
        shouldNotifyContributionTransition(previousStatus, contribution.status)
      ) {
        const notification = contributionNotification(contribution);
        if (notification) arrived.push(notification);
      }
      seenContributionStatus[key] = contribution.status;
    }
    const emulator = body.emulator;
    if (emulator) {
      for (const contribution of emulator.items) {
        const key = emulatorContributionKey(contribution);
        if (
          (previous[key] !== undefined || !contribution.elsewhere) &&
          shouldNotifyContributionTransition(previous[key], contribution.status)
        ) {
          const notification = emulatorContributionNotification(
            contribution,
            adapterFor(contribution.emulatorId)?.label ??
              contribution.emulatorId,
          );
          if (notification) arrived.push(notification);
        }
        seenContributionStatus[key] = contribution.status;
      }
    }

    const delivered = suppressNotifications ? [] : arrived;
    useAppStore.setState((current) => {
      let localLinks = applyContributionMarkers(
        {
          exeCache: current.exeCache,
          scopedExeLinks: current.scopedExeLinks,
        },
        body.items,
      );
      for (const [identityKey, guard] of communitySuggestionCancelGuard) {
        const exeKey = guard.exeName.toLowerCase();
        const stillPending = body.items.some(
          (item) =>
            item.value.toLowerCase() === exeKey &&
            item.gameId === guard.gameId &&
            item.status === "pending",
        );
        if (!stillPending) {
          communitySuggestionCancelGuard.delete(identityKey);
          continue;
        }

        const entry = findLocalLink(
          guard.ref,
          localLinks.exeCache,
          localLinks.scopedExeLinks,
        );
        if (
          entry?.source === "custom" &&
          entry.communitySuggestionId === guard.gameId
        ) {
          localLinks = writeLocalLink(localLinks, guard.ref, {
            pendingCommunityGame: undefined,
            communitySuggestionId: undefined,
            communitySuggestionVerified: undefined,
            communitySuggestionStatus: undefined,
            communitySuggestionNote: undefined,
          });
        }
      }
      const updateSession = <T extends ActiveSession | Session>(
        session: T,
      ): T => {
        const contribution = body.items.find(
          (item) =>
            item.value.toLowerCase() === session.exeName.toLowerCase() &&
            item.gameId === session.communitySuggestionId,
        );
        if (!contribution) {
          return session;
        }
        return {
          ...session,
          communitySuggestionVerified: contribution.status === "verified",
          communitySuggestionStatus: contribution.status,
          communitySuggestionNote: contribution.reviewNote,
        };
      };
      const notifications = [...delivered, ...current.notifications].filter(
        (notification, index, all) =>
          all.findIndex((candidate) => candidate.id === notification.id) ===
          index,
      );
      let emulatorMappings = current.emulatorMappings;
      if (emulator) {
        emulatorMappings = new Map(current.emulatorMappings);
        const serverItems = new Map(
          emulator.items.map((item) => [emulatorContributionKey(item), item]),
        );
        for (const [key, mapping] of emulatorMappings) {
          const share =
            mapping.share?.gameId === mapping.gameId
              ? mapping.share
              : undefined;
          const serverKey =
            mapping.gameId === undefined
              ? null
              : emulatorContributionKey({
                  emulatorId: mapping.emulatorId,
                  contentKind: mapping.contentKind,
                  contentValue: mapping.contentValue,
                  gameId: mapping.gameId,
                });
          const contribution = serverKey
            ? serverItems.get(serverKey)
            : undefined;
          if (contribution) {
            emulatorMappings.set(key, {
              ...mapping,
              share: {
                status: contribution.status,
                gameId: contribution.gameId,
                submittedAt: share?.submittedAt ?? contribution.createdAt,
              },
            });
          } else if (
            share &&
            share.status !== "already_curated" &&
            Date.parse(share.submittedAt) < pollStartedAt
          ) {
            emulatorMappings.set(key, { ...mapping, share: undefined });
          }
        }
      }
      return {
        ...localLinks,
        exeCache: applyToolContributions(localLinks.exeCache, body.items),
        activeSessions: current.activeSessions.map(updateSession),
        recentSessions: current.recentSessions.map(updateSession),
        emulatorMappings,
        seenContributionStatus: {
          ...current.seenContributionStatus,
          ...seenContributionStatus,
        },
        contributionCounts: body.counts,
        emulatorContributionCounts: emulator
          ? emulator.counts
          : current.emulatorContributionCounts,
        notifications: notifications.slice(0, 100),
        suppressContributionNotificationsOnce: false,
      };
    });

    for (const notification of delivered) {
      useAppStore.getState().addToast({
        tone: notification.kind === "suggestion-verified" ? "success" : "info",
        emoji: notificationEmoji(notification.kind),
        title: notification.title,
        detail: notification.body,
      });
    }
    evaluateAndStoreMilestones({
      verifiedContributionsAuthoritative: true,
      emulatorContributionsAuthoritative: Boolean(emulator),
      suppressNotifications,
    });
    logRuntime(
      `contributions poll ${reason} items=${body.items.length} emulator=${emulator?.items.length ?? "unknown"}`,
    );
  } catch (error) {
    verboseRuntime(
      `contributions poll ${reason} failed: ${formatError(error)}`,
    );
  }
}

export function evaluateAndStoreMilestones(
  options: {
    now?: Date;
    verifiedContributionsAuthoritative?: boolean;
    emulatorContributionsAuthoritative?: boolean;
    suppressNotifications?: boolean;
  } = {},
) {
  const now = options.now ?? new Date();
  const state = useAppStore.getState();
  const resolveIgdbId = createGameIdentityResolver(
    state.gameMetadata,
    state.exeCache,
    state.libraryImports,
  );
  const result = evaluateMilestones({
    sessions: state.recentSessions,
    archivedSeconds: state.archivedSeconds,
    archivedGameSeconds: state.archivedGameSeconds,
    archivedConsoleSeconds: state.archivedConsoleSeconds,
    playtimeAdjustments: state.playtimeAdjustments,
    providerFloors: providerFloors(state.libraryImports.values()),
    verifiedContributions: state.contributionCounts.verified,
    verifiedEmulatorContributions: state.emulatorContributionCounts.verified,
    awardedMilestones: state.awardedMilestones,
    milestonesInitializedAt: state.milestonesInitializedAt,
    verifiedContributionsAuthoritative:
      options.verifiedContributionsAuthoritative,
    emulatorContributionsAuthoritative:
      options.emulatorContributionsAuthoritative,
    resolveIgdbId,
    now,
  });
  const revoked = new Set(result.revokedMilestoneIds);
  const delivered = options.suppressNotifications ? [] : result.notifications;
  useAppStore.setState((current) => ({
    awardedMilestones: result.awardedMilestones,
    milestonesInitializedAt: result.milestonesInitializedAt,
    notifications: [...delivered, ...current.notifications]
      .filter((notification) => !revoked.has(notification.id))
      .filter(
        (notification, index, all) =>
          all.findIndex((candidate) => candidate.id === notification.id) ===
          index,
      )
      .slice(0, 100),
  }));
  for (const notification of delivered) {
    state.addToast({
      tone: "success",
      emoji: notificationEmoji(notification.kind),
      title: notification.title,
      detail: notification.body,
    });
  }
  if (result.revokedMilestoneIds.length > 0) {
    logRuntime(`milestones revoked ${result.revokedMilestoneIds.join(", ")}`);
  }
  persist();
  return delivered;
}

function currentGameTotalSeconds(session: ActiveSession) {
  const state = useAppStore.getState();
  const resolver = createGameIdentityResolver(
    state.gameMetadata,
    state.exeCache,
    state.libraryImports,
  );
  const metrics = milestoneMetrics({
    sessions: state.recentSessions,
    archivedSeconds: state.archivedSeconds,
    archivedGameSeconds: state.archivedGameSeconds,
    archivedConsoleSeconds: state.archivedConsoleSeconds,
    playtimeAdjustments: state.playtimeAdjustments,
    providerFloors: providerFloors(state.libraryImports.values()),
    verifiedContributions: state.contributionCounts.verified,
    resolveIgdbId: resolver,
  });
  const key = resolvedCanonicalGameKey(session, resolver);
  return Math.round((metrics.games.get(key)?.hours ?? 0) * 3_600);
}

export function applyContributionMarkers(
  current: Map<string, ExeCacheEntry>,
  contributions: Contribution[],
): Map<string, ExeCacheEntry>;
export function applyContributionMarkers(
  current: {
    exeCache: Map<string, ExeCacheEntry>;
    scopedExeLinks: Map<string, ScopedExeLink>;
  },
  contributions: Contribution[],
): {
  exeCache: Map<string, ExeCacheEntry>;
  scopedExeLinks: Map<string, ScopedExeLink>;
};
export function applyContributionMarkers(
  current:
    | Map<string, ExeCacheEntry>
    | {
        exeCache: Map<string, ExeCacheEntry>;
        scopedExeLinks: Map<string, ScopedExeLink>;
      },
  contributions: Contribution[],
) {
  const legacy = current instanceof Map;
  let maps = legacy
    ? {
        exeCache: new Map(current),
        scopedExeLinks: new Map<string, ScopedExeLink>(),
      }
    : {
        exeCache: new Map(current.exeCache),
        scopedExeLinks: new Map(current.scopedExeLinks),
      };
  const byExe = new Map<string, Contribution[]>();
  for (const contribution of contributions) {
    const key = contribution.value.toLowerCase();
    byExe.set(key, [...(byExe.get(key) ?? []), contribution]);
  }

  for (const [exeKey, candidates] of byExe) {
    const links = findLocalLinksByExe(
      exeKey,
      maps.exeCache,
      maps.scopedExeLinks,
    );
    for (const entry of links) {
      let contribution = candidates.find(
        (candidate) =>
          candidate.gameId === entry.communitySuggestionId ||
          (entry.communitySuggestionId !== undefined &&
            candidate.mergedFromGameIds?.includes(entry.communitySuggestionId)),
      );
      if (!contribution && entry.communitySuggestionId === undefined) {
        const viable = candidates.filter((candidate) => {
          const namesMatch =
            candidate.gameName.trim().toLowerCase() ===
            (entry.gameName ?? "").trim().toLowerCase();
          const coversMatch =
            !candidate.coverUrl ||
            !entry.coverUrl ||
            candidate.coverUrl === entry.coverUrl;
          return namesMatch && coversMatch;
        });
        if (viable.length === 1) contribution = viable[0];
      }
      if (!contribution) continue;

      maps = writeLocalLink(maps, entry.ref, {
        pendingCommunityGame:
          contribution.status === "pending"
            ? {
                id: contribution.gameId,
                name: contribution.gameName,
                coverUrl: contribution.coverUrl,
                source: "community",
              }
            : undefined,
        communitySuggestionId: contribution.gameId,
        communitySuggestionVerified: contribution.status === "verified",
        communitySuggestionStatus: contribution.status,
        communitySuggestionNote: contribution.reviewNote,
        shareState: undefined,
      });
    }
  }
  return legacy ? maps.exeCache : maps;
}

export async function recheckExecutable(exeName: string) {
  logRuntime(`executable recheck requested ${exeName}`);
  await resolveProcesses([{ exeName, exePath: null }], {
    forceQueryKeys: new Set([exeName.toLowerCase()]),
  });
  persist();
  void requestProcessScan(`after executable recheck ${exeName}`);
}

export function addCustomGame(
  exeName: string,
  gameName: string,
  exePath?: string | null,
) {
  const state = useAppStore.getState();
  const normalizedGameName = gameName.trim();
  if (!normalizedGameName) return;

  const file = { exeName, exePath };
  if (genericExeFolder(file)) {
    linkExecutableGame(
      file,
      sameNamedCustomGame(exeName, normalizedGameName) ?? {
        id: localCustomGameId(file, customGameId(exeName)),
        name: normalizedGameName,
        coverUrl: "",
        source: "custom",
      },
    );
    logRuntime(`custom game added ${exeName} -> ${normalizedGameName}`);
    persist();
    void requestProcessScan("after custom game add");
    return;
  }

  backfillTrackedRuntime(exeName, {
    id: customGameId(exeName),
    name: normalizedGameName,
    coverUrl: "",
    source: "custom",
  });
  state.setExeCacheEntry({
    exeName,
    state: "matched",
    gameId: customGameId(exeName),
    gameName: normalizedGameName,
    coverUrl: "",
    source: "custom",
    lastCheckedAt: new Date().toISOString(),
  });
  // A pending ambiguity picker for this exe is obsolete now.
  state.removeAmbiguousMatch(exeName);
  logRuntime(`custom game added ${exeName} -> ${normalizedGameName}`);
  persist();
  void requestProcessScan("after custom game add");
}

export function addSharedCustomGame(
  exeName: string,
  gameName: string,
  coverUrl: string,
  communitySuggestionId: number,
  communitySuggestionVerified: boolean,
  igdbId?: number,
) {
  const normalizedGameName = gameName.trim();
  if (!normalizedGameName) return null;

  communitySuggestionCancelGuard.delete(
    communitySuggestionIdentityKey(
      localLinkRef(exeName),
      communitySuggestionId,
    ),
  );

  const game: Game = {
    // Every executable suggested for the same game shares the suggestion id,
    // so they share one local game while the suggestion is pending. Without
    // this the second exe would get its own local id and run a second session
    // next to the first one until approval merges them.
    id: sharedCustomGameId(exeName, communitySuggestionId),
    igdbId,
    name: normalizedGameName,
    coverUrl,
    source: "custom",
  };
  // A database game the user turned down for this file stays turned down.
  const existing = useAppStore.getState().exeCache.get(exeName.toLowerCase());
  const declined =
    existing?.dismissedCommunityUpgradeGameId !== undefined
      ? {
          dismissedCommunityUpgradeGameId:
            existing.dismissedCommunityUpgradeGameId,
          dismissedCommunityUpgradeSource:
            existing.dismissedCommunityUpgradeSource,
        }
      : {};
  backfillTrackedRuntime(exeName, game);
  useAppStore.getState().setExeCacheEntry({
    ...declined,
    exeName,
    state: "matched",
    gameId: game.id,
    igdbId: game.igdbId,
    gameName: game.name,
    coverUrl,
    source: "custom",
    pendingCommunityGame: communitySuggestionVerified
      ? undefined
      : {
          id: communitySuggestionId,
          igdbId,
          name: game.name,
          coverUrl,
          source: "community",
        },
    communitySuggestionId,
    communitySuggestionVerified,
    communitySuggestionStatus: communitySuggestionVerified
      ? "verified"
      : "pending",
    communitySuggestionNote: undefined,
    lastCheckedAt: new Date().toISOString(),
  });
  logRuntime(
    `shared custom game added ${exeName} -> ${game.name} suggestion=${communitySuggestionId}`,
  );
  persist();
  void requestProcessScan("after shared custom game add");
  return game;
}

// Shares an already tracked custom game as a community suggestion: the entry
// takes the suggested metadata plus the "awaiting approval" marker (same as
// Discovered's "Add & Share"), and recorded sessions follow the new name and
// cover so the library card matches the suggestion.
export function shareTrackedCustomGame(
  exeName: string,
  gameName: string,
  coverUrl: string,
  communitySuggestionId: number,
  communitySuggestionVerified: boolean,
  igdbId?: number,
) {
  const key = exeName.toLowerCase();
  const existing = useAppStore.getState().exeCache.get(key);
  if (existing?.state !== "matched" || existing.source !== "custom") {
    return null;
  }

  const oldGameId = existing.gameId;
  const game = addSharedCustomGame(
    exeName,
    gameName,
    coverUrl,
    communitySuggestionId,
    communitySuggestionVerified,
    igdbId,
  );
  if (!game) return null;

  useAppStore.setState((current) => ({
    activeSessions: current.activeSessions.map((session) =>
      session.exeName.toLowerCase() === key && session.gameId === oldGameId
        ? {
            ...session,
            gameId: game.id,
            igdbId: game.igdbId,
            gameName: game.name,
            coverUrl: game.coverUrl,
            communitySuggestionId,
            communitySuggestionVerified,
            communitySuggestionStatus: communitySuggestionVerified
              ? "verified"
              : "pending",
            communitySuggestionNote: undefined,
          }
        : session,
    ),
    recentSessions: current.recentSessions.map((session) =>
      session.exeName.toLowerCase() === key && session.gameId === oldGameId
        ? {
            ...session,
            gameId: game.id,
            igdbId: game.igdbId,
            gameName: game.name,
            coverUrl: game.coverUrl,
            communitySuggestionId,
            communitySuggestionVerified,
            communitySuggestionStatus: communitySuggestionVerified
              ? "verified"
              : "pending",
            communitySuggestionNote: undefined,
          }
        : session,
    ),
  }));
  logRuntime(
    `tracked custom game shared ${exeName} -> ${game.name} suggestion=${communitySuggestionId}`,
  );
  persist();
  return game;
}

// Demotes a wrongly matched igdb/community game to a local custom game - the
// escape hatch when the real game exists in no database (e.g. an own tool or
// unlisted title). Purely local; the shared mapping stays untouched.
export function convertToCustomGame(exeName: string, gameName: string) {
  const normalizedGameName = gameName.trim();
  if (!normalizedGameName) return;
  const existing = useAppStore.getState().exeCache.get(exeName.toLowerCase());
  if (existing?.state !== "matched" || existing.source === "custom") return;
  applyGameMatch(exeName, {
    id: customGameId(exeName),
    name: normalizedGameName,
    coverUrl: existing.coverUrl ?? "",
    source: "custom",
  });
  logRuntime(`converted to custom game ${exeName} -> ${normalizedGameName}`);
}

export type CommunitySuggestionCancelOutcome =
  | { kind: "cancelled" }
  | { kind: "not-pending" }
  | { kind: "not-owner" }
  | { kind: "offline" }
  | { kind: "unavailable" }
  | { kind: "failed"; error: string };

export async function cancelCommunitySuggestion(
  target: string | LocalLinkRef,
  expectedGameId: number,
): Promise<CommunitySuggestionCancelOutcome> {
  const state = useAppStore.getState();
  const ref = localLinkRef(target);
  const existing = findLocalLink(ref, state.exeCache, state.scopedExeLinks);
  if (
    !existing ||
    existing.communitySuggestionId !== expectedGameId ||
    !canCancelCommunitySuggestion({
      source: existing.source,
      exeName: existing.exeName,
      communitySuggestionId: existing.communitySuggestionId,
      communitySuggestionVerified: existing.communitySuggestionVerified,
      communitySuggestionStatus: existing.communitySuggestionStatus,
    })
  ) {
    return { kind: "not-pending" };
  }
  if (isOfflineStatus(state.backendHealth.status)) {
    return { kind: "offline" };
  }
  if (!state.installUuid) {
    return { kind: "failed", error: t("No install identity available.") };
  }
  if (Date.now() < communityCancelUnavailableUntil) {
    return { kind: "unavailable" };
  }

  const endpoint = `${state.settings.apiEndpoint.replace(/\/+$/, "")}/api/community/suggestions/cancel`;
  const payload: CommunitySuggestionCancelPayload = {
    exeName: existing.exeName,
    gameId: expectedGameId,
    installUuid: state.installUuid,
  };
  try {
    const response =
      await requestJsonResponse<CommunitySuggestionCancelResponse>(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        timeoutMs: API_REQUEST_TIMEOUT_MS,
        body: JSON.stringify(payload),
      });
    if (response.status === 404 || response.status === 501) {
      communityCancelUnavailableUntil = Date.now() + 30 * 60_000;
      return { kind: "unavailable" };
    }
    if (!response.ok) {
      throw responseError(response);
    }

    const body = response.data;
    state.addApiRequestLogEntry({
      endpoint,
      exeName: existing.exeName,
      status: "matched",
      detail: `Suggestion cancel ${body.status}`,
    });
    if (body.status === "cancelled" || body.status === "not_found") {
      communitySuggestionCancelGuard.set(
        communitySuggestionIdentityKey(ref, expectedGameId),
        { ref, exeName: existing.exeName, gameId: expectedGameId },
      );
      clearCommunitySuggestionMarker(ref, expectedGameId);
      logRuntime(
        `community suggestion cancelled ${existing.exeName} -> ${expectedGameId}`,
      );
      persist();
      return { kind: "cancelled" };
    }
    if (body.status === "not_owner") {
      return { kind: "not-owner" };
    }

    void pollContributions("after suggestion cancel not-pending");
    return { kind: "not-pending" };
  } catch (error) {
    const detail = formatError(error);
    state.addApiRequestLogEntry({
      endpoint,
      exeName: existing.exeName,
      status: "error",
      detail,
    });
    logRuntime(
      `community suggestion cancel failed ${existing.exeName}: ${detail}`,
    );
    return { kind: "failed", error: detail };
  }
}

// Suggests the correct game for a tracked exe to the community. Custom games
// are shared as-is; for igdb/community games this is the "report wrong match"
// path - the exe is retagged locally as a shared custom game carrying the
// suggested metadata and the awaiting-approval marker.
export function suggestTrackedGameToCommunity(
  target: string | LocalLinkRef,
  gameName: string,
  coverUrl: string,
  communitySuggestionId: number,
  communitySuggestionVerified: boolean,
  igdbId?: number,
) {
  const ref = localLinkRef(target);
  const current = useAppStore.getState();
  const existing = findLocalLink(ref, current.exeCache, current.scopedExeLinks);
  if (!existing) return null;
  const exeName = existing.exeName;
  if (existing.source === "custom") {
    if (ref.kind === "scoped") {
      const normalizedName = gameName.trim();
      if (!normalizedName) return null;
      useAppStore.setState((state) =>
        writeLocalLink(state, ref, {
          gameName: normalizedName,
          coverUrl,
          igdbId: igdbId ?? existing.igdbId,
        }),
      );
      setCommunitySuggestionMarker(
        ref,
        {
          id: communitySuggestionId,
          igdbId,
          name: normalizedName,
          coverUrl,
          source: "community",
        },
        communitySuggestionVerified,
      );
      persist();
      return {
        id: existing.gameId,
        igdbId: igdbId ?? existing.igdbId,
        name: normalizedName,
        coverUrl,
        source: "custom" as const,
      };
    }
    return shareTrackedCustomGame(
      exeName,
      gameName,
      coverUrl,
      communitySuggestionId,
      communitySuggestionVerified,
      igdbId,
    );
  }

  const customGame: Game = {
    id: customGameId(exeName),
    igdbId,
    name: gameName.trim(),
    coverUrl,
    source: "custom",
  };
  if (!customGame.name) return null;
  if (ref.kind === "scoped") return null;
  applyGameMatch(exeName, customGame);
  setCommunitySuggestionMarker(
    exeName,
    {
      id: communitySuggestionId,
      igdbId,
      name: customGame.name,
      coverUrl,
      source: "community",
    },
    communitySuggestionVerified,
  );
  logRuntime(
    `wrong match reported ${exeName} -> ${customGame.name} suggestion=${communitySuggestionId}`,
  );
  persist();
  return customGame;
}

export type LocalLinkShareOutcome =
  | { kind: "submitted" | "already-known" | "rejected" }
  | { kind: "not-applicable" }
  | { kind: "failed"; error: string };

export async function submitLocalLinkToCommunity(
  ref: LocalLinkRef,
  signal?: AbortSignal,
): Promise<LocalLinkShareOutcome> {
  signal?.throwIfAborted();
  const state = useAppStore.getState();
  const link = findLocalLink(ref, state.exeCache, state.scopedExeLinks);
  if (
    link?.source !== "custom" ||
    link.communitySuggestionId !== undefined ||
    !link.gameName ||
    // The server takes a game only with its IGDB id: a Custom game without
    // one finds its database game in the search first.
    link.igdbId === undefined
  ) {
    return { kind: "not-applicable" };
  }
  const endpoint = `${state.settings.apiEndpoint.replace(/\/+$/, "")}/api/community/suggestions`;
  try {
    const response = await requestJsonResponse<CommunityGameSuggestionResponse>(
      endpoint,
      {
        signal,
        method: "POST",
        headers: { "content-type": "application/json" },
        timeoutMs: API_REQUEST_TIMEOUT_MS,
        body: JSON.stringify({
          exeName: link.exeName,
          name: link.gameName,
          coverUrl: link.coverUrl,
          igdbId: link.igdbId,
          installUuid: state.installUuid ?? undefined,
          // Game.exe and co.: review sees that the file is one several games
          // ship, and approving it adds a choice instead of a match.
          ...(isGenericExeName(link.exeName) ? { sharedFile: true } : {}),
        } satisfies CommunityGameSuggestionPayload),
      },
    );
    if (!response.ok) {
      throw responseError(response);
    }
    const result = response.data;
    signal?.throwIfAborted();
    if (result.igdbGame) {
      applyLocalLinkGameMatch(ref, result.igdbGame);
      return { kind: "already-known" };
    }
    if (result.id === undefined) throw new Error(t("Unexpected response"));
    if (result.verified) {
      // This match was approved before the import. Apply it as database truth
      // instead of making the imported link look like a freshly approved
      // suggestion that still needs a Level up action.
      applyLocalLinkGameMatch(ref, {
        id: result.id,
        igdbId: link.igdbId,
        name: link.gameName,
        coverUrl: link.coverUrl ?? "",
        source: "community",
      });
      return { kind: "already-known" };
    }
    suggestTrackedGameToCommunity(
      ref,
      link.gameName,
      link.coverUrl ?? "",
      result.id,
      result.verified ?? false,
      link.igdbId,
    );
    if (result.rejected) {
      markCommunitySuggestionRejected(ref, result.reviewNote);
      return { kind: "rejected" };
    }
    return { kind: "submitted" };
  } catch (error) {
    signal?.throwIfAborted();
    useAppStore.setState((current) =>
      writeLocalLink(current, ref, { shareState: "failed" }),
    );
    persist();
    return { kind: "failed", error: formatError(error) };
  }
}

/**
 * A database game a player linked to a folder of a shared file (Game.exe,
 * Wow.exe, a "Per folder" name) goes to review from each folder link of the
 * name that holds it (docs/shared-file-suggestions-plan.md). The links stay
 * folder links, and the server's answer only changes them. Once approved,
 * other players can pick the game for that file. Offline nothing is sent.
 * True when the pair went to review.
 */
export async function sendSharedFileGame(
  exeName: string,
  game: Pick<Game, "id" | "source">,
): Promise<boolean> {
  const state = useAppStore.getState();
  if (
    !isGenericExeName(exeName) ||
    game.source !== "custom" ||
    state.backendHealth.status === "offline" ||
    state.backendHealth.status === "reconnecting"
  ) {
    return false;
  }
  const key = exeName.toLowerCase();
  const refs = [...state.scopedExeLinks]
    .filter(
      ([, link]) =>
        link.exeName.toLowerCase() === key &&
        link.source === "custom" &&
        link.gameId === game.id,
    )
    .map(([linkKey]): LocalLinkRef => ({ kind: "scoped", key: linkKey }));
  let sent = false;
  for (const ref of refs) {
    const outcome = await submitLocalLinkToCommunity(ref);
    if (outcome.kind === "submitted") sent = true;
  }
  return sent;
}

// Resolves an ambiguity picker with a locally created custom game - the
// offline-friendly escape hatch when none of the candidates fit and the
// community search is not available or not wanted. Runs through the regular
// ambiguous selection so the runtime since detection is credited.
export function selectAmbiguousCustomGame(exeName: string, gameName: string) {
  const normalizedGameName = gameName.trim();
  if (!normalizedGameName) return;
  const ambiguous = useAppStore
    .getState()
    .ambiguousMatches.find(
      (match) => match.exeName.toLowerCase() === exeName.toLowerCase(),
    );
  const file = { exeName, exePath: ambiguous?.exePath };
  selectAmbiguousMatch(
    exeName,
    (genericExeFolder(file) &&
      sameNamedCustomGame(exeName, normalizedGameName)) || {
      id: localCustomGameId(file, customGameId(exeName)),
      name: normalizedGameName,
      coverUrl: "",
      source: "custom",
    },
  );
}

export function selectAmbiguousCommunitySuggestion(
  exeName: string,
  gameName: string,
  coverUrl: string,
  communitySuggestionId: number,
  communitySuggestionVerified: boolean,
  igdbId?: number,
) {
  const game = addSharedCustomGame(
    exeName,
    gameName,
    coverUrl,
    communitySuggestionId,
    communitySuggestionVerified,
    igdbId,
  );
  if (!game) return;
  selectAmbiguousMatch(exeName, game);
}

async function saveCoverFile(
  command: "save_custom_cover" | "save_picked_cover" | "save_picked_banner",
  args: Record<string, unknown>,
  file: File | Blob,
) {
  const extension = coverExtension(file);
  if (!extension) {
    throw new Error(
      command === "save_picked_banner"
        ? t("Banner image must be a PNG, JPG, or WebP file.")
        : t("Cover image must be a PNG, JPG, or WebP file."),
    );
  }

  const bytes = [...new Uint8Array(await file.arrayBuffer())];
  const coverPath = await invoke<string>(command, {
    ...args,
    extension,
    bytes,
  });
  // The file keeps its name, so the URL would not change on a second pick
  // and the webview would keep showing the cached first image. A version
  // query makes every new cover a new URL; the asset protocol ignores it.
  return `${convertFileSrc(coverPath)}?v=${Date.now()}`;
}

export async function setCustomGameCover(gameId: number, file: File | Blob) {
  const coverUrl = await saveCoverFile("save_custom_cover", { gameId }, file);
  updateCustomGameCover(gameId, coverUrl);
  logRuntime(`custom game cover updated gameId=${gameId}`);
  persist();
}

/** An uploaded cover for an IGDB or community game: stored like a
 *  SteamGridDB pick, so the game's own coverUrl is never rewritten. */
export async function setPickedCoverFile(key: string, file: File | Blob) {
  const coverUrl = await saveCoverFile("save_picked_cover", { key }, file);
  useAppStore.getState().setCustomCoverArt(key, coverUrl);
  logRuntime(`picked cover uploaded key=${key}`);
}

/** An uploaded banner, for any game: stored like a SteamGridDB pick, so it
 *  works for games IGDB and SteamGridDB do not know. `key` is the game's
 *  customHeroArtKey. */
export async function setPickedBannerFile(key: string, file: File | Blob) {
  const bannerUrl = await saveCoverFile("save_picked_banner", { key }, file);
  useAppStore.getState().setCustomHeroArt(key, bannerUrl);
  logRuntime(`picked banner uploaded key=${key}`);
}

export function clearCustomGameCover(gameId: number) {
  updateCustomGameCover(gameId, "");
  logRuntime(`custom game cover cleared gameId=${gameId}`);
  persist();
}

/**
 * "Remove" on the user's own file in a game's Files tab: the file no longer
 * counts for the game on this PC, and Play forgets it. Hours recorded with it
 * stay with the game, since its sessions carry the game's IGDB id. If it runs
 * again it waits in Discovered. Not while a suggestion for it waits for
 * review (cancel that first), and not while it runs: its session would be
 * lost. False when nothing was removed.
 */
export function removeOwnGameFile(ref: LocalLinkRef) {
  const state = useAppStore.getState();
  const link = findLocalLink(ref, state.exeCache, state.scopedExeLinks);
  if (
    link?.source !== "custom" ||
    canCancelCommunitySuggestion(link) ||
    state.activeSessions.some((session) =>
      sessionMatchesLocalLink(session, link),
    )
  ) {
    return false;
  }
  const key = link.exeName.toLowerCase();
  const ownedHere = (target: LaunchTarget) =>
    target.exeName.toLowerCase() === key &&
    target.owner.gameId === link.gameId &&
    target.owner.source === "custom";
  if (ref.kind === "exe") {
    state.removeExeCacheEntry(link.exeName);
    const target = state.launchTargets.get(key);
    if (target && ownedHere(target)) state.removeLaunchTarget(link.exeName);
  } else {
    state.removeScopedExeLink(ref.key);
  }
  for (const target of state.manualLaunchTargets.values()) {
    if (ownedHere(target)) state.removeManualLaunchTarget(target.owner);
  }
  persist();
  logRuntime(`own game file removed ${link.exeName}`);
  void requestProcessScan("after own game file removed");
  return true;
}

export function untrackCustomGame(exeName: string) {
  const state = useAppStore.getState();
  const key = exeName.toLowerCase();
  const existing = state.exeCache.get(key);
  if (existing?.source !== "custom") return;

  const active = state.activeSessions.find(
    (session) => session.exeName.toLowerCase() === key,
  );
  if (active) {
    removeActiveSession(active);
  }

  state.removeExeCacheEntry(exeName);
  state.removeLaunchTarget(exeName);
  if (existing.gameId !== undefined) {
    state.removeManualLaunchTarget({
      gameId: existing.gameId,
      source: existing.source ?? null,
    });
  }
  logRuntime(`custom game untracked ${exeName}`);
  persist();
  void requestProcessScan("after custom game untrack");
}

export function untrackGame(
  gameId: number,
  source: Game["source"] | null,
  removeHistory: boolean,
  aliases: GameAliasRef[] = [{ gameId, source }],
) {
  untrackGameInternal(gameId, source, removeHistory, aliases, "remove");
}

/**
 * Remove in Details (docs/remove-account-hours-plan.md): everything one
 * launcher account brought to one game goes, and nothing about it is kept.
 * "account": other accounts stay on that launcher. "launcher": it was the
 * last one, so the launcher leaves the game (entry, install, folder links,
 * saved achievements). "game": that was the game's last launcher and
 * PlayCounter never counted time for it, so it leaves My Games too.
 * PlayCounter's sessions and "Set total" corrections are never touched.
 */
export function removeLauncherAccount(
  game: {
    gameId: number;
    source: Game["source"] | null;
    aliases: GameAliasRef[];
    libraryImports: ReadonlyArray<{
      provider: LibraryProviderId;
      externalId: string;
    }>;
    recordedSeconds: number;
    activeStartedAt?: string;
  },
  target: {
    provider: LibraryProviderId;
    externalId: string;
    accountKey: string;
  },
): "account" | "launcher" | "game" {
  const { provider, externalId, accountKey } = target;
  const state = useAppStore.getState();
  const entry = state.libraryImports.get(libraryEntryKey(provider, externalId));
  if (!entry) return "launcher";
  const rest = removeAccountReading(entry, accountKey);
  logRuntime(
    `launcher account removed provider=${provider} externalId=${externalId} last=${!rest}`,
  );
  // The saved list is whoever was signed in at the last read, not one
  // account's: it goes either way (Q2 A) and is read again from the
  // account signed in now.
  void deleteAchievementList(provider, externalId).catch(() => {});
  if (rest) {
    state.setLibraryImport(rest);
    evaluateAndStoreMilestones({ suppressNotifications: true });
    persist();
    return "account";
  }
  state.removeLibraryImport(provider, externalId);
  const otherLaunchers = game.libraryImports.some(
    (item) => item.provider !== provider || item.externalId !== externalId,
  );
  if (
    !otherLaunchers &&
    game.recordedSeconds <= 0 &&
    game.activeStartedAt === undefined
  ) {
    // Nothing else holds the card: it leaves like Remove from library.
    untrackGame(game.gameId, game.source, false, game.aliases);
    return "game";
  }
  evaluateAndStoreMilestones({ suppressNotifications: true });
  persist();
  return "launcher";
}

export function forgetImportedLibraryData(provider: LibraryProviderId) {
  forgetLauncherAutoAdd(provider);
  const state = useAppStore.getState();
  const exeCache = new Map(state.exeCache);
  const launchTargets = new Map(state.launchTargets);
  const libraryImports = new Map(state.libraryImports);
  const libraryInstalls = new Map(state.libraryInstalls);
  const scopedExeLinks = new Map(state.scopedExeLinks);
  for (const [key, entry] of exeCache) {
    if (entry.libraryProvider !== provider) continue;
    exeCache.delete(key);
    launchTargets.delete(key);
  }
  for (const [key, entry] of libraryImports) {
    if (entry.provider === provider) libraryImports.delete(key);
  }
  for (const [key, entry] of libraryInstalls) {
    if (entry.provider === provider) libraryInstalls.delete(key);
  }
  for (const [key, entry] of scopedExeLinks) {
    if (entry.provider === provider) scopedExeLinks.delete(key);
  }
  backfillLibraryExecutableCache(
    exeCache,
    libraryImports.values(),
    scopedExeLinks.values(),
  );
  useAppStore.setState({
    exeCache,
    launchTargets,
    libraryImports,
    libraryInstalls,
    scopedExeLinks,
  });
  evaluateAndStoreMilestones({ suppressNotifications: true });
  persist();
  void requestProcessScan(`after ${provider} library cleared`);
}

function untrackGameInternal(
  gameId: number,
  source: Game["source"] | null,
  removeHistory: boolean,
  aliases: GameAliasRef[],
  emulatorDisposition: "remove" | "ignore",
) {
  const state = useAppStore.getState();
  const identity = personalGameIdentity(state);
  const removedGameKeys = new Set(aliases.map(identity));
  // A folder link can carry the IGDB id of a database pick (Game.exe) that
  // nothing else knows, so the alias alone resolves to another key.
  for (const link of state.scopedExeLinks.values()) {
    if (matchesGameAlias(link, aliases)) removedGameKeys.add(identity(link));
  }
  useAppStore.setState({
    playcounterLibrary: new Map(
      [...state.playcounterLibrary].filter(
        ([, entry]) => !removedGameKeys.has(identity(entry)),
      ),
    ),
    scopedExeLinks: new Map(
      [...state.scopedExeLinks].filter(
        ([, entry]) => !removedGameKeys.has(identity(entry)),
      ),
    ),
  });
  const journalKeys = Object.keys(state.gameJournals).filter((key) =>
    removedGameKeys.has(identity(state.gameJournals[key].game)),
  );
  const matchingExeNames = [...state.exeCache.values()]
    .filter(
      (entry) =>
        entry.state === "matched" &&
        aliases.some(
          (alias) =>
            entry.gameId === alias.gameId &&
            (entry.source ?? null) === alias.source,
        ),
    )
    .map((entry) => entry.exeName);

  for (const session of state.activeSessions) {
    if (!matchesGameAlias(session, aliases)) continue;
    removeActiveSession(session);
  }

  for (const exeName of matchingExeNames) {
    state.removeExeCacheEntry(exeName);
    state.removeLaunchTarget(exeName);
  }

  for (const alias of aliases) {
    state.removeManualLaunchTarget(alias);
  }

  for (const mapping of state.emulatorMappings.values()) {
    if (
      mapping.gameId === undefined ||
      !matchesGameAlias(
        {
          gameId: mapping.gameId,
          source: mapping.source,
        },
        aliases,
      )
    )
      continue;
    state.removeEmulatorObservation(mapping.contentKey);
    if (emulatorDisposition === "remove") {
      state.removeEmulatorMapping(mapping.contentKey);
      continue;
    }
    state.setEmulatorMapping({
      contentKey: mapping.contentKey,
      emulatorId: mapping.emulatorId,
      label: mapping.label,
      contentKind: mapping.contentKind,
      contentValue: mapping.contentValue,
      display: mapping.display,
      trust: mapping.trust,
      detectionSource: mapping.detectionSource,
      decision: "ignored",
      confidence: "user",
      decidedAt: new Date().toISOString(),
      lastSeenAt: mapping.lastSeenAt,
    });
  }

  if (removeHistory) {
    useAppStore.setState((current) => ({
      recentSessions: current.recentSessions.filter((session) => {
        return !matchesGameAlias(session, aliases);
      }),
    }));
    state.clearGameSeconds(gameSecondsKeys(aliases));
    useAppStore.setState((current) => {
      const gameJournals = { ...current.gameJournals };
      const archivedPlaythroughSeconds = {
        ...current.archivedPlaythroughSeconds,
      };
      for (const key of journalKeys) {
        for (const p of gameJournals[key]?.playthroughs ?? [])
          delete archivedPlaythroughSeconds[p.id];
        delete gameJournals[key];
      }
      return { gameJournals, archivedPlaythroughSeconds };
    });
  }

  logRuntime(
    `game untracked gameId=${gameId} source=${source ?? "unknown"} exes=${matchingExeNames.length} emulatorDisposition=${emulatorDisposition} removeHistory=${removeHistory}`,
  );
  evaluateAndStoreMilestones();
  persist();
  void requestProcessScan("after game untrack");
}

// Adds a manually entered play session for a game already in the library. The
// caller supplies the game identity (from its existing sessions/cache) so the
// entry aggregates onto the same library card. endedAt defaults to now; the
// start is derived so the session spans the given duration.
export function addManualSession(params: {
  gameId: number;
  igdbId?: number;
  gameName: string;
  coverUrl: string;
  source: Game["source"] | null;
  exeName: string;
  durationSeconds: number;
  endedAt: string;
  playthroughId?: string;
  communitySuggestionId?: number;
  communitySuggestionVerified?: boolean;
  communitySuggestionStatus?: ContributionStatus;
  communitySuggestionNote?: string;
}) {
  const durationSeconds = Math.round(params.durationSeconds);
  if (!Number.isFinite(durationSeconds) || durationSeconds < 1) return;

  const endedAtMs = Date.parse(params.endedAt);
  if (!Number.isFinite(endedAtMs)) {
    throw new Error(t("Manual sessions require a valid date and time"));
  }
  const endedAt = new Date(endedAtMs).toISOString();
  const startedAt = new Date(
    Date.parse(endedAt) - durationSeconds * 1000,
  ).toISOString();

  useAppStore.getState().addSession({
    id: createSessionId(),
    playthroughId:
      params.playthroughId &&
      getGameJournal(useAppStore.getState(), params).playthroughs.some(
        (p) => p.id === params.playthroughId,
      )
        ? params.playthroughId
        : undefined,
    gameId: params.gameId,
    igdbId: params.igdbId,
    gameName: params.gameName,
    coverUrl: params.coverUrl,
    source: params.source ?? undefined,
    communitySuggestionId: params.communitySuggestionId,
    communitySuggestionVerified: params.communitySuggestionVerified,
    communitySuggestionStatus: params.communitySuggestionStatus,
    communitySuggestionNote: params.communitySuggestionNote,
    exeName: params.exeName,
    startedAt,
    endedAt,
    durationSeconds,
    origin: "manual",
  });
  logRuntime(
    `manual session added ${params.gameName} (${params.exeName}) seconds=${durationSeconds}`,
  );
  evaluateAndStoreMilestones();
}

// A timer for play away from this PC, e.g. on a console. It runs like a
// detected session until Stop and is saved like a logged one. Not while the
// game already runs here.
export function startGameTimer(params: {
  gameId: number;
  igdbId?: number;
  gameName: string;
  coverUrl: string;
  source: Game["source"] | null;
  exeName: string;
  communitySuggestionId?: number;
  communitySuggestionVerified?: boolean;
  communitySuggestionStatus?: ContributionStatus;
  communitySuggestionNote?: string;
}) {
  const state = useAppStore.getState();
  const source = params.source ?? undefined;
  const key = activeSessionKey(params.gameId, source, params.igdbId);
  if (
    state.activeSessions.some((session) => sessionIdentityKey(session) === key)
  ) {
    return;
  }
  const startedAt = new Date().toISOString();
  const session: ActiveSession = {
    id: createSessionId(),
    playthroughId:
      getGameJournal(state, params).activePlaythroughId ?? undefined,
    gameId: params.gameId,
    igdbId: params.igdbId,
    gameName: params.gameName,
    exeName: params.exeName,
    coverUrl: params.coverUrl,
    source,
    communitySuggestionId: params.communitySuggestionId,
    communitySuggestionVerified: params.communitySuggestionVerified,
    communitySuggestionStatus: params.communitySuggestionStatus,
    communitySuggestionNote: params.communitySuggestionNote,
    startedAt,
    checkpointedAt: startedAt,
    timer: true,
  };
  useAppStore.setState((current) => ({
    activeSessions: [...current.activeSessions, session],
  }));
  logRuntime(`timer started ${params.gameName} (${params.exeName})`);
  persist();
}

export async function stopGameTimer(sessionId: number) {
  const session = useAppStore
    .getState()
    .activeSessions.find((active) => active.id === sessionId && active.timer);
  if (!session) return;
  await endSession(session, undefined, "timer-stopped");
  persist();
}

// Pause: the player stepped away. The game may keep running, its session
// stays open, and nothing counts until Resume (sessionTime.ts). Any running
// session can pause: a detected game, an emulator game, a timer, a console.
function changeActiveSession(
  sessionId: number,
  change: (session: ActiveSession) => ActiveSession,
) {
  useAppStore.setState((state) => ({
    activeSessions: state.activeSessions.map((session) =>
      session.id === sessionId ? change(session) : session,
    ),
  }));
  persist();
  syncTrayNowPlaying();
}

/** Pauses a counting session. Auto pause passes `at`, the moment you left
 *  (never before the start or the last resume or wake-up, never later than
 *  now), and `kind: "away"`. */
export function pauseSession(
  sessionId: number,
  options: { at?: number; kind?: "away" } = {},
) {
  const session = useAppStore
    .getState()
    .activeSessions.find((active) => active.id === sessionId);
  if (!session || session.pausedAt) return;
  const nowMs = Date.now();
  let atMs = Math.min(nowMs, options.at ?? nowMs);
  // Time before the last resume or wake-up is already counted or left out.
  for (const since of [session.startedAt, session.resumedAt]) {
    const sinceMs = since ? Date.parse(since) : Number.NaN;
    if (Number.isFinite(sinceMs)) atMs = Math.max(atMs, sinceMs);
  }
  const pausedAt = new Date(atMs).toISOString();
  changeActiveSession(sessionId, (active) => ({
    ...active,
    pausedAt,
    ...(options.kind ? { pauseKind: options.kind } : {}),
  }));
  logRuntime(
    `session paused${options.kind === "away" ? ` (away since ${pausedAt})` : ""} ${session.gameName} (${session.exeName})`,
  );
}

/** Counts on. Auto pause passes `at`, the input that brought you back. */
export function resumeSession(
  sessionId: number,
  options: { at?: number } = {},
) {
  const session = useAppStore
    .getState()
    .activeSessions.find((active) => active.id === sessionId);
  if (!session?.pausedAt) return;
  const pausedAtMs = Date.parse(session.pausedAt);
  const nowMs = Date.now();
  const resumeAtMs = Math.min(nowMs, Math.max(pausedAtMs, options.at ?? nowMs));
  const pauseMs = resumeAtMs - pausedAtMs;
  changeActiveSession(
    sessionId,
    ({ pausedAt: _, pauseKind: __, ...active }) => ({
      ...active,
      pausedMs:
        (active.pausedMs ?? 0) +
        (Number.isFinite(pauseMs) ? Math.max(0, pauseMs) : 0),
      ...(Number.isFinite(resumeAtMs)
        ? { resumedAt: new Date(resumeAtMs).toISOString() }
        : {}),
    }),
  );
  logRuntime(`session resumed ${session.gameName} (${session.exeName})`);
}

/** Pauses a counting session, resumes a paused one. Returns whether it is
 *  paused now, or null when the session is gone. */
export function togglePauseSession(sessionId: number) {
  const session = useAppStore
    .getState()
    .activeSessions.find((active) => active.id === sessionId);
  if (!session) return null;
  if (session.pausedAt) resumeSession(sessionId);
  else pauseSession(sessionId);
  return !session.pausedAt;
}

/** The pause hotkey: the game the live timer shows (started last, a
 *  PlayStation session only when nothing runs here). The pill shows the
 *  change itself; without it a popup says what happened. */
export function togglePauseFromHotkey() {
  const state = useAppStore.getState();
  const session =
    newestSession(state.activeSessions.filter((active) => !active.console)) ??
    newestSession(state.activeSessions);
  if (!session) {
    showCurrentSessionOverlay();
    return;
  }
  const paused = togglePauseSession(session.id);
  if (paused === null || state.settings.liveTimerEnabled === true) return;
  const now = useAppStore
    .getState()
    .activeSessions.find((active) => active.id === session.id);
  if (now) showPauseToggledOverlay(now, paused, playedSeconds(now, Date.now()));
}

/** A PS5 or PS4 game Sony shows running (playstationLive.ts). Nothing opens
 *  when the game already has a session here: a PC process or a timer of the
 *  same game counts once. */
export function startConsoleSession(params: {
  gameId: number;
  igdbId?: number;
  gameName: string;
  coverUrl: string;
  source: Game["source"] | null;
  titleId: string;
  platform: "PS5" | "PS4";
}) {
  const state = useAppStore.getState();
  const source = params.source ?? undefined;
  const key = activeSessionKey(params.gameId, source, params.igdbId);
  if (
    state.activeSessions.some((session) => sessionIdentityKey(session) === key)
  ) {
    return undefined;
  }
  const startedAt = new Date().toISOString();
  const session: ActiveSession = {
    id: createSessionId(),
    playthroughId:
      getGameJournal(state, params).activePlaythroughId ?? undefined,
    gameId: params.gameId,
    igdbId: params.igdbId,
    gameName: params.gameName,
    exeName: params.titleId,
    coverUrl: params.coverUrl,
    source,
    startedAt,
    checkpointedAt: startedAt,
    console: params.platform,
  };
  useAppStore.setState((current) => ({
    activeSessions: [...current.activeSessions, session],
  }));
  logRuntime(`console session started ${params.gameName} (${params.titleId})`);
  persist();
  return session.id;
}

/** Sony still shows it: the session lasts at least until now. */
export function seeConsoleSession(sessionId: number) {
  const session = useAppStore
    .getState()
    .activeSessions.find((active) => active.id === sessionId && active.console);
  if (!session) return;
  updateActiveSession({
    ...session,
    checkpointedAt: new Date().toISOString(),
    recoveredFromCheckpoint: false,
  });
  persist();
}

/** Sony no longer shows it, or PlayCounter lost sight of Sony: the session
 *  ends at its last sighting, never later. */
export async function endConsoleSession(sessionId: number) {
  const session = useAppStore
    .getState()
    .activeSessions.find((active) => active.id === sessionId && active.console);
  if (!session) return;
  await endSession(session, session.checkpointedAt, "console-ended");
  persist();
}

export type CloseGameOutcome = "closed" | "stillRunning" | "blocked";

/** Closes a running game from My Games: politely (its windows get the ✕),
 *  or by force. Every process of the game goes, the ones the scan grouped
 *  into its session. The session ends here, without the session popup. */
export async function closeRunningGame(
  sessionId: number,
  force: boolean,
): Promise<CloseGameOutcome> {
  const findSession = () =>
    useAppStore
      .getState()
      .activeSessions.find(
        (active) => active.id === sessionId && !active.timer && !active.console,
      );
  const session = findSession();
  if (!session) return "closed";
  closingSessionIds.add(sessionId);
  try {
    // A fresh scan, so a process the game started since the last one goes too.
    await requestProcessScan("before closing a game");
    const current = findSession();
    if (!current) return "closed";
    const targets = (
      runningGameProcesses.get(sessionIdentityKey(current)) ?? []
    ).flatMap((process) =>
      process.pid !== undefined && process.startedAtUnix
        ? [
            {
              pid: process.pid,
              startedAtUnix: process.startedAtUnix,
              exePath: process.exePath,
            },
          ]
        : [],
    );
    if (targets.length === 0) {
      logRuntime(`close game ${current.gameName}: no process to close`);
      return "blocked";
    }
    const outcome = await invoke<CloseGameOutcome>("close_game_processes", {
      targets,
      force,
    });
    logRuntime(
      `close game ${current.gameName} force=${force} processes=${targets.length} outcome=${outcome}`,
    );
    if (outcome === "closed") {
      const ended = findSession();
      if (ended) await endSession(ended, undefined, "closed-in-app");
      persist();
      void requestProcessScan("after closing a game");
    }
    return outcome;
  } finally {
    closingSessionIds.delete(sessionId);
  }
}

export type FocusGameOutcome =
  | "focused"
  | "notRunning"
  | "noWindow"
  | "blocked";

/** Brings a running PC game's window back to the foreground. Uses the PIDs from
 *  the latest scan right away for instant switching, and rescans once if those
 *  PIDs have changed or are not cached yet. */
export async function focusRunningGame(
  sessionId: number,
): Promise<FocusGameOutcome> {
  const findSession = () =>
    useAppStore
      .getState()
      .activeSessions.find(
        (active) => active.id === sessionId && !active.timer && !active.console,
      );
  const session = findSession();
  if (!session) return "notRunning";
  const targetsFor = (active: ActiveSession) =>
    (runningGameProcesses.get(sessionIdentityKey(active)) ?? []).flatMap(
      (process) =>
        process.pid !== undefined && process.startedAtUnix
          ? [
              {
                pid: process.pid,
                startedAtUnix: process.startedAtUnix,
                exePath: process.exePath,
              },
            ]
          : [],
    );
  let targets = targetsFor(session);
  let rescanned = false;
  if (targets.length === 0) {
    rescanned = true;
    await requestProcessScan("before focusing a game");
    const current = findSession();
    if (!current) return "notRunning";
    targets = targetsFor(current);
  }
  if (targets.length === 0) {
    logRuntime(`focus game ${session.gameName}: no process to focus`);
    return "notRunning";
  }
  let outcome = await invoke<FocusGameOutcome>("focus_game_processes", {
    targets,
  });
  if (!rescanned && (outcome === "notRunning" || outcome === "noWindow")) {
    await requestProcessScan("refreshing processes before focusing a game");
    const current = findSession();
    if (!current) return "notRunning";
    const freshTargets = targetsFor(current);
    if (freshTargets.length === 0) return "notRunning";
    targets = freshTargets;
    outcome = await invoke<FocusGameOutcome>("focus_game_processes", {
      targets,
    });
  }
  logRuntime(
    `focus game ${session.gameName} processes=${targets.length} outcome=${outcome}`,
  );
  if (outcome === "focused") {
    if (useAppStore.getState().settings.hideToTrayOnGameStart === true) {
      void hideMainWindowToTray();
    }
  } else if (outcome === "notRunning") {
    void requestProcessScan("after focusing ended game");
  }
  return outcome;
}

export function setGamePlaytime(params: {
  gameId: number;
  igdbId?: number;
  gameName: string;
  coverUrl: string;
  source: Game["source"] | null;
  exeName: string;
  targetSeconds: number;
  communitySuggestionId?: number;
  communitySuggestionVerified?: boolean;
  communitySuggestionStatus?: ContributionStatus;
  communitySuggestionNote?: string;
  aliases?: GameAliasRef[];
}) {
  if (!Number.isFinite(params.targetSeconds)) {
    throw new Error(t("Playtime must be a finite number"));
  }
  const targetSeconds = Math.max(0, Math.round(params.targetSeconds));
  if (targetSeconds > 0 && targetSeconds < 60) {
    throw new Error(t("Playtime must be zero or at least one minute"));
  }

  const aliases = params.aliases ?? [
    { gameId: params.gameId, source: params.source },
  ];
  const matchesGame = (session: { gameId: number; source?: Game["source"] }) =>
    matchesGameAlias(session, aliases);
  const state = useAppStore.getState();

  if (state.activeSessions.some(matchesGame)) {
    throw new Error(t("Stop the active session before adjusting playtime"));
  }

  const keys = gameSecondsKeys(aliases);
  const retainedSeconds = state.recentSessions
    .filter(matchesGame)
    .reduce(
      (total, session) => total + Math.max(0, session.durationSeconds ?? 0),
      0,
    );
  const archivedSeconds = keys.reduce(
    (total, key) => total + Math.max(0, state.archivedGameSeconds[key] ?? 0),
    0,
  );
  const recordedSeconds = retainedSeconds + archivedSeconds;
  // The new total replaces the whole shown total, launcher time included.
  const launcher = providerFloorsByKey(
    providerFloors(state.libraryImports.values()),
  )[providerFloorKey(params)];
  const shownWithoutAdjustment = effectiveTotalSeconds(
    recordedSeconds,
    0,
    launcher?.seconds,
    recordedSecondsByGame({
      sessions: state.recentSessions,
      archivedGameSeconds: state.archivedGameSeconds,
      archivedConsoleSeconds: state.archivedConsoleSeconds,
      resolveIgdbId: createGameIdentityResolver(
        state.gameMetadata,
        state.exeCache,
        state.libraryImports,
      ),
    }).secondsSinceRead(launcher),
  );
  const adjustmentSeconds = nextAdjustmentSeconds(
    shownWithoutAdjustment,
    targetSeconds,
  );
  state.setPlaytimeAdjustment(
    gameSecondsKey({ gameId: params.gameId, source: params.source }),
    adjustmentSeconds,
    keys,
  );
  logRuntime(
    `game playtime adjustment set gameId=${params.gameId} source=${params.source ?? "unknown"} recorded=${recordedSeconds} shown=${shownWithoutAdjustment} target=${targetSeconds} offset=${adjustmentSeconds}`,
  );
  evaluateAndStoreMilestones();
}

export function removeHistorySession(sessionId: number) {
  const previousCount = useAppStore.getState().recentSessions.length;
  useAppStore.setState((state) => ({
    recentSessions: state.recentSessions.filter(
      (session) => session.id !== sessionId,
    ),
  }));
  const removedCount =
    previousCount - useAppStore.getState().recentSessions.length;
  if (removedCount > 0) logRuntime(`history session removed ${sessionId}`);
  evaluateAndStoreMilestones();
}

// Edit, split and combine store like a new session does: sorted, the oldest
// beyond the limit moved into the archive, achievements checked again.
function changeHistorySessions(
  change: (sessions: Session[]) => Session[],
  message: string,
) {
  useAppStore.setState((state) => {
    const { kept, removed } = splitStoredSessions(change(state.recentSessions));
    return {
      recentSessions: kept,
      ...foldSessionsIntoArchive(
        state.archivedSeconds,
        state.archivedGameSeconds,
        removed,
        state.archivedPlaythroughSeconds,
        state.archivedConsoleSeconds,
        state.archivedCounts,
      ),
    };
  });
  logRuntime(message);
  evaluateAndStoreMilestones();
}

export function editHistorySession(sessionId: number, times: SessionTimes) {
  changeHistorySessions(
    (sessions) => editSession(sessions, sessionId, times),
    `history session edited ${sessionId}`,
  );
}

export function splitHistorySession(sessionId: number, pause: SessionTimes) {
  const newId = createSessionId();
  changeHistorySessions(
    (sessions) => splitSession(sessions, sessionId, pause, newId),
    `history session split ${sessionId} -> ${newId}`,
  );
}

export function combineHistorySessions(firstId: number, secondId: number) {
  changeHistorySessions(
    (sessions) => combineSessions(sessions, firstId, secondId),
    `history sessions combined ${firstId} + ${secondId}`,
  );
}

export function removeGameHistory(
  gameId: number,
  aliases: GameAliasRef[] = [{ gameId, source: null }],
) {
  const previousCount = useAppStore.getState().recentSessions.length;
  useAppStore.setState((state) => ({
    recentSessions: state.recentSessions.filter(
      (session) => !matchesGameAlias(session, aliases),
    ),
  }));
  useAppStore.getState().clearGameSeconds(gameSecondsKeys(aliases));
  const removedCount =
    previousCount - useAppStore.getState().recentSessions.length;
  if (removedCount > 0)
    logRuntime(
      `game history removed gameId=${gameId} sessions=${removedCount}`,
    );
  evaluateAndStoreMilestones();
}

export function removeGameHistoryBySource(
  gameId: number,
  source: Game["source"] | null,
  aliases: GameAliasRef[] = [{ gameId, source }],
) {
  const previousCount = useAppStore.getState().recentSessions.length;
  useAppStore.setState((state) => ({
    recentSessions: state.recentSessions.filter((session) => {
      return !matchesGameAlias(session, aliases);
    }),
  }));
  useAppStore.getState().clearGameSeconds(gameSecondsKeys(aliases));
  const removedCount =
    previousCount - useAppStore.getState().recentSessions.length;
  if (removedCount > 0)
    logRuntime(
      `game history removed gameId=${gameId} source=${source ?? "unknown"} sessions=${removedCount}`,
    );
  evaluateAndStoreMilestones();
}

type FakeHistoryGame = {
  id: number;
  name: string;
  exeName: string;
  coverUrl: string;
  durationsHours: number[];
};

const fakeHistoryGames: FakeHistoryGame[] = [
  {
    id: FAKE_HISTORY_GAME_ID_BASE - 1,
    name: "Starlight Drifter",
    exeName: `${FAKE_HISTORY_EXE_PREFIX}starlight-drifter.exe`,
    coverUrl:
      "https://images.igdb.com/igdb/image/upload/t_cover_big/co2lbd.jpg",
    durationsHours: [5.2, 3.4, 7.6, 2.8, 6.5, 4.1, 5.9],
  },
  {
    id: FAKE_HISTORY_GAME_ID_BASE - 2,
    name: "Iron Vale",
    exeName: `${FAKE_HISTORY_EXE_PREFIX}iron-vale.exe`,
    coverUrl:
      "https://images.igdb.com/igdb/image/upload/t_cover_big/co1r7f.jpg",
    durationsHours: [1.3, 2.1, 1.8, 3.4, 2.6],
  },
  {
    id: FAKE_HISTORY_GAME_ID_BASE - 3,
    name: "Neon Rally",
    exeName: `${FAKE_HISTORY_EXE_PREFIX}neon-rally.exe`,
    coverUrl:
      "https://images.igdb.com/igdb/image/upload/t_cover_big/co39vc.jpg",
    durationsHours: [0.8, 1.1, 1.5, 0.9, 2.2, 1.4],
  },
  {
    id: FAKE_HISTORY_GAME_ID_BASE - 4,
    name: "Moonbase Orchard",
    exeName: `${FAKE_HISTORY_EXE_PREFIX}moonbase-orchard.exe`,
    coverUrl:
      "https://images.igdb.com/igdb/image/upload/t_cover_big/co1qv8.jpg",
    durationsHours: [4.7, 6.3, 5.1, 8.2, 3.9, 7.5],
  },
  {
    id: FAKE_HISTORY_GAME_ID_BASE - 5,
    name: "Dungeon Courier",
    exeName: `${FAKE_HISTORY_EXE_PREFIX}dungeon-courier.exe`,
    coverUrl:
      "https://images.igdb.com/igdb/image/upload/t_cover_big/co2mli.jpg",
    durationsHours: [2.5, 2.9, 3.2, 1.6],
  },
];

export function seedFakeHistory() {
  const now = Date.now();
  let randomState = 0x5eed1234;
  const random = () => {
    randomState = (randomState * 1664525 + 1013904223) >>> 0;
    return randomState / 0x1_0000_0000;
  };
  const fakeSessions: Session[] = [];
  let sequence = 0;
  for (let daysAgo = 0; daysAgo < 365; daysAgo += 1) {
    const day = new Date(now);
    day.setHours(0, 0, 0, 0);
    day.setDate(day.getDate() - daysAgo);
    const weekend = day.getDay() === 0 || day.getDay() === 6;
    if (random() > (weekend ? 0.68 : 0.38)) continue;
    const count = random() < (weekend ? 0.3 : 0.12) ? 2 : 1;
    for (let index = 0; index < count; index += 1) {
      const gameIndex = Math.floor(random() * fakeHistoryGames.length);
      const game = fakeHistoryGames[gameIndex];
      const durationHours =
        game.durationsHours[Math.floor(random() * game.durationsHours.length)];
      const crossesMidnight = sequence % 29 === 0;
      const start = new Date(day);
      start.setHours(
        crossesMidnight
          ? 23
          : weekend
            ? 12 + Math.floor(random() * 9)
            : 18 + Math.floor(random() * 5),
        Math.floor(random() * 4) * 15,
        0,
        0,
      );
      const durationSeconds = Math.round(
        (crossesMidnight ? Math.max(2.5, durationHours) : durationHours) *
          60 *
          60,
      );
      const endedAtMs = start.getTime() + durationSeconds * 1000;
      if (endedAtMs > now) continue;
      fakeSessions.push({
        id: FAKE_HISTORY_SESSION_ID_BASE - sequence,
        gameId: game.id,
        gameName: game.name,
        coverUrl: game.coverUrl,
        source: "custom",
        exeName: game.exeName,
        startedAt: start.toISOString(),
        endedAt: new Date(endedAtMs).toISOString(),
        durationSeconds,
      });
      sequence += 1;
    }
  }
  const nowDate = new Date(now);
  const transitionYear =
    nowDate.getMonth() < 2 ? nowDate.getFullYear() - 1 : nowDate.getFullYear();
  const springTransition = new Date(transitionYear, 2, 31, 0, 30, 0, 0);
  springTransition.setDate(31 - springTransition.getDay());
  const transitionDurationSeconds = 4 * 60 * 60;
  const transitionEndMs =
    springTransition.getTime() + transitionDurationSeconds * 1000;
  const transitionGame = fakeHistoryGames[0];
  fakeSessions.push({
    id: FAKE_HISTORY_SESSION_ID_BASE - sequence,
    gameId: transitionGame.id,
    gameName: transitionGame.name,
    coverUrl: transitionGame.coverUrl,
    source: "custom",
    exeName: transitionGame.exeName,
    startedAt: springTransition.toISOString(),
    endedAt: new Date(transitionEndMs).toISOString(),
    durationSeconds: transitionDurationSeconds,
  });

  useAppStore.setState((state) => ({
    recentSessions: normalizeSessions([
      ...fakeSessions,
      ...state.recentSessions.filter(
        (session) => !isFakeHistorySession(session),
      ),
    ]),
  }));

  logRuntime(`fake history seeded sessions=${fakeSessions.length}`);
  persist();
}

export function clearFakeHistory() {
  const previousCount = useAppStore.getState().recentSessions.length;
  useAppStore.setState((state) => ({
    recentSessions: state.recentSessions.filter(
      (session) => !isFakeHistorySession(session),
    ),
  }));
  const removedCount =
    previousCount - useAppStore.getState().recentSessions.length;
  if (removedCount > 0)
    logRuntime(`fake history cleared sessions=${removedCount}`);
  persist();
}

// Developer-only reset for testing an empty installation's library without
// changing app preferences, install identity, contribution state, or ignored
// processes. Active sessions are intentionally discarded instead of being
// finalized so a reset cannot immediately recreate cards through History.
export function clearLocalLibrary() {
  pendingEmulatorLaunchFiles.clear();
  const state = useAppStore.getState();
  const cleared = {
    matches: state.exeCache.size,
    sessions: state.recentSessions.length,
    activeSessions: state.activeSessions.length,
    emulatorMappings: state.emulatorMappings.size,
  };

  useAppStore.setState({
    activeSessions: [],
    ambiguousMatches: [],
    emulatorObservations: [],
    emulatorMappings: new Map(),
    recentSessions: [],
    gameMetadata: new Map(),
    exeCache: new Map(),
    launchTargets: new Map(),
    manualLaunchTargets: new Map(),
    launchWayChoices: new Map(),
    launchArguments: new Map(),
    emulatorAutoLaunchTargets: new Map(),
    emulatorManualLaunchTargets: new Map(),
    emulatorLaunchCandidates: new Map(),
    archivedSeconds: 0,
    archivedGameSeconds: {},
    archivedConsoleSeconds: {},
    gameJournals: {},
    personalShelves: [],
    archivedPlaythroughSeconds: {},
    archivedCounts: {},
    journalTarget: null,
    playtimeAdjustments: {},
    customHeroArt: {},
    customCoverArt: {},
    autoDetectedGameKeys: [],
    memoryLaneNotPlayed: [],
    libraryImports: new Map(),
    playcounterLibrary: new Map(),
    libraryInstalls: new Map(),
    scopedExeLinks: new Map(),
  });
  useToolUsage.setState({ toolUsage: {} });

  logRuntime(
    `local library cleared matches=${cleared.matches} sessions=${cleared.sessions} active=${cleared.activeSessions} emulatorMappings=${cleared.emulatorMappings}`,
  );
  evaluateAndStoreMilestones({ suppressNotifications: true });
  return cleared;
}

function isFakeHistorySession(session: Session) {
  return (
    session.exeName.startsWith(FAKE_HISTORY_EXE_PREFIX) ||
    (session.gameId <= FAKE_HISTORY_GAME_ID_BASE - 1 &&
      session.gameId > FAKE_HISTORY_GAME_ID_BASE - 10) ||
    (session.id <= FAKE_HISTORY_SESSION_ID_BASE &&
      session.id > FAKE_HISTORY_SESSION_ID_BASE - 1_000)
  );
}

export async function scanProcessesNow() {
  await requestProcessScan("manual");
}

export async function hydrateGameMetadata(
  gameRefs: Array<{
    gameId: number;
    source?: Game["source"];
    gameName?: string;
    coverUrl?: string;
  }>,
) {
  let state = useAppStore.getState();
  // Repair contradictory persisted metadata before checking connectivity. A
  // local test database may have been reset while the app was closed, and the
  // stale canonical id must not merge games even when startup is offline.
  stampCanonicalIdsFromMetadata([]);
  state = useAppStore.getState();
  if (
    state.backendHealth.status === "offline" ||
    state.backendHealth.status === "reconnecting"
  ) {
    verboseRuntime("game metadata hydration skipped; backend offline");
    return false;
  }

  const refs = gameRefs.filter(
    (ref) => ref.gameId > 0 && ref.source !== "custom",
  );
  for (const entry of state.exeCache.values()) {
    if (entry.state !== "matched" || entry.igdbId !== undefined) continue;
    if (
      (entry.source === "igdb" || entry.source === "community") &&
      entry.gameId !== undefined &&
      entry.gameId > 0
    ) {
      refs.push({ gameId: entry.gameId, source: entry.source });
    } else if (
      entry.source === "custom" &&
      entry.communitySuggestionId !== undefined &&
      entry.communitySuggestionId > 0
    ) {
      refs.push({
        gameId: entry.communitySuggestionId,
        source: "community",
      });
    }
  }
  const missingIds = [
    ...new Set(
      refs
        .filter((ref) => {
          if (ref.source === "custom") return false;
          if (!ref.source) {
            return (
              state.gameMetadata.get(`igdb:${ref.gameId}`)?.igdbId ===
                undefined &&
              state.gameMetadata.get(`community:${ref.gameId}`)?.igdbId ===
                undefined &&
              !canonicalMetadataCheckedIds.has(ref.gameId)
            );
          }
          const metadata = state.gameMetadata.get(
            gameMetadataKey({ id: ref.gameId, source: ref.source }),
          );
          return (
            metadataConflictsWithLocalCache(
              ref.gameId,
              ref.source,
              metadata,
              state.exeCache,
            ) ||
            (metadata?.igdbId === undefined &&
              !canonicalMetadataCheckedIds.has(ref.gameId))
          );
        })
        .map((ref) => ref.gameId),
    ),
  ];
  if (missingIds.length === 0) {
    collapseDuplicateActiveSessions();
    return true;
  }

  missingIds.sort((left, right) => left - right);
  const requestKey = missingIds.join(",");
  const existingRequest = metadataHydrationRequests.get(requestKey);
  if (existingRequest) return existingRequest;

  const request = (async () => {
    try {
      const response = await requestJsonResponse<GameMetadataResponse>(
        `${state.settings.apiEndpoint}/api/games/metadata?ids=${missingIds.join(",")}`,
        { timeoutMs: API_REQUEST_TIMEOUT_MS },
      );
      if (!response.ok) throw responseError(response);

      const body = response.data;
      const games = body.games.filter(
        (game): game is GameMetadata =>
          game.source === "igdb" || game.source === "community",
      );
      for (const id of missingIds) canonicalMetadataCheckedIds.add(id);
      const checkedRefs = refs.filter((ref) => missingIds.includes(ref.gameId));
      stampCanonicalIdsFromMetadata(games, checkedRefs);
      collapseDuplicateActiveSessions();
      logRuntime(`game metadata hydrated count=${body.games.length}`);
      persist();
      return true;
    } catch (error) {
      logRuntime(`game metadata hydration failed: ${formatError(error)}`);
      return false;
    }
  })();
  metadataHydrationRequests.set(requestKey, request);
  try {
    return await request;
  } finally {
    if (metadataHydrationRequests.get(requestKey) === request) {
      metadataHydrationRequests.delete(requestKey);
    }
  }
}

function metadataConflictsWithLocalCache(
  gameId: number,
  source: Game["source"] | undefined,
  metadata: GameMetadata | undefined,
  exeCache: ReadonlyMap<string, ExeCacheEntry>,
) {
  if (!metadata || !source) return false;
  return [...exeCache.values()].some((entry) => {
    if (entry.state !== "matched") return false;
    const referencesMetadata =
      entry.source === source && entry.gameId === gameId
        ? true
        : source === "community" &&
          entry.source === "custom" &&
          entry.communitySuggestionId === gameId;
    return (
      referencesMetadata &&
      gameMetadataConflictsWithRef(metadata, {
        gameName: entry.gameName,
        coverUrl: entry.coverUrl,
      })
    );
  });
}

function stampCanonicalIdsFromMetadata(
  games: GameMetadata[],
  authoritativeRefs: Array<{
    gameId: number;
    source?: Game["source"];
  }> = [],
) {
  useAppStore.setState((state) => {
    const gameMetadata = new Map(state.gameMetadata);
    let changed = false;
    for (const ref of authoritativeRefs) {
      if (ref.source !== "igdb" && ref.source !== "community") continue;
      const key = gameMetadataKey({ id: ref.gameId, source: ref.source });
      const returned = games.some(
        (game) => game.id === ref.gameId && game.source === ref.source,
      );
      if (!returned && gameMetadata.delete(key)) changed = true;
    }
    for (const game of games) {
      const key = gameMetadataKey(game);
      const existing = gameMetadata.get(key);
      if (
        existing?.id === game.id &&
        existing.source === game.source &&
        existing.name === game.name &&
        existing.coverUrl === game.coverUrl &&
        existing.igdbId === game.igdbId
      ) {
        continue;
      }
      gameMetadata.set(key, game);
      changed = true;
    }

    const exeCache = new Map(state.exeCache);
    for (const [key, entry] of exeCache) {
      if (entry.state !== "matched") continue;
      const metadata =
        entry.source === "custom" && entry.communitySuggestionId !== undefined
          ? gameMetadata.get(`community:${entry.communitySuggestionId}`)
          : entry.gameId !== undefined &&
              (entry.source === "igdb" || entry.source === "community")
            ? gameMetadata.get(
                gameMetadataKey({ id: entry.gameId, source: entry.source }),
              )
            : undefined;
      if (
        metadata &&
        gameMetadataConflictsWithRef(metadata, {
          gameName: entry.gameName,
          coverUrl: entry.coverUrl,
        })
      ) {
        if (entry.igdbId !== undefined) {
          const { igdbId: _staleIgdbId, ...repaired } = entry;
          exeCache.set(key, repaired);
          changed = true;
        }
      } else if (entry.igdbId === undefined && metadata?.igdbId !== undefined) {
        exeCache.set(key, { ...entry, igdbId: metadata.igdbId });
        changed = true;
      }
    }

    const resolveIgdbId = createGameIdentityResolver(
      gameMetadata,
      exeCache,
      state.libraryImports,
    );
    let activeSessionsChanged = false;
    const repairedActiveSessions = state.activeSessions.map((session) => {
      const resolvedIgdbId = resolveIgdbId(
        session.gameId,
        session.source,
        session.gameName,
      );
      const igdbId =
        resolvedIgdbId === null
          ? undefined
          : (session.igdbId ?? resolvedIgdbId ?? undefined);
      if (igdbId === session.igdbId) return session;
      changed = true;
      activeSessionsChanged = true;
      return { ...session, igdbId };
    });
    const activeSessions = activeSessionsChanged
      ? repairedActiveSessions
      : state.activeSessions;
    let recentSessionsChanged = false;
    const repairedRecentSessions = state.recentSessions.map((session) => {
      if (session.igdbId === undefined) return session;
      const resolvedIgdbId = resolveIgdbId(
        session.gameId,
        session.source,
        session.gameName,
      );
      if (resolvedIgdbId !== null) return session;
      changed = true;
      recentSessionsChanged = true;
      const { igdbId: _staleIgdbId, ...repaired } = session;
      return repaired;
    });
    const recentSessions = recentSessionsChanged
      ? repairedRecentSessions
      : state.recentSessions;
    if (!changed) return state;
    return { gameMetadata, exeCache, activeSessions, recentSessions };
  });
}

async function backfillCanonicalGameIds() {
  if (canonicalBackfillDone) return true;
  if (canonicalBackfillInFlight) return canonicalBackfillInFlight;
  canonicalBackfillInFlight = hydrateGameMetadata([]).then((succeeded) => {
    if (succeeded) canonicalBackfillDone = true;
    return succeeded;
  });
  try {
    return await canonicalBackfillInFlight;
  } finally {
    canonicalBackfillInFlight = undefined;
  }
}

async function requestProcessScan(reason: string) {
  if (isPersistenceSuspended()) return;
  // Before anything ends a session or folds a running app's time.
  skipTimeAsleep();
  if (scanInFlight) {
    scanQueued = true;
    logRuntime(`scan ${reason} queued; scan already running`);
    return scanInFlight;
  }

  scanInFlight = runQueuedProcessScans(reason);
  return scanInFlight;
}

async function runQueuedProcessScans(initialReason: string) {
  let reason = initialReason;
  try {
    do {
      scanQueued = false;
      await runProcessScan(reason);
      reason = "queued";
    } while (scanQueued && !isPersistenceSuspended());
  } catch (error) {
    logRuntime(`scan ${reason} failed: ${formatError(error)}`);
    useAppStore.getState().setProcessScanError(formatError(error));
    useAppStore
      .getState()
      .setRuntimeError(
        t("Process scan failed: {{error}}", { error: formatError(error) }),
      );
  } finally {
    scanInFlight = undefined;
  }
}

async function runProcessScan(reason: string) {
  logRuntime(`scan ${reason} requested`);
  const processes = await invoke<ProcessSnapshot[]>("scan_processes");
  logRuntime(`scan ${reason} returned ${processes.length}`);
  await handleProcessSnapshot(processes);
}

function readPersisted(): PersistedState {
  return sanitizePersistedShape(
    readPersistedRecord(() => {
      logRuntime("persisted state parse failed; saving paused");
      savedDataUnreadable = true;
      blockPersistenceAfterFailedLoad();
    }),
  ) as PersistedState;
}

/** A journal's counters as saved, minus anything broken (counters.ts). */
function sanitizeJournalCounters(journals: Record<string, GameJournal>) {
  let next: Record<string, GameJournal> | undefined;
  for (const [key, journal] of Object.entries(journals)) {
    if (
      journal.counters === undefined &&
      journal.controllerCounterId === undefined
    )
      continue;
    const counters =
      journal.counters === undefined
        ? undefined
        : sanitizeGameCounters(journal.counters);
    const controller = journal.controllerCounterId;
    const controllerCounterId =
      typeof controller === "string" || controller === null
        ? controller
        : undefined;
    const {
      counters: _counters,
      controllerCounterId: _controller,
      ...rest
    } = journal;
    next ??= { ...journals };
    next[key] = {
      ...rest,
      ...(counters ? { counters } : {}),
      ...(controllerCounterId !== undefined ? { controllerCounterId } : {}),
    };
  }
  return next ?? journals;
}

function normalizePersistedActiveSessions(persisted: PersistedState) {
  const sessions = persisted.activeSessions ?? [];
  if (persisted.activeSession) sessions.push(persisted.activeSession);

  // Earlier versions kept one session per executable, so a game with several
  // executables was counted twice.
  return dedupeSessionsByGame(
    sessions.map((session) => ({
      ...withCounts(
        inferSuggestionStatus(session),
        sanitizeCounts(session.counts),
      ),
      checkpointedAt: session.checkpointedAt ?? session.startedAt,
      // The console kept going while PlayCounter was closed: a timer keeps
      // counting from its start.
      recoveredFromCheckpoint: !session.timer,
    })),
  );
}

function inferSuggestionStatus<
  T extends {
    communitySuggestionId?: number;
    communitySuggestionVerified?: boolean;
    communitySuggestionStatus?: ContributionStatus;
  },
>(value: T): T {
  if (
    value.communitySuggestionId === undefined ||
    value.communitySuggestionStatus !== undefined
  ) {
    return value;
  }
  return {
    ...value,
    communitySuggestionStatus: value.communitySuggestionVerified
      ? "verified"
      : "pending",
  };
}

// One game, one session - regardless of how many of its executables run. Of
// several sessions on the same game the earliest wins; the others cover the
// same playtime and would double-count it.
function dedupeSessionsByGame(sessions: ActiveSession[]) {
  const byGame = new Map<string, ActiveSession>();
  for (const session of sessions) {
    const key = sessionIdentityKey(session);
    const existing = byGame.get(key);
    if (
      existing &&
      Date.parse(existing.startedAt) <= Date.parse(session.startedAt)
    ) {
      continue;
    }
    byGame.set(key, session);
  }
  return [...byGame.values()];
}

// Two executables of one game can each end up with a session, e.g. when a
// community suggestion for the second exe gets approved and both exes start
// pointing at the same game.
function collapseDuplicateActiveSessions() {
  const sessions = useAppStore.getState().activeSessions;
  const deduped = dedupeSessionsByGame(sessions);
  if (deduped.length === sessions.length) return sessions;

  useAppStore.setState({ activeSessions: deduped });
  logRuntime(
    `merged ${sessions.length - deduped.length} duplicate active session(s) into one per game`,
  );
  return deduped;
}

function canResumeRecoveredSession(
  session: ActiveSession,
  processes: ProcessSnapshot[],
) {
  const checkpointMs = Date.parse(session.checkpointedAt);
  if (!Number.isFinite(checkpointMs) || checkpointMs > Date.now()) return false;

  // Matching the game alone is insufficient: it may have stopped and restarted
  // during our absence. A currently running process that predates the last
  // checkpoint proves continuity. Check all of the game's executables, not
  // just the primary one (a launcher/client can exit while another remains).
  // Missing/invalid start times cannot justify crediting an unobserved gap.
  return processes.some(
    ({ startedAtUnix }) =>
      typeof startedAtUnix === "number" &&
      Number.isFinite(startedAtUnix) &&
      startedAtUnix > 0 &&
      startedAtUnix * 1000 <= checkpointMs,
  );
}

function checkpointActiveSessionIfDue(session: ActiveSession) {
  if (
    !session.recoveredFromCheckpoint &&
    Date.now() - Date.parse(session.checkpointedAt) <
      SESSION_CHECKPOINT_INTERVAL_MS
  ) {
    return;
  }

  const checkpointedAt = new Date().toISOString();
  updateActiveSession({
    ...session,
    checkpointedAt,
    recoveredFromCheckpoint: false,
  });
  verboseRuntime(
    `session checkpoint ${session.gameName} durationSeconds=${playedSeconds(
      session,
      Date.parse(checkpointedAt),
    )}${session.pausedAt ? " paused" : ""}`,
  );
}

function recoveredSessionEndAt(session: ActiveSession) {
  return session.recoveredFromCheckpoint ? session.checkpointedAt : undefined;
}

function isCustomSession(session: Pick<ActiveSession, "source" | "gameId">) {
  return session.source === "custom" || session.gameId < 0;
}

// A session belongs to a game, not to an executable: a game started through
// several executables is one session, and its `exeName` is only the executable
// that opened it.
function activeSessionKey(
  gameId: number,
  source: ActiveSession["source"],
  igdbId?: number,
) {
  return canonicalGameKey({ gameId, source, igdbId });
}

function sessionIdentityKey(
  session: Pick<ActiveSession, "gameId" | "source" | "igdbId">,
) {
  return activeSessionKey(session.gameId, session.source, session.igdbId);
}

/** A running game's processes in the last scan; the live timer sits in the
 *  corner of their window. */
function runningGamePids(session: ActiveSession) {
  return (runningGameProcesses.get(sessionIdentityKey(session)) ?? [])
    .flatMap((process) => (process.pid === undefined ? [] : [process.pid]))
    .sort((left, right) => left - right);
}

function updateActiveSession(session: ActiveSession) {
  const key = sessionIdentityKey(session);
  useAppStore.setState((state) => ({
    activeSessions: state.activeSessions.map((active) =>
      // The caller's copy can predate a note written, a pause pressed or a
      // count meanwhile; the tracker never changes any of them itself.
      sessionIdentityKey(active) === key
        ? {
            ...session,
            note: active.note,
            pausedAt: active.pausedAt,
            pausedMs: active.pausedMs,
            pauseKind: active.pauseKind,
            resumedAt: active.resumedAt,
            counts: active.counts,
            lastCounterId: active.lastCounterId,
          }
        : active,
    ),
  }));
}

function removeActiveSession(session: ActiveSession) {
  const key = sessionIdentityKey(session);
  useAppStore.setState((state) => ({
    activeSessions: state.activeSessions.filter(
      (active) => sessionIdentityKey(active) !== key,
    ),
  }));
}

let trayLabelsLocale: string | null = null;

function syncTrayNowPlaying() {
  // The tray's own entries follow the language: send them again when it changes.
  if (trayLabelsLocale !== appLocale()) {
    trayLabelsLocale = appLocale();
    void invoke("set_tray_labels", {
      open: t("Open PlayCounter"),
      quit: t("Quit PlayCounter"),
    }).catch((error) => {
      logRuntime(`tray labels failed: ${formatError(error)}`);
    });
  }
  void invoke("update_tray_now_playing", { status: trayStatus() }).catch(
    (error) => {
      logRuntime(`tray update failed: ${formatError(error)}`);
    },
  );
}

/** "Playing Elden Ring - 1h 2m (+1 more)" in the app's language. */
function trayStatus() {
  const named = useAppStore
    .getState()
    .activeSessions.filter((session) => session.gameName.trim());
  const first = named[0];
  if (!first) return t("No game active");
  const values = {
    game: first.gameName.trim(),
    duration: trayDuration(playedSeconds(first, Date.now())),
  };
  const status = first.pausedAt
    ? t("Paused {{game}} - {{duration}}", values)
    : t("Playing {{game}} - {{duration}}", values);
  return named.length > 1
    ? t("{{status}} (+{{count}} more)", { status, count: named.length - 1 })
    : status;
}

function trayDuration(seconds: number) {
  if (sessionTimeHidden())
    return t("{{hours}}h {{minutes}}m", {
      hours: HIDDEN_DIGITS,
      minutes: HIDDEN_DIGITS,
    });
  const totalMinutes = Math.floor(seconds / 60);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours > 0) return t("{{hours}}h {{minutes}}m", { hours, minutes });
  if (minutes > 0) return t("{{minutes}}m", { minutes });
  return t("<1m");
}

function scheduleTraySync() {
  if (trayTimer) window.clearInterval(trayTimer);
  trayTimer = undefined;

  if (useAppStore.getState().activeSessions.length === 0) return;

  trayTimer = window.setInterval(() => {
    syncTrayNowPlaying();
  }, 15_000);
}

// Local id for an executable that was shared as a community suggestion: the id
// already used by another executable of the same suggestion, or a fresh one.
function sharedCustomGameId(exeName: string, communitySuggestionId: number) {
  const sibling = [...useAppStore.getState().exeCache.values()].find(
    (entry) =>
      entry.state === "matched" &&
      entry.source === "custom" &&
      entry.communitySuggestionId === communitySuggestionId &&
      entry.exeName.toLowerCase() !== exeName.toLowerCase() &&
      entry.gameId !== undefined,
  );
  return sibling?.gameId ?? customGameId(exeName);
}

function customGameId(exeName: string) {
  return customLocalGameId(exeName);
}

export function renameCustomGame(gameId: number, gameName: string) {
  const name = gameName.trim();
  if (!name) return;
  useAppStore.setState((state) => {
    const exeCache = new Map(state.exeCache);
    const emulatorMappings = new Map(state.emulatorMappings);

    for (const [key, entry] of exeCache) {
      if (
        entry.state === "matched" &&
        entry.source === "custom" &&
        entry.gameId === gameId
      ) {
        exeCache.set(key, { ...entry, gameName: name });
      }
    }

    for (const [key, mapping] of emulatorMappings) {
      if (
        mapping.decision === "game" &&
        mapping.source === "custom" &&
        mapping.gameId === gameId
      ) {
        emulatorMappings.set(key, { ...mapping, gameName: name });
      }
    }

    return {
      exeCache,
      emulatorMappings,
      activeSessions: state.activeSessions.map((session) =>
        session.gameId === gameId && isCustomSession(session)
          ? { ...session, gameName: name }
          : session,
      ),
      recentSessions: state.recentSessions.map((session) =>
        session.gameId === gameId && isCustomSession(session)
          ? { ...session, gameName: name }
          : session,
      ),
    };
  });
  logRuntime(`custom game renamed gameId=${gameId} -> ${name}`);
  persist();
}

/** Only https image URLs survive; anything else is dropped silently. */
function sanitizeCustomHeroArt(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object") return {};
  const result: Record<string, string> = {};
  for (const [key, url] of Object.entries(value as Record<string, unknown>)) {
    if (
      typeof url === "string" &&
      // SteamGridDB picks, or uploaded files served by the asset protocol
      // (http://asset.localhost on Windows, asset://localhost elsewhere).
      /^(https:\/\/|http:\/\/asset\.localhost\/|asset:\/\/localhost\/)/.test(
        url,
      ) &&
      /^[a-z]+:-?\d+$/.test(key)
    ) {
      result[key] = url;
    }
  }
  return result;
}

/** Same rules, for keys in the personal identity form (igdb#… or source:id). */
function sanitizeCustomCoverArt(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object") return {};
  const result: Record<string, string> = {};
  for (const [key, url] of Object.entries(value as Record<string, unknown>)) {
    if (
      typeof url === "string" &&
      // SteamGridDB picks, or uploaded files served by the asset protocol
      // (http://asset.localhost on Windows, asset://localhost elsewhere).
      /^(https:\/\/|http:\/\/asset\.localhost\/|asset:\/\/localhost\/)/.test(
        url,
      ) &&
      /^(igdb#\d+|[a-z]+:-?\d+)$/.test(key)
    ) {
      result[key] = url;
    }
  }
  return result;
}

function updateCustomGameCover(gameId: number, coverUrl: string) {
  useAppStore.setState((state) => {
    const exeCache = new Map(state.exeCache);
    const emulatorMappings = new Map(state.emulatorMappings);

    for (const [key, entry] of exeCache) {
      if (
        entry.state === "matched" &&
        entry.source === "custom" &&
        entry.gameId === gameId
      ) {
        exeCache.set(key, { ...entry, coverUrl });
      }
    }

    for (const [key, mapping] of emulatorMappings) {
      if (
        mapping.decision === "game" &&
        mapping.source === "custom" &&
        mapping.gameId === gameId
      ) {
        emulatorMappings.set(key, { ...mapping, coverUrl });
      }
    }

    return {
      exeCache,
      emulatorMappings,
      activeSessions: state.activeSessions.map((session) =>
        session.gameId === gameId && isCustomSession(session)
          ? { ...session, coverUrl }
          : session,
      ),
      // Recorded sessions drive the library card's cover, so they must
      // follow too - otherwise a cleared/changed cover keeps showing.
      recentSessions: state.recentSessions.map((session) =>
        session.gameId === gameId && isCustomSession(session)
          ? { ...session, coverUrl }
          : session,
      ),
    };
  });
}

function coverExtension(file: File | Blob) {
  const mimeExtension = {
    "image/png": "png",
    "image/jpeg": "jpg",
    "image/webp": "webp",
  }[file.type];

  if (mimeExtension) return mimeExtension;
  if (!(file instanceof File)) return null;

  const match = /\.([a-z0-9]+)$/i.exec(file.name);
  const extension = match?.[1]?.toLowerCase();
  if (extension === "jpeg") return "jpg";
  if (extension === "jpg" || extension === "png" || extension === "webp") {
    return extension;
  }

  return null;
}

function createSessionId() {
  nextSessionSequence = (nextSessionSequence + 1) % 1000;
  return Date.now() * 1000 + nextSessionSequence;
}

function uniqueProcesses(processes: ProcessSnapshot[]) {
  // Keep each running instance for scoped matching, overlay targeting, and
  // recovery continuity. Older snapshots without PIDs can still use the path.
  return [
    ...new Map(
      processes.map((process) => [
        process.pid !== undefined
          ? `pid:${process.pid}`
          : process.exePath
            ? `path:${process.exePath}`
            : `name:${process.exeName.toLowerCase()}`,
        process,
      ]),
    ).values(),
  ].sort((a, b) => a.exeName.localeCompare(b.exeName));
}

function* processLookupBatches(processes: ProcessSnapshot[]) {
  // The API/cache still resolve executable names. Query each key once, then
  // apply the result to every instance without discarding its path or PID.
  const items = [
    ...new Map(
      processes.map((process) => [processCacheKey(process), process]),
    ).values(),
  ].map((process) => ({
    key: processCacheKey(process),
    identifiers: processIdentifiers(process),
  }));
  for (
    let offset = 0;
    offset < items.length;
    offset += MATCH_PROCESSES_BATCH_SIZE
  ) {
    yield items.slice(offset, offset + MATCH_PROCESSES_BATCH_SIZE);
  }
}

function processCacheKey(process: ProcessSnapshot) {
  return process.exeName.toLowerCase();
}

function processIdentifiers(process: ProcessSnapshot): ProcessIdentifier[] {
  const platform = detectProcessPlatform(process);
  const identifiers: ProcessIdentifier[] = [];

  if (platform === "windows") {
    addIdentifier(identifiers, platform, "exe", process.exeName);
    return identifiers;
  }

  if (platform === "macos") {
    const appBundle = macosAppBundleName(process.exePath);
    if (appBundle)
      addIdentifier(identifiers, platform, "app_bundle", appBundle);
    addIdentifier(identifiers, platform, "process_name", process.exeName);
    return identifiers;
  }

  const steamAppId = linuxSteamAppId(process.exePath);
  if (steamAppId)
    addIdentifier(identifiers, platform, "steam_app_id", steamAppId);
  if (/\.exe$/i.test(process.exeName)) {
    addIdentifier(identifiers, platform, "wine_exe", process.exeName);
  }
  if (process.exePath) {
    addIdentifier(
      identifiers,
      platform,
      "executable_path",
      normalizeProcessPath(process.exePath),
    );
  }
  addIdentifier(identifiers, platform, "executable_name", process.exeName);

  return identifiers;
}

function detectProcessPlatform(process: ProcessSnapshot): Platform {
  const path = process.exePath ?? "";
  if (path.includes("\\") || /\.exe$/i.test(process.exeName)) return "windows";
  if (path.includes(".app/Contents/MacOS/")) return "macos";

  const userAgent = navigator.userAgent.toLowerCase();
  const navigatorPlatform = navigator.platform.toLowerCase();
  if (userAgent.includes("mac") || navigatorPlatform.includes("mac")) {
    return "macos";
  }
  return "linux";
}

function addIdentifier(
  identifiers: ProcessIdentifier[],
  platform: Platform,
  kind: ProcessIdentifier["kind"],
  value: string,
) {
  const trimmed = value.trim();
  const normalized = trimmed.toLowerCase();
  if (!trimmed) return;
  if (
    identifiers.some(
      (identifier) =>
        identifier.platform === platform &&
        identifier.kind === kind &&
        identifier.value.toLowerCase() === normalized,
    )
  ) {
    return;
  }
  identifiers.push({ platform, kind, value: trimmed });
}

function macosAppBundleName(path: string | null) {
  if (!path) return null;
  const match = /(^|\/)([^/]+\.app)\/Contents\/MacOS\//i.exec(path);
  return match?.[2] ?? null;
}

function linuxSteamAppId(path: string | null) {
  if (!path) return null;
  const compatMatch = /\/steamapps\/compatdata\/(\d+)\//i.exec(path);
  if (compatMatch?.[1]) return compatMatch[1];

  const appManifestMatch = /\/steamapps\/appmanifest_(\d+)\.acf$/i.exec(path);
  return appManifestMatch?.[1] ?? null;
}

function normalizeProcessPath(path: string) {
  return path.replace(/\\/g, "/").toLowerCase();
}

function formatError(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

function logRuntime(message: string) {
  useAppStore.getState().addRuntimeLogEntry(message);
}

function verboseRuntime(message: string) {
  if (useAppStore.getState().settings.verboseLogs) logRuntime(message);
}

function formatExeSample(processes: ProcessSnapshot[]) {
  if (processes.length === 0) return "none";
  const sample = processes
    .slice(0, 12)
    .map((process) => process.exeName)
    .join(", ");
  return processes.length > 12
    ? `${sample}, +${processes.length - 12} more`
    : sample;
}
