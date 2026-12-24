import { describe, expect, it } from "vitest";
import { parseOnlineList, parseSharedList } from "../src/onlineList";

// docs/online-konten/umsetzungsplan.md, section 5: what a link to a player's
// own list shows. The API's answer is SharedTierList in packages/shared.

const shared = (changes: Record<string, unknown> = {}, list = {}) => ({
  kind: "tier-list",
  form: "result",
  sharedAt: "2026-12-23T10:00:00.000Z",
  list: {
    format: 1,
    origin: { source: "share", id: "abcdefghijkmnpqrstuv", edition: 1 },
    title: "My list",
    tiers: [
      { id: "1", name: "GOAT", color: "#fda4af" },
      { id: "2", name: "Meh", color: "#fdba74" },
    ],
    games: [
      { igdbId: 1, name: "Alpha" },
      { igdbId: 2, name: "Beta", year: 2001 },
      { igdbId: 3, name: "Gamma" },
    ],
    ...list,
  },
  places: [[2, 0], []],
  ...changes,
});

describe("a shared list", () => {
  it("needs no question, and a game no cover", () => {
    const { list } = parseSharedList(shared())!;
    expect(list.title).toBe("My list");
    expect(list.games).toHaveLength(3);
  });

  it("has a result with its places and an empty tier", () => {
    expect(parseSharedList(shared())!.result).toEqual({
      tiers: [[2, 0], []],
      skipped: [],
    });
  });

  it("has no places as a template", () => {
    const { places: _none, ...template } = shared({ form: "template" });
    expect(parseSharedList(template)!.result).toBeNull();
  });

  it("is none when places name a game twice, one that isn't there, or miss a tier", () => {
    for (const places of [
      [[0], [0]],
      [[3], []],
      [[0]],
      [[], []],
      [["0"], []],
      "x",
    ])
      expect(parseSharedList(shared({ places }))).toBeNull();
  });

  it("is none from somewhere else, or of another kind", () => {
    const origin = { source: "official", id: "zelda", edition: 1 };
    expect(parseSharedList(shared({}, { origin }))).toBeNull();
    expect(parseSharedList(shared({ kind: "note" }))).toBeNull();
    expect(parseSharedList(null)).toBeNull();
  });

  it("changes nothing for an Official List: question and covers stay needed", () => {
    const origin = { source: "official", id: "zelda", edition: 1 };
    expect(parseOnlineList(shared({}, { origin }).list)).toBeNull();
    expect(
      parseOnlineList(shared({}, { origin, question: "Best?" }).list),
    ).toBeNull();
  });
});
