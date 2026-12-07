// @vitest-environment happy-dom
/* Game.exe and co.: the reason they are linked to their folder is said on the
   page, not only in a button's tooltip. */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useAppStore } from "../../store";
import { DiscoveredView } from "./DiscoveredView";

vi.mock("../../tracker");
vi.mock("../../platform", () => ({ currentPlatform: () => "windows" }));

const HINT =
  "Find the game in the database. Many games ship a file with this name, so it is linked to this folder and sent for review.";

let root: Root;
let container: HTMLDivElement;

function unmatched(exeName: string) {
  return [
    exeName,
    {
      exeName,
      state: "unmatched" as const,
      lastCheckedAt: "2026-12-06T09:00:00.000Z",
    },
  ] as const;
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  localStorage.clear();
  useAppStore.setState(useAppStore.getInitialState(), true);
  useAppStore.setState({ activeView: "discovered" });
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

it("says why a generic file is linked to its folder, in the text", async () => {
  useAppStore.setState({ exeCache: new Map([unmatched("game.exe")]) });
  await act(() => root.render(<DiscoveredView />));
  expect(container.textContent).toContain(HINT);
  expect(container.querySelector(`[title="${HINT}"]`)).toBeNull();
});

it("says nothing of the kind for a file with its own name", async () => {
  useAppStore.setState({ exeCache: new Map([unmatched("notepad.exe")]) });
  await act(() => root.render(<DiscoveredView />));
  expect(container.textContent).not.toContain(HINT);
});
