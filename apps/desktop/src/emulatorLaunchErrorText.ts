import {
  launchErrorKind,
  type LaunchErrorKind,
} from "@playcounter/core/gameLaunch";
import { getT } from "./i18n";
import { nativeText } from "./nativeText";

/* What the player reads when an emulator does not start. */

const t = getT("emulators");

function errorDetail(error: unknown) {
  if (error instanceof Error) return nativeText(error.message);
  if (typeof error === "string") {
    try {
      return errorDetail(JSON.parse(error));
    } catch {
      return nativeText(error);
    }
  }
  if (error && typeof error === "object") {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string" && message.trim())
      return nativeText(message);
  }
  return t("The operating system did not provide more details.");
}

export function emulatorLaunchErrorMessage(error: unknown, gameName: string) {
  const detail = errorDetail(error);
  const kind: LaunchErrorKind | null = launchErrorKind(error);
  switch (kind) {
    case "notFound":
      return {
        title: t("Launch file not found"),
        detail: t("{{detail}} Set it again.", { detail }),
      };
    case "notAFile":
      return {
        title: t("That is not a file"),
        detail: t("{{detail}} Set it again.", { detail }),
      };
    case "unreadable":
      return { title: t("Cannot read the launch file"), detail };
    case "invalidPath":
      return {
        title: t("Launch file is not valid"),
        detail: t(
          "Choose a supported emulator or content file with a full Windows path.",
        ),
      };
    case "unsupported":
      return { title: t("Emulator launching is unavailable"), detail };
    default:
      return {
        title: t("{{gameName}} could not be started", { gameName }),
        detail,
      };
  }
}
