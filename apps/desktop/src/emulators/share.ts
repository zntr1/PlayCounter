import { isShareableToken } from "@playcounter/core/emulators/signals";
import type { EmulatorMapping } from "@playcounter/core/emulators/types";
import { getT } from "../i18n";

const t = getT("emulators");

/** Why an emulator's own .exe can't be a game's file. */
export function emulatorFileMessage(exeName: string) {
  return t(
    "{{exeName}} is an emulator. PlayCounter counts the games you play in it, not the emulator itself.",
    { exeName },
  );
}

export type EmulatorShareContext = {
  privateTokens: readonly string[];
  privacyReady: boolean;
  installUuid: string | null;
  offline: boolean;
  serverUnavailable: boolean;
};

export function isShareableEmulatorMapping(
  mapping: EmulatorMapping,
  context: Pick<EmulatorShareContext, "privateTokens" | "privacyReady">,
) {
  if (mapping.decision !== "game") return false;
  if (mapping.gameId === undefined || mapping.gameId <= 0) return false;
  if (mapping.source === "custom" || mapping.shareable === false) return false;
  if (mapping.shareable === undefined && !context.privacyReady) return false;
  return isShareableToken({
    value: mapping.contentValue,
    kind: mapping.contentKind,
    trust: mapping.trust,
    privateTokens: context.privateTokens,
  });
}

export type EmulatorShareControl =
  | { visible: false }
  | {
      visible: true;
      action: "share";
      label: string;
      disabled: boolean;
      reason?: string;
    };

export function emulatorShareControl(
  mapping: EmulatorMapping,
  context: EmulatorShareContext,
): EmulatorShareControl {
  if (!isShareableEmulatorMapping(mapping, context)) return { visible: false };
  const share =
    mapping.share?.gameId === mapping.gameId ? mapping.share : undefined;
  if (share) return { visible: false };

  const base = {
    visible: true as const,
    action: "share" as const,
    label: t("Share match"),
  };
  if (context.offline) {
    return {
      ...base,
      disabled: true,
      reason: t("Sharing needs an internet connection."),
    };
  }
  if (!context.installUuid) {
    return {
      ...base,
      disabled: true,
      reason: t("PlayCounter is still starting up."),
    };
  }
  if (context.serverUnavailable) {
    return {
      ...base,
      disabled: true,
      reason: t("Sharing emulator matches isn't available right now."),
    };
  }
  return { ...base, disabled: false };
}
