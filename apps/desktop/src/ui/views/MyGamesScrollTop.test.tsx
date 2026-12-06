// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useAppStore, type ExeCacheEntry } from "../../store";
import { MyGamesView } from "./MyGamesView";

vi.mock("../../tracker");
vi.mock("../../platform", () => ({ currentPlatform: () => "windows" }));

let root: Root;
let content: HTMLDivElement;
// Where the top of the results sits on screen; the scroll area starts at 0.
let resultsTop = 0;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  localStorage.clear();
  useAppStore.setState(useAppStore.getInitialState(), true);
  useAppStore.setState({
    activeView: "games",
    settings: {
      ...useAppStore.getState().settings,
      libraryShowShelves: false,
    },
  });
  // i18n-exempt: sample game names
  for (const [index, name] of ["Hades", "Hollow Knight", "Celeste"].entries()) {
    const exeName = `${name.replace(/\W+/g, "")}.exe`;
    const entry: ExeCacheEntry = {
      exeName,
      state: "matched",
      gameId: -(index + 1),
      gameName: name,
      source: "custom",
      lastCheckedAt: "2026-11-01T10:00:00.000Z",
      addedAt: "2026-11-01T10:00:00.000Z",
    };
    useAppStore.setState((state) => ({
      exeCache: new Map([...state.exeCache, [exeName, entry]]),
    }));
  }
  resultsTop = 0;
  const realRect = Element.prototype.getBoundingClientRect;
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(
    function (this: Element) {
      if (this.id === "library-tabpanel")
        return new DOMRect(0, resultsTop, 100, 0);
      return realRect.call(this);
    },
  );
  content = document.createElement("div");
  content.setAttribute("data-controller-content", "true");
  document.body.append(content);
  root = createRoot(content);
});

afterEach(async () => {
  await act(() => root.unmount());
  content.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("a search started while scrolled past the start of the games scrolls back to the top", async () => {
  await act(() => root.render(<MyGamesView />));
  content.scrollTop = 900;
  resultsTop = -600;

  await act(() => useAppStore.getState().setLibraryQuery("hollow"));

  expect(content.scrollTop).toBe(0);
});

it("a search leaves the scroll alone while the start of the games is in view", async () => {
  await act(() => root.render(<MyGamesView />));
  content.scrollTop = 40;
  resultsTop = 300;

  await act(() => useAppStore.getState().setLibraryQuery("hollow"));

  expect(content.scrollTop).toBe(40);
});

it("another source or sort scrolled past the start of the games also scrolls back to the top", async () => {
  await act(() => root.render(<MyGamesView />));
  content.scrollTop = 900;
  resultsTop = -600;
  await act(() => useAppStore.getState().setLibraryTab("steam"));
  expect(content.scrollTop).toBe(0);

  content.scrollTop = 900;
  await act(() => useAppStore.getState().setMyGamesSortKey("name"));
  expect(content.scrollTop).toBe(0);
});
