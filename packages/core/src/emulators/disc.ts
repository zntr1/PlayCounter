import { getT } from "../text";
import { fileTarget, romFiles, romSignal, romValue } from "./rom";
import type {
  EmulatorAdapter,
  EmulatorLaunchDiscovery,
  RawEmulatorSignals,
} from "./types";

const t = getT("emulators");

// xemu's title is just its version. Only a mounted DVD is evidence of a game:
// -dvd_path survives ejects and later disc changes, and a VM can run the
// dashboard or a game from its hard drive without a DVD.
const xbox = romFiles(["iso", "xiso"], (name) => name.replace(/\.xiso$/i, ""));

function mountedDvd({ openFiles }: RawEmulatorSignals) {
  const discs = openFiles?.filter(xbox.valid);
  return discs?.length === 1 ? fileTarget(discs[0], "open_file_handle") : null;
}

export const xemuAdapter: EmulatorAdapter = {
  id: "xemu",
  label: "xemu",
  platformLabel: "Xbox",
  get subtitle() {
    return t("Xbox games, mappings, and emulator playtime");
  },
  exeNames: ["xemu.exe"],
  launch: xbox.launch(mountedDvd),
  read(signals, context) {
    const disc = mountedDvd(signals);
    if (!disc && signals.openFiles?.length === 0) return { state: "idle" };
    const content =
      disc && romSignal(xbox.stem(disc.target.filePath), context, disc.source);
    return content
      ? { state: "content", content }
      : { state: "unidentified", reason: "no-signal" };
  },
};

function discName(name: string) {
  return name.replace(/\s*\((?:disc|disk) \d+(?: of \d+)?\)/gi, "").trim();
}

const dreamcast = romFiles(["gdi", "cdi", "chd", "cue"], discName);

function flycastTitle(title: string | null) {
  const trimmed = title?.trim();
  if (!trimmed || /^Flycast(?: - Dreamcast BIOS)?$/i.test(trimmed)) return null;
  const name = /^Flycast - (.+)$/i.exec(trimmed)?.[1]?.trim();
  if (!name || /^(?:mouse capture|Multiboard Slave\b.*)$/i.test(name))
    return "";
  return discName(name);
}

function flycastDisc(
  signals: RawEmulatorSignals,
): EmulatorLaunchDiscovery | null {
  const name = flycastTitle(signals.windowTitle);
  if (name === null && signals.windowTitle?.trim()) return null;
  const discs = signals.openFiles?.filter(dreamcast.valid) ?? [];
  if (discs.length > 1) return null;
  if (discs.length === 1) return fileTarget(discs[0], "open_file_handle");

  // Flycast closes a GDI/CUE descriptor after opening the individual tracks.
  // Never identify a game from a generic track01.bin, or reuse the original
  // command line after a different game has replaced it.
  const path = dreamcast.positional(signals.args);
  const value = name && romValue(name);
  return path && value && dreamcast.value(path) === value
    ? fileTarget(path, "launch_arguments")
    : null;
}

export const flycastAdapter: EmulatorAdapter = {
  id: "flycast",
  label: "Flycast",
  platformLabel: "Dreamcast",
  get subtitle() {
    return t("Dreamcast games, mappings, and emulator playtime");
  },
  exeNames: ["flycast.exe"],
  launch: dreamcast.launch(flycastDisc),
  read(signals, context) {
    const name = flycastTitle(signals.windowTitle);
    const disc = flycastDisc(signals);
    if (!disc && name === null) return { state: "idle" };
    // The title can be overridden in Flycast's settings. Never send a bare
    // caption to the server or treat it as a verified disc name.
    const content = disc
      ? romSignal(dreamcast.stem(disc.target.filePath), context, disc.source)
      : name && romSignal(name, context, "window_title", "weak");
    return content
      ? { state: "content", content }
      : { state: "unidentified", reason: "no-signal" };
  },
};
