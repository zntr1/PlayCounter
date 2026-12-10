// @vitest-environment happy-dom
/* docs/release-notes.md, "Loud or quiet": a loud update shows its card on
 * every page and brings the window out of the tray once; a quiet one only
 * waits in Settings → About and in the tray menu. */
import { invoke } from "@tauri-apps/api/core";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useAppStore } from "../store";
import { UPDATE_FIRST_CHECK_DELAY_MS } from "../updateNotice";
import { checkForUpdate } from "../updater";
import { App } from "./App";

const mocks = vi.hoisted(() => ({
  listeners: new Map<string, (event: { payload: unknown }) => void>(),
}));

vi.mock("@tauri-apps/api/core", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tauri-apps/api/core")>()),
  // Like outside Tauri, where every call fails; only the calls are counted.
  invoke: vi.fn(async () => {
    throw new Error("Not in Tauri");
  }),
}));
vi.mock("@tauri-apps/api/event", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tauri-apps/api/event")>()),
  listen: vi.fn(
    async (event: string, handler: (event: { payload: unknown }) => void) => {
      mocks.listeners.set(event, handler);
      return () => undefined;
    },
  ),
}));
vi.mock("../installSource", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../installSource")>()),
  readInstallSource: async () => "direct",
}));
vi.mock("../tracker");
vi.mock("../updater", () => ({
  checkForUpdate: vi.fn(),
  installAvailableUpdate: vi.fn(async () => false),
}));
vi.mock("../platform", () => ({ currentPlatform: () => "windows" }));
vi.mock("@tauri-apps/api/app", () => ({ getVersion: async () => "1.7.3" }));
vi.mock("@tauri-apps/plugin-autostart", () => ({
  isEnabled: async () => true,
  enable: async () => {},
  disable: async () => {},
}));
vi.mock("./views/AchievementsView", () => ({
  AchievementsView: () => <p>Achievements content</p>,
}));
vi.mock("./tour/TourUI", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./tour/TourUI")>()),
  WelcomePrompt: () => null,
  TourOverlay: () => null,
}));

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.spyOn(document, "elementFromPoint").mockReturnValue(null);
  vi.mocked(invoke).mockClear();
  mocks.listeners.clear();
  localStorage.clear();
  useAppStore.setState(useAppStore.getInitialState(), true);
  useAppStore.setState({
    activeView: "achievements",
    lastSeenReleaseNotesVersion: "1.7.3",
  });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function startWithUpdate(loud: boolean) {
  vi.mocked(checkForUpdate).mockResolvedValue({
    status: "available",
    version: "1.8.0",
    loud,
  });
  await act(async () => root.render(<App />));
  await act(() => vi.advanceTimersByTimeAsync(UPDATE_FIRST_CHECK_DELAY_MS));
}

const invoked = (command: string) =>
  vi.mocked(invoke).mock.calls.filter(([name]) => name === command);

it("shows a loud update's card and brings the window forward", async () => {
  await startWithUpdate(true);
  expect(container.textContent).toContain("Version 1.8.0 is available");
  expect(invoked("show_main_window_for_update")).toHaveLength(1);
});

it("keeps a quiet update off the page and the window in the tray", async () => {
  await startWithUpdate(false);
  expect(container.textContent).toContain("Achievements content");
  expect(container.textContent).not.toContain("Version 1.8.0 is available");
  expect(invoked("show_main_window_for_update")).toHaveLength(0);
});

it("still offers a quiet update in Settings and in the tray menu", async () => {
  await startWithUpdate(false);
  expect(useAppStore.getState().availableUpdate?.version).toBe("1.8.0");
  expect(invoked("set_tray_update")).toEqual([
    ["set_tray_update", { label: "Update available (1.8.0)" }],
  ]);
});

it("opens Settings → About from the tray entry of a quiet update", async () => {
  await startWithUpdate(false);
  await act(async () =>
    mocks.listeners.get("playcounter:tray-update")?.({ payload: null }),
  );
  expect(useAppStore.getState().activeView).toBe("settings");
  expect(useAppStore.getState().settingsGroup).toBe("about");
});

it("leaves the page as it is from the tray entry of a loud update", async () => {
  await startWithUpdate(true);
  await act(async () =>
    mocks.listeners.get("playcounter:tray-update")?.({ payload: null }),
  );
  expect(useAppStore.getState().activeView).toBe("achievements");
  expect(container.textContent).toContain("Version 1.8.0 is available");
});
