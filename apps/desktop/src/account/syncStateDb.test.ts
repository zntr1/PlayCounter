// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from "vitest";
import { VISIT_STORAGE_KEY } from "@playcounter/core/account/visitFlag";
import { indexedDbSyncState } from "./syncStateDb";

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.removeItem(VISIT_STORAGE_KEY);
});

it("retries a failed open without switching a guest's pending work to the owner database", async () => {
  const open = vi.fn(() => {
    throw new Error("storage unavailable");
  });
  vi.stubGlobal("indexedDB", { open });
  localStorage.setItem(VISIT_STORAGE_KEY, "visiting");
  const guest = indexedDbSyncState();
  await expect(guest.load()).rejects.toThrow("storage unavailable");
  localStorage.removeItem(VISIT_STORAGE_KEY);
  await expect(guest.load()).rejects.toThrow("storage unavailable");
  await expect(indexedDbSyncState().load()).rejects.toThrow(
    "storage unavailable",
  );
  expect(open.mock.calls).toEqual([
    ["playcounter-account-visit", 2],
    ["playcounter-account-visit", 2],
    ["playcounter-account", 2],
  ]);
});
