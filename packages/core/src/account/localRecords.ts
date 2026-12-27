import type { AccountHolds } from "@playcounter/shared";
import { readAddedTotals } from "./addedTotals";
import type { LocalRecord } from "./changes";
import { contentHash } from "./hash";
import { eachSavedRecord, HOLDS_EVERYTHING, recordId } from "./records";

type Remembered = { hash: string; at?: number };

/** A session's start in milliseconds; undefined for any other record. */
export function sessionStart(kind: string, content: unknown) {
  if (kind !== "session" || typeof content !== "object" || content === null) {
    return undefined;
  }
  const startedAt = Date.parse(
    String((content as { startedAt?: unknown }).startedAt),
  );
  return Number.isFinite(startedAt) ? startedAt : undefined;
}

/**
 * Reads a PC's saved data as the account's records. The app never changes a
 * saved entry in place (persistence.ts), so the mark of an entry is worked
 * out once and remembered for as long as the entry lives: a run over a
 * library where nothing changed costs a lookup per entry.
 */
export function createLocalRecordReader() {
  let remembered = new WeakMap<object, Remembered>();
  let rememberedFor = "";
  /** The sessions' records of the last read. They stay as they are while the
   *  list is the same one (persistence.ts, sessionsToSave). */
  let sessions: { list: unknown; records: [string, LocalRecord][] } | null =
    null;
  return function read(
    saved: Record<string, unknown>,
    options: {
      /** The totals this PC folded travel only with its first upload. They
       *  include the ones of imported files, which are records of their own
       *  after that (addedTotals.ts). */
      folded: boolean;
      /** What the account holds; everything when not named. */
      holds?: AccountHolds;
    },
  ) {
    const holds = options.holds ?? HOLDS_EVERYTHING;
    // What is sent of an entry depends on the choice: the marks worked out
    // for another choice are no longer the entries' marks.
    const choice = JSON.stringify([holds.notes, holds.softwareTime]);
    if (choice !== rememberedFor) {
      remembered = new WeakMap();
      rememberedFor = choice;
      sessions = null;
    }
    const kept = sessions?.list === saved.sessions ? sessions : null;
    const records = new Map<string, LocalRecord>(kept?.records);
    const heldBack = new Set<string>();
    eachSavedRecord(
      kept ? { ...saved, sessions: undefined } : saved,
      {
        record(kind, key, content, source) {
          if (kind === "folded" && !options.folded) return;
          let known = source && remembered.get(source);
          if (!known) {
            const value = content();
            const at = sessionStart(kind, value);
            known = {
              hash: contentHash(value),
              ...(at === undefined ? {} : { at }),
            };
            if (source) remembered.set(source, known);
          }
          records.set(recordId(kind, key), { kind, key, content, ...known });
        },
        heldBack(kind, key) {
          heldBack.add(recordId(kind, key));
        },
      },
      holds,
    );
    if (!options.folded) {
      const added = readAddedTotals(saved.addedTotals)?.byInstall ?? {};
      for (const [key, totals] of Object.entries(added)) {
        records.set(recordId("folded", key), {
          kind: "folded",
          key,
          hash: contentHash(totals),
          content: () => totals,
        });
      }
    }
    sessions = kept ?? {
      list: saved.sessions,
      records: [...records].filter(([, { kind }]) => kind === "session"),
    };
    return { records, heldBack };
  };
}
