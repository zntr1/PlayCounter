// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { runtime, resetMock } = vi.hoisted(() => ({
  runtime: {
    requestSignInCode: vi.fn(),
    signInWithCode: vi.fn(),
    signOutOfAccount: vi.fn(),
    endVisitHere: vi.fn(),
    requestDeleteAccountCode: vi.fn(),
    deleteAccount: vi.fn(),
    renameAccount: vi.fn(),
    removeAccountPc: vi.fn(),
    signOutOtherPcs: vi.fn(),
    takeAccountLibrary: vi.fn(),
    downloadAccountData: vi.fn(),
    refreshAccount: vi.fn(),
    syncNow: vi.fn(),
    backUpThisPc: vi.fn(),
    setAccountHolds: vi.fn(),
    setAccountTitle: vi.fn(),
  },
  resetMock: vi.fn(),
}));
vi.mock("../../account/runtime", () => runtime);
vi.mock("../../resetLocalData", () => ({ resetLocalData: resetMock }));
const { toBlob, saveDialog, buildCoverWall, downloadArtImage } = vi.hoisted(
  () => ({
    toBlob: vi.fn(),
    saveDialog: vi.fn(),
    buildCoverWall: vi.fn(),
    downloadArtImage: vi.fn(),
  }),
);
vi.mock("html-to-image", () => ({ toBlob }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ save: saveDialog, open: vi.fn() }));
vi.mock("../../gameArt", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../gameArt")>()),
  downloadArtImage,
}));
vi.mock("../../account/coverWall", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../account/coverWall")>()),
  buildCoverWall,
}));
vi.mock("@tauri-apps/api/app", () => ({
  getVersion: vi.fn(async () => "1.8.0"),
}));
vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async () => null),
  convertFileSrc: (value: string) => value,
}));
vi.mock("@tauri-apps/plugin-autostart", () => ({
  isEnabled: vi.fn(async () => true),
  enable: vi.fn(),
  disable: vi.fn(),
}));

import { AccountApiError } from "@playcounter/core/account/api";
import {
  forgetCodeSent,
  forgetDeleteCodeSent,
} from "../../account/pendingCode";
import { resetWishesForTests } from "../../account/wishes";
import { buildPlayerCard } from "@playcounter/core/account/playerCard";
import { publishPlayerCard } from "../../account/playerCardStore";
import {
  setAccountSession,
  setEndedSignIn,
  useAccount,
} from "../../account/session";
import type { JoinAnswer, JoinQuestionData } from "../../account/runtime";
import { invoke } from "@tauri-apps/api/core";
import { clearGameDetailsCache } from "../../gameDetails";
import { customHeroArtKey, useAppStore, useToolUsage } from "../../store";
import { loadThisPc } from "../../thisPc";
import { AccountButton } from "../account/AccountButton";
import { forgetCoverWall } from "../account/profileArt";
import { forgetInlinedCardArt } from "../account/ShareCardDialog";
import { useProfileStageArt } from "../account/stageArt";
import { Showcase } from "../account/Showcase";
import { useTierListEntry } from "../tierListEntry";
import AccountView from "./AccountView";
import { SettingsView } from "./SettingsView";

// The Account page and its dialogs, as picked from docs/accounts-mockups.html:
// A (sidebar row), player card 1 (banner), and the texts of the mockup.
// Phil, 2026-11-29: the account's settings (sync, what it holds, the PCs,
// sign out, download, delete) are a group of Settings, "Account"; the
// player's page keeps the card and the showcase.

let container: HTMLDivElement;
let root: Root;

const text = () => document.body.textContent ?? "";
const button = (label: string) => {
  const found = [...document.body.querySelectorAll("button")].filter(
    (candidate) => candidate.textContent?.trim() === label,
  );
  if (found.length === 0) throw new Error(`no button "${label}"`);
  return found.at(-1)!;
};
const click = (label: string) => act(async () => button(label).click());
/** Every button with this label, in the order they are on the page. */
const buttons = (label: string) =>
  [...document.body.querySelectorAll("button")].filter(
    (candidate) => candidate.textContent?.trim() === label,
  );
/** One of two visible answers, by its first line. */
const answerOption = (title: string) => {
  const found = [
    ...document.body.querySelectorAll<HTMLElement>('[role="radio"]'),
  ].find((candidate) => candidate.textContent?.startsWith(title));
  if (!found) throw new Error(`no answer "${title}"`);
  return found;
};
/** An answer of "What your account holds", by the choice's name. */
const listAnswer = (name: string, answer: string) => {
  const group = document.body.querySelector<HTMLElement>(
    `[role="radiogroup"][aria-label="${name}"]`,
  );
  if (!group) throw new Error(`no choice "${name}"`);
  const found = [...group.querySelectorAll<HTMLElement>('[role="radio"]')].find(
    (candidate) => candidate.textContent?.trim() === answer,
  );
  if (!found) throw new Error(`no answer "${answer}" for "${name}"`);
  return found;
};
/** The answer that is chosen for a choice of the list. */
const chosen = (name: string) =>
  [
    ...document.body.querySelectorAll<HTMLElement>(
      `[role="radiogroup"][aria-label="${name}"] [role="radio"]`,
    ),
  ]
    .find((candidate) => candidate.getAttribute("aria-checked") === "true")
    ?.textContent?.trim();
/** The text of the list under a heading of the sign-in question. */
const listUnder = (heading: string) => {
  const title = [...document.body.querySelectorAll("h3")].find(
    (candidate) => candidate.textContent?.trim() === heading,
  );
  if (!title) throw new Error(`no list "${heading}"`);
  return title.parentElement?.textContent ?? "";
};
/** Animations off: the windows' numbers show at once instead of counting up. */
const withoutAnimations = () =>
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes("reduce"),
    addEventListener() {},
    removeEventListener() {},
  }));
/** The headings of the two columns of a join window, in their order. */
const columns = () =>
  [...document.body.querySelectorAll("h3")]
    .map((heading) => heading.textContent?.trim() ?? "")
    .filter((heading) =>
      ["Stays on this PC", "In your account"].includes(heading),
    );
async function type(input: HTMLInputElement, value: string) {
  await act(() => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const render = (element: ReturnType<typeof createElement>) =>
  act(async () => root.render(element));
/** Settings, opened on its Account group. */
async function renderAccountSettings() {
  useAppStore.getState().setSettingsGroup("account");
  await render(createElement(SettingsView));
  // Let the version and auto-start checks answer.
  await act(async () => {});
}

const phil = {
  accountId: "account-1",
  email: "phil@example.com",
  displayName: "Phil",
  since: "2026-11-22T10:00:00.000Z",
  deviceId: "device-desktop",
  deviceName: "DESKTOP-PHIL",
};

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  localStorage.clear();
  for (const mock of Object.values(runtime)) mock.mockReset();
  resetMock.mockReset();
  toBlob.mockReset();
  saveDialog.mockReset();
  buildCoverWall.mockReset();
  buildCoverWall.mockResolvedValue(null);
  forgetCoverWall();
  // A game's details a test before looked up are not this test's: the
  // lookup keeps them while the app runs.
  clearGameDetailsCache();
  vi.mocked(invoke).mockClear();
  useProfileStageArt.setState(useProfileStageArt.getInitialState(), true);
  useAppStore.setState(useAppStore.getInitialState(), true);
  useToolUsage.setState({ toolUsage: {} });
  setAccountSession(null);
  setEndedSignIn(null);
  // A code a test before asked for is not this test's.
  forgetCodeSent();
  forgetDeleteCodeSent();
  publishPlayerCard(
    buildPlayerCard(
      [
        {
          gameId: 1,
          source: "igdb",
          igdbId: 1,
          name: "Hades",
          coverUrl: "https://images.example/hades.jpg",
          totalSeconds: 212 * 3600,
        },
      ],
      () => ({ tier: "S" }),
    ),
  );
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(() => root.unmount());
  container.remove();
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

describe("without an account", () => {
  it("says what an account is for, and that PlayCounter works without one", async () => {
    await render(createElement(AccountView));
    expect(text()).toContain("Your gaming life, on every PC");
    expect(text()).toContain("New PC? Sign in and everything is there.");
    expect(text()).toContain(
      "PlayCounter works without an account, exactly as it does now.",
    );
    // The card it would get, from what this PC has tracked.
    expect(text()).toContain("Your card, from what this PC has tracked");
    expect(runtime.refreshAccount).not.toHaveBeenCalled();
  });

  it("says in Settings, under Account, that this PC is not signed in, and signs in from there", async () => {
    await renderAccountSettings();
    expect(
      container.querySelector("[data-settings-page] h2")?.textContent,
    ).toBe("Account");
    expect(text()).toContain("Not signed in");
    // Nothing of a signed-in account.
    expect(text()).not.toContain("Your PCs");
    expect(text()).not.toContain("What your account holds");
    expect(buttons("Sign out")).toEqual([]);
    expect(buttons("Delete account")).toEqual([]);

    await click("Sign in with email");
    expect(
      document.querySelector<HTMLInputElement>('input[type="email"]'),
    ).not.toBeNull();
    expect(runtime.refreshAccount).not.toHaveBeenCalled();
  });

  it("signs in with email and code, and asks before the library moves", async () => {
    withoutAnimations();
    runtime.requestSignInCode.mockResolvedValue(null);
    let answer: Promise<JoinAnswer> | undefined;
    runtime.signInWithCode.mockImplementation(
      async (
        _email: string,
        _code: string,
        confirm: (question: JoinQuestionData) => Promise<JoinAnswer>,
      ) => {
        // Most of this library came from launcher imports: 5 sessions were
        // tracked here, My Games shows 251 games and 1,284 hours.
        answer = confirm({
          kind: "move",
          here: { sessions: 5, trackedSeconds: 2 * 3600 },
          cards: {
            account: null,
            here: { games: 251, playtimeSeconds: 1284 * 3600, sessions: 5 },
          },
          holds: { notes: true, softwareTime: false },
        });
        return (await answer)
          ? { kind: "signed-in", status: { state: "synced", at: 0 } }
          : { kind: "cancelled" };
      },
    );
    await render(createElement(AccountView));

    await click("Sign in with email");
    expect(text()).toContain("Sign in to PlayCounter");
    await type(
      document.querySelector<HTMLInputElement>('input[type="email"]')!,
      "  phil@example.com ",
    );
    // Whose PC: the player's own (docs/visit-mode-plan.md).
    await act(async () => answerOption("My PC").click());
    await click("Send code");
    expect(runtime.requestSignInCode).toHaveBeenCalledWith("phil@example.com");
    expect(text()).toContain(
      "We sent 6 digits to phil@example.com. The code works for 10 minutes.",
    );

    await type(
      document.querySelector<HTMLInputElement>('input[inputmode="numeric"]')!,
      "481 526",
    );
    await click("Sign in");
    expect(runtime.signInWithCode).toHaveBeenCalledWith(
      "phil@example.com",
      "481526",
      expect.any(Function),
      { visit: false },
    );
    expect(text()).toContain("Your library moves into your account");
    // Games and playtime as My Games shows them, not the tracked 2 hours.
    expect(text()).toContain("Games251");
    expect(text()).toContain("Playtime1284h 0m");
    expect(text()).toContain("Sessions5");
    expect(text()).not.toContain("Tracked time");
    expect(text()).toContain("Folders and launch files");
    // docs/account-merge-plan.md, Step 8, 1: this PC's most played covers
    // flow into the new account, which has no picture yet.
    expect(
      document.querySelector('img[src="https://images.example/hades.jpg"]'),
    ).not.toBeNull();
    expect(text()).toContain("Your new account");
    expect(text()).toContain("phil@example.com");

    await click("Move my library");
    // Nothing picked: what a new account is set to.
    expect(await answer).toEqual({
      holds: { notes: true, softwareTime: false },
    });
    // Step 8, 9: the same window says it is done, with the numbers; no toast.
    expect(text()).toContain("Your library is in your account");
    expect(text()).toContain(
      "Sign in on another PC, and it shows this library too.",
    );
    expect(text()).toContain(
      "Your library stays on this PC and syncs with your account.",
    );
    expect(text()).toContain("Games251");
    expect(buttons("Move my library")).toEqual([]);
    expect(useAppStore.getState().toasts).toEqual([]);
    await click("Done");
    expect(text()).not.toContain("Your library is in your account");
  });

  // Phil, 2026-12-26: a new account on a PC without a library. Variant A of
  // docs/account-new-empty-mockup.html: only the choices, no move.
  it("asks only what a new account holds when this PC has no library, then closes with a short message", async () => {
    withoutAnimations();
    runtime.requestSignInCode.mockResolvedValue(null);
    let finish!: (outcome: unknown) => void;
    let given: JoinAnswer | undefined;
    runtime.signInWithCode.mockImplementation(
      async (
        _email: string,
        _code: string,
        confirm: (question: JoinQuestionData) => Promise<JoinAnswer>,
      ) => {
        given = await confirm({
          kind: "move",
          nothingHere: true,
          here: { sessions: 0, trackedSeconds: 0 },
          cards: {
            account: null,
            here: { games: 0, playtimeSeconds: 0, sessions: 0 },
          },
          holds: { notes: true, softwareTime: false },
        });
        return new Promise((resolve) => {
          finish = resolve;
        });
      },
    );
    await render(createElement(AccountView));
    await click("Sign in with email");
    await type(
      document.querySelector<HTMLInputElement>('input[type="email"]')!,
      "phil@example.com",
    );
    await act(async () => answerOption("My PC").click());
    await click("Send code");
    await type(
      document.querySelector<HTMLInputElement>('input[inputmode="numeric"]')!,
      "481526",
    );
    await click("Sign in");

    const dialog = () =>
      document.querySelector('[role="dialog"]')?.textContent ?? "";
    expect(dialog()).toContain("Your account is ready");
    expect(dialog()).toContain("phil@example.com");
    expect(dialog()).not.toContain("moves into your account");
    expect(dialog()).not.toContain("Playtime");
    expect(buttons("Move my library")).toEqual([]);

    await act(async () =>
      (listAnswer("Notes", "Only on this PC") as HTMLButtonElement).click(),
    );
    await click("Continue");
    expect(given).toEqual({ holds: { notes: false, softwareTime: false } });
    // Nothing can be changed while the account is told.
    expect(
      (listAnswer("Notes", "In my account") as HTMLButtonElement).disabled,
    ).toBe(true);

    await act(async () =>
      finish({ kind: "signed-in", status: { state: "synced", at: 0 } }),
    );
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(useAppStore.getState().toasts).toMatchObject([
      {
        tone: "success",
        title: "You are signed in",
        detail:
          "What you play from now on is kept in your account and on your other PCs.",
      },
    ]);
  });

  // docs/account-merge-plan.md, Step 8, 8: the window stays while the
  // library is sent.
  it("shows the move in the same window while the library is sent, and nothing can be changed then", async () => {
    withoutAnimations();
    runtime.requestSignInCode.mockResolvedValue(null);
    let finish!: (outcome: unknown) => void;
    runtime.signInWithCode.mockImplementation(
      async (
        _email: string,
        _code: string,
        confirm: (question: JoinQuestionData) => Promise<JoinAnswer>,
      ) => {
        await confirm({
          kind: "move",
          here: { sessions: 5, trackedSeconds: 2 * 3600 },
          cards: {
            account: null,
            here: { games: 251, playtimeSeconds: 1284 * 3600, sessions: 5 },
          },
          holds: { notes: true, softwareTime: false },
        });
        return new Promise((resolve) => {
          finish = resolve;
        });
      },
    );
    await render(createElement(AccountView));
    await click("Sign in with email");
    await type(
      document.querySelector<HTMLInputElement>('input[type="email"]')!,
      "phil@example.com",
    );
    await act(async () => answerOption("My PC").click());
    await click("Send code");
    await type(
      document.querySelector<HTMLInputElement>('input[inputmode="numeric"]')!,
      "481526",
    );
    await click("Sign in");
    await click("Move my library");

    expect(text()).toContain("Your library moves into your account");
    expect(text()).toContain("Moving your library");
    expect(text()).toContain("Getting your library ready…");
    await act(async () => useAccount.setState({ upload: { done: 3, total: 10 } }));
    expect(text()).toContain("Synced 3 of 10 items");
    expect(
      document
        .querySelector('[role="progressbar"]')
        ?.getAttribute("aria-valuenow"),
    ).toBe("30");
    expect(buttons("Move my library")).toEqual([]);
    expect(buttons("Not now, sign out")).toEqual([]);
    expect(
      (listAnswer("Notes", "Only on this PC") as HTMLButtonElement).disabled,
    ).toBe(true);
    await act(async () =>
      document.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      ),
    );
    expect(text()).toContain("Moving your library");

    await act(async () => {
      useAccount.setState({ upload: null });
      finish({ kind: "signed-in", status: { state: "synced", at: 0 } });
    });
    expect(text()).toContain("Your library is in your account");
  });

  // Step 8, 10.
  it("says in the window that the rest is sent later when the connection broke off", async () => {
    withoutAnimations();
    runtime.requestSignInCode.mockResolvedValue(null);
    runtime.signInWithCode.mockImplementation(
      async (
        _email: string,
        _code: string,
        confirm: (question: JoinQuestionData) => Promise<JoinAnswer>,
      ) =>
        (await confirm({
          kind: "move",
          here: { sessions: 5, trackedSeconds: 2 * 3600 },
          cards: { account: null, here: null },
          holds: { notes: true, softwareTime: false },
        }))
          ? { kind: "signed-in", status: { state: "offline" } }
          : { kind: "cancelled" },
    );
    await render(createElement(AccountView));
    await click("Sign in with email");
    await type(
      document.querySelector<HTMLInputElement>('input[type="email"]')!,
      "phil@example.com",
    );
    await act(async () => answerOption("My PC").click());
    await click("Send code");
    await type(
      document.querySelector<HTMLInputElement>('input[inputmode="numeric"]')!,
      "481526",
    );
    await click("Sign in");
    await click("Move my library");
    expect(text()).toContain("Your library is in your account");
    expect(text()).toContain(
      "The rest of your library is sent when the connection is back.",
    );
    expect(useAppStore.getState().toasts).toEqual([]);
  });

  // Step 8, 11.
  it("says a sign-in that asked nothing with a toast", async () => {
    runtime.requestSignInCode.mockResolvedValue(null);
    runtime.signInWithCode.mockResolvedValue({
      kind: "signed-in",
      status: { state: "synced", at: 0 },
    });
    await render(createElement(AccountView));
    await click("Sign in with email");
    await type(
      document.querySelector<HTMLInputElement>('input[type="email"]')!,
      "phil@example.com",
    );
    await act(async () => answerOption("My PC").click());
    await click("Send code");
    await type(
      document.querySelector<HTMLInputElement>('input[inputmode="numeric"]')!,
      "481526",
    );
    await click("Sign in");
    expect(useAppStore.getState().toasts[0]).toMatchObject({
      title: "Your library is in your account",
    });
    expect(text()).not.toContain("Sign in on another PC");
  });

  it("shows both libraries by their games and playtime before the account replaces this PC's", async () => {
    runtime.requestSignInCode.mockResolvedValue(null);
    runtime.signInWithCode.mockImplementation(
      async (
        _email: string,
        _code: string,
        confirm: (question: JoinQuestionData) => Promise<boolean>,
      ) => {
        await confirm({
          kind: "replace",
          account: { sessions: 5, trackedSeconds: 2 * 3600 },
          here: { sessions: 1, trackedSeconds: 1800 },
          cards: {
            account: { games: 251, playtimeSeconds: 1284 * 3600, sessions: 5 },
            here: { games: 3, playtimeSeconds: 96 * 3600, sessions: 1 },
          },
          holds: { notes: true, softwareTime: false },
        });
        return { kind: "cancelled" };
      },
    );
    await render(createElement(AccountView));
    await click("Sign in with email");
    await type(
      document.querySelector<HTMLInputElement>('input[type="email"]')!,
      "phil@example.com",
    );
    // Whose PC: the player's own (docs/visit-mode-plan.md).
    await act(async () => answerOption("My PC").click());
    await click("Send code");
    await type(
      document.querySelector<HTMLInputElement>('input[inputmode="numeric"]')!,
      "481526",
    );
    await click("Sign in");
    expect(text()).toContain("This account already has a library");
    // docs/account-merge-plan.md, Step 8, 14.
    expect(text()).toContain("Games251This PC: 3");
    expect(text()).toContain("Playtime1284h 0mThis PC: 96h 0m");
    expect(text()).toContain("Sessions5This PC: 1");
    // Step 8, 16.
    expect(text()).toContain(
      "This PC's library is saved to a backup file first.",
    );
    expect(text()).toContain(
      "Import data in Settings adds it to your library later.",
    );
    expect(buttons("Cancel and sign out")).toHaveLength(1);
    expect(buttons("Use the account's library")).toHaveLength(1);
  });

  it("falls back to the tracked sessions for an account whose numbers no PC has sent yet", async () => {
    runtime.requestSignInCode.mockResolvedValue(null);
    runtime.signInWithCode.mockImplementation(
      async (
        _email: string,
        _code: string,
        confirm: (question: JoinQuestionData) => Promise<boolean>,
      ) => {
        await confirm({
          kind: "replace",
          account: { sessions: 5, trackedSeconds: 2 * 3600 },
          here: { sessions: 1, trackedSeconds: 1800 },
          cards: {
            account: null,
            here: { games: 3, playtimeSeconds: 96 * 3600, sessions: 1 },
          },
          holds: { notes: true, softwareTime: true },
        });
        return { kind: "cancelled" };
      },
    );
    await render(createElement(AccountView));
    await click("Sign in with email");
    await type(
      document.querySelector<HTMLInputElement>('input[type="email"]')!,
      "phil@example.com",
    );
    // Whose PC: the player's own (docs/visit-mode-plan.md).
    await act(async () => answerOption("My PC").click());
    await click("Send code");
    await type(
      document.querySelector<HTMLInputElement>('input[inputmode="numeric"]')!,
      "481526",
    );
    await click("Sign in");
    // Step 8, 14: one card missing: both sides by their records.
    expect(text()).toContain("Sessions5This PC: 1");
    expect(text()).toContain("Tracked time2h 0mThis PC: 30m");
    expect(text()).not.toMatch(/Games\d/);
  });

  it("says when a code is wrong, and lets the player try again", async () => {
    runtime.requestSignInCode.mockResolvedValue(null);
    runtime.signInWithCode.mockResolvedValue({ kind: "wrong-code" });
    await render(createElement(AccountView));
    await click("Sign in with email");
    await type(
      document.querySelector<HTMLInputElement>('input[type="email"]')!,
      "phil@example.com",
    );
    // Whose PC: the player's own (docs/visit-mode-plan.md).
    await act(async () => answerOption("My PC").click());
    await click("Send code");
    await type(
      document.querySelector<HTMLInputElement>('input[inputmode="numeric"]')!,
      "000000",
    );
    await click("Sign in");
    expect(text()).toContain("This code is wrong or no longer valid.");
    expect(text()).toContain("Enter the code");
  });

  it("does not ask the server for a code for something that is no email address", async () => {
    await render(createElement(AccountView));
    await click("Sign in with email");
    await type(
      document.querySelector<HTMLInputElement>('input[type="email"]')!,
      "phil",
    );
    // Whose PC: the player's own (docs/visit-mode-plan.md).
    await act(async () => answerOption("My PC").click());
    await click("Send code");
    expect(runtime.requestSignInCode).not.toHaveBeenCalled();
    expect(text()).toContain("Enter a valid email address.");
  });
});

// docs/accounts-plan.md, "A PC that signs in again goes on where it
// stopped", point 6.
describe("on a PC the server signed out", () => {
  beforeEach(() => {
    setEndedSignIn({ accountId: "account-1", email: "phil@example.com" });
  });

  it("says that signing in again goes on where the PC stopped", async () => {
    await render(createElement(AccountView));
    expect(text()).toContain(
      "This PC was signed out of phil@example.com. Sign in again to pick up where you left off. Anything tracked since then will sync to your account.",
    );
  });

  it("has the address ready in the sign-in window", async () => {
    await render(createElement(AccountView));
    await click("Sign in with email");
    expect(
      document.querySelector<HTMLInputElement>('input[type="email"]')!.value,
    ).toBe("phil@example.com");
  });
});

describe("with an account", () => {
  beforeEach(() => {
    setAccountSession(phil);
    useAccount.setState({
      status: { state: "synced", at: Date.parse("2026-11-22T12:00:00.000Z") },
      devices: [
        {
          id: "device-desktop",
          name: "DESKTOP-PHIL",
          installUuid: "11111111-1111-4111-8111-111111111111",
          kind: "pc",
          createdAt: "2026-11-22T10:00:00.000Z",
          lastSeenAt: "2026-11-22T12:00:00.000Z",
        },
        {
          id: "device-laptop",
          name: "LAPTOP",
          installUuid: "22222222-2222-4222-8222-222222222222",
          kind: "pc",
          createdAt: "2026-11-22T11:00:00.000Z",
          lastSeenAt: "2026-11-19T12:00:00.000Z",
        },
      ],
    });
  });

  it("shows the player's card and showcase, and none of the account's settings", async () => {
    await render(createElement(AccountView));
    expect(text()).toContain("Phil");
    // docs/profile-plan.md: the showcase starts with these four.
    expect(text()).toContain("Favorite game");
    expect(text()).toContain("Tier list");
    expect(text()).toContain("Where you play");
    expect(text()).toContain("Most played");
    expect(runtime.refreshAccount).toHaveBeenCalledOnce();
    // Those are in Settings, under Account.
    expect(text()).not.toContain("Up to date");
    expect(text()).not.toContain("Your PCs");
    expect(text()).not.toContain("What your account holds");
    expect(text()).not.toContain("phil@example.com");
    // Sign out is on the page too (Phil, 2026-11-30); the rest is not.
    expect(buttons("Download my data")).toEqual([]);
    expect(buttons("Delete account")).toEqual([]);
  });

  // docs/profile-redesign-mockups.html, A (Phil, 2026-11-30): the banner is
  // the page's stage. Its buttons are a quiet row at the top right: Share,
  // then Banner, Showcase and Account, always shown.
  it("has Share, then Banner, Showcase and Account at the top of the stage", async () => {
    await render(createElement(AccountView));
    expect(button("Banner").title).toBe("Change banner");
    expect(button("Showcase").title).toBe("Edit showcase");
    expect(button("Account").title).toBe("Account settings");
    expect(button("Banner").parentElement).toBe(button("Account").parentElement);
    expect(button("Share")).toBeTruthy();

    await click("Banner");
    expect(text()).toContain("Picture and banner");
  });

  // The mockup's figures: "finished" instead of "sessions".
  // Phil, 2026-11-30: "Konto = no launcher = PlayCounter". The hours no
  // launcher reports are the ones PlayCounter counted.
  it("calls the hours without a launcher PlayCounter in Where you play", async () => {
    await render(createElement(AccountView));
    const heading = [...document.querySelectorAll("h3")].find((candidate) =>
      candidate.textContent?.includes("Where you play"),
    )!;
    const block = heading.parentElement!;
    expect(block.textContent).toContain("PlayCounter");
    expect(block.textContent).not.toContain("No launcher");
    expect(
      block.querySelector('img[src="/brand/playcounter-mark-small.svg"]'),
    ).not.toBeNull();
  });

  it("shows the hours, the games, the finished games and the milestones, not the sessions", async () => {
    await render(createElement(AccountView));
    expect(
      document.querySelector("[data-profile-figures]")?.textContent,
    ).toBe("212h 0mplayed1games0finished0milestones");
  });

  // docs/profile-showcase-size-mockups.html, 1 + 2 with covers of one size
  // (Phil, 2026-12-13).
  describe("the size of the showcase's blocks", () => {
    let width = 1640;
    beforeEach(() => {
      width = 1640;
      vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(
        () => width,
      );
      const tiers = [...Array(30).fill("S"), "B", "F"];
      publishPlayerCard(
        buildPlayerCard(
          tiers.map((tier, index) => ({
            gameId: index + 1,
            source: "igdb" as const,
            igdbId: index + 1,
            name: `Game ${index + 1}`,
            coverUrl: `https://images.example/${index + 1}.jpg`,
            totalSeconds: (100 - index) * 3600,
            tier,
          })),
          (game) => ({ tier: game.tier }),
        ),
      );
    });
    afterEach(() => vi.restoreAllMocks());

    const block = (name: string) => {
      const heading = [...document.querySelectorAll("h3")].find((candidate) =>
        candidate.textContent?.includes(name),
      );
      const found = heading?.closest<HTMLElement>("[data-showcase-block]");
      if (!found) throw new Error(`no block "${name}"`);
      return found;
    };
    const size = (name: string, label: string) =>
      [...block(name).querySelectorAll("button")].find(
        (candidate) => candidate.textContent?.trim() === label,
      );

    // docs/tier-list-plan.md, "The Profile's tier block": "+N" now also
    // in the Normal block, where rows were cut without it.
    it("shows six places of a tier, the rest as +N, and only S to C while the tier list is normal", async () => {
      await render(createElement(AccountView));
      const tiers = block("Tier list");
      // S: five covers and +25; B: its one cover.
      expect(tiers.querySelectorAll("img")).toHaveLength(6);
      expect(
        tiers.querySelector('[data-more-tier="S"]')?.textContent,
      ).toBe("+25Tier list");
      expect(tiers.textContent).toContain("D and F: 1 game");
    });

    it("shows every tier at full width, with what does not fit as +N", async () => {
      useAppStore.getState().updatePlayerProfile({ wide: ["tiers"] });
      await render(createElement(AccountView));
      const tiers = block("Tier list");
      const lanes = [...tiers.querySelectorAll("[data-tier]")];
      expect(lanes.map((lane) => lane.getAttribute("data-tier"))).toEqual([
        "S",
        "B",
        "F",
      ]);
      // 15 places of at most 94 px: 14 covers and the rest.
      expect(lanes[0].querySelectorAll("img")).toHaveLength(14);
      expect(lanes[0].textContent).toBe("S30+16Tier list");
      expect(lanes[2].textContent).toBe("F1");
      expect(tiers.textContent).not.toContain("D and F");
      // Nothing else is in its row.
      expect(tiers.parentElement?.children).toHaveLength(1);
    });

    // docs/tier-list-plan.md, "The Profile's tier block".
    it("opens the Tier list page at the tier from +N, at D or F from D and F, and from Open", async () => {
      await render(createElement(AccountView));
      const tiers = block("Tier list");
      await act(async () =>
        tiers.querySelector<HTMLElement>('[data-more-tier="S"]')!.click(),
      );
      expect(useAppStore.getState().activeView).toBe("tierList");
      expect(useTierListEntry.getState()).toEqual({
        fromProfile: true,
        tier: "S",
      });

      useAppStore.getState().setActiveView("profile");
      await render(createElement(AccountView));
      await act(async () =>
        [...block("Tier list").querySelectorAll("button")]
          .find((button) => button.textContent?.startsWith("D and F"))!
          .click(),
      );
      expect(useTierListEntry.getState().tier).toBe("F");

      useAppStore.getState().setActiveView("profile");
      await render(createElement(AccountView));
      await act(async () => size("Tier list", "Open")!.click());
      expect(useAppStore.getState().activeView).toBe("tierList");
      expect(useTierListEntry.getState().tier).toBeNull();
    });

    it("on the website, which has no Tier list page, opens and closes the row where it is", async () => {
      useAppStore.getState().updatePlayerProfile({ wide: ["tiers"] });
      await render(
        createElement(Showcase, { editing: false, onDone: () => undefined }),
      );
      const lane = () =>
        block("Tier list").querySelector<HTMLElement>('[data-tier="S"]')!;
      expect(block("Tier list").textContent).not.toContain("Open");
      await act(async () =>
        lane().querySelector<HTMLElement>('[data-more-tier="S"]')!.click(),
      );
      expect(useAppStore.getState().activeView).not.toBe("tierList");
      expect(lane().querySelectorAll("img")).toHaveLength(30);
      await act(async () =>
        [...lane().querySelectorAll("button")]
          .find((button) => button.textContent === "Show less")!
          .click(),
      );
      expect(lane().querySelectorAll("img")).toHaveLength(14);
    });

    it("on the website shows D and F below the others on request", async () => {
      await render(
        createElement(Showcase, { editing: false, onDone: () => undefined }),
      );
      const toggle = () =>
        [...block("Tier list").querySelectorAll("button")].find((button) =>
          /D and F/.test(button.textContent ?? ""),
        )!;
      expect(toggle().textContent).toBe("Show D and F: 1 game");
      await act(async () => toggle().click());
      expect(block("Tier list").textContent).toContain("F");
      expect(toggle().textContent).toBe("Hide D and F");
      expect(block("Tier list").querySelectorAll("img")).toHaveLength(7);
    });

    it("picks Normal or Full width per block while the showcase is edited", async () => {
      await render(createElement(AccountView));
      expect(size("Tier list", "Full width")).toBeUndefined();
      await click("Showcase");
      expect(size("Tier list", "Normal")?.getAttribute("aria-pressed")).toBe("true");
      await act(async () => size("Tier list", "Full width")!.click());
      expect(size("Tier list", "Full width")?.getAttribute("aria-pressed")).toBe(
        "true",
      );
      expect(useAppStore.getState().playerProfile.wide).toEqual(["tiers"]);
      await act(async () => size("Tier list", "Normal")!.click());
      expect(useAppStore.getState().playerProfile.wide).toBeUndefined();
    });

    it("keeps the normal blocks and offers no size on a phone", async () => {
      width = 343;
      useAppStore.getState().updatePlayerProfile({ wide: ["tiers"] });
      await render(createElement(AccountView));
      expect(block("Tier list").querySelectorAll("[data-tier]")).toHaveLength(0);
      await click("Showcase");
      expect(size("Tier list", "Full width")).toBeUndefined();
    });
  });

  // The stage's picture runs on behind the title bar (App.tsx reads it).
  it("puts the wall of the player's covers on the stage while the banner is automatic", async () => {
    buildCoverWall.mockResolvedValue("blob:cover-wall");
    await render(createElement(AccountView));
    await act(async () => {});
    expect(buildCoverWall).toHaveBeenCalledWith([
      "https://images.example/hades.jpg",
    ]);
    expect(useProfileStageArt.getState().art?.url).toBe("blob:cover-wall");
  });

  it("puts the picked banner game's wide art on the stage, at its height", async () => {
    useAppStore.setState({
      customHeroArt: {
        [customHeroArtKey({ gameId: 1, source: "igdb" })]: "/hades-banner.jpg",
      },
    });
    useAppStore.getState().updatePlayerProfile({
      banner: {
        game: {
          gameId: 1,
          source: "igdb",
          igdbId: 1,
          name: "Hades",
          coverUrl: "https://images.example/hades.jpg",
        },
        y: 30,
      },
    });
    await render(createElement(AccountView));
    expect(useProfileStageArt.getState().art).toEqual({
      url: "/hades-banner.jpg",
      y: 30,
    });
  });

  // Phil, 2026-11-30: banners took long to come. Until the game's wide art
  // has been looked up, the stage stays empty instead of stretching its cover.
  it("leaves the stage empty while the banner game's wide art is still looked up", async () => {
    vi.stubGlobal("fetch", vi.fn(() => new Promise(() => {})));
    useAppStore.getState().updatePlayerProfile({
      banner: {
        game: {
          gameId: 1,
          source: "igdb",
          igdbId: 1,
          name: "Hades",
          coverUrl: "https://images.example/hades.jpg",
        },
        y: 30,
      },
    });
    await render(createElement(AccountView));
    await act(async () => {});
    expect(useProfileStageArt.getState().art).toBeNull();
  });

  it("takes its picture off the title bar when the page closes", async () => {
    buildCoverWall.mockResolvedValue("blob:cover-wall");
    await render(createElement(AccountView));
    await act(async () => {});
    await act(() => root.render(null));
    expect(useProfileStageArt.getState().art).toBeNull();
  });

  // docs/account-facts-plan.md: the title lives in the account, which checks
  // it; changing it needs a connection, like the name.
  it("picks a title through the account", async () => {
    runtime.setAccountTitle.mockResolvedValue(undefined);
    await render(createElement(AccountView));
    await click("Pick a title");
    await click("Pioneer");
    expect(runtime.setAccountTitle).toHaveBeenCalledWith("early");
  });

  it("says so when the title could not be saved, and keeps the old one", async () => {
    runtime.setAccountTitle.mockRejectedValue(new Error("offline"));
    await render(createElement(AccountView));
    await click("Pick a title");
    await click("Pioneer");
    expect(useAppStore.getState().toasts).toEqual([
      expect.objectContaining({
        tone: "error",
        title: "Your title could not be saved",
        detail:
          "Could not reach PlayCounter. Check your connection and try again.",
      }),
    ]);
    expect(buttons("Pick a title")).toHaveLength(1);
  });

  it("shows the title the account has", async () => {
    setAccountSession({ ...phil, title: "early" });
    await render(createElement(AccountView));
    expect(buttons("Pick a title")).toEqual([]);
    expect(buttons("Pioneer")).toHaveLength(1);
  });

  // Phil, 2026-11-30: signing out belongs on the player's page too. It asks
  // what Settings asks: keep tracking locally, or reset this PC.
  it("signs out from the player's page, after the same question as in Settings", async () => {
    runtime.signOutOfAccount.mockResolvedValue(undefined);
    await render(createElement(AccountView));
    expect(button("Sign out").parentElement).toBe(button("Account").parentElement);
    await click("Sign out");
    expect(text()).toContain("Keep tracking locally");
    expect(text()).toContain("Reset this PC");
    expect(runtime.signOutOfAccount).not.toHaveBeenCalled();

    await click("Sign out");
    expect(runtime.signOutOfAccount).toHaveBeenCalledOnce();
    expect(resetMock).not.toHaveBeenCalled();
  });

  // docs/visit-mode-plan.md (Phil, 2026-11-30): on someone else's PC, signing
  // out ends the visit. It says what goes and what stays, and asks nothing
  // about keeping a library here: nothing of the guest's stays.
  it("ends a visit at sign-out, after saying what is removed and what the account keeps", async () => {
    setAccountSession({ ...phil, visit: true });
    runtime.endVisitHere.mockResolvedValue(true);
    await render(createElement(AccountView));
    await click("Sign out");
    expect(text()).toContain("Leave guest mode");
    expect(text()).toContain(
      "Your data will be removed from this PC, the owner's library will return, and PlayCounter will restart.",
    );
    expect(text()).toContain(
      "Signing out ends active sessions and uploads your playtime before clearing guest mode.",
    );
    expect(text()).not.toContain("Discard unsent changes and sign out");
    expect(text()).not.toContain("Keep tracking locally");

    await click("Sign out and remove my data");
    expect(runtime.endVisitHere).toHaveBeenCalledOnce();
    expect(runtime.endVisitHere).toHaveBeenCalledWith({ discard: false });
    expect(runtime.signOutOfAccount).not.toHaveBeenCalled();
    expect(resetMock).not.toHaveBeenCalled();
  });

  it("offers a retry and requires a separate choice to discard unsent play", async () => {
    setAccountSession({ ...phil, visit: true });
    runtime.endVisitHere.mockResolvedValue(false);
    await render(createElement(AccountView));
    await click("Sign out");
    await click("Sign out and remove my data");
    expect(text()).toContain("Your latest playtime and changes haven't finished syncing yet.");
    await click("Retry upload");
    expect(runtime.endVisitHere).toHaveBeenLastCalledWith({ discard: false });
    expect(runtime.endVisitHere).toHaveBeenCalledTimes(2);
    runtime.endVisitHere.mockResolvedValue(true);
    await click("Discard unsent changes and sign out");
    expect(runtime.endVisitHere).toHaveBeenLastCalledWith({ discard: true });
    expect(runtime.signOutOfAccount).not.toHaveBeenCalled();
  });

  // docs/visit-mode-plan.md: during a visit no backup, export or import,
  // and no Start over: it would erase the owner's PlayCounter waiting aside.
  it("turns off backups, export, import and Start over during a visit, and says why", async () => {
    setAccountSession({ ...phil, visit: true });
    useAppStore.getState().setSettingsGroup("backup");
    await render(createElement(SettingsView));
    await act(async () => {});
    for (const label of ["Export", "Import", "Reset PlayCounter"]) {
      expect(button(label).disabled, label).toBe(true);
    }
    expect(
      document.querySelector<HTMLInputElement>(
        '[data-tour="settings-backup-enabled"]',
      )?.disabled,
    ).toBe(true);
    expect(text()).toContain(
      "Disabled in guest mode so none of your data is saved here and the owner's library stays untouched.",
    );
  });

  it("shows a visit on the picture in the title bar", async () => {
    setAccountSession({ ...phil, visit: true });
    await render(createElement(AccountButton));
    expect(text()).toContain("GUEST");
    setAccountSession(phil);
    await render(createElement(AccountButton));
    expect(text()).not.toContain("GUEST");
  });

  it("opens Settings, under Account, from the player's page", async () => {
    await render(createElement(AccountView));
    await click("Account");
    expect(useAppStore.getState().activeView).toBe("settings");
    expect(useAppStore.getState().settingsGroup).toBe("account");
  });

  it("shows the sync state, the PCs and the account in Settings, under Account", async () => {
    await renderAccountSettings();
    expect(
      container.querySelector("[data-settings-page] h2")?.textContent,
    ).toBe("Account");
    expect(text()).toContain("Up to date");
    expect(text()).toContain("DESKTOP-PHIL");
    expect(text()).toContain("This PC");
    expect(text()).toContain("LAPTOP");
    expect(text()).toContain("phil@example.com");
    expect(runtime.refreshAccount).toHaveBeenCalledOnce();
    // Only another PC can be removed.
    expect(
      [...document.body.querySelectorAll("button")].filter(
        (candidate) => candidate.textContent?.trim() === "Remove",
      ),
    ).toHaveLength(1);
  });

  it("shows the cropped profile picture beside the email between sync and the device list", async () => {
    useAppStore.getState().updatePlayerProfile({
      picture: {
        game: {
          gameId: 1,
          igdbId: 1,
          source: "igdb",
          name: "Hades",
          coverUrl: "https://images.example/hades.jpg",
        },
        x: 45,
        y: 30,
        zoom: 1.5,
      },
    });
    await renderAccountSettings();
    const rows = [...container.querySelectorAll<HTMLElement>("[data-row]")];
    expect(rows.slice(0, 3).map((row) => row.dataset.row)).toEqual([
      "accountSync",
      "accountSignOut",
      "accountPcs",
    ]);
    expect(rows[1].textContent).toContain(`${phil.displayName} (${phil.email})`);
    const picture = rows[1].querySelector("img");
    expect(picture?.src).toBe("https://images.example/hades.jpg");
    expect(picture?.style.objectPosition).toBe("45% 30%");
    expect(picture?.style.transform).toBe("scale(1.5)");
  });

  it("shows only the email in Account settings when no profile name is set", async () => {
    setAccountSession({ ...phil, displayName: null });
    await renderAccountSettings();
    const row = container.querySelector<HTMLElement>(
      '[data-row="accountSignOut"]',
    )!;
    expect(row.textContent).toContain(phil.email);
    expect(row.textContent).not.toContain(`(${phil.email})`);
  });

  // docs/accounts-plan.md, "Step 6, third part: a sign-in ends, and all other
  // PCs can be signed out".
  // docs/accounts-plan.md, "Profiles": the card shows how far the account
  // goes back, not when it was made.
  it("says since when the player is with PlayCounter, by the day the server dated the account back to", async () => {
    // Made in November; its PC first reached the server on 25 August.
    setAccountSession({ ...phil, since: "2026-08-25T09:36:36.527Z" });
    await render(createElement(AccountView));
    expect(text()).toContain("With PlayCounter since August 2026");
    expect(text()).not.toContain("November 2026");
  });

  it("says no day while the server has not told one", async () => {
    setAccountSession({ ...phil, since: "" });
    await render(createElement(AccountView));
    expect(text()).not.toContain("With PlayCounter since");
  });

  it("signs out all other PCs after asking, and says what that means for them", async () => {
    runtime.signOutOtherPcs.mockResolvedValue(undefined);
    await renderAccountSettings();
    await click("Sign out all other PCs");
    expect(text()).toContain("Sign out all other PCs?");
    expect(text()).toContain(
      "All other PCs will be signed out. They'll keep their local libraries, and your account stays intact. Sign in with a new code to sync them again.",
    );
    expect(runtime.signOutOtherPcs).not.toHaveBeenCalled();

    await click("Sign out all other PCs");
    expect(runtime.signOutOtherPcs).toHaveBeenCalledOnce();
    expect(text()).not.toContain("Sign out all other PCs?");
  });

  it("changes nothing when the player says no to signing the others out", async () => {
    await renderAccountSettings();
    await click("Sign out all other PCs");
    await click("Cancel");
    expect(runtime.signOutOtherPcs).not.toHaveBeenCalled();
    expect(text()).not.toContain("Sign out all other PCs?");
  });

  it("offers it only when the account has another PC", async () => {
    useAccount.setState({ devices: useAccount.getState().devices.slice(0, 1) });
    await renderAccountSettings();
    expect(text()).not.toContain("Sign out all other PCs");
  });

  // docs/session-pc-plan.md, rules 14, 16 and 19.
  describe("naming the PCs", () => {
    const row = (name: string) =>
      [...document.querySelectorAll("li")].find((entry) =>
        entry.textContent?.includes(name),
      )!;
    const labels = (entry: Element) =>
      [...entry.querySelectorAll("button")].map((each) => each.textContent);

    it("offers it for this PC and the others, not for a browser, an iPhone or a visit", async () => {
      const device = (name: string, kind: "web" | "ios" | "visit") => ({
        ...useAccount.getState().devices[1],
        id: `device-${kind}`,
        name,
        kind,
      });
      useAccount.setState({
        devices: [
          ...useAccount.getState().devices,
          device("Safari", "web"),
          device("Phil's iPhone", "ios"),
          device("PCBANG-23", "visit"),
        ],
      });
      await renderAccountSettings();
      expect(labels(row("DESKTOP-PHIL"))).toEqual(["Rename"]);
      expect(labels(row("LAPTOP"))).toEqual(["Rename", "Remove"]);
      for (const name of ["Safari", "Phil's iPhone", "PCBANG-23"]) {
        expect(labels(row(name))).toEqual(["Remove"]);
      }
    });

    it("uses each iPhone's synced name in the list and when removing it", async () => {
      const phone = {
        ...useAccount.getState().devices[1],
        id: "phone",
        name: "iPhone",
        kind: "ios" as const,
        installUuid: "AABBCCDD-EEFF-4040-8888-0123456789AB",
      };
      useAccount.setState({
        devices: [
          phone,
          {
            ...phone,
            id: "second",
            installUuid: "12345678-9abc-4040-8888-0123456789ab",
          },
        ],
      });
      useAppStore.setState({
        pcNames: {
          "iphone-aabbccddeeff": { name: "Travel" },
          iphone: { name: "Unrelated PC" },
        },
      });
      await renderAccountSettings();
      const titles = () =>
        [...document.querySelectorAll('[data-row="accountPcs"] li b')].map(
          (el) => el.textContent,
        );
      expect(titles()).toEqual(["Travel", "iPhone-123456789ABC"]);
      expect(row("Travel").textContent).toContain(
        "iPhone-AABBCCDDEEFF · Last seen",
      );
      await act(() =>
        useAppStore.getState().setPcName("iphone-aabbccddeeff", ""),
      );
      expect(titles()).toEqual(["iPhone-AABBCCDDEEFF", "iPhone-123456789ABC"]);
      await act(() =>
        useAppStore.getState().setPcName("iphone-aabbccddeeff", "Pocket"),
      );
      await act(() => row("Pocket").querySelector("button")!.click());
      expect(text()).toContain("Remove Pocket?");
      expect(text()).not.toContain("iphone-aabbccddeeff");
    });

    it("shows the chosen name, the computer's below it, and asks with the chosen one before removing", async () => {
      await renderAccountSettings();
      await act(async () => row("LAPTOP").querySelector("button")!.click());
      expect(text()).toContain("Rename LAPTOP");
      await act(async () =>
        useAppStore.getState().setPcName("LAPTOP", "Travel"),
      );
      await click("Cancel");
      expect(row("Travel").querySelector("b")?.textContent).toBe("Travel");
      expect(row("Travel").textContent).toContain("LAPTOP · Last seen");
      expect(row("DESKTOP-PHIL").textContent).not.toContain("DESKTOP-PHIL ·");
      await click("Remove");
      expect(text()).toContain("Remove Travel?");
    });

    it("goes by the name Windows gives this PC now, not the one of the sign-in", async () => {
      vi.mocked(invoke).mockImplementation(async (command) =>
        command === "account_device_name" ? "GAMING-PC" : null,
      );
      await loadThisPc();
      try {
        await renderAccountSettings();
        expect(row("This PC").querySelector("b")?.textContent).toBe(
          "GAMING-PC",
        );
        await act(async () => row("This PC").querySelector("button")!.click());
        expect(text()).toContain("Rename GAMING-PC");
      } finally {
        vi.mocked(invoke).mockImplementation(async () => null);
        await loadThisPc();
      }
    });
  });

  it("says that a PC or browser which stays away is signed out by itself", async () => {
    await renderAccountSettings();
    expect(text()).toContain(
      "PCs and browsers inactive for 3 months are signed out automatically. Local PC libraries stay intact.",
    );
  });

  // docs/web-library-plan.md: a browser signed in to look at the library is
  // listed with the PCs, marked as one, and removed like a PC.
  it("lists a browser with the PCs, as one that only looks, and lets it be removed", async () => {
    useAccount.setState({
      devices: [
        ...useAccount.getState().devices,
        {
          id: "device-phone",
          name: "Safari · iPhone",
          installUuid: "33333333-3333-4333-8333-333333333333",
          kind: "web",
          createdAt: "2026-11-29T10:00:00.000Z",
          lastSeenAt: "2026-11-29T12:00:00.000Z",
        },
      ],
    });
    await renderAccountSettings();
    expect(text()).toContain("Your PCs and browsers");
    const phone = [...document.querySelectorAll("li")].find((row) =>
      row.textContent?.includes("Safari · iPhone"),
    )!;
    expect(phone.textContent).toContain("Browser");
    expect(phone.textContent).toContain("View only ·");
    expect(phone.querySelector("button")?.textContent).toBe("Remove");
  });

  // docs/visit-mode-plan.md: the player's own PC lists a visit, since when,
  // and lets one that was forgotten be removed.
  it("lists a visit with the PCs, since when, and lets it be removed", async () => {
    useAccount.setState({
      devices: [
        ...useAccount.getState().devices,
        {
          id: "device-pcbang",
          name: "PCBANG-23",
          installUuid: "44444444-4444-4444-8444-444444444444",
          kind: "visit",
          createdAt: "2026-11-30T17:40:00.000Z",
          lastSeenAt: "2026-11-30T18:00:00.000Z",
        },
      ],
    });
    await renderAccountSettings();
    const visit = [...document.querySelectorAll("li")].find((row) =>
      row.textContent?.includes("PCBANG-23"),
    )!;
    expect(visit.textContent).toContain("Guest");
    expect(visit.textContent).toContain("Guest since");
    expect(visit.querySelector("button")?.textContent).toBe("Remove");
    await act(async () => visit.querySelector("button")!.click());
    expect(text()).toContain(
      "That PC removes your data the next time it is online. Your account keeps everything.",
    );
  });

  it("points to the library on the phone, and opens it in the browser", async () => {
    const { invoke } = await import("@tauri-apps/api/core");
    await renderAccountSettings();
    expect(text()).toContain("Your library on your phone");
    await click("Open in browser");
    expect(invoke).toHaveBeenCalledWith("open_external_url", {
      url: "https://playcounter.app/me/",
    });
  });

  // Phil, 2026-11-30: "Keep tracking locally"; the other choice says it is a
  // reset, and asks once more before it erases anything.
  it("asks at sign-out whether to keep tracking locally or reset this PC", async () => {
    runtime.signOutOfAccount.mockResolvedValue(undefined);
    resetMock.mockResolvedValue(undefined);
    await renderAccountSettings();
    await click("Sign out");
    expect(text()).toContain("Keep tracking locally");
    expect(text()).toContain("Reset this PC");
    expect(text()).toContain(
      "Clears PlayCounter data on this PC for a fresh start. Your account keeps everything.",
    );

    // Keeping is the choice that is set; signing out then empties nothing.
    await click("Sign out");
    expect(runtime.signOutOfAccount).toHaveBeenCalledOnce();
    expect(resetMock).not.toHaveBeenCalled();
  });

  describe("resetting this PC at sign-out", () => {
    async function upToTheConfirmation() {
      await renderAccountSettings();
      await click("Sign out");
      await act(async () => answerOption("Reset this PC").click());
      await click("Sign out");
    }

    beforeEach(() => {
      runtime.syncNow.mockResolvedValue({ state: "synced", at: 1 });
      runtime.backUpThisPc.mockResolvedValue("C:\\backups\\before-reset.json");
    });

    // docs/account-merge-plan.md, B3: a backup file is written before the
    // reset, also when everything is in the account.
    it("asks once more, and erases this PC only after that: backup file, sign-out, then the reset", async () => {
      const order: string[] = [];
      runtime.backUpThisPc.mockImplementation(async () => {
        order.push("backup file");
        return "C:\\backups\\before-reset.json";
      });
      runtime.signOutOfAccount.mockImplementation(async () => {
        order.push("sign out");
      });
      resetMock.mockImplementation(async () => {
        order.push("empty this PC");
      });
      await upToTheConfirmation();
      expect(text()).toContain("Reset this PC?");
      expect(text()).toContain(
        "This PC's data is saved to a backup file first.",
      );
      expect(order).toEqual([]);

      await click("Erase and sign out");
      expect(order).toEqual(["backup file", "sign out", "empty this PC"]);
    });

    // B3: "the app syncs first".
    it("sends what waits before the player can erase anything", async () => {
      let answer: (status: unknown) => void = () => {};
      runtime.syncNow.mockReturnValue(
        new Promise((resolve) => {
          answer = resolve;
        }),
      );
      await upToTheConfirmation();
      expect(runtime.syncNow).toHaveBeenCalledOnce();
      expect(text()).toContain("Checking that everything is in your account…");
      expect(button("Erase and sign out").disabled).toBe(true);

      await act(async () => answer({ state: "synced", at: 1 }));
      expect(text()).not.toContain(
        "Checking that everything is in your account…",
      );
      expect(text()).not.toContain("is not in your account");
      expect(button("Erase and sign out").disabled).toBe(false);
    });

    // B3: "When that does not end in step, the window says what is not in
    // the account yet."
    it.each([
      ["no connection", { state: "offline" }],
      [
        "an update is needed",
        { state: "update-required", minAppVersion: "1.9.0" },
      ],
      ["the sync stopped", { state: "stopped", reason: "data-missing" }],
      ["the sync could not run", null],
    ])(
      "says that not everything is in the account when %s",
      async (_why, status) => {
        runtime.syncNow.mockResolvedValue(status);
        await upToTheConfirmation();
        expect(text()).toContain(
          "PlayCounter could not sync just now. What changed on this PC since the last sync is not in your account.",
        );
        // The player can still go on: the backup file holds it.
        expect(button("Erase and sign out").disabled).toBe(false);
      },
    );

    it("erases nothing and stays signed in when the backup file cannot be written", async () => {
      runtime.backUpThisPc.mockRejectedValue(new Error("The disk is full"));
      await upToTheConfirmation();
      await click("Erase and sign out");

      expect(runtime.signOutOfAccount).not.toHaveBeenCalled();
      expect(resetMock).not.toHaveBeenCalled();
      expect(
        useAppStore
          .getState()
          .toasts.some(
            (toast) =>
              toast.title === "Couldn't reset this PC" &&
              toast.detail === "The disk is full",
          ),
      ).toBe(true);
      // The window is still there to try again.
      expect(button("Erase and sign out").disabled).toBe(false);
    });

    it("says what is erased and what the account keeps", async () => {
      await upToTheConfirmation();
      expect(text()).toContain(
        "Signs you out and clears all PlayCounter data on this PC (library, history, settings, launcher sign-ins, folders, and launch files), then restarts like a fresh install.",
      );
      expect(text()).toContain(
        "Your account keeps your games and hours, tiers, shelves and milestones. Sign in again and they come back.",
      );
      expect(text()).toContain("Backup files are kept.");
      // The account holds everything while nobody chose.
      expect(text()).not.toContain("only on this PC");
    });

    it("says that notes and software time kept only on this PC are erased too", async () => {
      setAccountSession({ ...phil, holds: { notes: false, softwareTime: false } });
      useAppStore.setState({
        recentSessions: [
          {
            id: 1,
            gameId: 119171,
            source: "igdb",
            gameName: "Hades",
            exeName: "Hades.exe",
            startedAt: "2026-11-01T18:00:00.000Z",
            endedAt: "2026-11-01T18:30:00.000Z",
            durationSeconds: 1800,
            note: "Bow build",
          },
        ],
      });
      useToolUsage.setState({
        toolUsage: { "spotify.exe": { days: { "2026-11-01": 600 } } },
      });
      await upToTheConfirmation();
      expect(text()).toContain(
        "Your notes are only on this PC and are erased with it.",
      );
      expect(text()).toContain(
        "Your software time is only on this PC and is erased with it.",
      );
    });

    // Phil, 2026-12-26: no warning about something this PC does not have.
    it("says nothing of notes and software time when this PC has none", async () => {
      setAccountSession({ ...phil, holds: { notes: false, softwareTime: false } });
      await upToTheConfirmation();
      expect(text()).toContain("Reset this PC?");
      expect(text()).not.toContain("only on this PC");
    });

    it("goes back to the choice without signing out", async () => {
      await upToTheConfirmation();
      await click("Back");
      expect(text()).toContain("Keep tracking locally");
      expect(text()).not.toContain("Reset this PC?");
      expect(runtime.signOutOfAccount).not.toHaveBeenCalled();
      expect(resetMock).not.toHaveBeenCalled();
    });
  });

  it("requires a 6-digit email confirmation code to delete the account", async () => {
    runtime.requestDeleteAccountCode.mockResolvedValue(undefined);
    runtime.deleteAccount
      .mockRejectedValueOnce(
        new AccountApiError(400, "wrong", { code: "wrong-code" }),
      )
      .mockResolvedValueOnce(undefined);
    await renderAccountSettings();
    await click("Delete account");
    expect(text()).toContain(
      "To confirm, we send a 6-digit code to phil@example.com.",
    );
    expect(document.querySelector('input[type="email"]')).toBeNull();

    await click("Send code");
    expect(runtime.requestDeleteAccountCode).toHaveBeenCalledOnce();
    expect(text()).toContain(
      "We sent 6 digits to phil@example.com. The code works for 10 minutes.",
    );

    const dialog = document.querySelector('[role="dialog"]')!;
    const confirmButton = () =>
      Array.from(dialog.querySelectorAll("button")).find(
        (item) => item.textContent?.trim() === "Delete account",
      ) as HTMLButtonElement;
    expect(confirmButton().disabled).toBe(true);

    const input = dialog.querySelector<HTMLInputElement>(
      'input[inputmode="numeric"]',
    )!;
    await type(input, "000000");
    expect(confirmButton().disabled).toBe(false);
    await act(async () => {
      confirmButton().click();
    });
    expect(runtime.deleteAccount).toHaveBeenCalledWith("000000");
    expect(text()).toContain("This code is wrong or no longer valid.");

    await type(input, "481526");
    await act(async () => {
      confirmButton().click();
    });
    expect(runtime.deleteAccount).toHaveBeenLastCalledWith("481526");
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it("moves straight to the code step on cooldown and remembers a pending code", async () => {
    runtime.requestDeleteAccountCode.mockRejectedValueOnce(
      new AccountApiError(429, "recent", { code: "code-sent-recently" }),
    );
    await renderAccountSettings();
    await click("Delete account");
    await click("Send code");
    expect(text()).toContain("A code was sent a moment ago.");
    expect(
      document.querySelector('input[inputmode="numeric"]'),
    ).not.toBeNull();

    // Closing and reopening while the code still works goes right back to it.
    await click("Back");
    await click("Cancel");
    await click("Delete account");
    expect(
      document.querySelector('input[inputmode="numeric"]'),
    ).not.toBeNull();
  });

  it("disables account deletion during a visit", async () => {
    setAccountSession({ ...phil, visit: true });
    await renderAccountSettings();
    expect(button("Delete account").disabled).toBe(true);
    expect(text()).toContain("Unavailable in guest mode");
  });

  it("says to update when a newer PlayCounter has synced, with both versions", async () => {
    useAccount.setState({
      status: { state: "update-required", minAppVersion: "1.9.0" },
    });
    await renderAccountSettings();
    await act(async () => {});
    expect(text()).toContain("Update PlayCounter to keep syncing");
    expect(text()).toContain(
      "Another PC on your account is running PlayCounter 1.9.0 (this PC has 1.8.0)",
    );
    expect(text()).toContain("Update needed");
  });

  it("offers the account's library when this PC is behind", async () => {
    useAccount.setState({ status: { state: "behind", records: 2 } });
    await renderAccountSettings();
    expect(text()).toContain("Out of sync");
    expect(button("Use the account's library")).toBeTruthy();
  });

  // docs/account-merge-plan.md, B6: a record the server cannot store stays
  // on this PC, and the sync state names it.
  it("names the game whose entry does not fit into the account", async () => {
    useAppStore.setState({
      gameMetadata: new Map([
        [
          "igdb:113112",
          { id: 113112, source: "igdb", name: "Hades II", coverUrl: "" },
        ],
      ]),
    });
    useAccount.setState({
      status: {
        state: "synced",
        at: 0,
        leftOut: [{ kind: "journal", key: "igdb:113112", reason: "too-large" }],
      },
    });
    await renderAccountSettings();
    expect(text()).toContain(
      "Hades II is too large to sync and stays on this PC. Everything else still syncs.",
    );
    expect(text()).not.toContain("Last synced");
  });

  it("names a session by its game, and says when several entries do not fit", async () => {
    useAppStore.setState({
      recentSessions: [
        {
          id: 7,
          gameId: 26226,
          gameName: "Celeste",
          exeName: "Celeste.exe",
          startedAt: "2026-10-05T18:00:00.000Z",
          endedAt: "2026-10-05T19:30:00.000Z",
          durationSeconds: 5400,
        },
      ],
    });
    useAccount.setState({
      status: {
        state: "synced",
        at: 0,
        leftOut: [
          { kind: "session", key: "7", reason: "not-text" },
          { kind: "journal", key: "igdb:113112", reason: "too-large" },
        ],
      },
    });
    await renderAccountSettings();
    expect(text()).toContain(
      "Some items (including Celeste) are too large to sync and stay on this PC. Everything else still syncs.",
    );
  });

  it("says it without a name when the entry is nothing a player knows by name", async () => {
    useAccount.setState({
      status: {
        state: "synced",
        at: 0,
        leftOut: [
          { kind: "value", key: "autoDetectedGameKeys", reason: "too-large" },
        ],
      },
    });
    await renderAccountSettings();
    expect(text()).toContain(
      "One item is too large to sync and stays on this PC. Everything else still syncs.",
    );
    // Never the name the record has in the account.
    expect(text()).not.toContain("autoDetectedGameKeys");
    expect(text()).not.toContain("value ");
  });

  it("names the first entry a player knows when several do not fit", async () => {
    useAppStore.setState({
      personalShelves: [{ id: "shelf-1", name: "Roguelikes" }],
    });
    useAccount.setState({
      status: {
        state: "synced",
        at: 0,
        leftOut: [
          { kind: "value", key: "autoDetectedGameKeys", reason: "too-large" },
          { kind: "shelf", key: "shelf-1", reason: "not-text" },
        ],
      },
    });
    await renderAccountSettings();
    expect(text()).toContain(
      "Some items (including Roguelikes) are too large to sync and stay on this PC. Everything else still syncs.",
    );
    expect(text()).not.toContain("autoDetectedGameKeys");
  });

  it("says that several do not fit when none of them has a name", async () => {
    useAccount.setState({
      status: {
        state: "synced",
        at: 0,
        leftOut: [
          { kind: "value", key: "autoDetectedGameKeys", reason: "too-large" },
          { kind: "order", key: "shelf", reason: "too-large" },
        ],
      },
    });
    await renderAccountSettings();
    expect(text()).toContain(
      "Some items are too large to sync and stay on this PC. Everything else still syncs.",
    );
  });

  it("is found by the Settings search", async () => {
    await renderAccountSettings();
    await type(
      document.querySelector<HTMLInputElement>('input[type="search"]')!,
      "sign out",
    );
    const found = container.querySelector('[data-result-group="account"]');
    expect(found?.textContent).toContain("phil@example.com");
    expect(found?.textContent).toContain("Sign out all other PCs");
  });
});

// Phil, 2026-11-30: at the foot of the sidebar the account hid the list on a
// small screen with My Games opened. It moved to the title bar, next to the
// icons there, which all stay.
describe("the account in the title bar", () => {
  const account = () =>
    document.querySelector<HTMLButtonElement>('[data-tour="nav-profile"]')!;
  const menuItems = () =>
    [...document.querySelectorAll('[role="menuitem"]')].map((item) =>
      item.textContent?.trim(),
    );

  it("shows a person without an account, and opens the profile page", async () => {
    await render(createElement(AccountButton));
    expect(account().title).toBe("Account: Not signed in");
    await act(async () => account().click());
    expect(useAppStore.getState().activeView).toBe("profile");
    expect(menuItems()).toEqual([]);
  });

  // Phil, 2026-11-30: a click on the picture goes straight to the player's
  // page; Share, the account's settings and signing out are all there.
  it("shows the name and the sync state, and opens the player's page with one click", async () => {
    setAccountSession(phil);
    useAccount.setState({ status: { state: "offline" } });
    await render(createElement(AccountButton));
    expect(account().title).toBe("Phil: Waiting for a connection");
    await act(async () => account().click());
    expect(useAppStore.getState().activeView).toBe("profile");
    expect(menuItems()).toEqual([]);
  });
});

// Phil, 2026-11-30: "einfach nur das Bild, wer will kann sichs dann
// downloaden oder ins Clipboard packen". The card from layout B of
// docs/profile-redesign-mockups.html; no link, nothing on a server.
describe("sharing the player card", () => {
  const png = new Uint8Array([137, 80, 78, 71]);
  beforeEach(() => {
    setAccountSession(phil);
    forgetInlinedCardArt();
    downloadArtImage.mockReset();
    toBlob.mockResolvedValue(new Blob([png], { type: "image/png" }));
  });
  const lastToast = () => useAppStore.getState().toasts.at(-1);

  it("shows the card as the picture will be, with nothing on it to click", async () => {
    await render(createElement(AccountView));
    await click("Share");
    const card = document.querySelector("[data-player-card-picture]")!;
    expect(card.textContent).toContain("Phil");
    expect(card.textContent).toContain("With PlayCounter since November 2026");
    expect(card.textContent).toContain("212h 0mplayed");
    expect(card.textContent).toContain("1games");
    expect(card.textContent).toContain("0finished");
    expect(card.textContent).toContain("0milestones");
    expect(card.textContent).toContain("playcounter.app");
    // No pencils, no "Pick a title", no "Playing now".
    expect(card.querySelectorAll("button")).toHaveLength(0);
    expect(card.textContent).not.toContain("Pick a title");
  });

  it("saves the picture as a PNG where the player says", async () => {
    vi.mocked(invoke).mockImplementation(async (command: string) =>
      command === "pick_and_write_png_file"
        ? "C:\\Pictures\\Phil - PlayCounter.png"
        : undefined,
    );
    await render(createElement(AccountView));
    await click("Share");
    await click("Save as picture");
    expect(invoke).toHaveBeenCalledWith("pick_and_write_png_file", {
      defaultName: "Phil - PlayCounter.png",
      filterName: "PNG",
      bytes: [137, 80, 78, 71],
    });
    expect(lastToast()).toMatchObject({
      tone: "success",
      title: "Picture saved",
      detail: "C:\\Pictures\\Phil - PlayCounter.png",
    });
  });

  it("names the file without the characters Windows does not allow in one", async () => {
    setAccountSession({ ...phil, displayName: 'Phil: "The Best"?' });
    vi.mocked(invoke).mockResolvedValue(null);
    await render(createElement(AccountView));
    await click("Share");
    await click("Save as picture");
    expect(invoke).toHaveBeenCalledWith(
      "pick_and_write_png_file",
      expect.objectContaining({
        defaultName: "Phil The Best - PlayCounter.png",
        filterName: "PNG",
      }),
    );
  });

  it("shows no saved toast when the player closes the save window", async () => {
    vi.mocked(invoke).mockResolvedValue(null);
    await render(createElement(AccountView));
    await click("Share");
    await click("Save as picture");
    expect(lastToast()).toBeUndefined();
  });

  it("puts the picture on the clipboard", async () => {
    const write = vi.fn(async () => {});
    vi.stubGlobal(
      "ClipboardItem",
      class {
        constructor(readonly items: Record<string, Blob>) {}
      },
    );
    Object.defineProperty(navigator, "clipboard", {
      value: { write },
      configurable: true,
    });
    await render(createElement(AccountView));
    await click("Share");
    await click("Copy picture");
    Reflect.deleteProperty(navigator, "clipboard");
    expect(write).toHaveBeenCalledOnce();
    const [[item]] = write.mock.calls[0] as unknown as [[{ items: Record<string, Blob> }]];
    expect(item.items["image/png"].type).toBe("image/png");
    expect(lastToast()).toMatchObject({ tone: "success", title: "Picture copied" });
  });

  it("says so when the picture could not be made", async () => {
    toBlob.mockRejectedValue(new Error("tainted canvas"));
    await render(createElement(AccountView));
    await click("Share");
    await click("Save as picture");
    expect(invoke).not.toHaveBeenCalledWith(
      "pick_and_write_png_file",
      expect.anything(),
    );
    expect(lastToast()).toMatchObject({
      tone: "error",
      title: "Couldn't create the picture",
    });
  });

  it("proxies SteamGridDB banner images into data URLs before rendering the card", async () => {
    const heroUrl = "https://cdn2.steamgriddb.com/hero/test-banner.jpg";
    useAppStore.setState({
      playerProfile: {
        banner: {
          game: {
            gameId: 1,
            name: "Hades",
            igdbId: 1,
            source: "igdb",
            coverUrl: "https://images.example/hades.jpg",
          },
          y: 40,
        },
      },
      customHeroArt: { "igdb:1": heroUrl },
    });
    downloadArtImage.mockResolvedValue(
      new Blob([new Uint8Array([0xff, 0xd8, 0xff])], { type: "image/jpeg" }),
    );
    let srcDuringExport: string | null = null;
    toBlob.mockImplementation(async (node: HTMLElement) => {
      srcDuringExport =
        node.querySelector<HTMLImageElement>("img")?.getAttribute("src") ?? null;
      return new Blob([png], { type: "image/png" });
    });
    vi.mocked(invoke).mockImplementation(async (command: string) =>
      command === "pick_and_write_png_file"
        ? "C:\\Pictures\\Phil - PlayCounter.png"
        : undefined,
    );

    await render(createElement(AccountView));
    await click("Share");
    await click("Save as picture");

    expect(downloadArtImage).toHaveBeenCalledTimes(1);
    expect(downloadArtImage).toHaveBeenCalledWith(heroUrl);
    expect(srcDuringExport).toMatch(/^data:image\/jpeg;base64,/);
    // Original SteamGridDB URL is restored after export.
    const card = document.querySelector("[data-player-card-picture]")!;
    expect(card.querySelector("img")?.getAttribute("src")).toBe(heroUrl);
    expect(lastToast()).toMatchObject({ tone: "success", title: "Picture saved" });
  });
});

// docs/accounts-plan.md, "The player chooses what the account holds", and
// docs/accounts-sync-choices-mockups.html (variant A, picked 2026-11-28).
describe("the player chooses what the account holds", () => {
  /** Signs in up to the question, which the runtime asks with `question`. */
  async function upToTheQuestion(question: JoinQuestionData) {
    runtime.requestSignInCode.mockResolvedValue(null);
    const asked: { answer?: Promise<JoinAnswer> } = {};
    runtime.signInWithCode.mockImplementation(
      async (
        _email: string,
        _code: string,
        confirm: (question: JoinQuestionData) => Promise<JoinAnswer>,
      ) => {
        asked.answer = confirm(question);
        return (await asked.answer)
          ? { kind: "signed-in", status: { state: "synced", at: 0 } }
          : { kind: "cancelled" };
      },
    );
    await render(createElement(AccountView));
    await click("Sign in with email");
    await type(
      document.querySelector<HTMLInputElement>('input[type="email"]')!,
      "phil@example.com",
    );
    // Whose PC: the player's own (docs/visit-mode-plan.md).
    await act(async () => answerOption("My PC").click());
    await click("Send code");
    await type(
      document.querySelector<HTMLInputElement>('input[inputmode="numeric"]')!,
      "481526",
    );
    await click("Sign in");
    return asked;
  }
  const newAccount: JoinQuestionData = {
    kind: "move",
    here: { sessions: 5, trackedSeconds: 2 * 3600 },
    cards: { account: null, here: null },
    holds: { notes: true, softwareTime: false },
  };

  it("is asked in the question before the library moves, and what is picked changes sides", async () => {
    const asked = await upToTheQuestion(newAccount);

    expect(text()).toContain("You decide");
    expect(text()).toContain("On games, sessions and playthroughs");
    expect(text()).toContain("How long apps like Discord and Spotify run");
    expect(text()).toContain("You can change this later in Settings, under Account.");
    // docs/account-merge-plan.md, Step 8, 5: this PC on the left, the account
    // on the right, as in the picture on top.
    expect(columns()).toEqual(["Stays on this PC", "In your account"]);
    for (const thing of [
      "Folders and launch files",
      "Ignored apps",
      "Launcher sign-ins",
      "Your settings, except language and formats",
    ]) {
      expect(listUnder("Stays on this PC")).toContain(thing);
    }
    for (const thing of [
      "Games with their hours",
      "Tiers, tier lists, status, favorites and shelves",
      "Milestones, your language and formats",
    ]) {
      expect(listUnder("In your account")).toContain(thing);
    }
    // Step 8, 4: the answers in the same order, this PC first.
    expect(
      [
        ...document.body.querySelectorAll(
          '[role="radiogroup"][aria-label="Notes"] [role="radio"]',
        ),
      ].map((answer) => answer.textContent?.trim()),
    ).toEqual(["Only on this PC", "In my account"]);
    // Set at the start: notes in the account, software time on the PC.
    expect(chosen("Notes")).toBe("In my account");
    expect(chosen("Software time")).toBe("Only on this PC");
    expect(listUnder("In your account")).toContain("Notes");
    expect(listUnder("In your account")).not.toContain("Software time");
    expect(listUnder("Stays on this PC")).toContain("Software time");
    expect(listUnder("Stays on this PC")).not.toContain("Notes");

    // Notes: only on this PC. Software time: in the account. Each changes
    // column at once.
    await act(async () => listAnswer("Notes", "Only on this PC").click());
    expect(listUnder("Stays on this PC")).toContain("Notes");
    expect(listUnder("In your account")).not.toContain("Notes");
    await act(async () => listAnswer("Software time", "In my account").click());
    expect(listUnder("In your account")).toContain("Software time");
    expect(listUnder("Stays on this PC")).not.toContain("Software time");
    expect(chosen("Notes")).toBe("Only on this PC");
    expect(chosen("Software time")).toBe("In my account");
    // Step 8, 6.
    expect(text()).toContain(
      "Your library stays on this PC and syncs with your account.",
    );

    await click("Move my library");
    expect(await asked.answer).toEqual({
      holds: { notes: false, softwareTime: true },
    });
  });

  it("is not asked of a PC that signs in to an account that exists: the question says what the account holds", async () => {
    await upToTheQuestion({
      kind: "replace",
      account: { sessions: 5, trackedSeconds: 2 * 3600 },
      here: { sessions: 1, trackedSeconds: 1800 },
      cards: { account: null, here: null },
      holds: { notes: false, softwareTime: true },
    });

    expect(text()).toContain("This account already has a library");
    expect(text()).not.toContain("You decide");
    expect(buttons("Only on this PC")).toEqual([]);
    expect(document.body.querySelector('[role="radiogroup"]')).toBeNull();
    // docs/account-merge-plan.md, Step 8, 15: the same two columns, to read.
    expect(columns()).toEqual(["Stays on this PC", "In your account"]);
    expect(listUnder("Stays on this PC")).toContain("Notes");
    expect(listUnder("In your account")).not.toContain("Notes");
    expect(listUnder("In your account")).toContain("Software time");
    expect(listUnder("In your account")).toContain("Games with their hours");
    expect(text()).toContain(
      "Your account holds what you chose for it. You can change this in Settings, under Account.",
    );
  });

  // Step 8, 14: this PC's library list is not built yet: the account's
  // card alone would set games against sessions.
  it("counts both sides by their records when this PC's numbers are not known", async () => {
    await upToTheQuestion({
      kind: "replace",
      account: { sessions: 5, trackedSeconds: 2 * 3600 },
      here: { sessions: 1, trackedSeconds: 1800 },
      cards: {
        account: { games: 251, playtimeSeconds: 1284 * 3600, sessions: 5 },
        here: null,
      },
      holds: { notes: true, softwareTime: false },
    });
    expect(text()).toContain("Sessions5This PC: 1");
    expect(text()).toContain("Tracked time2h 0mThis PC: 30m");
    expect(text()).not.toMatch(/Games\d/);
  });

  // Step 8, 17 and 18: in Settings, for a PC that fell behind.
  it("keeps the window of the account's library open while it loads, after the question in Settings", async () => {
    setAccountSession(phil);
    useAccount.setState({ status: { state: "behind", records: 2 } });
    let answered: Promise<boolean> | undefined;
    runtime.takeAccountLibrary.mockImplementation(
      (confirm: (question: JoinQuestionData) => Promise<boolean>) => {
        answered = confirm({
          kind: "replace",
          account: { sessions: 5, trackedSeconds: 2 * 3600 },
          here: { sessions: 1, trackedSeconds: 1800 },
          cards: {
            account: { games: 251, playtimeSeconds: 1284 * 3600, sessions: 5 },
            here: { games: 3, playtimeSeconds: 96 * 3600, sessions: 1 },
          },
          holds: { notes: true, softwareTime: false },
        });
        // The app starts again: this never settles.
        return answered.then(() => new Promise(() => {}));
      },
    );
    await renderAccountSettings();
    await click("Use the account's library");
    await click("Preview my account");
    expect(text()).toContain("This account already has a library");
    expect(text()).toContain("Games251This PC: 3");
    // The window's own buttons; Settings behind it has one of the same name.
    const inWindow = (label: string) =>
      [
        ...(document.body
          .querySelector('[role="dialog"]')
          ?.querySelectorAll("button") ?? []),
      ].filter((candidate) => candidate.textContent?.trim() === label);
    expect(inWindow("Cancel")).toHaveLength(1);
    expect(inWindow("Cancel and sign out")).toEqual([]);

    await act(async () => inWindow("Use the account's library")[0].click());
    expect(await answered).toBe(true);
    expect(text()).toContain("This account already has a library");
    expect(text()).toContain("Loading your account's library");
    expect(text()).toContain("PlayCounter will restart in a moment.");
    expect(inWindow("Use the account's library")).toEqual([]);
    expect(inWindow("Cancel")).toEqual([]);
  });

  describe("in Settings, under Account", () => {
    beforeEach(() => {
      runtime.refreshAccount.mockResolvedValue(undefined);
      useAccount.setState({ devices: [] });
    });
    const signedIn = (holds?: { notes: boolean; softwareTime: boolean }) =>
      setAccountSession({ ...phil, ...(holds ? { holds } : {}) });

    it("shows what the account always holds and what the player chose", async () => {
      signedIn({ notes: true, softwareTime: false });
      await renderAccountSettings();

      expect(text()).toContain("What your account holds");
      expect(text()).toContain("Synced across all your PCs.");
      expect(text()).toContain("Always in your account");
      for (const always of [
        "Games with their hours",
        "Tiers, tier lists, status, favorites and shelves",
        "Milestones, your language and formats",
        "Your profile: picture, banner and showcase",
      ]) {
        expect(text()).toContain(always);
      }
      // Phil, 2026-11-30: both answers in sight, no "Change".
      expect(chosen("Notes")).toBe("In your account");
      expect(chosen("Software time")).toBe("Only on each PC");
      expect(buttons("Change")).toEqual([]);
      // The answer that is chosen already opens nothing.
      await act(async () => listAnswer("Notes", "In your account").click());
      expect(document.querySelector('[role="dialog"]')).toBeNull();
    });

    it("shows everything in the account while nobody chose: an account from before there was a choice", async () => {
      signedIn();
      await renderAccountSettings();
      expect(chosen("Notes")).toBe("In your account");
      expect(chosen("Software time")).toBe("In your account");
    });

    it("puts software time into the account, after saying what that does", async () => {
      runtime.setAccountHolds.mockResolvedValue(undefined);
      signedIn({ notes: true, softwareTime: false });
      await renderAccountSettings();

      await act(async () =>
        listAnswer("Software time", "In your account").click(),
      );
      expect(text()).toContain(
        "How long apps like Discord and Spotify run. Applies to all your PCs.",
      );
      // The answer clicked in the list is picked already.
      expect(text()).toContain("Sync software time to your account?");
      expect(text()).toContain(
        "Each PC will sync its tracked time so the Software page shows your combined total.",
      );
      await click("Sync software time");

      expect(runtime.setAccountHolds).toHaveBeenCalledWith({
        notes: true,
        softwareTime: true,
      });
      expect(text()).not.toContain("Sync software time to your account?");
    });

    it("takes the notes out of the account, after saying what that does", async () => {
      runtime.setAccountHolds.mockResolvedValue(undefined);
      signedIn({ notes: true, softwareTime: false });
      await renderAccountSettings();

      await act(async () => listAnswer("Notes", "Only on each PC").click());
      expect(text()).toContain("Stop syncing notes?");
      expect(text()).toContain(
        "Your notes will be removed from your account, while each PC keeps its current copy. New notes will stay only on the PC where you write them.",
      );
      await click("Remove from account");

      expect(runtime.setAccountHolds).toHaveBeenCalledWith({
        notes: false,
        softwareTime: false,
      });
    });

    it("says what putting notes back and taking software time out does", async () => {
      signedIn({ notes: false, softwareTime: true });
      await renderAccountSettings();

      await act(async () => listAnswer("Notes", "In your account").click());
      expect(text()).toContain("Sync notes to your account?");
      expect(text()).toContain(
        "If two PCs have different notes for the same game, both are kept together.",
      );
      expect(button("Sync notes").disabled).toBe(false);
      await click("Cancel");

      await act(async () =>
        listAnswer("Software time", "Only on each PC").click(),
      );
      expect(text()).toContain("Stop syncing software time?");
      expect(text()).toContain(
        "Synced software time will be removed from your account. Each PC will track its own time separately.",
      );
      expect(button("Remove from account").disabled).toBe(false);
      expect(runtime.setAccountHolds).not.toHaveBeenCalled();
    });

    it("stays open and says so when the account could not be told", async () => {
      runtime.setAccountHolds.mockRejectedValue(new Error("offline"));
      signedIn({ notes: true, softwareTime: false });
      await renderAccountSettings();

      await act(async () =>
        listAnswer("Software time", "In your account").click(),
      );
      await click("Sync software time");

      expect(text()).toContain(
        "Could not reach PlayCounter. Check your connection and try again.",
      );
      expect(text()).toContain("Sync software time to your account?");
    });
  });
});

// docs/account-coming-plan.md (Phil, 2026-11-30): "What your account holds"
// also lists what is coming, as Planned and Ideas, each with "I want this".
// One vote per install; the PC remembers what it wanted.
describe("what is coming to the account", () => {
  const INSTALL = "55555555-5555-4555-8555-555555555555";
  const PLANNED = [
    "Screenshots",
    "Your own covers and banners",
    "Backups of each PC",
    "Launcher achievements",
    "Your settings for a new PC",
    "Your PlayScore",
    "Changes from the phone",
    "Apps for Android and iPhone",
    "Your name and a public profile",
    "Friends",
  ];
  const IDEAS = [
    "Where each game is installed",
    "Now Playing, live",
    "Your year in games",
    "Shared shelves",
  ];
  let sent: { url: string; body: unknown }[];
  let online: boolean;

  beforeEach(() => {
    runtime.refreshAccount.mockResolvedValue(undefined);
    useAccount.setState({ devices: [] });
    useAppStore.setState({
      installUuid: INSTALL,
      settings: {
        ...useAppStore.getState().settings,
        apiEndpoint: "https://api.example/",
      },
    });
    resetWishesForTests();
    sent = [];
    online = true;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (!online) throw new TypeError("Failed to fetch");
        sent.push({ url, body: JSON.parse(String(init?.body)) });
        return new Response(null, { status: 204 });
      }),
    );
  });

  const toggle = (heading: string) => {
    const button = [
      ...document.querySelectorAll<HTMLButtonElement>("h4 button"),
    ].find((candidate) => candidate.textContent?.startsWith(heading));
    if (!button) throw new Error(`no section "${heading}"`);
    return button;
  };
  const section = (heading: string) =>
    document.getElementById(toggle(heading).getAttribute("aria-controls")!)!;
  const wantButton = (name: string) => {
    const row = [...document.body.querySelectorAll("li")].find((candidate) =>
      candidate.textContent?.startsWith(name),
    );
    if (!row) throw new Error(`no row "${name}"`);
    return row.querySelector<HTMLButtonElement>("button[aria-pressed]")!;
  };

  it("opens and closes Planned and Ideas independently in Settings", async () => {
    setAccountSession(phil);
    await renderAccountSettings();
    for (const name of ["Planned", "Ideas"]) {
      expect(toggle(name).getAttribute("aria-expanded")).toBe("false");
      expect(section(name).hidden).toBe(true);
    }
    await act(() => toggle("Planned").click());
    expect(toggle("Planned").getAttribute("aria-expanded")).toBe("true");
    expect(section("Planned").hidden).toBe(false);
    expect(section("Ideas").hidden).toBe(true);
    for (const name of PLANNED)
      expect(section("Planned").textContent).toContain(name);
    expect(section("Planned").textContent).not.toContain("Shared shelves");
    expect(wantButton("Friends").textContent).toBe("I want this");
    await act(() => toggle("Ideas").click());
    expect(section("Planned").hidden).toBe(false);
    await act(() => toggle("Planned").click());
    expect(section("Planned").hidden).toBe(true);
    expect(section("Ideas").hidden).toBe(false);
    for (const name of IDEAS)
      expect(section("Ideas").textContent).toContain(name);
  });

  it("reveals upcoming items in Settings search results", async () => {
    setAccountSession(phil);
    await renderAccountSettings();
    await type(
      container.querySelector<HTMLInputElement>('input[type="search"]')!,
      "Shared shelves",
    );
    expect(section("Ideas").hidden).toBe(false);
    expect(section("Ideas").textContent).toContain("Shared shelves");
  });

  it("lists them on the page of a PC without an account, without the choices", async () => {
    await render(createElement(AccountView));
    expect(text()).toContain("What an account holds");
    expect(text()).toContain("Always in an account");
    for (const name of [...PLANNED, ...IDEAS]) expect(text()).toContain(name);
    expect(
      document.body.querySelector('[role="radiogroup"][aria-label="Notes"]'),
    ).toBeNull();
  });

  it("sends a wish with this PC's install id, and takes it back", async () => {
    await render(createElement(AccountView));
    await act(async () => wantButton("Your PlayScore").click());
    expect(sent).toEqual([
      {
        url: "https://api.example/api/wishes",
        body: { wish: "playscore", installUuid: INSTALL, wanted: true },
      },
    ]);
    expect(wantButton("Your PlayScore").textContent).toBe("You want this");
    expect(wantButton("Your PlayScore").getAttribute("aria-pressed")).toBe(
      "true",
    );

    await act(async () => wantButton("Your PlayScore").click());
    expect(sent.at(-1)?.body).toEqual({
      wish: "playscore",
      installUuid: INSTALL,
      wanted: false,
    });
    expect(wantButton("Your PlayScore").textContent).toBe("I want this");
  });

  it("remembers what this PC wanted after a restart", async () => {
    await render(createElement(AccountView));
    await act(async () => wantButton("Friends").click());
    await act(() => root.unmount());
    resetWishesForTests();
    root = createRoot(container);
    await render(createElement(AccountView));
    expect(wantButton("Friends").textContent).toBe("You want this");
    expect(wantButton("Screenshots").textContent).toBe("I want this");
  });

  it("stays as it was and says so when the wish could not be sent", async () => {
    online = false;
    await render(createElement(AccountView));
    await act(async () => wantButton("Screenshots").click());
    expect(wantButton("Screenshots").textContent).toBe("I want this");
    expect(useAppStore.getState().toasts.at(-1)).toMatchObject({
      tone: "error",
      title: "Your wish could not be sent. Try again later.",
    });
  });
});
