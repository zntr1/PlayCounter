// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useAppStore } from "../../store";
import { scanProcessesNow, startEmulatorGame } from "../../tracker";
import { EmulatorView } from "./EmulatorsView";

type DropPayload =
  | { type: "enter"; paths: string[] }
  | { type: "over" }
  | { type: "drop"; paths: string[] }
  | { type: "leave" };

const webview = vi.hoisted(() => ({
  handlers: new Set<(event: { payload: unknown }) => void>(),
}));
const platform = vi.hoisted(() => ({ name: "windows" }));

vi.mock("../../tracker");
vi.mock("../../platform", () => ({ currentPlatform: () => platform.name }));
vi.mock("../../gameDetails", () => ({
  useGameDetails: () => ({ status: "empty" }),
}));
vi.mock("@tauri-apps/api/webview", () => ({
  getCurrentWebview: () => ({
    onDragDropEvent: async (handler: (event: { payload: unknown }) => void) => {
      webview.handlers.add(handler);
      return () => webview.handlers.delete(handler);
    },
  }),
}));

const ROM = String.raw`D:\Games\Wind Waker.rvz`;
let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("__TAURI_INTERNALS__", {});
  platform.name = "windows";
  webview.handlers.clear();
  vi.mocked(startEmulatorGame)
    .mockReset()
    .mockResolvedValue({ kind: "spawned" });
  vi.mocked(scanProcessesNow).mockReset().mockResolvedValue(undefined);
  localStorage.clear();
  useAppStore.setState(useAppStore.getInitialState(), true);
  setLaunching(true);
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

function setLaunching(gameLaunchingEnabled: boolean) {
  useAppStore.setState({
    settings: { ...useAppStore.getState().settings, gameLaunchingEnabled },
  });
}

async function show() {
  await act(async () => root.render(<EmulatorView emulatorId="dolphin" />));
}

async function drag(payload: DropPayload) {
  await act(async () => {
    for (const handler of [...webview.handlers]) handler({ payload });
  });
}

const overlay = () =>
  document.querySelector<HTMLElement>("[data-emulator-drop]");
const toasts = () => useAppStore.getState().toasts.map((toast) => toast.title);

it("shows Load game and says which files can be dropped", async () => {
  await show();
  expect(container.textContent).toContain("Load game");
  expect(container.textContent).not.toContain("Start game");
  expect(container.textContent).toContain("or drop a game file here");
  expect(container.textContent).toContain(".rvz");
  expect(overlay()).toBeNull();
});

it("shows the Vita3K installation layout and rejects unrelated bin files", async () => {
  await act(async () => root.render(<EmulatorView emulatorId="vita3k" />));
  expect(container.textContent).toContain("ux0/app/");
  await drag({ type: "enter", paths: ["D:/Vita/firmware.bin"] });
  expect(overlay()?.textContent).toContain("eboot.bin");
  await drag({ type: "drop", paths: ["D:/Vita/firmware.bin"] });
  expect(startEmulatorGame).not.toHaveBeenCalled();
  const file = "D:/Vita/ux0/app/PCSE00120/eboot.bin";
  await drag({ type: "drop", paths: [file] });
  expect(startEmulatorGame).toHaveBeenCalledWith("vita3k", file);
});

it("opens the file picker from Load game", async () => {
  await show();
  const button = [...container.querySelectorAll("button")].find(
    (item) => item.textContent === "Load game",
  )!;
  await act(async () => button.click());
  expect(startEmulatorGame).toHaveBeenCalledWith("dolphin", undefined);
});

it("shows the drop target while a game file is dragged and starts it on drop", async () => {
  await show();
  await drag({ type: "enter", paths: [ROM] });
  await drag({ type: "over" });
  expect(overlay()?.textContent).toContain("Drop to start in Dolphin");
  expect(overlay()?.textContent).toContain("Wind Waker.rvz");
  expect(startEmulatorGame).not.toHaveBeenCalled();

  await drag({ type: "drop", paths: [ROM] });
  expect(overlay()).toBeNull();
  expect(startEmulatorGame).toHaveBeenCalledTimes(1);
  expect(startEmulatorGame).toHaveBeenCalledWith("dolphin", ROM);
  expect(toasts()).toEqual(["Dolphin is starting"]);
});

it("takes the drop target away when the file leaves the window", async () => {
  await show();
  await drag({ type: "enter", paths: [ROM] });
  await drag({ type: "leave" });
  expect(overlay()).toBeNull();
  expect(startEmulatorGame).not.toHaveBeenCalled();
});

it.each([
  [
    "a file the emulator cannot open",
    [String.raw`D:\Games\notes.txt`],
    "Dolphin can't open this file",
  ],
  [
    "several files",
    [ROM, String.raw`D:\Games\Other.iso`],
    "Drop one file at a time",
  ],
])("says no to %s and starts nothing", async (_name, paths, title) => {
  await show();
  await drag({ type: "enter", paths });
  expect(overlay()?.textContent).toContain(title);
  await drag({ type: "drop", paths });
  expect(overlay()).toBeNull();
  expect(startEmulatorGame).not.toHaveBeenCalled();
  expect(toasts()).toEqual([title]);
});

it("takes no files while launching games is turned off", async () => {
  setLaunching(false);
  await show();
  expect(container.textContent).not.toContain("Load game");
  expect(container.textContent).not.toContain("or drop a game file here");
  await drag({ type: "enter", paths: [ROM] });
  await drag({ type: "drop", paths: [ROM] });
  expect(overlay()).toBeNull();
  expect(startEmulatorGame).not.toHaveBeenCalled();
});

it("takes no files where games cannot be launched directly", async () => {
  platform.name = "linux";
  await show();
  expect(container.textContent).not.toContain("or drop a game file here");
  await drag({ type: "drop", paths: [ROM] });
  expect(startEmulatorGame).not.toHaveBeenCalled();
});

it("ignores a drop behind an open dialog", async () => {
  await show();
  const dialog = document.createElement("div");
  dialog.setAttribute("role", "dialog");
  dialog.setAttribute("aria-modal", "true");
  document.body.append(dialog);
  await drag({ type: "enter", paths: [ROM] });
  expect(overlay()).toBeNull();
  await drag({ type: "drop", paths: [ROM] });
  expect(startEmulatorGame).not.toHaveBeenCalled();
  dialog.remove();
});

it("stops listening when the page closes", async () => {
  await show();
  expect(webview.handlers.size).toBe(1);
  await act(async () => root.render(null));
  expect(webview.handlers.size).toBe(0);
});
