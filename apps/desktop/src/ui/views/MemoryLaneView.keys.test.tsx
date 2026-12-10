// @vitest-environment happy-dom
import type { DiscoverGame } from "@playcounter/shared";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  armControllerBridge,
  disposeControllerBridge,
  initializeControllerBridge,
} from "../../controllerBridge";
import { useAppStore } from "../../store";
import { MemoryLaneView } from "./MemoryLaneView";

/* The round's keys belong to the round. The app's keyboard navigation
   (controllerBridge) also walks the sidebar with the arrows and clicks with
   Enter/Space; during a round it must not take them, or ← moves into the
   sidebar and Enter on "Keep going?" opens Settings. */

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn().mockResolvedValue(undefined),
  convertFileSrc: (value: string) => value,
}));
vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn().mockResolvedValue(() => {}),
}));
vi.mock("../../platform", () => ({ currentPlatform: () => "windows" }));

const games: DiscoverGame[] = Array.from({ length: 15 }, (_, index) => ({
  id: index + 1,
  igdbId: 1000 + index,
  name: `Game ${index + 1}`, // i18n-exempt: sample game name
  coverUrl: `https://example.com/${index}.jpg`,
  source: "igdb",
  releaseYear: 2001,
  // Game 1 has a trailer.
  ...(index === 0
    ? { videos: [{ name: "Launch trailer", youtubeId: "abc123" }] } // i18n-exempt: sample video name
    : {}),
}));

vi.mock("../../memoryLane/api", () => ({
  fetchPlatformPage: vi.fn(async () => ({ games, nextOffset: null })),
}));

let root: Root;
let content: HTMLElement;
let settingsClicks: number;

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("requestAnimationFrame", () => 0);
  localStorage.clear();
  Element.prototype.scrollIntoView = vi.fn();
  // happy-dom lays nothing out: every element counts as rendered, and the
  // navigation reads opacity and visibility to skip hidden items.
  Object.defineProperty(HTMLElement.prototype, "offsetParent", {
    configurable: true,
    get: () => document.body,
  });
  const style = window.getComputedStyle.bind(window);
  vi.stubGlobal("getComputedStyle", (element: Element) =>
    new Proxy(style(element), {
      get: (target, key) =>
        key === "opacity"
          ? target.opacity || "1"
          : key === "visibility"
            ? target.visibility || "visible"
            : Reflect.get(target, key),
    }),
  );
  useAppStore.setState(useAppStore.getInitialState(), true);
  useAppStore.setState((state) => ({
    activeView: "memoryLane",
    settings: { ...state.settings, gameLaunchingEnabled: true },
  }));
  document.body.innerHTML = `
    <aside>
      <button id="nav-lane" data-controller-item="navigation" data-controller-active-view="true">Memory lane</button>
      <button id="nav-settings" data-controller-item="navigation">Settings</button>
    </aside>
    <main data-controller-content="true" tabindex="-1"></main>
  `;
  settingsClicks = 0;
  // Settings sits below Memory lane in the sidebar.
  document.querySelector<HTMLElement>("#nav-lane")!.getBoundingClientRect =
    () => ({ top: 0, left: 0, width: 160, height: 40 }) as DOMRect;
  document.querySelector<HTMLElement>("#nav-settings")!.getBoundingClientRect =
    () => ({ top: 50, left: 0, width: 160, height: 40 }) as DOMRect;
  document.querySelector("#nav-settings")!.addEventListener("click", () => {
    settingsClicks += 1;
    useAppStore.getState().setActiveView("settings");
  });
  content = document.querySelector("main")!;
  initializeControllerBridge();
  armControllerBridge();
  root = createRoot(content);
  await act(async () => root.render(<MemoryLaneView />));
});

afterEach(async () => {
  await act(async () => root.unmount());
  disposeControllerBridge();
  document.body.innerHTML = "";
  delete (HTMLElement.prototype as { offsetParent?: unknown }).offsetParent;
  vi.unstubAllGlobals();
});

function press(key: string) {
  const target = (document.activeElement as HTMLElement | null) ?? document.body;
  act(() => {
    target.dispatchEvent(
      new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }),
    );
  });
}

function button(text: string) {
  return [...content.querySelectorAll<HTMLButtonElement>("button")].find(
    (element) => element.textContent?.includes(text),
  )!;
}

async function startRound() {
  // The first platform photo, then the round.
  await act(async () => content.querySelector<HTMLButtonElement>("button")!.click());
  await act(async () => button("Start the round").click());
  await act(async () => {});
  expect(content.textContent).toContain("Game 1");
  // A click somewhere on the page leaves the focus on the content area.
  content.focus();
}

it("keeps the arrows, Space and Enter of a round out of the sidebar", async () => {
  await startRound();
  for (const key of ["ArrowLeft", "ArrowDown", " ", "ArrowRight"]) press(key);
  for (let answered = 3; answered < 10; answered++) press("ArrowLeft");

  expect(content.textContent).toContain("Keep going?");
  expect(document.activeElement?.closest("aside")).toBeNull();

  press("Enter");

  expect(settingsClicks).toBe(0);
  expect(useAppStore.getState().activeView).toBe("memoryLane");
  expect(content.textContent).not.toContain("Keep going?");
  expect(content.textContent).toContain("Game 11");
});

it("opens the trailer as a modal dialog that takes the focus, keeps Tab inside and closes with Esc", async () => {
  // The YouTube frame stays empty: no request leaves the test.
  (
    window as unknown as {
      happyDOM: {
        settings: { navigation: { disableChildFrameNavigation: boolean } };
      };
    }
  ).happyDOM.settings.navigation.disableChildFrameNavigation = true;
  await startRound();
  press("t");
  const dialog = document.querySelector<HTMLElement>(
    '[role="dialog"][aria-modal="true"]',
  )!;
  expect(dialog).not.toBeNull();
  expect(dialog.contains(document.activeElement)).toBe(true);

  const buttons = [...dialog.querySelectorAll<HTMLButtonElement>("button")];
  buttons.at(-1)!.focus();
  press("Tab");
  expect(dialog.contains(document.activeElement)).toBe(true);
  expect(document.activeElement).not.toBe(buttons.at(-1));

  press("Escape");
  expect(document.querySelector('[role="dialog"]')).toBeNull();
});
