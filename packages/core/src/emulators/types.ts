import type {
  EmulatorContentKind,
  ContributionStatus,
  EmulatorId,
  EmulatorSignalTrust,
  Game,
  GameSource,
} from "@playcounter/shared";

export type EmulatorMappingShare = {
  status: ContributionStatus | "already_curated";
  gameId: number;
  submittedAt: string;
  curatedGameName?: string;
};

export type RawEmulatorSignals = {
  emulatorId: string;
  exeName: string;
  exePath?: string | null;
  pid: number;
  startedAtUnix: number;
  args: string[];
  workingDirectory?: string | null;
  windowTitle: string | null;
  openFiles?: string[];
  /** Newest entry of the emulator's recent-games list (melonDS). */
  recentFile?: string;
  /** The Android app in front, from the emulator's own log (BlueStacks). */
  foregroundApp?: ForegroundApp;
  /** Loaded core DLL and content_history.lpl snapshot (RetroArch). */
  retroarch?: RetroArchState;
};

/** Loaded Libretro core and top history entry from RetroArch. */
export type RetroArchState = {
  loadedCore?: string | null;
  modulesReadable: boolean;
  historyTop?: RetroArchHistoryEntry | null;
  /** Off or without room for an entry. */
  historyDisabled?: boolean;
  /** The top entry can be from another running RetroArch. */
  historyShared?: boolean;
  historyMtimeUnix?: number | null;
  /** The files in each zip the start arguments name, by the argument. */
  launchZips?: Record<string, string[]>;
};

export type RetroArchHistoryEntry = {
  path: string;
  label?: string | null;
  corePath?: string | null;
  coreName?: string | null;
  /** The files in the zip `path` names, when `path` does not say which. */
  innerNames?: string[];
};

/** An Android app: its package, plus name and Play category when known. */
export type ForegroundApp = {
  package: string;
  label?: string | null;
  category?: string | null;
};

export type EmulatorDetectionSource =
  | "window_title"
  | "launch_arguments"
  | "open_file_handle"
  | "recent_file"
  | "activity_log";

export type EmulatorContentSignal = {
  kind: EmulatorContentKind;
  value: string;
  display: string;
  trust: EmulatorSignalTrust;
  shareable: boolean;
  volatile: boolean;
  detectionSource?: EmulatorDetectionSource;
  searchHint?: string;
  shareableSearchHint?: boolean;
  platformHint?: string;
};

export type EmulatorReading =
  | { state: "content"; content: EmulatorContentSignal }
  | { state: "idle" }
  | {
      state: "unidentified";
      reason: "no-signal" | "title-not-parsable";
    };

export type EmulatorReadContext = {
  denylist: ReadonlySet<string>;
  privateTokens: readonly string[];
};

export interface EmulatorAdapter {
  id: EmulatorId;
  label: string;
  /** Guest systems, e.g. "GameCube / Wii". */
  platformLabel: string;
  /** Emulator page subtitle. */
  subtitle: string;
  /** The console of one game, for an emulator of many consoles. */
  systemLabel?(contentValue: string): string | undefined;
  /** What the player can do when no game is recognized. */
  unidentifiedHint?: string;
  /** Host executables, lowercase. Mirrors EMULATOR_HOSTS in Rust. */
  exeNames: readonly string[];
  read(
    signals: RawEmulatorSignals,
    context: EmulatorReadContext,
  ): EmulatorReading;
  launch?: EmulatorLaunchCapability;
}

export type EmulatorFileLaunchTarget = {
  kind: "file";
  filePath: string;
};

export type EmulatorLaunchDiscovery = {
  target: EmulatorFileLaunchTarget;
  source: "launch_arguments" | "open_file_handle" | "recent_file";
};

export type EmulatorTargetCompatibility =
  | { valid: true; association: "proven" | "requires_confirmation" }
  | { valid: false; reason: string };

export interface EmulatorLaunchCapability {
  targetKinds: readonly ["file"];
  fileExtensions: readonly string[];
  /** Example when the file has to be in a particular location. */
  filePattern?: string;
  isValidContentFile(fileName: string, filePath?: string): boolean;
  identifyTarget(
    target: EmulatorFileLaunchTarget,
    context: EmulatorReadContext,
  ): EmulatorContentSignal | null;
  discoverTarget(signals: RawEmulatorSignals): EmulatorLaunchDiscovery | null;
  validateTargetForMapping(
    mapping: EmulatorMapping,
    target: EmulatorFileLaunchTarget,
  ): EmulatorTargetCompatibility;
}

export type EmulatorContentObservation = {
  kind: "content";
  key: string;
  emulatorId: string;
  label: string;
  hostExeName: string;
  contentKind: EmulatorContentKind;
  contentValue: string;
  display: string;
  trust: EmulatorSignalTrust;
  shareable: boolean;
  detectionSource?: EmulatorDetectionSource;
  searchHint?: string;
  shareableSearchHint?: boolean;
  platformHint?: string;
  state: "resolving" | "ambiguous" | "unknown";
  /** False once the player forgot which game it is: what the server knows is
   *  then only a suggestion. */
  autoResolve?: boolean;
  candidates?: Game[];
  detectedAt: string;
  lastCheckedAt?: string;
  runningSince?: string;
  trackedSeconds?: number;
  /** Part of trackedSeconds came in with a backup (see ExeCacheEntry). */
  countedElsewhere?: boolean;
  /** The play going on now. It becomes the session once the game is known;
   *  what was played before it is a session of its own. */
  openPlay?: EmulatorOpenPlay;
  /** Finished plays, each a session once the game is known. trackedSeconds
   *  counts them too, and can hold more: time from before these were kept. */
  earlierPlays?: EmulatorEarlierPlay[];
  endedAt?: string;
};

export type EmulatorEarlierPlay = {
  startedAt: string;
  endedAt: string;
  /** Played in it, without sleep. */
  seconds: number;
};

export type EmulatorOpenPlay = {
  startedAt: string;
  /** Sleep left out since `startedAt`, as on a session. */
  pausedMs?: number;
  resumedAt?: string;
  /** trackedSeconds from before `startedAt`. */
  earlierSeconds: number;
};

export type EmulatorHostNotice = {
  kind: "host-notice";
  key: string;
  emulatorId: string;
  label: string;
  hostExeName: string;
  reason: "no-signal" | "title-not-parsable";
  detectedAt: string;
  endedAt?: string;
  dismissedAt?: string;
};

export type EmulatorObservation =
  | EmulatorContentObservation
  | EmulatorHostNotice;

export type EmulatorMapping = {
  contentKey: string;
  emulatorId: string;
  label: string;
  contentKind: EmulatorContentKind;
  contentValue: string;
  display: string;
  trust: EmulatorSignalTrust;
  decision: "game" | "ignored";
  gameId?: number;
  igdbId?: number;
  gameName?: string;
  coverUrl?: string;
  source?: GameSource;
  confidence: "curated" | "probable" | "user";
  needsConfirmation?: boolean;
  /** Privacy decision captured when this mapping was created. */
  shareable?: boolean;
  /** How the emulator exposed this content identity. Missing on legacy rows. */
  detectionSource?: EmulatorDetectionSource;
  /** Only server-confirmed submission outcomes are persisted. */
  share?: EmulatorMappingShare;
  decidedAt: string;
  lastSeenAt: string;
};

export type EmulatorRuntimeState = {
  idleCount: number;
  lastContentKey?: string;
};

export type KnownEmulator = {
  emulatorId: string;
  label: string;
  firstSeenAt: string;
  lastSeenAt: string;
  hostExeNames: string[];
};
