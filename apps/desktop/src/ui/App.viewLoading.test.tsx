// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useAppStore } from "../store";
import { App } from "./App";

vi.mock("../tracker");
vi.mock("../updater", () => ({
  checkForUpdate: vi.fn(async () => ({ status: "current" })),
  installAvailableUpdate: vi.fn(async () => false),
}));
vi.mock("../platform", () => ({ currentPlatform: () => "windows" }));
vi.mock("@tauri-apps/api/app", () => ({ getVersion: async () => "1.2.2" }));
vi.mock("@tauri-apps/plugin-autostart", () => ({
  isEnabled: async () => true,
  enable: async () => {},
  disable: async () => {},
}));
// A page whose code is still loading: it never finishes here.
vi.mock("./views/MemoryLaneView", () => ({
  MemoryLaneView: () => {
    throw new Promise(() => {});
  },
}));
vi.mock("./tour/TourUI", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./tour/TourUI")>()),
  WelcomePrompt: () => null,
  TourOverlay: () => null,
}));

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.spyOn(document, "elementFromPoint").mockReturnValue(null);
  localStorage.clear();
  useAppStore.setState(useAppStore.getInitialState(), true);
  useAppStore.setState({
    activeView: "memoryLane",
    lastSeenReleaseNotesVersion: "1.2.2",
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

it("says which page is loading while its code loads the first time", async () => {
  await act(async () => root.render(<App />));

  const status = container.querySelector('[role="status"]');
  expect(status?.textContent).toContain("Loading Memory lane…");
});
