// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn().mockResolvedValue(undefined),
  convertFileSrc: (value: string) => value,
}));

import {
  rememberAddedNotice,
  useAddedNotice,
  type AddedSummary,
} from "../account/addedNotice";
import { AddedNotice } from "./AddedNotice";

// docs/account-merge-plan.md, "Step 7", the card after the restart: after a
// library or a file was added, the next start shows one card with what came,
// the covers of up to three new games, and no button. It closes with × and
// does not come back.

const H = 3600;
const added = (more: Partial<AddedSummary> = {}): AddedSummary => ({
  from: "pc",
  games: 45,
  playtimeSeconds: 126 * H,
  sessions: 328,
  covers: [
    "https://covers.test/stardew.jpg",
    "https://covers.test/balatro.jpg",
    "https://covers.test/celeste.jpg",
  ],
  ...more,
});

let container: HTMLDivElement;
let root: Root | null = null;
const text = () => container.textContent ?? "";

/** The app starts: the card reads what the run before kept. */
async function start() {
  useAddedNotice.setState({ summary: undefined });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(() => root!.render(createElement(AddedNotice)));
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  localStorage.clear();
});

afterEach(async () => {
  await act(() => root?.unmount());
  root = null;
  container.remove();
  vi.unstubAllGlobals();
});

describe("the card after a library was added", () => {
  it("says what came into the account, with the covers of the games that came new", async () => {
    rememberAddedNotice(added());
    await start();
    expect(text()).toContain("This PC's games are in your account now");
    expect(text()).toContain("+45 games");
    expect(text()).toContain("+126h 0m");
    expect(text()).toContain("+328 sessions");
    expect(
      [...container.querySelectorAll("img")].map((image) => image.src),
    ).toEqual(added().covers);
    // No button but the one that closes it.
    expect(container.querySelectorAll("button")).toHaveLength(1);
  });

  it("says the backup is in the library after an imported file", async () => {
    rememberAddedNotice(added({ from: "file", games: 2, covers: [] }));
    await start();
    expect(text()).toContain("The backup is in your library now");
    expect(text()).toContain("+2 games");
  });

  it("closes with × and does not come back at the next start", async () => {
    rememberAddedNotice(added());
    await start();
    await act(async () => container.querySelector("button")!.click());
    expect(text()).toBe("");
    await act(() => root!.unmount());
    container.remove();
    await start();
    expect(text()).toBe("");
  });

  it("shows nothing when nothing was added", async () => {
    await start();
    expect(text()).toBe("");
  });
});
