import type { AccountHolds, AccountRecord, Session } from "@playcounter/shared";
import type { ArchivedCounts } from "../counters";
import {
  MAX_STORED_SESSIONS,
  splitStoredSessions,
} from "../sessionPersistence";
import { foldSessionsIntoArchive, readPhoneArchive } from "../sessionArchive";
import { addLibrary, type Added, type AddReport } from "./addLibrary";
import { leaveOutGames } from "./addPreview";
import { AccountApiError, type AccountApi } from "./api";
import {
  applyResults,
  batches,
  nextCursor,
  planChanges,
  sendable,
  type Confirmed,
  type LeftOut,
  type LocalRecord,
  type PlannedChange,
} from "./changes";
import { contentHash } from "./hash";
import { takeIncoming } from "./incoming";
import { createLocalRecordReader, sessionStart } from "./localRecords";
import {
  applyRecordsToSaved,
  eachSavedRecord,
  HOLDS_EVERYTHING,
  isKnownRecord,
  NOTED_KINDS,
  recordId,
  recordsFromSaved,
  recordWithoutNotes,
  savedFromRecords,
  TOOL_TIME_KIND,
  withoutCopiedToolTime,
} from "./records";
import type { SyncStateStore } from "./syncState";
import { OWN_TIER_LIST_KIND } from "../ownTierList";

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
  /** `leftOut`: records the server cannot store (too large, a NUL
   *  character). They stay on this PC; everything else is in the account. */
  | { state: "synced"; at: number; leftOut?: readonly LeftOut[] }
  /** The server was not reached, or could not answer. Changes wait. */
  | { state: "offline" }
  /** A newer PlayCounter has synced with the account. */
  | { state: "update-required"; minAppVersion: string | null }
  /** The server no longer knows this PC's sign-in. */
  | { state: "signed-out" }
  /** The account has newer versions of this many records. */
  | { state: "behind"; records: number; leftOut?: readonly LeftOut[] }
  | {
      state: "stopped";
      /** "not-saved": the app cannot save its changes on this PC, so it does
       *  not sync them either. Set by the app, never by a run. */
      reason: "data-missing" | "account-full" | "record-too-large" | "not-saved";
    };

export type RunResult = {
  /** Changes the server took in this run. */
  sent: number;
  status: SyncStatus;
  /** The kinds of records this PC heard news of from the account. */
  taken: string[];
  /** Asked for with `takeOutNotes`, and done. */
  notesTakenOut?: true;
  /** The server's data had been set back to an earlier state, and this PC
   *  brought its account forward again (docs/account-merge-plan.md, B7). */
  broughtForward?: true;
};

export type JoinResult =
  /** The account was empty: this PC's library moved in. */
  | ({ kind: "uploaded" } & RunResult)
  /** The account has data: `saved` is what this PC is to save and load. */
  | { kind: "take"; saved: Record<string, unknown> }
  /** The account has data and this PC's library was added to it: `saved`
   *  is the joined library, for this PC to save and load. All of it is in
   *  the account. `backupPath`: where this PC's data was saved first. */
  | {
      kind: "added";
      saved: Record<string, unknown>;
      sent: number;
      backupPath: string | null;
      /** The joined library once more, with what this PC got since it was
       *  asked: the question can stay open for minutes, and the upload
       *  takes its time. `now` is what the app holds at this moment. What
       *  it has more than `saved` is not in the account yet: the first sync
       *  after the start sends it. */
      finish: (now: Record<string, unknown>) => Record<string, unknown>;
    }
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
  | { kind: "replace"; account: LibrarySummary; here: LibrarySummary }
  /** The account has a library and this PC has one: this PC's would be
   *  added (docs/account-merge-plan.md). `there` is the account's library
   *  and `joined` what it would be afterwards, both as saved data, and
   *  `report` says what was taken: the window counts from these, so it
   *  cannot promise something else. */
  | {
      kind: "add";
      account: LibrarySummary;
      here: LibrarySummary;
      there: Record<string, unknown>;
      joined: Record<string, unknown>;
      report: AddReport;
    };

export type JoinOptions = {
  /** Whether a file was already found on this PC (records.ts). */
  foundHere?: (exeName: string) => boolean;
  /** Absent: nobody is asked. To "add" there is a second yes, "replace":
   *  use only the account's library, and add nothing of this PC; and a yes
   *  that leaves games out (`leaveOut`: the window's row keys,
   *  addPreview.ts). */
  confirm?: (
    step: JoinStep,
  ) => Promise<boolean | "replace" | { leaveOut: ReadonlySet<string> }>;
  /** Changes the server has answered, of all there are to send. */
  onProgress?: (done: number, total: number) => void;
  /** A visit (docs/visit-mode-plan.md): the PC takes the account's library,
   *  also an empty one. What the PC has never goes into the account. */
  visit?: boolean;
  /** A PC that has a library of its own adds it to an account that has
   *  one. Without this the account's library replaces the PC's: for a PC
   *  that fell behind, or whose data is gone. */
  add?: boolean;
  /** This PC last tracked for the same account. Keep its offline software
   *  time even when the player takes only the account's game library. */
  sameAccount?: boolean;
  /** Writes this PC's saved data into a backup file and gives its path.
   *  Called after the yes and before this PC's library is added; when it
   *  throws, nothing is added. */
  backUp?: () => Promise<string | null>;
  /** The install id this PC had until this sign-in: a PC of the account
   *  uses it, so the server gave this PC another, which the saved data
   *  already carries (docs/account-merge-plan.md, B5). This PC was set up
   *  from that PC's backup: software time the account holds under the
   *  former id is that PC's count and leaves this PC's, and this PC's
   *  folded totals are not added. */
  formerInstall?: string;
};

/** The kinds that make saved data a library of its own: what the player
 *  played, added, imported or decided. Apps a scan found, covers and
 *  software time alone do not. */
const LIBRARY_KINDS: ReadonlySet<string> = new Set([
  "session",
  "library",
  "import",
  "journal",
  "shelf",
  OWN_TIER_LIST_KIND,
  "adjustment",
  "emulator-game",
  "folded",
]);

function hasLibrary(saved: Record<string, unknown>) {
  let found = false;
  eachSavedRecord(saved, {
    record(kind) {
      if (LIBRARY_KINDS.has(kind)) found = true;
    },
  });
  return found;
}

/** The order changes of an added library go in. The totals first: if the
 *  upload breaks off after the first request, they are in, and they are
 *  never sent later. Then the launcher games: one that says "PlayCounter
 *  had this much at the read" is harmless without the sessions it means,
 *  and the sessions without it would count twice on the other PCs. */
const addRank = (kind: string) =>
  kind === "folded" ? 0 : kind === "import" ? 1 : 2;

/**
 * The account keeps every session, a PC the newest ones: the rest is folded
 * into the PC's totals, as the app does with its own. Changes `saved`, and
 * gives the sessions that left the list.
 */
export function keepNewestSessions(
  saved: Record<string, unknown>,
  limit = MAX_STORED_SESSIONS,
) {
  const { kept, removed } = splitStoredSessions(
    (Array.isArray(saved.sessions) ? saved.sessions : []) as Session[],
    limit,
  );
  saved.sessions = kept;
  if (removed.length > 0) {
    Object.assign(
      saved,
      foldSessionsIntoArchive(
        asNumber(saved.archivedSeconds),
        asRecord<number>(saved.archivedGameSeconds),
        removed,
        asRecord<number>(saved.archivedPlaythroughSeconds),
        asRecord<number>(saved.archivedConsoleSeconds),
        asRecord(saved.archivedCounts) as ArchivedCounts,
        readPhoneArchive(saved.archivedPhoneGames),
      ),
    );
  }
  return removed;
}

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

/** An answer's version is below the highest one this PC was ever told: the
 *  server's data went back to an earlier state (a restored backup). */
class AccountWentBack extends Error {}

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
  /** The highest version of the account this PC was ever told. Versions
   *  only go up, so an answer below it means the account went back. */
  let highest = 0;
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
    highest = Math.max(highest, value.version);
  };
  /** An answer of the server: is the account still where this PC knew it? */
  const told = (version: number) => {
    if (version < highest) throw new AccountWentBack();
    highest = version;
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
    // All mutations run inTurn. Keep the entire batch pending until the
    // transaction commits, so a failed write cannot leave a cursor alone.
    await deps.store.save(new Map(unsaved), cursor, new Map(unsavedContents));
    unsaved.clear();
    unsavedContents.clear();
    savedCursor = cursor;
  }

  async function load() {
    const state = await deps.store.load();
    confirmed = state.records;
    cursor = state.cursor;
    savedCursor = cursor;
    highest = cursor;
    for (const known of confirmed.values()) {
      highest = Math.max(highest, known.version);
    }
    unsaved.clear();
    unsavedContents.clear();
    loaded = true;
  }

  /** Everything the account holds now: the newest version of every record,
   *  whatever page it came on, and how far that reads. */
  async function readAccount() {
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
      if (!page.hasMore || !last) return { newest, after };
    }
  }

  /** Asks for what other PCs changed since this PC last asked. Gives each
   *  record to `newer`, and says how far the account's changes were read. */
  async function askForChanges(newer: (record: AccountRecord) => void) {
    let reached = cursor;
    for (;;) {
      const page = await deps.api.pull(reached);
      told(page.version);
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
      installUuid:
        typeof fresh.installUuid === "string" ? fresh.installUuid : null,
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

  /** A small request can yield many large conflicts. Only the explicit
   * split refusal guarantees that nothing was stored. Yield each successful
   * part before sending the next, so a later failure keeps earlier progress. */
  async function* pushBatches(changes: readonly PlannedChange[]) {
    for (const batch of batches(changes, BATCH)) {
      let size = batch.length;
      for (let start = 0; start < batch.length; ) {
        const part = batch.slice(start, start + size);
        let response;
        try {
          response = await deps.api.push(part.map(({ change }) => change));
        } catch (error) {
          if (
            !(error instanceof AccountApiError) ||
            error.status !== 413 ||
            error.code !== "split-push" ||
            part.length === 1
          )
            throw error;
          size = Math.floor(part.length / 2);
          continue;
        }
        yield { part, response };
        start += part.length;
      }
    }
  }

  /**
   * Sends changes in requests the server takes, and notes each answer.
   * After every request what this PC knows is written down: an upload that
   * breaks off goes on from there. Throws when a request fails.
   */
  async function send(
    changes: readonly PlannedChange[],
    on: {
      accepted: (count: number) => void;
      progress?: (done: number, total: number) => void;
      /** The account has a newer version of a record that was sent. */
      conflict?: (record: AccountRecord) => void;
    },
  ) {
    let answered = 0;
    for await (const { part, response } of pushBatches(changes)) {
      // Before anything of the answer is noted: what this PC knew stays as
      // it was when the account went back.
      told(response.version);
      heard(response.holds);
      on.accepted(applyResults(confirmed, part, response.results).accepted);
      answered += part.length;
      on.progress?.(answered, changes.length);
      part.forEach((planned, index) => {
        unsaved.set(planned.id, confirmed.get(planned.id) ?? null);
        const result = response.results[index];
        if (!result) return;
        if ("conflict" in result) {
          on.conflict?.(result.conflict);
        } else {
          unsavedContents.set(
            planned.id,
            "deleted" in planned.change ? null : planned.change.content,
          );
        }
      });
      cursor = nextCursor(cursor, response.results);
      await persist();
    }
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
      for await (const { part, response } of pushBatches(planned)) {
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

  /**
   * The server's data went back to an earlier state (docs/
   * account-merge-plan.md, B7): a database restored from a backup. Every PC
   * knows more than the account then. This PC brings the account forward
   * to what it knew, and nothing changes on the PC:
   *
   * - a record it holds is compared with the account's at its next plan,
   *   and sent when it differs or is missing there;
   * - a record it knew in the account without holding it (a session folded
   *   into its totals, an app it ignores) is sent again from what it
   *   remembers of the account;
   * - a record it knew as deleted, or has deleted since, is deleted again;
   * - a record the account has newer than this PC knew is another PC's
   *   news from after the account went back: taken by the usual rules.
   *
   * What is sent here is in the account before anything this PC knows is
   * replaced: when the connection breaks, the next run does it all again.
   */
  async function bringForward(saved: Record<string, unknown>) {
    const { newest, after } = await readAccount();
    const knew = confirmed;
    const local = read(saved, { folded: false, holds: holdsNow() }).records;
    /** Known in the account, and not compared with what this PC holds. */
    const notCompared = (id: string, known: Confirmed) =>
      !known.gone &&
      !local.has(id) &&
      (!known.here || id.startsWith("folded "));
    await persist();
    const remembered = await deps.store.contents(
      [...knew].flatMap(([id, known]) => (notCompared(id, known) ? [id] : [])),
    );

    const next = new Map<string, Confirmed>();
    const contents = new Map<string, unknown>();
    const again: PlannedChange[] = [];
    /** Before the oldest record that is news to this PC. */
    let newsAfter = after;
    const startOf = (record: AccountRecord) => {
      const at = record.deleted
        ? undefined
        : sessionStart(record.kind, record.content);
      return at === undefined ? {} : { at };
    };
    for (const [id, record] of newest) {
      const { kind, key, version } = record;
      const known = knew.get(id);
      const live = !record.deleted && record.content !== undefined;
      if (!isKnownRecord(kind, key)) {
        // A newer PlayCounter's record: left alone, as always.
        next.set(
          id,
          live
            ? { version, hash: "", here: false }
            : { version, hash: "", here: false, gone: true },
        );
        continue;
      }
      if (live) contents.set(id, record.content);
      const mine = local.get(id);
      const theirHash = live ? contentHash(record.content) : "";
      if (live && mine?.hash === theirHash) {
        // The same on both sides, whoever wrote it.
        next.set(id, {
          version,
          hash: theirHash,
          here: true,
          ...startOf(record),
        });
        continue;
      }
      if (!known || version > known.version) {
        // Written after the account went back, by another PC: news. This
        // PC keeps what it knew of the record, and asks from before it.
        if (known) next.set(id, known);
        newsAfter = Math.min(newsAfter, version - 1);
        continue;
      }
      // From here on this PC knows the record as the account has it, or
      // newer.
      if (notCompared(id, known)) {
        const kept = remembered.get(id);
        if (kept !== undefined && (!live || contentHash(kept) !== theirHash)) {
          again.push({
            id,
            hash: "",
            change: { kind, key, baseVersion: version, content: kept },
          });
        }
        next.set(id, {
          version,
          hash: "",
          here: known.here,
          ...(known.at === undefined ? startOf(record) : { at: known.at }),
        });
        continue;
      }
      next.set(
        id,
        live
          ? // Held here, or deleted here since: the next plan sends this
            // PC's record on top of it, or the delete.
            { version, hash: theirHash, here: true, ...startOf(record) }
          : // Deleted in the account as it is now, and here it is back (or
            // was never gone): the next plan sends it again.
            { version, hash: "", here: false, gone: true },
      );
    }
    // What this PC knew in the account without holding it, and the account
    // no longer has at all.
    for (const [id, kept] of remembered) {
      if (newest.has(id)) continue;
      const space = id.indexOf(" ");
      const kind = id.slice(0, space);
      const key = id.slice(space + 1);
      if (!isKnownRecord(kind, key)) continue;
      again.push({
        id,
        hash: "",
        change: { kind, key, baseVersion: 0, content: kept },
      });
    }

    // Sent before anything this PC knows is replaced, and noted only then.
    const versions = new Map<string, number>();
    for await (const { part, response } of pushBatches(sendable(again).fits)) {
      heard(response.holds);
      part.forEach((planned, index) => {
        const result = response.results[index];
        if (result && !("conflict" in result)) {
          versions.set(planned.id, result.version);
        }
      });
    }

    await deps.store.clear();
    await load();
    for (const [id, value] of next) note(id, value);
    for (const [id, content] of contents) unsavedContents.set(id, content);
    for (const [id, version] of versions) {
      const known = knew.get(id);
      const kept = remembered.get(id);
      const at = sessionStart(id.slice(0, id.indexOf(" ")), kept);
      note(id, {
        version,
        hash: "",
        here: known?.here ?? false,
        ...(at === undefined ? {} : { at }),
      });
      unsavedContents.set(id, kept);
    }
    cursor = newsAfter;
    await persist();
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
    /** The account had gone back, and this run brought it forward. */
    let broughtForward = false;
    /** What the last plan held that the server cannot store. */
    let leftOut: LeftOut[] = [];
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
      // A record the server would refuse stays here: one of them refuses
      // the whole request, every time.
      const checked = sendable(plan.changes);
      leftOut = checked.leftOut;
      // The folded totals first: if the upload breaks off after the first
      // request, they are in, and they are never sent later.
      const ordered = checked.fits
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
      try {
        await send(ordered, {
          accepted: (count) => {
            sent += count;
          },
          progress: options.onProgress,
          conflict: newer,
        });
        reached = cursor;
        if (pull) {
          reached = await askForChanges(newer);
          lastPullAt = now();
          pull = false;
        }
      } catch (error) {
        if (error instanceof AccountWentBack && !broughtForward) {
          try {
            await bringForward(app?.saved() ?? current);
          } catch (again) {
            // Nothing this PC knew was replaced: the next run notices it
            // again and does it all.
            return { sent, status: failure(again), taken: [...kinds] };
          }
          broughtForward = true;
          // Once more, from what the account holds now.
          if (app) current = app.saved();
          pull = true;
          round -= 1;
          continue;
        }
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
    const named = leftOut.length > 0 ? { leftOut } : {};
    return {
      sent,
      status:
        behind > 0
          ? { state: "behind", records: behind, ...named }
          : { state: "synced", at: now(), ...named },
      taken: [...kinds],
      ...(notesTakenOut ? { notesTakenOut: true as const } : {}),
      ...(broughtForward ? { broughtForward: true as const } : {}),
    };
  }

  function inTurn<T>(task: () => Promise<T>): Promise<T> {
    const result = turn.then(task, task);
    turn = result.catch(() => {});
    return result;
  }

  async function takeAccount(
    here: Record<string, unknown>,
    options: JoinOptions,
  ): Promise<JoinResult> {
    const { newest, after } = await readAccount();
    const live = [...newest.values()].filter((record) => !record.deleted);
    /** This PC's data as it joins. With a new install id: without what the
     *  backup it was set up from held, which is the other PC's count.
     *  Whatever the player answers, that is never sent a second time. */
    const joining = (pc: Record<string, unknown>) => {
      if (!options.formerInstall || options.visit) return pc;
      const toolUsage = withoutCopiedToolTime(
        pc.toolUsage,
        live,
        options.formerInstall,
      );
      return toolUsage === pc.toolUsage ? pc : { ...pc, toolUsage };
    };
    const saved = joining(here);
    if (options.add && !options.visit && hasLibrary(saved)) {
      const added = await addToAccount(
        saved,
        options,
        newest,
        live,
        after,
        joining,
      );
      if (added !== "replace") return added;
      // The second answer: only the account's library, as for any PC.
    } else if (
      options.confirm &&
      !(await options.confirm({
        kind: "replace",
        account: summarize(live),
        here: summarize(recordsFromSaved(saved).values()),
      }))
    ) {
      return { kind: "cancelled" };
    }

    const taken = savedFromRecords(
      live.map(({ kind, key, content }) => ({ kind, key, content })),
      // On a fresh sign-in "only the account" must not keep this PC's
      // unowned software time. The first sync would upload it as new.
      // A repair within an existing sign-in keeps this PC's own counts.
      options.add && !options.sameAccount ? { ...saved, toolUsage: {} } : saved,
      { foundHere: options.foundHere, holds: holdsNow() },
    );
    keepNewest(taken);

    // Only now: a no above leaves what this PC knew as it was.
    await knowOnly(newest, after);
    await persist();
    return { kind: "take", saved: taken };
  }

  const keepNewest = (saved: Record<string, unknown>) =>
    keepNewestSessions(saved, sessionLimit);

  /** Forgets what this PC knew, and knows the account's records as they
   *  were just read: the library it loads next is made from them. */
  async function knowOnly(newest: Map<string, AccountRecord>, after: number) {
    await deps.store.clear();
    await load();
    // The library this PC loads next is compared afresh.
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
  }

  /**
   * This PC's library is added to the account's
   * (docs/account-merge-plan.md, Part A). The account's library is there,
   * the PC's is added; what the joined library holds more than the account,
   * or holds changed, is sent, before this PC folds any session away.
   * "replace": the player wants only the account's library.
   */
  async function addToAccount(
    saved: Record<string, unknown>,
    options: JoinOptions,
    newest: Map<string, AccountRecord>,
    live: AccountRecord[],
    after: number,
    joining: (pc: Record<string, unknown>) => Record<string, unknown>,
  ): Promise<JoinResult | "replace"> {
    const holds = holdsNow();
    const deleted = new Set<string>();
    const totalsHeld = new Set<string>();
    for (const [id, record] of newest) {
      if (record.deleted) deleted.add(id);
      else if (record.kind === "folded") totalsHeld.add(record.key);
    }
    /** The account's library as it was just read, with `pc` added to it. */
    const joinWith = (pc: Record<string, unknown>) => {
      const there = savedFromRecords(
        live.map(({ kind, key, content }) => ({ kind, key, content })),
        pc,
        { foundHere: options.foundHere, holds },
      );
      const added = addLibrary(there, pc, {
        deleted,
        totalsHeld,
        sharesInstall: options.formerInstall !== undefined,
      });
      return { there, added };
    };
    const shown = joinWith(saved);
    let { there, added } = shown;
    /** This PC's library without the games the player left out. */
    let kept = (pc: Record<string, unknown>) => pc;

    if (options.confirm) {
      const answer = await options.confirm({
        kind: "add",
        account: summarize(live),
        here: summarize(recordsFromSaved(saved).values()),
        there,
        joined: added.saved,
        report: added.report,
      });
      if (answer === "replace") return "replace";
      if (!answer) return { kind: "cancelled" };
      if (typeof answer === "object" && answer.leaveOut.size > 0) {
        const { leaveOut } = answer;
        kept = (pc) => leaveOutGames(pc, leaveOut, shown.added.saved).saved;
        ({ there, added } = joinWith(kept(saved)));
      }
    }
    let backupPath: string | null = null;
    if (options.backUp) {
      try {
        backupPath = await options.backUp();
      } catch {
        return { kind: "failed", status: { state: "offline" } };
      }
    }

    // Only now: a no above leaves what this PC knew as it was.
    await knowOnly(newest, after);

    // What the joined library holds as the account has it stays noted as
    // the account's. Everything else goes out: on top of the account's
    // version, or as new.
    const before = read(there, { folded: false, holds }).records;
    const joined = read(added.saved, { folded: false, holds }).records;
    const changes: PlannedChange[] = [];
    if (added.folded) {
      // This PC's own totals, as its own record: never the joined sum.
      const { installUuid, totals } = added.folded;
      changes.push({
        id: recordId("folded", installUuid),
        hash: "",
        change: {
          kind: "folded",
          key: installUuid,
          baseVersion: 0,
          content: totals,
        },
      });
    }
    for (const [id, record] of joined) {
      const inAccount = newest.get(id);
      if (
        inAccount &&
        !inAccount.deleted &&
        before.get(id)?.hash === record.hash
      ) {
        continue;
      }
      changes.push({
        id,
        hash: record.hash,
        ...(record.at === undefined ? {} : { at: record.at }),
        change: {
          kind: record.kind,
          key: record.key,
          baseVersion: inAccount?.version ?? 0,
          content: record.content(),
        },
      });
    }
    changes.sort(
      (left, right) => addRank(left.change.kind) - addRank(right.change.kind),
    );

    let sent = 0;
    try {
      // A record the server would refuse stays on this PC, in the joined
      // library; the next run names it.
      await send(sendable(changes).fits, {
        accepted: (count) => {
          sent += count;
        },
        progress: options.onProgress,
      });
    } catch (error) {
      // Nothing is saved here. What arrived is in the account, and the next
      // sign-in finds it as already there.
      await persist();
      return { kind: "failed", status: failure(error) };
    }

    // Only now, with every session in the account, the ones beyond this
    // PC's list are folded into its totals: still sessions in the account.
    const library = { ...added.saved };
    for (const session of keepNewest(library)) {
      const id = recordId("session", String(session.id));
      const known = confirmed.get(id);
      if (!known || known.gone) continue;
      const { adopt: _adopt, ...rest } = known;
      note(id, { ...rest, here: false });
    }
    await persist();
    return {
      kind: "added",
      saved: library,
      sent,
      backupPath,
      // Joined afresh from what the account held and what this PC holds
      // now: a session that ended meanwhile is in it, and unknown to the
      // account, so the first sync after the start sends it.
      finish: (now) => {
        const again = { ...joinWith(kept(joining(now))).added.saved };
        keepNewest(again);
        return again;
      },
    };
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
      // A live save must be read after earlier turns applied their pulls.
      // Explicit snapshots (joins and imports) keep their original meaning.
      saved: Record<string, unknown> | (() => Record<string, unknown>),
      options: {
        pull?: boolean;
        app?: RunningApp;
        /** Notes went out of the account: take them out of the records
         *  this PC does not hold too. Done when the result says so. */
        takeOutNotes?: boolean;
      } = {},
    ) => inTurn(() => runOnce(typeof saved === "function" ? saved() : saved, options)),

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

    /**
     * What this PC knows of its account, for a library that is added to its
     * own (an imported file, addLibrary.ts): the records that were deleted
     * in the account, the sessions this PC folded into its totals, and the
     * installs whose folded totals it holds.
     */
    known: () =>
      inTurn(async () => {
        if (!loaded) await load();
        const deleted = new Set<string>();
        const held = new Set<string>();
        const totalsHeld = new Set<string>();
        for (const [id, known] of confirmed) {
          if (known.gone) deleted.add(id);
          else if (id.startsWith("folded ")) totalsHeld.add(id.slice(7));
          else if (!known.here && id.startsWith("session ")) held.add(id);
        }
        return { deleted, held, totalsHeld };
      }),

    /**
     * A library was added to this PC's while it is signed in (an imported
     * file). `saved` is the joined library with all its sessions: what the
     * account lacks of it is sent now, before this PC folds any session
     * away. `folded`: the added library's folded totals, kept in the
     * account as that install's own record; sent last, so they are in only
     * when everything else is.
     *
     * Any status but "synced" or "behind": the caller saves nothing.
     */
    sendAdded: (
      saved: Record<string, unknown>,
      folded: Added["folded"],
      /** Changes the server has answered, of all there are to send. */
      onProgress?: (done: number, total: number) => void,
    ) =>
      inTurn(async (): Promise<RunResult> => {
        const result = await runOnce(saved, { pull: false, onProgress });
        const { state } = result.status;
        if ((state !== "synced" && state !== "behind") || !folded) {
          return result;
        }
        const id = recordId("folded", folded.installUuid);
        if (confirmed.has(id)) return result;
        let sent = result.sent;
        try {
          await send(
            [
              {
                id,
                hash: "",
                change: {
                  kind: "folded",
                  key: folded.installUuid,
                  baseVersion: 0,
                  content: folded.totals,
                },
              },
            ],
            {
              accepted: (count) => {
                sent += count;
              },
            },
          );
        } catch (error) {
          await persist();
          return { ...result, sent, status: failure(error) };
        }
        return { ...result, sent };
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

    /** Whether the account has exactly this content of a record, as far as
     *  this PC knows. */
    isInAccount(kind: string, key: string, content: unknown) {
      const known = confirmed.get(recordId(kind, key));
      return (
        known !== undefined &&
        known.here &&
        !known.gone &&
        !known.behind &&
        known.hash === contentHash(content)
      );
    },

    /** The account's version of a record, when it has exactly this content;
     *  null otherwise. */
    versionInAccount(kind: string, key: string, content: unknown) {
      return this.isInAccount(kind, key, content)
        ? (confirmed.get(recordId(kind, key))?.version ?? null)
        : null;
    },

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
