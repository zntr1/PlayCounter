// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  getGameJournal,
  resolvedCanonicalGameKey,
  useAppStore,
  type ActiveSession,
} from "../store";
import {
  closeScreenshotViewer,
  useScreenshots,
  useScreenshotViewer,
  type Screenshot,
} from "../screenshots";
import { useLinkedMedia, type LinkedMedia } from "../media";
import {
  GAME_TIERS,
  gameStatusLabel,
  type GameStatus,
  type GameTier,
} from "@playcounter/core/personalLibrary";
import { GameJournalHost, SessionPlaythroughPicker } from "./GameJournalDialog";
import { GameJournalBadges, GameJournalMenu } from "./GameJournalActions";
import { ContextMenu } from "./ContextMenu";
import { GAME_STATUS_LIST, STATUS_TONES, TIER_TONES } from "./journalStyles";
import { ActiveGameHero } from "./views/ActiveGameHero";

const game = { gameId: -1, source: "custom" as const, gameName: "Campaign" };
/** The icon each status shows: on the cover, in every status menu, and on
 *  the filter pills. */
const STATUS_ICONS: Record<GameStatus, string> = {
  playing: "lucide-play",
  endless: "lucide-infinity",
  "on-hold": "lucide-pause",
  finished: "lucide-check",
  completed: "lucide-trophy",
  "more-content": "lucide-puzzle",
  "want-to-play": "lucide-bookmark",
  "want-to-replay": "lucide-rotate-ccw",
  dropped: "lucide-flag-off",
  "not-planned": "lucide-ban",
};
let root: Root;
let container: HTMLDivElement;
let first: string;
let second: string;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  localStorage.clear();
  useAppStore.setState(useAppStore.getInitialState(), true);
  useAppStore.getState().updateGameJournal(game, { note: "General reminder" });
  first = useAppStore.getState().createPlaythrough(game, "First run")!;
  useAppStore
    .getState()
    .updatePlaythrough(game, first, { note: "First run reminder" });
  second = useAppStore.getState().createPlaythrough(game, "Replay")!;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(() => root.unmount());
  container.remove();
  closeScreenshotViewer();
  useScreenshots.setState({ files: [] });
  useLinkedMedia.setState({ files: [] });
  vi.unstubAllGlobals();
});

async function click(text: string) {
  const button = [...document.querySelectorAll("button")].find(
    (item) => item.textContent?.trim() === text,
  );
  expect(button, `no button labelled ${text}`).toBeDefined();
  await act(() => button!.click());
}

async function clickLabel(label: string) {
  const button = document.querySelector<HTMLButtonElement>(
    `[aria-label="${label}"]`,
  );
  expect(button, `no control labelled ${label}`).not.toBeNull();
  await act(() => button!.click());
}

async function type(
  element: HTMLInputElement | HTMLTextAreaElement,
  value: string,
) {
  await act(() => {
    Object.getOwnPropertyDescriptor(
      element instanceof HTMLTextAreaElement
        ? HTMLTextAreaElement.prototype
        : HTMLInputElement.prototype,
      "value",
    )!.set!.call(element, value);
    element.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

it("keeps shelves in the context menu while showing header status/favorite in Game Details", async () => {
  const api = useAppStore.getState();
  const shelf = api.savePersonalShelf({ name: "Weekend" })!;
  api.updateGameJournal(game, {
    status: "on-hold",
    shelfIds: [shelf],
    favorite: true,
  });
  api.openGameJournal({ game, tab: "playthroughs" });
  await act(() => root.render(<GameJournalHost />));
  const dialog = document.querySelector('[role="dialog"]')!;
  expect(dialog.textContent).toContain("Timeline");
  expect(dialog.textContent).not.toMatch(/Weekend|Add to shelf/);
  expect(dialog.textContent).toContain("On hold");
  expect(
    dialog.querySelector('button[aria-label="Remove from Favorites"]'),
  ).not.toBeNull();
  expect(dialog.querySelector("textarea")).toBeNull();
  await clickLabel("Close");
  expect(getGameJournal(useAppStore.getState(), game)).toMatchObject({
    status: "on-hold",
    shelfIds: [shelf],
    favorite: true,
  });
});

it("starts a second playthrough without moving earlier sessions or archived time", async () => {
  const oldSession = {
    ...game,
    id: 1,
    exeName: "game.exe",
    startedAt: "2026-09-13T10:00:00Z",
    endedAt: "2026-09-13T11:00:00Z",
    durationSeconds: 3600,
  };
  useAppStore.setState({
    gameJournals: {},
    recentSessions: [oldSession, { ...oldSession, id: 2, gameId: -2 }],
    archivedGameSeconds: { "custom:-1": 900, "custom:-2": 9000 },
  });
  useAppStore.getState().openGameJournal({ game, tab: "playthroughs" });
  await act(() => root.render(<GameJournalHost />));
  expect(
    document.querySelectorAll('.journal-tabs [role="tab"]'),
  ).toHaveLength(0);
  expect(document.querySelector(".journal-card h3")?.textContent).toBe(
    "Default playthrough",
  );
  expect(document.body.textContent).toContain("1 hr 15 min");
  await click("New playthrough");
  await type(
    document.querySelector<HTMLInputElement>(
      '[aria-label="New playthrough name"]',
    )!,
    "Replay",
  );
  await clickLabel("Create playthrough");
  expect(document.body.textContent).toContain("Replay");
  expect(document.body.textContent).toContain("For new sessions");
  expect(useAppStore.getState().recentSessions[0]).toEqual(oldSession);
  expect(document.querySelector(".journal-card h3")?.textContent).toBe(
    "Replay",
  );
  expect(document.querySelectorAll(".journal-entry")).toHaveLength(0);
  await click("Default playthrough");
  expect(document.querySelectorAll(".journal-entry")).toHaveLength(1);
  await click("Use for new sessions");
  expect(document.body.textContent).toContain("1 hr 15 min");
  expect(
    getGameJournal(useAppStore.getState(), game).activePlaythroughId,
  ).toBeNull();
  expect(useAppStore.getState().recentSessions[0]).toEqual(oldSession);
});

it("keeps the empty default tab reachable as a destination for new sessions", async () => {
  const state = useAppStore.getState;
  state().updateGameJournal(game, { note: "" });
  state().openGameJournal({ game, tab: "playthroughs" });
  await act(() => root.render(<GameJournalHost />));
  await click("Default playthrough");
  expect(document.querySelector(".journal-card h3")?.textContent).toBe(
    "Default playthrough",
  );
  expect(getGameJournal(state(), game).activePlaythroughId).toBe(second);
  await click("Use for new sessions");
  expect(getGameJournal(state(), game).activePlaythroughId).toBeNull();
  expect(document.querySelector(".journal-card")?.textContent).toContain(
    "For new sessions",
  );
  expect(
    document.querySelectorAll('.journal-tabs [role="tab"]'),
  ).toHaveLength(3);
});

it("keeps session pictures with the session and separates unassigned game media in the default tab", async () => {
  vi.stubGlobal("__TAURI_INTERNALS__", {
    convertFileSrc: (path: string) => `asset://${path}`,
  });
  const startedAt = "2026-03-19T13:00:00Z";
  const session = {
    ...game,
    id: 51,
    exeName: "game.exe",
    startedAt,
    endedAt: "2026-03-19T14:00:00Z",
    durationSeconds: 3600,
    note: "The bridge",
  };
  const file = (name: string, minute: number): Screenshot => ({
    path: `C:/Pictures/Campaign/${name}`,
    name,
    folder: game.gameName,
    caption: name,
    previewPath: `C:/Preview/${name}.jpg`,
    bytes: 42,
    modifiedMs: 1,
    takenAtMs: Date.parse(startedAt) + minute * 60000,
  });
  const saved = file("session.jpg", 5);
  const old = file("before.jpg", -120);
  const linked: LinkedMedia = {
    ...file("clip.mp4", -60),
    gameKey: resolvedCanonicalGameKey(game),
    mediaKind: "video",
    mediaSource: "linked-file",
    sourceFolder: "",
    durationSeconds: 10,
    missing: false,
  };
  useAppStore.setState({ recentSessions: [session] });
  useAppStore.getState().updateGameJournal(game, { note: "" });
  useScreenshots.setState({
    files: [saved, old, { ...file("foreign.jpg", -90), folder: "Elsewhere" }],
  });
  useLinkedMedia.setState({
    files: [
      linked,
      { ...linked, ...old, mediaKind: "image" },
      { ...linked, ...file("missing.mp4", -45), missing: true },
    ],
  });
  useAppStore.getState().openGameJournal({ game, tab: "playthroughs" });
  await act(() => root.render(<GameJournalHost />));
  expect(document.body.textContent).not.toContain("Screenshots without a session");
  await click("Default playthrough");
  expect(document.body.textContent).toContain("The bridge");
  expect(
    document.querySelector(".journal-shots button")?.getAttribute("title"),
  ).toBe("session.jpg");
  expect(document.body.textContent).toContain("Screenshots without a session");
  await act(() =>
    document.querySelector<HTMLButtonElement>('[title="clip.mp4"]')!.click(),
  );
  expect(useScreenshotViewer.getState().shots).toEqual([linked, old]);
  closeScreenshotViewer();
  await act(() => {
    useAppStore.getState().assignSessionPlaythrough(session.id, first);
  });
  expect(document.querySelector(".journal-shots")).toBeNull();
  expect(document.body.textContent).toContain("Screenshots without a session");
  await click("First run");
  expect(document.body.textContent).not.toContain("Screenshots without a session");
  expect(document.body.textContent).toContain("The bridge");
  expect(
    document.querySelector(".journal-shots button")?.getAttribute("title"),
  ).toBe("session.jpg");
});

it("shows only the selected run and keeps the live session and destination on their original tab", async () => {
  const old = {
    ...game,
    id: 21,
    exeName: "game.exe",
    startedAt: "2026-09-11T12:00:00Z",
    endedAt: "2026-09-11T13:00:00Z",
    durationSeconds: 3600,
    playthroughId: first,
    note: "Before the final battle",
  };
  const running: ActiveSession = {
    ...game,
    id: 22,
    exeName: "game.exe",
    coverUrl: "",
    startedAt: new Date().toISOString(),
    checkpointedAt: new Date().toISOString(),
    playthroughId: second,
    note: "A new start",
  };
  useAppStore.setState({ recentSessions: [old], activeSessions: [running] });
  const state = useAppStore.getState;
  state().updateGameJournal(game, { note: "" });
  state().openGameJournal({ game, tab: "playthroughs" });
  await act(() => root.render(<GameJournalHost />));
  const tabs = () => [
    ...document.querySelectorAll<HTMLButtonElement>(
      '.journal-tabs [role="tab"]',
    ),
  ];
  const panel = () => document.querySelector("#journal-playthrough")!;
  const current = () =>
    tabs().find((tab) => tab.getAttribute("aria-selected") === "true")!;
  expect(tabs().map((tab) => tab.textContent)).toEqual([
    "Default playthrough",
    "First run",
    "Replay",
  ]);
  expect(current().textContent).toBe("Replay");
  expect(panel().querySelectorAll(".journal-card")).toHaveLength(1);
  expect(panel().textContent).toContain("A new start");
  expect(panel().textContent).not.toContain("Before the final battle");
  await act(() => {
    current().focus();
    current().dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }),
    );
  });
  expect(current().textContent).toBe("First run");
  expect(document.activeElement).toBe(current());
  expect(panel().querySelectorAll(".journal-entry")).toHaveLength(1);
  expect(panel().textContent).toContain("Before the final battle");
  expect(panel().textContent).not.toContain("A new start");
  expect(panel().textContent).toContain("First run reminder");
  await click("New playthrough");
  expect(document.querySelector("form")?.textContent).not.toContain(
    "Playing now",
  );
  await click("Cancel");
  await click("Replay");
  expect(panel().textContent).toContain("A new start");
  expect(getGameJournal(state(), game).activePlaythroughId).toBe(second);
  expect(state().activeSessions[0]).toEqual(running);
  expect(state().recentSessions[0]).toEqual(old);
});

it("marks a run 100%, then edits only its result from the card without losing the date", async () => {
  const state = useAppStore.getState;
  const journal = () => getGameJournal(state(), game);
  state().updateGameJournal(game, { status: "on-hold" });
  state().openGameJournal({ game, tab: "playthroughs", playthroughId: first });
  await act(() => root.render(<GameJournalHost />));
  await click("Mark finished");
  const option = (value: string) =>
    document.querySelector<HTMLInputElement>(
      `input[name=completion][value=${value}]`,
    )!;
  expect(option("finished").checked).toBe(true);
  await act(() => option("completed").click());
  await act(() =>
    document.querySelector<HTMLButtonElement>('form [type="submit"]')!.click(),
  );
  const completedAt = journal().playthroughs[0].completedAt;
  expect(completedAt).toBeTruthy();
  expect(journal().playthroughs[0].completion).toBe("completed");
  expect(document.querySelector(".journal-card")?.textContent).toContain(
    "100% completed",
  );
  expect(
    document
      .querySelector('.journal-tabs [aria-selected="true"]')
      ?.getAttribute("aria-description"),
  ).toBe("100% completed");
  await act(() =>
    document
      .querySelector<HTMLButtonElement>(
        '.journal-card button[title="Edit playthrough"]',
      )!
      .click(),
  );
  expect(option("completed").checked).toBe(true);
  await act(() => option("finished").click());
  await click("Save");
  expect(journal().playthroughs[0]).toMatchObject({
    completedAt,
    completion: "finished",
  });
  expect(journal().playthroughs[1].completedAt).toBeNull();
  expect(journal().activePlaythroughId).toBe(second);
  expect(journal().status).toBe("on-hold");
});

it("keeps the card open through completion and falls back after deleting the viewed tab", async () => {
  const api = useAppStore.getState();
  api.openGameJournal({ game, tab: "playthroughs", playthroughId: first });
  await act(() => root.render(<GameJournalHost />));
  await click("Mark finished");
  await act(() =>
    document.querySelector<HTMLButtonElement>('form [type="submit"]')!.click(),
  );
  expect(document.querySelector(".journal-card")?.textContent).toContain(
    "Finished",
  );
  expect(
    document.querySelector('.journal-tabs [aria-selected="true"]')?.textContent,
  ).toBe("First run");
  expect(document.querySelectorAll(".journal-card")).toHaveLength(1);
  const firstPill = [
    ...document.querySelectorAll<HTMLButtonElement>('.journal-tabs [role="tab"]'),
  ].find((el) => el.textContent?.trim() === "First run")!;
  await act(() => {
    firstPill.dispatchEvent(
      new MouseEvent("contextmenu", {
        bubbles: true,
        cancelable: true,
        clientX: 100,
        clientY: 40,
      }),
    );
  });
  const deleteMenuItem = [
    ...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'),
  ].find((el) => el.textContent?.trim() === "Delete")!;
  await act(() => deleteMenuItem.click());
  await click("Delete playthrough");
  expect(document.querySelector(".journal-card h3")?.textContent).toBe(
    "Replay",
  );
  expect(
    document.querySelector('.journal-tabs [aria-selected="true"]')?.textContent,
  ).toBe("Replay");
  expect(
    document.querySelectorAll('.journal-tabs [role="tab"]'),
  ).toHaveLength(2);
});

it("opens the Edit playthrough dialog when clicking the playthrough title and can revert a finished run to In progress", async () => {
  const api = useAppStore.getState();
  api.updatePlaythrough(game, first, {
    completedAt: "2026-03-19T12:00:00.000Z",
    completion: "finished",
  });
  api.openGameJournal({ game, tab: "playthroughs", playthroughId: first });
  await act(() => root.render(<GameJournalHost />));
  // No top-right "..." options button; pencil icon next to title is permanently visible.
  expect(
    document.querySelector('[aria-label="Playthrough options"]'),
  ).toBeNull();
  const titleButton = document.querySelector<HTMLButtonElement>(
    '.journal-card button[title="Edit playthrough"]',
  )!;
  const pencil = titleButton.querySelector("svg")!;
  expect(pencil).not.toBeNull();
  expect(pencil.getAttribute("class")).not.toContain("opacity-0");
  await act(() => titleButton.click());
  const input = document.querySelector<HTMLInputElement>(
    "form input[data-autofocus]",
  )!;
  expect(input).not.toBeNull();
  expect(input.value).toBe("First run");
  await type(input, "Blind run");
  // Revert finished status back to In progress -> date input disappears and completedAt clears.
  const playingOption = document.querySelector<HTMLInputElement>(
    'input[name=completion][value="playing"]',
  )!;
  expect(playingOption).not.toBeNull();
  await act(() => playingOption.click());
  expect(document.querySelector('form input[type="date"]')).toBeNull();
  await click("Save");
  expect(getGameJournal(useAppStore.getState(), game).playthroughs[0]).toMatchObject(
    {
      name: "Blind run",
      completedAt: null,
    },
  );
  expect(document.querySelector(".journal-card h3")?.textContent).toBe(
    "Blind run",
  );
});

it("shows a tooltip hint explaining why Finish/100% status is disabled on an empty default or live playthrough", async () => {
  const api = useAppStore.getState();
  // Empty default playthrough: no sessions yet.
  api.openGameJournal({ game, tab: "playthroughs", playthroughId: null });
  await act(() => root.render(<GameJournalHost />));
  await act(() =>
    document
      .querySelector<HTMLButtonElement>(
        '.journal-card button[title="Edit playthrough"]',
      )!
      .click(),
  );
  const finishedInput = document.querySelector<HTMLInputElement>(
    'input[name=completion][value="finished"]',
  )!;
  expect(finishedInput.disabled).toBe(true);
  expect(finishedInput.closest("label")?.getAttribute("title")).toContain(
    "No sessions in this playthrough yet",
  );
  await click("Cancel");

  // Running live session on the playthrough: disabled with stop/move hint.
  const running: ActiveSession = {
    ...game,
    id: 99,
    exeName: "game.exe",
    coverUrl: "",
    startedAt: "2026-03-19T14:00:00Z",
    checkpointedAt: "2026-03-19T14:15:00Z",
  };
  await act(() => {
    useAppStore.setState({ activeSessions: [running] });
  });
  await act(() =>
    document
      .querySelector<HTMLButtonElement>(
        '.journal-card button[title="Edit playthrough"]',
      )!
      .click(),
  );
  const finishedLive = document.querySelector<HTMLInputElement>(
    'input[name=completion][value="finished"]',
  )!;
  expect(finishedLive.disabled).toBe(true);
  expect(finishedLive.closest("label")?.getAttribute("title")).toContain(
    "A session is running on this playthrough",
  );
});

it("offers activation, Edit playthrough and Delete in a right-click context menu and activates on double-click", async () => {
  const api = useAppStore.getState();
  api.openGameJournal({ game, tab: "playthroughs", playthroughId: second });
  await act(() => root.render(<GameJournalHost />));
  const pillNamed = (name: string) =>
    [
      ...document.querySelectorAll<HTMLButtonElement>(
        '.journal-tabs [role="tab"]',
      ),
    ].find((el) => el.textContent?.trim() === name)!;

  // Already-active Replay pill does not repeat "Use for new sessions".
  await act(() => {
    pillNamed("Replay").dispatchEvent(
      new MouseEvent("contextmenu", {
        bubbles: true,
        cancelable: true,
        clientX: 160,
        clientY: 40,
      }),
    );
  });
  expect(
    [...document.querySelectorAll('[role="menuitem"]')].map((el) =>
      el.textContent?.trim(),
    ),
  ).toEqual(["Edit playthrough", "Delete"]);

  // Inactive default playthrough can be made active or edited, not deleted.
  await act(() => {
    pillNamed("Default playthrough").dispatchEvent(
      new MouseEvent("contextmenu", {
        bubbles: true,
        cancelable: true,
        clientX: 40,
        clientY: 40,
      }),
    );
  });
  const defaultItems = [
    ...document.querySelectorAll('[role="menuitem"]'),
  ].map((el) => el.textContent?.trim());
  expect(defaultItems).toEqual(["Use for new sessions", "Edit playthrough"]);
  const activateDefault = [
    ...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'),
  ].find((el) => el.textContent?.trim() === "Use for new sessions")!;
  await act(() => activateDefault.click());
  expect(getGameJournal(useAppStore.getState(), game).activePlaythroughId).toBeNull();

  // Double-clicking an inactive pill makes it active immediately.
  await act(() => {
    pillNamed("First run").dispatchEvent(
      new MouseEvent("dblclick", { bubbles: true, cancelable: true }),
    );
  });
  expect(getGameJournal(useAppStore.getState(), game).activePlaythroughId).toBe(
    first,
  );

  // Switch active back to Replay via double-click so First run shows Use for new sessions in menu.
  await act(() => {
    pillNamed("Replay").dispatchEvent(
      new MouseEvent("dblclick", { bubbles: true, cancelable: true }),
    );
  });
  expect(getGameJournal(useAppStore.getState(), game).activePlaythroughId).toBe(
    second,
  );

  // Right-click a named inactive pill -> Edit playthrough opens the Edit playthrough dialog.
  await act(() => {
    pillNamed("First run").dispatchEvent(
      new MouseEvent("contextmenu", {
        bubbles: true,
        cancelable: true,
        clientX: 120,
        clientY: 40,
      }),
    );
  });
  const namedItems = [...document.querySelectorAll('[role="menuitem"]')].map(
    (el) => el.textContent?.trim(),
  );
  expect(namedItems).toEqual([
    "Use for new sessions",
    "Edit playthrough",
    "Delete",
  ]);
  const editItem = [
    ...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'),
  ].find((el) => el.textContent?.trim() === "Edit playthrough")!;
  await act(() => editItem.click());
  const input = document.querySelector<HTMLInputElement>(
    "form input[data-autofocus]",
  )!;
  expect(input.value).toBe("First run");
  await type(input, "Challenge run");
  await click("Save");
  expect(getGameJournal(useAppStore.getState(), game).playthroughs[0].name).toBe(
    "Challenge run",
  );

  // Right-click -> Delete opens the delete confirmation dialog for that pill.
  await act(() => {
    pillNamed("Challenge run").dispatchEvent(
      new MouseEvent("contextmenu", {
        bubbles: true,
        cancelable: true,
        clientX: 120,
        clientY: 40,
      }),
    );
  });
  const deleteItem = [...document.querySelectorAll('[role="menuitem"]')].find(
    (el) => el.textContent?.trim() === "Delete",
  ) as HTMLButtonElement;
  await act(() => deleteItem.click());
  expect(document.querySelector("form")?.textContent).toContain(
    "Delete “Challenge run”",
  );
  await click("Delete playthrough");
  expect(
    getGameJournal(useAppStore.getState(), game).playthroughs.map(
      (p) => p.name,
    ),
  ).toEqual(["Replay"]);
});

it("keeps the only playthrough, its screenshot and notes together on finish, reopen and rename", async () => {
  vi.stubGlobal("__TAURI_INTERNALS__", {
    convertFileSrc: (path: string) => `asset://${path}`,
  });
  const session = {
    ...game,
    id: 8,
    exeName: "game.exe",
    startedAt: "2026-03-19T13:00:00Z",
    endedAt: "2026-03-19T13:25:00Z",
    durationSeconds: 1500,
    note: "The last boss",
  };
  useAppStore.setState({ gameJournals: {}, recentSessions: [session] });
  useScreenshots.setState({
    files: [
      {
        path: "C:/Pictures/Campaign/end.jpg",
        name: "end.jpg",
        folder: game.gameName,
        caption: "Credits",
        previewPath: "C:/Preview/end.jpg",
        bytes: 42,
        modifiedMs: 1,
        takenAtMs: Date.parse(session.startedAt) + 60000,
      },
    ],
  });
  const state = useAppStore.getState;
  state().updateGameJournal(game, { note: "Bow only" });
  const open = () => state().openGameJournal({ game, tab: "playthroughs" });
  open();
  await act(() => root.render(<GameJournalHost />));
  expect(document.querySelector(".journal-card h3")?.textContent).toBe(
    "Default playthrough",
  );
  await click("Mark finished");
  expect(document.querySelector('form input[type="date"]')).not.toBeNull();
  expect(document.querySelector("form")?.textContent).not.toContain(
    "Playthrough name",
  );
  expect(document.querySelector("form")?.textContent).toContain(
    "Default playthrough",
  );
  await act(() =>
    document.querySelector<HTMLButtonElement>('form [type="submit"]')!.click(),
  );
  await clickLabel("Close");
  await act(open);
  expect(
    document.querySelectorAll('.journal-tabs [role="tab"]'),
  ).toHaveLength(0);
  expect(document.querySelector(".journal-card h3")?.textContent).toBe(
    "Default playthrough",
  );
  expect(document.querySelector(".journal-card")?.textContent).toContain(
    "Finished",
  );
  expect(document.querySelector(".journal-entry")?.textContent).toContain(
    "The last boss",
  );
  expect(document.querySelector(".journal-pin")?.textContent).toContain(
    "Bow only",
  );
  expect(
    document.querySelector(".journal-shots button")?.getAttribute("title"),
  ).toBe("Credits");
  expect(state().recentSessions[0]).toBe(session);
  expect(getGameJournal(state(), game).playthroughs).toEqual([]);
  await act(() =>
    document
      .querySelector<HTMLButtonElement>(
        '.journal-card button[title="Edit playthrough"]',
      )!
      .click(),
  );
  await type(
    document.querySelector<HTMLInputElement>("form input[data-autofocus]")!,
    "Solo",
  );
  await click("Save");
  expect(getGameJournal(state(), game).defaultPlaythrough).toEqual({
    name: "Solo",
    completedAt: "2026-03-19T12:00:00.000Z",
    completion: "finished",
  });
  await click("New playthrough");
  await clickLabel("Create playthrough");
  expect(
    [...document.querySelectorAll('.journal-tabs [role="tab"]')].map(
      (e) => e.textContent,
    ),
  ).toEqual(["Solo", "Playthrough 2"]);
  await click("Solo");
  expect(document.querySelectorAll(".journal-entry")).toHaveLength(1);
  await click("Resume playthrough");
  expect(getGameJournal(state(), game)).toMatchObject({
    defaultPlaythrough: { name: "Solo", completedAt: null },
    activePlaythroughId: null,
  });
  expect(state().recentSessions[0]).toBe(session);
});

it("offers the first recap from a single status change without requiring notes", async () => {
  const old = {
    ...game,
    id: 99,
    exeName: "game.exe",
    startedAt: "2026-03-19T13:00:00Z",
    endedAt: "2026-03-19T13:25:00Z",
    durationSeconds: 1500,
  };
  useAppStore.setState({ gameJournals: {}, recentSessions: [old] });
  await act(() =>
    root.render(
      <>
        <ContextMenu open position={{ x: 0, y: 0 }} onClose={() => {}}>
          <GameJournalMenu game={game} onClose={() => {}} />
        </ContextMenu>
        <GameJournalHost />
      </>,
    ),
  );
  await click("Status");
  await click("Finished");
  expect(getGameJournal(useAppStore.getState(), game).playthroughs).toEqual([]);
  const action = useAppStore.getState().toasts[0].action!;
  expect(action.label).toBe("Finish playthrough");
  await act(() => action.run());
  expect(document.body.textContent).toContain("Longest session");
  expect(document.body.textContent).toContain("Default playthrough");
  expect(document.body.textContent).not.toContain("Playthrough 1");
  expect(document.body.textContent).toContain("25 min");
  expect(
    getGameJournal(useAppStore.getState(), game).defaultPlaythrough
      ?.completedAt,
  ).toMatch(/^2026-03-19/);
  await click("Undo completion");
  const entry = getGameJournal(useAppStore.getState(), game);
  expect(entry.activePlaythroughId).toBeNull();
  expect(entry.playthroughs).toEqual([]);
  expect(entry.defaultPlaythrough?.completedAt).toBeNull();
  expect(entry.status).toBe("finished");
});

it("opens the split preview at the chosen History session, including later sessions", async () => {
  const sessions = [3, 2, 1].map((id) => ({
    ...game,
    id,
    exeName: "game.exe",
    startedAt: `2026-03-0${id}T12:00:00Z`,
    endedAt: `2026-03-0${id}T13:00:00Z`,
    durationSeconds: 3600,
  }));
  useAppStore.setState({ gameJournals: {}, recentSessions: sessions });
  useAppStore.getState().openGameJournal({
    game,
    tab: "playthroughs",
    playthroughId: null,
    create: true,
    fromSessionId: 2,
  });
  await act(() => root.render(<GameJournalHost />));
  const checks = document.querySelectorAll<HTMLInputElement>("details input");
  expect([...checks].map((c) => c.checked)).toEqual([true, true, false]);
  await click("Cancel");
  expect(useAppStore.getState().recentSessions).toEqual(sessions);
});

it("previews the sessions after a break and lets the user exclude one before splitting", async () => {
  const sessions = [18, 17, 16, 1].map((id) => ({
    ...game,
    id,
    exeName: "game.exe",
    startedAt: id === 1 ? "2026-06-01T10:00:00Z" : `2026-10-${id}T12:00:00Z`,
    endedAt: id === 1 ? "2026-06-01T11:00:00Z" : `2026-10-${id}T13:00:00Z`,
    durationSeconds: 3600,
  }));
  useAppStore.setState({ gameJournals: {}, recentSessions: sessions });
  useAppStore.getState().openGameJournal({ game, tab: "playthroughs" });
  await act(() => root.render(<GameJournalHost />));
  await click("Start a new playthrough here");
  const checks = document.querySelectorAll<HTMLInputElement>("details input");
  expect([...checks].map((c) => c.checked)).toEqual([true, true, true, false]);
  await act(() => checks[1].click());
  expect(document.querySelector("form")?.textContent).toContain(
    "Custom selection",
  );
  await act(() =>
    document
      .querySelector<HTMLInputElement>('form > label input[type="checkbox"]')!
      .click(),
  );
  await act(() =>
    document
      .querySelector<HTMLInputElement>(
        "input[name=completion][value=completed]",
      )!
      .click(),
  );
  await clickLabel("Create playthrough");
  expect(
    getGameJournal(useAppStore.getState(), game).defaultPlaythrough?.completion,
  ).toBe("completed");
  const id = getGameJournal(useAppStore.getState(), game).activePlaythroughId;
  expect(id).toBeTruthy();
  expect(
    useAppStore.getState().recentSessions.map((s) => s.playthroughId),
  ).toEqual([id, undefined, id, undefined]);
  await act(() => useAppStore.getState().toasts[0].action!.run());
  expect(useAppStore.getState().recentSessions).toEqual(sessions);
});

it("edits the session's note and switches scopes without copying text into another note", async () => {
  useAppStore
    .getState()
    .openGameJournal({ game, tab: "note", playthroughId: first });
  await act(() => root.render(<GameJournalHost />));
  const textarea = document.querySelector("textarea")!;
  expect(textarea.value).toBe("First run reminder");
  await type(textarea, "Updated first run");
  await click("Save note");
  await click("Default playthrough");
  await click("General reminder");
  expect(document.querySelector("textarea")!.value).toBe("General reminder");
  await clickLabel("Close");
  const journal = getGameJournal(useAppStore.getState(), game);
  expect(journal.note).toBe("General reminder");
  expect(journal.playthroughs.find((p) => p.id === first)?.note).toBe(
    "Updated first run",
  );
  expect(journal.playthroughs.find((p) => p.id === second)?.note).toBe("");
});

it.each([true, false])(
  "opens the default note from the cover when the active playthrough has no note (another named note: %s)",
  async (hasOtherNote) => {
    if (!hasOtherNote)
      useAppStore.getState().updatePlaythrough(game, first, { note: "" });
    await act(() =>
      root.render(
        <>
          <GameJournalBadges game={game} />
          <GameJournalHost />
        </>,
      ),
    );
    await clickLabel("Read note for Campaign");
    expect(document.querySelector("textarea")?.value).toBe("General reminder");
    expect(useAppStore.getState().journalTarget?.playthroughId).toBeNull();
  },
);

it("rates a game from the card menu, shows the tier on the cover, and hides it by setting", async () => {
  await act(() =>
    root.render(
      <>
        <ContextMenu open position={{ x: 0, y: 0 }} onClose={() => {}}>
          <GameJournalMenu game={game} onClose={() => {}} />
        </ContextMenu>
        <GameJournalBadges game={game} />
      </>,
    ),
  );
  expect(document.querySelector('[aria-label^="Tier:"]')).toBeNull();
  await click("Tier");
  await click("A");
  expect(getGameJournal(useAppStore.getState(), game).tier).toBe("A");
  expect(document.querySelector('[aria-label="Tier: A"]')).not.toBeNull();

  await act(() => useAppStore.getState().setMyGamesShowTierBadges(false));
  expect(document.querySelector('[aria-label="Tier: A"]')).toBeNull();

  await click("Tier");
  await click("Clear tier");
  expect(getGameJournal(useAppStore.getState(), game).tier).toBeUndefined();
});

it("sets the status from the card menu in one click, ticks the current one, and clears it", async () => {
  const onClose = vi.fn();
  await act(() =>
    root.render(
      <>
        <ContextMenu open position={{ x: 0, y: 0 }} onClose={() => {}}>
          <GameJournalMenu game={game} onClose={onClose} />
        </ContextMenu>
        <GameJournalBadges game={game} />
      </>,
    ),
  );
  const menuLabels = [
    ...document.querySelectorAll("[data-context-menu-item]"),
  ].map((item) => item.textContent?.trim());
  expect(menuLabels.indexOf("Status")).toBe(menuLabels.indexOf("Tier") - 1);
  expect(document.querySelector('[aria-label^="Status:"]')).toBeNull();
  const statusItems = () => {
    const trigger = [
      ...document.querySelectorAll("[data-context-menu-item]"),
    ].find((item) => item.textContent?.trim() === "Status")!;
    return [
      ...document
        .getElementById(trigger.getAttribute("aria-controls")!)!
        .querySelectorAll("[data-context-menu-item]"),
    ];
  };

  await click("Status");
  expect(statusItems().map((item) => item.textContent?.trim())).toEqual([
    "In progress",
    "Endless",
    "On hold",
    "Finished",
    "100% completed",
    "DLC / Updates left",
    "Want to play",
    "Want to replay",
    "Dropped",
    "Not planned",
  ]);
  // Each status shows the icon it has on covers and filter pills.
  GAME_STATUS_LIST.forEach((status, index) =>
    expect(
      statusItems()[index].querySelector(`svg.${STATUS_ICONS[status]}`),
      status,
    ).not.toBeNull(),
  );
  expect(
    statusItems().every(
      (item) => item.getAttribute("aria-checked") === "false",
    ),
  ).toBe(true);

  await click("Finished");
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(getGameJournal(useAppStore.getState(), game).status).toBe("finished");
  expect(
    document.querySelector('[aria-label="Status: Finished"]'),
  ).not.toBeNull();

  await click("Status");
  expect(
    statusItems()
      .filter((item) => item.getAttribute("aria-checked") === "true")
      .map((item) => item.textContent?.trim()),
  ).toEqual(["Finished"]);
  expect(statusItems().at(-1)?.textContent?.trim()).toBe("Clear status");

  await click("Clear status");
  expect(onClose).toHaveBeenCalledTimes(2);
  expect(getGameJournal(useAppStore.getState(), game).status).toBeNull();
  expect(document.querySelector('[aria-label^="Status:"]')).toBeNull();
});

function menuLabels() {
  return [...document.querySelectorAll("[data-context-menu-item]")].map(
    (item) => item.textContent?.trim(),
  );
}

/** The items of an open submenu, found from its trigger. */
function submenuItems(label: string) {
  const trigger = [
    ...document.querySelectorAll("[data-context-menu-item]"),
  ].find((item) => item.textContent?.trim() === label)!;
  return [
    ...document
      .getElementById(trigger.getAttribute("aria-controls")!)!
      .querySelectorAll("[data-context-menu-item]"),
  ];
}

it("puts a game on another shelf from the card menu, keeps it on its shelves, and takes it off a ticked one", async () => {
  const state = () => useAppStore.getState();
  const rpgs = state().savePersonalShelf({ name: "RPGs" })!;
  const backlog = state().savePersonalShelf({ name: "Backlog" })!;
  // Filters fill this shelf; a pick by hand can't put a game on it.
  state().savePersonalShelf({
    name: "Unplayed",
    filters: { played: "unplayed" },
  });
  state().updateGameJournal(game, { shelfIds: [rpgs] });
  const onClose = vi.fn();
  await act(() =>
    root.render(
      <ContextMenu open position={{ x: 0, y: 0 }} onClose={() => {}}>
        <GameJournalMenu game={game} onClose={onClose} />
      </ContextMenu>,
    ),
  );
  // Right under Tier, the way Status sits right above it.
  expect(menuLabels().indexOf("Shelves")).toBe(
    menuLabels().indexOf("Tier") + 1,
  );
  const ticked = () =>
    submenuItems("Shelves")
      .filter((item) => item.getAttribute("aria-checked") === "true")
      .map((item) => item.textContent?.trim());

  await click("Shelves");
  // Favorites keeps its own item in the menu. New shelf closes the list.
  expect(
    submenuItems("Shelves").map((item) => item.textContent?.trim()),
  ).toEqual(["RPGs", "Backlog", "New shelf"]);
  expect(ticked()).toEqual(["RPGs"]);

  await click("Backlog");
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(getGameJournal(state(), game).shelfIds).toEqual([rpgs, backlog]);

  await click("Shelves");
  expect(ticked()).toEqual(["RPGs", "Backlog"]);
  await click("RPGs");
  expect(onClose).toHaveBeenCalledTimes(2);
  expect(getGameJournal(state(), game).shelfIds).toEqual([backlog]);
});

it("keeps Shelves in the card menu with only New shelf until a shelf takes games by hand, and leaves it out while shelves are switched off", async () => {
  const state = () => useAppStore.getState();
  await act(() =>
    root.render(
      <ContextMenu open position={{ x: 0, y: 0 }} onClose={() => {}}>
        <GameJournalMenu game={game} onClose={() => {}} />
      </ContextMenu>,
    ),
  );
  const shelfRows = () =>
    submenuItems("Shelves").map((item) => item.textContent?.trim());
  // No shelf yet: the first one starts from the game.
  expect(menuLabels().indexOf("Shelves")).toBe(
    menuLabels().indexOf("Tier") + 1,
  );
  await click("Shelves");
  expect(shelfRows()).toEqual(["New shelf"]);

  // Filters fill this shelf; it is no pick here.
  await act(() => {
    state().savePersonalShelf({
      name: "Unplayed",
      filters: { played: "unplayed" },
    });
  });
  expect(shelfRows()).toEqual(["New shelf"]);

  await act(() => {
    state().savePersonalShelf({ name: "Backlog" });
  });
  expect(shelfRows()).toEqual(["Backlog", "New shelf"]);

  // Appearance → Shelves off hides the shelf row and the Journal's shelf
  // buttons; the card menu follows.
  await act(() => state().setMyGamesShowShelves(false));
  expect(menuLabels()).not.toContain("Shelves");
  await act(() => state().setMyGamesShowShelves(true));
  expect(menuLabels()).toContain("Shelves");
});

/** A card menu row, found by the words it shows. */
function menuRow(label: string) {
  const row = [
    ...document.querySelectorAll<HTMLButtonElement>("[data-context-menu-item]"),
  ].find((item) => item.textContent?.trim() === label);
  expect(row, `no menu row labelled ${label}`).toBeDefined();
  return row!;
}

it("shows the game's status as the Status group's icon in the card menu, and the plain icon while it has none", async () => {
  await act(() =>
    root.render(
      <ContextMenu open position={{ x: 0, y: 0 }} onClose={() => {}}>
        <GameJournalMenu game={game} onClose={() => {}} />
      </ContextMenu>,
    ),
  );
  expect(
    menuRow("Status").querySelector("svg.lucide-circle-dot"),
  ).not.toBeNull();

  for (const status of GAME_STATUS_LIST) {
    await act(() => useAppStore.getState().updateGameJournal(game, { status }));
    // On hold: the pause icon, in the colour it has on the cover.
    const icon = menuRow("Status").querySelector(`svg.${STATUS_ICONS[status]}`);
    expect(icon, status).not.toBeNull();
    expect(icon!.getAttribute("class"), status).toContain(
      STATUS_TONES[status].text,
    );
    expect(
      menuRow("Status").querySelector("svg.lucide-circle-dot"),
      status,
    ).toBeNull();
  }

  await act(() =>
    useAppStore.getState().updateGameJournal(game, { status: null }),
  );
  expect(
    menuRow("Status").querySelector("svg.lucide-circle-dot"),
  ).not.toBeNull();
});

it("shows the picked tier's letter as the Tier group's icon in the card menu, in its cover colour, and the medal while there is none", async () => {
  await act(() =>
    root.render(
      <>
        <ContextMenu open position={{ x: 0, y: 0 }} onClose={() => {}}>
          <GameJournalMenu game={game} onClose={() => {}} />
        </ContextMenu>
        <GameJournalBadges game={game} />
      </>,
    ),
  );
  expect(menuRow("Tier").querySelector("svg.lucide-medal")).not.toBeNull();

  for (const tier of GAME_TIERS) {
    await act(() => useAppStore.getState().setGameTier(game, tier));
    // S tier: the S, in the colour the cover badge gives it.
    const letter = menuRow("Tier").querySelector("[data-tier]");
    expect(letter?.getAttribute("data-tier"), tier).toBe(tier);
    expect(letter!.className, tier).toContain(TIER_TONES[tier]);
    expect(
      document.querySelector(`[aria-label="Tier: ${tier}"]`)!.className,
      tier,
    ).toContain(TIER_TONES[tier]);
    expect(menuRow("Tier").querySelector("svg.lucide-medal"), tier).toBeNull();
  }

  // The letter is not part of the row's text: typing T still finds Tier.
  await act(() => menuRow("Add to Favorites").focus());
  await act(() =>
    document.activeElement!.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "t",
        bubbles: true,
        cancelable: true,
      }),
    ),
  );
  expect(document.activeElement).toBe(menuRow("Tier"));

  await act(() => useAppStore.getState().setGameTier(game, null));
  expect(menuRow("Tier").querySelector("svg.lucide-medal")).not.toBeNull();
});

it("colours each letter in the card menu's Tier submenu in its cover colour, and only the letter", async () => {
  await act(() =>
    root.render(
      <ContextMenu open position={{ x: 0, y: 0 }} onClose={() => {}}>
        <GameJournalMenu game={game} onClose={() => {}} />
      </ContextMenu>,
    ),
  );
  await click("Tier");
  const rows: Record<GameTier, string> = {
    S: "S – Best",
    A: "A",
    B: "B",
    C: "C",
    D: "D",
    F: "F – Worst",
  };
  for (const tier of GAME_TIERS) {
    const row = menuRow(rows[tier]);
    const coloured = [row, ...row.querySelectorAll("*")].filter((element) =>
      textColours(element).includes(TIER_TONES[tier]),
    );
    // "S" in the S colour; "– Best" keeps the row's own text colour.
    expect(
      coloured.map((element) => element.textContent),
      tier,
    ).toEqual([tier]);
    // No second colour on the letter that could win over it.
    expect(textColours(coloured[0]), tier).toEqual([TIER_TONES[tier]]);
  }
});

it("shows the cover's yellow star on the card menu's favourite item while the game is a favourite, and the plain star otherwise", async () => {
  await act(() =>
    root.render(
      <>
        <ContextMenu open position={{ x: 0, y: 0 }} onClose={() => {}}>
          <GameJournalMenu game={game} onClose={() => {}} />
        </ContextMenu>
        <GameJournalBadges game={game} />
      </>,
    ),
  );
  const plain = () =>
    menuRow("Add to Favorites").querySelector("svg.lucide-star")!;
  expect(plain().getAttribute("fill")).toBe("none");
  expect(textColours(plain())).toEqual(["text-text-muted"]);

  await act(() =>
    useAppStore.getState().updateGameJournal(game, { favorite: true }),
  );
  const star = menuRow("Remove from Favorites").querySelector(
    "svg.lucide-star",
  )!;
  // Filled, in the yellow of the cover's star.
  expect(star.getAttribute("fill")).toBe("currentColor");
  expect(textColours(star)).toEqual(
    textColours(document.querySelector('[aria-label="Favorite"]')!),
  );

  await act(() =>
    useAppStore.getState().updateGameJournal(game, { favorite: false }),
  );
  expect(plain().getAttribute("fill")).toBe("none");
});

/** Text colour utilities on an element; sizes and alignment don't count. */
function textColours(element: Element) {
  return [...element.classList].filter(
    (name) =>
      name.startsWith("text-") &&
      !/^text-(xs|sm|base|lg|\d?xl|left|center|right|justify|start|end|wrap|nowrap|balance|pretty|ellipsis|clip|\[\d+(\.\d+)?(px|rem|em)\])$/.test(
        name,
      ),
  );
}

it("colours the cover's favourite star amber and each tier letter in its tier colour, with no second text colour that could win over it", async () => {
  useAppStore.getState().updateGameJournal(game, {
    status: "on-hold",
    favorite: true,
  });
  await act(() => root.render(<GameJournalBadges game={game} />));
  for (const tier of GAME_TIERS) {
    await act(() => useAppStore.getState().setGameTier(game, tier));
    // Tailwind orders same-kind classes alphabetically, not by their place in
    // the class list: a second colour, like the white "text-white", would
    // beat "text-amber-300" and "text-tier-s" alike.
    expect(
      textColours(document.querySelector('[aria-label="Favorite"]')!),
    ).toEqual(["text-favorite"]);
    expect(
      textColours(document.querySelector(`[aria-label="Tier: ${tier}"]`)!),
      tier,
    ).toEqual([TIER_TONES[tier]]);
  }
  // Every other badge has at most one colour of its own as well.
  const row = document.querySelector(
    '[aria-label="Status: On hold"]',
  )!.parentElement!;
  for (const badge of row.children)
    expect(
      textColours(badge).length,
      badge.getAttribute("title") ?? "",
    ).toBeLessThanOrEqual(1);
});

/** The colour a styles.css variable holds for the black cover badge (it keeps
 *  the dark theme's in both themes), for the light theme, and the light
 *  theme's menu surface. */
function journalColours(name: string) {
  const styles = readFileSync("src/styles.css", "utf8").replace(
    /\/\*[\s\S]*?\*\//g,
    "",
  );
  const rules = [...styles.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(
    ([, selector, body]) => ({
      selectors: selector.split(",").map((part) => part.trim()),
      body,
    }),
  );
  const rgb = (body: string | undefined, variable: string) =>
    body
      ?.match(new RegExp(`${variable}:\\s*(\\d+) (\\d+) (\\d+);`))
      ?.slice(1)
      .map(Number);
  const badge = rules.find(
    (rule) =>
      rule.selectors.includes(".status-on-dark") && rule.body.includes(name),
  );
  const paper = rules.find(
    (rule) =>
      rule.selectors.includes(':root[data-theme="light"]') &&
      rule.body.includes("--color-surface:"),
  );
  return {
    onBadge: rgb(badge?.body, name),
    onPaper: rgb(paper?.body, name),
    paper: rgb(paper?.body, "--color-surface")!,
  };
}

/** WCAG contrast ratio between two sRGB colours. */
function contrast(a: number[], b: number[]) {
  const luminance = (colour: number[]) => {
    const [r, g, bl] = colour.map((value) => {
      const channel = value / 255;
      return channel <= 0.03928
        ? channel / 12.92
        : ((channel + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

it("keeps each status's cover colour on the black cover badge in both themes, and gives the light theme darker ones that read on its menus", () => {
  for (const status of GAME_STATUS_LIST) {
    const colours = journalColours(`--color-status-${status}`);
    expect(colours.onBadge, status).toBeDefined();
    expect(colours.onPaper, status).toBeDefined();
    // An icon, not text: WCAG asks 3:1 against what is next to it.
    expect(
      contrast(colours.onPaper!, colours.paper),
      status,
    ).toBeGreaterThanOrEqual(3);
  }
});

it("keeps each tier's cover colour on the black cover badge in both themes, and gives the light theme darker ones that read on its menus", () => {
  for (const tier of GAME_TIERS) {
    const colours = journalColours(`--color-tier-${tier.toLowerCase()}`);
    expect(colours.onBadge, tier).toBeDefined();
    expect(colours.onPaper, tier).toBeDefined();
    // Text contrast (WCAG AA) on the light theme's menus.
    expect(
      contrast(colours.onPaper!, colours.paper),
      tier,
    ).toBeGreaterThanOrEqual(4.5);
  }
});

it("keeps the cover's yellow star in both themes, and gives the light theme a deeper yellow that stands out on its menus", () => {
  const colours = journalColours("--color-favorite");
  expect(colours.onBadge).toBeDefined();
  expect(colours.onPaper).toBeDefined();
  // An icon, not text: WCAG asks 3:1 against what is next to it.
  expect(contrast(colours.onPaper!, colours.paper)).toBeGreaterThanOrEqual(3);
});

it.each(GAME_STATUS_LIST)(
  "shows %s on the cover as its icon, with the name only in the tooltip",
  async (status) => {
    useAppStore.getState().updateGameJournal(game, { status });
    await act(() => root.render(<GameJournalBadges game={game} />));
    const label = `Status: ${gameStatusLabel(status)}`;
    const badge = document.querySelector(`[aria-label="${label}"]`);
    expect(badge).not.toBeNull();
    expect(badge!.getAttribute("title")).toBe(label);
    expect(badge!.querySelector(`svg.${STATUS_ICONS[status]}`)).not.toBeNull();
    // The name never sits on the cover, so long names ("Will ich nochmal
    // spielen") can't push the other badges off it.
    expect(container.textContent).not.toContain(gameStatusLabel(status));
  },
);

it("puts the status first on the cover, before the note, favorite and tier badges", async () => {
  useAppStore.getState().updateGameJournal(game, {
    status: "on-hold",
    note: "Boss at the bridge",
    favorite: true,
  });
  useAppStore.getState().setGameTier(game, "S");
  await act(() => root.render(<GameJournalBadges game={game} />));
  // The status always sits in the same spot, whatever other badges a card has.
  const row = document.querySelector(
    '[aria-label="Status: On hold"]',
  )!.parentElement!;
  expect([...row.children].map((badge) => badge.getAttribute("title"))).toEqual(
    ["Status: On hold", "Read note", "Favorite", "Tier: S"],
  );
});

it("gives every status its own colour, never the accent colour, and keeps green away from In progress", () => {
  const colours = GAME_STATUS_LIST.map((status) => STATUS_TONES[status].text);
  expect(new Set(colours).size).toBe(GAME_STATUS_LIST.length);
  for (const colour of colours) expect(colour).not.toMatch(/accent/);
  // A running game's card turns green ("Running"), so a green In progress
  // badge would read as running. The dark theme block comes first.
  const styles = readFileSync("src/styles.css", "utf8");
  const value = (name: string) =>
    styles.match(new RegExp(`${name}:\\s*([^;]+);`))?.[1];
  expect(value("--color-status-playing")).toBeDefined();
  expect(value("--color-status-playing")).not.toBe(value("--color-success"));
});

it("shows only the running session's playthrough note when switching assignments in Now Playing", async () => {
  const session: ActiveSession = {
    ...game,
    id: 7,
    playthroughId: first,
    exeName: "game.exe",
    coverUrl: "",
    startedAt: "2026-09-14T10:00:00Z",
    checkpointedAt: "2026-09-14T10:01:00Z",
  };
  useAppStore.setState({ activeSessions: [session] });
  function NowPlaying() {
    const running = useAppStore((state) => state.activeSessions[0]);
    return (
      <>
        <ActiveGameHero
          session={running}
          elapsedSeconds={60}
          recentSessions={[]}
          showDurationDays={false}
          exeCache={new Map()}
          resolveIgdbId={() => undefined}
          archivedGameSeconds={{}}
          playtimeAdjustments={{}}
          statusLabel="Now playing"
        />
        <GameJournalHost />
      </>
    );
  }
  await act(() => root.render(<NowPlaying />));
  expect(container.textContent).toContain("First run reminder");
  expect(container.textContent).not.toContain("General reminder");

  await clickLabel("Playthrough for session 7");
  await click("Replay");
  expect(useAppStore.getState().activeSessions[0].playthroughId).toBe(second);
  expect(container.textContent).not.toContain("First run reminder");
  expect(container.textContent).not.toContain("General reminder");
  expect(container.querySelector('[title="Open this note"]')).toBeNull();
  await click("Playthroughs");
  expect(document.querySelector("textarea")).toBeNull();
  expect(document.body.textContent).toContain(
    "Add a note — goals, plans, or reminders…",
  );
  expect(useAppStore.getState().journalTarget?.playthroughId).toBe(second);
  await clickLabel("Close");

  await clickLabel("Playthrough for session 7");
  await click("Default playthrough");
  expect(container.textContent).toContain("General reminder");
  await click("General reminder");
  expect(document.querySelector("textarea")?.value).toBe("General reminder");
  expect(useAppStore.getState().journalTarget?.playthroughId).toBeNull();
  expect(getGameJournal(useAppStore.getState(), game).activePlaythroughId).toBe(
    second,
  );
});

it("changes a recorded session's assignment without changing the next-session default", async () => {
  const session = {
    ...game,
    id: 7,
    playthroughId: first,
    exeName: "game.exe",
    startedAt: "2026-09-13T10:00:00Z",
    endedAt: "2026-09-13T11:00:00Z",
    durationSeconds: 3600,
  };
  useAppStore.setState({ recentSessions: [session] });
  await act(() => root.render(<SessionPlaythroughPicker session={session} />));
  await clickLabel("Playthrough for session 7");
  await click("Default playthrough");
  expect(
    useAppStore.getState().recentSessions[0].playthroughId,
  ).toBeUndefined();
  expect(useAppStore.getState().recentSessions[0].durationSeconds).toBe(3600);
  expect(getGameJournal(useAppStore.getState(), game).activePlaythroughId).toBe(
    second,
  );
});

it("keeps a log of session notes for running and recorded sessions", async () => {
  const session = {
    ...game,
    id: 9,
    exeName: "game.exe",
    startedAt: "2026-09-13T10:00:00Z",
    endedAt: "2026-09-13T11:00:00Z",
    durationSeconds: 3600,
  };
  const running: ActiveSession = {
    ...game,
    id: 10,
    coverUrl: "",
    exeName: "game.exe",
    startedAt: new Date().toISOString(),
    checkpointedAt: new Date().toISOString(),
  };
  useAppStore.setState({
    recentSessions: [session],
    activeSessions: [running],
  });
  useAppStore
    .getState()
    .openGameJournal({ game, tab: "playthroughs", playthroughId: null });
  await act(() => root.render(<GameJournalHost />));
  const labelled = (label: string) => [
    ...document.querySelectorAll<HTMLButtonElement>(`[aria-label="${label}"]`),
  ];
  const editor = () =>
    document.querySelector<HTMLTextAreaElement>(
      'textarea[aria-label="Session note"]',
    );
  const press = (key: string) =>
    act(() =>
      editor()!.dispatchEvent(
        new KeyboardEvent("keydown", { key, bubbles: true }),
      ),
    );
  expect(labelled("Add session note")).toHaveLength(2);
  for (const row of document.querySelectorAll(".journal-entry")) {
    const note = row.querySelector(".journal-memo button");
    expect(note?.textContent).toBe("Add session note");
    expect(row.querySelectorAll(".journal-tools button")).toHaveLength(1);
    expect(row.querySelector(".journal-length")).not.toBeNull();
  }

  // The recorded session: Enter saves the trimmed text.
  await act(() => labelled("Add session note")[1].click());
  expect(document.activeElement).toBe(editor());
  await type(editor()!, "  Beat the bridge boss  ");
  await press("Enter");
  expect(editor()).toBeNull();
  expect(useAppStore.getState().recentSessions[0].note).toBe(
    "Beat the bridge boss",
  );
  expect(document.body.textContent).toContain("Beat the bridge boss");
  expect(labelled("Edit session note")[0].textContent).toBe(
    "Beat the bridge boss",
  );

  // Escape throws the change away and keeps the journal open.
  await act(() => labelled("Edit session note")[0].click());
  await type(editor()!, "Something else");
  await press("Escape");
  expect(editor()).toBeNull();
  expect(useAppStore.getState().recentSessions[0].note).toBe(
    "Beat the bridge boss",
  );
  expect(useAppStore.getState().journalTarget).not.toBeNull();

  // The running session keeps its note until it ends.
  await act(() => labelled("Add session note")[0].click());
  await type(editor()!, "Halfway through chapter 3");
  await press("Enter");
  expect(useAppStore.getState().activeSessions[0].note).toBe(
    "Halfway through chapter 3",
  );

  // An empty note removes it.
  await act(() => labelled("Edit session note")[1].click());
  await type(editor()!, "   ");
  await press("Enter");
  expect(useAppStore.getState().recentSessions[0]).toEqual(session);
  expect("note" in useAppStore.getState().recentSessions[0]).toBe(false);
});

it("caps session notes and refuses sessions that are gone", () => {
  const session = {
    ...game,
    id: 9,
    exeName: "game.exe",
    startedAt: "2026-09-13T10:00:00Z",
    endedAt: "2026-09-13T11:00:00Z",
    durationSeconds: 3600,
  };
  useAppStore.setState({ recentSessions: [session] });
  expect(useAppStore.getState().setSessionNote(9, "a".repeat(1500))).toBe(true);
  expect(useAppStore.getState().recentSessions[0].note).toHaveLength(1000);
  expect(useAppStore.getState().setSessionNote(99, "Lost")).toBe(false);
});

it("starts a playthrough directly in Now Playing with the running session and undo", async () => {
  const fresh = { gameId: -3, source: "custom" as const, gameName: "Fresh" };
  const running: ActiveSession = {
    ...fresh,
    id: 11,
    coverUrl: "",
    exeName: "fresh.exe",
    startedAt: new Date().toISOString(),
    checkpointedAt: new Date().toISOString(),
  };
  useAppStore.setState({ activeSessions: [running] });
  await act(() =>
    root.render(
      <>
        <SessionPlaythroughPicker session={running} />
        <GameJournalHost />
      </>,
    ),
  );
  await click("New playthrough");
  const journal = getGameJournal(useAppStore.getState(), fresh);
  expect(journal.playthroughs).toHaveLength(1);
  expect(journal.activePlaythroughId).toBe(journal.playthroughs[0].id);
  expect(useAppStore.getState().activeSessions[0].playthroughId).toBe(
    journal.activePlaythroughId,
  );
  expect(useAppStore.getState().journalTarget).toBeNull();
  await act(() => useAppStore.getState().toasts.at(-1)!.action!.run());
  expect(
    getGameJournal(useAppStore.getState(), fresh).playthroughs,
  ).toHaveLength(0);
  expect(useAppStore.getState().activeSessions[0]).toEqual(running);
});

// docs/history-ranges-plan.md 34: the game goes to the search box as a chip.
it("opens My History filtered to the game, as a chip rather than search text", async () => {
  const session = {
    ...game,
    id: 9,
    exeName: "game.exe",
    startedAt: "2026-09-13T10:00:00Z",
    endedAt: "2026-09-13T11:00:00Z",
    durationSeconds: 3600,
  };
  useAppStore.setState({ recentSessions: [session] });
  useAppStore
    .getState()
    .openGameJournal({ game, tab: "playthroughs", playthroughId: null });
  await act(() => root.render(<GameJournalHost />));
  await click("Show full history");
  const state = useAppStore.getState();
  expect(state.activeView).toBe("history");
  expect(state.historyGameKey).not.toBeNull();
  expect(state.historyGameName).toBe("Campaign");
  expect(state.historyQuery).toBe("");
});

it("asks the playthrough's note for what lasts and sends where you stopped to the session", async () => {
  useAppStore.getState().openGameJournal({ game, tab: "note" });
  await act(() => root.render(<GameJournalHost />));
  const note = document.querySelector<HTMLTextAreaElement>("#journal-note")!;
  expect(note.placeholder).toMatch(/goals/i);
  expect(note.placeholder).not.toMatch(/where did you stop/i);
  const heading = document.querySelector("#journal-note-heading")!;
  expect(heading.nextElementSibling?.textContent).toMatch(
    /add where you left off to each session/i,
  );
});
