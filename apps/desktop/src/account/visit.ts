import { getVersion } from "@tauri-apps/api/app";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { relaunch } from "@tauri-apps/plugin-process";
import { AccountApiError } from "./api";
import { accountServer } from "./http";
import { isVisiting, VISIT_STORAGE_KEY } from "./visitFlag";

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
];

/** The IndexedDB databases a visit has of its own (visitFlag.ts). */
const VISIT_DATABASES = ["playcounter-account", "playcounter-achievements"];

/** Puts the owner's storage aside (Rust moves their folders next to it) and
 *  starts the visit's own. Throws when that could not be done; then nothing
 *  was changed here. */
export async function parkForVisit(): Promise<void> {
  const aside: Record<string, string> = {};
  for (const key of PARKED_KEYS) {
    const value = localStorage.getItem(key);
    if (value !== null) aside[key] = value;
  }
  await invoke("visit_park", { state: JSON.stringify(aside) });
  for (const key of PARKED_KEYS) localStorage.removeItem(key);
  localStorage.setItem(
    VISIT_STORAGE_KEY,
    JSON.stringify({ since: new Date().toISOString() }),
  );
}

/** The owner's storage back, the guest's gone, the PC's own kept. Safe to
 *  run again: the owner's stays aside until Rust's part is done. */
async function bringOwnerBack() {
  const state = await invoke<string | null>("visit_parked_state");
  const owners = state ? (JSON.parse(state) as Record<string, string>) : {};
  const pcs: Record<string, string> = {};
  for (const key of PC_KEYS) {
    const value = localStorage.getItem(key);
    if (value !== null) pcs[key] = value;
  }
  localStorage.clear();
  sessionStorage.clear();
  for (const [key, value] of Object.entries({ ...owners, ...pcs })) {
    localStorage.setItem(key, value);
  }
  deleteVisitDatabases();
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

/** The address the visit's PlayCounter talked to; else the app's own
 *  (store.ts DEFAULT_API_ENDPOINT). */
function visitEndpoint(): string {
  const fallback: string =
    import.meta.env.VITE_PLAYCOUNTER_API_URL ?? "http://localhost:3003";
  try {
    const saved = JSON.parse(localStorage.getItem("playcounter:v1") ?? "{}");
    const endpoint = saved?.settings?.apiEndpoint;
    return typeof endpoint === "string" && endpoint ? endpoint : fallback;
  } catch {
    return fallback;
  }
}

/** Tells the server the visit is over. True when it is: also when the
 *  server had ended it already. */
async function signOutAtServer(token: string, endpoint: string) {
  const appVersion = await getVersion().catch(() => "0.0.0");
  try {
    await accountServer({
      endpoint: () => endpoint,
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
 * sign-out reached it).
 */
export async function endVisit(
  options: { serverTold?: boolean } = {},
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
  await bringOwnerBack();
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
      token: string;
      endpoint: string;
    };
    if (!(await signOutAtServer(token, endpoint))) return;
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
    await endVisit();
    return "ended";
  }
  if (status.parked) return "visiting";
  if (isVisiting()) localStorage.removeItem(VISIT_STORAGE_KEY);
  deleteVisitDatabases();
  void sendKeptSignOut();
  return "none";
}
