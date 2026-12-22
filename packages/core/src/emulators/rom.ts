import {
  basename,
  isNonGameCachePath,
  isShareableToken,
  normalizeEmulatorName,
  normalizeToken,
  stripQuotes,
} from "./signals";
import type {
  EmulatorContentSignal,
  EmulatorDetectionSource,
  EmulatorLaunchCapability,
  EmulatorLaunchDiscovery,
  EmulatorReadContext,
} from "./types";

/** Accept only a game name, never reduce a full window caption or path to a token. */
export function romValue(name: string) {
  const clean = normalizeEmulatorName(name);
  if (/[\\/\u0000-\u001f\u007f]|^[a-z][:：]/i.test(clean)) return null;
  if (/^(?:track[ _-]*\d+|disc|disk|firmware)$/i.test(clean)) return null;
  return normalizeToken(clean.replace(/:/g, "："), "rom");
}

export function romSignal(
  name: string,
  context: EmulatorReadContext,
  detectionSource: EmulatorDetectionSource,
  trust: "recognized" | "weak" = "recognized",
): EmulatorContentSignal | null {
  const value = romValue(name);
  if (!value || context.denylist.has(value)) return null;
  return {
    kind: "rom",
    value,
    display: name,
    trust,
    shareable:
      /^[\p{L}\p{N}]/u.test(value) &&
      isShareableToken({
        value,
        kind: "rom",
        trust,
        privateTokens: context.privateTokens,
      }),
    volatile: detectionSource !== "launch_arguments",
    detectionSource,
  };
}

export function fileTarget(
  filePath: string,
  source: EmulatorLaunchDiscovery["source"],
): EmulatorLaunchDiscovery {
  return { target: { kind: "file", filePath }, source };
}

export function romFiles(
  extensions: string[],
  cleanStem = (name: string) => name,
) {
  function valid(path: string) {
    const file = basename(path);
    const dot = file.lastIndexOf(".");
    return (
      dot > 0 &&
      extensions.includes(file.slice(dot + 1).toLowerCase()) &&
      !isNonGameCachePath(path)
    );
  }

  function stem(path: string) {
    const file = basename(path);
    return cleanStem(file.slice(0, file.lastIndexOf("."))).trim();
  }

  function value(path: string) {
    return valid(path) ? romValue(stem(path)) : null;
  }

  function launch(
    discoverTarget: EmulatorLaunchCapability["discoverTarget"],
  ): EmulatorLaunchCapability {
    return {
      targetKinds: ["file"],
      fileExtensions: extensions,
      isValidContentFile: valid,
      discoverTarget,
      identifyTarget: ({ filePath }, context) =>
        valid(filePath)
          ? romSignal(stem(filePath), context, "launch_arguments")
          : null,
      validateTargetForMapping: (mapping, { filePath }) => {
        if (!valid(filePath))
          return { valid: false, reason: "unsupported-content-file" };
        return value(filePath) === mapping.contentValue
          ? { valid: true, association: "proven" }
          : { valid: true, association: "requires_confirmation" };
      },
    };
  }

  // An option value or one of several ROMs is not a reliable launch target.
  function positional(args: string[]) {
    const paths = args
      .map(stripQuotes)
      .filter((arg) => !arg.startsWith("-") && valid(arg));
    return paths.length === 1 ? paths[0] : null;
  }

  return { valid, stem, value, launch, positional };
}
