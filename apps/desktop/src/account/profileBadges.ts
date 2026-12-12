import {
  helperLevel,
  hereBeforeSteam,
  STEAM_RELEASE,
  type ProfileBadgeId,
} from "@playcounter/shared";
import { parseMilestoneId } from "@playcounter/core/milestones";

/* The badges of the player's card (docs/profile-plan.md, "Badges and
   title"). Here before Steam and the helper level count as the server does
   (packages/shared): "since" is the server's, and with an account the
   contribution counts are the account's (docs/account-facts-plan.md). */

export { helperLevel, hereBeforeSteam, STEAM_RELEASE };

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

/** The badge the player shows as their title (the account's), while they
 *  have it. */
export function profileTitle(
  title: ProfileBadgeId | null | undefined,
  badges: readonly ProfileBadge[],
): ProfileBadge | null {
  return badges.find((badge) => badge.id === title) ?? null;
}
