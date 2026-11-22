import type { AccountDevice } from "@playcounter/shared";
import { create } from "zustand";
import type { SyncStatus } from "./sync";

/* Who this PC is signed in as, for the UI. The token is not here: it lives
   in the Windows-protected store (account_token.rs). */

export type AccountSession = {
  accountId: string;
  email: string;
  /** The name on the player's card; null until the player sets one. */
  displayName: string | null;
  /** When the account was made. */
  createdAt: string;
  deviceId: string;
  /** What the account's list of PCs calls this one. */
  deviceName: string;
  /** The cover of the most played game, as the library last had it: the
   *  sidebar shows it at once, before the library is built. */
  picture?: string | null;
};

/** A small entry of its own, not part of the saved data: a backup file must
 *  not carry a sign-in, and the app has to know at once, on start, whether
 *  this PC has an account. */
const STORAGE_KEY = "playcounter:account";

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
      createdAt: typeof session.createdAt === "string" ? session.createdAt : "",
      deviceId: session.deviceId as string,
      deviceName: session.deviceName as string,
      picture: typeof session.picture === "string" ? session.picture : null,
    };
  } catch {
    return null;
  }
}

export type AccountState = {
  /** Null: this PC has no account, and no account code runs. */
  session: AccountSession | null;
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

/** Remembers the picture of the signed-in player for the next start. */
export function rememberAccountPicture(picture: string | null) {
  const session = useAccount.getState().session;
  if (!session || (session.picture ?? null) === picture) return;
  setAccountSession({ ...session, picture });
}
