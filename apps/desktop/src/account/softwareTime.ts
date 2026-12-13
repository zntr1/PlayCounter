import { create } from "zustand";
import { sanitizeToolUsage, type ToolUsageRecord } from "../toolUsage";
import { parseToolTimeKey } from "@playcounter/core/account/records";

/* Software time the other PCs of the account counted (docs/accounts-plan.md,
   "Step 3b"). Every PC counts its own and sends it as its own records; no
   PC changes another's. The Software page adds them up.

   The other PCs' counts are not part of the saved data: they are read from
   what this PC knows of the account (syncState.ts) and held here while the
   app runs. Signed out there are none. */

export type SoftwareTimeElsewhere = ReadonlyMap<
  string,
  readonly ToolUsageRecord[]
>;

/** Lowercase executable name → the counts of the other PCs. */
export const useSoftwareTimeElsewhere = create<{
  byExe: SoftwareTimeElsewhere;
}>(() => ({ byExe: new Map() }));

/**
 * The other PCs' counts per program, from the account's software time
 * records (their key → their content). Without this PC's install id there
 * are none: its own count must never be added twice.
 */
export function softwareTimeElsewhere(
  contents: ReadonlyMap<string, unknown>,
  ownInstallUuid: string | null | undefined,
) {
  const byExe = new Map<string, ToolUsageRecord[]>();
  const own = ownInstallUuid?.toLowerCase();
  if (!own) return byExe;
  for (const [key, content] of contents) {
    const parsed = parseToolTimeKey(key);
    if (!parsed || parsed.pc === own) continue;
    // What a server sends is checked like what a backup file holds. Only
    // the count is taken: a path and art belong to the PC that picked them.
    const checked = sanitizeToolUsage({ [parsed.exeKey]: content })[
      parsed.exeKey
    ];
    if (
      !checked ||
      (Object.keys(checked.days).length === 0 && !checked.carriedSeconds)
    ) {
      continue;
    }
    const record: ToolUsageRecord = {
      days: checked.days,
      ...(checked.carriedSeconds
        ? { carriedSeconds: checked.carriedSeconds }
        : {}),
    };
    const counts = byExe.get(parsed.exeKey);
    if (counts) counts.push(record);
    else byExe.set(parsed.exeKey, [record]);
  }
  return byExe;
}
