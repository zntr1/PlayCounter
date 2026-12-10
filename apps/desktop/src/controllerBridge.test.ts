import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  armControllerBridge,
  disposeControllerBridge,
  initializeControllerBridge,
} from "./controllerBridge";
import { getControllerKind, setControllerKind } from "./controllerKind";
import { returnToRunningGame } from "./returnToGame";
import { useAppStore } from "./store";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn() }));
vi.mock("./returnToGame", () => ({
  returnToRunningGame: vi.fn().mockResolvedValue("focused"),
}));

const invokeMock = vi.mocked(invoke);
const listenMock = vi.mocked(listen);
let controllerHandler: ((event: { payload: unknown }) => void) | undefined;
let unlisten: () => void;

beforeEach(() => {
  vi.stubGlobal("window", new EventTarget());
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: { userAgent: "Windows", platform: "Win32" },
  });
  invokeMock.mockReset().mockResolvedValue(undefined);
  unlisten = vi.fn();
  controllerHandler = undefined;
  listenMock.mockReset().mockImplementation(async (_event, handler) => {
    controllerHandler = handler as typeof controllerHandler;
    return unlisten;
  });
  useAppStore.setState((state) => ({
    activeTour: null,
    activeView: "now",
    settings: {
      ...state.settings,
      gameLaunchingEnabled: false,
      controllerNavigationEnabled: false,
    },
  }));
});

afterEach(() => {
  disposeControllerBridge();
  vi.unstubAllGlobals();
});

async function flush() {
  for (let index = 0; index < 4; index += 1) await Promise.resolve();
}

describe("controller bridge", () => {
  it("watches only after both opt-ins are enabled and stops with the master", async () => {
    initializeControllerBridge();
    armControllerBridge();
    expect(invokeMock).not.toHaveBeenCalled();

    useAppStore.getState().setLauncherSetting("gameLaunchingEnabled", true);
    expect(invokeMock).not.toHaveBeenCalled();
    useAppStore
      .getState()
      .setLauncherSetting("controllerNavigationEnabled", true);
    await flush();
    expect(invokeMock).toHaveBeenCalledWith("controller_watch_start", {
      navigation: true,
      counting: false,
      screenshot: false,
    });

    useAppStore.getState().setLauncherSetting("gameLaunchingEnabled", false);
    await flush();
    expect(invokeMock).toHaveBeenCalledWith("controller_watch_stop");
  });

  // docs/auto-pause-plan.md, "Controller input".
  it("reads pads while auto pause is on and a game runs on this PC", async () => {
    const game = {
      id: 1,
      gameId: 7,
      gameName: "Elden Ring",
      exeName: "eldenring.exe",
      coverUrl: "",
      startedAt: "2026-11-17T19:00:00.000Z",
      checkpointedAt: "2026-11-17T19:59:00.000Z",
    };
    useAppStore.setState((state) => ({
      activeSessions: [],
      settings: { ...state.settings, autoPauseEnabled: false },
    }));
    initializeControllerBridge();
    armControllerBridge();
    await flush();

    useAppStore.setState({ activeSessions: [game] });
    await flush();
    expect(invokeMock).not.toHaveBeenCalled();

    useAppStore.getState().setDesktopOverlaySetting("autoPauseEnabled", true);
    await flush();
    expect(invokeMock).toHaveBeenLastCalledWith("controller_watch_start", {
      navigation: false,
      counting: false,
      screenshot: false,
    });

    // A console timer has no PC input to read.
    useAppStore.setState({ activeSessions: [{ ...game, timer: true }] });
    await flush();
    expect(invokeMock).toHaveBeenLastCalledWith("controller_watch_stop");

    useAppStore.setState({ activeSessions: [game] });
    await flush();
    useAppStore.getState().setDesktopOverlaySetting("autoPauseEnabled", false);
    await flush();
    expect(invokeMock).toHaveBeenLastCalledWith("controller_watch_stop");
  });

  // docs/controller-screenshot-plan.md, "What the player sees" 2 and 5.
  it("reads the screenshot combo while its switch is on, without navigation or counting", async () => {
    initializeControllerBridge();
    armControllerBridge();
    await flush();
    expect(invokeMock).not.toHaveBeenCalled();

    useAppStore
      .getState()
      .setDesktopOverlaySetting("controllerScreenshotEnabled", true);
    await flush();
    expect(invokeMock).toHaveBeenLastCalledWith("controller_watch_start", {
      navigation: false,
      counting: false,
      screenshot: true,
    });

    useAppStore
      .getState()
      .setDesktopOverlaySetting("controllerScreenshotEnabled", false);
    await flush();
    expect(invokeMock).toHaveBeenLastCalledWith("controller_watch_stop");
  });

  it("reveals My Games, ignores tours, and tears down its listener", async () => {
    const controllerModes: boolean[] = [];
    window.addEventListener("playcounter:controller-mode", (event) => {
      controllerModes.push(
        (event as CustomEvent<{ active: boolean }>).detail.active,
      );
    });
    useAppStore.setState((state) => ({
      settings: {
        ...state.settings,
        gameLaunchingEnabled: true,
        controllerNavigationEnabled: true,
      },
    }));
    initializeControllerBridge();
    armControllerBridge();
    await flush();

    controllerHandler?.({ payload: { action: "reveal", at: 1 } });
    expect(useAppStore.getState().activeView).toBe("games");
    expect(controllerModes).toEqual([true]);

    useAppStore.setState({
      activeView: "now",
      activeTour: {
        tourId: "core",
        stepIndex: 0,
        returnView: "now",
        enteredStepAt: 0,
      },
    });
    controllerHandler?.({ payload: { action: "reveal", at: 2 } });
    expect(useAppStore.getState().activeView).toBe("now");

    disposeControllerBridge();
    await flush();
    expect(controllerModes.at(-1)).toBe(false);
    expect(unlisten).toHaveBeenCalledTimes(1);
    expect(invokeMock).toHaveBeenCalledWith("controller_watch_stop");
  });

  it("remembers which kind of pad sent the last input", async () => {
    setControllerKind("xbox");
    useAppStore.setState((state) => ({
      settings: {
        ...state.settings,
        gameLaunchingEnabled: true,
        controllerNavigationEnabled: true,
      },
    }));
    initializeControllerBridge();
    armControllerBridge();
    await flush();

    controllerHandler?.({
      payload: { action: "scroll", at: 1, kind: "ps5", scroll: 0 },
    });
    expect(getControllerKind()).toBe("ps5");
    controllerHandler?.({
      payload: { action: "scroll", at: 2, kind: "ps4", scroll: 0 },
    });
    expect(getControllerKind()).toBe("ps4");
    controllerHandler?.({ payload: { action: "scroll", at: 3, scroll: 0 } });
    expect(getControllerKind()).toBe("xbox");
  });

  it("jumps back to the running PC game when reveal fires while already in front", async () => {
    vi.mocked(returnToRunningGame).mockClear();
    useAppStore.setState((state) => ({
      activeView: "history",
      activeSessions: [
        {
          id: 42,
          gameId: 1,
          source: "igdb",
          gameName: "Elden Ring",
          exeName: "eldenring.exe",
          coverUrl: "",
          startedAt: "2026-12-09T10:00:00Z",
          checkpointedAt: "2026-12-09T10:00:00Z",
        },
      ] as never,
      settings: {
        ...state.settings,
        gameLaunchingEnabled: true,
        controllerNavigationEnabled: true,
      },
    }));
    initializeControllerBridge();
    armControllerBridge();
    await flush();

    controllerHandler?.({
      payload: { action: "reveal", at: 1, alreadyInFront: true },
    });
    expect(returnToRunningGame).toHaveBeenCalledWith(42, "Elden Ring");
    expect(useAppStore.getState().activeView).toBe("history");

    // With no PC game running (e.g. only a manual timer), reveal still opens My Games.
    vi.mocked(returnToRunningGame).mockClear();
    useAppStore.setState({
      activeSessions: [
        {
          id: 43,
          gameId: 1,
          source: "igdb",
          gameName: "Elden Ring",
          exeName: "eldenring.exe",
          coverUrl: "",
          startedAt: "2026-12-09T10:00:00Z",
          checkpointedAt: "2026-12-09T10:00:00Z",
          timer: true,
        },
      ] as never,
    });
    controllerHandler?.({
      payload: { action: "reveal", at: 2, alreadyInFront: true },
    });
    expect(returnToRunningGame).not.toHaveBeenCalled();
    expect(useAppStore.getState().activeView).toBe("games");
  });
});
