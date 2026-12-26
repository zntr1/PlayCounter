import type {
  PlayerMessage,
  PlayerMessageText,
  PlayerMessagesResponse,
} from "@playcounter/shared";
import { create } from "zustand";
import { safeMessageLink } from "./messageLinks";
import { requestJsonResponse } from "./requestJson";
import { useAppStore } from "./store";

/* Messages to players that are no release news: greetings, a heads-up
   (docs/player-messages-plan.md). The server sends everyone the same ones;
   whom one is for and whether it was seen is decided here. */

export const PLAYER_MESSAGES_POLL_MS = 6 * 60 * 60_000;
const RETRY_MS = 10 * 60_000;
const ASK_AGAIN_MS = 14 * 24 * 60 * 60_000;

/** How a message was closed, by its id. `done`: it never shows again. */
export type ClosedPlayerMessages = Record<
  string,
  { at: string; done: boolean }
>;

/** From the saved file. Anything unreadable counts as never closed. */
export function readClosedMessages(value: unknown): ClosedPlayerMessages {
  if (typeof value !== "object" || value === null) return {};
  return Object.fromEntries(
    Object.entries(value as ClosedPlayerMessages).flatMap(([id, entry]) =>
      typeof entry?.at === "string" && Number.isFinite(Date.parse(entry.at))
        ? [[id, { at: entry.at, done: entry.done === true }]]
        : [],
    ),
  );
}

export const usePlayerMessages = create<{
  messages: PlayerMessage[];
  /** The server was asked once in this run, with or without an answer. */
  asked: boolean;
}>(() => ({ messages: [], asked: false }));

const isText = (value: unknown): value is PlayerMessageText =>
  typeof value === "object" &&
  value !== null &&
  ["title", "text"].every(
    (key) =>
      typeof (value as Record<string, unknown>)[key] === "string" &&
      (value as Record<string, string>)[key]!.trim() !== "",
  ) &&
  ["button", "close"].every((key) =>
    ["string", "undefined"].includes(
      typeof (value as Record<string, unknown>)[key],
    ),
  );

/** A message this version can't show as it is meant is left out: a newer
 *  server may know looks this app doesn't. */
export function readPlayerMessages(value: unknown): PlayerMessage[] {
  const list = (value as Partial<PlayerMessagesResponse> | null)?.messages;
  if (!Array.isArray(list)) return [];
  return list.flatMap((item: PlayerMessage) => {
    const day = /^\d{4}-\d\d-\d\d$/;
    if (
      typeof item !== "object" ||
      item === null ||
      typeof item.id !== "string" ||
      !["window", "card"].includes(item.look) ||
      !["accent", "info", "danger"].includes(item.tone) ||
      !day.test(item.firstDay) ||
      !day.test(item.lastDay) ||
      typeof item.minHours !== "number" ||
      typeof item.texts !== "object" ||
      !isText(item.texts?.en)
    )
      return [];
    const link = item.link === null ? null : safeMessageLink(item.link);
    if (item.link !== null && (link === null || !item.texts.en.button))
      return [];
    const { banner } = item;
    return [
      {
        ...item,
        link,
        askAgain: item.askAgain === true,
        banner:
          banner &&
          /^\/api\/messages\/banner\/[0-9a-f]{64}$/.test(banner.path) &&
          Number.isFinite(banner.position)
            ? banner
            : null,
        texts: Object.fromEntries(
          Object.entries(item.texts).filter(([, text]) => isText(text)),
        ),
      },
    ];
  });
}

/** "2027-12-24" where the player is. */
function localDay(now: Date) {
  const two = (value: number) => String(value).padStart(2, "0");
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}

export function playerMessageDue(
  message: PlayerMessage,
  closed: ClosedPlayerMessages,
  now: Date,
  /** Only asked when the message needs it. */
  hoursPlayed: () => number,
) {
  const today = localDay(now);
  if (today < message.firstDay || today > message.lastDay) return false;
  const before = closed[message.id];
  if (
    before &&
    (before.done || now.getTime() - Date.parse(before.at) < ASK_AGAIN_MS)
  )
    return false;
  return message.minHours <= 0 || hoursPlayed() >= message.minHours;
}

/** What PlayCounter counted itself; imported playtime is not part of it. */
export function hoursInPlayCounter() {
  const { archivedSeconds, recentSessions } = useAppStore.getState();
  return (
    recentSessions.reduce(
      (sum, session) => sum + (session.durationSeconds ?? 0),
      archivedSeconds,
    ) / 3600
  );
}

/** Asks at the start, every six hours and when the server comes back. Nothing
 *  about the player is sent. */
export function startPlayerMessages(): () => void {
  let active: AbortController | undefined;
  let stopped = false;
  let nextAt = 0;

  async function ask() {
    if (stopped || active || Date.now() < nextAt) return;
    const { backendHealth, settings } = useAppStore.getState();
    if (["offline", "reconnecting"].includes(backendHealth.status)) return;
    const controller = new AbortController();
    active = controller;
    try {
      const result = await requestJsonResponse<unknown>(
        `${settings.apiEndpoint.replace(/\/+$/, "")}/api/messages`,
        { signal: controller.signal },
      );
      if (controller.signal.aborted) return;
      // An older server doesn't know the address: no reason to ask sooner.
      nextAt =
        Date.now() +
        (result.status >= 500 ? RETRY_MS : PLAYER_MESSAGES_POLL_MS);
      if (result.ok)
        usePlayerMessages.setState({
          messages: readPlayerMessages(result.data),
        });
    } catch {
      // Nobody waits for a message: no error is shown.
      if (!controller.signal.aborted) nextAt = Date.now() + RETRY_MS;
    } finally {
      if (active === controller) active = undefined;
      if (!controller.signal.aborted)
        usePlayerMessages.setState({ asked: true });
    }
  }

  const unsubscribe = useAppStore.subscribe((state, previous) => {
    if (state.settings.apiEndpoint !== previous.settings.apiEndpoint) {
      active?.abort();
      active = undefined;
      nextAt = 0;
      usePlayerMessages.setState({ messages: [] });
      void ask();
    } else if (state.backendHealth.status !== previous.backendHealth.status) {
      void ask();
    }
  });
  const timer = window.setInterval(() => void ask(), RETRY_MS);
  void ask();
  return () => {
    stopped = true;
    active?.abort();
    window.clearInterval(timer);
    unsubscribe();
  };
}
