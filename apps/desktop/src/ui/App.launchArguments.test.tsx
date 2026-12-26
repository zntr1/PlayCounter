// @vitest-environment happy-dom
import { invoke } from "@tauri-apps/api/core";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { LibraryImportEntry } from "@playcounter/core/library/types";
import { useAppStore } from "../store";
import { launchGame } from "../tracker";
import { App } from "./App";
import { useLibrarySources } from "./librarySources";

/* Startup arguments: per game, on this PC, sent when Play starts the game's
   file or starts it through Steam (`steam.exe -applaunch`, tried without a
   Steam warning). A game started through Epic Games gets the launch options
   set there (Phil, 2026-12-05). */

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
const exePath = String.raw`C:\Program Files (x86)\Steam\steamapps\common\rocketleague\Binaries\Win64\RocketLeague.exe`;
const learned = { exeName: "RocketLeague.exe", path: exePath, owner };
let root: Root;
let container: HTMLDivElement;

function setUpRocketLeague(
  provider: LibraryImportEntry["provider"],
  { learned: learnedFile = true } = {},
) {
  const externalId = provider === "steam" ? "252950" : "Sugar";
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
  if (learnedFile) useAppStore.getState().setLaunchTarget(learned);
  useAppStore.getState().setLauncherSetting("gameLaunchingEnabled", true);
}

/** The player ticked Start with › Launch file. */
const startFromFile = () =>
  useAppStore.getState().setLaunchWayChoice([owner], "file");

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
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(() => root.unmount());
  container.remove();
  vi.mocked(invoke).mockClear();
  vi.mocked(launchGame).mockReset();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function renderApp() {
  await act(() => root.render(<App />));
  await vi.waitFor(() => expect(useLibrarySources.getState().ready).toBe(true), {
    timeout: 5000,
  });
}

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
  return document.getElementById(`${item!.id}-menu`)!;
}

async function clickMenuItem(label: string) {
  const flyout = await openLaunchOptions();
  const item = [
    ...flyout.querySelectorAll<HTMLElement>("[data-context-menu-item]"),
  ].find((element) => element.textContent?.trim() === label);
  expect(item, `no "${label}"`).toBeDefined();
  await act(async () => item!.click());
}

const dialog = () =>
  document.querySelector<HTMLElement>(
    '[aria-labelledby="launch-arguments-dialog-title"]',
  );
const field = () => dialog()!.querySelector<HTMLInputElement>("input")!;

async function type(value: string) {
  await act(() => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!.call(field(), value);
    field().dispatchEvent(new Event("input", { bubbles: true }));
  });
}

async function save() {
  const button = [...dialog()!.querySelectorAll("button")].find(
    (element) => element.textContent?.trim() === "Save",
  );
  expect(button, "no Save").toBeDefined();
  await act(async () => button!.click());
}

async function setArguments(value: string) {
  await clickMenuItem("Startup arguments…");
  expect(dialog(), "no Startup arguments window").not.toBeNull();
  await type(value);
  await save();
  expect(dialog()).toBeNull();
}

async function click(button: HTMLButtonElement | null) {
  expect(button).not.toBeNull();
  await act(async () => button!.click());
}

const cardPlay = (label: string) =>
  container.querySelector<HTMLButtonElement>(
    `.game-library-card button[aria-label="${label}"]`,
  );

it("Play that starts the file sends the saved arguments", async () => {
  setUpRocketLeague("steam");
  startFromFile();
  await renderApp();

  await setArguments("-dx11 -nomovie");
  await click(cardPlay("Play Rocket League"));

  await vi.waitFor(() =>
    expect(launchGame).toHaveBeenCalledWith(learned, "-dx11 -nomovie"),
  );
});

it("Launch options › Play sends them too", async () => {
  setUpRocketLeague("steam");
  await renderApp();

  await setArguments("-dx11");
  await clickMenuItem("Play");

  await vi.waitFor(() =>
    expect(launchGame).toHaveBeenCalledWith(learned, "-dx11"),
  );
});

it("the banner sends them when it starts the file", async () => {
  setUpRocketLeague("steam");
  startFromFile();
  await renderApp();

  await setArguments("-dx11");
  await click(
    container.querySelector<HTMLButtonElement>(
      'button[aria-label^="Play: Rocket League"]',
    ),
  );

  await vi.waitFor(() =>
    expect(launchGame).toHaveBeenCalledWith(learned, "-dx11"),
  );
});

it("the window shows the saved arguments, and emptying the field removes them", async () => {
  setUpRocketLeague("steam");
  startFromFile();
  await renderApp();
  await setArguments("-dx11");

  await clickMenuItem("Startup arguments…");
  expect(field().value).toBe("-dx11");
  await type("  ");
  await save();
  await click(cardPlay("Play Rocket League"));

  await vi.waitFor(() =>
    expect(launchGame).toHaveBeenCalledWith(learned, undefined),
  );
});

const steamPlay = (args?: string) => ({
  provider: "steam",
  externalId: "252950",
  mode: "play",
  ...(args ? { args } : {}),
});

it("through Steam they go along, and the window says so", async () => {
  setUpRocketLeague("steam");
  await renderApp();

  await clickMenuItem("Startup arguments…");
  expect(dialog()!.textContent).toContain(
    "Passed to Rocket League when you click “Play” (from its launch file or through Steam).",
  );
  await type("-dx11 -nomovie");
  await save();
  await click(cardPlay("Play Rocket League in Steam"));

  await vi.waitFor(() =>
    expect(invoke).toHaveBeenCalledWith(
      "library_launch_app",
      steamPlay("-dx11 -nomovie"),
    ),
  );
  expect(launchGame).not.toHaveBeenCalled();
});

it("Launch options › Play in Steam sends them too", async () => {
  setUpRocketLeague("steam");
  await renderApp();

  await setArguments("-dx11");
  await clickMenuItem("Play in Steam");

  await vi.waitFor(() =>
    expect(invoke).toHaveBeenCalledWith(
      "library_launch_app",
      steamPlay("-dx11"),
    ),
  );
});

it("the banner sends them through Steam", async () => {
  setUpRocketLeague("steam");
  await renderApp();

  await setArguments("-dx11");
  await click(
    container.querySelector<HTMLButtonElement>(
      'button[aria-label^="Play in Steam: Rocket League"]',
    ),
  );

  await vi.waitFor(() =>
    expect(invoke).toHaveBeenCalledWith(
      "library_launch_app",
      steamPlay("-dx11"),
    ),
  );
});

it("a Steam game PlayCounter knows no file of offers them too, and Steam gets them", async () => {
  setUpRocketLeague("steam", { learned: false });
  await renderApp();

  await setArguments("-playcountertest");
  await click(cardPlay("Play Rocket League in Steam"));

  await vi.waitFor(() =>
    expect(invoke).toHaveBeenCalledWith(
      "library_launch_app",
      steamPlay("-playcountertest"),
    ),
  );
});

it("without arguments Steam starts the game as before", async () => {
  setUpRocketLeague("steam");
  await renderApp();

  await click(cardPlay("Play Rocket League in Steam"));

  await vi.waitFor(() =>
    expect(invoke).toHaveBeenCalledWith("library_launch_app", steamPlay()),
  );
});

it("through Epic Games nothing is sent, and the window says to set them in Epic Games", async () => {
  setUpRocketLeague("epic");
  await renderApp();

  await clickMenuItem("Startup arguments…");
  expect(dialog()!.textContent).toContain(
    "When launched through Epic Games, the game uses the launch options set in Epic Games instead.",
  );
  expect(dialog()!.textContent).toContain(
    "Passed to Rocket League when PlayCounter starts it from its launch file.",
  );
  await type("-dx11");
  await save();
  await click(cardPlay("Play Rocket League in Epic Games"));

  await vi.waitFor(() =>
    expect(invoke).toHaveBeenCalledWith("library_launch_app", {
      provider: "epic",
      externalId: "Sugar",
      mode: "play",
    }),
  );
  expect(launchGame).not.toHaveBeenCalled();
});
