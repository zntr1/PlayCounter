// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";
import {
  consoleModeOpen,
  openConsoleMode,
} from "../../consoleMode/consoleModeState";
import type { LibraryImportEntry } from "@playcounter/core/library/types";
import { clearGameDetailsCache } from "../../gameDetails";
import { useAppStore } from "../../store";
import { ConsoleMode } from "./ConsoleMode";

/* docs/console-mode-plan.md, "What the player sees": browsing, shelves,
   Play/Stop, Details and leaving, with the keyboard. */

vi.mock("../../tracker");
// Steam's file for Elden Ring on this PC; the other games have none.
vi.mock("../../achievements/steam", () => ({
  readSteamAchievements: vi.fn(async (appId: string) =>
    appId === "1245620"
      ? {
          status: "ok",
          hasPlayerStats: true,
          achievements: [
            {
              id: "a",
              name: "Elden Lord",
              description: "Became Elden Lord",
              hidden: false,
              unlocked: true,
              unlockedAt: Date.parse("2026-11-01T20:00:00Z"),
            },
            {
              id: "b",
              name: "Malenia",
              description: "Defeated Malenia",
              hidden: false,
              unlocked: true,
              unlockedAt: Date.parse("2026-12-01T20:00:00Z"),
            },
            {
              id: "c",
              name: "Age of Stars",
              description: "Secret ending",
              hidden: true,
              unlocked: false,
            },
            {
              id: "d",
              name: "Legendary Talismans",
              description: "Acquired all talismans",
              hidden: false,
              unlocked: false,
              progress: { current: 5, target: 10 },
            },
            {
              id: "e",
              name: "Legendary Spells",
              description: "Acquired all spells",
              hidden: false,
              unlocked: false,
            },
          ],
        }
      : { status: "noAchievements" },
  ),
  steamAchievementCatalog: vi.fn(async () => {
    throw new Error("Offline");
  }),
}));
vi.mock("../../platform", () => ({ currentPlatform: () => "windows" }));
vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn().mockResolvedValue(undefined),
  convertFileSrc: (value: string) => value,
}));
// The pad: the bridge listens for Rust's "controller-input" events.
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn() }));

let root: Root;
let container: HTMLDivElement;

const GAMES = [
  {
    gameId: 1,
    appId: "1245620",
    name: "Elden Ring",
    seconds: 500_000,
    readAt: "2026-12-04T20:00:00Z",
  },
  {
    gameId: 2,
    appId: "1145350",
    name: "Hades II",
    seconds: 200_000,
    readAt: "2026-12-02T20:00:00Z",
  },
  {
    gameId: 3,
    appId: "2379780",
    name: "Balatro",
    seconds: 260_000,
    readAt: "2026-08-01T20:00:00Z",
  },
];

function seedLibrary() {
  const imports = new Map<string, LibraryImportEntry>();
  for (const game of GAMES) {
    imports.set(`steam:${game.appId}`, {
      provider: "steam",
      externalId: game.appId,
      gameId: game.gameId,
      igdbId: 100 + game.gameId,
      source: "igdb",
      name: game.name,
      coverUrl: "",
      importedAt: "2026-01-01T12:00:00Z",
      lastReadAt: game.readAt,
      providerLastPlayedAt: game.readAt,
      providerHasPlayedEvidence: true,
      providerSeconds: game.seconds,
      linkedExeNames: [],
      linkedExeSources: [],
    } as LibraryImportEntry);
  }
  useAppStore.setState({ libraryImports: imports });
  for (const game of GAMES)
    useAppStore.getState().setLibraryInstall({
      provider: "steam",
      externalId: game.appId,
      installPath: `C:\\Games\\${game.name}`,
      scannedAt: "2026-12-01T12:00:00Z",
    });
  useAppStore.getState().setLauncherSetting("gameLaunchingEnabled", true);
}

function key(name: string) {
  act(() => {
    window.dispatchEvent(
      new KeyboardEvent("keydown", { key: name, bubbles: true }),
    );
  });
}

function shownGame() {
  return container
    .querySelector(".console-cover.is-selected")
    ?.getAttribute("aria-label");
}

function openShelf() {
  return container.querySelector(".console-shelf.is-on")?.textContent;
}

function dialogTitles() {
  return [...document.querySelectorAll('[role="dialog"]')].map(
    (dialog) => dialog.querySelector("h2")?.textContent ?? "",
  );
}

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("Offline")));
  localStorage.clear();
  useAppStore.setState(useAppStore.getInitialState(), true);
  seedLibrary();
  await openConsoleMode();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => root.render(<ConsoleMode />));
});

afterEach(async () => {
  await act(() => root.unmount());
  container.remove();
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

it("shows the game played last as the poster; the arrow keys go to the next and the previous game", () => {
  expect(shownGame()).toBe("Elden Ring");
  key("ArrowRight");
  expect(shownGame()).toBe("Hades II");
  key("ArrowRight");
  expect(shownGame()).toBe("Balatro");
  key("ArrowRight");
  expect(shownGame()).toBe("Balatro");
  key("ArrowLeft");
  expect(shownGame()).toBe("Hades II");
});

it("switches the shelf with Q and E, round", () => {
  expect(openShelf()).toBe("Recently played");
  key("e");
  expect(openShelf()).toBe("Recently added");
  key("e");
  expect(openShelf()).toBe("All games");
  expect(shownGame()).toBe("Balatro");
  key("e");
  expect(openShelf()).toBe("Recently played");
  key("q");
  expect(openShelf()).toBe("All games");
});

it("offers Return to game and Stop for a running PC game; Enter returns to it, Stop asks to close it", async () => {
  const { focusRunningGame } = await import("../../tracker");
  vi.mocked(focusRunningGame).mockResolvedValue("focused");
  await act(async () =>
    useAppStore.setState({
      activeSessions: [
        {
          id: 7,
          gameId: 1,
          source: "igdb",
          gameName: "Elden Ring",
          exeName: "eldenring.exe",
          coverUrl: "",
          startedAt: "2026-12-05T10:00:00Z",
          checkpointedAt: "2026-12-05T10:00:00Z",
        },
      ] as never,
    }),
  );
  expect(container.querySelector(".console-play")?.textContent).toContain(
    "Return to game",
  );
  expect(container.querySelector(".console-stop-button")?.textContent).toContain(
    "Stop",
  );
  key("Enter");
  expect(focusRunningGame).toHaveBeenCalledWith(7);
  expect(document.querySelector('[role="dialog"]')).toBeNull();

  await act(async () => {
    container.querySelector<HTMLButtonElement>(".console-stop-button")!.click();
  });
  expect(document.querySelector('[role="dialog"]')).not.toBeNull();
});

it("clicking the top-bar running pill returns to the running game", async () => {
  const { focusRunningGame } = await import("../../tracker");
  vi.mocked(focusRunningGame).mockResolvedValue("focused");
  await act(async () =>
    useAppStore.setState({
      activeSessions: [
        {
          id: 7,
          gameId: 1,
          source: "igdb",
          gameName: "Elden Ring",
          exeName: "eldenring.exe",
          coverUrl: "",
          startedAt: "2026-12-05T10:00:00Z",
          checkpointedAt: "2026-12-05T10:00:00Z",
        },
      ] as never,
    }),
  );
  key("ArrowRight");
  expect(shownGame()).toBe("Hades II");
  await act(async () => {
    container.querySelector<HTMLButtonElement>("button.console-running")!.click();
  });
  expect(focusRunningGame).toHaveBeenCalledWith(7);
});

it("opens Details with I and closes them with Esc", () => {
  key("i");
  expect(dialogTitles()).toEqual(["Elden Ring"]);
  key("Escape");
  expect(dialogTitles()).toEqual([]);
  expect(consoleModeOpen()).toBe(true);
});

it("asks before leaving: Esc shows the question, Leave closes console mode", async () => {
  key("Escape");
  expect(document.body.textContent).toContain("Leave console mode?");
  const leave = [...document.querySelectorAll("button")].find((button) =>
    button.textContent?.endsWith("Leave"),
  )!;
  await act(async () => leave.click());
  expect(consoleModeOpen()).toBe(false);
});

/** Renders again with an API that knows a banner for every game, and
 *  pictures that count as loaded only when the test says so. */
async function renderWithBanners() {
  await act(() => root.unmount());
  clearGameDetailsCache();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      if (!url.pathname.endsWith("/api/games/details"))
        return new Response("{}", { status: 404 });
      const ids = (url.searchParams.get("igdbIds") ?? "")
        .split(",")
        .map(Number);
      return Response.json({
        details: ids.map((igdbId) => ({
          igdbId,
          developers: [],
          publishers: [],
          genres: [],
          gameModes: [],
          platforms: [],
          heroUrls: [`https://cdn2.steamgriddb.com/hero/${igdbId}.png`],
        })),
      });
    }),
  );
  const preloaded: string[] = [];
  vi.stubGlobal(
    "Image",
    class {
      decoding = "auto";
      set src(value: string) {
        preloaded.push(value);
      }
      decode() {
        return Promise.resolve();
      }
    },
  );
  root = createRoot(container);
  await act(async () => root.render(<ConsoleMode />));
  return preloaded;
}

function banner(igdbId: number) {
  return container.querySelector<HTMLImageElement>(
    `.console-backdrop img[src="https://cdn2.steamgriddb.com/hero/${igdbId}.png"]`,
  );
}

function shownBanners() {
  return [
    ...container.querySelectorAll<HTMLImageElement>(
      ".console-backdrop img.console-art.is-shown",
    ),
  ].map((image) => image.getAttribute("src"));
}

it("loads the banners of the games in Up next before they are selected", async () => {
  const preloaded = await renderWithBanners();

  await vi.waitFor(
    () =>
      expect(preloaded).toEqual(
        expect.arrayContaining([
          "https://cdn2.steamgriddb.com/hero/101.png",
          "https://cdn2.steamgriddb.com/hero/102.png",
          "https://cdn2.steamgriddb.com/hero/103.png",
        ]),
      ),
    { timeout: 4000 },
  );
  expect(shownGame()).toBe("Elden Ring");
});

it("never shows the previous game's banner behind the next game", async () => {
  await renderWithBanners();
  // Details requests keep a second apart (gameDetails.ts): wait past that.
  await vi.waitFor(() => expect(banner(101)).not.toBeNull(), { timeout: 4000 });
  act(() => {
    banner(101)!.dispatchEvent(new Event("load"));
  });
  expect(shownBanners()).toEqual(["https://cdn2.steamgriddb.com/hero/101.png"]);

  key("ArrowRight");
  // Hades II's banner has not loaded yet: no banner at all, not Elden Ring's.
  expect(shownBanners()).toEqual([]);

  await vi.waitFor(() => expect(banner(102)).not.toBeNull(), { timeout: 4000 });
  act(() => {
    banner(102)!.dispatchEvent(new Event("load"));
  });
  expect(shownBanners()).toEqual(["https://cdn2.steamgriddb.com/hero/102.png"]);
});

it("shows no banner for games the player races past, and the one they stop at", async () => {
  const art = (id: number) => `https://cdn2.steamgriddb.com/hero/${id}.png`;
  await act(async () =>
    useAppStore.setState({
      customHeroArt: {
        "igdb:1": art(101),
        "igdb:2": art(102),
        "igdb:3": art(103),
      },
    }),
  );
  vi.useFakeTimers();
  onTestFinished(() => {
    vi.useRealTimers();
  });
  // A single move: the banner comes at once.
  key("ArrowRight");
  expect(banner(102)).not.toBeNull();
  // The next one right after it: only the poster follows.
  key("ArrowRight");
  expect(shownGame()).toBe("Balatro");
  expect(banner(103)).toBeNull();
  act(() => {
    vi.advanceTimersByTime(300);
  });
  expect(banner(103)).not.toBeNull();
});

it("lists the game's achievements under its summary in Details: unlocked first, newest first, then locked; a hidden one keeps its secret", async () => {
  key("i");
  await vi.waitFor(() =>
    expect(
      document.querySelectorAll(".console-sheet-achievements li"),
    ).toHaveLength(5),
  );
  const sheet = document.querySelector(".console-sheet")!;
  const names = [
    ...sheet.querySelectorAll(".console-sheet-achievements li h3"),
  ].map((title) => title.textContent);
  expect(names).toEqual([
    "Malenia",
    "Elden Lord",
    "Legendary Talismans",
    "Hidden achievement",
    "Legendary Spells",
  ]);
  expect(sheet.textContent).not.toContain("Secret ending");
  expect(sheet.textContent).toContain("2 of 5");
});

it("shows the PlayCounter logo with its name at the top left", () => {
  const logo = container.querySelector<HTMLImageElement>(".console-top img")!;
  expect(logo.getAttribute("alt")).toBe("PlayCounter");
  expect(logo.getAttribute("src")).toBe("/brand/playcounter-logo-on-dark.svg");
});

it("labels Leave and Stay with the pad's A and B while a pad drives the app, and A always leaves", async () => {
  const { CONTROLLER_MODE_EVENT } = await import("../../controllerBridge");
  // What App does when a pad is used: the attribute for what mounts later,
  // the event for what is on screen.
  document.documentElement.setAttribute("data-controller-mode", "true");
  onTestFinished(() =>
    document.documentElement.removeAttribute("data-controller-mode"),
  );
  act(() => {
    window.dispatchEvent(
      new CustomEvent(CONTROLLER_MODE_EVENT, { detail: { active: true } }),
    );
  });
  key("Escape");
  const buttons = [
    ...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button'),
  ];
  const leave = buttons.find((button) =>
    button.textContent?.includes("Leave"),
  )!;
  const stay = buttons.find((button) => button.textContent?.includes("Stay"))!;

  expect(leave.querySelector("img")?.getAttribute("src")).toContain("T_X_A_");
  expect(stay.querySelector("img")?.getAttribute("src")).toContain("T_X_B_");
  // B is Stay (it closes the question); the pad's ring never lands on Stay,
  // so A means Leave.
  expect(stay.closest("[data-controller-ignore]")).not.toBeNull();
});

it("labels Leave and Stay with Enter and Esc for the keyboard", () => {
  key("Escape");
  const buttons = [
    ...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button'),
  ];
  const leave = buttons.find((button) =>
    button.textContent?.includes("Leave"),
  )!;
  const stay = buttons.find((button) => button.textContent?.includes("Stay"))!;

  expect(leave.querySelector("kbd")?.textContent).toBe("Enter");
  expect(stay.querySelector("kbd")?.textContent).toBe("Esc");
});

it("labels Play and Details with Enter and I for the keyboard and mouse, with A and Y only while a pad drives the app", async () => {
  const play = () =>
    container.querySelector<HTMLButtonElement>(".console-play")!;
  const details = () =>
    container.querySelector<HTMLButtonElement>(".console-details-button")!;
  expect(play().querySelector("img")).toBeNull();
  expect(play().querySelector("kbd")?.textContent).toBe("Enter");
  expect(details().querySelector("img")).toBeNull();
  expect(details().querySelector("kbd")?.textContent).toBe("I");

  const { CONTROLLER_MODE_EVENT } = await import("../../controllerBridge");
  act(() => {
    window.dispatchEvent(
      new CustomEvent(CONTROLLER_MODE_EVENT, { detail: { active: true } }),
    );
  });
  expect(play().querySelector("img")?.getAttribute("src")).toContain("T_X_A_");
  expect(details().querySelector("img")?.getAttribute("src")).toContain(
    "T_X_Y_",
  );
});

it("asks before stopping a running game in console mode's own look: A stops it, B cancels", async () => {
  const { closeRunningGame } = await import("../../tracker");
  vi.mocked(closeRunningGame).mockResolvedValue("closed");
  document.documentElement.setAttribute("data-controller-mode", "true");
  onTestFinished(() =>
    document.documentElement.removeAttribute("data-controller-mode"),
  );
  await act(async () =>
    useAppStore.setState({
      activeSessions: [
        {
          id: 7,
          gameId: 1,
          source: "igdb",
          gameName: "Elden Ring",
          exeName: "eldenring.exe",
          coverUrl: "",
          startedAt: "2026-12-05T10:00:00Z",
          checkpointedAt: "2026-12-05T10:00:00Z",
        },
      ] as never,
    }),
  );
  await act(async () => {
    container.querySelector<HTMLButtonElement>(".console-stop-button")!.click();
  });

  const question = document.querySelector<HTMLElement>(
    '.console-question[role="dialog"]',
  );
  expect(question).not.toBeNull();
  expect(question!.querySelector("h2")?.textContent).toBe("Stop Elden Ring?");
  const buttons = [...question!.querySelectorAll("button")];
  const stop = buttons.find((button) =>
    button.textContent?.endsWith("Stop game"),
  )!;
  const cancel = buttons.find((button) =>
    button.textContent?.endsWith("Cancel"),
  )!;
  expect(stop.querySelector("img")?.getAttribute("src")).toContain("T_X_A_");
  expect(cancel.querySelector("img")?.getAttribute("src")).toContain("T_X_B_");
  expect(cancel.closest("[data-controller-ignore]")).not.toBeNull();

  await act(async () => stop.click());
  expect(closeRunningGame).toHaveBeenCalledWith(7, false);
});

/** The real controller bridge, driven like the pad drives it. */
async function withPad() {
  const { listen } = await import("@tauri-apps/api/event");
  const bridge = await import("../../controllerBridge");
  let handler: (event: {
    payload: { action: string; at: number };
  }) => void = () => {};
  vi.mocked(listen).mockImplementation(async (_event, callback) => {
    handler = callback as typeof handler;
    return () => {};
  });
  // As in controllerBridge.dom.test.ts: frames wait, and happy-dom computes
  // no styles while the bridge only rings what is shown.
  vi.stubGlobal("requestAnimationFrame", () => 0);
  vi.stubGlobal("getComputedStyle", () => ({
    display: "block",
    visibility: "visible",
    opacity: "1",
  }));
  useAppStore
    .getState()
    .setLauncherSetting("controllerNavigationEnabled", true);
  bridge.initializeControllerBridge();
  bridge.armControllerBridge();
  onTestFinished(() => bridge.disposeControllerBridge());
  await act(async () => {});
  return (action: string) =>
    act(() => handler({ payload: { action, at: Date.now() } }));
}

it("with the pad: B asks to leave, A leaves", async () => {
  const pad = await withPad();
  pad("back");
  expect(document.querySelector(".console-question")).not.toBeNull();

  pad("confirm");
  await act(async () => {});
  expect(consoleModeOpen()).toBe(false);
});

it("with the pad: B in the question stays in console mode", async () => {
  const pad = await withPad();
  pad("back");
  pad("back");
  expect(document.querySelector(".console-question")).toBeNull();
  expect(consoleModeOpen()).toBe(true);
});

it("with the pad: A on a running PC game returns to it; X asks, A stops it", async () => {
  const { closeRunningGame, focusRunningGame } = await import("../../tracker");
  vi.mocked(closeRunningGame).mockResolvedValue("closed");
  vi.mocked(focusRunningGame).mockResolvedValue("focused");
  await act(async () =>
    useAppStore.setState({
      activeSessions: [
        {
          id: 7,
          gameId: 1,
          source: "igdb",
          gameName: "Elden Ring",
          exeName: "eldenring.exe",
          coverUrl: "",
          startedAt: "2026-12-05T10:00:00Z",
          checkpointedAt: "2026-12-05T10:00:00Z",
        },
      ] as never,
    }),
  );
  const pad = await withPad();
  pad("confirm");
  expect(focusRunningGame).toHaveBeenCalledWith(7);
  expect(document.querySelector(".console-question")).toBeNull();

  pad("stopGame");
  expect(document.querySelector(".console-question h2")?.textContent).toBe(
    "Stop Elden Ring?",
  );

  pad("confirm");
  await act(async () => {});
  expect(closeRunningGame).toHaveBeenCalledWith(7, false);
});

it("with the pad: reveal selects the running game in console mode", async () => {
  await act(async () =>
    useAppStore.setState({
      activeSessions: [
        {
          id: 7,
          gameId: 1,
          source: "igdb",
          gameName: "Elden Ring",
          exeName: "eldenring.exe",
          coverUrl: "",
          startedAt: "2026-12-05T10:00:00Z",
          checkpointedAt: "2026-12-05T10:00:00Z",
        },
      ] as never,
    }),
  );
  const pad = await withPad();
  pad("right");
  expect(shownGame()).toBe("Hades II");

  pad("reveal");
  expect(shownGame()).toBe("Elden Ring");
});

it("with the pad: Y opens Details, A on its close button closes them", async () => {
  const pad = await withPad();
  pad("openDetails");
  expect(document.querySelector(".console-sheet")).not.toBeNull();

  pad("confirm");
  expect(document.querySelector(".console-sheet")).toBeNull();
  expect(consoleModeOpen()).toBe(true);
});

it("keeps the Details close button in its corner when the pad rings it", () => {
  key("i");
  const close = document.querySelector<HTMLElement>(".console-sheet-close")!;
  // The ring's rule in styles.css makes a ringed item position: relative
  // unless it carries the "absolute" class; relative moved it out of the
  // panel (D-pad left in Details).
  expect(close.classList.contains("absolute")).toBe(true);
});

it("labels Return to game with the key that presses it, and Stop for a manual timer", async () => {
  await act(async () =>
    useAppStore.setState({
      activeSessions: [
        {
          id: 7,
          gameId: 1,
          source: "igdb",
          gameName: "Elden Ring",
          exeName: "eldenring.exe",
          coverUrl: "",
          startedAt: "2026-12-05T10:00:00Z",
          checkpointedAt: "2026-12-05T10:00:00Z",
        },
      ] as never,
    }),
  );
  const button = container.querySelector<HTMLButtonElement>(".console-play")!;
  expect(button.textContent).toBe("EnterReturn to game");
  expect(button.querySelector("kbd")?.textContent).toBe("Enter");

  await act(async () =>
    useAppStore.setState({
      activeSessions: [
        {
          id: 8,
          gameId: 1,
          source: "igdb",
          gameName: "Elden Ring",
          exeName: "eldenring.exe",
          coverUrl: "",
          startedAt: "2026-12-05T10:00:00Z",
          checkpointedAt: "2026-12-05T10:00:00Z",
          timer: true,
        },
      ] as never,
    }),
  );
  expect(button.textContent).toBe("EnterStop");
  expect(container.querySelector(".console-stop-button")).toBeNull();
});

it("takes the focus when it opens, so the keys don't stay on the app behind it", () => {
  expect(
    container.querySelector(".console-mode")!.contains(document.activeElement),
  ).toBe(true);
});

it("leaves Enter and Space to a button the keyboard is on: Enter on Leave doesn't stop the running game", async () => {
  await act(async () =>
    useAppStore.setState({
      activeSessions: [
        {
          id: 7,
          gameId: 1,
          source: "igdb",
          gameName: "Elden Ring",
          exeName: "eldenring.exe",
          coverUrl: "",
          startedAt: "2026-12-05T10:00:00Z",
          checkpointedAt: "2026-12-05T10:00:00Z",
        },
      ] as never,
    }),
  );
  const leave = container.querySelector<HTMLButtonElement>(".console-leave")!;
  leave.focus();
  for (const name of ["Enter", " "]) {
    const event = new KeyboardEvent("keydown", {
      key: name,
      bubbles: true,
      cancelable: true,
    });
    act(() => {
      leave.dispatchEvent(event);
    });
    // Not taken: the button's own click runs.
    expect(event.defaultPrevented).toBe(false);
  }
  expect(document.querySelector('[role="dialog"]')).toBeNull();
});

it("gives the focus back to what had it when console mode closes", async () => {
  await act(() => root.unmount());
  const opener = document.createElement("button");
  document.body.append(opener);
  opener.focus();
  // Frames run when the test says so, after the DOM changed, as in a browser.
  const frames: FrameRequestCallback[] = [];
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) =>
    frames.push(callback),
  );
  root = createRoot(container);
  await act(async () => root.render(<ConsoleMode />));
  expect(document.activeElement).not.toBe(opener);

  await act(() => root.unmount());
  for (const frame of frames.splice(0)) frame(0);
  expect(document.activeElement).toBe(opener);
  // For afterEach.
  root = createRoot(container);
});
