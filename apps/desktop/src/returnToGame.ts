import { getT } from "./i18n";
import { useAppStore } from "./store";
import { focusRunningGame, type FocusGameOutcome } from "./tracker";

const t = getT("common");

/** Brings a running PC game back to the front and lets the player know if
 *  Windows refused (e.g. an elevated / admin game) or no window was found. */
export async function returnToRunningGame(
  sessionId: number,
  gameName: string,
): Promise<FocusGameOutcome> {
  let outcome: FocusGameOutcome;
  try {
    outcome = await focusRunningGame(sessionId);
  } catch (error) {
    console.warn("focus running game failed", error);
    outcome = "blocked";
  }
  if (outcome === "blocked" || outcome === "noWindow") {
    useAppStore.getState().addToast({
      tone: "info",
      title: t("Couldn't switch to {{name}}", { name: gameName }),
      detail: t("Switch to it with Alt+Tab or from the taskbar."),
    });
  }
  return outcome;
}
