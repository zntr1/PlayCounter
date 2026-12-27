/* Totals of sessions that left History, which came with an imported backup
   file (docs/unlimited-sessions-plan.md, step 6). This PC counts them with
   its own from the import on. The account gets them once, as the record of
   the install the file is from. Until then they are noted in the library. */

/** By the file's install id, for the account the PC was signed in to. */
export type AddedTotals = {
  accountId: string;
  byInstall: Record<string, Record<string, unknown>>;
};

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export function readAddedTotals(value: unknown): AddedTotals | null {
  if (!isObject(value)) return null;
  const { accountId, byInstall } = value;
  if (typeof accountId !== "string" || !accountId || !isObject(byInstall)) {
    return null;
  }
  return {
    accountId,
    byInstall: Object.fromEntries(
      Object.entries(byInstall).filter(
        (entry): entry is [string, Record<string, unknown>] =>
          isObject(entry[1]),
      ),
    ),
  };
}
