import { launchErrorKind } from "@playcounter/core/gameLaunch";
import { getT } from "./i18n";
import { nativeText } from "./nativeText";

/* What the player reads when a game does not start. */

const t = getT("emulators");

export function launchErrorDetail(error: unknown) {
  if (error instanceof Error) return nativeText(error.message);
  if (typeof error === "string") {
    try {
      return launchErrorDetail(JSON.parse(error));
    } catch {
      return nativeText(error);
    }
  }
  if (error && typeof error === "object" && "message" in error) {
    const message = error.message;
    if (typeof message === "string" && message.trim())
      return nativeText(message);
  }
  return t("The operating system did not provide more details.");
}

export function launchErrorMessage(error: unknown, gameName: string) {
  const detail = launchErrorDetail(error);
  switch (launchErrorKind(error)) {
    case "notFound":
      return {
        title: t("Game file not found"),
        detail: t(
          "{{detail}} Start the game once, or set the launch file again.",
          { detail },
        ),
      };
    case "notAFile":
      return {
        title: t("That is not a program"),
        detail: t("{{detail}} Set the launch file again.", { detail }),
      };
    case "unreadable":
      return {
        title: t("Cannot open the game file"),
        detail: t("{{detail}} Check that the drive is connected.", { detail }),
      };
    case "invalidPath":
      return {
        title: t("Launch file is not valid"),
        detail: t("PlayCounter can only start .exe files with a full path."),
      };
    case "unsupported":
      return {
        title: t("Only available on Windows"),
        detail: t("Starting games from the library works on Windows."),
      };
    case "spawnFailed":
      return {
        title: t("{{gameName}} could not be started", { gameName }),
        detail,
      };
    default:
      return {
        title: t("{{gameName}} could not be started", { gameName }),
        detail,
      };
  }
}
