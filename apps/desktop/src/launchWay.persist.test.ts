// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { savedFieldHome } from "@playcounter/core/account/records";
import { createTransferData } from "./backup";
import {
  findLaunchArguments,
  findLaunchWayChoice,
} from "@playcounter/core/launchWay";
import { STORAGE_KEY } from "./persistence";
import { useAppStore } from "./store";
import { hydrate, persist } from "./tracker";

/* docs/launch-choice-plan.md, "Saved where": the choice and the startup
   arguments stay on this PC. */

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn().mockResolvedValue(undefined),
  convertFileSrc: (value: string) => value,
}));

const rocketLeague = [{ gameId: 1, source: "igdb" as const }];
let storage: Map<string, string>;

beforeEach(() => {
  storage = new Map();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  });
  useAppStore.setState(useAppStore.getInitialState(), true);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function restart() {
  useAppStore.setState(useAppStore.getInitialState(), true);
  hydrate();
}

it("a choice survives a restart", () => {
  useAppStore.getState().setLaunchWayChoice(rocketLeague, "steam");
  persist();
  restart();
  expect(
    findLaunchWayChoice(rocketLeague, useAppStore.getState().launchWayChoices),
  ).toBe("steam");
});

it("Automatic again is saved as no choice", () => {
  useAppStore.getState().setLaunchWayChoice(rocketLeague, "steam");
  useAppStore.getState().setLaunchWayChoice(rocketLeague, null);
  persist();
  restart();
  expect(useAppStore.getState().launchWayChoices.size).toBe(0);
});

it("a choice goes neither into a backup nor into the account", () => {
  useAppStore.getState().setLaunchWayChoice(rocketLeague, "file");
  persist();
  const saved = JSON.parse(storage.get(STORAGE_KEY)!);
  expect(saved.launchWayChoices).toHaveLength(1);
  expect(createTransferData(saved)).not.toHaveProperty("launchWayChoices");
  expect(savedFieldHome("launchWayChoices")).toBe("pc");
});

it("startup arguments survive a restart", () => {
  useAppStore.getState().setLaunchArguments(rocketLeague, "-dx11 -nomovie");
  persist();
  restart();
  expect(
    findLaunchArguments(rocketLeague, useAppStore.getState().launchArguments),
  ).toBe("-dx11 -nomovie");
});

it("empty startup arguments are saved as none", () => {
  useAppStore.getState().setLaunchArguments(rocketLeague, "-dx11");
  useAppStore.getState().setLaunchArguments(rocketLeague, "  ");
  persist();
  restart();
  expect(useAppStore.getState().launchArguments.size).toBe(0);
});

it("startup arguments go neither into a backup nor into the account", () => {
  useAppStore.getState().setLaunchArguments(rocketLeague, "-dx11");
  persist();
  const saved = JSON.parse(storage.get(STORAGE_KEY)!);
  expect(saved.launchArguments).toHaveLength(1);
  expect(createTransferData(saved)).not.toHaveProperty("launchArguments");
  expect(savedFieldHome("launchArguments")).toBe("pc");
});
