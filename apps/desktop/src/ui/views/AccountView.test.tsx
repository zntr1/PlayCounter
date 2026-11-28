// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { runtime, resetMock } = vi.hoisted(() => ({
  runtime: {
    requestSignInCode: vi.fn(),
    signInWithCode: vi.fn(),
    signOutOfAccount: vi.fn(),
    deleteAccount: vi.fn(),
    renameAccount: vi.fn(),
    removeAccountPc: vi.fn(),
    signOutOtherPcs: vi.fn(),
    takeAccountLibrary: vi.fn(),
    downloadAccountData: vi.fn(),
    refreshAccount: vi.fn(),
    syncNow: vi.fn(),
  },
  resetMock: vi.fn(),
}));
vi.mock("../../account/runtime", () => runtime);
vi.mock("../../resetLocalData", () => ({ resetLocalData: resetMock }));
vi.mock("@tauri-apps/api/app", () => ({
  getVersion: vi.fn(async () => "1.8.0"),
}));
vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async () => null),
  convertFileSrc: (value: string) => value,
}));

import { forgetCodeSent } from "../../account/pendingCode";
import { publishPlayerCard } from "../../account/playerCard";
import {
  setAccountSession,
  setEndedSignIn,
  useAccount,
} from "../../account/session";
import type { JoinQuestionData } from "../../account/runtime";
import { useAppStore } from "../../store";
import { AccountSidebarRow } from "../account/AccountSidebarRow";
import AccountView from "./AccountView";

// The Account page and its dialogs, as picked from docs/accounts-mockups.html:
// A (sidebar row), player card 1 (banner), and the texts of the mockup.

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

const phil = {
  accountId: "account-1",
  email: "phil@example.com",
  displayName: "Phil",
  createdAt: "2026-11-22T10:00:00.000Z",
  deviceId: "device-desktop",
  deviceName: "DESKTOP-PHIL",
};

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  localStorage.clear();
  for (const mock of Object.values(runtime)) mock.mockReset();
  resetMock.mockReset();
  useAppStore.setState(useAppStore.getInitialState(), true);
  setAccountSession(null);
  setEndedSignIn(null);
  // A code a test before asked for is not this test's.
  forgetCodeSent();
  publishPlayerCard({
    playtimeSeconds: 212 * 3600,
    games: 3,
    top: [
      {
        gameId: 1,
        source: "igdb",
        igdbId: 1,
        name: "Hades",
        coverUrl: "https://images.example/hades.jpg",
        seconds: 212 * 3600,
      },
    ],
    sTier: [
      {
        gameId: 1,
        source: "igdb",
        igdbId: 1,
        name: "Hades",
        coverUrl: "https://images.example/hades.jpg",
        seconds: 212 * 3600,
      },
    ],
  });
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

  it("signs in with email and code, and asks before the library moves", async () => {
    runtime.requestSignInCode.mockResolvedValue(null);
    let answer: Promise<boolean> | undefined;
    runtime.signInWithCode.mockImplementation(
      async (
        _email: string,
        _code: string,
        confirm: (question: JoinQuestionData) => Promise<boolean>,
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
    );
    expect(text()).toContain("Your library moves into your account");
    // Games and playtime as My Games shows them, not the tracked 2 hours.
    expect(text()).toContain("Games251");
    expect(text()).toContain("Playtime1284h 0m");
    expect(text()).toContain("Sessions5");
    expect(text()).not.toContain("Tracked time");
    expect(text()).toContain("Folders and launch files");

    await click("Move my library");
    expect(await answer).toBe(true);
    expect(useAppStore.getState().toasts[0]).toMatchObject({
      title: "Your library is in your account",
    });
    expect(text()).not.toContain("Your library moves into your account");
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
    await click("Send code");
    await type(
      document.querySelector<HTMLInputElement>('input[inputmode="numeric"]')!,
      "481526",
    );
    await click("Sign in");
    expect(text()).toContain("This account already has a library");
    expect(text()).toContain("Games251");
    expect(text()).toContain("Playtime1284h 0m");
    expect(text()).toContain("Games3");
    expect(text()).toContain("Playtime96h 0m");
    expect(text()).toContain("Saved to a backup file first");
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
    await click("Send code");
    await type(
      document.querySelector<HTMLInputElement>('input[inputmode="numeric"]')!,
      "481526",
    );
    await click("Sign in");
    expect(text()).toContain("Sessions5");
    expect(text()).toContain("Tracked time2h 0m");
    expect(text()).toContain("Games3");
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
      "This PC was signed out of phil@example.com. Sign in again and it goes on where it stopped: what it tracked since then goes to your account.",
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
          createdAt: "2026-11-22T10:00:00.000Z",
          lastSeenAt: "2026-11-22T12:00:00.000Z",
        },
        {
          id: "device-laptop",
          name: "LAPTOP",
          installUuid: "22222222-2222-4222-8222-222222222222",
          createdAt: "2026-11-22T11:00:00.000Z",
          lastSeenAt: "2026-11-19T12:00:00.000Z",
        },
      ],
    });
  });

  it("shows the player's card, the sync state, the PCs and the account", async () => {
    await render(createElement(AccountView));
    expect(text()).toContain("Phil");
    expect(text()).toContain("Most played");
    expect(text()).toContain("Your S tier");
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

  // docs/accounts-plan.md, "Step 6, third part: a sign-in ends, and all other
  // PCs can be signed out".
  it("signs out all other PCs after asking, and says what that means for them", async () => {
    runtime.signOutOtherPcs.mockResolvedValue(undefined);
    await render(createElement(AccountView));
    await click("Sign out all other PCs");
    expect(text()).toContain("Sign out all other PCs?");
    expect(text()).toContain(
      "Every other PC is signed out of your account. Each keeps its library, and your account keeps everything. To sync again, a PC signs in with a new code.",
    );
    expect(runtime.signOutOtherPcs).not.toHaveBeenCalled();

    await click("Sign out all other PCs");
    expect(runtime.signOutOtherPcs).toHaveBeenCalledOnce();
    expect(text()).not.toContain("Sign out all other PCs?");
  });

  it("changes nothing when the player says no to signing the others out", async () => {
    await render(createElement(AccountView));
    await click("Sign out all other PCs");
    await click("Cancel");
    expect(runtime.signOutOtherPcs).not.toHaveBeenCalled();
    expect(text()).not.toContain("Sign out all other PCs?");
  });

  it("offers it only when the account has another PC", async () => {
    useAccount.setState({ devices: useAccount.getState().devices.slice(0, 1) });
    await render(createElement(AccountView));
    expect(text()).not.toContain("Sign out all other PCs");
  });

  it("says that a PC which stays away is signed out by itself", async () => {
    await render(createElement(AccountView));
    expect(text()).toContain(
      "A PC that has not synced for three months is signed out by itself. Its library stays on it.",
    );
  });

  it("asks at sign-out whether to keep tracking on this PC or start fresh", async () => {
    runtime.signOutOfAccount.mockResolvedValue(undefined);
    resetMock.mockResolvedValue(undefined);
    await render(createElement(AccountView));
    await click("Sign out");
    expect(text()).toContain("Keep tracking on this PC");
    expect(text()).toContain("Start fresh");

    // Keeping is the choice that is set; signing out then empties nothing.
    await click("Sign out");
    expect(runtime.signOutOfAccount).toHaveBeenCalledOnce();
    expect(resetMock).not.toHaveBeenCalled();
  });

  it("empties this PC only after 'Start fresh' was picked, and after the sign-out", async () => {
    const order: string[] = [];
    runtime.signOutOfAccount.mockImplementation(async () => {
      order.push("sign out");
    });
    resetMock.mockImplementation(async () => {
      order.push("empty this PC");
    });
    await render(createElement(AccountView));
    await click("Sign out");
    await act(async () =>
      [...document.body.querySelectorAll<HTMLElement>('[role="radio"]')]
        .find((choice) => choice.textContent?.includes("Start fresh"))!
        .click(),
    );
    await click("Sign out");
    expect(order).toEqual(["sign out", "empty this PC"]);
  });

  it("deletes the account only once the email address is typed", async () => {
    runtime.deleteAccount.mockResolvedValue(undefined);
    await render(createElement(AccountView));
    await click("Delete account");
    expect(button("Delete account").disabled).toBe(true);
    await type(
      document.querySelector<HTMLInputElement>('input[type="email"]')!,
      "Phil@Example.com",
    );
    expect(button("Delete account").disabled).toBe(false);
    await click("Delete account");
    expect(runtime.deleteAccount).toHaveBeenCalledOnce();
  });

  it("says to update when a newer PlayCounter has synced, with both versions", async () => {
    useAccount.setState({
      status: { state: "update-required", minAppVersion: "1.9.0" },
    });
    await render(createElement(AccountView));
    await act(async () => {});
    expect(text()).toContain("Update PlayCounter to keep syncing");
    expect(text()).toContain(
      "Another PC of your account runs PlayCounter 1.9.0. This PC has 1.8.0",
    );
    expect(text()).toContain("Update needed");
  });

  it("offers the account's library when this PC is behind", async () => {
    useAccount.setState({ status: { state: "behind", records: 2 } });
    await render(createElement(AccountView));
    expect(text()).toContain("Behind your account");
    expect(button("Use the account's library")).toBeTruthy();
  });
});

describe("the account in the sidebar", () => {
  const row = (collapsed = false) =>
    createElement(AccountSidebarRow, {
      collapsed,
      active: false,
      onClick: () => {},
    });

  it("says 'Account, Not signed in' without one", async () => {
    await render(row());
    expect(text()).toContain("Account");
    expect(text()).toContain("Not signed in");
  });

  it("shows the name and the sync state with one", async () => {
    setAccountSession(phil);
    useAccount.setState({ status: { state: "offline" } });
    await render(row());
    expect(text()).toContain("Phil");
    expect(text()).toContain("Waiting for a connection");
  });

  it("keeps both in reach when the sidebar is folded", async () => {
    setAccountSession(phil);
    useAccount.setState({
      status: { state: "update-required", minAppVersion: "1.9.0" },
    });
    await render(row(true));
    expect(document.body.querySelector("button")?.getAttribute("title")).toBe(
      "Phil: Update needed",
    );
  });
});
