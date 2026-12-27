import { tierRank, type GameTier } from "../personalLibrary";
import { comparePositions } from "../tierList";

export type MyGamesSortKey =
  | "recent"
  | "added"
  | "playtime"
  | "name"
  | "sessions"
  | "tier"
  | "timeToBeat"
  | "rating";

export const LAST_PLAYED_PROMOTION_DELAY_MS = 30_000;
export const NEW_GAME_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

export type MyGamesSortValue = {
  gameId: number;
  source: string | null;
  name: string;
  totalSeconds: number;
  sessionCount: number;
  lastPlayedAt: string;
  hasLastPlayedEvidence?: boolean;
  activeStartedAt?: string;
  /** A session runs right now, also in its first 30 seconds (activeStartedAt
   *  waits that long, for the Last played order). */
  playingNow?: boolean;
  /** When the game joined the library. Absent for games added before the
   *  date was kept and never played since. */
  addedAt?: string;
  /** Your tier from the game's journal. Absent = not rated. */
  tier?: GameTier;
  /** The game's place inside its tier (tierList.ts). */
  tierPos?: number;
  /** IGDB's Main story time in seconds. Absent = unknown or not loaded. */
  mainStorySeconds?: number;
  /** IGDB's rating, 0-100. Absent = unknown or not loaded. */
  rating?: number;
};

function newestFirst(left: string, right: string) {
  return Date.parse(right) - Date.parse(left);
}

function addedTime(game: Pick<MyGamesSortValue, "addedAt">) {
  const timestamp = Date.parse(game.addedAt ?? "");
  return Number.isFinite(timestamp) ? timestamp : 0;
}

/** My Games compares every session's dates each time it is built. */
const readDates = new Map<string, number>();

/** Date.parse, each text read once. */
export function dateMs(text: string) {
  let ms = readDates.get(text);
  if (ms === undefined) {
    // More than the dates of 50,000 sessions: old ones are among them.
    if (readDates.size > 100_000) readDates.clear();
    ms = Date.parse(text);
    readDates.set(text, ms);
  }
  return ms;
}

/** The earliest valid date: a game joined when its first route in appeared. */
export function earliestAddedAt(
  current: string | undefined,
  candidate: string | undefined,
) {
  const candidateTime = dateMs(candidate ?? "");
  if (!Number.isFinite(candidateTime)) return current;
  const currentTime = dateMs(current ?? "");
  return Number.isFinite(currentTime) && currentTime <= candidateTime
    ? current
    : candidate;
}

/** Added in the last week and not played yet, here or in its launcher, and
 *  added after "Mark all as seen" (seenAt), if that was used. */
export function isNewGame(
  game: Pick<
    MyGamesSortValue,
    | "addedAt"
    | "sessionCount"
    | "hasLastPlayedEvidence"
    | "activeStartedAt"
    | "playingNow"
  >,
  nowMs: number,
  seenAt?: string | null,
) {
  if (
    game.sessionCount > 0 ||
    game.hasLastPlayedEvidence ||
    game.activeStartedAt !== undefined ||
    game.playingNow
  ) {
    return false;
  }
  const addedMs = addedTime(game);
  // No date to compare with (never marked) leaves every game as it was.
  if (addedMs <= Date.parse(seenAt ?? "")) return false;
  return addedMs > 0 && nowMs - addedMs < NEW_GAME_WINDOW_MS;
}

function lastPlayedTime(game: MyGamesSortValue) {
  // Undated entries keep an added/import date for display, not recent-play rank.
  if (!game.hasLastPlayedEvidence && game.sessionCount === 0) return 0;
  const timestamp = Date.parse(game.lastPlayedAt);
  return Number.isFinite(timestamp) ? timestamp : 0;
}

export function mergeLastPlayedEvidence(
  current: string,
  candidate: string,
  currentIsPlayEvidence: boolean,
) {
  const candidateTime = dateMs(candidate);
  if (!Number.isFinite(candidateTime)) return current;
  if (!currentIsPlayEvidence) return candidate;

  const currentTime = dateMs(current);
  return !Number.isFinite(currentTime) || candidateTime > currentTime
    ? candidate
    : current;
}

/** Games with the number before games without it. */
function knownFirst(left: number | undefined, right: number | undefined) {
  return Number(left === undefined) - Number(right === undefined);
}

function stableIdentityOrder(left: MyGamesSortValue, right: MyGamesSortValue) {
  return (
    left.name.localeCompare(right.name) ||
    (left.source ?? "").localeCompare(right.source ?? "") ||
    left.gameId - right.gameId
  );
}

export function shouldPromoteActiveGame(
  startedAt: string,
  nowMs: number,
  delayMs = LAST_PLAYED_PROMOTION_DELAY_MS,
) {
  const startedAtMs = Date.parse(startedAt);
  return Number.isFinite(startedAtMs) && nowMs - startedAtMs >= delayMs;
}

export function compareMyGames(
  left: MyGamesSortValue,
  right: MyGamesSortValue,
  sortKey: MyGamesSortKey,
) {
  let order = 0;
  switch (sortKey) {
    case "playtime":
      order = right.totalSeconds - left.totalSeconds;
      break;
    case "name":
      order = left.name.localeCompare(right.name);
      break;
    case "sessions":
      order = right.sessionCount - left.sessionCount;
      break;
    case "added":
      order = addedTime(right) - addedTime(left);
      break;
    case "tier":
      // Unrated games come last; inside a tier, the player's order from the
      // Tier list page, then the most played first.
      order =
        tierRank(right.tier) - tierRank(left.tier) ||
        comparePositions(left.tierPos, right.tierPos) ||
        right.totalSeconds - left.totalSeconds;
      break;
    case "timeToBeat":
      // Shortest first; games without a time last, then A to Z.
      order =
        knownFirst(left.mainStorySeconds, right.mainStorySeconds) ||
        (left.mainStorySeconds ?? 0) - (right.mainStorySeconds ?? 0);
      break;
    case "rating":
      // Best first; unrated games last, then A to Z.
      order =
        knownFirst(left.rating, right.rating) ||
        (right.rating ?? 0) - (left.rating ?? 0);
      break;
    case "recent":
    default: {
      const leftActive = left.activeStartedAt !== undefined;
      const rightActive = right.activeStartedAt !== undefined;
      if (leftActive !== rightActive) return leftActive ? -1 : 1;
      order =
        leftActive && rightActive
          ? newestFirst(left.activeStartedAt!, right.activeStartedAt!)
          : lastPlayedTime(right) - lastPlayedTime(left);
      break;
    }
  }

  return order || stableIdentityOrder(left, right);
}
