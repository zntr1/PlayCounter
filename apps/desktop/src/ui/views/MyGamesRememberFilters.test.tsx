// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { validateBackupData } from "../../backupValidation";
import { useAppStore, type ExeCacheEntry } from "../../store";
import { SidebarSources } from "../shell/SidebarSources";
import { LibraryTestShell } from "./libraryTestShell";
import { MyGamesView } from "./MyGamesView";

/* Phil, 2026-12-13: a switch in Customize, on by default (his word the
   same day). On, My Games starts the way it was left: the filters, the shelf
   and the launcher. The search text is not kept. */

vi.mock("../../tracker");
vi.mock("../../platform", () => ({ currentPlatform: () => "windows" }));
vi.mock("../../gameDetails", () => ({
  useGameDetails: () => ({ status: "empty" }),
}));

const elden = { gameId: -1, source: "custom" as const, gameName: "Elden Ring" };
const hades = { gameId: -2, source: "custom" as const, gameName: "Hades" };
const longAgo = new Date(Date.now() - 30 * 24 * 3_600_000).toISOString();

function ownGame(game: typeof elden): [string, ExeCacheEntry] {
  const exeName = `${game.gameName.replace(/\W+/g, "")}.exe`;
  return [
    exeName,
    {
      ...game,
      exeName,
      state: "matched",
      lastCheckedAt: longAgo,
      addedAt: longAgo,
    },
  ];
}

let root: Root;
let container: HTMLDivElement;
let shelfId: string;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  localStorage.clear();
  useAppStore.setState(useAppStore.getInitialState(), true);
  useAppStore.setState({
    activeView: "games",
    settings: {
      ...useAppStore.getState().settings,
      gameLaunchingEnabled: false,
    },
    exeCache: new Map([ownGame(elden), ownGame(hades)]),
  });
  const state = useAppStore.getState();
  shelfId = state.savePersonalShelf({ name: "Cozy" })!;
  state.updateGameJournal(elden, { status: "playing" });
  state.updateGameJournal(hades, { shelfIds: [shelfId] });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const render = () => act(() => root.render(<LibraryTestShell />));

/** What a new start keeps: the saved settings, shelves and games. */
async function restart(beforeOpening?: () => void) {
  await act(() => root.unmount());
  const { settings } = useAppStore.getState();
  useAppStore.setState({
    settings: JSON.parse(JSON.stringify(settings)),
    libraryTab: "all",
    libraryQuery: "",
    libraryScopeReset: 0,
  });
  beforeOpening?.();
  root = createRoot(container);
  await render();
}

function button(name: string, scope: ParentNode = document) {
  const found = [...scope.querySelectorAll<HTMLButtonElement>("button")].find(
    (item) =>
      item.getAttribute("aria-label") === name ||
      item.textContent?.replace(/\s*\d+$/, "").trim() === name,
  );
  if (!found) throw new Error(`No button "${name}"`);
  return found;
}
const click = (name: string, scope?: ParentNode) =>
  act(() => button(name, scope).click());
const rail = () =>
  container.querySelector<HTMLElement>("[data-library-shelf-rail]")!;
const openShelf = () =>
  rail().querySelector<HTMLElement>(
    '[role="tab"][data-library-shelf][aria-selected="true"]',
  )?.dataset.libraryShelf;
const filtersButton = () =>
  container.querySelector<HTMLButtonElement>(
    '[aria-controls="library-filters"]',
  )!;
const pickStatus = async () => {
  await act(() => filtersButton().click());
  await click("In progress", container.querySelector("#library-filters")!);
};

async function turnRemember() {
  await click("Customize library view");
  await act(() =>
    document
      .querySelector<HTMLInputElement>("#library-remember-filters")!
      .click(),
  );
  await click("Customize library view");
}

it("starts without filters once the switch is turned off", async () => {
  await render();
  await turnRemember();
  await pickStatus();
  expect(filtersButton().textContent).toBe("Filters · 1");

  await restart();
  expect(filtersButton().textContent).toBe("Filters");
  expect(useAppStore.getState().settings.libraryLastFilters).toBeUndefined();
});

it("is on for a new player and for settings saved before it existed", async () => {
  const isOn = () =>
    document.querySelector<HTMLInputElement>("#library-remember-filters")!
      .checked;
  expect(useAppStore.getState().settings.libraryRememberFilters).toBe(true);
  const { libraryRememberFilters: _, ...older } =
    useAppStore.getState().settings;
  useAppStore.setState({ settings: older });
  await render();
  await click("Customize library view");
  expect(isOn()).toBe(true);
  await click("Customize library view");
  await pickStatus();
  await restart();
  expect(filtersButton().textContent).toBe("Filters · 1");
});

it("brings the filters back, also when the switch is turned on later", async () => {
  await render();
  await turnRemember();
  await pickStatus();
  await turnRemember();
  await restart();
  expect(filtersButton().textContent).toBe("Filters · 1");

  await act(() => filtersButton().click());
  await click("Favorites only");
  await restart();
  expect(filtersButton().textContent).toBe("Filters · 2");

  await act(() => filtersButton().click());
  await click("Clear filters");
  await restart();
  expect(filtersButton().textContent).toBe("Filters");
});

it("brings the shelf and the launcher back", async () => {
  await render();
  await click("Cozy", rail());
  await act(() => useAppStore.getState().setLibraryTab("steam"));
  await restart();
  expect(openShelf()).toBe(shelfId);
  expect(useAppStore.getState().libraryTab).toBe("steam");

  await click("Favorites", rail());
  await restart();
  expect(openShelf()).toBe("favorites");
});

it("opens a shelf that fills itself with the filters the shelf has now", async () => {
  useAppStore.getState().savePersonalShelf({
    id: shelfId,
    name: "Cozy",
    filters: { status: "playing" },
  });
  await render();
  await click("Cozy", rail());
  await restart(() =>
    useAppStore.getState().savePersonalShelf({
      id: shelfId,
      name: "Cozy",
      filters: { status: "playing", favorite: true },
    }),
  );
  expect(openShelf()).toBe(shelfId);
  expect(filtersButton().textContent).toBe("Filters · 2");
});

it("does not keep a shelf's filters that were never saved to it", async () => {
  await render();
  await click("Cozy", rail());
  await pickStatus();
  await restart();
  expect(openShelf()).toBe(shelfId);
  expect(filtersButton().textContent).toBe("Filters");
});

it("falls back to All games when the shelf is gone", async () => {
  await render();
  await click("Cozy", rail());
  await restart(() => useAppStore.getState().deletePersonalShelf(shelfId));
  expect(openShelf()).toBe("all");
});

it("does not keep the search text", async () => {
  await render();
  await act(() => useAppStore.getState().setLibraryQuery("Hades"));
  await restart();
  expect(useAppStore.getState().libraryQuery).toBe("");
  expect(JSON.stringify(useAppStore.getState().settings)).not.toContain(
    "Hades",
  );
});

it("lets a search from another page find every game at the start", async () => {
  await render();
  await pickStatus();
  await restart(() => {
    useAppStore.getState().setLibraryQuery("Hades");
    useAppStore.getState().searchWholeLibrary();
  });
  expect(useAppStore.getState().libraryQuery).toBe("Hades");
  expect(container.querySelector("#library-tabpanel")!.textContent).toContain(
    "Hades",
  );
});

it.each([
  ["on", true],
  ["off", false],
])(
  "opens the launcher picked in the sidebar before My Games was open (switch %s)",
  async (_, remember) => {
    await render();
    if (!remember) await turnRemember();
    await act(() => useAppStore.getState().setLibraryTab("xbox"));
    await act(() => root.unmount());
    useAppStore.setState({ libraryTab: "all", activeView: "now" });
    root = createRoot(container);
    // The page banner keeps the library loaded behind the other pages.
    const page = (open: boolean) =>
      act(() =>
        root.render(
          <>
            <SidebarSources />
            <MyGamesView renderContent={open} />
          </>,
        ),
      );
    await page(false);
    await act(() => useAppStore.getState().setLibraryTab("steam"));
    await page(true);
    expect(useAppStore.getState().libraryTab).toBe("steam");
  },
);

it("forgets the filters when the switch is turned off", async () => {
  await render();
  await pickStatus();
  expect(useAppStore.getState().settings.libraryLastFilters).toBeDefined();
  await turnRemember();
  expect(useAppStore.getState().settings.libraryLastFilters).toBeUndefined();
  await restart();
  expect(filtersButton().textContent).toBe("Filters");
});

it("is back after a guide that shows sample games", async () => {
  await render();
  await pickStatus();
  const before = useAppStore.getState().settings.libraryLastFilters;
  await act(() => useAppStore.getState().startTour("add-game"));
  expect(filtersButton().textContent).toBe("Filters");
  expect(useAppStore.getState().settings.libraryLastFilters).toEqual(before);
  await act(() => useAppStore.setState({ activeTour: null }));
  expect(filtersButton().textContent).toBe("Filters · 1");
});

it("goes into a backup and is checked on the way in", () => {
  const check = (libraryLastFilters: unknown) => () =>
    validateBackupData(
      { settings: { libraryRememberFilters: true, libraryLastFilters } },
      "data",
    );
  expect(
    check({ shelf: "all", filters: { status: "playing", source: "steam" } }),
  ).not.toThrow();
  expect(check({ shelf: "all", filters: { status: "nope" } })).toThrow(
    "status",
  );
});
