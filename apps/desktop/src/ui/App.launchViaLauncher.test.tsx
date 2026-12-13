// @vitest-environment happy-dom
import { invoke } from "@tauri-apps/api/core";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useAppStore } from "../store";
import type { LibraryImportEntry } from "@playcounter/core/library/types";
import { launchGame } from "../tracker";
import { App } from "./App";
import { useLibrarySources } from "./librarySources";

/* Play on a game that a launcher installed starts it through that launcher,
   even once PlayCounter has learned its .exe. Started as a bare .exe, games
   like Rocket League miss their anti-cheat starter and Steam's launch
   options (Discord report, 2026-12-02). A launch file the player set still
   wins. */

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

const exePath = String.raw`C:\Program Files (x86)\Steam\steamapps\common\rocketleague\Binaries\Win64\RocketLeague.exe`;
let root: Root;
let container: HTMLDivElement;

function setUpRocketLeague(
  provider: LibraryImportEntry["provider"],
  externalId: string,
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
  // PlayCounter has seen the game run once and learned its .exe.
  useAppStore.getState().setLaunchTarget({
    exeName: "RocketLeague.exe",
    path: exePath,
    owner: { gameId: 1, source: "igdb" },
  });
  useAppStore.getState().setLauncherSetting("gameLaunchingEnabled", true);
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
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(() => root.unmount());
  container.remove();
  vi.mocked(invoke).mockClear();
  vi.mocked(launchGame).mockClear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function renderApp() {
  await act(() => root.render(<App />));
  await vi.waitFor(() => expect(useLibrarySources.getState().ready).toBe(true), {
    timeout: 5000,
  });
}

function button(label: string) {
  return container.querySelector<HTMLButtonElement>(
    `button[aria-label="${label}"]`,
  );
}

it("starts an installed Steam game through Steam after its .exe was learned", async () => {
  setUpRocketLeague("steam", "252950");
  await renderApp();

  const play = button("Play Rocket League in Steam");
  expect(play).not.toBeNull();
  await act(async () => play!.click());

  await vi.waitFor(() =>
    expect(invoke).toHaveBeenCalledWith("library_launch_app", {
      provider: "steam",
      externalId: "252950",
      mode: "play",
    }),
  );
  expect(launchGame).not.toHaveBeenCalled();
});

it("starts an installed Epic game through Epic after its .exe was learned", async () => {
  setUpRocketLeague("epic", "Sugar");
  await renderApp();

  const play = button("Play Rocket League in Epic Games");
  expect(play).not.toBeNull();
  await act(async () => play!.click());

  await vi.waitFor(() =>
    expect(invoke).toHaveBeenCalledWith(
      "library_launch_app",
      expect.objectContaining({ provider: "epic", externalId: "Sugar" }),
    ),
  );
  expect(launchGame).not.toHaveBeenCalled();
});

it("the banner starts it through Steam too", async () => {
  setUpRocketLeague("steam", "252950");
  await renderApp();

  const play = container.querySelector<HTMLButtonElement>(
    'button[aria-label^="Play in Steam: Rocket League"]',
  );
  expect(play).not.toBeNull();
  await act(async () => play!.click());

  await vi.waitFor(() =>
    expect(invoke).toHaveBeenCalledWith("library_launch_app", {
      provider: "steam",
      externalId: "252950",
      mode: "play",
    }),
  );
  expect(launchGame).not.toHaveBeenCalled();
});

it("a launch file the player set still starts directly", async () => {
  setUpRocketLeague("steam", "252950");
  useAppStore.getState().setManualLaunchTarget({
    exeName: "RocketLeague.exe",
    path: exePath,
    owner: { gameId: 1, source: "igdb" },
  });
  await renderApp();

  const play = button("Play Rocket League");
  expect(play).not.toBeNull();
  await act(async () => play!.click());

  await vi.waitFor(() => expect(launchGame).toHaveBeenCalled());
  expect(invoke).not.toHaveBeenCalledWith(
    "library_launch_app",
    expect.anything(),
  );
});
