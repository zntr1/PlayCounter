import { isVisiting } from "@playcounter/core/account/visitFlag";
import { invoke } from "@tauri-apps/api/core";

/* Which PC this is, for the sessions it records (docs/session-pc-plan.md):
   the computer's name, the one the account's list of PCs shows too. Not the
   install id: a PC set up from another PC's backup has that PC's. */

let computerName: string | undefined;

/** Asks Windows once, before the first scan can end a session. */
export async function loadThisPc() {
  const name = await invoke<unknown>("account_device_name").catch(() => null);
  computerName = typeof name === "string" && name ? name : undefined;
}

/** What a session played on this PC carries: its name. Nothing on a visit:
 *  the name of someone else's PC does not go into the guest's account. */
export function playedHere(): { pc?: string } {
  return computerName && !isVisiting() ? { pc: computerName } : {};
}
