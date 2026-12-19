import type { Settings } from "@playcounter/shared";
import type { HotkeySetting } from "./hotkeys";
import { getT } from "./i18n";
import { currentPlatform } from "./platform";

const t = getT("settings");

export function hotkeyTooltip(
  label: string,
  shortcut: string | null | undefined,
  unsetHint: string,
) {
  return `${label} (${shortcut ? formatHotkey(shortcut) : unsetHint})`;
}

/** Only suggest shortcuts the player can configure for this session. */
export function sessionHotkeyTooltip(
  label: string,
  shortcuts: Settings | null,
  setting: HotkeySetting,
) {
  if (!shortcuts || currentPlatform() === "macos") return label;
  return hotkeyTooltip(label, shortcuts[setting], t("set a shortcut in Settings"));
}

/** A saved shortcut as the player reads it, in the app's language. */
export function formatHotkey(shortcut: string | null | undefined) {
  if (!shortcut) return t("Not set");
  return formatHotkeyParts(shortcut).join("+");
}

/** The same, one key per item, for key caps. */
export function formatHotkeyParts(shortcut: string | null | undefined) {
  if (!shortcut) return [];
  const modifiers: Record<string, string> = {
    Control: t("Ctrl"),
    Alt: t("Alt"),
    Shift: t("Shift"),
    Super: t("Win / Cmd"),
  };
  const numpad: Record<string, string> = {
    Add: "+",
    Subtract: "-",
    Multiply: "*",
    Divide: "/",
    Decimal: ".",
  };
  const named: Record<string, string> = {
    Equal: "+",
    Comma: ",",
    Minus: "-",
    Period: ".",
    Pause: t("Pause"),
    ScrollLock: t("Scroll Lock"),
    PrintScreen: t("Print Screen"),
    MediaPlayPause: t("Play/Pause"),
    MediaStop: t("Stop"),
    MediaTrackNext: t("Next track"),
    MediaTrackPrevious: t("Previous track"),
    AudioVolumeUp: t("Volume up"),
    AudioVolumeDown: t("Volume down"),
    AudioVolumeMute: t("Mute"),
    MouseMiddle: t("Middle mouse button"),
    Mouse4: t("Mouse 4"),
    Mouse5: t("Mouse 5"),
  };
  return shortcut.split("+").map((part) => {
    if (modifiers[part]) return modifiers[part];
    if (named[part]) return named[part];
    const num = /^Numpad(.+)$/.exec(part);
    if (num) return `${t("Num")} ${numpad[num[1]] ?? num[1]}`;
    return part.replace(/^Key([A-Z])$/, "$1").replace(/^Digit([0-9])$/, "$1");
  });
}
