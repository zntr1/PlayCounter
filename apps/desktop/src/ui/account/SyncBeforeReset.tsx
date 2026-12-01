import { useEffect, useState } from "react";
import { syncNow } from "../../account/runtime";
import { useAccount } from "../../account/session";
import { getT } from "../../i18n";

/* Before a signed-in PC is erased (docs/account-merge-plan.md, B3): what
   waits is sent first, the window says when that did not work, and this
   PC's data goes into a backup file either way. Used by the reset at
   sign-out and by Reset in Settings. */

const t = getT("accounts");

/** How the sync before a reset ended. Null: this PC has no account, and
 *  nothing is checked. */
export type BeforeReset = "checking" | "in-step" | "not-in-step" | null;

/** Sends what waits once the window asks (`active`), and says how it went. */
export function useSyncBeforeReset(active: boolean): BeforeReset {
  const signedIn = useAccount((state) => state.session !== null);
  const [state, setState] = useState<Exclude<BeforeReset, null>>("checking");
  useEffect(() => {
    if (!active || !signedIn) return;
    let stale = false;
    setState("checking");
    const ended = (inStep: boolean) => {
      if (!stale) setState(inStep ? "in-step" : "not-in-step");
    };
    void syncNow().then(
      (status) => ended(status?.state === "synced"),
      () => ended(false),
    );
    return () => {
      stale = true;
    };
  }, [active, signedIn]);
  return active && signedIn ? state : null;
}

/** What a reset window says about the account before it erases. */
export function SyncBeforeResetNote({ state }: { state: BeforeReset }) {
  if (state === null) return null;
  return (
    <>
      {state === "checking" ? (
        <p>{t("Checking that everything is in your account…")}</p>
      ) : null}
      {state === "not-in-step" ? (
        <p className="font-medium text-danger">
          {t(
            "PlayCounter could not sync just now. What changed on this PC since the last sync is not in your account.",
          )}
        </p>
      ) : null}
      <p>{t("This PC's data is saved to a backup file first.")}</p>
    </>
  );
}

/** What the account keeps, for a reset window outside the account's own. */
export function AccountKeepsNote() {
  return (
    <p>
      {t(
        "Your account keeps your games and hours, tiers, shelves and milestones. Sign in again and they come back.",
      )}
    </p>
  );
}

/** The toast for a backup file that could not be written: nothing was
 *  erased. */
export function backupFailedToast(error: unknown) {
  return {
    tone: "error" as const,
    title: t("This PC could not be emptied"),
    detail: error instanceof Error ? error.message : String(error),
  };
}
