import { describe, expect, it } from "vitest";
import {
  findLaunchWayChoice,
  launchWayChoiceKey,
  launchWaysToChoose,
  pickLaunchWay,
  type LaunchWay,
  type LaunchWays,
} from "@playcounter/core/launchWay";

/* docs/launch-choice-plan.md, "Rules". */

const none: LaunchWays = {
  setFile: false,
  xbox: false,
  steam: false,
  epic: false,
  gog: false,
  file: false,
  emulator: false,
};
const all: LaunchWays = {
  setFile: true,
  xbox: true,
  steam: true,
  epic: true,
  gog: true,
  file: true,
  emulator: true,
};
const WAYS: LaunchWay[] = ["xbox", "steam", "epic", "gog", "file", "emulator"];

describe("Automatic is today's order", () => {
  it("launch file the player set, Xbox, Steam, Epic, learned .exe, emulator, GOG", () => {
    expect(pickLaunchWay(all, undefined)).toBe("file");
    const learned = { ...all, setFile: false };
    expect(pickLaunchWay(learned, undefined)).toBe("xbox");
    expect(pickLaunchWay({ ...learned, xbox: false }, undefined)).toBe("steam");
    expect(
      pickLaunchWay({ ...learned, xbox: false, steam: false }, undefined),
    ).toBe("epic");
    expect(
      pickLaunchWay(
        { ...learned, xbox: false, steam: false, epic: false },
        undefined,
      ),
    ).toBe("file");
    expect(
      pickLaunchWay({ ...none, emulator: true, gog: true }, undefined),
    ).toBe("emulator");
    expect(pickLaunchWay({ ...none, gog: true }, undefined)).toBe("gog");
  });

  it("a game with no way has nothing to start", () => {
    expect(pickLaunchWay(none, undefined)).toBeUndefined();
  });
});

describe("a chosen way", () => {
  it.each(WAYS)("%s wins while the game has it", (way) => {
    expect(pickLaunchWay(all, way)).toBe(way);
  });

  it.each(WAYS)("%s that is gone leaves Play to Automatic", (way) => {
    const without = { ...all, setFile: false, [way]: false };
    const automatic = pickLaunchWay(without, undefined);
    expect(pickLaunchWay(without, way)).toBe(automatic);
    expect(automatic).not.toBe(way);
  });
});

describe("Start with lists", () => {
  it("only the ways the game has, Xbox, Steam, Epic Games, GOG, launch file, emulator", () => {
    expect(launchWaysToChoose(all)).toEqual(WAYS);
    expect(launchWaysToChoose({ ...none, steam: true, file: true })).toEqual([
      "steam",
      "file",
    ]);
  });

  it("nothing for a game with one way: there is nothing to choose", () => {
    expect(launchWaysToChoose({ ...none, steam: true })).toEqual([]);
    expect(launchWaysToChoose(none)).toEqual([]);
  });
});

it("a choice is found through any of the game's aliases", () => {
  const choices = new Map<string, LaunchWay>([
    [launchWayChoiceKey({ gameId: 7, source: "community" }), "steam"],
  ]);
  expect(
    findLaunchWayChoice(
      [
        { gameId: 1, source: "igdb" },
        { gameId: 7, source: "community" },
      ],
      choices,
    ),
  ).toBe("steam");
  expect(
    findLaunchWayChoice([{ gameId: 1, source: "igdb" }], choices),
  ).toBeUndefined();
});
