import { describe, expect, it } from "vitest";
import type { EmulatorMapping } from "@playcounter/core/emulators/types";
import {
  discoverShadps4LaunchTarget,
  readShadps4Title,
  shadps4Adapter,
} from "@playcounter/core/emulators/shadps4";

const context = { denylist: new Set<string>(), privateTokens: ["philip"] };
// src/emulator.cpp: "shadPS4 v<ver> | <id> - <TITLE> <<APP_VER>>".
const BLOODBORNE = "shadPS4 v0.12.5 | CUSA00900 - Bloodborne™ <01.09>";
const BIG_PICTURE = "shadPS4 Big Picture Mode";
const INSTALLED = String.raw`D:\PS4\games\CUSA00900\eboot.bin`;
const DUMP = String.raw`D:\PS4\Bloodborne\eboot.bin`;

function read(windowTitle: string | null, args: string[] = []) {
  return shadps4Adapter.read(
    {
      emulatorId: "shadps4",
      exeName: "shadPS4.exe",
      pid: 1,
      startedAtUnix: 1,
      args,
      windowTitle,
    },
    context,
  );
}

function mapping(contentValue: string, display: string): EmulatorMapping {
  return {
    contentKey: `shadps4:title_id:${contentValue}`,
    emulatorId: "shadps4",
    label: "shadPS4",
    contentKind: "title_id",
    contentValue,
    display,
    trust: "recognized",
    decision: "game",
    gameId: 1,
    confidence: "user",
    decidedAt: "2026-12-06T00:00:00Z",
    lastSeenAt: "2026-12-06T00:00:00Z",
  };
}

describe("shadPS4 window title", () => {
  it.each([
    [BIG_PICTURE, { idle: true }],
    // Old builds with the Qt GUI in the exe: the main window.
    ["shadPS4 v0.4.0", { idle: true }],
    [BLOODBORNE, { serial: "cusa00900", name: "Bloodborne™" }],
    // Non-release build: branch and description after the version.
    [
      "shadPS4 v0.12.6 WIP main v0.12.5-42-g9c7b738 | CUSA00900 - Bloodborne™ <01.09>",
      { serial: "cusa00900", name: "Bloodborne™" },
    ],
    // A fork's release build.
    [
      "shadPS4 diegolix29/v0.12.5 | CUSA07408 - Persona 5 <01.00>",
      { serial: "cusa07408", name: "Persona 5" },
    ],
    // A name with " - " in it.
    [
      "shadPS4 v0.12.5 | CUSA03173 - Uncharted 4: A Thief's End - Demo <01.00>",
      { serial: "cusa03173", name: "Uncharted 4: A Thief's End - Demo" },
    ],
    // No param.sfo (raw homebrew ELF): no id, no name.
    ["shadPS4 v0.12.5 |  -  <>", null],
    // A param.sfo without a serial-shaped id.
    ["shadPS4 v0.12.5 | HOMEBREW - Unknown title <1.00>", null],
    ["Settings", null],
  ])("%s", (title, expected) => {
    expect(readShadps4Title(title)).toEqual(expected);
  });
});

describe("shadPS4 adapter", () => {
  it("reads Big Picture, the old main window and no title as idle", () => {
    expect(read(BIG_PICTURE)).toEqual({ state: "idle" });
    expect(read("shadPS4 v0.4.0")).toEqual({ state: "idle" });
    expect(read(null, ["-g", INSTALLED])).toEqual({ state: "idle" });
  });

  it("identifies a game by its serial with the name as shareable hint", () => {
    expect(read(BLOODBORNE)).toEqual({
      state: "content",
      content: {
        kind: "title_id",
        value: "cusa00900",
        display: "Bloodborne™",
        trust: "recognized",
        shareable: true,
        volatile: true,
        detectionSource: "window_title",
        searchHint: "Bloodborne™",
        shareableSearchHint: true,
      },
    });
  });

  it("follows the title, not the start-up arguments", () => {
    const reading = read("shadPS4 v0.12.5 | CUSA07408 - Persona 5 <01.00>", [
      "-g",
      INSTALLED,
    ]);
    expect(reading.state === "content" && reading.content.value).toBe(
      "cusa07408",
    );
  });

  it("reports a game without a serial as unidentified", () => {
    expect(read("shadPS4 v0.12.5 |  -  <>")).toEqual({
      state: "unidentified",
      reason: "title-not-parsable",
    });
  });
});

describe("shadPS4 launch target", () => {
  it.each([
    [[INSTALLED]],
    [["-g", INSTALLED]],
    [["--game", INSTALLED, "--", "guest-arg"]],
    // Emulator::Restart / Relaunch and Big Picture start the game like this.
    [
      [
        "--log-append",
        "--game",
        INSTALLED,
        "--override-root",
        String.raw`D:\PS4\games\CUSA00900`,
        "--wait-for-pid",
        "4120",
      ],
    ],
    [["--fullscreen", "true", "--patch", "Bloodborne.xml", DUMP]],
    [[String.raw`D:\PS4\games\CUSA00900-UPDATE\eboot.bin`]],
    [[String.raw`D:\PS4\CUSA00900.zar`]],
  ])("uses %j while the title shows the same game", (args) => {
    const filePath = args.find((arg) => /\\(?:eboot\.bin|[^\\]+\.zar)$/i.test(arg));
    expect(
      discoverShadps4LaunchTarget({ args, windowTitle: BLOODBORNE }),
    ).toEqual({
      target: { kind: "file", filePath },
      source: "launch_arguments",
    });
  });

  it.each([
    ["Big Picture", ["-g", INSTALLED], BIG_PICTURE],
    [
      "another installed game",
      [String.raw`D:\PS4\games\CUSA07408\eboot.bin`],
      BLOODBORNE,
    ],
    ["a differently named dump", [String.raw`D:\PS4\Persona 5\eboot.bin`], BLOODBORNE],
    ["a non-boot file", [String.raw`D:\PS4\games\CUSA00900\sce_sys\param.sfo`], BLOODBORNE],
    ["a game ID instead of a path", ["CUSA00900"], BLOODBORNE],
    ["a game folder instead of a file", [String.raw`D:\PS4\games\CUSA00900`], BLOODBORNE],
    ["the override root", ["--override-root", INSTALLED], BLOODBORNE],
    ["an argument for the game", ["--", INSTALLED], BLOODBORNE],
  ])("ignores the argument for %s", (_case, args, windowTitle) => {
    expect(discoverShadps4LaunchTarget({ args, windowTitle })).toBeNull();
  });

  it("identifies only paths with a serial", () => {
    expect(
      shadps4Adapter.launch?.identifyTarget(
        { kind: "file", filePath: INSTALLED },
        context,
      ),
    ).toMatchObject({ kind: "title_id", value: "cusa00900" });
    expect(
      shadps4Adapter.launch?.identifyTarget(
        { kind: "file", filePath: DUMP },
        context,
      ),
    ).toBeNull();
  });

  it("proves a file by serial or folder name, asks otherwise", () => {
    const bloodborne = mapping("cusa00900", "Bloodborne™");
    const validate = (filePath: string) =>
      shadps4Adapter.launch?.validateTargetForMapping(bloodborne, {
        kind: "file",
        filePath,
      });
    expect(validate(INSTALLED)).toEqual({ valid: true, association: "proven" });
    expect(validate(DUMP)).toEqual({ valid: true, association: "proven" });
    expect(validate(String.raw`D:\PS4\game\eboot.bin`)).toEqual({
      valid: true,
      association: "requires_confirmation",
    });
    expect(validate(String.raw`D:\PS4\games\CUSA00900\sce_sys\param.sfo`)).toEqual({
      valid: false,
      reason: "unsupported-content-file",
    });
  });
});
