// @vitest-environment happy-dom
import { invoke } from "@tauri-apps/api/core";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { LibraryImportEntry } from "../library/types";
import { useAppStore, type LaunchTarget } from "../store";
import {
  chooseLaunchTarget,
  forgetManualLaunchTarget,
  launchGame,
} from "../tracker";
import { App } from "./App";
import { useLibrarySources } from "./librarySources";

/* Start with: how Play starts a game, picked per game under Launch options
   (docs/launch-choice-plan.md, "Tests, written first"). */

vi.mock("../tracker");
vi.mock("../platform", () => ({ currentPlatform: () => "windows" }));
vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn().mockResolvedValue(undefined),
  convertFileSrc: (value: string) => value,
}));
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

const owner = { gameId: 1, source: "igdb" as const };
const learnedPath = String.raw`C:\Program Files (x86)\Steam\steamapps\common\rocketleague\Binaries\Win64\RocketLeague.exe`;
const pickedPath = String.raw`D:\Games\RocketLeague\Binaries\Win64\RocketLeague.exe`;
const steamLaunch = {
  provider: "steam",
  externalId: "252950",
  mode: "play",
};
let root: Root;
let container: HTMLDivElement;

function setUpRocketLeague(
  provider: LibraryImportEntry["provider"],
  externalId: string,
  { learned = true } = {},
) {
  const entry: LibraryImportEntry = {
    provider,
    externalId,
    gameId: 1,
    igdbId: 100,
    source: "igdb",
    name: "Rocket League",
    coverUrl: "",
    importedAt: "2026-09-25T12:00:00Z",
    lastReadAt: "2026-09-25T12:00:00Z",
    providerSeconds: 3600,
    linkedExeNames: ["RocketLeague.exe"],
    linkedExeSources: [],
  };
  useAppStore.setState({
    libraryImports: new Map([[`${provider}:${externalId}`, entry]]),
    exeCache: new Map([
      [
        "rocketleague.exe",
        {
          exeName: "RocketLeague.exe",
          gameId: 1,
          gameName: "Rocket League",
          source: "igdb",
          state: "matched",
          lastCheckedAt: entry.importedAt,
        },
      ],
    ]),
  });
  useAppStore.getState().setLibraryInstall({
    provider,
    externalId,
    installPath: String.raw`C:\Program Files (x86)\Steam\steamapps\common\rocketleague`,
    scannedAt: "2026-09-25T12:05:00Z",
  });
  if (learned) {
    // PlayCounter has seen the game run once and learned its .exe.
    useAppStore.getState().setLaunchTarget({
      exeName: "RocketLeague.exe",
      path: learnedPath,
      owner,
    });
  }
  useAppStore.getState().setLauncherSetting("gameLaunchingEnabled", true);
}

function setLaunchFile(path: string) {
  useAppStore
    .getState()
    .setManualLaunchTarget({ exeName: "RocketLeague.exe", path, owner });
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("Offline")));
  vi.spyOn(document, "elementFromPoint").mockReturnValue(null);
  localStorage.clear();
  useAppStore.setState(useAppStore.getInitialState(), true);
  useLibrarySources.setState(useLibrarySources.getInitialState(), true);
  useAppStore.setState({
    activeView: "games",
    lastSeenReleaseNotesVersion: "1.1.18",
  });
  // The file picker: the player picks RocketLeague.exe in D:\Games.
  vi.mocked(chooseLaunchTarget).mockImplementation(
    async (exeNames, targetOwner, aliases) => {
      const target: LaunchTarget = {
        exeName: "RocketLeague.exe",
        path: pickedPath,
        owner: targetOwner,
      };
      useAppStore.getState().setManualLaunchTarget(target, aliases);
      return target;
    },
  );
  vi.mocked(forgetManualLaunchTarget).mockImplementation((targetOwner) =>
    useAppStore.getState().removeManualLaunchTarget(targetOwner),
  );
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(() => root.unmount());
  container.remove();
  vi.mocked(invoke).mockClear();
  vi.mocked(launchGame).mockReset();
  vi.mocked(chooseLaunchTarget).mockReset();
  vi.mocked(forgetManualLaunchTarget).mockReset();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function cardPlay(label: string) {
  return container.querySelector<HTMLButtonElement>(
    `.game-library-card button[aria-label="${label}"]`,
  );
}

function bannerPlay(label: string) {
  return container.querySelector<HTMLButtonElement>(
    `button[aria-label^="${label}: Rocket League"]`,
  );
}

/** Opens the card menu's Launch options and returns its flyout. */
async function openLaunchOptions() {
  await act(async () =>
    container.querySelector(".game-library-card")!.dispatchEvent(
      new MouseEvent("contextmenu", {
        bubbles: true,
        cancelable: true,
        clientX: 10,
        clientY: 10,
      }),
    ),
  );
  const item = [
    ...document.querySelectorAll<HTMLElement>("[data-context-menu-item]"),
  ].find((element) => element.textContent?.trim() === "Launch options");
  expect(item, "no Launch options").toBeDefined();
  await act(async () => item!.click());
  const flyout = document.getElementById(`${item!.id}-menu`);
  expect(flyout, "Launch options has no flyout").not.toBeNull();
  return flyout!;
}

const startWithItems = (flyout: HTMLElement) =>
  [...flyout.querySelectorAll<HTMLElement>('[role="menuitemradio"]')].map(
    (item) => ({
      label: item.textContent?.trim() ?? "",
      ticked: item.getAttribute("aria-checked") === "true",
    }),
  );

const ticked = (flyout: HTMLElement) =>
  startWithItems(flyout)
    .filter((item) => item.ticked)
    .map((item) => item.label);

function menuItem(flyout: HTMLElement, label: string) {
  const item = [
    ...flyout.querySelectorAll<HTMLElement>("[data-context-menu-item]"),
  ].find((element) => element.textContent?.trim() === label);
  expect(item, `no "${label}"`).toBeDefined();
  return item!;
}

async function tick(label: string) {
  const flyout = await openLaunchOptions();
  await act(async () => menuItem(flyout, label).click());
}

async function click(button: HTMLButtonElement | null) {
  expect(button).not.toBeNull();
  await act(async () => button!.click());
}

const launchedPath = () =>
  (vi.mocked(launchGame).mock.calls.at(-1)?.[0] as LaunchTarget | undefined)
    ?.path;

it("nothing ticked: Automatic, Play goes through Steam", async () => {
  setUpRocketLeague("steam", "252950");
  await act(() => root.render(<App />));

  const flyout = await openLaunchOptions();
  expect(flyout.textContent).toContain("Start with");
  expect(startWithItems(flyout)).toEqual([
    { label: "Automatic", ticked: true },
    { label: "Steam", ticked: false },
    { label: "Launch file (RocketLeague.exe)", ticked: false },
  ]);
});

it("Launch file ticked: Play starts RocketLeague.exe and Steam is not called", async () => {
  setUpRocketLeague("steam", "252950");
  await act(() => root.render(<App />));

  await tick("Launch file (RocketLeague.exe)");
  await click(cardPlay("Play Rocket League"));

  await vi.waitFor(() => expect(launchedPath()).toBe(learnedPath));
  expect(invoke).not.toHaveBeenCalledWith(
    "library_launch_app",
    expect.anything(),
  );
  expect(ticked(await openLaunchOptions())).toEqual([
    "Launch file (RocketLeague.exe)",
  ]);
});

it("a launch file set before the first start: Play starts it, Launch file is ticked", async () => {
  setUpRocketLeague("steam", "252950", { learned: false });
  await act(() => root.render(<App />));

  const before = await openLaunchOptions();
  // Only Steam so far: nothing to choose.
  expect(startWithItems(before)).toEqual([]);
  await act(async () => menuItem(before, "Set launch file…").click());

  expect(ticked(await openLaunchOptions())).toEqual([
    "Launch file (RocketLeague.exe)",
  ]);
  await act(async () =>
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })),
  );
  await click(cardPlay("Play Rocket League"));
  await vi.waitFor(() => expect(launchedPath()).toBe(pickedPath));
  expect(invoke).not.toHaveBeenCalledWith(
    "library_launch_app",
    expect.anything(),
  );
});

it("a launch file set, then Steam ticked: Play goes through Steam", async () => {
  setUpRocketLeague("steam", "252950");
  setLaunchFile(pickedPath);
  await act(() => root.render(<App />));

  await tick("Steam");
  await click(cardPlay("Play Rocket League in Steam"));

  await vi.waitFor(() =>
    expect(invoke).toHaveBeenCalledWith("library_launch_app", steamLaunch),
  );
  expect(launchGame).not.toHaveBeenCalled();
});

it("Steam ticked, then uninstalled in Steam: Play starts the learned .exe", async () => {
  setUpRocketLeague("steam", "252950");
  await act(() => root.render(<App />));
  await tick("Steam");

  await act(async () =>
    useAppStore.getState().removeLibraryInstall("steam", "252950"),
  );
  await click(cardPlay("Play Rocket League"));

  await vi.waitFor(() => expect(launchedPath()).toBe(learnedPath));
});

it("Steam ticked, Change launch file…: Launch file is ticked and Play starts the new file", async () => {
  setUpRocketLeague("steam", "252950");
  await act(() => root.render(<App />));
  await tick("Steam");

  await tick("Change launch file…");

  expect(ticked(await openLaunchOptions())).toEqual([
    "Launch file (RocketLeague.exe)",
  ]);
  await act(async () =>
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })),
  );
  await click(cardPlay("Play Rocket League"));
  await vi.waitFor(() => expect(launchedPath()).toBe(pickedPath));
});

it("Forget launch file after picking one: Automatic again, Play goes through Steam", async () => {
  setUpRocketLeague("steam", "252950");
  await act(() => root.render(<App />));
  await tick("Change launch file…");

  await tick("Forget launch file");

  expect(ticked(await openLaunchOptions())).toEqual(["Automatic"]);
  await act(async () =>
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })),
  );
  await click(cardPlay("Play Rocket League in Steam"));
  await vi.waitFor(() =>
    expect(invoke).toHaveBeenCalledWith("library_launch_app", steamLaunch),
  );
  expect(launchGame).not.toHaveBeenCalled();
});

it("the banner follows the choice: Launch file ticked starts the .exe", async () => {
  setUpRocketLeague("steam", "252950");
  await act(() => root.render(<App />));
  await tick("Launch file (RocketLeague.exe)");

  expect(bannerPlay("Play in Steam")).toBeNull();
  await click(bannerPlay("Play"));

  await vi.waitFor(() => expect(launchedPath()).toBe(learnedPath));
  expect(invoke).not.toHaveBeenCalledWith(
    "library_launch_app",
    expect.anything(),
  );
});

it("the banner follows the choice: a launch file set and Steam ticked goes through Steam", async () => {
  setUpRocketLeague("steam", "252950");
  setLaunchFile(pickedPath);
  await act(() => root.render(<App />));
  await tick("Steam");

  await click(bannerPlay("Play in Steam"));

  await vi.waitFor(() =>
    expect(invoke).toHaveBeenCalledWith("library_launch_app", steamLaunch),
  );
  expect(launchGame).not.toHaveBeenCalled();
});

it("a game with one way only has no Start with", async () => {
  setUpRocketLeague("steam", "252950", { learned: false });
  await act(() => root.render(<App />));

  const flyout = await openLaunchOptions();
  expect(flyout.textContent).not.toContain("Start with");
  expect(startWithItems(flyout)).toEqual([]);
});

it("an Epic game with Launch file ticked starts the .exe", async () => {
  setUpRocketLeague("epic", "Sugar");
  await act(() => root.render(<App />));

  await tick("Launch file (RocketLeague.exe)");
  await click(cardPlay("Play Rocket League"));

  await vi.waitFor(() => expect(launchedPath()).toBe(learnedPath));
  expect(invoke).not.toHaveBeenCalledWith(
    "library_launch_app",
    expect.anything(),
  );
});
