// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useAppStore } from "../store";
import type { LibraryImportEntry } from "@playcounter/core/library/types";
import { App } from "./App";
import { useLibrarySources } from "./librarySources";

vi.mock("../tracker");
vi.mock("../platform", () => ({ currentPlatform: () => "windows" }));
vi.mock("@tauri-apps/api/app", () => ({ getVersion: async () => "1.1.18" }));
vi.mock("@tauri-apps/plugin-autostart", () => ({
  isEnabled: async () => true,
  enable: async () => {},
  disable: async () => {},
}));
vi.mock("./tour/TourUI", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./tour/TourUI")>()),
  WelcomePrompt: () => null,
  TourOverlay: () => null,
}));

const imported: LibraryImportEntry = {
  provider: "steam",
  externalId: "100",
  gameId: 1,
  igdbId: 100,
  source: "igdb",
  name: "Imported game",
  coverUrl: "",
  importedAt: "2026-09-22T12:00:00Z",
  lastReadAt: "2026-09-22T12:00:00Z",
  providerSeconds: 0,
  linkedExeNames: [],
  linkedExeSources: [],
};
let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.spyOn(document, "elementFromPoint").mockReturnValue(null);
  localStorage.clear();
  useAppStore.setState(useAppStore.getInitialState(), true);
  useLibrarySources.setState(useLibrarySources.getInitialState(), true);
  useAppStore.setState({
    activeView: "games",
    lastSeenReleaseNotesVersion: "1.1.18",
    exeCache: new Map([
      [
        "local.exe",
        {
          exeName: "local.exe",
          gameId: -1,
          gameName: "Local game",
          source: "custom",
          state: "matched",
          lastCheckedAt: imported.importedAt,
        },
      ],
    ]),
  });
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

async function renderApp() {
  await act(() => root.render(<App />));
  await vi.waitFor(() => expect(useLibrarySources.getState().ready).toBe(true), {
    timeout: 5000,
  });
}

function sourceToggle() {
  return container.querySelector<HTMLButtonElement>(
    'button[aria-label="Show sources"], button[aria-label="Hide sources"]',
  );
}

function sources() {
  return container.querySelector('[aria-label="Game library source"]');
}

it("keeps an empty My Games non-expandable", async () => {
  useAppStore.setState({ exeCache: new Map() });
  await renderApp();
  expect(sourceToggle()).toBeNull();
  expect(sources()).toBeNull();
  expect(container.querySelector('[data-tour="nav-games"]')?.textContent).toBe(
    "My Games0",
  );
});

it("offers launcher imports once a game is tracked, before any import", async () => {
  useAppStore.getState().setMyGamesHideEmptyProviderTabs(true);
  await renderApp();
  expect(sourceToggle()?.getAttribute("aria-expanded")).toBe("true");
  await act(() =>
    container.querySelector<HTMLButtonElement>("#library-tab-steam")!.click(),
  );
  expect(useAppStore.getState().libraryTab).toBe("steam");
  expect(container.textContent).toContain("Import from Steam");
});

it("keeps launcher groups after the last import is removed", async () => {
  await renderApp();
  await act(() =>
    useAppStore.setState({
      libraryImports: new Map([["steam:100", imported]]),
    }),
  );
  expect(sourceToggle()?.getAttribute("aria-expanded")).toBe("true");
  expect(sources()).not.toBeNull();
  await act(() => sourceToggle()!.click());
  expect(sourceToggle()?.getAttribute("aria-expanded")).toBe("false");
  expect(sources()).toBeNull();
  await act(() => sourceToggle()!.click());
  await act(() =>
    container.querySelector<HTMLButtonElement>("#library-tab-steam")!.click(),
  );
  expect(useAppStore.getState().libraryTab).toBe("steam");

  await act(() => useAppStore.setState({ libraryImports: new Map() }));
  expect(sources()).not.toBeNull();
  expect(useAppStore.getState().libraryTab).toBe("steam");
  expect(container.querySelectorAll(".game-library-card")).toHaveLength(0);
});

it("removes the expandable structure when launcher groups are hidden and restores the saved collapse preference", async () => {
  useAppStore.setState({ libraryImports: new Map([["steam:100", imported]]) });
  useAppStore.getState().setSidebarSourcesCollapsed(true);
  await renderApp();
  expect(sourceToggle()?.getAttribute("aria-expanded")).toBe("false");

  await act(() => useAppStore.getState().setMyGamesShowProviderTabs(false));
  expect(sourceToggle()).toBeNull();
  expect(sources()).toBeNull();
  expect(container.querySelector('[data-tour="nav-games"]')?.textContent).toBe(
    "My Games2",
  );
  expect(container.querySelectorAll(".game-library-card")).toHaveLength(2);

  await act(() => useAppStore.getState().setMyGamesShowProviderTabs(true));
  expect(sourceToggle()?.getAttribute("aria-expanded")).toBe("false");
  expect(sources()).toBeNull();
  await act(() => sourceToggle()!.click());
  expect(sources()).not.toBeNull();
});

async function rightClickMyGames() {
  await act(() =>
    container.querySelector('[data-tour="nav-games"]')!.dispatchEvent(
      new MouseEvent("contextmenu", {
        bubbles: true,
        cancelable: true,
        clientX: 20,
        clientY: 20,
      }),
    ),
  );
}

function menu() {
  return document.querySelector('[role="menu"]');
}

function menuToggles() {
  return [...(menu()?.querySelectorAll("[aria-checked]") ?? [])].map((item) => [
    item.textContent?.trim(),
    item.getAttribute("aria-checked"),
  ]);
}

async function clickMenuItem(label: string) {
  const item = [
    ...(menu()?.querySelectorAll<HTMLButtonElement>(
      "[data-context-menu-item]",
    ) ?? []),
  ].find((entry) => entry.textContent?.trim() === label);
  expect(item, `missing menu item ${label}`).toBeDefined();
  await act(() => item!.click());
}

it("right-click on My Games shows Launcher groups and Hide empty sources under Sidebar, below the importers", async () => {
  useAppStore.setState({ libraryImports: new Map([["steam:100", imported]]) });
  await renderApp();
  await rightClickMyGames();
  const text = menu()?.textContent ?? "";
  expect(text).toContain("Import games");
  expect(text.indexOf("Sidebar")).toBeGreaterThan(
    text.indexOf("Import from Steam"),
  );
  expect(menuToggles()).toEqual([
    ["Launcher groups", "true"],
    ["Hide empty sources", "false"],
  ]);
});

it("Hide empty sources in the My Games menu hides launchers without games", async () => {
  useAppStore.setState({ libraryImports: new Map([["steam:100", imported]]) });
  await renderApp();
  expect(container.querySelector("#library-tab-xbox")).not.toBeNull();
  await rightClickMyGames();
  await clickMenuItem("Hide empty sources");
  expect(useAppStore.getState().settings.libraryHideEmptyProviderTabs).toBe(
    true,
  );
  expect(menu()).toBeNull();
  expect(container.querySelector("#library-tab-xbox")).toBeNull();
  expect(container.querySelector("#library-tab-steam")).not.toBeNull();
  await rightClickMyGames();
  expect(menuToggles()).toEqual([
    ["Launcher groups", "true"],
    ["Hide empty sources", "true"],
  ]);
});

it("Launcher groups in the My Games menu removes the sources and leaves Hide empty sources out", async () => {
  useAppStore.setState({ libraryImports: new Map([["steam:100", imported]]) });
  await renderApp();
  await rightClickMyGames();
  await clickMenuItem("Launcher groups");
  expect(useAppStore.getState().settings.libraryShowProviderTabs).toBe(false);
  expect(menu()).toBeNull();
  expect(sources()).toBeNull();
  await rightClickMyGames();
  expect(menuToggles()).toEqual([["Launcher groups", "false"]]);
  await clickMenuItem("Launcher groups");
  expect(useAppStore.getState().settings.libraryShowProviderTabs).toBe(true);
  expect(sources()).not.toBeNull();
});

it("leaves Hide empty sources out of the My Games menu before any import", async () => {
  await renderApp();
  await rightClickMyGames();
  expect(menuToggles()).toEqual([["Launcher groups", "true"]]);
});
