import {
  basename,
  namedTitleIdSignal,
  namesAgree,
  stripQuotes,
} from "./signals";
import type {
  EmulatorAdapter,
  EmulatorDetectionSource,
  EmulatorLaunchDiscovery,
  EmulatorReadContext,
  RawEmulatorSignals,
} from "./types";
import { getT } from "../i18n";

const t = getT("emulators");

const SERIAL = /^[A-Z]{4}\d{5}$/i;
const PATH_SERIAL = /(?:^|[^A-Z0-9])([A-Z]{4}\d{5})(?![0-9])/gi;
// CLI11 options in src/main.cpp that take a value.
const VALUE_OPTIONS = new Set([
  "-p",
  "--patch",
  "-f",
  "--fullscreen",
  "--override-root",
  "--wait-for-pid",
  "--add-game-folder",
  "--set-addon-folder",
  "--mount",
  "-e",
  "--env",
]);
// "shadPS4 v<ver>[ <branch> <desc>] | <id> - <TITLE> <<APP_VER>>"; forks write
// "shadPS4 <remote>/v<ver>".
const GAME_TITLE = /^shadPS4 .*? \| ([A-Z]{4}\d{5}) - (.*) <[^<>]*>$/i;

type Shadps4Title = { idle: true } | { serial: string; name: string };

export function isShadps4ContentFile(fileName: string) {
  return /^eboot\.bin$/i.test(fileName) || /\.(?:elf|zar)$/i.test(fileName);
}

/**
 * src/emulator.cpp sets the game window's title once, when the game starts:
 * "shadPS4 v0.12.5 | CUSA00900 - Bloodborne™ <01.09>". The id is the serial
 * from param.sfo's CONTENT_ID (TITLE_ID without one); a raw homebrew ELF has
 * none. Big Picture is "shadPS4 Big Picture Mode"; old builds with the Qt GUI
 * in the exe show "shadPS4 v<ver>" without a game.
 */
export function readShadps4Title(title: string | null): Shadps4Title | null {
  const trimmed = title?.trim() ?? "";
  const game = GAME_TITLE.exec(trimmed);
  if (game) return { serial: game[1].toLowerCase(), name: game[2].trim() };
  return /^shadPS4 \S/i.test(trimmed) && !trimmed.includes(" | ")
    ? { idle: true }
    : null;
}

function pathSerial(path: string) {
  const matches = [...stripQuotes(path).matchAll(PATH_SERIAL)];
  return matches.at(-1)?.[1].toLowerCase() ?? null;
}

/** eboot.bin sits in the game's folder; a .zar archive is the game itself. */
function pathGameName(path: string) {
  const parts = stripQuotes(path).split(/[\\/]/).filter(Boolean);
  if (/\.zar$/i.test(parts.at(-1) ?? "")) return parts.at(-1) ?? "";
  parts.pop();
  return parts.at(-1) ?? "";
}

function pathMatches(path: string, serial: string, name: string) {
  const fromPath = pathSerial(path);
  return fromPath ? fromPath === serial : namesAgree(name, pathGameName(path));
}

function gameArgument(args: string[]) {
  let path: string | null = null;
  for (let index = 0; index < args.length; index += 1) {
    const arg = stripQuotes(args[index]);
    const lower = arg.toLowerCase();
    // Everything after "--" goes to the game.
    if (arg === "--") break;
    if (lower === "-g" || lower === "--game") {
      path = stripQuotes(args[index + 1] ?? "");
      index += 1;
    } else if (VALUE_OPTIONS.has(lower)) {
      index += 1;
    } else if (!arg.startsWith("-") && path === null) {
      path = arg;
    }
  }
  return path && isShadps4ContentFile(basename(path)) ? path : null;
}

/** A start-up file counts only while the game window shows the same game. */
export function discoverShadps4LaunchTarget(
  signals: Pick<RawEmulatorSignals, "args" | "windowTitle">,
): EmulatorLaunchDiscovery | null {
  const filePath = gameArgument(signals.args);
  const title = readShadps4Title(signals.windowTitle);
  if (!filePath || !title || "idle" in title) return null;
  return pathMatches(filePath, title.serial, title.name)
    ? { target: { kind: "file", filePath }, source: "launch_arguments" }
    : null;
}

function serialSignal(
  serial: string,
  name: string,
  context: EmulatorReadContext,
  detectionSource: EmulatorDetectionSource,
) {
  return namedTitleIdSignal({
    titleId: serial,
    name: name || serial.toUpperCase(),
    local: false,
    privateTokens: context.privateTokens,
    detectionSource,
  });
}

export const shadps4Adapter: EmulatorAdapter = {
  id: "shadps4",
  label: "shadPS4",
  platformLabel: "PlayStation 4",
  // A getter, so the text follows the current language.
  get subtitle() {
    return t("PlayStation 4 games, mappings, and emulator playtime");
  },
  exeNames: ["shadps4.exe"],
  launch: {
    targetKinds: ["file"],
    fileExtensions: ["bin", "elf", "zar"],
    isValidContentFile: isShadps4ContentFile,
    // Only a path with a serial names the game; "eboot.bin" alone does not.
    identifyTarget: (target, context) => {
      const serial = pathSerial(target.filePath);
      return serial && SERIAL.test(serial)
        ? serialSignal(serial, "", context, "launch_arguments")
        : null;
    },
    discoverTarget: discoverShadps4LaunchTarget,
    validateTargetForMapping: (mapping, target) => {
      if (!isShadps4ContentFile(basename(target.filePath))) {
        return { valid: false, reason: "unsupported-content-file" };
      }
      return pathMatches(target.filePath, mapping.contentValue, mapping.display)
        ? { valid: true, association: "proven" }
        : { valid: true, association: "requires_confirmation" };
    },
  },
  read(signals, context) {
    if (!signals.windowTitle?.trim()) return { state: "idle" };
    const title = readShadps4Title(signals.windowTitle);
    if (!title) return { state: "unidentified", reason: "title-not-parsable" };
    if ("idle" in title) return { state: "idle" };
    return {
      state: "content",
      content: serialSignal(title.serial, title.name, context, "window_title"),
    };
  },
};
