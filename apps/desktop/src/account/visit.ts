import { getVersion } from "@tauri-apps/api/app";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { relaunch } from "@tauri-apps/plugin-process";
import { AccountApiError } from "@playcounter/core/account/api";
import {
  readSavedSettings,
  readSavedText,
} from "@playcounter/core/packedSessions";
import { accountServer } from "./http";
import { VISIT_STORAGE_KEY } from "@playcounter/core/account/visitFlag";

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
  "playcounter.reportedPerFolderFiles",
  "playcounter.libraryAutoAdd",
  "playcounter:quick-add-choice",
];

/** The same for the drafts of the Official Lists, one key per list
 *  (officialLists/listPage.ts). */
const DRAFT_PREFIX = "playcounter-list:";
const isParked = (key: string) =>
  PARKED_KEYS.includes(key) || key.startsWith(DRAFT_PREFIX);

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
const RESTORING = "restoring";

// Read the session without importing the app's stores during bootstrap.
// The session survives a lost visit marker, but is always removed before
// the marker during a successful restore.
function hasGuestSession() {
  const raw = localStorage.getItem("playcounter:account");
  if (!raw) return false;
  try {
    return JSON.parse(raw)?.visit === true;
  } catch {
    return false;
  }
}

// Check both when parking and restoring. A broken save on this PC must
// never become the only copy waiting for the owner at the end of a visit.
function checkOwnerSave(saved: string | undefined) {
  if (saved === undefined) return;
  const library = readSavedText(saved);
  if (!library || typeof library !== "object" || Array.isArray(library)) {
    // i18n-exempt: diagnostic for the localized recovery screen
    throw new Error("Invalid parked save");
  }
}

/** Puts the owner's storage aside (Rust moves their folders next to it) and
 *  starts the visit's own. Throws when that could not be done; then nothing
 *  was changed here, and Rust has put back what it moved. */
export async function parkForVisit(): Promise<void> {
  const aside: Record<string, string> = {};
  for (let index = 0; index < localStorage.length; index += 1) {
    const key = localStorage.key(index);
    const value = key === null ? null : localStorage.getItem(key);
    if (key !== null && value !== null && isParked(key)) aside[key] = value;
  }
  checkOwnerSave(aside["playcounter:v1"]);
  await invoke("visit_park", { state: JSON.stringify(aside) });
  // The mark first: from it an end knows that this storage is the visit's
  // and puts the owner's back. Without it nothing here is ever replaced.
  try {
    localStorage.setItem(
      VISIT_STORAGE_KEY,
      JSON.stringify({ since: new Date().toISOString() }),
    );
    for (const key of Object.keys(aside)) localStorage.removeItem(key);
  } catch (error) {
    await undoVisitStart();
    throw error;
  }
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
  // A retry after both guest markers were removed only needs to finish
  // the native folder moves. Preserve any newer owner data in that case.
  if (localStorage.getItem(VISIT_STORAGE_KEY) !== null || hasGuestSession()) {
    localStorage.setItem(VISIT_STORAGE_KEY, RESTORING);
    const state = await invoke<string | null>("visit_parked_state");
    // i18n-exempt: diagnostic for the localized recovery screen
    if (state === null) throw new Error("Missing parked library");
    const back = JSON.parse(state) as Record<string, string>;
    if (
      !back ||
      typeof back !== "object" ||
      Array.isArray(back) ||
      Object.entries(back).some(
        ([key, value]) => !isParked(key) || typeof value !== "string",
      )
    ) {
      // i18n-exempt: diagnostic for the localized recovery screen
      throw new Error("Invalid parked library");
    }
    checkOwnerSave(back["playcounter:v1"]);
    // Free all guest storage first. Even a key the owner also has can
    // otherwise take up the space needed to restore the owner's save.
    // Keep the marker until every write has succeeded so a retry is safe.
    for (let index = localStorage.length - 1; index >= 0; index -= 1) {
      const key = localStorage.key(index);
      if (key !== null && key !== VISIT_STORAGE_KEY && !PC_KEYS.includes(key)) {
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
  try {
    await bringOwnerBack();
  } catch (error) {
    await relaunch();
    throw error;
  }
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
    const settings = readSavedSettings(localStorage.getItem("playcounter:v1"));
    return trustedVisitEndpoint(settings?.apiEndpoint) ?? fallback;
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
 * sign-out reached it). At startup a failed restore stays on the retry
 * screen so the tracker never runs over an unresolved library.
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
    // touches storage that is the owner's again. During startup let the
    // boot screen offer a manual retry instead of relaunching in a loop.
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
  );
  const marker = localStorage.getItem(VISIT_STORAGE_KEY);
  const guest = hasGuestSession();
  if (
    !status ||
    typeof status.parked !== "boolean" ||
    typeof status.marked !== "boolean"
  ) {
    // i18n-exempt: diagnostic for the localized recovery screen
    throw new Error("Unknown visit status");
  }
  if (!status.parked && (marker !== null || guest || status.marked)) {
    // i18n-exempt: diagnostic for the localized recovery screen
    throw new Error("Missing parked visit");
  }
  if (status.parked) {
    if (status.marked && guest && marker !== null && marker !== RESTORING) {
      return "visiting";
    }
    await endVisit({ atStart: true });
    return "ended";
  }
  deleteVisitDatabases();
  void sendKeptSignOut();
  return "none";
}
