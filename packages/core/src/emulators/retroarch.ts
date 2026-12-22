import {
  GENERIC_IDENTITY_DENYLIST,
  basename,
  isNonGameCachePath,
  isShareableHint,
  isShareableToken,
  normalizeEmulatorName,
  stripQuotes,
} from "./signals";
import type {
  EmulatorAdapter,
  EmulatorContentSignal,
  EmulatorDetectionSource,
  EmulatorReadContext,
  EmulatorReading,
  RawEmulatorSignals,
  RetroArchHistoryEntry,
} from "./types";
import { getT } from "../text";

const t = getT("emulators");

const MAX_LOCAL_CONTENT_VALUE_LENGTH = 240;
const MAX_SHAREABLE_CONTENT_VALUE_LENGTH = 96;

/** Non-game / media / utility cores that should never be tracked as games. */
const NON_GAME_CORES = new Set([
  "ffmpeg",
  "mpv",
  "imageviewer",
  "pocketcdg",
  "video_processor",
  "remotejoy",
  "windowcast",
]);

/** Cores that are standalone games and require no external ROM file. */
const CONTENTLESS_GAME_CORES: Readonly<Record<string, string>> = {
  "2048": "2048",
  dinothawr: "Dinothawr",
  mrboom: "Mr.Boom",
  craft: "Craft",
  xrick: "XRick",
};

/** Single-system Libretro core slugs mapped directly to canonical system buckets. */
const SINGLE_SYSTEM_CORES: Readonly<Record<string, string>> = {
  // NES / Famicom / FDS
  fceumm: "nes",
  nestopia: "nes",
  quicknes: "nes",
  // SNES / Super Famicom
  snes9x: "snes",
  snes9x_current: "snes",
  snes9x2010: "snes",
  snes9x2005: "snes",
  snes9x2005_plus: "snes",
  snes9x2002: "snes",
  bsnes: "snes",
  bsnes_cplusplus98: "snes",
  bsnes_hd_beta: "snes",
  bsnes2014_accuracy: "snes",
  bsnes2014_balanced: "snes",
  bsnes2014_performance: "snes",
  bsnes_mercury_accuracy: "snes",
  bsnes_mercury_balanced: "snes",
  bsnes_mercury_performance: "snes",
  "mesen-s": "snes",
  mesen_s: "snes",
  mednafen_supafaust: "snes",
  faust: "snes",
  // Nintendo 64
  mupen64plus_next: "n64",
  mupen64plus_next_gles2: "n64",
  mupen64plus_next_gles3: "n64",
  parallel_n64: "n64",
  // Game Boy / Game Boy Color
  gambatte: "gb",
  sameboy: "gb",
  tgbdual: "gb",
  gearboy: "gb",
  // Game Boy Advance
  gpsp: "gba",
  mednafen_gba: "gba",
  // Nintendo DS / DSi
  melonds: "nds",
  melondsds: "nds",
  desmume: "nds",
  desmume2015: "nds",
  noods: "nds",
  // Nintendo 3DS
  citra: "3ds",
  citra2018: "3ds",
  azahar: "3ds",
  panda3ds: "3ds",
  // GameCube / Wii
  dolphin: "gcwii",
  // Virtual Boy
  mednafen_vb: "vb",
  // PlayStation 1
  swanstation: "ps1",
  mednafen_psx: "ps1",
  mednafen_psx_hw: "ps1",
  pcsx_rearmed: "ps1",
  duckstation: "ps1",
  // PlayStation 2
  pcsx2: "ps2",
  lrps2: "ps2",
  play: "ps2",
  // PlayStation Portable
  ppsspp: "psp",
  // Sega Mega Drive / Genesis
  blastem: "md",
  // Sega Saturn
  mednafen_saturn: "saturn",
  kronos: "saturn",
  yabause: "saturn",
  yabasanshiro: "saturn",
  // Sega Dreamcast
  flycast: "dc",
  reicast: "dc",
  // PC Engine / TurboGrafx-16 / SuperGrafx
  mednafen_pce: "pce",
  mednafen_pce_fast: "pce",
  mednafen_supergrafx: "pce",
  // Neo Geo Pocket / Color
  mednafen_ngp: "ngp",
  race: "ngp",
  // WonderSwan / Color
  mednafen_wswan: "ws",
  // Atari
  stella: "atari2600",
  stella2014: "atari2600",
  a5200: "atari5200",
  atari800: "atari5200",
  prosystem: "atari7800",
  handy: "lynx",
  mednafen_lynx: "lynx",
  virtualjaguar: "jaguar",
  // 3DO
  opera: "3do",
  "4do": "3do",
  // ColecoVision
  gearcoleco: "coleco",
  // Arcade / Neo Geo
  fbneo: "arcade",
  fbalpha2012: "arcade",
  fbalpha2012_cps1: "arcade",
  fbalpha2012_cps2: "arcade",
  fbalpha2012_cps3: "arcade",
  fbalpha2012_neogeo: "arcade",
  mame: "arcade",
  mame2003_plus: "arcade",
  mame2003: "arcade",
  mame2010: "arcade",
  mame2015: "arcade",
  mame2016: "arcade",
  neocd: "arcade",
  geolith: "arcade",
  // DOS / ScummVM / Home computers
  dosbox_pure: "dos",
  dosbox_svn: "dos",
  dosbox_core: "dos",
  scummvm: "scummvm",
  puae: "amiga",
  puae2021: "amiga",
  uae4arm: "amiga",
  vice_x64: "c64",
  vice_x64sc: "c64",
  vice_x128: "c64",
  fmsx: "msx",
};

/** Common RetroArch window-title core names -> canonical core slugs (fallback when modulesReadable === false). */
const TITLE_CORE_DISPLAY_TO_SLUG: Readonly<Record<string, string>> = {
  snes9x: "snes9x",
  "snes9x 2010": "snes9x2010",
  "snes9x 2005": "snes9x2005",
  bsnes: "bsnes",
  "bsnes-hd beta": "bsnes_hd_beta",
  "mesen-s": "mesen-s",
  mesen: "mesen",
  "beetle supafaust": "mednafen_supafaust",
  fceumm: "fceumm",
  "nestopia ue": "nestopia",
  nestopia: "nestopia",
  quicknes: "quicknes",
  "mupen64plus-next": "mupen64plus_next",
  "parallel n64": "parallel_n64",
  gambatte: "gambatte",
  sameboy: "sameboy",
  mgba: "mgba",
  "vba-m": "vbam",
  "vba next": "vba_next",
  gpsp: "gpsp",
  melonds: "melonds",
  "melonds ds": "melondsds",
  desmume: "desmume",
  citra: "citra",
  azahar: "azahar",
  dolphin: "dolphin",
  duckstation: "duckstation",
  swanstation: "swanstation",
  "beetle psx": "mednafen_psx",
  "beetle psx hw": "mednafen_psx_hw",
  "pcsx-rearmed": "pcsx_rearmed",
  pcsx2: "pcsx2",
  lrps2: "lrps2",
  ppsspp: "ppsspp",
  "genesis plus gx": "genesis_plus_gx",
  "genesis plus gx wide": "genesis_plus_gx_wide",
  picodrive: "picodrive",
  blastem: "blastem",
  "beetle saturn": "mednafen_saturn",
  kronos: "kronos",
  flycast: "flycast",
  "beetle pce": "mednafen_pce",
  "beetle pce fast": "mednafen_pce_fast",
  "beetle supergrafx": "mednafen_supergrafx",
  "beetle ngp": "mednafen_ngp",
  "beetle wonderswan": "mednafen_wswan",
  stella: "stella",
  "finalburn neo": "fbneo",
  mame: "mame",
  "mame 2003-plus": "mame2003_plus",
  "dosbox-pure": "dosbox_pure",
  scummvm: "scummvm",
  puae: "puae",
  "2048": "2048",
  dinothawr: "dinothawr",
  "mr.boom": "mrboom",
  ffmpeg: "ffmpeg",
  mpv: "mpv",
  imageviewer: "imageviewer",
  pocketcdg: "pocketcdg",
  "video processor": "video_processor",
  remotejoy: "remotejoy",
  windowcast: "windowcast",
};

/** Single-letter short CLI flags that consume the next argument (case-sensitive). */
const CLI_SHORT_VALUE_FLAGS = new Set([
  "-L",
  "-c",
  "-C",
  "-s",
  "-S",
  "-e",
  "-p",
  "-P",
  "-r",
  "-R",
]);

/** Long CLI flags that consume the next argument as a value (lowercased). */
const CLI_LONG_VALUE_FLAGS = new Set([
  "--libretro",
  "--config",
  "--appendconfig",
  "--subsystem",
  "--save",
  "--savestate",
  "--entryslot",
  "--bsvplay",
  "--play-replay",
  "--bsvrecord",
  "--record-replay",
  "--record",
  "--recordconfig",
  "--log-file",
  "--connect",
  "--port",
  "--nick",
  "--max-frames",
  "--set-shader",
]);

/** Known RetroArch ROM / disc / archive file extensions (stripped when deriving stems). */
const CONTENT_EXTENSION_RE =
  /\.(?:nes|unf|unif|fds|sfc|smc|fig|swc|bs|z64|n64|v64|ndd|gb|gbc|sgb|gba|nds|dsi|ids|srl|3ds|cci|cxi|cia|3dsx|rvz|gcm|gcz|wbfs|wad|wia|ciso|dol|elf|vb|vboy|chd|cue|bin|img|iso|mdf|pbp|cso|m3u|ccd|mds|ecm|md|gen|smd|68k|sms|gg|sg|32x|cdi|gdi|pce|sgx|ngp|ngc|ws|wsc|a26|a52|a78|lnx|j64|jag|col|dosz|exe|com|bat|conf|scummvm|adf|lha|hdf|ipf|whd|d64|t64|prg|crt|mx1|mx2|dsk|rom|zip|7z|apk)$/i;

const ARCHIVE_EXTENSION_RE = /\.(?:zip|7z|apk)$/i;
const ARCHIVE_DELIM_RE = /^(.*?\.(?:zip|7z|apk))#(.+)$/i;
const DISC_OR_TRACK_TAG_RE =
  /\s*\((?:Track|Disc|Disk)\s*\d+(?:\s*of\s*\d+)?\)/gi;
const TRACK_TAG_RE = /\(Track\s*\d+\)/i;

const GLOBAL_NON_GAME_FOLDER_RE =
  /(?:^|[\\/])(?:bios|savestates|memcards|shaders|shadercache)(?:[\\/]|$)/i;

const BIOS_FILENAME_RE =
  /^(?:scph[-_ ]?\d|ps[x12]?[-_ ]?bios|bios(?:[._ -]|$)|bios[79](?:[._ -]|$)|sega_cd|sega_101\.bin$|mpr-17933\.bin$|eu_mcd1|us_scd1|jp_mcd1|panafz10\.bin$|goldstar\.bin$|saturn_bios|dc_boot|dc_flash|syscard|gba_bios|gb_bios|gbc_bios|nds_bios|firmware|disksys\.rom$|kick.*\.rom$|neogeo\.zip$|pgm\.zip$|qsound\.zip$)/i;

/** Normalizes a Libretro core DLL path or slug (e.g. `snes9x_libretro.dll` -> `snes9x`). */
export function coreSlug(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const name = basename(raw).trim().toLowerCase();
  if (!name || name === "detect") return null;
  const slug = name.replace(/_libretro\.(?:dll|so|dylib)$/i, "").trim();
  if (!slug || slug === "detect") return null;
  return slug;
}

/**
 * Splits RetroArch archive inner paths using `path_get_archive_delim` semantics:
 * only splits on `#` immediately following `.zip`, `.7z`, or `.apk` so ordinary
 * ROM filenames containing `#` (e.g. `Game #2 (USA).sfc`) stay intact.
 */
export function splitRetroArchArchivePath(raw: string): {
  outerPath: string;
  innerName: string | null;
} {
  const cleaned = stripQuotes(raw).trim();
  const match = ARCHIVE_DELIM_RE.exec(cleaned);
  if (!match) {
    return { outerPath: cleaned, innerName: null };
  }
  const inner = basename(match[2]);
  return {
    outerPath: match[1],
    innerName: inner || null,
  };
}

function effectiveFileName(raw: string): string {
  const { outerPath, innerName } = splitRetroArchArchivePath(raw);
  return innerName ?? basename(outerPath);
}

function fileExtension(fileName: string): string {
  const dot = fileName.lastIndexOf(".");
  return dot > 0 ? fileName.slice(dot + 1).toLowerCase() : "";
}

function isNonGameFile(raw: string): boolean {
  const cleaned = stripQuotes(raw).trim();
  if (!cleaned) return true;
  const { outerPath, innerName } = splitRetroArchArchivePath(cleaned);
  const name = innerName ?? basename(outerPath);
  if (!name) return true;
  if (/_libretro\.(?:dll|so|dylib)$/i.test(name)) return true;
  if (isNonGameCachePath(outerPath)) return true;
  if (GLOBAL_NON_GAME_FOLDER_RE.test(outerPath)) return true;
  if (BIOS_FILENAME_RE.test(name)) return true;
  if (innerName && BIOS_FILENAME_RE.test(basename(outerPath))) return true;
  return false;
}

/**
 * Deterministic system bucket from Libretro core slug + ROM file extension.
 * Never depends on optional `db_name` so CLI, open handles, and history always
 * produce the same contentKey for the same ROM.
 */
export function resolveRetroArchSystem(
  slug: string | null,
  fileName: string,
): string {
  const ext = fileExtension(fileName);
  if (slug) {
    const direct = SINGLE_SYSTEM_CORES[slug];
    if (direct) return direct;

    if (slug === "genesis_plus_gx" || slug === "genesis_plus_gx_wide") {
      if (ext === "sms") return "sms";
      if (ext === "gg") return "gg";
      if (ext === "sg") return "sg1000";
      if (
        ext === "chd" ||
        ext === "cue" ||
        ext === "iso" ||
        ext === "m3u" ||
        (ext === "bin" && TRACK_TAG_RE.test(fileName))
      ) {
        return "segacd";
      }
      return "md";
    }

    if (slug === "picodrive") {
      if (ext === "32x") return "32x";
      if (ext === "sms") return "sms";
      if (
        ext === "chd" ||
        ext === "cue" ||
        ext === "iso" ||
        ext === "m3u" ||
        (ext === "bin" && TRACK_TAG_RE.test(fileName))
      ) {
        return "segacd";
      }
      return "md";
    }

    if (slug === "mgba" || slug === "vbam" || slug === "vba_next") {
      if (ext === "gb" || ext === "gbc" || ext === "sgb") return "gb";
      return "gba";
    }

    if (slug === "mesen") {
      if (
        ext === "sfc" ||
        ext === "smc" ||
        ext === "fig" ||
        ext === "swc" ||
        ext === "bs"
      ) {
        return "snes";
      }
      if (ext === "gb" || ext === "gbc" || ext === "sgb") return "gb";
      if (ext === "pce" || ext === "sgx") return "pce";
      if (ext === "sms") return "sms";
      if (ext === "gg") return "gg";
      if (ext === "ws" || ext === "wsc") return "ws";
      return "nes";
    }

    if (slug === "gearsystem" || slug === "smsplus") {
      if (ext === "gg") return "gg";
      if (ext === "sg") return "sg1000";
      return "sms";
    }

    if (slug === "bluemsx") {
      if (ext === "col") return "coleco";
      if (ext === "sg") return "sg1000";
      return "msx";
    }

    if (slug === "ares") {
      return bucketFromExtension(ext) ?? "ares";
    }

    const sanitized = slug.replace(/[^a-z0-9_]/g, "").slice(0, 24);
    if (sanitized && /^[a-z0-9]/.test(sanitized)) return sanitized;
  }

  return bucketFromExtension(ext) ?? "generic";
}

function bucketFromExtension(ext: string): string | null {
  switch (ext) {
    case "nes":
    case "unf":
    case "unif":
    case "fds":
      return "nes";
    case "sfc":
    case "smc":
    case "fig":
    case "swc":
    case "bs":
      return "snes";
    case "z64":
    case "n64":
    case "v64":
    case "ndd":
      return "n64";
    case "gb":
    case "gbc":
    case "sgb":
      return "gb";
    case "gba":
      return "gba";
    case "nds":
    case "dsi":
    case "ids":
    case "srl":
      return "nds";
    case "3ds":
    case "cci":
    case "cxi":
    case "cia":
    case "3dsx":
      return "3ds";
    case "rvz":
    case "gcm":
    case "gcz":
    case "wbfs":
    case "wad":
    case "wia":
    case "ciso":
      return "gcwii";
    case "md":
    case "gen":
    case "smd":
    case "68k":
      return "md";
    case "sms":
      return "sms";
    case "gg":
      return "gg";
    case "sg":
      return "sg1000";
    case "32x":
      return "32x";
    case "pce":
    case "sgx":
      return "pce";
    case "ngp":
    case "ngc":
      return "ngp";
    case "ws":
    case "wsc":
      return "ws";
    case "vb":
    case "vboy":
      return "vb";
    case "a26":
      return "atari2600";
    case "a52":
      return "atari5200";
    case "a78":
      return "atari7800";
    case "lnx":
      return "lynx";
    case "j64":
    case "jag":
      return "jaguar";
    case "col":
      return "coleco";
    default:
      return null;
  }
}

function stripExtensionAndDiscTag(fileName: string): string {
  return fileName
    .replace(CONTENT_EXTENSION_RE, "")
    .replace(DISC_OR_TRACK_TAG_RE, "")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeRetroArchStem(
  fileName: string,
  context: EmulatorReadContext,
): string | null {
  const normalized = normalizeEmulatorName(fileName).replace(
    /[\u0000-\u001f\u007f]/g,
    "",
  );
  if (!normalized || /[:\\/]/.test(normalized)) return null;
  const stem = stripExtensionAndDiscTag(normalized).toLowerCase();
  if (
    stem.length < 2 ||
    stem.startsWith("-") ||
    !/[\p{L}\p{N}]/u.test(stem) ||
    stem === "detect" ||
    GENERIC_IDENTITY_DENYLIST.has(stem) ||
    context.denylist.has(stem)
  ) {
    return null;
  }
  return stem;
}

function cleanLabel(
  label: string | null | undefined,
  context: EmulatorReadContext,
): string | null {
  if (!label) return null;
  const cleaned = normalizeEmulatorName(label)
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned || cleaned.length < 2 || cleaned.length > 160) return null;
  if (/[\\/]/.test(cleaned) || /^[a-z]:/i.test(cleaned)) return null;
  const lower = cleaned.toLowerCase();
  if (
    lower === "detect" ||
    GENERIC_IDENTITY_DENYLIST.has(lower) ||
    context.denylist.has(lower)
  ) {
    return null;
  }
  return cleaned;
}

function buildContentSignal(input: {
  slug: string | null;
  rawPath: string;
  label?: string | null;
  detectionSource: EmulatorDetectionSource;
  context: EmulatorReadContext;
}): EmulatorContentSignal | null {
  if (isNonGameFile(input.rawPath)) return null;
  const fileName = effectiveFileName(input.rawPath);
  const stem = normalizeRetroArchStem(fileName, input.context);
  if (!stem) return null;
  const system = resolveRetroArchSystem(input.slug, fileName);
  const value = `${system}|${stem}`;
  if (value.length > MAX_LOCAL_CONTENT_VALUE_LENGTH) return null;

  const shareable =
    value.length <= MAX_SHAREABLE_CONTENT_VALUE_LENGTH &&
    /^[\p{L}\p{N}]/u.test(value) &&
    /^[\p{L}\p{N}]/u.test(stem) &&
    isShareableToken({
      value,
      kind: "rom",
      trust: "recognized",
      privateTokens: input.context.privateTokens,
    });

  const label = cleanLabel(input.label, input.context);
  const displayName = normalizeEmulatorName(fileName)
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim();
  const display = label ?? displayName;
  const rawSearchHint = label ?? stripExtensionAndDiscTag(displayName);
  const searchHint =
    rawSearchHint && rawSearchHint.length >= 2 ? rawSearchHint : undefined;

  return {
    kind: "rom",
    value,
    display,
    trust: "recognized",
    shareable,
    volatile: true,
    detectionSource: input.detectionSource,
    searchHint,
    shareableSearchHint:
      shareable && isShareableHint(searchHint, input.context.privateTokens),
  };
}

/** Parses RetroArch CLI arguments for `-L`/`--libretro` and positional content path. */
export function parseRetroArchArgs(args: readonly string[]): {
  corePath: string | null;
  contentPath: string | null;
} {
  let corePath: string | null = null;
  let contentPath: string | null = null;

  for (let index = 0; index < args.length; index += 1) {
    const raw = stripQuotes(args[index] ?? "").trim();
    if (!raw) continue;
    if (raw === "--") {
      const next = args[index + 1] ? stripQuotes(args[index + 1]).trim() : "";
      if (next && !contentPath) contentPath = next;
      break;
    }
    const lower = raw.toLowerCase();
    if (raw === "-L" || lower === "--libretro") {
      const next = args[index + 1] ? stripQuotes(args[index + 1]).trim() : "";
      if (next) corePath = next;
      index += 1;
      continue;
    }
    if (lower.startsWith("--libretro=")) {
      const value = stripQuotes(raw.slice("--libretro=".length)).trim();
      if (value) corePath = value;
      continue;
    }
    if (raw.startsWith("--")) {
      const eq = raw.indexOf("=");
      if (eq === -1 && CLI_LONG_VALUE_FLAGS.has(lower)) {
        index += 1;
      }
      continue;
    }
    if (raw.startsWith("-")) {
      if (CLI_SHORT_VALUE_FLAGS.has(raw)) {
        index += 1;
      }
      continue;
    }
    if (!contentPath) {
      contentPath = raw;
    }
  }

  return { corePath, contentPath };
}

type TitleCoreResult =
  | { state: "idle" }
  | { state: "core"; slug: string | null; displayName: string }
  | { state: "unparseable" };

/**
 * Fallback active-core check from RetroArch's window title when Win32 module
 * enumeration is unavailable (e.g. elevated process).
 */
export function readRetroArchWindowTitle(
  windowTitle: string | null | undefined,
  historyTop?: RetroArchHistoryEntry | null,
): TitleCoreResult {
  const trimmed = windowTitle?.trim() ?? "";
  if (!trimmed) return { state: "idle" };

  // Strip optional runtime stats appended by gfx/video_driver.c (FPS, memory, driver).
  const withoutStats = trimmed
    .replace(/\s*(?:\|\||\||-\s*FPS[:\s]).*$/i, "")
    .trim();

  if (/^RetroArch(?:\s+v?\d+(?:\.\d+)+(?:[-+._a-z0-9]*)?)?$/i.test(withoutStats)) {
    return { state: "idle" };
  }

  const prefixMatch = /^RetroArch\s+(.+)$/i.exec(withoutStats);
  if (!prefixMatch) {
    return { state: "unparseable" };
  }

  // Strip trailing version / git revision tokens (e.g. "Snes9x 1.62.3 1234abc" -> "Snes9x").
  const coreDisplay = stripTrailingVersionTokens(prefixMatch[1].trim());
  if (!coreDisplay) {
    return { state: "idle" };
  }

  const mapped = TITLE_CORE_DISPLAY_TO_SLUG[coreDisplay.toLowerCase()];
  if (mapped) {
    return { state: "core", slug: mapped, displayName: coreDisplay };
  }

  // Cross-check unknown core display names against historyTop.coreName, e.g.
  // "Nintendo - SNES / SFC (Snes9x)" -> "(Snes9x)".
  if (historyTop?.coreName && historyTop.corePath) {
    const historySlug = coreSlug(historyTop.corePath);
    if (historySlug && titleMatchesHistoryCoreName(coreDisplay, historyTop.coreName)) {
      return { state: "core", slug: historySlug, displayName: coreDisplay };
    }
  }

  return { state: "core", slug: null, displayName: coreDisplay };
}

function stripTrailingVersionTokens(text: string): string {
  const tokens = text.split(/\s+/).filter(Boolean);
  while (tokens.length > 1) {
    const last = tokens[tokens.length - 1];
    if (
      /^v?\d+(?:\.\d+)+(?:[-+._a-z0-9]*)?$/i.test(last) ||
      /^[0-9a-f]{7,40}$/i.test(last) ||
      /^(?:git|nightly|beta|alpha|dev|wip|r\d+)$/i.test(last)
    ) {
      tokens.pop();
    } else {
      break;
    }
  }
  return tokens.join(" ").trim();
}

function titleMatchesHistoryCoreName(
  titleCoreDisplay: string,
  historyCoreName: string,
): boolean {
  const target = titleCoreDisplay.trim().toLowerCase();
  const full = historyCoreName.trim().toLowerCase();
  if (!target || !full) return false;
  if (full === target) return true;
  const parenMatches = [...full.matchAll(/\(([^()]+)\)/g)];
  return parenMatches.some((match) => match[1].trim() === target);
}

function normalizePathForComparison(raw: string): string {
  return stripQuotes(raw).trim().replace(/\//g, "\\").toLowerCase();
}

function sameArchive(cliPath: string, historyOuterPath: string): boolean {
  const cliNorm = normalizePathForComparison(cliPath);
  const outerNorm = normalizePathForComparison(historyOuterPath);
  if (cliNorm === outerNorm) return true;
  const cliBase = basename(cliNorm);
  const outerBase = basename(outerNorm);
  return Boolean(cliBase && outerBase && cliBase === outerBase);
}

function historyCoreAgrees(
  activeSlug: string | null,
  titleDisplayName: string | null,
  historyTop: RetroArchHistoryEntry,
): boolean {
  const historySlug = coreSlug(historyTop.corePath);
  if (activeSlug && historySlug) {
    return activeSlug === historySlug;
  }
  if (!activeSlug && titleDisplayName && historyTop.coreName) {
    const normalizedCoreName = historyTop.coreName.trim().toLowerCase();
    if (normalizedCoreName && normalizedCoreName !== "detect") {
      return titleMatchesHistoryCoreName(titleDisplayName, historyTop.coreName);
    }
  }
  return true;
}

export const retroarchAdapter: EmulatorAdapter = {
  id: "retroarch",
  label: "RetroArch",
  platformLabel: "RetroArch",
  get subtitle() {
    return t("Multi-system games, matches, and emulator playtime");
  },
  exeNames: ["retroarch.exe", "retroarch_debug.exe", "retroarch_angle.exe"],
  read(signals: RawEmulatorSignals, context: EmulatorReadContext): EmulatorReading {
    const ra = signals.retroarch;
    const historyTop = !ra?.historyDisabled ? (ra?.historyTop ?? null) : null;

    // Step 1: Active core gate (Close Content / idle detection).
    let activeSlug: string | null = null;
    let titleDisplayName: string | null = null;
    if (ra?.modulesReadable) {
      if (!ra.loadedCore) {
        return { state: "idle" };
      }
      activeSlug = coreSlug(ra.loadedCore);
    } else {
      const titleState = readRetroArchWindowTitle(
        signals.windowTitle,
        historyTop,
      );
      if (titleState.state === "idle") {
        return { state: "idle" };
      }
      if (titleState.state === "unparseable") {
        return { state: "unidentified", reason: "title-not-parsable" };
      }
      activeSlug = titleState.slug;
      titleDisplayName = titleState.displayName;
    }

    // Step 2: Filter non-game / media / utility cores.
    if (activeSlug && NON_GAME_CORES.has(activeSlug)) {
      return { state: "idle" };
    }

    const usableHistory =
      historyTop &&
      historyTop.path.trim() &&
      historyCoreAgrees(activeSlug, titleDisplayName, historyTop) &&
      !isNonGameFile(historyTop.path)
        ? historyTop
        : null;
    const historyEffectiveSlug =
      activeSlug ?? (usableHistory ? coreSlug(usableHistory.corePath) : null);

    // Priority 1: Open disc handles.
    if (signals.openFiles && signals.openFiles.length > 0) {
      const handleSignals = signals.openFiles
        .map((path) => {
          const baseSignal = buildContentSignal({
            slug: activeSlug,
            rawPath: path,
            detectionSource: "open_file_handle",
            context,
          });
          if (!baseSignal) return null;
          // Enrich display/searchHint from historyTop if it matches the exact same game.
          if (usableHistory) {
            const historySignal = buildContentSignal({
              slug: activeSlug,
              rawPath: usableHistory.path,
              label: usableHistory.label,
              detectionSource: "recent_file",
              context,
            });
            if (historySignal && historySignal.value === baseSignal.value) {
              return buildContentSignal({
                slug: activeSlug,
                rawPath: path,
                label: usableHistory.label,
                detectionSource: "open_file_handle",
                context,
              });
            }
          }
          return baseSignal;
        })
        .filter((signal): signal is EmulatorContentSignal => signal !== null);

      const uniqueValues = new Set(handleSignals.map((signal) => signal.value));
      if (uniqueValues.size === 1) {
        return { state: "content", content: handleSignals[0] };
      }
    }

    // Priority 2: Startup CLI arguments (`-L <core> <content>`).
    const cli = parseRetroArchArgs(signals.args);
    const cliCoreSlug = coreSlug(cli.corePath);
    const cliCoreMatches =
      !cliCoreSlug || !activeSlug || cliCoreSlug === activeSlug;

    if (cli.contentPath && cliCoreMatches && !isNonGameFile(cli.contentPath)) {
      const cliSplit = splitRetroArchArchivePath(cli.contentPath);
      const cliSignal = buildContentSignal({
        slug: activeSlug ?? cliCoreSlug,
        rawPath: cli.contentPath,
        detectionSource: "launch_arguments",
        context,
      });

      if (usableHistory) {
        const histSplit = splitRetroArchArchivePath(usableHistory.path);
        // Same-archive enrichment: CLI passed `smw.zip`, history recorded `smw.zip#Super Mario World (USA).sfc`.
        if (
          !cliSplit.innerName &&
          ARCHIVE_EXTENSION_RE.test(cliSplit.outerPath) &&
          histSplit.innerName &&
          sameArchive(cliSplit.outerPath, histSplit.outerPath)
        ) {
          const enriched = buildContentSignal({
            slug: activeSlug ?? cliCoreSlug,
            rawPath: usableHistory.path,
            label: usableHistory.label,
            detectionSource: "launch_arguments",
            context,
          });
          if (enriched) {
            return { state: "content", content: enriched };
          }
        }

        // In-process game switch guard: if history updated at/after process start
        // with a different game for the same core, yield to Priority 3.
        const histSignal = buildContentSignal({
          slug: historyEffectiveSlug,
          rawPath: usableHistory.path,
          label: usableHistory.label,
          detectionSource: "recent_file",
          context,
        });
        if (
          histSignal &&
          cliSignal &&
          histSignal.value === cliSignal.value &&
          usableHistory.label
        ) {
          const labeledCli = buildContentSignal({
            slug: activeSlug ?? cliCoreSlug ?? historyEffectiveSlug,
            rawPath: cli.contentPath,
            label: usableHistory.label,
            detectionSource: "launch_arguments",
            context,
          });
          if (labeledCli) {
            return { state: "content", content: labeledCli };
          }
        }
        const historyUpdatedAfterStart =
          typeof ra?.historyMtimeUnix === "number" &&
          ra.historyMtimeUnix >= signals.startedAtUnix;
        const isDifferentGame =
          histSignal && cliSignal && histSignal.value !== cliSignal.value;

        if (historyUpdatedAfterStart && isDifferentGame) {
          return { state: "content", content: histSignal };
        }
      }

      if (cliSignal) {
        return { state: "content", content: cliSignal };
      }
    }

    // Priority 3: `content_history.lpl` top item.
    if (usableHistory) {
      const historySignal = buildContentSignal({
        slug: historyEffectiveSlug,
        rawPath: usableHistory.path,
        label: usableHistory.label,
        detectionSource: "recent_file",
        context,
      });
      if (historySignal) {
        return { state: "content", content: historySignal };
      }
    }

    // Priority 4: Contentless game cores (2048, Dinothawr, Mr.Boom, Craft, XRick).
    if (activeSlug && Object.hasOwn(CONTENTLESS_GAME_CORES, activeSlug)) {
      const displayName = CONTENTLESS_GAME_CORES[activeSlug];
      const value = `builtin|${activeSlug}`;
      const matchedHistory =
        historyTop && coreSlug(historyTop.corePath) === activeSlug;
      return {
        state: "content",
        content: {
          kind: "rom",
          value,
          display: displayName,
          trust: "recognized",
          shareable: true,
          volatile: true,
          detectionSource: matchedHistory ? "recent_file" : "window_title",
          searchHint: displayName,
          shareableSearchHint: true,
        },
      };
    }

    return { state: "unidentified", reason: "no-signal" };
  },
};
