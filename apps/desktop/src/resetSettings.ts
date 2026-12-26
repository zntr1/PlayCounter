import { disable, enable, isEnabled } from "@tauri-apps/plugin-autostart";
import { saveHotkey } from "./hotkeys";
import { isPersistenceSuspended } from "./persistence";
import { createDefaultSettings, useAppStore } from "./store";
import { getT } from "./i18n";

const t = getT("settings");

/** Restore app preferences without touching library data or backup preferences. */
export async function resetSettings() {
  if (isPersistenceSuspended())
    throw new Error(t("PlayCounter is resetting. Please wait a moment."));
  const defaults = createDefaultSettings();
  // A dev build never writes its Run value by itself (see App.tsx).
  if (!import.meta.env.DEV) {
    const startupEnabled = await isEnabled();
    if (startupEnabled !== defaults.launchOnStartup) {
      if (defaults.launchOnStartup) await enable();
      else await disable();
    }
  }
  // Keep the saved preference consistent with each successful native change,
  // even when a later step fails and the user needs to retry.
  useAppStore.getState().setLaunchOnStartup(defaults.launchOnStartup);
  await saveHotkey("showWindowHotkey", defaults.showWindowHotkey ?? null);
  await saveHotkey(
    "currentSessionHotkey",
    defaults.currentSessionHotkey ?? null,
  );
  await saveHotkey("quickNoteHotkey", defaults.quickNoteHotkey ?? null);
  await saveHotkey("liveTimerHotkey", defaults.liveTimerHotkey ?? null);
  await saveHotkey("pauseTimerHotkey", defaults.pauseTimerHotkey ?? null);
  await saveHotkey(
    "nextPlaythroughHotkey",
    defaults.nextPlaythroughHotkey ?? null,
  );
  await saveHotkey(
    "restartSessionHotkey",
    defaults.restartSessionHotkey ?? null,
  );
  await saveHotkey("screenshotHotkey", defaults.screenshotHotkey ?? null);
  await saveHotkey(
    "screenshotViewerHotkey",
    defaults.screenshotViewerHotkey ?? null,
  );
  await saveHotkey(
    "screenshotMarkUpHotkey",
    defaults.screenshotMarkUpHotkey ?? null,
  );
  await saveHotkey("quickAddHotkey", defaults.quickAddHotkey ?? null);
  await saveHotkey("counterUndoHotkey", defaults.counterUndoHotkey ?? null);
  await saveHotkey("counterBoxHotkey", defaults.counterBoxHotkey ?? null);
  useAppStore.getState().restoreDefaultSettings();
}
