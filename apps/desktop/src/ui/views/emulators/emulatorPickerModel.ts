import {
  detectedEmulatorPlatform,
  emulatorFilePlatform,
  type ContributionStatus,
} from "@playcounter/shared";
import type {
  EmulatorContentObservation,
  EmulatorDetectionSource,
  EmulatorMappingShare,
} from "@playcounter/core/emulators/types";
import { adapterFor } from "@playcounter/core/emulators/registry";
import { getT } from "../../../i18n";

const t = getT("emulators");

export function emulatorDetectionSourceLabel(source?: EmulatorDetectionSource) {
  if (source === "window_title") return t("window title");
  if (source === "launch_arguments") return t("start-up options");
  if (source === "open_file_handle") return t("loaded game file");
  if (source === "recent_file") return t("recent games list");
  if (source === "activity_log") return t("emulator log");
  return null;
}

/** The console, of this one game where the emulator runs several. */
export function guestPlatformLabel(emulatorId: string, contentValue?: string) {
  const adapter = adapterFor(emulatorId);
  return (
    (contentValue && adapter?.systemLabel?.(contentValue)) ||
    (adapter?.platformLabel ?? t("emulator"))
  );
}

export type EmulatorPickerPhase = "resolving" | "candidates" | "search";

export function initialEmulatorPlatform(
  item: Pick<
    EmulatorContentObservation,
    "emulatorId" | "contentKind" | "contentValue" | "display" | "platformHint"
  >,
) {
  // Only for the player's own search. The automatic one also needs iOS, for
  // games IGDB does not list on Android.
  if (item.emulatorId === "bluestacks") return "android";
  return (
    detectedEmulatorPlatform(
      item.emulatorId,
      item.contentValue,
      item.contentKind,
    ) ??
    item.platformHint ??
    emulatorFilePlatform(item.emulatorId, item.display)
  );
}

export function emulatorPickerPhase(
  observation: EmulatorContentObservation,
): EmulatorPickerPhase {
  if (observation.state === "resolving") return "resolving";
  if (observation.candidates?.length) return "candidates";
  return "search";
}

export function emulatorPickerCopy(
  observation: EmulatorContentObservation,
  platformLabel: string,
) {
  if (observation.endedAt) {
    return {
      eyebrow: t("New game detected in {{label}}", {
        label: observation.label,
      }),
      headline: observation.display,
      description: t(
        "The emulator was closed. Pick the game to keep the tracked playtime.",
      ),
      tone: "warning" as const,
    };
  }
  const phase = emulatorPickerPhase(observation);
  return {
    eyebrow: t("New game detected in {{label}}", { label: observation.label }),
    headline: observation.display,
    description:
      phase === "resolving"
        ? t("Looking for a matching {{platformLabel}} game…", { platformLabel })
        : phase === "candidates"
          ? t("Pick the game that is inside this file.")
          : t(
              "PlayCounter does not recognize this one. Search for the game once, and your choice is remembered on this PC.",
            ),
    tone: "accent" as const,
  };
}

export function canShareEmulatorObservation(
  observation: EmulatorContentObservation,
) {
  return observation.shareable && observation.contentKind !== "folder";
}

export function emulatorShareBadgeStatus(
  share?: EmulatorMappingShare,
): ContributionStatus | null {
  if (!share || share.status === "rejected") return null;
  return share.status === "pending" ? "pending" : "verified";
}
