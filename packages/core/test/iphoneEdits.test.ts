import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  addSession,
  changeSession,
  counters,
  deleteSession,
  deleteShelf,
  editCounter,
  editGame,
  editSession,
  games,
  history,
  load,
  merge,
  orderShelves,
  readPull,
  readPush,
  renameShelf,
  sessions,
  shelves,
  withoutNotes,
  type CounterChange,
  type GamePatch,
  type IphoneCounter,
  type IphoneGame,
  type IphoneShelf,
} from "../src/iphone";

type Value = { kind: string; key: string; content: unknown };
const NOW = Date.parse("2026-06-05T12:00:00.000Z");
const AT = "2026-06-05T12:00:00.000Z";
const ELDEN = "igdb#119133";

const fixture = () =>
  JSON.parse(
    readFileSync(
      fileURLToPath(
        new URL("../fixtures/library.records.json", import.meta.url),
      ),
      "utf8",
    ),
  ) as Value[];

const open = (records: Value[], options = {}) =>
  load(JSON.stringify(records), JSON.stringify(options));
const edit = (key: string, patch: GamePatch) =>
  (
    JSON.parse(editGame(key, JSON.stringify(patch), NOW)) as {
      kind: string;
      key: string;
      content: string;
    }[]
  ).map((it) => ({ ...it, content: JSON.parse(it.content) }));
/** The records with the edited ones in place, loaded again. */
const apply = (records: Value[], edits: Value[]) => {
  const same = (a: Value, b: Value) => a.kind === b.kind && a.key === b.key;
  open([
    ...records.filter((it) => !edits.some((edited) => same(it, edited))),
    ...edits,
  ]);
};
const game = (key: string) =>
  (JSON.parse(games(NOW)) as IphoneGame[]).find((it) => it.key === key)!;
const contentOf = (records: Value[], kind: string, key: string) =>
  records.find((it) => it.kind === kind && it.key === key)!.content as Record<
    string,
    unknown
  >;

describe("editGame", () => {
  it("reuses a batch lookup only for the current library", () => {
    open(fixture());
    expect(edit(ELDEN, { status: "finished" })).toHaveLength(1);
    expect(edit("igdb#113112", { tier: "B" })).toHaveLength(1);
    open([]);
    expect(() => edit(ELDEN, { status: "finished" })).toThrow();
  });

  it("rejects a vanished destination without losing other changes", () => {
    open(fixture());
    expect(() =>
      edit(ELDEN, { favorite: true, shelfChanges: { gone: true } }),
    ).toThrow();
    expect(edit(ELDEN, { shelfChanges: { gone: false } })).toEqual([]);
  });

  it("preserves shelf changes from the PC while the sheet was open", () => {
    const records = fixture();
    records.push({
      kind: "shelf",
      key: "pc",
      content: { id: "pc", name: "Added on PC" },
    });
    contentOf(records, "journal", ELDEN).shelfIds = ["shelf-souls", "pc"];
    open(records);
    const edits = edit(ELDEN, { shelfChanges: { "shelf-souls": false } });
    expect(edits[0].content.shelfIds).toEqual(["pc"]);
    apply(records, edits);
    expect(edit(ELDEN, { shelfChanges: { "shelf-souls": false } })).toEqual([]);
  });

  it("changes the named fields and keeps the rest, unknown ones too", () => {
    const records = fixture();
    open(records);
    const edits = edit(ELDEN, { status: "finished", tier: "A" });
    expect(edits).toEqual([
      {
        kind: "journal",
        key: ELDEN,
        content: {
          ...contentOf(records, "journal", ELDEN),
          status: "finished",
          statusAt: AT,
          tier: "A",
          tierAt: AT,
        },
      },
    ]);
    apply(records, edits);
    expect(game(ELDEN)).toMatchObject({ status: "finished", tier: "A" });
  });

  it("takes the date away with the status and the tier", () => {
    open(fixture());
    const [{ content }] = edit("igdb#113112", { status: null, tier: null });
    expect(content.status).toBeNull();
    for (const field of ["statusAt", "tier", "tierAt"])
      expect(content).not.toHaveProperty(field);
  });

  // docs/tier-list-plan.md: a new tier drops the place in the old one.
  it("takes the place in the tier away with a new tier, and keeps it otherwise", () => {
    const records = fixture().map((it) =>
      it.kind === "journal" && it.key === ELDEN
        ? {
            ...it,
            content: {
              ...(it.content as object),
              tier: "S",
              tierAt: AT,
              tierPos: 2,
            },
          }
        : it,
    );
    open(records);
    expect(edit(ELDEN, { status: "finished" })[0].content).toMatchObject({
      tier: "S",
      tierPos: 2,
    });
    const [{ content }] = edit(ELDEN, { tier: "A" });
    expect(content.tier).toBe("A");
    expect(content).not.toHaveProperty("tierPos");
  });

  it("changes nothing when nothing differs", () => {
    open(fixture());
    expect(
      edit(ELDEN, {
        status: "playing",
        favorite: true,
        tier: null,
        note: " Beat Margit on the 12th try ",
        shelfIds: ["shelf-souls", "no-such-shelf"],
      }),
    ).toEqual([]);
  });

  it("makes a journal for a game without one, under the PC's key", () => {
    const records = fixture();
    open(records);
    const edits = edit("community:1003", { favorite: true });
    expect(edits).toMatchObject([
      {
        key: "community:1003",
        content: {
          game: { gameId: 1003, source: "community" },
          favorite: true,
          status: null,
          note: "",
          shelfIds: [],
          playthroughs: [],
        },
      },
    ]);
    apply(records, edits);
    expect(game("community:1003").favorite).toBe(true);
  });

  it("keeps the change when a PC made the first journal meanwhile", () => {
    open(fixture());
    const [first] = JSON.parse(
      editGame("community:1003", '{"favorite":true}', NOW),
    );
    const theirs = {
      ...JSON.parse(first.base),
      status: "playing",
      note: "From the PC",
    };
    expect(
      JSON.parse(merge(first.base, JSON.stringify(theirs), first.content)),
    ).toEqual({ ...theirs, favorite: true });
  });

  it("changes every journal of a game that has several", () => {
    const records = fixture();
    records.push({
      kind: "journal",
      key: "igdb:1001",
      content: {
        game: { gameId: 1001, source: "igdb", igdbId: 119133 },
        note: "Second note",
        favorite: true,
        status: null,
        shelfIds: [],
        activePlaythroughId: null,
        playthroughs: [],
      },
    });
    open(records);
    expect(game(ELDEN).note).toContain("Second note");
    const edits = edit(ELDEN, {
      favorite: false,
      note: "One note",
      shelfIds: [],
    });
    expect(edits.map((it) => it.key).sort()).toEqual([ELDEN, "igdb:1001"]);
    apply(records, edits);
    expect(game(ELDEN)).toMatchObject({
      favorite: false,
      note: "One note",
      shelfIds: [],
    });
  });

  it("sends no note when the account holds none", () => {
    open(fixture(), { holds: { notes: false, softwareTime: false } });
    expect(() => edit(ELDEN, { note: "x" })).toThrow("holds no notes");
    const [{ content }] = edit(ELDEN, { favorite: false });
    expect(content).not.toHaveProperty("note");
    expect(content.fromTheFuture).toEqual({ keep: true });
    const [hades] = edit("igdb#113112", { favorite: true });
    expect(JSON.stringify(hades)).not.toContain("Schwer!");
  });

  it("takes the notes out of a change that waited", () => {
    const journal = contentOf(fixture(), "journal", "igdb#113112");
    const text = withoutNotes("journal", JSON.stringify(journal));
    expect(text).not.toContain("Schwer!");
    expect(JSON.parse(text)).toMatchObject({ tier: "S" });
    expect(withoutNotes("shelf", '{"id":"a"}')).toBe('{"id":"a"}');
  });

  it("refuses a game that is not there", () => {
    open(fixture());
    expect(() => edit("igdb#1", { favorite: true })).toThrow("no such game");
  });
});

describe("editSession", () => {
  it("changes the note and nothing else", () => {
    const records = fixture();
    open(records);
    const before = contentOf(records, "session", "5");
    const [written] = JSON.parse(editSession(5, " Frühling "));
    expect(written).toMatchObject({ kind: "session", key: "5" });
    expect(JSON.parse(written.content)).toEqual({
      ...before,
      note: "Frühling",
    });
    const [cleared] = JSON.parse(editSession(7, ""));
    expect(JSON.parse(cleared.content)).not.toHaveProperty("note");
    expect(editSession(5, "")).toBe("[]");
  });

  it("finds the sessions the list shows", () => {
    open(fixture());
    for (const { id } of JSON.parse(sessions()) as { id: number }[])
      expect(() => editSession(id, "x")).not.toThrow();
  });
});

describe("a session typed in on the iPhone", () => {
  const HOUR = 3_600_000;
  const typed = {
    token: "a",
    startMs: NOW - 3 * HOUR,
    endMs: NOW - HOUR,
    note: " On the PS5 ",
    counts: { deaths: 4, none: 0 },
  };
  const add = (patch = {}) =>
    (
      JSON.parse(
        addSession(ELDEN, JSON.stringify({ ...typed, ...patch }), NOW),
      ) as Value[]
    ).map((it) => ({ ...it, content: JSON.parse(it.content as string) }));
  const list = () =>
    JSON.parse(sessions()) as {
      id: number;
      gameKey: string;
      seconds: number;
      dayOnly?: boolean;
    }[];

  it("counts for its game like one logged on a PC", () => {
    const records = fixture();
    open(records);
    const before = game(ELDEN);
    const [added] = add();
    expect(added).toMatchObject({
      kind: "session",
      key: String(added.content.id),
      content: {
        origin: "manual",
        igdbId: 119133,
        exeName: "",
        startedAt: new Date(typed.startMs).toISOString(),
        endedAt: new Date(typed.endMs).toISOString(),
        durationSeconds: 7200,
        note: "On the PS5",
        counts: { deaths: 4 },
      },
    });
    expect(added.content).not.toHaveProperty("pc");
    apply(records, [added]);
    expect(game(ELDEN).totalSeconds).toBe(before.totalSeconds + 7200);
    expect(game(ELDEN).sessionCount).toBe(before.sessionCount + 1);
    expect(list().find((it) => it.id === added.content.id)?.gameKey).toBe(
      ELDEN,
    );
    // Sent again, it is the same one.
    expect(add()).toEqual([]);
  });

  it("needs a minute, and an end that has been", () => {
    open(fixture());
    expect(add({ startMs: typed.endMs - 59_000 })).toEqual([]);
    expect(add({ endMs: NOW + HOUR })).toEqual([]);
    expect(add({ endMs: null })).toEqual([]);
    expect(add({ seconds: 59 })).toEqual([]);
  });

  it("does not count its pauses", () => {
    open(fixture());
    const [{ content }] = add({ seconds: 5400.4 });
    expect(content).toMatchObject({
      endedAt: new Date(typed.endMs).toISOString(),
      durationSeconds: 5400,
    });
    expect(add({ seconds: 9000 })[0].content.durationSeconds).toBe(7200);
  });

  it("has no note when the account holds none", () => {
    open(fixture(), { holds: { notes: false, softwareTime: true } });
    expect(add()[0].content).not.toHaveProperty("note");
  });

  it("belongs to the playthrough the player is in when it was timed", () => {
    const records = fixture();
    const journal = records.find(
      (it) => it.kind === "journal" && it.key === ELDEN,
    )!.content as Record<string, unknown>;
    journal.playthroughs = [
      { id: "ng", name: "NG+", note: "", createdAt: AT, status: null },
    ];
    journal.activePlaythroughId = "ng";
    open(records);
    expect(add({ timed: true })[0].content.playthroughId).toBe("ng");
    expect(add()[0].content).not.toHaveProperty("playthroughId");
  });

  it("can get other times and counts, and go", () => {
    const records = fixture();
    open(records);
    const [added] = add();
    const stored = { ...added, content: { ...added.content, newField: 1 } };
    apply(records, [stored]);
    const id = added.content.id as number;
    const change = (patch: object) =>
      (JSON.parse(changeSession(id, JSON.stringify(patch))) as Value[]).map(
        (it) => JSON.parse(it.content as string),
      );
    const times = { startMs: NOW - 2 * HOUR, endMs: NOW - HOUR };
    expect(change(times)[0]).toEqual({
      ...stored.content,
      startedAt: new Date(times.startMs).toISOString(),
      durationSeconds: 3600,
    });
    expect(change({ counts: { deaths: 0, wins: 2 } })[0]).toEqual({
      ...stored.content,
      counts: { wins: 2 },
    });
    expect(change({ counts: { deaths: 4 } })).toEqual([]);
    expect(change({ ...times, note: " At last " })[0]).toMatchObject({
      note: "At last",
      durationSeconds: 3600,
    });
    expect(change({ note: "" })[0]).not.toHaveProperty("note");
    // Its breaks stay out of it.
    expect(change({ ...times, seconds: 1800 })[0]).toMatchObject({
      durationSeconds: 1800,
    });
    expect(change({ ...times, seconds: 30 })).toEqual([]);
    expect(change({ ...times, endMs: times.startMs })).toEqual([]);
    expect(change({})).toEqual([]);
    expect(JSON.parse(deleteSession(id))).toEqual([
      { kind: "session", key: String(id), content: null },
    ]);
  });

  it("knows its time of day once the player set it", () => {
    const records = fixture();
    open(records);
    const [added] = add();
    const content = { ...added.content, origin: "iphone", dayOnly: true };
    apply(records, [{ ...added, content }]);
    const id = added.content.id as number;
    const change = (patch: object) =>
      JSON.parse(
        JSON.parse(changeSession(id, JSON.stringify(patch)))[0].content,
      );
    const times = { startMs: NOW - 2 * HOUR, endMs: NOW - HOUR };
    expect(change(times)).not.toHaveProperty("dayOnly");
    expect(change({ ...times, dayOnly: true }).dayOnly).toBe(true);
  });

  it("is the only kind that changes here: a PC's own can only go", () => {
    open(fixture());
    expect(() => changeSession(5, "{}")).toThrow();
    expect(JSON.parse(deleteSession(5))).toEqual([
      { kind: "session", key: "5", content: null },
    ]);
    expect(deleteSession(123456)).toBe("[]");
  });
});

describe("a shelf that hides its games", () => {
  it("takes them out of all games and out of the history's figures", () => {
    const records = fixture();
    const shown = () =>
      JSON.parse(history(NOW, NOW - 14 * 86_400_000, NOW)).summary.sessionCount;
    open(records);
    const before = shown();
    expect(game(ELDEN).hidden).toBe(false);
    records.find((it) => it.kind === "shelf")!.content = {
      id: "shelf-souls",
      name: "Soulslikes",
      hiddenIn: ["all", "history"],
    };
    open(records);
    expect(game(ELDEN).hidden).toBe(true);
    const ofElden = (
      JSON.parse(sessions()) as { gameKey: string; hidden: boolean }[]
    ).filter((it) => it.hidden);
    expect(ofElden.map((it) => it.gameKey)).toEqual([ELDEN, ELDEN]);
    expect(shown()).toBe(before - 2);
  });
});

describe("the player's shelves", () => {
  const three = () => [
    ...fixture().filter((it) => it.kind !== "shelf" && it.kind !== "order"),
    ...["shelf-souls", "b", "c"].map((id) => ({
      kind: "shelf",
      key: id,
      content: { id, name: id, later: true, ...(id === "b" ? HIDES : {}) },
    })),
  ];
  const HIDES = { hiddenIn: ["all"] };
  const list = () => JSON.parse(shelves()) as IphoneShelf[];
  const ids = () => list().map((it) => it.id);
  const read = (json: string) =>
    (
      JSON.parse(json) as {
        kind: string;
        key: string;
        content: string | null;
      }[]
    ).map((it) => ({
      ...it,
      content: it.content === null ? null : JSON.parse(it.content),
    }));

  it("say which ones hide their games", () => {
    open(three());
    expect(list().map((it) => it.hides)).toEqual([false, true, false]);
  });

  it("get a new name and keep the rest, unknown fields too", () => {
    const records = three();
    open(records);
    const edits = read(renameShelf("b", "  Later  "));
    expect(edits).toEqual([
      {
        kind: "shelf",
        key: "b",
        content: { id: "b", name: "Later", later: true, hiddenIn: ["all"] },
      },
    ]);
    apply(records, edits);
    expect(list().find((it) => it.id === "b")).toMatchObject({
      name: "Later",
      hides: true,
    });
    for (const [id, name] of [
      ["b", " "],
      ["b", "Later"],
      ["gone", "Later"],
    ]) {
      expect(renameShelf(id, name)).toBe("[]");
    }
  });

  it("move, and one that was left out stays in its place", () => {
    const records = three();
    open(records);
    const edits = read(
      orderShelves(JSON.stringify(["c", "gone", "shelf-souls"])),
    );
    expect(edits).toEqual([
      { kind: "order", key: "shelf", content: ["c", "b", "shelf-souls"] },
    ]);
    apply(records, edits);
    expect(ids()).toEqual(["c", "b", "shelf-souls"]);
    expect(orderShelves(JSON.stringify(["c", "shelf-souls"]))).toBe("[]");
    expect(orderShelves("[]")).toBe("[]");
  });

  it("go without their games", () => {
    const records = three();
    open(records);
    const before = game(ELDEN);
    expect(before.shelfIds).toContain("shelf-souls");
    const edits = read(deleteShelf("shelf-souls"));
    expect(edits.at(-1)).toEqual({
      kind: "shelf",
      key: "shelf-souls",
      content: null,
    });
    apply(
      records.filter((it) => it.key !== "shelf-souls"),
      edits.filter((it) => it.content !== null),
    );
    expect(ids()).toEqual(["b", "c"]);
    expect(game(ELDEN)).toEqual({
      ...before,
      shelfIds: before.shelfIds.filter((id) => id !== "shelf-souls"),
    });
    expect(deleteShelf("shelf-souls")).toBe("[]");
  });
});

describe("shelves that fill themselves", () => {
  const filled = (filters: object, more: Value[] = []) => {
    const records = [
      ...fixture(),
      {
        kind: "shelf",
        key: "auto",
        content: { id: "auto", name: "A", filters },
      },
      ...more,
    ];
    open(records);
    return (JSON.parse(games(NOW)) as IphoneGame[])
      .filter((it) => it.filledShelfIds.includes("auto"))
      .map((it) => it.name)
      .sort();
  };

  it("show the games their filters fit", () => {
    expect(filled({ status: "finished" })).toEqual(["Hades"]);
    expect(filled({ source: "steam", tier: "S" })).toEqual(["Hades"]);
    expect(filled({ played: "unplayed" })).toEqual(["Grand Theft Auto V"]);
    expect(
      (JSON.parse(shelves()) as { id: string }[]).find(
        (it) => it.id === "auto",
      ),
    ).toEqual({
      id: "auto",
      name: "A",
      fills: true,
      needsPc: false,
      forHiding: false,
      hides: false,
    });
  });

  it("leave out what another shelf hides", () => {
    const hide = {
      kind: "shelf",
      key: "hide",
      content: { id: "hide", name: "H", hiddenIn: ["all"] },
    };
    expect(filled({ favorite: true }, [hide])).toEqual(["Elden Ring"]);
    const records = fixture();
    (contentOf(records, "journal", ELDEN).shelfIds as string[]).push("hide");
    open([
      ...records,
      hide,
      {
        kind: "shelf",
        key: "auto",
        content: { id: "auto", name: "A", filters: { favorite: true } },
      },
    ]);
    expect(game(ELDEN).filledShelfIds).toEqual([]);
  });

  it("say when they need a PC to be worked out", () => {
    expect(filled({ installed: false })).toEqual([]);
    expect(JSON.parse(shelves()).at(-1)).toMatchObject({
      needsPc: true,
      forHiding: false,
      hides: false,
    });
  });
});

describe("counters", () => {
  const ASTRO = "igdb#28540";
  const list = (key: string) =>
    JSON.parse(counters(key, NOW)) as IphoneCounter[];
  const change = (key: string, it: CounterChange) =>
    (
      JSON.parse(editCounter(key, JSON.stringify(it), NOW)) as {
        kind: string;
        key: string;
        content: string;
      }[]
    ).map((record) => ({ ...record, content: JSON.parse(record.content) }));

  it("start with Deaths and add up the sessions", () => {
    open(fixture());
    expect(list(ASTRO)).toEqual([
      { id: "deaths", name: "Deaths", shown: true, total: 12, best: 12 },
    ]);
    expect(
      JSON.parse(sessions()).find((it: { id: number }) => it.id === 7).counted,
    ).toEqual([{ id: "deaths", name: "Deaths", count: 12 }]);
  });

  it("can be added, renamed and hidden", () => {
    const records = fixture();
    open(records);
    let edits = change(ASTRO, { id: "bots", name: " Bots ", isNew: true });
    expect(edits[0].content.counters).toEqual([
      { id: "deaths", shown: true, createdAt: "1970-01-01T00:00:00.000Z" },
      { id: "bots", name: "Bots", shown: true, createdAt: AT },
    ]);
    apply(records, edits);
    edits = change(ASTRO, { id: "bots", name: "Found bots" });
    apply(records, edits);
    edits = change(ASTRO, { id: "deaths", shown: false });
    apply(records, edits);
    expect(list(ASTRO)).toEqual([
      { id: "bots", name: "Found bots", shown: true, total: 0, best: 0 },
      { id: "deaths", name: "Deaths", shown: false, total: 12, best: 12 },
    ]);
  });

  it("refuse an empty name, one that is taken, and an unknown counter", () => {
    open(fixture());
    expect(change(ASTRO, { id: "x", name: "  ", isNew: true })).toEqual([]);
    expect(change(ASTRO, { id: "x", name: "deaths", isNew: true })).toEqual([]);
    expect(change(ASTRO, { id: "x", isNew: true })).toEqual([]);
    expect(change(ASTRO, { id: "x", shown: false })).toEqual([]);
    expect(change(ASTRO, { id: "deaths", shown: true })).toEqual([]);
  });

  it("keep what a newer PlayCounter wrote into them", () => {
    const records = fixture();
    contentOf(records, "journal", ELDEN).counters = [
      { id: "wins", name: "Wins", shown: true, createdAt: AT, color: "red" },
    ];
    open(records);
    const [{ content }] = change(ELDEN, { id: "wins", shown: false });
    expect(content.counters).toEqual([
      { id: "wins", name: "Wins", shown: false, createdAt: AT, color: "red" },
    ]);
    expect(content.fromTheFuture).toEqual({ keep: true });
  });
});

describe("the server's answers", () => {
  it("keep each content as text", () => {
    expect(
      JSON.parse(
        readPull(
          '{"records":[{"kind":"journal","key":"a","version":3,"deleted":false,"content":{"x":0.1,"später":[null]}},{"kind":"journal","key":"b","version":4,"deleted":true}],"version":4,"hasMore":false,"holds":null}',
        ),
      ),
    ).toEqual({
      records: [
        {
          kind: "journal",
          key: "a",
          version: 3,
          content: '{"x":0.1,"später":[null]}',
        },
        { kind: "journal", key: "b", version: 4, content: null },
      ],
      version: 4,
      hasMore: false,
      holds: null,
    });
    expect(
      JSON.parse(
        readPush(
          '{"results":[{"kind":"journal","key":"a","version":5},{"kind":"journal","key":"b","conflict":{"kind":"journal","key":"b","version":9,"deleted":false,"content":{"y":1}}}],"version":9,"holds":null}',
        ),
      ).results,
    ).toEqual([
      { kind: "journal", key: "a", version: 5 },
      {
        kind: "journal",
        key: "b",
        conflict: { kind: "journal", key: "b", version: 9, content: '{"y":1}' },
      },
    ]);
  });
});
