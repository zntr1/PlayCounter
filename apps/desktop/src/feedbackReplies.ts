import type { FeedbackRepliesResponse } from "@playcounter/shared";
import { AccountApiError } from "@playcounter/core/account/api";
import { fetchAccountFeedbackReplies } from "./account/runtime";
import { useAccount } from "./account/session";
import { isVisiting } from "@playcounter/core/account/visitFlag";
import { isFeedbackReplyId } from "./notifications";
import { requestJsonResponse } from "./requestJson";
import { useAppStore } from "./store";

/** How often the server is asked while feedback waits for its answer. */
export const FEEDBACK_REPLY_POLL_MS = 10 * 60_000;
const UNSUPPORTED_RETRY_MS = 60 * 60_000;

let askAgain: (() => void) | undefined;

/** Feedback was sent: from now on its answer is worth asking for. */
export function feedbackSent() {
  askAgain?.();
}

function parseReplyPage(
  value: unknown,
  afterId: string,
): FeedbackRepliesResponse {
  if (!value || typeof value !== "object")
    // i18n-exempt: swallowed by the poller, never shown.
    throw new Error("Invalid reply response");
  const page = value as Partial<FeedbackRepliesResponse>;
  if (
    !Array.isArray(page.items) ||
    page.items.length > 50 ||
    typeof page.hasMore !== "boolean" ||
    (page.hasMore && page.items.length === 0)
  ) {
    // i18n-exempt: swallowed by the poller, never shown.
    throw new Error("Invalid reply page");
  }
  let previousId = BigInt(afterId);
  for (const item of page.items) {
    if (
      !item ||
      !isFeedbackReplyId(item.id) ||
      BigInt(item.id) <= previousId ||
      !isFeedbackReplyId(item.feedbackId) ||
      item.feedbackId === "0" ||
      typeof item.message !== "string" ||
      !item.message.trim() ||
      item.message.length > 4000 ||
      (item.feedbackMessage !== undefined &&
        (typeof item.feedbackMessage !== "string" ||
          item.feedbackMessage.length > 4000)) ||
      typeof item.createdAt !== "string" ||
      !Number.isFinite(Date.parse(item.createdAt))
    ) {
      // i18n-exempt: swallowed by the poller, never shown.
      throw new Error("Invalid reply");
    }
    previousId = BigInt(item.id);
  }
  return page as FeedbackRepliesResponse;
}

/**
 * One poller per tracker lifecycle. Pending requests cannot update a new owner.
 *
 * It asks once at the start and for every new owner. The server then says
 * whether feedback still waits for an answer, and only then it asks again.
 *
 * A signed-in PC asks its account, which answers for every PC of the player
 * (docs/account-merge-plan.md, Part C): an answer to feedback sent from the
 * desktop shows on the laptop too, and a PC that was given a new install id
 * still gets the answers to what it sent before. A PC without an account
 * asks with its install id. On a visit only the guest's account is asked:
 * the PC's own answers are its owner's.
 */
export function startFeedbackReplies(): () => void {
  let stopped = false;
  let active: AbortController | undefined;
  let retryAt = 0;
  let repoll = false;
  /** The current owner's answers were read to the end. */
  let asked = false;
  /** Feedback without an answer: the server is asked again. */
  let waiting = false;
  /** The server did not know the account's answers: not asked before this. */
  let accountRetryAt = 0;
  const requestedContext = new Set<string>();
  /** The account this PC asks, if any. */
  const accountToAsk = () =>
    Date.now() >= accountRetryAt
      ? useAccount.getState().session?.accountId
      : undefined;

  async function poll() {
    if (stopped || active || Date.now() < retryAt) return;
    if (asked && !waiting) return;
    const state = useAppStore.getState();
    if (
      !state.installUuid ||
      state.backendHealth.status === "offline" ||
      state.backendHealth.status === "reconnecting"
    )
      return;
    const installUuid = state.installUuid;
    const endpoint = state.settings.apiEndpoint.replace(/\/+$/, "");
    const marker = state.feedbackReplyCursor;
    const sameOwner =
      marker?.installUuid === installUuid && marker.endpoint === endpoint;
    let afterId = sameOwner ? marker.afterId : "0";
    const signedInAs = accountToAsk();
    const visiting = isVisiting();
    // The PC's own answers are its owner's: never asked for on a visit.
    if (signedInAs === undefined && visiting) return;
    // This PC asks this account for the first time. What the account was
    // answered up to now was read on its other PCs and is no news here. This
    // PC's own answers are news: it reads them to the end first, with its
    // install id, so none written before it signed in is lost.
    const firstAsk =
      signedInAs !== undefined &&
      !(sameOwner && marker.accountId === signedInAs);
    const ownFirst = firstAsk && !visiting;
    /** Whom this run asks: the account, or with the install id. */
    const accountId = ownFirst ? undefined : signedInAs;
    const askedAt = new Date().toISOString();
    const suppressThrough =
      firstAsk && !ownFirst
        ? askedAt
        : sameOwner
          ? marker.suppressThrough
          : undefined;
    const missingContext = sameOwner
      ? state.notifications.flatMap((notification) => {
          const id = notification.id.slice("feedback-reply:".length);
          return notification.kind === "feedback-reply" &&
            !notification.feedbackMessage &&
            !requestedContext.has(notification.id) &&
            isFeedbackReplyId(id) &&
            id !== "0"
            ? [{ notificationId: notification.id, id }]
            : [];
        })
      : [];
    for (const { id } of missingContext) {
      if (BigInt(id) <= BigInt(afterId)) afterId = (BigInt(id) - 1n).toString();
    }
    const controller = new AbortController();
    active = controller;
    try {
      // Bound each run; a larger backlog continues from its saved cursor later.
      for (let pageNumber = 0; pageNumber < 5; pageNumber++) {
        let result: { ok: true; data: unknown } | { ok: false; status: number };
        if (accountId !== undefined) {
          try {
            const data = await fetchAccountFeedbackReplies(afterId);
            // Signed out in the meantime.
            if (data === null) return;
            result = { ok: true, data };
          } catch (error) {
            if (!(error instanceof AccountApiError)) throw error;
            if (
              !controller.signal.aborted &&
              (error.status === 404 || error.status === 405)
            ) {
              // An older server: this PC asks for its own, as before.
              accountRetryAt = Date.now() + UNSUPPORTED_RETRY_MS;
              repoll = true;
            }
            return;
          }
        } else {
          result = await requestJsonResponse<unknown>(
            `${endpoint}/api/feedback/replies`,
            {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ installUuid, afterId }),
              signal: controller.signal,
            },
          );
        }
        if (stopped || controller.signal.aborted) return;
        const current = useAppStore.getState();
        if (
          current.installUuid !== installUuid ||
          current.settings.apiEndpoint.replace(/\/+$/, "") !== endpoint ||
          // Signed in or out, or another account, while the server answered.
          accountToAsk() !== signedInAs
        )
          return;
        if (!result.ok) {
          if (result.status === 404 || result.status === 405)
            retryAt = Date.now() + UNSUPPORTED_RETRY_MS;
          return;
        }
        const page = parseReplyPage(result.data, afterId);
        if (firstAsk && !ownFirst && pageNumber === 0) {
          // A visit's first ask. Noted before the first answers are taken,
          // so none of what was there before shows up as news.
          current.receiveFeedbackReplies(
            {
              endpoint,
              installUuid,
              afterId,
              accountId,
              suppressThrough: askedAt,
            },
            [],
          );
        }
        afterId = page.items.at(-1)?.id ?? afterId;
        // A legacy API may omit the question. Try each retained notification
        // once per run rather than repeatedly replaying its page every minute.
        for (const { notificationId, id } of missingContext) {
          if (!page.hasMore || BigInt(id) <= BigInt(afterId))
            requestedContext.add(notificationId);
        }
        current.receiveFeedbackReplies(
          {
            endpoint,
            installUuid,
            afterId,
            ...(accountId !== undefined ? { accountId } : {}),
            ...(page.hasMore && suppressThrough ? { suppressThrough } : {}),
          },
          page.items,
        );
        if (!page.hasMore) {
          if (ownFirst) {
            // Its own answers are read: from here on the account is asked.
            current.receiveFeedbackReplies(
              {
                endpoint,
                installUuid,
                afterId,
                accountId: signedInAs,
                suppressThrough: askedAt,
              },
              [],
            );
            repoll = true;
          } else {
            asked = true;
            // An older server doesn't say: keep asking.
            waiting = page.waiting !== false;
          }
          return;
        }
      }
    } catch {
      // Offline, timeout, and malformed responses keep the last durable cursor.
      // This optional channel must not interrupt tracking or show recurring errors.
    } finally {
      active = undefined;
      if (repoll && !stopped) {
        repoll = false;
        void poll();
      }
    }
  }

  /** Asks now, also when the last answer said that nothing waits. */
  function askNow() {
    asked = false;
    retryAt = 0;
    if (active) {
      repoll = true;
      active.abort();
    } else void poll();
  }
  askAgain = askNow;

  const unsubscribe = useAppStore.subscribe((state, previous) => {
    if (
      state.installUuid !== previous.installUuid ||
      state.settings.apiEndpoint !== previous.settings.apiEndpoint ||
      state.backendHealth.status !== previous.backendHealth.status
    ) {
      if (
        state.installUuid !== previous.installUuid ||
        state.settings.apiEndpoint !== previous.settings.apiEndpoint
      ) {
        requestedContext.clear();
        asked = false;
      }
      retryAt = 0;
      if (active) {
        repoll = true;
        active.abort();
      } else void poll();
    }
  });
  // Signing in or out changes whom this PC asks.
  const unsubscribeAccount = useAccount.subscribe((state, previous) => {
    if (state.session?.accountId === previous.session?.accountId) return;
    accountRetryAt = 0;
    askNow();
  });
  const timer = window.setInterval(() => void poll(), FEEDBACK_REPLY_POLL_MS);
  void poll();
  return () => {
    stopped = true;
    if (askAgain === askNow) askAgain = undefined;
    active?.abort();
    window.clearInterval(timer);
    unsubscribe();
    unsubscribeAccount();
  };
}
