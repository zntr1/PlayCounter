import type { Confirmed } from "@playcounter/core/account/changes";
import type {
  SyncState,
  SyncStateStore,
} from "@playcounter/core/account/syncState";
import { visitDatabase } from "@playcounter/core/account/visitFlag";

/* IndexedDB, not localStorage: every write to localStorage is handed to the
   live timer's and the popups' windows as a storage event with the old and
   the new value (persistence.ts, LIVE_STORAGE_KEY). */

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
  const name = visitDatabase(DATABASE);
  let opening: Promise<IDBDatabase> | undefined;
  const database = () =>
    (opening ??= new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(name, VERSION);
      request.onupgradeneeded = () => {
        const existing = request.result.objectStoreNames;
        for (const name of [RECORDS, META, CONTENTS]) {
          if (!existing.contains(name)) request.result.createObjectStore(name);
        }
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => db.close();
        resolve(db);
      };
      request.onerror = () => reject(request.error);
    }).catch((error: unknown) => {
      // Share a pending open, but let a later sync retry a transient failure.
      // The store stays bound to its original database across visit changes.
      opening = undefined;
      throw error;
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
