import { describe, expect, it } from "vitest";
import { coversThatFit, showcasePlaces, showcaseRows } from "./showcaseRows";

/* docs/profile-redesign-mockups.html, A: the showcase fills every row. A row
   holds as many blocks as fit; the favorite game takes two places. A block
   never stands alone when the row before it has three, otherwise it takes
   the whole width. */

describe("the showcase's rows", () => {
  it("puts as many blocks in a row as there are places, the favorite game taking two", () => {
    expect(showcaseRows(["favorite", "tiers", "places", "top"], 3)).toEqual([
      ["favorite", "tiers"],
      ["places", "top"],
    ]);
    expect(
      showcaseRows(
        ["favorite", "tiers", "places", "top", "finished", "shelf"],
        4,
      ),
    ).toEqual([
      ["favorite", "tiers", "places"],
      ["top", "finished", "shelf"],
    ]);
  });

  it("does not leave a block alone after a row of three: it takes one from that row", () => {
    expect(showcaseRows(["tiers", "places", "top", "finished"], 3)).toEqual([
      ["tiers", "places"],
      ["top", "finished"],
    ]);
  });

  it("lets a last block after a row of two take the whole width", () => {
    expect(showcaseRows(["tiers", "places", "top"], 2)).toEqual([
      ["tiers", "places"],
      ["top"],
    ]);
  });

  it("gives every block its own row when a row has one place, the favorite game too", () => {
    expect(showcaseRows(["favorite", "tiers", "top"], 1)).toEqual([
      ["favorite"],
      ["tiers"],
      ["top"],
    ]);
  });

  it("starts a new row for the favorite game when the row has only one place left", () => {
    expect(showcaseRows(["tiers", "favorite", "top"], 2)).toEqual([
      ["tiers"],
      ["favorite"],
      ["top"],
    ]);
  });

  // docs/profile-showcase-size-mockups.html: at most three blocks in a row,
  // or the covers stay small. The page is never wider than 1,680 px.
  it("has a place for every 480 px of width, at least one and at most three", () => {
    expect(showcasePlaces(300)).toBe(1);
    expect(showcasePlaces(975)).toBe(1);
    expect(showcasePlaces(976)).toBe(2);
    expect(showcasePlaces(1471)).toBe(2);
    expect(showcasePlaces(1472)).toBe(3);
    expect(showcasePlaces(1680)).toBe(3);
  });

  it("gives a block at full width a row of its own and keeps the order", () => {
    expect(
      showcaseRows(
        ["favorite", "tiers", "places", "top", "finished", "shelf"],
        3,
        ["tiers"],
      ),
    ).toEqual([
      ["favorite"],
      ["tiers"],
      ["places", "top"],
      ["finished", "shelf"],
    ]);
    expect(showcaseRows(["favorite", "tiers", "top"], 3, ["favorite"])).toEqual([
      ["favorite"],
      ["tiers", "top"],
    ]);
  });

  it("puts no neighbour next to a last block at full width", () => {
    expect(
      showcaseRows(["tiers", "places", "top", "finished"], 3, ["finished"]),
    ).toEqual([["tiers", "places", "top"], ["finished"]]);
  });
});

describe("how many covers a block shows", () => {
  it("takes as many as fill the width with none wider than the limit", () => {
    // 16 covers of 94 px and their gaps are 1,624 px: one more has to come in.
    expect(coversThatFit(1624, 94, 8)).toBe(16);
    expect(coversThatFit(1625, 94, 8)).toBe(17);
  });

  it("never goes below the least a block shows, however narrow it is", () => {
    expect(coversThatFit(250, 92, 8, 6)).toBe(6);
    expect(coversThatFit(0, 160, 12, 5)).toBe(5);
    expect(coversThatFit(-40, 94, 8)).toBe(1);
  });
});
