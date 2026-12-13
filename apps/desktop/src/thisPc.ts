import { isVisiting } from "@playcounter/core/account/visitFlag";
import { pcLabel } from "@playcounter/core/pcNames";
import { invoke } from "@tauri-apps/api/core";
import { useAppStore } from "./store";

/* Which PC this is, for the sessions it records (docs/session-pc-plan.md):
   the computer's name, the one the account's list of PCs shows too. Not the
   install id: a PC set up from another PC's backup has that PC's. */

/** The computer's name at the last start. Not in the saved data: a backup
 *  would tell another PC it was renamed. A visit leaves it (visit.ts). */
const LAST_NAME_KEY = "playcounter:computer-name";

let computerName: string | undefined;

/** Asks Windows once, before the first scan can end a session. */
export async function loadThisPc() {
  const name = await invoke<unknown>("account_device_name").catch(() => null);
  computerName = typeof name === "string" && name ? name : undefined;
  if (!computerName || isVisiting()) return;
  try {
    keepNameOfRenamedPc(computerName);
  } catch {
    // The storage is full: the next start tries again. The tracker waits for
    // this one, and must start without it.
  }
}

/** Windows calls this PC something else than at the last start: the name the
 *  player gave it moves along, unless the new one has its own. */
function keepNameOfRenamedPc(now: string) {
  const before = localStorage.getItem(LAST_NAME_KEY);
  if (before === now) return;
  localStorage.setItem(LAST_NAME_KEY, now);
  if (!before) return;
  const { pcNames, setPcName } = useAppStore.getState();
  const given = pcLabel(before, pcNames);
  if (given !== before && pcLabel(now, pcNames) === now) setPcName(now, given);
}

/** What Windows calls this PC; undefined until it was asked. */
export const thisPcName = () => computerName;

/** What a session played on this PC carries: its name. Nothing on a visit:
 *  the name of someone else's PC does not go into the guest's account. */
export function playedHere(): { pc?: string } {
  return computerName && !isVisiting() ? { pc: computerName } : {};
}
