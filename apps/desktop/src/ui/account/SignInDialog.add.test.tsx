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

import type { AddPreview } from "../../account/addPreview";
import { forgetCodeSent } from "../../account/pendingCode";
import type { JoinAnswer, JoinQuestionData } from "../../account/runtime";
import { SignInDialog } from "./SignInDialog";

// docs/account-merge-plan.md, "What the player sees", as Phil cut it down on
// 2026-12-01: before this PC's library is added, one window shows the
// account's games, playtime and sessions before and after, and the games
// that come with their sessions, hours, note and shelves. Two answers, both
// visible: add, or use only the account's library.

const H = 3600;
const game = (more: Partial<AddPreview["games"][number]>) => ({
  key: more.name ?? "game",
  name: "A game",
  coverUrl: "",
  isNew: false,
  sessions: 0,
  sessionSeconds: 0,
  addedSeconds: 0,
  cameBack: 0,
  note: null,
  shelves: [],
  ...more,
});
const preview: AddPreview = {
  before: { games: 246, playtimeSeconds: 1_204 * H, sessions: 512 },
  after: { games: 291, playtimeSeconds: 1_330 * H, sessions: 840 },
  games: [
    game({
      name: "Stardew Valley",
      isNew: true,
      sessions: 60,
      sessionSeconds: 52 * H,
      addedSeconds: 52 * H,
      note: "Year 3: the community center",
      shelves: ["Cozy"],
    }),
    game({
      name: "Elden Ring",
      sessions: 14,
      sessionSeconds: 30 * H,
      addedSeconds: 0,
    }),
  ],
  notAdded: [
    {
      key: "skyrim",
      name: "Skyrim",
      coverUrl: "",
      sessions: 3,
      seconds: 2 * H,
    },
  ],
};

let container: HTMLDivElement;
let root: Root | null = null;
const onClose = vi.fn();
let answers: JoinAnswer[] = [];

const text = () => document.body.textContent ?? "";
async function type(value: string) {
  const field = document.querySelector<HTMLInputElement>("input")!;
  await act(() => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const button = (label: string) =>
  [...document.querySelectorAll("button")].find((item) =>
    item.textContent?.trim().startsWith(label),
  );
async function click(label: string) {
  const found = button(label);
  expect(found, label).toBeDefined();
  await act(async () => found!.click());
}
/** The number tiles on top: label and what stands under it. */
const tile = (label: string) =>
  [...document.querySelectorAll("div")]
    .find((item) => item.firstElementChild?.textContent === label)
    ?.lastElementChild?.textContent?.replace(/\s+/g, " ");

/** Signs in on a PC with a library; the account has one too. */
async function askToAdd() {
  runtime.signInWithCode.mockImplementation(
    async (
      _email: string,
      _code: string,
      confirm: (question: JoinQuestionData) => Promise<JoinAnswer>,
    ) => {
      const answer = await confirm({
        kind: "add",
        account: { sessions: 512, trackedSeconds: 900 * H },
        here: { sessions: 331, trackedSeconds: 184 * H },
        there: {},
        joined: {},
        report: {} as never,
        preview,
        cards: { account: null, here: null },
        holds: { notes: true, softwareTime: true },
      });
      answers.push(answer);
      return answer
        ? { kind: "reloading", backupPath: null }
        : { kind: "cancelled" };
    },
  );
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(() => root!.render(createElement(SignInDialog, { onClose })));
  await type("phil@example.com");
  const mine = [...document.querySelectorAll("[role=radio]")].find((item) =>
    item.textContent?.startsWith("My PC"),
  );
  await act(async () => (mine as HTMLElement).click());
  await click("Send code");
  await type("482910");
  await click("Sign in");
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  runtime.requestSignInCode.mockReset().mockResolvedValue(null);
  runtime.signInWithCode.mockReset();
  onClose.mockReset();
  answers = [];
  forgetCodeSent();
});

afterEach(async () => {
  await act(() => root?.unmount());
  root = null;
  container.remove();
  forgetCodeSent();
  vi.unstubAllGlobals();
});

describe("the window before this PC's library is added", () => {
  it("shows the account's games, playtime and sessions before and after", async () => {
    await askToAdd();
    expect(text()).toContain("Add this PC's library to your account");
    expect(tile("Games")).toBe("246→291");
    expect(tile("Playtime")).toBe("1204h 0m→1330h 0m");
    expect(tile("Sessions")).toBe("512→840");
  });

  it("lists each game with its sessions, the hours it adds, its note and its shelves", async () => {
    await askToAdd();
    const rows = [...document.querySelectorAll("li")].map(
      (row) => row.textContent ?? "",
    );
    const stardew = rows.find((row) => row.includes("Stardew Valley"));
    expect(stardew).toContain("New");
    expect(stardew).toContain("60 sessions");
    expect(stardew).toContain("+52h 0m");
    expect(stardew).toContain("Year 3: the community center");
    expect(stardew).toContain("Cozy");
  });

  it("says when a game's sessions are hours the game already has", async () => {
    await askToAdd();
    const elden = [...document.querySelectorAll("li")]
      .map((row) => row.textContent ?? "")
      .find((row) => row.includes("Elden Ring"));
    expect(elden).toContain("14 sessions");
    expect(elden).toContain("30h 0m are already in this game's hours");
    expect(elden).toContain("+0m");
    expect(elden).not.toContain("New");
  });

  it("lists what does not come along because it was deleted in the account", async () => {
    await askToAdd();
    const skyrim = [...document.querySelectorAll("li")]
      .map((row) => row.textContent ?? "")
      .find((row) => row.includes("Skyrim"));
    expect(skyrim).toContain("Deleted in your account, stays deleted");
    expect(skyrim).toContain("3 sessions");
    expect(skyrim).toContain("Not added");
  });

  it("says nothing of milestones, launcher accounts, or what comes to this PC", async () => {
    await askToAdd();
    for (const word of ["milestone", "Steam account", "Comes to this PC"]) {
      expect(text().toLowerCase()).not.toContain(word.toLowerCase());
    }
  });
});

describe("the two answers", () => {
  it("has adding picked, and adds on the yes", async () => {
    await askToAdd();
    expect(
      button("Add to my accountNothing")?.getAttribute("aria-pressed"),
    ).toBe("true");
    const yes = [...document.querySelectorAll("button")].filter(
      (item) => item.textContent?.trim() === "Add to my account",
    );
    expect(yes).toHaveLength(1);
    await act(async () => yes[0].click());
    expect(answers).toEqual([true]);
  });

  it("shows that nothing changes in the account with the second answer, and takes only the account's library on the yes", async () => {
    await askToAdd();
    await click("Use only the account's library");
    expect(text()).toContain("Use the account's library on this PC");
    expect(tile("Games")).toBe("246");
    expect(tile("Playtime")).toBe("1204h 0m");
    expect(tile("Sessions")).toBe("512");
    expect(text()).toContain("Nothing is added to your account.");
    expect(text()).not.toContain("Stardew Valley");

    await click("Use the account's library");
    expect(answers).toEqual(["replace"]);
  });

  it("changes nothing and signs out on a no", async () => {
    await askToAdd();
    await click("Not now, sign out");
    expect(answers).toEqual([false]);
    expect(onClose).toHaveBeenCalled();
  });

  it("says that a backup file is written first", async () => {
    await askToAdd();
    expect(text()).toContain(
      "This PC's library is saved to a backup file first.",
    );
  });
});
