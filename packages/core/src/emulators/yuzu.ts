import {
  basename,
  isShareableHint,
  isShareableToken,
  namesAgree,
  normalizeToken,
  stripQuotes,
} from "./signals";
import type {
  EmulatorAdapter,
  EmulatorContentSignal,
  EmulatorDetectionSource,
  EmulatorLaunchDiscovery,
  EmulatorReadContext,
  RawEmulatorSignals,
} from "./types";
import { getT } from "../text";

const t = getT("emulators");

const CONTENT_EXTENSION = /\.(?:nsp|xci|nca|nro|nso)$/i;

type YuzuBrand = "yuzu" | "suyu";
type YuzuTitle = { idle: true } | { name: string };

/**
 * yuzu and suyu share GMainWindow::UpdateWindowTitle (src/yuzu/main.cpp,
 * src/suyu/main.cpp): "<prefix>" while idle, "<prefix> | <name> (64-bit) |
 * <game version> | <GPU vendor>" while a game runs. The game version is
 * optional and "(64-bit)" is translated. The prefix is the release CI's
 * title format, which is not in the repos ("yuzu 1734" is likely), or
 * "yuzu | <branch>-<desc>" without one, so both shapes are read.
 */
export function readYuzuFamilyTitle(
  title: string | null,
  brand: YuzuBrand,
): YuzuTitle | null {
  const segments = (title?.trim() ?? "").split(" | ");
  const first = segments[0] ?? "";
  let prefixLength: number;
  if (first.toLowerCase() === brand) {
    if (segments.length < 2) return null;
    prefixLength = 2;
  } else if (first.toLowerCase().startsWith(`${brand} `)) {
    prefixLength = 1;
  } else {
    return null;
  }
  const rest = segments.slice(prefixLength);
  if (rest.length === 0) return { idle: true };
  // The last segment is the GPU vendor.
  if (rest.length < 2) return null;
  const middle = rest.slice(0, -1);
  if (middle.length > 1 && /^v?\d[\w.+-]*$/i.test(middle.at(-1)!)) {
    middle.pop();
  }
  const name = middle
    .join(" | ")
    .replace(/\s*\([^()]*(?:32|64)[^()]*\)$/, "")
    .replace(CONTENT_EXTENSION, "")
    .trim();
  return name ? { name } : null;
}

/** "-g <path>", or the only argument (drag and drop); "-u" takes a value. */
function gameArgument(args: string[]) {
  const plain = args.map(stripQuotes);
  let path: string | null = null;
  if (plain.length === 1 && !plain[0].startsWith("-")) {
    path = plain[0];
  } else {
    for (let index = 0; index < plain.length; index += 1) {
      if (plain[index] === "-u") {
        index += 1;
      } else if (plain[index] === "-g" && index + 1 < plain.length) {
        path = plain[index + 1];
        index += 1;
      }
    }
  }
  return path && CONTENT_EXTENSION.test(basename(path)) ? path : null;
}

/**
 * The API rejects ":" and "/" in identities, which Switch names often have
 * ("Zelda: Tears of the Kingdom"); the full name stays the search hint.
 */
function nameSignal(
  name: string,
  context: EmulatorReadContext,
  detectionSource: EmulatorDetectionSource,
): EmulatorContentSignal | null {
  const value = normalizeToken(name.replace(/[:\\/]+/g, " "), "rom");
  if (!value) return null;
  const shareable =
    /^[\p{L}\p{N}]/u.test(value) &&
    isShareableToken({
      value,
      kind: "rom",
      trust: "recognized",
      privateTokens: context.privateTokens,
    });
  return {
    kind: "rom",
    value,
    display: name,
    trust: "recognized",
    shareable,
    volatile: detectionSource === "window_title",
    detectionSource,
    searchHint: name,
    shareableSearchHint:
      shareable && isShareableHint(name, context.privateTokens),
  };
}

function yuzuFamilyAdapter(brand: YuzuBrand): EmulatorAdapter {
  /** A start-up file counts only while the title shows a game of that name. */
  const discoverTarget = (
    signals: Pick<RawEmulatorSignals, "args" | "windowTitle">,
  ): EmulatorLaunchDiscovery | null => {
    const filePath = gameArgument(signals.args);
    const title = readYuzuFamilyTitle(signals.windowTitle, brand);
    if (!filePath || !title || "idle" in title) return null;
    return namesAgree(title.name, basename(filePath))
      ? { target: { kind: "file", filePath }, source: "launch_arguments" }
      : null;
  };
  return {
    id: brand,
    label: brand,
    platformLabel: "Nintendo Switch",
    // A getter, so the text follows the current language.
    get subtitle() {
      return t("Nintendo Switch games, mappings, and emulator playtime");
    },
    exeNames: [`${brand}.exe`],
    launch: {
      targetKinds: ["file"],
      fileExtensions: ["nsp", "xci", "nca", "nro", "nso"],
      isValidContentFile: (fileName) => CONTENT_EXTENSION.test(fileName),
      // A file name is not the game name the title shows, so it is no identity.
      identifyTarget: () => null,
      discoverTarget,
      validateTargetForMapping: (mapping, target) => {
        if (!CONTENT_EXTENSION.test(basename(target.filePath))) {
          return { valid: false, reason: "unsupported-content-file" };
        }
        return namesAgree(mapping.display, basename(target.filePath))
          ? { valid: true, association: "proven" }
          : { valid: true, association: "requires_confirmation" };
      },
    },
    read(signals, context) {
      if (!signals.windowTitle?.trim()) return { state: "idle" };
      const title = readYuzuFamilyTitle(signals.windowTitle, brand);
      if (!title) return { state: "unidentified", reason: "title-not-parsable" };
      if ("idle" in title) return { state: "idle" };
      const content = nameSignal(title.name, context, "window_title");
      return content
        ? { state: "content", content }
        : { state: "unidentified", reason: "title-not-parsable" };
    },
  };
}

export const yuzuAdapter = yuzuFamilyAdapter("yuzu");
export const suyuAdapter = yuzuFamilyAdapter("suyu");
