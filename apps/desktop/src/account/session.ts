import {
  PROFILE_BADGE_IDS,
  type AccountDevice,
  type AccountHolds,
  type ProfileBadgeId,
} from "@playcounter/shared";
import { create } from "zustand";
import type { SyncStatus } from "@playcounter/core/account/sync";

/* Who this PC is signed in as, for the UI. The token is not here: it lives
   in the Windows-protected store (account_token.rs). */

export type AccountSession = {
  accountId: string;
  email: string;
  /** The name on the player's card; null until the player sets one. */
  displayName: string | null;
  /** Since when the player is with PlayCounter, as the server says: the
   *  earliest it knows of one of the account's installs, not the day the
   *  account was made. Empty until the server has said it. */
  since: string;
  deviceId: string;
  /** What the account's list of PCs calls this one. */
  deviceName: string;
  /** The cover of the most played game, as the library last had it: the
   *  sidebar shows it at once, before the library is built. */
  picture?: string | null;
  /** What the account holds, as the server last said. Null or absent: the
   *  player has not chosen, and the account holds everything. */
  holds?: AccountHolds | null;
  /** Signed in on someone else's PC (docs/visit-mode-plan.md): ends at
   *  sign-out or the next start of PlayCounter, and leaves nothing here. */
  visit?: boolean;
  /** The badge the player shows as their title, as the account last said
   *  (docs/account-facts-plan.md). Null or absent: none. */
  title?: ProfileBadgeId | null;
  /** Notes went out of the account, and this PC has not yet taken them out
   *  of the records it does not hold itself (sync.ts, takeOutNotes). */
  notesToTakeOut?: true;
};

/** A small entry of its own, not part of the saved data: a backup file must
 *  not carry a sign-in, and the app has to know at once, on start, whether
 *  this PC has an account. */
const STORAGE_KEY = "playcounter:account";
// Signing out leaves the library here. Keep only the account id alongside
// it, outside exports, so the next sign-in can separate software usage.
const SOFTWARE_OWNER_KEY = "playcounter:software-owner";

export function softwareTimeOwner(): string | null {
  return endedSignIn()?.accountId ?? localStorage.getItem(SOFTWARE_OWNER_KEY);
}

export function endDesktopSession() {
  const previous = useAccount.getState().session;
  setAccountSession(null);
  if (!previous || previous.visit) return;
  try {
    localStorage.setItem(SOFTWARE_OWNER_KEY, previous.accountId);
  } catch {
    // When storage is unavailable the next sign-in cannot read it either.
  }
}

function readHolds(value: unknown): AccountHolds | null {
  if (typeof value !== "object" || value === null) return null;
  const { notes, softwareTime } = value as Record<string, unknown>;
  return typeof notes === "boolean" && typeof softwareTime === "boolean"
    ? { notes, softwareTime }
    : null;
}

function readSession(): AccountSession | null {
  try {
    const value: unknown = JSON.parse(
      localStorage.getItem(STORAGE_KEY) ?? "null",
    );
    if (typeof value !== "object" || value === null) return null;
    const session = value as Record<string, unknown>;
    for (const field of ["accountId", "email", "deviceId", "deviceName"]) {
      if (typeof session[field] !== "string" || !session[field]) return null;
    }
    return {
      accountId: session.accountId as string,
      email: session.email as string,
      displayName:
        typeof session.displayName === "string" ? session.displayName : null,
      since: typeof session.since === "string" ? session.since : "",
      deviceId: session.deviceId as string,
      deviceName: session.deviceName as string,
      picture: typeof session.picture === "string" ? session.picture : null,
      holds: readHolds(session.holds),
      title: PROFILE_BADGE_IDS.includes(session.title as ProfileBadgeId)
        ? (session.title as ProfileBadgeId)
        : null,
      // A visit loads the account's library and the window loads again:
      // read back, or the app would not know it is on a visit any more.
      ...(session.visit === true ? { visit: true as const } : {}),
      ...(session.notesToTakeOut === true
        ? { notesToTakeOut: true as const }
        : {}),
    };
  } catch {
    return null;
  }
}

/**
 * The account the server signed this PC out of: its sign-in ran out, or
 * another PC removed it. What this PC knows of that account is still here
 * (syncState.ts), so signing in to it again goes on where the PC stopped
 * instead of asking which library to keep. Like the session, it is not part
 * of the saved data.
 */
export type EndedSignIn = { accountId: string; email: string };

const ENDED_KEY = "playcounter:account-ended";

function readEnded(): EndedSignIn | null {
  try {
    const value: unknown = JSON.parse(
      localStorage.getItem(ENDED_KEY) ?? "null",
    );
    if (typeof value !== "object" || value === null) return null;
    const { accountId, email } = value as Record<string, unknown>;
    return typeof accountId === "string" &&
      accountId &&
      typeof email === "string" &&
      email
      ? { accountId, email }
      : null;
  } catch {
    return null;
  }
}

export type AccountState = {
  /** Null: this PC has no account, and no account code runs. */
  session: AccountSession | null;
  /** Set while the PC is signed out by the server and still knows the
   *  account. */
  ended: EndedSignIn | null;
  /** How the last sync ended; null before the first one. */
  status: SyncStatus | null;
  syncing: boolean;
  /** The account's PCs, as the server last listed them. */
  devices: AccountDevice[];
  /** A first upload under way: changes answered, of all there are. */
  upload: { done: number; total: number } | null;
};

export const useAccount = create<AccountState>(() => ({
  session: readSession(),
  ended: readEnded(),
  status: null,
  syncing: false,
  devices: [],
  upload: null,
}));

export function setAccountSession(session: AccountSession | null) {
  try {
    if (session) localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Without storage the sign-in lasts until the app closes.
  }
  useAccount.setState(
    session
      ? { session }
      : {
          session: null,
          status: null,
          syncing: false,
          devices: [],
          upload: null,
        },
  );
}

export function endedSignIn() {
  return useAccount.getState().ended;
}

export function setEndedSignIn(ended: EndedSignIn | null) {
  try {
    if (ended) localStorage.setItem(ENDED_KEY, JSON.stringify(ended));
    else localStorage.removeItem(ENDED_KEY);
  } catch {
    // Without storage it is remembered until the app closes.
  }
  useAccount.setState({ ended });
}

/** Remembers the picture of the signed-in player for the next start. */
export function rememberAccountPicture(picture: string | null) {
  const session = useAccount.getState().session;
  if (!session || (session.picture ?? null) === picture) return;
  setAccountSession({ ...session, picture });
}
