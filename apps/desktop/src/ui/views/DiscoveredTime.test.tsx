// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { selectLibraryExeCache, useAppStore } from "../../store";
import { DiscoveredView } from "./DiscoveredView";

vi.mock("../../tracker");
vi.mock("../../platform", () => ({ currentPlatform: () => "windows" }));

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  localStorage.clear();
  useAppStore.setState(useAppStore.getInitialState(), true);
  useAppStore.setState({
    activeView: "discovered",
    exeCache: new Map([
      [
        "notepad.exe",
        {
          exeName: "notepad.exe",
          state: "unmatched" as const,
          lastCheckedAt: "2026-12-06T09:00:00.000Z",
          trackedSeconds: 120,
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

const rowOf = (exeName: string) =>
  [...container.querySelectorAll<HTMLElement>("button, li, article")]
    .filter((element) => element.textContent?.includes(exeName))
    .sort(
      (left, right) =>
        (left.textContent?.length ?? 0) - (right.textContent?.length ?? 0),
    )[0];

it("shows a program's higher time after the tracker saved it, while the pages that show games get the same list as before", async () => {
  await act(() => root.render(<DiscoveredView />));
  expect(rowOf("notepad.exe")?.textContent).toContain("2m");
  const libraryList = selectLibraryExeCache(useAppStore.getState());

  // The tracker's save, about once a minute (accumulateUnmatchedRuntime).
  await act(() => {
    const exeCache = new Map(useAppStore.getState().exeCache);
    exeCache.set("notepad.exe", {
      ...exeCache.get("notepad.exe")!,
      trackedSeconds: 180,
    });
    useAppStore.setState({ exeCache });
  });

  expect(rowOf("notepad.exe")?.textContent).toContain("3m");
  expect(rowOf("notepad.exe")?.textContent).not.toContain("2m");
  expect(selectLibraryExeCache(useAppStore.getState())).toBe(libraryList);
});
