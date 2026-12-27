import type {
  ContributionCounts,
  ContributionStatus,
  Session,
  Settings,
} from "@playcounter/shared";
import type { FeedbackReplyCursor } from "./notifications";
import type { AppNotification } from "@playcounter/core/notificationTypes";
import type { DiscoveredReviewReminder } from "./discoveredReminder";
import type { AwardedMilestone } from "@playcounter/core/milestones";
import type { ArchivedPhoneGames } from "@playcounter/core/sessionArchive";
import type { ArchivedCounts } from "@playcounter/core/counters";
import { normalizeSessions } from "@playcounter/core/sessionPersistence";
import {
  readAddedTotals,
  type AddedTotals,
} from "@playcounter/core/account/addedTotals";
import type { AccountSync } from "@playcounter/core/account/sync";
import {
  readRemovedSessions,
  SESSION_RULE,
  type RemovedSessions,
} from "@playcounter/core/account/removedSessions";
import {
  type GameJournal,
  type PersonalShelf,
} from "@playcounter/core/personalLibrary";
import type {
  EmulatorMapping,
  EmulatorObservation,
  KnownEmulator,
} from "@playcounter/core/emulators/types";
import { defaultTourProgress, type TourProgress } from "./ui/tour/tourState";
import type { ToolUsage } from "./toolUsage";
import type { ClosedPlayerMessages } from "./playerMessages";
import type { PlayerProfile } from "@playcounter/core/account/profile";
import type { PcNames } from "@playcounter/core/pcNames";
import type { OwnTierList } from "@playcounter/core/ownTierList";
import {
  isPackedText,
  markPacked,
  packSavedText,
  packSessions,
  readSavedText,
} from "@playcounter/core/packedSessions";
import { useAccount } from "./account/session";
import { getT } from "./i18n";

const t = getT("settings");

export const STORAGE_KEY = "playcounter:v1";
/**
 * What changed in LIVE_FIELDS since STORAGE_KEY was last written. These change
 * on every scan or every minute while games, software and emulators run.
 * Rewriting all of STORAGE_KEY (about half a megabyte) for them sent every
 * other PlayCounter window (live timer, overlays) a storage event with two
 * copies of it, and those copies piled up in their memory.
 */
export const LIVE_STORAGE_KEY = "playcounter:v1:live";
const LIVE_FIELDS = new Set<string>([
  "activeSessions", // a running session saves its progress once a minute
  "toolUsage", // software time, every scan
  "exeCache", // the time of running Discovered apps, once a minute
  "knownEmulators", // "last seen", every scan while an emulator runs
  "emulatorMappings", // "last seen", every scan while an emulator game runs
  "emulatorObservations", // the time of unrecognized emulator games
]);
/** Past this, the changes go into one write of STORAGE_KEY instead. */
const MAX_LIVE_SAVE_LENGTH = 8_192;
/** Ties a LIVE_STORAGE_KEY save to the STORAGE_KEY write it continues. */
const SAVE_ID_FIELD = "saveId";
export const MAX_STORED_NOTIFICATIONS = 100;
/** A longer list is saved packed (packedSessions.ts). */
const MAX_PLAIN_SESSIONS = 2_500;

export type PersistableAppState = {
  gameJournals?: Record<string, GameJournal>;
  personalShelves?: PersonalShelf[];
  tierLists?: OwnTierList[];
  archivedPlaythroughSeconds?: Record<string, number>;
  archivedCounts?: ArchivedCounts;
  installUuid: string | null;
  contributionOwnerUuid: string | null;
  settings: Settings;
  exeCache: ReadonlyMap<string, unknown>;
  launchTargets?: ReadonlyMap<string, unknown>;
  manualLaunchTargets?: ReadonlyMap<string, unknown>;
  launchWayChoices?: ReadonlyMap<string, string>;
  launchArguments?: ReadonlyMap<string, string>;
  emulatorAutoBinaries?: ReadonlyMap<string, unknown>;
  emulatorManualBinaries?: ReadonlyMap<string, unknown>;
  emulatorAutoLaunchTargets?: ReadonlyMap<string, unknown>;
  emulatorManualLaunchTargets?: ReadonlyMap<string, unknown>;
  emulatorLaunchCandidates?: ReadonlyMap<string, unknown>;
  gameMetadata: ReadonlyMap<string, unknown>;
  libraryImports?: ReadonlyMap<string, unknown>;
  playcounterLibrary?: ReadonlyMap<string, unknown>;
  libraryInstalls?: ReadonlyMap<string, unknown>;
  scopedExeLinks?: ReadonlyMap<string, unknown>;
  ignoredExeFolders?: ReadonlyMap<string, unknown>;
  rejectedGameFiles?: readonly unknown[];
  recentSessions: Session[];
  activeSessions: unknown[];
  ambiguousMatches: unknown[];
  emulatorMappings?: ReadonlyMap<string, EmulatorMapping>;
  emulatorObservations?: EmulatorObservation[];
  knownEmulators?: ReadonlyMap<string, KnownEmulator>;
  blacklist: ReadonlySet<string>;
  notifications: AppNotification[];
  feedbackReplyCursor?: FeedbackReplyCursor | null;
  discoveredReviewReminder: DiscoveredReviewReminder;
  seenContributionStatus: Record<string, ContributionStatus>;
  contributionCounts: ContributionCounts;
  emulatorContributionCounts?: ContributionCounts;
  awardedMilestones: AwardedMilestone[];
  milestonesInitializedAt: string | null;
  archivedSeconds: number;
  archivedGameSeconds: Record<string, number>;
  archivedConsoleSeconds?: Record<string, number>;
  archivedPhoneGames?: ArchivedPhoneGames;
  playtimeAdjustments: Record<string, number>;
  customHeroArt?: Record<string, string>;
  customCoverArt?: Record<string, string>;
  pcNames?: PcNames;
  toolUsage?: ToolUsage;
  collapsedSections: string[];
  autoDetectedGameKeys: string[];
  memoryLaneNotPlayed?: number[];
  tourProgress?: TourProgress;
  playerProfile?: PlayerProfile;
  lastSeenReleaseNotesVersion: string | null;
  suppressStartupNotificationsOnce?: boolean;
  suppressContributionNotificationsOnce?: boolean;
  languageNoticeSeen?: boolean;
  battleNetPlaytimeNoticeSeen?: boolean;
  closedScanWarnings?: string[];
  discordInviteSnoozedAt?: string | null;
  discordInviteDone?: boolean;
  closedPlayerMessages?: ClosedPlayerMessages;
};

export type PersistedPayload = {
  gameJournals?: Record<string, GameJournal>;
  personalShelves?: PersonalShelf[];
  tierLists?: OwnTierList[];
  archivedPlaythroughSeconds: Record<string, number>;
  /** Counts of sessions that left History; absent in older saves. */
  archivedCounts?: ArchivedCounts;
  installUuid?: string;
  contributionOwnerUuid?: string;
  settings: Settings;
  exeCache: unknown[];
  launchTargets?: unknown[];
  manualLaunchTargets?: unknown[];
  /** Start with, per game: `{ key, way }`. */
  launchWayChoices?: unknown[];
  /** Startup arguments, per game: `{ key, args }`. */
  launchArguments?: unknown[];
  emulatorAutoBinaries?: unknown[];
  emulatorManualBinaries?: unknown[];
  emulatorAutoLaunchTargets?: unknown[];
  emulatorManualLaunchTargets?: unknown[];
  emulatorLaunchCandidates?: unknown[];
  gameMetadata: unknown[];
  libraryImports?: unknown[];
  playcounterLibrary?: unknown[];
  libraryInstalls?: unknown[];
  scopedExeLinks?: unknown[];
  ignoredExeFolders?: unknown[];
  rejectedGameFiles?: unknown[];
  sessions: Session[];
  activeSessions: unknown[];
  ambiguousMatches: unknown[];
  emulatorMappings?: EmulatorMapping[];
  emulatorObservations?: EmulatorObservation[];
  knownEmulators?: KnownEmulator[];
  blacklist: string[];
  notifications: AppNotification[];
  feedbackReplyCursor?: FeedbackReplyCursor | null;
  discoveredReviewReminder?: DiscoveredReviewReminder;
  seenContributionStatus: Record<string, ContributionStatus>;
  contributionCounts: ContributionCounts;
  emulatorContributionCounts?: ContributionCounts;
  awardedMilestones?: AwardedMilestone[];
  awardedMilestoneIds: string[];
  milestonesInitializedAt?: string;
  archivedSeconds: number;
  archivedGameSeconds: Record<string, number>;
  /** The console part of archivedGameSeconds; absent in older saves. */
  archivedConsoleSeconds: Record<string, number>;
  archivedPhoneGames: ArchivedPhoneGames;
  playtimeAdjustments: Record<string, number>;
  customHeroArt?: Record<string, string>;
  customCoverArt?: Record<string, string>;
  pcNames?: PcNames;
  toolUsage?: ToolUsage;
  collapsedSections?: string[];
  autoDetectedGameKeys?: string[];
  memoryLaneNotPlayed?: number[];
  tours?: TourProgress;
  /** Absent while the player picked nothing. */
  profile?: PlayerProfile;
  lastSeenReleaseNotesVersion?: string;
  suppressStartupNotificationsOnce?: boolean;
  suppressContributionNotificationsOnce?: boolean;
  languageNoticeSeen?: boolean;
  battleNetPlaytimeNoticeSeen?: boolean;
  closedScanWarnings?: string[];
  discordInviteSnoozedAt?: string;
  discordInviteDone?: boolean;
  closedPlayerMessages?: ClosedPlayerMessages;
  /** What the account sync has to know (removedSessions.ts and
   *  addedTotals.ts in core). */
  sessionRule?: typeof SESSION_RULE;
  removedSessions?: RemovedSessions;
  addedTotals?: AddedTotals;
};

export type PersistedProjection = Pick<
  PersistedPayload,
  "sessions" | "notifications"
>;

export type PersistResult =
  | ({ status: "suspended" } & PersistedProjection)
  | ({ status: "saved" } & PersistedProjection)
  | ({ status: "trimmed"; droppedNotifications: number } & PersistedProjection)
  | ({ status: "failed"; error: unknown } & PersistedProjection);

const PERSISTABLE_STATE_KEYS = Object.keys({
  gameJournals: true,
  personalShelves: true,
  tierLists: true,
  archivedPlaythroughSeconds: true,
  archivedCounts: true,
  installUuid: true,
  contributionOwnerUuid: true,
  settings: true,
  exeCache: true,
  launchTargets: true,
  manualLaunchTargets: true,
  launchWayChoices: true,
  launchArguments: true,
  emulatorAutoBinaries: true,
  emulatorManualBinaries: true,
  emulatorAutoLaunchTargets: true,
  emulatorManualLaunchTargets: true,
  emulatorLaunchCandidates: true,
  gameMetadata: true,
  libraryImports: true,
  playcounterLibrary: true,
  libraryInstalls: true,
  scopedExeLinks: true,
  ignoredExeFolders: true,
  rejectedGameFiles: true,
  recentSessions: true,
  activeSessions: true,
  ambiguousMatches: true,
  emulatorMappings: true,
  emulatorObservations: true,
  knownEmulators: true,
  blacklist: true,
  notifications: true,
  feedbackReplyCursor: true,
  discoveredReviewReminder: true,
  seenContributionStatus: true,
  contributionCounts: true,
  emulatorContributionCounts: true,
  awardedMilestones: true,
  milestonesInitializedAt: true,
  archivedSeconds: true,
  archivedGameSeconds: true,
  archivedConsoleSeconds: true,
  archivedPhoneGames: true,
  playtimeAdjustments: true,
  customHeroArt: true,
  customCoverArt: true,
  pcNames: true,
  toolUsage: true,
  collapsedSections: true,
  autoDetectedGameKeys: true,
  memoryLaneNotPlayed: true,
  tourProgress: true,
  playerProfile: true,
  lastSeenReleaseNotesVersion: true,
  suppressStartupNotificationsOnce: true,
  suppressContributionNotificationsOnce: true,
  languageNoticeSeen: true,
  battleNetPlaytimeNoticeSeen: true,
  closedScanWarnings: true,
  discordInviteSnoozedAt: true,
  discordInviteDone: true,
  closedPlayerMessages: true,
} satisfies Record<keyof PersistableAppState, true>) as Array<
  keyof PersistableAppState
>;

function snapshotPersistableInput(state: PersistableAppState) {
  const snapshot: Partial<PersistableAppState> = {};
  for (const key of PERSISTABLE_STATE_KEYS) {
    (snapshot as Record<string, unknown>)[key] = state[key];
  }
  return snapshot as PersistableAppState;
}

function samePersistableInput(
  left: PersistableAppState,
  right: PersistableAppState,
) {
  for (const key of PERSISTABLE_STATE_KEYS) {
    if (!Object.is(left[key], right[key])) return false;
  }
  return true;
}

const launchWayChoiceEntriesCache = new WeakMap<
  ReadonlyMap<string, string>,
  Array<{ key: string; way: string }>
>();
const launchArgumentEntriesCache = new WeakMap<
  ReadonlyMap<string, string>,
  Array<{ key: string; args: string }>
>();

function serializeLaunchWayChoices(map?: ReadonlyMap<string, string>) {
  if (!map || map.size === 0) return [];
  const cached = launchWayChoiceEntriesCache.get(map);
  if (cached && cached.length === map.size) return cached;
  const entries = [...map.entries()].map(([key, way]) => ({ key, way }));
  launchWayChoiceEntriesCache.set(map, entries);
  return entries;
}

function serializeLaunchArguments(map?: ReadonlyMap<string, string>) {
  if (!map || map.size === 0) return [];
  const cached = launchArgumentEntriesCache.get(map);
  if (cached && cached.length === map.size) return cached;
  const entries = [...map.entries()].map(([key, args]) => ({ key, args }));
  launchArgumentEntriesCache.set(map, entries);
  return entries;
}

let lastSessions: { input: Session[]; saved: Session[] } | undefined;

/** The sessions as they are saved, newest first. The same list again while
 *  no session changed: what the account sync read of it still holds then. */
function sessionsToSave(input: Session[]): Session[] {
  if (lastSessions && samePersistedValue(lastSessions.input, input)) {
    lastSessions.input = input;
  } else {
    lastSessions = { input, saved: normalizeSessions(input) };
  }
  return lastSessions.saved;
}

/** The sessions as they were last saved or loaded, and what was noted then.
 *  What the next save no longer has of them was removed here. */
let lastKept: {
  sessions: Session[];
  removed: RemovedSessions | null;
  rule: typeof SESSION_RULE | undefined;
  addedTotals: AddedTotals | null;
} = { sessions: [], removed: null, rule: undefined, addedTotals: null };

/**
 * What the account sync has to know: the sessions that are gone, and the
 * totals an imported file brought. The first is worked out for each save, so
 * none of the places that remove sessions has to think of it, and a save that
 * failed loses nothing.
 */
function notesForAccount(
  sessions: Session[],
): Pick<PersistedPayload, "sessionRule" | "removedSessions" | "addedTotals"> {
  const { session, ended } = useAccount.getState();
  const accountId = (session ?? ended)?.accountId;
  if (!accountId) return { sessionRule: SESSION_RULE };
  const ids = new Set(
    lastKept.removed?.accountId === accountId ? lastKept.removed.ids : [],
  );
  if (sessions !== lastKept.sessions) {
    for (const { id } of lastKept.sessions) ids.add(id);
  }
  if (ids.size > 0) for (const { id } of sessions) ids.delete(id);
  const { addedTotals } = lastKept;
  return {
    sessionRule: lastKept.rule,
    removedSessions: ids.size > 0 ? { accountId, ids: [...ids] } : undefined,
    addedTotals:
      addedTotals?.accountId === accountId ? addedTotals : undefined,
  };
}

/** Data was loaded, at the start or because another PC changed something:
 *  what the app holds now is where removals are counted from. */
export function sessionsLoaded(
  sessions: Session[],
  saved: {
    sessionRule?: unknown;
    removedSessions?: unknown;
    addedTotals?: unknown;
  },
) {
  lastKept = {
    sessions,
    removed: readRemovedSessions(saved.removedSessions),
    rule: saved.sessionRule === SESSION_RULE ? SESSION_RULE : undefined,
    addedTotals: readAddedTotals(saved.addedTotals),
  };
}

/**
 * The account has what this PC changed: the sessions it no longer has and the
 * totals it has now need no note any more. Written with the next save.
 */
export function notesSynced(
  account: Pick<AccountSync, "notInAccount" | "hasTotals">,
) {
  const { removed, rule, addedTotals } = lastKept;
  const done = new Set(removed ? account.notInAccount(removed.ids) : []);
  const byInstall = Object.entries(addedTotals?.byInstall ?? {});
  const waiting = byInstall.filter(([key]) => !account.hasTotals(key));
  if (
    done.size === 0 &&
    waiting.length === byInstall.length &&
    rule === SESSION_RULE
  ) {
    return;
  }
  lastKept = {
    ...lastKept,
    removed: removed && {
      ...removed,
      ids: removed.ids.filter((id) => !done.has(id)),
    },
    rule: SESSION_RULE,
    addedTotals:
      addedTotals && waiting.length > 0
        ? { ...addedTotals, byInstall: Object.fromEntries(waiting) }
        : null,
  };
  const cache = persistenceCaches.get(localStorage);
  if (cache) cache.lastInput = undefined;
}

export function createPersistedPayload(
  state: PersistableAppState,
): PersistedPayload {
  const sessions = sessionsToSave(state.recentSessions);
  return {
    installUuid: state.installUuid ?? undefined,
    gameJournals: state.gameJournals ?? {},
    personalShelves: state.personalShelves ?? [],
    tierLists: state.tierLists?.length ? state.tierLists : undefined,
    archivedPlaythroughSeconds: state.archivedPlaythroughSeconds ?? {},
    archivedCounts:
      state.archivedCounts && Object.keys(state.archivedCounts).length > 0
        ? state.archivedCounts
        : undefined,
    contributionOwnerUuid: state.contributionOwnerUuid ?? undefined,
    settings: state.settings,
    exeCache: [...state.exeCache.values()],
    launchTargets: [...(state.launchTargets?.values() ?? [])],
    manualLaunchTargets: [...(state.manualLaunchTargets?.values() ?? [])],
    launchWayChoices: serializeLaunchWayChoices(state.launchWayChoices),
    launchArguments: serializeLaunchArguments(state.launchArguments),
    emulatorAutoBinaries: [...(state.emulatorAutoBinaries?.values() ?? [])],
    emulatorManualBinaries: [...(state.emulatorManualBinaries?.values() ?? [])],
    emulatorAutoLaunchTargets: [
      ...(state.emulatorAutoLaunchTargets?.values() ?? []),
    ],
    emulatorManualLaunchTargets: [
      ...(state.emulatorManualLaunchTargets?.values() ?? []),
    ],
    emulatorLaunchCandidates: [
      ...(state.emulatorLaunchCandidates?.values() ?? []),
    ],
    gameMetadata: [...state.gameMetadata.values()],
    libraryImports: [...(state.libraryImports?.values() ?? [])],
    playcounterLibrary: [...(state.playcounterLibrary?.values() ?? [])],
    libraryInstalls: [...(state.libraryInstalls?.values() ?? [])],
    scopedExeLinks: [...(state.scopedExeLinks?.values() ?? [])],
    ignoredExeFolders: [...(state.ignoredExeFolders?.values() ?? [])],
    rejectedGameFiles: [...(state.rejectedGameFiles ?? [])],
    sessions,
    activeSessions: state.activeSessions,
    ambiguousMatches: state.ambiguousMatches,
    emulatorMappings: [...(state.emulatorMappings?.values() ?? [])],
    knownEmulators: [...(state.knownEmulators?.values() ?? [])],
    emulatorObservations: (state.emulatorObservations ?? []).filter(
      (observation) =>
        observation.kind === "host-notice"
          ? Boolean(observation.dismissedAt)
          : observation.state !== "resolving" ||
            observation.autoResolve === false ||
            Boolean(observation.trackedSeconds),
    ),
    blacklist: [...state.blacklist],
    notifications: state.notifications.slice(0, MAX_STORED_NOTIFICATIONS),
    feedbackReplyCursor: state.feedbackReplyCursor ?? null,
    discoveredReviewReminder: state.discoveredReviewReminder ?? undefined,
    seenContributionStatus: state.seenContributionStatus,
    contributionCounts: state.contributionCounts,
    emulatorContributionCounts: state.emulatorContributionCounts ?? {
      suggested: 0,
      verified: 0,
      pending: 0,
      rejected: 0,
    },
    awardedMilestones: state.awardedMilestones,
    awardedMilestoneIds: [
      ...new Set(
        state.awardedMilestones.flatMap((milestone) => [
          milestone.id,
          ...(milestone.aliasIds ?? []),
        ]),
      ),
    ],
    milestonesInitializedAt: state.milestonesInitializedAt ?? undefined,
    archivedSeconds: state.archivedSeconds,
    archivedGameSeconds: state.archivedGameSeconds,
    archivedConsoleSeconds: state.archivedConsoleSeconds ?? {},
    archivedPhoneGames: state.archivedPhoneGames ?? {},
    playtimeAdjustments: state.playtimeAdjustments,
    customHeroArt:
      state.customHeroArt && Object.keys(state.customHeroArt).length > 0
        ? state.customHeroArt
        : undefined,
    customCoverArt:
      state.customCoverArt && Object.keys(state.customCoverArt).length > 0
        ? state.customCoverArt
        : undefined,
    pcNames:
      state.pcNames && Object.keys(state.pcNames).length > 0
        ? state.pcNames
        : undefined,
    toolUsage:
      state.toolUsage && Object.keys(state.toolUsage).length > 0
        ? state.toolUsage
        : undefined,
    collapsedSections: state.collapsedSections,
    autoDetectedGameKeys: [...new Set(state.autoDetectedGameKeys)],
    memoryLaneNotPlayed: state.memoryLaneNotPlayed?.length
      ? [...new Set(state.memoryLaneNotPlayed)]
      : undefined,
    tours: state.tourProgress ?? defaultTourProgress(),
    profile:
      state.playerProfile && Object.keys(state.playerProfile).length > 0
        ? state.playerProfile
        : undefined,
    lastSeenReleaseNotesVersion: state.lastSeenReleaseNotesVersion ?? undefined,
    suppressStartupNotificationsOnce:
      state.suppressStartupNotificationsOnce || undefined,
    suppressContributionNotificationsOnce:
      state.suppressContributionNotificationsOnce || undefined,
    languageNoticeSeen: state.languageNoticeSeen || undefined,
    battleNetPlaytimeNoticeSeen: state.battleNetPlaytimeNoticeSeen || undefined,
    closedScanWarnings: state.closedScanWarnings?.length
      ? state.closedScanWarnings
      : undefined,
    discordInviteSnoozedAt: state.discordInviteSnoozedAt ?? undefined,
    discordInviteDone: state.discordInviteDone || undefined,
    closedPlayerMessages:
      Object.keys(state.closedPlayerMessages ?? {}).length > 0
        ? state.closedPlayerMessages
        : undefined,
    ...notesForAccount(sessions),
  };
}

function isQuotaExceeded(error: unknown) {
  return (
    error instanceof DOMException &&
    (error.name === "QuotaExceededError" || error.code === 22)
  );
}

function projection(payload: PersistedPayload): PersistedProjection {
  return {
    sessions: payload.sessions,
    notifications: payload.notifications,
  };
}

type EncodedField = { value: unknown; json: string | undefined };
type PersistenceCache = {
  /** Shallow snapshot of the last successfully persisted PersistableAppState. */
  lastInput?: PersistableAppState;
  /** Projection returned for lastInput, reused when nothing persisted changed. */
  lastProjection?: PersistedProjection;
  /** The fields as STORAGE_KEY holds them. */
  fields?: Map<string, EncodedField>;
  /** Whether STORAGE_KEY holds the sessions packed. */
  packed?: boolean;
  /** SAVE_ID_FIELD of that STORAGE_KEY write. */
  saveId?: string;
  /** LIVE_STORAGE_KEY as written since then, if it was. */
  liveJson?: string;
};

type PathKey = string | number;
/** [path, value] sets a value, [path] removes it. */
type LiveChange = [PathKey[], unknown] | [PathKey[]];

// Store collections and their entries are immutable. Keep only the latest
// projection per storage instance, so scans can reuse unchanged history and
// field encodings without retaining older versions of the application state.
const persistenceCaches = new WeakMap<Storage, PersistenceCache>();

// A reset keeps writes disabled until the app restarts, including late scan
// results and already queued store updates. A failed reset may only be retried
// or followed by a reload; resuming this in-memory state could resurrect data.
let persistenceSuspended = false;

// Saved data that failed to load stays untouched: saving the empty or partial
// state that replaced it would erase it. Saves and automatic backups stay off
// for this run, while a backup can still be restored over it.
let loadFailed = false;

/* The account sync (account/sync.ts) is told what was saved, after it was
   saved. Without an account there is no listener, and a save does what it
   always did. */
type SavedListener = (payload: PersistedPayload) => void;
let savedListener: SavedListener | null = null;

export function listenToSaves(listener: SavedListener | null) {
  savedListener = listener;
}

/** After a save went through. `wrote`: it changed what is saved. */
function afterSave(payload: PersistedPayload, wrote: boolean) {
  lastKept = {
    sessions: payload.sessions,
    removed: payload.removedSessions ?? null,
    rule: payload.sessionRule,
    addedTotals: payload.addedTotals ?? null,
  };
  if (!savedListener || !wrote) return;
  try {
    savedListener(payload);
  } catch {
    // Whatever the listener does, the save itself has succeeded.
  }
}

export function suspendPersistenceForReset() {
  persistenceSuspended = true;
}

export function blockPersistenceAfterFailedLoad() {
  loadFailed = true;
}

export function isPersistenceSuspended() {
  return persistenceSuspended || loadFailed;
}

function samePersistedValue(left: unknown, right: unknown): boolean {
  return (
    Object.is(left, right) ||
    (Array.isArray(left) &&
      Array.isArray(right) &&
      left.length === right.length &&
      left.every((value, index) => Object.is(value, right[index])))
  );
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function ownValue(record: Record<string, unknown>, key: string) {
  return Object.hasOwn(record, key) ? record[key] : undefined;
}

/** Adds what turns `before` into `after`, as JSON stores them, to `changes`. */
function collectChanges(
  before: unknown,
  after: unknown,
  path: PathKey[],
  changes: LiveChange[],
) {
  if (Object.is(before, after)) return;
  if (after === undefined) {
    changes.push([[...path]]);
  } else if (
    Array.isArray(before) &&
    Array.isArray(after) &&
    after.length >= before.length
  ) {
    for (let index = 0; index < after.length; index++) {
      path.push(index);
      if (index < before.length) {
        collectChanges(before[index], after[index], path, changes);
      } else {
        changes.push([[...path], after[index] ?? null]);
      }
      path.pop();
    }
  } else if (isPlainRecord(before) && isPlainRecord(after)) {
    for (const key of Object.keys(before)) {
      if (before[key] !== undefined && ownValue(after, key) === undefined) {
        changes.push([[...path, key]]);
      }
    }
    for (const key of Object.keys(after)) {
      if (after[key] === undefined) continue;
      path.push(key);
      collectChanges(ownValue(before, key), after[key], path, changes);
      path.pop();
    }
  } else {
    changes.push([[...path], after]);
  }
}

function isPathKey(key: unknown): key is PathKey {
  return (
    (typeof key === "string" && key !== "__proto__") ||
    (typeof key === "number" && Number.isInteger(key) && key >= 0)
  );
}

function isObject(value: unknown): value is Record<PathKey, unknown> {
  return typeof value === "object" && value !== null;
}

/** Applies saved changes to a parsed STORAGE_KEY; false if they don't fit. */
function applyLiveChanges(record: Record<string, unknown>, changes: unknown) {
  if (!Array.isArray(changes)) return false;
  for (const change of changes) {
    if (!Array.isArray(change) || (change.length !== 1 && change.length !== 2))
      return false;
    const path: unknown = change[0];
    if (!Array.isArray(path) || path.length === 0 || !path.every(isPathKey))
      return false;
    let parent: unknown = record;
    for (const key of path.slice(0, -1)) {
      parent = isObject(parent) ? parent[key] : undefined;
    }
    if (!isObject(parent)) return false;
    const key = path[path.length - 1];
    if (change.length === 2) parent[key] = change[1];
    else delete parent[key];
  }
  return true;
}

function newSaveId() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

/** Writes STORAGE_KEY as `text` makes it, packed when the plain text doesn't
 *  fit. Returns whether it is packed. */
function writeWhole(
  storage: Storage,
  packed: boolean,
  text: (packed: boolean) => string,
) {
  try {
    storage.setItem(STORAGE_KEY, text(packed));
    return packed;
  } catch (error) {
    if (packed || !isQuotaExceeded(error)) throw error;
  }
  storage.setItem(STORAGE_KEY, text(true));
  return true;
}

function writePayload(
  storage: Storage,
  cache: PersistenceCache,
  payload: PersistedPayload,
) {
  const fields = new Map<string, EncodedField>();
  const liveValues = new Map<string, unknown>();
  const liveChanges: LiveChange[] = [];
  // Once packed it stays packed: a list that got shorter could need more room
  // than before otherwise, and not fit.
  cache.packed ??= isPackedText(storage.getItem(STORAGE_KEY));
  const packed = cache.packed || payload.sessions.length > MAX_PLAIN_SESSIONS;
  const packedSessions = () => ({
    value: payload.sessions,
    json: packSessions(payload.sessions),
  });
  let changed = !cache.fields;
  for (const [key, value] of Object.entries(payload)) {
    const previous = cache.fields?.get(key);
    if (previous && samePersistedValue(previous.value, value)) {
      fields.set(key, previous);
    } else if (previous && LIVE_FIELDS.has(key)) {
      // STORAGE_KEY keeps its value until STORAGE_KEY is written again.
      fields.set(key, previous);
      liveValues.set(key, value);
      collectChanges(previous.value, value, [key], liveChanges);
    } else {
      const field =
        key === "sessions" && packed
          ? packedSessions()
          : { value, json: JSON.stringify(value) };
      fields.set(key, field);
      if (!previous || previous.json !== field.json) changed = true;
    }
  }
  if (cache.fields?.size !== fields.size) changed = true;

  // Only successful writes become the baseline. A failed save must be retried
  // even when the next scan supplies exactly the same state.
  if (!changed && cache.saveId !== undefined) {
    if (liveChanges.length === 0 && cache.liveJson === undefined) {
      cache.fields = fields;
      return false;
    }
    const liveJson = JSON.stringify({
      [SAVE_ID_FIELD]: cache.saveId,
      changes: liveChanges,
    });
    if (liveJson.length <= MAX_LIVE_SAVE_LENGTH) {
      const wrote = liveJson !== cache.liveJson;
      if (wrote) storage.setItem(LIVE_STORAGE_KEY, liveJson);
      cache.liveJson = liveJson;
      cache.fields = fields;
      return wrote;
    }
  }

  for (const [key, value] of liveValues) {
    fields.set(key, { value, json: JSON.stringify(value) });
  }
  const saveId = newSaveId();
  // A LIVE_STORAGE_KEY left from before carries another save id: ignored.
  cache.packed = writeWhole(storage, packed, (asPacked) => {
    if (asPacked && !packed) fields.set("sessions", packedSessions());
    const json = `{${[
      `${JSON.stringify(SAVE_ID_FIELD)}:${JSON.stringify(saveId)}`,
      ...[...fields]
        .filter(([, field]) => field.json !== undefined)
        .map(([key, field]) => `${JSON.stringify(key)}:${field.json}`),
    ].join(",")}}`;
    return asPacked ? markPacked(json) : json;
  });
  cache.fields = fields;
  cache.saveId = saveId;
  cache.liveJson = undefined;
  return true;
}

export function persistAppState(state: PersistableAppState): PersistResult {
  if (isPersistenceSuspended()) {
    return {
      status: "suspended",
      ...projection(createPersistedPayload(state)),
    };
  }
  // Accessing localStorage itself can throw when storage is unavailable.
  let storage: Storage;
  try {
    storage = localStorage;
  } catch (error) {
    return {
      status: "failed",
      error,
      ...projection(createPersistedPayload(state)),
    };
  }
  let cache = persistenceCaches.get(storage);
  if (!cache) {
    cache = {};
    persistenceCaches.set(storage, cache);
  }
  if (
    cache.saveId !== undefined &&
    cache.lastInput &&
    cache.lastProjection &&
    storage.length > 0 &&
    samePersistableInput(cache.lastInput, state)
  ) {
    return { status: "saved", ...cache.lastProjection };
  }
  const payload = createPersistedPayload(state);
  try {
    const wrote = writePayload(storage, cache, payload);
    const savedProjection = projection(payload);
    cache.lastInput = snapshotPersistableInput(state);
    cache.lastProjection = savedProjection;
    afterSave(payload, wrote);
    return { status: "saved", ...savedProjection };
  } catch (error) {
    if (!isQuotaExceeded(error)) {
      return { status: "failed", error, ...projection(payload) };
    }

    const withoutNotifications = { ...payload, notifications: [] };
    if (payload.notifications.length > 0) {
      try {
        const wrote = writePayload(storage, cache, withoutNotifications);
        const trimmedProjection = projection(withoutNotifications);
        cache.lastInput = undefined;
        cache.lastProjection = undefined;
        afterSave(withoutNotifications, wrote);
        return {
          status: "trimmed",
          droppedNotifications: payload.notifications.length,
          ...trimmedProjection,
        };
      } catch (notificationRetryError) {
        if (!isQuotaExceeded(notificationRetryError)) {
          return {
            status: "failed",
            error: notificationRetryError,
            ...projection(payload),
          };
        }
      }
    }

    // Full, and nothing is thrown away for it: the player is told.
    return { status: "failed", error, ...projection(payload) };
  }
}

/** The saved state with the changes saved while things ran (LIVE_STORAGE_KEY),
 *  when they continue this very write of STORAGE_KEY. */
function withLiveChanges(record: Record<string, unknown>, raw: string | null) {
  if (!isPlainRecord(record) || raw === null) return record;
  const saveId = record[SAVE_ID_FIELD];
  delete record[SAVE_ID_FIELD];
  if (typeof saveId !== "string") return record;
  let live: unknown;
  try {
    live = JSON.parse(localStorage.getItem(LIVE_STORAGE_KEY) ?? "null");
  } catch {
    return record;
  }
  if (!isPlainRecord(live) || live[SAVE_ID_FIELD] !== saveId) return record;
  if (applyLiveChanges(record, live.changes)) return record;
  // Changes that don't fit are dropped: STORAGE_KEY is whole on its own.
  const whole = readSavedText(raw) as Record<string, unknown>;
  delete whole[SAVE_ID_FIELD];
  return whole;
}

export function readPersistedRecord(
  onParseError?: () => void,
): Record<string, unknown> {
  let raw: string | null;
  let record: Record<string, unknown>;
  try {
    raw = localStorage.getItem(STORAGE_KEY);
    record = readSavedText(raw ?? "{}") as Record<string, unknown>;
  } catch {
    onParseError?.();
    return {};
  }
  return withLiveChanges(record, raw);
}

/** All saved data as one JSON text, e.g. for a backup file. */
export function readPersistedText(): string | null {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (raw === null) return null;
  try {
    return JSON.stringify(
      withLiveChanges(readSavedText(raw) as Record<string, unknown>, raw),
    );
  } catch {
    // Unreadable data is kept exactly as it is.
    return raw;
  }
}

/** Puts back STORAGE_KEY as it was read earlier, e.g. after a failed restore. */
export function restorePersistedText(text: string | null) {
  persistenceCaches.delete(localStorage);
  if (text === null) localStorage.removeItem(STORAGE_KEY);
  else localStorage.setItem(STORAGE_KEY, text);
}

export function writePersistedRecord(data: Record<string, unknown>) {
  if (persistenceSuspended) throw new Error(t("PlayCounter is resetting. Please wait a moment."));
  persistenceCaches.delete(localStorage);
  const { [SAVE_ID_FIELD]: _saveId, ...record } = data;
  const sessions = Array.isArray(record.sessions) ? record.sessions : [];
  writeWhole(
    localStorage,
    sessions.length > MAX_PLAIN_SESSIONS ||
      isPackedText(localStorage.getItem(STORAGE_KEY)),
    (packed) =>
      packed
        ? packSavedText({ ...record, sessions })
        : JSON.stringify(record),
  );
}
