import type {
  AccountRecord,
  AccountRecordChange,
  AccountRecordPushResult,
} from "@playcounter/shared";
import { describe, expect, it } from "vitest";
import {
  applyResults,
  batches,
  nextCursor,
  planChanges,
  type Confirmed,
  type LocalRecord,
} from "@playcounter/core/account/changes";
import { contentHash } from "@playcounter/core/account/hash";

// Written from docs/accounts-plan.md: only changes travel; the server only
// takes a change made on top of the version it has; a session an earlier
// version folded into totals is not a delete; totals folded before go to the
// account once; a PC never deletes what it does not know.

type Value = { kind: string; key: string; content: unknown };
const id = (value: { kind: string; key: string }) =>
  `${value.kind} ${value.key}`;

function local(values: Value[]): Map<string, LocalRecord> {
  return new Map(
    values.map((value) => {
      const startedAt =
        value.kind === "session"
          ? Date.parse((value.content as { startedAt: string }).startedAt)
          : undefined;
      return [
        id(value),
        {
          kind: value.kind,
          key: value.key,
          hash: contentHash(value.content),
          content: () => value.content,
          ...(startedAt === undefined ? {} : { at: startedAt }),
        },
      ];
    }),
  );
}

/** The server's part of rule 2, as small as it gets. */
function fakeAccount() {
  const records = new Map<string, AccountRecord>();
  let version = 0;
  return {
    records,
    get version() {
      return version;
    },
    push(changes: AccountRecordChange[]): AccountRecordPushResult[] {
      return changes.map((change) => {
        const { kind, key } = change;
        const stored = records.get(id(change));
        if ((stored?.version ?? 0) !== change.baseVersion) {
          return {
            kind,
            key,
            conflict: stored ?? { kind, key, version: 0, deleted: true },
          };
        }
        version += 1;
        records.set(
          id(change),
          "deleted" in change
            ? { kind, key, version, deleted: true }
            : { kind, key, version, deleted: false, content: change.content },
        );
        return { kind, key, version };
      });
    },
  };
}

type PlanOptions = {
  heldBack?: string[];
  /** The first plan after PlayCounter loaded its data. */
  afterStart?: boolean;
  /** A library of an earlier version, with totals of sessions it folded. */
  hasTotals?: boolean;
};

/** A PC: what the account has as far as this PC knows, and one sync run. */
function pc(account = fakeAccount()) {
  const confirmed = new Map<string, Confirmed>();
  return {
    account,
    confirmed,
    plan: (values: Value[], options: PlanOptions = {}) =>
      planChanges({
        local: local(values),
        heldBack: new Set(options.heldBack ?? []),
        confirmed,
        missingSessions: { hasTotals: options.hasTotals ?? false },
        afterStart: options.afterStart,
      }),
    /** Plans, sends and notes the answer. Returns what was sent. */
    sync(values: Value[], options: PlanOptions = {}) {
      const plan = this.plan(values, options);
      for (const [key, value] of plan.settle) confirmed.set(key, value);
      const sent = plan.changes.map((planned) => planned.change);
      const results = account.push(sent);
      applyResults(confirmed, plan.changes, results);
      return { sent, results, plan };
    },
  };
}

const session = (key: string, startedAt: string, minutes = 30) => ({
  kind: "session",
  key,
  content: {
    id: Number(key),
    gameName: "Hades",
    startedAt,
    durationSeconds: minutes * 60,
  },
});
const theme = (value: string) => ({
  kind: "setting",
  key: "theme",
  content: value,
});
const journal = (content: object) => ({
  kind: "journal",
  key: "igdb:113112",
  content,
});
const shelf = (key: string, name: string) => ({
  kind: "shelf",
  key,
  content: { id: key, name },
});

describe("only changes travel", () => {
  it("sends everything of a PC whose account knows nothing yet", () => {
    const desktop = pc();
    const { sent } = desktop.sync([
      session("1", "2026-11-20T10:00:00.000Z"),
      theme("dark"),
      journal({ tier: "S" }),
    ]);
    expect(sent).toEqual([
      {
        kind: "session",
        key: "1",
        baseVersion: 0,
        content: session("1", "2026-11-20T10:00:00.000Z").content,
      },
      { kind: "setting", key: "theme", baseVersion: 0, content: "dark" },
      {
        kind: "journal",
        key: "igdb:113112",
        baseVersion: 0,
        content: { tier: "S" },
      },
    ]);
  });

  it("sends nothing when nothing changed", () => {
    const desktop = pc();
    const data = [session("1", "2026-11-20T10:00:00.000Z"), theme("dark")];
    desktop.sync(data);
    expect(desktop.sync(data).sent).toEqual([]);
  });

  it("sends only the new session after a game was played", () => {
    const desktop = pc();
    const before = [session("1", "2026-11-20T10:00:00.000Z"), theme("dark")];
    desktop.sync(before);
    const played = session("2", "2026-11-21T20:00:00.000Z", 45);
    expect(desktop.sync([...before, played]).sent).toEqual([
      { kind: "session", key: "2", baseVersion: 0, content: played.content },
    ]);
  });

  it("sends a changed record on top of the version the account has", () => {
    const desktop = pc();
    desktop.sync([theme("dark"), journal({ tier: "A", note: "" })]);
    expect(
      desktop.sync([theme("dark"), journal({ tier: "S", note: "" })]).sent,
    ).toEqual([
      {
        kind: "journal",
        key: "igdb:113112",
        baseVersion: 2,
        content: { tier: "S", note: "" },
      },
    ]);
    expect(
      desktop.sync([theme("dark"), journal({ tier: "S", note: "Bow" })]).sent[0]
        .baseVersion,
    ).toBe(3);
  });

  it("does not take the same content in another order of its fields for a change", () => {
    const desktop = pc();
    desktop.sync([journal({ tier: "S", note: "Bow" })]);
    expect(desktop.sync([journal({ note: "Bow", tier: "S" })]).sent).toEqual(
      [],
    );
  });

  it("sends a delete for a record that is gone on this PC", () => {
    const desktop = pc();
    desktop.sync([shelf("s1", "Backlog"), shelf("s2", "Roguelikes")]);
    expect(desktop.sync([shelf("s2", "Roguelikes")]).sent).toEqual([
      { kind: "shelf", key: "s1", baseVersion: 1, deleted: true },
    ]);
    expect(desktop.sync([shelf("s2", "Roguelikes")]).sent).toEqual([]);
  });

  it("sends a record that comes back after its delete on top of the delete", () => {
    const desktop = pc();
    desktop.sync([shelf("s1", "Backlog")]);
    desktop.sync([]);
    const { sent, results } = desktop.sync([shelf("s1", "Backlog again")]);
    expect(sent).toEqual([
      {
        kind: "shelf",
        key: "s1",
        baseVersion: 2,
        content: { id: "s1", name: "Backlog again" },
      },
    ]);
    expect(results).toEqual([{ kind: "shelf", key: "s1", version: 3 }]);
  });
});

// A library that notes what is removed: removedSessions.test.ts.
describe("a library of an earlier version, which kept the newest 2,500 sessions", () => {
  // Three stand in for 2,500.
  const day = (n: number) =>
    `2026-11-${String(n).padStart(2, "0")}T10:00:00.000Z`;

  it("does not send a delete for the oldest session when a new one pushed it into the totals", () => {
    const desktop = pc();
    desktop.sync([
      session("1", day(1)),
      session("2", day(2)),
      session("3", day(3)),
    ]);

    const { sent } = desktop.sync(
      [session("2", day(2)), session("3", day(3)), session("4", day(4))],
      { hasTotals: true },
    );
    expect(sent).toEqual([
      {
        kind: "session",
        key: "4",
        baseVersion: 0,
        content: session("4", day(4)).content,
      },
    ]);
    expect(desktop.account.records.get("session 1")).toMatchObject({
      deleted: false,
    });
    // And never later either.
    expect(
      desktop.sync([
        session("2", day(2)),
        session("3", day(3)),
        session("4", day(4)),
      ]).sent,
    ).toEqual([]);
  });

  it("sends a delete for a session removed from inside the list", () => {
    const desktop = pc();
    desktop.sync([
      session("1", day(1)),
      session("2", day(2)),
      session("3", day(3)),
    ]);
    // The player deletes session 2 and plays again.
    const { sent } = desktop.sync(
      [session("1", day(1)), session("3", day(3)), session("4", day(4))],
      { hasTotals: true },
    );
    expect(sent).toEqual([
      {
        kind: "session",
        key: "4",
        baseVersion: 0,
        content: session("4", day(4)).content,
      },
      { kind: "session", key: "2", baseVersion: 2, deleted: true },
    ]);
  });

  it("sends a delete for any session removed while there are no totals", () => {
    const desktop = pc();
    desktop.sync([session("1", day(1)), session("2", day(2))]);
    expect(desktop.sync([session("2", day(2))]).sent).toEqual([
      { kind: "session", key: "1", baseVersion: 1, deleted: true },
    ]);
  });

  it("does not send deletes when several old sessions went into the totals at once", () => {
    const desktop = pc();
    desktop.sync([
      session("1", day(1)),
      session("2", day(2)),
      session("3", day(3)),
    ]);
    const { sent } = desktop.sync(
      [session("3", day(3)), session("4", day(4)), session("5", day(5))],
      { hasTotals: true },
    );
    expect(sent.map((change) => change.key)).toEqual(["4", "5"]);
  });
});

describe("totals folded before the account existed", () => {
  const folded = (seconds: number) => ({
    kind: "folded",
    key: "11111111-1111-4111-8111-111111111111",
    content: { archivedSeconds: seconds },
  });

  it("go to the account once and are never sent again, however much this PC folds later", () => {
    const desktop = pc();
    expect(desktop.sync([folded(7200)]).sent).toHaveLength(1);
    expect(desktop.sync([folded(9000)]).sent).toEqual([]);
    expect(desktop.sync([]).sent).toEqual([]);
    expect(
      desktop.account.records.get(
        "folded 11111111-1111-4111-8111-111111111111",
      ),
    ).toMatchObject({ content: { archivedSeconds: 7200 } });
  });
});

describe("a PC never removes from the account what it does not know or only keeps to itself", () => {
  it("leaves a record of a kind this version does not know", () => {
    const desktop = pc();
    desktop.confirmed.set("hologram 1", { version: 4, hash: "x", here: true });
    desktop.confirmed.set("value somethingNew", {
      version: 5,
      hash: "y",
      here: true,
    });
    expect(
      desktop.plan([theme("dark")]).changes.map((planned) => planned.change),
    ).toEqual([
      { kind: "setting", key: "theme", baseVersion: 0, content: "dark" },
    ]);
  });

  it("leaves the account's record alone when this PC ignores the app", () => {
    const file = {
      kind: "file",
      key: "hades.exe",
      content: { exeName: "Hades.exe", state: "matched" },
    };
    const desktop = pc();
    desktop.sync([file]);
    const { sent } = desktop.sync([], { heldBack: ["file hades.exe"] });
    expect(sent).toEqual([]);
    expect(desktop.account.records.get("file hades.exe")).toMatchObject({
      deleted: false,
    });
  });

  it("does not put this PC's view over the account's when the app is no longer ignored here", () => {
    const desktop = pc();
    desktop.sync([
      {
        kind: "file",
        key: "hades.exe",
        content: { exeName: "Hades.exe", state: "matched" },
      },
    ]);
    desktop.sync([], { heldBack: ["file hades.exe"] });

    const again = desktop.sync([
      {
        kind: "file",
        key: "hades.exe",
        content: { exeName: "Hades.exe", state: "unmatched" },
      },
    ]);
    expect(again.sent).toEqual([]);
    expect(again.plan.behind).toBe(1);
    expect(desktop.account.records.get("file hades.exe")).toMatchObject({
      content: { state: "matched" },
    });
  });

  it("does not empty the account when this PC's data is gone", () => {
    const desktop = pc();
    const sessions = Array.from({ length: 30 }, (_unused, index) =>
      session(
        String(index + 1),
        `2026-10-${String(index + 1).padStart(2, "0")}T10:00:00.000Z`,
      ),
    );
    desktop.sync([...sessions, theme("dark")]);

    const { sent, plan } = desktop.sync([theme("dark")]);
    expect(plan.suspicious).toBe(true);
    expect(sent).toEqual([]);
    expect(desktop.account.records.get("session 1")).toMatchObject({
      deleted: false,
    });
  });

  it("still sends many deletes at once when most of the account stays, like forgetting one launcher's imports", () => {
    const desktop = pc();
    const imports = Array.from({ length: 40 }, (_unused, index) => ({
      kind: "import",
      key: `steam:${index}`,
      content: { name: `Game ${index}` },
    }));
    const sessions = Array.from({ length: 60 }, (_unused, index) =>
      session(
        String(index + 1),
        `2026-10-01T${String(index % 24).padStart(2, "0")}:00:00.000Z`,
      ),
    );
    desktop.sync([...imports, ...sessions]);
    const { sent, plan } = desktop.sync(sessions);
    expect(plan.suspicious).toBe(false);
    expect(sent).toHaveLength(40);
    expect(sent.every((change) => "deleted" in change)).toBe(true);
  });
});

// docs/account-merge-plan.md, B2: "more than 20 records of one kind and at
// least half of that kind gone at once stops the sync". Checked on the first
// plan after a start: what is missing then was lost while PlayCounter loaded
// its data. What goes while it runs is the player's doing, like forgetting
// the one launcher (the test above).
describe("after a start, one kind of data that is gone", () => {
  const sessions = (count: number) =>
    Array.from({ length: count }, (_unused, index) =>
      session(
        String(index + 1),
        new Date(Date.UTC(2026, 9, 1, index)).toISOString(),
      ),
    );
  const imports = (count: number) =>
    Array.from({ length: count }, (_unused, index) => ({
      kind: "import",
      key: `steam:${index}`,
      content: { name: `Game ${index}` },
    }));

  it("stops the sync when this PC lost its sessions and kept everything else", () => {
    const desktop = pc();
    desktop.sync([...sessions(60), ...imports(140)]);

    const { sent, plan } = desktop.sync(imports(140), { afterStart: true });
    expect(plan.suspicious).toBe(true);
    expect(sent).toEqual([]);
    expect(desktop.account.records.get("session 1")).toMatchObject({
      deleted: false,
    });
  });

  it("stops at half of a kind", () => {
    const desktop = pc();
    desktop.sync([...sessions(60), ...imports(140)]);

    const { sent, plan } = desktop.sync(
      [...sessions(60).slice(30), ...imports(140)],
      { afterStart: true },
    );
    expect(plan.suspicious).toBe(true);
    expect(sent).toEqual([]);
  });

  it("sends what is less than half of a kind", () => {
    const desktop = pc();
    desktop.sync([...sessions(60), ...imports(140)]);

    const { sent, plan } = desktop.sync(
      [...sessions(60).slice(29), ...imports(140)],
      { afterStart: true },
    );
    expect(plan.suspicious).toBe(false);
    expect(sent).toHaveLength(29);
  });

  it("sends 20 missing records, also when they are all of their kind", () => {
    const desktop = pc();
    desktop.sync([...sessions(20), ...imports(140)]);

    const { sent, plan } = desktop.sync(imports(140), { afterStart: true });
    expect(plan.suspicious).toBe(false);
    expect(sent).toHaveLength(20);
  });

  it("does not count sessions that went into this PC's totals", () => {
    const desktop = pc();
    desktop.sync(sessions(60));

    // The 30 newest stay; the older ones are in this PC's totals.
    const { sent, plan } = desktop.sync(sessions(60).slice(30), {
      afterStart: true,
      hasTotals: true,
    });
    expect(plan.suspicious).toBe(false);
    expect(sent).toEqual([]);
  });

  it("is not checked while PlayCounter runs: a whole kind the player removes is sent", () => {
    const desktop = pc();
    desktop.sync([...sessions(60), ...imports(140)]);

    const { sent, plan } = desktop.sync(sessions(60));
    expect(plan.suspicious).toBe(false);
    expect(sent).toHaveLength(140);
  });
});

describe("after a PC took the account's data", () => {
  it("what the PC holds counts as what the account has: nothing is sent back", () => {
    const laptop = pc();
    // The account's records as they arrived, their content not yet compared.
    laptop.confirmed.set("journal igdb:113112", {
      version: 7,
      hash: "",
      here: true,
      adopt: true,
    });
    laptop.confirmed.set("setting theme", {
      version: 8,
      hash: "",
      here: true,
      adopt: true,
    });
    laptop.confirmed.set("file mystery.exe", {
      version: 9,
      hash: "",
      here: true,
      adopt: true,
    });

    // The app loaded them and tidied one up on the way; one it did not keep.
    const loaded = [
      journal({ tier: "S", note: "", shelfIds: [] }),
      theme("dark"),
    ];
    const first = laptop.sync(loaded);
    expect(first.sent).toEqual([]);
    expect(laptop.confirmed.get("file mystery.exe")).toMatchObject({
      here: false,
    });
    expect(laptop.sync(loaded).sent).toEqual([]);
  });

  it("sends what the player changes afterwards, on top of the account's version", () => {
    const laptop = pc();
    laptop.confirmed.set("setting theme", {
      version: 8,
      hash: "",
      here: true,
      adopt: true,
    });
    laptop.account.records.set("setting theme", {
      kind: "setting",
      key: "theme",
      version: 8,
      deleted: false,
      content: "dark",
    });
    laptop.sync([theme("dark")]);
    const { sent } = laptop.sync([theme("light")]);
    expect(sent).toEqual([
      { kind: "setting", key: "theme", baseVersion: 8, content: "light" },
    ]);
  });
});

describe("when the account is ahead of this PC", () => {
  it("does not send a refused change again and counts the record as behind", () => {
    const account = fakeAccount();
    const desktop = pc(account);
    const laptop = pc(account);
    desktop.sync([journal({ tier: "A", note: "" })]);
    laptop.confirmed.set("journal igdb:113112", {
      version: 1,
      hash: contentHash({ tier: "A", note: "" }),
      here: true,
    });
    desktop.sync([journal({ tier: "A", note: "Elysium is hard" })]);

    const refused = laptop.sync([journal({ tier: "S", note: "" })]);
    expect(refused.results[0]).toHaveProperty("conflict");
    const next = laptop.sync([journal({ tier: "S", note: "" })]);
    expect(next.sent).toEqual([]);
    expect(next.plan.behind).toBe(1);
    expect(account.records.get("journal igdb:113112")).toMatchObject({
      content: { tier: "A", note: "Elysium is hard" },
    });
  });
});

describe("requests the server takes", () => {
  const change = (key: string, size: number) => ({
    id: `journal ${key}`,
    hash: key,
    change: {
      kind: "journal",
      key,
      baseVersion: 0,
      content: { note: "x".repeat(size) },
    } as AccountRecordChange,
  });

  it("splits a large upload by number of changes", () => {
    const changes = Array.from({ length: 1_050 }, (_unused, index) =>
      change(String(index), 10),
    );
    const parts = batches(changes, { maxChanges: 500, maxBytes: 1_000_000 });
    expect(parts.map((part) => part.length)).toEqual([500, 500, 50]);
    expect(parts.flat()).toEqual(changes);
  });

  it("splits a large upload by size, and lets a single large record travel alone", () => {
    const changes = [
      change("a", 400),
      change("b", 400),
      change("c", 400),
      change("big", 5_000),
      change("d", 100),
    ];
    const parts = batches(changes, { maxChanges: 500, maxBytes: 1_000 });
    expect(parts.map((part) => part.map((entry) => entry.change.key))).toEqual([
      ["a", "b"],
      ["c"],
      ["big"],
      ["d"],
    ]);
  });
});

describe("where this PC is in the account's changes", () => {
  it("moves on when the server's answer continues where this PC was", () => {
    expect(
      nextCursor(10, [
        { kind: "session", key: "1", version: 11 },
        { kind: "session", key: "2", version: 12 },
      ]),
    ).toBe(12);
  });

  it("stays when another PC wrote in between, so those changes are still asked for", () => {
    expect(
      nextCursor(10, [
        { kind: "session", key: "1", version: 12 },
        { kind: "session", key: "2", version: 13 },
      ]),
    ).toBe(10);
  });

  it("looks past refused changes", () => {
    expect(
      nextCursor(10, [
        { kind: "session", key: "1", version: 11 },
        {
          kind: "setting",
          key: "theme",
          conflict: {
            kind: "setting",
            key: "theme",
            version: 9,
            deleted: false,
            content: "dark",
          },
        },
        { kind: "session", key: "2", version: 12 },
      ]),
    ).toBe(12);
  });
});

describe("telling whether content changed", () => {
  it("gives the same mark for the same content", () => {
    expect(contentHash({ a: 1, b: [1, 2, { c: "x" }] })).toBe(
      contentHash({ b: [1, 2, { c: "x" }], a: 1 }),
    );
    expect(contentHash({ a: 1, b: undefined })).toBe(contentHash({ a: 1 }));
  });

  it("gives another mark for other content", () => {
    const marks = [
      contentHash({ a: 1 }),
      contentHash({ a: 2 }),
      contentHash({ a: "1" }),
      contentHash({ a: [1, 2] }),
      contentHash({ a: [2, 1] }),
      contentHash({ a: null }),
      contentHash({}),
      contentHash(null),
      contentHash("dark"),
      contentHash("light"),
      contentHash(0),
      contentHash(""),
    ];
    expect(new Set(marks).size).toBe(marks.length);
  });
});

// docs/accounts-plan.md, "The player chooses what the account holds", rule 6:
// software time is taken out of an account. The server deletes it at once
// and takes none; a PC has nothing to send.
describe("a kind the account no longer holds", () => {
  const forgotten = (version: number): Confirmed => ({
    version,
    hash: "",
    here: false,
    gone: true,
  });

  it("is forgotten here, this PC's records and the other PCs', and nothing is sent", () => {
    const shelf = { kind: "shelf", key: "s1", content: { id: "s1" } };
    const confirmed = new Map<string, Confirmed>([
      [
        "tool-time pc1:2026-11:discord.exe",
        { version: 3, hash: "h", here: true },
      ],
      [
        "tool-time pc2:2026-11:discord.exe",
        { version: 4, hash: "", here: false },
      ],
      [
        "tool-time pc2:2026-09:discord.exe",
        { version: 6, hash: "", here: false, behind: true },
      ],
      ["tool-time pc2:2026-10:discord.exe", forgotten(5)],
      [
        "shelf s1",
        { version: 1, hash: contentHash(shelf.content), here: true },
      ],
    ]);
    const plan = planChanges({
      local: local([shelf]),
      heldBack: new Set(),
      confirmed,
      missingSessions: { hasTotals: false },
      notHeld: new Set(["tool-time"]),
    });
    expect(plan.suspicious).toBe(false);
    expect(plan.changes).toEqual([]);
    expect(plan.behind).toBe(0);
    expect([...plan.settle]).toEqual([
      ["tool-time pc1:2026-11:discord.exe", forgotten(3)],
      ["tool-time pc2:2026-11:discord.exe", forgotten(4)],
      ["tool-time pc2:2026-09:discord.exe", forgotten(6)],
    ]);
  });

  it("is not what 'nearly everything is gone' means: taking it out is the player's will", () => {
    const confirmed = new Map<string, Confirmed>(
      Array.from({ length: 40 }, (_unused, index) => [
        `tool-time pc1:2026-11:app${index}.exe`,
        { version: index + 1, hash: "h", here: true },
      ]),
    );
    const plan = planChanges({
      local: new Map(),
      heldBack: new Set(),
      confirmed,
      missingSessions: { hasTotals: false },
      notHeld: new Set(["tool-time"]),
    });
    expect(plan.suspicious).toBe(false);
    expect(plan.changes).toEqual([]);
    expect(plan.settle.size).toBe(40);
  });
});
