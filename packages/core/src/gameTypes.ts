import type {
  ContributionStatus,
  EmulatorLaunchContext,
  Game,
  GameSource,
  IdentifierFlagReason,
} from "@playcounter/shared";
import type { LibraryImportEntry } from "./library/types";

/* The library's saved shapes, as every module that counts or syncs reads
   them. The app's state (store.ts) is built from them. */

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
  /** A running lap carries fractional seconds from the previous one.
   *  Zero still marks an intentional split for the short-session filter. */
  lapCarryMs?: number;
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
  matchedLocalizedName?: string;
  coverUrl: string;
  releaseYear?: number;
  platforms?: string[];
  source: Exclude<GameSource, "custom">;
};

export type FolderRuntime = {
  exePath: string;
  trackedSeconds?: number;
  runningSince?: string;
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
  /** Per-copy time for generic names. The last seen path below is only
   * for display and never proves which copy earned an old name total. */
  folderRuntime?: FolderRuntime[];
  // Runtime accumulated while this exe is discovered but not yet matched to a
  // game. Folded forward on every scan and credited to the game when the exe is
  // taken over. Deleted when the exe is ignored.
  trackedSeconds?: number;
  /** Part of trackedSeconds came in with a backup: another PC counted it, so
   *  the session made of it names no PC. Goes with trackedSeconds. */
  countedElsewhere?: boolean;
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
  "trackedSeconds" | "runningSince" | "folderRuntime"
>;

export type LibraryExeCache = ReadonlyMap<string, LibraryExeEntry>;

export type LaunchTargetOwner = {
  gameId: number;
  source: GameSource | null;
};

export type LaunchTarget = {
  exeName: string;
  path: string;
  owner: LaunchTargetOwner;
};

/** The program list a reader is handed: the store's own, or the one the
 *  pages that show games get (LibraryExeCache). Never written to. */
export type ReadExeCache = { exeCache: ReadonlyMap<string, ExeCacheEntry> };

export type GameIdentityRef = {
  gameId: number;
  source?: GameSource | null;
  igdbId?: number;
  gameName?: string;
  coverUrl?: string;
};

export type GameIdentityResolver = (
  gameId: number,
  source?: GameSource | null,
  gameName?: string,
) => number | null | undefined;

export type GameAliasRef = {
  gameId: number;
  source: Game["source"] | null;
};
