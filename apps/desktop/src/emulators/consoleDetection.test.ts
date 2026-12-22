import { describe, expect, it } from "vitest";
import {
  adapterFor,
  isEmulatorExe,
} from "@playcounter/core/emulators/registry";
import type { RawEmulatorSignals } from "@playcounter/core/emulators/types";
import { isValidEmulatorContentPath } from "@playcounter/core/emulatorLaunch";
import { reconcileEmulatorReadings } from "./resolve";
import { toPublicSnapshots } from "./publicProjection";

const context = { privateTokens: ["River"], denylist: new Set(["blocked"]) };

function host(
  id: string,
  windowTitle: string | null,
  args: string[] = [],
  openFiles?: string[],
) {
  const adapter = adapterFor(id)!;
  const signals: RawEmulatorSignals = {
    emulatorId: id,
    exeName: adapter.exeNames[0],
    windowTitle,
    pid: 7,
    startedAtUnix: 10,
    args,
    openFiles,
  };
  return {
    ...signals,
    label: adapter.label,
    reading: adapter.read(signals, context),
    launch: adapter.launch?.discoverTarget(signals),
  };
}

describe("cartridge emulators", () => {
  it.each([
    [
      "project64",
      "Super Mario 64 (U) [!] - Project64 3.0.1.5664-2df3434",
      "Super Mario 64 (U) [!]",
      "z64",
    ],
    [
      "project64",
      "F-ZERO X (J) - Project64 Dev-4.0.0.9999-Unknown",
      "F-ZERO X (J)",
      "v64",
    ],
    [
      "snes9x",
      "Final Fantasy III (USA) - Snes9x 1.63",
      "Final Fantasy III (USA)",
      "sfc",
    ],
    ["snes9x", "ゼルダの伝説 - Snes9x 1.62.3", "ゼルダの伝説", "smc"],
    [
      "mesen",
      "Mesen - Zelda II - The Adventure of Link",
      "Zelda II - The Adventure of Link",
      "nes",
    ],
    ["mesen", "Mesen - Kirby - 768x672 (3,125x, Kein Filter)", "Kirby", "nes"],
    ["mesen", "Mesen - Kirby - 512x448 (2x, None)", "Kirby", "sfc"],
  ])(
    "%s identifies %s and saves only a matching startup file",
    (id, title, display, ext) => {
      const filePath = "D:/Games/" + display + "." + ext;
      const game = host(id, title, [filePath]);
      expect(game.reading).toMatchObject({
        state: "content",
        content: {
          kind: "rom",
          display,
          value: display.toLowerCase(),
          shareable: true,
          volatile: true,
        },
      });
      expect(game.launch?.target.filePath).toBe(filePath);
      const switched = host(id, title, ["D:/Games/Another." + ext]);
      expect(switched.launch).toBeNull();
      expect(switched.reading).toEqual(game.reading);
      for (const name of adapterFor(id)!.exeNames)
        expect(isEmulatorExe(name.toUpperCase())).toBe(true);
    },
  );

  it.each([
    ["project64", "Project64 3.0.1.5664-2df3434", "z64"],
    ["project64", "Project64 Dev-4.0.0.9999-Unknown", "n64"],
    ["snes9x", "Snes9x 1.63", "sfc"],
    ["mesen", "Mesen", "nes"],
  ])("%s ignores stale arguments when idle", (id, title, ext) => {
    const game = host(id, title, ["D:/ROMS/Metroid." + ext]);
    expect(game.reading.state).toBe("idle");
    expect(game.launch).toBeNull();
    expect(host(id, "Settings").reading.state).toBe("unidentified");
  });

  it.each([
    ["mesen", "Mesen - D:/Users/River/Game"],
    ["mesen", "Mesen - BIOS"],
    ["project64", "blocked - Project64 3.0"],
    ["snes9x", "Save\u0000File - Snes9x 1.63"],
    ["snes9x", "C:\\Games\\Secret - Snes9x 1.63"],
  ])("%s rejects unsafe names and non-games", (id, title) => {
    expect(host(id, title).reading.state).toBe("unidentified");
  });
});

describe("Vita3K installed games", () => {
  const title = "Persona 4 Golden (PCSE00120)";
  const metrics = " | Vulkan | 30 FPS (33.3 ms) | 960x544 | Bilinear";
  it.each([
    title,
    title + metrics,
    "Vita3K v0.2.0 3770-deadbeef | " + title + metrics,
  ])("reads %s", (caption) => {
    expect(host("vita3k", caption, ["-r", "PCSE99999"]).reading).toMatchObject({
      state: "content",
      content: {
        kind: "title_id",
        value: "pcse00120",
        shareable: true,
        searchHint: "Persona 4 Golden",
        shareableSearchHint: true,
      },
    });
  });
  it.each([
    "Vita3K v0.2.0",
    "Vita3K v0.2.0 | " + title,
    title + " | Loading...",
    "Settings (NPXS10003)",
  ])("ignores %s", (caption) => {
    expect(host("vita3k", caption).reading.state).toBe("idle");
  });
  it("keeps homebrew local and strips private search hints", () => {
    expect(host("vita3k", "Homebrew (TEST12345)").reading).toMatchObject({
      content: { shareable: false, trust: "weak" },
    });
    expect(host("vita3k", "River (PCSE01234)").reading).toMatchObject({
      content: { shareableSearchHint: false },
    });
    expect(host("vita3k", "C:\\Private\\Data (PCSE00120)").reading.state).toBe(
      "unidentified",
    );
  });
  it("accepts only installed application eboot files", () => {
    expect(
      isValidEmulatorContentPath(
        "vita3k",
        "C:/Vita/ux0/app/PCSE00120/eboot.bin",
      ),
    ).toBe(true);
    for (const path of [
      "app.vpk",
      "app.pkg",
      "keys.bin",
      "other/PCSE00120/eboot.bin",
      "ux0/app/--version/eboot.bin",
    ]) {
      expect(isValidEmulatorContentPath("vita3k", "C:/Vita/" + path)).toBe(
        false,
      );
    }
  });
});

describe("mounted discs", () => {
  it("follows xemu disc swaps and ejects instead of the initial DVD", () => {
    const path = "D:/Xbox/Halo (USA).xiso.iso";
    const args = ["-dvd_path", path];
    const mounted = (files?: string[]) => host("xemu", null, args, files);
    expect(mounted([path]).reading).toMatchObject({
      content: { value: "halo (usa)", shareable: true },
    });
    const swap = mounted(["E:/Fable.xiso"]);
    expect(swap.reading).toMatchObject({
      content: { value: "fable", detectionSource: "open_file_handle" },
    });
    expect(swap.launch?.target.filePath).toBe("E:/Fable.xiso");
    expect(mounted([]).reading.state).toBe("idle");
    expect(mounted().reading.state).toBe("unidentified");
    expect(mounted([path, "E:/Fable.iso"]).reading.state).toBe("unidentified");
    expect(mounted([]).launch).toBeNull();
  });
  it("prefers Flycast's open image over the configured title and startup file", () => {
    const path = "D:/DC/Shenmue (USA) (Disc 2).chd";
    expect(host("flycast", null, [], [path]).reading).toMatchObject({
      content: { value: "shenmue (usa)" },
    });
    const game = host(
      "flycast",
      "Flycast - mouse capture",
      ["E:/Another.cdi"],
      [path],
    );
    expect(game.reading).toMatchObject({
      content: { value: "shenmue (usa)", shareable: true },
    });
    expect(game.launch?.target.filePath).toBe(path);
    expect(
      host("flycast", "Flycast - Dreamcast BIOS", [path]).reading.state,
    ).toBe("idle");
    expect(host("flycast", "Flycast", [path]).reading.state).toBe("idle");
    expect(host("flycast", "Flycast - mouse capture").reading.state).toBe(
      "unidentified",
    );
  });
  it("matches an active GDI and keeps custom captions local", () => {
    const args = ["D:/DC/Sonic Adventure.gdi"];
    const first = host("flycast", "Flycast - Sonic Adventure", args, []);
    expect(first.launch?.target.filePath).toBe(args[0]);
    expect(first.reading).toMatchObject({
      content: { value: "sonic adventure", shareable: true },
    });
    const second = host("flycast", "Flycast - Custom name", args, []);
    expect(second.launch).toBeNull();
    expect(second.reading).toMatchObject({
      content: { trust: "weak", shareable: false },
    });
  });
});

it("keeps raw signals, weak names and private tokens out of lookups", () => {
  const readings = [
    host("project64", "River - Project64 3.0.1"),
    host("flycast", "Flycast - My custom name"),
    host("mesen", "Mesen - River"),
    host("snes9x", "River - Snes9x 1.63"),
    host("vita3k", "River (PCSE00120)"),
    host("xemu", null, [], ["D:/River/Halo.iso"]),
  ];
  const result = reconcileEmulatorReadings({
    readings,
    observations: [],
    mappings: new Map(),
    runtime: new Map(),
    now: 1000,
    lookupEnabled: true,
    retryMs: 60000,
  });
  const request = result.intents.find((intent) => intent.type === "resolve");
  expect(JSON.parse(JSON.stringify(request))).toEqual({
    type: "resolve",
    items: [
      {
        key: "vita3k:title_id:pcse00120",
        emulatorId: "vita3k",
        contentKind: "title_id",
        contentValue: "pcse00120",
      },
      {
        key: "xemu:rom:halo",
        emulatorId: "xemu",
        contentKind: "rom",
        contentValue: "halo",
      },
    ],
  });
  expect(
    toPublicSnapshots(
      readings.map(({ emulatorId, exeName, windowTitle, openFiles }) => ({
        emulatorId,
        exeName,
        exePath: null,
        windowTitle,
        openFiles,
        commandLine: ["hidden"],
      })),
    ),
  ).toEqual(
    readings.map(({ emulatorId, exeName }) => ({
      emulatorId,
      exeName,
      exePath: null,
    })),
  );
});
