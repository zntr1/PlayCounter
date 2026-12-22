import { isValidEmulatorContentPath } from "@playcounter/core/emulatorLaunch";
import { adapterFor } from "@playcounter/core/emulators/registry";
import { launchFileBaseName } from "@playcounter/core/gameLaunch";
import type { EmulatorId } from "@playcounter/shared";
import clsx from "clsx";
import { Ban, FileDown } from "lucide-react";
import { createPortal } from "react-dom";
import { emulatorAssetUrls } from "../../../emulators/assets";
import { getT } from "../../../i18n";

const t = getT("emulators");

/** The file endings this emulator opens, as the player reads them. */
export function emulatorFileEndings(emulatorId: EmulatorId) {
  const launch = adapterFor(emulatorId).launch;
  if (launch?.filePattern) return launch.filePattern;
  return (launch?.fileExtensions ?? [])
    .map((extension) => `.${extension}`)
    .join(" ");
}

/** Why these files cannot be started here, or null when they can. */
export function emulatorDropProblem(emulatorId: EmulatorId, paths: string[]) {
  const { label } = adapterFor(emulatorId);
  if (paths.length > 1) {
    return {
      title: t("Drop one file at a time"),
      detail: t(
        "If the game has several files, drop the one you would open in {{label}}.",
        { label },
      ),
    };
  }
  if (!isValidEmulatorContentPath(emulatorId, paths[0])) {
    return {
      title: t("{{label}} can't open this file", { label }),
      detail: t("Supported files: {{endings}}", {
        endings: emulatorFileEndings(emulatorId),
      }),
    };
  }
  return null;
}

/* Covers the window while files are dragged over an emulator's page: the drop
   counts anywhere, so the target is the whole window. */
export function EmulatorDropOverlay({
  emulatorId,
  paths,
}: {
  emulatorId: EmulatorId;
  paths: string[];
}) {
  const { label } = adapterFor(emulatorId);
  const problem = emulatorDropProblem(emulatorId, paths);
  const logo = emulatorAssetUrls[emulatorId];
  return createPortal(
    <div
      data-emulator-drop
      role="status"
      className="pointer-events-none fixed inset-0 z-[70] bg-bg/90 p-4 backdrop-blur-sm"
    >
      <div
        className={clsx(
          "grid h-full place-items-center rounded-2xl border-2 border-dashed p-6 text-center",
          problem
            ? "border-danger-border bg-danger-tint"
            : "border-accent bg-accent-tint",
        )}
      >
        <div className="flex max-w-xl flex-col items-center gap-4">
          {logo ? (
            <img
              src={logo}
              alt=""
              className={clsx(
                "h-16 w-16 rounded-2xl object-cover shadow-raised ring-1 ring-white/10",
                problem && "opacity-60 grayscale",
              )}
            />
          ) : null}
          <div className="flex items-center gap-3 text-2xl font-bold tracking-tight text-text">
            {problem ? (
              <Ban aria-hidden="true" size={24} className="text-danger" />
            ) : (
              <FileDown
                aria-hidden="true"
                size={24}
                className="text-accent-ink"
              />
            )}
            {problem?.title ?? t("Drop to start in {{label}}", { label })}
          </div>
          <div
            className={clsx(
              "text-sm text-text-muted [overflow-wrap:anywhere]",
              !problem && "font-mono",
            )}
          >
            {problem?.detail ?? launchFileBaseName(paths[0])}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
