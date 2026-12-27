import { describe, expect, it } from "vitest";
import type { LibraryProviderId } from "@playcounter/shared";
import type { LibraryImportEntry } from "@playcounter/core/library/types";
import { buildPlayerCard, type CardFacts } from "@playcounter/core/account/playerCard";

// The player's card (docs/profile-plan.md): hours, games, the most played,
// the tier list, where the hours come from, what was finished this year,
// from the same list My Games shows.

const HOUR = 3600;
const NOW = new Date("2026-11-28T12:00:00.000Z");

type Game = Parameters<typeof buildPlayerCard>[0][number] & {
  facts?: CardFacts;
};

const game = (
  name: string,
  hours: number,
  id: number,
  extra: Partial<Game> = {},
): Game => ({
  gameId: id,
  source: "igdb",
  igdbId: id,
  name,
  coverUrl: `https://images.example/${name}.jpg`,
  totalSeconds: hours * HOUR,
  ...extra,
});

const launcher = (
  provider: LibraryProviderId,
  hours: number | null,
  id: number,
): { provider: LibraryProviderId; externalId: string; entry: LibraryImportEntry } => ({
  provider,
  externalId: `${provider}-${id}`,
  entry: {
    provider,
    externalId: `${provider}-${id}`,
    igdbId: id,
    gameId: id,
    source: "igdb",
    name: `Game ${id}`,
    coverUrl: "",
    importedAt: "2026-09-01T00:00:00.000Z",
    providerSeconds: hours === null ? null : hours * HOUR,
    lastReadAt: "2026-11-01T00:00:00.000Z",
    linkedExeNames: [],
    linkedExeSources: [],
  },
});

const build = (games: Game[]) =>
  buildPlayerCard(games, (entry) => entry.facts ?? {}, NOW);

const library = [
  game("Terraria", 97, 1, { facts: { tier: "A" } }),
  game("Hades", 212, 2, { facts: { tier: "S" } }),
  game("Baldur's Gate 3", 186, 3, { facts: { tier: "S" } }),
  game("Red Dead Redemption 2", 141, 4),
  game("Persona 4 Golden", 88, 5, { facts: { tier: "B" } }),
  game("Titanfall 2", 12, 6, { facts: { tier: "S" } }),
  game("Unplayed Game", 0, 7, { facts: { tier: "F" } }),
  game("A Short Hike", 3, 8),
];

describe("the player's card", () => {
  it("counts the games visible in All without removing hidden games or their hours", () => {
    const card = build([
      game("Visible", 0, 1),
      game("On a hidden shelf", 4, 2, { facts: { hidden: true, tier: "S" } }),
    ]);
    expect(card.games).toBe(1);
    expect(card.library).toHaveLength(2);
    expect(card.rated).toBe(1);
    expect(card.playtimeSeconds).toBe(4 * HOUR);
  });

  it("shows a hidden game only in the tiers", () => {
    const done = { status: "completed", statusAt: "2026-05-01T00:00:00Z" } as const;
    const card = build([
      game("Visible", 1, 1, { facts: { ...done, tier: "A" } }),
      game("On a hidden shelf", 4, 2, {
        facts: { ...done, hidden: true, tier: "S", favorite: true },
      }),
    ]);
    const names = (games: { name: string }[]) => games.map(({ name }) => name);
    expect(names(card.shown)).toEqual(["Visible"]);
    expect(names(card.top)).toEqual(["Visible"]);
    expect(names(card.finishedThisYear)).toEqual(["Visible"]);
    expect(card.tiers.map((row) => row.tier)).toEqual(["S", "A"]);
    expect(card.places).toEqual([{ place: "none", seconds: 5 * HOUR }]);
    expect(card.finished).toBe(2);
  });

  it("adds up the hours of every game and counts every game, played or not", () => {
    expect(build(library).playtimeSeconds).toBe(
      (97 + 212 + 186 + 141 + 88 + 12 + 3) * HOUR,
    );
    expect(build(library).games).toBe(8);
  });

  it("holds the played games, most played first, none without playtime", () => {
    expect(build(library).top.map((entry) => entry.name)).toEqual([
      "Hades",
      "Baldur's Gate 3",
      "Red Dead Redemption 2",
      "Terraria",
      "Persona 4 Golden",
      "Titanfall 2",
      "A Short Hike",
    ]);
    expect(
      build([game("Unplayed Game", 0, 7), game("Hades", 1, 2)]).top.map(
        (entry) => entry.name,
      ),
    ).toEqual(["Hades"]);
  });

  it("is empty for an empty library", () => {
    const card = build([]);
    expect(card.playtimeSeconds).toBe(0);
    expect(card.games).toBe(0);
    expect(card.top).toEqual([]);
    expect(card.tiers).toEqual([]);
    expect(card.places).toEqual([]);
    expect(card.finishedThisYear).toEqual([]);
  });
});

describe("Tier list", () => {
  it("groups the rated games by tier, best first, most played first, also a game never played", () => {
    const card = build(library);
    expect(
      card.tiers.map(({ tier, games, count }) => [
        tier,
        games.map((entry) => entry.name),
        count,
      ]),
    ).toEqual([
      ["S", ["Hades", "Baldur's Gate 3", "Titanfall 2"], 3],
      ["A", ["Terraria"], 1],
      ["B", ["Persona 4 Golden"], 1],
      ["F", ["Unplayed Game"], 1],
    ]);
    expect(card.rated).toBe(6);
  });

  // docs/profile-showcase-size-mockups.html: how many covers show is up to the
  // block's width, so the card holds every one.
  it("holds every game of a tier and counts them", () => {
    const many = Array.from({ length: 9 }, (_, index) =>
      game(`S game ${index}`, 9 - index, 100 + index, { facts: { tier: "S" } }),
    );
    const [s] = build(many).tiers;
    expect(s.games).toHaveLength(9);
    expect(s.count).toBe(9);
  });

  // docs/tier-list-plan.md: the Profile's block shows the order the player
  // set on the Tier list page.
  it("follows the player's order inside a tier, the games without a place after it", () => {
    const card = build([
      game("Hades", 212, 2, { facts: { tier: "S" } }),
      game("Baldur's Gate 3", 186, 3, { facts: { tier: "S", tierPos: 2 } }),
      game("Titanfall 2", 12, 6, { facts: { tier: "S", tierPos: 1 } }),
    ]);
    expect(card.tiers[0].games.map((entry) => entry.name)).toEqual([
      "Titanfall 2",
      "Baldur's Gate 3",
      "Hades",
    ]);
  });
});

describe("Where you play", () => {
  const places = (games: Game[]) =>
    Object.fromEntries(
      build(games).places.map(({ place, seconds }) => [place, seconds / HOUR]),
    );

  it("adds up to the card's playtime: launchers as they report, PlayCounter's time on top to the game's launcher", () => {
    const games = [
      // Steam 22 h, Xbox 10 h, PlayCounter counted 3 h more since the read.
      game("Hades", 35, 2, {
        libraryImports: [launcher("steam", 22, 2), launcher("xbox", 10, 2)],
      }),
      // Battle.net reports no time: all of it is PlayCounter's, on Battle.net.
      game("Diablo IV", 30, 9, {
        libraryImports: [launcher("battlenet", null, 9)],
      }),
      // Played in an emulator, no launcher.
      game("Zelda", 12, 10, { emulatorIds: ["cemu"] }),
      // A game PlayCounter found by its file, no launcher.
      game("Indie", 4, 11),
      // PlayStation counts console time; PlayCounter's PC time has no launcher.
      game("Horizon", 50, 12, {
        libraryImports: [launcher("playstation", 40, 12)],
      }),
    ];
    expect(places(games)).toEqual({
      steam: 25,
      xbox: 10,
      battlenet: 30,
      playstation: 40,
      emulators: 12,
      none: 14,
    });
    const card = build(games);
    expect(card.places.reduce((sum, row) => sum + row.seconds, 0)).toBe(
      card.playtimeSeconds,
    );
  });

  it("lists the places with the most time first and leaves out a place without time", () => {
    const card = build([
      game("A", 5, 1, { libraryImports: [launcher("epic", 5, 1)] }),
      game("B", 9, 2, { libraryImports: [launcher("gog", 9, 2)] }),
      game("C", 0, 3, { libraryImports: [launcher("steam", 0, 3)] }),
    ]);
    expect(card.places.map((row) => row.place)).toEqual(["gog", "epic"]);
  });

  it("shrinks the launchers' share when the player set a total below them", () => {
    const card = build([
      game("Hades", 20, 2, {
        libraryImports: [launcher("steam", 30, 2), launcher("xbox", 10, 2)],
      }),
    ]);
    expect(card.places).toEqual([
      { place: "steam", seconds: 15 * HOUR },
      { place: "xbox", seconds: 5 * HOUR },
    ]);
  });
});

describe("Finished in 2026", () => {
  const finished = (games: Game[]) =>
    build(games).finishedThisYear.map((entry) => entry.name);

  it("counts a game set to Finished this year, newest first", () => {
    expect(
      finished([
        game("Celeste", 20, 1, {
          facts: { status: "finished", statusAt: "2026-03-02T10:00:00.000Z" },
        }),
        game("Balatro", 60, 2, {
          facts: { status: "finished", statusAt: "2026-11-20T10:00:00.000Z" },
        }),
      ]),
    ).toEqual(["Balatro", "Celeste"]);
  });

  it("does not count one set to Finished in 2025, or one without a date", () => {
    expect(
      finished([
        game("Hollow Knight", 40, 1, {
          facts: { status: "finished", statusAt: "2025-12-31T10:00:00.000Z" },
        }),
        game("Portal 2", 9, 2, { facts: { status: "finished" } }),
      ]),
    ).toEqual([]);
  });

  it("counts a playthrough finished this year, and a game with both only once", () => {
    expect(
      finished([
        game("Hades", 212, 1, {
          facts: {
            status: "playing",
            completedAt: ["2026-05-01T12:00:00.000Z"],
          },
        }),
        game("Outer Wilds", 25, 2, {
          facts: {
            status: "finished",
            statusAt: "2026-06-10T10:00:00.000Z",
            completedAt: ["2026-06-09T12:00:00.000Z"],
          },
        }),
      ]),
    ).toEqual(["Outer Wilds", "Hades"]);
  });

  it("counts every finished game for the badge, with or without a date", () => {
    const card = build([
      game("Portal 2", 9, 1, { facts: { status: "finished" } }),
      game("Hades", 212, 2, {
        facts: { completedAt: ["2024-05-01T12:00:00.000Z"] },
      }),
      game("Celeste", 40, 4, {
        facts: {
          status: "completed",
          statusAt: "2026-07-01T12:00:00.000Z",
        },
      }),
      game("Elden Ring", 110, 5, {
        facts: {
          status: "more-content",
          statusAt: "2026-08-01T12:00:00.000Z",
        },
      }),
      game("Terraria", 97, 3, { facts: { status: "playing" } }),
      game("Balatro", 80, 6, { facts: { status: "endless" } }),
      game("Abandoned", 4, 7, { facts: { status: "dropped" } }),
    ]);
    expect(card.finished).toBe(4);
    expect(card.finishedThisYear.map((entry) => entry.name)).toEqual([
      "Elden Ring",
      "Celeste",
    ]);
  });

  it("counts the backlog: games set to Want to play", () => {
    const card = build([
      game("A", 0, 1, { facts: { status: "want-to-play" } }),
      game("B", 0, 2, { facts: { status: "want-to-play" } }),
      game("C", 0, 3, { facts: { status: "want-to-replay" } }),
    ]);
    expect(card.backlog).toBe(2);
  });
});

describe("the library the profile picks from", () => {
  it("holds every game with its key, most played first", () => {
    const card = build([
      game("Unplayed", 0, 7),
      game("Hades", 212, 2, { facts: { favorite: true, shelfIds: ["s1"] } }),
      { ...game("Own file", 3, -4), source: "custom", igdbId: undefined },
    ]);
    expect(card.library.map((entry) => [entry.key, entry.name])).toEqual([
      ["igdb#2", "Hades"],
      ["custom:-4", "Own file"],
      ["igdb#7", "Unplayed"],
    ]);
    expect(card.library[0]).toMatchObject({ favorite: true, shelfIds: ["s1"] });
  });

  it("counts the emulators with time on them", () => {
    const card = build([
      game("Zelda", 12, 1, { emulatorIds: ["cemu"] }),
      game("Mario", 4, 2, { emulatorIds: ["cemu", "ryujinx"] }),
      game("Unplayed ROM", 0, 3, { emulatorIds: ["dolphin"] }),
    ]);
    expect(card.emulators).toBe(2);
  });
});
