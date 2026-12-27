import { getVersion } from "@tauri-apps/api/app";
import { invoke } from "@tauri-apps/api/core";
import type {
  AccountCard,
  AccountHolds,
  AccountRecord,
  ContributionsResponse,
  CreateSharePayload,
  ProfileBadgeId,
} from "@playcounter/shared";
import {
  chooseBackupFile,
  createBackupContents,
  saveImported,
  type ImportResult,
} from "../backup";
import { dismissLauncherGames } from "../library/libraryAutoAddState";
import {
  libraryEntryKey,
  type LibraryImportEntry,
} from "@playcounter/core/library/types";
import { readWatchFolders } from "../library/watchFolderState";
import {
  createPersistedPayload,
  isPersistenceSuspended,
  listenToSaves,
  notesSynced,
  suspendPersistenceForReset,
  STORAGE_KEY,
  writePersistedRecord,
} from "../persistence";
import { persistableState, useAppStore, useToolUsage } from "../store";
import { hasToolTime } from "../toolUsage";
import { appLanguage, getT } from "../i18n";
import {
  addLibrary,
  type AddOptions,
} from "@playcounter/core/account/addLibrary";
import { addedSummary, rememberAddedNotice } from "./addedNotice";
import {
  addPreview,
  addsNothing,
  leaveOutGames,
  libraryNumbers,
  type AddPreview,
} from "@playcounter/core/account/addPreview";
import { AccountApiError } from "@playcounter/core/account/api";
import { accountServer, type AccountServer } from "./http";
import { usePlayerCard } from "./playerCardStore";
import {
  HOLDS_EVERYTHING,
  NEW_ACCOUNT_HOLDS,
  TOOL_TIME_KIND,
} from "@playcounter/core/account/records";
import { forgetDeleteCodeSent } from "./pendingCode";
import {
  endedSignIn,
  endDesktopSession,
  setAccountSession,
  setEndedSignIn,
  softwareTimeOwner,
  useAccount,
  type AccountSession,
} from "./session";
import {
  softwareTimeElsewhere,
  useSoftwareTimeElsewhere,
} from "./softwareTime";
import {
  createAccountSync,
  type AccountSync,
  type JoinStep,
  type RunningApp,
  type SyncStatus,
} from "@playcounter/core/account/sync";
import { readAddedTotals } from "@playcounter/core/account/addedTotals";
import { SESSION_RULE } from "@playcounter/core/account/removedSessions";
import type { SyncStateStore } from "@playcounter/core/account/syncState";
import { indexedDbSyncState } from "./syncStateDb";
import { endVisit, parkForVisit, undoVisitStart } from "./visit";
import { isVisiting } from "@playcounter/core/account/visitFlag";

/* The account in the running app: starts the sync when this PC is signed
   in, runs it after a save, on focus and every few minutes, and holds the
   steps of signing in and out. Without a sign-in nothing here runs.

   Does not import the tracker: the tracker starts this, and tells it how
   the app loads saved data while it runs (AccountAppHooks). */

const t = getT("accounts");

/** After a save, the sync waits this long for more saves. */
const SAVE_PAUSE_MS = 2_000;
/** Also without a save, to hear of other PCs' changes. */
const TICK_MS = 5 * 60_000;
/** Coming back to the window asks at most this often. */
const FOCUS_PAUSE_MS = 60_000;
/** The card's numbers follow a change this long after it. */
const CARD_PAUSE_MS = 5_000;
/** After a reload: open the Account page (the account just replaced this
 *  PC's data). */
const SHOW_AFTER_RELOAD = "playcounter:account:show";

type Saved = Record<string, unknown>;

/** What the add window showed and the player ticked, after their yes. */
type Ticked = {
  /** This PC's library as the window was made from it. */
  here: Saved;
  /** The joined library the window showed. */
  shown: Saved;
  preview: AddPreview;
  leftOut: ReadonlySet<string>;
};

/**
 * After this PC's library went into the account (docs/account-merge-plan.md,
 * "Step 7"): a launcher game the player left out that the account does not
 * have is marked as removed on this PC, so the scan of installed games does
 * not add it again (rule 8); and the next start says what came.
 */
function afterAdding(ticked: Ticked, library: Saved) {
  if (ticked.leftOut.size > 0) {
    const { imports } = leaveOutGames(
      ticked.here,
      ticked.leftOut,
      ticked.shown,
    );
    const keyOf = (entry: LibraryImportEntry) =>
      libraryEntryKey(entry.provider, entry.externalId);
    const inAccount = new Set(
      (Array.isArray(library.libraryImports)
        ? (library.libraryImports as LibraryImportEntry[])
        : []
      ).map(keyOf),
    );
    dismissLauncherGames(
      imports.filter((entry) => !inAccount.has(keyOf(entry))),
    );
  }
  rememberAddedNotice(addedSummary(ticked.preview, ticked.leftOut, "pc"));
}

/** The tracker's part in taking another PC's changes: when the app can be
 *  given saved data, and how it loads it. */
export type AccountAppHooks = Pick<RunningApp, "ready" | "load"> & {
  /** Stop new scans, finish active games and save. Resume on cancellation. */
  finishVisitPlay?: () => Promise<() => void>;
};

let appHooks: AccountAppHooks | null = null;
let token: string | null = null;
/** Reading the sign-in at start; what asks the account before waits. */
let tokenRead: Promise<unknown> = Promise.resolve();
// The signed-out screen can appear before the old sync queue has drained.
// The next sign-in must not share its database or token file with cleanup.
let clearingAccount: Promise<void> | null = null;
let appVersion = "0.0.0";
let sync: AccountSync | null = null;
let latestRun = 0;
let saveRevision = 0;
type LiveRun = {
  owner: AccountSync;
  options: { pull?: boolean };
  result: Promise<SyncStatus | null>;
};
let queued: LiveRun | null = null;
let saveTimer: ReturnType<typeof setTimeout> | undefined;
let tick: ReturnType<typeof setInterval> | undefined;
let lastFocusRun = 0;
/** What the account holds, as the server last said. Null: the player has
 *  not chosen. Kept with the session. */
let heldByAccount: AccountHolds | null = null;
/** Notes went out of the account, and this PC has not yet taken them out of
 *  the records it does not hold itself. Kept with the session, so a closed
 *  app goes on with it. */
let notesToTakeOut = false;

let server: AccountServer = accountServer({
  endpoint: () => useAppStore.getState().settings.apiEndpoint,
  token: () => token,
  appVersion: () => appVersion,
});
let stateStore: () => SyncStateStore = indexedDbSyncState;

/** For tests: another server, another place for what this PC knows, and
 *  no running app from a test before. */
export function configureAccountRuntime(options: {
  server?: AccountServer;
  stateStore?: () => SyncStateStore;
  app?: AccountAppHooks | null;
}) {
  if (options.server) server = options.server;
  if (options.stateStore) stateStore = options.stateStore;
  if (options.app !== undefined) appHooks = options.app;
}

const currentSaved = () =>
  createPersistedPayload(persistableState()) as unknown as Saved;
/** What a visit starts from: the PC's install id and settings, nothing of
 *  its owner's library (docs/visit-mode-plan.md). */
const visitBase = (): Saved => {
  const { settings, installUuid } = currentSaved();
  return { settings, installUuid };
};
/** Whether a watched folder already found this file on this PC. */
const foundHere = (exeName: string) =>
  Boolean(readWatchFolders().pending[exeName]);

function onFocus() {
  if (Date.now() - lastFocusRun < FOCUS_PAUSE_MS) return;
  lastFocusRun = Date.now();
  void syncNow();
}

function onSaved() {
  saveRevision += 1;
  saveTimer ??= setTimeout(() => {
    saveTimer = undefined;
    void runSync({});
  }, SAVE_PAUSE_MS);
}

/**
 * The numbers of the player's card: the All games count and the player's
 * tracked and imported playtime. Null until the library's list is built.
 */
function cardHere(): AccountCard | null {
  const card = usePlayerCard.getState().card;
  if (!card) return null;
  return {
    games: card.games,
    playtimeSeconds: Math.round(card.playtimeSeconds),
    sessions: useAppStore.getState().recentSessions.length,
  };
}

/** The question before a sign-in changes anything, with the numbers of the
 *  player's card for both sides where they are known. "add" comes with what
 *  the window shows: the account before and after, and the games. */
export type JoinQuestionData = (
  | Exclude<JoinStep, { kind: "add" }>
  | (Extract<JoinStep, { kind: "add" }> & { preview: AddPreview })
) & {
  cards: { account: AccountCard | null; here: AccountCard | null };
  /** What the account holds. "move": a new account, this is what it is set
   *  to until the player says otherwise. Otherwise what its player chose. */
  holds: AccountHolds;
  /** "move": this PC has no library, so none moves. Only what the account
   *  holds is asked. */
  nothingHere?: boolean;
};

/** Yes or no. For a new account a yes can say what it holds; a plain yes
 *  takes what the question showed. To "add" there is a second yes,
 *  "replace": use only the account's library, add nothing of this PC; and a
 *  yes that leaves games out (the window's row keys, addPreview.ts). */
export type JoinAnswer =
  | boolean
  | { holds: AccountHolds }
  | "replace"
  | LeaveOutAnswer;

/** A yes to adding, with the games the player unticked (docs/account-merge-
 *  plan.md, "Step 7"). */
export type LeaveOutAnswer = { leaveOut: readonly string[] };

const leftOutOf = (answer: unknown): ReadonlySet<string> =>
  new Set(
    typeof answer === "object" && answer !== null && "leaveOut" in answer
      ? (answer as LeaveOutAnswer).leaveOut
      : [],
  );

/**
 * What the account holds beyond its core. Everything while the player has
 * not chosen: an account from before there was a choice.
 */
export function accountHolds(): AccountHolds {
  return heldByAccount ?? HOLDS_EVERYTHING;
}

const sameHolds = (left: AccountHolds | null, right: AccountHolds | null) =>
  left === right ||
  (left !== null &&
    right !== null &&
    left.notes === right.notes &&
    left.softwareTime === right.softwareTime);

/** `session` with what this PC knows of the account's choice. */
function withHolds(session: AccountSession): AccountSession {
  const { notesToTakeOut: _before, ...rest } = session;
  return {
    ...rest,
    holds: heldByAccount,
    ...(notesToTakeOut ? { notesToTakeOut: true as const } : {}),
  };
}

/** Keeps the choice with the session, for the next start and the UI. */
function rememberHolds() {
  const session = useAccount.getState().session;
  if (
    !session ||
    (sameHolds(session.holds ?? null, heldByAccount) &&
      (session.notesToTakeOut === true) === notesToTakeOut)
  ) {
    return;
  }
  setAccountSession(withHolds(session));
}

/** The server said what the account holds: with a sign-in, a change made
 *  here, or an answer of a sync (another PC changed it). */
function hearHolds(next: AccountHolds | null) {
  const before = accountHolds();
  heldByAccount = next;
  const held = accountHolds();
  if (!held.notes && before.notes) notesToTakeOut = true;
  if (held.notes) notesToTakeOut = false;
  rememberHolds();
  if (before.softwareTime && !held.softwareTime) {
    // As without an account: this PC's count alone.
    useSoftwareTimeElsewhere.setState({ byExe: new Map() });
  }
}

function forgetHolds() {
  heldByAccount = null;
  notesToTakeOut = false;
}

/** What this PC sends of what the account holds. On a visit no software
 *  time: what runs on someone else's PC is not the guest's
 *  (docs/visit-mode-plan.md). The account's own is left alone. */
const sentHolds = (): AccountHolds =>
  isVisiting() ? { ...accountHolds(), softwareTime: false } : accountHolds();

let generation = 0;

function newSync() {
  const owner = ++generation;
  // Never send a later page with another account's credentials, or
  // accept an answer for a session that already ended.
  async function request<T>(send: () => Promise<T>) {
    if (owner !== generation) throw new DOMException("Aborted", "AbortError");
    const result = await send();
    if (owner !== generation) throw new DOMException("Aborted", "AbortError");
    return result;
  }
  return createAccountSync({
    api: {
      account: () => request(() => server.account()),
      pull: (after) => request(() => server.pull(after)),
      push: (changes) => request(() => server.push(changes)),
    },
    store: stateStore(),
    holds: sentHolds,
    onHolds: (holds) => {
      if (owner === generation) hearHolds(holds);
    },
  });
}

let sentCard: string | null = null;
let cardTimer: ReturnType<typeof setTimeout> | undefined;

function canPublishCard() {
  const { status, syncing } = useAccount.getState();
  return (
    sync !== null &&
    token !== null &&
    saveTimer === undefined &&
    !isPersistenceSuspended() &&
    !syncing &&
    status?.state === "synced" &&
    !status.leftOut?.length
  );
}

/** Tells the account the card's numbers when they changed. A PC that signs
 *  in later sees them before it takes the library. */
function sendCardSoon() {
  if (cardTimer || !canPublishCard()) return;
  const owner = sync;
  cardTimer = setTimeout(async () => {
    cardTimer = undefined;
    // A sync may have stopped since this was scheduled. In particular a
    // partial library must never overwrite the account's last good card.
    if (sync !== owner || !canPublishCard()) return;
    const card = cardHere();
    const text = JSON.stringify(card);
    if (!card || text === sentCard) return;
    try {
      await server.updateCard(card);
      if (sync === owner) sentCard = text;
    } catch {
      // Sent with the next change.
    }
  }, CARD_PAUSE_MS);
}
// Without a sign-in this does nothing.
usePlayerCard.subscribe(sendCardSoon);

function listen() {
  sendCardSoon();
  listenToSaves(onSaved);
  window.addEventListener("focus", onFocus);
  tick ??= setInterval(() => void runSync({}), TICK_MS);
}

function stopListening() {
  listenToSaves(null);
  window.removeEventListener("focus", onFocus);
  clearTimeout(saveTimer);
  saveTimer = undefined;
  clearInterval(tick);
  tick = undefined;
  queued = null;
  clearTimeout(cardTimer);
  cardTimer = undefined;
  sentCard = null;
}

/** Reads what the other PCs counted of software time from what this PC
 *  knows of the account, for the Software page. */
async function showSoftwareTimeElsewhere() {
  const running = sync;
  if (!running) return;
  if (!accountHolds().softwareTime) {
    useSoftwareTimeElsewhere.setState({ byExe: new Map() });
    return;
  }
  try {
    const contents = await running.accountContents(TOOL_TIME_KIND);
    if (sync !== running) return;
    useSoftwareTimeElsewhere.setState({
      byExe: softwareTimeElsewhere(
        contents,
        useAppStore.getState().installUuid,
      ),
    });
  } catch {
    // The page shows what it knew.
  }
}

/**
 * Ends the sign-in on this PC. The saved data stays as it is.
 *
 * `keepAccount`: the server ended it, not the player (it ran out, or
 * another PC removed this one). What the PC knows of the account stays, so
 * that signing in to it again goes on where the PC stopped: what it tracks
 * until then is sent, nothing is replaced.
 */
function endLocalSignIn(options: { keepAccount?: boolean } = {}) {
  return (clearingAccount ??= clearLocalSignIn(options).finally(() => {
    clearingAccount = null;
  }));
}

async function clearLocalSignIn(options: { keepAccount?: boolean }) {
  const session = useAccount.getState().session;
  stopListening();
  useSoftwareTimeElsewhere.setState({ byExe: new Map() });
  const ending = sync;
  generation += 1;
  sync = null;
  token = null;
  forgetHolds();
  forgetDeleteCodeSent();
  endDesktopSession();
  if (options.keepAccount && session) {
    setEndedSignIn({ accountId: session.accountId, email: session.email });
  } else {
    setEndedSignIn(null);
    await ending?.forget().catch(() => {});
  }
  await invoke("account_token_clear").catch(() => {});
}

/** The records the account cannot store, as last written to the log. */
let loggedLeftOut = "";

/**
 * Settings names an entry that does not fit in the player's words
 * (leftOutName.ts). Which record it is goes to the log, for whoever has to
 * find it: once, not with every sync, and again when it changes.
 */
function logLeftOut(status: SyncStatus) {
  const leftOut = "leftOut" in status ? (status.leftOut ?? []) : [];
  const records = leftOut
    .map(({ kind, key, reason }) => `${kind} ${key} (${reason})`)
    .join(", ");
  if (records === loggedLeftOut) return;
  loggedLeftOut = records;
  if (!records) return;
  useAppStore.getState().addRuntimeLogEntry(
    // i18n-exempt: a diagnostic for the log
    `account sync: the account cannot store ${records}; it stays on this PC`,
  );
}

function runSync(options: { pull?: boolean }, snapshot?: Saved) {
  const running = sync;
  if (!running || isPersistenceSuspended()) return Promise.resolve(null);
  if (useAppStore.getState().saveFailed) {
    // After a restart this PC would not have what it sends now, and would
    // send its old state on top. The next save that works syncs again.
    const status: SyncStatus = { state: "stopped", reason: "not-saved" };
    useAccount.setState({ status });
    return Promise.resolve(status);
  }
  if (!snapshot && queued?.owner === running) {
    if (options.pull) queued.options.pull = true;
    return queued.result;
  }
  const result = syncInTurn(running, options, snapshot);
  if (!snapshot) queued = { owner: running, options, result };
  return result;
}

async function syncInTurn(
  running: AccountSync,
  options: { pull?: boolean },
  snapshot?: Saved,
) {
  const assertCurrent = () => {
    if (sync !== running || isPersistenceSuspended()) {
      throw new DOMException("Aborted", "AbortError");
    }
  };
  let notSaved = false;
  /** The library as the sync reads it. Saving can have failed since the sync
   *  was asked for or while it ran (see runSync). */
  const savedHere = () => {
    assertCurrent();
    if (useAppStore.getState().saveFailed) {
      notSaved = true;
      // i18n-exempt: ends the sync, never shown
      throw new Error("Not saved on this PC");
    }
    return currentSaved();
  };
  const hooks = appHooks;
  const run = ++latestRun;
  useAccount.setState({ syncing: true });
  let status: SyncStatus;
  let taken: string[] = [];
  let notesTakenOut: true | undefined;
  let broughtForward: true | undefined;
  try {
    ({ status, taken, notesTakenOut, broughtForward } = await running.run(
      () => {
        if (queued?.options === options) queued = null;
        assertCurrent();
        return snapshot ?? savedHere();
      },
      {
        get pull() {
          return options.pull;
        },
        takeOutNotes: notesToTakeOut,
        // What other PCs changed goes into the app as it runs.
        ...(hooks
          ? {
              app: {
                ready: hooks.ready,
                load: (next) => {
                  assertCurrent();
                  hooks.load(next);
                },
                saved: savedHere,
                foundHere,
                ...(isVisiting() ? {} : { backUp: backUpThisPc }),
              },
            }
          : {}),
      },
    ));
  } catch {
    // What this PC knows of the account could not be read or written.
    status = notSaved
      ? { state: "stopped", reason: "not-saved" }
      : { state: "offline" };
  }
  if (sync !== running) return null;
  if (notesTakenOut) {
    notesToTakeOut = false;
    rememberHolds();
  }
  // Runs complete in order. A focus or save can already have queued the
  // next one, whose changes are visible on the card.
  useAccount.setState({ status, syncing: run !== latestRun });
  if (status.state === "synced") notesSynced(running);
  // The card may already have been built while the first sync was running.
  sendCardSoon();
  logLeftOut(status);
  if (broughtForward) {
    // Nothing changed on this PC and nothing is asked: a line for whoever
    // has to find out what happened (docs/account-merge-plan.md, B7).
    useAppStore.getState().addRuntimeLogEntry(
      // i18n-exempt: a diagnostic for the log
      "account sync: the server's data had been set back; this PC sent again what it knew",
    );
  }
  if (taken.includes(TOOL_TIME_KIND)) void showSoftwareTimeElsewhere();
  if (status.state === "signed-out" && (isVisiting() || useAccount.getState().session?.visit)) {
    // Another device removed the visit: it ends here as at sign-out
    // (docs/visit-mode-plan.md). Nothing waits for a new sign-in.
    await endVisitHere({ serverTold: true });
    return status;
  }
  if (status.state === "signed-out") {
    await endLocalSignIn({ keepAccount: true });
    useAppStore.getState().addToast({
      tone: "info",
      title: t("This PC was signed out of your account"),
      detail: t("Your library stays on this PC. Sign in again to sync it."),
    });
  }
  return status;
}

/** Whether the account has exactly this content of a record, as far as this
 *  PC knows. Without an account: no. */
export function accountHas(kind: string, key: string, content: unknown) {
  return sync?.isInAccount(kind, key, content) ?? false;
}

/** The account's version of a record with exactly this content; null when it
 *  has none, or another one. */
export function accountVersion(kind: string, key: string, content: unknown) {
  return sync?.versionInAccount(kind, key, content) ?? null;
}

/** The links to the player's own lists. All three throw AccountApiError. */
export const shareLinks = {
  list: () => server.shares(),
  create: (payload: CreateSharePayload) => server.createShare(payload),
  turnOff: (id: string) => server.removeShare(id),
};

/** "Sync now", and coming back to the window: send, and ask for changes. */
export function syncNow() {
  return runSync({ pull: true });
}

/** The running game for the player's iPhone (phoneCompanion.ts). */
export const liveServer: LiveServer = {
  liveWanted: () => server.liveWanted(),
  liveState: (state) => server.liveState(state),
  liveActions: () => server.liveActions(),
};
export type LiveServer = Pick<
  AccountServer,
  "liveWanted" | "liveState" | "liveActions"
>;

/** Reads the account from the server: its name and its PCs. */
export async function refreshAccount() {
  const owner = generation;
  const session = useAccount.getState().session;
  if (!session || !token || isPersistenceSuspended()) return;
  try {
    const account = await server.account();
    const current = useAccount.getState().session;
    if (owner !== generation || current?.accountId !== account.account.id) return;
    setAccountSession({
      ...current,
      email: account.account.email,
      displayName: account.account.displayName,
      since: account.account.since,
      title: account.account.title ?? null,
      deviceName: account.device.name,
    });
    useAccount.setState({ devices: account.devices });
    if (account.account.card) sentCard ??= JSON.stringify(account.account.card);
    sendCardSoon();
  } catch {
    // The page shows what it knew; the sync reports a lost sign-in itself.
  }
}

/**
 * Called once the saved data is loaded. Does nothing, and costs nothing,
 * on a PC without an account. `app`: how the app takes what other PCs
 * changed; without it such records are only marked as behind.
 */
export async function startAccount(app: AccountAppHooks | null = null) {
  appHooks = app;
  const session = useAccount.getState().session;
  if (!session || sync) return;
  // What the app made of the saved data, before anything changes it: a PC
  // that just took the account's data compares exactly this with it.
  const loaded = currentSaved();
  try {
    if (sessionStorage.getItem(SHOW_AFTER_RELOAD)) {
      sessionStorage.removeItem(SHOW_AFTER_RELOAD);
      useAppStore.getState().setActiveView("profile");
    }
  } catch {
    // Without session storage the app opens on its usual page.
  }
  const owner = generation;
  const reading = (async () => {
    appVersion = await getVersion().catch(() => appVersion);
    const loadedToken = await invoke<string | null>("account_token_load").catch(() => null);
    if (generation !== owner) return;
    token = loadedToken;
    if (!token) {
      if (session.visit) {
        await removeGuest(true);
        return;
      }
      // Signed in, but the sign-in is not on this PC (any more). What the
      // PC knows of the account stays for the next sign-in.
      setEndedSignIn({ accountId: session.accountId, email: session.email });
      endDesktopSession();
    }
  })();
  tokenRead = reading;
  await reading;
  if (!token || generation !== owner) return;
  heldByAccount = session.holds ?? null;
  notesToTakeOut = session.notesToTakeOut === true;
  sync = newSync();
  listen();
  await runSync({ pull: true }, loaded);
  // Also without news: what it knew before this start.
  await showSoftwareTimeElsewhere();
  void refreshAccount();
}

/** As a backup import does: what this PC has goes into a backup file
 *  before the account's library replaces it, before many sessions deleted
 *  on another PC go here too, and before a signed-in PC is reset. Null when
 *  it has nothing. */
export async function backUpThisPc() {
  if (isVisiting() || useAccount.getState().session?.visit) return null;
  if (localStorage.getItem(STORAGE_KEY) === null) return null;
  return invoke<string>("backup_local_data", {
    contents: createBackupContents(),
  });
}

/** Saves what this PC took from the account and starts the app from it. */
function loadTaken(saved: Saved, session?: AccountSession) {
  // Never leave the new account signed in over the previous library when
  // writing fails (for example if localStorage is full).
  writePersistedRecord({
    ...saved,
    // Just compared with the account: nothing here waits to be deleted.
    sessionRule: SESSION_RULE,
    removedSessions: undefined,
    addedTotals: undefined,
  });
  if (session) setAccountSession(withHolds(session));
  try {
    sessionStorage.setItem(SHOW_AFTER_RELOAD, "1");
  } catch {
    // The app then opens on its usual page.
  }
  // Until the app has started again it still holds the old data, and a scan
  // or a cover that arrives would save that over what was just written.
  suspendPersistenceForReset();
  window.location.reload();
}

/**
 * For a signed-in PC that fell behind, or whose data is gone: the
 * account's library replaces what is on this PC, after `confirm` and a
 * backup file. A no changes nothing.
 */
export async function takeAccountLibrary(
  confirm: (question: JoinQuestionData) => Promise<JoinAnswer>,
): Promise<"reloading" | "cancelled" | "failed"> {
  const running = sync;
  if (!running || !token) return "failed";
  let joined;
  try {
    const account = (await server.account()).account;
    if (sync !== running) return "cancelled";
    joined = await running.join(currentSaved(), {
      foundHere,
      confirm: async (step) => {
        // An account that turned out empty has nothing to take.
        if (step.kind !== "replace") return false;
        const yes = await confirm({
          ...step,
          cards: { account: account.card, here: cardHere() },
          holds: account.holds ?? HOLDS_EVERYTHING,
        });
        if (!yes) return false;
        // Before the sync forgets anything: without the file this throws,
        // and the PC and what it knows of the account stay as they were.
        await backUpThisPc();
        return true;
      },
    });
  } catch {
    return "failed";
  }
  if (sync !== running || joined.kind === "cancelled") return "cancelled";
  if (joined.kind !== "take") return "failed";
  try {
    loadTaken(joined.saved);
  } catch {
    // The PC keeps its library, and what the sync knows now belongs to the
    // other one. It starts over: what both have is compared, nothing deleted.
    await running.forget().catch(() => {});
    return "failed";
  }
  return "reloading";
}

/**
 * Import data on a PC that is signed in (docs/account-merge-plan.md, Part
 * A): the file is added to this PC's library, which is the account's.
 * Nothing is replaced or deleted, here or in the account; what was deleted
 * since the file was saved comes back. `confirm` shows what would be added
 * before anything changes; a no changes nothing.
 *
 * Saved here first (docs/unlimited-sessions-plan.md, step 6). After the
 * restart the sync sends what the account lacks, also later when the account
 * is not in reach or the connection breaks. When it cannot be saved, nothing
 * was sent, and this throws with words for the player.
 *
 * Null: this PC has no account. The import replaces there, as before
 * (backup.ts, importLocalData).
 */
export async function addBackupToLibrary(
  confirm: (question: {
    preview: AddPreview;
    /** When the file was saved (its envelope's exportedAt). */
    savedAt: string;
  }) => Promise<boolean | LeaveOutAnswer>,
): Promise<ImportResult | null> {
  const running = sync;
  if (!running || !token || isVisiting()) return null;
  const file = await chooseBackupFile();
  if (!file) return { cancelled: true };

  const known = await running.known();
  const { status, session } = useAccount.getState();
  if (status?.state === "stopped" && status.reason === "data-missing") {
    // The file could bring back a part. The sync would go on then, and take
    // the rest for removed.
    throw new Error(
      t(
        "Most of your synced library is missing on this PC. Don't worry, nothing was deleted from your account.",
      ),
    );
  }
  const own = useAppStore.getState().installUuid?.toLowerCase();
  const there = currentSaved();
  const waiting = readAddedTotals(there.addedTotals)?.byInstall ?? {};
  const options: AddOptions = {
    deleted: known.deleted,
    // A backup is the way to get back what was deleted.
    bringBackDeleted: true,
    held: known.held,
    // This PC's own totals are in its library, whatever the account has.
    // So are the ones of a file imported before, on their way there.
    totalsHeld: new Set([
      ...known.totalsHeld,
      ...Object.keys(waiting),
      ...(own ? [own] : []),
    ]),
  };
  const shown = addLibrary(there, file.data, options);
  const preview = addPreview(
    { there, joined: shown.saved, report: shown.report },
    file.data,
  );
  const yes = await confirm({ preview, savedAt: file.exportedAt });
  if (!yes) return { cancelled: true };
  if (sync !== running) return { cancelled: true };
  // The games the player unticked: nothing of them is added.
  const leftOut = leftOutOf(yes);
  const data = leaveOutGames(file.data, leftOut, shown.saved).saved;

  const backupPath = await backUpThisPc();
  // No sync runs meanwhile: what one takes would be missing in the library
  // that is saved, and look removed at the next start.
  return running.whileIdle(async () => {
    if (sync !== running || !session) return { cancelled: true as const };
    // Joined again with what the app holds now: the window may have been
    // open for a while, and a sync may have brought the file's totals.
    const totalsOf = String(data.installUuid ?? "").toLowerCase();
    const { saved, report, folded } = addLibrary(currentSaved(), data, {
      ...options,
      totalsHeld: new Set([
        ...(options.totalsHeld ?? []),
        ...(running.hasTotals(totalsOf) ? [totalsOf] : []),
      ]),
    });
    saveImported({
      ...saved,
      ...(folded
        ? {
            addedTotals: {
              accountId: session.accountId,
              byInstall: { ...waiting, [folded.installUuid]: folded.totals },
            },
          }
        : {}),
      // Milestones the joined library reaches are no news of the next start.
      suppressStartupNotificationsOnce: true,
      suppressContributionNotificationsOnce: true,
    });
    // The next start says what came.
    rememberAddedNotice(addedSummary(preview, leftOut, "file"));
    // Until the app has started again, the library it still holds is the old
    // one: nothing of it may be compared with the account any more.
    stopListening();
    generation += 1;
    sync = null;
    // Nothing the app still does is saved over it (see loadTaken).
    suspendPersistenceForReset();
    window.location.reload();
    return {
      imported: true as const,
      backupPath,
      sessions: report.kinds.session?.added ?? 0,
    };
  });
}

/** Has a 6-digit code sent to the address, in a mail in the language
 *  PlayCounter runs in. Throws AccountApiError. */
export function requestSignInCode(email: string) {
  return server.startSignIn(email, appLanguage());
}

export type SignInOutcome =
  /** Signed in; this PC's library is in the account (or on its way). */
  | { kind: "signed-in"; status: SyncStatus }
  /** Signed in; this PC's library was added to the account's, or the
   *  account's replaces it, and the app reloads. `backupPath`: where this
   *  PC's data was saved first. */
  | { kind: "reloading"; backupPath: string | null }
  /** The player said no when asked; this PC is signed out again. */
  | { kind: "cancelled" }
  | { kind: "wrong-code" }
  | { kind: "failed"; status: SyncStatus };

/**
 * Signs this PC in with the code. `confirm` asks the player before the
 * library moves into an empty account, before this PC's library is added to
 * an account that has one ("add"; the answer "replace" takes only the
 * account's), or before an account's library replaces what is on a PC
 * without a library; a no signs the PC out again and changes nothing.
 *
 * With a new account the yes says what the account holds (JoinAnswer). The
 * account is told before the library moves: nothing the player kept on the
 * PC is sent, also not with the first upload.
 *
 * The account knows this PC by the key the PC made for itself
 * (account_token.rs), not by its install id: a PC that was set up from
 * another PC's backup has that PC's. When a PC of the account already uses
 * the install id, the server's answer names a new one, and this PC takes it
 * (docs/account-merge-plan.md, B5); a no gives it its own back.
 */
export async function signInWithCode(
  email: string,
  code: string,
  confirm: (question: JoinQuestionData) => Promise<JoinAnswer>,
  options: { visit?: boolean } = {},
): Promise<SignInOutcome> {
  if (clearingAccount) await clearingAccount;
  const visit = options.visit === true;
  appVersion = await getVersion().catch(() => appVersion);
  const state = useAppStore.getState();
  let signIn;
  let ownInstall: string;
  let previousOwner: string | null;
  try {
    previousOwner = visit ? null : softwareTimeOwner();
    ownInstall =
      state.installUuid ??
      (await invoke<string>("install_uuid", { existing: null }));
    // Null: this PC cannot keep a key (other systems than Windows). It
    // sends none and is known by its install id.
    const deviceKey = await invoke<string | null>("account_pc_key").catch(
      () => null,
    );
    signIn = await server.finishSignIn({
      email,
      code,
      installUuid: ownInstall,
      ...(deviceKey ? { deviceKey } : {}),
      deviceName: await invoke<string>("account_device_name").catch(
        () => "PC", // i18n-exempt: stands in for a computer name
      ),
      ...(visit ? { kind: "visit" as const } : {}),
    });
  } catch (error) {
    if (error instanceof AccountApiError && error.code === "wrong-code") {
      return { kind: "wrong-code" };
    }
    return { kind: "failed", status: { state: "offline" } };
  }
  token = signIn.token;
  if (visit) {
    // Before anything of the account is kept: the owner's PlayCounter goes
    // aside, and the sync's memory is the visit's own from here on.
    try {
      await parkForVisit();
    } catch {
      await server.signOut().catch(() => {});
      token = null;
      return { kind: "failed", status: { state: "offline" } };
    }
  }
  forgetHolds();
  hearHolds(signIn.account.holds);
  const joining = newSync();
  const session: AccountSession = {
    accountId: signIn.account.id,
    email: signIn.account.email,
    displayName: signIn.account.displayName,
    since: signIn.account.since,
    title: signIn.account.title ?? null,
    deviceId: signIn.device.id,
    deviceName: signIn.device.name,
    ...(visit ? { visit: true } : {}),
  };

  // A PC of the account already uses this PC's install id: this PC is the
  // one the server names from here on. A visited PC keeps its owner's.
  const givenInstall = signIn.device.installUuid.toLowerCase();
  const formerInstall =
    !visit && givenInstall !== ownInstall.toLowerCase() ? ownInstall : null;
  if (formerInstall) {
    try {
      // Before anything of this PC is sent: when the app starts again, it
      // is the PC the account knows, whatever happens in between.
      await invoke("adopt_install_uuid", { value: givenInstall });
    } catch {
      await server.signOut().catch(() => {});
      token = null;
      forgetHolds();
      return { kind: "failed", status: { state: "offline" } };
    }
  }

  // The owner's ended sign-in waits aside with the rest of their things.
  const ended = visit ? null : endedSignIn();
  if (ended) {
    if (
      // With a new install id this PC's own records (its software time) are
      // no longer the ones it knew: it joins like any PC with a library.
      !formerInstall &&
      ended.accountId === signIn.account.id &&
      (await joining.knowsAccount().catch(() => false))
    ) {
      // The account the server signed this PC out of, and the PC still
      // knows it: on where it stopped. What it tracked in between is sent,
      // what the other PCs changed is taken. Nothing is asked or replaced.
      await invoke("account_token_save", { token }).catch(() => {});
      sync = joining;
      setEndedSignIn(null);
      setAccountSession(withHolds(session));
      listen();
      const status = (await runSync({ pull: true })) ?? {
        state: "offline" as const,
      };
      await showSoftwareTimeElsewhere();
      void refreshAccount();
      return { kind: "signed-in", status };
    }
    // Another account, or nothing left of the old one: as any PC with data.
    setEndedSignIn(null);
    await joining.forget().catch(() => {});
  }

  const giveUp = async () => {
    await server.signOut().catch(() => {});
    token = null;
    forgetHolds();
    await joining.forget().catch(() => {});
    if (visit) await undoVisitStart().catch(() => {});
    if (formerInstall) {
      await invoke("adopt_install_uuid", { value: formerInstall }).catch(
        () => {},
      );
    }
  };

  const sameAccount = previousOwner === session.accountId;
  const switching = previousOwner !== null && !sameAccount;
  // Apply the same boundary to the preview, the upload and the final
  // snapshot. Adding games does not authorize moving another account's
  // app usage. savedFromRecords can still restore this account's own time.
  const thisPcNow = (): Saved => ({
    ...currentSaved(),
    ...(formerInstall ? { installUuid: givenInstall } : {}),
    ...(switching ? { toolUsage: {} } : {}),
  });

  let joined;
  let moveBackup: string | null = null;
  /** What the window showed and the player ticked, once they said yes to
   *  adding: for the launcher games left out and the next start's card. */
  let ticked = null as Ticked | null;
  try {
    const here = visit ? visitBase() : thisPcNow();
    /** My Games shows no game, and nothing was played. */
    const nothingHere = () => {
      const { games, playtimeSeconds, sessions } = libraryNumbers(here);
      return games + playtimeSeconds + sessions === 0;
    };
    joined = await joining.join(here, {
      foundHere,
      visit,
      sameAccount,
      // A PC with a library of its own adds it to an account that has one
      // (docs/account-merge-plan.md), after a backup file.
      add: true,
      ...(formerInstall ? { formerInstall } : {}),
      backUp: backUpThisPc,
      confirm: async (step) => {
        const cards = { account: signIn.account.card, here: cardHere() };
        if (step.kind === "add") {
          const preview = addPreview(step, here);
          // Signed out and in again: nothing to ask, and nothing for the
          // next start's card to say.
          if (addsNothing(preview)) return true;
          const answer = await confirm({
            ...step,
            cards,
            holds: accountHolds(),
            preview,
          });
          if (answer === "replace") return "replace";
          if (!answer) return false;
          const leftOut = leftOutOf(answer);
          ticked = { here, shown: step.joined, preview, leftOut };
          return leftOut.size > 0 ? { leaveOut: leftOut } : true;
        }
        if (step.kind === "replace") {
          // A new PC, or one that was reset: nothing here is replaced, so
          // there is nothing to ask. Software time goes with an account it
          // was not counted for.
          if (
            nothingHere() &&
            (sameAccount || !hasToolTime(useToolUsage.getState().toolUsage))
          ) {
            return true;
          }
          return Boolean(
            await confirm({ ...step, cards, holds: accountHolds() }),
          );
        }
        const shown = signIn.account.holds ?? NEW_ACCOUNT_HOLDS;
        const answer = await confirm({
          ...step,
          cards,
          holds: shown,
          ...(nothingHere() ? { nothingHere: true } : {}),
        });
        if (!answer) return false;
        // A new account normally needs no backup. On a switch the previous
        // owner's local counters are about to leave this PC's active data.
        if (switching) moveBackup = await backUpThisPc();
        // Only "add" has a second yes: any other answer here is the yes.
        const chosen =
          typeof answer === "object" && "holds" in answer
            ? answer.holds
            : shown;
        if (!sameHolds(signIn.account.holds, chosen)) {
          // Before the first upload. When the account cannot be told,
          // nothing is sent: this throws and the sign-in is given up.
          hearHolds((await server.updateHolds(chosen)).holds);
        }
        return true;
      },
      onProgress: (done, total) =>
        useAccount.setState({ upload: { done, total } }),
    });
  } catch {
    joined = { kind: "failed" as const, status: { state: "offline" as const } };
  }
  useAccount.setState({ upload: null });
  if (joined.kind === "cancelled" || joined.kind === "failed") {
    await giveUp();
    return joined;
  }

  // The sign-in is kept only now: a no above leaves no trace on this PC.
  await invoke("account_token_save", { token }).catch(() => {
    // Not kept (other systems than Windows): signed in until the app closes.
  });

  try {
    if (joined.kind === "take") {
      // A visit has already put the owner's library aside.
      const backupPath = visit ? null : await backUpThisPc();
      loadTaken(joined.saved, session);
      return { kind: "reloading", backupPath };
    }

    if (joined.kind === "added") {
      // The backup was written before the first record went. Include a
      // session that ended while the question or upload was open.
      const library = joined.finish(thisPcNow());
      if (ticked) afterAdding(ticked, library);
      loadTaken(
        {
          ...library,
          suppressStartupNotificationsOnce: true,
          suppressContributionNotificationsOnce: true,
        },
        session,
      );
      return { kind: "reloading", backupPath: joined.backupPath };
    }

    if (switching) {
      // Also start an empty account with its own software counters.
      loadTaken(thisPcNow(), session);
      return { kind: "reloading", backupPath: moveBackup };
    }
  } catch {
    await invoke("account_token_clear").catch(() => {});
    await giveUp();
    return { kind: "failed", status: { state: "offline" } };
  }

  // The library moved in under the install id the account gave this PC:
  // the running app is that PC from here on.
  if (formerInstall) useAppStore.getState().adoptInstallIdentity(givenInstall);
  sync = joining;
  setAccountSession(withHolds(session));
  useAccount.setState({ status: joined.status });
  listen();
  void refreshAccount();
  return { kind: "signed-in", status: joined.status };
}

// A forced revocation skips upload. Never wait here for a voluntary
// sign-out that may itself be waiting on the revoked sync.
async function removeGuest(serverTold: boolean) {
  stopListening();
  generation += 1;
  sync = null;
  forgetDeleteCodeSent();
  suspendPersistenceForReset();
  const told = serverTold || !token || server.signOut().then(
    () => true,
    (error: unknown) =>
      error instanceof AccountApiError && error.status === 401,
  );
  token = null;
  await endVisit({ serverTold: await told });
}

let endingVisit: Promise<boolean> | null = null;

/** False means the upload is unconfirmed. Keep the visit for a retry
 * unless the player explicitly discards the remaining local changes. */
export function endVisitHere(options: { serverTold?: boolean; discard?: boolean } = {}) {
  if (options.serverTold) return removeGuest(true).then(() => true);
  return endingVisit ??= finishVisit(options.discard === true).finally(() => {
    endingVisit = null;
  });
}

async function finishVisit(discard: boolean) {
  await tokenRead;
  if (!isVisiting()) return false;
  const running = sync;
  if (!discard) {
    if (!running || !token) return false;
    let resume: (() => void) | undefined;
    let verified = false;
    try {
      resume = await appHooks?.finishVisitPlay?.();
      // A save during a slow upload needs a fresh turn. Bound retries if
      // something keeps writing, and leave the visit intact in that case.
      for (let attempt = 0; attempt < 3; attempt++) {
        if (sync !== running || useAppStore.getState().activeSessions.length) return false;
        const revision = saveRevision;
        const status = await syncNow();
        if (sync !== running) return status?.state === "signed-out";
        if (status?.state !== "synced" || status.leftOut?.length) return false;
        if (revision === saveRevision && !useAppStore.getState().activeSessions.length) {
          verified = true;
          break;
        }
      }
    } catch {
      return false;
    } finally {
      if (!verified && sync === running) resume?.();
    }
    if (!verified) return false;
  }
  await removeGuest(false);
  return true;
}

/**
 * Signs this PC out. Its saved data stays: PlayCounter works on without an
 * account. ("Reset this PC" is the caller's: Reset local data, after this.)
 */
export async function signOutOfAccount() {
  // Invalidate queued pulls and late replies immediately. The request
  // has already captured this account's token before local cleanup starts.
  const remote = token ? server.signOut().catch(() => {}) : undefined;
  await Promise.all([endLocalSignIn(), remote]);
}

/** Has a 6-digit account deletion code sent to the signed-in account's
 *  address, in the language PlayCounter runs in. Throws AccountApiError. */
export function requestDeleteAccountCode() {
  if (isVisiting() || useAccount.getState().session?.visit) {
    // i18n-exempt: a diagnostic; the UI disables account deletion during a visit
    return Promise.reject(
      new AccountApiError(403, "Account deletion is disabled during a visit."),
    );
  }
  return server.startAccountDelete(appLanguage());
}

/** Deletes the account with everything in it, using the 6-digit code sent to
 *  its address. This PC keeps its data. */
export async function deleteAccount(code: string) {
  if (isVisiting() || useAccount.getState().session?.visit) {
    // i18n-exempt: a diagnostic; the UI disables account deletion during a visit
    throw new AccountApiError(
      403,
      "Account deletion is disabled during a visit.",
    );
  }
  await server.deleteAccount(code);
  forgetDeleteCodeSent();
  await endLocalSignIn();
}

/** Sets the name on the player's card; null takes it away. */
export async function renameAccount(displayName: string | null) {
  const owner = generation;
  const profile = await server.rename(displayName);
  if (owner !== generation) return;
  const session = useAccount.getState().session;
  if (session?.accountId === profile.id) {
    setAccountSession({ ...session, displayName: profile.displayName });
  }
}

/** Saves the title in the account (docs/account-facts-plan.md), which checks
 *  the badges it stands behind. Throws AccountApiError; the title stays as
 *  it was then. */
export async function setAccountTitle(title: ProfileBadgeId | null) {
  const owner = generation;
  const profile = await server.setTitle(title);
  if (owner !== generation) return;
  const session = useAccount.getState().session;
  if (session?.accountId === profile.id) {
    setAccountSession({ ...session, title: profile.title ?? null });
  }
}

/** The contributions of all the account's PCs; null while this PC is not
 *  signed in, and it asks for its own install's. Throws AccountApiError. */
export async function fetchAccountContributions(): Promise<ContributionsResponse | null> {
  await tokenRead;
  if (!useAccount.getState().session) return null;
  return server.contributions();
}

/** The answers to feedback from every PC of the account, after the one with
 *  this id (docs/account-merge-plan.md, Part C); null while this PC is not
 *  signed in, and it asks for its own install's. Throws AccountApiError. */
export async function fetchAccountFeedbackReplies(
  afterId: string,
): Promise<unknown | null> {
  await tokenRead;
  if (!useAccount.getState().session) return null;
  return server.feedbackReplies(afterId);
}

/**
 * Sets what the account holds, for every PC of it. This PC follows at once:
 * what went out is taken out of the account, what came in is sent. The other
 * PCs hear of it with their next sync. Throws AccountApiError; nothing
 * changed then.
 */
export async function setAccountHolds(holds: AccountHolds) {
  const running = sync;
  if (!running || !token) return;
  // Not while a sync runs: its answer would still say the old choice.
  const profile = await running.whileIdle(async () =>
    sync === running ? server.updateHolds(holds) : null,
  );
  if (!profile || sync !== running) return;
  hearHolds(profile.holds);
  await syncNow();
  if (accountHolds().softwareTime) await showSoftwareTimeElsewhere();
}

/** Ends another PC's sign-in and takes it off the account's list. */
export async function removeAccountPc(deviceId: string) {
  await server.removeDevice(deviceId);
  await refreshAccount();
}

/** Ends the sign-in of every other PC of the account. This PC stays signed
 *  in; the others keep their library and sign in again with a new code. */
export async function signOutOtherPcs() {
  await server.signOutOthers();
  await refreshAccount();
}

/**
 * Saves everything the account holds as one file the player picks.
 * False when the player closed the file dialog.
 */
export async function downloadAccountData() {
  if (isVisiting() || useAccount.getState().session?.visit) return false;
  const owner = generation;
  const records: AccountRecord[] = [];
  let after = 0;
  for (;;) {
    const page = await server.pull(after);
    if (owner !== generation) return false;
    records.push(...page.records.filter((record) => !record.deleted));
    const last = page.records.at(-1);
    if (last) after = last.version;
    if (!page.hasMore || !last) break;
  }
  const savedPath = await invoke<string | null>("pick_and_write_json_file", {
    defaultName: `playcounter-account-${new Date().toISOString().slice(0, 10)}.json`,
    filterName: "JSON",
    contents: JSON.stringify(
      {
        format: "playcounter-account",
        exportedAt: new Date().toISOString(),
        email: useAccount.getState().session?.email ?? null,
        records: records.map(({ kind, key, content }) => ({
          kind,
          key,
          content,
        })),
      },
      null,
      2,
    ),
  });
  return Boolean(savedPath);
}
