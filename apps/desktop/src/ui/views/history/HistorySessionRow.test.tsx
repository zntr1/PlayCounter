// @vitest-environment happy-dom
import type { Session } from "@playcounter/shared";
import { getSessionGameKey } from "@playcounter/core/historyStats";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useAppStore } from "../../../store";
import { HistorySessionRow } from "./HistorySessionRow";

type RowProps = Partial<Parameters<typeof HistorySessionRow>[0]>;

let root: Root;
let container: HTMLDivElement;

const session: Session = {
  id: 5,
  gameId: -1,
  source: "custom",
  gameName: "Hollow Knight",
  exeName: "hollow_knight.exe",
  startedAt: "2026-10-14T18:00:00Z",
  endedAt: "2026-10-14T20:00:00Z",
  durationSeconds: 7200,
};

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  localStorage.clear();
  useAppStore.setState(useAppStore.getInitialState(), true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

async function renderRow(props: RowProps = {}, shown: Session = session) {
  useAppStore.setState({ recentSessions: [shown] });
  const Row = () => (
    <HistorySessionRow
      session={useAppStore((s) => s.recentSessions[0])}
      resolveIgdbId={() => undefined}
      selectedGameKey={null}
      onFilterGame={() => {}}
      onClearGameFilter={() => {}}
      onRequestDelete={() => {}}
      {...props}
    />
  );
  await act(() => root.render(<Row />));
}

const editor = () =>
  container.querySelector<HTMLTextAreaElement>(
    'textarea[aria-label="Session note"]',
  );

async function write(value: string) {
  await act(() => {
    Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value",
    )!.set!.call(editor(), value);
    editor()!.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(() =>
    editor()!.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    ),
  );
}

it("adds a note to one session and shows it under the session", async () => {
  await renderRow();
  expect(editor()).toBeNull();
  await act(() =>
    container
      .querySelector<HTMLButtonElement>('[aria-label="Add session note"]')!
      .click(),
  );
  await write("Beat Hornet on the third try");
  expect(useAppStore.getState().recentSessions[0].note).toBe(
    "Beat Hornet on the third try",
  );
  expect(container.textContent).toContain("Beat Hornet on the third try");
  expect(
    container.querySelector('[aria-label="Edit session note"]'),
  ).not.toBeNull();

  // Clicking the note opens it again.
  await act(() =>
    container
      .querySelector<HTMLButtonElement>('[title="Edit session note"]')!
      .click(),
  );
  expect(editor()!.value).toBe("Beat Hornet on the third try");
});

async function openMenu() {
  await act(() =>
    container.querySelector("[data-history-session-row]")!.dispatchEvent(
      new MouseEvent("contextmenu", {
        bubbles: true,
        clientX: 5,
        clientY: 5,
      }),
    ),
  );
  return menuItems();
}

const menuItems = () =>
  [...document.querySelectorAll('[role="menuitem"]')].map(
    (item) => item.textContent,
  );

function menuButton(label: string) {
  const button = [
    ...document.querySelectorAll<HTMLButtonElement>(
      '[role="menuitem"], [role="menuitemradio"]',
    ),
  ].find((item) => item.textContent?.startsWith(label));
  expect(button, label).toBeDefined();
  return button!;
}

async function choose(label: string) {
  await act(() => menuButton(label).click());
}

const changeProps = (canCombine: boolean): RowProps => ({
  onRequestEdit: () => {},
  onRequestSplit: () => {},
  onRequestCombine: () => {},
  canCombine,
});

const sessionActions = [
  expect.stringMatching(/^Edit session…\s*Time & counters$/),
  "Add session note",
  "Playthrough",
  "Split session…",
  "Combine with…",
  "Open game details",
  "Show only this game",
  "Delete session…",
];

it("shows time and counters first, even before a session has counts", async () => {
  const onRequestEdit = vi.fn();
  await renderRow({ ...changeProps(true), onRequestEdit });
  expect(await openMenu()).toEqual(sessionActions);
  const menu = document.querySelector('[role="menu"]')!;
  expect(menu.textContent).toMatch(
    /^This session.*Hollow KnightOpen game details/,
  );
  expect(menu.querySelector('[aria-haspopup="menu"]')?.textContent).toBe(
    "Playthrough",
  );
  await choose("Edit session…");
  expect(onRequestEdit).toHaveBeenCalledWith(session);
  expect(menuItems()).toEqual([]);
});

it("opens General for a history-only game from its title, cover or menu", async () => {
  useAppStore.setState({ activeView: "history", historyGameKey: "keep" });
  await renderRow(
    {
      metadata: {
        gameName: "Hollow Knight",
        source: "custom",
        coverUrl: "cover.png",
      },
      resolveIgdbId: () => 123,
    },
    { ...session, gameName: undefined },
  );
  const links = container.querySelectorAll<HTMLButtonElement>(
    '[aria-label="Open details for Hollow Knight"]',
  );
  expect(links).toHaveLength(2);
  expect(links[0].querySelector("img")).not.toBeNull();
  expect(links[1].textContent).toBe("Hollow Knight");
  for (const link of [...links, null]) {
    if (link) await act(() => link.click());
    else {
      await openMenu();
      await choose("Open game details");
    }
    expect(useAppStore.getState()).toMatchObject({
      activeView: "history",
      historyGameKey: "keep",
      journalTarget: {
        tab: "general",
        game: {
          gameId: -1,
          source: "custom",
          gameName: "Hollow Knight",
          coverUrl: "cover.png",
          igdbId: 123,
        },
      },
    });
    expect(menuItems()).toEqual([]);
    useAppStore.getState().openGameJournal(null);
  }
});

it("toggles the filter for the selected game", async () => {
  const onFilterGame = vi.fn();
  const onClearGameFilter = vi.fn();
  await renderRow({ onFilterGame, onClearGameFilter });
  await openMenu();
  await choose("Show only this game");
  const selectedGameKey = getSessionGameKey(session);
  expect(onFilterGame).toHaveBeenCalledWith(selectedGameKey, "Hollow Knight");
  await renderRow({ onFilterGame, onClearGameFilter, selectedGameKey });
  expect(await openMenu()).not.toContain("Show only this game");
  await choose("Clear game filter");
  expect(onClearGameFilter).toHaveBeenCalledOnce();
  expect(onFilterGame).toHaveBeenCalledOnce();
});

it("hides Combine when the game has no session right before or after", async () => {
  await renderRow(changeProps(false));
  const items = await openMenu();
  expect(items).toContain("Split session…");
  expect(items).not.toContain("Combine with…");
});

it("hides Split for a session under two minutes", async () => {
  await renderRow(changeProps(true), {
    ...session,
    endedAt: "2026-10-14T18:01:59Z",
    durationSeconds: 119,
  });
  const items = await openMenu();
  expect(items[0]).toContain("Edit session…");
  expect(items).not.toContain("Split session…");
});

it("opens the selected counter from a session's count chip", async () => {
  const onRequestEdit = vi.fn();
  const entry = { ...session, counts: { deaths: 3 } };
  await renderRow({ onRequestEdit }, entry);
  await act(() =>
    container
      .querySelector<HTMLButtonElement>(
        'button[aria-label^="Deaths in this session: 3"]',
      )!
      .click(),
  );
  expect(onRequestEdit).toHaveBeenCalledWith(entry, "deaths");
});

it("opens Edit session from the pencil next to the note", async () => {
  const onRequestEdit = vi.fn();
  await renderRow({ ...changeProps(true), onRequestEdit });
  await act(() =>
    container
      .querySelector<HTMLButtonElement>('[aria-label="Edit session"]')!
      .click(),
  );
  expect(onRequestEdit).toHaveBeenCalledWith(session);
});

it("shows Note, Edit and More on the row and keeps Delete in the menu", async () => {
  await renderRow(changeProps(true));
  const hoverButtons = [
    ...container.querySelectorAll<HTMLButtonElement>(
      "[data-history-session-row] > div:last-of-type > button",
    ),
  ].map((button) => button.getAttribute("aria-label"));
  expect(hoverButtons).toEqual([
    "Add session note",
    "Edit session",
    "More actions for Hollow Knight",
  ]);

  const more = container.querySelector<HTMLButtonElement>(
    '[aria-label="More actions for Hollow Knight"]',
  )!;
  await act(() => more.click());
  expect(menuItems()).toEqual(sessionActions);
  await choose("Playthrough");
  expect(more.getAttribute("aria-expanded")).toBe("true");
  // Keep the action strip in the layout when focus moves to the flyout.
  expect(more.parentElement!.classList.contains("hidden")).toBe(false);
  expect(document.querySelector('[role="menuitemradio"]')).toBeNull();
  await choose("Start a new playthrough here…");
  expect(more.getAttribute("aria-expanded")).toBe("false");
  expect(useAppStore.getState().journalTarget).toMatchObject({
    game: { gameId: session.gameId },
    playthroughId: null,
    create: true,
    fromSessionId: session.id,
  });
});

it("moves just this session and targets its new playthrough for notes and management", async () => {
  const named = useAppStore
    .getState()
    .createPlaythrough(session, "Steel Soul")!;
  await renderRow();
  await openMenu();
  expect(menuItems()).not.toContain("Edit playthrough note…");
  await choose("Playthrough");
  expect(menuButton("Default playthrough").getAttribute("aria-checked")).toBe(
    "true",
  );
  await choose("Steel Soul");
  expect(useAppStore.getState().recentSessions[0].playthroughId).toBe(named);
  expect(menuItems()).toEqual([]);
  for (const [action, tab] of [
    ["Edit playthrough note…", "note"],
    ["Manage playthroughs…", "playthroughs"],
  ]) {
    await openMenu();
    await choose("Playthrough");
    expect(menuButton("Steel Soul").getAttribute("aria-checked")).toBe("true");
    await choose(action);
    expect(useAppStore.getState().journalTarget).toMatchObject({
      tab,
      playthroughId: named,
      game: { gameId: session.gameId },
    });
    expect(menuItems()).toEqual([]);
  }
});
