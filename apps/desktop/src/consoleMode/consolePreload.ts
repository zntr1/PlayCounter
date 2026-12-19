/* Console mode loads the art of the games further on in the background
   (docs/console-mode-plan.md), so browsing never waits for a banner. When
   it starts: the first 40 games of the open shelf and the first 10 of every
   other one; while browsing, always 15 games ahead of the poster. At most
   two pictures load at once, the ones next to the poster first, so the
   download stays the same size however big the library is. Only addresses
   are kept: the bytes stay in the browser's cache, and a picture nobody
   shows is not held decoded in memory. */

import type { GameSummary } from "@playcounter/core/library/ownGames";
import { LruCache } from "../lruCache";
import { preloadRange } from "./consoleLayout";
import { consoleGameKey, type ConsoleShelf } from "./consoleShelves";

/** Of the open shelf, the games at its front load too. */
export const PRELOAD_OPEN_SHELF = 40;
/** Of every other shelf, so LB/RB land on ready art. */
export const PRELOAD_OTHER_SHELF = 10;
/** Pictures downloading at the same time. */
export const PRELOAD_AT_ONCE = 2;

/** The games whose art loads ahead, in the order to ask for them: around the
 *  poster nearest first, then the front of the open shelf, then the front of
 *  every other shelf. Each game once. */
export function preloadOrder(
  shelves: readonly ConsoleShelf[],
  shelfIndex: number,
  index: number,
): GameSummary[] {
  const list = shelves[shelfIndex]?.games ?? [];
  const order = [
    ...preloadRange(list.length, index).map((place) => list[place]),
    ...list.slice(0, PRELOAD_OPEN_SHELF),
    ...shelves.flatMap((shelf, place) =>
      place === shelfIndex ? [] : shelf.games.slice(0, PRELOAD_OTHER_SHELF),
    ),
  ];
  const seen = new Set<string>();
  return order.filter((game) => {
    const key = consoleGameKey(game);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// About 680 games with cover, banner and logo at 256 characters per URL.
// The queue holds two images per game for the open shelf and ~20 others.
const done = new LruCache<string, true>(
  2048,
  1024 * 1024,
  (url) => 2 * url.length,
);
const MAX_WAITING = 512;
const running = new Map<string, HTMLImageElement>();
const logos = new Map<string, HTMLImageElement>();
let waiting: string[] = [];

function alreadyLoaded(url: string) {
  return done.get(url) || running.has(url) || logos.has(url);
}

/** The pictures to load, most needed first. Replaces the last list: what is
 *  already loading finishes, the rest follows the new order. */
export function setPreloadWanted(urls: readonly (string | null | undefined)[]) {
  const seen = new Set<string>();
  for (const url of urls) {
    if (!url || alreadyLoaded(url)) continue;
    seen.add(url);
    if (seen.size >= MAX_WAITING) break;
  }
  waiting = [...seen];
  pump();
}

function pump() {
  while (running.size < PRELOAD_AT_ONCE && waiting.length > 0) {
    const url = waiting.shift()!;
    if (!alreadyLoaded(url)) decode(url, running);
  }
}

function decode(url: string, active: Map<string, HTMLImageElement>) {
  const image = new Image();
  active.set(url, image);
  image.decoding = "async";
  image.src = url;
  // Broken addresses fall back where the image is drawn.
  void image
    .decode()
    .catch(() => {})
    .finally(() => {
      if (active.get(url) !== image) return;
      active.delete(url);
      done.set(url, true);
      pump();
    });
}

/** Small logos load immediately, up to a full screen and several shelves
 * ahead. Skipping speculative work never prevents drawing a visible logo. */
export function preloadImage(url: string | null | undefined) {
  if (!url || alreadyLoaded(url) || logos.size >= 128) return;
  decode(url, logos);
}

/** For tests. */
export function clearPreloadedImages() {
  done.clear();
  running.clear();
  logos.clear();
  waiting = [];
}
