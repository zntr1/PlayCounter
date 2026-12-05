import type { GameDetails } from "@playcounter/shared";
import { describe, expect, it } from "vitest";
import type { GameDetailsState } from "../gameDetails";
import {
  consoleBackdrop,
  posterSlot,
  preloadRange,
  UP_NEXT_COUNT,
} from "./consoleLayout";

/* docs/console-mode-plan.md, "What the player sees" 4, 6 and 7. */

describe("console mode poster and Up next places", () => {
  const W = 1920;
  const H = 1080;

  it("puts the selected game as the poster on the left, 70 % of the screen high", () => {
    const poster = posterSlot(0, W, H);
    expect(poster.height).toBeCloseTo(H * 0.7);
    expect(poster.x).toBeCloseTo(W * 0.06);
    expect(poster.visible).toBe(true);
  });

  it("lines up the next 6 games as one row right of the poster, in order, left to right, smaller than the poster", () => {
    expect(UP_NEXT_COUNT).toBe(6);
    const poster = posterSlot(0, W, H);
    const row = [1, 2, 3, 4, 5, 6].map((offset) => posterSlot(offset, W, H));

    expect(row.every((slot) => slot.visible)).toBe(true);
    expect(new Set(row.map((slot) => slot.y)).size).toBe(1);
    expect(new Set(row.map((slot) => slot.height)).size).toBe(1);
    expect(row[0].height).toBeLessThan(poster.height / 3);
    expect(row[0].x).toBeGreaterThan(poster.x + (poster.height * 2) / 3);
    for (let i = 1; i < row.length; i += 1) {
      expect(row[i].x).toBeGreaterThan(
        row[i - 1].x + (row[i - 1].height * 2) / 3,
      );
    }
    const last = row[row.length - 1];
    expect(last.x + (last.height * 2) / 3).toBeLessThanOrEqual(W);
  });

  it("hides games past the row and games already passed", () => {
    expect(posterSlot(7, W, H).visible).toBe(false);
    expect(posterSlot(-1, W, H).visible).toBe(false);
  });
});

describe("console mode background", () => {
  const ready = (art: Partial<GameDetails>): GameDetailsState => ({
    status: "ready",
    details: art as GameDetails,
  });
  const art = (picked: string | undefined, details: GameDetailsState) =>
    consoleBackdrop(picked, details, "cover").art;

  it("takes the picked banner, then the SteamGridDB hero, then the IGDB artwork, then a screenshot", () => {
    const all = ready({
      heroUrls: ["hero"],
      artworkUrls: ["artwork"],
      screenshotUrls: ["shot"],
    });
    expect(art("picked", all)).toBe("picked");
    expect(art(undefined, all)).toBe("hero");
    expect(
      art(
        undefined,
        ready({ artworkUrls: ["artwork"], screenshotUrls: ["shot"] }),
      ),
    ).toBe("artwork");
    expect(art(undefined, ready({ screenshotUrls: ["shot"] }))).toBe("shot");
  });

  it("always sets the game's own cover as the dim light under its banner, never another game's art", () => {
    for (const details of [
      ready({ heroUrls: ["hero"] }),
      ready({}),
      { status: "loading" } as const,
      { status: "empty" } as const,
    ])
      expect(consoleBackdrop(undefined, details, "cover").ambient).toBe(
        "cover",
      );
    expect(consoleBackdrop(undefined, ready({}), "").ambient).toBeNull();
  });

  it("has no banner while the game's details load or when it has no wide art: only its own light shows", () => {
    expect(art(undefined, { status: "loading" })).toBeNull();
    expect(art(undefined, { status: "idle" })).toBeNull();
    expect(art(undefined, ready({}))).toBeNull();
    for (const status of ["empty", "offline", "error"] as const)
      expect(art(undefined, { status })).toBeNull();
    // A picked banner needs no details.
    expect(art("picked", { status: "loading" })).toBe("picked");
  });
});

describe("console mode loading ahead", () => {
  it("keeps the two games before the poster, the poster and the 15 games after it loading, nearest first, ahead first", () => {
    expect(preloadRange(30, 0)).toEqual([
      0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15,
    ]);
    expect(preloadRange(30, 5)).toEqual([
      5, 6, 4, 7, 3, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20,
    ]);
    expect(preloadRange(4, 3)).toEqual([3, 2, 1]);
    expect(preloadRange(0, 0)).toEqual([]);
  });
});
