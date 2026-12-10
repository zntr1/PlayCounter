import type { GameTimeToBeat } from "@playcounter/shared";
import { timeToBeatMarks, type Pace } from "../howLongToBeat";

/* Suggested hours for the Memory lane end screen, derived from IGDB's time
   to beat. Keeps the player's choices clean (whole hours from 2 h on, half
   hours between 1 h and 2 h, quarter hours below 1 h) and never shows two
   pills with the same rounded hour value. */

export type TimeSuggestion = {
  pace: Pace;
  hours: number;
  seconds: number;
};

const HOUR = 3_600;

/** Rounds IGDB seconds to a clean hour pick for Memory lane. */
export function suggestedHours(seconds: number): number {
  if (seconds >= 2 * HOUR) return Math.round(seconds / HOUR);
  if (seconds >= HOUR) return Math.round(seconds / (HOUR / 2)) / 2;
  return Math.max(0.25, Math.round(seconds / (HOUR / 4)) / 4);
}

/** IGDB's time-to-beat paces as distinct hour picks, shortest first. */
export function timeToBeatSuggestions(
  time: GameTimeToBeat | undefined,
): TimeSuggestion[] {
  const seen = new Set<number>();
  const suggestions: TimeSuggestion[] = [];
  for (const mark of timeToBeatMarks(time)) {
    const hours = suggestedHours(mark.seconds);
    if (seen.has(hours)) continue;
    seen.add(hours);
    suggestions.push({ pace: mark.pace, hours, seconds: mark.seconds });
  }
  return suggestions;
}
