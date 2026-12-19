import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ConsoleShelf } from "./consoleShelves";
import {
  clearPreloadedImages,
  preloadImage,
  preloadOrder,
  setPreloadWanted,
} from "./consolePreload";

/* docs/console-mode-plan.md: browsing never waits for a banner. When console
   mode starts, the art of the games further on loads in the background:
   the first 40 of the open shelf and the first 10 of every other one, and
   while browsing always 15 games ahead of the poster. At most 2 pictures
   load at once, the ones next to the poster first. */

const ids = new Map<string, number>();
const idOf = (name: string) => {
  if (!ids.has(name)) ids.set(name, ids.size + 1);
  return ids.get(name)!;
};
// The same game on two shelves is the same game: same id.
const shelf = (id: ConsoleShelf["id"], names: string[]): ConsoleShelf => ({
  id,
  games: names.map(
    (name) => ({ name, gameId: idOf(name), source: "igdb" }) as never,
  ),
});
const numbered = (prefix: string, count: number) =>
  Array.from({ length: count }, (_, index) => `${prefix}${index}`);
const names = (games: ReturnType<typeof preloadOrder>) =>
  games.map((game) => game.name);

describe("console mode loading order", () => {
  it("on start: the games around the poster first, then the rest of the open shelf's first 40, then the first 10 of every other shelf", () => {
    const recent = shelf("recent", numbered("R", 100));
    const favorites = shelf("favorites", numbered("F", 30));
    const all = shelf("all", numbered("A", 30));

    const order = names(preloadOrder([recent, favorites, all], 0, 0));

    expect(order.slice(0, 16)).toEqual(numbered("R", 16));
    expect(order.slice(16, 40)).toEqual(numbered("R", 40).slice(16));
    expect(order.slice(40)).toEqual([
      ...numbered("F", 10),
      ...numbered("A", 10),
    ]);
  });

  it("while browsing: 15 games ahead of the poster come first, wherever it is", () => {
    const recent = shelf("recent", numbered("R", 100));

    const order = names(preloadOrder([recent], 0, 60));

    expect(order.slice(0, 5)).toEqual(["R60", "R61", "R59", "R62", "R58"]);
    expect(order).toContain("R75");
    expect(order).not.toContain("R76");
    // The front of the shelf stays wanted for going back with LB/RB.
    expect(order).toContain("R0");
    expect(order).toHaveLength(18 + 40);
  });

  it("asks for a game once, even when it sits on two shelves", () => {
    const order = names(
      preloadOrder(
        [shelf("recent", ["X", "Y"]), shelf("all", ["Y", "X"])],
        1,
        0,
      ),
    );
    expect(order).toEqual(["Y", "X"]);
  });
});

describe("console mode background loading", () => {
  let started: string[];
  let finish: Map<string, () => void>;

  beforeEach(() => {
    clearPreloadedImages();
    started = [];
    finish = new Map();
    vi.stubGlobal(
      "Image",
      class {
        decoding = "auto";
        private url = "";
        set src(value: string) {
          this.url = value;
          started.push(value);
        }
        decode() {
          return new Promise<void>((resolve) => finish.set(this.url, resolve));
        }
      },
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  const done = async (url: string) => {
    finish.get(url)!();
    await Promise.resolve();
    await Promise.resolve();
  };

  it("loads at most 2 pictures at once, in the order asked", async () => {
    setPreloadWanted(["a", "b", "c", "d"]);
    expect(started).toEqual(["a", "b"]);
    await done("a");
    expect(started).toEqual(["a", "b", "c"]);
  });

  it("takes a new order at once: what the poster needs now goes before what was asked earlier", async () => {
    setPreloadWanted(["a", "b", "c", "d"]);
    setPreloadWanted(["x", "d", "c"]);
    await done("a");
    expect(started).toEqual(["a", "b", "x"]);
    await done("b");
    expect(started).toEqual(["a", "b", "x", "d"]);
  });

  it("never loads a picture twice", async () => {
    setPreloadWanted(["a"]);
    await done("a");
    setPreloadWanted(["a", "b"]);
    expect(started).toEqual(["a", "b"]);
  });

  it("limits the speculative queue and remembers only recent addresses", async () => {
    const urls = numbered("cover", 3000);
    setPreloadWanted(urls);
    for (const url of urls.slice(0, 512)) await done(url);
    expect(started).toHaveLength(512);
    for (const url of urls.slice(512)) {
      preloadImage(url);
      await done(url);
    }
    setPreloadWanted(["cover2999", "cover0"]);
    expect(started.slice(-2)).toEqual(["cover2999", "cover0"]);
  });

  it("does not decode a queued logo twice or count a pre-reset completion", async () => {
    setPreloadWanted(["a", "b", "logo"]);
    preloadImage("logo");
    await done("a");
    expect(started).toEqual(["a", "b", "logo"]);
    const old = finish.get("b")!;
    clearPreloadedImages();
    setPreloadWanted(["b", "c", "d"]);
    old();
    await Promise.resolve();
    await Promise.resolve();
    expect(started.slice(-2)).toEqual(["b", "c"]);
    await done("b");
    expect(started.at(-1)).toBe("d");
  });
});
