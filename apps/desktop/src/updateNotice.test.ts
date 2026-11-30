import { describe, expect, it } from "vitest";
import {
  planUpdateNotice,
  UPDATE_RECHECK_MS,
  UPDATE_RETRY_MS,
  updateIsLoud,
} from "./updateNotice";

describe("update notice", () => {
  it("opens the window on the first successful check with an update", () => {
    expect(
      planUpdateNotice({
        outcome: "available",
        hadSuccessfulCheck: false,
        gameRunning: false,
        loud: true,
      }),
    ).toEqual({ reveal: true, nextCheckMs: UPDATE_RECHECK_MS });
  });

  it("stays quiet while a game is running", () => {
    expect(
      planUpdateNotice({
        outcome: "available",
        hadSuccessfulCheck: false,
        gameRunning: true,
        loud: true,
      }).reveal,
    ).toBe(false);
  });

  it("stays quiet on later checks", () => {
    expect(
      planUpdateNotice({
        outcome: "available",
        hadSuccessfulCheck: true,
        gameRunning: false,
        loud: true,
      }),
    ).toEqual({ reveal: false, nextCheckMs: UPDATE_RECHECK_MS });
  });

  it("stays quiet without an update", () => {
    expect(
      planUpdateNotice({
        outcome: "current",
        hadSuccessfulCheck: false,
        gameRunning: false,
        loud: true,
      }),
    ).toEqual({ reveal: false, nextCheckMs: UPDATE_RECHECK_MS });
  });

  it("retries a failed check soon without counting it", () => {
    expect(
      planUpdateNotice({
        outcome: "failed",
        hadSuccessfulCheck: false,
        gameRunning: false,
        loud: true,
      }),
    ).toEqual({ reveal: false, nextCheckMs: UPDATE_RETRY_MS });
  });

  // docs/release-notes.md, "Loud or quiet": a quiet update only waits in
  // Settings, so it never brings the window out of the tray.
  it("leaves the window in the tray for a quiet update", () => {
    expect(
      planUpdateNotice({
        outcome: "available",
        hadSuccessfulCheck: false,
        gameRunning: false,
        loud: false,
      }),
    ).toEqual({ reveal: false, nextCheckMs: UPDATE_RECHECK_MS });
  });
});

// docs/release-notes.md, "Loud or quiet": latest.json names the newest loud
// release up to the offered one; the update is loud while the installed
// version is older than that.
describe("loud or quiet update", () => {
  it("is loud when the offered version is the loud one", () => {
    expect(updateIsLoud("1.7.3", "1.8.0")).toBe(true);
  });

  it("is quiet when the player already has the last loud one", () => {
    expect(updateIsLoud("1.8.0", "1.8.0")).toBe(false);
    expect(updateIsLoud("1.8.2", "1.8.0")).toBe(false);
  });

  it("stays loud after a quiet release when the player skipped the loud one", () => {
    expect(updateIsLoud("1.7.3", "1.8.0")).toBe(true);
    expect(updateIsLoud("1.7.10", "1.8.0")).toBe(true);
  });

  it("compares each number, not the text", () => {
    expect(updateIsLoud("1.9.0", "1.10.0")).toBe(true);
    expect(updateIsLoud("1.10.0", "1.9.0")).toBe(false);
  });

  it("is quiet when the manifest names no loud release", () => {
    expect(updateIsLoud("1.7.3", undefined)).toBe(false);
    expect(updateIsLoud("1.7.3", null)).toBe(false);
    expect(updateIsLoud("1.7.3", "")).toBe(false);
  });

  it("puts a test build before its release and after the earlier test builds", () => {
    expect(updateIsLoud("1.8.0-test.4", "1.8.0-test.5")).toBe(true);
    expect(updateIsLoud("1.8.0-test.5", "1.8.0-test.5")).toBe(false);
    expect(updateIsLoud("1.8.0-test.4", "1.8.0")).toBe(true);
    expect(updateIsLoud("1.8.1-test.1", "1.8.0")).toBe(false);
  });
});
