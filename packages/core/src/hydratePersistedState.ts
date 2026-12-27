import {
  isLibraryProvider,
  validLibraryExternalId,
  type ContributionCounts,
  type ContributionStatus,
  type GameSource,
  type Session,
  type Settings,
} from "@playcounter/shared";
import { normalizeProfile } from "./account/profile";
import {
  sanitizeArchivedCounts,
  sanitizeCounts,
  sanitizeGameCounters,
  withCounts,
} from "./counters";
import { moveCaptionHotkey, normalizeAccentColor } from "./defaultSettings";
import {
  emulatorTargetCompatibility,
  isValidEmulatorBinaryPath,
  isValidEmulatorContentPath,
  type EmulatorBinaryEntry,
  type EmulatorLaunchCandidate,
  type EmulatorLaunchTarget,
} from "./emulatorLaunch";
import { adapterFor, isEmulatorExe } from "./emulators/registry";
import type {
  EmulatorMapping,
  EmulatorMappingShare,
  EmulatorObservation,
  KnownEmulator,
} from "./emulators/types";
import {
  autoDetectionKeys,
  canonicalGameKey,
  createGameIdentityResolver,
  fileMatchSource,
  gameMetadataKey,
} from "./gameIdentity";
import {
  isWindowsExecutablePath,
  launchFileBaseName,
  manualLaunchTargetKey,
} from "./gameLaunch";
import { sanitizeGameSecondsRecord } from "./gameSeconds";
import type {
  ActiveSession,
  AmbiguousProcessMatch,
  ExeCacheEntry,
  GameMetadata,
  LaunchTarget,
  LaunchTargetOwner,
} from "./gameTypes";
import {
  isLaunchWay,
  type LaunchWay,
  type SavedLaunchArguments,
  type SavedLaunchWayChoice,
} from "./launchWay";
import { isGenericExeName } from "./library/exeCandidates";
import { moveGenericNameLinksToFolders } from "./library/genericExeLinks";
import { playsOnConsole } from "./library/importProfiles";
import { normalizePlayCounterLibraryEntry } from "./library/playcounterLibrary";
import { providerFloorKey, providerFloors } from "./library/playtimeFloor";
import { normalizeWindowsDir, scopedExeLinkKey } from "./library/scopedLinks";
import {
  libraryEntryKey,
  type AccountReading,
  type IgnoredExeFolder,
  type LibraryImportEntry,
  type LibraryInstallEntry,
  type PlayCounterLibraryEntry,
  type ScopedExeLink,
} from "./library/types";
import {
  migrateAwardedMilestones,
  moveAdjustmentsOnTop,
  recordedSecondsByGame,
} from "./milestones";
import type { AppNotification } from "./notificationTypes";
import { isComputerName, sanitizePcNames } from "./pcNames";
import { readOwnTierLists } from "./ownTierList";
import {
  sanitizePlaythroughSeconds,
  type GameJournal,
  type PersonalShelf,
} from "./personalLibrary";
import { sanitizeRejectedGameFiles } from "./rejectedGameFiles";
import {
  foldSessionsIntoArchive,
  readPhoneArchive,
  type ArchivedPhoneGames,
} from "./sessionArchive";
import { normalizeSessions } from "./sessionPersistence";
import { resolveMyGamesPresentationSettings } from "./ui/myGamesPresentation";

/* The saved data, read into the state the library is counted from
   (ios-app-plan.md in the iOS repo, 4.1). Pure: nothing is read from or written to the
   app, so the desktop, the website's library and the iPhone app all count
   from the same state. What only a running desktop app has (pickers,
   notifications, guides, notices) is read in tracker.ts, hydrate. */

/** The session without a `pc` that is no name: the account takes anything. */
function withUsablePc(session: Session): Session {
  if (session.pc === undefined || isComputerName(session.pc)) return session;
  const { pc: _pc, ...rest } = session;
  return rest;
}

export type PersistedState = {
  gameJournals?: Record<string, GameJournal>;
  personalShelves?: PersonalShelf[];
  tierLists?: unknown;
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
  /** account/removedSessions.ts */
  sessionRule?: unknown;
  removedSessions?: unknown;
  /** account/addedTotals.ts */
  addedTotals?: unknown;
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
  archivedPhoneGames?: ArchivedPhoneGames;
  playtimeAdjustments?: Record<string, number>;
  customHeroArt?: unknown;
  customCoverArt?: unknown;
  pcNames?: unknown;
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
  closedPlayerMessages?: unknown;
};

export type HydrateOptions = {
  /** The settings a missing one falls back to. */
  baseSettings: Settings;
  /** The API this build talks to; a saved address never counts. */
  apiEndpoint: string;
  /** The app already runs: what runs now keeps its open window. */
  whileRunning?: boolean;
  /** Keep only the newest sessions; the older ones count in the totals. */
  sessionLimit?: number;
};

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
    const before = Number.isFinite(readAtMs) ? readAtMs : Infinity;
    const canonicalKey = providerFloorKey(entry);
    libraryImports.set(key, {
      ...entry,
      recordedSecondsAtRead:
        recorded.secondsFor(canonicalKey, before) -
        recorded.phoneSecondsFor(canonicalKey, before),
    });
    filled.add(canonicalKey);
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
      // An emulator counts through its games. Older imports could link it.
      if (isEmulatorExe(exeName)) continue;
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

export function reconcileLibraryImportIdentifierSources(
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

/** The first candidates a picker shows and saves; the rest are only counted. */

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
export function dedupeSessionsByGame(sessions: ActiveSession[]) {
  const byGame = new Map<string, ActiveSession>();
  for (const session of sessions) {
    const key = canonicalGameKey(session);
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

export function hydratePersistedState(
  persisted: PersistedState,
  options: HydrateOptions,
) {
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
  const loadedSettings: Settings = {
    ...options.baseSettings,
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
    apiEndpoint: options.apiEndpoint,
  };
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
  const exeCacheMap = new Map(
    (persisted.exeCache ?? []).map((entry) => {
      const { runningSince, folderRuntime, ...fields } = entry;
      const rest: ExeCacheEntry = fields;
      if (options.whileRunning && runningSince)
        rest.runningSince = runningSince;
      if (entry.state === "unmatched" && Array.isArray(folderRuntime)) {
        const seen = new Set<string>();
        const copies = folderRuntime.flatMap((copy) => {
          if (
            typeof copy?.exePath !== "string" ||
            !isWindowsExecutablePath(copy.exePath)
          )
            return [];
          const path = normalizeWindowsDir(copy.exePath);
          if (
            !path ||
            seen.has(path) ||
            !path.endsWith("\\" + entry.exeName.toLowerCase())
          )
            return [];
          seen.add(path);
          const seconds = copy.trackedSeconds;
          return [
            {
              exePath: copy.exePath,
              ...(seconds && Number.isFinite(seconds) && seconds > 0
                ? { trackedSeconds: seconds }
                : {}),
              ...(options.whileRunning &&
              copy.runningSince &&
              Number.isFinite(Date.parse(copy.runningSince))
                ? { runningSince: copy.runningSince }
                : {}),
            },
          ];
        });
        if (copies.length) rest.folderRuntime = copies;
      }
      // Came in with a backup before its time was marked (backup.ts), and has
      // not run here: the other PC counted all of it.
      if (rest.fromBackup && rest.trackedSeconds) rest.countedElsewhere = true;
      const normalized = normalizeApprovedCommunityIdentifierSource(
        // While the app runs, an app that runs keeps its open window.
        inferSuggestionStatus(rest),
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
  const hydrateMap = <T,>(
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
  const allSessions = normalizeSessions(
    (persisted.sessions ?? []).map((saved) => {
      const session = withUsablePc(saved);
      return session.counts === undefined
        ? inferSuggestionStatus(session)
        : withCounts(
            inferSuggestionStatus(session),
            sanitizeCounts(session.counts),
          );
    }),
  );
  const hydratedSessions = allSessions.slice(0, options.sessionLimit);
  const hydratedArchive = foldSessionsIntoArchive(
    Math.max(0, persisted.archivedSeconds ?? 0),
    sanitizeGameSecondsRecord(persisted.archivedGameSeconds, { signed: false }),
    allSessions.slice(hydratedSessions.length),
    sanitizePlaythroughSeconds(persisted.archivedPlaythroughSeconds),
    sanitizeGameSecondsRecord(persisted.archivedConsoleSeconds, {
      signed: false,
    }),
    sanitizeArchivedCounts(persisted.archivedCounts),
    readPhoneArchive(persisted.archivedPhoneGames),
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
      archivedPhoneGames: hydratedArchive.archivedPhoneGames,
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
      archivedPhoneGames: hydratedArchive.archivedPhoneGames,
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
  const emulatorMappings = new Map<string, EmulatorMapping>(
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
  return {
    state: {
      settings,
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
      tierLists: readOwnTierLists(persisted.tierLists),
      archivedPlaythroughSeconds: hydratedArchive.archivedPlaythroughSeconds,
      archivedCounts: hydratedArchive.archivedCounts,
      activeSessions: hydratedActiveSessions,
      emulatorMappings,
      knownEmulators,
      blacklist: new Set(
        (persisted.blacklist ?? []).map((exe) => exe.toLowerCase()),
      ),
      awardedMilestones: migrateAwardedMilestones(persisted),
      milestonesInitializedAt: persisted.milestonesInitializedAt ?? null,
      archivedSeconds: hydratedArchive.archivedSeconds,
      archivedGameSeconds: hydratedArchive.archivedGameSeconds,
      archivedConsoleSeconds: hydratedArchive.archivedConsoleSeconds,
      archivedPhoneGames: hydratedArchive.archivedPhoneGames,
      playtimeAdjustments,
      customHeroArt: sanitizeCustomHeroArt(persisted.customHeroArt),
      customCoverArt: sanitizeCustomCoverArt(persisted.customCoverArt),
      pcNames: sanitizePcNames(persisted.pcNames),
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
      playerProfile: normalizeProfile(persisted.profile),
    },
    /** Loading repaired or moved something: save it once. */
    needsSave:
      shouldPersistAchievementMigration ||
      shouldPersistLaunchPathOptOut ||
      backfilledLibraryExecutableCache ||
      unlinkedConsoleImportFiles ||
      movedGenericNameLinks,
  };
}

/** The library's part of the app's state, as loading leaves it. */
export type HydratedState = ReturnType<typeof hydratePersistedState>["state"];
