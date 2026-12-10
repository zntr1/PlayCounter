// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { invokeMock } = vi.hoisted(() => ({ invokeMock: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({
  convertFileSrc: (value: string) => value,
  invoke: invokeMock,
}));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn() }));

import { useAppStore } from "./store";
import {
  ignoreDiscoveredProcesses,
  restoreIgnoredDiscoveredProcesses,
} from "./tracker";

describe("ignoreDiscoveredProcesses and undo restore", () => {
  const userIgnored = new Set<string>();

  beforeEach(() => {
    localStorage.clear();
    userIgnored.clear();
    useAppStore.setState(useAppStore.getInitialState(), true);
    useAppStore.setState({
      settings: {
        ...useAppStore.getState().settings,
        autoShareIgnoredProcesses: false,
      },
    });
    invokeMock.mockReset();
    invokeMock.mockImplementation(
      async (command: string, args?: Record<string, unknown>) => {
        if (command === "set_user_ignored_processes") {
          const names = (args?.exeNames as string[]) ?? [];
          const ignored = Boolean(args?.ignored);
          for (const name of names) {
            const lower = name.toLowerCase();
            if (ignored) userIgnored.add(lower);
            else userIgnored.delete(lower);
          }
          return {
            processes: [...userIgnored],
            userProcesses: [...userIgnored],
            userFilePath: String.raw`C:\ignored.txt`,
          };
        }
        if (command === "scan_processes") return [];
        return undefined;
      },
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("batches normal exes into one Rust call, scopes generic exes to their folder, and restores all on undo", async () => {
    const gameExePath = String.raw`D:\Games\MyRPG\Game.exe`;
    const fanControlPath = String.raw`C:\Tools\FanControl.exe`;
    const obsPath = String.raw`C:\Tools\obs64.exe`;

    useAppStore.setState({
      exeCache: new Map([
        [
          "fancontrol.exe",
          {
            exeName: "FanControl.exe",
            exePath: fanControlPath,
            state: "unmatched",
            lastCheckedAt: "2026-12-10T20:00:00.000Z",
          },
        ],
        [
          "obs64.exe",
          {
            exeName: "obs64.exe",
            exePath: obsPath,
            state: "unmatched",
            lastCheckedAt: "2026-12-10T20:00:00.000Z",
          },
        ],
        [
          "game.exe",
          {
            exeName: "Game.exe",
            exePath: gameExePath,
            state: "unmatched",
            lastCheckedAt: "2026-12-10T20:00:00.000Z",
          },
        ],
      ]),
    });

    const outcome = await ignoreDiscoveredProcesses([
      { exeName: "FanControl.exe", exePath: fanControlPath },
      { exeName: "obs64.exe", exePath: obsPath },
      { exeName: "Game.exe", exePath: gameExePath },
    ]);

    expect(outcome.ignoredCount).toBe(3);
    expect(outcome.folderIgnoredCount).toBe(1);
    expect(outcome.ignoreFileUpdated).toBe(true);

    // Only one batch IPC write, containing only non-generic exes.
    const batchCalls = invokeMock.mock.calls.filter(
      ([command]) => command === "set_user_ignored_processes",
    );
    expect(batchCalls).toHaveLength(1);
    expect(batchCalls[0][1]).toEqual({
      exeNames: ["FanControl.exe", "obs64.exe"],
      ignored: true,
    });

    // Game.exe is ignored only for its folder, never globally.
    const afterIgnore = useAppStore.getState();
    expect(afterIgnore.userIgnoredProcesses.has("game.exe")).toBe(false);
    expect(afterIgnore.blacklist.has("game.exe")).toBe(false);
    expect(afterIgnore.ignoredExeFolders.size).toBe(1);
    expect(afterIgnore.blacklist.has("fancontrol.exe")).toBe(true);
    expect(afterIgnore.blacklist.has("obs64.exe")).toBe(true);
    expect(afterIgnore.exeCache.size).toBe(0);

    // Undo restores both normal exes and the folder-scoped generic exe plus saved unmatched cache entries.
    await restoreIgnoredDiscoveredProcesses(outcome.undo);

    const afterUndo = useAppStore.getState();
    expect(afterUndo.userIgnoredProcesses.size).toBe(0);
    expect(afterUndo.blacklist.size).toBe(0);
    expect(afterUndo.ignoredExeFolders.size).toBe(0);
    expect(afterUndo.exeCache.has("fancontrol.exe")).toBe(true);
    expect(afterUndo.exeCache.has("obs64.exe")).toBe(true);
    expect(afterUndo.exeCache.has("game.exe")).toBe(true);
  });
});
