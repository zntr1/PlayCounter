import { afterEach, expect, it } from "vitest";
import { useAppStore } from "./store";
import { formatAnyDuration, formatDuration } from "./ui/components";
import { formatClock } from "./ui/views/ActiveGameHero";

const pick = (shown: "all" | "session" | "none") =>
  useAppStore.getState().setPlaytimeShown(shown);

afterEach(() => pick("all"));

it("shows playtimes in digits by default", () => {
  expect(formatDuration(3 * 3600 + 5 * 60)).toBe("3h 5m");
  expect(formatClock(3 * 3600 + 5 * 60 + 7)).toBe("3:05:07");
});

it("Hide all shows dots instead of every playtime and the running clock", () => {
  pick("none");
  expect(formatDuration(3 * 3600 + 5 * 60)).toBe("••h ••m");
  expect(formatDuration(30 * 86400, true)).toBe("••h ••m");
  expect(formatClock(3 * 3600 + 5 * 60 + 7)).toBe("••:••");
});

it("Running session only hides playtimes but keeps the running clock", () => {
  pick("session");
  expect(formatDuration(3 * 3600 + 5 * 60)).toBe("••h ••m");
  expect(formatClock(3 * 3600 + 5 * 60 + 7)).toBe("3:05:07");
});

it("keeps durations that are not playtime in digits", () => {
  pick("none");
  expect(formatAnyDuration(90 * 60)).toBe("1h 30m");
});

it("shows digits again once Show all is picked", () => {
  pick("none");
  pick("all");
  expect(formatDuration(5 * 60)).toBe("5m");
});
