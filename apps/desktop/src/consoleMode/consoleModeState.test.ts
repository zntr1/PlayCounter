import { beforeEach, describe, expect, it, vi } from "vitest";

/* docs/console-mode-plan.md, "What the player sees" 1 and 11: the title bar
   button opens console mode in fullscreen, leaving puts the window back the
   way it was. */

const screen = vi.hoisted(() => ({ fullscreen: false }));
vi.mock("../fullscreen", () => ({
  setFullscreen: vi.fn(async (value: boolean) => {
    const before = screen.fullscreen;
    screen.fullscreen = value;
    return before;
  }),
}));

import {
  closeConsoleMode,
  consoleModeOpen,
  openConsoleMode,
} from "./consoleModeState";

describe("console mode and fullscreen", () => {
  beforeEach(async () => {
    await closeConsoleMode();
  });

  it("opens in fullscreen from a normal window and goes back to the normal window when left", async () => {
    screen.fullscreen = false;

    await openConsoleMode();
    expect(consoleModeOpen()).toBe(true);
    expect(screen.fullscreen).toBe(true);

    await closeConsoleMode();
    expect(consoleModeOpen()).toBe(false);
    expect(screen.fullscreen).toBe(false);
  });

  it("stays in fullscreen after leaving when the window was fullscreen before", async () => {
    screen.fullscreen = true;

    await openConsoleMode();
    await closeConsoleMode();

    expect(consoleModeOpen()).toBe(false);
    expect(screen.fullscreen).toBe(true);
  });
});
