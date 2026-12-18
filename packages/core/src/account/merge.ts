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
    else if (field === NOTE) {
      merged[field] = bothNotes(base[field], theirs[field], mine[field]);
    } else if (field === NOTED_LIST) {
      merged[field] = withBothNotes(base[field], theirs[field], mine[field]);
    } else if (
      field === "shelfIds" &&
      hasMemberships(base) &&
      hasMemberships(theirs) &&
      hasMemberships(mine)
    ) {
      merged[field] = mergeMemberships(
        base.shelfIds,
        theirs.shelfIds,
        mine.shelfIds,
      );
    } else merged[field] = mine[field];
  }
  return merged;
}

// Only a game's journal stores independent shelf memberships. Other arrays
// keep the usual whole-field rule, including unfamiliar record shapes.
function hasMemberships(
  record: Record<string, unknown>,
): record is Record<string, unknown> & { shelfIds: string[] } {
  return (
    isObject(record.game) &&
    Array.isArray(record.shelfIds) &&
    record.shelfIds.every((id) => typeof id === "string")
  );
}

/** Apply only local membership changes to the server's ordered list. */
function mergeMemberships(base: string[], theirs: string[], mine: string[]) {
  const before = new Set(base);
  const here = new Set(mine);
  const merged = new Set(theirs);
  for (const id of before) if (!here.has(id)) merged.delete(id);
  for (const id of here) if (!before.has(id)) merged.add(id);
  return [...merged];
}

/* A note is free text, and a PC can have one the account never saw: notes
   may stay on each PC and come into the account later (AccountHolds.notes).
   When both PCs wrote a note where there was none, neither may vanish without
   a word: both are kept, this PC's first. A note that was there and that both
   edited follows the rule above: this PC's stays. */
const NOTE = "note";
/** A game's playthroughs: each has a note of its own. */
const NOTED_LIST = "playthroughs";

const text = (value: unknown) =>
  typeof value === "string" && value.trim() !== "" ? value : null;

function bothNotes(base: unknown, theirs: unknown, mine: unknown) {
  const there = text(theirs);
  const here = text(mine);
  if (text(base) !== null || there === null || here === null) return mine;
  return here === there ? here : `${here}\n\n${there}`;
}

/** This PC's list, with both notes for an entry both PCs wrote a first note
 *  on. Entries are matched by their id. */
function withBothNotes(base: unknown, theirs: unknown, mine: unknown) {
  if (!Array.isArray(mine) || !Array.isArray(theirs)) return mine;
  const byId = (list: unknown, id: unknown) =>
    Array.isArray(list)
      ? list.find((entry) => isObject(entry) && entry.id === id)
      : undefined;
  return mine.map((entry) => {
    if (!isObject(entry)) return entry;
    const there = byId(theirs, entry.id);
    if (!isObject(there)) return entry;
    const before = byId(base, entry.id);
    const note = bothNotes(
      isObject(before) ? before[NOTE] : undefined,
      there[NOTE],
      entry[NOTE],
    );
    return note === entry[NOTE] ? entry : { ...entry, [NOTE]: note };
  });
}
