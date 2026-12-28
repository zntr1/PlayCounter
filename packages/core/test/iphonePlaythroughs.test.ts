import { describe, expect, it } from "vitest";
import {
  changePlaythrough,
  changeSession,
  counters,
  editCounter,
  editGame,
  games,
  load,
  milestones,
  placeInTier,
  playthroughs,
  sessions,
  type IphoneCounter,
  type IphoneGame,
  type IphonePlaythrough,
  type IphonePlaythroughChange,
  type IphoneSession,
} from "../src/iphone";

/* Playthroughs, deleted counters, the order in a tier, and milestones. Every
   step loads the records anew, as each device does. */

type Value = { kind: string; key: string; content: unknown };
const NOW = Date.parse("2026-06-05T12:00:00.000Z");
const HOUR = 3_600_000;
const GAME = "igdb#72";
/** Its journal keeps the key a PC gives it. */
const JOURNAL = "igdb:4072";

let records: Value[] = [];
const open = (start: Value[], options = {}) => {
  records = start;
  load(JSON.stringify(records), JSON.stringify(options));
};
const apply = (answer: string) => {
  const edits = JSON.parse(answer) as {
    kind: string;
    key: string;
    content: string | null;
  }[];
  open([
    ...records.filter(
      (it) => !edits.some((e) => e.kind === it.kind && e.key === it.key),
    ),
    ...edits
      .filter((it) => it.content !== null)
      .map((it) => ({ ...it, content: JSON.parse(it.content!) })),
  ]);
  return edits.map(({ kind, key }) => `${kind} ${key}`);
};
const session = (id: number, hours: number, more = {}, game = 72): Value => ({
  kind: "session",
  key: String(id),
  content: {
    id,
    gameId: 4000 + game,
    igdbId: game,
    source: "igdb",
    gameName: `Game ${game}`,
    coverUrl: "",
    exeName: "game.exe",
    startedAt: new Date(NOW - id * 24 * HOUR).toISOString(),
    endedAt: new Date(NOW - id * 24 * HOUR + hours * HOUR).toISOString(),
    durationSeconds: hours * 3600,
    ...more,
  },
});
const journal = () =>
  records.find((it) => it.kind === "journal" && it.key === JOURNAL)!
    .content as Record<string, unknown> & {
    playthroughs: Record<string, unknown>[];
  };
const runs = () => JSON.parse(playthroughs(GAME, NOW)) as IphonePlaythrough[];
const change = (it: IphonePlaythroughChange) =>
  apply(changePlaythrough(GAME, JSON.stringify(it), NOW));
const list = () => JSON.parse(sessions()) as IphoneSession[];

describe("playthroughs", () => {
  it("begin with the one that has every session", () => {
    open([session(1, 2), session(2, 1)]);
    expect(runs()).toEqual([
      {
        id: null,
        name: "",
        note: "",
        completedAt: null,
        completion: "finished",
        active: true,
        seconds: 3 * 3600,
        sessionCount: 2,
        lastPlayedAt: new Date(NOW - 24 * HOUR).toISOString(),
        played: true,
      },
    ]);
  });

  it("start, take the next sessions, and end", () => {
    open([session(1, 2), session(2, 1)]);
    expect(change({ kind: "start", id: "ng", name: " New Game+ " })).toEqual([
      `journal ${JOURNAL}`,
    ]);
    expect(journal().activePlaythroughId).toBe("ng");
    expect(change({ kind: "start", id: "ng", name: "Again" })).toEqual([]);
    expect(change({ kind: "start", id: "other", name: "  " })).toEqual([]);
    open([...records, session(3, 4, { playthroughId: "ng" })]);
    expect(runs().map((it) => [it.name, it.seconds, it.active])).toEqual([
      ["New Game+", 4 * 3600, true],
      ["", 3 * 3600, false],
    ]);
    expect(list().find((it) => it.id === 3)?.playthroughId).toBe("ng");

    const completedAt = "2026-06-04T12:00:00.000Z";
    change({ kind: "edit", id: "ng", completedAt, completion: "completed" });
    expect(runs()[0]).toMatchObject({
      completedAt,
      completion: "completed",
      active: false,
    });
    expect(runs()[1].active).toBe(true);
    change({ kind: "edit", id: "ng", completedAt: null });
    expect(runs()[0].completedAt).toBeNull();
    expect(journal().playthroughs[0]).not.toHaveProperty("completion");
    change({ kind: "use", id: "ng" });
    expect(runs()[0].active).toBe(true);
    expect(change({ kind: "use", id: "ng" })).toEqual([]);
  });

  it("keep what a newer PlayCounter stores in them", () => {
    open([session(1, 2)]);
    change({ kind: "start", id: "ng", name: "New Game+" });
    journal().playthroughs[0].fromTheFuture = 1;
    journal().defaultPlaythrough = { name: "First", fromTheFuture: 2 };
    open(records);
    change({ kind: "edit", id: "ng", name: "Hard", note: " Only fists. " });
    change({ kind: "edit", id: null, name: "Normal", note: "Easy" });
    expect(journal().playthroughs[0]).toMatchObject({
      name: "Hard",
      note: "Only fists.",
      fromTheFuture: 1,
    });
    expect(journal()).toMatchObject({
      note: "Easy",
      defaultPlaythrough: { name: "Normal", fromTheFuture: 2 },
    });
    expect(change({ kind: "edit", id: "ng", name: "Hard" })).toEqual([]);
    expect(change({ kind: "edit", id: null, name: "" })).toEqual([]);
  });

  it("leave their sessions to the first one when they are deleted", () => {
    open([session(1, 2), session(2, 1, { playthroughId: "ng" })]);
    change({ kind: "start", id: "ng", name: "New Game+" });
    expect(runs().map((it) => it.sessionCount)).toEqual([1, 1]);
    // The PC's session stays as it is.
    expect(change({ kind: "delete", id: "ng" })).toEqual([
      `journal ${JOURNAL}`,
    ]);
    expect(runs().map((it) => [it.id, it.sessionCount, it.active])).toEqual([
      [null, 2, true],
    ]);
    expect(list().every((it) => it.playthroughId === undefined)).toBe(true);
    expect(change({ kind: "delete", id: null })).toEqual([]);
  });

  it("send no note when the account holds none", () => {
    open([session(1, 2)], {
      holds: { ...{ softwareTime: true, computerNames: true }, notes: false },
    });
    expect(
      JSON.parse(
        changePlaythrough(
          GAME,
          JSON.stringify({ kind: "edit", id: null, note: "Secret" }),
          NOW,
        ),
      ),
    ).toEqual([]);
  });

  it("take a session of the iPhone, and give it back", () => {
    open([
      session(1, 2, { origin: "iphone", playthroughLap: 2 }),
      session(2, 1),
    ]);
    change({ kind: "start", id: "ng", name: "New Game+" });
    const move = (id: number, playthroughId: string | null) =>
      apply(changeSession(id, JSON.stringify({ playthroughId })));
    expect(move(1, "ng")).toEqual(["session 1"]);
    expect(runs().map((it) => it.sessionCount)).toEqual([1, 1]);
    expect(move(1, "ng")).toEqual([]);
    move(1, null);
    expect(runs().map((it) => it.sessionCount)).toEqual([0, 2]);
    expect(() => move(2, "ng")).toThrow();
  });
});

describe("a deleted counter", () => {
  const all = () => JSON.parse(counters(GAME, NOW)) as IphoneCounter[];
  const edit = (it: object) =>
    apply(editCounter(GAME, JSON.stringify(it), NOW));

  it("is gone with its counts, and leaves the PC's sessions alone", () => {
    const counts = { deaths: 3, wins: 1 };
    open([
      session(1, 2, { counts }),
      session(2, 1, { origin: "manual", counts }),
      session(3, 1, { origin: "manual", counts }, 73),
    ]);
    edit({ id: "wins", name: "Wins", isNew: true });
    expect(all().map((it) => [it.name, it.total])).toEqual([
      ["Wins", 2],
      ["Deaths", 6],
    ]);
    expect(edit({ id: "deaths", gone: true })).toEqual([
      `journal ${JOURNAL}`,
      "session 2",
    ]);
    expect(all().map((it) => it.name)).toEqual(["Wins"]);
    expect(journal().controllerCounterId).toBeNull();
    expect(list().find((it) => it.id === 1)?.counted).toEqual([
      { id: "wins", name: "Wins", count: 1 },
    ]);
    const kept = records.find((it) => it.key === "3")!.content;
    expect(kept).toMatchObject({ counts });
    expect(edit({ id: "deaths", gone: true })).toEqual([]);
    edit({ id: "wins", gone: true });
    expect(all()).toEqual([]);
  });
});

describe("the order in a tier", () => {
  const row = (tier: string) =>
    (JSON.parse(games(NOW)) as IphoneGame[])
      .filter((it) => it.tier === tier)
      .sort((a, b) => (a.tierPos ?? 99) - (b.tierPos ?? 99))
      .map((it) => [it.key, it.tierPos]);
  const place = (key: string, tier: "S" | "A", before: string | null) =>
    apply(placeInTier(key, tier, before, NOW));

  it("is numbered with the first move, and takes games of other tiers", () => {
    open([
      session(1, 9, {}, 1),
      session(2, 5, {}, 2),
      session(3, 2, {}, 3),
      session(4, 1, {}, 4),
    ]);
    for (const game of [1, 2, 3])
      apply(editGame(`igdb#${game}`, JSON.stringify({ tier: "S" }), NOW));
    place("igdb#3", "S", "igdb#1");
    expect(row("S")).toEqual([
      ["igdb#3", 1],
      ["igdb#1", 2],
      ["igdb#2", 3],
    ]);
    // Between two others only the moved one changes.
    expect(place("igdb#4", "S", "igdb#1")).toEqual(["journal igdb:4004"]);
    expect(row("S").map(([key]) => key)).toEqual([
      "igdb#3",
      "igdb#4",
      "igdb#1",
      "igdb#2",
    ]);
    place("igdb#3", "A", null);
    expect(row("A")).toEqual([["igdb#3", 1]]);
    expect(row("S")).toHaveLength(3);
    expect(place("igdb#3", "A", "igdb#3")).toEqual([]);
  });
});

describe("milestones", () => {
  it("lists what a PC awarded and how far the next one is", () => {
    const award = (id: string, day: number, more = {}): Value => ({
      kind: "milestone",
      key: id,
      content: {
        id,
        kind: `milestone-${id.split(":")[1]}`,
        title: id,
        awardedAt: new Date(NOW - day * 24 * HOUR).toISOString(),
        ...more,
      },
    });
    open([
      session(1, 6),
      session(40, 6),
      award("milestone:total:10", 1),
      award("milestone:game:igdb#72:10", 2, { gameName: "Portal 2" }),
      award("milestone:streak:3", 3),
    ]);
    const { earned, ...now } = JSON.parse(milestones(NOW));
    expect(
      earned.map((it: { category: string; threshold: number }) => [
        it.category,
        it.threshold,
      ]),
    ).toEqual([
      ["total", 10],
      ["game", 10],
    ]);
    expect(earned[1]).toMatchObject({ scope: GAME, gameName: "Portal 2" });
    expect(now).toMatchObject({
      totalHours: 12,
      monthHours: 6,
      month: "2026-06",
    });
    expect(now.steps.total[0]).toBe(10);
  });
});

describe("a journal that lacks its lists", () => {
  it.each([
    { note: "From the PC" },
    { note: "From the PC", playthroughs: null, counters: null },
    { game: { gameId: 4072, igdbId: 72 }, note: "From the PC" },
  ])("keeps no part of the library from loading: %j", (content) => {
    for (const key of [JOURNAL, "igdb:1"]) {
      open([session(1, 2), { kind: "journal", key, content }]);
      expect(JSON.parse(games(NOW))).toHaveLength(1);
      expect(JSON.parse(sessions())).toHaveLength(1);
      expect(JSON.parse(milestones(NOW)).totalHours).toBe(2);
      expect(runs()).toHaveLength(1);
      expect(JSON.parse(counters(GAME, NOW))).toHaveLength(1);
      change({ id: "run", kind: "start", name: "Again" });
      expect(runs().map((it) => it.id)).toEqual(["run", null]);
      expect(apply(placeInTier(GAME, "S", null, NOW))).toHaveLength(1);
    }
  });
});
