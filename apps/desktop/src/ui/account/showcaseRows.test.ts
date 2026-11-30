import { describe, expect, it } from "vitest";
import { showcasePlaces, showcaseRows } from "./showcaseRows";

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

  // Phil's screenshot: the page is 1,400 to 1,700 px wide on his screen.
  it("has a place for every 380 px of width, and at least one", () => {
    expect(showcasePlaces(300)).toBe(1);
    expect(showcasePlaces(776)).toBe(2);
    expect(showcasePlaces(1200)).toBe(3);
    expect(showcasePlaces(1680)).toBe(4);
  });
});
