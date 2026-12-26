// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  addBackupToLibrary: vi.fn(),
  importLocalData: vi.fn(),
  exportLocalData: vi.fn(),
}));
vi.mock("../../../account/runtime", () => ({
  addBackupToLibrary: mocks.addBackupToLibrary,
}));
vi.mock("../../../backup", () => ({
  importLocalData: mocks.importLocalData,
  exportLocalData: mocks.exportLocalData,
}));
vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn().mockResolvedValue(undefined),
  convertFileSrc: (value: string) => value,
}));

import type { AddPreview } from "@playcounter/core/account/addPreview";
import { setAccountSession, useAccount } from "../../../account/session";
import { ImportDataRow } from "./DataRows";

// docs/account-merge-plan.md, Part A: Import data on a signed-in PC adds
// the file to the library, after a window that shows what is added. Without
// an account the file replaces what is on the PC, as before.

const H = 3600;
const preview: AddPreview = {
  before: { games: 246, playtimeSeconds: 1_204 * H, sessions: 512 },
  after: { games: 248, playtimeSeconds: 1_219 * H, sessions: 530 },
  picture: null,
  also: { lists: [], shelves: [], decided: [], details: [] },
  games: [
    {
      key: "hades",
      name: "Hades",
      coverUrl: "",
      isNew: false,
      sessions: 9,
      sessionSeconds: 8 * H,
      addedSeconds: 8 * H,
      cameBack: 9,
      note: null,
      shelves: [],
    },
  ],
  notAdded: [],
};
const nothingNew: AddPreview = {
  before: preview.before,
  after: preview.before,
  picture: null,
  also: { lists: [], shelves: [], decided: [], details: [] },
  games: [],
  notAdded: [],
};

let container: HTMLDivElement;
let root: Root | null = null;
const text = () => document.body.textContent ?? "";
async function click(label: string) {
  const found = [...document.querySelectorAll("button")].find(
    (item) => item.textContent?.trim() === label,
  );
  expect(found, label).toBeDefined();
  await act(async () => found!.click());
}
async function show() {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(() =>
    root!.render(createElement(ImportDataRow, { level: 1, disabled: false })),
  );
}
function signIn() {
  setAccountSession({
    accountId: "account-1",
    email: "phil@example.com",
    displayName: null,
    since: "2026-08-25T09:36:36.527Z",
    title: null,
    deviceId: "device-1",
    deviceName: "DESKTOP",
  });
}

/** The file is chosen and read; the row is asked what the player says. */
function fileBrings(shown: AddPreview) {
  const answers: boolean[] = [];
  mocks.addBackupToLibrary.mockImplementation(
    async (
      confirm: (question: { preview: AddPreview }) => Promise<boolean>,
    ) => {
      const yes = await confirm({ preview: shown });
      answers.push(yes);
      return yes
        ? { imported: true, backupPath: null, sessions: 9 }
        : { cancelled: true };
    },
  );
  return answers;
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
  mocks.addBackupToLibrary.mockReset().mockResolvedValue(null);
  mocks.importLocalData.mockReset().mockResolvedValue({ cancelled: true });
  setAccountSession(null);
});

afterEach(async () => {
  await act(() => root?.unmount());
  root = null;
  container.remove();
  setAccountSession(null);
  vi.unstubAllGlobals();
});

describe("Import data on a PC without an account", () => {
  it("says that the file replaces what is here, and replaces", async () => {
    await show();
    expect(text()).toContain("Replace all local data with a backup file.");
    await click("Import");
    expect(text()).toContain("This replaces your current games, play history");
    await click("Choose file");
    expect(mocks.importLocalData).toHaveBeenCalledOnce();
  });
});

describe("Import data on a signed-in PC", () => {
  beforeEach(signIn);

  it("says that the file is added and nothing is replaced, before a file is chosen", async () => {
    await show();
    expect(text()).toContain("Add a backup file to your library.");
    expect(text()).not.toContain("Replace all local data");
    await click("Import");
    expect(text()).toContain("Nothing is overwritten or deleted");
    expect(text()).not.toContain("This replaces your current games, play history");
  });

  it("shows what the file adds, with what comes back, and adds it on the yes", async () => {
    const answers = fileBrings(preview);
    await show();
    await click("Import");
    await click("Choose file");

    expect(text()).toContain("Add this backup to your library");
    expect(text()).toContain("512 → 530");
    const hades = [...document.querySelectorAll("li")]
      .map((row) => row.textContent ?? "")
      .find((row) => row.includes("Hades"));
    expect(hades).toContain("Was deleted, comes back");
    expect(hades).toContain("9 sessions");
    expect(hades).toContain("+8h 0m");
    // One answer: a file is added or not. Nothing about the account's only.
    expect(text()).not.toContain("Use only the account's library");

    await click("Add to my library");
    expect(answers).toEqual([true]);
    expect(mocks.importLocalData).not.toHaveBeenCalled();
  });

  it("adds nothing on Cancel", async () => {
    const answers = fileBrings(preview);
    await show();
    await click("Import");
    await click("Choose file");
    await click("Cancel");
    expect(answers).toEqual([false]);
    expect(text()).not.toContain("Add this backup to your library");
  });

  // docs/account-merge-plan.md, "Step 7".
  it("leaves out a game the player unticks, says what that means, and cannot add nothing", async () => {
    const twoGames: AddPreview = {
      ...preview,
      games: [
        ...preview.games,
        {
          ...preview.games[0],
          key: "celeste",
          name: "Celeste",
          isNew: true,
          cameBack: 0,
          sessions: 4,
          addedSeconds: 3 * H,
        },
      ],
    };
    const answers: unknown[] = [];
    mocks.addBackupToLibrary.mockImplementation(
      async (
        confirm: (question: { preview: AddPreview }) => Promise<unknown>,
      ) => {
        answers.push(await confirm({ preview: twoGames }));
        return { cancelled: true };
      },
    );
    await show();
    await click("Import");
    await click("Choose file");
    const row = (name: string) =>
      [...document.querySelectorAll("li")].find((item) =>
        item.textContent?.includes(name),
      )!;
    const addButton = () =>
      [...document.querySelectorAll("button")].find(
        (item) => item.textContent?.trim() === "Add to my library",
      );

    await act(async () => row("Celeste").click());
    expect(text()).toContain("1 game skipped.");
    expect(text()).toContain(
      "Unselected games won't be added. Your backup file stays untouched.",
    );
    await act(async () => row("Hades").click());
    expect(text()).toContain("No games selected.");
    expect(addButton()?.disabled).toBe(true);

    await act(async () => row("Hades").click());
    await click("Add to my library");
    expect(answers).toEqual([{ leaveOut: ["celeste"] }]);
  });

  it("stays open while the file is added and shows how far the upload is", async () => {
    let finish: () => void = () => {};
    mocks.addBackupToLibrary.mockImplementation(
      async (
        confirm: (question: { preview: AddPreview }) => Promise<unknown>,
      ) => {
        await confirm({ preview });
        await new Promise<void>((resolve) => (finish = resolve));
        return { imported: true, backupPath: null, sessions: 9 };
      },
    );
    await show();
    await click("Import");
    await click("Choose file");
    await click("Add to my library");
    await act(async () =>
      useAccount.setState({ upload: { done: 1, total: 4 } }),
    );
    expect(text()).toContain("Add this backup to your library");
    expect(text()).toContain("Adding the backup to your library");
    expect(text()).toContain("Synced 1 of 4 items");
    await act(async () => finish());
    useAccount.setState({ upload: null });
  });

  // Phil, 2026-12-26: the file could not be imported at all then.
  it("offers a file that only brings a tier list", async () => {
    signIn();
    const answers = fileBrings({
      ...nothingNew,
      also: { ...nothingNew.also, lists: ["Soulslikes"] },
    });
    await show();
    await click("Import");
    await click("Choose file");
    expect(text()).not.toContain("already in your library");
    expect(text()).toContain("1 tier list: Soulslikes");
    await click("Add to my library");
    expect(answers).toEqual([true]);
  });

  it("says so when the file has nothing the library lacks, and offers nothing to add", async () => {
    fileBrings(nothingNew);
    await show();
    await click("Import");
    await click("Choose file");
    expect(text()).toContain("Everything in this file is already in your library.");
    expect(
      [...document.querySelectorAll("button")].some(
        (item) => item.textContent?.trim() === "Add to my library",
      ),
    ).toBe(false);
  });
});
