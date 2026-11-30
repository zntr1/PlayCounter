import { describe, expect, it } from "vitest";
import { softwareTimeElsewhere } from "./softwareTime";

// docs/accounts-plan.md, "Step 3b", rule 3: the Software page adds the
// counts of the other PCs to this PC's own. Rule 2 is why they are kept
// apart: a PC never changes another PC's count.

const DESKTOP = "11111111-1111-4111-8111-111111111111";
const LAPTOP = "22222222-2222-4222-8222-222222222222";
const TABLET = "33333333-3333-4333-8333-333333333333";

describe("the software time the other PCs of the account counted", () => {
  const account = new Map<string, unknown>([
    [`${DESKTOP}:2026-10:discord.exe`, { days: { "2026-10-31": 1200 } }],
    [`${DESKTOP}:2026-11:discord.exe`, { days: { "2026-11-01": 300 } }],
    [`${DESKTOP}:carried:discord.exe`, { carriedSeconds: 90 }],
    [`${TABLET}:2026-11:discord.exe`, { days: { "2026-11-02": 60 } }],
    [`${DESKTOP}:2026-11:spotify.exe`, { days: { "2026-11-01": 45 } }],
    [`${LAPTOP}:2026-11:discord.exe`, { days: { "2026-11-22": 900 } }],
  ]);

  it("is gathered per program, without what this PC counted itself", () => {
    const elsewhere = softwareTimeElsewhere(account, LAPTOP);
    expect([...elsewhere.keys()].sort()).toEqual([
      "discord.exe",
      "spotify.exe",
    ]);
    expect(elsewhere.get("discord.exe")).toEqual([
      { days: { "2026-10-31": 1200 } },
      { days: { "2026-11-01": 300 } },
      { days: {}, carriedSeconds: 90 },
      { days: { "2026-11-02": 60 } },
    ]);
    expect(elsewhere.get("spotify.exe")).toEqual([
      { days: { "2026-11-01": 45 } },
    ]);
  });

  it("knows this PC by its install id whatever its letters' case", () => {
    const elsewhere = softwareTimeElsewhere(account, LAPTOP.toUpperCase());
    expect(elsewhere.get("discord.exe")).toHaveLength(4);
  });

  it("is nothing while this PC does not know its own install id: its own count must not be added twice", () => {
    expect(softwareTimeElsewhere(account, null).size).toBe(0);
  });

  it("leaves out what is no count: a broken key, a broken record, days that are none", () => {
    const elsewhere = softwareTimeElsewhere(
      new Map<string, unknown>([
        ["no-parts", { days: { "2026-11-01": 60 } }],
        [`${DESKTOP}:2026-11:`, { days: { "2026-11-01": 60 } }],
        [`${DESKTOP}:2026-11:broken.exe`, "an hour"],
        [
          `${DESKTOP}:2026-11:odd.exe`,
          { days: { someday: 60, "2026-11-01": -5, "2026-11-02": "long" } },
        ],
        [
          `${DESKTOP}:2026-11:fine.exe`,
          {
            days: { "2026-11-01": 60 },
            // A path and art belong to the PC that picked them.
            exePath: "C:\Other\fine.exe",
            artUrl: "https://example.test/fine.png",
          },
        ],
      ]),
      LAPTOP,
    );
    expect([...elsewhere]).toEqual([
      ["fine.exe", [{ days: { "2026-11-01": 60 } }]],
    ]);
  });

  it("keeps a file name with a colon in it whole", () => {
    const elsewhere = softwareTimeElsewhere(
      new Map<string, unknown>([
        [`${DESKTOP}:2026-11:odd:name.exe`, { days: { "2026-11-01": 60 } }],
      ]),
      LAPTOP,
    );
    expect([...elsewhere.keys()]).toEqual(["odd:name.exe"]);
  });
});
