import type { SyncStatus } from "@playcounter/core/account/sync";
import { getT } from "../../i18n";

const t = getT("accounts");

export type SyncTone = "ok" | "wait" | "stop";

/** The sync state in a few words, for the sidebar and Settings. */
export function syncLine(
  status: SyncStatus | null,
  syncing: boolean,
): { tone: SyncTone; label: string } {
  if (!status) {
    return { tone: "ok", label: syncing ? t("Syncing…") : t("Signed in") };
  }
  switch (status.state) {
    case "synced":
      return { tone: "ok", label: t("Up to date") };
    case "offline":
      return { tone: "wait", label: t("Waiting for a connection") };
    case "behind":
      return { tone: "wait", label: t("Behind your account") };
    case "update-required":
      return { tone: "stop", label: t("Update needed") };
    default:
      return { tone: "stop", label: t("Syncing has stopped") };
  }
}

export const syncDot: Record<SyncTone, string> = {
  ok: "bg-success",
  wait: "bg-warning",
  stop: "bg-danger",
};
