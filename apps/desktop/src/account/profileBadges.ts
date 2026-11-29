import { parseMilestoneId, VERIFIED_COUNTS } from "../milestones";
import type { PlayerProfile } from "./profile";

/* The badges of the player's card (docs/profile-plan.md, "Badges and
   title"), worked out from data the PC already has. */

/** The player's place among the helpers: the reached steps of the approved
 *  contributions' milestones, and how many more reach the next. */
export function helperLevel(helped: number) {
  const level = VERIFIED_COUNTS.filter((step) => helped >= step).length;
  const next = VERIFIED_COUNTS[level] ?? null;
  return { level, next, left: next === null ? 0 : next - helped };
}

/** PlayCounter's release on Steam. An account dated before it was here
 *  before it. */
export const STEAM_RELEASE = "2026-12-10T00:00:00.000Z";

export function hereBeforeSteam(since: string | undefined) {
  const at = since ? Date.parse(since) : Number.NaN;
  return Number.isFinite(at) && at < Date.parse(STEAM_RELEASE);
}

/** Games finished, as a badge: the highest step reached. */
export const FINISHED_STEPS = [10, 25, 50, 100, 250];

export type ProfileBadge =
  | { id: "early" }
  | {
      id: "helper";
      level: number;
      helped: number;
      next: number | null;
      left: number;
    }
  | { id: "hours"; count: number }
  | { id: "finished"; count: number }
  | { id: "emulators"; count: number };

/** Every badge the player has, in the card's order. */
export function profileBadges(input: {
  since: string | undefined;
  /** Approved games and emulator matches together, as the card counts. */
  helped: number;
  /** The milestones reached (AwardedMilestone ids and their alias ids). */
  milestoneIds: readonly string[];
  /** Games with status Finished or a finished playthrough. */
  finished: number;
  /** Emulators with time on them. */
  emulators: number;
}): ProfileBadge[] {
  const badges: ProfileBadge[] = [];
  if (hereBeforeSteam(input.since)) badges.push({ id: "early" });
  const helper = helperLevel(input.helped);
  if (helper.level > 0) {
    badges.push({ id: "helper", helped: input.helped, ...helper });
  }
  const hours = Math.max(
    0,
    ...input.milestoneIds.map((id) => {
      const milestone = parseMilestoneId(id);
      return milestone?.category === "total" ? milestone.threshold : 0;
    }),
  );
  if (hours > 0) badges.push({ id: "hours", count: hours });
  const finished = FINISHED_STEPS.filter((step) => input.finished >= step).at(
    -1,
  );
  if (finished) badges.push({ id: "finished", count: finished });
  if (input.emulators >= 2) {
    badges.push({ id: "emulators", count: input.emulators });
  }
  return badges;
}

/** The badge the player shows as their title, while they have it. */
export function profileTitle(
  profile: PlayerProfile,
  badges: readonly ProfileBadge[],
): ProfileBadge | null {
  return badges.find((badge) => badge.id === profile.title) ?? null;
}
