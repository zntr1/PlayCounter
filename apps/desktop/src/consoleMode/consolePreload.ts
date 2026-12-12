/* Console mode loads the art of the games further on in the background
   (docs/console-mode-plan.md), so browsing never waits for a banner. When
   it starts: the first 40 games of the open shelf and the first 10 of every
   other one; while browsing, always 15 games ahead of the poster. At most
   two pictures load at once, the ones next to the poster first, so the
   download stays the same size however big the library is. Only addresses
   are kept: the bytes stay in the browser's cache, and a picture nobody
   shows is not held decoded in memory. */

import type { GameSummary } from "@playcounter/core/library/ownGames";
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

const done = new Set<string>();
const running = new Set<string>();
let waiting: string[] = [];

/** The pictures to load, most needed first. Replaces the last list: what is
 *  already loading finishes, the rest follows the new order. */
export function setPreloadWanted(urls: readonly (string | null | undefined)[]) {
  const seen = new Set<string>();
  waiting = urls.filter((url): url is string => {
    if (!url || done.has(url) || running.has(url) || seen.has(url))
      return false;
    seen.add(url);
    return true;
  });
  pump();
}

function pump() {
  while (running.size < PRELOAD_AT_ONCE && waiting.length > 0) {
    const url = waiting.shift()!;
    running.add(url);
    const image = new Image();
    image.decoding = "async";
    image.src = url;
    // A broken address is the game's own business: its art falls back where
    // it is drawn.
    void image
      .decode()
      .catch(() => {})
      .finally(() => {
        running.delete(url);
        done.add(url);
        pump();
      });
  }
}

/** A small picture right away, outside the queue (logos). */
export function preloadImage(url: string | null | undefined) {
  if (!url || done.has(url) || running.has(url)) return;
  done.add(url);
  const image = new Image();
  image.decoding = "async";
  image.src = url;
  void image.decode().catch(() => {});
}

/** For tests. */
export function clearPreloadedImages() {
  done.clear();
  running.clear();
  waiting = [];
}
