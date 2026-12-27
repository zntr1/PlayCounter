import type {
  AccountRecordChange,
  AccountRecordPushResult,
} from "@playcounter/shared";
import { isKnownRecord } from "./records";
import type { MissingSessions } from "./removedSessions";

/* Which records a PC has to send (docs/accounts-plan.md, "How the data
   travels"): the ones that differ from what the account has, and nothing
   else. Pure: no storage, no network.

   When in doubt, a PC does not delete in the account. */

/** A record as this PC holds it now. */
export type LocalRecord = {
  kind: string;
  key: string;
  /** Mark of the content (hash.ts). */
  hash: string;
  /** What would be sent. */
  content: () => unknown;
  /** A session's start, in milliseconds. */
  at?: number;
};

/** What the account has of a record, as far as this PC knows. */
export type Confirmed = {
  version: number;
  /** Mark of the content this PC had when the account took or gave it. */
  hash: string;
  /** False: the account has it and this PC does not hold it, on purpose (a
   *  session folded into totals, an app ignored here). Never a delete. */
  here: boolean;
  /** Arrived when this PC took the account's data; its content is compared
   *  with what the app made of it at the next plan. */
  adopt?: true;
  /** Deleted in the account. */
  gone?: true;
  /** The account has a newer version this PC has not taken yet. */
  behind?: true;
  /** A session the sync itself gave up here (the shorter of two for one
   *  evening on the PlayStation): the next plan deletes it in the account. */
  removed?: true;
  /** A session's start, for the list of sessions a PC keeps. */
  at?: number;
};

export type PlannedChange = {
  id: string;
  change: AccountRecordChange;
  hash: string;
  at?: number;
};

export type Plan = {
  changes: PlannedChange[];
  /** What this PC learned about the account's records without asking. */
  settle: Map<string, Confirmed>;
  /** Records that wait for the account's newer version. */
  behind: number;
  /** Nearly everything would be deleted, or after a start a kind of data is
   *  gone: this PC's data looks lost, and nothing is sent. */
  suspicious: boolean;
};

/** Totals a PC folded before it joined: sent once (records.ts, "folded"). */
const WRITE_ONCE = new Set(["folded"]);
/** More deletes than this in one go, making up nearly all of the account. */
const MANY_DELETES = 20;
const NEARLY_ALL = 0.9;
/** After a start: more deletes than MANY_DELETES in one kind, making up at
 *  least this share of the kind (docs/account-merge-plan.md, B2). */
const HALF_OF_A_KIND = 0.5;

export function planChanges(input: {
  local: ReadonlyMap<string, LocalRecord>;
  /** Ids of records this PC has but keeps to itself. */
  heldBack: ReadonlySet<string>;
  confirmed: ReadonlyMap<string, Confirmed>;
  /** What it means that a session of the account is missing here. */
  missingSessions: MissingSessions;
  /** Kinds the account does not hold, by the player's choice. The server
   *  deleted their records when the choice was made and takes none: this PC
   *  forgets what it knew of them and sends nothing. */
  notHeld?: ReadonlySet<string>;
  /** The first plan after PlayCounter loaded its data. What is missing then
   *  went while it loaded (a damaged list, a faulty release), not by the
   *  player's hand: one kind of data that is gone stops the sync. While
   *  PlayCounter runs the player may remove a whole kind, like forgetting
   *  the one launcher, and that is sent. */
  afterStart?: boolean;
}): Plan {
  const { local, confirmed, missingSessions } = input;
  const changes: PlannedChange[] = [];
  const settle = new Map<string, Confirmed>();
  let behind = 0;

  let oldestSession = Infinity;
  for (const record of local.values()) {
    if (record.kind === "session" && record.at !== undefined)
      oldestSession = Math.min(oldestSession, record.at);
  }

  for (const [id, record] of local) {
    let known = confirmed.get(id);
    if (known?.removed) {
      // It is here again.
      const { removed: _removed, ...rest } = known;
      known = rest;
      settle.set(id, known);
    }
    if (known?.behind) {
      behind += 1;
      continue;
    }
    if (known?.adopt) {
      // What the app made of the account's record is the account's record.
      settle.set(id, without(known, "adopt", record));
      continue;
    }
    if (known && !known.gone && known.hash === record.hash) {
      if (!known.here) settle.set(id, { ...known, here: true });
      continue;
    }
    if (known && !known.gone && !known.here) {
      // This PC did not hold the record; the account's stays.
      behind += 1;
      settle.set(id, { ...known, behind: true });
      continue;
    }
    if (known && WRITE_ONCE.has(record.kind)) continue;
    changes.push({
      id,
      hash: record.hash,
      ...(record.at === undefined ? {} : { at: record.at }),
      change: {
        kind: record.kind,
        key: record.key,
        baseVersion: known?.version ?? 0,
        content: record.content(),
      },
    });
  }

  const deletes: PlannedChange[] = [];
  /** Sessions that are gone here, and nobody wrote down why. */
  const lost = new Map<string, Confirmed>();
  const removedHere =
    "noted" in missingSessions
      ? missingSessions.noted
      : missingSessions.removed;
  let notedDeletes = 0;
  let held = 0;
  const heldOfKind = new Map<string, number>();
  /** What is missing of each kind, without what was noted as removed. */
  const missingOfKind = new Map<string, number>();
  for (const [id, known] of confirmed) {
    const space = id.indexOf(" ");
    const kind = id.slice(0, space);
    const key = id.slice(space + 1);
    if (input.notHeld?.has(kind)) {
      // The player's will, not a sign of lost data: not counted as "nearly
      // everything is gone".
      if (!known.gone || known.behind) {
        settle.set(id, {
          version: known.version,
          hash: "",
          here: false,
          gone: true,
        });
      }
      continue;
    }
    if (known.gone || !known.here) continue;
    if (kind !== "setting" && kind !== "value") held += 1;
    heldOfKind.set(kind, (heldOfKind.get(kind) ?? 0) + 1);
    if (local.has(id)) continue;
    if (known.behind) {
      behind += 1;
      continue;
    }
    const notes = kind === "session" && "noted" in missingSessions;
    const noted =
      kind === "session" && (known.removed || removedHere?.has(key) === true);
    if (known.adopt && !notes && !noted) {
      // The app did not keep it. That is this PC's matter.
      settle.set(id, { ...without(known, "adopt"), here: false });
      continue;
    }
    if (input.heldBack.has(id)) {
      settle.set(id, { ...known, here: false });
      continue;
    }
    if (!isKnownRecord(kind, key) || WRITE_ONCE.has(kind)) continue;
    if (kind === "session" && !noted) {
      if ("noted" in missingSessions) {
        lost.set(id, { ...without(known, "adopt"), behind: true });
        continue;
      }
      if (
        missingSessions.hasTotals &&
        known.at !== undefined &&
        known.at <= oldestSession
      ) {
        // Folded into totals here, still a session in the account.
        settle.set(id, { ...known, here: false });
        continue;
      }
    }
    deletes.push({
      id,
      hash: "",
      change: { kind, key, baseVersion: known.version, deleted: true },
    });
    if (noted) notedDeletes += 1;
    else missingOfKind.set(kind, (missingOfKind.get(kind) ?? 0) + 1);
  }

  /** Lost ones count: the rest of the library may be gone as well. */
  const many = (count: number, share: number, of = 0) =>
    count > MANY_DELETES && count >= share * of;
  if (lost.size > 0) missingOfKind.set("session", lost.size);
  const lostAKind =
    input.afterStart === true &&
    ([...missingOfKind].some(([kind, count]) =>
      many(count, HALF_OF_A_KIND, heldOfKind.get(kind)),
    ) ||
      // A mistake that notes the whole list must not empty the account.
      (notedDeletes > 0 &&
        many(
          notedDeletes + lost.size,
          NEARLY_ALL,
          heldOfKind.get("session"),
        )));
  if (lostAKind || many(deletes.length + lost.size, NEARLY_ALL, held)) {
    return { changes: [], settle, behind, suspicious: true };
  }
  // The account's come back.
  for (const [id, known] of lost) settle.set(id, known);
  behind += lost.size;
  return {
    changes: [...changes, ...deletes],
    settle,
    behind,
    suspicious: false,
  };
}

function without(
  known: Confirmed,
  flag: "adopt",
  record?: LocalRecord,
): Confirmed {
  const { [flag]: _dropped, ...rest } = known;
  return record
    ? {
        ...rest,
        hash: record.hash,
        here: true,
        ...(record.at === undefined ? {} : { at: record.at }),
      }
    : rest;
}

/** Notes the server's answer to the changes that were sent. */
export function applyResults(
  confirmed: Map<string, Confirmed>,
  sent: readonly PlannedChange[],
  results: readonly AccountRecordPushResult[],
) {
  let accepted = 0;
  let refused = 0;
  sent.forEach((planned, index) => {
    const result = results[index];
    if (!result) return;
    if ("conflict" in result) {
      refused += 1;
      const known = confirmed.get(planned.id);
      // Kept as it was, marked: the account's newer record has to be taken
      // before this PC sends this record again.
      confirmed.set(planned.id, {
        version: known?.version ?? 0,
        hash: known?.hash ?? "",
        here: known?.here ?? true,
        ...(known?.at === undefined ? {} : { at: known.at }),
        ...(known?.gone ? { gone: true as const } : {}),
        behind: true,
      });
      return;
    }
    accepted += 1;
    confirmed.set(
      planned.id,
      "deleted" in planned.change
        ? { version: result.version, hash: "", here: false, gone: true }
        : {
            version: result.version,
            hash: planned.hash,
            here: true,
            ...(planned.at === undefined ? {} : { at: planned.at }),
          },
    );
  });
  return { accepted, refused };
}

/**
 * Where this PC is in the account's changes after a push. It moves on only
 * when the accepted changes continue right where it was: then nobody else
 * wrote in between, and there is nothing to ask for.
 */
export function nextCursor(
  cursor: number,
  results: readonly AccountRecordPushResult[],
) {
  let next = cursor;
  for (const result of results) {
    if ("conflict" in result) continue;
    if (result.version !== next + 1) return cursor;
    next = result.version;
  }
  return next;
}

/** A record this PC keeps to itself because the server cannot store it. */
export type LeftOut = {
  kind: string;
  key: string;
  /** "too-large": over what a record may hold. "not-text": a NUL character
   *  in it, which the database cannot store. */
  reason: "too-large" | "not-text";
};

/** What a record holds at most, as the JSON text the server stores (backend,
 *  accounts.ts, maxRecordBytes). */
export const MAX_RECORD_BYTES = 100_000;
/** A NUL character as JSON text writes it: \u0000 behind an even number of
 *  backslashes. The same test as the server's (backend, accountRoutes.ts). */
const ESCAPED_NUL = /(?<!\\)(?:\\\\)*\\u0000/;

/** Bytes the text takes as UTF-8. Counted here because the iPhone app's
 *  engine has no TextEncoder. */
export function utf8Length(text: string) {
  let bytes = 0;
  for (const character of text) {
    const code = character.codePointAt(0)!;
    bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
  }
  return bytes;
}

/**
 * Splits changes into the ones the server takes and the ones it would
 * refuse (docs/account-merge-plan.md, B6). It refuses the whole request for
 * one such record, every time, so a PC never sends one: the record stays on
 * this PC, as it is in the account or not at all, and is looked at again
 * with every run.
 */
export function sendable(changes: readonly PlannedChange[]) {
  const fits: PlannedChange[] = [];
  const leftOut: LeftOut[] = [];
  for (const planned of changes) {
    const { change } = planned;
    const reason = "deleted" in change ? null : refused(change.content);
    if (reason) leftOut.push({ kind: change.kind, key: change.key, reason });
    else fits.push(planned);
  }
  return { fits, leftOut };
}

function refused(content: unknown): LeftOut["reason"] | null {
  const json = JSON.stringify(content) ?? "";
  if (ESCAPED_NUL.test(json)) return "not-text";
  // A character is one to three bytes: only a text that could be over the
  // limit is counted byte by byte.
  if (json.length * 3 <= MAX_RECORD_BYTES) return null;
  return json.length > MAX_RECORD_BYTES || utf8Length(json) > MAX_RECORD_BYTES
    ? "too-large"
    : null;
}

/** Cuts changes into requests the server takes. A change larger than
 *  `maxBytes` travels alone. */
export function batches(
  changes: readonly PlannedChange[],
  limits: { maxChanges: number; maxBytes: number },
) {
  const parts: PlannedChange[][] = [];
  let part: PlannedChange[] = [];
  let size = 0;
  for (const planned of changes) {
    const bytes = JSON.stringify(planned.change).length;
    if (
      part.length > 0 &&
      (part.length >= limits.maxChanges || size + bytes > limits.maxBytes)
    ) {
      parts.push(part);
      part = [];
      size = 0;
    }
    part.push(planned);
    size += bytes;
  }
  if (part.length > 0) parts.push(part);
  return parts;
}
