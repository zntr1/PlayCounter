import { describe, expect, it } from "vitest";
import { wallPlan, WALL } from "./coverWall";

/* docs/profile-redesign-mockups.html: the automatic banner is a wall of the
   player's own covers, sharp, turned a little, and always there. */

const covers = (count: number) =>
  Array.from(
    { length: count },
    (_, index) => `https://images.example/${index}.jpg`,
  );

/** A point of the picture, seen from the turned grid. */
function unturned(x: number, y: number) {
  const angle = (-WALL.angle * Math.PI) / 180;
  const dx = x - WALL.width / 2;
  const dy = y - WALL.height / 2;
  return {
    x: dx * Math.cos(angle) - dy * Math.sin(angle),
    y: dx * Math.sin(angle) + dy * Math.cos(angle),
  };
}

describe("the cover wall", () => {
  it("covers every corner of the picture after it is turned", () => {
    const plan = wallPlan(covers(40))!;
    const left = Math.min(...plan.tiles.map((tile) => tile.x));
    const top = Math.min(...plan.tiles.map((tile) => tile.y));
    const right = Math.max(
      ...plan.tiles.map((tile) => tile.x + WALL.tileWidth),
    );
    const bottom = Math.max(
      ...plan.tiles.map((tile) => tile.y + WALL.tileHeight),
    );
    for (const [x, y] of [
      [0, 0],
      [WALL.width, 0],
      [0, WALL.height],
      [WALL.width, WALL.height],
    ]) {
      const point = unturned(x, y);
      expect(point.x).toBeGreaterThan(left);
      expect(point.x).toBeLessThan(right);
      expect(point.y).toBeGreaterThan(top);
      expect(point.y).toBeLessThan(bottom);
    }
  });

  it("shows the same wall for the same library, every time", () => {
    expect(wallPlan(covers(60))).toEqual(wallPlan(covers(60)));
  });

  it("shows each cover once while the library has enough of them", () => {
    const plan = wallPlan(covers(400))!;
    const shown = plan.tiles.map((tile) => tile.cover);
    expect(new Set(shown).size).toBe(shown.length);
  });

  it("repeats the covers of a small library, never next to or above itself", () => {
    const plan = wallPlan(covers(3))!;
    const at = new Map(
      plan.tiles.map((tile) => [`${tile.row}:${tile.column}`, tile.cover]),
    );
    expect(new Set(at.values())).toEqual(new Set(covers(3)));
    for (const tile of plan.tiles) {
      const right = at.get(`${tile.row}:${tile.column + 1}`);
      const below = at.get(`${tile.row + 1}:${tile.column}`);
      if (right) expect(right).not.toBe(tile.cover);
      if (below) expect(below).not.toBe(tile.cover);
    }
  });

  it("leaves out games without a cover, and has no wall without any", () => {
    const plan = wallPlan(["", "https://images.example/a.jpg", ""])!;
    expect(new Set(plan.tiles.map((tile) => tile.cover))).toEqual(
      new Set(["https://images.example/a.jpg"]),
    );
    expect(wallPlan(["", ""])).toBeNull();
    expect(wallPlan([])).toBeNull();
  });
});
