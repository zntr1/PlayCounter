import { createPersonalLibraryActions } from "./personalLibraryStore";
import type {
  ContributionCounts,
  ContributionStatus,
  CoverQuality,
  DesktopViewId,
  EmulatorLaunchContext,
  FeedbackReply,
  Game,
  GameSource,
  IdentifierFlagReason,
  LibraryFeaturedGame,
  LibraryStatCardId,
  LiveTimerCorner,
  PlaytimeShown,
  Session,
  Settings,
  Theme,
  ClockFormat,
} from "@playcounter/shared";
import { create } from "zustand";
import { setPlaytimeShown } from "./playtimeVisibility";
import {
  gameSecondsKey,
  gameSecondsRefFromKey,
  isConsoleSession,
} from "./gameSeconds";
import {
  DEFAULT_CONTENT_SCALE,
  DEFAULT_MENU_SCALE,
  normalizeInterfaceScale,
} from "./interfaceScale";
import {
  anchorDiscoveredReviewReminder,
  DISCOVERED_REVIEW_REMINDER_ID,
  type DiscoveredReviewReminder,
} from "./discoveredReminder";
import type { AppNotification, FeedbackReplyCursor } from "./notifications";
import type { InstallPresenceMarker } from "./installPresence";
import type { AwardedMilestone } from "./milestones";
import {
  EMPTY_CONTRIBUTION_COUNTS,
  feedbackReplyNotification,
} from "./notifications";
import {
  createPersistedPayload,
  persistAppState,
  writePersistedRecord,
  type PersistableAppState,
  type PersistedProjection,
} from "./persistence";
import { toggleCollapsedSection } from "./sectionCollapse";
import { splitStoredSessions } from "./sessionPersistence";
import { applyTheme, normalizeAccentColor } from "./theme";
import { applyFormats, applyLanguage, formatNumericDate, getT, type LanguageSetting } from "./i18n";
import type {
  EmulatorMapping,
  EmulatorObservation,
  ForegroundApp,
  KnownEmulator,
} from "./emulators/types";
import { findTour } from "./ui/tour/tourDefinitions";
import { manualLaunchTargetKey } from "./gameLaunch";
import { launchWayChoiceKey, type LaunchWay } from "./launchWay";
import type {
  EmulatorBinaryEntry,
  EmulatorLaunchCandidate,
  EmulatorLaunchTarget,
} from "./emulatorLaunch";
import { stepView } from "./ui/tour/tourNavigation";
import {
  DEFAULT_SETTINGS_GROUP,
  type SettingsGroupId,
} from "./ui/views/settings/settingsGroups";
import type { InstallSource } from "./installSource";
import type { UpdateCheckResult } from "./updater";
import type {
  LibraryImportEntry,
  LibraryInstallEntry,
  IgnoredExeFolder,
  PlayCounterLibraryEntry,
  ScopedExeLink,
} from "./library/types";
import { libraryEntryKey } from "./library/types";
import { scopedExeLinkKey } from "./library/scopedLinks";
import { isGenericExeName } from "./library/exeCandidates";
import type { KeptLoginService } from "./library/keptLogins";
import type { LocalLinkRef } from "./localLinks";
import type { RejectedGameFile } from "./rejectedGameFiles";
import {
  defaultTourProgress,
  markTourCompleted,
  markWelcomeSeen,
  type TourProgress,
} from "./ui/tour/tourState";
import { normalizeProfile, type PlayerProfile } from "./account/profile";
import {
  DEFAULT_IMPORT_PROVIDER,
  type BuiltinImportProviderId,
} from "./library/importProviders";
import { dismissLauncherGames } from "./library/libraryAutoAddState";
import type { LibraryTabId } from "./ui/libraryTabs";
import {
  isLibraryGridColumns,
  type MyGamesCardSize,
} from "./ui/myGamesPresentation";
import { DEFAULT_LIBRARY_STAT_CARD_IDS } from "./ui/myGamesStats";
import { NEW_GAME_WINDOW_MS, type MyGamesSortKey } from "./ui/myGamesSort";
import type { ToolUsage } from "./toolUsage";
import {
  archiveCounts,
  clearArchivedCounts,
  rekeyArchivedCounts,
  type ArchivedCounts,
} from "./counters";
import {
  archivePlaythroughSeconds,
  journalKeysByGame,
  readJournal,
  rekeyJournal,
  type GameJournal,
  type GameStatus,
  type GameStatusChange,
  type GameTier,
  type JournalKeysByGame,
  type JournalTarget,
  type PersonalShelf,
  type Playthrough,
} from "./personalLibrary";

const t = getT("tracker");

export type ViewId = DesktopViewId;

export type ProcessSnapshot = {
  exeName: string;
  exePath: string | null;
  pid?: number;
  startedAtUnix?: number;
  emulatorId?: string | null;
  commandLine?: string[] | null;
  workingDirectory?: string | null;
  windowTitle?: string | null;
  openFiles?: string[] | null;
  recentFile?: string | null;
  foregroundApp?: ForegroundApp | null;
};

export type ActiveSession = {
  id: number;
  /** Absent for the game's built-in default playthrough. */
  playthroughId?: string;
  gameId: number;
  igdbId?: number;
  gameName: string;
  exeName: string;
  coverUrl: string;
  source?: GameSource;
  communitySuggestionId?: number;
  communitySuggestionVerified?: boolean;
  communitySuggestionStatus?: ContributionStatus;
  communitySuggestionNote?: string;
  startedAt: string;
  checkpointedAt: string;
  recoveredFromCheckpoint?: boolean;
  emulator?: EmulatorLaunchContext;
  /** Written while playing; moves to the finished session. */
  note?: string;
  /** Counted while playing (counters.ts); moves to the finished session. */
  counts?: Record<string, number>;
  /** The counter counted last: "Take one back" takes from it. */
  lastCounterId?: string;
  /** Started by hand for play away from this PC (a console). No process
   *  starts or ends it, only Stop; it is saved as a manual session. */
  timer?: true;
  /** Set while paused by the player: the game may still run, but nothing
   *  counts until Resume (sessionTime.ts). */
  pausedAt?: string;
  /** Earlier pauses of this session, added up. */
  pausedMs?: number;
  /** "away": the running pause came from auto pause (autoPause.ts), so input
   *  at the game ends it. Absent for a pause the player made. */
  pauseKind?: "away";
  /** When the session last began counting again: a Resume, or the PC waking
   *  up (sleepGap.ts). A pause dated back never reaches before it. */
  resumedAt?: string;
  /** Seen running on a PlayStation console through Sony's presence. No
   *  process starts or ends it; its checkpoint is the last sighting, and it is
   *  saved as a "playstation" session (playstationLive.ts). */
  console?: "PS5" | "PS4";
};

export type AmbiguousProcessMatch = {
  exeName: string;
  exePath: string | null;
  candidates: Game[];
  /** Database games left out after the first ones (Game.exe has thousands);
   *  the user searches for those. */
  hiddenCandidateCount?: number;
  detectedAt: string;
  endedAt?: string;
  /** Time the PC slept while the exe waited here (sleepGap.ts); the session
   *  it becomes leaves it out. */
  pausedMs?: number;
  /** When the PC last woke up while the exe waited here. */
  resumedAt?: string;
  // When the candidates were last fetched; gates re-querying the match API.
  lastCheckedAt?: string;
  flagReason?: IdentifierFlagReason;
};

export type GameMetadata = {
  id: number;
  igdbId?: number;
  name: string;
  coverUrl: string;
  releaseYear?: number;
  platforms?: string[];
  source: Exclude<GameSource, "custom">;
};

export type ExeCacheEntry = {
  exeName: string;
  /** "tool": software such as Discord or a launcher. Never "matched", so no
   *  game code path (sessions, library, history) sees it; its time goes to
   *  the Software page (toolUsage). Game fields name the tool. */
  state: "matched" | "unmatched" | "blacklisted" | "tool";
  gameId?: number;
  igdbId?: number;
  gameName?: string;
  coverUrl?: string;
  source?: GameSource;
  /** Provenance of the executable mapping, separate from game identity. */
  identifierSource?: GameSource;
  pendingCommunityGame?: Game;
  communitySuggestionId?: number;
  communitySuggestionVerified?: boolean;
  communitySuggestionStatus?: ContributionStatus;
  communitySuggestionNote?: string;
  shareState?: "unshared" | "failed";
  libraryProvider?: LibraryImportEntry["provider"];
  libraryExternalId?: string;
  communityUpgradeGame?: Game;
  dismissedCommunityUpgradeGameId?: number;
  // IGDB and community ids come from separate sequences and can collide, so a
  // dismissal is only valid together with the source it was recorded for.
  // Entries persisted before this field existed were always community.
  dismissedCommunityUpgradeSource?: GameSource;
  lastCheckedAt: string;
  /** When this exe first became a matched game, for "Recently added". A
   *  rematch keeps it; entries matched before it existed have none. */
  addedAt?: string;
  // Runtime accumulated while this exe is discovered but not yet matched to a
  // game. Folded forward on every scan and credited to the game when the exe is
  // taken over. Deleted when the exe is ignored.
  trackedSeconds?: number;
  // ISO start of the current not-yet-folded running window. The elapsed time
  // since this timestamp is folded into trackedSeconds about once a minute (and
  // added on the fly when read or credited). Cleared on hydrate so time spent
  // while the app was closed is never credited.
  runningSince?: string;
  /** Last seen path of an unmatched executable, so Discovered can show its
   *  folder, icon and product name after it stops. Stays on this PC. */
  exePath?: string;
  /** An unmatched executable that came in with a backup and has not run on
   *  this PC yet. Discovered hides it until it does; its time is kept. */
  fromBackup?: boolean;
};

/** An entry as the pages that show games read it: without the time
 *  Discovered counts for a program that has no game yet. */
export type LibraryExeEntry = Omit<
  ExeCacheEntry,
  "trackedSeconds" | "runningSince"
>;
export type LibraryExeCache = ReadonlyMap<string, LibraryExeEntry>;

const DISCOVERED_TIME: ReadonlySet<string> = new Set<keyof ExeCacheEntry>([
  "trackedSeconds",
  "runningSince",
]);

function sameButDiscoveredTime(before: ExeCacheEntry, after: ExeCacheEntry) {
  if (before === after) return true;
  const left: Record<string, unknown> = before;
  const right: Record<string, unknown> = after;
  for (const key of new Set([...Object.keys(left), ...Object.keys(right)])) {
    if (!DISCOVERED_TIME.has(key) && left[key] !== right[key]) return false;
  }
  return true;
}

function sameListButDiscoveredTime(
  before: ReadonlyMap<string, ExeCacheEntry>,
  after: ReadonlyMap<string, ExeCacheEntry>,
) {
  if (before.size !== after.size) return false;
  const earlier = before.entries();
  for (const [key, entry] of after) {
    const [earlierKey, earlierEntry] = earlier.next().value!;
    if (earlierKey !== key || !sameButDiscoveredTime(earlierEntry, entry)) {
      return false;
    }
  }
  return true;
}

/* The program list for every page that shows games. A running program in
 * Discovered saves its counted time into its entry about once a minute
 * (accumulateUnmatchedRuntime in tracker.ts). No page that shows games reads
 * that time. So a list that differs from the one handed out last only in it
 * is handed out as that earlier list, and My Games and its cards are not
 * drawn again. Any other difference hands out the store's list as it is.
 * Discovered and Software read state.exeCache itself. */
export function createLibraryExeCacheSelector() {
  let asked: ReadonlyMap<string, ExeCacheEntry> | undefined;
  let handedOut: ReadonlyMap<string, ExeCacheEntry> | undefined;
  return (state: {
    exeCache: ReadonlyMap<string, ExeCacheEntry>;
  }): LibraryExeCache => {
    if (state.exeCache !== asked) {
      asked = state.exeCache;
      if (!handedOut || !sameListButDiscoveredTime(handedOut, asked)) {
        handedOut = asked;
      }
    }
    return handedOut!;
  };
}

/** The app's own program list, read that way. Hooks that also run on a
 *  guide's practice library use useLibraryExeCache instead. */
export const selectLibraryExeCache = createLibraryExeCacheSelector();

export type LaunchTargetOwner = {
  gameId: number;
  source: GameSource | null;
};

export type LaunchTarget = {
  exeName: string;
  path: string;
  owner: LaunchTargetOwner;
};

export function canSwitchApprovedSuggestionToCommunity(value: {
  source?: GameSource | null;
  communitySuggestionId?: number;
  communitySuggestionVerified?: boolean;
}) {
  return (
    value.source === "custom" &&
    value.communitySuggestionId !== undefined &&
    value.communitySuggestionVerified === true
  );
}

/**
 * Who matched a file to its game: IGDB, the community, or the user himself
 * ("custom"). Not where the game's name and cover come from (`source`): the
 * file of an IGDB game can be known to the community only, and the card's
 * badge, Report and Convert all ask about the file.
 */
export function fileMatchSource(link: {
  source?: GameSource | null;
  identifierSource?: GameSource | null;
}): GameSource | undefined {
  return link.identifierSource ?? link.source ?? undefined;
}

export function canSuggestCustomGameToCommunity(value: {
  source?: GameSource | null;
  exeName?: string | null;
  communitySuggestionId?: number;
  communitySuggestionStatus?: ContributionStatus;
}) {
  return (
    value.source === "custom" &&
    Boolean(value.exeName) &&
    // Game.exe names no game for anyone else: it is never shared.
    !isGenericExeName(value.exeName!) &&
    (value.communitySuggestionId === undefined ||
      value.communitySuggestionStatus === "rejected")
  );
}

export function canCancelCommunitySuggestion(value: {
  source?: GameSource | null;
  exeName?: string | null;
  communitySuggestionId?: number;
  communitySuggestionVerified?: boolean;
  communitySuggestionStatus?: ContributionStatus;
}) {
  if (
    value.source !== "custom" ||
    !value.exeName ||
    value.communitySuggestionId === undefined
  ) {
    return false;
  }

  const status =
    value.communitySuggestionStatus ??
    (value.communitySuggestionVerified ? "verified" : "pending");
  return status === "pending";
}

/** Dates an exe the moment it becomes a matched game. A rewrite of a match
 *  (rematch, upgrade) keeps the first date, or keeps it undated. */
export function withAddedAt(
  entry: ExeCacheEntry,
  previous: ExeCacheEntry | undefined,
): ExeCacheEntry {
  if (entry.state !== "matched" || entry.addedAt) return entry;
  if (previous?.state === "matched") {
    return previous.addedAt ? { ...entry, addedAt: previous.addedAt } : entry;
  }
  return { ...entry, addedAt: new Date().toISOString() };
}

export type PendingCommunitySuggestionTarget = {
  ref: LocalLinkRef;
  exeName: string;
  gameId: number;
};

export function findPendingCommunitySuggestionEntry(
  exeNames: readonly string[],
  exeCache: ReadonlyMap<string, ExeCacheEntry>,
  scopedExeLinks: ReadonlyMap<string, ScopedExeLink> = new Map(),
  /** The game's ids: another game's folder link can share the exe name. */
  owners?: readonly { gameId: number; source: GameSource | null }[],
): PendingCommunitySuggestionTarget | null {
  if (exeNames.length === 0) return null;
  const wanted = new Set(exeNames.map((exeName) => exeName.toLowerCase()));
  for (const exeName of exeNames) {
    const key = exeName.toLowerCase();
    const entry = exeCache.get(key);
    if (
      entry?.state === "matched" &&
      canCancelCommunitySuggestion({
        source: entry.source,
        exeName: entry.exeName,
        communitySuggestionId: entry.communitySuggestionId,
        communitySuggestionVerified: entry.communitySuggestionVerified,
        communitySuggestionStatus: entry.communitySuggestionStatus,
      })
    ) {
      return {
        ref: { kind: "exe", key },
        exeName: entry.exeName,
        gameId: entry.communitySuggestionId!,
      };
    }
  }
  for (const [key, entry] of scopedExeLinks) {
    if (
      wanted.has(entry.exeName.toLowerCase()) &&
      (!owners ||
        owners.some(
          (owner) =>
            owner.gameId === entry.gameId && owner.source === entry.source,
        )) &&
      canCancelCommunitySuggestion({
        source: entry.source,
        exeName: entry.exeName,
        communitySuggestionId: entry.communitySuggestionId,
        communitySuggestionVerified: entry.communitySuggestionVerified,
        communitySuggestionStatus: entry.communitySuggestionStatus,
      })
    ) {
      return {
        ref: { kind: "scoped", key },
        exeName: entry.exeName,
        gameId: entry.communitySuggestionId!,
      };
    }
  }

  return null;
}

export type ApiRequestLogEntry = {
  id: number;
  at: string;
  endpoint: string;
  exeName: string;
  status: "matched" | "unmatched" | "error";
  detail: string;
};

export type RuntimeLogEntry = {
  id: number;
  at: string;
  message: string;
};

/* The runtime log, newest line first, in a store of its own. A scan writes
 * about seven lines, and a write to the app's store runs every selector of
 * every card in My Games: with 400 cards that was 26 ms of every scan
 * (measured on 1.8.0, 2026-12-06). Only Dev tools reads the log. Lines are
 * written with addRuntimeLogEntry. */
export const useRuntimeLog = create<{ entries: RuntimeLogEntry[] }>(() => ({
  entries: [],
}));

export type ProcessScanState = {
  processes: ProcessSnapshot[];
  lastProcessScanAt: string | null;
  lastProcessScanError: string | null;
};

/* Process scan snapshots live in their own store, like useRuntimeLog. Every
 * ~5s scan writes a fresh process list and timestamp; keeping them out of
 * useAppStore avoids running every card selector in My Games on every scan. */
export const useProcessScan = create<ProcessScanState>(() => ({
  processes: [],
  lastProcessScanAt: null,
  lastProcessScanError: null,
}));

/* Software usage time, credited on every ~5s scan while tracked software
 * (Discord, Steam, Spotify, ...) runs. Kept out of useAppStore for the same
 * reason as useRuntimeLog and useProcessScan: only SoftwareView subscribes. */
export const useToolUsage = create<{ toolUsage: ToolUsage }>(() => ({
  toolUsage: {},
}));

export type BackendHealthStatus =
  | "checking"
  | "online"
  | "offline"
  | "reconnecting";

export type BackendHealth = {
  status: BackendHealthStatus;
  checkedAt: string | null;
  detail: string | null;
};

export type Toast = {
  id: number;
  tone: "success" | "error" | "info";
  emoji?: string;
  title: string;
  detail?: string;
  /** One button, e.g. Undo: it runs once and closes the toast. */
  action?: { label: string; run: () => void };
};

export type DesktopOverlaySettingKey =
  | "desktopOverlaysEnabled"
  | "overlayFirstDetections"
  | "overlaySessionStarts"
  | "overlayPlaythroughNames"
  | "overlayGameNotes"
  | "overlayUpdateNote"
  | "overlaySessionSummaries"
  | "overlayMilestones"
  | "overlayActionRequired"
  | "overlayDiscoveries"
  | "overlayShowClock"
  | "liveTimerEnabled"
  | "autoPauseEnabled"
  | "controllerCountingEnabled"
  | "controllerScreenshotEnabled";

export type ActiveTour = {
  tourId: string;
  stepIndex: number;
  returnView: ViewId;
  enteredStepAt: number;
};

export type AppState = {
  gameJournals: Record<string, GameJournal>;
  personalShelves: PersonalShelf[];
  archivedPlaythroughSeconds: Record<string, number>;
  journalTarget: JournalTarget | null;
  openGameJournal: (target: JournalTarget | null) => void;
  updateGameJournal: (
    game: GameIdentityRef,
    patch: Partial<
      Pick<GameJournal, "note" | "favorite" | "status" | "shelfIds">
    >,
  ) => void;
  /** Null clears the tier. */
  setGameTier: (game: GameIdentityRef, tier: GameTier | null) => void;
  /** Null clears the tier. Returns how many games changed. */
  setGameTiers: (
    games: readonly GameIdentityRef[],
    tier: GameTier | null,
  ) => number;
  addGamesToShelf: (
    games: readonly GameIdentityRef[],
    shelfId: string,
  ) => number;
  setGameStatuses: (
    games: readonly GameIdentityRef[],
    status: GameStatus | null,
  ) => GameStatusChange[];
  undoGameStatuses: (changes: readonly GameStatusChange[]) => number;
  createPlaythrough: (game: GameIdentityRef, name: string) => string | null;
  updatePlaythrough: (
    game: GameIdentityRef,
    id: string,
    patch: Partial<Pick<Playthrough, "name" | "note" | "completedAt">>,
  ) => void;
  setActivePlaythrough: (game: GameIdentityRef, id: string | null) => void;
  deletePlaythrough: (game: GameIdentityRef, id: string) => void;
  assignSessionPlaythrough: (sessionId: number, id: string | null) => boolean;
  /** Empty text removes the note. False when the session is gone. */
  setSessionNote: (sessionId: number, note: string) => boolean;
  /** Counts of sessions that left History (counters.ts). */
  archivedCounts: ArchivedCounts;
  /** Moves a counter on a running session, never below 0. The counter's new
   *  count in that session; null when the session or counter is gone. */
  changeSessionCount: (
    sessionId: number,
    counterId: string,
    delta: number,
  ) => number | null;
  /** The new counter's id; null for an empty, taken or too many names. */
  addGameCounter: (game: GameIdentityRef, name: string) => string | null;
  /** False when the name is empty or taken, or the counter is gone. */
  updateGameCounter: (
    game: GameIdentityRef,
    counterId: string,
    patch: { name?: string; shown?: boolean; key?: string | null },
  ) => boolean;
  /** The counter View + D-pad up counts; null: none. */
  setControllerCounter: (
    game: GameIdentityRef,
    counterId: string | null,
  ) => void;
  /** Removes the counter and every count it had, archive included. */
  deleteGameCounter: (game: GameIdentityRef, counterId: string) => void;
  savePersonalShelf: (
    shelf: Omit<PersonalShelf, "id"> & { id?: string },
  ) => string | null;
  deletePersonalShelf: (id: string) => void;
  /** The games a card menu or the selection bar asked a new shelf for: the
   *  New shelf dialog opens, and Save shelf puts them on the shelf, then
   *  calls onSaved. Not persisted. */
  newShelfRequest: NewShelfRequest | null;
  openNewShelf: (request: NewShelfRequest | null) => void;
  activeView: ViewId;
  libraryTab: LibraryTabId;
  libraryImportProvider: BuiltinImportProviderId;
  historyQuery: string;
  historyGameKey: string | null;
  /** The filtered game's name, for its chip in the title bar's search box. */
  historyGameName: string | null;
  /** Library search text. Lives here because the search field sits in the
   *  window's title bar, outside the My Games view. Not persisted. */
  libraryQuery: string;
  /** Bumped when a search from another view opens My Games: the library then
   *  drops the shelf, source and filters it was left on, so the search covers
   *  everything. Not persisted. */
  libraryScopeReset: number;
  installUuid: string | null;
  contributionOwnerUuid: string | null;
  activeSessions: ActiveSession[];
  ambiguousMatches: AmbiguousProcessMatch[];
  emulatorObservations: EmulatorObservation[];
  emulatorMappings: Map<string, EmulatorMapping>;
  knownEmulators: Map<string, KnownEmulator>;
  recentSessions: Session[];
  gameMetadata: Map<string, GameMetadata>;
  ignoredProcesses: Set<string>;
  userIgnoredProcesses: Set<string>;
  userIgnoredProcessesPath: string | null;
  exeCache: Map<string, ExeCacheEntry>;
  libraryImports: Map<string, LibraryImportEntry>;
  playcounterLibrary: Map<string, PlayCounterLibraryEntry>;
  libraryInstalls: Map<string, LibraryInstallEntry>;
  scopedExeLinks: Map<string, ScopedExeLink>;
  ignoredExeFolders: Map<string, IgnoredExeFolder>;
  /** Files the user said don't belong to a game; see rejectedGameFiles.ts. */
  rejectedGameFiles: RejectedGameFile[];
  launchTargets: Map<string, LaunchTarget>;
  manualLaunchTargets: Map<string, LaunchTarget>;
  /** Start with: how Play starts a game on this PC, by game alias. No
   *  entry is Automatic (docs/launch-choice-plan.md). */
  launchWayChoices: Map<string, LaunchWay>;
  /** Startup arguments per game on this PC, by game alias; sent when Play
   *  starts the game's file. */
  launchArguments: Map<string, string>;
  emulatorAutoBinaries: Map<string, EmulatorBinaryEntry>;
  emulatorManualBinaries: Map<string, EmulatorBinaryEntry>;
  emulatorAutoLaunchTargets: Map<string, EmulatorLaunchTarget>;
  emulatorManualLaunchTargets: Map<string, EmulatorLaunchTarget>;
  emulatorLaunchCandidates: Map<string, EmulatorLaunchCandidate>;
  apiRequestLog: ApiRequestLogEntry[];
  blacklist: Set<string>;
  runtimeError: string | null;
  /** False for an error that must stay on screen (saved data that failed to load). */
  runtimeErrorClosable: boolean;
  backendHealth: BackendHealth;
  installPresenceMarker: InstallPresenceMarker | null;
  toasts: Toast[];
  notifications: AppNotification[];
  feedbackReplyCursor: FeedbackReplyCursor | null;
  discoveredReviewReminder: DiscoveredReviewReminder;
  seenContributionStatus: Record<string, ContributionStatus>;
  contributionCounts: ContributionCounts;
  emulatorContributionCounts: ContributionCounts;
  awardedMilestones: AwardedMilestone[];
  milestonesInitializedAt: string | null;
  archivedSeconds: number;
  archivedGameSeconds: Record<string, number>;
  /** The part of archivedGameSeconds from console sessions (PS5 seen live,
   *  timed or logged by hand), so a game's PlayStation side keeps it after
   *  its sessions are archived (docs/psn-import-plan.md). */
  archivedConsoleSeconds: Record<string, number>;
  playtimeAdjustments: Record<string, number>;
  /** Banner art picked by hand, keyed by customHeroArtKey. */
  customHeroArt: Record<string, string>;
  /** Cover art picked by hand; see pickedCovers.ts. */
  customCoverArt: Record<string, string>;
  collapsedSections: string[];
  autoDetectedGameKeys: string[];
  /** IGDB ids of the games answered "Not played" in Memory lane, on this PC
   *  only (docs/nostalgia-discover-plan.md). */
  memoryLaneNotPlayed: number[];
  tourProgress: TourProgress;
  /** What the player picked for their profile; see account/profile.ts. */
  playerProfile: PlayerProfile;
  lastSeenReleaseNotesVersion: string | null;
  hadPersistedStateOnStartup: boolean;
  currentNotesOpen: boolean;
  suppressStartupNotificationsOnce: boolean;
  suppressContributionNotificationsOnce: boolean;
  /** The one-time "PlayCounter is now in German" notice was answered. */
  languageNoticeSeen: boolean;
  /** "Battle.net has no past playtime" was confirmed once on this PC. */
  battleNetPlaytimeNoticeSeen: boolean;
  /** Import scan warnings closed with ×, by their English text. They never
   *  show again; a different warning does. */
  closedScanWarnings: string[];
  /** When "Not now" first hid the Discord invite. It comes back two weeks
   *  later, once. */
  discordInviteSnoozedAt: string | null;
  /** The Discord invite was joined or put off twice; it never opens again. */
  discordInviteDone: boolean;
  activeTour: ActiveTour | null;
  demoResetToken: number;
  helpMenuOpen: boolean;
  /** The group Settings shows. Not saved: Settings opens on General. */
  settingsGroup: SettingsGroupId;
  /** A newer version the update check found, for the About page. */
  availableUpdate: Extract<UpdateCheckResult, { status: "available" }> | null;
  /** Where this copy came from; the Steam copy gets its updates from Steam.
   *  Read at start, not saved. */
  installSource: InstallSource;
  cleanup: (() => void) | null;
  settings: Settings;
  setActiveView: (view: ViewId) => void;
  setSettingsGroup: (group: SettingsGroupId) => void;
  setAvailableUpdate: (
    update: Extract<UpdateCheckResult, { status: "available" }> | null,
  ) => void;
  setInstallSource: (source: InstallSource) => void;
  setLibraryTab: (tab: LibraryTabId) => void;
  setLibraryImportProvider: (provider: BuiltinImportProviderId) => void;
  startTour: (tourId: string) => void;
  goToTourStep: (index: number, resetDemo?: boolean) => void;
  endTour: (outcome: "completed" | "dismissed") => void;
  finishTourAndOpenHelp: () => void;
  setHelpMenuOpen: (open: boolean) => void;
  markTourWelcomeSeen: () => void;
  /** Changes the profile; a field set to undefined goes back to its
   *  "Automatic" or default. */
  updatePlayerProfile: (patch: Partial<PlayerProfile>) => void;
  resetTourProgress: () => void;
  markReleaseNotesSeen: (version: string) => void;
  dismissLanguageNotice: () => void;
  markBattleNetPlaytimeNoticeSeen: () => void;
  closeScanWarnings: (warnings: readonly string[]) => void;
  snoozeDiscordInvite: () => void;
  finishDiscordInvite: () => void;
  openCurrentReleaseNotes: () => void;
  closeCurrentReleaseNotes: (version: string) => void;
  setHistoryQuery: (query: string) => void;
  setLibraryQuery: (query: string) => void;
  searchWholeLibrary: () => void;
  setCustomHeroArt: (key: string, url: string | null) => void;
  setCustomCoverArt: (key: string, url: string | null) => void;
  /** Filters My History to one game; its name shows in the search box. */
  setHistoryGameKey: (key: string | null, name?: string | null) => void;
  adoptInstallIdentity: (installUuid: string) => void;
  setActiveSessions: (sessions: ActiveSession[]) => void;
  setAmbiguousMatch: (match: AmbiguousProcessMatch) => void;
  removeAmbiguousMatch: (exeName: string) => void;
  setEmulatorObservations: (observations: EmulatorObservation[]) => void;
  setEmulatorObservation: (observation: EmulatorObservation) => void;
  removeEmulatorObservation: (key: string) => void;
  setEmulatorMapping: (mapping: EmulatorMapping) => void;
  removeEmulatorMapping: (contentKey: string) => void;
  setKnownEmulator: (emulator: KnownEmulator) => void;
  addSession: (session: Session) => void;
  setGameMetadata: (games: GameMetadata[]) => void;
  setProcesses: (processes: ProcessSnapshot[]) => void;
  setProcessScanError: (error: string | null) => void;
  setIgnoredProcesses: (
    processes: string[],
    userFilePath: string | null,
    userProcesses?: string[],
  ) => void;
  setExeCacheEntry: (entry: ExeCacheEntry) => void;
  removeExeCacheEntry: (exeName: string) => void;
  setLibraryImport: (entry: LibraryImportEntry) => void;
  removeLibraryImport: (
    provider: LibraryImportEntry["provider"],
    externalId: string,
  ) => void;
  setLibraryInstall: (entry: LibraryInstallEntry) => void;
  removeLibraryInstall: (
    provider: LibraryInstallEntry["provider"],
    externalId: string,
  ) => void;
  setScopedExeLink: (entry: ScopedExeLink) => void;
  removeScopedExeLink: (key: string) => void;
  setIgnoredExeFolder: (entry: IgnoredExeFolder) => void;
  removeIgnoredExeFolder: (key: string) => void;
  clearLibraryData: () => void;
  setLaunchTarget: (target: LaunchTarget) => void;
  removeLaunchTarget: (exeName: string) => void;
  setManualLaunchTarget: (
    target: LaunchTarget,
    aliases?: readonly LaunchTargetOwner[],
  ) => void;
  removeManualLaunchTarget: (owner: LaunchTargetOwner) => void;
  /** Saves how Play starts the game with these aliases; null is
   *  Automatic. The first alias holds it. */
  setLaunchWayChoice: (
    aliases: readonly LaunchTargetOwner[],
    way: LaunchWay | null,
  ) => void;
  /** Saves the game's startup arguments; blank removes them. */
  setLaunchArguments: (
    aliases: readonly LaunchTargetOwner[],
    args: string | null,
  ) => void;
  setEmulatorAutoBinary: (entry: EmulatorBinaryEntry) => void;
  removeEmulatorAutoBinary: (emulatorId: string) => void;
  setEmulatorManualBinary: (entry: EmulatorBinaryEntry) => void;
  removeEmulatorManualBinary: (emulatorId: string) => void;
  setEmulatorAutoLaunchTarget: (target: EmulatorLaunchTarget) => void;
  removeEmulatorAutoLaunchTarget: (contentKey: string) => void;
  setEmulatorManualLaunchTarget: (target: EmulatorLaunchTarget) => void;
  removeEmulatorManualLaunchTarget: (contentKey: string) => void;
  setEmulatorLaunchCandidates: (candidates: EmulatorLaunchCandidate[]) => void;
  forgetExecutableLaunchTargets: () => void;
  forgetEmulatorLaunchTargets: () => void;
  addApiRequestLogEntry: (entry: Omit<ApiRequestLogEntry, "id" | "at">) => void;
  addRuntimeLogEntry: (message: string) => void;
  setRuntimeError: (
    error: string | null,
    options?: { closable?: boolean },
  ) => void;
  setBackendHealth: (health: BackendHealth) => void;
  setInstallPresenceMarker: (marker: InstallPresenceMarker) => void;
  addToast: (toast: Omit<Toast, "id">) => void;
  dismissToast: (toastId: number) => void;
  addNotification: (notification: AppNotification) => void;
  setDiscoveredReviewReminder: (reminder: DiscoveredReviewReminder) => void;
  dismissNotification: (notificationId: string) => void;
  clearNotifications: () => void;
  receiveFeedbackReplies: (
    cursor: FeedbackReplyCursor,
    replies: FeedbackReply[],
  ) => void;
  markAllNotificationsRead: () => void;
  rekeyGameSeconds: (from: string, to: string) => void;
  setPlaytimeAdjustment: (
    key: string,
    seconds: number,
    clearKeys?: string[],
  ) => void;
  clearGameSeconds: (keys: string[]) => void;
  toggleSectionCollapsed: (sectionId: string) => void;
  setCleanup: (cleanup: () => void) => void;
  setLaunchOnStartup: (enabled: boolean) => void;
  setStartView: (view: "now" | "games") => void;
  setLanguage: (language: LanguageSetting) => void;
  /** A country code, or null for automatic. */
  setFormatRegion: (region: string | null) => void;
  setClockFormat: (clock: ClockFormat) => void;
  setShowDurationDays: (enabled: boolean) => void;
  setPlaytimeShown: (shown: PlaytimeShown) => void;
  setMyGamesCardSize: (size: MyGamesCardSize) => void;
  setMyGamesGridColumns: (columns: number) => void;
  setMyGamesSortKey: (key: MyGamesSortKey) => void;
  setMyGamesShowOriginBadges: (enabled: boolean) => void;
  setMyGamesShowMatchBadges: (enabled: boolean) => void;
  setMyGamesShowStatusBadges: (enabled: boolean) => void;
  setMyGamesShowNoteBadges: (enabled: boolean) => void;
  setMyGamesShowTierBadges: (enabled: boolean) => void;
  setMyGamesShowTrackingWarnings: (enabled: boolean) => void;
  setMyGamesCoverSpotlight: (enabled: boolean) => void;
  setMyGamesCoversBadge: (key: CoversBadgeSetting, enabled: boolean) => void;
  setMyGamesCoverGap: (gap: number) => void;
  setCoverQuality: (quality: CoverQuality) => void;
  setMyGamesShowStatCards: (enabled: boolean) => void;
  setMyGamesShowShelves: (enabled: boolean) => void;
  setMyGamesShowProviderTabs: (enabled: boolean) => void;
  setMyGamesHideEmptyProviderTabs: (enabled: boolean) => void;
  setMyGamesShowHero: (enabled: boolean) => void;
  setMyGamesShowNewRow: (enabled: boolean) => void;
  setMyGamesNewRowCollapsed: (collapsed: boolean) => void;
  setMyGamesNewGamesSeenAt: (seenAt: string | null) => void;
  markNewGamesSeen: (gameKeys: readonly string[]) => void;
  setLibraryFeaturedGame: (game: LibraryFeaturedGame | null) => void;
  setViewShowHero: (view: Exclude<ViewId, "games">, enabled: boolean) => void;
  setViewBannerDetails: (enabled: boolean) => void;
  setSidebarCollapsed: (collapsed: boolean) => void;
  setSidebarSourcesCollapsed: (collapsed: boolean) => void;
  setSidebarEmulatorsCollapsed: (collapsed: boolean) => void;
  setMyGamesStatCards: (ids: LibraryStatCardId[]) => void;
  setAutoShareIgnoredProcesses: (enabled: boolean) => void;
  setTrackTools: (enabled: boolean) => void;
  setSoftwareLayout: (layout: "grid" | "list") => void;
  setHistoryTab: (tab: NonNullable<Settings["historyTab"]>) => void;
  setAutoAddInstalledGames: (enabled: boolean) => void;
  setShowInstallInSteam: (enabled: boolean) => void;
  setShowAdultArt: (enabled: boolean) => void;
  setEmulatorSetting: (
    key: "emulatorDetection" | "emulatorContentLookup",
    enabled: boolean,
  ) => void;
  setOverlayMonitor: (monitor: string) => void;
  setOverlayCorner: (corner: LiveTimerCorner) => void;
  setLiveTimerCorner: (corner: LiveTimerCorner) => void;
  setPlaytimeReminderMinutes: (minutes: number | null) => void;
  setHotkey: (
    key:
      | "showWindowHotkey"
      | "currentSessionHotkey"
      | "quickNoteHotkey"
      | "liveTimerHotkey"
      | "pauseTimerHotkey"
      | "screenshotHotkey"
      | "screenshotViewerHotkey"
      | "screenshotMarkUpHotkey"
      | "quickAddHotkey"
      | "counterUndoHotkey"
      | "counterBoxHotkey",
    shortcut: string | null,
  ) => void;
  setDesktopOverlaySetting: (
    key: DesktopOverlaySettingKey,
    enabled: boolean,
  ) => void;
  setLauncherSetting: (
    key:
      | "rememberLaunchPaths"
      | "gameLaunchingEnabled"
      | "controllerNavigationEnabled"
      | "hideToTrayOnGameStart",
    enabled: boolean,
  ) => void;
  recordAutomaticDetection: (keys: string[]) => boolean;
  setMemoryLaneNotPlayed: (igdbId: number, notPlayed: boolean) => void;
  carryAutoDetectedGameKey: (from: string, to: string) => void;
  setEmulatorIgnoredSetting: (emulatorId: string, ignored: boolean) => void;
  setLoginWarning: (service: KeptLoginService, enabled: boolean) => void;
  /** "Live from PlayStation" on or off. */
  setPlayStationLive: (enabled: boolean) => void;
  setDevNumber: (
    key: "pollingIntervalSeconds" | "unmatchedRetryDays",
    value: number,
  ) => void;
  setApiEndpoint: (value: string) => void;
  setTheme: (theme: Theme) => void;
  setAccentColor: (color: string | null) => void;
  setInterfaceScale: (region: "content" | "menu", scale: number) => void;
  restoreDefaultSettings: () => void;
  toggleVerboseLogs: () => void;
  toggleBlacklist: (exeName: string, enabled: boolean) => void;
};

/** The Covers view's own badge switches (Settings.libraryCoversShow*). */
export type CoversBadgeSetting =
  | "libraryCoversShowOriginBadges"
  | "libraryCoversShowMatchBadges"
  | "libraryCoversShowStatusBadges"
  | "libraryCoversShowNoteBadges"
  | "libraryCoversShowTierBadges";

export const DEFAULT_API_ENDPOINT =
  import.meta.env.VITE_PLAYCOUNTER_API_URL ?? "http://localhost:3003";

export type Stage = "local" | "test" | "prod";

export const BUILD_STAGE: Stage =
  (import.meta.env.VITE_PLAYCOUNTER_STAGE as Stage | undefined) ?? "local";

const defaultSettings: Settings = {
  launchOnStartup: true,
  startView: "now",
  language: "system",
  formatRegion: null,
  clockFormat: "auto",
  showDurationDays: false,
  playtimeShown: "all",
  libraryCardSize: "grid",
  libraryGridColumns: null,
  librarySortKey: "recent",
  libraryShowOriginBadges: true,
  libraryShowMatchBadges: true,
  libraryShowStatusBadges: true,
  libraryShowNoteBadges: true,
  libraryShowTierBadges: true,
  libraryShowTrackingWarnings: true,
  libraryHighResCovers: false,
  libraryStatCards: [...DEFAULT_LIBRARY_STAT_CARD_IDS],
  libraryShowStatCards: true,
  libraryShowShelves: true,
  libraryShowProviderTabs: true,
  libraryHideEmptyProviderTabs: false,
  libraryShowHero: true,
  libraryShowNewRow: true,
  libraryNewRowCollapsed: false,
  libraryNewGamesSeenAt: null,
  libraryNewGamesSeen: {},
  libraryFeaturedGame: null,
  viewShowHero: {},
  viewBannerDetails: true,
  sidebarCollapsed: false,
  sidebarSourcesCollapsed: false,
  sidebarEmulatorsCollapsed: false,
  autoShareIgnoredProcesses: false,
  trackTools: false,
  pollingIntervalSeconds: 5,
  unmatchedRetryDays: 30,
  apiEndpoint: DEFAULT_API_ENDPOINT,
  verboseLogs: false,
  theme: "dark",
  accentColor: null,
  contentScale: DEFAULT_CONTENT_SCALE,
  menuScale: DEFAULT_MENU_SCALE,
  emulatorDetection: true,
  emulatorContentLookup: true,
  ignoredEmulatorIds: [],
  desktopOverlaysEnabled: true,
  overlayMonitor: "primary",
  overlayCorner: "top-right",
  overlayFirstDetections: true,
  overlaySessionStarts: true,
  overlayPlaythroughNames: false,
  overlayGameNotes: false,
  overlayUpdateNote: false,
  overlaySessionSummaries: true,
  overlayMilestones: true,
  overlayActionRequired: true,
  overlayDiscoveries: false,
  overlayShowClock: false,
  liveTimerEnabled: false,
  liveTimerCorner: "top-left",
  autoPauseEnabled: false,
  playtimeReminderMinutes: null,
  rememberLaunchPaths: true,
  gameLaunchingEnabled: false,
  controllerNavigationEnabled: false,
  hideToTrayOnGameStart: false,
  autoAddInstalledGames: true,
  showInstallInSteam: false,
  showAdultArt: false,
};

let nextRuntimeLogId = 0;
let nextToastId = 0;

export function createDefaultSettings(): Settings {
  return structuredClone(defaultSettings);
}

function addSessionsToArchive(
  archivedSeconds: number,
  currentGameSeconds: Record<string, number>,
  sessions: Session[],
  currentPlaythroughSeconds: Record<string, number> = {},
  currentConsoleSeconds: Record<string, number> = {},
  currentCounts: ArchivedCounts = {},
) {
  const archivedGameSeconds = { ...currentGameSeconds };
  const archivedConsoleSeconds = { ...currentConsoleSeconds };
  for (const session of sessions) {
    const seconds = Math.max(0, session.durationSeconds ?? 0);
    archivedSeconds += seconds;
    const key = gameSecondsKey(session);
    archivedGameSeconds[key] = (archivedGameSeconds[key] ?? 0) + seconds;
    if (seconds > 0 && isConsoleSession(session))
      archivedConsoleSeconds[key] = (archivedConsoleSeconds[key] ?? 0) + seconds;
  }
  return {
    archivedSeconds,
    archivedGameSeconds,
    archivedPlaythroughSeconds: archivePlaythroughSeconds(
      currentPlaythroughSeconds,
      sessions,
    ),
    archivedConsoleSeconds,
    archivedCounts: archiveCounts(currentCounts, sessions),
  };
}

export function foldSessionsIntoArchive(
  archivedSeconds: number,
  archivedGameSeconds: Record<string, number>,
  sessions: Session[],
  archivedPlaythroughSeconds: Record<string, number> = {},
  archivedConsoleSeconds: Record<string, number> = {},
  archivedCounts: ArchivedCounts = {},
) {
  return addSessionsToArchive(
    archivedSeconds,
    archivedGameSeconds,
    sessions,
    archivedPlaythroughSeconds,
    archivedConsoleSeconds,
    archivedCounts,
  );
}

export function persistableState(
  state: AppState = useAppStore.getState(),
): PersistableAppState {
  return {
    ...state,
    toolUsage: useToolUsage.getState().toolUsage,
  };
}

function sameArrayItems<T>(left: readonly T[], right: readonly T[]) {
  return (
    left === right ||
    (left.length === right.length &&
      left.every((item, index) => item === right[index]))
  );
}

function sameNumberRecord(
  left: Record<string, number>,
  right: Record<string, number>,
) {
  if (left === right) return true;
  const leftKeys = Object.keys(left);
  const rightKeys = Object.keys(right);
  return (
    leftKeys.length === rightKeys.length &&
    leftKeys.every((key) => left[key] === right[key])
  );
}

/** Applies the persisted projection back to useAppStore only when something
 *  actually changed, so no-op saves never trigger a store-wide selector sweep. */
export function applyPersistedProjection(result: PersistedProjection) {
  useAppStore.setState((current) => {
    const recentSessions = sameArrayItems(
      current.recentSessions,
      result.sessions,
    )
      ? current.recentSessions
      : result.sessions;
    const notifications = sameArrayItems(
      current.notifications,
      result.notifications,
    )
      ? current.notifications
      : result.notifications;
    const archivedGameSeconds = sameNumberRecord(
      current.archivedGameSeconds,
      result.archivedGameSeconds,
    )
      ? current.archivedGameSeconds
      : result.archivedGameSeconds;
    const archivedConsoleSeconds = sameNumberRecord(
      current.archivedConsoleSeconds,
      result.archivedConsoleSeconds,
    )
      ? current.archivedConsoleSeconds
      : result.archivedConsoleSeconds;
    // A new archive only when sessions really left History.
    const archivedCounts =
      result.archivedCounts === current.archivedCounts ||
      JSON.stringify(result.archivedCounts) ===
        JSON.stringify(current.archivedCounts)
        ? current.archivedCounts
        : result.archivedCounts;
    if (
      recentSessions === current.recentSessions &&
      notifications === current.notifications &&
      result.archivedSeconds === current.archivedSeconds &&
      sameNumberRecord(
        current.archivedPlaythroughSeconds,
        result.archivedPlaythroughSeconds,
      ) &&
      archivedGameSeconds === current.archivedGameSeconds &&
      archivedConsoleSeconds === current.archivedConsoleSeconds &&
      archivedCounts === current.archivedCounts
    ) {
      return current;
    }
    return {
      recentSessions,
      notifications,
      archivedSeconds: result.archivedSeconds,
      archivedGameSeconds,
      archivedPlaythroughSeconds: result.archivedPlaythroughSeconds,
      archivedConsoleSeconds,
      archivedCounts,
    };
  });
}

let persistSoonPending = false;

function persistSoon() {
  if (persistSoonPending) return;
  persistSoonPending = true;
  queueMicrotask(() => {
    persistSoonPending = false;
    const state = useAppStore.getState();
    const result = persistAppState(persistableState(state));
    if (result.status === "suspended") return;
    if (result.status !== "failed") {
      applyPersistedProjection(result);
    }
    if (result.status === "trimmed") {
      const oldest = result.removed.at(-1)?.startedAt;
      if (result.removed.length > 0) {
        state.addRuntimeLogEntry(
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
      state.addRuntimeLogEntry("local persistence failed after retry");
      state.addToast({
        tone: "error",
        title: t("Changes could not be saved"),
        detail: t(
          "Local storage is unavailable or full. Your in-memory history was kept.",
        ),
      });
    }
  });
}

/** The same record, seen again within the minute it was last seen in. Last
 *  seen is shown no finer than to the minute. */
function sameExceptSeenThisMinute<T extends { lastSeenAt: string }>(
  before: T,
  after: T,
) {
  const minute = (iso: string) => Math.floor(Date.parse(iso) / 60_000);
  return (
    minute(before.lastSeenAt) === minute(after.lastSeenAt) &&
    JSON.stringify({ ...after, lastSeenAt: before.lastSeenAt }) ===
      JSON.stringify(before)
  );
}

export const useAppStore = create<AppState>((set, get) => ({
  gameJournals: {},
  personalShelves: [],
  archivedPlaythroughSeconds: {},
  archivedCounts: {},
  journalTarget: null,
  newShelfRequest: null,
  ...createPersonalLibraryActions(set, get, persistSoon),
  activeView: "now",
  libraryTab: "all",
  libraryImportProvider: DEFAULT_IMPORT_PROVIDER,
  historyQuery: "",
  libraryQuery: "",
  libraryScopeReset: 0,
  historyGameKey: null,
  historyGameName: null,
  installUuid: null,
  contributionOwnerUuid: null,
  activeSessions: [],
  ambiguousMatches: [],
  emulatorObservations: [],
  emulatorMappings: new Map(),
  knownEmulators: new Map(),
  recentSessions: [],
  gameMetadata: new Map(),
  ignoredProcesses: new Set(),
  userIgnoredProcesses: new Set(),
  userIgnoredProcessesPath: null,
  exeCache: new Map(),
  libraryImports: new Map(),
  playcounterLibrary: new Map(),
  libraryInstalls: new Map(),
  scopedExeLinks: new Map(),
  ignoredExeFolders: new Map(),
  rejectedGameFiles: [],
  launchTargets: new Map(),
  manualLaunchTargets: new Map(),
  launchWayChoices: new Map(),
  launchArguments: new Map(),
  emulatorAutoBinaries: new Map(),
  emulatorManualBinaries: new Map(),
  emulatorAutoLaunchTargets: new Map(),
  emulatorManualLaunchTargets: new Map(),
  emulatorLaunchCandidates: new Map(),
  apiRequestLog: [],
  blacklist: new Set(),
  runtimeError: null,
  runtimeErrorClosable: true,
  backendHealth: { status: "checking", checkedAt: null, detail: null },
  installPresenceMarker: null,
  toasts: [],
  notifications: [],
  feedbackReplyCursor: null,
  discoveredReviewReminder: null,
  seenContributionStatus: {},
  contributionCounts: EMPTY_CONTRIBUTION_COUNTS,
  emulatorContributionCounts: EMPTY_CONTRIBUTION_COUNTS,
  awardedMilestones: [],
  milestonesInitializedAt: null,
  archivedSeconds: 0,
  archivedGameSeconds: {},
  archivedConsoleSeconds: {},
  playtimeAdjustments: {},
  customHeroArt: {},
  customCoverArt: {},
  collapsedSections: [],
  autoDetectedGameKeys: [],
  memoryLaneNotPlayed: [],
  tourProgress: defaultTourProgress(),
  playerProfile: {},
  lastSeenReleaseNotesVersion: null,
  hadPersistedStateOnStartup: false,
  currentNotesOpen: false,
  suppressStartupNotificationsOnce: false,
  suppressContributionNotificationsOnce: false,
  languageNoticeSeen: false,
  battleNetPlaytimeNoticeSeen: false,
  closedScanWarnings: [],
  discordInviteSnoozedAt: null,
  discordInviteDone: false,
  activeTour: null,
  demoResetToken: 0,
  helpMenuOpen: false,
  settingsGroup: DEFAULT_SETTINGS_GROUP,
  availableUpdate: null,
  installSource: "direct",
  cleanup: null,
  settings: createDefaultSettings(),
  setActiveView: (activeView) => set({ activeView }),
  setSettingsGroup: (settingsGroup) => set({ settingsGroup }),
  setAvailableUpdate: (availableUpdate) => set({ availableUpdate }),
  setInstallSource: (installSource) => set({ installSource }),
  setLibraryTab: (libraryTab) => set({ libraryTab }),
  setLibraryImportProvider: (libraryImportProvider) =>
    set({ libraryImportProvider }),
  startTour: (tourId) => {
    const tour = findTour(tourId);
    if (!tour) return;
    set((state) => {
      const activeTour = {
        tourId,
        stepIndex: 0,
        returnView: state.activeView,
        enteredStepAt: Date.now(),
      };
      return {
        activeTour,
        activeView: stepView(tour.steps[0], state.activeView, state.activeView),
        settingsGroup: tour.steps[0].settingsGroup ?? state.settingsGroup,
        demoResetToken: state.demoResetToken + 1,
        helpMenuOpen: false,
      };
    });
  },
  goToTourStep: (index, resetDemo = false) =>
    set((state) => {
      if (!state.activeTour) return state;
      const tour = findTour(state.activeTour.tourId);
      const step = tour?.steps[index];
      if (!tour || !step) return state;
      return {
        activeTour: {
          ...state.activeTour,
          stepIndex: index,
          enteredStepAt: Date.now(),
        },
        activeView: stepView(
          step,
          state.activeView,
          state.activeTour.returnView,
        ),
        settingsGroup: step.settingsGroup ?? state.settingsGroup,
        demoResetToken: state.demoResetToken + (resetDemo ? 1 : 0),
      };
    }),
  endTour: (outcome) => {
    set((state) => {
      if (!state.activeTour) return state;
      const tour = findTour(state.activeTour.tourId);
      return {
        activeView:
          outcome === "completed"
            ? (tour?.finishView ?? state.activeTour.returnView)
            : state.activeTour.returnView,
        activeTour: null,
        demoResetToken: state.demoResetToken + 1,
        helpMenuOpen: false,
        tourProgress:
          outcome === "completed" && tour
            ? markTourCompleted(state.tourProgress, tour.id, tour.version)
            : state.tourProgress,
      };
    });
    persistSoon();
  },
  finishTourAndOpenHelp: () => {
    set((state) => {
      if (!state.activeTour) return state;
      const tour = findTour(state.activeTour.tourId);
      return {
        activeView: state.activeTour.returnView,
        activeTour: null,
        demoResetToken: state.demoResetToken + 1,
        helpMenuOpen: true,
        tourProgress: tour
          ? markTourCompleted(state.tourProgress, tour.id, tour.version)
          : state.tourProgress,
      };
    });
    persistSoon();
  },
  setHelpMenuOpen: (helpMenuOpen) => set({ helpMenuOpen }),
  markTourWelcomeSeen: () => {
    set((state) => ({ tourProgress: markWelcomeSeen(state.tourProgress) }));
    persistSoon();
  },
  updatePlayerProfile: (patch) => {
    set((state) => ({
      playerProfile: normalizeProfile({ ...state.playerProfile, ...patch }),
    }));
    persistSoon();
  },
  resetTourProgress: () => {
    set({ tourProgress: defaultTourProgress(), helpMenuOpen: false });
    persistSoon();
  },
  markReleaseNotesSeen: (version) => {
    if (get().lastSeenReleaseNotesVersion === version) return;
    set({ lastSeenReleaseNotesVersion: version });
    persistSoon();
  },
  dismissLanguageNotice: () => {
    set({ languageNoticeSeen: true });
    persistSoon();
  },
  markBattleNetPlaytimeNoticeSeen: () => {
    if (get().battleNetPlaytimeNoticeSeen) return;
    set({ battleNetPlaytimeNoticeSeen: true });
    persistSoon();
  },
  closeScanWarnings: (warnings) => {
    const closed = get().closedScanWarnings;
    const added = warnings.filter((warning) => !closed.includes(warning));
    if (added.length === 0) return;
    set({ closedScanWarnings: [...closed, ...added] });
    persistSoon();
  },
  snoozeDiscordInvite: () => {
    if (get().discordInviteSnoozedAt) set({ discordInviteDone: true });
    else set({ discordInviteSnoozedAt: new Date().toISOString() });
    persistSoon();
  },
  finishDiscordInvite: () => {
    set({ discordInviteDone: true });
    persistSoon();
  },
  openCurrentReleaseNotes: () => set({ currentNotesOpen: true }),
  closeCurrentReleaseNotes: (version) => {
    set({ currentNotesOpen: false });
    get().markReleaseNotesSeen(version);
  },
  setHistoryQuery: (historyQuery) => set({ historyQuery }),
  setLibraryQuery: (libraryQuery) => set({ libraryQuery }),
  searchWholeLibrary: () =>
    set((state) => ({
      libraryTab: "all",
      libraryScopeReset: state.libraryScopeReset + 1,
    })),
  setCustomHeroArt: (key, url) => {
    set((state) => {
      const customHeroArt = { ...state.customHeroArt };
      if (url) customHeroArt[key] = url;
      else delete customHeroArt[key];
      return { customHeroArt };
    });
    persistSoon();
  },
  setCustomCoverArt: (key, url) => {
    set((state) => {
      const customCoverArt = { ...state.customCoverArt };
      if (url) customCoverArt[key] = url;
      else delete customCoverArt[key];
      return { customCoverArt };
    });
    persistSoon();
  },
  setHistoryGameKey: (historyGameKey, name = null) =>
    set({ historyGameKey, historyGameName: historyGameKey ? name : null }),
  adoptInstallIdentity: (installUuid) =>
    set((state) => {
      if (state.contributionOwnerUuid === installUuid) {
        return { installUuid, contributionOwnerUuid: installUuid };
      }
      const emulatorMappings = new Map(state.emulatorMappings);
      for (const [key, mapping] of emulatorMappings) {
        if (!mapping.share || mapping.share.status === "already_curated") {
          continue;
        }
        emulatorMappings.set(key, { ...mapping, share: undefined });
      }
      return {
        installUuid,
        contributionOwnerUuid: installUuid,
        seenContributionStatus: {},
        contributionCounts: EMPTY_CONTRIBUTION_COUNTS,
        emulatorContributionCounts: EMPTY_CONTRIBUTION_COUNTS,
        emulatorMappings,
        feedbackReplyCursor: null,
        notifications: state.notifications.filter(
          (notification) =>
            !notification.kind.startsWith("suggestion-") &&
            notification.kind !== "feedback-reply",
        ),
      };
    }),
  setActiveSessions: (activeSessions) => set({ activeSessions }),
  setAmbiguousMatch: (match) =>
    set((state) => {
      const key = match.exeName.toLowerCase();
      const existing = state.ambiguousMatches.find(
        (candidate) => candidate.exeName.toLowerCase() === key,
      );
      return {
        ambiguousMatches: existing
          ? state.ambiguousMatches.map((candidate) =>
              candidate.exeName.toLowerCase() === key
                ? {
                    ...match,
                    // The wait counts from the first sighting, minus sleep.
                    detectedAt: existing.detectedAt,
                    pausedMs: existing.pausedMs,
                    resumedAt: existing.resumedAt,
                  }
                : candidate,
            )
          : [...state.ambiguousMatches, match],
      };
    }),
  // Every scan asks this for each running game; usually nothing is there.
  removeAmbiguousMatch: (exeName) =>
    set((state) => {
      const ambiguousMatches = state.ambiguousMatches.filter(
        (match) => match.exeName.toLowerCase() !== exeName.toLowerCase(),
      );
      return ambiguousMatches.length === state.ambiguousMatches.length
        ? state
        : { ambiguousMatches };
    }),
  // Every process scan rebuilds the observations. One that did not change
  // stays the same object, and an unchanged list leaves the store alone, so
  // the shell does not render again every five seconds.
  setEmulatorObservations: (emulatorObservations) =>
    set((state) => {
      const before = new Map(
        state.emulatorObservations.map((observation) => [
          observation.key,
          observation,
        ]),
      );
      const next = emulatorObservations.map((observation) => {
        const previous = before.get(observation.key);
        return previous &&
          JSON.stringify(previous) === JSON.stringify(observation)
          ? previous
          : observation;
      });
      const unchanged =
        next.length === state.emulatorObservations.length &&
        next.every(
          (observation, index) =>
            observation === state.emulatorObservations[index],
        );
      return unchanged ? state : { emulatorObservations: next };
    }),
  setEmulatorObservation: (observation) =>
    set((state) => {
      const existing = state.emulatorObservations.some(
        (candidate) => candidate.key === observation.key,
      );
      return {
        emulatorObservations: existing
          ? state.emulatorObservations.map((candidate) =>
              candidate.key === observation.key ? observation : candidate,
            )
          : [...state.emulatorObservations, observation],
      };
    }),
  removeEmulatorObservation: (key) =>
    set((state) => ({
      emulatorObservations: state.emulatorObservations.filter(
        (observation) => observation.key !== key,
      ),
    })),
  setEmulatorMapping: (mapping) =>
    set((state) => {
      // Every scan sees a running emulator game again. Within the same
      // minute that changes nothing anyone shows, so the library and the
      // shell are not rendered again every five seconds.
      const existing = state.emulatorMappings.get(mapping.contentKey);
      if (existing && sameExceptSeenThisMinute(existing, mapping)) return state;
      const emulatorMappings = new Map(state.emulatorMappings);
      emulatorMappings.set(mapping.contentKey, mapping);
      return { emulatorMappings };
    }),
  removeEmulatorMapping: (contentKey) =>
    set((state) => {
      const emulatorMappings = new Map(state.emulatorMappings);
      emulatorMappings.delete(contentKey);
      return { emulatorMappings };
    }),
  setKnownEmulator: (emulator) =>
    set((state) => {
      const existing = state.knownEmulators.get(emulator.emulatorId);
      const next = {
        ...emulator,
        firstSeenAt: existing?.firstSeenAt ?? emulator.firstSeenAt,
        hostExeNames: [
          ...new Set([
            ...(existing?.hostExeNames ?? []),
            ...emulator.hostExeNames,
          ]),
        ],
      };
      // Every scan sees an open emulator again (see setEmulatorMapping).
      if (existing && sameExceptSeenThisMinute(existing, next)) return state;
      const knownEmulators = new Map(state.knownEmulators);
      knownEmulators.set(emulator.emulatorId, next);
      return { knownEmulators };
    }),
  addSession: (session) =>
    set((state) => {
      const { kept, removed } = splitStoredSessions([
        session,
        ...state.recentSessions,
      ]);
      const archive = addSessionsToArchive(
        state.archivedSeconds,
        state.archivedGameSeconds,
        removed,
        state.archivedPlaythroughSeconds,
        state.archivedConsoleSeconds,
        state.archivedCounts,
      );
      return { recentSessions: kept, ...archive };
    }),
  setGameMetadata: (games) =>
    set((state) => {
      const gameMetadata = new Map(state.gameMetadata);
      for (const game of games) gameMetadata.set(gameMetadataKey(game), game);
      return { gameMetadata };
    }),
  setProcesses: (processes) =>
    useProcessScan.setState({
      processes,
      lastProcessScanAt: new Date().toISOString(),
      lastProcessScanError: null,
    }),
  setProcessScanError: (lastProcessScanError) =>
    useProcessScan.setState({
      lastProcessScanError,
      lastProcessScanAt: new Date().toISOString(),
    }),
  setIgnoredProcesses: (processes, userIgnoredProcessesPath, userProcesses) =>
    set({
      ignoredProcesses: new Set(
        processes.map((process) => process.toLowerCase()),
      ),
      userIgnoredProcesses: new Set(
        (userProcesses ?? []).map((process) => process.toLowerCase()),
      ),
      userIgnoredProcessesPath,
    }),
  setExeCacheEntry: (entry) =>
    set((state) => {
      const exeCache = new Map(state.exeCache);
      const key = entry.exeName.toLowerCase();
      exeCache.set(key, withAddedAt(entry, state.exeCache.get(key)));
      if (entry.state !== "matched") return { exeCache };
      let libraryImports = state.libraryImports;
      for (const [key, imported] of state.libraryImports) {
        const sameGame =
          (entry.igdbId !== undefined && entry.igdbId === imported.igdbId) ||
          (entry.gameId === imported.gameId &&
            entry.source === imported.source);
        if (
          !sameGame ||
          imported.linkedExeNames.some(
            (exeName) => exeName.toLowerCase() === entry.exeName.toLowerCase(),
          )
        ) {
          continue;
        }
        if (libraryImports === state.libraryImports) {
          libraryImports = new Map(state.libraryImports);
        }
        const identifierSource = fileMatchSource(entry);
        libraryImports.set(key, {
          ...imported,
          linkedExeNames: [...imported.linkedExeNames, entry.exeName],
          linkedExeSources:
            identifierSource &&
            !imported.linkedExeSources.includes(identifierSource)
              ? [...imported.linkedExeSources, identifierSource]
              : imported.linkedExeSources,
        });
      }
      return { exeCache, libraryImports };
    }),
  removeExeCacheEntry: (exeName) =>
    set((state) => {
      const exeCache = new Map(state.exeCache);
      exeCache.delete(exeName.toLowerCase());
      return { exeCache };
    }),
  setLibraryImport: (entry) => {
    set((state) => {
      const libraryImports = new Map(state.libraryImports);
      libraryImports.set(
        libraryEntryKey(entry.provider, entry.externalId),
        entry,
      );
      return { libraryImports };
    });
    persistSoon();
  },
  removeLibraryImport: (provider, externalId) => {
    // A removed launcher game must not be added back automatically.
    dismissLauncherGames([{ provider, externalId }]);
    set((state) => {
      const key = libraryEntryKey(provider, externalId);
      const libraryImports = new Map(state.libraryImports);
      const libraryInstalls = new Map(state.libraryInstalls);
      const scopedExeLinks = new Map(state.scopedExeLinks);
      libraryImports.delete(key);
      libraryInstalls.delete(key);
      for (const [linkKey, link] of scopedExeLinks) {
        if (link.provider === provider && link.externalId === externalId) {
          scopedExeLinks.delete(linkKey);
        }
      }
      return { libraryImports, libraryInstalls, scopedExeLinks };
    });
    persistSoon();
  },
  setLibraryInstall: (entry) => {
    set((state) => {
      const libraryInstalls = new Map(state.libraryInstalls);
      libraryInstalls.set(
        libraryEntryKey(entry.provider, entry.externalId),
        entry,
      );
      return { libraryInstalls };
    });
    persistSoon();
  },
  removeLibraryInstall: (provider, externalId) => {
    set((state) => {
      const libraryInstalls = new Map(state.libraryInstalls);
      libraryInstalls.delete(libraryEntryKey(provider, externalId));
      return { libraryInstalls };
    });
    persistSoon();
  },
  setScopedExeLink: (entry) => {
    const key = scopedExeLinkKey(entry.exeName, entry.pathPrefix);
    if (!key) return;
    set((state) => {
      const scopedExeLinks = new Map(state.scopedExeLinks);
      scopedExeLinks.set(key, entry);
      return { scopedExeLinks };
    });
    persistSoon();
  },
  setIgnoredExeFolder: (entry) => {
    const key = scopedExeLinkKey(entry.exeName, entry.pathPrefix);
    if (!key) return;
    set((state) => {
      const ignoredExeFolders = new Map(state.ignoredExeFolders);
      ignoredExeFolders.set(key, entry);
      return { ignoredExeFolders };
    });
    persistSoon();
  },
  removeIgnoredExeFolder: (key) => {
    set((state) => {
      const ignoredExeFolders = new Map(state.ignoredExeFolders);
      ignoredExeFolders.delete(key);
      return { ignoredExeFolders };
    });
    persistSoon();
  },
  removeScopedExeLink: (key) => {
    set((state) => {
      const scopedExeLinks = new Map(state.scopedExeLinks);
      scopedExeLinks.delete(key);
      return { scopedExeLinks };
    });
    persistSoon();
  },
  clearLibraryData: () => {
    set({
      libraryImports: new Map(),
      libraryInstalls: new Map(),
      scopedExeLinks: new Map(),
    });
    persistSoon();
  },
  setLaunchTarget: (target) =>
    set((state) => {
      if (state.settings.rememberLaunchPaths === false) return state;
      const launchTargets = new Map(state.launchTargets);
      launchTargets.set(target.exeName.toLowerCase(), target);
      return { launchTargets };
    }),
  removeLaunchTarget: (exeName) =>
    set((state) => {
      const launchTargets = new Map(state.launchTargets);
      launchTargets.delete(exeName.toLowerCase());
      return { launchTargets };
    }),
  setManualLaunchTarget: (target, aliases = [target.owner]) =>
    set((state) => {
      if (state.settings.rememberLaunchPaths === false) return state;
      const manualLaunchTargets = new Map(state.manualLaunchTargets);
      for (const alias of aliases) {
        manualLaunchTargets.delete(manualLaunchTargetKey(alias));
      }
      manualLaunchTargets.set(manualLaunchTargetKey(target.owner), target);
      return { manualLaunchTargets };
    }),
  removeManualLaunchTarget: (owner) =>
    set((state) => {
      const manualLaunchTargets = new Map(state.manualLaunchTargets);
      manualLaunchTargets.delete(manualLaunchTargetKey(owner));
      return { manualLaunchTargets };
    }),
  setLaunchWayChoice: (aliases, way) =>
    set((state) => {
      const launchWayChoices = new Map(state.launchWayChoices);
      for (const alias of aliases) {
        launchWayChoices.delete(launchWayChoiceKey(alias));
      }
      if (way && aliases[0]) {
        launchWayChoices.set(launchWayChoiceKey(aliases[0]), way);
      }
      return { launchWayChoices };
    }),
  setLaunchArguments: (aliases, args) =>
    set((state) => {
      const launchArguments = new Map(state.launchArguments);
      for (const alias of aliases) {
        launchArguments.delete(launchWayChoiceKey(alias));
      }
      const text = args?.trim();
      if (text && aliases[0]) {
        launchArguments.set(launchWayChoiceKey(aliases[0]), text);
      }
      return { launchArguments };
    }),
  setEmulatorAutoBinary: (entry) => {
    set((state) => {
      if (state.settings.rememberLaunchPaths === false) return state;
      if (state.emulatorAutoBinaries.has(entry.emulatorId)) return state;
      const emulatorAutoBinaries = new Map(state.emulatorAutoBinaries);
      emulatorAutoBinaries.set(entry.emulatorId, entry);
      return { emulatorAutoBinaries };
    });
    persistSoon();
  },
  removeEmulatorAutoBinary: (emulatorId) => {
    set((state) => {
      const emulatorAutoBinaries = new Map(state.emulatorAutoBinaries);
      emulatorAutoBinaries.delete(emulatorId);
      return { emulatorAutoBinaries };
    });
    persistSoon();
  },
  setEmulatorManualBinary: (entry) => {
    set((state) => {
      if (state.settings.rememberLaunchPaths === false) return state;
      const emulatorManualBinaries = new Map(state.emulatorManualBinaries);
      emulatorManualBinaries.set(entry.emulatorId, entry);
      return { emulatorManualBinaries };
    });
    persistSoon();
  },
  removeEmulatorManualBinary: (emulatorId) => {
    set((state) => {
      const emulatorManualBinaries = new Map(state.emulatorManualBinaries);
      emulatorManualBinaries.delete(emulatorId);
      return { emulatorManualBinaries };
    });
    persistSoon();
  },
  setEmulatorAutoLaunchTarget: (target) => {
    set((state) => {
      if (state.settings.rememberLaunchPaths === false) return state;
      if (
        state.emulatorAutoLaunchTargets.has(target.contentKey) ||
        state.emulatorManualLaunchTargets.has(target.contentKey)
      ) {
        return state;
      }
      const emulatorAutoLaunchTargets = new Map(
        state.emulatorAutoLaunchTargets,
      );
      emulatorAutoLaunchTargets.set(target.contentKey, target);
      return { emulatorAutoLaunchTargets };
    });
    persistSoon();
  },
  removeEmulatorAutoLaunchTarget: (contentKey) => {
    set((state) => {
      const emulatorAutoLaunchTargets = new Map(
        state.emulatorAutoLaunchTargets,
      );
      emulatorAutoLaunchTargets.delete(contentKey);
      return { emulatorAutoLaunchTargets };
    });
    persistSoon();
  },
  setEmulatorManualLaunchTarget: (target) => {
    set((state) => {
      if (state.settings.rememberLaunchPaths === false) return state;
      const emulatorManualLaunchTargets = new Map(
        state.emulatorManualLaunchTargets,
      );
      emulatorManualLaunchTargets.set(target.contentKey, target);
      return { emulatorManualLaunchTargets };
    });
    persistSoon();
  },
  removeEmulatorManualLaunchTarget: (contentKey) => {
    set((state) => {
      const emulatorManualLaunchTargets = new Map(
        state.emulatorManualLaunchTargets,
      );
      emulatorManualLaunchTargets.delete(contentKey);
      return { emulatorManualLaunchTargets };
    });
    persistSoon();
  },
  setEmulatorLaunchCandidates: (candidates) => {
    let changed = false;
    set((state) => {
      if (state.settings.rememberLaunchPaths === false) return state;
      const emulatorLaunchCandidates = new Map(
        candidates.map((candidate) => [candidate.contentKey, candidate]),
      );
      if (
        emulatorLaunchCandidates.size === state.emulatorLaunchCandidates.size &&
        [...emulatorLaunchCandidates].every(([key, candidate]) => {
          const current = state.emulatorLaunchCandidates.get(key);
          return (
            current?.emulatorId === candidate.emulatorId &&
            current.filePath === candidate.filePath &&
            current.displayName === candidate.displayName &&
            current.setAt === candidate.setAt
          );
        })
      ) {
        return state;
      }
      changed = true;
      return { emulatorLaunchCandidates };
    });
    if (changed) persistSoon();
  },
  forgetExecutableLaunchTargets: () => {
    set({
      launchTargets: new Map(),
      manualLaunchTargets: new Map(),
    });
    persistSoon();
  },
  forgetEmulatorLaunchTargets: () => {
    set({
      emulatorAutoBinaries: new Map(),
      emulatorManualBinaries: new Map(),
      emulatorAutoLaunchTargets: new Map(),
      emulatorManualLaunchTargets: new Map(),
      emulatorLaunchCandidates: new Map(),
    });
    persistSoon();
  },
  addApiRequestLogEntry: (entry) =>
    set((state) => ({
      apiRequestLog: [
        { ...entry, id: Date.now(), at: new Date().toISOString() },
        ...state.apiRequestLog,
      ].slice(0, 20),
    })),
  addRuntimeLogEntry: (message) =>
    useRuntimeLog.setState((log) => ({
      entries: [
        { id: nextRuntimeLogId++, at: new Date().toISOString(), message },
        ...log.entries,
      ].slice(0, 300),
    })),
  setRuntimeError: (runtimeError, options) =>
    set({ runtimeError, runtimeErrorClosable: options?.closable ?? true }),
  setBackendHealth: (backendHealth) => set({ backendHealth }),
  setInstallPresenceMarker: (installPresenceMarker) =>
    set({ installPresenceMarker }),
  addToast: (toast) =>
    set((state) => ({
      // Two at most: toasts take clicks, a taller stack covers the buttons
      // the user is clicking through.
      toasts: [{ ...toast, id: nextToastId++ }, ...state.toasts].slice(0, 2),
    })),
  dismissToast: (toastId) =>
    set((state) => ({
      toasts: state.toasts.filter((toast) => toast.id !== toastId),
    })),
  addNotification: (notification) => {
    set((state) => ({
      notifications: [
        notification,
        ...state.notifications.filter((item) => item.id !== notification.id),
      ].slice(0, 100),
    }));
    persistSoon();
  },
  receiveFeedbackReplies: (cursor, replies) => {
    let changed = false;
    let received = 0;
    set((state) => {
      if (
        state.installUuid !== cursor.installUuid ||
        state.settings.apiEndpoint.replace(/\/+$/, "") !== cursor.endpoint
      )
        return state;
      const previous = state.feedbackReplyCursor;
      const sameOwner =
        previous?.installUuid === cursor.installUuid &&
        previous?.endpoint === cursor.endpoint;
      const afterId = sameOwner ? previous.afterId : "0";
      const messages = new Map(
        replies.map((reply) => [
          `feedback-reply:${reply.id}`,
          reply.feedbackMessage,
        ]),
      );
      const retained = state.notifications
        .filter(
          (notification) => sameOwner || notification.kind !== "feedback-reply",
        )
        .map((notification) => {
          const feedbackMessage = messages.get(notification.id);
          if (
            notification.kind !== "feedback-reply" ||
            !feedbackMessage ||
            notification.feedbackMessage === feedbackMessage
          )
            return notification;
          changed = true;
          return { ...notification, feedbackMessage };
        });
      const cursorAdvanced = BigInt(cursor.afterId) > BigInt(afterId);
      const suppressionChanged =
        sameOwner && previous.suppressThrough !== cursor.suppressThrough;
      if (sameOwner && !cursorAdvanced && !suppressionChanged && !changed)
        return state;
      const suppressThrough =
        sameOwner && previous.suppressThrough
          ? Date.parse(previous.suppressThrough)
          : -Infinity;
      const fresh = replies.filter(
        (reply) =>
          BigInt(reply.id) > BigInt(afterId) &&
          Date.parse(reply.createdAt) > suppressThrough,
      );
      received = fresh.length;
      changed = true;
      return {
        feedbackReplyCursor:
          sameOwner && !cursorAdvanced
            ? { ...cursor, afterId: previous.afterId }
            : cursor,
        notifications: [
          ...fresh.map(feedbackReplyNotification).reverse(),
          ...retained,
        ].slice(0, 100),
      };
    });
    if (changed) persistSoon();
    if (received > 0)
      get().addToast({
        tone: "info",
        title:
          received === 1
            ? t("Reply from PlayCounter")
            : t("New replies from PlayCounter"),
        detail: t("Open Notifications to read the reply to your feedback."),
      });
  },
  setDiscoveredReviewReminder: (discoveredReviewReminder) => {
    set({ discoveredReviewReminder });
    persistSoon();
  },
  dismissNotification: (notificationId) => {
    const now = new Date().toISOString();
    set((state) => {
      const reminderWasPresent =
        notificationId === DISCOVERED_REVIEW_REMINDER_ID &&
        state.notifications.some(
          (notification) => notification.id === DISCOVERED_REVIEW_REMINDER_ID,
        );
      return {
        notifications: state.notifications.filter(
          (notification) => notification.id !== notificationId,
        ),
        discoveredReviewReminder: reminderWasPresent
          ? anchorDiscoveredReviewReminder(state.discoveredReviewReminder, now)
          : state.discoveredReviewReminder,
      };
    });
    persistSoon();
  },
  clearNotifications: () => {
    const now = new Date().toISOString();
    set((state) => {
      const reminderWasPresent = state.notifications.some(
        (notification) => notification.id === DISCOVERED_REVIEW_REMINDER_ID,
      );
      return {
        notifications: [],
        discoveredReviewReminder: reminderWasPresent
          ? anchorDiscoveredReviewReminder(state.discoveredReviewReminder, now)
          : state.discoveredReviewReminder,
      };
    });
    persistSoon();
  },
  markAllNotificationsRead: () => {
    const now = new Date().toISOString();
    set((state) => {
      const reminder = state.notifications.find(
        (notification) => notification.id === DISCOVERED_REVIEW_REMINDER_ID,
      );
      return {
        notifications: state.notifications.map((notification) =>
          notification.readAt ? notification : { ...notification, readAt: now },
        ),
        discoveredReviewReminder:
          reminder && !reminder.readAt
            ? anchorDiscoveredReviewReminder(
                state.discoveredReviewReminder,
                now,
              )
            : state.discoveredReviewReminder,
      };
    });
    persistSoon();
  },
  rekeyGameSeconds: (from, to) =>
    set((state) => {
      if (from === to) return {};
      const archivedGameSeconds = { ...state.archivedGameSeconds };
      const archivedConsoleSeconds = { ...state.archivedConsoleSeconds };
      const playtimeAdjustments = { ...state.playtimeAdjustments };
      const move = (record: Record<string, number>) => {
        const seconds = record[from];
        if (seconds === undefined) return;
        const merged = (record[to] ?? 0) + seconds;
        if (merged === 0) delete record[to];
        else record[to] = merged;
        delete record[from];
      };
      move(archivedGameSeconds);
      move(archivedConsoleSeconds);
      move(playtimeAdjustments);
      return {
        archivedGameSeconds,
        archivedConsoleSeconds,
        playtimeAdjustments,
        archivedCounts: rekeyArchivedCounts(state.archivedCounts, from, to),
        gameJournals: rekeyJournal(state.gameJournals, from, to),
      };
    }),
  setPlaytimeAdjustment: (key, seconds, clearKeys = []) =>
    set((state) => {
      const playtimeAdjustments = { ...state.playtimeAdjustments };
      for (const clearKey of clearKeys) delete playtimeAdjustments[clearKey];
      const normalized = Math.round(seconds);
      if (Number.isFinite(normalized) && normalized !== 0) {
        playtimeAdjustments[key] = normalized;
      }
      return { playtimeAdjustments };
    }),
  clearGameSeconds: (keys) =>
    set((state) => {
      const archivedGameSeconds = { ...state.archivedGameSeconds };
      const archivedConsoleSeconds = { ...state.archivedConsoleSeconds };
      const playtimeAdjustments = { ...state.playtimeAdjustments };
      const archivedPlaythroughSeconds = {
        ...state.archivedPlaythroughSeconds,
      };
      const identity = personalGameIdentity(state);
      const gameKeys = new Set(
        keys.flatMap((key) => {
          const ref = gameSecondsRefFromKey(key);
          return ref ? [identity(ref)] : [];
        }),
      );
      for (const journal of Object.values(state.gameJournals)) {
        if (gameKeys.has(identity(journal.game)))
          for (const p of journal.playthroughs)
            delete archivedPlaythroughSeconds[p.id];
      }
      let removedArchivedSeconds = 0;
      for (const key of new Set(keys)) {
        removedArchivedSeconds += Math.max(0, archivedGameSeconds[key] ?? 0);
        delete archivedGameSeconds[key];
        delete archivedConsoleSeconds[key];
        delete playtimeAdjustments[key];
      }
      return {
        archivedSeconds: Math.max(
          0,
          state.archivedSeconds - removedArchivedSeconds,
        ),
        archivedGameSeconds,
        archivedConsoleSeconds,
        playtimeAdjustments,
        archivedPlaythroughSeconds,
        archivedCounts: clearArchivedCounts(state.archivedCounts, new Set(keys)),
      };
    }),
  toggleSectionCollapsed: (sectionId) => {
    set((state) => ({
      collapsedSections: toggleCollapsedSection(
        state.collapsedSections,
        sectionId,
      ),
    }));
    persistSoon();
  },
  setCleanup: (cleanup) => set({ cleanup }),
  restoreDefaultSettings: () => {
    const settings = createDefaultSettings();
    // A settings reset must never trim history to make room. Save the current
    // durable data with only its settings replaced, or report the write failure.
    writePersistedRecord(
      createPersistedPayload(persistableState({ ...get(), settings })),
    );
    applyFormats(settings.formatRegion, settings.clockFormat);
    void applyLanguage(settings.language);
    set({ settings });
    applyTheme(settings.theme, settings.accentColor);
  },
  setLaunchOnStartup: (enabled) => {
    set((state) => ({
      settings: { ...state.settings, launchOnStartup: enabled },
    }));
    persistSoon();
  },
  setStartView: (startView) => {
    set((state) => ({
      settings: { ...state.settings, startView },
    }));
    persistSoon();
  },
  setLanguage: (language) => {
    // Switch first, so whatever re-renders on the change reads the new language.
    void applyLanguage(language);
    set((state) => ({
      settings: { ...state.settings, language },
    }));
    persistSoon();
  },
  setFormatRegion: (formatRegion) => {
    // Like the language: switch first, then re-render.
    applyFormats(formatRegion, get().settings.clockFormat);
    set((state) => ({
      settings: { ...state.settings, formatRegion },
    }));
    persistSoon();
  },
  setClockFormat: (clockFormat) => {
    applyFormats(get().settings.formatRegion, clockFormat);
    set((state) => ({
      settings: { ...state.settings, clockFormat },
    }));
    persistSoon();
  },
  setShowDurationDays: (enabled) => {
    set((state) => ({
      settings: { ...state.settings, showDurationDays: enabled },
    }));
    persistSoon();
  },
  setPlaytimeShown: (playtimeShown) => {
    set((state) => ({
      settings: { ...state.settings, playtimeShown },
    }));
    persistSoon();
  },
  setMyGamesCardSize: (libraryCardSize) => {
    set((state) => ({
      settings: {
        ...state.settings,
        libraryCardSize,
        libraryGridColumns: null,
      },
    }));
    persistSoon();
  },
  setMyGamesGridColumns: (libraryGridColumns) => {
    if (
      !isLibraryGridColumns(libraryGridColumns) ||
      get().settings.libraryGridColumns === libraryGridColumns
    )
      return;
    set((state) => ({
      settings: { ...state.settings, libraryGridColumns },
    }));
    persistSoon();
  },
  setMyGamesSortKey: (librarySortKey) => {
    set((state) => ({
      settings: { ...state.settings, librarySortKey },
    }));
    persistSoon();
  },
  setMyGamesShowOriginBadges: (libraryShowOriginBadges) => {
    set((state) => ({
      settings: { ...state.settings, libraryShowOriginBadges },
    }));
    persistSoon();
  },
  setMyGamesShowMatchBadges: (libraryShowMatchBadges) => {
    set((state) => ({
      settings: { ...state.settings, libraryShowMatchBadges },
    }));
    persistSoon();
  },
  setMyGamesShowStatusBadges: (libraryShowStatusBadges) => {
    set((state) => ({
      settings: { ...state.settings, libraryShowStatusBadges },
    }));
    persistSoon();
  },
  setMyGamesShowNoteBadges: (libraryShowNoteBadges) => {
    set((state) => ({
      settings: { ...state.settings, libraryShowNoteBadges },
    }));
    persistSoon();
  },
  setMyGamesShowTierBadges: (libraryShowTierBadges) => {
    set((state) => ({
      settings: { ...state.settings, libraryShowTierBadges },
    }));
    persistSoon();
  },
  setMyGamesShowTrackingWarnings: (libraryShowTrackingWarnings) => {
    set((state) => ({
      settings: { ...state.settings, libraryShowTrackingWarnings },
    }));
    persistSoon();
  },
  setMyGamesCoversBadge: (key, enabled) => {
    set((state) => ({
      settings: { ...state.settings, [key]: enabled },
    }));
    persistSoon();
  },
  setMyGamesCoverSpotlight: (libraryCoverSpotlight) => {
    set((state) => ({
      settings: { ...state.settings, libraryCoverSpotlight },
    }));
    persistSoon();
  },
  setMyGamesCoverGap: (libraryCoverGap) => {
    set((state) => ({
      settings: { ...state.settings, libraryCoverGap },
    }));
    persistSoon();
  },
  setCoverQuality: (coverQuality) => {
    set((state) => ({
      settings: { ...state.settings, coverQuality },
    }));
    persistSoon();
  },
  setMyGamesShowStatCards: (libraryShowStatCards) => {
    set((state) => ({
      settings: { ...state.settings, libraryShowStatCards },
    }));
    persistSoon();
  },
  setMyGamesShowProviderTabs: (libraryShowProviderTabs) => {
    set((state) => ({
      settings: { ...state.settings, libraryShowProviderTabs },
      libraryTab: libraryShowProviderTabs ? state.libraryTab : "all",
    }));
    persistSoon();
  },
  setMyGamesHideEmptyProviderTabs: (libraryHideEmptyProviderTabs) => {
    set((state) => ({
      settings: { ...state.settings, libraryHideEmptyProviderTabs },
    }));
    persistSoon();
  },
  setMyGamesShowShelves: (libraryShowShelves) => {
    set((state) => ({
      settings: { ...state.settings, libraryShowShelves },
    }));
    persistSoon();
  },
  setMyGamesShowHero: (libraryShowHero) => {
    set((state) => ({
      settings: { ...state.settings, libraryShowHero },
    }));
    persistSoon();
  },
  setMyGamesShowNewRow: (libraryShowNewRow) => {
    set((state) => ({
      settings: { ...state.settings, libraryShowNewRow },
    }));
    persistSoon();
  },
  setMyGamesNewRowCollapsed: (libraryNewRowCollapsed) => {
    set((state) => ({
      settings: { ...state.settings, libraryNewRowCollapsed },
    }));
    persistSoon();
  },
  setMyGamesNewGamesSeenAt: (libraryNewGamesSeenAt) => {
    set((state) => ({
      settings: { ...state.settings, libraryNewGamesSeenAt },
    }));
    persistSoon();
  },
  markNewGamesSeen: (gameKeys) => {
    const nowMs = Date.now();
    const at = new Date(nowMs).toISOString();
    set((state) => {
      // A game is new for 7 days at most, so an older mark can't matter.
      const marks = Object.fromEntries(
        Object.entries(state.settings.libraryNewGamesSeen ?? {}).filter(
          ([, markedAt]) => nowMs - Date.parse(markedAt) < NEW_GAME_WINDOW_MS,
        ),
      );
      for (const key of gameKeys) marks[key] = at;
      return {
        settings: { ...state.settings, libraryNewGamesSeen: marks },
      };
    });
    persistSoon();
  },
  setLibraryFeaturedGame: (libraryFeaturedGame) => {
    set((state) => ({
      settings: { ...state.settings, libraryFeaturedGame },
    }));
    persistSoon();
  },
  setViewShowHero: (view, enabled) => {
    set((state) => ({
      settings: {
        ...state.settings,
        viewShowHero: { ...state.settings.viewShowHero, [view]: enabled },
      },
    }));
    persistSoon();
  },
  setViewBannerDetails: (viewBannerDetails) => {
    set((state) => ({
      settings: { ...state.settings, viewBannerDetails },
    }));
    persistSoon();
  },
  setSidebarCollapsed: (sidebarCollapsed) => {
    set((state) => ({
      settings: { ...state.settings, sidebarCollapsed },
    }));
    persistSoon();
  },
  setSidebarSourcesCollapsed: (sidebarSourcesCollapsed) => {
    set((state) => ({
      settings: { ...state.settings, sidebarSourcesCollapsed },
    }));
    persistSoon();
  },
  setSidebarEmulatorsCollapsed: (sidebarEmulatorsCollapsed) => {
    set((state) => ({
      settings: { ...state.settings, sidebarEmulatorsCollapsed },
    }));
    persistSoon();
  },
  setMyGamesStatCards: (libraryStatCards) => {
    set((state) => ({
      settings: { ...state.settings, libraryStatCards },
    }));
    persistSoon();
  },
  setAutoShareIgnoredProcesses: (enabled) => {
    set((state) => ({
      settings: { ...state.settings, autoShareIgnoredProcesses: enabled },
    }));
    persistSoon();
  },
  setTrackTools: (enabled) => {
    set((state) => ({
      settings: { ...state.settings, trackTools: enabled },
    }));
    persistSoon();
  },
  setSoftwareLayout: (layout) => {
    set((state) => ({
      settings: { ...state.settings, softwareLayout: layout },
    }));
    persistSoon();
  },
  setHistoryTab: (historyTab) => {
    if (get().settings.historyTab === historyTab) return;
    set((state) => ({
      settings: { ...state.settings, historyTab },
    }));
    persistSoon();
  },
  setAutoAddInstalledGames: (enabled) => {
    set((state) => ({
      settings: { ...state.settings, autoAddInstalledGames: enabled },
    }));
    persistSoon();
  },
  setShowInstallInSteam: (enabled) => {
    set((state) => ({
      settings: { ...state.settings, showInstallInSteam: enabled },
    }));
    persistSoon();
  },
  setShowAdultArt: (enabled) => {
    set((state) => ({
      settings: { ...state.settings, showAdultArt: enabled },
    }));
    persistSoon();
  },
  setEmulatorSetting: (key, enabled) => {
    set((state) => ({ settings: { ...state.settings, [key]: enabled } }));
    persistSoon();
  },
  setDesktopOverlaySetting: (key, enabled) => {
    set((state) => ({ settings: { ...state.settings, [key]: enabled } }));
    persistSoon();
  },
  setOverlayMonitor: (overlayMonitor) => {
    set((state) => ({ settings: { ...state.settings, overlayMonitor } }));
    persistSoon();
  },
  setOverlayCorner: (overlayCorner) => {
    set((state) => ({ settings: { ...state.settings, overlayCorner } }));
    persistSoon();
  },
  setLiveTimerCorner: (liveTimerCorner) => {
    set((state) => ({ settings: { ...state.settings, liveTimerCorner } }));
    persistSoon();
  },
  setPlaytimeReminderMinutes: (playtimeReminderMinutes) => {
    set((state) => ({
      settings: { ...state.settings, playtimeReminderMinutes },
    }));
    persistSoon();
  },
  setHotkey: (key, shortcut) => {
    set((state) => ({ settings: { ...state.settings, [key]: shortcut } }));
    persistSoon();
  },
  setLauncherSetting: (key, enabled) => {
    set((state) => {
      if (key === "rememberLaunchPaths") {
        if (enabled) {
          return {
            settings: { ...state.settings, rememberLaunchPaths: true },
          };
        }
        return {
          settings: {
            ...state.settings,
            rememberLaunchPaths: false,
            gameLaunchingEnabled: false,
            controllerNavigationEnabled: false,
          },
          launchTargets: new Map(),
          manualLaunchTargets: new Map(),
          emulatorAutoBinaries: new Map(),
          emulatorManualBinaries: new Map(),
          emulatorAutoLaunchTargets: new Map(),
          emulatorManualLaunchTargets: new Map(),
          emulatorLaunchCandidates: new Map(),
        };
      }
      const remembersPaths = state.settings.rememberLaunchPaths !== false;
      return {
        settings: {
          ...state.settings,
          [key]:
            key === "controllerNavigationEnabled" && enabled
              ? remembersPaths && state.settings.gameLaunchingEnabled === true
              : key === "gameLaunchingEnabled" && enabled
                ? remembersPaths
                : enabled,
          ...(key === "gameLaunchingEnabled" && !enabled
            ? { controllerNavigationEnabled: false }
            : {}),
        },
      };
    });
    persistSoon();
  },
  recordAutomaticDetection: (keys) => {
    const supplied = [...new Set(keys.filter(Boolean))];
    let isFirst = false;
    let changed = false;
    set((state) => {
      const known = new Set(state.autoDetectedGameKeys);
      isFirst = supplied.length > 0 && !supplied.some((key) => known.has(key));
      for (const key of supplied) {
        if (known.has(key)) continue;
        known.add(key);
        changed = true;
      }
      return changed ? { autoDetectedGameKeys: [...known] } : {};
    });
    if (changed) persistSoon();
    return isFirst;
  },
  setMemoryLaneNotPlayed: (igdbId, notPlayed) =>
    set((state) => {
      const known = state.memoryLaneNotPlayed.includes(igdbId);
      if (known === notPlayed) return {};
      return {
        memoryLaneNotPlayed: notPlayed
          ? [...state.memoryLaneNotPlayed, igdbId]
          : state.memoryLaneNotPlayed.filter((id) => id !== igdbId),
      };
    }),
  carryAutoDetectedGameKey: (from, to) => {
    let changed = false;
    set((state) => {
      if (
        from === to ||
        !state.autoDetectedGameKeys.includes(from) ||
        state.autoDetectedGameKeys.includes(to)
      ) {
        return {};
      }
      changed = true;
      return { autoDetectedGameKeys: [...state.autoDetectedGameKeys, to] };
    });
    if (changed) persistSoon();
  },
  setEmulatorIgnoredSetting: (emulatorId, ignored) => {
    set((state) => {
      const key = emulatorId.trim().toLowerCase();
      const ignoredEmulatorIds = new Set(
        (state.settings.ignoredEmulatorIds ?? []).map((id) => id.toLowerCase()),
      );
      if (ignored) ignoredEmulatorIds.add(key);
      else ignoredEmulatorIds.delete(key);
      return {
        settings: {
          ...state.settings,
          ignoredEmulatorIds: [...ignoredEmulatorIds].sort(),
        },
      };
    });
    persistSoon();
  },
  setLoginWarning: (service, enabled) => {
    set((state) => {
      const off = new Set(state.settings.loginWarningsOff ?? []);
      if (enabled) off.delete(service);
      else off.add(service);
      return {
        settings: { ...state.settings, loginWarningsOff: [...off].sort() },
      };
    });
    persistSoon();
  },
  setPlayStationLive: (enabled) => {
    set((state) => {
      const { playstationLiveOff: _off, ...settings } = state.settings;
      return {
        settings: enabled ? settings : { ...settings, playstationLiveOff: true },
      };
    });
    persistSoon();
  },
  setDevNumber: (key, value) => {
    set((state) => ({
      settings: { ...state.settings, [key]: Math.max(1, value) },
    }));
    persistSoon();
  },
  setApiEndpoint: (apiEndpoint) => {
    set((state) => ({ settings: { ...state.settings, apiEndpoint } }));
    persistSoon();
  },
  setTheme: (theme) => {
    set((state) => ({ settings: { ...state.settings, theme } }));
    applyTheme(theme, useAppStore.getState().settings.accentColor);
    persistSoon();
  },
  setAccentColor: (color) => {
    const accentColor = normalizeAccentColor(color);
    set((state) => ({ settings: { ...state.settings, accentColor } }));
    applyTheme(useAppStore.getState().settings.theme, accentColor);
    persistSoon();
  },
  setInterfaceScale: (region, scale) => {
    set((state) => ({
      settings: {
        ...state.settings,
        [region === "content" ? "contentScale" : "menuScale"]:
          normalizeInterfaceScale(
            scale,
            region === "content" ? DEFAULT_CONTENT_SCALE : DEFAULT_MENU_SCALE,
          ),
      },
    }));
    persistSoon();
  },
  toggleVerboseLogs: () => {
    set((state) => ({
      settings: { ...state.settings, verboseLogs: !state.settings.verboseLogs },
    }));
    persistSoon();
  },
  toggleBlacklist: (exeName, enabled) => {
    set((state) => {
      const blacklist = new Set(state.blacklist);
      const key = exeName.toLowerCase();
      if (enabled) blacklist.add(key);
      else blacklist.delete(key);
      return { blacklist };
    });
    persistSoon();
  },
}));

// The formatters read Settings › Playtime outside React: keep it in step with
// the settings, whichever way they change (pick, load, reset, account sync).
setPlaytimeShown(useAppStore.getState().settings.playtimeShown ?? "all");
useAppStore.subscribe((state) =>
  setPlaytimeShown(state.settings.playtimeShown ?? "all"),
);

export function gameMetadataKey(game: Pick<GameMetadata, "id" | "source">) {
  return `${game.source}:${game.id}`;
}

/** Key for hand-picked banner art. Custom games have no source of their own. */
export function customHeroArtKey(game: {
  gameId: number;
  source?: GameSource | null;
}) {
  return `${game.source ?? "custom"}:${game.gameId}`;
}

// Every card in My Games asks for its journal with the same three maps, and
// building the index reads all of them: one index per set of maps. The store
// replaces a map when it changes, so the same map means the same contents.
let lastPersonalIdentity:
  | {
      gameMetadata: AppState["gameMetadata"];
      exeCache: ReadExeCache["exeCache"];
      libraryImports: AppState["libraryImports"];
      identity: (game: GameIdentityRef) => string;
    }
  | undefined;

/** The program list a reader is handed: the store's own, or the one the
 *  pages that show games get (LibraryExeCache). Never written to. */
export type ReadExeCache = { exeCache: ReadonlyMap<string, ExeCacheEntry> };

export function personalGameIdentity(
  state: Pick<AppState, "gameMetadata" | "libraryImports"> & ReadExeCache,
) {
  if (
    lastPersonalIdentity?.gameMetadata === state.gameMetadata &&
    lastPersonalIdentity.exeCache === state.exeCache &&
    lastPersonalIdentity.libraryImports === state.libraryImports
  )
    return lastPersonalIdentity.identity;
  const resolver = createGameIdentityResolver(
    state.gameMetadata,
    state.exeCache,
    state.libraryImports,
  );
  const identity = (game: GameIdentityRef) =>
    resolvedCanonicalGameKey(game, resolver);
  lastPersonalIdentity = {
    gameMetadata: state.gameMetadata,
    exeCache: state.exeCache,
    libraryImports: state.libraryImports,
    identity,
  };
  return identity;
}

export function getGameJournal(
  state: Pick<AppState, "gameJournals" | "gameMetadata" | "libraryImports"> &
    ReadExeCache,
  game: GameIdentityRef,
) {
  const identity = personalGameIdentity(state);
  return readJournal(
    state.gameJournals,
    game,
    identity,
    storedJournalKeysByGame(state.gameJournals, identity),
  );
}

// Every card asks for its journal with the same journals and the same
// identity: the journals are sorted under their games once for all of them.
let lastJournalKeysByGame:
  | {
      gameJournals: AppState["gameJournals"];
      identity: (game: GameIdentityRef) => string;
      keysByGame: JournalKeysByGame;
    }
  | undefined;

function storedJournalKeysByGame(
  gameJournals: AppState["gameJournals"],
  identity: (game: GameIdentityRef) => string,
) {
  if (
    lastJournalKeysByGame?.gameJournals !== gameJournals ||
    lastJournalKeysByGame.identity !== identity
  ) {
    lastJournalKeysByGame = {
      gameJournals,
      identity,
      keysByGame: journalKeysByGame(gameJournals, identity),
    };
  }
  return lastJournalKeysByGame.keysByGame;
}

let lastReconciledPlaythroughs:
  | {
      identity: (game: GameIdentityRef) => string;
      gameJournals: AppState["gameJournals"];
      activeSessions: AppState["activeSessions"];
      recentSessions: AppState["recentSessions"];
      result: {
        activeSessions: AppState["activeSessions"];
        recentSessions: AppState["recentSessions"];
      };
    }
  | undefined;

/** A partial game correction must not leave sessions assigned to another game. */
export function reconcileSessionPlaythroughs(state: AppState) {
  const identity = personalGameIdentity(state);
  if (
    lastReconciledPlaythroughs &&
    lastReconciledPlaythroughs.identity === identity &&
    lastReconciledPlaythroughs.gameJournals === state.gameJournals &&
    lastReconciledPlaythroughs.activeSessions === state.activeSessions &&
    lastReconciledPlaythroughs.recentSessions === state.recentSessions
  ) {
    return lastReconciledPlaythroughs.result;
  }
  const owners = new Map(
    Object.values(state.gameJournals).flatMap((journal) =>
      journal.playthroughs.map((p) => [p.id, identity(journal.game)] as const),
    ),
  );
  function reconcile<T extends GameIdentityRef & { playthroughId?: string }>(
    sessions: T[],
  ) {
    let changed = false;
    const result = sessions.map((session) => {
      if (
        !session.playthroughId ||
        owners.get(session.playthroughId) === identity(session)
      )
        return session;
      changed = true;
      return { ...session, playthroughId: undefined };
    });
    return changed ? result : sessions;
  }
  const result = {
    activeSessions: reconcile(state.activeSessions),
    recentSessions: reconcile(state.recentSessions),
  };
  lastReconciledPlaythroughs = {
    identity,
    gameJournals: state.gameJournals,
    activeSessions: state.activeSessions,
    recentSessions: state.recentSessions,
    result,
  };
  return result;
}

export type GameIdentityRef = {
  gameId: number;
  source?: GameSource | null;
  igdbId?: number;
  gameName?: string;
  coverUrl?: string;
};

/** One game from its card menu, or the selected games from the selection
 *  bar, which ends the selection in onSaved. */
export type NewShelfRequest = {
  games: readonly GameIdentityRef[];
  onSaved?: () => void;
};

export type GameIdentityResolver = (
  gameId: number,
  source?: GameSource | null,
  gameName?: string,
) => number | null | undefined;

function normalizedIdentityText(value: string | undefined) {
  return value?.trim().toLowerCase() ?? "";
}

function identityEvidenceConflicts(
  left: { gameName?: string; coverUrl?: string },
  right: { gameName?: string; coverUrl?: string },
) {
  const leftName = normalizedIdentityText(left.gameName);
  const rightName = normalizedIdentityText(right.gameName);
  if (!leftName || !rightName || leftName === rightName) return false;

  const leftCover = normalizedIdentityText(left.coverUrl);
  const rightCover = normalizedIdentityText(right.coverUrl);
  return !leftCover || !rightCover || leftCover !== rightCover;
}

// A server-side numeric id is only safe to reuse as identity evidence while
// the local and server metadata still describe the same game. This matters in
// test environments where resetting the database can issue an old id to a
// completely different game while desktop state survives the reset.
export function gameMetadataConflictsWithRef(
  metadata: Pick<GameMetadata, "name" | "coverUrl">,
  ref: Pick<GameIdentityRef, "gameName" | "coverUrl">,
) {
  return identityEvidenceConflicts(
    { gameName: metadata.name, coverUrl: metadata.coverUrl },
    ref,
  );
}

export function canonicalGameKey(ref: GameIdentityRef) {
  return ref.igdbId !== undefined
    ? `igdb#${ref.igdbId}`
    : `${ref.source ?? "unknown"}:${ref.gameId}`;
}

export function createGameIdentityResolver(
  gameMetadata: ReadonlyMap<string, GameMetadata>,
  exeCache: ReadonlyMap<string, ExeCacheEntry>,
  libraryImports: ReadonlyMap<string, LibraryImportEntry> = new Map(),
): GameIdentityResolver {
  type IdentityEvidence = {
    igdbId?: number;
    gameName?: string;
    coverUrl?: string;
  };
  const evidenceByPair = new Map<string, IdentityEvidence[]>();
  const byPair = new Map<string, Set<number>>();
  const byId = new Map<number, Set<number>>();
  const add = (
    gameId: number | undefined,
    source: GameSource | null | undefined,
    igdbId: number | undefined,
    gameName?: string,
    coverUrl?: string,
  ) => {
    if (gameId === undefined) return;
    const pair = `${source ?? "unknown"}:${gameId}`;
    const evidence = evidenceByPair.get(pair) ?? [];
    evidence.push({ igdbId, gameName, coverUrl });
    evidenceByPair.set(pair, evidence);
    if (igdbId === undefined) return;
    const pairIds = byPair.get(pair) ?? new Set<number>();
    pairIds.add(igdbId);
    byPair.set(pair, pairIds);
    const ids = byId.get(gameId) ?? new Set<number>();
    ids.add(igdbId);
    byId.set(gameId, ids);
  };

  for (const game of gameMetadata.values()) {
    add(game.id, game.source, game.igdbId, game.name, game.coverUrl);
  }
  for (const entry of exeCache.values()) {
    if (entry.state === "matched") {
      add(
        entry.gameId,
        entry.source,
        entry.igdbId,
        entry.gameName,
        entry.coverUrl,
      );
    }
  }
  for (const entry of libraryImports.values()) {
    add(entry.gameId, entry.source, entry.igdbId, entry.name, entry.coverUrl);
  }

  const conflictedPairs = new Set<string>();
  for (const [pair, evidence] of evidenceByPair) {
    if ((byPair.get(pair)?.size ?? 0) > 1) {
      conflictedPairs.add(pair);
      continue;
    }
    if (
      evidence.some((left, index) =>
        evidence
          .slice(index + 1)
          .some((right) => identityEvidenceConflicts(left, right)),
      )
    ) {
      conflictedPairs.add(pair);
    }
  }
  const conflictedIds = new Set(
    [...conflictedPairs].map((pair) =>
      Number(pair.slice(pair.lastIndexOf(":") + 1)),
    ),
  );

  const evidenceMatchesName = (pair: string, gameName: string | undefined) => {
    const expectedName = normalizedIdentityText(gameName);
    if (!expectedName) return true;
    const knownNames = (evidenceByPair.get(pair) ?? [])
      .map((evidence) => normalizedIdentityText(evidence.gameName))
      .filter(Boolean);
    return knownNames.length === 0 || knownNames.includes(expectedName);
  };

  return (gameId, source, gameName) => {
    const pair = `${source ?? "unknown"}:${gameId}`;
    if (conflictedPairs.has(pair)) return null;
    const exact = byPair.get(pair);
    if (exact?.size === 1) {
      return evidenceMatchesName(pair, gameName) ? [...exact][0] : null;
    }
    if (exact && exact.size > 1) return null;
    if (source) return undefined;
    if (conflictedIds.has(gameId)) return null;
    const candidates = byId.get(gameId);
    if (candidates?.size !== 1) return undefined;
    if (gameName) {
      const matchingPair = [...evidenceByPair.keys()].some(
        (candidate) =>
          candidate.endsWith(`:${gameId}`) &&
          evidenceMatchesName(candidate, gameName),
      );
      if (!matchingPair) return null;
    }
    return [...candidates][0];
  };
}

export function resolvedCanonicalGameKey(
  ref: GameIdentityRef,
  resolveIgdbId?: GameIdentityResolver,
) {
  const resolvedIgdbId = resolveIgdbId?.(ref.gameId, ref.source, ref.gameName);
  return canonicalGameKey({
    ...ref,
    // null means the resolver found contradictory metadata for this local
    // pair. In that case even a previously stamped id is unsafe and the
    // source/id pair remains isolated until authoritative data repairs it.
    igdbId:
      resolvedIgdbId === null
        ? undefined
        : (ref.igdbId ?? resolvedIgdbId ?? undefined),
  });
}

export function autoDetectionKeys(
  ref: GameIdentityRef,
  resolveIgdbId?: GameIdentityResolver,
) {
  return [
    ...new Set([
      resolvedCanonicalGameKey(ref, resolveIgdbId),
      `${ref.source ?? "unknown"}:${ref.gameId}`,
    ]),
  ];
}

export function useIsOffline() {
  return useAppStore((state) => isOfflineStatus(state.backendHealth.status));
}

export function isOfflineStatus(status: BackendHealthStatus) {
  return status === "offline" || status === "reconnecting";
}
