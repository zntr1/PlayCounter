// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { resetMock, resetSettingsMock } = vi.hoisted(() => ({
  resetMock: vi.fn(),
  resetSettingsMock: vi.fn(),
}));
vi.mock("../resetLocalData", () => ({ resetLocalData: resetMock }));
vi.mock("../resetSettings", () => ({ resetSettings: resetSettingsMock }));
const { account } = vi.hoisted(() => ({
  account: {
    syncNow: vi.fn(),
    backUpThisPc: vi.fn(),
    signOutOfAccount: vi.fn(),
  },
}));
vi.mock("../account/runtime", async (original) => ({
  ...(await original<typeof import("../account/runtime")>()),
  ...account,
}));
vi.mock("@tauri-apps/api/app", () => ({
  getVersion: vi.fn(async () => "1.1.18"),
}));
vi.mock("@tauri-apps/plugin-autostart", () => ({
  isEnabled: vi.fn(async () => true),
  enable: vi.fn(),
  disable: vi.fn(),
}));
vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async () => []),
  convertFileSrc: (value: string) => value,
}));

import { SettingsView } from "./views/SettingsView";
import { setAccountSession } from "../account/session";
import { useAppStore } from "../store";

let container: HTMLDivElement;
let root: Root;

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  localStorage.clear();
  resetMock.mockReset();
  resetSettingsMock.mockReset();
  for (const mock of Object.values(account)) mock.mockReset();
  setAccountSession(null);
  useAppStore.setState(useAppStore.getInitialState(), true);
  // Reset is the red box at the end of Backup & transfer.
  useAppStore.getState().setSettingsGroup("backup");
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(() => root.render(createElement(SettingsView)));
});

afterEach(async () => {
  await act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

function button(label: string) {
  const found = [...document.querySelectorAll("button")].find(
    (item) => item.textContent?.trim() === label,
  );
  expect(found, label).toBeDefined();
  return found!;
}

async function click(label: string) {
  await act(() => button(label).click());
}

it("offers a separate settings-only reset with cancellation and confirmation", async () => {
  await click("Reset settings");
  expect(document.querySelector('[role="dialog"]')?.textContent).toContain(
    "Backup files and backup preferences stay as they are.",
  );
  await click("Cancel");
  expect(resetSettingsMock).not.toHaveBeenCalled();
  await click("Reset settings");
  await click("Restore defaults");
  expect(resetSettingsMock).toHaveBeenCalledOnce();
  expect(resetMock).not.toHaveBeenCalled();
  expect(document.querySelector('[role="dialog"]')).toBeNull();
  expect(
    useAppStore
      .getState()
      .toasts.some((toast) => toast.title === "Settings reset"),
  ).toBe(true);
});

it("shows settings reset errors and blocks dismissal during a retry", async () => {
  resetSettingsMock.mockRejectedValueOnce(new Error("Startup access denied"));
  await click("Reset settings");
  await click("Restore defaults");
  expect(document.querySelector('[role="alert"]')?.textContent).toContain(
    "Startup access denied",
  );
  expect(
    useAppStore
      .getState()
      .toasts.some((toast) => toast.title === "Settings reset"),
  ).toBe(false);
  resetSettingsMock.mockReturnValue(new Promise(() => {}));
  await click("Restore defaults");
  await act(() =>
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })),
  );
  expect(button("Cancel").disabled).toBe(true);
  expect(button("Resetting…").disabled).toBe(true);
  expect(document.querySelector('[role="dialog"]')).not.toBeNull();
  expect(resetSettingsMock).toHaveBeenCalledTimes(2);
});

it("requires explicit confirmation from Settings and safely cancels with Cancel or Escape", async () => {
  await click("Reset PlayCounter");
  expect(resetMock).not.toHaveBeenCalled();
  const dialog = document.querySelector('[role="dialog"]')!;
  expect(dialog.textContent).toContain(
    "Any data not in a backup will be lost.",
  );
  expect(dialog.textContent).toContain("All backup files are kept");
  expect(dialog.textContent).toContain("Automatic backups will be paused");
  expect(dialog.querySelector("[data-autofocus]")?.textContent).toBe("Cancel");
  await click("Cancel");
  expect(document.querySelector('[role="dialog"]')).toBeNull();
  await click("Reset PlayCounter");
  await act(() =>
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })),
  );
  expect(document.querySelector('[role="dialog"]')).toBeNull();
  expect(resetMock).not.toHaveBeenCalled();
});

it("blocks duplicate confirmation and dismissal while data is being erased", async () => {
  resetMock.mockReturnValue(new Promise(() => {}));
  await click("Reset PlayCounter");
  await click("Erase data and restart");
  expect(button("Resetting…").disabled).toBe(true);
  expect(button("Cancel").disabled).toBe(true);
  await act(() => {
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    (
      document.querySelector(
        '[role="dialog"] button[aria-label="Close"]',
      ) as HTMLButtonElement
    ).click();
  });
  expect(document.querySelector('[role="dialog"]')).not.toBeNull();
  expect(resetMock).toHaveBeenCalledOnce();
});

it("keeps a partial failure visible and allows retry instead of resuming stale data", async () => {
  resetMock.mockRejectedValueOnce(new Error("A cover file is locked"));
  await click("Reset PlayCounter");
  await click("Erase data and restart");
  expect(document.querySelector('[role="alert"]')?.textContent).toContain(
    "A cover file is locked",
  );
  expect(button("Reload PlayCounter").disabled).toBe(false);
  resetMock.mockReturnValue(new Promise(() => {}));
  await click("Retry reset");
  expect(resetMock).toHaveBeenCalledTimes(2);
  expect(button("Resetting…").disabled).toBe(true);
});

it("asks the account nothing and writes no backup file on a PC without an account", async () => {
  resetMock.mockResolvedValue(undefined);
  await click("Reset PlayCounter");
  expect(document.querySelector('[role="dialog"]')?.textContent).not.toContain(
    "account",
  );
  await click("Erase data and restart");
  expect(resetMock).toHaveBeenCalledOnce();
  expect(account.syncNow).not.toHaveBeenCalled();
  expect(account.backUpThisPc).not.toHaveBeenCalled();
  expect(account.signOutOfAccount).not.toHaveBeenCalled();
});

// docs/account-merge-plan.md, B3: "A reset never drops what is not in the
// account": the app syncs first, says when that did not end in step, and
// writes a backup file before the reset either way.
describe("on a signed-in PC", () => {
  const dialog = () => document.querySelector('[role="dialog"]')!;

  beforeEach(async () => {
    account.backUpThisPc.mockResolvedValue("C:\\backups\\before-reset.json");
    await act(async () =>
      setAccountSession({
        accountId: "account-1",
        email: "phil@example.com",
        displayName: "Phil",
        since: "2026-08-25T09:36:36.527Z",
        deviceId: "device-1",
        deviceName: "DESKTOP-PHIL",
      }),
    );
  });

  it("sends what waits first, then writes a backup file, signs out and erases", async () => {
    const order: string[] = [];
    account.syncNow.mockImplementation(async () => {
      order.push("sync");
      return { state: "synced", at: 1 };
    });
    account.backUpThisPc.mockImplementation(async () => {
      order.push("backup file");
      return "C:\\backups\\before-reset.json";
    });
    account.signOutOfAccount.mockImplementation(async () => {
      order.push("sign out");
    });
    resetMock.mockImplementation(async () => {
      order.push("erase");
    });

    await click("Reset PlayCounter");
    expect(order).toEqual(["sync"]);
    expect(dialog().textContent).toContain(
      "This PC's data is saved to a backup file first.",
    );
    expect(dialog().textContent).toContain(
      "Your account keeps your games and hours, tiers, shelves and milestones. Sign in again and they come back.",
    );
    expect(dialog().textContent).not.toContain("is not in your account");

    await click("Erase data and restart");
    expect(order).toEqual(["sync", "backup file", "sign out", "erase"]);
  });

  it("waits for the sync before the player can erase anything", async () => {
    let answer: (status: unknown) => void = () => {};
    account.syncNow.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    await click("Reset PlayCounter");
    expect(dialog().textContent).toContain(
      "Checking that everything is in your account…",
    );
    expect(button("Erase data and restart").disabled).toBe(true);

    await act(async () => answer({ state: "synced", at: 1 }));
    expect(button("Erase data and restart").disabled).toBe(false);
  });

  it("says that not everything is in the account when the sync did not end in step", async () => {
    account.syncNow.mockResolvedValue({ state: "offline" });
    await click("Reset PlayCounter");
    expect(dialog().textContent).toContain(
      "PlayCounter could not sync just now. What changed on this PC since the last sync is not in your account.",
    );
    expect(button("Erase data and restart").disabled).toBe(false);
  });

  it("erases nothing when the backup file cannot be written", async () => {
    account.syncNow.mockResolvedValue({ state: "synced", at: 1 });
    account.backUpThisPc.mockRejectedValue(new Error("The disk is full"));
    await click("Reset PlayCounter");
    await click("Erase data and restart");

    expect(account.signOutOfAccount).not.toHaveBeenCalled();
    expect(resetMock).not.toHaveBeenCalled();
    expect(
      useAppStore
        .getState()
        .toasts.some(
          (toast) =>
            toast.title === "This PC could not be emptied" &&
            toast.detail === "The disk is full",
        ),
    ).toBe(true);
    // Nothing was erased: the window does not speak of a partial reset.
    expect(document.querySelector('[role="alert"]')).toBeNull();
    expect(button("Erase data and restart").disabled).toBe(false);
  });
});
