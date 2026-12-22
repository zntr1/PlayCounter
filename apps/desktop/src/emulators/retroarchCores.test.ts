import { describe, expect, it } from "vitest";
import {
  CONTENTLESS_GAME_CORES,
  NON_GAME_CORES,
  coreFromTitle,
  playsFileOf,
  resolveRetroArchSystem,
  retroArchSystemLabel,
  splitContentExtension,
} from "@playcounter/core/emulators/retroarchSystems";
// Every core on buildbot.libretro.com for Windows with its name and the file
// endings from libretro-core-info, read on 2026-12-22.
import libretroCores from "./fixtures/libretroCores.json";

const cores = Object.entries(libretroCores).map(
  ([core, [name, extensions]]) => [core.toLowerCase(), [name, extensions]],
) as [string, [string, string]][];
const gameCores = cores.filter(
  ([core]) => !NON_GAME_CORES.has(core) && !CONTENTLESS_GAME_CORES.has(core),
);

/** Sound, pictures, notes and the parts of a game that never start it. */
const NOT_A_GAME_FILE = new Set(
  (
    "txt wav mp3 flac ogg jpg jpeg png bmp obj mtl dll so ogv dat ay gym kss " +
    "nsfe sap spc vgm vgz hes gbs game desktop yaml sec sto info ins int map " +
    "lua psf dump gz zst z zar xml json ini cfg dir folder"
  ).split(" "),
);

describe("RetroArch core table", () => {
  it("knows every official core", () => {
    expect(
      gameCores
        .map(([core]) => core)
        .filter((core) => !resolveRetroArchSystem(core, "").certain),
    ).toEqual([]);
  });

  it("knows every ending a core opens as a game", () => {
    const unknown = gameCores.flatMap(([core, [, extensions]]) =>
      extensions
        .split(" ")
        .filter(
          (extension) =>
            // DICE's endings are the chips on one board ("k1"), not a format.
            core !== "dice" &&
            /[a-z]/.test(extension) &&
            !NOT_A_GAME_FILE.has(extension) &&
            !/^sp\d*$/.test(extension) &&
            !splitContentExtension(`Game.${extension}`).known,
        )
        .map((extension) => `${core}: ${extension}`),
    );
    expect(unknown).toEqual([]);
  });

  it("finds every core by the name it puts in the window title", () => {
    const wrong = cores.flatMap(([core, [name, extensions]]) => {
      if (!name) return [];
      const found = coreFromTitle(`${name} 1.2.3 af870e0`);
      const fits =
        found === core ||
        (found !== null &&
          extensions
            .split(" ")
            .every((it) => playsFileOf(found, core, `Game.${it}`))) ||
        (NON_GAME_CORES.has(core) && NON_GAME_CORES.has(found ?? ""));
      return fits ? [] : [`${core} ("${name}") → ${found}`];
    });
    expect(wrong).toEqual([]);
  });

  it("reads real window titles without the version", () => {
    for (const [title, core] of [
      ["FCEUmm (SVN) fb919fb", "fceumm"],
      ["bsnes 115", "bsnes"],
      ["2048 v1.0 39333f7", "2048"],
      ["mGBA 0.11-199-0756cfb", "mgba"],
      ["SwanStation 1.0.0 c79458a", "swanstation"],
      ["Gambatte v0.5.0-netlink c0d68b5", "gambatte"],
      ["Genesis Plus GX v1.7.4 51348f6", "genesis_plus_gx"],
      ["Genesis Plus GX Wide v1.7.4 51348f6", "genesis_plus_gx_wide"],
      ["Snes9x 1.63 af870e0", "snes9x"],
      ["Snes9x 2010 v1.52.4 d8b10c4", "snes9x2010"],
      ["Mesen-S 0.4.0", "mesen-s"],
      ["Mesen 0.9.9", "mesen"],
      ["MesenCE 2.2.1", "mesen2"],
      ["image display v0.1", "imageviewer"],
      ["SomeOtherCore 1.0", null],
    ] as const) {
      expect(coreFromTitle(title), title).toBe(core);
    }
  });

  it("does not take a property of every object for a core", () => {
    for (const name of ["constructor", "tostring", "__proto__"]) {
      expect(resolveRetroArchSystem(name, "sfc").certain).toBe(false);
      expect(coreFromTitle(name)).toBe(null);
      expect(retroArchSystemLabel(`${name}|a`)).toBeUndefined();
    }
  });

  it("tells the consoles of one core apart by the file", () => {
    const cases: Record<string, Record<string, string>> = {
      genesis_plus_gx: {
        md: "md",
        bin: "md",
        sms: "sms",
        gg: "gg",
        sg: "sg1000",
        chd: "segacd",
        cue: "segacd",
        m3u: "segacd",
      },
      picodrive: { "32x": "32x", smd: "md", gg: "gg", cue: "segacd" },
      mgba: { gba: "gba", gb: "gb", gbc: "gb", sgb: "gb" },
      mesen: { nes: "nes", fds: "nes" },
      mesen2: {
        nes: "nes",
        sfc: "snes",
        gb: "gb",
        gba: "gba",
        pce: "pce",
        cue: "pce",
        sms: "sms",
        ws: "ws",
      },
      bsnes: { sfc: "snes", gb: "gb" },
      noods: { nds: "nds", gba: "gba" },
      bluemsx: { rom: "msx", dsk: "msx", col: "coleco", sg: "sg1000" },
      atari800: { a52: "atari5200", bin: "atari5200", atr: "atari8bit" },
      flycast: {
        gdi: "dc",
        chd: "dc",
        zip: "arcade",
        lst: "arcade",
        bin: "arcade",
      },
      geolith: { neo: "arcade", cue: "neogeocd" },
      neocd: { cue: "neogeocd" },
      dolphin: { rvz: "gcwii", iso: "gcwii" },
      ares: { z64: "n64", ngp: "ngp" },
    };
    for (const [core, files] of Object.entries(cases)) {
      for (const [extension, system] of Object.entries(files)) {
        expect(
          resolveRetroArchSystem(core, extension),
          `${core} ${extension}`,
        ).toEqual({ system, certain: true });
      }
    }
    expect(
      resolveRetroArchSystem("genesis_plus_gx", "bin", { discTrack: true })
        .system,
    ).toBe("segacd");
  });

  it("does not guess the console of an archive it cannot look into", () => {
    expect(resolveRetroArchSystem("mgba", "7z")).toEqual({
      system: "core-mgba",
      certain: false,
    });
    expect(resolveRetroArchSystem("snes9x", "7z")).toEqual({
      system: "snes",
      certain: true,
    });
  });

  it("names the console of a game", () => {
    expect(retroArchSystemLabel("snes|chrono trigger (usa)")).toBe(
      "Super Nintendo",
    );
    expect(retroArchSystemLabel("builtin|2048")).toBeUndefined();
  });
});
