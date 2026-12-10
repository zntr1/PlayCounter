import { describe, expect, it } from "vitest";
import {
  firstVisibleControllerIndex,
  isControllerItemVisible,
  isLeftmostVisualItem,
  nextControllerIndex,
  nextControllerLibraryView,
  type ControllerItemRect,
} from "./controllerInput";

const grid: ControllerItemRect[] = [
  { left: 0, top: 0, width: 20, height: 20 },
  { left: 100, top: 0, width: 20, height: 20 },
  { left: 0, top: 100, width: 20, height: 20 },
  { left: 100, top: 100, width: 20, height: 20 },
];

describe("controller grid navigation", () => {
  it("moves geometrically through a card grid", () => {
    expect(nextControllerIndex(grid, 0, "right")).toBe(1);
    expect(nextControllerIndex(grid, 0, "down")).toBe(2);
    expect(nextControllerIndex(grid, 3, "left")).toBe(2);
    expect(nextControllerIndex(grid, 3, "up")).toBe(1);
  });

  it("continues across row edges in library order", () => {
    expect(nextControllerIndex(grid, 0, "left")).toBe(0);
    expect(nextControllerIndex(grid, 1, "right")).toBe(2);
    expect(nextControllerIndex(grid, 2, "left")).toBe(1);
    expect(nextControllerIndex(grid, 3, "right")).toBe(3);
  });

  it("selects the first item when focus is absent", () => {
    expect(nextControllerIndex(grid, -1, "down")).toBe(0);
    expect(nextControllerIndex([], -1, "right")).toBe(-1);
  });

  it("ignores controls that are far outside the intended direction", () => {
    const cardsAndHeader = [
      { left: 420, top: 20, width: 30, height: 30 },
      { left: 100, top: 500, width: 100, height: 140 },
      { left: 220, top: 500, width: 100, height: 140 },
      { left: 100, top: 660, width: 100, height: 140 },
    ];
    expect(nextControllerIndex(cardsAndHeader, 2, "right")).toBe(3);
  });

  it("recognizes left-edge card boundaries", () => {
    expect(isLeftmostVisualItem(grid, 0)).toBe(true);
    expect(isLeftmostVisualItem(grid, 1)).toBe(false);
    expect(isLeftmostVisualItem(grid, 2)).toBe(true);
  });
});

describe("controller library view button", () => {
  it("cycles Standard → Large → Covers → Standard", () => {
    expect(nextControllerLibraryView("grid")).toBe("large");
    expect(nextControllerLibraryView("large")).toBe("covers");
    expect(nextControllerLibraryView("covers")).toBe("grid");
  });

  it("leaves the list for Standard, the list is not part of the cycle", () => {
    expect(nextControllerLibraryView("list")).toBe("grid");
  });
});

describe("controller moves without the reading-order fallback", () => {
  it("stays put when nothing lies in the direction", () => {
    // Two rows of one control each: Right on the first has nothing right of it.
    const column: ControllerItemRect[] = [
      { left: 500, top: 0, width: 40, height: 20 },
      { left: 500, top: 60, width: 40, height: 20 },
    ];
    expect(nextControllerIndex(column, 0, "right")).toBe(1);
    expect(
      nextControllerIndex(column, 0, "right", { readingOrder: false }),
    ).toBe(0);
    expect(
      nextControllerIndex(column, 1, "left", { readingOrder: false }),
    ).toBe(1);
    expect(
      nextControllerIndex(column, 0, "down", { readingOrder: false }),
    ).toBe(1);
  });
});

describe("visible controller item selection after scrolling", () => {
  const viewport: ControllerItemRect = {
    left: 200,
    top: 60,
    width: 900,
    height: 700,
  };

  it("picks the first card of the topmost fully visible row", () => {
    const rows: ControllerItemRect[] = [
      // Row 1: scrolled completely above the viewport
      { left: 200, top: -500, width: 180, height: 240 },
      { left: 400, top: -500, width: 180, height: 240 },
      // Row 2: only the bottom 60px peeking in at the top
      { left: 200, top: -120, width: 180, height: 240 },
      { left: 400, top: -120, width: 180, height: 240 },
      // Row 3: first fully visible row
      { left: 200, top: 140, width: 180, height: 240 },
      { left: 400, top: 140, width: 180, height: 240 },
      // Row 4: also visible below
      { left: 200, top: 400, width: 180, height: 240 },
    ];
    expect(firstVisibleControllerIndex(rows, viewport)).toBe(4);
    expect(isControllerItemVisible(rows[0]!, viewport)).toBe(false);
    expect(isControllerItemVisible(rows[2]!, viewport)).toBe(false);
    expect(isControllerItemVisible(rows[4]!, viewport)).toBe(true);
  });

  it("keeps the top row when it is only clipped by a few pixels at the edge", () => {
    const rows: ControllerItemRect[] = [
      { left: 200, top: 50, width: 180, height: 240 },
      { left: 200, top: 310, width: 180, height: 240 },
    ];
    expect(firstVisibleControllerIndex(rows, viewport)).toBe(0);
  });

  it("falls back to the first at-least-half-visible card in a short viewport", () => {
    const shortViewport: ControllerItemRect = {
      left: 200,
      top: 60,
      width: 900,
      height: 200,
    };
    const rows: ControllerItemRect[] = [
      { left: 200, top: -220, width: 180, height: 260 },
      { left: 200, top: 60, width: 180, height: 260 },
      { left: 200, top: 340, width: 180, height: 260 },
    ];
    expect(firstVisibleControllerIndex(rows, shortViewport)).toBe(1);
    expect(isControllerItemVisible(rows[1]!, shortViewport)).toBe(true);
  });

  it("picks the closest row when scrolled past every card", () => {
    const rows: ControllerItemRect[] = [
      { left: 200, top: -700, width: 180, height: 240 },
      { left: 200, top: -400, width: 180, height: 240 },
      { left: 400, top: -400, width: 180, height: 240 },
    ];
    expect(firstVisibleControllerIndex(rows, viewport)).toBe(1);
  });

  it("falls back to the first item when the viewport has no measurable height", () => {
    const unmeasured: ControllerItemRect = {
      left: 0,
      top: 0,
      width: 0,
      height: 0,
    };
    expect(firstVisibleControllerIndex(grid, unmeasured)).toBe(0);
    expect(isControllerItemVisible(grid[0]!, unmeasured)).toBe(true);
  });
});
