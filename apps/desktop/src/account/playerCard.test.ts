import { describe, expect, it } from "vitest";
import { buildPlayerCard } from "./playerCard";

// The player's card (docs/accounts-plan.md, "Identity"): hours, games, top
// games, the S tier, from the same list My Games shows.

const game = (
  name: string,
  hours: number,
  tier?: string,
  id = name.length,
) => ({
  gameId: id,
  source: "igdb" as const,
  igdbId: id,
  name,
  coverUrl: `https://images.example/${name}.jpg`,
  totalSeconds: hours * 3600,
  tier,
});
const library = [
  game("Terraria", 97, "A", 1),
  game("Hades", 212, "S", 2),
  game("Baldur's Gate 3", 186, "S", 3),
  game("Red Dead Redemption 2", 141, undefined, 4),
  game("Persona 4 Golden", 88, "B", 5),
  game("Titanfall 2", 12, "S", 6),
  game("Unplayed Game", 0, undefined, 7),
  game("A Short Hike", 3, undefined, 8),
];
const card = () => buildPlayerCard(library, (entry) => entry.tier);

describe("the player's card", () => {
  it("adds up the hours of every game and counts every game, played or not", () => {
    expect(card().playtimeSeconds).toBe(
      (97 + 212 + 186 + 141 + 88 + 12 + 3) * 3600,
    );
    expect(card().games).toBe(8);
  });

  it("shows the five most played games, most played first", () => {
    expect(card().top.map((entry) => entry.name)).toEqual([
      "Hades",
      "Baldur's Gate 3",
      "Red Dead Redemption 2",
      "Terraria",
      "Persona 4 Golden",
    ]);
    expect(card().top[0]).toEqual({
      gameId: 2,
      source: "igdb",
      igdbId: 2,
      name: "Hades",
      coverUrl: "https://images.example/Hades.jpg",
      seconds: 212 * 3600,
    });
  });

  it("leaves a game without playtime out of the most played", () => {
    const fresh = buildPlayerCard(
      [game("Unplayed Game", 0), game("Hades", 1, undefined, 2)],
      () => undefined,
    );
    expect(fresh.top.map((entry) => entry.name)).toEqual(["Hades"]);
  });

  it("shows the games rated S, most played first, also one never played", () => {
    expect(card().sTier.map((entry) => entry.name)).toEqual([
      "Hades",
      "Baldur's Gate 3",
      "Titanfall 2",
    ]);
    const unplayed = buildPlayerCard(
      [game("Outer Wilds", 0, "S")],
      (entry) => entry.tier,
    );
    expect(unplayed.sTier.map((entry) => entry.name)).toEqual(["Outer Wilds"]);
  });

  it("is empty for an empty library", () => {
    expect(buildPlayerCard([], () => undefined)).toEqual({
      playtimeSeconds: 0,
      games: 0,
      top: [],
      sTier: [],
    });
  });
});
