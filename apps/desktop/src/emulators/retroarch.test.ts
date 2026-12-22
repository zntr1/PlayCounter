import { describe, expect, it } from "vitest";
import {
  coreSlug,
  parseRetroArchArgs,
  readRetroArchWindowTitle,
  resolveRetroArchSystem,
  retroarchAdapter,
  splitRetroArchArchivePath,
} from "@playcounter/core/emulators/retroarch";
import { importExeCandidates } from "@playcounter/core/library/exeCandidates";
import type { RawEmulatorSignals } from "@playcounter/core/emulators/types";

const context = {
  denylist: new Set<string>(),
  privateTokens: ["philip"],
};

function makeSignals(
  overrides: Partial<RawEmulatorSignals> = {},
): RawEmulatorSignals {
  return {
    emulatorId: "retroarch",
    exeName: "retroarch.exe",
    exePath: String.raw`C:\RetroArch\retroarch.exe`,
    pid: 4242,
    startedAtUnix: 1_700_000_000,
    args: [],
    windowTitle: "RetroArch",
    ...overrides,
  };
}

describe("retroarch adapter", () => {
  it("reports idle when no core DLL is loaded even if history or CLI args exist", () => {
    const reading = retroarchAdapter.read(
      makeSignals({
        args: ["-L", "snes9x_libretro.dll", String.raw`D:\ROMs\smw.sfc`],
        windowTitle: "RetroArch Snes9x 1.62.3",
        retroarch: {
          loadedCore: null,
          modulesReadable: true,
          historyTop: {
            path: String.raw`D:\ROMs\smw.sfc`,
            label: "Super Mario World (USA)",
            corePath: String.raw`C:\RetroArch\cores\snes9x_libretro.dll`,
          },
          historyMtimeUnix: 1_700_000_100,
        },
      }),
      context,
    );
    expect(reading).toEqual({ state: "idle" });
  });

  it("recognizes idle window titles when module reading is unavailable", () => {
    for (const title of [
      null,
      "",
      "RetroArch",
      "RetroArch 1.19.1",
      "RetroArch 1.20.0 || FPS: 60.0",
      "RetroArch | FPS: 59.9",
    ]) {
      expect(
        retroarchAdapter.read(
          makeSignals({
            windowTitle: title,
            retroarch: { modulesReadable: false },
          }),
          context,
        ),
      ).toEqual({ state: "idle" });
    }
  });

  it("resolves fallback active core via display-name table or historyTop.coreName", () => {
    const knownCore = retroarchAdapter.read(
      makeSignals({
        windowTitle: "RetroArch Beetle PSX HW 0.9.44.1 || FPS: 60.0",
        retroarch: {
          modulesReadable: false,
          historyTop: {
            path: String.raw`D:\ROMs\PS1\Metal Gear Solid (USA) (Disc 1).chd`,
            label: "Metal Gear Solid (USA)",
            corePath: String.raw`C:\RetroArch\cores\mednafen_psx_hw_libretro.dll`,
          },
        },
      }),
      context,
    );
    expect(knownCore).toMatchObject({
      state: "content",
      content: {
        value: "ps1|metal gear solid (usa)",
        detectionSource: "recent_file",
      },
    });

    // Core display name not in hardcoded map, resolved via historyTop.coreName.
    const unknownMapped = readRetroArchWindowTitle(
      "RetroArch VirtualJaguar 2.1.0 abc1234",
      {
        path: String.raw`D:\ROMs\Jaguar\Tempest 2000 (World).j64`,
        corePath: String.raw`C:\RetroArch\cores\virtualjaguar_libretro.dll`,
        coreName: "Atari - Jaguar (VirtualJaguar)",
      },
    );
    expect(unknownMapped).toEqual({
      state: "core",
      slug: "virtualjaguar",
      displayName: "VirtualJaguar",
    });
  });

  it("separates identical ROM names across different consoles", () => {
    const snes = retroarchAdapter.read(
      makeSignals({
        retroarch: {
          loadedCore: "snes9x_libretro.dll",
          modulesReadable: true,
          historyTop: {
            path: String.raw`D:\ROMs\SNES\Aladdin (USA).sfc`,
            corePath: String.raw`C:\RetroArch\cores\snes9x_libretro.dll`,
          },
        },
      }),
      context,
    );
    const md = retroarchAdapter.read(
      makeSignals({
        retroarch: {
          loadedCore: "genesis_plus_gx_libretro.dll",
          modulesReadable: true,
          historyTop: {
            path: String.raw`D:\ROMs\MD\Aladdin (USA).md`,
            corePath: String.raw`C:\RetroArch\cores\genesis_plus_gx_libretro.dll`,
          },
        },
      }),
      context,
    );
    expect(snes).toMatchObject({
      state: "content",
      content: { value: "snes|aladdin (usa)", shareable: true },
    });
    expect(md).toMatchObject({
      state: "content",
      content: { value: "md|aladdin (usa)", shareable: true },
    });
  });

  it("keeps one identity when switching cores for the same console", () => {
    const cores = [
      "snes9x_libretro.dll",
      "bsnes_libretro.dll",
      "mednafen_supafaust_libretro.dll",
      "mesen-s_libretro.dll",
    ];
    const values = cores.map((dll) => {
      const reading = retroarchAdapter.read(
        makeSignals({
          retroarch: {
            loadedCore: dll,
            modulesReadable: true,
            historyTop: {
              path: String.raw`D:\ROMs\Super Mario World (USA).sfc`,
              corePath: `C:\\RetroArch\\cores\\${dll}`,
            },
          },
        }),
        context,
      );
      return reading.state === "content" ? reading.content.value : null;
    });
    expect(new Set(values)).toEqual(new Set(["snes|super mario world (usa)"]));
  });

  it("maps multi-system cores deterministically by core + extension without db_name", () => {
    expect(resolveRetroArchSystem("dolphin", "Mario Kart Double Dash.rvz")).toBe(
      "gcwii",
    );
    expect(resolveRetroArchSystem("gambatte", "Pokemon Crystal.gbc")).toBe("gb");
    expect(resolveRetroArchSystem("gambatte", "Tetris.gb")).toBe("gb");
    expect(resolveRetroArchSystem("fceumm", "Zelda.fds")).toBe("nes");
    expect(resolveRetroArchSystem("genesis_plus_gx", "Sonic.md")).toBe("md");
    expect(resolveRetroArchSystem("genesis_plus_gx", "Sonic.bin")).toBe("md");
    expect(
      resolveRetroArchSystem("genesis_plus_gx", "Sonic CD (Track 01).bin"),
    ).toBe("segacd");
    expect(resolveRetroArchSystem("genesis_plus_gx", "Sonic CD.chd")).toBe(
      "segacd",
    );
    expect(resolveRetroArchSystem("genesis_plus_gx", "Alex Kidd.sms")).toBe(
      "sms",
    );
    expect(resolveRetroArchSystem("genesis_plus_gx", "Shinobi.gg")).toBe("gg");
    expect(resolveRetroArchSystem("genesis_plus_gx", "Flicky.sg")).toBe(
      "sg1000",
    );
    expect(resolveRetroArchSystem("picodrive", "Knuckles Chaotix.32x")).toBe(
      "32x",
    );
    expect(resolveRetroArchSystem("mgba", "Metroid Fusion.gba")).toBe("gba");
    expect(resolveRetroArchSystem("mgba", "Links Awakening.gbc")).toBe("gb");
    expect(resolveRetroArchSystem("mesen", "Chrono Trigger.sfc")).toBe("snes");
    expect(resolveRetroArchSystem("mesen", "Super Mario Bros.nes")).toBe("nes");
    expect(resolveRetroArchSystem("mesen", "Rondo of Blood.pce")).toBe("pce");
    expect(resolveRetroArchSystem("mesen", "Pokemon Red.gb")).toBe("gb");
    expect(resolveRetroArchSystem("mesen", "Gunpey.ws")).toBe("ws");
  });

  it("splits archive inner paths only after .zip# / .7z# / .apk# and preserves normal # filenames", () => {
    expect(
      splitRetroArchArchivePath(
        String.raw`D:\ROMs\SNES\pack.zip#Super Metroid (Japan, USA).sfc`,
      ),
    ).toEqual({
      outerPath: String.raw`D:\ROMs\SNES\pack.zip`,
      innerName: "Super Metroid (Japan, USA).sfc",
    });

    expect(
      splitRetroArchArchivePath(String.raw`D:\ROMs\SNES\Game #2 (USA).sfc`),
    ).toEqual({
      outerPath: String.raw`D:\ROMs\SNES\Game #2 (USA).sfc`,
      innerName: null,
    });

    const zipped = retroarchAdapter.read(
      makeSignals({
        retroarch: {
          loadedCore: "snes9x_libretro.dll",
          modulesReadable: true,
          historyTop: {
            path: String.raw`D:\ROMs\SNES\archive.zip#Super Metroid (Japan, USA).sfc`,
            corePath: String.raw`C:\RetroArch\cores\snes9x_libretro.dll`,
          },
        },
      }),
      context,
    );
    const unzipped = retroarchAdapter.read(
      makeSignals({
        retroarch: {
          loadedCore: "snes9x_libretro.dll",
          modulesReadable: true,
          historyTop: {
            path: String.raw`D:\ROMs\SNES\Super Metroid (Japan, USA).sfc`,
            corePath: String.raw`C:\RetroArch\cores\snes9x_libretro.dll`,
          },
        },
      }),
      context,
    );
    expect(zipped).toMatchObject({
      state: "content",
      content: { value: "snes|super metroid (japan, usa)" },
    });
    expect(unzipped).toMatchObject({
      state: "content",
      content: { value: "snes|super metroid (japan, usa)" },
    });

    const hashInName = retroarchAdapter.read(
      makeSignals({
        retroarch: {
          loadedCore: "snes9x_libretro.dll",
          modulesReadable: true,
          historyTop: {
            path: String.raw`D:\ROMs\SNES\Game #2 (USA).sfc`,
            corePath: String.raw`C:\RetroArch\cores\snes9x_libretro.dll`,
          },
        },
      }),
      context,
    );
    expect(hashInName).toMatchObject({
      state: "content",
      content: { value: "snes|game #2 (usa)" },
    });
  });

  it("unifies CLI .zip launches with history .zip#inner.sfc and yields on in-process switch", () => {
    // CLI passes outer zip, history has inner .sfc for same archive -> single inner identity.
    const enriched = retroarchAdapter.read(
      makeSignals({
        startedAtUnix: 1_000,
        args: [
          "-L",
          String.raw`C:\RetroArch\cores\mgba_libretro.dll`,
          String.raw`D:\ROMs\zelda.zip`,
        ],
        retroarch: {
          loadedCore: "mgba_libretro.dll",
          modulesReadable: true,
          historyMtimeUnix: 1_000,
          historyTop: {
            path: String.raw`D:\ROMs\zelda.zip#Legend of Zelda, The - Link's Awakening DX (USA).gbc`,
            label: "The Legend of Zelda: Link's Awakening DX",
            corePath: String.raw`C:\RetroArch\cores\mgba_libretro.dll`,
          },
        },
      }),
      context,
    );
    expect(enriched).toMatchObject({
      state: "content",
      content: {
        value: "gb|legend of zelda, the - link's awakening dx (usa)",
        display: "The Legend of Zelda: Link's Awakening DX",
        detectionSource: "launch_arguments",
      },
    });

    // User later switches to a different game in the same process -> history supersedes CLI.
    const switched = retroarchAdapter.read(
      makeSignals({
        startedAtUnix: 1_000,
        args: [
          "-L",
          String.raw`C:\RetroArch\cores\snes9x_libretro.dll`,
          String.raw`D:\ROMs\Super Mario World (USA).sfc`,
        ],
        retroarch: {
          loadedCore: "snes9x_libretro.dll",
          modulesReadable: true,
          historyMtimeUnix: 1_060,
          historyTop: {
            path: String.raw`D:\ROMs\Chrono Trigger (USA).sfc`,
            label: "Chrono Trigger (USA)",
            corePath: String.raw`C:\RetroArch\cores\snes9x_libretro.dll`,
          },
        },
      }),
      context,
    );
    expect(switched).toMatchObject({
      state: "content",
      content: {
        value: "snes|chrono trigger (usa)",
        detectionSource: "recent_file",
      },
    });
  });

  it("rejects stale history when active core disagrees with history core", () => {
    const reading = retroarchAdapter.read(
      makeSignals({
        retroarch: {
          loadedCore: "dolphin_libretro.dll",
          modulesReadable: true,
          historyTop: {
            path: String.raw`D:\ROMs\Super Mario World (USA).sfc`,
            corePath: String.raw`C:\RetroArch\cores\snes9x_libretro.dll`,
          },
        },
      }),
      context,
    );
    expect(reading).toEqual({ state: "unidentified", reason: "no-signal" });
  });

  it("prioritizes open disc handles, unifies multi-disc formats, and accepts System ROM paths", () => {
    const paths = [
      String.raw`D:\Emulation\System\PS1\Final Fantasy VII (USA) (Disc 1).chd`,
      String.raw`D:\Emulation\System\PS1\Final Fantasy VII (USA) (Disc 2).chd`,
      String.raw`D:\Emulation\System\PS1\Final Fantasy VII (USA) (Track 01).bin`,
      String.raw`D:\Emulation\System\PS1\Final Fantasy VII (USA).m3u`,
    ];
    for (const filePath of paths) {
      const reading = retroarchAdapter.read(
        makeSignals({
          openFiles: [
            String.raw`C:\Users\philip\AppData\Local\NVIDIA\GLCache\abc.bin`,
            String.raw`D:\BIOS\scph5501.bin`,
            filePath,
          ],
          retroarch: {
            loadedCore: "swanstation_libretro.dll",
            modulesReadable: true,
            historyDisabled: true,
          },
        }),
        context,
      );
      expect(reading).toMatchObject({
        state: "content",
        content: {
          value: "ps1|final fantasy vii (usa)",
          detectionSource: "open_file_handle",
          shareable: true,
        },
      });
    }
  });

  it("handles numeric ROM names, long ROM names, leading hyphens, and local detect sentinel", () => {
    // Purely numeric game stem is valid and shareable once prefixed.
    const arcade1942 = retroarchAdapter.read(
      makeSignals({
        retroarch: {
          loadedCore: "fbneo_libretro.dll",
          modulesReadable: true,
          historyTop: {
            path: String.raw`D:\ROMs\Arcade\1942.zip`,
            label: "1942 (Revision B)",
            corePath: String.raw`C:\RetroArch\cores\fbneo_libretro.dll`,
          },
        },
      }),
      context,
    );
    expect(arcade1942).toMatchObject({
      state: "content",
      content: {
        value: "arcade|1942",
        display: "1942 (Revision B)",
        searchHint: "1942 (Revision B)",
        shareable: true,
        shareableSearchHint: true,
      },
    });

    // >96 chars tracks locally with shareable: false.
    const longName = `${"a".repeat(110)}.sfc`;
    const longReading = retroarchAdapter.read(
      makeSignals({
        retroarch: {
          loadedCore: "snes9x_libretro.dll",
          modulesReadable: true,
          historyTop: {
            path: `D:\\ROMs\\${longName}`,
            corePath: String.raw`C:\RetroArch\cores\snes9x_libretro.dll`,
          },
        },
      }),
      context,
    );
    expect(longReading).toMatchObject({
      state: "content",
      content: {
        value: `snes|${"a".repeat(110)}`,
        shareable: false,
      },
    });

    // Leading hyphen on bare stem and "detect" sentinel are rejected.
    for (const bad of ["-test.sfc", "DETECT.sfc", "bios.bin"]) {
      const reading = retroarchAdapter.read(
        makeSignals({
          retroarch: {
            loadedCore: "snes9x_libretro.dll",
            modulesReadable: true,
            historyTop: {
              path: `D:\\ROMs\\${bad}`,
              corePath: String.raw`C:\RetroArch\cores\snes9x_libretro.dll`,
            },
          },
        }),
        context,
      );
      expect(reading).toEqual({ state: "unidentified", reason: "no-signal" });
    }
  });

  it("handles contentless game cores and ignores non-game media cores", () => {
    const game2048 = retroarchAdapter.read(
      makeSignals({
        retroarch: {
          loadedCore: "2048_libretro.dll",
          modulesReadable: true,
        },
      }),
      context,
    );
    expect(game2048).toMatchObject({
      state: "content",
      content: {
        value: "builtin|2048",
        display: "2048",
        searchHint: "2048",
        shareable: true,
      },
    });

    for (const mediaCore of ["ffmpeg_libretro.dll", "mpv_libretro.dll", "imageviewer_libretro.dll"]) {
      expect(
        retroarchAdapter.read(
          makeSignals({
            retroarch: {
              loadedCore: mediaCore,
              modulesReadable: true,
            },
          }),
          context,
        ),
      ).toEqual({ state: "idle" });
    }
  });

  it("keeps private tokens local and parses CLI flags accurately", () => {
    const privateRom = retroarchAdapter.read(
      makeSignals({
        retroarch: {
          loadedCore: "snes9x_libretro.dll",
          modulesReadable: true,
          historyTop: {
            path: String.raw`D:\ROMs\Philip's Hack (USA).sfc`,
            corePath: String.raw`C:\RetroArch\cores\snes9x_libretro.dll`,
          },
        },
      }),
      context,
    );
    expect(privateRom).toMatchObject({
      state: "content",
      content: {
        value: "snes|philip's hack (usa)",
        shareable: false,
        shareableSearchHint: false,
      },
    });

    expect(
      parseRetroArchArgs([
        "-c",
        String.raw`D:\cfg\custom.cfg`,
        "--appendconfig=a.cfg,b.cfg",
        "--libretro=C:\\RetroArch\\cores\\snes9x_libretro.dll",
        "--verbose",
        String.raw`D:\ROMs\Super Mario World (USA).sfc`,
      ]),
    ).toEqual({
      corePath: String.raw`C:\RetroArch\cores\snes9x_libretro.dll`,
      contentPath: String.raw`D:\ROMs\Super Mario World (USA).sfc`,
    });

    // Short flags are case-sensitive: -H (--host) is boolean and must not swallow the ROM path.
    expect(
      parseRetroArchArgs([
        "-L",
        String.raw`C:\RetroArch\cores\snes9x_libretro.dll`,
        "-H",
        String.raw`D:\ROMs\smw.sfc`,
      ]),
    ).toEqual({
      corePath: String.raw`C:\RetroArch\cores\snes9x_libretro.dll`,
      contentPath: String.raw`D:\ROMs\smw.sfc`,
    });

    // Lowercase -l is not -L, and -C/--connect consumes its server value.
    expect(
      parseRetroArchArgs([
        "-C",
        "netplay.example.com",
        "-l",
        String.raw`D:\ROMs\smw.sfc`,
      ]),
    ).toEqual({
      corePath: null,
      contentPath: String.raw`D:\ROMs\smw.sfc`,
    });

    expect(coreSlug("DETECT")).toBeNull();
    expect(coreSlug(String.raw`C:\RetroArch\cores\snes9x_libretro.dll`)).toBe(
      "snes9x",
    );
  });

  it("rejects mismatched history and preserves corePath bucket when modulesReadable is false", () => {
    // Unknown core name in title that disagrees with historyTop.coreName must reject history.
    expect(
      retroarchAdapter.read(
        makeSignals({
          windowTitle: "RetroArch SomeOtherCore 1.0",
          retroarch: {
            loadedCore: null,
            modulesReadable: false,
            historyTop: {
              path: String.raw`D:\ROMs\Super Mario World (USA).sfc`,
              corePath: String.raw`C:\RetroArch\cores\snes9x_libretro.dll`,
              coreName: "Nintendo - SNES / SFC (Snes9x)",
            },
          },
        }),
        context,
      ),
    ).toEqual({ state: "unidentified", reason: "no-signal" });

    // Non-game media cores in title map to idle even when modulesReadable is false.
    for (const title of [
      "RetroArch Video Processor 1.0",
      "RetroArch PocketCDG 1.0",
      "RetroArch RemoteJoy 1.0",
      "RetroArch WindowCast 1.0",
    ]) {
      expect(
        retroarchAdapter.read(
          makeSignals({
            windowTitle: title,
            retroarch: {
              loadedCore: null,
              modulesReadable: false,
              historyTop: {
                path: String.raw`D:\ROMs\Super Mario World (USA).sfc`,
                corePath: String.raw`C:\RetroArch\cores\snes9x_libretro.dll`,
                coreName: "Nintendo - SNES / SFC (Snes9x)",
              },
            },
          }),
          context,
        ),
      ).toEqual({ state: "idle" });
    }

    // Known title core "DuckStation" maps to ps1 bucket.
    expect(
      retroarchAdapter.read(
        makeSignals({
          windowTitle: "RetroArch DuckStation 1.0",
          retroarch: {
            loadedCore: null,
            modulesReadable: false,
            historyTop: {
              path: String.raw`D:\ROMs\Metal Gear Solid.chd`,
              corePath: String.raw`C:\RetroArch\cores\duckstation_libretro.dll`,
              coreName: "DETECT",
            },
          },
        }),
        context,
      ),
    ).toMatchObject({
      state: "content",
      content: {
        value: "ps1|metal gear solid",
        detectionSource: "recent_file",
      },
    });

    // Unknown title core with DETECT/missing coreName falls back to historyTop.corePath bucket, not generic|.
    expect(
      retroarchAdapter.read(
        makeSignals({
          windowTitle: "RetroArch CustomSwanBuild 1.0",
          retroarch: {
            loadedCore: null,
            modulesReadable: false,
            historyTop: {
              path: String.raw`D:\ROMs\Metal Gear Solid.chd`,
              corePath: String.raw`C:\RetroArch\cores\swanstation_libretro.dll`,
              coreName: "DETECT",
            },
          },
        }),
        context,
      ),
    ).toMatchObject({
      state: "content",
      content: {
        value: "ps1|metal gear solid",
        detectionSource: "recent_file",
      },
    });
  });

  it("enriches CLI-launched arcade zips with historyTop.label while preserving launch_arguments", () => {
    expect(
      retroarchAdapter.read(
        makeSignals({
          args: [
            "-L",
            String.raw`C:\RetroArch\cores\fbneo_libretro.dll`,
            String.raw`D:\ROMs\Arcade\mslug.zip`,
          ],
          retroarch: {
            loadedCore: "fbneo_libretro.dll",
            modulesReadable: true,
            historyTop: {
              path: String.raw`D:\ROMs\Arcade\mslug.zip`,
              label: "Metal Slug - Super Vehicle-001",
              corePath: String.raw`C:\RetroArch\cores\fbneo_libretro.dll`,
            },
          },
        }),
        context,
      ),
    ).toMatchObject({
      state: "content",
      content: {
        value: "arcade|mslug",
        display: "Metal Slug - Super Vehicle-001",
        searchHint: "Metal Slug - Super Vehicle-001",
        detectionSource: "launch_arguments",
      },
    });
  });

  it("excludes RetroArch and other emulator binaries from native library import candidates", () => {
    const candidates = importExeCandidates(
      [
        {
          fileName: "retroarch.exe",
          relativePath: "retroarch.exe",
          depth: 0,
          sizeBytes: 12_000_000,
        },
        {
          fileName: "retroarch_debug.exe",
          relativePath: "retroarch_debug.exe",
          depth: 0,
          sizeBytes: 12_000_000,
        },
        {
          fileName: "Hades.exe",
          relativePath: "x64/Hades.exe",
          depth: 1,
          sizeBytes: 5_000_000,
        },
      ],
      [],
      "Hades",
    );
    expect(candidates.map((item) => item.fileName)).toEqual(["Hades.exe"]);
  });
});
