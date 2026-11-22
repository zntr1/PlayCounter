import type { Confirmed } from "./changes";

/* What this PC knows of its account, kept between starts: per record the
   version and a mark of its content, and how far this PC has asked. It is
   what makes "only changes travel" survive a restart: a change that could
   not be sent is the difference between this and the saved data.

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
  /** Writes the records that changed (null removes one) and the cursor. */
  save(
    changed: ReadonlyMap<string, Confirmed | null>,
    cursor: number,
  ): Promise<void>;
  /** Forgets everything, as after a sign-out. */
  clear(): Promise<void>;
}

/** For tests. */
export function memorySyncState(): SyncStateStore {
  let cursor = 0;
  const records = new Map<string, Confirmed>();
  return {
    async load() {
      return { cursor, records: new Map(records) };
    },
    async save(changed, nextCursor) {
      for (const [id, value] of changed) {
        if (value === null) records.delete(id);
        else records.set(id, { ...value });
      }
      cursor = nextCursor;
    },
    async clear() {
      records.clear();
      cursor = 0;
    },
  };
}

const DATABASE = "playcounter-account";
const VERSION = 1;
const RECORDS = "records";
const META = "meta";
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
      const request = indexedDB.open(DATABASE, VERSION);
      request.onupgradeneeded = () => {
        request.result.createObjectStore(RECORDS);
        request.result.createObjectStore(META);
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
    async save(changed, nextCursor) {
      const transaction = (await database()).transaction(
        [RECORDS, META],
        "readwrite",
      );
      const records = transaction.objectStore(RECORDS);
      for (const [id, value] of changed) {
        if (value === null) records.delete(id);
        else records.put(value, id);
      }
      transaction.objectStore(META).put(nextCursor, CURSOR);
      await done(transaction);
    },
    async clear() {
      const transaction = (await database()).transaction(
        [RECORDS, META],
        "readwrite",
      );
      transaction.objectStore(RECORDS).clear();
      transaction.objectStore(META).clear();
      await done(transaction);
    },
  };
}
