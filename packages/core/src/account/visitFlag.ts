/* Whether this PC is on a visit (docs/visit-mode-plan.md). Kept apart from
   visit.ts so the modules that ask (backups, databases, records) import
   nothing else. */

import { hostStorage } from "../hostStorage";

/** Set while a visit lasts, in the visit's own storage. */
export const VISIT_STORAGE_KEY = "playcounter:visit";

export function isVisiting(): boolean {
  try {
    return (hostStorage()?.getItem(VISIT_STORAGE_KEY) ?? null) !== null;
  } catch {
    return false;
  }
}

/** A visit's IndexedDB databases are its own: the owner's stay as they
 *  were, and the visit's are deleted when it ends. */
export function visitDatabase(name: string): string {
  return isVisiting() ? `${name}-visit` : name;
}
