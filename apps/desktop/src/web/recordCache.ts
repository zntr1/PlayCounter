import type { AccountHolds, AccountRecord } from "@playcounter/shared";
import { recordId, type AccountRecordValue } from "@playcounter/core/account/records";

/* The account's records as this browser last had them, so the library shows
 * at once and only what changed is asked for (docs/web-library-plan.md). */

const DB_NAME = "playcounter-web";
const RECORDS = "records";
const META = "meta";

type Stored = AccountRecordValue & { id: string };
export type Kept = {
  records: AccountRecordValue[];
  /** The account's version this copy has; 0 for none. */
  version: number;
  holds: AccountHolds | null;
};

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(RECORDS, { keyPath: "id" });
      request.result.createObjectStore(META);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function done(transaction: IDBTransaction) {
  return new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}

function read<T>(request: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function keptRecords(): Promise<Kept> {
  const db = await open();
  try {
    const transaction = db.transaction([RECORDS, META], "readonly");
    const [records, version, holds] = await Promise.all([
      read(transaction.objectStore(RECORDS).getAll() as IDBRequest<Stored[]>),
      read(transaction.objectStore(META).get("version")),
      read(transaction.objectStore(META).get("holds")),
    ]);
    return {
      records: records.map(({ kind, key, content }) => ({ kind, key, content })),
      version: typeof version === "number" ? version : 0,
      holds: (holds as AccountHolds | undefined) ?? null,
    };
  } finally {
    db.close();
  }
}

/** Takes what the account sent after the kept version: changed records in,
 *  deleted ones out. */
export async function keepRecords(
  changes: AccountRecord[],
  version: number,
  holds: AccountHolds | null,
) {
  const db = await open();
  try {
    const transaction = db.transaction([RECORDS, META], "readwrite");
    const records = transaction.objectStore(RECORDS);
    for (const change of changes) {
      const id = recordId(change.kind, change.key);
      if (change.deleted) records.delete(id);
      else
        records.put({
          id,
          kind: change.kind,
          key: change.key,
          content: change.content,
        } satisfies Stored);
    }
    transaction.objectStore(META).put(version, "version");
    transaction.objectStore(META).put(holds, "holds");
    await done(transaction);
  } finally {
    db.close();
  }
}

export async function forgetRecords() {
  const db = await open();
  try {
    const transaction = db.transaction([RECORDS, META], "readwrite");
    transaction.objectStore(RECORDS).clear();
    transaction.objectStore(META).clear();
    await done(transaction);
  } finally {
    db.close();
  }
}
