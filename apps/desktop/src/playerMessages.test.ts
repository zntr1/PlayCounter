// @vitest-environment happy-dom
import type { PlayerMessage } from "@playcounter/shared";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createBackupContents } from "./backup";
import {
  PLAYER_MESSAGES_POLL_MS,
  hoursInPlayCounter,
  playerMessageDue,
  readClosedMessages,
  readPlayerMessages,
  startPlayerMessages,
  usePlayerMessages,
} from "./playerMessages";
import { useAppStore } from "./store";

/* docs/player-messages-plan.md, "What the player sees" and "Tests". */

const message = (changes: Partial<PlayerMessage> = {}): PlayerMessage => ({
  id: "m1",
  look: "window",
  tone: "accent",
  banner: null,
  link: null,
  askAgain: false,
  firstDay: "2026-12-24",
  lastDay: "2026-12-26",
  minHours: 0,
  texts: { en: { title: "Merry Christmas", text: "Thank you." } },
  ...changes,
});
const none = () => 0;
const DAY = 24 * 60 * 60_000;
let stop: (() => void) | undefined;

beforeEach(() => {
  localStorage.clear();
  useAppStore.setState(useAppStore.getInitialState(), true);
  usePlayerMessages.setState(usePlayerMessages.getInitialState(), true);
});
afterEach(() => {
  stop?.();
  stop = undefined;
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it.each(["Pacific/Auckland", "UTC", "America/Los_Angeles"])(
  "counts its first and last day where the player is (%s)",
  (zone) => {
    vi.stubEnv("TZ", zone);
    const at = (day: number, hour: number, minute = 0) =>
      playerMessageDue(
        message(),
        {},
        new Date(2026, 11, day, hour, minute),
        none,
      );
    expect(at(23, 23, 59)).toBe(false);
    expect(at(24, 0)).toBe(true);
    expect(at(26, 23, 59)).toBe(true);
    expect(at(27, 0)).toBe(false);
  },
);

it("shows once, or once more two weeks after it was closed", () => {
  const long = message({ firstDay: "2026-12-01", lastDay: "2027-12-31" });
  const close = useAppStore.getState().closePlayerMessage;
  const due = (days: number) =>
    playerMessageDue(
      long,
      useAppStore.getState().closedPlayerMessages,
      new Date(Date.now() + days * DAY),
      none,
    );
  vi.useFakeTimers({ now: new Date(2026, 11, 5, 12) });
  expect(due(0)).toBe(true);
  close("m1", false);
  expect(due(13)).toBe(false);
  expect(due(15)).toBe(true);
  close("m1", false);
  expect(due(100)).toBe(false);
  close("m2", true);
  expect(useAppStore.getState().closedPlayerMessages.m2?.done).toBe(true);
});

it("needs the hours it asks for", () => {
  const now = new Date(2026, 11, 25, 12);
  const wants = message({ minHours: 20 });
  expect(playerMessageDue(wants, {}, now, () => 19.9)).toBe(false);
  expect(playerMessageDue(wants, {}, now, () => 20)).toBe(true);
  useAppStore.setState({
    archivedSeconds: 3600,
    recentSessions: [{ durationSeconds: 1800 }, { durationSeconds: null }],
  } as never);
  expect(hoursInPlayCounter()).toBe(1.5);
});

it("leaves out what this version can't show", () => {
  const read = (value: unknown) =>
    readPlayerMessages({ messages: [value] }).length;
  expect(read(message())).toBe(1);
  for (const broken of [
    null,
    { ...message(), look: "fullscreen" },
    { ...message(), tone: "gold" },
    { ...message(), lastDay: "soon" },
    { ...message(), texts: {} },
    { ...message(), texts: null },
    { ...message(), link: "steam://run/1" },
    { ...message(), link: "https://playcounter.app/" },
  ])
    expect(read(broken)).toBe(0);
  for (const answer of [null, "x", {}, { messages: 1 }])
    expect(readPlayerMessages(answer)).toEqual([]);
  // A banner from somewhere else is dropped, the message stays.
  expect(
    readPlayerMessages({
      messages: [
        message({ banner: { path: "//evil.test/a.png", position: 50 } }),
      ],
    })[0]?.banner,
  ).toBeNull();
});

it("keeps closed messages over a restart, but not in backups", () => {
  const closed = { m1: { at: "2026-12-25T10:00:00.000Z", done: true } };
  expect(
    readClosedMessages({ ...closed, bad: { at: "never" }, worse: 1 }),
  ).toEqual(closed);
  expect(readClosedMessages(undefined)).toEqual({});
  expect(
    createBackupContents({ sessions: [], closedPlayerMessages: closed }),
  ).not.toContain("closedPlayerMessages");
});

it("asks at the start and every six hours, and says nothing about the player", async () => {
  vi.useFakeTimers();
  const fetch = vi.fn(async (..._: unknown[]) =>
    Response.json({ messages: [message()] }),
  );
  vi.stubGlobal("fetch", fetch);
  stop = startPlayerMessages();
  await vi.advanceTimersByTimeAsync(0);
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(String(fetch.mock.calls[0]![0])).toMatch(/\/api\/messages$/);
  expect(JSON.stringify(fetch.mock.calls[0]![1] ?? {})).not.toMatch(
    /uuid|authorization/i,
  );
  expect(usePlayerMessages.getState()).toMatchObject({
    asked: true,
    messages: [{ id: "m1" }],
  });
  await vi.advanceTimersByTimeAsync(PLAYER_MESSAGES_POLL_MS - 60_000);
  expect(fetch).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(20 * 60_000);
  expect(fetch).toHaveBeenCalledTimes(2);
});

it.each([
  ["no connection", async () => Promise.reject(new TypeError("offline"))],
  ["a server error", async () => new Response("", { status: 503 })],
  ["a broken answer", async () => new Response("<html>")],
  ["an older server", async () => new Response("", { status: 404 })],
])("stays silent on %s", async (_, answer) => {
  vi.useFakeTimers();
  vi.stubGlobal("fetch", vi.fn(answer));
  stop = startPlayerMessages();
  await vi.advanceTimersByTimeAsync(10_000);
  expect(usePlayerMessages.getState()).toEqual({ asked: true, messages: [] });
  expect(useAppStore.getState().toasts).toEqual([]);
});
