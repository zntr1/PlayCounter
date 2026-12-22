import { getT } from "../text";
import { fileTarget, romFiles, romSignal, romValue } from "./rom";
import type { EmulatorAdapter } from "./types";

const t = getT("emulators");

// All three load the cartridge into memory. The current window title follows
// in-app ROM changes, whereas the process arguments describe only the first ROM.
function cartridge(
  extensions: string[],
  readTitle: (title: string) => string | null,
): Pick<EmulatorAdapter, "read" | "launch"> {
  const files = romFiles(extensions);
  return {
    read({ windowTitle }, context) {
      const title = windowTitle?.trim();
      if (!title) return { state: "idle" };
      const name = readTitle(title);
      if (name === null) return { state: "idle" };
      const content = name && romSignal(name, context, "window_title");
      return content
        ? { state: "content", content }
        : { state: "unidentified", reason: "title-not-parsable" };
    },
    launch: files.launch(({ args, windowTitle }) => {
      const path = files.positional(args);
      const name = readTitle(windowTitle?.trim() ?? "");
      const value = name && romValue(name);
      return path && value && files.value(path) === value
        ? fileTarget(path, "launch_arguments")
        : null;
    }),
  };
}

// MainWindow.cpp uses the ROM database's Good Name, including region tags.
export const project64Adapter: EmulatorAdapter = {
  id: "project64",
  label: "Project64",
  platformLabel: "Nintendo 64",
  get subtitle() {
    return t("Nintendo 64 games, mappings, and emulator playtime");
  },
  exeNames: ["project64.exe"],
  ...cartridge(["z64", "n64", "v64", "rom", "zip", "7z"], (title) =>
    /^Project64(?:\s+(?:Dev-|v)?\d[\w.+-]*)?$/i.test(title)
      ? null
      : (/^(.+) - Project64 (?:Dev-|v)?\d[\w.+-]*$/i.exec(title)?.[1]?.trim() ??
        ""),
  ),
};

// S9xRestoreWindowTitle in win32/wsnes9x.cpp uses the ROM filename stem.
export const snes9xAdapter: EmulatorAdapter = {
  id: "snes9x",
  label: "Snes9x",
  platformLabel: "SNES",
  get subtitle() {
    return t("SNES games, mappings, and emulator playtime");
  },
  exeNames: [
    "snes9x.exe",
    "snes9x-x64.exe",
    "snes9x-debug.exe",
    "snes9x-debug-x64.exe",
  ],
  ...cartridge(
    ["sfc", "smc", "fig", "swc", "bs", "st", "zip", "gz", "jma", "msu1"],
    (title) =>
      /^Snes9x(?:\s+v?\d[\w.+-]*)?$/i.test(title)
        ? null
        : (/^(.+) - Snes9x v?\d[\w.+-]*$/i.exec(title)?.[1]?.trim() ?? ""),
  ),
};

// MainWindowViewModel.UpdateWindowTitle optionally includes the renderer
// size, localized scale and filter. None of those belong to the game name.
export const mesenAdapter: EmulatorAdapter = {
  id: "mesen",
  label: "Mesen",
  platformLabel: "Mesen",
  get subtitle() {
    return t("Mesen games, mappings, and emulator playtime");
  },
  exeNames: ["mesen.exe"],
  ...cartridge(
    [
      "nes",
      "fds",
      "qd",
      "unif",
      "unf",
      "sfc",
      "smc",
      "fig",
      "bs",
      "st",
      "gb",
      "gbc",
      "gbx",
      "gba",
      "pce",
      "sgx",
      "cue",
      "sms",
      "gg",
      "sg",
      "col",
      "ws",
      "wsc",
      "zip",
      "7z",
    ],
    (title) => {
      if (/^Mesen$/i.test(title)) return null;
      const name = /^Mesen - (.+)$/i.exec(title)?.[1];
      return (
        name?.replace(/ - \d+x\d+ \(\d+(?:[.,]\d+)?x, .+\)$/i, "").trim() ?? ""
      );
    },
  ),
};
