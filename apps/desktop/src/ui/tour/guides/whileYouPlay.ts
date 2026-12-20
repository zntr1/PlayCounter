import { Timer } from "lucide-react";
import { getT } from "../../../i18n";
import { settingsGroupAvailable } from "../../views/settings/settingsGroups";
import type { TourDefinition, TourStep } from "../tourTypes";
import { a, NEXT_RELEASE } from "./shared";

const t = getT("tour");

/** One row of a Settings page, by its `data-row` id (SettingsKit.tsx). */
const row = (id: string) => a(`settings-row-${id}`);

// Now Playing shows a sample session for every step that rings a part of it
// (NowPlayingView.tsx, `sampleSessionForStep`): a detected game, which has
// Pause only, and for the Stop step a timer started by hand, the one session
// Now Playing can stop. The steps in Settings only point: the live timer, the
// reminder and their keys don't exist on a Mac and are skipped there.
export function whileYouPlayGuide(): TourDefinition {
  // The last step sends the player to Settings only where it has those pages.
  const finish: TourStep = settingsGroupAvailable("play")
    ? {
        id: "finish",
        view: "now",
        anchor: a("nav-settings"),
        title: t("Turn on what you liked"),
        body: t(
          "Launch a game to try Pause. Turn on the live timer, reminders, or hotkeys anytime in <b>Settings</b> under While you play and Keyboard shortcuts.",
        ),
      }
    : {
        id: "finish",
        view: "now",
        anchor: a("demo-session-clock"),
        title: t("Try it in a game"),
        body: t(
          "Start a game and look here: Pause sits next to the clock for as long as the game runs, and the session is saved by itself when you close the game.",
        ),
      };
  return {
    id: "while-you-play",
    version: 1,
    release: NEXT_RELEASE,
    kind: "guide",
    category: "playtime",
    icon: Timer,
    title: t("While you play"),
    description: t("Live timer, reminder, pause and the hotkeys."),
    duration: t("2 min"),
    nextTourId: "counters",
    steps: [
      {
        id: "intro",
        view: "now",
        anchor: a("now-playing-demo"),
        title: t("A game is running"),
        body: t(
          "Every game you play shows up in Now Playing by itself, and <b>This session</b> counts for as long as it runs.",
        ),
      },
      {
        id: "pause",
        view: "now",
        anchor: a("demo-session-pause"),
        interactive: true,
        manualAdvance: true,
        allow: [a("demo-session-pause")],
        advanceOn: { type: "event", name: "demo.step-completed" },
        title: t("Pause when you step away"),
        body: t(
          "A paused session stops counting while the game stays open. It goes on from the same time when you come back.",
        ),
        task: t(
          "Click <b>Pause</b> next to the clock, then click the same button again: it is <b>Resume</b> now.",
        ),
      },
      {
        id: "stop",
        view: "now",
        anchor: a("demo-session-stop"),
        interactive: true,
        manualAdvance: true,
        allow: [a("demo-session-stop")],
        advanceOn: { type: "event", name: "demo.step-completed" },
        title: t("Stop a timer you started"),
        body: t(
          "PC games save automatically when you close them. <b>Stop</b> only appears for manual timers, like when tracking console play.",
        ),
        task: t("Click <b>Stop</b> next to the clock."),
      },
      {
        id: "timer",
        view: "settings",
        settingsGroup: "play",
        anchor: row("liveTimerEnabled"),
        optional: true,
        title: t("A clock in your game"),
        body: t(
          "<b>Live timer</b> shows a small clock right over your game (off by default). Note: it can't appear over exclusive fullscreen games.",
        ),
      },
      {
        id: "corner",
        view: "settings",
        settingsGroup: "play",
        anchor: row("liveTimerCorner"),
        optional: true,
        title: t("Its corner, and its own pause"),
        body: t(
          "Pick a corner with <b>Timer position</b>. In-game clicks pass right through it — hover over the clock to reveal a pause button.",
        ),
      },
      {
        id: "reminder",
        view: "settings",
        settingsGroup: "play",
        anchor: row("playtimeReminder"),
        optional: true,
        title: t("A reminder to take a break"),
        body: t(
          "Pick an interval for <b>Playtime reminder</b> to get a break popup each time your total playtime today adds up to that amount.",
        ),
      },
      {
        id: "keys",
        view: "settings",
        settingsGroup: "shortcuts",
        anchor: a("settings-section-playing"),
        optional: true,
        title: t("Keys that work inside the game"),
        body: t(
          "Under <b>While you play</b>, set shortcuts to check time, take a note, pause, or switch playthroughs. Click any field and press your keys.",
        ),
      },
      finish,
    ],
  };
}
