// @vitest-environment happy-dom
import type { FeedbackReply } from "@playcounter/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { accountReplies } = vi.hoisted(() => ({ accountReplies: vi.fn() }));
// The account's side: only its request for the answers is of interest here.
vi.mock("./account/runtime", async (original) => ({
  ...(await original<typeof import("./account/runtime")>()),
  fetchAccountFeedbackReplies: accountReplies,
}));

import { AccountApiError } from "@playcounter/core/account/api";
import { setAccountSession } from "./account/session";
import { VISIT_STORAGE_KEY } from "@playcounter/core/account/visitFlag";
import { createBackupContents, createTransferData } from "./backup";
import {
  FEEDBACK_REPLY_POLL_MS,
  feedbackSent,
  startFeedbackReplies,
} from "./feedbackReplies";
import {
  displayNotificationTitle,
  normalizeFeedbackReplyCursor,
} from "./notifications";
import { readPersistedRecord, writePersistedRecord } from "./persistence";
import { useAppStore } from "./store";
import { hydrate } from "./tracker";

const installUuid = "11111111-1111-4111-8111-111111111111";
const secondUuid = "22222222-2222-4222-8222-222222222222";
const reply = (id = "1") => ({
  id,
  feedbackId: "42",
  feedbackMessage: "How can I change the session time shortcut?",
  message: "Open Settings, then choose your shortcut.",
  createdAt: "2026-09-13T10:00:00Z",
});
const page = (items: FeedbackReply[] = [reply()], hasMore = false) =>
  Response.json({ items, hasMore });
let stop: (() => void) | undefined;
let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>;
const settle = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  useAppStore.setState(useAppStore.getInitialState(), true);
  useAppStore.setState({
    installUuid,
    contributionOwnerUuid: installUuid,
    backendHealth: {
      ...useAppStore.getState().backendHealth,
      status: "online",
    },
  });
  fetchMock = vi.fn<typeof fetch>().mockResolvedValue(page([]));
  vi.stubGlobal("fetch", fetchMock);
  accountReplies.mockReset();
  setAccountSession(null);
});

afterEach(async () => {
  stop?.();
  stop = undefined;
  await settle();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("feedback reply inbox", () => {
  it("delivers every page, persists the cursor, and preserves precise IDs", async () => {
    fetchMock
      .mockResolvedValueOnce(page([reply("9007199254740993")], true))
      .mockResolvedValueOnce(page([reply("9007199254740994")]));
    stop = startFeedbackReplies();
    await settle();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(JSON.parse(String(fetchMock.mock.calls[1][1]?.body))).toEqual({
      installUuid,
      afterId: "9007199254740993",
    });
    expect(
      useAppStore.getState().notifications.map((entry) => entry.id),
    ).toEqual([
      "feedback-reply:9007199254740994",
      "feedback-reply:9007199254740993",
    ]);
    expect(useAppStore.getState().notifications[0]).toMatchObject({
      kind: "feedback-reply",
      body: reply().message,
      title: "Reply from PlayCounter",
      feedbackMessage: reply().feedbackMessage,
    });
    expect(useAppStore.getState().toasts[0].title).toBe(
      "Reply from PlayCounter",
    );
    expect(readPersistedRecord().feedbackReplyCursor).toMatchObject({
      installUuid,
      afterId: "9007199254740994",
    });
  });

  it("keeps read status and dismissed replies across a real persist/hydrate cycle", async () => {
    fetchMock.mockResolvedValueOnce(page([reply("1"), reply("2")]));
    stop = startFeedbackReplies();
    await settle();
    useAppStore.getState().markAllNotificationsRead();
    useAppStore.getState().dismissNotification("feedback-reply:1");
    await settle();
    stop();
    useAppStore.setState({ feedbackReplyCursor: null, notifications: [] });
    hydrate();
    expect(useAppStore.getState().notifications).toHaveLength(1);
    expect(useAppStore.getState().notifications[0].readAt).toBeTruthy();
    expect(useAppStore.getState().notifications[0].feedbackMessage).toBe(
      reply().feedbackMessage,
    );
    stop = startFeedbackReplies();
    await settle();
    expect(JSON.parse(String(fetchMock.mock.lastCall?.[1]?.body))).toEqual({
      installUuid,
      afterId: "2",
    });
    expect(useAppStore.getState().notifications).toHaveLength(1);
    useAppStore.getState().clearNotifications();
    await vi.advanceTimersByTimeAsync(FEEDBACK_REPLY_POLL_MS);
    expect(useAppStore.getState().notifications).toEqual([]);
    expect(useAppStore.getState().feedbackReplyCursor?.afterId).toBe("2");
  });

  it("keeps dismissed replies dismissed through backup transfer and still delivers new replies", async () => {
    fetchMock.mockResolvedValueOnce(page());
    stop = startFeedbackReplies();
    await settle();
    useAppStore.getState().dismissNotification("feedback-reply:1");
    await settle();
    stop();
    const exported = JSON.parse(createBackupContents());
    localStorage.clear();
    writePersistedRecord(createTransferData(exported.data));
    useAppStore.setState(useAppStore.getInitialState(), true);
    hydrate();
    stop = startFeedbackReplies();
    await settle();

    expect(JSON.parse(String(fetchMock.mock.lastCall?.[1]?.body)).afterId).toBe(
      "1",
    );
    expect(useAppStore.getState().notifications).toEqual([]);
    expect(useAppStore.getState().toasts).toEqual([]);
    fetchMock.mockResolvedValueOnce(page([reply("2")]));
    await vi.advanceTimersByTimeAsync(FEEDBACK_REPLY_POLL_MS);
    expect(
      useAppStore.getState().notifications.map((entry) => entry.id),
    ).toEqual(["feedback-reply:2"]);
    expect(useAppStore.getState().toasts).toHaveLength(1);
  });

  it("resumes a legacy backup baseline after a failed page and restart without hiding newer replies", async () => {
    const suppressThrough = "2026-09-13T10:00:00Z";
    useAppStore.setState({
      feedbackReplyCursor: {
        endpoint: useAppStore
          .getState()
          .settings.apiEndpoint.replace(/\/+$/, ""),
        installUuid,
        afterId: "0",
        suppressThrough,
      },
    });
    fetchMock
      .mockResolvedValueOnce(
        page([{ ...reply("1"), createdAt: "2026-09-12T10:00:00Z" }], true),
      )
      .mockRejectedValueOnce(new Error("offline"));
    stop = startFeedbackReplies();
    await settle();
    expect(useAppStore.getState().notifications).toEqual([]);
    expect(useAppStore.getState().toasts).toEqual([]);
    expect(readPersistedRecord().feedbackReplyCursor).toMatchObject({
      afterId: "1",
      suppressThrough,
    });
    stop();
    useAppStore.setState(useAppStore.getInitialState(), true);
    hydrate();
    fetchMock.mockResolvedValueOnce(
      page([reply("2"), { ...reply("3"), createdAt: "2026-09-13T10:01:00Z" }]),
    );
    stop = startFeedbackReplies();
    await settle();
    expect(JSON.parse(String(fetchMock.mock.lastCall?.[1]?.body)).afterId).toBe(
      "1",
    );
    expect(
      useAppStore.getState().notifications.map((entry) => entry.id),
    ).toEqual(["feedback-reply:3"]);
    expect(useAppStore.getState().toasts).toHaveLength(1);
    expect(readPersistedRecord().feedbackReplyCursor).toMatchObject({
      afterId: "3",
    });
    expect(readPersistedRecord().feedbackReplyCursor).not.toHaveProperty(
      "suppressThrough",
    );
  });

  it("clears a legacy cutoff after an empty successful sync", async () => {
    useAppStore.setState({
      feedbackReplyCursor: {
        endpoint: useAppStore
          .getState()
          .settings.apiEndpoint.replace(/\/+$/, ""),
        installUuid,
        afterId: "0",
        suppressThrough: "2026-09-14T00:00:00Z",
      },
    });
    stop = startFeedbackReplies();
    await settle();
    expect(readPersistedRecord().feedbackReplyCursor).not.toHaveProperty(
      "suppressThrough",
    );
    // A newly delivered reply still arrives even if the clocks differ.
    fetchMock.mockResolvedValueOnce(page());
    await vi.advanceTimersByTimeAsync(FEEDBACK_REPLY_POLL_MS);
    expect(
      useAppStore.getState().notifications.map((entry) => entry.id),
    ).toEqual(["feedback-reply:1"]);
  });

  it.each(["installation", "endpoint"])(
    "does not apply another %s's legacy cutoff",
    async (scope) => {
      useAppStore.setState({
        feedbackReplyCursor: {
          endpoint:
            scope === "endpoint"
              ? "https://another-api.test"
              : useAppStore.getState().settings.apiEndpoint.replace(/\/+$/, ""),
          installUuid: scope === "installation" ? secondUuid : installUuid,
          afterId: "50",
          suppressThrough: "2026-09-14T00:00:00Z",
        },
      });
      fetchMock.mockResolvedValueOnce(page());
      stop = startFeedbackReplies();
      await settle();
      expect(
        JSON.parse(String(fetchMock.mock.lastCall?.[1]?.body)).afterId,
      ).toBe("0");
      expect(
        useAppStore.getState().notifications.map((entry) => entry.id),
      ).toEqual(["feedback-reply:1"]);
      expect(useAppStore.getState().feedbackReplyCursor).not.toHaveProperty(
        "suppressThrough",
      );
    },
  );

  it("adds context to an existing read reply without restoring dismissed replies or advancing the cursor", async () => {
    const readAt = "2026-09-13T11:00:00Z";
    const cursor = {
      endpoint: useAppStore.getState().settings.apiEndpoint.replace(/\/+$/, ""),
      installUuid,
      afterId: "6",
    };
    useAppStore.setState({
      feedbackReplyCursor: cursor,
      notifications: [
        {
          id: "feedback-reply:5",
          kind: "feedback-reply",
          title: "PlayCounter replied to your feedback #42",
          body: reply().message,
          createdAt: reply().createdAt,
          readAt,
        },
      ],
    });
    fetchMock.mockResolvedValueOnce(page([reply("5"), reply("6")]));
    stop = startFeedbackReplies();
    await settle();
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body)).afterId).toBe(
      "4",
    );
    const state = useAppStore.getState();
    expect(state.notifications).toHaveLength(1);
    expect(state.notifications[0]).toMatchObject({
      id: "feedback-reply:5",
      readAt,
      feedbackMessage: reply().feedbackMessage,
    });
    expect(displayNotificationTitle(state.notifications[0])).toBe(
      "Reply from PlayCounter",
    );
    expect(state.feedbackReplyCursor).toEqual(cursor);
    expect(state.toasts).toEqual([]);
    await vi.advanceTimersByTimeAsync(FEEDBACK_REPLY_POLL_MS);
    expect(JSON.parse(String(fetchMock.mock.lastCall?.[1]?.body)).afterId).toBe(
      "6",
    );
  });

  it("still accepts an older API and attempts context only once per retained reply", async () => {
    const { feedbackMessage: _, ...legacyReply } = reply();
    fetchMock
      .mockResolvedValueOnce(page([legacyReply]))
      .mockResolvedValueOnce(page([legacyReply]));
    stop = startFeedbackReplies();
    await settle();
    await vi.advanceTimersByTimeAsync(FEEDBACK_REPLY_POLL_MS * 2);
    expect(
      fetchMock.mock.calls.map(
        (call) => JSON.parse(String(call[1]?.body)).afterId,
      ),
    ).toEqual(["0", "0", "1"]);
    expect(useAppStore.getState().notifications).toHaveLength(1);
    expect(useAppStore.getState().toasts).toHaveLength(1);
  });

  it("pauses offline and polls immediately on reconnect", async () => {
    useAppStore.setState({
      backendHealth: {
        ...useAppStore.getState().backendHealth,
        status: "offline",
      },
    });
    stop = startFeedbackReplies();
    await vi.advanceTimersByTimeAsync(FEEDBACK_REPLY_POLL_MS * 2);
    expect(fetchMock).not.toHaveBeenCalled();
    fetchMock.mockResolvedValueOnce(page());
    useAppStore.setState({
      backendHealth: {
        ...useAppStore.getState().backendHealth,
        status: "online",
      },
    });
    await settle();
    expect(useAppStore.getState().notifications).toHaveLength(1);
  });

  it("retries network failures without advancing the cursor", async () => {
    fetchMock
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(page());
    stop = startFeedbackReplies();
    await settle();
    expect(useAppStore.getState().feedbackReplyCursor).toBeNull();
    await vi.advanceTimersByTimeAsync(FEEDBACK_REPLY_POLL_MS);
    expect(useAppStore.getState().notifications).toHaveLength(1);
  });

  it("backs off quietly against an older API", async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 404 }));
    stop = startFeedbackReplies();
    await settle();
    // Not asked again within the hour.
    await vi.advanceTimersByTimeAsync(60 * 60_000 - 1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(useAppStore.getState().notifications).toEqual([]);
  });

  it("discards an in-flight response when the installation changes", async () => {
    let resolve!: (response: Response) => void;
    fetchMock.mockImplementationOnce(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    stop = startFeedbackReplies();
    await settle();
    await vi.advanceTimersByTimeAsync(1000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    useAppStore.getState().adoptInstallIdentity(secondUuid);
    resolve(page());
    await settle();
    expect(useAppStore.getState().notifications).toEqual([]);
    expect(
      JSON.parse(String(fetchMock.mock.lastCall?.[1]?.body)).installUuid,
    ).toBe(secondUuid);
  });

  it("scopes cursors to API endpoints and discards stale replies on cleanup", async () => {
    fetchMock.mockResolvedValueOnce(page());
    stop = startFeedbackReplies();
    await settle();
    let resolve!: (response: Response) => void;
    fetchMock.mockImplementationOnce(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    useAppStore.setState({
      settings: {
        ...useAppStore.getState().settings,
        apiEndpoint: "http://different.test",
      },
    });
    await settle();
    expect(JSON.parse(String(fetchMock.mock.lastCall?.[1]?.body)).afterId).toBe(
      "0",
    );
    stop();
    resolve(page([reply("2")]));
    await settle();
    expect(
      useAppStore.getState().notifications.map((entry) => entry.id),
    ).toEqual(["feedback-reply:1"]);
    const calls = fetchMock.mock.calls.length;
    await vi.advanceTimersByTimeAsync(FEEDBACK_REPLY_POLL_MS * 2);
    expect(fetchMock).toHaveBeenCalledTimes(calls);
  });

  it("rejects malformed or out-of-order pages without losing messages", async () => {
    fetchMock.mockResolvedValueOnce(page([reply("10"), reply("2")]));
    stop = startFeedbackReplies();
    await settle();
    expect(useAppStore.getState().feedbackReplyCursor).toBeNull();
    expect(useAppStore.getState().notifications).toEqual([]);
    expect(
      normalizeFeedbackReplyCursor({
        endpoint: "a",
        installUuid,
        afterId: "bad",
      }),
    ).toBeNull();
  });
});

// Nobody asks the server for answers that can't come: only feedback without
// an answer is worth asking again for.
describe("how often the server is asked for answers", () => {
  const says = (waiting: boolean, items: FeedbackReply[] = []) =>
    Response.json({ items, hasMore: false, waiting });
  const HOURS = 60 * 60_000;
  const status = (value: "online" | "offline") =>
    useAppStore.setState({
      backendHealth: {
        ...useAppStore.getState().backendHealth,
        status: value,
      },
    });

  it("asks once at the start and never again while no feedback waits", async () => {
    fetchMock.mockImplementation(async () => says(false));
    stop = startFeedbackReplies();
    await settle();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(24 * HOURS);
    status("offline");
    status("online");
    await settle();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("asks every ten minutes while feedback waits, and stops with its answer", async () => {
    fetchMock.mockImplementation(async () => says(true));
    stop = startFeedbackReplies();
    await settle();
    await vi.advanceTimersByTimeAsync(10 * 60_000 - 1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    fetchMock.mockImplementation(async () => says(false, [reply()]));
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(useAppStore.getState().notifications).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(24 * HOURS);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("starts asking when feedback is sent", async () => {
    fetchMock.mockImplementation(async () => says(false));
    stop = startFeedbackReplies();
    await settle();
    await vi.advanceTimersByTimeAsync(HOURS);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    fetchMock.mockImplementation(async () => says(true));
    feedbackSent();
    await settle();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(HOURS);
    expect(fetchMock).toHaveBeenCalledTimes(8);
  });

  it("does not miss feedback sent while the server is being asked", async () => {
    let answer!: (response: Response) => void;
    fetchMock.mockImplementationOnce(
      () => new Promise((resolve) => (answer = resolve)),
    );
    fetchMock.mockImplementation(async () => says(true));
    stop = startFeedbackReplies();
    await settle();
    feedbackSent();
    // Written by the server before it had the feedback.
    answer(says(false));
    await settle();
    const calls = fetchMock.mock.calls.length;
    await vi.advanceTimersByTimeAsync(HOURS);
    expect(fetchMock.mock.calls.length).toBe(calls + 6);
  });

  it("asks again until the start's question got its answer", async () => {
    fetchMock.mockRejectedValueOnce(new Error("offline"));
    fetchMock.mockImplementation(async () => says(false));
    stop = startFeedbackReplies();
    await settle();
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(24 * HOURS);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("asks anew for another install", async () => {
    fetchMock.mockImplementation(async () => says(false));
    stop = startFeedbackReplies();
    await settle();
    useAppStore.getState().adoptInstallIdentity(secondUuid);
    await settle();
    expect(
      JSON.parse(String(fetchMock.mock.lastCall?.[1]?.body)).installUuid,
    ).toBe(secondUuid);
  });

  it("asks the account once after signing in, and again while its feedback waits", async () => {
    fetchMock.mockImplementation(async () => says(false));
    accountReplies.mockResolvedValue({
      items: [],
      hasMore: false,
      waiting: false,
    });
    stop = startFeedbackReplies();
    await settle();
    setAccountSession({
      accountId: "account-1",
      email: "phil@example.com",
      displayName: "Phil",
      since: "2026-11-22T10:00:00.000Z",
      deviceId: "device-laptop",
      deviceName: "LAPTOP",
    });
    await settle();
    expect(accountReplies).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(24 * HOURS);
    expect(accountReplies).toHaveBeenCalledTimes(1);

    accountReplies.mockResolvedValue({
      items: [],
      hasMore: false,
      waiting: true,
    });
    feedbackSent();
    await settle();
    await vi.advanceTimersByTimeAsync(HOURS);
    expect(accountReplies).toHaveBeenCalledTimes(8);
    setAccountSession(null);
  });

  it("keeps asking every ten minutes on a server that doesn't say whether feedback waits", async () => {
    fetchMock.mockImplementation(async () => page([]));
    stop = startFeedbackReplies();
    await settle();
    await vi.advanceTimersByTimeAsync(HOURS);
    expect(fetchMock).toHaveBeenCalledTimes(7);
  });
});

// docs/account-merge-plan.md, Part C, C2. An answer is addressed to the
// install the feedback came from. With an account the player reads it on
// any of their PCs: a signed-in PC asks its account, which knows every
// install of the player's.
describe("answers to feedback with an account", () => {
  const phil = {
    accountId: "account-1",
    email: "phil@example.com",
    displayName: "Phil",
    since: "2026-11-22T10:00:00.000Z",
    deviceId: "device-laptop",
    deviceName: "LAPTOP",
  };
  const answers = (items: FeedbackReply[] = [], hasMore = false) => ({
    items,
    hasMore,
  });
  /** An answer written at this moment of the test's clock. */
  const answerNow = (id: string) => ({
    ...reply(id),
    createdAt: new Date().toISOString(),
  });
  const shown = () =>
    useAppStore.getState().notifications.map((entry) => entry.id);
  const askedAfter = () => accountReplies.mock.calls.map((call) => call[0]);

  beforeEach(() => {
    vi.setSystemTime(new Date("2026-12-01T12:00:00.000Z"));
    accountReplies.mockResolvedValue(answers());
  });
  afterEach(() => {
    localStorage.removeItem(VISIT_STORAGE_KEY);
    setAccountSession(null);
  });

  it("asks the account from then on, not with this PC's install id, and shows an answer to feedback another PC sent", async () => {
    setAccountSession(phil);
    stop = startFeedbackReplies();
    await settle();
    // Its own answers once more, to the end; then the account.
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(accountReplies).toHaveBeenCalledTimes(1);

    // An answer to what the desktop asked arrives a minute later.
    await vi.advanceTimersByTimeAsync(30_000);
    accountReplies.mockResolvedValue(answers([answerNow("8")]));
    await vi.advanceTimersByTimeAsync(FEEDBACK_REPLY_POLL_MS * 3);

    expect(shown()).toEqual(["feedback-reply:8"]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(readPersistedRecord().feedbackReplyCursor).toMatchObject({
      installUuid,
      accountId: "account-1",
      afterId: "8",
    });
  });

  it("does not bring up the account's old answers on a PC that just signed in", async () => {
    // Answered in September, read on the desktop long ago.
    accountReplies.mockResolvedValue(answers([reply("3"), reply("4")]));
    setAccountSession(phil);
    stop = startFeedbackReplies();
    await settle();

    expect(shown()).toEqual([]);
    expect(readPersistedRecord().feedbackReplyCursor).toMatchObject({
      accountId: "account-1",
      afterId: "4",
    });
    // What is written from now on is news.
    await vi.advanceTimersByTimeAsync(30_000);
    accountReplies.mockResolvedValue(answers([answerNow("5")]));
    await vi.advanceTimersByTimeAsync(FEEDBACK_REPLY_POLL_MS);
    expect(shown()).toEqual(["feedback-reply:5"]);
    expect(askedAfter().at(-1)).toBe("4");
  });

  it("still shows an answer written to this PC before it signed in", async () => {
    // Answered while PlayCounter was closed; the player signs in right at
    // the start, before this PC asked for its own answers.
    fetchMock.mockResolvedValueOnce(page([reply("6")]));
    // The account has an older answer to the desktop's feedback as well.
    accountReplies.mockResolvedValue(answers([reply("7")]));
    setAccountSession(phil);
    stop = startFeedbackReplies();
    await settle();

    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toEqual({
      installUuid,
      afterId: "0",
    });
    expect(shown()).toEqual(["feedback-reply:6"]);
    expect(askedAfter()).toEqual(["6"]);
    expect(readPersistedRecord().feedbackReplyCursor).toMatchObject({
      accountId: "account-1",
      afterId: "7",
    });
  });

  it("does not ask the account before this PC could read its own answers", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    setAccountSession(phil);
    stop = startFeedbackReplies();
    await settle();
    expect(accountReplies).not.toHaveBeenCalled();

    // The connection is back a minute later.
    fetchMock.mockResolvedValue(page([reply("6")]));
    await vi.advanceTimersByTimeAsync(FEEDBACK_REPLY_POLL_MS);
    expect(shown()).toEqual(["feedback-reply:6"]);
    expect(askedAfter()).toEqual(["6"]);
  });

  it("brings up none of the account's old answers when they come in several pages", async () => {
    accountReplies
      .mockResolvedValueOnce(answers([reply("3")], true))
      .mockResolvedValueOnce(answers([reply("4")], true))
      .mockResolvedValueOnce(answers([reply("5")]));
    setAccountSession(phil);
    stop = startFeedbackReplies();
    await settle();

    expect(askedAfter()).toEqual(["0", "3", "4"]);
    expect(shown()).toEqual([]);
    expect(readPersistedRecord().feedbackReplyCursor).toMatchObject({
      accountId: "account-1",
      afterId: "5",
    });
  });

  it("goes on from where this PC had read its own answers", async () => {
    fetchMock.mockResolvedValueOnce(page([reply("6")]));
    stop = startFeedbackReplies();
    await settle();
    expect(shown()).toEqual(["feedback-reply:6"]);

    setAccountSession(phil);
    await settle();

    expect(askedAfter().at(-1)).toBe("6");
    // Its own answer is not shown a second time.
    expect(shown()).toEqual(["feedback-reply:6"]);
  });

  it("asks for its own install's answers again after signing out, from where it was", async () => {
    setAccountSession(phil);
    stop = startFeedbackReplies();
    await settle();
    await vi.advanceTimersByTimeAsync(30_000);
    accountReplies.mockResolvedValue(answers([answerNow("8")]));
    await vi.advanceTimersByTimeAsync(FEEDBACK_REPLY_POLL_MS);
    accountReplies.mockClear();

    setAccountSession(null);
    await settle();

    expect(accountReplies).not.toHaveBeenCalled();
    expect(JSON.parse(String(fetchMock.mock.calls.at(-1)?.[1]?.body))).toEqual({
      installUuid,
      afterId: "8",
    });
  });

  it("asks as before while the server does not know the account's answers yet", async () => {
    accountReplies.mockRejectedValue(new AccountApiError(404, "Not Found"));
    fetchMock.mockResolvedValue(page([reply("2")]));
    setAccountSession(phil);
    stop = startFeedbackReplies();
    await settle();

    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toEqual({
      installUuid,
      afterId: "0",
    });
    expect(shown()).toEqual(["feedback-reply:2"]);
    // Not asked again with every minute.
    await vi.advanceTimersByTimeAsync(FEEDBACK_REPLY_POLL_MS * 3);
    expect(accountReplies).toHaveBeenCalledTimes(1);
  });

  it("never asks with the PC's install id on a visit: its owner's answers are not the guest's", async () => {
    localStorage.setItem(VISIT_STORAGE_KEY, JSON.stringify({ since: "now" }));
    setAccountSession({ ...phil, visit: true });
    stop = startFeedbackReplies();
    await settle();
    await vi.advanceTimersByTimeAsync(FEEDBACK_REPLY_POLL_MS * 2);

    expect(accountReplies).toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();

    // Also when the server cannot answer for the account.
    accountReplies.mockRejectedValue(new AccountApiError(404, "Not Found"));
    await vi.advanceTimersByTimeAsync(FEEDBACK_REPLY_POLL_MS * 2);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("shows a guest only the answers written during the visit", async () => {
    localStorage.setItem(VISIT_STORAGE_KEY, JSON.stringify({ since: "now" }));
    // Read at home long ago, more than one page of them.
    accountReplies
      .mockResolvedValueOnce(answers([reply("3")], true))
      .mockResolvedValueOnce(answers([reply("4")]));
    setAccountSession({ ...phil, visit: true });
    stop = startFeedbackReplies();
    await settle();
    expect(askedAfter()).toEqual(["0", "3"]);
    expect(shown()).toEqual([]);

    await vi.advanceTimersByTimeAsync(30_000);
    accountReplies.mockResolvedValue(answers([answerNow("5")]));
    await vi.advanceTimersByTimeAsync(FEEDBACK_REPLY_POLL_MS);
    expect(shown()).toEqual(["feedback-reply:5"]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("drops an answer that arrives after the player signed out", async () => {
    let answer!: (value: unknown) => void;
    accountReplies.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    setAccountSession(phil);
    stop = startFeedbackReplies();
    await settle();

    setAccountSession(null);
    answer(answers([answerNow("9")]));
    await settle();

    expect(shown()).toEqual([]);
  });
});
