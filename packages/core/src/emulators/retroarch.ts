import { stripEmulatorTags } from "@playcounter/shared";
import {
  GENERIC_FOLDER_DENYLIST,
  GENERIC_IDENTITY_DENYLIST,
  basename,
  isNonGameCachePath,
  isShareableToken,
  normalizeEmulatorName,
  stripQuotes,
} from "./signals";
import {
  CONTENTLESS_GAME_CORES,
  NON_GAME_CORES,
  coreFromTitle,
  isConsoleName,
  keepsGamesInFolders,
  packedGame,
  playsFileOf,
  playsWholeArchives,
  resolveRetroArchSystem,
  retroArchSystemLabel,
  splitContentExtension,
  streamsDiscs,
} from "./retroarchSystems";
import type {
  EmulatorAdapter,
  EmulatorContentSignal,
  EmulatorDetectionSource,
  EmulatorReadContext,
  EmulatorReading,
  RetroArchHistoryEntry,
} from "./types";
import { getT } from "../text";

const t = getT("emulators");

const MAX_LOCAL_VALUE_LENGTH = 240;
const MAX_SHAREABLE_VALUE_LENGTH = 96;

const ARCHIVE_DELIM_RE = /^(.*?\.(?:zip|7z|apk))#(.+)$/i;
const TRACK_TAG_RE = /\(track\s*\d+\)/i;
const DISC_TAG_RE =
  /\s*[([](?:track|dis[ck]|cd|side|tape)\s*(?:\d+|[a-d])(?:\s*(?:of|\/)\s*\d+)?(?:\s*side\s*[a-d\d])?[)\]]/gi;

/** Files named alike in many games. */
const GENERIC_FILE_RE =
  /^(?:(?:track|dis[ck]|cd|side|tape|rom|image)[ ._-]*(?:\d+|[a-d])?|gd[a-z]-?\d{4}[a-z]?|pak\d+|dosbox[\w-]*|autoexec|rpg_rt|vswap)$/;
/** The data folder inside an engine's game folder. */
const ENGINE_DATA_FOLDER_RE = /^(?:id1|baseq[23]|base)$/;

const NON_GAME_FOLDER_RE =
  /(?:^|[\\/])(?:bios|savestates|memcards|shaders|shadercache)(?:[\\/]|$)/i;
const BIOS_FILENAME_RE =
  /^(?:scph[-_ ]?\d|ps[x12]?[-_ ]?bios|bios(?:[._ -]|$)|bios[79](?:[._ -]|$)|sega_cd|sega_101\.bin$|mpr-17933\.bin$|eu_mcd1|us_scd1|jp_mcd1|panafz10\.bin$|goldstar\.bin$|saturn_bios|dc_boot|dc_flash|syscard|gba_bios|gb_bios|gbc_bios|nds_bios|firmware|disksys\.rom$|kick(?:start|rom)?(?:[ ._-]*(?:v?\d.*|rom))?\.(?:rom|a\d+)$|neogeo\.zip$|pgm\.zip$|qsound\.zip$)/i;

const cleanText = (text: string) =>
  normalizeEmulatorName(text)
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .replace(/\s+/g, " ")
    .trim();

/** `C:\RetroArch\cores\snes9x_libretro.dll` → `snes9x`. */
export function coreSlug(raw: string | null | undefined): string | null {
  const slug = basename(raw ?? "")
    .trim()
    .toLowerCase()
    .replace(/_libretro(?:\.(?:dll|so|dylib))?$/, "");
  return slug && slug !== "detect" ? slug : null;
}

/**
 * Splits `pack.zip#Game.sfc` the way RetroArch does: only at a `#` right after
 * an archive's ending, so `Game #2 (USA).sfc` stays whole.
 */
export function splitRetroArchArchivePath(raw: string): {
  outerPath: string;
  innerName: string | null;
} {
  const path = stripQuotes(raw).trim();
  const match = ARCHIVE_DELIM_RE.exec(path);
  return match
    ? { outerPath: match[1], innerName: basename(match[2]) || null }
    : { outerPath: path, innerName: null };
}

function gameName(fileName: string) {
  const { stem, extension, known } = splitContentExtension(cleanText(fileName));
  return {
    name: stem.replace(DISC_TAG_RE, "").replace(/\s+/g, " ").trim(),
    extension,
    known,
  };
}

function isUsableName(name: string, context: EmulatorReadContext) {
  const lower = name.toLowerCase();
  return (
    lower.length >= 2 &&
    !lower.startsWith("-") &&
    !/[:\\/]/.test(lower) &&
    /[\p{L}\p{N}]/u.test(lower) &&
    lower !== "detect" &&
    !GENERIC_FILE_RE.test(lower) &&
    !GENERIC_IDENTITY_DENYLIST.has(lower) &&
    !context.denylist.has(lower)
  );
}

/** `Quake` for `D:\Games\Quake\id1\pak0.pak`. */
function gameFolder(filePath: string, context: EmulatorReadContext) {
  const folders = filePath
    .split(/[\\/]/)
    .slice(0, -1)
    .filter((part) => part && !/^[a-z]:$/i.test(part))
    .map(cleanText);
  if (ENGINE_DATA_FOLDER_RE.test(folders.at(-1)?.toLowerCase() ?? "")) {
    folders.pop();
  }
  const folder = folders.at(-1);
  return folder &&
    isUsableName(folder, context) &&
    !GENERIC_FOLDER_DENYLIST.has(folder.toLowerCase()) &&
    !isConsoleName(folder)
    ? folder.replace(DISC_TAG_RE, "").trim()
    : null;
}

/** The player can name a playlist entry anything: shown, never sent. Unlike a
 *  file's name it can hold a colon or a slash; a path is no name. */
function cleanLabel(
  label: string | null | undefined,
  context: EmulatorReadContext,
) {
  const text = cleanText(label ?? "");
  return text.length <= 160 &&
    !/^(?:[a-z]:)?\//i.test(text) &&
    isUsableName(text.replace(/[:/]/g, " ").trim(), context)
    ? text
    : null;
}

type ContentFile = {
  core: string | null;
  path: string;
  /** The files in the archive, when `path` does not name one. */
  innerNames?: readonly string[];
  label?: string | null;
};

function identify(
  file: ContentFile,
  detectionSource: EmulatorDetectionSource,
  context: EmulatorReadContext,
): EmulatorContentSignal | null {
  const { outerPath, innerName } = splitRetroArchArchivePath(file.path);
  const outerName = basename(outerPath);
  const innerNames = playsWholeArchives(file.core)
    ? []
    : innerName
      ? [innerName]
      : (file.innerNames ?? []);
  const packed = packedGame(file.core, innerNames);
  // Several files could be the game: the archive's name is only a guess.
  const isGuess = !packed && innerNames.length > 0;
  const fileName = packed ?? outerName;
  if (
    !outerName ||
    isNonGameCachePath(outerPath) ||
    NON_GAME_FOLDER_RE.test(outerPath) ||
    BIOS_FILENAME_RE.test(outerName) ||
    BIOS_FILENAME_RE.test(fileName)
  ) {
    return null;
  }

  const { extension, known, name: ownName } = gameName(fileName);
  const { system, certain } = resolveRetroArchSystem(file.core, extension, {
    // Cartridges are read once: a file still open is a disc's.
    discTrack:
      extension === "bin" &&
      (detectionSource === "open_file_handle" || TRACK_TAG_RE.test(fileName)),
  });
  let name: string | null = ownName;
  let fromFolder = false;
  if (!isUsableName(name, context)) {
    name = packed ? gameName(outerName).name : null;
    if (name && !isUsableName(name, context)) name = null;
    if (!name && keepsGamesInFolders(system)) {
      name = gameFolder(outerPath, context);
      fromFolder = true;
    }
  }
  if (!name) return null;

  const value = `${system}|${name.toLowerCase()}`;
  if (value.length > MAX_LOCAL_VALUE_LENGTH) return null;
  const display = cleanLabel(file.label, context) ?? name;
  return {
    kind: "rom",
    value,
    display,
    trust: "recognized",
    shareable:
      certain &&
      known &&
      !isGuess &&
      !fromFolder &&
      value.length <= MAX_SHAREABLE_VALUE_LENGTH &&
      /^[\p{L}\p{N}]/u.test(name) &&
      isShareableToken({
        value,
        kind: "rom",
        trust: "recognized",
        privateTokens: context.privateTokens,
      }),
    volatile: true,
    detectionSource,
    searchHint: stripEmulatorTags(display) || display,
    shareableSearchHint: false,
  };
}

/** From RetroArch's own option table (1.9 to 1.22). */
const SHORT_VALUE_FLAGS = "sSAUNdepPRMCTFLrc";
const SHORT_FLAGS = "hfvVDH";
const LONG_VALUE_FLAGS = new Set(
  (
    "appendconfig bps bsvplay bsvrecord check-frames command config connect " +
    "device dualanalog entryslot ips libretro log-file max-frames " +
    "max-frames-ss-path mitm-session nick nodevice play-replay port record " +
    "record-replay recordconfig save savestate scan set-shader size " +
    "sram-mode subsystem ups xdelta"
  ).split(" "),
);
const LONG_FLAGS = new Set(
  (
    "accessibility detach eof-exit features fullscreen help host " +
    "load-menu-on-error max-frames-ss menu no-patch verbose version"
  ).split(" "),
);

/**
 * The core and game RetroArch was started with. Nothing when an option is not
 * known: what follows it could be its value instead of the game.
 */
export function parseRetroArchArgs(args: readonly string[]): {
  corePath: string | null;
  contentPath: string | null;
} {
  const nothing = { corePath: null, contentPath: null };
  let corePath: string | null = null;
  const files: string[] = [];
  const values = args.map((arg) => stripQuotes(arg).trim());

  for (let index = 0; index < values.length; index += 1) {
    const arg = values[index];
    if (arg === "--") {
      files.push(...values.slice(index + 1));
      break;
    }
    if (arg.startsWith("--")) {
      const [name] = arg.slice(2).split("=", 1);
      if (LONG_FLAGS.has(name)) {
        // The menu opens instead of the game.
        if (name === "menu") return nothing;
        continue;
      }
      if (!LONG_VALUE_FLAGS.has(name)) return nothing;
      const joined = arg.length > name.length + 2;
      const value = joined
        ? stripQuotes(arg.slice(name.length + 3))
        : values[(index += 1)];
      // A subsystem takes several files, none of which is the game alone.
      if (value === undefined || name === "subsystem") return nothing;
      if (name === "libretro") corePath = value;
      continue;
    }
    if (!arg.startsWith("-") || arg === "-") {
      if (arg) files.push(arg);
      continue;
    }
    for (let at = 1; at < arg.length; at += 1) {
      const flag = arg[at];
      if (SHORT_FLAGS.includes(flag)) continue;
      if (!SHORT_VALUE_FLAGS.includes(flag)) return nothing;
      const value = arg.slice(at + 1) || values[(index += 1)];
      if (value === undefined) return nothing;
      if (flag === "L") corePath = stripQuotes(value);
      break;
    }
  }
  return { corePath, contentPath: files[0] ?? null };
}

/** For comparing two spellings of one path. */
function comparablePath(path: string, workingDirectory?: string | null) {
  const isAbsolute = /^(?:[a-z]:)?[\\/]/i.test(path);
  const full =
    isAbsolute || !workingDirectory ? path : `${workingDirectory}\\${path}`;
  const parts: string[] = [];
  for (const part of full.toLowerCase().split(/[\\/]+/)) {
    if (part === "..") parts.pop();
    else if (part !== ".") parts.push(part);
  }
  return parts.join("\\");
}

function isSameFile(
  launched: string,
  recorded: string,
  workingDirectory?: string | null,
) {
  const left = splitRetroArchArchivePath(launched);
  const right = splitRetroArchArchivePath(recorded);
  return (
    comparablePath(left.outerPath, workingDirectory) ===
      comparablePath(right.outerPath) &&
    (!left.innerName || !right.innerName || left.innerName === right.innerName)
  );
}

/** An image that is a whole disc, unlike a list of discs or tracks. */
const WHOLE_DISC_RE = /\.(?:chd|iso|cso|ciso|pbp|rvz|gcz|wia|wbfs)$/i;

type TitleReading =
  | { state: "idle" }
  | { state: "core"; core: string | null; name: string }
  | { state: "unparseable" };

/** "RetroArch Snes9x 1.63 af870e0 || FPS: 60.0" while a core runs, only
 *  "RetroArch" in the menu and while a game loads. */
export function readRetroArchWindowTitle(
  windowTitle: string | null | undefined,
): TitleReading {
  const title = (windowTitle ?? "").replace(/\s*\|.*$/, "").trim();
  if (!title || /^RetroArch(?:\s+v?\d+(?:\.\d+)+\S*)?$/i.test(title)) {
    return { state: "idle" };
  }
  const name = /^RetroArch\s+(.+)$/i.exec(title)?.[1];
  return name
    ? { state: "core", core: coreFromTitle(name), name }
    : { state: "unparseable" };
}

/** "Nintendo - SNES / SFC (Snes9x)" names the core of "Snes9x 1.63". */
function isNamedInTitle(title: string, coreName: string) {
  const letters = (text: string) =>
    text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  const name = letters(/\(([^()]+)\)\s*$/.exec(coreName)?.[1] ?? coreName);
  return name.length > 0 && letters(title).startsWith(name);
}

/** History from another core is about an earlier game. */
function isFromCore(
  entry: RetroArchHistoryEntry,
  core: string | null,
  title: string | null,
) {
  const recorded = coreSlug(entry.corePath);
  if (!recorded || core === recorded) return true;
  if (title === null) return false;
  const coreName = entry.coreName?.trim() ?? "";
  const isNamed = coreName !== "" && coreName.toLowerCase() !== "detect";
  if (isNamed && isNamedInTitle(title, coreName)) return true;
  if (core === null) return !isNamed;
  const { outerPath, innerName } = splitRetroArchArchivePath(entry.path);
  return playsFileOf(
    core,
    recorded,
    innerName ?? packedGame(recorded, entry.innerNames ?? []) ?? outerPath,
  );
}

export const retroarchAdapter: EmulatorAdapter = {
  id: "retroarch",
  label: "RetroArch",
  platformLabel: "RetroArch",
  get subtitle() {
    return t("Multi-system games, matches, and emulator playtime");
  },
  systemLabel: retroArchSystemLabel,
  get unidentifiedHint() {
    return t(
      "RetroArch's history tells PlayCounter the game. If it is off, turn it on in RetroArch under Settings > Playlists > History.",
    );
  },
  exeNames: ["retroarch.exe", "retroarch_debug.exe", "retroarch_angle.exe"],
  read(signals, context): EmulatorReading {
    const state = signals.retroarch;
    const title = readRetroArchWindowTitle(signals.windowTitle);
    let core: string | null;
    let titleName: string | null = null;
    if (state?.modulesReadable) {
      if (!state.loadedCore) return { state: "idle" };
      // No core in the title yet: the game is loading, and the history still
      // names the one before.
      if (signals.windowTitle?.trim() && title.state === "idle") {
        return { state: "idle" };
      }
      core = coreSlug(state.loadedCore);
    } else {
      if (title.state === "idle") return { state: "idle" };
      if (title.state === "unparseable") {
        return { state: "unidentified", reason: "title-not-parsable" };
      }
      core = title.core;
      titleName = title.name;
    }

    if (core && NON_GAME_CORES.has(core)) return { state: "idle" };
    const builtIn = core && CONTENTLESS_GAME_CORES.get(core);
    if (builtIn) {
      return {
        state: "content",
        content: {
          kind: "rom",
          value: `builtin|${core}`,
          display: builtIn,
          trust: "recognized",
          shareable: true,
          volatile: true,
          detectionSource: "window_title",
          searchHint: builtIn,
          shareableSearchHint: true,
        },
      };
    }

    const entry =
      state?.historyTop &&
      !state.historyDisabled &&
      isFromCore(state.historyTop, core, titleName)
        ? state.historyTop
        : null;
    const recent =
      entry &&
      identify(
        { ...entry, core: core ?? coreSlug(entry.corePath) },
        "recent_file",
        context,
      );
    // Two running copies write one history: the entry can be the other's.
    const isOwnHistory = state?.historyShared !== true;
    /** The one game whose disc is open. */
    const openDisc = () => {
      const discs = streamsDiscs(core)
        ? (signals.openFiles ?? []).flatMap(
            (path) =>
              identify({ core, path }, "open_file_handle", context) ?? [],
          )
        : [];
      return new Set(discs.map((disc) => disc.value)).size === 1
        ? discs[0]
        : null;
    };

    const launch = parseRetroArchArgs(signals.args);
    const launchCore = coreSlug(launch.corePath);
    const launched =
      launch.contentPath && (!launchCore || !core || launchCore === core)
        ? identify(
            {
              core: core ?? launchCore,
              path: launch.contentPath,
              innerNames: state?.launchZips?.[launch.contentPath],
            },
            "launch_arguments",
            context,
          )
        : null;
    if (launched) {
      const isSameGame =
        entry &&
        recent &&
        (launched.value === recent.value ||
          isSameFile(
            launch.contentPath!,
            entry.path,
            signals.workingDirectory,
          ));
      if (isSameGame) {
        // The history can name the archive only, the start its file as well.
        const isMoreExact =
          launched.value !== recent.value &&
          splitRetroArchArchivePath(launch.contentPath!).innerName !== null;
        return {
          state: "content",
          content: isMoreExact
            ? launched
            : { ...recent, detectionSource: "launch_arguments" },
        };
      }
      // Written after the start: the player opened another game since.
      const hasMovedOn =
        recent &&
        isOwnHistory &&
        signals.startedAtUnix > 0 &&
        (state?.historyMtimeUnix ?? 0) > signals.startedAtUnix;
      if (!hasMovedOn) {
        // Without a history, only the disc tells that another game was opened.
        const disc = WHOLE_DISC_RE.test(launch.contentPath!) && openDisc();
        return { state: "content", content: disc || launched };
      }
    }

    if (recent && isOwnHistory) return { state: "content", content: recent };

    const disc = openDisc();
    if (disc) {
      const label = recent?.value === disc.value ? recent.display : null;
      return {
        state: "content",
        content: label ? { ...disc, display: label } : disc,
      };
    }

    return { state: "unidentified", reason: "no-signal" };
  },
};
