import { NotebookPen } from "lucide-react";
import { getT } from "../../../i18n";
import type { TourDefinition } from "../tourTypes";
import { a, libraryTourCard } from "./shared";

const t = getT("tour");

export function notesPlaythroughsGuide(): TourDefinition {
  return {
    id: "notes-playthroughs",
    version: 3,
    kind: "guide",
    category: "library",
    icon: NotebookPen,
    title: t("Notes & playthroughs"),
    description: t(
      "Write a note, start a new playthrough, and move a session into it.",
    ),
    duration: t("4 min"),
    practice: true,
    finishView: "games",
    release: "1.1.17",
    nextTourId: "organize-library",
    steps: [
      {
        id: "open-journal",
        view: "games",
        anchor: libraryTourCard,
        anchorTargets: [a("demo-menu-journal")],
        interactive: true,
        manualAdvance: true,
        allow: [
          libraryTourCard,
          a("demo-library-menu"),
          a("demo-context-menu"),
        ],
        advanceOn: { type: "anchor-present", selector: a("demo-journal") },
        title: t("Open a game's journal"),
        body: t("Every game has a journal for notes and playthroughs."),
        task: t("Right-click the card and choose <b>Playthroughs</b>."),
        keyboardHint: t("Keyboard: focus the card and press Shift+F10."),
      },
      {
        id: "note",
        view: "games",
        anchor: a("demo-note-input"),
        additionalAnchors: [a("demo-note-save")],
        interactive: true,
        manualAdvance: true,
        advanceOn: { type: "event", name: "demo.step-completed" },
        allow: [a("demo-journal-note")],
        title: t("A note for the whole playthrough"),
        body: t(
          "This note belongs to <b>Default playthrough</b>, the one every game starts with. Keep what lasts here: goals, your build, things to remember. Clicking elsewhere saves it too.",
        ),
        task: t(
          "Type a goal, for example “Reach level 60 before the raid”, and click <b>Save note</b>.",
        ),
      },
      {
        id: "create-run",
        view: "games",
        anchor: a("demo-playthrough-name"),
        additionalAnchors: [a("demo-playthrough-create")],
        interactive: true,
        manualAdvance: true,
        advanceOn: { type: "event", name: "demo.step-completed" },
        allow: [a("demo-new-playthrough")],
        title: t("Start a new playthrough"),
        body: t(
          "Each playthrough has its own note, playtime and sessions. What you played before stays in <b>Default playthrough</b>.",
        ),
        task: t(
          "Click <b>New playthrough</b>, enter a name like “PvP” and press <kbd>Enter</kbd>.",
        ),
      },
      {
        id: "active-run",
        view: "games",
        anchor: a("demo-playthrough-list"),
        anchorTargets: [a("demo-playthrough-active")],
        interactive: true,
        manualAdvance: true,
        advanceOn: { type: "event", name: "demo.step-completed" },
        allow: [a("demo-playthrough-list"), a("demo-playthrough-actions")],
        title: t("Choose where new sessions go"),
        body: t(
          "New sessions go to the playthrough you just created. Switching tabs only changes which playthrough you see.",
        ),
        task: t(
          "In the <b>Default playthrough</b> tab, click <b>Use for new sessions</b>.",
        ),
      },
      {
        id: "run-note",
        view: "games",
        anchor: a("demo-note-input"),
        additionalAnchors: [a("demo-note-save")],
        interactive: true,
        manualAdvance: true,
        advanceOn: { type: "event", name: "demo.step-completed" },
        allow: [a("demo-journal-note")],
        title: t("Give the playthrough its own note"),
        body: t(
          "Each playthrough keeps its own note. The note of <b>Default playthrough</b> is not copied over.",
        ),
        task: t(
          "Write a goal for your new playthrough and click <b>Save note</b>.",
        ),
      },
      {
        id: "move-session",
        view: "games",
        anchor: a("demo-playthrough-list"),
        anchorTargets: [
          a("demo-session-named-playthrough"),
          a("demo-session-playthrough"),
        ],
        interactive: true,
        manualAdvance: true,
        advanceOn: { type: "event", name: "demo.step-completed" },
        allow: [
          a("demo-playthrough-sessions"),
          a("demo-playthrough-list"),
          a("demo-library-menu"),
        ],
        title: t("Move a session to your playthrough"),
        body: t(
          "Moving a session takes its playtime with it. The game’s total stays the same.",
        ),
        task: t(
          "Open the … menu on a session and pick the playthrough you created.",
        ),
      },
      {
        id: "session-note",
        view: "games",
        anchor: a("demo-playthrough-sessions"),
        // The open note, then the pen that opens it.
        anchorTargets: [a("demo-session-note-editor"), a("demo-session-note")],
        interactive: true,
        manualAdvance: true,
        advanceOn: { type: "event", name: "demo.step-completed" },
        allow: [a("demo-playthrough-sessions")],
        title: t("Note where you stopped"),
        body: t(
          "What happened and where you stopped go on the session itself: a line under it, here and in My History.",
        ),
        task: t(
          "Click the pen icon (<b>Add session note</b>) on a session row, jot down where you stopped, and press <kbd>Enter</kbd>.",
        ),
      },
      {
        id: "finish-run",
        view: "games",
        anchor: a("demo-playthrough-actions"),
        anchorTargets: [a("demo-confirm-finish"), a("demo-playthrough-finish")],
        interactive: true,
        manualAdvance: true,
        advanceOn: { type: "event", name: "demo.step-completed" },
        allow: [
          a("demo-playthrough-actions"),
          a("demo-finish-dialog"),
          a("demo-library-menu"),
        ],
        title: t("Finish a playthrough"),
        body: t(
          "A finished playthrough keeps its note and sessions. If it was active, new sessions go to <b>Default playthrough</b> again. The game's progress status does not change.",
        ),
        task: t("Click <b>Mark finished</b>, check the date and confirm."),
      },
      {
        id: "popups",
        view: "games",
        anchor: a("demo-popup-session-notes"),
        // The note box, then the button that opens it, once they are there.
        anchorTargets: [
          a("demo-popup-note-box"),
          `${a("demo-popup-saved")} .desktop-overlay-action`,
        ],
        interactive: true,
        manualAdvance: true,
        advanceOn: { type: "event", name: "demo.step-completed" },
        allow: [a("demo-popup-preview")],
        title: t("Take notes from the popup"),
        body: t(
          "Desktop popups can show your playthrough note on launch and let you jot a session note when you finish. Turn them on in Settings under Desktop popups.",
        ),
        task: t(
          "Turn on <b>Session notes in popups</b>, click <b>Add session note</b> in the saved-session popup, write a line and click <b>Save</b>.",
        ),
      },
      {
        id: "finish",
        view: "games",
        anchor: libraryTourCard,
        title: t("Use it with your own games"),
        body: t(
          "Right-click any game and pick <b>Playthroughs</b>. Now Playing shows your active note while you play, and you can bind a quick-note hotkey in Settings.",
        ),
      },
    ],
  };
}
