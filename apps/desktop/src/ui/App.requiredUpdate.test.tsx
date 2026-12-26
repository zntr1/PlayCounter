// @vitest-environment happy-dom
/* docs/release-notes.md, "Required": a required update opens a window nobody
 * can click away. It waits for a running game, and a failed update never locks
 * anyone out. */
import { invoke } from "@tauri-apps/api/core";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { applyLanguage } from "../i18n";
import { useAppStore, type ActiveSession } from "../store";
import {
  UPDATE_FIRST_CHECK_DELAY_MS,
  UPDATE_RECHECK_MS,
} from "../updateNotice";
import {
  checkForUpdate,
  installAvailableUpdate,
  type UpdateCheckResult,
} from "../updater";
import { App } from "./App";
import { setSettingsOp } from "./views/settings/settingsOps";

vi.mock("@tauri-apps/api/core", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tauri-apps/api/core")>()),
  invoke: vi.fn(async () => {
    throw new Error("Not in Tauri");
  }),
}));
vi.mock("../installSource", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../installSource")>()),
  readInstallSource: async () => "direct",
}));
vi.mock("../tracker");
vi.mock("../updater", () => ({
  checkForUpdate: vi.fn(),
  installAvailableUpdate: vi.fn(),
}));
vi.mock("../platform", () => ({ currentPlatform: () => "windows" }));
vi.mock("@tauri-apps/api/app", () => ({ getVersion: async () => "1.10.0" }));
vi.mock("@tauri-apps/plugin-autostart", () => ({
  isEnabled: async () => true,
  enable: async () => {},
  disable: async () => {},
}));
vi.mock("./views/AchievementsView", () => ({
  AchievementsView: () => <p>Achievements content</p>,
}));
vi.mock("./tour/tourState", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./tour/tourState")>()),
  shouldShowWelcome: () => false,
}));

const RUNNING = [
  {
    sessionId: "s1",
    gameId: "g1",
    gameName: "Elden Ring",
    exeName: "eldenring.exe",
    startedAt: "2026-12-26T10:00:00.000Z",
    durationMs: 0,
    running: true,
  },
] as unknown as ActiveSession[];

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.spyOn(document, "elementFromPoint").mockReturnValue(null);
  vi.mocked(invoke).mockClear();
  vi.mocked(installAvailableUpdate).mockReset();
  localStorage.clear();
  useAppStore.setState(useAppStore.getInitialState(), true);
  useAppStore.setState({
    activeView: "achievements",
    lastSeenReleaseNotesVersion: "1.10.0",
  });
  setSettingsOp({ installingUpdate: false });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(() => root.unmount());
  await act(() => applyLanguage("en"));
  container.remove();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

type Available = Extract<UpdateCheckResult, { status: "available" }>;

async function start(update: Partial<Available> = {}) {
  // Every check answers with a result of its own, like the real one.
  vi.mocked(checkForUpdate).mockImplementation(async () => ({
    status: "available",
    version: "1.11.0",
    loud: true,
    required: {},
    ...update,
  }));
  await act(async () => root.render(<App />));
  await act(() => vi.advanceTimersByTimeAsync(UPDATE_FIRST_CHECK_DELAY_MS));
}

const dialog = () =>
  document.querySelector<HTMLElement>("[data-required-update]");
const button = (name: string) =>
  [...(dialog()?.querySelectorAll("button") ?? [])].find(
    (item) => item.textContent === name,
  );
const press = (name: string) => act(async () => button(name)!.click());
const revealed = () =>
  vi
    .mocked(invoke)
    .mock.calls.filter(([name]) => name === "show_main_window_for_update")
    .length;

it("opens a window with the standard text and brings PlayCounter forward", async () => {
  await start();
  expect(dialog()?.textContent).toContain("Important security update");
  expect(dialog()?.textContent).toContain("1.10.0 → 1.11.0");
  expect(button("Update now")).toBeDefined();
  expect(revealed()).toBe(1);
});

it("shows no window for an update that isn't required", async () => {
  await start({ required: undefined });
  expect(dialog()).toBeNull();
  expect(container.textContent).toContain("Version 1.11.0 is available");
});

it("shows the release's own title and text, in the app's language", async () => {
  await start({
    required: {
      en: { title: "Save your library", text: "This stops data loss." },
      de: { title: "Rette deine Bibliothek", text: "Das stoppt Datenverlust." },
    },
  });
  expect(dialog()?.textContent).toContain("Save your library");
  expect(dialog()?.textContent).toContain("This stops data loss.");
  expect(dialog()?.textContent).not.toContain("Important security update");
  await act(() => applyLanguage("de"));
  expect(dialog()?.textContent).toContain("Rette deine Bibliothek");
  expect(dialog()?.textContent).toContain("Das stoppt Datenverlust.");
  // A language the release doesn't have falls back to English.
  await act(() => applyLanguage("fr"));
  expect(dialog()?.textContent).toContain("Save your library");
});

it("can't be closed with Escape, a click beside it or an x", async () => {
  await start();
  await act(async () => {
    window.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
    document
      .querySelector("[data-modal-backdrop]")!
      .dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
  });
  expect(dialog()).not.toBeNull();
  expect(dialog()!.querySelector('[aria-label="Close"]')).toBeNull();
  expect(button("Continue for now")).toBeUndefined();
});

it("waits for the running game and comes when it has ended", async () => {
  useAppStore.setState({ activeSessions: RUNNING });
  await start();
  expect(dialog()).toBeNull();
  expect(revealed()).toBe(0);
  await act(async () => useAppStore.setState({ activeSessions: [] }));
  expect(dialog()).not.toBeNull();
  expect(revealed()).toBe(1);
});

it("comes out of the tray again at a later check", async () => {
  await start();
  await act(() => vi.advanceTimersByTimeAsync(UPDATE_RECHECK_MS));
  expect(revealed()).toBe(2);
});

it("shows the download and keeps the window while it installs", async () => {
  vi.mocked(installAvailableUpdate).mockImplementation((onProgress) => {
    onProgress({ downloadedBytes: 3_355_443, totalBytes: 7_907_112 });
    return new Promise(() => undefined);
  });
  await start();
  await press("Update now");
  expect(dialog()?.textContent).toContain("downloading 3.2 MB of 7.5 MB");
  expect(button("Update now")).toBeUndefined();
  // A game started meanwhile doesn't hide the running download.
  await act(async () => useAppStore.setState({ activeSessions: RUNNING }));
  expect(dialog()?.textContent).toContain("downloading 3.2 MB of 7.5 MB");
});

it("offers three ways out when the update fails", async () => {
  vi.mocked(installAvailableUpdate).mockRejectedValue(new Error("broken"));
  await start();
  await press("Update now");
  expect(dialog()?.textContent).toContain("The update didn't work");

  await press("Try again");
  expect(installAvailableUpdate).toHaveBeenCalledTimes(2);
  expect(dialog()?.textContent).toContain("The update didn't work");

  await press("Download it yourself");
  expect(invoke).toHaveBeenCalledWith("open_external_url", {
    url: "https://playcounter.app/",
  });
  expect(dialog()).not.toBeNull();

  await press("Continue for now");
  expect(dialog()).toBeNull();
  // Not before the next start, and the update stays on offer.
  const before = revealed();
  await act(() => vi.advanceTimersByTimeAsync(UPDATE_RECHECK_MS));
  expect(dialog()).toBeNull();
  expect(revealed()).toBe(before);
  expect(container.textContent).toContain("Version 1.11.0 is available");
});

it("comes after What's new, not under it", async () => {
  await start();
  await act(async () => useAppStore.setState({ currentNotesOpen: true }));
  expect(dialog()).toBeNull();
  await act(async () => useAppStore.setState({ currentNotesOpen: false }));
  expect(dialog()).not.toBeNull();
});

it("shows nothing when the check fails", async () => {
  vi.mocked(checkForUpdate).mockRejectedValue(new Error("offline"));
  await act(async () => root.render(<App />));
  await act(() => vi.advanceTimersByTimeAsync(UPDATE_FIRST_CHECK_DELAY_MS));
  expect(dialog()).toBeNull();
  expect(container.textContent).toContain("Achievements content");
});

it("stays away while Settings already installs the update", async () => {
  setSettingsOp({ installingUpdate: true });
  await start();
  expect(dialog()).toBeNull();
  await act(async () => setSettingsOp({ installingUpdate: false }));
  expect(dialog()).not.toBeNull();
});
