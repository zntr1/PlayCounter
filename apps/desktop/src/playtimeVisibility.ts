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

/** Match the session clock when reviewing a timed attempt in the journal. */
export function formatClock(seconds: number) {
  if (sessionTimeHidden()) return `${HIDDEN_DIGITS}:${HIDDEN_DIGITS}`;
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;
  const mm = String(minutes).padStart(2, "0");
  const ss = String(secs).padStart(2, "0");
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
}
