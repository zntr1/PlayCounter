import type { AccountRecord, Session } from "@playcounter/shared";
import type { ArchivedCounts } from "../counters";
import {
  MAX_STORED_SESSIONS,
  splitStoredSessions,
} from "../sessionPersistence";
import { foldSessionsIntoArchive } from "../store";
import { AccountApiError, type AccountApi } from "./api";
import {
  applyResults,
  batches,
  nextCursor,
  planChanges,
  type Confirmed,
} from "./changes";
import { createLocalRecordReader } from "./localRecords";
import { recordId, savedFromRecords } from "./records";
import type { SyncStateStore } from "./syncState";

/* Keeps a PC and its account at the same state (docs/accounts-plan.md):
   sends the records that changed, asks for the ones that changed elsewhere,
   and gives a PC that signs in the account's data.

   There is no list of waiting changes to keep in order. What waits is the
   difference between the saved data and what the account is known to have
   (syncState.ts), worked out again on every run. A change that could not be
   sent is simply still a difference the next time.

   Not built yet: taking another PC's changes while the app runs. Until then
   a record another PC changed is marked "behind" and left alone. */

export type SyncStatus =
  | { state: "synced"; at: number }
  /** The server was not reached, or could not answer. Changes wait. */
  | { state: "offline" }
  /** A newer PlayCounter has synced with the account. */
  | { state: "update-required"; minAppVersion: string | null }
  /** The server no longer knows this PC's sign-in. */
  | { state: "signed-out" }
  /** The account has newer versions of this many records. */
  | { state: "behind"; records: number }
  | {
      state: "stopped";
      reason: "data-missing" | "account-full" | "record-too-large";
    };

export type RunResult = {
  /** Changes the server took in this run. */
  sent: number;
  status: SyncStatus;
};

export type JoinResult =
  /** The account was empty: this PC's library moved in. */
  | ({ kind: "uploaded" } & RunResult)
  /** The account has data: `saved` is what this PC is to save and load. */
  | { kind: "take"; saved: Record<string, unknown> }
  | { kind: "failed"; status: SyncStatus };

/** Software time and the like are sent at most this often. */
const LIVE_PAUSE_MS = 5 * 60_000;
/** Other PCs' changes are asked for at most this often, unless told to. */
const PULL_PAUSE_MS = 5 * 60_000;
/** The server takes 500 changes and 2 MB a request. Sizes are counted in
 *  characters here, and a character can be three bytes. */
const BATCH = { maxChanges: 500, maxBytes: 600_000 };

const asNumber = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) ? value : 0;
const asRecord = <T>(value: unknown) =>
  (typeof value === "object" && value !== null && !Array.isArray(value)
    ? value
    : {}) as Record<string, T>;

function failure(error: unknown): SyncStatus {
  if (error instanceof AccountApiError) {
    if (error.status === 401) return { state: "signed-out" };
    if (error.status === 426) {
      return {
        state: "update-required",
        minAppVersion: error.minAppVersion ?? null,
      };
    }
    if (error.code === "account-full" || error.code === "record-too-large") {
      return { state: "stopped", reason: error.code };
    }
  }
  return { state: "offline" };
}

export function createAccountSync(deps: {
  api: AccountApi;
  store: SyncStateStore;
  now?: () => number;
  /** How many sessions this PC keeps (sessionPersistence.ts). */
  sessionLimit?: number;
}) {
  const now = deps.now ?? Date.now;
  const sessionLimit = deps.sessionLimit ?? MAX_STORED_SESSIONS;
  const read = createLocalRecordReader();

  let confirmed = new Map<string, Confirmed>();
  let cursor = 0;
  let savedCursor = 0;
  let loaded = false;
  /** Changes to `confirmed` not yet written to the store. */
  const unsaved = new Map<string, Confirmed | null>();
  // The first run after a start sends ticking records and asks for changes.
  let lastLiveAt = -Infinity;
  let lastPullAt = -Infinity;
  /** One run at a time. */
  let turn: Promise<unknown> = Promise.resolve();

  const note = (id: string, value: Confirmed) => {
    confirmed.set(id, value);
    unsaved.set(id, value);
  };

  async function persist() {
    if (unsaved.size === 0 && cursor === savedCursor) return;
    const changed = new Map(unsaved);
    unsaved.clear();
    await deps.store.save(changed, cursor);
    savedCursor = cursor;
  }

  async function load() {
    const state = await deps.store.load();
    confirmed = state.records;
    cursor = state.cursor;
    savedCursor = cursor;
    unsaved.clear();
    loaded = true;
  }

  /** Marks what other PCs changed since this PC last asked. */
  async function askForChanges() {
    for (;;) {
      const page = await deps.api.pull(cursor);
      for (const record of page.records) {
        const id = recordId(record.kind, record.key);
        const known = confirmed.get(id);
        // This PC's own change, on its way back.
        if (known && known.version >= record.version) continue;
        note(id, {
          version: known?.version ?? 0,
          hash: known?.hash ?? "",
          here: known?.here ?? false,
          ...(known?.at === undefined ? {} : { at: known.at }),
          ...(known?.gone ? { gone: true as const } : {}),
          behind: true,
        });
      }
      const last = page.records.at(-1);
      if (last) cursor = Math.max(cursor, last.version);
      if (!page.hasMore || !last) return;
    }
  }

  async function runOnce(
    saved: Record<string, unknown>,
    options: { pull?: boolean },
  ): Promise<RunResult> {
    if (!loaded) await load();
    let sent = 0;
    const includeLive = now() - lastLiveAt >= LIVE_PAUSE_MS;
    const { records, heldBack } = read(saved, {
      // Nothing of this PC is in the account yet: its first upload.
      folded: confirmed.size === 0,
    });
    const plan = planChanges({
      local: records,
      heldBack,
      confirmed,
      sessionLimit,
      includeLive,
    });
    for (const [id, value] of plan.settle) note(id, value);
    if (plan.suspicious) {
      await persist();
      return { sent, status: { state: "stopped", reason: "data-missing" } };
    }
    // The folded totals first: if the upload breaks off after the first
    // request, they are in, and they are never sent later.
    const ordered = [...plan.changes].sort(
      (left, right) =>
        Number(right.change.kind === "folded") -
        Number(left.change.kind === "folded"),
    );
    try {
      for (const part of batches(ordered, BATCH)) {
        const response = await deps.api.push(
          part.map((planned) => planned.change),
        );
        sent += applyResults(confirmed, part, response.results).accepted;
        for (const planned of part) {
          unsaved.set(planned.id, confirmed.get(planned.id) ?? null);
        }
        cursor = nextCursor(cursor, response.results);
        // After every request: an upload that breaks off goes on from here.
        await persist();
      }
      if (includeLive) lastLiveAt = now();
      if (options.pull ?? now() - lastPullAt >= PULL_PAUSE_MS) {
        await askForChanges();
        lastPullAt = now();
      }
    } catch (error) {
      await persist();
      return { sent, status: failure(error) };
    }
    await persist();
    let behind = 0;
    for (const known of confirmed.values()) if (known.behind) behind += 1;
    return {
      sent,
      status:
        behind > 0
          ? { state: "behind", records: behind }
          : { state: "synced", at: now() },
    };
  }

  function inTurn<T>(task: () => Promise<T>): Promise<T> {
    const result = turn.then(task, task);
    turn = result.catch(() => {});
    return result;
  }

  async function takeAccount(
    saved: Record<string, unknown>,
    options: { foundHere?: (exeName: string) => boolean },
  ): Promise<JoinResult> {
    // The newest version of every record, whatever page it came on.
    const newest = new Map<string, AccountRecord>();
    let after = 0;
    for (;;) {
      const page = await deps.api.pull(after);
      for (const record of page.records) {
        newest.set(recordId(record.kind, record.key), record);
      }
      const last = page.records.at(-1);
      if (last) after = last.version;
      if (!page.hasMore || !last) break;
    }

    const taken = savedFromRecords(
      [...newest.values()]
        .filter((record) => !record.deleted)
        .map(({ kind, key, content }) => ({ kind, key, content })),
      saved,
      options,
    );
    // The account keeps every session, a PC the newest ones: the rest is
    // folded into this PC's totals, as the app does with its own.
    const { kept, removed } = splitStoredSessions(
      (Array.isArray(taken.sessions) ? taken.sessions : []) as Session[],
      sessionLimit,
    );
    taken.sessions = kept;
    if (removed.length > 0) {
      Object.assign(
        taken,
        foldSessionsIntoArchive(
          asNumber(taken.archivedSeconds),
          asRecord<number>(taken.archivedGameSeconds),
          removed,
          asRecord<number>(taken.archivedPlaythroughSeconds),
          asRecord<number>(taken.archivedConsoleSeconds),
          asRecord(taken.archivedCounts) as ArchivedCounts,
        ),
      );
    }

    for (const [id, record] of newest) {
      note(
        id,
        record.deleted
          ? { version: record.version, hash: "", here: false, gone: true }
          : // Compared with what the app makes of it at the next run.
            { version: record.version, hash: "", here: true, adopt: true },
      );
    }
    cursor = after;
    await persist();
    return { kind: "take", saved: taken };
  }

  return {
    /** Reads what this PC knows of its account. Done by the first run too. */
    load: () => inTurn(load),

    /**
     * Sends what changed since the account last had it, and asks for what
     * other PCs changed when that is due (`pull: true`: now).
     */
    run: (saved: Record<string, unknown>, options: { pull?: boolean } = {}) =>
      inTurn(() => runOnce(saved, options)),

    /**
     * For a PC that just signed in. An empty account takes this PC's
     * library. An account with data gives it: the caller backs up what the
     * PC has, saves `saved` and loads it; the PC's own data is replaced.
     */
    join: (
      saved: Record<string, unknown>,
      options: { foundHere?: (exeName: string) => boolean } = {},
    ) =>
      inTurn(async (): Promise<JoinResult> => {
        await deps.store.clear();
        await load();
        try {
          const account = await deps.api.account();
          if (account.records.version > 0) {
            return await takeAccount(saved, options);
          }
        } catch (error) {
          return { kind: "failed", status: failure(error) };
        }
        lastPullAt = now();
        return { kind: "uploaded", ...(await runOnce(saved, { pull: false })) };
      }),

    /** Forgets what this PC knows of the account, as after a sign-out. */
    forget: () =>
      inTurn(async () => {
        await deps.store.clear();
        await load();
      }),
  };
}

export type AccountSync = ReturnType<typeof createAccountSync>;
