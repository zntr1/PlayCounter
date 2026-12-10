// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useAppStore, type ActiveSession } from "../../store";
import {
  closeRunningGame,
  focusRunningGame,
  launchGame,
} from "../../tracker";
import { LibraryTestShell } from "./libraryTestShell";

vi.mock("../../tracker");
vi.mock("../../platform", () => ({ currentPlatform: () => "windows" }));
vi.mock("../../gameDetails", () => ({
  useGameDetails: () => ({ status: "empty" }),
}));

const DATE = "2026-10-24T12:00:00.000Z";
let root: Root;
let container: HTMLDivElement;

const game = (gameId: number, gameName: string) => ({
  exeName: `${gameName}.exe`,
  state: "matched" as const,
  gameId,
  gameName,
  coverUrl: "",
  source: "custom" as const,
  identifierSource: "custom" as const,
  lastCheckedAt: DATE,
});
const HADES = game(-1, "Hades");
const CELESTE = game(-2, "Celeste");
const running = (overrides: Partial<ActiveSession> = {}): ActiveSession => ({
  id: 7,
  gameId: HADES.gameId,
  gameName: HADES.gameName,
  exeName: HADES.exeName,
  coverUrl: "",
  source: "custom",
  startedAt: DATE,
  checkpointedAt: DATE,
  ...overrides,
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  localStorage.clear();
  useAppStore.setState(useAppStore.getInitialState(), true);
  useAppStore.setState({
    activeView: "games",
    settings: {
      ...useAppStore.getState().settings,
      gameLaunchingEnabled: true,
      libraryShowShelves: false,
    },
    manualLaunchTargets: new Map(
      [HADES, CELESTE].map((entry) => [
        `${entry.gameId}:custom`,
        {
          exeName: entry.exeName,
          path: `C:/Games/${entry.exeName}`,
          owner: { gameId: entry.gameId, source: "custom" as const },
        },
      ]),
    ),
  });
  useAppStore.getState().setExeCacheEntry(HADES);
  useAppStore.getState().setExeCacheEntry(CELESTE);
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

function card(name: string) {
  return [...container.querySelectorAll(".game-library-card")].find((item) =>
    item.textContent?.includes(name),
  )!;
}

function stopButton(name: string) {
  return card(name).querySelector<HTMLButtonElement>(
    `[aria-label="Stop ${name}"]`,
  );
}

function button(text: string) {
  return [...document.querySelectorAll("button")].find(
    (item) => item.textContent?.trim() === text,
  );
}

it("offers a square Stop beside Running on a running game's card, behind a confirmation", async () => {
  vi.mocked(closeRunningGame).mockResolvedValue("closed");
  useAppStore.setState({ activeSessions: [running()] });
  await act(() => root.render(<LibraryTestShell />));

  expect(card("Hades").textContent).toContain("Running");
  const stop = stopButton("Hades")!;
  expect(stop.title).toBe("Stop game");
  expect(stop.hasAttribute("data-controller-stop")).toBe(true);
  // A red ■ at rest, solid red only on hover.
  expect(stop.classList.contains("text-danger")).toBe(true);
  expect(stop.classList.contains("bg-danger-solid")).toBe(false);
  expect(stop.classList.contains("hover:bg-danger-solid")).toBe(true);
  // Flush with the card's edge: no padding on the row around it.
  expect(stop.parentElement!.classList.contains("px-2")).toBe(false);
  expect(stop.parentElement!.lastElementChild).toBe(stop);
  expect(stopButton("Celeste")).toBeNull();

  await act(async () => stop.click());
  expect(document.body.textContent).toContain("Stop Hades?");
  expect(closeRunningGame).not.toHaveBeenCalled();
  await act(async () => button("Stop game")!.click());
  expect(closeRunningGame).toHaveBeenCalledWith(7, false);
});

it("shows the session's played time beside Running, without the pause", async () => {
  // Started at 12:00, paused at 12:52:13 after a 10-minute pause: 42:13.
  useAppStore.setState({
    activeSessions: [
      running({
        pausedMs: 10 * 60 * 1000,
        pausedAt: "2026-10-24T12:52:13.000Z",
      }),
    ],
  });
  await act(() => root.render(<LibraryTestShell />));

  const footer = stopButton("Hades")!.parentElement!;
  expect(footer.textContent).toContain("Running");
  expect(footer.textContent).toContain("42:13");
});

it("says Stop in the list view too", async () => {
  useAppStore.setState({ activeSessions: [running()] });
  await act(() => root.render(<LibraryTestShell />));
  await act(async () =>
    container
      .querySelector<HTMLButtonElement>('[aria-label="List view"]')!
      .click(),
  );
  const stop = container.querySelector<HTMLButtonElement>(
    '[aria-label="Stop Hades"]',
  );
  expect(stop?.title).toBe("Stop game");
});

it("offers no Stop for a timer: nothing runs on this PC", async () => {
  useAppStore.setState({ activeSessions: [running({ timer: true })] });
  await act(() => root.render(<LibraryTestShell />));
  expect(stopButton("Hades")).toBeNull();
});

it("asks to stop the running game before Play starts another one", async () => {
  vi.mocked(launchGame).mockResolvedValue("launched");
  useAppStore.setState({ activeSessions: [running()] });
  await act(() => root.render(<LibraryTestShell />));

  const play = card("Celeste").querySelector<HTMLButtonElement>(
    '[aria-label="Play Celeste"]',
  )!;
  await act(async () => play.click());
  expect(document.body.textContent).toContain("Hades is running");
  expect(launchGame).not.toHaveBeenCalled();

  await act(async () => button("Start Celeste anyway")!.click());
  expect(closeRunningGame).not.toHaveBeenCalled();
  expect(launchGame).toHaveBeenCalledOnce();
});

it("starts right away when no other game runs", async () => {
  vi.mocked(launchGame).mockResolvedValue("launched");
  useAppStore.setState({ activeSessions: [running({ timer: true })] });
  await act(() => root.render(<LibraryTestShell />));

  await act(async () =>
    card("Celeste")
      .querySelector<HTMLButtonElement>('[aria-label="Play Celeste"]')!
      .click(),
  );
  expect(document.body.textContent).not.toContain("is running");
  expect(launchGame).toHaveBeenCalledOnce();
});

it("returns to a running PC game when clicking Running, pressing controller A, or clicking in list view", async () => {
  vi.mocked(focusRunningGame).mockResolvedValue("focused");
  useAppStore.setState({ activeSessions: [running()] });
  await act(() => root.render(<LibraryTestShell />));

  expect(card("Hades").getAttribute("data-controller-running")).toBe("true");
  expect(card("Celeste").getAttribute("data-controller-running")).toBeNull();

  // Clicking the Running half of the footer returns to the game.
  const returnBtn = card("Hades").querySelector<HTMLButtonElement>(
    '[aria-label="Return to Hades"]',
  )!;
  expect(returnBtn).not.toBeNull();
  await act(async () => returnBtn.click());
  expect(focusRunningGame).toHaveBeenCalledWith(7);

  // Controller A / Enter on the selected running card returns to the game.
  vi.mocked(focusRunningGame).mockClear();
  const launchTrigger = card("Hades").querySelector<HTMLButtonElement>(
    '[data-controller-launch="game"]',
  )!;
  await act(async () => launchTrigger.click());
  expect(focusRunningGame).toHaveBeenCalledWith(7);

  // List view running button returns to the game too.
  vi.mocked(focusRunningGame).mockClear();
  await act(async () =>
    container
      .querySelector<HTMLButtonElement>('[aria-label="List view"]')!
      .click(),
  );
  const listReturn = container.querySelector<HTMLButtonElement>(
    '[aria-label="Return to Hades"]',
  )!;
  expect(listReturn.disabled).toBe(false);
  await act(async () => listReturn.click());
  expect(focusRunningGame).toHaveBeenCalledWith(7);
});

it("shows a helpful toast if Windows refuses switching back to the game", async () => {
  vi.mocked(focusRunningGame).mockResolvedValue("blocked");
  useAppStore.setState({ activeSessions: [running()] });
  await act(() => root.render(<LibraryTestShell />));

  const returnBtn = card("Hades").querySelector<HTMLButtonElement>(
    '[aria-label="Return to Hades"]',
  )!;
  await act(async () => returnBtn.click());
  expect(useAppStore.getState().toasts).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        title: "Couldn't switch to Hades",
      }),
    ]),
  );
});
