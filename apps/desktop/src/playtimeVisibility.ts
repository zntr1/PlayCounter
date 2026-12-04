import type { PlaytimeShown } from "@playcounter/shared";

/* Settings › Playtime: the formatters show dots instead of digits. Kept
   outside the store so the formatters can read it without importing the
   store; the store keeps it in step with Settings.playtimeShown. */

/** Stands in for the digits of a hidden playtime. */
export const HIDDEN_DIGITS = "••";

let shown: PlaytimeShown = "all";

export function setPlaytimeShown(value: PlaytimeShown) {
  shown = value;
}

/** Totals, history, sessions that ended: hidden unless all is shown. */
export function playtimeHidden() {
  return shown !== "all";
}

/** The running session's clock: hidden only when nothing is shown. */
export function sessionTimeHidden() {
  return shown === "none";
}
