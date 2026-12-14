import { describe, expect, it } from "vitest";
import {
  DEFAULT_SHOWCASE,
  normalizeProfile,
  profileGame,
  showcaseOf,
} from "@playcounter/core/account/profile";
import {
  helperLevel,
  hereBeforeSteam,
  profileBadges,
  profileTitle,
} from "./profileBadges";

// docs/profile-plan.md: what the player picks for their profile, and the
// badges their card earns from data the PC already has.

const hades = {
  gameId: 1145360,
  source: "community" as const,
  name: "Hades",
  coverUrl: "https://images.igdb.com/igdb/image/upload/t_cover_big/hades.jpg",
};

describe("helper level", () => {
  it("counts the reached steps of the approved-contribution milestones", () => {
    // Steps 1, 5, 10, 25, 50, 100, 150, 200 (milestones.ts, VERIFIED_COUNTS).
    expect(helperLevel(17)).toEqual({ level: 3, next: 25, left: 8 });
    expect(helperLevel(1)).toEqual({ level: 1, next: 5, left: 4 });
    expect(helperLevel(25)).toEqual({ level: 4, next: 50, left: 25 });
  });

  it("is no level without an approved contribution, and the last one has no next", () => {
    expect(helperLevel(0).level).toBe(0);
    expect(helperLevel(240)).toEqual({ level: 8, next: null, left: 0 });
  });
});

describe("Here before Steam", () => {
  it("goes to an account dated before the Steam release on 10 December 2026", () => {
    expect(hereBeforeSteam("2026-08-25T10:00:00.000Z")).toBe(true);
    expect(hereBeforeSteam("2026-12-09T23:59:59.000Z")).toBe(true);
  });

  it("does not go to an account from the release day on", () => {
    expect(hereBeforeSteam("2026-12-10T00:00:00.000Z")).toBe(false);
    expect(hereBeforeSteam("2027-01-03T08:00:00.000Z")).toBe(false);
  });

  it("does not go to an account without a date", () => {
    expect(hereBeforeSteam(undefined)).toBe(false);
    expect(hereBeforeSteam("not a date")).toBe(false);
  });
});

describe("the card's badges", () => {
  const everything = {
    since: "2026-08-25T10:00:00.000Z",
    helped: 17,
    milestoneIds: [
      "milestone:total:500",
      "milestone:total:1000",
      "milestone:game:igdb#1:100",
      "milestone:verified:10",
    ],
    finished: 57,
    emulators: 5,
  };

  it("lists every badge earned, in the card's order", () => {
    expect(profileBadges(everything)).toEqual([
      { id: "early" },
      { id: "helper", level: 3, helped: 17, next: 25, left: 8 },
      { id: "hours", count: 1000 },
      { id: "finished", count: 50 },
      { id: "emulators", count: 5 },
    ]);
  });

  it("takes the highest reached step of hours and finished games", () => {
    const badges = profileBadges({
      ...everything,
      milestoneIds: ["milestone:total:2500", "milestone:total:10"],
      finished: 250,
    });
    expect(badges).toContainEqual({ id: "hours", count: 2500 });
    expect(badges).toContainEqual({ id: "finished", count: 250 });
  });

  it("leaves out what is not reached: under 10 finished, one emulator, no helper, after the release", () => {
    expect(
      profileBadges({
        since: "2026-12-12T10:00:00.000Z",
        helped: 0,
        milestoneIds: [],
        finished: 9,
        emulators: 1,
      }),
    ).toEqual([]);
  });

  it("counts a month's or a game's hours not as total hours", () => {
    expect(
      profileBadges({
        ...everything,
        milestoneIds: ["milestone:month:2026-03:100", "milestone:game:x:500"],
      }).some((badge) => badge.id === "hours"),
    ).toBe(false);
  });
});

describe("the title", () => {
  const badges = [
    { id: "early" as const },
    { id: "hours" as const, count: 1000 },
  ];

  // docs/account-facts-plan.md: the title the account holds.
  it("is the badge the player picked, while they have it", () => {
    expect(profileTitle("hours", badges)).toEqual({
      id: "hours",
      count: 1000,
    });
    expect(profileTitle("early", badges)).toEqual({ id: "early" });
  });

  it("is none by default and none for a badge the player no longer has", () => {
    expect(profileTitle(null, badges)).toBeNull();
    expect(profileTitle(undefined, badges)).toBeNull();
    expect(profileTitle("finished", badges)).toBeNull();
  });
});

describe("the showcase", () => {
  it("starts with Favorite game, Tier list, Where you play and Most played", () => {
    expect(DEFAULT_SHOWCASE).toEqual(["favorite", "tiers", "places", "top"]);
    expect(showcaseOf({})).toEqual(DEFAULT_SHOWCASE);
  });

  it("keeps the player's order and an empty showcase", () => {
    expect(showcaseOf({ showcase: ["shelf", "favorite"] })).toEqual([
      "shelf",
      "favorite",
    ]);
    expect(showcaseOf({ showcase: [] })).toEqual([]);
  });

  // docs/profile-showcase-size-mockups.html: "Normal" or "Full width" per
  // block, the same on every PC.
  it("keeps which blocks take the full width, each once, and none it does not know", () => {
    expect(normalizeProfile({ wide: ["tiers", "calendar", "tiers", "top"] })).toEqual({
      wide: ["tiers", "top"],
    });
  });

  it("saves nothing when every block is normal", () => {
    expect(normalizeProfile({ wide: [] })).toEqual({});
    expect(normalizeProfile({ wide: "tiers" })).toEqual({});
  });
});

describe("saved profile", () => {
  it("keeps what is valid and drops the rest", () => {
    expect(
      normalizeProfile({
        picture: { game: hades, x: 140, y: -3, zoom: 9 },
        banner: { game: hades, y: 30 },
        // docs/account-facts-plan.md: the title left the profile for the
        // account; one saved before is dropped.
        title: "hours",
        showcase: ["places", "calendar", "places", "favorite", 4],
        favorite: hades,
        shelfId: "shelf-1",
        extra: true,
      }),
    ).toEqual({
      picture: { game: hades, x: 100, y: 0, zoom: 2.5 },
      banner: { game: hades, y: 30 },
      showcase: ["places", "favorite"],
      favorite: hades,
      shelfId: "shelf-1",
    });
  });

  it("is empty for nothing or something that is not a profile", () => {
    expect(normalizeProfile(undefined)).toEqual({});
    expect(normalizeProfile("profile")).toEqual({});
    expect(normalizeProfile({ picture: { x: 1 }, favorite: { name: 3 } })).toEqual(
      {},
    );
  });
});

describe("a picked game", () => {
  const library = [
    { key: "community:1145360", name: "Hades" },
    { key: "igdb#119171", name: "Baldur's Gate 3" },
  ];

  it("is found in the library by its IGDB id, else by its source and id", () => {
    expect(profileGame(hades, library)?.name).toBe("Hades");
    expect(
      profileGame(
        { gameId: 3, source: "igdb", igdbId: 119171, name: "BG3", coverUrl: "" },
        library,
      )?.name,
    ).toBe("Baldur's Gate 3");
  });

  it("is gone when the game left the library, so the card falls back", () => {
    expect(
      profileGame({ ...hades, gameId: 99, name: "Removed" }, library),
    ).toBeNull();
    expect(profileGame(undefined, library)).toBeNull();
  });
});
