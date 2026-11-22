import { canonicalJson } from "./hash";

/* Rule 2 of docs/accounts-plan.md: a PC that changed a record while another
   PC changed it too "keeps its own changed fields, takes the rest from the
   server". Pure. */

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const same = (left: unknown, right: unknown) =>
  left === right || canonicalJson(left) === canonicalJson(right);

/**
 * `mine` put on top of `theirs`.
 *
 * `base` is the record as this PC had it before its own change; what differs
 * from it in `mine` is what this PC changed. Per field of the record: a
 * field this PC changed stays as it is here, every other field is taken from
 * `theirs`. Both changed the same field: this PC's stays (it is the later
 * one, and goes to the server next).
 *
 * Without a `base` nobody can tell what this PC changed: then the server's
 * record counts.
 */
export function mergeRecord(
  base: unknown,
  theirs: unknown,
  mine: unknown,
): unknown {
  if (base === undefined) return theirs;
  if (same(mine, base)) return theirs;
  if (!isObject(base) || !isObject(theirs) || !isObject(mine)) return mine;
  const merged: Record<string, unknown> = { ...theirs };
  for (const field of new Set([...Object.keys(base), ...Object.keys(mine)])) {
    if (same(mine[field], base[field])) continue;
    if (mine[field] === undefined) delete merged[field];
    else merged[field] = mine[field];
  }
  return merged;
}
