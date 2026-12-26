import type { Toast } from "../store";
import type { SharedFileReportOutcome } from "../tracker";
import { getT } from "../i18n";

const t = getT("dialogs");

/** After "Several games use this file name" in the report picker. `picking`:
 *  the search for the running game opens next. */
export function notifySharedFileReported(
  exeName: string,
  outcome: SharedFileReportOutcome,
  addToast: (toast: Omit<Toast, "id">) => void,
  picking = false,
) {
  if (outcome.report === "failed" || outcome.report === "skipped") {
    addToast({
      tone: "error",
      title: t("The report could not be sent"),
      detail: t("Nothing was changed. Try again in a moment."),
    });
    return;
  }
  addToast({
    tone: "success",
    title: t("Thanks, {{exeName}} has been reported", { exeName }),
    detail: picking
      ? t("Now pick the game that is running.")
      : outcome.running
        ? t(
            "It's tracked per folder now. If the wrong game is shown, choose “Something wrong?” on it.",
          )
        : t(
            "It's tracked per folder now. PlayCounter will ask which game it is the next time it runs.",
          ),
  });
}
