import type { AccountHolds, AccountRecord, Session } from "@playcounter/shared";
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
  type LocalRecord,
  type PlannedChange,
} from "./changes";
import { takeIncoming } from "./incoming";
import { createLocalRecordReader } from "./localRecords";
import {
  applyRecordsToSaved,
  HOLDS_EVERYTHING,
  isKnownRecord,
  NOTED_KINDS,
  recordId,
  recordsFromSaved,
  recordWithoutNotes,
  savedFromRecords,
  TOOL_TIME_KIND,
} from "./records";
import type { SyncStateStore } from "./syncState";

/* Keeps a PC and its account at the same state (docs/accounts-plan.md):
   sends the records that changed, asks for the ones that changed elsewhere,
   and gives a PC that signs in the account's data.

   There is no list of waiting changes to keep in order. What waits is the
   difference between the saved data and what the account is known to have
   (syncState.ts), worked out again on every run. A change that could not be
   sent is simply still a difference the next time.

   What another PC changed goes into the running app (incoming.ts), when the
   run is given one. Without one, or when the app cannot load it, the record
   is marked "behind" and left alone. */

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
  /** The kinds of records this PC heard news of from the account. */
  taken: string[];
  /** Asked for with `takeOutNotes`, and done. */
  notesTakenOut?: true;
};

export type JoinResult =
  /** The account was empty: this PC's library moved in. */
  | ({ kind: "uploaded" } & RunResult)
  /** The account has data: `saved` is what this PC is to save and load. */
  | { kind: "take"; saved: Record<string, unknown> }
  /** The player said no when asked. Nothing was sent and nothing changed. */
  | { kind: "cancelled" }
  | { kind: "failed"; status: SyncStatus };

/** How much a library holds, counted the same way for a PC and an account. */
export type LibrarySummary = {
  sessions: number;
  /** Time of the sessions, and of the ones folded into totals. */
  trackedSeconds: number;
};

/** The app while it runs, for taking what other PCs changed. */
export type RunningApp = {
  /** Resolves when the app can be given new saved data. */
  ready?: () => Promise<void>;
  /** The saved data as the app holds it at this moment. */
  saved: () => Record<string, unknown>;
  /** Loads saved data into the running app. Throws when it cannot. */
  load: (saved: Record<string, unknown>) => void;
  /** Whether a file was already found on this PC (records.ts). */
  foundHere?: (exeName: string) => boolean;
  /** Writes this PC's saved data into a backup file. Called before many
   *  sessions that were deleted elsewhere go here too; when it throws,
   *  nothing is taken. */
  backUp?: () => Promise<unknown>;
};

/** What the player is asked before a sign-in changes anything. */
export type JoinStep =
  /** The account is empty: this PC's library would move in. */
  | { kind: "move"; here: LibrarySummary }
  /** The account has a library: it would replace this PC's. */
  | { kind: "replace"; account: LibrarySummary; here: LibrarySummary };

export type JoinOptions = {
  /** Whether a file was already found on this PC (records.ts). */
  foundHere?: (exeName: string) => boolean;
  /** Absent: nobody is asked. */
  confirm?: (step: JoinStep) => Promise<boolean>;
  /** Changes the server has answered, of all there are to send. */
  onProgress?: (done: number, total: number) => void;
  /** A visit (docs/visit-mode-plan.md): the PC takes the account's library,
   *  also an empty one. What the PC has never goes into the account. */
  visit?: boolean;
};

function summarize(
  records: Iterable<{ kind: string; content?: unknown }>,
): LibrarySummary {
  const summary = { sessions: 0, trackedSeconds: 0 };
  for (const { kind, content } of records) {
    const entry = asRecord<unknown>(content);
    if (kind === "session") {
      summary.sessions += 1;
      summary.trackedSeconds += asNumber(entry.durationSeconds);
    } else if (kind === "folded") {
      summary.trackedSeconds += asNumber(entry.archivedSeconds);
    }
  }
  return summary;
}

/** Other PCs' changes are asked for at most this often, unless told to. */
const PULL_PAUSE_MS = 5 * 60_000;
/** Records that tick while something runs (software time, with every
 *  scan). Their changes go at most this often; a new one goes at once. */
const TICKING_KINDS: ReadonlySet<string> = new Set([TOOL_TIME_KIND]);
/** The kinds that are the player's software time (AccountHolds). */
const SOFTWARE_TIME_KINDS: ReadonlySet<string> = new Set([TOOL_TIME_KIND]);
/** The kinds an account does not hold. The server deletes their records
 *  when the choice is made and takes none (backend, kindsNotHeld). */
const kindsNotHeld = (holds: AccountHolds) =>
  holds.softwareTime ? undefined : SOFTWARE_TIME_KINDS;
const sameChoice = (left: AccountHolds, right: AccountHolds) =>
  left.notes === right.notes && left.softwareTime === right.softwareTime;
const TICKING_PAUSE_MS = 5 * 60_000;
/** This many sessions deleted elsewhere, or more, and the PC writes a
 *  backup file before it takes them (docs/account-merge-plan.md, B2). */
const MANY_SESSIONS = 20;
/** Send, take what changed elsewhere, send what this PC kept of its own in
 *  a record both changed. More than that waits for the next run. */
const ROUNDS = 3;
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
  /** What the account holds, as this PC last heard. Absent: everything. */
  holds?: () => AccountHolds;
  /** The server said what the account holds, with an answer of a sync.
   *  Null: the player has not chosen. */
  onHolds?: (holds: AccountHolds | null) => void;
}) {
  const now = deps.now ?? Date.now;
  const sessionLimit = deps.sessionLimit ?? MAX_STORED_SESSIONS;
  const read = createLocalRecordReader();
  // Asked for where it is used: an answer in the middle of a run can change
  // it, and what is sent or taken after that follows the new choice.
  const holdsNow = () => deps.holds?.() ?? HOLDS_EVERYTHING;
  const heard = (holds: AccountHolds | null) => deps.onHolds?.(holds);

  let confirmed = new Map<string, Confirmed>();
  let cursor = 0;
  let savedCursor = 0;
  let loaded = false;
  /** Changes to `confirmed` not yet written to the store. */
  const unsaved = new Map<string, Confirmed | null>();
  /** The account's content of records, not yet written to the store. */
  const unsavedContents = new Map<string, unknown | null>();
  // The first run after a start asks for changes.
  let lastPullAt = -Infinity;
  let lastTickingAt = -Infinity;
  /** One run at a time. */
  let turn: Promise<unknown> = Promise.resolve();
  /** The next plan is the first since PlayCounter loaded its data: what is
   *  missing then was lost, not removed by the player (changes.ts). */
  let afterStart = true;
  /** That plan found a kind of data gone. Nothing is sent, on this run or a
   *  later one, until this PC takes the account's library or starts again:
   *  a later plan could not tell the loss from the player's doing. */
  let dataMissing = false;

  const note = (id: string, value: Confirmed) => {
    confirmed.set(id, value);
    unsaved.set(id, value);
  };
  /** What a plan learned without asking. A record of a kind the account
   *  no longer holds is forgotten with its content. */
  const settleAll = (settled: ReadonlyMap<string, Confirmed>) => {
    for (const [id, value] of settled) {
      note(id, value);
      if (value.gone) unsavedContents.set(id, null);
    }
  };

  async function persist() {
    if (
      unsaved.size === 0 &&
      unsavedContents.size === 0 &&
      cursor === savedCursor
    ) {
      return;
    }
    const changed = new Map(unsaved);
    unsaved.clear();
    const contents = new Map(unsavedContents);
    unsavedContents.clear();
    await deps.store.save(changed, cursor, contents);
    savedCursor = cursor;
  }

  async function load() {
    const state = await deps.store.load();
    confirmed = state.records;
    cursor = state.cursor;
    savedCursor = cursor;
    unsaved.clear();
    unsavedContents.clear();
    loaded = true;
  }

  /** Asks for what other PCs changed since this PC last asked. Gives each
   *  record to `newer`, and says how far the account's changes were read. */
  async function askForChanges(newer: (record: AccountRecord) => void) {
    let reached = cursor;
    for (;;) {
      const page = await deps.api.pull(reached);
      heard(page.holds);
      for (const record of page.records) newer(record);
      const last = page.records.at(-1);
      if (last) reached = Math.max(reached, last.version);
      if (!page.hasMore || !last) return reached;
    }
  }

  /** Marks records the account has newer: left alone here, not sent. */
  function markBehind(records: Iterable<AccountRecord>) {
    for (const record of records) {
      const id = recordId(record.kind, record.key);
      const known = confirmed.get(id);
      // This PC's own change, on its way back.
      if (known && !known.behind && known.version >= record.version) continue;
      note(id, {
        version: known?.version ?? 0,
        hash: known?.hash ?? "",
        here: known?.here ?? false,
        ...(known?.at === undefined ? {} : { at: known.at }),
        ...(known?.gone ? { gone: true as const } : {}),
        behind: true,
      });
    }
  }

  /**
   * Puts other PCs' changes into the running app (incoming.ts). False when
   * the app could not load them: nothing changed then.
   */
  async function take(
    app: RunningApp,
    incoming: Map<string, AccountRecord>,
    kinds: Set<string>,
  ) {
    // Many sessions go at once: this PC's data goes into a backup file
    // first. Before anything else, so nothing is taken without the file.
    let leaving = 0;
    for (const [id, record] of incoming) {
      const known = confirmed.get(id);
      if (record.kind === "session" && record.deleted && known?.here) {
        leaving += 1;
      }
    }
    if (leaving >= MANY_SESSIONS && app.backUp) {
      try {
        await app.backUp();
      } catch {
        return false;
      }
    }
    // Records this PC marked and the account did not send again: an app
    // this PC stopped ignoring, say. The account's content is remembered.
    const marked: string[] = [];
    for (const [id, known] of confirmed) {
      if (known.behind && !incoming.has(id)) marked.push(id);
    }
    await persist();
    const contents = await deps.store.contents([...incoming.keys(), ...marked]);
    await app.ready?.();

    // From here on nothing waits: the app cannot change in between.
    const holds = holdsNow();
    const fresh = app.saved();
    const { records: local, heldBack } = read(fresh, { folded: false, holds });
    const plan = planChanges({
      local,
      heldBack,
      confirmed,
      sessionLimit,
      notHeld: kindsNotHeld(holds),
    });
    if (plan.suspicious) return false;
    settleAll(plan.settle);

    const records = [...incoming.values()];
    for (const id of marked) {
      const known = confirmed.get(id);
      const content = contents.get(id);
      if (!known?.behind || content === undefined) continue;
      const space = id.indexOf(" ");
      records.push({
        kind: id.slice(0, space),
        key: id.slice(space + 1),
        version: known.version,
        deleted: false,
        content,
      });
    }
    const taken = takeIncoming({
      incoming: records,
      local,
      heldBack,
      confirmed,
      contents,
    });
    const next = applyRecordsToSaved(fresh, taken.apply, {
      foundHere: app.foundHere,
      holds,
    });
    if (next !== fresh) {
      try {
        app.load(next);
      } catch {
        return false;
      }
    }
    const loaded =
      taken.loaded.size > 0
        ? read(app.saved(), { folded: false, holds }).records
        : undefined;
    for (const [id, value] of taken.confirmed) {
      if (!taken.loaded.has(id)) {
        note(id, value);
        continue;
      }
      const held = loaded?.get(id);
      note(
        id,
        held
          ? {
              version: value.version,
              hash: held.hash,
              here: true,
              ...(held.at === undefined ? {} : { at: held.at }),
            }
          : // The app did not keep it. That is this PC's matter.
            { version: value.version, hash: "", here: false },
      );
    }
    for (const [id, content] of taken.contents) {
      unsavedContents.set(id, content);
      kinds.add(id.slice(0, id.indexOf(" ")));
    }
    return true;
  }

  /**
   * Notes went out of the account. A run sends the records this PC holds
   * without them. This does the same for the ones it does not hold (a
   * session folded into its totals), from the account's content as this PC
   * last saw it. A record another PC changed meanwhile is left: it arrives
   * with the next changes.
   */
  async function takeNotesOut(local: ReadonlyMap<string, LocalRecord>) {
    for (const kind of NOTED_KINDS) {
      const planned: PlannedChange[] = [];
      for (const [key, content] of await deps.store.contentsOfKind(kind)) {
        const id = recordId(kind, key);
        const known = confirmed.get(id);
        if (!known || known.gone || known.behind || local.has(id)) continue;
        const stripped = recordWithoutNotes(kind, content);
        if (!stripped) continue;
        planned.push({
          id,
          hash: known.hash,
          change: { kind, key, baseVersion: known.version, content: stripped },
        });
      }
      for (const part of batches(planned, BATCH)) {
        const response = await deps.api.push(
          part.map((change) => change.change),
        );
        heard(response.holds);
        part.forEach((sent, index) => {
          const result = response.results[index];
          const known = confirmed.get(sent.id);
          if (!result || !known || "conflict" in result) return;
          note(sent.id, { ...known, version: result.version });
          unsavedContents.set(
            sent.id,
            "content" in sent.change ? sent.change.content : null,
          );
        });
        cursor = nextCursor(cursor, response.results);
        await persist();
      }
    }
  }

  async function runOnce(
    saved: Record<string, unknown>,
    options: {
      pull?: boolean;
      app?: RunningApp;
      onProgress?: (done: number, total: number) => void;
      takeOutNotes?: boolean;
    },
  ): Promise<RunResult> {
    if (!loaded) await load();
    if (dataMissing) {
      return {
        sent: 0,
        status: { state: "stopped", reason: "data-missing" },
        taken: [],
      };
    }
    const app = options.app;
    let sent = 0;
    const kinds = new Set<string>();
    const tickingDue = now() - lastTickingAt >= TICKING_PAUSE_MS;
    if (tickingDue) lastTickingAt = now();
    let pull = options.pull ?? now() - lastPullAt >= PULL_PAUSE_MS;
    if (app) {
      // What was left behind is settled in this run, or marked again.
      for (const [id, known] of confirmed) {
        if (!known.behind) continue;
        const { behind: _behind, ...rest } = known;
        note(id, rest);
        pull = true;
      }
    }

    let current = saved;
    for (let round = 0; round < ROUNDS; round += 1) {
      const holds = holdsNow();
      const { records, heldBack } = read(current, {
        // Nothing of this PC is in the account yet: its first upload.
        folded: confirmed.size === 0,
        holds,
      });
      const firstSinceStart = afterStart;
      afterStart = false;
      const plan = planChanges({
        local: records,
        heldBack,
        confirmed,
        sessionLimit,
        notHeld: kindsNotHeld(holds),
        afterStart: firstSinceStart,
      });
      settleAll(plan.settle);
      if (plan.suspicious) {
        if (firstSinceStart) dataMissing = true;
        await persist();
        return {
          sent,
          status: { state: "stopped", reason: "data-missing" },
          taken: [...kinds],
        };
      }
      // The folded totals first: if the upload breaks off after the first
      // request, they are in, and they are never sent later.
      const ordered = plan.changes
        .filter(
          ({ change }) =>
            tickingDue ||
            !TICKING_KINDS.has(change.kind) ||
            "deleted" in change ||
            change.baseVersion === 0,
        )
        .sort(
          (left, right) =>
            Number(right.change.kind === "folded") -
            Number(left.change.kind === "folded"),
        );

      /** The account's newest version of what changed elsewhere. */
      const incoming = new Map<string, AccountRecord>();
      const newer = (record: AccountRecord) => {
        const id = recordId(record.kind, record.key);
        const seen = incoming.get(id);
        if (!seen || seen.version <= record.version) incoming.set(id, record);
      };
      let reached = cursor;
      let answered = 0;
      try {
        for (const part of batches(ordered, BATCH)) {
          const response = await deps.api.push(
            part.map((planned) => planned.change),
          );
          heard(response.holds);
          sent += applyResults(confirmed, part, response.results).accepted;
          answered += part.length;
          options.onProgress?.(answered, ordered.length);
          part.forEach((planned, index) => {
            unsaved.set(planned.id, confirmed.get(planned.id) ?? null);
            const result = response.results[index];
            if (!result) return;
            if ("conflict" in result) {
              newer(result.conflict);
            } else {
              unsavedContents.set(
                planned.id,
                "deleted" in planned.change ? null : planned.change.content,
              );
            }
          });
          cursor = nextCursor(cursor, response.results);
          // After every request: an upload that breaks off goes on from here.
          await persist();
        }
        reached = cursor;
        if (pull) {
          reached = await askForChanges(newer);
          lastPullAt = now();
          pull = false;
        }
      } catch (error) {
        await persist();
        return { sent, status: failure(error), taken: [...kinds] };
      }

      // An answer said the account holds something else now: once more,
      // by the new choice, so nothing of the old one stays behind.
      const choiceChanged = !sameChoice(holds, holdsNow());
      if (!app) {
        markBehind(incoming.values());
        cursor = Math.max(cursor, reached);
        if (choiceChanged) continue;
        break;
      }
      const marked = [...confirmed.values()].some((known) => known.behind);
      if (incoming.size === 0 && !marked) {
        cursor = Math.max(cursor, reached);
        if (choiceChanged) {
          current = app.saved();
          continue;
        }
        break;
      }
      if (!(await take(app, incoming, kinds))) {
        // Asked for again the next time: this PC stays where it was.
        markBehind(incoming.values());
        break;
      }
      cursor = Math.max(cursor, reached);
      await persist();
      // What this PC kept of its own in a record both changed is sent now.
      current = app.saved();
    }
    await persist();
    let notesTakenOut = false;
    if (options.takeOutNotes && !holdsNow().notes) {
      try {
        const here = read(app?.saved() ?? current, {
          folded: false,
          holds: holdsNow(),
        }).records;
        await takeNotesOut(here);
        notesTakenOut = true;
      } catch (error) {
        await persist();
        return { sent, status: failure(error), taken: [...kinds] };
      }
    }
    // Not the ones of a kind this version does not know: it could never
    // take them, and "behind" would stay for good.
    let behind = 0;
    for (const [id, known] of confirmed) {
      const space = id.indexOf(" ");
      if (
        known.behind &&
        isKnownRecord(id.slice(0, space), id.slice(space + 1))
      ) {
        behind += 1;
      }
    }
    return {
      sent,
      status:
        behind > 0
          ? { state: "behind", records: behind }
          : { state: "synced", at: now() },
      taken: [...kinds],
      ...(notesTakenOut ? { notesTakenOut: true as const } : {}),
    };
  }

  function inTurn<T>(task: () => Promise<T>): Promise<T> {
    const result = turn.then(task, task);
    turn = result.catch(() => {});
    return result;
  }

  async function takeAccount(
    saved: Record<string, unknown>,
    options: JoinOptions,
  ): Promise<JoinResult> {
    // The newest version of every record, whatever page it came on.
    const newest = new Map<string, AccountRecord>();
    let after = 0;
    for (;;) {
      const page = await deps.api.pull(after);
      heard(page.holds);
      for (const record of page.records) {
        newest.set(recordId(record.kind, record.key), record);
      }
      const last = page.records.at(-1);
      if (last) after = last.version;
      if (!page.hasMore || !last) break;
    }
    if (
      options.confirm &&
      !(await options.confirm({
        kind: "replace",
        account: summarize(
          [...newest.values()].filter((record) => !record.deleted),
        ),
        here: summarize(recordsFromSaved(saved).values()),
      }))
    ) {
      return { kind: "cancelled" };
    }

    const taken = savedFromRecords(
      [...newest.values()]
        .filter((record) => !record.deleted)
        .map(({ kind, key, content }) => ({ kind, key, content })),
      saved,
      { foundHere: options.foundHere, holds: holdsNow() },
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

    // Only now: a no above leaves what this PC knew as it was.
    await deps.store.clear();
    await load();
    // The library this PC loads next is the account's: compared afresh.
    afterStart = true;
    dataMissing = false;
    for (const [id, record] of newest) {
      if (!record.deleted && isKnownRecord(record.kind, record.key)) {
        unsavedContents.set(id, record.content);
      }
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
     * other PCs changed when that is due (`pull: true`: now). With `app`,
     * what they changed goes into the running app.
     */
    run: (
      saved: Record<string, unknown>,
      options: {
        pull?: boolean;
        app?: RunningApp;
        /** Notes went out of the account: take them out of the records
         *  this PC does not hold too. Done when the result says so. */
        takeOutNotes?: boolean;
      } = {},
    ) => inTurn(() => runOnce(saved, options)),

    /**
     * The save took these sessions out of this PC's list and put them into
     * its totals, because storage was full (persistence.ts). They are still
     * sessions in the account, like the ones that left the list of 2,500:
     * this PC no longer holds them, and never deletes them.
     */
    movedToTotals: (sessionIds: readonly number[]) =>
      inTurn(async () => {
        if (!loaded) await load();
        for (const sessionId of sessionIds) {
          const id = recordId("session", String(sessionId));
          const known = confirmed.get(id);
          if (known?.here && !known.gone) note(id, { ...known, here: false });
        }
        await persist();
      }),

    /** Runs `task` while no sync runs, and no sync starts meanwhile: for a
     *  change to the account a sync's answer must not cross. */
    whileIdle: <T>(task: () => Promise<T>) => inTurn(task),

    /**
     * For a PC that just signed in. An empty account takes this PC's
     * library. An account with data gives it: the caller backs up what the
     * PC has, saves `saved` and loads it; the PC's own data is replaced.
     */
    join: (saved: Record<string, unknown>, options: JoinOptions = {}) =>
      inTurn(async (): Promise<JoinResult> => {
        try {
          if (options.visit) {
            return await takeAccount(saved, { ...options, confirm: undefined });
          }
          const account = await deps.api.account();
          if (account.records.version > 0) {
            return await takeAccount(saved, options);
          }
        } catch (error) {
          return { kind: "failed", status: failure(error) };
        }
        if (
          options.confirm &&
          !(await options.confirm({
            kind: "move",
            here: summarize(recordsFromSaved(saved).values()),
          }))
        ) {
          return { kind: "cancelled" };
        }
        await deps.store.clear();
        await load();
        lastPullAt = now();
        return {
          kind: "uploaded",
          ...(await runOnce(saved, {
            pull: false,
            onProgress: options.onProgress,
          })),
        };
      }),

    /** The account's content of every record of one kind, by key, as this
     *  PC last saw it. For what a PC does not keep in its saved data:
     *  another PC's software time. */
    accountContents: (kind: string) =>
      inTurn(async () => {
        if (!loaded) await load();
        await persist();
        return deps.store.contentsOfKind(kind);
      }),

    /** Whether this PC still knows an account: it synced with one and has
     *  not forgotten it. */
    knowsAccount: () =>
      inTurn(async () => {
        if (!loaded) await load();
        return cursor > 0 || confirmed.size > 0;
      }),

    /** Forgets what this PC knows of the account, as after a sign-out. */
    forget: () =>
      inTurn(async () => {
        await deps.store.clear();
        await load();
        afterStart = true;
        dataMissing = false;
      }),
  };
}

export type AccountSync = ReturnType<typeof createAccountSync>;
