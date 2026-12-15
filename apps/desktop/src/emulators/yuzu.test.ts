import { describe, expect, it } from "vitest";
import type { EmulatorAdapter, EmulatorMapping } from "@playcounter/core/emulators/types";
import {
  readYuzuFamilyTitle,
  suyuAdapter,
  yuzuAdapter,
} from "@playcounter/core/emulators/yuzu";

const context = { denylist: new Set<string>(), privateTokens: ["philip"] };
// GMainWindow::UpdateWindowTitle: "<prefix> | <name> (64-bit) | <version> |
// <GPU vendor>". The prefix is TITLE_BAR_FORMAT_IDLE from the release CI
// (not in the repo), else "yuzu | <branch>-<desc>".
const TOTK =
  "yuzu 1734 | The Legend of Zelda: Tears of the Kingdom (64-bit) | 1.2.1 | NVIDIA";
const TOTK_NSP = String.raw`D:\Switch\The Legend of Zelda Tears of the Kingdom [0100F2C0115B6000].nsp`;
const MK8 =
  "suyu | v0.0.3-master | Mario Kart 8 Deluxe (64-bit) | 3.0.1 | NVIDIA";

function read(
  adapter: EmulatorAdapter,
  windowTitle: string | null,
  args: string[] = [],
) {
  return adapter.read(
    {
      emulatorId: adapter.id,
      exeName: adapter.exeNames[0],
      pid: 1,
      startedAtUnix: 1,
      args,
      windowTitle,
    },
    context,
  );
}

function discover(adapter: EmulatorAdapter, args: string[], windowTitle: string) {
  return adapter.launch!.discoverTarget({
    emulatorId: adapter.id,
    exeName: adapter.exeNames[0],
    pid: 1,
    startedAtUnix: 1,
    args,
    windowTitle,
  });
}

function mapping(contentValue: string, display: string): EmulatorMapping {
  return {
    contentKey: `yuzu:rom:${contentValue}`,
    emulatorId: "yuzu",
    label: "yuzu",
    contentKind: "rom",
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

describe("yuzu and suyu window titles", () => {
  it.each([
    // Without a CI title format: "yuzu | <branch>-<desc>".
    ["yuzu", "yuzu | master-1f2c3d4e5", { idle: true }],
    // Release builds, if the CI format is "yuzu {}" / "yuzu Early Access {}".
    ["yuzu", "yuzu 1734", { idle: true }],
    ["yuzu", "yuzu Early Access 4176", { idle: true }],
    ["yuzu", TOTK, { name: "The Legend of Zelda: Tears of the Kingdom" }],
    [
      "yuzu",
      "yuzu Early Access 4176 | Super Mario Odyssey (64-bit) | 1.3.0 | Intel",
      { name: "Super Mario Odyssey" },
    ],
    // No game version: the version segment is left out.
    [
      "yuzu",
      "yuzu | master-1f2c3d4e5 | Celeste (64-bit) | AMD",
      { name: "Celeste" },
    ],
    // "(64-bit)" is translated.
    ["yuzu", "yuzu 1734 | Celeste (64 bits) | 1.0.0 | AMD", { name: "Celeste" }],
    // No NACP: the file name.
    [
      "yuzu",
      "yuzu 1734 | homebrew.nro (64-bit) | Intel",
      { name: "homebrew" },
    ],
    ["suyu", "suyu | v0.0.3-master", { idle: true }],
    ["suyu", MK8, { name: "Mario Kart 8 Deluxe" }],
    // Another emulator of the family is not this one.
    ["yuzu", MK8, null],
    ["suyu", TOTK, null],
    ["yuzu", "Eden | v0.0.4 | msvc-19.44", null],
    ["yuzu", "yuzu | master-1f2c3d4e5 | Celeste (64-bit)", null],
    ["yuzu", "Configure", null],
  ] as const)("%s: %s", (brand, title, expected) => {
    expect(readYuzuFamilyTitle(title, brand)).toEqual(expected);
  });
});

describe("yuzu and suyu adapters", () => {
  it("identifies a game by its name without a colon; the full name is the hint", () => {
    expect(read(yuzuAdapter, TOTK)).toEqual({
      state: "content",
      content: {
        kind: "rom",
        value: "the legend of zelda tears of the kingdom",
        display: "The Legend of Zelda: Tears of the Kingdom",
        trust: "recognized",
        shareable: true,
        volatile: true,
        detectionSource: "window_title",
        searchHint: "The Legend of Zelda: Tears of the Kingdom",
        shareableSearchHint: true,
      },
    });
    expect(read(suyuAdapter, MK8)).toMatchObject({
      state: "content",
      content: { kind: "rom", value: "mario kart 8 deluxe" },
    });
  });

  it("reads idle and missing titles as idle", () => {
    expect(read(yuzuAdapter, "yuzu 1734")).toEqual({ state: "idle" });
    expect(read(suyuAdapter, "suyu | v0.0.3-master")).toEqual({ state: "idle" });
    expect(read(yuzuAdapter, null, ["-g", TOTK_NSP])).toEqual({ state: "idle" });
  });

  it("reports a title it cannot read", () => {
    expect(read(yuzuAdapter, "Configure")).toEqual({
      state: "unidentified",
      reason: "title-not-parsable",
    });
  });

  it("runs on its own exe and page", () => {
    expect(yuzuAdapter.exeNames).toEqual(["yuzu.exe"]);
    expect(suyuAdapter.exeNames).toEqual(["suyu.exe"]);
    expect(yuzuAdapter.platformLabel).toBe("Nintendo Switch");
    expect(suyuAdapter.platformLabel).toBe("Nintendo Switch");
  });
});

describe("yuzu and suyu launch target", () => {
  it.each([
    [["-g", TOTK_NSP]],
    [["-f", "-g", TOTK_NSP]],
    [["-u", "1", "-g", TOTK_NSP]],
    // Drag and drop: the only argument.
    [[TOTK_NSP]],
  ])("uses %j while the title shows the same game", (args) => {
    expect(discover(yuzuAdapter, args, TOTK)).toEqual({
      target: { kind: "file", filePath: TOTK_NSP },
      source: "launch_arguments",
    });
  });

  it.each([
    ["idle", ["-g", TOTK_NSP], "yuzu 1734"],
    ["another game", ["-g", String.raw`D:\Switch\Celeste.nsp`], TOTK],
    ["a user value", ["-u", TOTK_NSP], TOTK],
    // A path next to other arguments is not read without -g.
    ["a path without -g", ["-f", TOTK_NSP], TOTK],
    ["a non-game file", ["-g", String.raw`D:\Switch\prod.keys`], TOTK],
  ])("ignores the argument for %s", (_case, args, windowTitle) => {
    expect(discover(yuzuAdapter, args, windowTitle)).toBeNull();
  });

  it("proves a file by name, asks otherwise", () => {
    const totk = mapping(
      "the legend of zelda tears of the kingdom",
      "The Legend of Zelda: Tears of the Kingdom",
    );
    const validate = (filePath: string) =>
      yuzuAdapter.launch?.validateTargetForMapping(totk, {
        kind: "file",
        filePath,
      });
    expect(validate(TOTK_NSP)).toEqual({ valid: true, association: "proven" });
    expect(validate(String.raw`D:\Switch\game.xci`)).toEqual({
      valid: true,
      association: "requires_confirmation",
    });
    expect(validate(String.raw`D:\Switch\prod.keys`)).toEqual({
      valid: false,
      reason: "unsupported-content-file",
    });
  });
});
