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
    setAccountHolds: vi.fn(),
    setAccountTitle: vi.fn(),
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
vi.mock("@tauri-apps/plugin-autostart", () => ({
  isEnabled: vi.fn(async () => true),
  enable: vi.fn(),
  disable: vi.fn(),
}));

import { forgetCodeSent } from "../../account/pendingCode";
import {
  buildPlayerCard,
  publishPlayerCard,
} from "../../account/playerCard";
import {
  setAccountSession,
  setEndedSignIn,
  useAccount,
} from "../../account/session";
import type { JoinAnswer, JoinQuestionData } from "../../account/runtime";
import { useAppStore } from "../../store";
import { AccountSidebarRow } from "../account/AccountSidebarRow";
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
/** The text of the list under a heading of the sign-in question. */
const listUnder = (heading: string) => {
  const title = [...document.body.querySelectorAll("h3")].find(
    (candidate) => candidate.textContent?.trim() === heading,
  );
  if (!title) throw new Error(`no list "${heading}"`);
  return title.parentElement?.textContent ?? "";
};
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
  useAppStore.setState(useAppStore.getInitialState(), true);
  setAccountSession(null);
  setEndedSignIn(null);
  // A code a test before asked for is not this test's.
  forgetCodeSent();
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
    // Nothing picked: what a new account is set to.
    expect(await answer).toEqual({
      holds: { notes: true, softwareTime: false },
    });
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
    expect(buttons("Sign out")).toEqual([]);
    expect(buttons("Download my data")).toEqual([]);
    expect(buttons("Delete account")).toEqual([]);
  });

  // Phil, 2026-11-29: the button showed on hovering the banner and was gone
  // on the way to it (the name row covers the banner's lower part). It now
  // stands with the card's other buttons, always shown.
  it("keeps 'Change banner' with the card's other buttons, always shown", async () => {
    await render(createElement(AccountView));
    const change = button("Change banner");
    expect(change.parentElement).toBe(button("Edit showcase").parentElement);
    expect(change.parentElement).toBe(button("Account settings").parentElement);
    expect(change.className).not.toContain("opacity-0");

    await click("Change banner");
    expect(text()).toContain("Picture and banner");
  });

  // docs/account-facts-plan.md: the title lives in the account, which checks
  // it; changing it needs a connection, like the name.
  it("picks a title through the account", async () => {
    runtime.setAccountTitle.mockResolvedValue(undefined);
    await render(createElement(AccountView));
    await click("Pick a title");
    await click("Here before Steam");
    expect(runtime.setAccountTitle).toHaveBeenCalledWith("early");
  });

  it("says so when the title could not be saved, and keeps the old one", async () => {
    runtime.setAccountTitle.mockRejectedValue(new Error("offline"));
    await render(createElement(AccountView));
    await click("Pick a title");
    await click("Here before Steam");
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
    expect(buttons("Here before Steam")).toHaveLength(1);
  });

  it("opens Settings, under Account, from the player's page", async () => {
    await render(createElement(AccountView));
    await click("Account settings");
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
      "Every other PC is signed out of your account. Each keeps its library, and your account keeps everything. To sync again, a PC signs in with a new code.",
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

  it("says that a PC or browser which stays away is signed out by itself", async () => {
    await renderAccountSettings();
    expect(text()).toContain(
      "A PC or browser that has not synced for three months is signed out by itself. A PC keeps its library.",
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
    expect(phone.textContent).toContain("Only looks.");
    expect(phone.querySelector("button")?.textContent).toBe("Remove");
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

  it("asks at sign-out whether to keep tracking on this PC or start fresh", async () => {
    runtime.signOutOfAccount.mockResolvedValue(undefined);
    resetMock.mockResolvedValue(undefined);
    await renderAccountSettings();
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
    await renderAccountSettings();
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
    await renderAccountSettings();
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
    await renderAccountSettings();
    await act(async () => {});
    expect(text()).toContain("Update PlayCounter to keep syncing");
    expect(text()).toContain(
      "Another PC of your account runs PlayCounter 1.9.0. This PC has 1.8.0",
    );
    expect(text()).toContain("Update needed");
  });

  it("offers the account's library when this PC is behind", async () => {
    useAccount.setState({ status: { state: "behind", records: 2 } });
    await renderAccountSettings();
    expect(text()).toContain("Behind your account");
    expect(button("Use the account's library")).toBeTruthy();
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
    // Set at the start: notes in the account, software time on the PC.
    expect(listUnder("Goes to your account")).toContain("Notes");
    expect(listUnder("Goes to your account")).not.toContain("Software time");
    expect(listUnder("Stays on this PC")).toContain("Software time");
    expect(listUnder("Stays on this PC")).not.toContain("Notes");
    expect(
      buttons("In my account").map((pick) => pick.getAttribute("aria-pressed")),
    ).toEqual(["true", "false"]);

    // Notes: only on this PC. Software time: in the account.
    await act(async () => buttons("Only on this PC")[0].click());
    await act(async () => buttons("In my account")[1].click());
    expect(listUnder("Goes to your account")).toContain("Software time");
    expect(listUnder("Goes to your account")).not.toContain("Notes");
    expect(listUnder("Stays on this PC")).toContain("Notes");
    expect(
      buttons("Only on this PC").map((pick) =>
        pick.getAttribute("aria-pressed"),
      ),
    ).toEqual(["true", "false"]);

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
    expect(text()).toContain("What your account holds");
    expect(text()).toContain("NotesOnly on each PC");
    expect(text()).toContain("Software timeIn your account");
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
      expect(text()).toContain("The same on every PC of your account.");
      expect(text()).toContain("Games with their hoursAlways");
      expect(text()).toContain("Tiers, status, favorites and shelvesAlways");
      expect(text()).toContain("Milestones, your language and formatsAlways");
      expect(text()).toContain(
        "NotesOn games, sessions and playthroughsIn your account",
      );
      expect(text()).toContain(
        "Software timeHow long apps like Discord and Spotify runOnly on each PC",
      );
      expect(buttons("Change")).toHaveLength(2);
    });

    it("shows everything in the account while nobody chose: an account from before there was a choice", async () => {
      signedIn();
      await renderAccountSettings();
      expect(text()).toContain(
        "NotesOn games, sessions and playthroughsIn your account",
      );
      expect(text()).toContain(
        "Software timeHow long apps like Discord and Spotify runIn your account",
      );
    });

    it("puts software time into the account, after saying what that does", async () => {
      runtime.setAccountHolds.mockResolvedValue(undefined);
      signedIn({ notes: true, softwareTime: false });
      await renderAccountSettings();

      await act(async () => buttons("Change")[1].click());
      expect(text()).toContain(
        "How long apps like Discord and Spotify run. Applies to every PC of your account.",
      );
      expect(answerOption("Only on each PC").getAttribute("aria-checked")).toBe(
        "true",
      );
      // Nothing picked yet: nothing to do.
      expect(button("Nothing to change").disabled).toBe(true);
      expect(text()).not.toContain("Put software time into your account?");

      await act(async () => answerOption("In my account").click());
      expect(text()).toContain("Put software time into your account?");
      expect(text()).toContain(
        "Each PC sends the time it counted. The Software page then shows the time from all your PCs together.",
      );
      await click("Put it in");

      expect(runtime.setAccountHolds).toHaveBeenCalledWith({
        notes: true,
        softwareTime: true,
      });
      expect(text()).not.toContain("Put software time into your account?");
    });

    it("takes the notes out of the account, after saying what that does", async () => {
      runtime.setAccountHolds.mockResolvedValue(undefined);
      signedIn({ notes: true, softwareTime: false });
      await renderAccountSettings();

      await act(async () => buttons("Change")[0].click());
      await act(async () => answerOption("Only on each PC").click());
      expect(text()).toContain("Take your notes out of your account?");
      expect(text()).toContain(
        "Your notes are deleted from your account. Each PC keeps the notes it has now. From then on a note you write stays on the PC you write it on.",
      );
      await click("Take them out");

      expect(runtime.setAccountHolds).toHaveBeenCalledWith({
        notes: false,
        softwareTime: false,
      });
    });

    it("says what putting notes back and taking software time out does", async () => {
      signedIn({ notes: false, softwareTime: true });
      await renderAccountSettings();

      await act(async () => buttons("Change")[0].click());
      await act(async () => answerOption("In my account").click());
      expect(text()).toContain("Put your notes into your account?");
      expect(text()).toContain(
        "Where another PC has a different note for the same game, both are kept, one below the other.",
      );
      expect(button("Put them in").disabled).toBe(false);
      await click("Cancel");

      await act(async () => buttons("Change")[1].click());
      await act(async () => answerOption("Only on each PC").click());
      expect(text()).toContain("Take software time out of your account?");
      expect(text()).toContain(
        "The time your PCs counted is deleted from your account. Each PC goes on counting for itself, and the Software page shows this PC's time alone.",
      );
      expect(button("Take it out").disabled).toBe(false);
      expect(runtime.setAccountHolds).not.toHaveBeenCalled();
    });

    it("stays open and says so when the account could not be told", async () => {
      runtime.setAccountHolds.mockRejectedValue(new Error("offline"));
      signedIn({ notes: true, softwareTime: false });
      await renderAccountSettings();

      await act(async () => buttons("Change")[1].click());
      await act(async () => answerOption("In my account").click());
      await click("Put it in");

      expect(text()).toContain(
        "Could not reach PlayCounter. Check your connection and try again.",
      );
      expect(text()).toContain("Put software time into your account?");
    });
  });
});
