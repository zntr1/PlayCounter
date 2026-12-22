import { describe, expect, it } from "vitest";
import { adapterFor } from "@playcounter/core/emulators/registry";
import {
  isShareableHint,
  namesAgree,
  normalizeToken,
} from "@playcounter/core/emulators/signals";
import type { RawEmulatorSignals } from "@playcounter/core/emulators/types";

const name = "逆转裁判：新生的逆转";
const context = { denylist: new Set<string>(), privateTokens: ["philip"] };

describe("localized emulator titles", () => {
  const cases: [string, Partial<RawEmulatorSignals>][] = [
    ["azahar", { windowTitle: `Azahar 2126.2 | ${name}` }],
    [
      "eden",
      { windowTitle: `Eden | v0.0.4 | msvc-19.44 | ${name} (64-Bit) | AMD` },
    ],
    ["yuzu", { windowTitle: `yuzu 1734 | ${name} (64-bit) | AMD` }],
    ["suyu", { windowTitle: `suyu | v0.0.3-master | ${name} (64-bit) | AMD` }],
    [
      "melonds",
      { recentFile: `D:/ROMs/${name}.nds`, windowTitle: "[60/60] melonDS 1.1" },
    ],
    ["duckstation", { openFiles: [`D:/ROMs/${name}.bin`] }],
    ["pcsx2", { openFiles: [`D:/ROMs/${name}.chd`] }],
    ["mgba", { windowTitle: `mGBA - ${name} (60 fps) - 0.10.5` }],
    ["dosbox", { args: ["-conf", `D:/ROMs/${name}.conf`] }],
    [
      "retroarch",
      {
        retroarch: {
          loadedCore: "snes9x_libretro.dll",
          modulesReadable: true,
          historyTop: {
            path: `D:/ROMs/${name}.sfc`,
            corePath: "C:/RetroArch/cores/snes9x_libretro.dll",
          },
        },
      },
    ],
  ];

  it.each(cases)(
    "recognizes a full-width colon in %s without sending a path",
    (id, input) => {
      const adapter = adapterFor(id)!;
      const reading = adapter.read(
        {
          emulatorId: adapter.id,
          exeName: adapter.exeNames[0],
          pid: 1,
          startedAtUnix: 1,
          windowTitle: null,
          args: [],
          ...input,
        },
        context,
      );
      expect(reading).toMatchObject({
        state: "content",
        content: {
          shareable: true,
          value:
            id === "pcsx2"
              ? name + ".chd"
              : id === "retroarch"
                ? `snes|${name}`
                : name,
        },
      });
    },
  );

  it.each([
    ["dolphin", ["-e", "D:/ROMs/[JPN] ゲーム.rvz"]],
    ["dosbox", ["-conf", "D:/ROMs/[JPN] ゲーム.conf"]],
    [
      "retroarch",
      ["-L", "C:/RetroArch/cores/snes9x_libretro.dll", "D:/ROMs/[JPN] ゲーム.sfc"],
    ],
  ] as const)(
    "keeps a leading tag in %s local so it cannot invalidate a batch",
    (id, args) => {
      const adapter = adapterFor(id)!;
      const reading = adapter.read(
        {
          emulatorId: id,
          exeName: adapter.exeNames[0],
          pid: 1,
          startedAtUnix: 1,
          windowTitle: null,
          args: [...args],
          ...(id === "retroarch"
            ? {
                retroarch: {
                  loadedCore: "snes9x_libretro.dll",
                  modulesReadable: true,
                },
              }
            : {}),
        },
        context,
      );
      expect(reading).toMatchObject({
        state: "content",
        content: { shareable: false },
      });
    },
  );

  it("still rejects drive separators, paths and normalized private tokens", () => {
    expect(normalizeToken("C:private")).toBeNull();
    expect(isShareableHint("C:\\private", [])).toBe(false);
    expect(isShareableHint("C：＼private", [])).toBe(false);
    expect(isShareableHint("Ｐｈｉｌｉｐのゲーム", context.privateTokens)).toBe(
      false,
    );
  });

  it.each([
    ["原神", "原神.iso", true],
    ["슈퍼 마리오", "슈퍼 마리오 (Korea).nsp", true],
    ["Дикий мир", "ДИКИЙ МИР.chd", true],
    ["ファイアーエムブレム 覚醒", "ファイアーエムブレム覚醒.3ds", true],
    ["ドラゴン", "ドラコン.iso", false],
    ["巫师1234", "別物1234.nsp", false],
    ["Mario 世界", "Mario 迷宮.nsp", false],
    ["原神", "原神外伝.iso", false],
  ] as const)(
    "checks %s against %s before learning the launch file",
    (title, file, expected) => {
      expect(namesAgree(title, file)).toBe(expected);
    },
  );

  it("requires the same localized game when mGBA's start-up file is still in the arguments", () => {
    const launch = adapterFor("mgba").launch!;
    const args = ["D:/ROMs/ゲーム12.gba"];
    const discover = (title: string) =>
      launch.discoverTarget!({
        emulatorId: "mgba",
        exeName: "mgba.exe",
        pid: 1,
        startedAtUnix: 1,
        args,
        windowTitle: `mGBA - ${title} - 0.10.5`,
      });
    expect(discover("別物12")).toBeNull();
    expect(discover("ゲーム12")?.target.filePath).toBe(args[0]);
  });
});
