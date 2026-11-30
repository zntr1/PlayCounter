import type { Confirmed } from "./changes";
import { visitDatabase } from "./visitFlag";

/* What this PC knows of its account, kept between starts: per record the
   version and a mark of its content, and how far this PC has asked. It is
   what makes "only changes travel" survive a restart: a change that could
   not be sent is the difference between this and the saved data.

   And the account's content of each record, as this PC last saw it. When
   this PC and another both changed a record, it tells which fields this PC
   changed (merge.ts). Read only then, record by record: it is about as
   large as the account and is never held in memory as a whole.

   IndexedDB, not localStorage: every write to localStorage is handed to the
   live timer's and the popups' windows as a storage event with the old and
   the new value (persistence.ts, LIVE_STORAGE_KEY). */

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

const DATABASE = "playcounter-account";
const VERSION = 2;
const RECORDS = "records";
const META = "meta";
/** Since version 2. */
const CONTENTS = "contents";
const CURSOR = "cursor";

function done(transaction: IDBTransaction) {
  return new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}

/** "Reset local data" clears all webview storage, this database included. */
export function indexedDbSyncState(): SyncStateStore {
  let opening: Promise<IDBDatabase> | undefined;
  const database = () =>
    (opening ??= new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(visitDatabase(DATABASE), VERSION);
      request.onupgradeneeded = () => {
        const existing = request.result.objectStoreNames;
        for (const name of [RECORDS, META, CONTENTS]) {
          if (!existing.contains(name)) request.result.createObjectStore(name);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    }));

  return {
    async load() {
      const transaction = (await database()).transaction(
        [RECORDS, META],
        "readonly",
      );
      const state: SyncState = { cursor: 0, records: new Map() };
      const cursor = transaction.objectStore(META).get(CURSOR);
      cursor.onsuccess = () => {
        if (typeof cursor.result === "number") state.cursor = cursor.result;
      };
      const walk = transaction.objectStore(RECORDS).openCursor();
      walk.onsuccess = () => {
        const at = walk.result;
        if (!at) return;
        state.records.set(String(at.key), at.value as Confirmed);
        at.continue();
      };
      await done(transaction);
      return state;
    },
    async save(changed, nextCursor, changedContents) {
      const transaction = (await database()).transaction(
        [RECORDS, META, CONTENTS],
        "readwrite",
      );
      const records = transaction.objectStore(RECORDS);
      for (const [id, value] of changed) {
        if (value === null) records.delete(id);
        else records.put(value, id);
      }
      const contents = transaction.objectStore(CONTENTS);
      for (const [id, content] of changedContents ?? []) {
        if (content === null || content === undefined) contents.delete(id);
        else contents.put(content, id);
      }
      transaction.objectStore(META).put(nextCursor, CURSOR);
      await done(transaction);
    },
    async contents(ids) {
      const found = new Map<string, unknown>();
      if (ids.length === 0) return found;
      const transaction = (await database()).transaction(CONTENTS, "readonly");
      const contents = transaction.objectStore(CONTENTS);
      for (const id of ids) {
        const request = contents.get(id);
        request.onsuccess = () => {
          if (request.result !== undefined) found.set(id, request.result);
        };
      }
      await done(transaction);
      return found;
    },
    async contentsOfKind(kind) {
      const found = new Map<string, unknown>();
      const transaction = (await database()).transaction(CONTENTS, "readonly");
      // Ids are "<kind> <key>": every id that starts with the kind.
      const walk = transaction
        .objectStore(CONTENTS)
        .openCursor(IDBKeyRange.bound(`${kind} `, `${kind} \uffff`));
      walk.onsuccess = () => {
        const at = walk.result;
        if (!at) return;
        found.set(String(at.key).slice(kind.length + 1), at.value);
        at.continue();
      };
      await done(transaction);
      return found;
    },
    async clear() {
      const transaction = (await database()).transaction(
        [RECORDS, META, CONTENTS],
        "readwrite",
      );
      transaction.objectStore(RECORDS).clear();
      transaction.objectStore(META).clear();
      transaction.objectStore(CONTENTS).clear();
      await done(transaction);
    },
  };
}
