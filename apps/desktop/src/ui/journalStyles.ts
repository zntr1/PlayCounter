import {
  GAME_STATUSES,
  type GameStatus,
  type GameTier,
} from "@playcounter/core/personalLibrary";

export { STATUS_TONES } from "./statusTones";

export const GAME_STATUS_LIST = Object.keys(GAME_STATUSES) as GameStatus[];

/** Tier-list colours, hot to cold (styles.css): on the black cover badge and
 *  on the card menu's Tier group. */
export const TIER_TONES: Record<GameTier, string> = {
  S: "text-tier-s",
  A: "text-tier-a",
  B: "text-tier-b",
  C: "text-tier-c",
  D: "text-tier-d",
  F: "text-tier-f",
};

/** First line of a note, trimmed to fit a single-line preview. */
export function notePreview(note: string, limit = 120) {
  const line = note.trim().split("\n", 1)[0].trim();
  return line.length > limit ? `${line.slice(0, limit - 1)}…` : line;
}
