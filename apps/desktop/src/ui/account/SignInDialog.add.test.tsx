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

import type { AddPreview } from "@playcounter/core/account/addPreview";
import { forgetCodeSent } from "../../account/pendingCode";
import type { JoinAnswer, JoinQuestionData } from "../../account/runtime";
import { useAccount } from "../../account/session";
import { SignInDialog } from "./SignInDialog";

// docs/account-merge-plan.md, "What the player sees" (Phil cut it down on
// 2026-12-01) and "Step 7" (2026-12-02): before this PC's library is added,
// one window shows what the account grows by, and the games that come with
// their sessions, hours, note and shelves. Every game is ticked; a game the
// player unticks is left out. "Use only the account's library" is a button
// of its own. After the yes the same window shows the upload.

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
/** Eight games: 45 games, 126 h and 328 sessions more in all. */
const preview: AddPreview = {
  before: { games: 246, playtimeSeconds: 1_204 * H, sessions: 512 },
  after: { games: 291, playtimeSeconds: 1_330 * H, sessions: 840 },
  picture: null,
  also: { lists: [], shelves: [], decided: [], details: [] },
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
    game({ name: "Hades", sessions: 41, addedSeconds: 38 * H }),
    game({ name: "Hollow Knight", sessions: 19, addedSeconds: 16 * H }),
    game({ name: "Balatro", isNew: true, sessions: 33, addedSeconds: 12 * H }),
    game({ name: "Terraria", sessions: 9, addedSeconds: 4 * H }),
    game({ name: "Celeste", isNew: true, sessions: 5, addedSeconds: 2 * H }),
    game({ name: "Tunic", isNew: true, sessions: 2, addedSeconds: 1 * H }),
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
/** Resolves the sign-in after the yes; until then it is uploading. */
let finishUpload: () => void = () => {};

const text = () => document.body.textContent ?? "";
async function type(value: string, field = document.querySelector("input")!) {
  await act(() => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const buttons = () => [...document.querySelectorAll("button")];
const button = (label: string) =>
  buttons().find((item) => item.textContent?.trim().startsWith(label));
async function click(label: string) {
  const found = button(label);
  expect(found, label).toBeDefined();
  await act(async () => found!.click());
}
/** What stands in the number block with this label: the large number, and
 *  before → after under it. */
function delta(label: string) {
  const block = [...document.querySelectorAll("div")].find(
    (item) =>
      item.children.length === 3 &&
      item.firstElementChild?.textContent === label,
  );
  return block
    ? [...block.children].slice(1).map((child) => child.textContent)
    : undefined;
}
const rows = () =>
  [...document.querySelectorAll("li")].map((row) => row.textContent ?? "");
const row = (name: string) =>
  [...document.querySelectorAll("li")].find((item) =>
    item.textContent?.includes(name),
  );
const ticks = () => [...document.querySelectorAll("li [role=checkbox]")];
async function toggle(name: string) {
  const found = row(name);
  expect(found, name).toBeDefined();
  await act(async () => found!.click());
}

/** Signs in on a PC with a library; the account has one too. */
async function askToAdd(also: AddPreview["also"] = preview.also) {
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
        preview: { ...preview, also },
        cards: { account: null, here: null },
        holds: { notes: true, softwareTime: true },
      });
      answers.push(answer);
      if (!answer) return { kind: "cancelled" };
      await new Promise<void>((resolve) => (finishUpload = resolve));
      return { kind: "reloading", backupPath: null };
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
  // A player who turned animations off: the numbers stand at once.
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes("reduce"),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  runtime.requestSignInCode.mockReset().mockResolvedValue(null);
  runtime.signInWithCode.mockReset();
  onClose.mockReset();
  answers = [];
  useAccount.setState({ upload: null });
  forgetCodeSent();
});

afterEach(async () => {
  finishUpload();
  await act(() => root?.unmount());
  root = null;
  container.remove();
  forgetCodeSent();
  useAccount.setState({ upload: null });
  vi.unstubAllGlobals();
});

describe("the window before this PC's library is added", () => {
  it("shows what the account grows by, with before and after under it", async () => {
    await askToAdd();
    expect(text()).toContain("Add this PC's library to your account");
    expect(delta("Games")).toEqual(["+45", "246 → 291"]);
    expect(delta("Playtime")).toEqual(["+126h 0m", "1204h 0m → 1330h 0m"]);
    expect(delta("Sessions")).toEqual(["+328", "512 → 840"]);
  });

  it("says nothing under the numbers when nothing else comes", async () => {
    await askToAdd();
    expect(text()).not.toContain("Also added");
  });

  it("names what else comes, without the games left out", async () => {
    await askToAdd({
      lists: ["Soulslikes", "Best JRPGs"],
      shelves: ["Cozy"],
      decided: ["Hades", "Portal"],
      details: ["Hades"],
    });
    expect(text()).toContain("Also added");
    expect(text()).toContain("2 tier lists: Soulslikes");
    expect(text()).toContain("Best JRPGs");
    expect(text()).toContain("1 empty shelf: Cozy");
    expect(text()).toContain("Ratings, status or favorites for 2 games");
    expect(text()).toContain("Playthroughs, counters or covers for 1 game");
    await toggle("Hades");
    expect(text()).toContain("Ratings, status or favorites for 1 game");
    expect(text()).not.toContain("Playthroughs, counters or covers");
    await click("Use only the account's library");
    expect(text()).not.toContain("Also added");
  });

  it("lists the 6 games with the most hours first, and all of them after Show all", async () => {
    await askToAdd();
    expect(ticks()).toHaveLength(6);
    expect(rows().join()).not.toContain("Tunic");
    await click("Show all 8 games");
    expect(ticks()).toHaveLength(8);
    expect(rows().join()).toContain("Tunic");
    await click("Show fewer");
    expect(ticks()).toHaveLength(6);
  });

  it("lists each game with its sessions, the hours it adds, its note and its shelves", async () => {
    await askToAdd();
    const stardew = row("Stardew Valley")?.textContent;
    expect(stardew).toContain("New");
    expect(stardew).toContain("60 sessions");
    expect(stardew).toContain("+52h 0m");
    expect(stardew).toContain("Year 3: the community center");
    expect(stardew).toContain("Cozy");
  });

  it("says when a game's sessions are hours the game already has", async () => {
    await askToAdd();
    await click("Show all 8 games");
    const elden = row("Elden Ring")?.textContent;
    expect(elden).toContain("14 sessions");
    expect(elden).toContain("30h 0m is already counted in this game's playtime");
    expect(elden).toContain("+0m");
    expect(elden).not.toContain("New");
  });

  it("lists a game deleted in the account under the rest, without a tick", async () => {
    await askToAdd();
    expect(rows().join()).not.toContain("Skyrim");
    await click("Show all 8 games");
    const skyrim = row("Skyrim");
    expect(skyrim?.textContent).toContain(
      "Deleted in your account, stays deleted",
    );
    expect(skyrim?.textContent).toContain("3 sessions");
    expect(skyrim?.textContent).toContain("Not added");
    expect(skyrim?.querySelector("[role=checkbox]")).toBeNull();
  });

  it("finds a game by its name", async () => {
    await askToAdd();
    const search =
      document.querySelector<HTMLInputElement>("input[type=search]")!;
    await type("tun", search);
    expect(rows()).toHaveLength(1);
    expect(rows()[0]).toContain("Tunic");
    await type("zelda", search);
    expect(rows()).toHaveLength(0);
    expect(text()).toContain("No game matches “zelda”.");
  });

  it("says nothing of milestones, launcher accounts, or what comes to this PC", async () => {
    await askToAdd();
    for (const word of ["milestone", "Steam account", "Comes to this PC"]) {
      expect(text().toLowerCase()).not.toContain(word.toLowerCase());
    }
  });

  it("says that a backup file is written first", async () => {
    await askToAdd();
    expect(text()).toContain(
      "This PC's library is saved to a backup file first.",
    );
  });
});

describe("leaving games out", () => {
  it("has every game ticked, and a click on a row unticks it and ticks it again", async () => {
    await askToAdd();
    expect(text()).toContain("All 8 games selected");
    const tick = () => row("Hades")?.querySelector("[role=checkbox]");
    expect(tick()?.getAttribute("aria-checked")).toBe("true");
    await toggle("Hades");
    expect(tick()?.getAttribute("aria-checked")).toBe("false");
    expect(row("Hades")?.textContent).toContain("Skipped");
    expect(text()).toContain("7 of 8 games selected");
    await toggle("Hades");
    expect(tick()?.getAttribute("aria-checked")).toBe("true");
  });

  it("counts only the ticked games on top", async () => {
    await askToAdd();
    await toggle("Stardew Valley");
    expect(delta("Games")).toEqual(["+44", "246 → 290"]);
    expect(delta("Playtime")).toEqual(["+74h 0m", "1204h 0m → 1278h 0m"]);
    expect(delta("Sessions")).toEqual(["+268", "512 → 780"]);
  });

  it("says above the buttons what leaving games out means", async () => {
    await askToAdd();
    expect(text()).not.toContain("skipped.");
    await toggle("Stardew Valley");
    await toggle("Hades");
    expect(text()).toContain("2 games skipped.");
    expect(text()).toContain(
      "Unselected games won't be added to your account. They stay safely in the backup file.",
    );
  });

  it("cannot be said yes to while no game is ticked", async () => {
    await askToAdd();
    await click("Select none");
    expect(text()).toContain("No games selected");
    expect(text()).toContain("No games selected.");
    expect(button("Add to my account")?.disabled).toBe(true);
    await click("Select all");
    expect(text()).toContain("All 8 games selected");
    expect(button("Add to my account")?.disabled).toBe(false);
  });

  it("answers with the games left out", async () => {
    await askToAdd();
    await toggle("Stardew Valley");
    await click("Add to my account");
    expect(answers).toEqual([{ leaveOut: ["Stardew Valley"] }]);
  });

  it("answers a plain yes when every game is ticked", async () => {
    await askToAdd();
    await click("Add to my account");
    expect(answers).toEqual([true]);
  });
});

describe("the second answer", () => {
  it("shows what using only the account's library means, and takes only the account's library on the yes", async () => {
    await askToAdd();
    await click("Use only the account's library");
    expect(text()).toContain("Use the account's library on this PC");
    expect(text()).toContain("Nothing is added to your account.");
    expect(delta("Games")).toEqual(["246", "stays as it is"]);
    expect(delta("Sessions")).toEqual(["512", "stays as it is"]);
    expect(text()).not.toContain("Stardew Valley");

    await click("Use the account's library");
    expect(answers).toEqual(["replace"]);
  });

  it("goes back to the games", async () => {
    await askToAdd();
    await click("Use only the account's library");
    await click("Back");
    expect(text()).toContain("Stardew Valley");
    expect(button("Add to my account")).toBeDefined();
  });

  it("changes nothing and signs out on a no", async () => {
    await askToAdd();
    await click("Not now, sign out");
    expect(answers).toEqual([false]);
    expect(onClose).toHaveBeenCalled();
  });
});

describe("while the library is added", () => {
  it("stays the same window, shows how far the upload is, and nothing can be changed", async () => {
    await askToAdd();
    await click("Add to my account");
    await act(async () =>
      useAccount.setState({ upload: { done: 3, total: 8 } }),
    );

    expect(text()).toContain("Stardew Valley");
    expect(text()).toContain("Adding your library to your account");
    expect(text()).toContain("Synced 3 of 8 items");
    expect(button("Add to my account")).toBeUndefined();
    expect(button("Not now, sign out")).toBeUndefined();
    for (const tick of ticks()) {
      expect((tick as HTMLButtonElement).disabled).toBe(true);
    }
  });
});
