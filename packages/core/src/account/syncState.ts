import type { Confirmed } from "./changes";

/* What this PC knows of its account, kept between starts: per record the
   version and a mark of its content, and how far this PC has asked. It is
   what makes "only changes travel" survive a restart: a change that could
   not be sent is the difference between this and the saved data.

   And the account's content of each record, as this PC last saw it. When
   this PC and another both changed a record, it tells which fields this PC
   changed (merge.ts). Read only then, record by record: it is about as
   large as the account and is never held in memory as a whole. */

export type SyncState = {
  /** The account's version up to which this PC has seen every change. */
  cursor: number;
  records: Map<string, Confirmed>;
};

export interface SyncStateStore {
  load(): Promise<SyncState>;
  /** Writes the records that changed (null removes one), the cursor, and
   *  the account's content of records (null forgets one). */
  save(
    changed: ReadonlyMap<string, Confirmed | null>,
    cursor: number,
    contents?: ReadonlyMap<string, unknown | null>,
  ): Promise<void>;
  /** The account's content of these records, as this PC last saw it. */
  contents(ids: readonly string[]): Promise<Map<string, unknown>>;
  /** The same for every record of one kind, by the record's key. */
  contentsOfKind(kind: string): Promise<Map<string, unknown>>;
  /** Forgets everything, as after a sign-out. */
  clear(): Promise<void>;
}

/** For tests. */
export function memorySyncState(): SyncStateStore {
  let cursor = 0;
  const records = new Map<string, Confirmed>();
  // As text, the way a database keeps a copy.
  const contents = new Map<string, string>();
  return {
    async load() {
      return { cursor, records: new Map(records) };
    },
    async save(changed, nextCursor, changedContents) {
      for (const [id, value] of changed) {
        if (value === null) records.delete(id);
        else records.set(id, { ...value });
      }
      for (const [id, content] of changedContents ?? []) {
        if (content === null || content === undefined) contents.delete(id);
        else contents.set(id, JSON.stringify(content));
      }
      cursor = nextCursor;
    },
    async contents(ids) {
      const found = new Map<string, unknown>();
      for (const id of ids) {
        const text = contents.get(id);
        if (text !== undefined) found.set(id, JSON.parse(text));
      }
      return found;
    },
    async contentsOfKind(kind) {
      const found = new Map<string, unknown>();
      for (const [id, text] of contents) {
        if (id.startsWith(`${kind} `)) {
          found.set(id.slice(kind.length + 1), JSON.parse(text));
        }
      }
      return found;
    },
    async clear() {
      records.clear();
      contents.clear();
      cursor = 0;
    },
  };
}
