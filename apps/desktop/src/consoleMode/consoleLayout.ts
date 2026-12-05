import type { GameDetailsState } from "../gameDetails";
import { heroArtwork } from "../ui/GameBanner";

/* Where console mode draws each cover (docs/console-mode-plan.md, variant
   C · Poster). Measured on the window, not in pixels of a fixed design, so a
   TV and a monitor show the same picture. Covers are 2:3. */

export const UP_NEXT_COUNT = 6;

export type PosterSlot = {
  x: number;
  y: number;
  /** Cover height; its width is two thirds of it. */
  height: number;
  visible: boolean;
};

export const POSTER_HEIGHT = 0.7;
export const POSTER_TOP = 0.15;
export const SIDE_MARGIN = 0.06;
/** Space between the poster and the text column right of it. */
export const COLUMN_GAP = 0.05;
export const ROW_HEIGHT = 0.17;
const ROW_BOTTOM = 0.85;
const ROW_GAP = 0.012;

/** Left edge of the column right of the poster: text and Up next. */
export function columnLeft(width: number, height: number) {
  return (
    width * SIDE_MARGIN + (height * POSTER_HEIGHT * 2) / 3 + width * COLUMN_GAP
  );
}

/** The place of the cover `offset` steps after the selected one. */
export function posterSlot(
  offset: number,
  width: number,
  height: number,
): PosterSlot {
  const posterHeight = height * POSTER_HEIGHT;
  const posterX = width * SIDE_MARGIN;
  if (offset === 0) {
    return {
      x: posterX,
      y: height * POSTER_TOP,
      height: posterHeight,
      visible: true,
    };
  }
  if (offset < 0) {
    // Passed covers slide out to the left at poster size.
    return {
      x: posterX - ((posterHeight * 2) / 3) * 0.6,
      y: height * POSTER_TOP,
      height: posterHeight,
      visible: false,
    };
  }
  const rowHeight = height * ROW_HEIGHT;
  const step = (rowHeight * 2) / 3 + width * ROW_GAP;
  return {
    x: columnLeft(width, height) + (offset - 1) * step,
    y: height * ROW_BOTTOM - rowHeight,
    height: rowHeight,
    visible: offset <= UP_NEXT_COUNT,
  };
}

export type ConsoleBackdrop = {
  /** The game's wide art; null while its details load or when it has none. */
  art: string | null;
  /** The game's own cover, drawn as a dim, blurred light under the art. */
  ambient: string | null;
};

/** What lies behind the selected game: only its own pictures, never the
 *  last game's (docs/console-mode-plan.md). */
export function consoleBackdrop(
  pickedArt: string | undefined,
  details: GameDetailsState,
  coverUrl: string,
): ConsoleBackdrop {
  const ambient = coverUrl || null;
  if (pickedArt) return { art: pickedArt, ambient };
  const art =
    details.status === "ready"
      ? (heroArtwork(undefined, details.details) ?? null)
      : null;
  return { art, ambient };
}

/** How far ahead of the poster art keeps loading while browsing. */
export const PRELOAD_AHEAD = 15;

/** The places whose art loads ahead: two games back, the poster and the 15
 *  after it. Nearest first; at the same distance, ahead first. */
export function preloadRange(length: number, index: number) {
  const first = Math.max(0, index - 2);
  const last = Math.min(length - 1, index + PRELOAD_AHEAD);
  const range: number[] = [];
  for (let place = first; place <= last; place += 1) range.push(place);
  const rank = (place: number) =>
    Math.abs(place - index) * 2 + (place < index ? 1 : 0);
  return range.sort((left, right) => rank(left) - rank(right));
}
