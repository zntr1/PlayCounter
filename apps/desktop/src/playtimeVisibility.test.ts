import { afterEach, expect, it } from "vitest";
import { useAppStore } from "./store";
import { formatAnyDuration, formatDuration } from "./ui/components";
import { formatClock } from "./ui/views/ActiveGameHero";

afterEach(() => useAppStore.getState().setHidePlaytime(false));

it("shows playtimes in digits by default", () => {
  expect(formatDuration(3 * 3600 + 5 * 60)).toBe("3h 5m");
  expect(formatClock(3 * 3600 + 5 * 60 + 7)).toBe("3:05:07");
});

it("shows dots instead of every playtime once Hide playtime is on", () => {
  useAppStore.getState().setHidePlaytime(true);
  expect(formatDuration(3 * 3600 + 5 * 60)).toBe("••h ••m");
  expect(formatDuration(30 * 86400, true)).toBe("••h ••m");
  expect(formatClock(3 * 3600 + 5 * 60 + 7)).toBe("••:••");
});

it("keeps durations that are not playtime in digits", () => {
  useAppStore.getState().setHidePlaytime(true);
  expect(formatAnyDuration(90 * 60)).toBe("1h 30m");
});

it("shows digits again once Hide playtime is off", () => {
  useAppStore.getState().setHidePlaytime(true);
  useAppStore.getState().setHidePlaytime(false);
  expect(formatDuration(5 * 60)).toBe("5m");
});
