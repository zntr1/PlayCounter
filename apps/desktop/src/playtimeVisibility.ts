/* "Hide playtime": the formatters show dots instead of digits. Kept outside
   the store so the formatters can read it without importing the store; the
   store keeps it in step with Settings.hidePlaytime. */

/** Stands in for the digits of a hidden playtime. */
export const HIDDEN_DIGITS = "••";

let hidden = false;

export function setPlaytimeHidden(value: boolean) {
  hidden = value;
}

export function playtimeHidden() {
  return hidden;
}
