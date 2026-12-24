import {
  ACCOUNT_APP_VERSION_HEADER,
  type AccountCard,
  type AccountDeleteFinishPayload,
  type AccountDeleteStartPayload,
  type AccountHolds,
  type AccountProfile,
  type AccountRecordChange,
  type AccountRecordsPushResponse,
  type AccountRecordsResponse,
  type AccountResponse,
  type AccountSignInFinishPayload,
  type AccountSignInFinishResponse,
  type AccountSignInStartPayload,
  type ContributionsResponse,
  type CreateSharePayload,
  type LiveActionsResponse,
  type LiveStatePayload,
  type LiveStateResponse,
  type OwnShare,
  type ProfileBadgeId,
  type SharesResponse,
} from "@playcounter/shared";
import { requestWithTimeout } from "../requestJson";
import {
  AccountApiError,
  type AccountApi,
} from "@playcounter/core/account/api";

/* The account routes of the API (backend, accountRoutes.ts). */

export type AccountConnection = {
  /** The API's address, e.g. the `apiEndpoint` setting. */
  endpoint: () => string;
  /** This PC's token; null while it is not signed in. */
  token: () => string | null;
  /** This PlayCounter's version, sent with every request that syncs. */
  appVersion: () => string;
  signal?: () => AbortSignal;
};

// A first upload sends hundreds of records in one request.
const TIMEOUT_MS = 30_000;

export function accountServer(connection: AccountConnection) {
  async function call<T>(
    method: "GET" | "POST" | "PATCH" | "DELETE",
    path: string,
    options: { body?: unknown; signedIn: boolean },
  ): Promise<T> {
    const headers: Record<string, string> = {};
    if (options.signedIn) {
      const token = connection.token();
      // i18n-exempt: a diagnostic; the app shows its own text when signed out
      if (!token) throw new AccountApiError(401, "Not signed in.");
      headers.authorization = `Bearer ${token}`;
      headers[ACCOUNT_APP_VERSION_HEADER] = connection.appVersion();
    }
    if (options.body !== undefined) {
      headers["content-type"] = "application/json";
    }
    return requestWithTimeout(
      `${connection.endpoint().replace(/\/+$/, "")}${path}`,
      {
        method,
        headers,
        ...(options.body === undefined
          ? {}
          : { body: JSON.stringify(options.body) }),
        timeoutMs: TIMEOUT_MS,
        // The sign-out request must outlive the session it ends.
        signal: path === "/api/account/sign-out" ? undefined : connection.signal?.(),
        // A refused sync must not pause the app's other requests.
        rateLimitScope: "endpoint",
      },
      async (response) => {
        const text = await response.text();
        let data: unknown = null;
        try {
          data = text ? JSON.parse(text) : null;
        } catch {
          // An answer that is no JSON is handled by its status below.
        }
        if (!response.ok) {
          const details = (data ?? {}) as {
            message?: unknown;
            code?: unknown;
            minAppVersion?: unknown;
            igdbIds?: unknown;
          };
          throw new AccountApiError(
            response.status,
            typeof details.message === "string"
              ? details.message
              : response.statusText,
            {
              code: typeof details.code === "string" ? details.code : undefined,
              minAppVersion:
                typeof details.minAppVersion === "string"
                  ? details.minAppVersion
                  : undefined,
              igdbIds: Array.isArray(details.igdbIds)
                ? details.igdbIds
                : undefined,
            },
          );
        }
        return data as T;
      },
    );
  }

  return {
    /** Has a 6-digit code sent to the address, in a mail in `language`. */
    startSignIn: (email: string, language: string) =>
      call<null>("POST", "/api/account/sign-in/start", {
        body: { email, language } satisfies AccountSignInStartPayload,
        signedIn: false,
      }),
    finishSignIn: (payload: AccountSignInFinishPayload) =>
      call<AccountSignInFinishResponse>("POST", "/api/account/sign-in/finish", {
        body: payload,
        signedIn: false,
      }),
    signOut: () =>
      call<null>("POST", "/api/account/sign-out", { signedIn: true }),
    /** Has a 6-digit account deletion code sent to the signed-in account's
     *  address, in a mail in `language`. */
    startAccountDelete: (language: string) =>
      call<null>("POST", "/api/account/delete/start", {
        body: { language } satisfies AccountDeleteStartPayload,
        signedIn: true,
      }),
    /** Deletes the signed-in account using the 6-digit deletion code. */
    deleteAccount: (code: string) =>
      call<null>("POST", "/api/account/delete/finish", {
        body: { code } satisfies AccountDeleteFinishPayload,
        signedIn: true,
      }),
    /** The name on the player's card; null takes it away. */
    rename: (displayName: string | null) =>
      call<AccountProfile>("PATCH", "/api/account", {
        body: { displayName },
        signedIn: true,
      }),
    /** The numbers on the player's card, as this PC's library shows them. */
    updateCard: (card: AccountCard) =>
      call<AccountProfile>("PATCH", "/api/account", {
        body: { card },
        signedIn: true,
      }),
    /** What the account holds beyond its core, for every PC of it. */
    updateHolds: (holds: AccountHolds) =>
      call<AccountProfile>("PATCH", "/api/account", {
        body: { holds },
        signedIn: true,
      }),
    /** The badge shown as the title; null: none. The server refuses a badge
     *  it stands behind that the account does not have (409). */
    setTitle: (title: ProfileBadgeId | null) =>
      call<AccountProfile>("PATCH", "/api/account", {
        body: { title },
        signedIn: true,
      }),
    /** The answers to feedback from every PC of the account, after the one
     *  with this id. Checked by whoever asks (feedbackReplies.ts). */
    feedbackReplies: (afterId: string) =>
      call<unknown>(
        "GET",
        `/api/account/feedback-replies?after=${encodeURIComponent(afterId)}`,
        { signedIn: true },
      ),
    /** The contributions of all the account's PCs. */
    contributions: () =>
      call<ContributionsResponse>("GET", "/api/account/contributions", {
        signedIn: true,
      }),
    /** Ends another PC's sign-in and takes it off the account's list. */
    removeDevice: (deviceId: string) =>
      call<null>("DELETE", `/api/account/devices/${deviceId}`, {
        signedIn: true,
      }),
    /** Ends the sign-in of every PC of the account but this one. */
    signOutOthers: () =>
      call<null>("POST", "/api/account/sign-out-others", { signedIn: true }),

    /** The links to the player's own lists. */
    shares: () =>
      call<SharesResponse>("GET", "/api/account/shares", { signedIn: true }),
    createShare: (payload: CreateSharePayload) =>
      call<OwnShare>("POST", "/api/account/shares", {
        body: payload,
        signedIn: true,
      }),
    /** Turns a link off, for good. */
    removeShare: (id: string) =>
      call<null>("DELETE", `/api/account/shares/${id}`, { signedIn: true }),

    /** Whether an iPhone is there to see what runs (phoneCompanion.ts). */
    liveWanted: () =>
      call<LiveStateResponse>("GET", "/api/account/live/wanted", {
        signedIn: true,
      }),
    /** What runs on this PC now. */
    liveState: (state: LiveStatePayload) =>
      call<LiveStateResponse>("POST", "/api/account/live/state", {
        body: state,
        signedIn: true,
      }),
    /** What the player did on the iPhone. Stays open while nothing comes,
     *  for less than TIMEOUT_MS. */
    liveActions: () =>
      call<LiveActionsResponse>("GET", "/api/account/live/actions?wait=25", {
        signedIn: true,
      }),

    account: () =>
      call<AccountResponse>("GET", "/api/account", { signedIn: true }),
    push: (changes: AccountRecordChange[]) =>
      call<AccountRecordsPushResponse>("POST", "/api/account/records", {
        body: { changes },
        signedIn: true,
      }),
    pull: (after: number) =>
      call<AccountRecordsResponse>(
        "GET",
        `/api/account/records?after=${after}`,
        { signedIn: true },
      ),
  } satisfies AccountApi & Record<string, unknown>;
}

export type AccountServer = ReturnType<typeof accountServer>;
