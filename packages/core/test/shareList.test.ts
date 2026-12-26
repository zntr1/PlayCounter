import { describe, expect, it } from "vitest";
import { parseSharedList } from "../src/onlineList";
import {
  addGames,
  newOwnList,
  ownListGame,
  placeGame,
  setTiers,
} from "../src/ownTierList";
import { sharePreview } from "../src/shareList";

// docs/online-konten/umsetzungsplan.md, section 5: "Was der Link zeigt".

const game = (id: number, name: string, inCatalog = true) =>
  ownListGame({
    gameId: id,
    ...(inCatalog ? { igdbId: id } : { source: "community" }),
    name,
  });
const own = [
  ["igdb:3", "s"],
  ["igdb:1", "s"],
  ["community:9", "a"],
].reduce(
  (list, [key, tier]) => placeGame(list, key, tier),
  addGames(newOwnList("l1", "Soulslikes", "2026-12-23T10:00:00.000Z"), [
    { game: game(3, "Zelda") },
    { game: game(1, "Metroid") },
    { game: game(2, "Doom") },
    { game: game(9, "My own mod", false) },
    { game: game(8, "Another mod", false) },
  ]),
);
const names = (preview: ReturnType<typeof sharePreview>) =>
  preview.list?.games.map((entry) => entry.name);
const ranked = (preview: ReturnType<typeof sharePreview>) =>
  preview.result.tiers.map((row) =>
    row.map((index) => preview.list!.games[index].name),
  );

describe("what a link shows, before it is made", () => {
  it("is the ranked games with their places and every tier, also an empty one", () => {
    const preview = sharePreview(own, { form: "result", unranked: false });
    expect(names(preview)).toEqual(["Metroid", "Zelda"]);
    expect(ranked(preview)).toEqual([["Zelda", "Metroid"], [], [], [], [], []]);
    expect(preview.list!.title).toBe("Soulslikes");
    expect([...preview.igdbIds].sort()).toEqual([1, 3]);
  });

  it("has the games without a tier only when they are chosen", () => {
    const preview = sharePreview(own, { form: "result", unranked: true });
    expect(names(preview)).toEqual(["Doom", "Metroid", "Zelda"]);
    expect(ranked(preview)[0]).toEqual(["Zelda", "Metroid"]);
  });

  it("is every game in a neutral order without places as a template", () => {
    const preview = sharePreview(own, { form: "template", unranked: false });
    expect(names(preview)).toEqual(["Doom", "Metroid", "Zelda"]);
    expect(ranked(preview).flat()).toEqual([]);
  });

  it("never holds the category, the player's own word", () => {
    for (const form of ["result", "template"] as const)
      expect(
        JSON.stringify(
          sharePreview(
            { ...own, category: "Private word" },
            { form, unranked: true },
          ),
        ),
      ).not.toContain("Private word");
  });

  it("names what the catalog doesn't have, only as far as it would be shown", () => {
    expect(
      sharePreview(own, { form: "result", unranked: false }).leftOut,
    ).toEqual(["My own mod"]);
    expect(
      sharePreview(own, { form: "template", unranked: false }).leftOut,
    ).toEqual(["My own mod", "Another mod"]);
  });

  it("leaves out what the server says the catalog doesn't know", () => {
    const preview = sharePreview(own, {
      form: "result",
      unranked: false,
      unknown: new Set([3]),
    });
    expect(ranked(preview)[0]).toEqual(["Metroid"]);
    expect(preview.leftOut).toEqual(["Zelda", "My own mod"]);
  });

  it("is nothing without a game to show", () => {
    const empty = newOwnList("l2", "Empty", "2026-12-23T10:00:00.000Z");
    const waiting = addGames(empty, [{ game: game(2, "Doom") }]);
    expect(
      sharePreview(empty, { form: "template", unranked: false }).list,
    ).toBeNull();
    // A result needs a ranked game, also with the others beside it.
    expect(
      sharePreview(waiting, { form: "result", unranked: true }).list,
    ).toBeNull();
    expect(
      sharePreview(waiting, { form: "template", unranked: false }).list,
    ).not.toBeNull();
  });

  it("is a list the page of a link can show", () => {
    const { list, result } = sharePreview(
      setTiers(own, [{ id: "s", name: "GOAT", color: "#fda4af" }]),
      { form: "result", unranked: true },
    );
    expect(
      parseSharedList({ kind: "tier-list", list, places: result.tiers }),
    ).not.toBeNull();
  });
});
