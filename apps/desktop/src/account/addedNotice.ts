import { create } from "zustand";
import {
  numbersWithout,
  type AddPreview,
} from "@playcounter/core/account/addPreview";

/* The card of the start after a library or a file was added
   (docs/account-merge-plan.md, "Step 7"): what came, kept over the restart
   in localStorage and read once at the start. */

export type AddedSummary = {
  /** "pc": this PC's library went into the account at a sign-in; "file": a
   *  backup file was added (Import data). */
  from: "pc" | "file";
  /** What the account grew by. */
  games: number;
  playtimeSeconds: number;
  sessions: number;
  /** Covers of up to three games that came new, most hours first. */
  covers: string[];
};

const STORAGE_KEY = "playcounter.addedNotice";

/** What the window's ticked games add: the numbers it showed on top. */
export function addedSummary(
  preview: AddPreview,
  leftOut: ReadonlySet<string>,
  from: AddedSummary["from"],
): AddedSummary {
  const after = numbersWithout(preview, leftOut);
  return {
    from,
    games: after.games - preview.before.games,
    playtimeSeconds: after.playtimeSeconds - preview.before.playtimeSeconds,
    sessions: after.sessions - preview.before.sessions,
    covers: preview.games
      .filter((game) => game.isNew && game.coverUrl && !leftOut.has(game.key))
      .slice(0, 3)
      .map((game) => game.coverUrl),
  };
}

/** Kept for the next start. Nothing is kept when nothing was added that the
 *  card could name. */
export function rememberAddedNotice(summary: AddedSummary) {
  if (
    summary.games <= 0 &&
    summary.playtimeSeconds <= 0 &&
    summary.sessions <= 0
  ) {
    return;
  }
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(summary));
  } catch {
    // Without storage the next start shows no card; nothing else is lost.
  }
}

const count = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) ? value : 0;

/** What the start before kept, once: the next call has nothing. */
export function takeAddedNotice(): AddedSummary | null {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(STORAGE_KEY);
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    return null;
  }
  if (raw === null) return null;
  try {
    const value = JSON.parse(raw) as Partial<AddedSummary>;
    return {
      from: value.from === "file" ? "file" : "pc",
      games: count(value.games),
      playtimeSeconds: count(value.playtimeSeconds),
      sessions: count(value.sessions),
      covers: Array.isArray(value.covers)
        ? value.covers.filter((url): url is string => typeof url === "string")
        : [],
    };
  } catch {
    return null;
  }
}

/** The card of this run. Undefined until the start read it; null once it
 *  is closed, or when there was nothing. */
export const useAddedNotice = create<{
  summary: AddedSummary | null | undefined;
}>(() => ({ summary: undefined }));
