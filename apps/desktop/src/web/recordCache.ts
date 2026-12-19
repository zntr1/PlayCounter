import type { AccountHolds, AccountRecord } from "@playcounter/shared";
import {
  recordId,
  type AccountRecordValue,
} from "@playcounter/core/account/records";
import { webOwner, storedOwner } from "./webAccount";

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
  copyAt: string | null;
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

export async function keptRecords(owner = webOwner()): Promise<Kept> {
  const db = await open();
  try {
    const transaction = db.transaction([RECORDS, META], "readonly");
    const [records, version, holds, storedOwner, copyAt] = await Promise.all([
      read(transaction.objectStore(RECORDS).getAll() as IDBRequest<Stored[]>),
      read(transaction.objectStore(META).get("version")),
      read(transaction.objectStore(META).get("holds")),
      read(transaction.objectStore(META).get("owner")),
      read(transaction.objectStore(META).get("copyAt")),
    ]);
    if (!owner || storedOwner !== owner || owner !== webOwner()) {
      return { records: [], version: 0, holds: null, copyAt: null };
    }
    return {
      copyAt: typeof copyAt === "string" ? copyAt : null,
      records: records.map(({ kind, key, content }) => ({
        kind,
        key,
        content,
      })),
      version: typeof version === "number" ? version : 0,
      holds: (holds as AccountHolds | undefined) ?? null,
    };
  } finally {
    db.close();
  }
}

/** Takes what the account sent after the kept version: changed records in,
 *  deleted ones out. A null result means another tab has moved on. */
export async function keepRecords(
  owner: string,
  changes: AccountRecord[],
  version: number,
  holds: AccountHolds | null,
): Promise<string | null> {
  const db = await open();
  try {
    const transaction = db.transaction([RECORDS, META], "readwrite");
    const complete = done(transaction);
    const records = transaction.objectStore(RECORDS);
    const meta = transaction.objectStore(META);
    // Compare inside the same transaction. An older response from a
    // second tab must neither regress the cursor nor replace a new login.
    const storedOwner = meta.get("owner");
    const cursor = meta.get("version");
    let copyAt: string | null = null;
    cursor.onsuccess = () => {
      if (webOwner() !== owner) return;
      if (storedOwner.result !== owner) records.clear();
      else if (cursor.result > version) return;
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
      meta.put(owner, "owner");
      meta.put(version, "version");
      meta.put(holds, "holds");
      copyAt = new Date().toISOString();
      meta.put(copyAt, "copyAt");
    };
    await complete;
    return copyAt;
  } finally {
    db.close();
  }
}

/** Remove unowned legacy records and any copy except the current sign-in.
 * A late clean-up can never erase a new player's first pull. */
export async function forgetRecords() {
  const db = await open();
  try {
    const transaction = db.transaction([RECORDS, META], "readwrite");
    const complete = done(transaction);
    const meta = transaction.objectStore(META);
    const owner = meta.get("owner");
    owner.onsuccess = () => {
      if (owner.result && owner.result === storedOwner()) return;
      transaction.objectStore(RECORDS).clear();
      meta.clear();
    };
    await complete;
  } finally {
    db.close();
  }
}
