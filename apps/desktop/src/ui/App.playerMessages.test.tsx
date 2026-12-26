// @vitest-environment happy-dom
/* docs/player-messages-plan.md, "What the player sees". */
import type { PlayerMessage } from "@playcounter/shared";
import { invoke } from "@tauri-apps/api/core";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { applyLanguage } from "../i18n";
import { usePlayerMessages } from "../playerMessages";
import { useAppStore, type ActiveSession } from "../store";
import { checkForUpdate, installAvailableUpdate } from "../updater";
import { UPDATE_FIRST_CHECK_DELAY_MS } from "../updateNotice";
import { App } from "./App";

vi.mock("@tauri-apps/api/core", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tauri-apps/api/core")>()),
  invoke: vi.fn(),
}));
vi.mock("../tracker");
vi.mock("../updater", () => ({
  checkForUpdate: vi.fn(async () => ({ status: "current" })),
  installAvailableUpdate: vi.fn(),
}));
vi.mock("../platform", () => ({ currentPlatform: () => "windows" }));
vi.mock("@tauri-apps/api/app", () => ({ getVersion: async () => "1.10.0" }));
vi.mock("@tauri-apps/plugin-autostart", () => ({
  isEnabled: async () => true,
  enable: async () => {},
  disable: async () => {},
}));
vi.mock("./views/AchievementsView", () => ({
  AchievementsView: () => <p>Achievements content</p>,
}));
vi.mock("./tour/tourState", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./tour/tourState")>()),
  shouldShowWelcome: () => false,
}));

const RUNNING = [
  {
    sessionId: "s1",
    gameId: "g1",
    gameName: "Elden Ring",
    exeName: "eldenring.exe",
    startedAt: "2026-12-25T10:00:00.000Z",
    durationMs: 0,
    running: true,
  },
] as unknown as ActiveSession[];
const KOFI = "https://ko-fi.com/playcounter";
const DAY = 24 * 60 * 60_000;
const message = (changes: Partial<PlayerMessage> = {}): PlayerMessage => ({
  id: "m1",
  look: "window",
  tone: "accent",
  banner: null,
  link: null,
  askAgain: false,
  firstDay: "2026-12-01",
  lastDay: "2027-12-31",
  minHours: 0,
  texts: {
    en: { title: "Merry Christmas", text: "Thank you for playing." },
    de: { title: "Frohe Weihnachten", text: "Danke fürs Spielen." },
  },
  ...changes,
});

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(2026, 11, 25, 12) });
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.spyOn(document, "elementFromPoint").mockReturnValue(null);
  vi.mocked(invoke).mockReset();
  vi.mocked(invoke).mockImplementation(async (name) => {
    if (name !== "open_message_link") throw new Error("Not in Tauri");
  });
  localStorage.clear();
  useAppStore.setState(useAppStore.getInitialState(), true);
  useAppStore.setState({
    activeView: "achievements",
    lastSeenReleaseNotesVersion: "1.10.0",
    discordInviteDone: true,
    languageNoticeSeen: true,
  });
  usePlayerMessages.setState(usePlayerMessages.getInitialState(), true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(() => root.unmount());
  await act(() => applyLanguage("en"));
  container.remove();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function start(...messages: PlayerMessage[]) {
  await act(async () => root.render(<App />));
  await answer(...messages);
}
const answer = (...messages: PlayerMessage[]) =>
  act(async () => usePlayerMessages.setState({ messages, asked: true }));
const shown = () =>
  document
    .querySelector("[data-player-message]")
    ?.closest<HTMLElement>('[role="dialog"]');
const button = (name: string) =>
  [...document.querySelectorAll("button")].find(
    (item) =>
      item.textContent === name || item.getAttribute("aria-label") === name,
  );
const press = (name: string) => act(async () => button(name)!.click());
const opened = () =>
  vi
    .mocked(invoke)
    .mock.calls.filter(([name]) => name === "open_message_link")
    .map(([, args]) => (args as { url: string }).url);
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

it("opens a message once, in the app's language", async () => {
  await start(message());
  expect(shown()?.textContent).toContain("Merry Christmas");
  await act(() => applyLanguage("de"));
  expect(shown()?.textContent).toContain("Frohe Weihnachten");
  await act(() => applyLanguage("fr"));
  expect(shown()?.textContent).toContain("Merry Christmas");
  await act(() => applyLanguage("en"));
  await press("Close");
  expect(shown()).toBeUndefined();
  await wait(2 * DAY);
  expect(shown()).toBeUndefined();
});

it("uses its own words on the buttons, or the app's", async () => {
  const en = { title: "Hi", text: "Hello.", button: "Support" };
  await start(message({ link: KOFI, texts: { en } }));
  expect(button("Not now")).toBeDefined();
  await act(() => root.unmount());
  usePlayerMessages.setState({ messages: [] });
  root = createRoot(container);
  await start(
    message({ link: KOFI, texts: { en: { ...en, close: "Maybe later" } } }),
  );
  expect(button("Maybe later")).toBeDefined();
  expect(button("Not now")).toBeUndefined();
});

it("comes back once after two weeks when it may ask again", async () => {
  const texts = { en: { title: "Hi", text: "Hello.", button: "Support" } };
  await start(message({ link: KOFI, askAgain: true, texts }));
  await press("Not now");
  await wait(13 * DAY);
  expect(shown()).toBeUndefined();
  await wait(1.1 * DAY);
  expect(shown()).toBeDefined();
  await press("Not now");
  await wait(30 * DAY);
  expect(shown()).toBeUndefined();
});

it("is done once its button was used", async () => {
  const texts = { en: { title: "Hi", text: "Hello.", button: "Support" } };
  await start(message({ link: KOFI, askAgain: true, texts }));
  await press("Support");
  expect(opened()).toEqual([KOFI]);
  expect(shown()).toBeUndefined();
  expect(useAppStore.getState().closedPlayerMessages.m1?.done).toBe(true);
});

it("waits for a game, a guide, What's new and another dialog", async () => {
  useAppStore.setState({ activeSessions: RUNNING });
  await start(message());
  expect(shown()).toBeUndefined();
  const other = document.createElement("div");
  other.setAttribute("role", "dialog");
  other.setAttribute("aria-modal", "true");
  document.body.append(other);
  await act(async () => useAppStore.setState({ activeSessions: [] }));
  expect(shown()).toBeUndefined();
  other.remove();
  // Looked at again within the minute.
  await wait(61_000);
  expect(shown()).toBeDefined();
  await act(async () => useAppStore.setState({ activeSessions: RUNNING }));
  expect(shown()).toBeUndefined();
  await act(async () => useAppStore.setState({ activeSessions: [] }));
  expect(shown()).toBeDefined();
});

it("leaves a start with What's new alone and comes a day later", async () => {
  useAppStore.setState({ currentNotesOpen: true });
  await start(message());
  await act(async () => useAppStore.setState({ currentNotesOpen: false }));
  expect(shown()).toBeUndefined();
  await wait(DAY + 61_000);
  expect(shown()).toBeDefined();
});

it("gives way to a required update and doesn't come in the same start", async () => {
  vi.mocked(checkForUpdate).mockResolvedValueOnce({
    status: "available",
    version: "1.11.0",
    loud: true,
    required: {},
  });
  vi.mocked(installAvailableUpdate).mockRejectedValueOnce(new Error("broken"));
  await act(async () => root.render(<App />));
  await wait(UPDATE_FIRST_CHECK_DELAY_MS);
  await answer(message());
  expect(shown()).toBeUndefined();
  await press("Update now");
  await press("Continue for now");
  await wait(120_000);
  expect(shown()).toBeUndefined();
});

it("opens at most one window a day", async () => {
  await start(message(), message({ id: "m2" }));
  await press("Close");
  await wait(DAY - 120_000);
  expect(shown()).toBeUndefined();
  await wait(240_000);
  expect(shown()).toBeDefined();
});

it("comes before the Discord invite and leaves it for another start", async () => {
  useAppStore.setState({
    discordInviteDone: false,
    recentSessions: [
      {
        id: 1,
        gameId: 1,
        startedAt: "2026-12-20T10:00:00Z",
        endedAt: "2026-12-20T11:00:00Z",
        durationSeconds: 3600,
      },
    ] as never,
  });
  await act(async () => root.render(<App />));
  expect(document.querySelector('[role="dialog"]')).toBeNull();
  await answer(message());
  await press("Close");
  await wait(61_000);
  expect(document.body.textContent).not.toContain("Join the Discord");
});

it("opens a link in the text and stays, naming a foreign site first", async () => {
  const text =
    "See [our lists](https://playcounter.app/tierlists) or [a video](https://www.youtube.com/watch?v=a).\n\n<b>Not bold</b>";
  await start(message({ texts: { en: { title: "Hi", text } } }));
  expect(shown()?.textContent).toContain("<b>Not bold</b>");
  await press("our lists");
  expect(opened()).toEqual(["https://playcounter.app/tierlists"]);
  await press("a video");
  expect(opened()).toHaveLength(1);
  expect(document.body.textContent).toContain(
    "This opens www.youtube.com in your browser.",
  );
  await press("Cancel");
  expect(opened()).toHaveLength(1);
  await press("a video");
  await press("Open");
  expect(opened()[1]).toBe("https://www.youtube.com/watch?v=a");
  expect(shown()).toBeDefined();
});

it("says so when the browser doesn't open, and keeps the message", async () => {
  vi.mocked(invoke).mockRejectedValue(new Error("broken"));
  const texts = { en: { title: "Hi", text: "Hello.", button: "Support" } };
  await start(message({ link: KOFI, texts }));
  await press("Support");
  expect(useAppStore.getState().toasts.at(-1)?.title).toBe(
    "Could not open ko-fi.com",
  );
  expect(shown()).toBeDefined();
});

it("shows one card at a time, beside a window", async () => {
  const card = (id: string, title: string) =>
    message({ id, look: "card", texts: { en: { title, text: "Text." } } });
  await start(card("c1", "First card"), card("c2", "Second card"), message());
  expect(shown()).toBeDefined();
  expect(container.textContent).toContain("First card");
  expect(container.textContent).not.toContain("Second card");
  await act(async () =>
    container.querySelector<HTMLButtonElement>('[aria-label="Close"]')!.click(),
  );
  expect(container.textContent).not.toContain("First card");
  expect(container.textContent).toContain("Second card");
});
