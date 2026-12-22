import { getT } from "../text";
import { namedTitleIdSignal } from "./signals";
import type { EmulatorAdapter } from "./types";

const t = getT("emulators");

// GameWindow::update_window_title in the Qt frontend. Older SDL builds
// prepend "Vita3K <build> | ". The plain SDL frontend omits the metrics.
// Requiring the metrics or the exact end avoids Live Area and loading screens.
const GAME =
  /^([^|]+) \(([A-Z]{4}\d{5})\)(?: \| [^|]+ \| [\d.]+ FPS \([\d.]+ ms\) \| .+)?$/i;

function installedId(path: string) {
  return /[\\/]ux0[\\/]app[\\/]([a-z]{4}\d{5})[\\/]eboot\.bin$/i
    .exec(path)?.[1]
    .toLowerCase();
}

export const vita3kAdapter: EmulatorAdapter = {
  id: "vita3k",
  label: "Vita3K",
  platformLabel: "PlayStation Vita",
  get subtitle() {
    return t("PlayStation Vita games, mappings, and emulator playtime");
  },
  exeNames: ["vita3k.exe"],
  launch: {
    targetKinds: ["file"],
    fileExtensions: ["bin"],
    filePattern: "ux0/app/<ID>/eboot.bin",
    isValidContentFile: (_, path) => Boolean(path && installedId(path)),
    // Vita3K takes an installed title ID, not an absolute path. A user can
    // select the installed eboot.bin but -r alone never tells us its path.
    discoverTarget: () => null,
    identifyTarget: () => null,
    validateTargetForMapping: (mapping, target) =>
      installedId(target.filePath) === mapping.contentValue
        ? { valid: true, association: "proven" }
        : { valid: false, reason: "content-name-mismatch" },
  },
  read({ windowTitle }, context) {
    const title = windowTitle?.trim();
    if (!title) return { state: "idle" };
    const prefixed = /^Vita3K(?: [^|]+)? \| (.+)$/i.exec(title);
    // The Live Area has a Vita3K prefix and no frame metrics.
    if (prefixed && !prefixed[1].includes(" | ")) return { state: "idle" };
    const match = GAME.exec(prefixed?.[1] ?? title);
    if (!match) {
      return /^Vita3K\b/i.test(title) ||
        /\([A-Z]{4}\d{5}\) \| [^|]+$/i.test(title)
        ? { state: "idle" }
        : { state: "unidentified", reason: "title-not-parsable" };
    }
    const name = match[1].trim();
    const titleId = match[2].toLowerCase();
    if (titleId.startsWith("npxs")) return { state: "idle" };
    if (
      !name ||
      /[\\/\u0000-\u001f\u007f]/.test(name.normalize("NFKC")) ||
      context.denylist.has(titleId)
    ) {
      return { state: "unidentified", reason: "no-signal" };
    }
    return {
      state: "content",
      content: namedTitleIdSignal({
        titleId,
        name,
        local: !/^pcs[a-z]\d{5}$/.test(titleId),
        privateTokens: context.privateTokens,
        detectionSource: "window_title",
      }),
    };
  },
};
