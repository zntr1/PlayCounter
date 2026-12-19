// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useAppStore, type ActiveSession } from "../../store";
import { counterBoxState } from "../../counterBox";
import { GlobalTooltip } from "../shell/GlobalTooltip";
import { ActiveGameHero } from "./ActiveGameHero";

vi.mock("../../tracker");
vi.mock("../../platform", () => ({ currentPlatform: () => "windows" }));
vi.mock("../../gameDetails", () => ({
  useGameDetails: () => ({ status: "empty" }),
}));

const H = 3600;
let root: Root;
let container: HTMLDivElement;

const running: ActiveSession = {
  id: 1,
  gameId: 7,
  gameName: "Elden Ring",
  exeName: "eldenring.exe",
  coverUrl: "",
  source: "igdb",
  startedAt: "2026-11-08T10:00:00.000Z",
  checkpointedAt: "2026-11-08T11:00:00.000Z",
};

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  useAppStore.setState(useAppStore.getInitialState(), true);
  useAppStore.setState({ activeSessions: [running] });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function renderHero(
  session: ActiveSession,
  props: {
    onTogglePause?: () => void;
    onNextPlaythrough?: () => void;
    onRestartSession?: () => void;
    onStopTimer?: () => void;
    showCounters?: boolean;
    pausedForSeconds?: number;
  },
) {
  const state = useAppStore.getState();
  await act(() =>
    root.render(
      <>
        <GlobalTooltip />
        <ActiveGameHero
          session={session}
          elapsedSeconds={H + 12 * 60 + 40}
          recentSessions={[]}
          showDurationDays={false}
          exeCache={state.exeCache}
          resolveIgdbId={() => undefined}
          archivedGameSeconds={{}}
          playtimeAdjustments={{}}
          statusLabel="Now playing"
          {...props}
        />
      </>,
    ),
  );
}

const button = (label: string) =>
  container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);

// docs/pause-timer-plan.md, "What the player sees".
it("offers a one-click lap next to the picker and shows the configured shortcut", async () => {
  const onNextPlaythrough = vi.fn();
  useAppStore.getState().setHotkey("nextPlaythroughHotkey", "Control+F8");
  await renderHero(running, { onNextPlaythrough });
  const picker = button("Playthrough for session 1")!;
  const lap = button("Start next playthrough")!;
  expect(picker.textContent).toContain("Default playthrough");
  expect(picker.nextElementSibling).toBe(lap);
  expect(lap.title.split("\n")[0]).toBe("Start next playthrough (Ctrl+F8)");
  act(() => lap.click());
  expect(onNextPlaythrough).toHaveBeenCalledOnce();
  expect(document.querySelector('[role="dialog"]')).toBeNull();
});

it("keeps the session restart beside Pause and independent of the playthrough shortcut", async () => {
  const onNextPlaythrough = vi.fn();
  const onRestartSession = vi.fn();
  const onTogglePause = vi.fn();
  useAppStore.getState().setHotkey("restartSessionHotkey", "Control+F7");
  await renderHero(running, {
    onNextPlaythrough,
    onRestartSession,
    onTogglePause,
  });
  const restart = button("Restart session")!;
  expect(button("Pause the timer for Elden Ring")!.nextElementSibling).toBe(
    restart,
  );
  vi.useFakeTimers();
  await act(async () => {
    restart.dispatchEvent(new PointerEvent("pointerover", { bubbles: true }));
    await vi.advanceTimersByTimeAsync(600);
  });
  expect(document.querySelector('[role="tooltip"]')?.textContent).toContain(
    "Restart session (Ctrl+F7)\nSave this session",
  );
  expect(button("Start next playthrough")!.title.split("\n")[0]).toBe(
    "Start next playthrough (set a shortcut in Settings)",
  );
  act(() => restart.click());
  expect(onRestartSession).toHaveBeenCalledOnce();
  expect(onTogglePause).not.toHaveBeenCalled();
  expect(onNextPlaythrough).not.toHaveBeenCalled();
});

it("updates the pause and resume tooltips when the shortcut changes or clears", async () => {
  const { setHotkey } = useAppStore.getState();
  const onTogglePause = vi.fn();
  await renderHero(running, { onTogglePause });
  const pause = button("Pause the timer for Elden Ring")!;
  expect(pause.title).toBe("Pause (set a shortcut in Settings)");
  act(() => setHotkey("pauseTimerHotkey", "Control+KeyP"));
  expect(pause.title).toBe("Pause (Ctrl+P)");
  await renderHero(
    { ...running, pausedAt: "2026-11-08T11:12:40.000Z" },
    { onTogglePause },
  );
  const resume = button("Resume the timer for Elden Ring")!;
  expect(resume.title).toBe("Resume (Ctrl+P)");
  act(() => setHotkey("pauseTimerHotkey", "Mouse4"));
  expect(resume.title).toBe("Resume (Mouse 4)");
  act(() => setHotkey("pauseTimerHotkey", null));
  expect(resume.title).toBe("Resume (set a shortcut in Settings)");
});

it("only shows timer shortcuts on the session they control", async () => {
  const { setHotkey } = useAppStore.getState();
  setHotkey("restartSessionHotkey", "F7");
  setHotkey("pauseTimerHotkey", "F8");
  await renderHero(running, {
    onRestartSession: vi.fn(),
    onTogglePause: vi.fn(),
  });
  act(() => {
    useAppStore.setState({
      activeSessions: [
        running,
        { ...running, id: 2, gameId: 8, startedAt: "2026-11-08T11:00:00Z" },
      ],
    });
  });
  expect(button("Restart session")!.title.split("\n")[0]).toBe(
    "Restart session",
  );
  expect(button("Pause the timer for Elden Ring")!.title).toBe("Pause");
});

it("shows each counter key and moves the undo hint with the last count", async () => {
  const store = useAppStore.getState();
  store.setHotkey("counterUndoHotkey", "Control+KeyZ");
  store.updateGameCounter(running, "deaths", { key: "F6" });
  store.changeSessionCount(running.id, "deaths", 1);
  store.addGameCounter(running, "Wins");
  await renderHero(running, { showCounters: true });
  expect(button("Add one: Deaths")!.title).toBe("Add one (F6)");
  expect(button("Add one: Wins")!.title).toBe(
    "Add one (set a key with the keyboard icon)",
  );
  expect(button("Take one back: Deaths")!.title).toBe("Take one back (Ctrl+Z)");
  expect(button("Take one back: Wins")!.title).toBe("Take one back");
  act(() => button("Add one: Wins")!.click());
  expect(button("Take one back: Deaths")!.title).toBe("Take one back");
  expect(button("Take one back: Wins")!.title).toBe("Take one back (Ctrl+Z)");
  act(() => store.setHotkey("counterUndoHotkey", null));
  expect(button("Take one back: Wins")!.title).toBe(
    "Take one back (set a shortcut in Settings)",
  );
  expect(button("Take one back: Deaths")!.title).toBe("Take one back");
  for (const row of counterBoxState(running.id)!.rows) {
    expect(row.addTitle).toBe(button(`Add one: ${row.name}`)!.title);
    expect(row.undoTitle).toBe(button(`Take one back: ${row.name}`)!.title);
  }
});

it("a running game has a pause button next to its clock", async () => {
  const onTogglePause = vi.fn();
  await renderHero(running, { onTogglePause });
  expect(container.textContent).toContain("Now playing");
  expect(container.textContent).toContain("1:12:40");
  expect(button("Resume the timer for Elden Ring")).toBeNull();
  act(() => button("Pause the timer for Elden Ring")!.click());
  expect(onTogglePause).toHaveBeenCalledOnce();
});

it("paused: the badge says Paused, shows how long, and the button resumes", async () => {
  const onTogglePause = vi.fn();
  await renderHero(
    { ...running, pausedAt: "2026-11-08T11:12:40.000Z" },
    { onTogglePause, pausedForSeconds: 4 * 60 + 12 },
  );
  expect(container.textContent).toContain("Paused");
  expect(container.textContent).not.toContain("Now playing");
  expect(container.textContent).toContain("04:12");
  expect(button("Pause the timer for Elden Ring")).toBeNull();
  act(() => button("Resume the timer for Elden Ring")!.click());
  expect(onTogglePause).toHaveBeenCalledOnce();
});

// docs/auto-pause-plan.md, "What the player sees".
it("paused because you were away: one line says so; a pause you made says nothing more", async () => {
  await renderHero(
    { ...running, pausedAt: "2026-11-08T11:12:40.000Z", pauseKind: "away" },
    { onTogglePause: vi.fn(), pausedForSeconds: 10 * 60 },
  );
  expect(container.textContent).toContain("Paused: you were away");

  await renderHero(
    { ...running, pausedAt: "2026-11-08T11:12:40.000Z" },
    { onTogglePause: vi.fn(), pausedForSeconds: 10 * 60 },
  );
  expect(container.textContent).not.toContain("you were away");
});

it("a manual timer keeps its Stop next to pause", async () => {
  const onStopTimer = vi.fn();
  await renderHero(
    { ...running, timer: true },
    { onTogglePause: vi.fn(), onStopTimer },
  );
  expect(button("Pause the timer for Elden Ring")).not.toBeNull();
  act(() => button("Stop the timer for Elden Ring")!.click());
  expect(onStopTimer).toHaveBeenCalledOnce();
});
