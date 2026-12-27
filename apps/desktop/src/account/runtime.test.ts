// @vitest-environment happy-dom
import type { Session } from "@playcounter/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { invokeMock } = vi.hoisted(() => ({ invokeMock: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({
  invoke: invokeMock,
  convertFileSrc: (value: string) => value,
}));
vi.mock("@tauri-apps/api/app", () => ({
  getVersion: vi.fn(async () => "1.8.0"),
}));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn(), save: vi.fn() }));
const { relaunchMock, suspendMock } = vi.hoisted(() => ({
  relaunchMock: vi.fn(),
  suspendMock: vi.fn(),
}));
vi.mock("@tauri-apps/plugin-process", () => ({ relaunch: relaunchMock }));
// The pause of saving lasts until the app starts again; the tests go on.
vi.mock("../persistence", async (original) => ({
  ...(await original<typeof import("../persistence")>()),
  suspendPersistenceForReset: suspendMock,
}));

import { open, save } from "@tauri-apps/plugin-dialog";
import { readLibraryAutoAdd } from "../library/libraryAutoAddState";
import { fakeAccountServer } from "./__fixtures__/fakeAccountServer";
import { takeAddedNotice } from "./addedNotice";
import { buildPlayerCard } from "@playcounter/core/account/playerCard";
import { usePlayerCard } from "./playerCardStore";
import { AccountApiError } from "@playcounter/core/account/api";
import type { AccountServer } from "./http";
import {
  deleteCodePendingFor,
  forgetDeleteCodeSent,
  rememberDeleteCodeSent,
} from "./pendingCode";
import {
  accountHolds,
  addBackupToLibrary,
  configureAccountRuntime,
  deleteAccount,
  downloadAccountData,
  endVisitHere,
  fetchAccountContributions,
  refreshAccount,
  requestDeleteAccountCode,
  requestSignInCode,
  setAccountHolds,
  setAccountTitle,
  signInWithCode,
  signOutOtherPcs,
  signOutOfAccount,
  startAccount,
  syncNow,
  takeAccountLibrary,
  type JoinQuestionData,
} from "./runtime";
import {
  endedSignIn,
  setAccountSession,
  setEndedSignIn,
  useAccount,
} from "./session";
import { useSoftwareTimeElsewhere } from "./softwareTime";
import { memorySyncState } from "@playcounter/core/account/syncState";
import { newOwnList } from "@playcounter/core/ownTierList";
import {
  listenToSaves,
  persistAppState,
  readPersistedRecord,
  restorePersistedText,
  STORAGE_KEY,
  writePersistedRecord,
} from "../persistence";
import { splitSession } from "../sessionEdits";
import { createBackupContents, importLocalData } from "../backup";
import { applyLanguage } from "../i18n";
import { persistableState, useAppStore, useRuntimeLog, useToolUsage } from "../store";
import {
  editHistorySession,
  finishVisitPlay,
  hydrate,
  loadSavedDataWhileRunning,
  persist,
} from "../tracker";

// From docs/accounts-plan.md, "Signing in and out": an empty account takes
// this PC's library; an account with data replaces it after a backup;
// signing out keeps the library; without an account nothing runs. A no at
// the question leaves no trace.

const DESKTOP = "11111111-1111-4111-8111-111111111111";
const LAPTOP = "22222222-2222-4222-8222-222222222222";

const session = (id: number, day: number): Session => ({
  id,
  gameId: 119171,
  source: "igdb",
  gameName: "Hades",
  exeName: "Hades.exe",
  startedAt: `2026-11-${String(day).padStart(2, "0")}T18:00:00.000Z`,
  endedAt: `2026-11-${String(day).padStart(2, "0")}T18:30:00.000Z`,
  durationSeconds: 1800,
});

/** The fake account server with the calls of signing in and out. */
function accountServerFor(
  server: ReturnType<typeof fakeAccountServer>,
  pc: string,
  code = "481526",
) {
  const calls: string[] = [];
  const api = server.api(pc);
  const signedIn: AccountServer = {
    ...api,
    // The running game on an iPhone: phoneCompanion.test.ts.
    liveWanted: async () => ({ wanted: false }),
    liveState: async () => ({ wanted: false }),
    liveActions: async () => ({ actions: [] }),
    // Links to own lists: ShareListDialog.test.tsx.
    shares: async () => ({ shares: [], open: false }),
    createShare: async () => Promise.reject(new Error("not here")),
    removeShare: async () => null,
    startSignIn: async () => null,
    finishSignIn: async (payload) => {
      if (payload.code !== code) {
        throw new AccountApiError(401, "wrong", { code: "wrong-code" });
      }
      return {
        token: `token-of-${pc}`,
        account: {
          id: "account-1",
          email: payload.email,
          displayName: null,
          createdAt: "2026-11-22T10:00:00.000Z",
          // The PC's install first reached the server in August.
          since: "2026-08-25T09:36:36.527Z",
          card: server.card,
          holds: server.holds,
          title: null,
        },
        device: {
          id: `device-${pc}`,
          name: payload.deviceName,
          installUuid: payload.installUuid,
          kind: "pc",
          createdAt: "2026-11-22T10:00:00.000Z",
          lastSeenAt: "2026-11-22T10:00:00.000Z",
        },
        created: server.version === 0,
      };
    },
    signOut: async () => {
      calls.push("signOut");
      return null;
    },
    startAccountDelete: async () => null,
    deleteAccount: async () => null,
    rename: async () => {
      throw new Error("not in this test");
    },
    updateCard: async (card) => {
      server.card = card;
      return {
        id: "account-1",
        email: "phil@example.com",
        displayName: null,
        createdAt: "2026-11-22T10:00:00.000Z",
        since: "2026-08-25T09:36:36.527Z",
        card,
        holds: server.holds,
        title: null,
      };
    },
    updateHolds: async (holds) => {
      calls.push("updateHolds");
      server.setHolds(holds);
      return {
        id: "account-1",
        email: "phil@example.com",
        displayName: null,
        createdAt: "2026-11-22T10:00:00.000Z",
        since: "2026-08-25T09:36:36.527Z",
        card: server.card,
        holds,
        title: null,
      };
    },
    removeDevice: async () => null,
    signOutOthers: async () => null,
    setTitle: async () => {
      throw new Error("not in this test");
    },
    contributions: async () => ({
      items: [],
      counts: { suggested: 0, verified: 0, pending: 0, rejected: 0 },
    }),
    feedbackReplies: async () => ({ items: [], hasMore: false }),
  };
  return { signedIn, calls };
}

// docs/accounts-plan.md, "Step 6, first part": the mail with the code is in
// the language PlayCounter runs in on that PC.
describe("asking for a sign-in code", () => {
  afterEach(() => applyLanguage("en"));

  it("asks for the mail in the language PlayCounter runs in", async () => {
    const asked: unknown[][] = [];
    const { signedIn } = accountServerFor(fakeAccountServer(), "DESKTOP");
    configureAccountRuntime({
      server: {
        ...signedIn,
        startSignIn: async (...parts) => {
          asked.push(parts);
          return null;
        },
      },
    });

    await applyLanguage("de");
    await requestSignInCode("phil@example.com");
    await applyLanguage("pt-BR");
    await requestSignInCode("phil@example.com");
    expect(asked).toEqual([
      ["phil@example.com", "de"],
      ["phil@example.com", "pt-BR"],
    ]);
  });
});

const invoked = (command: string) =>
  invokeMock.mock.calls.filter((call) => call[0] === command);
const pushed = (server: ReturnType<typeof fakeAccountServer>) =>
  server.requests.flatMap((request) =>
    "push" in request ? request.push.map((change) => change.key) : [],
  );

/** This PC with a small library, as the app holds it after a start. */
function thisPc(installUuid: string, sessions: Session[]) {
  localStorage.clear();
  sessionStorage.clear();
  // The app remembers what it last wrote; the storage was just emptied
  // under it, which never happens while it runs.
  restorePersistedText(null);
  useAppStore.setState(useAppStore.getInitialState(), true);
  useRuntimeLog.setState({ entries: [] });
  useToolUsage.setState({ toolUsage: {} });
  useAppStore.setState({ installUuid, recentSessions: sessions });
  persistAppState(persistableState());
}

/** This PC's storage, which takes no library while `full` is set. */
function storageThatCanBeFull() {
  const real = globalThis.localStorage;
  const storage = { full: false };
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => real.getItem(key),
    removeItem: (key: string) => real.removeItem(key),
    setItem: (key: string, value: string) => {
      if (storage.full && key === STORAGE_KEY)
        throw new DOMException("full", "QuotaExceededError");
      real.setItem(key, value);
    },
    get length() {
      return real.length;
    },
  });
  return storage;
}

const reload = vi.fn();

beforeEach(() => {
  configureAccountRuntime({ app: null });
  setEndedSignIn(null);
  usePlayerCard.setState({ card: null });
  vi.useFakeTimers({
    toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"],
  });
  reload.mockReset();
  vi.stubGlobal("location", { ...window.location, reload });
  invokeMock.mockReset();
  invokeMock.mockImplementation(async (command: string) => {
    if (command === "account_device_name") return "DESKTOP-PHIL";
    if (command === "backup_local_data")
      return "C:\\backups\\before-account.json";
    if (command === "account_token_load") return null;
    return null;
  });
  setAccountSession(null);
});

afterEach(async () => {
  await signOutOfAccount();
  listenToSaves(null);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("without an account", () => {
  it("starts nothing and asks the server nothing", async () => {
    const server = fakeAccountServer();
    configureAccountRuntime({
      server: accountServerFor(server, "DESKTOP").signedIn,
      stateStore: memorySyncState,
    });
    thisPc(DESKTOP, [session(1, 1)]);

    await startAccount();
    useAppStore.setState({ recentSessions: [session(2, 2), session(1, 1)] });
    persistAppState(useAppStore.getState());
    await vi.advanceTimersByTimeAsync(10 * 60_000);

    expect(server.requests).toEqual([]);
    expect(invoked("account_token_load")).toEqual([]);
    expect(useAccount.getState().session).toBeNull();
  });
});

describe("signing in, the account is empty", () => {
  it("moves the library after a yes, keeps the sign-in, and then sends each change", async () => {
    const server = fakeAccountServer();
    const store = memorySyncState();
    configureAccountRuntime({
      server: accountServerFor(server, "DESKTOP").signedIn,
      stateStore: () => store,
    });
    thisPc(DESKTOP, [session(1, 1)]);
    const asked: string[] = [];

    const outcome = await signInWithCode(
      "phil@example.com",
      "481526",
      async (step) => {
        asked.push(step.kind);
        return true;
      },
    );

    expect(asked).toEqual(["move"]);
    expect(outcome).toMatchObject({
      kind: "signed-in",
      status: { state: "synced" },
    });
    expect(server.content("session", "1")).toMatchObject({ id: 1 });
    expect(invoked("account_token_save")).toEqual([
      ["account_token_save", { token: "token-of-DESKTOP" }],
    ]);
    expect(useAccount.getState().session).toMatchObject({
      email: "phil@example.com",
      deviceId: "device-DESKTOP",
    });
    // The PC told the server its own name.
    expect(invoked("account_device_name")).toHaveLength(1);
    // The sign-in is no part of the saved data: a backup must not carry it.
    expect(localStorage.getItem(STORAGE_KEY)).not.toContain("token-of-DESKTOP");

    // A game is played: the save is heard, and only the new session goes out.
    server.requests.length = 0;
    useAppStore.setState({ recentSessions: [session(2, 2), session(1, 1)] });
    persistAppState(useAppStore.getState());
    await vi.advanceTimersByTimeAsync(3_000);
    expect(pushed(server)).toEqual(["2"]);
  });

  it("leaves no trace after a no: signed out again, nothing sent, nothing kept", async () => {
    const server = fakeAccountServer();
    const { signedIn, calls } = accountServerFor(server, "DESKTOP");
    configureAccountRuntime({ server: signedIn, stateStore: memorySyncState });
    thisPc(DESKTOP, [session(1, 1)]);

    const outcome = await signInWithCode(
      "phil@example.com",
      "481526",
      async () => false,
    );

    expect(outcome).toEqual({ kind: "cancelled" });
    expect(calls).toEqual(["signOut"]);
    expect(server.records.size).toBe(0);
    expect(invoked("account_token_save")).toEqual([]);
    expect(useAccount.getState().session).toBeNull();
    // And nothing listens: a later save reaches no server.
    useAppStore.setState({ recentSessions: [session(2, 2), session(1, 1)] });
    persistAppState(useAppStore.getState());
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(pushed(server)).toEqual([]);
  });

  it("says so for a wrong code, and keeps nothing", async () => {
    const server = fakeAccountServer();
    configureAccountRuntime({
      server: accountServerFor(server, "DESKTOP").signedIn,
      stateStore: memorySyncState,
    });
    thisPc(DESKTOP, [session(1, 1)]);
    const confirm = vi.fn(async () => true);

    expect(await signInWithCode("phil@example.com", "000000", confirm)).toEqual(
      {
        kind: "wrong-code",
      },
    );
    expect(confirm).not.toHaveBeenCalled();
    expect(invoked("account_token_save")).toEqual([]);
    expect(useAccount.getState().session).toBeNull();
  });
});

// Phil, 2026-12-26: "Your library moves" with 0 games, 0 hours, 0 sessions.
describe("signing in to a new account on a PC without a library", () => {
  async function askedOn(sessions: Session[]) {
    configureAccountRuntime({
      server: accountServerFor(fakeAccountServer(), "DESKTOP").signedIn,
      stateStore: memorySyncState,
    });
    thisPc(DESKTOP, sessions);
    const asked: JoinQuestionData[] = [];
    await signInWithCode("phil@example.com", "481526", async (question) => {
      asked.push(question);
      return false;
    });
    return asked;
  }

  it("still asks what the account holds, and says that nothing moves", async () => {
    expect(await askedOn([])).toMatchObject([
      { kind: "move", nothingHere: true },
    ]);
  });

  it("says that the library moves when there is one", async () => {
    const [question] = await askedOn([session(1, 1)]);
    expect(question.kind).toBe("move");
    expect(question.nothingHere).toBeFalsy();
  });
});

describe("signing in, the account has a library", () => {
  async function accountWithDesktopLibrary() {
    const server = fakeAccountServer();
    configureAccountRuntime({
      server: accountServerFor(server, "DESKTOP").signedIn,
      stateStore: memorySyncState,
    });
    thisPc(DESKTOP, [session(2, 2), session(1, 1)]);
    await signInWithCode("phil@example.com", "481526", async () => true);
    await signOutOfAccount();
    invokeMock.mockClear();
    server.requests.length = 0;
    return server;
  }

  /** The laptop, with a library of its own, signs in and answers. */
  async function laptopSignsIn(
    server: ReturnType<typeof fakeAccountServer>,
    answer: true | "replace",
  ) {
    const store = memorySyncState();
    configureAccountRuntime({
      server: accountServerFor(server, "LAPTOP").signedIn,
      stateStore: () => store,
    });
    thisPc(LAPTOP, [session(90, 9)]);
    const asked: unknown[] = [];
    const outcome = await signInWithCode(
      "phil@example.com",
      "481526",
      async (step) => {
        asked.push(step);
        return answer;
      },
    );
    return { asked, outcome };
  }

  /** The app starts again from what was saved. */
  async function startAgain() {
    invokeMock.mockImplementation(async (command: string) =>
      command === "account_token_load" ? "token-of-LAPTOP" : null,
    );
    useAppStore.setState(useAppStore.getInitialState(), true);
    hydrate();
    await startAccount();
  }

  // docs/account-merge-plan.md, Part A: a PC that has a library signs in to
  // an account that has one, and its library is added.
  it("asks with what would be added: the account before and after", async () => {
    const server = await accountWithDesktopLibrary();
    const { asked } = await laptopSignsIn(server, true);

    expect(asked).toHaveLength(1);
    expect(asked[0]).toMatchObject({
      kind: "add",
      account: { sessions: 2, trackedSeconds: 3600 },
      here: { sessions: 1, trackedSeconds: 1800 },
      // Nobody has built a library list in this test.
      cards: { account: null, here: null },
      // What the account's player chose: shown, not asked again.
      holds: { notes: true, softwareTime: false },
      preview: {
        before: { sessions: 2, playtimeSeconds: 3600 },
        after: { sessions: 3, playtimeSeconds: 5400 },
      },
    });
  });

  // Found in the real app on 2026-12-01: a scan or a cover that arrives
  // between the write of the joined library and the app's restart saved what
  // the app still held, the PC's old library, over it.
  it.each([
    ["adds its library", true as const, [90, 2, 1]],
    ["takes only the account's library", "replace" as const, [2, 1]],
  ])(
    "pauses saving once the new library is written when it %s: nothing the app still does is saved over it",
    async (_what, answer, sessions) => {
      const server = await accountWithDesktopLibrary();
      const savedWhenPaused: number[][] = [];
      suspendMock.mockReset();
      suspendMock.mockImplementation(() => {
        savedWhenPaused.push(
          (readPersistedRecord().sessions as Session[]).map((item) => item.id),
        );
      });

      await laptopSignsIn(server, answer);

      // Paused with the new library saved, and before the app starts again.
      expect(savedWhenPaused).toEqual([sessions]);
      expect(suspendMock.mock.invocationCallOrder[0]).toBeLessThan(
        reload.mock.invocationCallOrder[0],
      );
      suspendMock.mockReset();
    },
  );

  // The question can stay open for minutes, and the upload takes its time.
  // What the PC tracks meanwhile is its library too.
  it("keeps a session that ended while the question was open: it is in the library the app starts from, and goes to the account", async () => {
    const server = await accountWithDesktopLibrary();
    const store = memorySyncState();
    configureAccountRuntime({
      server: accountServerFor(server, "LAPTOP").signedIn,
      stateStore: () => store,
    });
    thisPc(LAPTOP, [session(90, 9)]);

    const outcome = await signInWithCode(
      "phil@example.com",
      "481526",
      async () => {
        // A game was closed while the player read the window.
        useAppStore.setState({
          recentSessions: [session(91, 10), session(90, 9)],
        });
        persistAppState(useAppStore.getState());
        return true;
      },
    );

    expect(outcome).toMatchObject({ kind: "reloading" });
    const saved = readPersistedRecord().sessions as Session[];
    expect(saved.map((item) => item.id)).toEqual([91, 90, 2, 1]);
    // The app starts again, and its first sync sends that session.
    await startAgain();
    await vi.advanceTimersByTimeAsync(3_000);
    expect(server.content("session", "91")).toMatchObject({ id: 91 });
    expect(server.content("session", "90")).toMatchObject({ id: 90 });
    expect([...server.records.values()].some((record) => record.deleted)).toBe(
      false,
    );
  });

  it("backs up this PC, adds its library to the account and starts the app from both", async () => {
    const server = await accountWithDesktopLibrary();
    const { outcome } = await laptopSignsIn(server, true);

    expect(outcome).toEqual({
      kind: "reloading",
      backupPath: "C:\\backups\\before-account.json",
    });
    // The backup holds what the laptop had, and one file is enough.
    const backups = invoked("backup_local_data");
    expect(backups).toHaveLength(1);
    const backup = backups[0][1] as { contents: string };
    expect(JSON.parse(backup.contents).data.sessions).toEqual([session(90, 9)]);
    // The account has the laptop's session now, next to the desktop's.
    expect(server.content("session", "90")).toMatchObject({ id: 90 });
    expect(server.content("session", "1")).toMatchObject({ id: 1 });
    // The saved data is both libraries, with the laptop's own install id.
    const saved = readPersistedRecord();
    expect(saved.sessions).toEqual([
      session(90, 9),
      session(2, 2),
      session(1, 1),
    ]);
    expect(saved.installUuid).toBe(LAPTOP);
    expect(reload).toHaveBeenCalledOnce();
    expect(invoked("account_token_save")).toHaveLength(1);

    // The app starts again: it loads both and sends nothing a second time.
    server.requests.length = 0;
    await startAgain();
    expect(useAppStore.getState().recentSessions).toEqual([
      session(90, 9),
      session(2, 2),
      session(1, 1),
    ]);
    expect(useAccount.getState().status).toMatchObject({ state: "synced" });
    expect(pushed(server)).toEqual([]);
  });

  it("holds back the popups of the start after the library was added", async () => {
    const server = await accountWithDesktopLibrary();
    await laptopSignsIn(server, true);
    expect(readPersistedRecord()).toMatchObject({
      suppressStartupNotificationsOnce: true,
      suppressContributionNotificationsOnce: true,
    });
  });

  it("takes only the account's library on the second answer: backs up this PC, adds nothing", async () => {
    const server = await accountWithDesktopLibrary();
    const { outcome } = await laptopSignsIn(server, "replace");

    expect(outcome).toEqual({
      kind: "reloading",
      backupPath: "C:\\backups\\before-account.json",
    });
    // The backup holds what the laptop had.
    const backup = invoked("backup_local_data")[0][1] as { contents: string };
    expect(JSON.parse(backup.contents).data.sessions).toEqual([session(90, 9)]);
    // The saved data is the account's now, with the laptop's own install id.
    const saved = readPersistedRecord();
    expect(saved.sessions).toEqual([session(2, 2), session(1, 1)]);
    expect(saved.installUuid).toBe(LAPTOP);
    expect(reload).toHaveBeenCalledOnce();
    expect(invoked("account_token_save")).toHaveLength(1);
    expect(pushed(server)).toEqual([]);

    // The app starts again: it loads what it took and sends nothing back.
    await startAgain();
    expect(useAppStore.getState().recentSessions).toEqual([
      session(2, 2),
      session(1, 1),
    ]);
    expect(useAccount.getState().status).toMatchObject({ state: "synced" });
    expect(pushed(server)).toEqual([]);
    expect(server.content("session", "90")).toBeUndefined();
  });

  // Phil, 2026-12-26: signed out and in again, the window offered to add
  // "+0" to the account.
  it("asks nothing when the account already has all of this PC's library: signed out and in again", async () => {
    const server = await accountWithDesktopLibrary();
    const store = memorySyncState();
    configureAccountRuntime({
      server: accountServerFor(server, "DESKTOP").signedIn,
      stateStore: () => store,
    });
    const confirm = vi.fn(async () => false);

    const outcome = await signInWithCode("phil@example.com", "481526", confirm);

    expect(confirm).not.toHaveBeenCalled();
    expect(outcome).toMatchObject({ kind: "reloading" });
    expect(pushed(server)).toEqual([]);
    expect(readPersistedRecord()).toMatchObject({
      sessions: [session(2, 2), session(1, 1)],
      installUuid: DESKTOP,
    });
    expect(invoked("account_token_save")).toHaveLength(1);

    // The app starts again: signed in, the same library, and no card that
    // says something was added.
    await startAgain();
    expect(useAccount.getState().status).toMatchObject({ state: "synced" });
    expect(useAppStore.getState().recentSessions).toEqual([
      session(2, 2),
      session(1, 1),
    ]);
    expect(takeAddedNotice()).toBeNull();
    expect(pushed(server)).toEqual([]);
  });

  // Phil, 2026-12-26: only a sign-in that changes nothing in the account is
  // silent. A tier list, a rating or a cover is a change.
  const HADES = { gameId: 7, igdbId: 7, source: "igdb" as const };
  const rated = (tier: "S" | "F") => ({
    "igdb#7": {
      game: { ...HADES, gameName: "Hades" },
      playthroughs: [{ id: "p1", name: "First run", startedAt: "2026-12-01" }],
      shelfIds: [],
      counters: [{ id: "c1", name: "Deaths" }],
      tier,
      tierAt: tier === "S" ? "2026-12-01T10:00:00Z" : "2026-12-05T10:00:00Z",
    },
  });
  const theirList = () =>
    newOwnList("theirs", "Soulslikes", "2026-12-01T10:00:00Z");

  it.each([
    ["the same account", "account-1"],
    ["another account", "previous"],
    ["no account", null],
  ])(
    "asks when a tier list is new, on a PC that was last in %s",
    async (_what, owner) => {
      const server = await accountWithDesktopLibrary();
      if (owner) localStorage.setItem("playcounter:software-owner", owner);
      else localStorage.removeItem("playcounter:software-owner");
      useAppStore.setState({ tierLists: [theirList()] });
      persistAppState(useAppStore.getState());
      const confirm = vi.fn(async (_question: JoinQuestionData) => false);

      const outcome = await signInWithCode(
        "phil@example.com",
        "481526",
        confirm,
      );

      expect(confirm).toHaveBeenCalledOnce();
      expect(confirm.mock.calls[0][0]).toMatchObject({
        kind: "add",
        preview: { also: { lists: ["Soulslikes"], decided: [], details: [] } },
      });
      expect(outcome).toEqual({ kind: "cancelled" });
      expect(pushed(server)).toEqual([]);
    },
  );

  it("asks nothing when lists, ratings, counters and covers are in the account already, and asks once one changed", async () => {
    const server = fakeAccountServer();
    configureAccountRuntime({
      server: accountServerFor(server, "DESKTOP").signedIn,
      stateStore: memorySyncState,
    });
    thisPc(DESKTOP, [session(1, 1)]);
    useAppStore.setState({
      tierLists: [theirList()],
      gameJournals: rated("S") as never,
      customCoverArt: { "igdb#7": "https://images.example/7.jpg" },
    });
    persistAppState(useAppStore.getState());
    await signInWithCode("phil@example.com", "481526", async () => true);
    await signOutOfAccount();

    const confirm = vi.fn(async (_question: JoinQuestionData) => false);
    await signInWithCode("phil@example.com", "481526", confirm);
    expect(confirm).not.toHaveBeenCalled();
    await signOutOfAccount();

    useAppStore.setState({ gameJournals: rated("F") as never });
    persistAppState(useAppStore.getState());
    await signInWithCode("phil@example.com", "481526", confirm);
    expect(confirm).toHaveBeenCalledOnce();
    expect(confirm.mock.calls[0][0]).toMatchObject({
      preview: { also: { lists: [], decided: ["igdb#7"], details: [] } },
    });
  });

  it("asks when this PC tracked something while it was signed out", async () => {
    const server = await accountWithDesktopLibrary();
    useAppStore.setState({
      recentSessions: [session(3, 3), session(2, 2), session(1, 1)],
    });
    persistAppState(useAppStore.getState());
    const confirm = vi.fn(async () => false);

    const outcome = await signInWithCode("phil@example.com", "481526", confirm);

    expect(confirm).toHaveBeenCalledOnce();
    expect(outcome).toEqual({ kind: "cancelled" });
  });

  // Phil, 2026-12-26: a new PC, or one that was reset, has nothing the
  // account's library could replace.
  describe("on a PC without a library", () => {
    async function emptyPcSignsIn(prepare: () => void = () => {}) {
      const server = await accountWithDesktopLibrary();
      const store = memorySyncState();
      configureAccountRuntime({
        server: accountServerFor(server, "LAPTOP").signedIn,
        stateStore: () => store,
      });
      thisPc(LAPTOP, []);
      prepare();
      persistAppState(persistableState());
      const asked: string[] = [];
      const outcome = await signInWithCode(
        "phil@example.com",
        "481526",
        async (step) => {
          asked.push(step.kind);
          return false;
        },
      );
      return { server, asked, outcome };
    }
    const spotify = { "spotify.exe": { days: { "2026-12-26": 600 } } };

    it("loads the account's library without asking", async () => {
      const { server, asked, outcome } = await emptyPcSignsIn();
      expect(asked).toEqual([]);
      expect(outcome).toMatchObject({ kind: "reloading" });
      expect(readPersistedRecord()).toMatchObject({
        sessions: [session(2, 2), session(1, 1)],
        installUuid: LAPTOP,
      });
      await startAgain();
      expect(useAccount.getState().status).toMatchObject({ state: "synced" });
      expect(pushed(server)).toEqual([]);
    });

    it("asks when My Games shows a game whose file was found here", async () => {
      const { asked, outcome } = await emptyPcSignsIn(() =>
        useAppStore.setState({
          exeCache: new Map([
            [
              "celeste.exe",
              {
                exeName: "celeste.exe",
                state: "matched",
                gameId: 26226,
                source: "igdb",
                gameName: "Celeste",
                lastCheckedAt: "2026-12-26T10:00:00.000Z",
              },
            ],
          ]),
        }),
      );
      expect(asked).toEqual(["replace"]);
      expect(outcome).toEqual({ kind: "cancelled" });
    });

    it("asks when this PC counted software time of its own, which would go", async () => {
      const { asked } = await emptyPcSignsIn(() =>
        useToolUsage.setState({ toolUsage: spotify }),
      );
      expect(asked).toEqual(["replace"]);
    });

    it("asks when the software time here is another account's", async () => {
      const { asked } = await emptyPcSignsIn(() => {
        useToolUsage.setState({ toolUsage: spotify });
        localStorage.setItem("playcounter:software-owner", "previous");
      });
      expect(asked).toEqual(["replace"]);
    });

    it("does not ask when the software time is the same account's: it stays", async () => {
      const { asked } = await emptyPcSignsIn(() => {
        useToolUsage.setState({ toolUsage: spotify });
        localStorage.setItem("playcounter:software-owner", "account-1");
      });
      expect(asked).toEqual([]);
      expect(readPersistedRecord().toolUsage).toEqual(spotify);
    });
  });

  it("changes nothing after a no", async () => {
    const server = await accountWithDesktopLibrary();
    const { signedIn, calls } = accountServerFor(server, "LAPTOP");
    configureAccountRuntime({ server: signedIn, stateStore: memorySyncState });
    thisPc(LAPTOP, [session(90, 9)]);

    const outcome = await signInWithCode(
      "phil@example.com",
      "481526",
      async () => false,
    );

    expect(outcome).toEqual({ kind: "cancelled" });
    expect(calls).toEqual(["signOut"]);
    expect(readPersistedRecord().sessions).toEqual([session(90, 9)]);
    expect(invoked("backup_local_data")).toEqual([]);
    expect(reload).not.toHaveBeenCalled();
    expect(useAccount.getState().session).toBeNull();
  });
});

describe("software time across sign-ins", () => {
  it("does not keep a new sign-in over the old library when saving fails", async () => {
    const server = fakeAccountServer();
    const { signedIn } = accountServerFor(server, "DESKTOP");
    configureAccountRuntime({ server: signedIn, stateStore: memorySyncState });
    await server.api("LAPTOP").push([
      {
        kind: "session",
        key: "2",
        content: session(2, 2),
        baseVersion: 0,
      },
    ]);
    thisPc(DESKTOP, [session(1, 1)]);
    const real = localStorage;
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => real.getItem(key),
      removeItem: (key: string) => real.removeItem(key),
      setItem(key: string, value: string) {
        if (key === STORAGE_KEY)
          throw new DOMException("full", "QuotaExceededError");
        real.setItem(key, value);
      },
    });
    const outcome = await signInWithCode(
      "phil@example.com",
      "481526",
      async () => "replace",
    );
    expect(outcome.kind).toBe("failed");
    expect(reload).not.toHaveBeenCalled();
    expect(useAccount.getState().session).toBeNull();
    expect(invoked("account_token_clear")).toHaveLength(1);
    expect(readPersistedRecord().sessions).toEqual([session(1, 1)]);
  });

  it.each(["replace", "add", "new"] as const)(
    "keeps the previous account's usage out of the next one (%s)",
    async (choice) => {
      const server = fakeAccountServer();
      const known = memorySyncState();
      const { signedIn } = accountServerFor(server, "DESKTOP");
      configureAccountRuntime({ server: signedIn, stateStore: () => known });
      thisPc(DESKTOP, [session(1, 1)]);
      setAccountSession({
        accountId: "previous",
        email: "other@example.com",
        displayName: null,
        since: "2026-11-22T10:00:00.000Z",
        deviceId: "old",
        deviceName: "DESKTOP",
      });
      const previous = { "old.exe": { days: { "2026-11-22": 600 } } };
      useToolUsage.setState({ toolUsage: previous });
      persistAppState(persistableState());
      await signOutOfAccount();
      expect(useToolUsage.getState().toolUsage).toEqual(previous);
      if (choice !== "new") {
        await server.api("DESKTOP").push([
          {
            kind: "tool-time",
            key: `${DESKTOP}:2026-11:mine.exe`,
            content: { days: { "2026-11-21": 123 } },
            baseVersion: 0,
          },
        ]);
      }
      const outcome = await signInWithCode(
        "phil@example.com",
        "481526",
        async () =>
          choice === "new"
            ? { holds: { notes: true, softwareTime: true } }
            : choice === "replace"
              ? "replace"
              : true,
      );
      expect(outcome.kind).toBe("reloading");
      expect(invoked("backup_local_data")).toHaveLength(1);
      expect(readPersistedRecord().toolUsage).toEqual(
        choice === "new"
          ? {}
          : {
              "mine.exe": { days: { "2026-11-21": 123 } },
            },
      );
      invokeMock.mockResolvedValue("token-of-DESKTOP");
      useAppStore.setState(useAppStore.getInitialState(), true);
      hydrate();
      await startAccount();
      await syncNow();
      expect(pushed(server).some((key) => key.endsWith(":old.exe"))).toBe(
        false,
      );
    },
  );
});

describe("the numbers of the player's card", () => {
  it("keeps the last good card when a PC starts with a partial library", async () => {
    const server = fakeAccountServer();
    const known = memorySyncState();
    configureAccountRuntime({
      server: accountServerFor(server, "DESKTOP").signedIn,
      stateStore: () => known,
    });
    thisPc(DESKTOP, [session(1, 1)]);
    await known.save(
      new Map(
        Array.from({ length: 341 }, (_, i) => [
          `import steam:${i}`,
          { version: i + 1, hash: "prior", here: true },
        ]),
      ),
      341,
    );
    server.card = { games: 354, sessions: 336, playtimeSeconds: 36_489_035 };
    setAccountSession({
      accountId: "account-1",
      email: "phil@example.com",
      displayName: null,
      since: "2026-11-22T10:00:00.000Z",
      deviceId: "device-DESKTOP",
      deviceName: "DESKTOP",
    });
    invokeMock.mockResolvedValue("token-of-DESKTOP");
    const partial = { ...buildPlayerCard([], () => ({})), games: 13 };
    usePlayerCard.setState({ card: partial });
    await startAccount();
    expect(useAccount.getState().status).toMatchObject({
      state: "stopped",
      reason: "data-missing",
    });
    await vi.advanceTimersByTimeAsync(6_000);
    expect(server.card.games).toBe(354);
    usePlayerCard.setState({ card: { ...partial, games: 14 } });
    await refreshAccount();
    await vi.advanceTimersByTimeAsync(6_000);
    expect(server.card.games).toBe(354);
    expect(pushed(server)).toEqual([]);
  });

  it("rechecks a queued card when sync fails and retries after recovery", async () => {
    const server = fakeAccountServer();
    configureAccountRuntime({
      server: accountServerFor(server, "DESKTOP").signedIn,
      stateStore: memorySyncState,
    });
    thisPc(DESKTOP, [session(1, 1)]);
    usePlayerCard.setState({ card: library });
    await signInWithCode("phil@example.com", "481526", async () => true);
    server.failing = "offline";
    server.failAfter = 0;
    await syncNow();
    expect(useAccount.getState().status?.state).toBe("offline");
    await vi.advanceTimersByTimeAsync(6_000);
    expect(server.card).toBeNull();
    server.failing = null;
    server.failAfter = Infinity;
    await syncNow();
    await vi.advanceTimersByTimeAsync(6_000);
    expect(server.card?.games).toBe(library.games);
  });

  it("waits for the latest save even if the previous card timer fires first", async () => {
    const server = fakeAccountServer();
    configureAccountRuntime({
      server: accountServerFor(server, "DESKTOP").signedIn,
      stateStore: memorySyncState,
    });
    thisPc(DESKTOP, [session(1, 1)]);
    usePlayerCard.setState({ card: library });
    await signInWithCode("phil@example.com", "481526", async () => true);
    await vi.advanceTimersByTimeAsync(4_000);
    useAppStore.setState({ recentSessions: [session(2, 2), session(1, 1)] });
    persistAppState(persistableState());
    usePlayerCard.setState({ card: { ...library, games: 252 } });
    // The card is due at 5s, the new save syncs at 6s.
    await vi.advanceTimersByTimeAsync(1_500);
    expect(server.card).toBeNull();
    await vi.advanceTimersByTimeAsync(6_000);
    expect(server.card).toMatchObject({ games: 252, sessions: 2 });
  });

  // As My Games shows them: 251 games and 1,284 hours, most of them from
  // launcher imports, with only 2 sessions tracked here.
  const library = {
    ...buildPlayerCard([], () => ({})),
    playtimeSeconds: 1_284 * 3600,
    games: 251,
  };

  it("are what the question before the move shows, not only the tracked sessions", async () => {
    const server = fakeAccountServer();
    configureAccountRuntime({
      server: accountServerFor(server, "DESKTOP").signedIn,
      stateStore: memorySyncState,
    });
    thisPc(DESKTOP, [session(2, 2), session(1, 1)]);
    usePlayerCard.setState({ card: library });
    const asked: unknown[] = [];

    await signInWithCode("phil@example.com", "481526", async (step) => {
      asked.push(step);
      return false;
    });

    expect(asked).toEqual([
      {
        kind: "move",
        here: { sessions: 2, trackedSeconds: 3600 },
        cards: {
          account: null,
          here: { games: 251, playtimeSeconds: 1_284 * 3600, sessions: 2 },
        },
        holds: { notes: true, softwareTime: false },
      },
    ]);
  });

  it("go to the account after the library moved in, and again when they change", async () => {
    const server = fakeAccountServer();
    configureAccountRuntime({
      server: accountServerFor(server, "DESKTOP").signedIn,
      stateStore: memorySyncState,
    });
    thisPc(DESKTOP, [session(2, 2), session(1, 1)]);
    usePlayerCard.setState({ card: library });
    await signInWithCode("phil@example.com", "481526", async () => true);

    await vi.advanceTimersByTimeAsync(6_000);
    expect(server.card).toEqual({
      games: 251,
      playtimeSeconds: 1_284 * 3600,
      sessions: 2,
    });

    // A game is added and played.
    useAppStore.setState({
      recentSessions: [session(3, 3), session(2, 2), session(1, 1)],
    });
    usePlayerCard.setState({
      card: { ...library, games: 252, playtimeSeconds: 1_285 * 3600 },
    });
    await vi.advanceTimersByTimeAsync(6_000);
    expect(server.card).toEqual({
      games: 252,
      playtimeSeconds: 1_285 * 3600,
      sessions: 3,
    });
  });

  it("are shown for the account to a second PC before it takes the library", async () => {
    const server = fakeAccountServer();
    configureAccountRuntime({
      server: accountServerFor(server, "DESKTOP").signedIn,
      stateStore: memorySyncState,
    });
    thisPc(DESKTOP, [session(2, 2), session(1, 1)]);
    usePlayerCard.setState({ card: library });
    await signInWithCode("phil@example.com", "481526", async () => true);
    await vi.advanceTimersByTimeAsync(6_000);
    await signOutOfAccount();

    configureAccountRuntime({
      server: accountServerFor(server, "LAPTOP").signedIn,
      stateStore: memorySyncState,
    });
    thisPc(LAPTOP, [session(90, 9)]);
    usePlayerCard.setState({
      card: { ...library, playtimeSeconds: 1800, games: 1 },
    });
    const asked: { cards?: unknown }[] = [];
    await signInWithCode("phil@example.com", "481526", async (step) => {
      asked.push(step);
      return false;
    });

    expect(asked[0].cards).toEqual({
      account: { games: 251, playtimeSeconds: 1_284 * 3600, sessions: 2 },
      here: { games: 1, playtimeSeconds: 1800, sessions: 1 },
    });
  });

  it("are never sent by a PC without an account", async () => {
    const server = fakeAccountServer();
    configureAccountRuntime({
      server: accountServerFor(server, "DESKTOP").signedIn,
      stateStore: memorySyncState,
    });
    thisPc(DESKTOP, [session(1, 1)]);
    usePlayerCard.setState({ card: library });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(server.card).toBeNull();
  });
});

// docs/visit-mode-plan.md (Phil, 2026-11-30): signing in on someone else's
// PC. The owner's PlayCounter is put aside, never backed up, and never goes
// into the guest's account; the account's library is loaded without asking.
describe("a visit: signing in on someone else's PC", () => {
  const OWNER = "33333333-3333-4333-8333-333333333333";
  /** What Rust holds aside during the visit. */
  let parked: string | null;
  let kinds: (string | undefined)[];

  beforeEach(() => {
    parked = null;
    kinds = [];
    relaunchMock.mockReset();
    const plain = invokeMock.getMockImplementation()!;
    invokeMock.mockImplementation(async (command: string, args?: unknown) => {
      if (command === "visit_park") {
        parked = (args as { state: string }).state;
        return null;
      }
      if (command === "visit_parked_state") return parked;
      if (command === "visit_unpark") {
        parked = null;
        return null;
      }
      return plain(command, args);
    });
  });
  afterEach(() => {
    localStorage.clear();
  });

  /** The guest's account, with the library of their own desktop. */
  async function guestsAccount() {
    const server = fakeAccountServer();
    configureAccountRuntime({
      server: accountServerFor(server, "DESKTOP").signedIn,
      stateStore: memorySyncState,
    });
    thisPc(DESKTOP, [session(2, 2), session(1, 1)]);
    await signInWithCode("phil@example.com", "481526", async () => true);
    await signOutOfAccount();
    invokeMock.mockClear();
    server.requests.length = 0;
    return server;
  }

  /** The PC Bang's PC, with its owner's library and settings. */
  function ownersPc(server: ReturnType<typeof fakeAccountServer>) {
    const pc = accountServerFor(server, "OWNER");
    const finish = pc.signedIn.finishSignIn;
    pc.signedIn.finishSignIn = async (payload) => {
      kinds.push(payload.kind);
      return finish(payload);
    };
    const store = memorySyncState();
    configureAccountRuntime({ server: pc.signedIn, stateStore: () => store });
    thisPc(OWNER, [session(90, 9)]);
    useAppStore.setState({
      settings: { ...useAppStore.getState().settings, launchOnStartup: false },
    });
    persistAppState(useAppStore.getState());
    return pc;
  }

  it("puts the owner's PlayCounter aside and loads the account's library, without asking or a backup", async () => {
    const server = await guestsAccount();
    ownersPc(server);
    const asked: unknown[] = [];

    const outcome = await signInWithCode(
      "phil@example.com",
      "481526",
      async (step) => {
        asked.push(step);
        return true;
      },
      { visit: true },
    );

    expect(kinds).toEqual(["visit"]);
    expect(asked).toEqual([]);
    expect(outcome).toEqual({ kind: "reloading", backupPath: null });
    expect(invoked("backup_local_data")).toEqual([]);
    // The owner's library waits aside.
    const aside = JSON.parse(parked!) as Record<string, string>;
    expect(JSON.parse(aside[STORAGE_KEY]).sessions).toEqual([session(90, 9)]);
    // The account's library, with the PC's install id and settings only.
    const saved = readPersistedRecord();
    expect(saved.sessions).toEqual([session(2, 2), session(1, 1)]);
    expect(saved.installUuid).toBe(OWNER);
    expect(
      (saved.settings as { launchOnStartup: boolean }).launchOnStartup,
    ).toBe(false);
    expect(invoked("account_token_save")).toHaveLength(1);
    expect(useAccount.getState().session?.visit).toBe(true);
    expect(pushed(server)).toEqual([]);
    expect(reload).toHaveBeenCalledOnce();
  });

  it("starts an empty account empty: the owner's library never goes into it", async () => {
    const server = fakeAccountServer();
    ownersPc(server);

    await signInWithCode("phil@example.com", "481526", async () => true, {
      visit: true,
    });

    expect(readPersistedRecord().sessions ?? []).toEqual([]);
    expect(pushed(server)).toEqual([]);
    expect(server.content("session", "90")).toBeUndefined();
  });

  async function runningVisit() {
    const server = await guestsAccount();
    const { calls, signedIn } = ownersPc(server);
    await signInWithCode("phil@example.com", "481526", async () => true, {
      visit: true,
    });
    const native = invokeMock.getMockImplementation()!;
    invokeMock.mockImplementation((command: string, args?: unknown) =>
      command === "account_token_load" ? Promise.resolve("token-of-OWNER") : native(command, args),
    );
    useAppStore.setState(useAppStore.getInitialState(), true);
    hydrate();
    await startAccount({ load: loadSavedDataWhileRunning, finishVisitPlay });
    calls.length = 0;
    return { server, calls, signedIn };
  }

  it("prevents a delayed account response from restoring the guest after sign-out", async () => {
    const { signedIn } = await runningVisit();
    const account = await signedIn.account();
    let release!: () => void;
    signedIn.account = () => new Promise((resolve) => {
      release = () => resolve(account);
    });
    const pending = refreshAccount();
    expect(await downloadAccountData()).toBe(false);
    expect(invoked("pick_and_write_json_file")).toEqual([]);
    expect(await endVisitHere()).toBe(true);
    release();
    await pending;
    expect(localStorage.getItem("playcounter:account")).toBeNull();
    expect(readPersistedRecord().sessions).toEqual([session(90, 9)]);
  });

  it("keeps a failed visit upload for retry, including pending and active play", async () => {
    const { server, calls } = await runningVisit();
    const now = Date.now();
    useAppStore.setState({
      recentSessions: [session(3, 3), ...useAppStore.getState().recentSessions],
      activeSessions: [{
        id: 4, gameId: 119171, source: "igdb", gameName: "Hades", exeName: "Hades.exe",
        startedAt: new Date(now - 600_000).toISOString(),
        checkpointedAt: new Date(now).toISOString(), coverUrl: "", timer: true,
      }],
    });
    persistAppState(persistableState());
    server.failing = "offline";
    server.failAfter = 0;
    expect(await endVisitHere()).toBe(false);
    expect(calls).toEqual([]);
    expect(invoked("visit_unpark")).toEqual([]);
    expect(useAppStore.getState().activeSessions).toEqual([]);
    expect(useAppStore.getState().recentSessions.map((entry) => entry.id)).toContain(4);
    expect(localStorage.getItem("playcounter:visit")).not.toBeNull();
    server.failing = null;
    expect(await endVisitHere()).toBe(true);
    expect(calls).toEqual(["signOut"]);
    expect(server.content("session", "3")).toMatchObject({ id: 3 });
    expect(server.content("session", "4")).toMatchObject({ id: 4, durationSeconds: 600 });
    expect(readPersistedRecord().sessions).toEqual([session(90, 9)]);
  });

  it("allows explicit discard after a failed guest upload", async () => {
    const { server } = await runningVisit();
    server.failing = "offline";
    server.failAfter = 0;
    useAppStore.setState({ recentSessions: [session(3, 3)] });
    persistAppState(persistableState());
    expect(await endVisitHere()).toBe(false);
    expect(await endVisitHere({ discard: true })).toBe(true);
    expect(server.content("session", "3")).toBeUndefined();
    expect(readPersistedRecord().sessions).toEqual([session(90, 9)]);
  });

  it("sends a change made during the final upload before revoking the guest token", async () => {
    const { server, calls, signedIn } = await runningVisit();
    const save = (id: number) => {
      useAppStore.setState((state) => ({
        recentSessions: [session(id, id), ...state.recentSessions],
      }));
      persistAppState(persistableState());
    };
    const push = signedIn.push;
    vi.spyOn(signedIn, "push").mockImplementationOnce(async (changes) => {
      save(4);
      expect(calls).toEqual([]);
      return push(changes);
    });
    save(3);
    const ending = endVisitHere();
    expect(endVisitHere()).toBe(ending);
    expect(await ending).toBe(true);
    expect(server.content("session", "3")).toMatchObject({ id: 3 });
    expect(server.content("session", "4")).toMatchObject({ id: 4 });
    expect(calls).toEqual(["signOut"]);
  });

  it("allows a large guest deletion without a permanent owner backup", async () => {
    const { server } = await runningVisit();
    const extra = Array.from({ length: 20 }, (_, i) => session(i + 3, i + 3));
    useAppStore.setState({ recentSessions: [...extra, ...useAppStore.getState().recentSessions] });
    persistAppState(persistableState());
    await syncNow();
    await server.api("DESKTOP").push(extra.map(({ id }) => ({
      kind: "session", key: String(id), deleted: true as const,
      baseVersion: server.records.get("session " + id)!.version,
    })));
    await syncNow();
    expect(useAppStore.getState().recentSessions).toHaveLength(2);
    expect(invoked("backup_local_data")).toEqual([]);
    expect(await endVisitHere()).toBe(true);
    expect(readPersistedRecord().sessions).toEqual([session(90, 9)]);
  });

  it("ends at sign-out: tells the server, brings the owner's PlayCounter back and starts it again", async () => {
    const server = await guestsAccount();
    const { calls } = ownersPc(server);
    await signInWithCode("phil@example.com", "481526", async () => true, {
      visit: true,
    });
    // The app loads the visit.
    invokeMock.mockImplementation(async (command: string, args?: unknown) => {
      if (command === "account_token_load") return "token-of-OWNER";
      if (command === "visit_parked_state") return parked;
      if (command === "visit_unpark") {
        parked = null;
        return null;
      }
      return command === "visit_park" ? (parked = (args as { state: string }).state, null) : null;
    });
    useAppStore.setState(useAppStore.getInitialState(), true);
    hydrate();
    await startAccount();
    calls.length = 0;

    await endVisitHere();

    expect(calls).toEqual(["signOut"]);
    expect(suspendMock).toHaveBeenCalled();
    expect(invoked("visit_unpark")).toHaveLength(1);
    expect(readPersistedRecord().sessions).toEqual([session(90, 9)]);
    expect(localStorage.getItem("playcounter:visit")).toBeNull();
    expect(relaunchMock).toHaveBeenCalledOnce();
  });

  it("ends when another device removed it: nothing of the guest's waits for a new sign-in", async () => {
    const server = await guestsAccount();
    const { calls } = ownersPc(server);
    await signInWithCode("phil@example.com", "481526", async () => true, {
      visit: true,
    });
    invokeMock.mockImplementation(async (command: string) => {
      if (command === "account_token_load") return "token-of-OWNER";
      if (command === "visit_parked_state") return parked;
      if (command === "visit_unpark") {
        parked = null;
        return null;
      }
      return null;
    });
    useAppStore.setState(useAppStore.getInitialState(), true);
    hydrate();
    await startAccount();
    calls.length = 0;

    server.failing = "signed-out";
    server.failAfter = 0;
    useAppStore.setState({ recentSessions: [session(3, 3)] });
    persistAppState(useAppStore.getState());
    await vi.advanceTimersByTimeAsync(3_000);

    // The server ended it already: it is not asked again.
    expect(calls).toEqual([]);
    expect(invoked("visit_unpark")).toHaveLength(1);
    expect(readPersistedRecord().sessions).toEqual([session(90, 9)]);
    expect(endedSignIn()).toBeNull();
    expect(relaunchMock).toHaveBeenCalledOnce();
  });
});

describe("signing out", () => {
  it("waits for token cleanup before accepting the next sign-in", async () => {
    const { signedIn } = accountServerFor(fakeAccountServer(), "DESKTOP");
    configureAccountRuntime({ server: signedIn, stateStore: memorySyncState });
    thisPc(DESKTOP, [session(1, 1)]);
    await signInWithCode("phil@example.com", "481526", async () => true);
    const native = invokeMock.getMockImplementation()!;
    let finish!: () => void;
    invokeMock.mockImplementation((command: string, args?: unknown) => {
      if (command !== "account_token_clear") return native(command, args);
      return new Promise<void>((resolve) => {
        finish = resolve;
      });
    });
    const ending = signOutOfAccount();
    await vi.advanceTimersByTimeAsync(1);
    const next = vi.spyOn(signedIn, "finishSignIn");
    const starting = signInWithCode("phil@example.com", "481526", async () => true);
    await vi.advanceTimersByTimeAsync(1);
    expect(next).not.toHaveBeenCalled();
    invokeMock.mockImplementation(native);
    finish();
    await Promise.all([ending, starting]);
    expect(next).toHaveBeenCalledOnce();
    next.mockRestore();
  });

  it("invalidates a slow pull and queued triggers before remote sign-out completes", async () => {
    const server = fakeAccountServer();
    const { signedIn } = accountServerFor(server, "DESKTOP");
    const load = vi.fn();
    configureAccountRuntime({ server: signedIn, stateStore: memorySyncState, app: { load } });
    thisPc(DESKTOP, [session(1, 1)]);
    await signInWithCode("phil@example.com", "481526", async () => true);
    await server.api("LAPTOP").push([
      { kind: "session", key: "2", baseVersion: 0, content: session(2, 2) },
    ]);
    const pull = signedIn.pull;
    let release!: () => void;
    signedIn.pull = vi.fn((after: number) => new Promise<Awaited<ReturnType<typeof pull>>>((resolve) => {
      release = () => resolve(pull(after));
    }));
    let finish!: () => void;
    signedIn.signOut = () => new Promise((resolve) => {
      finish = () => resolve(null);
    });
    const first = syncNow();
    await vi.advanceTimersByTimeAsync(1);
    const queued = syncNow();
    const ending = signOutOfAccount();
    expect(useAccount.getState().session).toBeNull();
    release();
    expect(await Promise.all([first, queued])).toEqual([null, null]);
    finish();
    await ending;
    expect(signedIn.pull).toHaveBeenCalledOnce();
    expect(load).not.toHaveBeenCalled();
  });

  it("keeps the library on this PC, removes the sign-in and stops sending", async () => {
    const server = fakeAccountServer();
    const { signedIn, calls } = accountServerFor(server, "DESKTOP");
    configureAccountRuntime({ server: signedIn, stateStore: memorySyncState });
    thisPc(DESKTOP, [session(1, 1)]);
    await signInWithCode("phil@example.com", "481526", async () => true);
    server.requests.length = 0;
    calls.length = 0;

    await signOutOfAccount();

    expect(calls).toEqual(["signOut"]);
    expect(invoked("account_token_clear")).toHaveLength(1);
    expect(useAccount.getState().session).toBeNull();
    expect(readPersistedRecord().sessions).toEqual([session(1, 1)]);
    useAppStore.setState({ recentSessions: [session(2, 2), session(1, 1)] });
    persistAppState(useAppStore.getState());
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(server.requests).toEqual([]);
    // The account keeps what it had.
    expect(server.content("session", "1")).toMatchObject({ id: 1 });
  });
});

// docs/accounts-plan.md, "The player chooses what the account holds".
describe("the player chooses what the account holds", () => {
  const withNotes = (id: number, day: number, note: string) => ({
    ...session(id, day),
    note,
  });
  const softwareTimeIn = (server: ReturnType<typeof fakeAccountServer>) =>
    [...server.records.values()].filter(
      (record) => record.kind === "tool-time" && !record.deleted,
    );
  function pcWithNotesAndSoftware() {
    thisPc(DESKTOP, [withNotes(1, 1, "Got to Elysium")]);
    useToolUsage.setState({
      toolUsage: { "discord.exe": { days: { "2026-11-22": 600 } } },
    });
    persistAppState(persistableState());
  }

  it("is asked with a new account, and nothing that was not chosen is sent", async () => {
    const server = fakeAccountServer();
    const { signedIn, calls } = accountServerFor(server, "DESKTOP");
    configureAccountRuntime({ server: signedIn, stateStore: memorySyncState });
    pcWithNotesAndSoftware();

    const asked: unknown[] = [];
    const outcome = await signInWithCode(
      "phil@example.com",
      "481526",
      async (question) => {
        asked.push(question.holds);
        // Before the answer nothing was sent.
        expect(server.records.size).toBe(0);
        return { holds: { notes: false, softwareTime: false } };
      },
    );

    expect(outcome.kind).toBe("signed-in");
    // What a new account is set to, shown in the question.
    expect(asked).toEqual([{ notes: true, softwareTime: false }]);
    expect(calls).toContain("updateHolds");
    expect(server.holds).toEqual({ notes: false, softwareTime: false });
    expect(server.content("session", "1")).toMatchObject({ id: 1 });
    expect(server.content("session", "1")).not.toHaveProperty("note");
    expect(softwareTimeIn(server)).toEqual([]);
    expect(accountHolds()).toEqual({ notes: false, softwareTime: false });
    expect(useAccount.getState().session?.holds).toEqual({
      notes: false,
      softwareTime: false,
    });
  });

  it("takes a plain yes as what a new account is set to: notes yes, software time no", async () => {
    const server = fakeAccountServer();
    configureAccountRuntime({
      server: accountServerFor(server, "DESKTOP").signedIn,
      stateStore: memorySyncState,
    });
    pcWithNotesAndSoftware();
    await signInWithCode("phil@example.com", "481526", async () => true);

    expect(server.holds).toEqual({ notes: true, softwareTime: false });
    expect(server.content("session", "1")).toMatchObject({
      note: "Got to Elysium",
    });
    expect(softwareTimeIn(server)).toEqual([]);
  });

  it("follows a change of the choice at once: software time goes in, notes come out", async () => {
    const server = fakeAccountServer();
    configureAccountRuntime({
      server: accountServerFor(server, "DESKTOP").signedIn,
      stateStore: memorySyncState,
    });
    pcWithNotesAndSoftware();
    await signInWithCode("phil@example.com", "481526", async () => true);

    await setAccountHolds({ notes: false, softwareTime: true });
    await vi.advanceTimersByTimeAsync(3_000);

    expect(server.holds).toEqual({ notes: false, softwareTime: true });
    expect(accountHolds()).toEqual({ notes: false, softwareTime: true });
    expect(server.content("session", "1")).not.toHaveProperty("note");
    expect(softwareTimeIn(server)).toHaveLength(1);
    // The note is still on this PC.
    expect(readPersistedRecord().sessions).toEqual([
      withNotes(1, 1, "Got to Elysium"),
    ]);
  });

  it("holds everything while nobody chose: an account from before there was a choice", () => {
    expect(accountHolds()).toEqual({ notes: true, softwareTime: true });
  });
});

// docs/accounts-plan.md, "Profiles": "With PlayCounter since" is the day the
// server dated the account back to, never the day the account was made.
describe("since when the player is with PlayCounter", () => {
  it("is the day the server says at sign-in", async () => {
    configureAccountRuntime({
      server: accountServerFor(fakeAccountServer(), "DESKTOP").signedIn,
      stateStore: memorySyncState,
    });
    thisPc(DESKTOP, [session(1, 1)]);

    await signInWithCode("phil@example.com", "481526", async () => true);

    expect(useAccount.getState().session?.since).toBe(
      "2026-08-25T09:36:36.527Z",
    );
  });

  it("follows the server when another PC's sign-in moved it to an older day", async () => {
    const { signedIn } = accountServerFor(fakeAccountServer(), "DESKTOP");
    let since = "2026-08-25T09:36:36.527Z";
    configureAccountRuntime({
      server: {
        ...signedIn,
        account: async () => {
          const answer = await signedIn.account();
          return { ...answer, account: { ...answer.account, since } };
        },
      },
      stateStore: memorySyncState,
    });
    thisPc(DESKTOP, [session(1, 1)]);
    await signInWithCode("phil@example.com", "481526", async () => true);
    await vi.advanceTimersByTimeAsync(100);

    // The laptop signs in: it wrote feedback in May.
    since = "2026-05-29T16:37:39.439Z";
    await refreshAccount();

    expect(useAccount.getState().session?.since).toBe(
      "2026-05-29T16:37:39.439Z",
    );
    // And it is there at the next start, before the server answers.
    expect(localStorage.getItem("playcounter:account")).toContain(
      "2026-05-29T16:37:39.439Z",
    );
  });
});

// docs/account-facts-plan.md: the title and the contributions come from the
// account.
describe("the title lives in the account", () => {
  const profile = (title: "early" | "helper" | null) => ({
    id: "account-1",
    email: "phil@example.com",
    displayName: null,
    createdAt: "2026-11-22T10:00:00.000Z",
    since: "2026-08-25T09:36:36.527Z",
    card: null,
    holds: null,
    title,
  });

  async function signedInWith(server: Partial<AccountServer>) {
    const { signedIn } = accountServerFor(fakeAccountServer(), "DESKTOP");
    configureAccountRuntime({
      server: { ...signedIn, ...server },
      stateStore: memorySyncState,
    });
    thisPc(DESKTOP, [session(1, 1)]);
    await signInWithCode("phil@example.com", "481526", async () => true);
    await vi.advanceTimersByTimeAsync(100);
  }

  it("saves the picked title in the account and shows what the account took", async () => {
    const asked: unknown[] = [];
    await signedInWith({
      setTitle: async (title) => {
        asked.push(title);
        return profile("early");
      },
    });

    await setAccountTitle("early");

    expect(asked).toEqual(["early"]);
    expect(useAccount.getState().session?.title).toBe("early");
  });

  it("keeps the old title when the account cannot be reached", async () => {
    await signedInWith({
      setTitle: async () => {
        throw new AccountApiError(0, "offline");
      },
    });

    await expect(setAccountTitle("helper")).rejects.toThrow();

    expect(useAccount.getState().session?.title ?? null).toBeNull();
  });

  it("takes the title the account gives when it reads the account again", async () => {
    const { signedIn } = accountServerFor(fakeAccountServer(), "DESKTOP");
    await signedInWith({
      account: async () => {
        const answer = await signedIn.account();
        return { ...answer, account: { ...answer.account, title: "helper" } };
      },
    });

    await refreshAccount();

    expect(useAccount.getState().session?.title).toBe("helper");
  });

  it("asks the account for the contributions of all its PCs, and nothing without a sign-in", async () => {
    const answer = {
      items: [],
      counts: { suggested: 3, verified: 2, pending: 1, rejected: 0 },
    };
    await signedInWith({ contributions: async () => answer });

    expect(await fetchAccountContributions()).toEqual(answer);

    setAccountSession(null);
    expect(await fetchAccountContributions()).toBeNull();
  });
});

describe("the contributions at start", () => {
  const answer = {
    items: [],
    counts: { suggested: 1, verified: 1, pending: 0, rejected: 0 },
  };
  const phil = {
    accountId: "account-1",
    email: "phil@example.com",
    displayName: null,
    since: "2026-08-25T09:36:36.527Z",
    deviceId: "device-DESKTOP",
    deviceName: "DESKTOP",
  };

  // The app asks for its contributions soon after a start, maybe before the
  // sign-in is read from Windows' protected store.
  it("waits until this PC's sign-in is read before it asks the account", async () => {
    let release: (token: string | null) => void = () => {};
    invokeMock.mockImplementation(async (command: string) =>
      command === "account_token_load"
        ? new Promise((resolve) => {
            release = resolve;
          })
        : null,
    );
    const contributions = vi.fn(async () => answer);
    const { signedIn } = accountServerFor(fakeAccountServer(), "DESKTOP");
    configureAccountRuntime({
      server: { ...signedIn, contributions },
      stateStore: memorySyncState,
    });
    thisPc(DESKTOP, [session(1, 1)]);
    setAccountSession(phil);

    const starting = startAccount();
    const asked = fetchAccountContributions();
    await vi.advanceTimersByTimeAsync(0);
    expect(contributions).not.toHaveBeenCalled();

    release("token-of-DESKTOP");
    expect(await asked).toEqual(answer);
    await starting;
  });

  it("asks this install's, not the account's, when the sign-in turns out to be gone", async () => {
    let release: (token: string | null) => void = () => {};
    invokeMock.mockImplementation(async (command: string) =>
      command === "account_token_load"
        ? new Promise((resolve) => {
            release = resolve;
          })
        : null,
    );
    const contributions = vi.fn(async () => answer);
    const { signedIn } = accountServerFor(fakeAccountServer(), "DESKTOP");
    configureAccountRuntime({
      server: { ...signedIn, contributions },
      stateStore: memorySyncState,
    });
    thisPc(DESKTOP, [session(1, 1)]);
    setAccountSession(phil);

    const starting = startAccount();
    const asked = fetchAccountContributions();
    await vi.advanceTimersByTimeAsync(0);
    release(null);

    expect(await asked).toBeNull();
    expect(contributions).not.toHaveBeenCalled();
    await starting;
  });
});

// docs/accounts-plan.md, "Step 6, third part".
describe("signing out all other PCs", () => {
  it("tells the server, then reads the account's PCs again", async () => {
    const calls: string[] = [];
    const { signedIn } = accountServerFor(fakeAccountServer(), "DESKTOP");
    configureAccountRuntime({
      server: {
        ...signedIn,
        signOutOthers: async () => {
          calls.push("sign-out-others");
          return null;
        },
        account: async () => {
          calls.push("account");
          return signedIn.account();
        },
      },
      stateStore: memorySyncState,
    });
    thisPc(DESKTOP, [session(1, 1)]);
    await signInWithCode("phil@example.com", "481526", async () => true);
    await vi.advanceTimersByTimeAsync(100);
    calls.length = 0;

    await signOutOtherPcs();
    expect(calls).toEqual(["sign-out-others", "account"]);
  });
});

describe("when the server no longer knows this PC's sign-in", () => {
  it("signs this PC out, keeps its library and says so", async () => {
    const server = fakeAccountServer();
    configureAccountRuntime({
      server: accountServerFor(server, "DESKTOP").signedIn,
      stateStore: memorySyncState,
    });
    thisPc(DESKTOP, [session(1, 1)]);
    await signInWithCode("phil@example.com", "481526", async () => true);

    server.failing = "signed-out";
    server.failAfter = 0;
    useAppStore.setState({ recentSessions: [session(2, 2), session(1, 1)] });
    persistAppState(useAppStore.getState());
    await vi.advanceTimersByTimeAsync(3_000);

    expect(useAccount.getState().session).toBeNull();
    expect(invoked("account_token_clear")).toHaveLength(1);
    expect(readPersistedRecord().sessions).toHaveLength(2);
    expect(useAppStore.getState().toasts[0]).toMatchObject({
      title: "This PC was signed out of your account",
    });
  });
});

// docs/accounts-plan.md, "A PC that signs in again goes on where it
// stopped": the server ends a sign-in after 90 days away, or another PC
// removes this one. What the PC tracked in between must reach the account.
describe("a PC whose sign-in the server ended signs in again", () => {
  afterEach(() => setEndedSignIn(null));

  /** This PC signed in with one session; then the server ends its sign-in
   *  and the PC notices with its next request. */
  async function signedOutByTheServer() {
    const server = fakeAccountServer();
    // One place for what this PC knows of the account, as IndexedDB is.
    const known = memorySyncState();
    const { signedIn } = accountServerFor(server, "DESKTOP");
    configureAccountRuntime({ server: signedIn, stateStore: () => known });
    thisPc(DESKTOP, [session(1, 1)]);
    await signInWithCode("phil@example.com", "481526", async () => true);

    server.failing = "signed-out";
    server.failAfter = 0;
    useAppStore.setState({ recentSessions: [session(2, 2), session(1, 1)] });
    persistAppState(useAppStore.getState());
    await vi.advanceTimersByTimeAsync(3_000);
    expect(useAccount.getState().session).toBeNull();
    server.failing = null;
    server.failAfter = Infinity;
    return { server, known, signedIn };
  }

  it("deletes nothing in the account that a backup file imported in between lacks", async () => {
    const { server } = await signedOutByTheServer();
    vi.mocked(open).mockReset().mockResolvedValue("C:\\old\\backup.json");
    const plain = invokeMock.getMockImplementation()!;
    invokeMock.mockImplementation(async (command: string, args?: unknown) => {
      if (command === "pick_and_read_json_file")
        return JSON.stringify({
          format: "playcounter-backup",
          version: 2,
          app: "PlayCounter",
          exportedAt: "2026-11-20T10:00:00.000Z",
          data: { installUuid: DESKTOP, sessions: [session(7, 7)] },
        });
      if (command === "adopt_install_uuid") return DESKTOP;
      return plain(command, args);
    });
    // No account just then: the file replaces the library.
    await importLocalData();
    useAppStore.setState(useAppStore.getInitialState(), true);
    hydrate();
    configureAccountRuntime({
      app: { ready: async () => {}, load: loadSavedDataWhileRunning },
    });

    await signInWithCode("phil@example.com", "481526", async () => true);
    await syncNow();
    expect(server.content("session", "1")).toMatchObject({ id: 1 });
    expect(server.content("session", "7")).toMatchObject({ id: 7 });
    expect(
      useAppStore.getState().recentSessions.map((item) => item.id),
    ).toEqual([7, 1]);
  });

  it("keeps what the PC knows of the account, and which account it was", async () => {
    const { known } = await signedOutByTheServer();
    expect((await known.load()).records.size).toBeGreaterThan(0);
    expect(endedSignIn()).toEqual({
      accountId: "account-1",
      email: "phil@example.com",
    });
    expect(useAccount.getState().ended).toEqual(endedSignIn());
    expect(invoked("account_token_clear")).toHaveLength(1);
  });

  it("goes on where it stopped: sends what it tracked in between, asks nothing and replaces nothing", async () => {
    const { server } = await signedOutByTheServer();
    // Played on while signed out.
    useAppStore.setState({
      recentSessions: [session(3, 3), session(2, 2), session(1, 1)],
    });
    persistAppState(useAppStore.getState());
    expect(server.content("session", "2")).toBeUndefined();

    const confirm = vi.fn(async () => true);
    const outcome = await signInWithCode("phil@example.com", "481526", confirm);

    expect(outcome).toMatchObject({
      kind: "signed-in",
      status: { state: "synced" },
    });
    expect(confirm).not.toHaveBeenCalled();
    expect(invoked("backup_local_data")).toHaveLength(0);
    expect(reload).not.toHaveBeenCalled();
    expect(server.content("session", "2")).toMatchObject({ id: 2 });
    expect(server.content("session", "3")).toMatchObject({ id: 3 });
    expect(readPersistedRecord().sessions).toHaveLength(3);
    expect(useAccount.getState().session?.accountId).toBe("account-1");
    expect(endedSignIn()).toBeNull();
    expect(invoked("account_token_save")).toHaveLength(2);

    // And it syncs on as any signed-in PC.
    useAppStore.setState({
      recentSessions: [
        session(4, 4),
        session(3, 3),
        session(2, 2),
        session(1, 1),
      ],
    });
    persistAppState(useAppStore.getState());
    await vi.advanceTimersByTimeAsync(3_000);
    expect(server.content("session", "4")).toMatchObject({ id: 4 });
  });

  it("asks as for any PC with data when it signs in to another account, and forgets the old one", async () => {
    const { known, signedIn } = await signedOutByTheServer();
    configureAccountRuntime({
      server: {
        ...signedIn,
        finishSignIn: async (payload) => {
          const first = await signedIn.finishSignIn(payload);
          return { ...first, account: { ...first.account, id: "account-2" } };
        },
      },
    });

    const confirm = vi.fn(async () => false);
    const outcome = await signInWithCode("max@example.com", "481526", confirm);

    expect(confirm).toHaveBeenCalledOnce();
    expect(outcome).toEqual({ kind: "cancelled" });
    expect(endedSignIn()).toBeNull();
    expect((await known.load()).records.size).toBe(0);
  });

  it("forgets the account when the player signs out here himself", async () => {
    const server = fakeAccountServer();
    const known = memorySyncState();
    configureAccountRuntime({
      server: accountServerFor(server, "DESKTOP").signedIn,
      stateStore: () => known,
    });
    thisPc(DESKTOP, [session(1, 1)]);
    await signInWithCode("phil@example.com", "481526", async () => true);
    expect((await known.load()).records.size).toBeGreaterThan(0);

    await signOutOfAccount();
    expect(endedSignIn()).toBeNull();
    expect((await known.load()).records.size).toBe(0);
  });

  it("keeps the account too when the stored sign-in cannot be read at a start", async () => {
    const server = fakeAccountServer();
    const known = memorySyncState();
    configureAccountRuntime({
      server: accountServerFor(server, "DESKTOP").signedIn,
      stateStore: () => known,
    });
    thisPc(DESKTOP, [session(1, 1)]);
    setAccountSession({
      accountId: "account-1",
      email: "phil@example.com",
      displayName: null,
      since: "2026-11-22T10:00:00.000Z",
      deviceId: "device-DESKTOP",
      deviceName: "DESKTOP-PHIL",
    });
    // account_token_load answers null (beforeEach).
    await startAccount();

    expect(useAccount.getState().session).toBeNull();
    expect(endedSignIn()).toEqual({
      accountId: "account-1",
      email: "phil@example.com",
    });
  });
});

// docs/accounts-plan.md, "Step 2": something changed on the desktop is on
// the laptop the next time the laptop asks. No reload, no button.
// docs/unlimited-sessions-plan.md, step 2: a session is deleted in the
// account only when it is written down that it was removed here.
describe("a session that is gone on a signed-in PC", () => {
  /** A PC in step with its account, and how its app starts again. */
  async function signedInPc(
    sessions: Session[] = [session(3, 3), session(2, 2), session(1, 1)],
  ) {
    const server = fakeAccountServer();
    const memory = memorySyncState();
    let closing = false;
    const store = {
      ...memory,
      clear: async () => (closing ? undefined : memory.clear()),
    };
    configureAccountRuntime({
      server: accountServerFor(server, "DESKTOP").signedIn,
      stateStore: () => store,
    });
    thisPc(DESKTOP, sessions);
    await signInWithCode("phil@example.com", "481526", async () => true);
    await syncNow();
    invokeMock.mockImplementation(async (command: string) =>
      command === "account_token_load" ? "token-of-DESKTOP" : null,
    );
    return {
      server,
      /** PlayCounter closes, and starts again from what is saved.
       *  `between`: what happens to the saved data meanwhile. */
      async restart(between: () => void = () => {}) {
        const { session: signedIn } = useAccount.getState();
        // Signing out ends this run; here nothing is forgotten by it.
        closing = true;
        await signOutOfAccount();
        closing = false;
        setAccountSession(signedIn);
        between();
        useAppStore.setState(useAppStore.getInitialState(), true);
        hydrate();
        await startAccount({
          ready: async () => {},
          load: loadSavedDataWhileRunning,
        });
      },
    };
  }

  const here = () => useAppStore.getState().recentSessions.map(({ id }) => id);
  const inAccount = (server: ReturnType<typeof fakeAccountServer>) =>
    [...server.records.values()]
      .filter((record) => record.kind === "session" && !record.deleted)
      .map((record) => Number(record.key))
      .sort((left, right) => right - left);
  const keep = (ids: number[]) => {
    useAppStore.setState((state) => ({
      recentSessions: state.recentSessions.filter(({ id }) => ids.includes(id)),
    }));
    persist();
  };
  const noted = () => readPersistedRecord().removedSessions;

  it("is deleted in the account when the player removed it, and then no longer noted", async () => {
    const { server } = await signedInPc();

    keep([3, 1]);
    expect(noted()).toEqual({ accountId: "account-1", ids: [2] });
    await syncNow();
    expect(inAccount(server)).toEqual([3, 1]);

    persist();
    expect(noted()).toBeUndefined();
  });

  it("is deleted after a restart that came before the sync", async () => {
    const many = Array.from({ length: 60 }, (_unused, index) => ({
      ...session(index + 1, 1),
      startedAt: new Date(Date.UTC(2026, 9, 1, index)).toISOString(),
      endedAt: new Date(Date.UTC(2026, 9, 1, index, 30)).toISOString(),
    })).reverse();
    const { server, restart } = await signedInPc(many);

    // The older half: before the notes this stopped the sync.
    keep(many.slice(0, 30).map(({ id }) => id));
    await restart();

    expect(useAccount.getState().status).toMatchObject({ state: "synced" });
    expect(here()).toHaveLength(30);
    expect(inAccount(server)).toHaveLength(30);
  });

  it("comes back when nobody removed it", async () => {
    const { server, restart } = await signedInPc();

    await restart(() => {
      const saved = readPersistedRecord();
      writePersistedRecord({
        ...saved,
        sessions: (saved.sessions as Session[]).filter(({ id }) => id !== 2),
      });
    });

    expect(here()).toEqual([3, 2, 1]);
    expect(inAccount(server)).toEqual([3, 2, 1]);
  });

  it("is noted by the save that went through, after one that failed", async () => {
    const { server, restart } = await signedInPc();
    const storage = storageThatCanBeFull();
    storage.full = true;
    keep([3, 1]);
    storage.full = false;
    expect(useAppStore.getState().saveFailed).toBe(true);
    expect(noted()).toBeUndefined();

    // A second try, and PlayCounter closes before the account heard of it.
    persist();
    expect(noted()).toEqual({ accountId: "account-1", ids: [2] });
    await restart();
    expect(here()).toEqual([3, 1]);
    expect(inAccount(server)).toEqual([3, 1]);
  });

  it("is not noted here when another PC removed it", async () => {
    const { server, restart } = await signedInPc();
    await restart();
    const version = server.records.get("session 2")!.version;
    await server
      .api("LAPTOP")
      .push([
        { kind: "session", key: "2", baseVersion: version, deleted: true },
      ]);
    await syncNow();
    expect(here()).toEqual([3, 1]);
    expect(noted()).toBeUndefined();
  });

  it("waits with a library of an earlier version until the account was reached once", async () => {
    const { server, restart } = await signedInPc();

    // Removed under the earlier version, which noted nothing.
    server.failing = "offline";
    server.failAfter = 0;
    await restart(() => {
      const { sessionRule: _rule, ...saved } = readPersistedRecord();
      writePersistedRecord({
        ...saved,
        sessions: (saved.sessions as Session[]).filter(({ id }) => id !== 2),
      });
    });
    persist();
    expect(readPersistedRecord().sessionRule).toBeUndefined();
    expect(inAccount(server)).toEqual([3, 2, 1]);

    server.failing = null;
    server.failAfter = Infinity;
    await syncNow();
    expect(inAccount(server)).toEqual([3, 1]);
    expect(here()).toEqual([3, 1]);
    persist();
    expect(readPersistedRecord().sessionRule).toBe(2);
  });

  it("is in no backup file as a note", async () => {
    await signedInPc();
    keep([3, 1]);
    const { data } = JSON.parse(createBackupContents());
    expect(data.sessions).toHaveLength(2);
    expect(data).not.toHaveProperty("removedSessions");
    expect(data).not.toHaveProperty("sessionRule");
  });

  it("an edit of the oldest of 20,000 sessions counts once: after a restart, on a second PC, from a backup", async () => {
    const many = Array.from({ length: 20_000 }, (_unused, index) => {
      const start = Date.UTC(2022, 0, 1, index * 2);
      return {
        ...session(index + 1, 1),
        startedAt: new Date(start).toISOString(),
        endedAt: new Date(start + 5_400_000).toISOString(),
        durationSeconds: 5_400,
      };
    }).reverse();
    const { server, restart } = await signedInPc(many);
    const startMs = Date.parse(many.at(-1)!.startedAt);
    editHistorySession(1, { startMs, endMs: startMs + 3_600_000 });
    persist();
    await restart();

    const expected = (sessions: Session[]) => {
      expect(sessions).toHaveLength(20_000);
      expect(sessions.at(-1)).toMatchObject({ id: 1, durationSeconds: 3_600 });
      expect(
        sessions.reduce((sum, { durationSeconds }) => sum + durationSeconds!, 0),
      ).toBe(20_000 * 5_400 - 1_800);
      expect(useAppStore.getState().archivedSeconds).toBe(0);
    };
    expected(useAppStore.getState().recentSessions);
    const backup = createBackupContents();

    // A second PC takes the account's library.
    await signOutOfAccount();
    thisPc(LAPTOP, []);
    const laptop = memorySyncState();
    configureAccountRuntime({
      server: accountServerFor(server, "LAPTOP").signedIn,
      stateStore: () => laptop,
    });
    await signInWithCode("phil@example.com", "481526", async () => true);
    useAppStore.setState(useAppStore.getInitialState(), true);
    hydrate();
    expected(useAppStore.getState().recentSessions);

    // A PC without an account imports the backup.
    await signOutOfAccount();
    thisPc(LAPTOP, []);
    vi.mocked(open).mockResolvedValue("C:\\old\\backup.json");
    invokeMock.mockImplementation(
      async (command: string, args?: { value: string }) =>
        command === "pick_and_read_json_file"
          ? backup
          : (args?.value ?? null),
    );
    await importLocalData();
    useAppStore.setState(useAppStore.getInitialState(), true);
    hydrate();
    expected(useAppStore.getState().recentSessions);
  }, 30_000);
});

// docs/unlimited-sessions-plan.md, step 3: what a run reads of the sessions
// is kept while the list stays the same.
describe("a session's note on a signed-in PC", () => {
  async function signedInWithNote() {
    const server = fakeAccountServer();
    const store = memorySyncState();
    configureAccountRuntime({
      server: accountServerFor(server, "DESKTOP").signedIn,
      stateStore: () => store,
    });
    thisPc(DESKTOP, [session(2, 2), { ...session(1, 1), note: "First boss" }]);
    await signInWithCode("phil@example.com", "481526", async () => true);
    await syncNow();
    server.requests.length = 0;
    return server;
  }

  it("is sent when it changes, and nothing else is", async () => {
    const server = await signedInWithNote();

    useAppStore.setState((state) => ({
      recentSessions: state.recentSessions.map((entry) =>
        entry.id === 1 ? { ...entry, note: "Second boss" } : entry,
      ),
    }));
    persist();
    await vi.advanceTimersByTimeAsync(3_000);

    expect(pushed(server)).toEqual(["1"]);
    expect(server.content("session", "1")).toMatchObject({
      note: "Second boss",
    });
  });

  it("goes out of the account when the player takes notes out, though the list is the same", async () => {
    const server = await signedInWithNote();

    await setAccountHolds({ notes: false, softwareTime: false });

    expect(server.content("session", "1")).not.toHaveProperty("note");
    expect(useAppStore.getState().recentSessions[1]).toMatchObject({
      note: "First boss",
    });
  });
});

// docs/unlimited-sessions-plan.md, step 1: the account must not get changes
// this PC does not have after a restart.
describe("while changes can't be saved on this PC", () => {
  /** A signed-in PC with one session, and a switch for its storage. */
  async function signedInPc() {
    const server = fakeAccountServer();
    const store = memorySyncState();
    configureAccountRuntime({
      server: accountServerFor(server, "DESKTOP").signedIn,
      stateStore: () => store,
    });
    thisPc(DESKTOP, [session(1, 1)]);
    await signInWithCode("phil@example.com", "481526", async () => true);
    server.requests.length = 0;
    return { server, storage: storageThatCanBeFull() };
  }

  it("sends and asks nothing, says so, and goes on once saving works again", async () => {
    const { server, storage } = await signedInPc();
    storage.full = true;
    useAppStore.setState({ recentSessions: [session(2, 2), session(1, 1)] });
    persist();
    expect(useAppStore.getState().saveFailed).toBe(true);

    // The tick, and the button in Settings.
    await vi.advanceTimersByTimeAsync(11 * 60_000);
    expect(await syncNow()).toEqual({ state: "stopped", reason: "not-saved" });
    expect(server.requests).toEqual([]);
    expect(useAccount.getState().status).toEqual({
      state: "stopped",
      reason: "not-saved",
    });

    storage.full = false;
    persist();
    await vi.advanceTimersByTimeAsync(3_000);
    expect(pushed(server)).toEqual(["2"]);
    expect(useAccount.getState().status).toMatchObject({ state: "synced" });
  });

  // After a restart the PC would have the whole session again and get the
  // second half from the account: 45 minutes instead of 30.
  const splitInHalf = () => {
    const middle = Date.parse(session(1, 1).startedAt) + 15 * 60_000;
    useAppStore.setState(({ recentSessions }) => ({
      recentSessions: splitSession(
        recentSessions,
        1,
        { startMs: middle, endMs: middle },
        10,
      )!,
    }));
    persist();
    expect(useAppStore.getState().saveFailed).toBe(true);
  };

  it("sends nothing of it with a sync that was waiting already", async () => {
    const server = fakeAccountServer();
    const { signedIn } = accountServerFor(server, "DESKTOP");
    let release = () => {};
    let pulling = () => {};
    const pulls = new Promise<void>((resolve) => (pulling = resolve));
    let wait: Promise<void> | null = null;
    configureAccountRuntime({
      server: {
        ...signedIn,
        pull: async (after) => {
          pulling();
          await wait;
          return signedIn.pull(after);
        },
      },
      stateStore: memorySyncState,
    });
    thisPc(DESKTOP, [session(1, 1)]);
    await signInWithCode("phil@example.com", "481526", async () => true);
    const storage = storageThatCanBeFull();

    wait = new Promise((resolve) => (release = resolve));
    const running = syncNow();
    await pulls;
    const waiting = syncNow();
    storage.full = true;
    splitInHalf();
    release();

    await running;
    expect(await waiting).toEqual({ state: "stopped", reason: "not-saved" });
    expect(server.content("session", "10")).toBeUndefined();
    expect(server.content("session", "1")).toEqual(session(1, 1));
  });

  it("sends nothing of it with the rest of a sync that already runs", async () => {
    const server = fakeAccountServer();
    const store = memorySyncState();
    let release = () => {};
    let took = () => {};
    const taken = new Promise<void>((resolve) => (took = resolve));
    const goOn = new Promise<void>((resolve) => (release = resolve));
    configureAccountRuntime({
      server: accountServerFor(server, "DESKTOP").signedIn,
      stateStore: () => ({
        ...store,
        save: async (changes, cursor, contents) => {
          await store.save(changes, cursor, contents);
          if (!changes.has("session 2")) return;
          took();
          await goOn;
        },
      }),
      app: { load: loadSavedDataWhileRunning },
    });
    thisPc(DESKTOP, [session(1, 1)]);
    await signInWithCode("phil@example.com", "481526", async () => true);
    const storage = storageThatCanBeFull();
    await server
      .api("LAPTOP")
      .push([
        { kind: "session", key: "2", baseVersion: 0, content: session(2, 2) },
      ]);

    const running = syncNow();
    // The laptop's session is here and saved; the sync looks again next.
    await taken;
    storage.full = true;
    splitInHalf();
    release();

    expect(await running).toEqual({ state: "stopped", reason: "not-saved" });
    expect(server.content("session", "10")).toBeUndefined();
    expect(server.content("session", "1")).toEqual(session(1, 1));
  });

  it("drops the sync an earlier save had asked for", async () => {
    const { server, storage } = await signedInPc();
    useAppStore.setState({ recentSessions: [session(2, 2), session(1, 1)] });
    persist();
    storage.full = true;
    useAppStore.setState({ recentSessions: [session(3, 3), session(2, 2)] });
    persist();

    await vi.advanceTimersByTimeAsync(3_000);

    expect(server.requests).toEqual([]);
  });
});

describe("another PC's changes arrive while the app runs", () => {
  /** The laptop, signed in to an account the desktop filled, app running. */
  async function laptopInStep(
    load: (saved: Record<string, unknown>) => void = loadSavedDataWhileRunning,
    desktopSessions: Session[] = [session(2, 2), session(1, 1)],
  ) {
    const server = fakeAccountServer();
    configureAccountRuntime({
      server: accountServerFor(server, "DESKTOP").signedIn,
      stateStore: memorySyncState,
    });
    thisPc(DESKTOP, desktopSessions);
    await signInWithCode("phil@example.com", "481526", async () => true);
    await signOutOfAccount();

    const store = memorySyncState();
    configureAccountRuntime({
      server: accountServerFor(server, "LAPTOP").signedIn,
      stateStore: () => store,
    });
    thisPc(LAPTOP, []);
    await signInWithCode("phil@example.com", "481526", async () => true);
    // The app starts again with what it took.
    invokeMock.mockImplementation(async (command: string) =>
      command === "account_token_load" ? "token-of-LAPTOP" : null,
    );
    useAppStore.setState(useAppStore.getInitialState(), true);
    hydrate();
    await startAccount({ load });
    reload.mockClear();
    server.requests.length = 0;
    return server;
  }

  it("coalesces overlapping syncs and reads the live library after the preceding pull", async () => {
    const server = await laptopInStep();
    await server.api("DESKTOP").push([
      { kind: "session", key: "3", baseVersion: 0, content: session(3, 3) },
      { kind: "journal", key: "igdb:119171", baseVersion: 0, content: {
        game: { gameId: 119171, source: "igdb" }, note: "new",
        favorite: false, status: null, shelfIds: [], playthroughs: [], activePlaythroughId: null,
      } },
    ]);
    server.requests.length = 0;
    const first = syncNow();
    await Promise.resolve();
    const second = syncNow();
    expect(syncNow()).toBe(second);
    expect((await Promise.all([first, second])).map((result) => result?.state))
      .toEqual(["synced", "synced"]);
    expect(pushed(server)).toEqual([]);
    expect(server.content("session", "3")).toMatchObject({ id: 3 });
    expect(server.content("journal", "igdb:119171")).toMatchObject({ note: "new" });
    expect(useAppStore.getState().recentSessions[0]?.id).toBe(3);
  });

  it("shows a session played on the desktop without a reload, and sends nothing back", async () => {
    const server = await laptopInStep();
    await server
      .api("DESKTOP")
      .push([
        { kind: "session", key: "3", baseVersion: 0, content: session(3, 3) },
      ]);

    server.requests.length = 0;

    await syncNow();

    expect(useAppStore.getState().recentSessions).toEqual([
      session(3, 3),
      session(2, 2),
      session(1, 1),
    ]);
    expect(reload).not.toHaveBeenCalled();
    expect(useAccount.getState().status).toMatchObject({ state: "synced" });
    expect(readPersistedRecord().sessions).toEqual([
      session(3, 3),
      session(2, 2),
      session(1, 1),
    ]);
    // Also not with the sync that follows the save.
    await vi.advanceTimersByTimeAsync(10_000);
    expect(pushed(server)).toEqual([]);
  });

  it("takes them when the window gets focus again", async () => {
    const server = await laptopInStep();
    await server
      .api("DESKTOP")
      .push([
        { kind: "session", key: "3", baseVersion: 0, content: session(3, 3) },
      ]);

    await vi.advanceTimersByTimeAsync(61_000);
    window.dispatchEvent(new Event("focus"));
    await vi.advanceTimersByTimeAsync(1_000);

    expect(useAppStore.getState().recentSessions).toHaveLength(3);
  });

  it("keeps the page the player is on", async () => {
    const server = await laptopInStep();
    useAppStore.getState().setActiveView("history");
    await server
      .api("DESKTOP")
      .push([
        { kind: "session", key: "3", baseVersion: 0, content: session(3, 3) },
      ]);

    await syncNow();

    expect(useAppStore.getState().recentSessions).toHaveLength(3);
    expect(useAppStore.getState().activeView).toBe("history");
  });

  it("says it is behind when the app cannot load them, and leaves the app as it was", async () => {
    const server = await laptopInStep(() => {
      throw new Error("could not load");
    });
    await server
      .api("DESKTOP")
      .push([
        { kind: "session", key: "3", baseVersion: 0, content: session(3, 3) },
      ]);

    await syncNow();

    expect(useAccount.getState().status).toEqual({
      state: "behind",
      records: 1,
    });
    expect(useAppStore.getState().recentSessions).toHaveLength(2);
  });

  // docs/account-merge-plan.md, B2: "A PC writes a backup file before it
  // takes 20 or more deleted sessions from the account."
  it("writes a backup file of this PC before it takes 20 sessions that were deleted on another PC", async () => {
    const order: string[] = [];
    const played = Array.from({ length: 25 }, (_unused, index) =>
      session(index + 1, index + 1),
    );
    const server = await laptopInStep((saved) => {
      order.push("load");
      loadSavedDataWhileRunning(saved);
    }, played);
    invokeMock.mockImplementation(async (command: string) => {
      if (command === "backup_local_data") {
        order.push("backup");
        return "C:\\backups\\before-deletes.json";
      }
      return command === "account_token_load" ? "token-of-LAPTOP" : null;
    });
    // On the desktop a game is removed with its history.
    await server.api("DESKTOP").push(
      played.slice(0, 20).map((removed) => ({
        kind: "session",
        key: String(removed.id),
        baseVersion: server.records.get(`session ${removed.id}`)!.version,
        deleted: true as const,
      })),
    );

    // The backup file of the laptop's sign-in is not this one.
    invokeMock.mockClear();

    await syncNow();

    expect(order).toEqual(["backup", "load"]);
    expect(invoked("backup_local_data")).toHaveLength(1);
    // The file holds the sessions as they were before.
    const [, written] = invoked("backup_local_data")[0] as [
      string,
      { contents: string },
    ];
    expect(JSON.parse(written.contents).data.sessions).toHaveLength(25);
    expect(useAppStore.getState().recentSessions).toHaveLength(5);
    expect(useAccount.getState().status).toMatchObject({ state: "synced" });
  });

  it("brings the new sessions with the next sync, after the backup file failed", async () => {
    const played = Array.from({ length: 25 }, (_unused, index) =>
      session(index + 1, index + 1),
    );
    const server = await laptopInStep(loadSavedDataWhileRunning, played);
    let noRoom = true;
    invokeMock.mockImplementation(async (command: string) => {
      if (command === "backup_local_data" && noRoom) throw new Error("full");
      return command === "account_token_load" ? "token-of-LAPTOP" : null;
    });
    // On the desktop: 20 sessions removed, one played.
    await server.api("DESKTOP").push([
      ...played.slice(0, 20).map((removed) => ({
        kind: "session",
        key: String(removed.id),
        baseVersion: server.records.get(`session ${removed.id}`)!.version,
        deleted: true as const,
      })),
      { kind: "session", key: "30", baseVersion: 0, content: session(30, 30) },
    ]);

    expect(await syncNow()).toMatchObject({ state: "behind" });
    expect(useAppStore.getState().recentSessions).toHaveLength(25);

    noRoom = false;
    expect(await syncNow()).toMatchObject({ state: "synced" });
    expect(useAppStore.getState().recentSessions.map(({ id }) => id)).toEqual([
      30, 25, 24, 23, 22, 21,
    ]);
  });
});

// docs/accounts-plan.md, "Step 3b: software time, counted per PC, shown as
// one". Rules 3, 6 and 8, in the app.
describe("the Software page's time from the other PCs", () => {
  const key = `${DESKTOP}:2026-11:discord.exe`;
  const elsewhere = () => useSoftwareTimeElsewhere.getState().byExe;

  /** The desktop counted Discord and moved its library in; the laptop took
   *  the account and its app runs. */
  async function laptopBesideDesktop() {
    const server = fakeAccountServer();
    configureAccountRuntime({
      server: accountServerFor(server, "DESKTOP").signedIn,
      stateStore: memorySyncState,
    });
    thisPc(DESKTOP, [session(1, 1)]);
    useToolUsage.setState({
      toolUsage: { "discord.exe": { days: { "2026-11-22": 600 } } },
    });
    persistAppState(persistableState());
    // The player put software time into the account.
    await signInWithCode("phil@example.com", "481526", async () => ({
      holds: { notes: true, softwareTime: true },
    }));
    await signOutOfAccount();

    const store = memorySyncState();
    configureAccountRuntime({
      server: accountServerFor(server, "LAPTOP").signedIn,
      stateStore: () => store,
    });
    thisPc(LAPTOP, []);
    await signInWithCode("phil@example.com", "481526", async () => true);
    invokeMock.mockImplementation(async (command: string) =>
      command === "account_token_load" ? "token-of-LAPTOP" : null,
    );
    useAppStore.setState(useAppStore.getInitialState(), true);
    hydrate();
    const load = vi.fn(loadSavedDataWhileRunning);
    await startAccount({ load });
    await vi.advanceTimersByTimeAsync(0);
    return { server, load };
  }

  it("is there after the laptop's start, and is not in the laptop's saved data", async () => {
    await laptopBesideDesktop();
    expect(elsewhere().get("discord.exe")).toEqual([
      { days: { "2026-11-22": 600 } },
    ]);
    expect(useToolUsage.getState().toolUsage).toEqual({});
    expect(localStorage.getItem(STORAGE_KEY)).not.toContain("discord.exe");
  });

  it("follows the desktop's count without loading the app's data anew", async () => {
    const { server, load } = await laptopBesideDesktop();
    await server.api("DESKTOP").push([
      {
        kind: "tool-time",
        key,
        baseVersion: server.records.get(`tool-time ${key}`)!.version,
        content: { days: { "2026-11-22": 900 } },
      },
    ]);

    await syncNow();
    await vi.advanceTimersByTimeAsync(0);

    expect(elsewhere().get("discord.exe")).toEqual([
      { days: { "2026-11-22": 900 } },
    ]);
    expect(load).not.toHaveBeenCalled();
    expect(useAccount.getState().status).toMatchObject({ state: "synced" });
  });

  it("is gone when the laptop signs out: the page shows this PC's count again", async () => {
    await laptopBesideDesktop();
    await signOutOfAccount();
    expect(elsewhere().size).toBe(0);
  });

  it("is nothing on a PC without an account", () => {
    expect(elsewhere().size).toBe(0);
  });
});

// docs/account-merge-plan.md, Part A, "Import data (Settings) on a signed-in
// PC": the file is added to the library. Nothing is deleted, here or in the
// account. What was deleted since the file was saved comes back.
// docs/unlimited-sessions-plan.md, step 6: a failed backup or save leaves
// the PC and its account as they were.
describe("a signed-in PC takes the account's library", () => {
  /** This PC has sessions 1 and 2, the account 1, 2 and 50. */
  async function signedInPc() {
    const server = fakeAccountServer();
    const store = memorySyncState();
    configureAccountRuntime({
      server: accountServerFor(server, "DESKTOP").signedIn,
      stateStore: () => store,
    });
    thisPc(DESKTOP, [session(2, 2), session(1, 1)]);
    await signInWithCode("phil@example.com", "481526", async () => true);
    await server
      .api("LAPTOP")
      .push([
        { kind: "session", key: "50", baseVersion: 0, content: session(50, 5) },
      ]);
    server.requests.length = 0;
    invokeMock.mockClear();
    return { server, store };
  }
  const saved = () =>
    (readPersistedRecord().sessions as Session[]).map((item) => item.id);
  const deletedInAccount = (server: ReturnType<typeof fakeAccountServer>) =>
    [...server.records.values()].filter((record) => record.deleted);

  it("writes the backup file after the yes, and starts again with the account's library", async () => {
    const { server } = await signedInPc();
    let backUps = 0;
    const outcome = await takeAccountLibrary(async () => {
      backUps = invoked("backup_local_data").length;
      return true;
    });
    expect(outcome).toBe("reloading");
    expect(backUps).toBe(0);
    expect(invoked("backup_local_data")).toHaveLength(1);
    expect(saved()).toEqual([50, 2, 1]);
    expect(pushed(server)).toEqual([]);
  });

  it("writes no backup file on a no", async () => {
    await signedInPc();
    expect(await takeAccountLibrary(async () => false)).toBe("cancelled");
    expect(invoked("backup_local_data")).toEqual([]);
    expect(saved()).toEqual([2, 1]);
  });

  it("keeps what it knows of the account while the backup file cannot be written", async () => {
    const { store } = await signedInPc();
    const known = (await store.load()).records.size;
    expect(known).toBeGreaterThan(0);
    invokeMock.mockImplementation(async (command: string) => {
      if (command === "backup_local_data") throw new Error("disk full");
      return null;
    });

    expect(await takeAccountLibrary(async () => true)).toBe("failed");
    expect((await store.load()).records.size).toBe(known);
    expect(saved()).toEqual([2, 1]);
    expect(reload).not.toHaveBeenCalled();
  });

  it("starts over with the account when the library cannot be saved, and deletes nothing", async () => {
    const { server, store } = await signedInPc();
    const storage = storageThatCanBeFull();
    storage.full = true;
    expect(await takeAccountLibrary(async () => true)).toBe("failed");
    storage.full = false;

    expect(saved()).toEqual([2, 1]);
    expect(reload).not.toHaveBeenCalled();
    // What it knew no longer fits the library that stayed.
    expect((await store.load()).records.size).toBe(0);
    await syncNow();
    expect(deletedInAccount(server)).toEqual([]);
    expect(server.content("session", "50")).toMatchObject({ id: 50 });
  });
});

// docs/unlimited-sessions-plan.md, step 6: saved here, then sent.
describe("Import data on a signed-in PC adds the file", () => {
  /** The desktop, signed in to its account, the app running. */
  async function desktopSignedIn(
    sessions: Session[] = [session(2, 2), session(1, 1)],
  ) {
    const server = fakeAccountServer();
    const store = memorySyncState();
    configureAccountRuntime({
      server: accountServerFor(server, "DESKTOP").signedIn,
      stateStore: () => store,
    });
    thisPc(DESKTOP, sessions);
    await signInWithCode("phil@example.com", "481526", async () => true);
    server.requests.length = 0;
    invokeMock.mockClear();
    return server;
  }

  /** How many records the account had been sent when the backup file was
   *  written; null while none was. */
  let sentAtBackup: number | null = null;
  beforeEach(() => {
    vi.mocked(open).mockReset();
  });

  /** The player chooses a backup file with this in it. */
  function fileWith(
    server: ReturnType<typeof fakeAccountServer>,
    data: Record<string, unknown>,
  ) {
    sentAtBackup = null;
    vi.mocked(open).mockResolvedValue("C:\\old\\backup.json");
    const contents = JSON.stringify({
      format: "playcounter-backup",
      version: 2,
      app: "PlayCounter",
      exportedAt: "2026-11-20T10:00:00.000Z",
      data,
    });
    invokeMock.mockImplementation(async (command: string) => {
      if (command === "pick_and_read_json_file") return contents;
      if (command === "backup_local_data") {
        sentAtBackup = pushed(server).length;
        return "C:\\backups\\before-import.json";
      }
      if (command === "account_token_load") return "token-of-DESKTOP";
      return null;
    });
  }

  const running = { ready: async () => {}, load: loadSavedDataWhileRunning };

  /** The app starts again from what was saved. */
  async function startAgain() {
    useAppStore.setState(useAppStore.getInitialState(), true);
    hydrate();
    await startAccount(running);
  }

  const yes = async () => true;
  const sessionIds = () =>
    (readPersistedRecord().sessions as Session[]).map((item) => item.id);

  it("pauses saving once the joined library is written: nothing the app still does is saved over it", async () => {
    const server = await desktopSignedIn();
    fileWith(server, { installUuid: LAPTOP, sessions: [session(90, 9)] });
    const savedWhenPaused: number[][] = [];
    suspendMock.mockReset();
    suspendMock.mockImplementation(() => {
      savedWhenPaused.push(sessionIds());
    });

    await addBackupToLibrary(yes);

    expect(savedWhenPaused).toEqual([[90, 2, 1]]);
    expect(suspendMock.mock.invocationCallOrder[0]).toBeLessThan(
      reload.mock.invocationCallOrder[0],
    );
    suspendMock.mockReset();
  });

  it("shows what would be added, backs up this PC, saves both here, and sends the file's part after the restart", async () => {
    const server = await desktopSignedIn();
    fileWith(server, { installUuid: LAPTOP, sessions: [session(90, 9)] });
    const asked: unknown[] = [];

    const result = await addBackupToLibrary(async (question) => {
      asked.push(question);
      return true;
    });

    expect(asked).toEqual([
      {
        // The window says when the file was saved.
        savedAt: "2026-11-20T10:00:00.000Z",
        preview: expect.objectContaining({
          before: expect.objectContaining({ sessions: 2 }),
          after: expect.objectContaining({ sessions: 3 }),
        }),
      },
    ]);
    expect(result).toEqual({
      imported: true,
      backupPath: "C:\\backups\\before-import.json",
      sessions: 1,
    });
    // The backup file first, then this PC, and the account after the start.
    expect(sentAtBackup).toBe(0);
    expect(pushed(server)).toEqual([]);
    expect(sessionIds()).toEqual([90, 2, 1]);
    expect(reload).toHaveBeenCalledOnce();
    // The file's install id is not taken over: this PC stays itself.
    expect(readPersistedRecord().installUuid).toBe(DESKTOP);
    expect(invoked("adopt_install_uuid")).toEqual([]);
    // Milestones the joined library reaches are no news of the next start.
    expect(readPersistedRecord()).toMatchObject({
      suppressStartupNotificationsOnce: true,
      suppressContributionNotificationsOnce: true,
    });

    await startAgain();
    expect(
      useAppStore.getState().recentSessions.map((item) => item.id),
    ).toEqual([90, 2, 1]);
    expect(useAccount.getState().status).toMatchObject({ state: "synced" });
    expect(pushed(server)).toEqual(["90"]);
    expect(server.content("session", "90")).toMatchObject({ id: 90 });

    // Once: the next sync sends nothing.
    server.requests.length = 0;
    await syncNow();
    expect(pushed(server)).toEqual([]);
  });

  it("changes nothing on a no", async () => {
    const server = await desktopSignedIn();
    fileWith(server, { installUuid: LAPTOP, sessions: [session(90, 9)] });

    expect(await addBackupToLibrary(async () => false)).toEqual({
      cancelled: true,
    });
    expect(sessionIds()).toEqual([2, 1]);
    expect(pushed(server)).toEqual([]);
    expect(invoked("backup_local_data")).toEqual([]);
    expect(reload).not.toHaveBeenCalled();
  });

  it("changes nothing when no file is chosen", async () => {
    const server = await desktopSignedIn();
    vi.mocked(open).mockResolvedValue(null);
    expect(await addBackupToLibrary(yes)).toEqual({ cancelled: true });
    expect(pushed(server)).toEqual([]);
    expect(reload).not.toHaveBeenCalled();
  });

  // The audit of 2026-11-30: an older backup imported on a signed-in PC
  // deleted in the account, and on the other PC, what the file lacked.
  it("deletes nothing the file lacks, here or in the account", async () => {
    const server = await desktopSignedIn();
    fileWith(server, { installUuid: DESKTOP, sessions: [session(1, 1)] });

    await addBackupToLibrary(yes);

    expect(sessionIds()).toEqual([2, 1]);
    expect(server.records.get("session 2")).toMatchObject({ deleted: false });
    expect(pushed(server)).toEqual([]);
    await startAgain();
    expect(server.records.get("session 2")).toMatchObject({ deleted: false });
    expect(useAccount.getState().status).toMatchObject({ state: "synced" });
  });

  it("brings back what was deleted after the file was saved, and says so before", async () => {
    const server = await desktopSignedIn();
    // The player deletes session 2; the account takes the delete.
    useAppStore.setState({ recentSessions: [session(1, 1)] });
    persistAppState(useAppStore.getState());
    await syncNow();
    expect(server.records.get("session 2")).toMatchObject({ deleted: true });
    fileWith(server, {
      installUuid: DESKTOP,
      sessions: [session(2, 2), session(1, 1)],
    });
    const asked: { preview: { games: { cameBack: number }[] } }[] = [];

    await addBackupToLibrary(async (question) => {
      asked.push(question);
      return true;
    });

    expect(asked[0].preview.games.map((game) => game.cameBack)).toEqual([1]);
    expect(sessionIds()).toEqual([2, 1]);
    await startAgain();
    expect(server.content("session", "2")).toMatchObject({ id: 2 });
  });

  it("keeps all sessions of this PC and of the file, however many there are", async () => {
    // 2,500 sessions of this year.
    const full = Array.from({ length: 2_500 }, (_unused, index) => {
      const startedAt = new Date(Date.UTC(2026, 0, 1, index)).toISOString();
      return {
        ...session(1_000 + index, 1),
        startedAt,
        endedAt: new Date(Date.parse(startedAt) + 1_800_000).toISOString(),
      };
    }).reverse();
    const server = await desktopSignedIn(full);
    // Two sessions of last year, from a laptop that never had an account.
    const old = [91, 90].map((id) => ({
      ...session(id, 1),
      startedAt: `2025-03-${id - 80}T18:00:00.000Z`,
      endedAt: `2025-03-${id - 80}T18:30:00.000Z`,
    }));
    fileWith(server, { installUuid: LAPTOP, sessions: old });

    await addBackupToLibrary(yes);
    expect(sessionIds()).toHaveLength(2_502);
    expect(sessionIds().slice(-2)).toEqual([91, 90]);
    expect(readPersistedRecord().archivedSeconds ?? 0).toBe(0);
    await startAgain();
    expect(useAccount.getState().status).toMatchObject({ state: "synced" });
    expect(server.content("session", "90")).toMatchObject({ id: 90 });
    expect(server.content("session", "91")).toMatchObject({ id: 91 });

    // The next start sends nothing, and the same file adds nothing.
    server.requests.length = 0;
    await startAgain();
    const asked: { preview: { games: unknown[] } }[] = [];
    await addBackupToLibrary(async (question) => {
      asked.push(question);
      return true;
    });
    expect(asked[0].preview.games).toEqual([]);
    expect(sessionIds()).toHaveLength(2_502);
    expect(pushed(server)).toEqual([]);
  });

  it("keeps another PC's folded totals in the account as that PC's record", async () => {
    const server = await desktopSignedIn();
    fileWith(server, {
      installUuid: LAPTOP,
      sessions: [session(90, 9)],
      archivedSeconds: 7_200,
      archivedGameSeconds: { "igdb:119171": 7_200 },
    });

    await addBackupToLibrary(yes);
    expect(readPersistedRecord().archivedSeconds).toBe(7_200);

    await startAgain();
    expect(server.content("folded", LAPTOP)).toEqual({
      archivedSeconds: 7_200,
      archivedGameSeconds: { "igdb:119171": 7_200 },
    });
    // Never the sum under this PC's own name, and never a second time.
    expect(server.content("folded", DESKTOP)).toBeUndefined();
    server.requests.length = 0;
    persist();
    await syncNow();
    expect(pushed(server)).toEqual([]);
    expect(readPersistedRecord().archivedSeconds).toBe(7_200);
    expect(readPersistedRecord().addedTotals).toBeUndefined();
  });

  it("counts the totals of a PC once when two files of it are imported before the account is in reach", async () => {
    const server = await desktopSignedIn();
    const file = (id: number) =>
      fileWith(server, {
        installUuid: LAPTOP,
        sessions: [session(id, 9)],
        archivedSeconds: 7_200,
      });
    server.failing = "offline";
    server.failAfter = 0;

    file(90);
    await addBackupToLibrary(yes);
    await startAgain();
    file(91);
    await addBackupToLibrary(yes);
    await startAgain();
    expect(useAppStore.getState().archivedSeconds).toBe(7_200);

    server.failing = null;
    await syncNow();
    expect(server.content("folded", LAPTOP)).toEqual({ archivedSeconds: 7_200 });
    expect(useAppStore.getState().archivedSeconds).toBe(7_200);
  });

  it("counts the totals of a file once when the other PC sent them first", async () => {
    const server = await desktopSignedIn();
    fileWith(server, {
      installUuid: LAPTOP,
      sessions: [session(90, 9)],
      archivedSeconds: 7_200,
    });
    await addBackupToLibrary(yes);
    // The laptop signs in and sends what it folded, before this PC synced.
    await server.api("LAPTOP").push([
      {
        kind: "folded",
        key: LAPTOP,
        baseVersion: 0,
        content: { archivedSeconds: 7_200 },
      },
    ]);

    await startAgain();
    await syncNow();
    expect(useAccount.getState().status).toMatchObject({ state: "synced" });
    expect(useAppStore.getState().archivedSeconds).toBe(7_200);
    persist();
    expect(readPersistedRecord().addedTotals).toBeUndefined();
  });

  it("counts the totals of a file once when a sync brings them while the window is open", async () => {
    const server = await desktopSignedIn();
    configureAccountRuntime({ app: { load: loadSavedDataWhileRunning } });
    fileWith(server, {
      installUuid: LAPTOP,
      sessions: [session(90, 9)],
      archivedSeconds: 7_200,
    });
    await server.api("LAPTOP").push([
      {
        kind: "folded",
        key: LAPTOP,
        baseVersion: 0,
        content: { archivedSeconds: 7_200 },
      },
    ]);

    await addBackupToLibrary(async () => {
      await syncNow();
      return true;
    });
    await startAgain();
    await syncNow();

    expect(useAppStore.getState().archivedSeconds).toBe(7_200);
    expect(useAccount.getState().status).toMatchObject({ state: "synced" });
  });

  it("does not send the totals of a file once the account's library replaced it", async () => {
    const server = await desktopSignedIn();
    fileWith(server, {
      installUuid: LAPTOP,
      sessions: [session(90, 9)],
      archivedSeconds: 7_200,
    });
    server.failing = "offline";
    server.failAfter = 0;
    await addBackupToLibrary(yes);
    await startAgain();
    server.failing = null;

    expect(await takeAccountLibrary(async () => true)).toBe("reloading");
    expect(sessionIds()).toEqual([2, 1]);
    expect(readPersistedRecord().archivedSeconds ?? 0).toBe(0);
    expect(readPersistedRecord().addedTotals).toBeUndefined();
  });

  it("does not send the totals of a file to another account", async () => {
    const server = await desktopSignedIn();
    fileWith(server, {
      installUuid: LAPTOP,
      sessions: [session(90, 9)],
      archivedSeconds: 7_200,
    });
    server.failing = "offline";
    server.failAfter = 0;
    await addBackupToLibrary(yes);
    await startAgain();
    expect(readPersistedRecord().addedTotals).toBeDefined();

    await signOutOfAccount();
    persist();
    expect(readPersistedRecord().addedTotals).toBeUndefined();
  });

  it("does not add the totals of a file from this PC's own install: nobody can tell them from its own", async () => {
    const server = await desktopSignedIn();
    // This PC's install id, and no session in common: only the id says so.
    fileWith(server, {
      installUuid: DESKTOP,
      sessions: [session(90, 9)],
      archivedSeconds: 7_200,
    });

    await addBackupToLibrary(yes);

    expect(readPersistedRecord().archivedSeconds ?? 0).toBe(0);
    await startAgain();
    expect(pushed(server)).toEqual(["90"]);
  });

  it("keeps a session that ends while the window is open", async () => {
    const server = await desktopSignedIn();
    fileWith(server, { installUuid: LAPTOP, sessions: [session(90, 9)] });

    await addBackupToLibrary(async () => {
      useAppStore.setState((state) => ({
        recentSessions: [session(3, 12), ...state.recentSessions],
      }));
      return true;
    });

    expect(sessionIds()).toEqual([3, 90, 2, 1]);
    await startAgain();
    expect(server.content("session", "3")).toMatchObject({ id: 3 });
  });

  it("keeps what a sync takes while the file is added, and deletes none of it", async () => {
    const server = fakeAccountServer();
    const store = memorySyncState();
    const { signedIn } = accountServerFor(server, "DESKTOP");
    configureAccountRuntime({ server: signedIn, stateStore: () => store });
    thisPc(DESKTOP, [session(2, 2), session(1, 1)]);
    await signInWithCode("phil@example.com", "481526", async () => true);
    configureAccountRuntime({ app: running });
    fileWith(server, { installUuid: LAPTOP, sessions: [session(90, 9)] });
    // Another PC played and wrote a note; the answer takes its time.
    const journal = {
      gameId: 1,
      source: "igdb",
      gameName: "Celeste",
      note: "Finished on the laptop",
      updatedAt: "2026-11-05T19:00:00.000Z",
    };
    await server.api("LAPTOP").push([
      { kind: "session", key: "50", baseVersion: 0, content: session(50, 5) },
      { kind: "journal", key: "igdb:1", baseVersion: 0, content: journal },
    ]);
    const pull = signedIn.pull;
    let answer: () => void = () => {};
    let syncing: Promise<unknown> = Promise.resolve();
    await addBackupToLibrary(async () => {
      signedIn.pull = async (after) => {
        await new Promise<void>((resolve) => (answer = resolve));
        return pull(after);
      };
      syncing = syncNow();
      setImmediate(() => answer());
      return true;
    });
    await syncing;
    signedIn.pull = pull;

    expect(sessionIds()).toEqual([90, 50, 2, 1]);
    await startAgain();
    await syncNow();
    expect(server.content("session", "50")).toMatchObject({ id: 50 });
    expect(server.content("journal", "igdb:1")).toMatchObject({
      note: "Finished on the laptop",
    });
    expect(server.content("session", "90")).toMatchObject({ id: 90 });
  });

  it("adds the file also while the account cannot be reached, and sends it later", async () => {
    const server = await desktopSignedIn();
    fileWith(server, { installUuid: LAPTOP, sessions: [session(90, 9)] });
    server.failing = "offline";
    server.failAfter = 0;

    expect(await addBackupToLibrary(yes)).toMatchObject({ imported: true });
    expect(sessionIds()).toEqual([90, 2, 1]);
    await startAgain();
    expect(useAccount.getState().status).toEqual({ state: "offline" });
    expect(server.content("session", "90")).toBeUndefined();

    server.failing = null;
    await syncNow();
    expect(useAccount.getState().status).toMatchObject({ state: "synced" });
    expect(server.content("session", "90")).toMatchObject({ id: 90 });
  });

  it("sends the rest later when the connection breaks, and deletes nothing", async () => {
    const server = await desktopSignedIn();
    // More than one request takes.
    const old = Array.from({ length: 600 }, (_unused, index) => {
      const start = Date.UTC(2025, 0, 1, index);
      return {
        ...session(1_000 + index, 1),
        startedAt: new Date(start).toISOString(),
        endedAt: new Date(start + 1_800_000).toISOString(),
      };
    });
    fileWith(server, { installUuid: LAPTOP, sessions: old });
    await addBackupToLibrary(yes);
    const inAccount = () =>
      [...server.records.values()].filter(
        (record) => record.kind === "session" && !record.deleted,
      ).length;

    server.failing = "offline";
    server.failAfter = 1;
    await startAgain();
    expect(inAccount()).toBeGreaterThan(2);
    expect(inAccount()).toBeLessThan(602);

    server.failing = null;
    server.failAfter = Infinity;
    await syncNow();
    expect(useAccount.getState().status).toMatchObject({ state: "synced" });
    expect(inAccount()).toBe(602);
    expect(useAppStore.getState().recentSessions).toHaveLength(602);
  });

  it("changes nothing, here or in the account, when it cannot be saved", async () => {
    const server = await desktopSignedIn();
    fileWith(server, { installUuid: LAPTOP, sessions: [session(90, 9)] });
    const storage = storageThatCanBeFull();
    storage.full = true;

    await expect(addBackupToLibrary(yes)).rejects.toThrow(
      "PlayCounter couldn't save this backup because storage is full or unavailable. Nothing was changed.",
    );
    storage.full = false;
    expect(sessionIds()).toEqual([2, 1]);
    expect(reload).not.toHaveBeenCalled();
    expect(takeAddedNotice()).toBeNull();
    // PlayCounter goes on, and what is played from here on is synced.
    useAppStore.setState({
      recentSessions: [session(3, 12), session(2, 2), session(1, 1)],
    });
    persist();
    await syncNow();
    expect(pushed(server)).toEqual(["3"]);
  });

  // The file would bring back a part, and what is still missing would be
  // deleted in the account.
  it("adds nothing while most of the library is missing on this PC", async () => {
    const many = Array.from({ length: 60 }, (_unused, index) => {
      const start = Date.UTC(2026, 9, 1, index);
      return {
        ...session(index + 1, 1),
        startedAt: new Date(start).toISOString(),
        endedAt: new Date(start + 1_800_000).toISOString(),
      };
    }).reverse();
    const server = await desktopSignedIn(many);
    fileWith(server, { installUuid: LAPTOP, sessions: [session(90, 9)] });
    await addBackupToLibrary(yes);
    reload.mockClear();
    writePersistedRecord({ ...readPersistedRecord(), sessions: [] });
    await startAgain();
    expect(useAccount.getState().status).toEqual({
      state: "stopped",
      reason: "data-missing",
    });
    fileWith(server, { installUuid: DESKTOP, sessions: many.slice(20) });

    await expect(addBackupToLibrary(yes)).rejects.toThrow(
      "Most of your synced library is missing on this PC. Don't worry, nothing was deleted from your account.",
    );
    expect(sessionIds()).toEqual([]);
    expect(reload).not.toHaveBeenCalled();
  });

  it("refuses a file that is no backup before anything changes", async () => {
    const server = await desktopSignedIn();
    fileWith(server, {});
    invokeMock.mockImplementation(async (command: string) =>
      command === "pick_and_read_json_file" ? "not json" : null,
    );
    await expect(addBackupToLibrary(yes)).rejects.toThrow(
      "This file isn't a readable PlayCounter backup.",
    );
    expect(pushed(server)).toEqual([]);
    expect(reload).not.toHaveBeenCalled();
  });

  it("is not for a PC without an account: the import replaces there, as before", async () => {
    configureAccountRuntime({
      server: accountServerFor(fakeAccountServer(), "DESKTOP").signedIn,
      stateStore: memorySyncState,
    });
    thisPc(DESKTOP, [session(1, 1)]);
    expect(await addBackupToLibrary(yes)).toBeNull();
    expect(invoked("pick_and_read_json_file")).toEqual([]);
  });
});

// docs/account-merge-plan.md, B5. A PC that was set up from another PC's
// backup has that PC's install id. The server knows a PC by the key the PC
// made, and gives the one that signs in second a new install id.
describe("a PC with the install id of another PC of the account signs in", () => {
  const KEY = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const GIVEN = "33333333-3333-4333-8333-333333333333";
  /** What Rust holds as this PC's install id. */
  let installFile: string;
  let payloads: Parameters<AccountServer["finishSignIn"]>[0][];

  beforeEach(() => {
    installFile = DESKTOP;
    payloads = [];
    const plain = invokeMock.getMockImplementation()!;
    invokeMock.mockImplementation(async (command: string, args?: unknown) => {
      if (command === "account_pc_key") return KEY;
      if (command === "adopt_install_uuid") {
        installFile = (args as { value: string }).value;
        return installFile;
      }
      return plain(command, args);
    });
  });
  afterEach(() => setEndedSignIn(null));

  /** The server as `pc` reaches it. `given`: the install id it answers. */
  function serverFor(
    server: ReturnType<typeof fakeAccountServer>,
    pc: string,
    given?: string,
  ) {
    const reached = accountServerFor(server, pc);
    const finish = reached.signedIn.finishSignIn;
    reached.signedIn.finishSignIn = async (payload) => {
      payloads.push(payload);
      const answer = await finish(payload);
      return given
        ? { ...answer, device: { ...answer.device, installUuid: given } }
        : answer;
    };
    return reached;
  }

  /** The account, made on the desktop, which stays signed in elsewhere. */
  async function desktopsAccount() {
    const server = fakeAccountServer();
    configureAccountRuntime({
      server: serverFor(server, "DESKTOP").signedIn,
      stateStore: memorySyncState,
    });
    thisPc(DESKTOP, [session(2, 2), session(1, 1)]);
    await signInWithCode("phil@example.com", "481526", async () => true);
    await signOutOfAccount();
    invokeMock.mockClear();
    server.requests.length = 0;
    payloads = [];
    return server;
  }

  /** The laptop: the desktop's backup, with one more session. */
  function laptopFromBackup(server: ReturnType<typeof fakeAccountServer>) {
    const reached = serverFor(server, "LAPTOP", GIVEN);
    configureAccountRuntime({
      server: reached.signedIn,
      stateStore: memorySyncState,
    });
    thisPc(DESKTOP, [session(90, 9), session(2, 2), session(1, 1)]);
    installFile = DESKTOP;
    return reached;
  }

  it("sends the key this PC made for itself", async () => {
    const server = fakeAccountServer();
    configureAccountRuntime({
      server: serverFor(server, "DESKTOP").signedIn,
      stateStore: memorySyncState,
    });
    thisPc(DESKTOP, [session(1, 1)]);

    await signInWithCode("phil@example.com", "481526", async () => true);

    expect(payloads).toMatchObject([{ installUuid: DESKTOP, deviceKey: KEY }]);
    // Its own install id came back: nothing to take.
    expect(invoked("adopt_install_uuid")).toEqual([]);
    expect(useAppStore.getState().installUuid).toBe(DESKTOP);
  });

  it("sends no key when this PC cannot keep one, and is known by its install id", async () => {
    const plain = invokeMock.getMockImplementation()!;
    invokeMock.mockImplementation(async (command: string, args?: unknown) =>
      command === "account_pc_key" ? null : plain(command, args),
    );
    const server = fakeAccountServer();
    configureAccountRuntime({
      server: serverFor(server, "DESKTOP").signedIn,
      stateStore: memorySyncState,
    });
    thisPc(DESKTOP, [session(1, 1)]);

    const outcome = await signInWithCode(
      "phil@example.com",
      "481526",
      async () => true,
    );

    expect(outcome.kind).toBe("signed-in");
    expect(payloads).toHaveLength(1);
    expect("deviceKey" in payloads[0]).toBe(false);
  });

  it("takes the install id it is given, adds its library and starts the app as that PC", async () => {
    const server = await desktopsAccount();
    laptopFromBackup(server);

    const outcome = await signInWithCode(
      "phil@example.com",
      "481526",
      async () => true,
    );

    expect(outcome).toMatchObject({ kind: "reloading" });
    expect(installFile).toBe(GIVEN);
    expect(readPersistedRecord().installUuid).toBe(GIVEN);
    // The backup file holds the PC as it was.
    const backup = invoked("backup_local_data")[0][1] as { contents: string };
    expect(JSON.parse(backup.contents).data.installUuid).toBe(DESKTOP);
    // Only what the account lacks went out, and nothing was deleted there.
    expect(pushed(server)).toEqual(["90"]);
    expect([...server.records.values()].some((record) => record.deleted)).toBe(
      false,
    );
  });

  it("keeps its install id after a no", async () => {
    const server = await desktopsAccount();
    const { calls } = laptopFromBackup(server);

    const outcome = await signInWithCode(
      "phil@example.com",
      "481526",
      async () => false,
    );

    expect(outcome).toEqual({ kind: "cancelled" });
    expect(calls).toEqual(["signOut"]);
    expect(installFile).toBe(DESKTOP);
    expect(useAppStore.getState().installUuid).toBe(DESKTOP);
    expect(readPersistedRecord().installUuid).toBe(DESKTOP);
    expect(server.requests.filter((request) => "push" in request)).toEqual([]);
  });

  it("is that PC from the first record on when the account is still empty", async () => {
    const server = fakeAccountServer();
    configureAccountRuntime({
      server: serverFor(server, "LAPTOP", GIVEN).signedIn,
      stateStore: memorySyncState,
    });
    thisPc(DESKTOP, [session(1, 1)]);
    useToolUsage.setState({
      toolUsage: { "discord.exe": { days: { "2026-11-22": 450 } } },
    });
    persistAppState(persistableState());

    const outcome = await signInWithCode(
      "phil@example.com",
      "481526",
      // The new account holds software time too.
      async () => ({ holds: { notes: true, softwareTime: true } }),
    );

    expect(outcome.kind).toBe("signed-in");
    expect(installFile).toBe(GIVEN);
    expect(useAppStore.getState().installUuid).toBe(GIVEN);
    const software = pushed(server).filter((key) => key.endsWith("discord.exe"));
    expect(software).toEqual([`${GIVEN}:2026-11:discord.exe`]);
    // The next sync sends nothing again, and deletes nothing.
    server.requests.length = 0;
    await syncNow();
    expect(pushed(server)).toEqual([]);
  });

  it("does not go on where it stopped after the server ended its sign-in: it joins like any PC with a library", async () => {
    const server = fakeAccountServer();
    const known = memorySyncState();
    configureAccountRuntime({
      server: serverFor(server, "DESKTOP").signedIn,
      stateStore: () => known,
    });
    thisPc(DESKTOP, [session(1, 1)]);
    await signInWithCode("phil@example.com", "481526", async () => true);
    server.failing = "signed-out";
    server.failAfter = 0;
    useAppStore.setState({ recentSessions: [session(2, 2), session(1, 1)] });
    persistAppState(useAppStore.getState());
    await vi.advanceTimersByTimeAsync(3_000);
    expect(endedSignIn()).not.toBeNull();
    server.failing = null;
    server.failAfter = Infinity;
    // Meanwhile another PC with this install id signed in: this one is
    // given a new id when it comes back.
    configureAccountRuntime({
      server: serverFor(server, "DESKTOP", GIVEN).signedIn,
      stateStore: () => known,
    });
    const asked: string[] = [];

    const outcome = await signInWithCode(
      "phil@example.com",
      "481526",
      async (step) => {
        asked.push(step.kind);
        return true;
      },
    );

    expect(asked).toEqual(["add"]);
    expect(outcome).toMatchObject({ kind: "reloading" });
    expect(installFile).toBe(GIVEN);
    expect(server.content("session", "2")).toMatchObject({ id: 2 });
    expect([...server.records.values()].some((record) => record.deleted)).toBe(
      false,
    );
    expect(endedSignIn()).toBeNull();
  });
});

// docs/account-merge-plan.md, "Open" 8: Settings names an entry that does not
// fit in the player's words. Which record it is, the log says: once, not
// with every sync.
describe("a record the account cannot store is written to the log", () => {
  const logged = () =>
    useRuntimeLog
      .getState()
      .entries.map((entry) => entry.message)
      .filter((message) => message.includes("cannot store"));

  it("names the record once, however often the PC syncs, and again when it changes", async () => {
    const server = fakeAccountServer();
    configureAccountRuntime({
      server: accountServerFor(server, "DESKTOP").signedIn,
      stateStore: memorySyncState,
    });
    thisPc(DESKTOP, [session(1, 1)]);
    const journal = (note: string) => ({
      "igdb:113112": {
        game: { gameId: 113112, source: "igdb" as const },
        note,
        favorite: false,
        status: null,
        shelfIds: [],
        playthroughs: [],
        activePlaythroughId: null,
      },
    });
    useAppStore.setState({ gameJournals: journal("x".repeat(100_001)) });
    persistAppState(useAppStore.getState());

    await signInWithCode("phil@example.com", "481526", async () => true);
    await syncNow();
    await syncNow();

    expect(useAccount.getState().status).toMatchObject({
      state: "synced",
      leftOut: [{ kind: "journal", key: "igdb:113112", reason: "too-large" }],
    });
    expect(logged()).toEqual([
      "account sync: the account cannot store journal igdb:113112 (too-large); it stays on this PC",
    ]);

    // The note is cut down: it is sent, and the log says nothing more.
    useAppStore.setState({ gameJournals: journal("short") });
    persistAppState(useAppStore.getState());
    await syncNow();
    expect(server.content("journal", "igdb:113112")).toMatchObject({
      note: "short",
    });
    expect(logged()).toHaveLength(1);
  });
});

// docs/account-merge-plan.md, B7: the server's database was restored from a
// backup. The PC brings its account forward again by itself; nothing
// changes on the PC, nothing is asked, and the app does not start again.
describe("the server's data was set back", () => {
  it("sends again what the account lost, with the next sync, and notes it in the log", async () => {
    const server = fakeAccountServer();
    configureAccountRuntime({
      server: accountServerFor(server, "DESKTOP").signedIn,
      stateStore: memorySyncState,
    });
    thisPc(DESKTOP, [session(1, 1)]);
    await signInWithCode("phil@example.com", "481526", async () => true);
    const backup = server.backup();
    useAppStore.setState({ recentSessions: [session(2, 2), session(1, 1)] });
    persistAppState(useAppStore.getState());
    await vi.advanceTimersByTimeAsync(3_000);
    expect(server.content("session", "2")).toMatchObject({ id: 2 });
    invokeMock.mockClear();

    server.restore(backup);
    expect(server.content("session", "2")).toBeUndefined();
    const status = await syncNow();

    expect(status).toMatchObject({ state: "synced" });
    expect(server.content("session", "2")).toMatchObject({ id: 2 });
    expect(reload).not.toHaveBeenCalled();
    expect(invoked("backup_local_data")).toEqual([]);
    expect(readPersistedRecord().sessions).toHaveLength(2);
    const logged = () =>
      useRuntimeLog
        .getState()
        .entries.map((entry) => entry.message)
        .filter((message) => message.includes("set back"));
    expect(logged()).toEqual([
      "account sync: the server's data had been set back; this PC sent again what it knew",
    ]);
    // A sync after that is an ordinary one.
    await syncNow();
    expect(logged()).toHaveLength(1);
  });
});

// docs/account-merge-plan.md, "Step 7": whole games can be left out of what
// is added, the window shows the upload, and the next start says what came.
describe("games left out, and the card after the restart", () => {
  const H = 3600;
  const steam = (
    externalId: string,
    game: { gameId: number; name: string },
    hours: number,
  ) => ({
    provider: "steam",
    externalId,
    gameId: game.gameId,
    igdbId: game.gameId,
    source: "igdb",
    name: game.name,
    coverUrl: `https://covers.test/${externalId}.jpg`,
    importedAt: "2026-10-01T12:00:00.000Z",
    lastReadAt: "2026-10-01T12:00:00.000Z",
    providerSeconds: hours * H,
    linkedExeNames: [],
    linkedExeSources: [],
  });
  const HADES = { gameId: 119171, name: "Hades" };
  const STARDEW = { gameId: 300, name: "Stardew Valley" };
  const CELESTE = { gameId: 400, name: "Celeste" };
  const stardew = (id: number, day: number): Session => ({
    ...session(id, day),
    gameId: STARDEW.gameId,
    gameName: STARDEW.name,
    exeName: "Stardew Valley.exe",
  });

  /** This PC's saved data is `saved`, loaded by the app. */
  function thisPcHas(saved: Record<string, unknown>) {
    localStorage.clear();
    sessionStorage.clear();
    restorePersistedText(null);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
    useAppStore.setState(useAppStore.getInitialState(), true);
    hydrate();
  }

  /** The account, made on the desktop: Hades tracked and from Steam. */
  async function accountWithDesktop() {
    const server = fakeAccountServer();
    configureAccountRuntime({
      server: accountServerFor(server, "DESKTOP").signedIn,
      stateStore: memorySyncState,
    });
    thisPcHas({
      installUuid: DESKTOP,
      sessions: [session(2, 2), session(1, 1)],
      libraryImports: [steam("1145360", HADES, 20)],
    });
    await signInWithCode("phil@example.com", "481526", async () => true);
    await signOutOfAccount();
    invokeMock.mockClear();
    server.requests.length = 0;
    return server;
  }

  /** The laptop signs in and leaves out the games with these names. */
  async function laptopLeavesOut(
    server: ReturnType<typeof fakeAccountServer>,
    names: string[],
  ) {
    configureAccountRuntime({
      server: accountServerFor(server, "LAPTOP").signedIn,
      stateStore: memorySyncState,
    });
    thisPcHas({
      installUuid: LAPTOP,
      sessions: [stardew(95, 9), session(90, 9)],
      libraryImports: [
        steam("1145360", HADES, 21),
        steam("413150", STARDEW, 10),
        steam("504230", CELESTE, 2),
      ],
    });
    return signInWithCode("phil@example.com", "481526", async (question) => {
      if (question.kind !== "add") throw new Error(`asked "${question.kind}"`);
      const keys = names.map(
        (name) =>
          question.preview.games.find((game) => game.name === name)?.key,
      );
      expect(keys.every(Boolean), names.join(", ")).toBe(true);
      return { leaveOut: keys as string[] };
    });
  }

  it("adds nothing of a game left out, and starts the app without it", async () => {
    const server = await accountWithDesktop();
    const outcome = await laptopLeavesOut(server, ["Stardew Valley"]);

    expect(outcome).toMatchObject({ kind: "reloading" });
    expect(server.content("session", "95")).toBeUndefined();
    expect(server.content("session", "90")).toMatchObject({ id: 90 });
    const saved = readPersistedRecord();
    expect((saved.sessions as Session[]).map((item) => item.id)).toEqual([
      90, 2, 1,
    ]);
    expect(
      (saved.libraryImports as { externalId: string }[])
        .map((entry) => entry.externalId)
        .sort(),
    ).toEqual(["1145360", "504230"]);
    // The backup file holds the whole of this PC, the game left out too.
    const backup = invoked("backup_local_data")[0][1] as { contents: string };
    expect(
      (JSON.parse(backup.contents).data.sessions as Session[]).map(
        (item) => item.id,
      ),
    ).toEqual([95, 90]);
  });

  // Rule 8.
  it("marks a launcher game left out that the account does not have as removed on this PC, and no other", async () => {
    const server = await accountWithDesktop();
    await laptopLeavesOut(server, ["Stardew Valley", "Hades"]);
    expect(readLibraryAutoAdd().dismissed).toEqual(["steam:413150"]);
  });

  it("keeps what was added for the card of the next start, with the ticked games' numbers", async () => {
    const server = await accountWithDesktop();
    await laptopLeavesOut(server, ["Stardew Valley", "Hades"]);
    // Only Celeste came: new, 2 h from Steam, no session.
    expect(takeAddedNotice()).toEqual({
      from: "pc",
      games: 1,
      playtimeSeconds: 2 * H,
      sessions: 0,
      covers: ["https://covers.test/504230.jpg"],
    });
    // Read once: the start after that shows nothing.
    expect(takeAddedNotice()).toBeNull();
  });

  it("keeps nothing for the card when the player took only the account's library", async () => {
    const server = await accountWithDesktop();
    configureAccountRuntime({
      server: accountServerFor(server, "LAPTOP").signedIn,
      stateStore: memorySyncState,
    });
    thisPcHas({ installUuid: LAPTOP, sessions: [stardew(95, 9)] });
    await signInWithCode("phil@example.com", "481526", async () => "replace");
    expect(takeAddedNotice()).toBeNull();
  });

  describe("Import data on a signed-in PC", () => {
    async function desktopSignedIn() {
      const server = fakeAccountServer();
      configureAccountRuntime({
        server: accountServerFor(server, "DESKTOP").signedIn,
        stateStore: memorySyncState,
      });
      thisPc(DESKTOP, [session(2, 2), session(1, 1)]);
      await signInWithCode("phil@example.com", "481526", async () => true);
      server.requests.length = 0;
      takeAddedNotice();
      const contents = JSON.stringify({
        format: "playcounter-backup",
        version: 2,
        app: "PlayCounter",
        exportedAt: "2026-11-20T10:00:00.000Z",
        data: {
          installUuid: LAPTOP,
          sessions: [stardew(95, 9), session(90, 9)],
        },
      });
      vi.mocked(open).mockReset().mockResolvedValue("C:\\old\\backup.json");
      invokeMock.mockImplementation(async (command: string) => {
        if (command === "pick_and_read_json_file") return contents;
        if (command === "backup_local_data") return "C:\\backups\\x.json";
        if (command === "account_token_load") return "token-of-DESKTOP";
        return null;
      });
      return server;
    }

    it("adds nothing of a game left out of the file", async () => {
      await desktopSignedIn();
      await addBackupToLibrary(async ({ preview }) => ({
        leaveOut: [
          preview.games.find((game) => game.name === "Stardew Valley")!.key,
        ],
      }));
      expect(
        (readPersistedRecord().sessions as Session[]).map((item) => item.id),
      ).toEqual([90, 2, 1]);
      // The card of the next start: one Hades session of 30 minutes.
      expect(takeAddedNotice()).toEqual({
        from: "file",
        games: 0,
        playtimeSeconds: 1800,
        sessions: 1,
        covers: [],
      });
    });
  });
});

// PlayCounter writes a text file only under a .json name
// (src-tauri/src/lib.rs, `json_to_save`); the save window lets a player type
// any name.
describe("the account's data as a file", () => {
  it("saves through the dialog-paired json writer and returns false on cancel", async () => {
    configureAccountRuntime({
      server: accountServerFor(fakeAccountServer(), "DESKTOP").signedIn,
      stateStore: memorySyncState,
    });
    invokeMock.mockImplementation(async (command: string) =>
      command === "pick_and_write_json_file"
        ? "D:\\Backups\\my account.json"
        : null,
    );

    await expect(downloadAccountData()).resolves.toBe(true);

    const calls = invoked("pick_and_write_json_file");
    expect(calls).toHaveLength(1);
    expect(calls[0][1]).toMatchObject({
      defaultName: expect.stringMatching(/^playcounter-account-\d{4}-\d{2}-\d{2}\.json$/),
      filterName: "JSON",
    });

    invokeMock.mockResolvedValue(null);
    await expect(downloadAccountData()).resolves.toBe(false);
  });
});

describe("deleting the account with a confirmation code", () => {
  afterEach(() => forgetDeleteCodeSent());

  it("requests a code in the app language and deletes only once the code is accepted", async () => {
    const startAccountDelete = vi.fn(async () => null);
    const deleteOnServer = vi.fn(async (code: string) => {
      if (code !== "481526") {
        throw new AccountApiError(400, "wrong", { code: "wrong-code" });
      }
      return null;
    });
    configureAccountRuntime({
      server: {
        ...accountServerFor(fakeAccountServer(), "DESKTOP").signedIn,
        startAccountDelete,
        deleteAccount: deleteOnServer,
      },
      stateStore: memorySyncState,
    });
    setAccountSession({
      accountId: "account-1",
      email: "phil@example.com",
      displayName: null,
      since: "2026-08-25T09:36:36.527Z",
      deviceId: "device-DESKTOP",
      deviceName: "DESKTOP",
    });

    await requestDeleteAccountCode();
    expect(startAccountDelete).toHaveBeenCalledWith(expect.any(String));

    rememberDeleteCodeSent("account-1");
    await expect(deleteAccount("000000")).rejects.toMatchObject({
      status: 400,
      code: "wrong-code",
    });
    // A rejected code keeps the PC signed in.
    expect(useAccount.getState().session?.accountId).toBe("account-1");
    expect(deleteCodePendingFor("account-1")).toBe(true);

    await deleteAccount("481526");
    expect(deleteOnServer).toHaveBeenLastCalledWith("481526");
    expect(useAccount.getState().session).toBeNull();
    expect(deleteCodePendingFor("account-1")).toBe(false);
  });

  it("refuses to request a deletion code or delete the account during a visit", async () => {
    const startAccountDelete = vi.fn(async () => null);
    const deleteOnServer = vi.fn(async () => null);
    configureAccountRuntime({
      server: {
        ...accountServerFor(fakeAccountServer(), "DESKTOP").signedIn,
        startAccountDelete,
        deleteAccount: deleteOnServer,
      },
      stateStore: memorySyncState,
    });
    setAccountSession({
      accountId: "account-1",
      email: "phil@example.com",
      displayName: null,
      since: "2026-08-25T09:36:36.527Z",
      deviceId: "device-VISIT",
      deviceName: "FRIEND-PC",
      visit: true,
    });

    await expect(requestDeleteAccountCode()).rejects.toMatchObject({
      status: 403,
    });
    await expect(deleteAccount("481526")).rejects.toMatchObject({
      status: 403,
    });
    expect(startAccountDelete).not.toHaveBeenCalled();
    expect(deleteOnServer).not.toHaveBeenCalled();
    expect(useAccount.getState().session?.visit).toBe(true);
  });
});
