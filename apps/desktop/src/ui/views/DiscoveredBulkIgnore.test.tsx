// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useAppStore, useProcessScan } from "../../store";
import {
  ignoreDiscoveredProcesses,
  restoreIgnoredDiscoveredProcesses,
} from "../../tracker";
import { DiscoveredView } from "./DiscoveredView";

vi.mock("../../tracker");
vi.mock("../../platform", () => ({ currentPlatform: () => "windows" }));

let root: Root;
let container: HTMLDivElement;

function unmatchedEntry(exeName: string, exePath?: string) {
  return [
    exeName.toLowerCase(),
    {
      exeName,
      exePath,
      state: "unmatched" as const,
      lastCheckedAt: "2026-12-10T20:00:00.000Z",
    },
  ] as const;
}

function buttonByText(label: string) {
  return [...container.querySelectorAll("button")].find(
    (button) => button.textContent?.trim() === label,
  );
}

function queueRow(exeName: string) {
  return [
    ...container.querySelectorAll<HTMLButtonElement>('[role="option"]'),
  ].find((option) => option.textContent?.includes(exeName));
}

async function click(element: Element, init: MouseEventInit = {}) {
  await act(async () => {
    element.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true, ...init }),
    );
    await Promise.resolve();
  });
}

async function typeInto(input: HTMLInputElement, value: string) {
  await act(() => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  localStorage.clear();
  useAppStore.setState(useAppStore.getInitialState(), true);
  useProcessScan.setState(useProcessScan.getInitialState(), true);
  useAppStore.setState({ activeView: "discovered" });
  vi.mocked(ignoreDiscoveredProcesses).mockReset();
  vi.mocked(restoreIgnoredDiscoveredProcesses).mockReset();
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

describe("Discovered bulk selection and ignore", () => {
  it("selects multiple apps, supports shift-range, warns about likely games, and ignores with undo", async () => {
    useProcessScan.setState({
      processes: [
        {
          exeName: "alpha.exe",
          exePath: String.raw`C:\Program Files\Alpha\alpha.exe`,
        },
        {
          exeName: "beta.exe",
          exePath: String.raw`C:\Program Files\Beta\beta.exe`,
        },
      ],
    });
    useAppStore.setState({
      exeCache: new Map([
        unmatchedEntry(
          "alpha.exe",
          String.raw`C:\Program Files\Alpha\alpha.exe`,
        ),
        unmatchedEntry("beta.exe", String.raw`C:\Program Files\Beta\beta.exe`),
        unmatchedEntry(
          "MyGame.exe",
          String.raw`D:\SteamLibrary\steamapps\common\MyGame\MyGame.exe`,
        ),
        unmatchedEntry("updater.exe", String.raw`C:\Tools\updater.exe`),
      ]),
    });

    const undoPayload = {
      exeNames: ["alpha.exe", "beta.exe", "updater.exe"],
      folderKeys: [],
      restoredCacheEntries: [],
    };
    vi.mocked(ignoreDiscoveredProcesses).mockResolvedValue({
      ignoredCount: 3,
      folderIgnoredCount: 0,
      ignoreFileUpdated: true,
      suggestedCount: 0,
      undo: undoPayload,
    });
    vi.mocked(restoreIgnoredDiscoveredProcesses).mockResolvedValue(undefined);

    await act(() => root.render(<DiscoveredView />));

    // Enter selection mode from the left queue header.
    const selectButton = buttonByText("Select");
    expect(selectButton).toBeTruthy();
    await click(selectButton!);
    expect(container.textContent).toContain("Select apps to ignore");

    // Shift-click from alpha.exe to updater.exe selects the whole range (4 items).
    await click(queueRow("alpha.exe")!);
    await click(queueRow("updater.exe")!, { shiftKey: true });
    expect(container.textContent).toContain("4 apps selected");

    // MyGame.exe sits in a Steam library folder -> warning callout appears.
    expect(container.textContent).toContain("1 selected app looks like a game");

    // Clicking Keep removes the likely game from the selection.
    const keepButton = buttonByText("Keep");
    expect(keepButton).toBeTruthy();
    await click(keepButton!);
    expect(container.textContent).toContain("3 apps selected");
    expect(container.textContent).not.toContain("looks like a game");

    // Bulk ignore calls ignoreDiscoveredProcesses once with the 3 non-game apps.
    const ignoreButton = buttonByText("Ignore 3 apps");
    expect(ignoreButton).toBeTruthy();
    await click(ignoreButton!);

    expect(ignoreDiscoveredProcesses).toHaveBeenCalledTimes(1);
    expect(ignoreDiscoveredProcesses).toHaveBeenCalledWith([
      {
        exeName: "alpha.exe",
        exePath: String.raw`C:\Program Files\Alpha\alpha.exe`,
      },
      {
        exeName: "beta.exe",
        exePath: String.raw`C:\Program Files\Beta\beta.exe`,
      },
      {
        exeName: "updater.exe",
        exePath: String.raw`C:\Tools\updater.exe`,
      },
    ]);

    // Exits selection mode and adds one summary toast with an Undo action.
    expect(buttonByText("Select")).toBeTruthy();
    const toasts = useAppStore.getState().toasts;
    expect(toasts).toHaveLength(1);
    expect(toasts[0].title).toBe("3 apps ignored");
    expect(toasts[0].action?.label).toBe("Undo");

    await act(async () => {
      toasts[0].action?.run();
      await Promise.resolve();
    });
    expect(restoreIgnoredDiscoveredProcesses).toHaveBeenCalledWith(undoPayload);
  });

  it("clears hidden selection when search changes and exits selection mode on Escape first", async () => {
    useAppStore.setState({
      exeCache: new Map([
        unmatchedEntry(
          "adobe-updater.exe",
          String.raw`C:\Adobe\adobe-updater.exe`,
        ),
        unmatchedEntry(
          "discord-helper.exe",
          String.raw`C:\Discord\discord-helper.exe`,
        ),
      ]),
    });

    await act(() => root.render(<DiscoveredView />));

    await click(buttonByText("Select")!);
    await click(buttonByText("Select all")!);
    expect(container.textContent).toContain("2 apps selected");

    // Filtering clears previous selections so hidden apps are not ignored by accident.
    const searchInput = container.querySelector<HTMLInputElement>(
      '[placeholder="Search apps..."]',
    )!;
    await typeInto(searchInput, "adobe");
    expect(container.textContent).toContain("Select apps to ignore");

    // Select all now selects only the 1 filtered result.
    await click(buttonByText("Select all")!);
    expect(container.textContent).toContain("1 app selected");

    // First Escape exits selection mode while keeping the search text.
    await act(() => {
      document.body.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Escape",
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    expect(buttonByText("Select")).toBeTruthy();
    expect(searchInput.value).toBe("adobe");

    // Second Escape clears the search text as before.
    await act(() => {
      document.body.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Escape",
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    expect(searchInput.value).toBe("");
  });
});
