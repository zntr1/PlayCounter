import { getVersion } from "@tauri-apps/api/app";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { relaunch } from "@tauri-apps/plugin-process";
import { AccountApiError } from "@playcounter/core/account/api";
import { accountServer } from "./http";
import {
  isVisiting,
  VISIT_STORAGE_KEY,
} from "@playcounter/core/account/visitFlag";

/* A visit: signing in on someone else's PC (docs/visit-mode-plan.md). The
   owner's PlayCounter is put aside while it lasts (Rust: visit.rs) and comes
   back when it ends: at sign-out, at the next start of PlayCounter, or when
   another device removed the visit. Nothing of the guest's stays.

   Loaded before the app itself (brand/bootstrap.ts), so it imports nothing
   of the app's state: the keys are written out here, and visit.test.ts
   checks them against persistence.ts and automaticBackups.ts. */

/** The owner's local storage a visit puts aside. */
export const PARKED_KEYS = [
  "playcounter:v1",
  "playcounter:v1:live",
  "playcounter:account-ended",
  "playcounter:software-owner",
  "playcounter.watchFolders",
  "playcounter.perFolderFiles",
  "playcounter.libraryAutoAdd",
];

/** The PC's own: they stay through a visit and after it. */
const PC_KEYS = [
  "playcounter:automatic-backups:v1",
  // "I want this" votes are the install's (account/wishes.ts).
  "playcounter:wishes",
  "playcounter:window-placement-before-fullscreen",
  // What Windows called the PC at the last start (thisPc.ts).
  "playcounter:computer-name",
];

/** The IndexedDB databases a visit has of its own (visitFlag.ts). */
const VISIT_DATABASES = ["playcounter-account", "playcounter-achievements"];

/** Puts the owner's storage aside (Rust moves their folders next to it) and
 *  starts the visit's own. Throws when that could not be done; then nothing
 *  was changed here, and Rust has put back what it moved. */
export async function parkForVisit(): Promise<void> {
  const aside: Record<string, string> = {};
  for (const key of PARKED_KEYS) {
    const value = localStorage.getItem(key);
    if (value !== null) aside[key] = value;
  }
  await invoke("visit_park", { state: JSON.stringify(aside) });
  // The mark first: from it an end knows that this storage is the visit's
  // and puts the owner's back. Without it nothing here is ever replaced.
  localStorage.setItem(
    VISIT_STORAGE_KEY,
    JSON.stringify({ since: new Date().toISOString() }),
  );
  for (const key of PARKED_KEYS) localStorage.removeItem(key);
}

/**
 * The owner's storage back, the guest's gone, the PC's own kept.
 *
 * The storage is put back once (docs/account-merge-plan.md, B4): only while
 * it is the visit's (it carries the visit's mark) and a copy of the owner's
 * waits aside. An end that runs again after the storage came back, because
 * the folders could not be moved the first time, leaves it alone: what the
 * owner tracked since is not undone. Without a copy nothing is cleared.
 */
async function bringOwnerBack() {
  const state = await invoke<string | null>("visit_parked_state");
  if (state !== null && isVisiting()) {
    const back = JSON.parse(state) as Record<string, string>;
    for (const key of PC_KEYS) {
      const value = localStorage.getItem(key);
      if (value !== null) back[key] = value;
    }
    // The guest's goes, the owner's comes, the mark goes last: an end that
    // stops in between runs again and finds the same copy.
    for (let index = localStorage.length - 1; index >= 0; index -= 1) {
      const key = localStorage.key(index);
      if (key !== null && key !== VISIT_STORAGE_KEY && !(key in back)) {
        localStorage.removeItem(key);
      }
    }
    for (const [key, value] of Object.entries(back)) {
      localStorage.setItem(key, value);
    }
    sessionStorage.clear();
    localStorage.removeItem(VISIT_STORAGE_KEY);
    deleteVisitDatabases();
  }
  // The guest's folders and sign-in go, the owner's folders come back.
  await invoke("visit_unpark");
}

function deleteVisitDatabases() {
  if (typeof indexedDB === "undefined") return;
  for (const name of VISIT_DATABASES) {
    try {
      indexedDB.deleteDatabase(`${name}-visit`);
    } catch {
      // Gone at the next start: it is asked for there again.
    }
  }
}

/** Undoes a visit that could not start: nothing of the guest's was saved. */
export async function undoVisitStart(): Promise<void> {
  await bringOwnerBack();
}

const PRODUCTION_API_ORIGIN = "https://api.playcounter.app";

function defaultVisitEndpoint(): string {
  return (
    import.meta.env.VITE_PLAYCOUNTER_API_URL ?? "http://localhost:3003"
  ).replace(/\/+$/, "");
}

function parseOriginEndpoint(raw: unknown): URL | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }
  if (
    (url.protocol !== "https:" && url.protocol !== "http:") ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    (url.pathname !== "/" && url.pathname !== "")
  ) {
    return null;
  }
  return url;
}

/**
 * Validates an API endpoint before sending a visit sign-out bearer token.
 * Accepts the build's compiled default endpoint (`DEFAULT_API_ENDPOINT`), the
 * production API origin, and — in local builds only — loopback origins.
 */
export function trustedVisitEndpoint(
  candidate: unknown,
  options?: { defaultEndpoint?: string; stage?: string },
): string | null {
  const defaultEndpoint = options?.defaultEndpoint ?? defaultVisitEndpoint();
  const stage =
    options?.stage ?? import.meta.env.VITE_PLAYCOUNTER_STAGE ?? "local";
  const parsed = parseOriginEndpoint(candidate);
  if (!parsed) return null;
  const configured = parseOriginEndpoint(defaultEndpoint)?.origin ?? null;
  const isLocalLoopback =
    stage === "local" &&
    parsed.protocol === "http:" &&
    (parsed.hostname === "localhost" ||
      parsed.hostname === "127.0.0.1" ||
      parsed.hostname === "[::1]" ||
      parsed.hostname === "::1");
  if (
    parsed.origin === configured ||
    parsed.origin === PRODUCTION_API_ORIGIN ||
    isLocalLoopback
  ) {
    return parsed.origin;
  }
  return null;
}

/** The address the visit's PlayCounter talked to; else the app's own
 *  (store.ts DEFAULT_API_ENDPOINT). Untrusted saved values are ignored. */
function visitEndpoint(): string {
  const fallback = defaultVisitEndpoint();
  try {
    const saved = JSON.parse(localStorage.getItem("playcounter:v1") ?? "{}");
    return trustedVisitEndpoint(saved?.settings?.apiEndpoint) ?? fallback;
  } catch {
    return fallback;
  }
}

/** Tells the server the visit is over. True when it is: also when the
 *  server had ended it already. */
async function signOutAtServer(token: string, endpoint: string) {
  const trusted = trustedVisitEndpoint(endpoint);
  if (!trusted) return true;
  const appVersion = await getVersion().catch(() => "0.0.0");
  try {
    await accountServer({
      endpoint: () => trusted,
      token: () => token,
      appVersion: () => appVersion,
    }).signOut();
    return true;
  } catch (error) {
    return error instanceof AccountApiError && error.status === 401;
  }
}

/**
 * Ends the visit on this PC (docs/visit-mode-plan.md, "Ending a visit"):
 * tells the server, or keeps the sign-in sealed only to tell it later;
 * erases the guest's; brings the owner's PlayCounter back; starts it again.
 * `serverTold`: the server knows already (it removed the visit, or the app's
 * sign-out reached it). `atStart`: called before the app loads; when the end
 * cannot finish, the app then loads as it is instead of starting once more.
 */
export async function endVisit(
  options: { serverTold?: boolean; atStart?: boolean } = {},
): Promise<void> {
  if (!options.serverTold) {
    const token = await invoke<string | null>("account_token_load").catch(
      () => null,
    );
    const endpoint = visitEndpoint();
    if (token && !(await signOutAtServer(token, endpoint))) {
      await invoke("visit_keep_sign_out", {
        kept: JSON.stringify({ token, endpoint }),
      }).catch(() => {});
    }
  }
  try {
    await bringOwnerBack();
  } catch (error) {
    // The folders could not be moved. The next start tries again; it never
    // touches a storage that is the owner's again. At a start PlayCounter
    // loads as it is: starting again from here would never end.
    if (!options.atStart) await relaunch();
    throw error;
  }
  await relaunch();
}

/** A visit that ended offline: the server is told now, if it can be. */
async function sendKeptSignOut() {
  let kept: string | null;
  try {
    kept = await invoke<string | null>("visit_kept_sign_out");
  } catch {
    // Sealed by another Windows user, or broken: it can never be sent.
    await invoke("visit_forget_sign_out").catch(() => {});
    return;
  }
  if (!kept) return;
  try {
    const { token, endpoint } = JSON.parse(kept) as {
      token: unknown;
      endpoint: unknown;
    };
    const trusted = trustedVisitEndpoint(endpoint);
    if (
      typeof token === "string" &&
      token &&
      trusted &&
      !(await signOutAtServer(token, trusted))
    ) {
      return;
    }
  } catch {
    // Unreadable: nothing could ever be sent with it.
  }
  await invoke("visit_forget_sign_out").catch(() => {});
}

/**
 * Before the app loads (brand/bootstrap.ts). The owner's things aside but
 * no mark of this run: PlayCounter started anew during a visit (or stopped
 * halfway through ending one), so the visit ends now. A reload of the
 * window keeps the mark and the visit.
 */
export async function checkVisitAtStart(): Promise<
  "none" | "visiting" | "ended"
> {
  if (!isTauri()) return "none";
  const status = await invoke<{ parked: boolean; marked: boolean }>(
    "visit_status",
  ).catch(() => null);
  if (!status) return "none";
  if (status.parked && !status.marked) {
    await endVisit({ atStart: true });
    return "ended";
  }
  if (status.parked) return "visiting";
  if (isVisiting()) localStorage.removeItem(VISIT_STORAGE_KEY);
  deleteVisitDatabases();
  void sendKeptSignOut();
  return "none";
}
