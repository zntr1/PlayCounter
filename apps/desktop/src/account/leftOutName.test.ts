import { describe, expect, it } from "vitest";
import { leftOutName, type NamesKnown } from "./leftOutName";

// docs/account-merge-plan.md, B6 and "Open" 8: Settings says which entry
// does not fit into the account in words the player knows: the game, the
// shelf, the file. Never by the name the record has in the account.

const PC = "11111111-1111-4111-8111-111111111111";

const known: NamesKnown = {
  recentSessions: [{ id: 7, gameName: "Celeste" }],
  gameMetadata: new Map([["igdb:113112", { name: "Hades II" }]]),
  libraryImports: new Map([
    ["steam:1245620", { name: "ELDEN RING", source: "igdb", gameId: 119133 }],
  ]),
  playcounterLibrary: new Map([
    ["igdb#203722", { name: "Dave the Diver", source: "igdb", gameId: 203722 }],
  ]),
  personalShelves: [{ id: "shelf-1", name: "Roguelikes" }],
  tierLists: [{ id: "list-1", name: "WoW again?" }],
  emulatorMappings: new Map([
    ["gba|title|minish", { gameName: "The Minish Cap" }],
    ["gba|title|unknown", {}],
  ]),
};
const name = (kind: string, key: string) => leftOutName({ kind, key }, known);

describe("what an entry that does not fit is called", () => {
  it("calls a tier list by its name", () => {
    expect(name("tier-list", "list-1")).toBe("WoW again?");
    expect(name("tier-list", "gone")).toBeNull();
  });

  it("is the game for a session", () => {
    expect(name("session", "7")).toBe("Celeste");
  });

  it.each(["journal", "adjustment", "cover", "banner", "game"])(
    "is the game for its %s",
    (kind) => {
      expect(name(kind, "igdb:113112")).toBe("Hades II");
    },
  );

  it("is the game for a launcher game, and for what the player wrote about it", () => {
    expect(name("import", "steam:1245620")).toBe("ELDEN RING");
    // The notes are kept under the game, not under the launcher's id.
    expect(name("journal", "igdb:119133")).toBe("ELDEN RING");
  });

  it("is the game for one added by hand, and for what the player wrote about it", () => {
    expect(name("library", "igdb#203722")).toBe("Dave the Diver");
    expect(name("journal", "igdb:203722")).toBe("Dave the Diver");
  });

  it("is the shelf's name for a shelf", () => {
    expect(name("shelf", "shelf-1")).toBe("Roguelikes");
  });

  it("is the game for an emulator game", () => {
    expect(name("emulator-game", "gba|title|minish")).toBe("The Minish Cap");
  });

  it("is the file's name for a file, also one the player said is no game", () => {
    expect(name("file", "hades.exe")).toBe("hades.exe");
    expect(name("rejected-file", "hades.exe|igdb:119171")).toBe("hades.exe");
  });

  it("is the program's file for software time", () => {
    expect(name("tool-time", `${PC}:2026-11:discord.exe`)).toBe("discord.exe");
    expect(name("tool-time", `${PC}:carried:discord.exe`)).toBe("discord.exe");
  });

  it.each([
    ["value", "autoDetectedGameKeys"],
    ["value", "tours"],
    ["order", "shelf"],
    ["setting", "language"],
    ["folded", PC],
    ["milestone", "playtime-100h"],
    ["emulator", "mgba"],
    // A kind a newer PlayCounter made.
    ["something-new", "x"],
  ])("is nothing for what a player knows by no name: %s %s", (kind, key) => {
    expect(name(kind, key)).toBeNull();
  });

  it("is nothing for a game, a session, a shelf or an emulator game this PC cannot name", () => {
    expect(name("journal", "igdb:999")).toBeNull();
    expect(name("session", "99")).toBeNull();
    expect(name("shelf", "gone")).toBeNull();
    expect(name("import", "steam:1")).toBeNull();
    expect(name("emulator-game", "gba|title|unknown")).toBeNull();
    expect(name("tool-time", "not a key")).toBeNull();
  });
});
