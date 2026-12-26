// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const runtime = vi.hoisted(() => ({
  requestSignInCode: vi.fn(),
  signInWithCode: vi.fn(),
}));
vi.mock("../../account/runtime", () => runtime);
vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn().mockResolvedValue(undefined),
  convertFileSrc: (value: string) => value,
}));

import { invoke } from "@tauri-apps/api/core";
import { AccountApiError } from "@playcounter/core/account/api";
import { CODE_VALID_MS, forgetCodeSent } from "../../account/pendingCode";
import { SignInDialog } from "./SignInDialog";
import { applyLanguage } from "../../i18n";

// docs/accounts-plan.md, "The sign-in window comes back to the code": the
// window can be closed, and the server sends the same address no new code
// within a minute. Without this the player is locked out with a working
// code in the mailbox.

const START = Date.parse("2026-11-28T15:00:00.000Z");
let container: HTMLDivElement;
let root: Root | null = null;
const onClose = vi.fn();

/** The Account page shows the window... */
async function open() {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(() => root!.render(createElement(SignInDialog, { onClose })));
}
/** ...and takes it away again, as its X does. */
async function close() {
  await act(() => root?.unmount());
  root = null;
  container.remove();
}

const text = () => document.body.textContent ?? "";
const input = () => document.querySelector<HTMLInputElement>("input")!;
async function type(value: string) {
  const field = input();
  await act(() => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
async function click(label: string) {
  const found = [...document.querySelectorAll("button")].find(
    (item) => item.textContent?.trim() === label,
  );
  expect(found, label).toBeDefined();
  await act(async () => found!.click());
}
const onCodeStep = () => text().includes("Enter the code");
const onAddressStep = () => text().includes("Sign in to PlayCounter");

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(START);
  runtime.requestSignInCode.mockReset().mockResolvedValue(null);
  runtime.signInWithCode.mockReset();
  onClose.mockReset();
  forgetCodeSent();
});

afterEach(async () => {
  if (root) await close();
  forgetCodeSent();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function sendCodeTo(address: string, whose = "My PC") {
  await open();
  await type(address);
  await choose(whose);
  await click("Send code");
}

/** Picks an answer to "Whose PC is this?". */
async function choose(label: string) {
  const found = [...document.querySelectorAll("[role=radio]")].find((item) =>
    item.textContent?.startsWith(label),
  );
  expect(found, label).toBeDefined();
  await act(async () => (found as HTMLElement).click());
}
const sendButton = () =>
  [...document.querySelectorAll("button")].find(
    (item) => item.textContent?.trim() === "Send code",
  )!;

// The address a player types here goes to our server. So the window says
// where to read what happens with it, before the address is sent.
describe("the sign-in window links to the privacy policy", () => {
  beforeEach(() => {
    vi.mocked(invoke).mockReset().mockResolvedValue(undefined);
  });

  it("opens the privacy policy's account section from the address step, and sends no code", async () => {
    await open();
    await click("Privacy policy");
    expect(invoke).toHaveBeenCalledWith("open_external_url", {
      url: "https://playcounter.app/datenschutz#account-en",
    });
    expect(runtime.requestSignInCode).not.toHaveBeenCalled();
    expect(onAddressStep()).toBe(true);
  });

  it("says so when the page could not be opened", async () => {
    vi.mocked(invoke).mockRejectedValue(new Error("no browser"));
    await open();
    await click("Privacy policy");
    expect(text()).toContain("Could not open Privacy policy");
  });
});

// The account's contract is made when the player signs in with the code.
// So that step says the terms of use apply (§ 305 Abs. 2 BGB: a clear
// reference and a way to read them) and names the minimum age.
describe("the code step names the terms of use and the minimum age", () => {
  beforeEach(() => {
    vi.mocked(invoke).mockReset().mockResolvedValue(undefined);
  });

  // Terms, section 2 (2): 16 at least, and under 18 only with the
  // parents' consent (§§ 106-108 BGB: the contract has duties).
  it("says that signing in accepts the terms of use, and the minimum age", async () => {
    await sendCodeTo("phil@example.com");
    expect(onCodeStep()).toBe(true);
    expect(text()).toContain("By signing in, you accept the Terms of use.");
    expect(text()).toContain("You must be at least 16.");
    expect(text()).toContain(
      "If you are under 18, you need the consent of a parent or guardian.",
    );
    // The terms exist in English: no word about other languages.
    expect(text()).not.toContain(
      "The terms of use are available in German and English.",
    );
  });

  // The terms exist in German and English only: a player who reads the app
  // in another language is told so where the terms are accepted.
  it("says in another language that the terms are in German and English", async () => {
    await applyLanguage("fr");
    try {
      await open();
      await type("phil@example.com");
      await choose("Mon PC");
      await click("Envoyer le code");
      expect(text()).toContain(
        "Les Conditions d'utilisation sont disponibles en allemand et en anglais.",
      );
    } finally {
      await applyLanguage("en");
    }
  });

  it("opens the terms of use and the privacy policy from the code step, and signs nobody in", async () => {
    await sendCodeTo("phil@example.com");
    await click("Terms of use");
    expect(invoke).toHaveBeenCalledWith("open_external_url", {
      url: "https://playcounter.app/nutzungsbedingungen#en",
    });
    await click("Privacy policy");
    expect(invoke).toHaveBeenCalledWith("open_external_url", {
      url: "https://playcounter.app/datenschutz#account-en",
    });
    expect(runtime.signInWithCode).not.toHaveBeenCalled();
    expect(onCodeStep()).toBe(true);
  });

  it("says so when the terms could not be opened", async () => {
    vi.mocked(invoke).mockRejectedValue(new Error("no browser"));
    await sendCodeTo("phil@example.com");
    await click("Terms of use");
    expect(text()).toContain("Could not open Terms of use");
  });
});

describe("the sign-in window comes back to the code", () => {
  it("opens at the code again, with the address, after it was closed with a code on its way", async () => {
    await sendCodeTo("phil@example.com");
    expect(onCodeStep()).toBe(true);

    await close();
    vi.setSystemTime(START + 3 * 60_000);
    await open();
    expect(onCodeStep()).toBe(true);
    expect(text()).toContain("phil@example.com");
    // No second request: the server would refuse it within a minute.
    expect(runtime.requestSignInCode).toHaveBeenCalledTimes(1);

    // The code from the mail signs in for that address.
    runtime.signInWithCode.mockResolvedValue({
      kind: "signed-in",
      status: { state: "synced", at: START },
    });
    await type("482910");
    await click("Sign in");
    expect(runtime.signInWithCode).toHaveBeenCalledWith(
      "phil@example.com",
      "482910",
      expect.any(Function),
      { visit: false },
    );
  });

  it("starts at the address again once the code no longer works", async () => {
    await sendCodeTo("phil@example.com");
    await close();
    vi.setSystemTime(START + CODE_VALID_MS + 1);
    await open();
    expect(onAddressStep()).toBe(true);
    expect(input().value).toBe("");
  });

  it("starts at the address after Back: the player wanted another address", async () => {
    await sendCodeTo("typo@example.com");
    await click("Back");
    await close();
    await open();
    expect(onAddressStep()).toBe(true);
  });

  it("starts at the address after a sign-in: the code is used up", async () => {
    runtime.signInWithCode.mockResolvedValue({
      kind: "signed-in",
      status: { state: "synced", at: START },
    });
    await sendCodeTo("phil@example.com");
    await type("482910");
    await click("Sign in");
    expect(onClose).toHaveBeenCalled();
    await close();
    await open();
    expect(onAddressStep()).toBe(true);
  });

  it("keeps the code after a wrong one was typed", async () => {
    runtime.signInWithCode.mockResolvedValue({ kind: "wrong-code" });
    await sendCodeTo("phil@example.com");
    await type("000000");
    await click("Sign in");
    expect(text()).toContain("This code is wrong or no longer valid.");
    await close();
    await open();
    expect(onCodeStep()).toBe(true);
  });

  it("goes on to the code when the server says one was sent a moment ago, instead of staying at the address", async () => {
    runtime.requestSignInCode.mockRejectedValue(
      new AccountApiError(429, "A code was sent a moment ago.", {
        code: "code-sent-recently",
      }),
    );
    await sendCodeTo("phil@example.com");
    expect(onCodeStep()).toBe(true);
    expect(text()).toContain("phil@example.com");
    expect(text()).toContain(
      "A code was sent a moment ago. Look in your inbox and your spam folder, or try again in a minute.",
    );
  });
});

// docs/visit-mode-plan.md (Phil, 2026-11-30): "erst Mail und darunter PC-Auswahl".
// The question is big, under the address, and has no answer until the player
// gives one: a preset answer was too easy to miss.
describe("the sign-in window asks whose PC this is", () => {
  it("asks under the address, with no answer set, and sends no code before one is given", async () => {
    await open();
    expect(text()).toContain("Whose PC is this?");
    const fields = [...document.querySelectorAll("input, [role=radio]")];
    expect(fields[0]).toBe(input());
    const answers = [...document.querySelectorAll("[role=radio]")];
    expect(answers.map((item) => item.getAttribute("aria-checked"))).toEqual([
      "false",
      "false",
    ]);
    expect(text()).toContain("Choose whose PC this is.");
    await type("phil@example.com");
    expect(sendButton().disabled).toBe(true);
    await act(async () =>
      document
        .querySelector("form")!
        .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })),
    );
    expect(runtime.requestSignInCode).not.toHaveBeenCalled();
  });

  it("signs in as a visit on someone else's PC", async () => {
    runtime.signInWithCode.mockResolvedValue({ kind: "reloading", backupPath: null });
    await sendCodeTo("phil@example.com", "Someone else's PC");
    await type("482910");
    await click("Sign in");
    expect(runtime.signInWithCode).toHaveBeenCalledWith(
      "phil@example.com",
      "482910",
      expect.any(Function),
      { visit: true },
    );
  });

  it("keeps the answer when the window comes back to the code", async () => {
    runtime.signInWithCode.mockResolvedValue({ kind: "reloading", backupPath: null });
    await sendCodeTo("phil@example.com", "Someone else's PC");
    await close();
    await open();
    await type("482910");
    await click("Sign in");
    expect(runtime.signInWithCode).toHaveBeenCalledWith(
      "phil@example.com",
      "482910",
      expect.any(Function),
      { visit: true },
    );
  });
});

// Phil, 2026-12-26: a misclick must not cost the sign-in. At the question a
// closed window means a no: signed out, with the code used up.
describe("a click next to the sign-in window does not close it", () => {
  async function clickNextToIt() {
    const backdrop = document.querySelector("[data-modal-backdrop]");
    expect(backdrop).not.toBeNull();
    await act(async () => {
      backdrop!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    });
  }

  it("keeps the address and the answer", async () => {
    await open();
    await type("phil@example.com");
    await choose("My PC");
    await clickNextToIt();
    expect(onClose).not.toHaveBeenCalled();
    expect(input().value).toBe("phil@example.com");
    expect(sendButton().disabled).toBe(false);
  });

  it("keeps the digits typed so far", async () => {
    await sendCodeTo("phil@example.com");
    await type("482");
    await clickNextToIt();
    expect(onClose).not.toHaveBeenCalled();
    expect(input().value).toBe("482");
  });

  it("still closes with Cancel, X and Escape", async () => {
    await open();
    await click("Cancel");
    expect(onClose).toHaveBeenCalledTimes(1);
    await act(async () =>
      document
        .querySelector<HTMLButtonElement>('button[aria-label="Close"]')!
        .click(),
    );
    expect(onClose).toHaveBeenCalledTimes(2);
    await act(async () => {
      window.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", cancelable: true }),
      );
    });
    expect(onClose).toHaveBeenCalledTimes(3);
  });

  const cards = { account: null, here: null };
  const holds = { notes: true, softwareTime: false };
  const some = { sessions: 5, trackedSeconds: 7200 };
  const numbers = { games: 1, playtimeSeconds: 7200, sessions: 5 };
  it.each([
    [
      "Move my library",
      "Not now, sign out",
      { kind: "move", here: some, cards, holds },
    ],
    [
      "Your account is ready",
      "Not now, sign out",
      { kind: "move", here: some, cards, holds, nothingHere: true },
    ],
    [
      "This account already has a library",
      "Cancel and sign out",
      { kind: "replace", account: some, here: some, cards, holds },
    ],
    [
      "Add this PC's library to your account",
      "Not now, sign out",
      {
        kind: "add",
        account: some,
        here: some,
        cards,
        holds,
        preview: {
          before: numbers,
          after: numbers,
          picture: null,
          also: { lists: [], shelves: [], decided: [], details: [] },
          games: [],
          notAdded: [],
        },
      },
    ],
  ])("keeps the question open: %s", async (shown, no, question) => {
    const answered = vi.fn();
    runtime.signInWithCode.mockImplementation(
      async (
        _email: string,
        _code: string,
        confirm: (asked: unknown) => Promise<unknown>,
      ) => {
        answered(await confirm(question));
        return { kind: "cancelled" };
      },
    );
    await sendCodeTo("phil@example.com");
    await type("482910");
    await click("Sign in");
    expect(text()).toContain(shown);

    await clickNextToIt();
    expect(answered).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(text()).toContain(shown);

    await click(no);
    expect(answered).toHaveBeenCalledWith(false);
    expect(onClose).toHaveBeenCalled();
  });
});
