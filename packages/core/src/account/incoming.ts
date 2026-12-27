import type { AccountRecord, Session } from "@playcounter/shared";
import { sameConsolePlay } from "./addLibrary";
import type { Confirmed, LocalRecord } from "./changes";
import { contentHash } from "./hash";
import { sessionStart } from "./localRecords";
import { mergeRecord } from "./merge";
import { isKnownRecord, recordId, type SavedChange } from "./records";
import {
  conflictCopy,
  OWN_TIER_LIST_KIND,
  sameList,
  type OwnTierList,
} from "../ownTierList";

/* What a PC does with records another PC changed (docs/accounts-plan.md,
   "Step 2"). Pure: no storage, no network, no app.

   A change wins over a delete, and when in doubt a PC keeps what it has. */

export type Taken = {
  /** What goes into this PC's saved data. */
  apply: SavedChange[];
  /** What this PC knows of these records in the account after that. */
  confirmed: Map<string, Confirmed>;
  /** Records taken as the account has them. Their mark is read from the app
   *  once it loaded them: what the app makes of a record is the record. */
  loaded: Set<string>;
  /** The account's content of the records, to remember (null: forget). */
  contents: Map<string, unknown | null>;
};

export function takeIncoming(input: {
  /** The account's newest version of each record that changed. */
  incoming: Iterable<AccountRecord>;
  /** The records as this PC holds them now. */
  local: ReadonlyMap<string, LocalRecord>;
  /** Ids of records this PC has but keeps to itself. */
  heldBack: ReadonlySet<string>;
  confirmed: ReadonlyMap<string, Confirmed>;
  /** The account's content of these records as this PC last saw it. */
  contents: ReadonlyMap<string, unknown>;
  /** This PC's install id: totals under it are its own, never added. */
  installUuid?: string | null;
}): Taken {
  const { local, heldBack, confirmed, contents } = input;
  const ownTotals = input.installUuid?.toLowerCase() ?? null;
  /** The play on the PlayStation this PC saw live, read once when asked. */
  let seenLive: { key: string; session: Session }[] | null = null;
  const seenLiveHere = () =>
    (seenLive ??= [...local.values()].flatMap((record) => {
      if (record.kind !== "session") return [];
      const session = record.content() as Session;
      return session?.origin === "playstation"
        ? [{ key: record.key, session }]
        : [];
    }));
  const incoming = [...input.incoming];
  /** What this PC and the account hold under an id, for the copy of a tier
   *  list: the copy made last time may have been changed on either side. */
  const listsUnder = (id: string): unknown[] => {
    const mine = local.get(recordId(OWN_TIER_LIST_KIND, id));
    return [
      ...(mine ? [mine.content()] : []),
      ...incoming
        .filter(({ kind, key }) => kind === OWN_TIER_LIST_KIND && key === id)
        .map(({ deleted, content }) => (deleted ? null : content)),
    ];
  };
  const taken: Taken = {
    apply: [],
    confirmed: new Map(),
    loaded: new Set(),
    contents: new Map(),
  };

  for (const record of incoming) {
    const { kind, key, version } = record;
    const id = recordId(kind, key);
    const known = confirmed.get(id);
    // This PC's own change on its way back, or one it has taken already.
    if (known && !known.behind && known.version >= version) continue;

    const deleted = record.deleted || record.content === undefined;
    const gone: Confirmed = { version, hash: "", here: false, gone: true };

    // A newer PlayCounter's record: left alone.
    if (!isKnownRecord(kind, key)) {
      taken.confirmed.set(
        id,
        deleted ? gone : { version, hash: "", here: false },
      );
      continue;
    }
    if (kind === "folded") {
      // Totals a PC folded before its library was added to the account:
      // numbers without sessions, which this PC adds to its own. Once: the
      // record is written once and known from here on (skipped above), and
      // a PC that took the whole account has them from there. And one that
      // imported a file of that install has them from the file.
      const imported = local.get(id);
      if (!deleted && !imported && key.toLowerCase() !== ownTotals) {
        taken.apply.push({ kind, key, content: record.content });
      }
      taken.confirmed.set(
        id,
        deleted
          ? gone
          : { version, hash: imported?.hash ?? "", here: Boolean(imported) },
      );
      continue;
    }
    taken.contents.set(id, deleted ? null : record.content);

    const mine = local.get(id);
    // On purpose not held here: an app ignored on this PC, a cover that is a
    // file here, a session folded into this PC's totals. Version 0 is none of
    // these: it came once and could not be loaded (sync.ts, markBehind).
    if (
      heldBack.has(id) ||
      (known && known.version > 0 && !known.gone && !known.here && !mine)
    ) {
      taken.confirmed.set(
        id,
        deleted
          ? gone
          : {
              version,
              hash: "",
              here: false,
              ...(known?.at === undefined ? {} : { at: known.at }),
            },
      );
      continue;
    }

    const changedHere =
      !known || known.gone
        ? mine !== undefined
        : known.here
          ? mine === undefined || mine.hash !== known.hash
          : // This PC did not hold the record: the account's stays.
            false;

    if (deleted) {
      // Changed here: the change wins, the record stays and is sent again.
      if (mine && !changedHere) taken.apply.push({ kind, key, deleted: true });
      taken.confirmed.set(id, gone);
      continue;
    }

    const theirs = record.content;
    const theirHash = contentHash(theirs);
    const at = sessionStart(kind, theirs);
    const inAccount: Confirmed = {
      version,
      hash: theirHash,
      here: true,
      ...(at === undefined ? {} : { at }),
    };
    taken.confirmed.set(id, inAccount);
    if (mine?.hash === theirHash) continue;

    const base = known && !known.gone ? contents.get(id) : undefined;
    if (
      kind === OWN_TIER_LIST_KIND &&
      mine &&
      changedHere &&
      !(base !== undefined && sameList(theirs, base))
    ) {
      // Two PCs changed a tier list: two orders are never mixed. The
      // account's version keeps the id, this PC's becomes a list of its
      // own, in the same step.
      const held = mine.content();
      if (
        !sameList(held, theirs) &&
        !(base !== undefined && sameList(held, base))
      ) {
        const copy = conflictCopy(held as OwnTierList, listsUnder);
        if (!local.has(recordId(kind, copy.id))) {
          taken.apply.push({ kind, key: copy.id, content: copy });
        }
      }
    } else if (mine && changedHere) {
      const merged = mergeRecord(base, theirs, mine.content());
      const mergedHash = contentHash(merged);
      if (mergedHash !== theirHash) {
        // Something of this PC's stays. The next push sends it: what this PC
        // holds then differs from what the account has.
        if (mergedHash !== mine.hash) {
          taken.apply.push({ kind, key, content: merged });
        }
        continue;
      }
    }
    if (
      kind === "session" &&
      !mine &&
      (theirs as Session).origin === "playstation"
    ) {
      // Another PC's session of play on the PlayStation that this PC saw
      // live too (both were running): one evening, one session, the longer
      // (docs/account-merge-plan.md, Part A, rule 1).
      const twins = seenLiveHere().filter((seen) =>
        sameConsolePlay(seen.session, theirs as Session),
      );
      if (twins.some((seen) => outlasts(seen.session, theirs as Session))) {
        // This PC's stays. The other is not taken: the next plan deletes it
        // in the account, as if the player had removed it.
        taken.confirmed.set(id, { ...inAccount, removed: true });
        continue;
      }
      for (const seen of twins) {
        taken.apply.push({ kind, key: seen.key, deleted: true });
        const twinId = recordId(kind, seen.key);
        const twin = confirmed.get(twinId);
        if (twin && !twin.gone)
          taken.confirmed.set(twinId, { ...twin, removed: true });
      }
    }
    taken.apply.push({ kind, key, content: theirs });
    taken.loaded.add(id);
  }
  return taken;
}

/** Of two sessions of the same play, the one that stays: the longer; the
 *  one made first when both are as long, so every PC picks the same. */
function outlasts(mine: Session, theirs: Session) {
  const [left, right] = [mine, theirs].map((session) =>
    Math.max(0, session.durationSeconds ?? 0),
  );
  return left > right || (left === right && mine.id < theirs.id);
}
