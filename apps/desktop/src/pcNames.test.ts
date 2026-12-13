// Names for the player's PCs: docs/session-pc-plan.md, rules 15 to 20.
import { VISIT_STORAGE_KEY } from "@playcounter/core/account/visitFlag";
import { addLibrary } from "@playcounter/core/account/addLibrary";
import { recordsFromSaved } from "@playcounter/core/account/records";
import { pcLabel } from "@playcounter/core/pcNames";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { invokeMock } = vi.hoisted(() => ({ invokeMock: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({
  convertFileSrc: (value: string) => value,
  invoke: invokeMock,
}));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn() }));

import { createTransferData } from "./backup";
import { validateBackupData } from "./backupValidation";
import { createPersistedPayload, persistAppState } from "./persistence";
import { useAppStore } from "./store";
import { loadThisPc, thisPcName } from "./thisPc";
import { clearLocalLibrary, hydrate } from "./tracker";

const storage = new Map<string, string>();
const PC = "DESKTOP-7F3K2";
const names = () => useAppStore.getState().pcNames;
const label = (computer: string) => pcLabel(computer, names());
const rename = (computer: string, name: string) =>
  useAppStore.getState().setPcName(computer, name);

/** PlayCounter starts on the PC Windows calls `name`. */
async function startOn(name: string | undefined) {
  invokeMock.mockImplementation(async (command: string) =>
    command === "account_device_name" ? name : undefined,
  );
  await loadThisPc();
}

beforeEach(() => {
  storage.clear();
  vi.stubGlobal("window", globalThis);
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => void storage.set(key, value),
    removeItem: (key: string) => void storage.delete(key),
  });
  useAppStore.setState(useAppStore.getInitialState(), true);
});
afterEach(() => vi.unstubAllGlobals());

describe("a PC's name", () => {
  it("is the computer's until the player gives one, then that one", () => {
    expect(label(PC)).toBe(PC);
    rename(PC, "Living room");
    expect(label(PC)).toBe("Living room");
    expect(label("LAPTOP")).toBe("LAPTOP");
  });

  it("belongs to the computer however its name is written", () => {
    rename("Desktop-7f3k2", "Living room");
    expect(label(PC)).toBe("Living room");
  });

  it.each(["", "   ", PC, PC.toLowerCase(), ` ${PC} `])(
    "rule 15: %j goes back to the computer's name",
    (empty) => {
      rename(PC, "Living room");
      rename(PC, empty);
      expect(label(PC)).toBe(PC);
      expect(names()).toEqual({});
    },
  );

  it("rule 15: is cut at 40 characters, and has no control characters", () => {
    rename(PC, `  ${"x".repeat(50)}`);
    expect(label(PC)).toBe("x".repeat(40));
    rename(PC, "Living\nroom\u0007");
    expect(label(PC)).toBe("Living room");
  });

  it("works for a computer called like a built-in of JavaScript", () => {
    expect(label("CONSTRUCTOR")).toBe("CONSTRUCTOR");
    rename("CONSTRUCTOR", "Workshop");
    expect(label("CONSTRUCTOR")).toBe("Workshop");
  });

  it("is there after a restart, in a backup, and gone with the library", () => {
    rename(PC, "Living room");
    persistAppState(useAppStore.getState());
    const payload = createPersistedPayload(useAppStore.getState());
    useAppStore.setState({ pcNames: {} });
    hydrate();
    expect(label(PC)).toBe("Living room");

    const backup = createTransferData({ ...payload });
    expect(backup.pcNames).toEqual({
      "desktop-7f3k2": { name: "Living room" },
    });
    expect(() => validateBackupData(backup, "data")).not.toThrow();
    expect(() =>
      validateBackupData({ ...backup, pcNames: { x: "Living room" } }, "data"),
    ).toThrow("pcNames");

    clearLocalLibrary();
    expect(names()).toEqual({});
  });

  it("is saved at once, not with the next session", async () => {
    rename(PC, "Living room");
    await Promise.resolve();
    expect(storage.get("playcounter:v1")).toContain("Living room");
  });

  it("drops what is no name when the data is loaded", () => {
    const good = { name: "Living room" };
    storage.set(
      "playcounter:v1",
      JSON.stringify({
        ...createPersistedPayload(useAppStore.getState()),
        pcNames: {
          [PC.toLowerCase()]: good,
          text: "Living room",
          number: { name: 7 },
          empty: { name: " " },
          control: { name: "a\u0007b" },
          long: { name: "x".repeat(41) },
          [" "]: good,
          ["k".repeat(65)]: good,
        },
      }),
    );
    hydrate();
    expect(names()).toEqual({ [PC.toLowerCase()]: good });
  });

  // The sync takes a plain text that starts like this for a picture file of
  // this PC and keeps it back (records.ts, isFileOnThisPc).
  it("reaches the account whatever it is, also 'Asset: Gaming'", () => {
    rename(PC, "Asset: Gaming");
    const records = [
      ...recordsFromSaved({ pcNames: names() } as never).values(),
    ];
    expect(records).toEqual([
      expect.objectContaining({
        kind: "pc-name",
        key: "desktop-7f3k2",
        content: { name: "Asset: Gaming" },
      }),
    ]);
  });
});

describe("rule 18: the PC was renamed in Windows", () => {
  it("takes the chosen name along", async () => {
    await startOn(PC);
    rename(PC, "Living room");
    await startOn("GAMING-PC");
    expect(thisPcName()).toBe("GAMING-PC");
    expect(label("GAMING-PC")).toBe("Living room");
    // Sessions from before keep theirs.
    expect(label(PC)).toBe("Living room");
  });

  it("leaves a name the new one has already", async () => {
    await startOn(PC);
    rename(PC, "Living room");
    rename("GAMING-PC", "Attic");
    await startOn("GAMING-PC");
    expect(label("GAMING-PC")).toBe("Attic");
  });

  it("does it once: a name taken back stays back", async () => {
    await startOn(PC);
    rename(PC, "Living room");
    await startOn("GAMING-PC");
    rename("GAMING-PC", "");
    await startOn("GAMING-PC");
    expect(label("GAMING-PC")).toBe("GAMING-PC");
  });

  it("does nothing where no name was given, and nothing without an answer from Windows", async () => {
    await startOn(PC);
    await startOn(undefined);
    expect(thisPcName()).toBeUndefined();
    await startOn("GAMING-PC");
    expect(names()).toEqual({});
  });

  it("still knows the old name after a start that got no answer", async () => {
    await startOn(PC);
    rename(PC, "Living room");
    await startOn(undefined);
    await startOn("GAMING-PC");
    expect(label("GAMING-PC")).toBe("Living room");
  });

  it("leaves the guest's names alone on a visit", async () => {
    await startOn(PC);
    storage.set(VISIT_STORAGE_KEY, "{}");
    // The guest's own PC happens to have the host's old computer name.
    rename(PC, "My desktop");
    await startOn("GAMING-PC");
    expect(label("GAMING-PC")).toBe("GAMING-PC");
  });
});

describe("rule 20: a second library brings its names", () => {
  it("adds them, and keeps the account's where both name the same PC", () => {
    const { saved } = addLibrary(
      { pcNames: { "desktop-7f3k2": { name: "Living room" } } },
      {
        pcNames: {
          "desktop-7f3k2": { name: "Old tower" },
          laptop: { name: "Travel" },
        },
      },
    );
    expect(saved.pcNames).toEqual({
      "desktop-7f3k2": { name: "Living room" },
      laptop: { name: "Travel" },
    });
  });

  it("adds one for a computer called like a built-in of JavaScript", () => {
    const pcNames = { constructor: { name: "Workshop" } };
    expect(addLibrary({ pcNames: {} }, { pcNames }).saved.pcNames).toEqual(
      pcNames,
    );
  });
});
