import { readSavedSettings } from "@playcounter/core/packedSessions";

try {
  const settings = readSavedSettings(localStorage.getItem("playcounter:v1"));
  document.documentElement.dataset.theme =
    settings?.theme === "light" ? "light" : "dark";
} catch {
  /* Keep the same default dark theme as the app. */
}
