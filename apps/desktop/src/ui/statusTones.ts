import {
  Ban,
  Bookmark,
  Check,
  Pause,
  Play,
  RotateCcw,
  type LucideIcon,
} from "lucide-react";
import type { GameStatus } from "../personalLibrary";

/** Progress status is the one place in the journal where colour carries
 *  meaning, so each status owns an icon and a hue and keeps them on every
 *  surface: the library cover, the status menus, the filter pills, and the
 *  journal header. The icon says it without the colour; the colours are their
 *  own (styles.css), never the accent, and green is not In progress because a
 *  running game's card is green. Filled icons read better at badge size. */
export const STATUS_TONES: Record<
  GameStatus,
  { icon: LucideIcon; filled: boolean; text: string }
> = {
  playing: { icon: Play, filled: true, text: "text-status-playing" },
  "on-hold": { icon: Pause, filled: true, text: "text-status-on-hold" },
  finished: { icon: Check, filled: false, text: "text-status-finished" },
  "want-to-play": {
    icon: Bookmark,
    filled: true,
    text: "text-status-want-to-play",
  },
  "want-to-replay": {
    icon: RotateCcw,
    filled: false,
    text: "text-status-want-to-replay",
  },
  "not-planned": {
    icon: Ban,
    filled: false,
    text: "text-status-not-planned",
  },
};

/** The statuses in the app's order, without loading the journal: the quick
 *  add box has no store and no i18n of its own. */
export const STATUS_ORDER = Object.keys(STATUS_TONES) as GameStatus[];
