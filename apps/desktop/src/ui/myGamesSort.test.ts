import { describe, expect, it } from "vitest";
import {
  LAST_PLAYED_PROMOTION_DELAY_MS,
  NEW_GAME_WINDOW_MS,
  compareMyGames,
  earliestAddedAt,
  isNewGame,
  mergeLastPlayedEvidence,
  shouldPromoteActiveGame,
  type MyGamesSortValue,
} from "@playcounter/core/ui/myGamesSort";

function game(
  gameId: number,
  overrides: Partial<MyGamesSortValue> = {},
): MyGamesSortValue {
  return {
    gameId,
    source: "igdb",
    name: `Game ${gameId}`,
    totalSeconds: 0,
    sessionCount: 0,
    lastPlayedAt: "2026-08-19T12:00:00.000Z",
    ...overrides,
  };
}

describe("My Games sorting", () => {
  it("replaces metadata timestamps with imported last-played evidence", () => {
    expect(
      mergeLastPlayedEvidence(
        "2026-08-26T12:00:00.000Z",
        "2026-08-19T12:00:00.000Z",
        false,
      ),
    ).toBe("2026-08-19T12:00:00.000Z");
  });

  it("keeps the newest timestamp when both values are play evidence", () => {
    expect(
      mergeLastPlayedEvidence(
        "2026-08-26T12:00:00.000Z",
        "2026-08-19T12:00:00.000Z",
        true,
      ),
    ).toBe("2026-08-26T12:00:00.000Z");
    expect(
      mergeLastPlayedEvidence(
        "2026-08-19T12:00:00.000Z",
        "2026-08-26T12:00:00.000Z",
        true,
      ),
    ).toBe("2026-08-26T12:00:00.000Z");
  });

  it("ranks real play dates ahead of fresh imports and undated playtime", () => {
    const unplayedImport = game(1, {
      lastPlayedAt: "2026-08-26T12:00:00.000Z",
      hasLastPlayedEvidence: false,
    });
    const providerHistory = game(2, {
      lastPlayedAt: "2026-08-18T12:00:00.000Z",
      hasLastPlayedEvidence: true,
    });
    const localHistory = game(3, { sessionCount: 1 });
    const undatedPlaytime = game(4, {
      totalSeconds: 7_200,
      lastPlayedAt: "2026-08-26T12:00:00.000Z",
      hasLastPlayedEvidence: false,
    });

    expect(
      [unplayedImport, undatedPlaytime, providerHistory, localHistory].sort(
        (left, right) => compareMyGames(left, right, "recent"),
      ),
    ).toEqual([localHistory, providerHistory, unplayedImport, undatedPlaytime]);
  });

  it("orders games without valid play dates by name, ignoring import dates", () => {
    const olderImport = game(1, {
      name: "Alpha",
      hasLastPlayedEvidence: false,
    });
    const newerImport = game(2, {
      name: "Bravo",
      lastPlayedAt: "2026-08-26T12:00:00.000Z",
      hasLastPlayedEvidence: false,
    });
    const invalidDate = game(3, {
      name: "Charlie",
      lastPlayedAt: "invalid",
      hasLastPlayedEvidence: true,
    });
    const played = game(4, { sessionCount: 1 });

    expect(
      [invalidDate, newerImport, olderImport, played].sort((left, right) =>
        compareMyGames(left, right, "recent"),
      ),
    ).toEqual([played, olderImport, newerImport, invalidDate]);
  });

  it("waits 30 seconds before promoting an active game", () => {
    const startedAt = "2026-08-19T12:00:00.000Z";
    const startedAtMs = Date.parse(startedAt);

    expect(
      shouldPromoteActiveGame(
        startedAt,
        startedAtMs + LAST_PLAYED_PROMOTION_DELAY_MS - 1,
      ),
    ).toBe(false);
    expect(
      shouldPromoteActiveGame(
        startedAt,
        startedAtMs + LAST_PLAYED_PROMOTION_DELAY_MS,
      ),
    ).toBe(true);
  });

  it("keeps concurrently active games stable when checkpoints advance", () => {
    const first = game(1, {
      activeStartedAt: "2026-08-19T11:00:00.000Z",
      lastPlayedAt: "2026-08-19T12:00:00.000Z",
    });
    const second = game(2, {
      activeStartedAt: "2026-08-19T11:15:00.000Z",
      lastPlayedAt: "2026-08-19T12:00:10.000Z",
    });

    expect(
      [first, second].sort((left, right) =>
        compareMyGames(left, right, "recent"),
      ),
    ).toEqual([second, first]);

    first.lastPlayedAt = "2026-08-19T12:01:00.000Z";
    expect(
      [first, second].sort((left, right) =>
        compareMyGames(left, right, "recent"),
      ),
    ).toEqual([second, first]);
  });

  it("places active games before completed games", () => {
    const active = game(1, {
      activeStartedAt: "2026-08-19T10:00:00.000Z",
      lastPlayedAt: "2026-08-19T10:00:00.000Z",
    });
    const completed = game(2, {
      sessionCount: 1,
      lastPlayedAt: "2026-08-19T12:00:00.000Z",
    });

    expect(
      [completed, active].sort((left, right) =>
        compareMyGames(left, right, "recent"),
      ),
    ).toEqual([active, completed]);
  });
});

describe("Recently added", () => {
  it("puts the newest games first and undated games last by name", () => {
    const older = game(1, { addedAt: "2026-09-20T12:00:00.000Z" });
    const newest = game(2, { addedAt: "2026-09-27T12:00:00.000Z" });
    const undatedB = game(3, { name: "B" });
    const undatedA = game(4, { name: "A", addedAt: "not a date" });

    expect(
      [undatedB, older, undatedA, newest].sort((left, right) =>
        compareMyGames(left, right, "added"),
      ),
    ).toEqual([newest, older, undatedA, undatedB]);
  });

  it("keeps the earliest valid date across a game's routes in", () => {
    const early = "2026-09-01T12:00:00.000Z";
    const late = "2026-09-20T12:00:00.000Z";
    expect(earliestAddedAt(undefined, late)).toBe(late);
    expect(earliestAddedAt(late, early)).toBe(early);
    expect(earliestAddedAt(early, late)).toBe(early);
    expect(earliestAddedAt(early, undefined)).toBe(early);
    expect(earliestAddedAt(early, "junk")).toBe(early);
    expect(earliestAddedAt("junk", early)).toBe(early);
  });

  it("marks a game new only in its first week and only while unplayed", () => {
    const now = Date.parse("2026-09-27T12:00:00.000Z");
    const addedAt = new Date(now - 60_000).toISOString();

    expect(isNewGame(game(1, { addedAt }), now)).toBe(true);
    expect(
      isNewGame(
        game(1, { addedAt: new Date(now - NEW_GAME_WINDOW_MS).toISOString() }),
        now,
      ),
    ).toBe(false);
    expect(isNewGame(game(1), now)).toBe(false);
    expect(isNewGame(game(1, { addedAt, sessionCount: 1 }), now)).toBe(false);
    expect(
      isNewGame(game(1, { addedAt, hasLastPlayedEvidence: true }), now),
    ).toBe(false);
    expect(isNewGame(game(1, { addedAt, activeStartedAt: addedAt }), now)).toBe(
      false,
    );
  });
});

describe("Tier", () => {
  it("puts S first and unrated last, most played first inside a tier", () => {
    const s = game(1, { tier: "S" });
    const aLong = game(2, { tier: "A", totalSeconds: 7200 });
    const aShort = game(3, { tier: "A", totalSeconds: 60 });
    const f = game(4, { tier: "F", totalSeconds: 99999 });
    const unrated = game(5, { totalSeconds: 999999 });

    expect(
      [unrated, f, aShort, s, aLong].sort((left, right) =>
        compareMyGames(left, right, "tier"),
      ),
    ).toEqual([s, aLong, aShort, f, unrated]);
  });

  // docs/tier-list-plan.md: Sort: Tier follows the Tier list page's order.
  it("follows the player's order inside a tier, the games without a place most played first after it", () => {
    const placedSecond = game(1, { tier: "A", tierPos: 2, totalSeconds: 60 });
    const placedFirst = game(2, { tier: "A", tierPos: 1, totalSeconds: 10 });
    const mostPlayed = game(3, { tier: "A", totalSeconds: 99999 });
    const lessPlayed = game(4, { tier: "A", totalSeconds: 500 });
    const s = game(5, { tier: "S", tierPos: 9 });

    expect(
      [lessPlayed, mostPlayed, placedSecond, s, placedFirst].sort(
        (left, right) => compareMyGames(left, right, "tier"),
      ),
    ).toEqual([s, placedFirst, placedSecond, mostPlayed, lessPlayed]);
  });
});

describe("Shortest main story", () => {
  it("puts the shortest Main story first and games without a time last, A to Z", () => {
    const short = game(1, { name: "Celeste", mainStorySeconds: 8 * 3600 });
    const long = game(2, { name: "Elden Ring", mainStorySeconds: 55 * 3600 });
    const mid = game(3, { name: "Hades", mainStorySeconds: 22 * 3600 });
    // Played a lot: playtime must not pull a game without a time forward.
    const noTimeB = game(4, { name: "Balatro", totalSeconds: 999999 });
    const noTimeA = game(5, { name: "Among Us" });

    expect(
      [noTimeB, long, noTimeA, short, mid].sort((left, right) =>
        compareMyGames(left, right, "timeToBeat"),
      ),
    ).toEqual([short, mid, long, noTimeA, noTimeB]);
  });

  it("orders games with the same time A to Z", () => {
    const zelda = game(1, { name: "Zelda", mainStorySeconds: 3600 });
    const doom = game(2, { name: "Doom", mainStorySeconds: 3600 });

    expect(
      [zelda, doom].sort((left, right) =>
        compareMyGames(left, right, "timeToBeat"),
      ),
    ).toEqual([doom, zelda]);
  });
});

describe("IGDB rating", () => {
  it("puts the best rating first and unrated games last, A to Z", () => {
    const great = game(1, { name: "Witcher 3", rating: 93 });
    const fine = game(2, { name: "Anthem", rating: 55 });
    const good = game(3, { name: "Hades", rating: 88 });
    const unratedB = game(4, { name: "Balatro", totalSeconds: 999999 });
    const unratedA = game(5, { name: "Among Us" });

    expect(
      [unratedB, fine, unratedA, great, good].sort((left, right) =>
        compareMyGames(left, right, "rating"),
      ),
    ).toEqual([great, good, fine, unratedA, unratedB]);
  });

  it("orders games with the same rating A to Z", () => {
    const zelda = game(1, { name: "Zelda", rating: 90 });
    const doom = game(2, { name: "Doom", rating: 90 });

    expect(
      [zelda, doom].sort((left, right) =>
        compareMyGames(left, right, "rating"),
      ),
    ).toEqual([doom, zelda]);
  });
});
