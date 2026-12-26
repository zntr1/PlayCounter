import { describe, expect, it } from "vitest";
import {
  coreSlug,
  parseRetroArchArgs,
  readRetroArchWindowTitle,
  retroarchAdapter,
  splitRetroArchArchivePath,
} from "@playcounter/core/emulators/retroarch";
import { importExeCandidates } from "@playcounter/core/library/exeCandidates";
import type {
  RawEmulatorSignals,
  RetroArchHistoryEntry,
  RetroArchState,
} from "@playcounter/core/emulators/types";

const context = {
  denylist: new Set<string>(),
  privateTokens: ["philip"],
};
const STARTED = 1_700_000_000;

type Setup = {
  /** Loaded core, e.g. `snes9x`; null: none. Undefined: not readable. */
  core?: string | null;
  /** Path of the newest history entry, or the whole entry. */
  history?: string | RetroArchHistoryEntry;
  /** Core of that entry, the loaded one by default. */
  historyCore?: string;
  title?: string | null;
  args?: string[];
  openFiles?: string[];
  workingDirectory?: string;
  state?: Partial<RetroArchState>;
  startedAtUnix?: number;
};

const dll = (core: string) => `C:\\RetroArch\\cores\\${core}_libretro.dll`;

function read({ core, history, historyCore, title, args, ...rest }: Setup) {
  const recorded = historyCore ?? core;
  const signals: RawEmulatorSignals = {
    emulatorId: "retroarch",
    exeName: "retroarch.exe",
    exePath: String.raw`C:\RetroArch\retroarch.exe`,
    pid: 4242,
    startedAtUnix: rest.startedAtUnix ?? STARTED,
    args: args ?? [],
    windowTitle:
      title === undefined ? (core ? `RetroArch ${core} 1.0` : null) : title,
    openFiles: rest.openFiles,
    workingDirectory: rest.workingDirectory,
    retroarch: {
      loadedCore: core ? `${core}_libretro.dll` : null,
      modulesReadable: core !== undefined,
      historyTop:
        typeof history === "string"
          ? { path: history, corePath: recorded && dll(recorded) }
          : history,
      ...rest.state,
    },
  };
  return retroarchAdapter.read(signals, context);
}

function content(setup: Setup) {
  const reading = read(setup);
  return reading.state === "content" ? reading.content : reading;
}

const value = (setup: Setup) => {
  const signal = content(setup);
  return "value" in signal ? signal.value : signal.state;
};

const NOTHING = { state: "unidentified", reason: "no-signal" };
const launch = (core: string, path: string) => ["-L", dll(core), path];

describe("when RetroArch runs a game", () => {
  it("is idle without a core, whatever history and arguments say", () => {
    expect(
      read({
        core: null,
        title: "RetroArch",
        historyCore: "snes9x",
        history: String.raw`D:\ROMs\smw.sfc`,
        args: launch("snes9x", String.raw`D:\ROMs\smw.sfc`),
      }),
    ).toEqual({ state: "idle" });
  });

  it("is idle while a game loads: the history still names the last one", () => {
    const loading: Setup = {
      core: "snes9x",
      history: String.raw`D:\ROMs\Last Game.sfc`,
      args: launch("snes9x", String.raw`D:\ROMs\New Game.zip`),
    };
    for (const title of ["RetroArch", "RetroArch || FPS: 60.0"]) {
      expect(read({ ...loading, title })).toEqual({ state: "idle" });
    }
    // Exclusive fullscreen can leave no readable title.
    expect(value({ ...loading, title: null })).toBe("snes|new game");
    expect(value({ ...loading, title: "RetroArch Snes9x 1.63 af870e0" })).toBe(
      "snes|new game",
    );
  });

  it("reads the title when the core cannot be seen", () => {
    for (const title of [
      null,
      "",
      "RetroArch",
      "RetroArch 1.19.1",
      "RetroArch 1.20.0 || FPS: 60.0",
      "RetroArch | FPS: 59.9",
    ]) {
      expect(read({ title }), String(title)).toEqual({ state: "idle" });
    }
    expect(read({ title: "Something else" })).toEqual({
      state: "unidentified",
      reason: "title-not-parsable",
    });
    expect(
      content({
        title: "RetroArch Beetle PSX HW 0.9.44.1 || FPS: 60.0",
        historyCore: "mednafen_psx_hw",
        history: String.raw`D:\ROMs\Metal Gear Solid (USA) (Disc 1).chd`,
      }),
    ).toMatchObject({
      value: "ps1|metal gear solid (usa)",
      detectionSource: "recent_file",
    });
  });

  it("is idle in media players and tools", () => {
    for (const core of ["ffmpeg", "mpv", "imageviewer", "gme", "radio"]) {
      expect(read({ core }), core).toEqual({ state: "idle" });
    }
    for (const name of [
      "Video Processor",
      "PocketCDG",
      "RemoteJoy",
      "WindowCast",
      "FFmpeg",
      "image display",
    ]) {
      expect(
        read({
          title: `RetroArch ${name} 1.0`,
          historyCore: "snes9x",
          history: String.raw`D:\ROMs\smw.sfc`,
        }),
        name,
      ).toEqual({ state: "idle" });
    }
  });

  it("knows cores that are a game themselves", () => {
    for (const setup of [
      { core: "2048" },
      { title: "RetroArch 2048 v1.0 39333f7" },
    ]) {
      expect(content(setup)).toMatchObject({
        value: "builtin|2048",
        display: "2048",
        searchHint: "2048",
        shareable: true,
        shareableSearchHint: true,
      });
    }
    // Its level file is not another game.
    expect(
      value({ core: "dinothawr", history: String.raw`D:\dino\levels.game` }),
    ).toBe("builtin|dinothawr");
  });
});

describe("one identity per game", () => {
  it("keeps the same name on two consoles apart", () => {
    expect(
      value({ core: "snes9x", history: String.raw`D:\SNES\Aladdin (USA).sfc` }),
    ).toBe("snes|aladdin (usa)");
    expect(
      value({
        core: "genesis_plus_gx",
        history: String.raw`D:\MD\Aladdin (USA).md`,
      }),
    ).toBe("md|aladdin (usa)");
  });

  it("stays when the core changes", () => {
    const history = String.raw`D:\ROMs\Super Mario World (USA).sfc`;
    for (const core of [
      "snes9x",
      "bsnes",
      "mednafen_supafaust",
      "mesen-s",
      "mesen2",
      "bsnes-jg",
    ]) {
      expect(value({ core, history }), core).toBe(
        "snes|super mario world (usa)",
      );
    }
  });

  it("stays for every disc and disc format of a game", () => {
    for (const file of [
      "Final Fantasy VII (USA) (Disc 1).chd",
      "Final Fantasy VII (USA) (Disc 2).chd",
      "Final Fantasy VII (USA) (Disc 1 of 3).cue",
      "Final Fantasy VII (USA) [CD2].pbp",
      "Final Fantasy VII (USA).m3u",
    ]) {
      expect(
        value({ core: "swanstation", history: `D:\\PS1\\${file}` }),
        file,
      ).toBe("ps1|final fantasy vii (usa)");
    }
    expect(
      value({
        core: "vice_x64sc",
        history: String.raw`D:\C64\Maniac Mansion (Disk 1 Side B).g64`,
      }),
    ).toBe("c64|maniac mansion");
  });

  it("stays whether the game is packed or not", () => {
    const expected = "snes|super metroid (japan, usa)";
    for (const history of [
      String.raw`D:\SNES\Super Metroid (Japan, USA).sfc`,
      String.raw`D:\SNES\Super Metroid (Japan, USA).sfc.gz`,
      String.raw`D:\SNES\pack.zip#Super Metroid (Japan, USA).sfc`,
      String.raw`D:\SNES\pack.7z#roms/Super Metroid (Japan, USA).sfc`,
      {
        path: String.raw`D:\SNES\pack.zip`,
        innerNames: ["Super Metroid (Japan, USA).sfc"],
      },
    ]) {
      expect(value({ core: "snes9x", history })).toBe(expected);
    }
    // Started from the command line, the history names the zip only.
    expect(
      content({
        core: "mgba",
        args: launch("mgba", String.raw`D:\ROMs\zelda.zip`),
        history: {
          path: String.raw`D:\ROMs\zelda.zip`,
          innerNames: ["Zelda - Link's Awakening DX (USA).gbc"],
          corePath: dll("mgba"),
        },
      }),
    ).toMatchObject({
      value: "gb|zelda - link's awakening dx (usa)",
      shareable: true,
      detectionSource: "launch_arguments",
    });
  });

  it("comes from the file in a zip that the core can play", () => {
    const packed = (core: string, ...innerNames: string[]) => {
      const path = String.raw`D:\ROMs\My pack.zip`;
      const fromHistory = content({
        core,
        history: { path, innerNames, corePath: dll(core) },
      });
      // Started with the zip, before the history or without one.
      const fromStart = content({
        core,
        args: launch(core, path),
        state: { launchZips: { [path]: innerNames }, historyDisabled: true },
      });
      expect(fromStart).toEqual({
        ...fromHistory,
        detectionSource: "launch_arguments",
      });
      return "value" in fromHistory
        ? [fromHistory.value, fromHistory.shareable]
        : fromHistory;
    };
    expect(packed("mgba", "ZipFixture.gba", "README.md")).toEqual([
      "gba|zipfixture",
      true,
    ]);
    expect(packed("mgba", "Tetris DX.gbc", "patch.bin", "info.txt")).toEqual([
      "gb|tetris dx",
      true,
    ]);
    expect(packed("genesis_plus_gx", "Sonic.md", "info.txt")).toEqual([
      "md|sonic",
      true,
    ]);
    // Several could be it: the player says which, nothing is asked online.
    for (const [core, value, ...files] of [
      [
        "genesis_plus_gx",
        "core-genesis_plus_gx|my pack",
        "Sonic.bin",
        "Manual.md",
      ],
      [
        "genesis_plus_gx",
        "core-genesis_plus_gx|my pack",
        "Sonic.gen",
        "README.md",
      ],
      ["snes9x", "snes|my pack", "Kirby.sfc", "Contra.sfc"],
    ]) {
      expect(packed(core, ...files), files.join()).toEqual([value, false]);
    }
    // Only the names of the zip that was started: an option's value is no game.
    for (const [args, expected] of [
      [["-v", "--nick", "Pack.zip", "-L", dll("mgba"), "First.gba"], "first"],
      [["Pack.zip", "-v", "-L", dll("mgba")], "inside"],
      [["-v", "-L", dll("mgba"), '"Pack.zip"'], "inside"],
    ] as const) {
      expect(
        content({
          core: "mgba",
          args: [...args],
          state: {
            launchZips: { "Pack.zip": ["Inside.gba"] },
            historyDisabled: true,
          },
        }),
      ).toMatchObject({ value: `gba|${expected}`, shareable: true });
    }
    // A name of its own beats all of that.
    expect(
      content({
        core: "snes9x",
        args: launch("snes9x", String.raw`D:\ROMs\My pack.zip#Contra.sfc`),
        history: {
          path: String.raw`D:\ROMs\My pack.zip`,
          innerNames: ["Kirby.sfc", "Contra.sfc"],
          corePath: dll("snes9x"),
        },
        state: { historyMtimeUnix: STARTED + 60 },
      }),
    ).toMatchObject({ value: "snes|contra", shareable: true });
  });

  it("takes the archive itself for arcade and DOS games", () => {
    expect(
      value({
        core: "fbneo",
        history: {
          path: String.raw`D:\Arcade\mslug.zip`,
          innerNames: ["201-p1.bin"],
        },
      }),
    ).toBe("arcade|mslug");
    expect(
      value({
        core: "dosbox_core",
        history: String.raw`D:\DOS\Commander Keen.zip#KEEN1.EXE`,
      }),
    ).toBe("dos|commander keen");
    expect(
      value({ core: "flycast", history: String.raw`D:\Naomi\ikaruga.zip` }),
    ).toBe("arcade|ikaruga");
  });

  it("splits a path only right after an archive's ending", () => {
    expect(
      splitRetroArchArchivePath(String.raw`D:\SNES\pack.zip#Game.sfc`),
    ).toEqual({
      outerPath: String.raw`D:\SNES\pack.zip`,
      innerName: "Game.sfc",
    });
    expect(
      value({ core: "snes9x", history: String.raw`D:\SNES\Game #2 (USA).sfc` }),
    ).toBe("snes|game #2 (usa)");
  });

  it("names a game by its folder when the file's name says nothing", () => {
    for (const [core, history, expected] of [
      ["flycast", String.raw`D:\GDI\Crazy Taxi\disc.gdi`, "dc|crazy taxi"],
      [
        "easyrpg",
        String.raw`D:\RPG\Yume Nikki\RPG_RT.ldb`,
        "easyrpg|yume nikki",
      ],
      ["easyrpg", String.raw`D:\RPG\Ib.zip#RPG_RT.ldb`, "easyrpg|ib"],
      ["tyrquake", String.raw`D:\Games\Quake\id1\pak0.pak`, "quake|quake"],
      ["dosbox_pure", String.raw`D:\DOS\Lemmings\START.BAT`, "dos|lemmings"],
    ] as const) {
      expect(content({ core, history }), history).toMatchObject({
        value: expected,
      });
    }
    // A folder's name is the player's own.
    expect(
      content({ core: "flycast", history: String.raw`D:\Crazy Taxi\disc.gdi` }),
    ).toMatchObject({ shareable: false });
  });

  it("does not take a folder of many games for one", () => {
    for (const [core, history] of [
      ["flycast", String.raw`D:\ROMs\Dreamcast\disc.gdi`],
      ["swanstation", String.raw`D:\PlayStation\Track 01.bin`],
      ["dosbox_pure", String.raw`D:\Games\dos\START.BAT`],
      ["dosbox_pure", String.raw`D:\Games\START.BAT`],
      ["dosbox_pure", String.raw`C:\Users\me\Downloads\START.BAT`],
      ["snes9x", String.raw`D:\Hacks\game.sfc`],
    ] as const) {
      expect(read({ core, history }), history).toEqual(NOTHING);
    }
  });

  it("rejects BIOS files, but no game that only sounds like one", () => {
    for (const [core, file] of [
      ["snes9x", "bios.bin"],
      ["snes9x", "-test.sfc"],
      ["snes9x", "DETECT.sfc"],
      ["puae", "kick34005.A500"],
      ["puae", "Kickstart v1.3 rev 34.5.rom"],
      ["fbneo", "neogeo.zip"],
      ["mgba", "gba_bios.zip#gba.bin"],
    ] as const) {
      expect(read({ core, history: `D:\\ROMs\\${file}` }), file).toEqual(
        NOTHING,
      );
    }
    expect(
      value({ core: "fmsx", history: String.raw`D:\MSX\Kick It!.rom` }),
    ).toBe("msx|kick it!");
    expect(
      value({ core: "puae", history: String.raw`D:\A\Kick Off 2.adf` }),
    ).toBe("amiga|kick off 2");
  });
});

describe("which source names the game", () => {
  const first = String.raw`D:\ROMs\Super Mario World (USA).sfc`;
  const second = String.raw`D:\ROMs\Chrono Trigger (USA).sfc`;

  it("follows the player to the next game in the same window", () => {
    const setup = (historyMtimeUnix?: number): Setup => ({
      core: "snes9x",
      args: launch("snes9x", first),
      history: second,
      state: { historyMtimeUnix },
    });
    expect(content(setup(STARTED + 60))).toMatchObject({
      value: "snes|chrono trigger (usa)",
      detectionSource: "recent_file",
    });
    // Written before this start: the last session's game.
    for (const mtime of [STARTED - 60, STARTED, undefined]) {
      expect(content(setup(mtime))).toMatchObject({
        value: "snes|super mario world (usa)",
        detectionSource: "launch_arguments",
      });
    }
    // Without a start time nothing says the entry is newer.
    expect(value({ ...setup(STARTED), startedAtUnix: 0 })).toBe(
      "snes|super mario world (usa)",
    );
  });

  it("ignores the arguments once another core runs", () => {
    expect(
      value({
        core: "mgba",
        args: launch("snes9x", first),
        history: String.raw`D:\ROMs\Metroid Fusion.gba`,
      }),
    ).toBe("gba|metroid fusion");
  });

  it("does not trust the history of another core", () => {
    expect(
      read({ core: "dolphin", historyCore: "snes9x", history: first }),
    ).toEqual(NOTHING);
    expect(
      read({
        title: "RetroArch SomeOtherCore 1.0",
        history: {
          path: first,
          corePath: dll("snes9x"),
          coreName: "Nintendo - SNES / SFC (Snes9x)",
        },
      }),
    ).toEqual(NOTHING);
  });

  it("takes another core's entry only when this one plays the file too", () => {
    const named = (title: string, entryCore: string, path: string) =>
      value({
        title: `RetroArch ${title}`,
        history: {
          path,
          corePath: dll(entryCore),
          coreName: "Nintendo (Mine)",
        },
      });
    // Both play the Super Nintendo, only one the Game Boy.
    expect(
      named("Snes9x 1.62.3", "mesen2", String.raw`D:\ROMs\Mystery.sfc`),
    ).toBe("snes|mystery");
    expect(
      named("Snes9x 1.62.3", "snes9x2010", String.raw`D:\ROMs\Mystery.bin`),
    ).toBe("snes|mystery");
    for (const file of [
      "Mystery.gbc",
      "Mystery.bin",
      "Mystery.zip",
      "Mystery.zip#Mystery.gbc",
    ]) {
      expect(named("Snes9x 1.62.3", "mesen2", `D:\\ROMs\\${file}`), file).toBe(
        "unidentified",
      );
    }
  });

  it("accepts an unlisted core the history knows by name", () => {
    expect(
      value({
        title: "RetroArch CustomSwanBuild 1.0",
        history: {
          path: String.raw`D:\ROMs\Metal Gear Solid.chd`,
          corePath: dll("swanstation"),
          coreName: "DETECT",
        },
      }),
    ).toBe("ps1|metal gear solid");
    expect(
      value({
        title: "RetroArch MyCore 2.1.0 abc1234",
        history: {
          path: String.raw`D:\ROMs\Tempest 2000.j64`,
          corePath: dll("virtualjaguar"),
          coreName: "Atari - Jaguar (MyCore)",
        },
      }),
    ).toBe("jaguar|tempest 2000");
  });

  it("does not take the other window's game when two share a history", () => {
    const shared = { historyShared: true, historyMtimeUnix: STARTED + 60 };
    expect(read({ core: "snes9x", history: second, state: shared })).toEqual(
      NOTHING,
    );
    expect(
      value({
        core: "snes9x",
        args: launch("snes9x", first),
        history: second,
        state: shared,
      }),
    ).toBe("snes|super mario world (usa)");
    expect(
      value({
        core: "swanstation",
        history: String.raw`D:\PS1\Tekken 3 (USA).chd`,
        openFiles: [String.raw`D:\PS1\Ridge Racer (USA).chd`],
        state: shared,
      }),
    ).toBe("ps1|ridge racer (usa)");
  });

  it("does not take two files of one name for the same archive", () => {
    expect(
      value({
        core: "snes9x",
        args: launch("snes9x", String.raw`D:\Hacks\game1.zip`),
        history: {
          path: String.raw`E:\Other\game1.zip`,
          innerNames: ["Zelda.sfc"],
          corePath: dll("snes9x"),
        },
      }),
    ).toBe("snes|game1");
    // The same one, written relative to the folder it was started in.
    expect(
      value({
        core: "snes9x",
        args: launch("snes9x", String.raw`..\ROMs\.\game1.zip`),
        workingDirectory: String.raw`D:\RetroArch`,
        history: {
          path: String.raw`D:/ROMs/game1.zip`,
          innerNames: ["Zelda.sfc"],
          corePath: dll("snes9x"),
        },
      }),
    ).toBe("snes|zelda");
  });

  it("follows an open disc to the next game when the history is off", () => {
    const open = (started: string, ...openFiles: string[]) =>
      value({
        core: "swanstation",
        args: launch("swanstation", `D:\\PS1\\${started}`),
        openFiles: openFiles.map((file) => `D:\\PS1\\${file}`),
        state: { historyDisabled: true },
      });
    expect(open("Kirby.chd", "Contra.chd")).toBe("ps1|contra");
    expect(open("Kirby.chd", "Kirby.chd")).toBe("ps1|kirby");
    expect(open("Kirby.chd")).toBe("ps1|kirby");
    expect(open("Kirby (Disc 1).chd", "Kirby (Disc 2).chd")).toBe("ps1|kirby");
    // Both still open: nothing says which one runs.
    expect(open("Kirby.chd", "Kirby.chd", "Contra.chd")).toBe("ps1|kirby");
    // These name a game made of other files.
    expect(open("Kirby.m3u", "Contra.chd")).toBe("ps1|kirby");
    expect(open("Kirby.cue", "Contra.bin")).toBe("ps1|kirby");
  });

  it("reads an open disc when the history is off", () => {
    const openFiles = [
      String.raw`C:\Users\philip\AppData\Local\NVIDIA\GLCache\abc.bin`,
      String.raw`D:\BIOS\scph5501.bin`,
      String.raw`D:\Emulation\System\PS1\Final Fantasy VII (USA) (Track 01).bin`,
    ];
    const state = { historyDisabled: true };
    expect(content({ core: "swanstation", openFiles, state })).toMatchObject({
      value: "ps1|final fantasy vii (usa)",
      detectionSource: "open_file_handle",
      shareable: true,
    });
    expect(
      value({
        core: "genesis_plus_gx",
        openFiles: [String.raw`D:\ROMs\Sonic CD (USA).bin`],
        state,
      }),
    ).toBe("segacd|sonic cd (usa)");
    // Two different discs, and a core that streams none.
    expect(
      read({
        core: "swanstation",
        openFiles: [String.raw`D:\A game.chd`, String.raw`D:\B game.chd`],
        state,
      }),
    ).toEqual(NOTHING);
    expect(
      read({
        core: "fbneo",
        openFiles: [String.raw`D:\Arcade\kinst\kinst.chd`],
        state,
      }),
    ).toEqual(NOTHING);
  });
});

describe("what may leave this PC", () => {
  it("shares a known game file of a known console", () => {
    expect(
      content({
        core: "fbneo",
        history: String.raw`D:\Arcade\1942.zip`,
      }),
    ).toMatchObject({ value: "arcade|1942", shareable: true });
  });

  it("keeps everything else here", () => {
    for (const [core, file] of [
      ["snes9x", `${"a".repeat(110)}.sfc`],
      ["snes9x", "Philip's Hack (USA).sfc"],
      ["snes9x", "letter to mum.docx"],
      ["snes9x", "(Hack).sfc"],
      ["myowncore", "Some Game.sfc"],
      ["mgba", "Some Game.7z"],
    ] as const) {
      expect(
        content({ core, history: `D:\\ROMs\\${file}` }),
        file,
      ).toMatchObject({ kind: "rom", shareable: false });
    }
  });

  it("keeps two cores it does not know apart, from each other and from a console", () => {
    const values = [
      "superbooster-special-edition1",
      "superbooster-special-edition2",
      "snes",
      "snes9x",
    ].map((core) =>
      value({ core, history: String.raw`D:\ROMs\Some Game.sfc` }),
    );
    expect(new Set(values).size).toBe(4);
    expect(values[3]).toBe("snes|some game");
  });

  it("shows a name with a colon or a slash, but no path", () => {
    const shown = (label: string) => {
      const signal = content({
        core: "fbneo",
        history: {
          path: String.raw`D:\Arcade\mslug.zip`,
          label,
          corePath: dll("fbneo"),
        },
      });
      return (
        "display" in signal && [
          signal.display,
          signal.searchHint,
          signal.shareableSearchHint,
        ]
      );
    };
    for (const label of [
      "Metal Slug: Super Vehicle-001",
      "Fate/unlimited codes",
    ]) {
      expect(shown(label)).toEqual([label, label, false]);
    }
    for (const label of [
      String.raw`D:\Arcade\Metal Slug.zip`,
      "D:/Arcade/Metal Slug.zip",
      "/home/me/Metal Slug.zip",
      ": /",
    ]) {
      expect(shown(label)).toEqual(["mslug", "mslug", false]);
    }
  });

  it("shows a playlist's own name but never sends it", () => {
    expect(
      content({
        core: "fbneo",
        args: launch("fbneo", String.raw`D:\Arcade\mslug.zip`),
        history: {
          path: String.raw`D:\Arcade\mslug.zip`,
          label: "Metal Slug - Super Vehicle-001 (World)",
          corePath: dll("fbneo"),
        },
      }),
    ).toMatchObject({
      value: "arcade|mslug",
      display: "Metal Slug - Super Vehicle-001 (World)",
      searchHint: "Metal Slug - Super Vehicle-001",
      shareableSearchHint: false,
      detectionSource: "launch_arguments",
    });
  });

  it("leaves hardware tags out of local searches", () => {
    expect(
      content({
        core: "gambatte",
        history:
          "D:/ROMs/Pokemon - Gold Version (USA, Europe) (SGB Enhanced) (GB Compatible).gbc",
      }),
    ).toMatchObject({ searchHint: "Pokemon - Gold Version" });
  });

  it("keeps edition tags in local searches and every tag in the ROM key", () => {
    expect(
      content({
        core: "snes9x",
        history: "D:/ROMs/Chrono Trigger (Fan Translation) (USA) [!].sfc",
      }),
    ).toMatchObject({
      value: "snes|chrono trigger (fan translation) (usa) [!]",
      display: "Chrono Trigger (Fan Translation) (USA) [!]",
      searchHint: "Chrono Trigger (Fan Translation)",
      shareableSearchHint: false,
    });
  });
});

describe("RetroArch's arguments", () => {
  const core = String.raw`C:\RetroArch\cores\snes9x_libretro.dll`;
  const rom = String.raw`D:\ROMs\smw.sfc`;
  const nothing = { corePath: null, contentPath: null };

  it("finds core and game between other options", () => {
    for (const args of [
      ["-L", core, rom],
      [`-L${core}`, rom],
      ["-fL", core, rom],
      ["-v", rom, "-L", core],
      ["-L", core, "-H", rom],
      ["-L", core, "--", rom],
      ["--libretro", core, "--fullscreen", rom],
      [`--libretro=${core}`, "--verbose", rom],
      [
        "-c",
        String.raw`D:\my.cfg`,
        "--appendconfig=a.cfg|b.cfg",
        "-L",
        core,
        rom,
      ],
      ["-C", "netplay.example.com", "-L", core, rom],
      ["--size", "640x480", "-d", "1:5", "-L", core, rom],
      ["-L", `"${core}"`, `"${rom}"`],
    ]) {
      expect(parseRetroArchArgs(args), args.join(" ")).toEqual({
        corePath: core,
        contentPath: rom,
      });
    }
  });

  it("takes nothing when an option is unknown, cut off or opens the menu", () => {
    for (const args of [
      ["-L", core, "--brand-new", rom],
      ["-L", core, "-Z", rom],
      ["-L", core, rom, "--config"],
      [rom, "-L"],
      ["-L", core, "--menu", rom],
      ["-L", core, "--subsystem", "sgb", rom, "b.gb"],
    ]) {
      expect(parseRetroArchArgs(args), args.join(" ")).toEqual(nothing);
    }
  });

  it("reads a core's name from any spelling", () => {
    for (const raw of [core, "snes9x_libretro", "SNES9X_libretro.DLL"]) {
      expect(coreSlug(raw)).toBe("snes9x");
    }
    expect(coreSlug("DETECT")).toBeNull();
    expect(coreSlug(null)).toBeNull();
  });
});

it("reads the core from the title without the frame rate", () => {
  expect(
    readRetroArchWindowTitle("RetroArch Snes9x 1.63 af870e0 || FPS: 60.0"),
  ).toEqual({ state: "core", core: "snes9x", name: "Snes9x 1.63 af870e0" });
});

it("excludes RetroArch from native library import candidates", () => {
  const candidates = importExeCandidates(
    [
      ["retroarch.exe", "retroarch.exe", 0],
      ["retroarch_debug.exe", "retroarch_debug.exe", 0],
      ["Hades.exe", "x64/Hades.exe", 1],
    ].map(([fileName, relativePath, depth]) => ({
      fileName: String(fileName),
      relativePath: String(relativePath),
      depth: Number(depth),
      sizeBytes: 12_000_000,
    })),
    [],
    "Hades",
  );
  expect(candidates.map((item) => item.fileName)).toEqual(["Hades.exe"]);
});
