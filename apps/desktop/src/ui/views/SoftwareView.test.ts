import { describe, expect, it } from "vitest";
import type { ExeCacheEntry } from "../../store";
import type { ToolUsageRecord } from "../../toolUsage";
import { buildSoftwareRows } from "./SoftwareView";

const now = new Date(2026, 8, 26, 12).getTime();
const today = "2026-09-26";

function tool(exeName: string, overrides: Partial<ExeCacheEntry> = {}) {
  return [
    exeName.toLowerCase(),
    {
      exeName,
      state: "tool",
      gameId: 1,
      gameName: "Tool",
      coverUrl: "",
      source: "community",
      lastCheckedAt: "2026-09-26T00:00:00.000Z",
      ...overrides,
    } satisfies ExeCacheEntry,
  ] as const;
}

describe("Software page rows", () => {
  it("groups a tool's executables, hides unused and ignored ones, and puts running first", () => {
    const rows = buildSoftwareRows({
      exeCache: new Map<string, ExeCacheEntry>([
        tool("upc.exe", { gameId: 9, gameName: "Ubisoft Connect" }),
        tool("UbisoftConnect.exe", { gameId: 9, gameName: "Ubisoft Connect" }),
        tool("Discord.exe", { gameId: 7, gameName: "Discord" }),
        tool("Spotify.exe", { gameId: 8, gameName: "Spotify" }),
        tool("Steam.exe", { gameId: 10, gameName: "Steam" }),
        [
          "game.exe",
          {
            exeName: "Game.exe",
            state: "matched",
            gameId: 2,
            gameName: "Game",
            lastCheckedAt: "",
          },
        ],
      ]),
      toolUsage: {
        "upc.exe": { days: { [today]: 60 } },
        "ubisoftconnect.exe": { days: { [today]: 120 }, exePath: "C:/u.exe" },
        "discord.exe": { days: { "2026-09-22": 30 } },
        "steam.exe": { days: { [today]: 999 } },
        "game.exe": { days: { [today]: 5000 } },
      },
      runningExeKeys: new Set(["discord.exe"]),
      userIgnoredProcesses: new Set(["steam.exe"]),
      now,
    });

    expect(rows.map((row) => row.name)).toEqual(["Discord", "Ubisoft Connect"]);
    expect(rows[0].running).toBe(true);
    expect(rows[1]).toMatchObject({
      exeNames: ["upc.exe", "UbisoftConnect.exe"],
      exePath: "C:/u.exe",
      summary: { todaySeconds: 180, weekSeconds: 180, totalSeconds: 180 },
    });
  });
});

describe("Software art", () => {
  it("prefers art picked on this PC over the shared art, then the app icon", () => {
    const rows = buildSoftwareRows({
      exeCache: new Map<string, ExeCacheEntry>([
        tool("Discord.exe", {
          gameId: 7,
          gameName: "Discord",
          coverUrl: "https://shared/discord.png",
        }),
        tool("Spotify.exe", {
          gameId: 8,
          gameName: "Spotify",
          coverUrl: "https://shared/spotify.png",
        }),
        tool("Steam.exe", { gameId: 10, gameName: "Steam" }),
      ]),
      toolUsage: {
        "discord.exe": { days: { [today]: 60 }, artUrl: "https://mine/d.png" },
        "spotify.exe": { days: { [today]: 60 } },
        "steam.exe": { days: { [today]: 60 } },
      },
      runningExeKeys: new Set(),
      userIgnoredProcesses: new Set(),
      now,
    });
    const art = Object.fromEntries(
      rows.map((row) => [row.name, [row.art, row.localArt]]),
    );
    expect(art).toEqual({
      Discord: ["https://mine/d.png", true],
      Spotify: ["https://shared/spotify.png", false],
      Steam: ["", false],
    });
  });
});

// docs/accounts-plan.md, "Step 3b": with an account the Software page shows a
// program's time from all PCs together.
describe("Software time from the other PCs of the account", () => {
  const exeCache = new Map<string, ExeCacheEntry>([
    tool("Discord.exe", { gameId: 7, gameName: "Discord" }),
    tool("Spotify.exe", { gameId: 8, gameName: "Spotify" }),
    tool("Krita.exe", { gameId: 9, gameName: "Krita" }),
  ]);
  const rowsWith = (
    elsewhere?: ReadonlyMap<string, readonly ToolUsageRecord[]>,
  ) =>
    buildSoftwareRows({
      exeCache,
      toolUsage: { "discord.exe": { days: { [today]: 60 } } },
      elsewhere,
      runningExeKeys: new Set(),
      userIgnoredProcesses: new Set(),
      now,
    });

  it("is added to this PC's own: today, this week, total, days used", () => {
    const rows = rowsWith(
      new Map<string, ToolUsageRecord[]>([
        [
          "discord.exe",
          [
            { days: { [today]: 120, "2026-09-20": 600 } },
            { days: {}, carriedSeconds: 30 },
          ],
        ],
      ]),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].summary).toEqual({
      todaySeconds: 180,
      // The 20th was the Sunday before.
      weekSeconds: 180,
      totalSeconds: 810,
    });
    expect(rows[0].details).toMatchObject({
      daysUsed: 2,
      firstDay: "2026-09-20",
      longestDay: { day: "2026-09-20", seconds: 600 },
    });
  });

  it("shows a program that was used only on another PC", () => {
    const rows = rowsWith(
      new Map([["spotify.exe", [{ days: { [today]: 45 } }]]]),
    );
    expect(rows.map((row) => [row.name, row.summary.totalSeconds])).toEqual([
      ["Discord", 60],
      ["Spotify", 45],
    ]);
  });

  it("is this PC's count alone without an account", () => {
    expect(rowsWith()[0].summary.totalSeconds).toBe(60);
    expect(rowsWith(new Map())[0].summary.totalSeconds).toBe(60);
  });
});
