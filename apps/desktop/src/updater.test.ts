// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { relaunch } from "@tauri-apps/plugin-process";
import {
  check,
  type DownloadEvent,
  type Update,
} from "@tauri-apps/plugin-updater";
import { checkForUpdate, installAvailableUpdate } from "./updater";

vi.mock("@tauri-apps/plugin-updater", () => ({ check: vi.fn() }));
vi.mock("@tauri-apps/plugin-process", () => ({ relaunch: vi.fn() }));

let handles: number;
function available() {
  handles++;
  return {
    version: "2.0.0",
    currentVersion: "1.0.0",
    rawJson: { announced_version: "2.0.0" },
    body: "New release",
    close: vi.fn(async () => {
      handles--;
    }),
    downloadAndInstall: vi.fn(
      async (progress: (event: DownloadEvent) => void) => {
        progress({ event: "Started", data: { contentLength: 3 } });
        progress({ event: "Progress", data: { chunkLength: 3 } });
      },
    ),
  } as unknown as Update;
}

beforeEach(() => {
  handles = 0;
  vi.useFakeTimers();
  vi.mocked(check).mockImplementation(async () => available());
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.resetAllMocks();
  expect(handles).toBe(0);
});

describe("native updater resources", () => {
  it("releases every available result immediately after reading its metadata", async () => {
    for (let i = 0; i < 100; i++) {
      expect(await checkForUpdate()).toMatchObject({
        status: "available",
        loud: true,
        version: "2.0.0",
        notes: "New release",
      });
      expect(handles).toBe(0);
    }
    expect(check).toHaveBeenCalledWith({ timeout: 8000 });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("reads a required release with its own title and text", async () => {
    const update = available();
    update.rawJson.minimum_version = "1.5.0";
    update.rawJson.required_notice = {
      en: { title: " Save your library ", text: "This stops data loss." },
      de: { title: "Rette deine Bibliothek", text: 5 },
      xx: { title: "Unknown language" },
      fr: "broken",
    };
    vi.mocked(check).mockResolvedValueOnce(update);
    expect(await checkForUpdate()).toMatchObject({
      required: {
        en: { title: "Save your library", text: "This stops data loss." },
        de: { title: "Rette deine Bibliothek" },
      },
    });
  });

  it("is required without a text of its own, and not without the field", async () => {
    const update = available();
    update.rawJson.minimum_version = "2.0.0";
    vi.mocked(check).mockResolvedValueOnce(update);
    expect(await checkForUpdate()).toMatchObject({ required: {} });
    expect(await checkForUpdate()).not.toHaveProperty("required");
  });

  it("handles null, failed requests and malformed metadata", async () => {
    vi.mocked(check)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null)
      .mockRejectedValueOnce(new Error("network"));
    expect(await checkForUpdate()).toEqual({ status: "current" });
    expect(await installAvailableUpdate(vi.fn())).toBe(false);
    await expect(checkForUpdate()).rejects.toThrow("network");
    const update = available();
    Object.defineProperty(update, "rawJson", {
      get() {
        throw new Error("metadata");
      },
    });
    vi.mocked(check).mockResolvedValueOnce(update);
    await expect(checkForUpdate()).rejects.toThrow("metadata");
    expect(relaunch).not.toHaveBeenCalled();
  });

  it.each(["check", "install"])(
    "closes a late %s result without installing it",
    async (action) => {
      const update = available();
      vi.mocked(check).mockImplementationOnce(
        () => new Promise((resolve) => setTimeout(() => resolve(update), 9000)),
      );
      const result =
        action === "check" ? checkForUpdate() : installAvailableUpdate(vi.fn());
      const timedOut = expect(result).rejects.toThrow(/timed out/i);
      await vi.advanceTimersByTimeAsync(8000);
      await timedOut;
      expect(update.close).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1000);
      expect(update.close).toHaveBeenCalledOnce();
      expect(update.downloadAndInstall).not.toHaveBeenCalled();
      expect(relaunch).not.toHaveBeenCalled();
    },
  );

  it("reports progress, closes before relaunch and survives relaunch failure", async () => {
    const progress = vi.fn();
    vi.mocked(relaunch).mockImplementationOnce(async () => {
      expect(handles).toBe(0);
      throw new Error("relaunch");
    });
    await expect(installAvailableUpdate(progress)).rejects.toThrow("relaunch");
    expect(progress.mock.calls).toEqual([
      [{ downloadedBytes: 0, totalBytes: 3 }],
      [{ downloadedBytes: 3, totalBytes: 3 }],
    ]);
    expect(await installAvailableUpdate(progress)).toBe(true);
  });

  it("closes failed installs and preserves the original error if cleanup also fails", async () => {
    const update = available();
    vi.mocked(check).mockResolvedValueOnce(update);
    vi.mocked(update.downloadAndInstall).mockRejectedValueOnce(
      new Error("install"),
    );
    vi.mocked(update.close).mockImplementationOnce(async () => {
      handles--;
      throw new Error("close");
    });
    const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
    await expect(installAvailableUpdate(vi.fn())).rejects.toThrow("install");
    expect(warning).toHaveBeenCalledOnce();
    expect(relaunch).not.toHaveBeenCalled();
  });
});
