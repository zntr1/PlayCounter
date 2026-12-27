import { readFileSync } from "node:fs";
import { beforeEach, expect, it, vi } from "vitest";
import {
  savedFromRecords,
  type AccountRecordValue,
} from "@playcounter/core/account/records";
import * as iphone from "@playcounter/core/iphone";
import { ownGamesFromState } from "@playcounter/core/library/ownGames";
import { getGameJournal, useAppStore } from "./store";
import { hydrate } from "./tracker";

/* The iPhone app shows the same library as the desktop app: the same account
   records, loaded by each in its own way, give the same games and hours. */

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async () => undefined),
  convertFileSrc: (path: string) => path,
}));

const recordsJson = readFileSync(
  new URL(
    "../../../packages/core/fixtures/library.records.json",
    import.meta.url,
  ),
  "utf8",
);
const NOW = Date.parse("2026-06-05T12:00:00.000Z");

beforeEach(() => {
  const values = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key),
    clear: () => values.clear(),
  });
});

it("counts the same games and hours as the desktop app", () => {
  localStorage.setItem(
    "playcounter:v1",
    JSON.stringify(
      savedFromRecords(JSON.parse(recordsJson) as AccountRecordValue[], {}),
    ),
  );
  hydrate();
  const state = useAppStore.getState();
  const desktop = ownGamesFromState(state, NOW).map((game) => {
    const journal = getGameJournal(state, { ...game, gameName: game.name });
    return [game.name, game.totalSeconds, game.sessionCount, journal.status];
  });

  iphone.load(recordsJson);
  const games = JSON.parse(iphone.games(NOW)) as iphone.IphoneGame[];

  expect(desktop.length).toBeGreaterThan(0);
  expect(
    games.map((g) => [g.name, g.totalSeconds, g.sessionCount, g.status]),
  ).toEqual(desktop);
});

// docs/unlimited-sessions-plan.md, "Decided": the iPhone keeps 2,500 until
// more was measured on a real device.
it("shows the newest 2,500 sessions and counts the older ones", () => {
  const records = Array.from({ length: 2_510 }, (_unused, index) => {
    const start = Date.UTC(2025, 0, 1, index);
    return {
      kind: "session",
      key: String(index + 1),
      content: {
        id: index + 1,
        gameId: 119171,
        source: "igdb",
        gameName: "Hades",
        exeName: "Hades.exe",
        startedAt: new Date(start).toISOString(),
        endedAt: new Date(start + 1_800_000).toISOString(),
        durationSeconds: 1_800,
      },
    };
  });
  iphone.load(JSON.stringify(records));
  const [game] = JSON.parse(iphone.games(NOW)) as iphone.IphoneGame[];
  expect(game.totalSeconds).toBe(2_510 * 1_800);
  expect(game.sessionCount).toBe(2_500);
});
