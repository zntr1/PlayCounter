import { describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(),
  convertFileSrc: (value: string) => value,
}));
vi.mock("@tauri-apps/api/app", () => ({ getVersion: vi.fn() }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn(), save: vi.fn() }));

import type { AccountHolds } from "@playcounter/shared";
import { fakeAccountServer } from "./__fixtures__/fakeAccountServer";
import { AccountApiError } from "@playcounter/core/account/api";
import { HOLDS_EVERYTHING } from "@playcounter/core/account/records";
import { createAccountSync } from "@playcounter/core/account/sync";
import { memorySyncState } from "@playcounter/core/account/syncState";

// Written from docs/accounts-plan.md: a change counts once the server took
// it and waits on the PC until then; the PC sends what changed and asks for
// what changed since; a new PC signs in and everything is there.

const DESKTOP = "11111111-1111-4111-8111-111111111111";
const LAPTOP = "22222222-2222-4222-8222-222222222222";
const MINUTE = 60_000;

const session = (id: number, startedAt: string, minutes = 30) => ({
  id,
  gameId: 119171,
  source: "igdb",
  gameName: "Hades",
  exeName: "Hades.exe",
  startedAt,
  endedAt: new Date(Date.parse(startedAt) + minutes * MINUTE).toISOString(),
  durationSeconds: minutes * 60,
});
const day = (n: number) =>
  `2026-11-${String(n).padStart(2, "0")}T18:00:00.000Z`;

type Save = Record<string, unknown>;
function desktopSave(extra: Save = {}): Save {
  return {
    installUuid: DESKTOP,
    sessionRule: 2,
    settings: { theme: "dark", language: "de", contentScale: 1.25 },
    sessions: [session(1, day(1)), session(2, day(2))],
    gameJournals: { "igdb:113112": { note: "Bow build", tier: "S" } },
    personalShelves: [{ id: "s1", name: "Roguelikes" }],
    exeCache: [
      {
        exeName: "Hades.exe",
        state: "matched",
        gameId: 119171,
        lastCheckedAt: day(1),
        exePath: "D:\\Games\\Hades\\Hades.exe",
      },
    ],
    launchTargets: [
      { exeName: "hades.exe", path: "D:\\Games\\Hades\\Hades.exe" },
    ],
    toolUsage: { "discord.exe": { days: { "2026-11-22": 600 } } },
    ...extra,
  };
}

function pc(
  server: ReturnType<typeof fakeAccountServer>,
  name: string,
  options: { appVersion?: string } = {},
) {
  const store = memorySyncState();
  const clock = { now: Date.parse("2026-11-22T10:00:00.000Z") };
  /** What this PC was told the account holds; it follows the server, as
   *  the app does. Undefined: nobody chose, the account holds everything. */
  const heard: { holds?: AccountHolds | null } = {};
  const make = () =>
    createAccountSync({
      api: server.api(name, options.appVersion),
      store,
      now: () => clock.now,
      holds: () => heard.holds ?? HOLDS_EVERYTHING,
      onHolds: (holds) => {
        heard.holds = holds;
      },
    });
  const machine = {
    clock,
    heard,
    sync: make(),
    /** The app is closed and opened again. */
    async restart() {
      machine.sync = make();
      await machine.sync.load();
    },
  };
  return machine;
}

/** What the save notes when the player removes sessions (persistence.ts). */
const removed = (...ids: number[]) => ({
  removedSessions: { accountId: "account-1", ids },
});
const pushes = (server: ReturnType<typeof fakeAccountServer>) =>
  server.requests.flatMap((request) =>
    "push" in request ? [request.push] : [],
  );
const sentKeys = (server: ReturnType<typeof fakeAccountServer>) =>
  pushes(server)
    .flat()
    .map((change) => `${change.kind} ${change.key}`);

describe("first sign-in, the account is empty", () => {
  it("moves this PC's library into the account, and sends nothing a second time", async () => {
    const server = fakeAccountServer();
    const desktop = pc(server, "DESKTOP");
    const save = desktopSave();

    const joined = await desktop.sync.join(save);
    expect(joined).toMatchObject({ kind: "uploaded", sent: 8 });
    expect(sentKeys(server).sort()).toEqual(
      [
        `tool-time ${DESKTOP}:2026-11:discord.exe`,
        "session 1",
        "session 2",
        "journal igdb:113112",
        "shelf s1",
        "order shelf",
        "file hades.exe",
        "setting language",
      ].sort(),
    );
    expect(server.content("journal", "igdb:113112")).toEqual({
      note: "Bow build",
      tier: "S",
    });
    expect(JSON.stringify([...server.records.values()])).not.toContain(
      "D:\\\\Games",
    );
    // Settings are the PC's; the language is the one the account holds.
    expect(server.content("setting", "theme")).toBeUndefined();
    expect(server.content("setting", "contentScale")).toBeUndefined();

    server.requests.length = 0;
    const again = await desktop.sync.run(save);
    expect(again).toMatchObject({ sent: 0, status: { state: "synced" } });
    expect(pushes(server)).toEqual([]);
  });

  it("sends the totals this PC folded before it had an account, first of all, and never again", async () => {
    const server = fakeAccountServer();
    const desktop = pc(server, "DESKTOP");
    const save = desktopSave({
      archivedSeconds: 7_200,
      archivedGameSeconds: { "igdb:119171": 7_200 },
    });
    await desktop.sync.join(save);
    expect(sentKeys(server)[0]).toBe(`folded ${DESKTOP}`);
    expect(server.content("folded", DESKTOP)).toEqual({
      archivedSeconds: 7_200,
      archivedGameSeconds: { "igdb:119171": 7_200 },
    });

    // Later this PC folds more sessions; those are sessions in the account.
    server.requests.length = 0;
    await desktop.sync.run({
      ...save,
      archivedSeconds: 9_000,
      archivedGameSeconds: { "igdb:119171": 9_000 },
    });
    expect(pushes(server)).toEqual([]);
    expect(server.content("folded", DESKTOP)).toMatchObject({
      archivedSeconds: 7_200,
    });
  });

  it("sends a large library in several requests the server takes", async () => {
    const server = fakeAccountServer();
    const desktop = pc(server, "DESKTOP");
    const sessions = Array.from({ length: 1_200 }, (_unused, index) =>
      session(index + 1, new Date(Date.UTC(2025, 0, 1, index)).toISOString()),
    );
    const joined = await desktop.sync.join(desktopSave({ sessions }));
    expect(joined).toMatchObject({ kind: "uploaded" });
    expect(pushes(server).every((changes) => changes.length <= 500)).toBe(true);
    expect(pushes(server).length).toBeGreaterThanOrEqual(3);
    expect(
      [...server.records.values()].filter(
        (record) => record.kind === "session",
      ),
    ).toHaveLength(1_200);
  });
});

describe("only changes travel", () => {
  async function signedIn() {
    const server = fakeAccountServer();
    const desktop = pc(server, "DESKTOP");
    await desktop.sync.join(desktopSave());
    server.requests.length = 0;
    return { server, desktop };
  }

  it("sends only the new session after a game was played", async () => {
    const { server, desktop } = await signedIn();
    const played = session(3, day(3), 45);
    const result = await desktop.sync.run(
      desktopSave({
        sessions: [session(1, day(1)), session(2, day(2)), played],
      }),
    );
    expect(result).toMatchObject({ sent: 1, status: { state: "synced" } });
    expect(pushes(server)).toEqual([
      [{ kind: "session", key: "3", baseVersion: 0, content: played }],
    ]);
  });

  it("sends a new tier on top of the version the account has, and a removed shelf as a delete", async () => {
    const { server, desktop } = await signedIn();
    await desktop.sync.run(
      desktopSave({
        gameJournals: { "igdb:113112": { note: "Bow build", tier: "A" } },
        personalShelves: [],
      }),
    );
    const sent = pushes(server).flat();
    // The journal, the shelf, and the order of the shelves: none are left.
    expect(sent).toHaveLength(3);
    expect(sent[2]).toMatchObject({
      kind: "order",
      key: "shelf",
      deleted: true,
    });
    expect(sent[0]).toMatchObject({
      kind: "journal",
      key: "igdb:113112",
      content: { note: "Bow build", tier: "A" },
    });
    expect(sent[0].baseVersion).toBeGreaterThan(0);
    expect(sent[1]).toMatchObject({ kind: "shelf", key: "s1", deleted: true });
    expect(server.content("journal", "igdb:113112")).toEqual({
      note: "Bow build",
      tier: "A",
    });
    expect(server.records.get("shelf s1")).toMatchObject({ deleted: true });
  });

  it("sends nothing for what only this PC knows: a new path, a launch file, when a file was checked", async () => {
    const { server, desktop } = await signedIn();
    const result = await desktop.sync.run(
      desktopSave({
        exeCache: [
          {
            exeName: "Hades.exe",
            state: "matched",
            gameId: 119171,
            lastCheckedAt: day(20),
            exePath: "E:\\Moved\\Hades\\Hades.exe",
          },
        ],
        launchTargets: [
          { exeName: "hades.exe", path: "E:\\Moved\\Hades\\Hades.exe" },
        ],
        settings: { theme: "dark", language: "de", contentScale: 0.9 },
        notifications: [{ id: "n1" }],
      }),
    );
    expect(result.sent).toBe(0);
    expect(pushes(server)).toEqual([]);
  });
});

describe("a change waits on the PC until the server took it", () => {
  it("keeps changes waiting without internet and sends them with the next run", async () => {
    const server = fakeAccountServer();
    const desktop = pc(server, "DESKTOP");
    await desktop.sync.join(desktopSave());
    const played = desktopSave({
      sessions: [session(1, day(1)), session(2, day(2)), session(3, day(3))],
    });

    server.failing = "offline";
    server.failAfter = 0;
    expect(await desktop.sync.run(played)).toMatchObject({
      sent: 0,
      status: { state: "offline" },
    });
    expect(server.content("session", "3")).toBeUndefined();

    server.failing = null;
    expect(await desktop.sync.run(played)).toMatchObject({
      sent: 1,
      status: { state: "synced" },
    });
    expect(server.content("session", "3")).toMatchObject({ id: 3 });
  });

  it("still knows what waits after the app was closed and opened again", async () => {
    const server = fakeAccountServer();
    const desktop = pc(server, "DESKTOP");
    await desktop.sync.join(desktopSave());
    server.failing = "offline";
    server.failAfter = 0;
    const played = desktopSave({
      sessions: [session(1, day(1)), session(2, day(2)), session(3, day(3))],
    });
    await desktop.sync.run(played);

    await desktop.restart();
    server.failing = null;
    server.requests.length = 0;
    expect((await desktop.sync.run(played)).sent).toBe(1);
    expect(sentKeys(server)).toEqual(["session 3"]);
  });

  it("goes on where it stopped when the connection breaks in the middle of the first upload", async () => {
    const server = fakeAccountServer();
    const desktop = pc(server, "DESKTOP");
    const sessions = Array.from({ length: 1_200 }, (_unused, index) =>
      session(index + 1, new Date(Date.UTC(2025, 0, 1, index)).toISOString()),
    );
    const save = desktopSave({ sessions });

    server.failing = "offline";
    server.failAfter = 2; // the look at the account and one request get through
    const joined = await desktop.sync.join(save);
    expect(joined).toMatchObject({
      kind: "uploaded",
      status: { state: "offline" },
    });
    const stored = server.records.size;
    expect(stored).toBeGreaterThan(0);
    expect(stored).toBeLessThan(1_200);

    server.failing = null;
    server.requests.length = 0;
    await desktop.restart();
    const rest = await desktop.sync.run(save);
    expect(rest.status).toEqual({ state: "synced", at: desktop.clock.now });
    expect(rest.sent).toBe(1_200 + 6 - stored);
    expect(new Set(sentKeys(server)).size).toBe(sentKeys(server).length);
    expect(server.records.size).toBe(1_206);
  });
});

describe("asking for what changed in the account", () => {
  it("does not ask for its own changes again", async () => {
    const server = fakeAccountServer();
    const desktop = pc(server, "DESKTOP");
    await desktop.sync.join(desktopSave());
    server.requests.length = 0;

    desktop.clock.now += 6 * MINUTE;
    await desktop.sync.run(desktopSave());
    expect(server.requests).toEqual([{ pc: "DESKTOP", pull: server.version }]);
  });

  it("asks at most every 5 minutes, and at once when told to", async () => {
    const server = fakeAccountServer();
    const desktop = pc(server, "DESKTOP");
    await desktop.sync.join(desktopSave());
    server.requests.length = 0;

    desktop.clock.now += 1 * MINUTE;
    await desktop.sync.run(desktopSave());
    expect(server.requests).toEqual([]);
    await desktop.sync.run(desktopSave(), { pull: true });
    expect(server.requests).toHaveLength(1);
  });

  it("notices that another PC changed something, and does not send over it", async () => {
    const server = fakeAccountServer();
    const desktop = pc(server, "DESKTOP");
    await desktop.sync.join(desktopSave());
    // The laptop, signed in to the same account, writes a note for Hades.
    const journal = server.records.get("journal igdb:113112")!;
    await server.api("LAPTOP").push([
      {
        kind: "journal",
        key: "igdb:113112",
        baseVersion: journal.version,
        content: { note: "Elysium is hard", tier: "S" },
      },
    ]);

    // The desktop, not knowing, sets another tier.
    const changed = desktopSave({
      gameJournals: { "igdb:113112": { note: "Bow build", tier: "A" } },
    });
    const result = await desktop.sync.run(changed, { pull: true });
    expect(result.status).toEqual({ state: "behind", records: 1 });
    expect(server.content("journal", "igdb:113112")).toEqual({
      note: "Elysium is hard",
      tier: "S",
    });
    // Everything else still syncs.
    const played = {
      ...changed,
      sessions: [session(1, day(1)), session(2, day(2)), session(3, day(3))],
    };
    expect((await desktop.sync.run(played)).sent).toBe(1);
    expect(server.content("session", "3")).toMatchObject({ id: 3 });
  });
});

describe("the newest PlayCounter that synced is the least every PC needs", () => {
  it("stops syncing on the older PC and says which version it needs", async () => {
    const server = fakeAccountServer();
    const laptop = pc(server, "LAPTOP", { appVersion: "1.8.0" });
    await laptop.sync.join(desktopSave({ installUuid: LAPTOP }));
    await server.api("DESKTOP", "2.0.0").pull(0);

    const played = desktopSave({
      installUuid: LAPTOP,
      sessions: [session(1, day(1)), session(2, day(2)), session(3, day(3))],
    });
    expect(await laptop.sync.run(played)).toEqual({
      sent: 0,
      status: { state: "update-required", minAppVersion: "2.0.0" },
      taken: [],
    });
    expect(server.content("session", "3")).toBeUndefined();
  });
});

describe("when the server no longer knows this PC's sign-in", () => {
  it("stops and says so", async () => {
    const server = fakeAccountServer();
    const desktop = pc(server, "DESKTOP");
    await desktop.sync.join(desktopSave());
    server.failing = "signed-out";
    server.failAfter = 0;
    const played = desktopSave({ sessions: [session(3, day(3))] });
    expect((await desktop.sync.run(played)).status).toEqual({
      state: "signed-out",
    });
  });
});

describe("when this PC's data is gone", () => {
  it("does not empty the account, and stops", async () => {
    const server = fakeAccountServer();
    const desktop = pc(server, "DESKTOP");
    const sessions = Array.from({ length: 40 }, (_unused, index) =>
      session(index + 1, new Date(Date.UTC(2026, 9, 1, index)).toISOString()),
    );
    await desktop.sync.join(desktopSave({ sessions }));
    server.requests.length = 0;

    const result = await desktop.sync.run({
      installUuid: DESKTOP,
      settings: { theme: "dark", language: "de" },
    });
    expect(result).toEqual({
      sent: 0,
      status: { state: "stopped", reason: "data-missing" },
      taken: [],
    });
    expect(pushes(server)).toEqual([]);
  });

  // docs/account-merge-plan.md, B2: one PC's loss does not empty the
  // account, also when only one kind of its data is gone.
  describe("after a start, with only its sessions gone", () => {
    const library = () => {
      const sessions = Array.from({ length: 40 }, (_unused, index) =>
        session(index + 1, new Date(Date.UTC(2026, 9, 1, index)).toISOString()),
      );
      const libraryImports = Array.from({ length: 60 }, (_unused, index) => ({
        provider: "steam",
        externalId: String(1000 + index),
        name: `Game ${index}`,
      }));
      return desktopSave({ sessions, libraryImports });
    };

    it("deletes nothing in the account, on this run or a later one", async () => {
      const server = fakeAccountServer();
      const desktop = pc(server, "DESKTOP");
      const save = library();
      await desktop.sync.join(save);
      server.requests.length = 0;

      await desktop.restart();
      const lost = { ...save, sessions: [] };
      expect(await desktop.sync.run(lost, { pull: true })).toEqual({
        sent: 0,
        status: { state: "stopped", reason: "data-missing" },
        taken: [],
      });
      // The app saves again a moment later: still nothing goes out.
      expect(
        await desktop.sync.run({
          ...lost,
          personalShelves: [{ id: "s2", name: "Backlog" }],
        }),
      ).toMatchObject({
        sent: 0,
        status: { state: "stopped", reason: "data-missing" },
      });
      expect(pushes(server)).toEqual([]);
      expect(server.content("session", "1")).toBeDefined();
    });

    it("leaves the other PC's sessions where they are", async () => {
      const server = fakeAccountServer();
      const desktop = pc(server, "DESKTOP");
      const save = library();
      await desktop.sync.join(save);
      const laptop = pc(server, "LAPTOP");
      const joined = await laptop.sync.join({ installUuid: LAPTOP });
      if (joined.kind !== "take") throw new Error("expected to take");
      await laptop.sync.run(joined.saved);

      await laptop.restart();
      await laptop.sync.run({ ...joined.saved, sessions: [] }, { pull: true });

      expect(
        [...server.records.values()].filter(
          (record) => record.kind === "session" && !record.deleted,
        ),
      ).toHaveLength(40);
    });

    it("can still take the account's library, which brings the sessions back", async () => {
      const server = fakeAccountServer();
      const desktop = pc(server, "DESKTOP");
      const save = library();
      await desktop.sync.join(save);
      await desktop.restart();
      const lost = { ...save, sessions: [] };
      await desktop.sync.run(lost, { pull: true });

      const taken = await desktop.sync.join(lost);
      if (taken.kind !== "take") throw new Error("expected to take");
      expect(taken.saved.sessions).toHaveLength(40);
    });
  });

  it("sends a whole kind the player removes while PlayCounter runs: forgetting the one launcher", async () => {
    const server = fakeAccountServer();
    const desktop = pc(server, "DESKTOP");
    const libraryImports = Array.from({ length: 60 }, (_unused, index) => ({
      provider: "steam",
      externalId: String(1000 + index),
      name: `Game ${index}`,
    }));
    const save = desktopSave({ libraryImports });
    await desktop.sync.join(save);
    // A start with everything in place, then the player forgets Steam.
    await desktop.restart();
    expect((await desktop.sync.run(save, { pull: true })).sent).toBe(0);
    server.requests.length = 0;

    const result = await desktop.sync.run({ ...save, libraryImports: [] });
    expect(result).toMatchObject({ sent: 60, status: { state: "synced" } });
    expect(server.content("import", "steam:1000")).toBeUndefined();
  });
});

// docs/account-merge-plan.md, B1: "A full storage is not a delete." Up to
// version 1.10.0 a full storage put the oldest sessions into the totals.
describe("storage ran full under an earlier version and the oldest sessions went into this PC's totals", () => {
  const sessions = Array.from({ length: 100 }, (_unused, index) =>
    session(index + 1, new Date(Date.UTC(2026, 9, 1, index)).toISOString()),
  );
  /** The save after the app moved the oldest tenth. */
  const trimmed = () =>
    desktopSave({
      sessionRule: undefined,
      sessions: sessions.slice(10),
      archivedSeconds: 10 * 1800,
      archivedGameSeconds: { "igdb:119171": 10 * 1800 },
    });
  const live = (server: ReturnType<typeof fakeAccountServer>) =>
    [...server.records.values()].filter(
      (record) => record.kind === "session" && !record.deleted,
    ).length;

  async function desktopWithFullStorage() {
    const server = fakeAccountServer();
    const desktop = pc(server, "DESKTOP");
    await desktop.sync.join(desktopSave({ sessions }));
    server.requests.length = 0;
    return { server, desktop };
  }

  it("keeps them as sessions in the account", async () => {
    const { server, desktop } = await desktopWithFullStorage();

    expect(await desktop.sync.run(trimmed())).toMatchObject({
      sent: 0,
      status: { state: "synced" },
    });
    expect(pushes(server)).toEqual([]);
    expect(live(server)).toBe(100);
  });

  it("still knows it after PlayCounter was closed and opened again", async () => {
    const { server, desktop } = await desktopWithFullStorage();
    await desktop.restart();

    expect(await desktop.sync.run(trimmed(), { pull: true })).toMatchObject({
      sent: 0,
      status: { state: "synced" },
    });
    expect(live(server)).toBe(100);
  });

  it("still deletes a session the player removes", async () => {
    const { server, desktop } = await desktopWithFullStorage();
    const save = trimmed();
    await desktop.sync.run(save);

    await desktop.sync.run({
      ...save,
      sessions: (save.sessions as { id: number }[]).filter(
        (kept) => kept.id !== 50,
      ),
    });
    expect(sentKeys(server)).toEqual(["session 50"]);
    expect(live(server)).toBe(99);
  });
});

describe("a new PC signs in and everything is there", () => {
  async function account() {
    const server = fakeAccountServer({ pageRecords: 4 });
    const desktop = pc(server, "DESKTOP");
    await desktop.sync.join(desktopSave());
    return { server, desktop };
  }

  it("gets the account's games, sessions and decisions, and keeps what only it knows", async () => {
    const { server } = await account();
    const laptop = pc(server, "LAPTOP");
    const joined = await laptop.sync.join({
      installUuid: LAPTOP,
      settings: { theme: "light", contentScale: 0.9 },
      launchTargets: [{ exeName: "other.exe", path: "C:\\Laptop\\other.exe" }],
    });

    expect(joined.kind).toBe("take");
    if (joined.kind !== "take") return;
    expect(joined.saved.sessions).toEqual([
      session(2, day(2)),
      session(1, day(1)),
    ]);
    expect(joined.saved.gameJournals).toEqual({
      "igdb:113112": { note: "Bow build", tier: "S" },
    });
    expect(joined.saved.personalShelves).toEqual([
      { id: "s1", name: "Roguelikes" },
    ]);
    // Its own settings, and the account's language.
    expect(joined.saved.settings).toEqual({
      theme: "light",
      language: "de",
      contentScale: 0.9,
    });
    expect(joined.saved.installUuid).toBe(LAPTOP);
    expect(joined.saved.launchTargets).toEqual([
      { exeName: "other.exe", path: "C:\\Laptop\\other.exe" },
    ]);
    expect(pushes(server).flat().length).toBe(8); // the desktop's upload only
  });

  it("leaves a setting an earlier build put into the account: not taken, not deleted", async () => {
    const { server, desktop } = await account();
    await server
      .api("EARLIER-BUILD")
      .push([
        { kind: "setting", key: "theme", baseVersion: 0, content: "light" },
      ]);

    const heard = await desktop.sync.run(desktopSave());
    expect(heard).toMatchObject({
      sent: 0,
      taken: [],
      status: { state: "synced" },
    });

    const laptop = pc(server, "LAPTOP");
    const laptopOwn = { installUuid: LAPTOP, settings: { theme: "dark" } };
    const joined = await laptop.sync.join(laptopOwn);
    if (joined.kind !== "take") throw new Error("expected to take the account");
    expect(joined.saved.settings).toEqual({ theme: "dark", language: "de" });
    const after = await laptop.sync.run(joined.saved);
    expect(after).toMatchObject({ sent: 0, status: { state: "synced" } });
    expect(server.content("setting", "theme")).toBe("light");
  });

  it("sends nothing back after the app loaded what it took, and then only what the player changes", async () => {
    const { server } = await account();
    const laptop = pc(server, "LAPTOP");
    const joined = await laptop.sync.join({
      installUuid: LAPTOP,
      settings: {},
    });
    if (joined.kind !== "take") throw new Error("expected to take the account");
    server.requests.length = 0;

    // The app starts again with the saved data it took.
    await laptop.restart();
    const first = await laptop.sync.run(joined.saved);
    expect(first).toMatchObject({ sent: 0, status: { state: "synced" } });
    expect(pushes(server)).toEqual([]);

    const journals = { "igdb:113112": { note: "Bow build", tier: "A" } };
    const changed = await laptop.sync.run({
      ...joined.saved,
      gameJournals: journals,
    });
    expect(changed.sent).toBe(1);
    expect(server.content("journal", "igdb:113112")).toEqual({
      note: "Bow build",
      tier: "A",
    });
  });

  it("gets every session, and the totals another PC folded before", async () => {
    const server = fakeAccountServer();
    const desktop = pc(server, "DESKTOP");
    await desktop.sync.join(
      desktopSave({
        sessions: [1, 2, 3, 4, 5].map((n) => session(n, day(n), 10 * n)),
        archivedSeconds: 7_200,
        archivedGameSeconds: { "igdb:119171": 7_200 },
      }),
    );

    const laptop = pc(server, "LAPTOP");
    const joined = await laptop.sync.join({
      installUuid: LAPTOP,
      settings: {},
    });
    if (joined.kind !== "take") throw new Error("expected to take the account");
    expect(
      (joined.saved.sessions as { id: number }[]).map((entry) => entry.id),
    ).toEqual([5, 4, 3, 2, 1]);
    expect(joined.saved.archivedSeconds).toBe(7_200);
    expect(joined.saved.archivedGameSeconds).toEqual({
      "igdb:119171": 7_200,
    });

    await laptop.restart();
    server.requests.length = 0;
    expect((await laptop.sync.run(joined.saved)).sent).toBe(0);
    // The desktop's totals are the desktop's: the laptop sends none.
    expect(server.records.has(`folded ${LAPTOP}`)).toBe(false);
  });
});

describe("the player is asked before anything moves", () => {
  it("says what moves into an empty account, and does nothing on a no", async () => {
    const server = fakeAccountServer();
    const desktop = pc(server, "DESKTOP");
    const asked: unknown[] = [];
    const joined = await desktop.sync.join(
      desktopSave({ archivedSeconds: 7_200 }),
      {
        confirm: async (step) => {
          asked.push(step);
          return false;
        },
      },
    );
    expect(joined).toEqual({ kind: "cancelled" });
    // Two sessions of 30 minutes, and 2 hours folded before.
    expect(asked).toEqual([
      { kind: "move", here: { sessions: 2, trackedSeconds: 3_600 + 7_200 } },
    ]);
    expect(server.records.size).toBe(0);
    expect(pushes(server)).toEqual([]);
  });

  it("moves the library on a yes", async () => {
    const server = fakeAccountServer();
    const desktop = pc(server, "DESKTOP");
    const joined = await desktop.sync.join(desktopSave(), {
      confirm: async () => true,
    });
    expect(joined).toMatchObject({ kind: "uploaded", sent: 8 });
  });

  it("says what the account holds and what this PC holds before the account replaces it, and changes nothing on a no", async () => {
    const server = fakeAccountServer();
    const desktop = pc(server, "DESKTOP");
    await desktop.sync.join(
      desktopSave({
        sessions: [1, 2, 3, 4].map((n) => session(n, day(n), 60)),
        archivedSeconds: 7_200,
      }),
    );

    const laptop = pc(server, "LAPTOP");
    const asked: unknown[] = [];
    const laptopSave = {
      installUuid: LAPTOP,
      settings: { theme: "light" },
      sessions: [session(90, day(9), 20)],
    };
    const joined = await laptop.sync.join(laptopSave, {
      confirm: async (step) => {
        asked.push(step);
        return false;
      },
    });
    expect(joined).toEqual({ kind: "cancelled" });
    expect(asked).toEqual([
      {
        kind: "replace",
        account: { sessions: 4, trackedSeconds: 4 * 3_600 + 7_200 },
        here: { sessions: 1, trackedSeconds: 1_200 },
      },
    ]);
    // The laptop holds nothing of the account, so a later run sends nothing
    // by mistake and deletes nothing.
    await laptop.restart();
    expect(server.content("session", "90")).toBeUndefined();
    expect(server.records.get("session 1")).toMatchObject({ deleted: false });
  });

  it("takes the account on a yes", async () => {
    const server = fakeAccountServer();
    const desktop = pc(server, "DESKTOP");
    await desktop.sync.join(desktopSave());
    const laptop = pc(server, "LAPTOP");
    const joined = await laptop.sync.join(
      { installUuid: LAPTOP, settings: {} },
      { confirm: async () => true },
    );
    expect(joined.kind).toBe("take");
  });
});

describe("a push whose conflicts would be too large", () => {
  const refusal = () =>
    new AccountApiError(413, "Retry in smaller batches.", {
      code: "split-push",
    });

  it("reconciles every smaller answer once, including a concurrent edit", async () => {
    const server = fakeAccountServer();
    const api = server.api("DESKTOP");
    const sync = createAccountSync({ api, store: memorySyncState() });
    const save = desktopSave();
    await sync.join(save);
    const journal = server.records.get("journal igdb:113112")!;
    await server.api("LAPTOP").push([
      {
        kind: journal.kind,
        key: journal.key,
        baseVersion: journal.version,
        content: { note: "Laptop", tier: "S" },
      },
    ]);
    server.requests.length = 0;
    const push = api.push;
    const sizes: number[] = [];
    api.push = async (changes) => {
      sizes.push(changes.length);
      if (changes.length > 1) throw refusal();
      return push(changes);
    };
    let saved = desktopSave({
      gameJournals: { "igdb:113112": { note: "Bow build", tier: "A" } },
      sessions: [session(1, day(1)), session(2, day(2)), session(3, day(3))],
    });
    const result = await sync.run(saved, {
      pull: false,
      app: {
        ready: async () => {},
        saved: () => saved,
        load: (next) => {
          saved = next;
        },
      },
    });
    expect(result).toMatchObject({ sent: 2, status: { state: "synced" } });
    expect(sizes).toEqual([2, 1, 1, 1]);
    expect(sentKeys(server).sort()).toEqual([
      "journal igdb:113112",
      "journal igdb:113112",
      "session 3",
    ]);
    expect(server.content("journal", "igdb:113112")).toEqual({
      note: "Laptop",
      tier: "A",
    });
    expect(saved.gameJournals).toEqual({
      "igdb:113112": { note: "Laptop", tier: "A" },
    });
  });

  it("persists only confirmed parts and resumes after the next part fails", async () => {
    const server = fakeAccountServer();
    const api = server.api("DESKTOP");
    const store = memorySyncState();
    const save = desktopSave();
    const push = api.push;
    const attempts: number[] = [];
    api.push = async (changes) => {
      attempts.push(changes.length);
      if (changes.length > 2) throw refusal();
      if (server.version > 0) throw new TypeError("offline");
      return push(changes);
    };
    const sync = createAccountSync({ api, store });
    expect(await sync.run(save)).toMatchObject({
      sent: 2,
      status: { state: "offline" },
    });
    expect(attempts).toEqual([8, 4, 2, 2]);
    expect((await store.load()).cursor).toBe(2);
    expect(server.version).toBe(2);
    api.push = push;
    const restarted = createAccountSync({ api, store });
    expect(await restarted.run(save)).toMatchObject({
      sent: 6,
      status: { state: "synced" },
    });
    expect(new Set(sentKeys(server)).size).toBe(8);
    expect(sentKeys(server)).toHaveLength(8);
    expect((await store.load()).cursor).toBe(8);
  });

  it.each(["split-push", "account-full", "record-too-large"])(
    "stops safely on %s without advancing the cursor",
    async (code) => {
      const server = fakeAccountServer();
      const api = server.api("DESKTOP");
      const store = memorySyncState();
      const sync = createAccountSync({ api, store });
      const push = vi
        .spyOn(api, "push")
        .mockRejectedValue(new AccountApiError(413, "Rejected", { code }));
      expect((await sync.run(desktopSave())).sent).toBe(0);
      expect(push).toHaveBeenCalledTimes(code === "split-push" ? 4 : 1);
      expect(await store.load()).toEqual({ cursor: 0, records: new Map() });
    },
  );
});

describe("the first upload says how far it is", () => {
  it("counts the changes the server answered, up to all of them", async () => {
    const server = fakeAccountServer();
    const desktop = pc(server, "DESKTOP");
    const sessions = Array.from({ length: 1_200 }, (_unused, index) =>
      session(index + 1, new Date(Date.UTC(2025, 0, 1, index)).toISOString()),
    );
    const progress: [number, number][] = [];
    await desktop.sync.join(desktopSave({ sessions }), {
      onProgress: (done, total) => progress.push([done, total]),
    });
    expect(progress.length).toBeGreaterThanOrEqual(3);
    expect(progress.at(-1)).toEqual([1_206, 1_206]);
    expect(progress.every(([, total]) => total === 1_206)).toBe(true);
    expect(progress.map(([done]) => done)).toEqual(
      [...progress.map(([done]) => done)].sort((a, b) => a - b),
    );
  });
});

describe("a PC that already syncs takes the account's library again", () => {
  it("keeps what it knows of the account when the player says no", async () => {
    const server = fakeAccountServer();
    const desktop = pc(server, "DESKTOP");
    const save = desktopSave();
    await desktop.sync.join(save);
    server.requests.length = 0;

    const joined = await desktop.sync.join(save, {
      confirm: async () => false,
    });
    expect(joined).toEqual({ kind: "cancelled" });

    // It goes on as before: nothing is sent again, a new session is.
    expect(await desktop.sync.run(save)).toMatchObject({
      sent: 0,
      status: { state: "synced" },
    });
    const played = desktopSave({
      sessions: [session(1, day(1)), session(2, day(2)), session(3, day(3))],
    });
    expect((await desktop.sync.run(played)).sent).toBe(1);
    expect(sentKeys(server)).toEqual(["session 3"]);
  });

  it("starts from the account's records on a yes, whatever it knew before", async () => {
    const server = fakeAccountServer();
    const desktop = pc(server, "DESKTOP");
    await desktop.sync.join(desktopSave());
    // The laptop changes the journal; the desktop falls behind.
    const journal = server.records.get("journal igdb:113112")!;
    await server.api("LAPTOP").push([
      {
        kind: "journal",
        key: "igdb:113112",
        baseVersion: journal.version,
        content: { note: "Elysium is hard", tier: "S" },
      },
    ]);
    expect(
      (await desktop.sync.run(desktopSave(), { pull: true })).status,
    ).toEqual({
      state: "behind",
      records: 1,
    });

    const joined = await desktop.sync.join(desktopSave(), {
      confirm: async () => true,
    });
    if (joined.kind !== "take") throw new Error("expected to take the account");
    expect(joined.saved.gameJournals).toEqual({
      "igdb:113112": { note: "Elysium is hard", tier: "S" },
    });
    await desktop.restart();
    expect(await desktop.sync.run(joined.saved)).toMatchObject({
      sent: 0,
      status: { state: "synced" },
    });
  });
});

// docs/accounts-plan.md, "Step 2: another PC's changes arrive while the app
// runs". The rules there, one by one.
describe("another PC's changes arrive while the app runs", () => {
  /** A PC whose app runs: what the app holds, and how it loads saved data. */
  function running(server: ReturnType<typeof fakeAccountServer>, name: string) {
    const machine = pc(server, name);
    const app = {
      saved: {} as Save,
      /** How often the app was given new saved data. */
      loads: 0,
      /** The app cannot load. */
      failing: false,
      /** Something the player does while the sync is asking the server. */
      meanwhile: null as null | (() => void),
      /** Backup files written and loads, in the order they happened. */
      events: [] as string[],
      /** The backup file cannot be written. */
      backUpFailing: false,
    };
    const runningApp = {
      ready: async () => {
        app.meanwhile?.();
        app.meanwhile = null;
      },
      saved: () => app.saved,
      load: (next: Save) => {
        if (app.failing) throw new Error("could not load");
        app.loads += 1;
        app.events.push("load");
        app.saved = next;
      },
      backUp: async () => {
        if (app.backUpFailing) throw new Error("disk full");
        app.events.push("backup");
      },
    };
    return Object.assign(machine, {
      app,
      /** Sends, asks, and takes what changed elsewhere. */
      syncNow: () =>
        machine.sync.run(app.saved, { pull: true, app: runningApp }),
      /** The player changes something on this PC. */
      change(extra: Save) {
        app.saved = { ...app.saved, ...extra };
      },
    });
  }

  const laptopOwn = {
    installUuid: LAPTOP,
    settings: { contentScale: 0.9 },
    launchTargets: [{ exeName: "hades.exe", path: "E:\\Laptop\\Hades.exe" }],
  };

  /** Both PCs signed in, both apps running, both in step with the account. */
  async function desktopAndLaptop(
    options: {
      sessions?: unknown[];
      /** The laptop had a version that folds: it kept this many. */
      laptopKept?: number;
    } = {},
  ) {
    const server = fakeAccountServer();
    const desktop = running(server, "DESKTOP");
    desktop.app.saved = desktopSave(
      options.sessions ? { sessions: options.sessions } : {},
    );
    await desktop.sync.join(desktop.app.saved);
    const laptop = running(server, "LAPTOP");
    const joined = await laptop.sync.join(laptopOwn);
    if (joined.kind !== "take") throw new Error("expected to take the account");
    laptop.app.saved = { ...joined.saved, sessionRule: 2 };
    if (options.laptopKept !== undefined) {
      const all = joined.saved.sessions as { durationSeconds: number }[];
      laptop.change({
        sessionRule: undefined,
        sessions: all.slice(0, options.laptopKept),
        archivedSeconds: all
          .slice(options.laptopKept)
          .reduce((sum, { durationSeconds }) => sum + durationSeconds, 0),
      });
    }
    await laptop.syncNow();
    laptop.change({ sessionRule: 2 });
    await desktop.syncNow();
    server.requests.length = 0;
    return { server, desktop, laptop };
  }

  const hades = (journal: Save) => ({
    gameJournals: { "igdb:113112": journal },
  });
  const synced = { status: { state: "synced" } };

  it("keeps the notes of both PCs when the server takes them out of the account", async () => {
    const noted = [1, 2].map((id) => ({
      ...session(id, day(id)),
      note: `Evening ${id}`,
    }));
    const { server, desktop, laptop } = await desktopAndLaptop({
      sessions: noted,
    });
    const journals = desktop.app.saved.gameJournals;
    expect(JSON.stringify(journals)).toContain("note");
    server.setHolds({ notes: false, softwareTime: true });
    expect(JSON.stringify([...server.records.values()])).not.toContain(
      "Evening",
    );
    // One changes the very record before it hears of it.
    laptop.change(hades({ note: "On the couch", tier: "A" }));
    for (const machine of [laptop, desktop, laptop, desktop]) {
      expect(await machine.syncNow()).toMatchObject(synced);
    }
    expect(server.content("journal", "igdb:113112")).toEqual({ tier: "A" });
    for (const { app } of [desktop, laptop]) {
      const sessions = app.saved.sessions as { id: number; note?: string }[];
      expect(new Map(sessions.map(({ id, note }) => [id, note]))).toEqual(
        new Map(noted.map(({ id, note }) => [id, note])),
      );
    }
    expect(laptop.app.saved.gameJournals).toEqual({
      "igdb:113112": { note: "On the couch", tier: "A" },
    });
    expect(desktop.app.saved.gameJournals).toEqual({
      "igdb:113112": { note: "Bow build", tier: "A" },
    });
  });

  describe("rule 1: changed, added, deleted", () => {
    it("puts a changed record, an added one and a deleted one into the running app, and sends nothing for them", async () => {
      const { server, desktop, laptop } = await desktopAndLaptop();
      desktop.change({
        ...hades({ note: "Elysium is hard", tier: "S" }),
        sessions: [session(1, day(1)), session(2, day(2)), session(3, day(3))],
        personalShelves: [],
      });
      await desktop.syncNow();
      server.requests.length = 0;

      expect(await laptop.syncNow()).toMatchObject(synced);
      expect(laptop.app.loads).toBe(1);
      expect(laptop.app.saved.gameJournals).toEqual({
        "igdb:113112": { note: "Elysium is hard", tier: "S" },
      });
      expect(laptop.app.saved.sessions).toEqual([
        session(2, day(2)),
        session(1, day(1)),
        session(3, day(3)),
      ]);
      expect(laptop.app.saved.personalShelves).toEqual([]);
      expect(pushes(server)).toEqual([]);
    });

    it("loads nothing when nothing changed elsewhere, and nothing a second time", async () => {
      const { server, desktop, laptop } = await desktopAndLaptop();
      await laptop.syncNow();
      expect(laptop.app.loads).toBe(0);

      desktop.change(hades({ note: "Elysium is hard", tier: "S" }));
      await desktop.syncNow();
      await laptop.syncNow();
      await laptop.syncNow();
      expect(laptop.app.loads).toBe(1);
      // The desktop's own change coming back is nothing new for it.
      await desktop.syncNow();
      expect(desktop.app.loads).toBe(0);
      expect(sentKeys(server)).toEqual(["journal igdb:113112"]);
    });

    it("takes them at the next start when the app was closed", async () => {
      const { desktop, laptop } = await desktopAndLaptop();
      desktop.change(hades({ note: "Elysium is hard", tier: "S" }));
      await desktop.syncNow();

      await laptop.restart();
      expect(await laptop.syncNow()).toMatchObject(synced);
      expect(laptop.app.saved.gameJournals).toEqual({
        "igdb:113112": { note: "Elysium is hard", tier: "S" },
      });
    });
  });

  // docs/account-merge-plan.md, B2: "A PC writes a backup file before it
  // takes 20 or more deleted sessions from the account."
  describe("many sessions were deleted on another PC", () => {
    const thirty = Array.from({ length: 30 }, (_unused, index) =>
      session(index + 1, new Date(Date.UTC(2026, 9, 1, index)).toISOString()),
    );
    const sessionsOf = (save: Save) => save.sessions as unknown[];

    /** The desktop's player removes `count` sessions while PlayCounter runs
     *  there; the laptop has not heard of it yet. */
    async function removedOnTheDesktop(count: number) {
      const pcs = await desktopAndLaptop({ sessions: thirty });
      pcs.desktop.change({
        sessions: thirty.slice(count),
        ...removed(...thirty.slice(0, count).map(({ id }) => id)),
      });
      expect(await pcs.desktop.syncNow()).toMatchObject({ sent: count });
      pcs.laptop.app.events.length = 0;
      return pcs;
    }

    it("writes a backup file before it takes 20 deleted sessions", async () => {
      const { laptop } = await removedOnTheDesktop(20);

      expect(await laptop.syncNow()).toMatchObject(synced);
      expect(laptop.app.events).toEqual(["backup", "load"]);
      expect(sessionsOf(laptop.app.saved)).toHaveLength(10);
    });

    it("writes none for 19", async () => {
      const { laptop } = await removedOnTheDesktop(19);

      expect(await laptop.syncNow()).toMatchObject(synced);
      expect(laptop.app.events).toEqual(["load"]);
      expect(sessionsOf(laptop.app.saved)).toHaveLength(11);
    });

    it("takes nothing while the backup file cannot be written, and takes it once it can", async () => {
      const { laptop } = await removedOnTheDesktop(20);
      laptop.app.backUpFailing = true;

      expect(await laptop.syncNow()).toMatchObject({
        status: { state: "behind", records: 20 },
      });
      expect(laptop.app.events).toEqual([]);
      expect(sessionsOf(laptop.app.saved)).toHaveLength(30);

      laptop.app.backUpFailing = false;
      expect(await laptop.syncNow()).toMatchObject(synced);
      expect(laptop.app.events).toEqual(["backup", "load"]);
      expect(sessionsOf(laptop.app.saved)).toHaveLength(10);
    });
  });

  describe("rule 3: both PCs changed the same record", () => {
    it("keeps the tier set on the laptop and the note written on the desktop", async () => {
      const { server, desktop, laptop } = await desktopAndLaptop();
      // The laptop is offline, and Hades gets tier A there.
      laptop.change(hades({ note: "Bow build", tier: "A" }));
      // On the desktop a note for Hades is written.
      desktop.change(hades({ note: "Elysium is hard", tier: "S" }));
      await desktop.syncNow();

      // The laptop comes back.
      const both = { note: "Elysium is hard", tier: "A" };
      expect(await laptop.syncNow()).toMatchObject(synced);
      expect(laptop.app.saved.gameJournals).toEqual({ "igdb:113112": both });
      expect(server.content("journal", "igdb:113112")).toEqual(both);
      await desktop.syncNow();
      expect(desktop.app.saved.gameJournals).toEqual({ "igdb:113112": both });

      // And that is the end of it.
      server.requests.length = 0;
      await laptop.syncNow();
      await desktop.syncNow();
      expect(pushes(server)).toEqual([]);
    });

    it("lets this PC's value stay when both changed the same field, and gives it to the account", async () => {
      const { server, desktop, laptop } = await desktopAndLaptop();
      laptop.change(hades({ note: "Written on the laptop", tier: "S" }));
      desktop.change(hades({ note: "Written on the desktop", tier: "S" }));
      await desktop.syncNow();

      const mine = { note: "Written on the laptop", tier: "S" };
      expect(await laptop.syncNow()).toMatchObject(synced);
      expect(laptop.app.saved.gameJournals).toEqual({ "igdb:113112": mine });
      expect(server.content("journal", "igdb:113112")).toEqual(mine);
      await desktop.syncNow();
      expect(desktop.app.saved.gameJournals).toEqual({ "igdb:113112": mine });
    });

    it("still knows what the account had after the app was closed and opened again", async () => {
      const { server, desktop, laptop } = await desktopAndLaptop();
      laptop.change(hades({ note: "Bow build", tier: "A" }));
      desktop.change(hades({ note: "Elysium is hard", tier: "S" }));
      await desktop.syncNow();

      await laptop.restart();
      await laptop.syncNow();
      expect(server.content("journal", "igdb:113112")).toEqual({
        note: "Elysium is hard",
        tier: "A",
      });
    });

    it("keeps a change the player makes while the sync is asking the server", async () => {
      const { server, desktop, laptop } = await desktopAndLaptop();
      desktop.change(hades({ note: "Elysium is hard", tier: "S" }));
      await desktop.syncNow();

      laptop.app.meanwhile = () =>
        laptop.change(hades({ note: "Bow build", tier: "A" }));
      expect(await laptop.syncNow()).toMatchObject(synced);
      const both = { note: "Elysium is hard", tier: "A" };
      expect(laptop.app.saved.gameJournals).toEqual({ "igdb:113112": both });
      expect(server.content("journal", "igdb:113112")).toEqual(both);
    });

    it("merges a record this PC took from the account when it signed in", async () => {
      const { server, desktop, laptop } = await desktopAndLaptop();
      // The desktop moved the journal in; the laptop took it. Now the other
      // way round: the desktop is the one that comes back.
      desktop.change(hades({ note: "Bow build", tier: "B" }));
      laptop.change(hades({ note: "Laptop note", tier: "S" }));
      await laptop.syncNow();

      await desktop.syncNow();
      expect(server.content("journal", "igdb:113112")).toEqual({
        note: "Laptop note",
        tier: "B",
      });
    });
  });

  describe("rule 4: one PC deleted a record, the other changed it", () => {
    const renamed = [{ id: "s1", name: "Roguelites" }];

    it("keeps a shelf the desktop deleted and the laptop renamed, on both PCs", async () => {
      const { server, desktop, laptop } = await desktopAndLaptop();
      desktop.change({ personalShelves: [] });
      await desktop.syncNow();
      laptop.change({ personalShelves: renamed });

      expect(await laptop.syncNow()).toMatchObject(synced);
      expect(laptop.app.saved.personalShelves).toEqual(renamed);
      expect(server.content("shelf", "s1")).toEqual(renamed[0]);
      await desktop.syncNow();
      expect(desktop.app.saved.personalShelves).toEqual(renamed);
    });

    it("brings back a shelf the laptop deleted and the desktop renamed", async () => {
      const { server, desktop, laptop } = await desktopAndLaptop();
      desktop.change({ personalShelves: renamed });
      await desktop.syncNow();
      laptop.change({ personalShelves: [] });

      expect(await laptop.syncNow()).toMatchObject(synced);
      expect(laptop.app.saved.personalShelves).toEqual(renamed);
      expect(server.content("shelf", "s1")).toEqual(renamed[0]);
    });

    it("deletes on both PCs what both deleted", async () => {
      const { server, desktop, laptop } = await desktopAndLaptop();
      desktop.change({ personalShelves: [] });
      await desktop.syncNow();
      laptop.change({ personalShelves: [] });

      expect(await laptop.syncNow()).toMatchObject(synced);
      expect(laptop.app.saved.personalShelves).toEqual([]);
      expect(server.content("shelf", "s1")).toBeUndefined();
    });
  });

  describe("rule 5: both PCs added the same thing", () => {
    const steam = (importedAt: string) => ({
      provider: "steam",
      externalId: "1145360",
      name: "Hades",
      importedAt,
    });

    it("makes one record of the same game imported on both PCs, the account's", async () => {
      const { server, desktop, laptop } = await desktopAndLaptop();
      desktop.change({ libraryImports: [steam(day(3))] });
      await desktop.syncNow();
      laptop.change({ libraryImports: [steam(day(4))] });

      expect(await laptop.syncNow()).toMatchObject(synced);
      expect(laptop.app.saved.libraryImports).toEqual([steam(day(3))]);
      expect(server.content("import", "steam:1145360")).toEqual(steam(day(3)));
      server.requests.length = 0;
      await laptop.syncNow();
      expect(pushes(server)).toEqual([]);
    });

    it("loads nothing when both hold exactly the same", async () => {
      const { desktop, laptop } = await desktopAndLaptop();
      desktop.change({ libraryImports: [steam(day(3))] });
      await desktop.syncNow();
      laptop.change({ libraryImports: [steam(day(3))] });

      expect(await laptop.syncNow()).toMatchObject(synced);
      expect(laptop.app.loads).toBe(0);
    });
  });

  it("pulls an iPhone name and its reset without rewriting the session", async () => {
    const { server, desktop } = await desktopAndLaptop({ sessions: [] });
    const phone = server.api("iPhone");
    const key = "iphone-aabbccddeeff";
    const played = {
      ...session(4_000_000_000_000_123, day(1)),
      exeName: "",
      origin: "iphone",
      pc: "iPhone-AABBCCDDEEFF",
    };
    const name = { kind: "pc-name", key };
    const saved = await phone.push([
      {
        kind: "session",
        key: String(played.id),
        content: played,
        baseVersion: 0,
      },
      { ...name, content: { name: "Travel" }, baseVersion: 0 },
    ]);
    await desktop.syncNow();
    expect(desktop.app.saved.pcNames).toEqual({ [key]: { name: "Travel" } });
    expect(desktop.app.saved.sessions).toEqual([played]);

    await phone.push([{ ...name, deleted: true, baseVersion: saved.version }]);
    server.requests.length = 0;
    await desktop.syncNow();
    expect(desktop.app.saved.pcNames).toEqual({});
    expect(desktop.app.saved.sessions).toEqual([played]);
    expect(pushes(server)).toEqual([]);
  });

  it("takes out a session the iPhone deleted, also on the PC that recorded it, and never brings it back", async () => {
    const played = [1, 2, 3].map((id) => session(id, day(id)));
    const { server, desktop, laptop } = await desktopAndLaptop({
      sessions: played,
    });
    // It was not running when the session went.
    await laptop.restart();
    const { version } = server.records.get("session 2")!;
    const phone = server.api("iPhone");
    await phone.push([
      { kind: "session", key: "2", deleted: true, baseVersion: version },
    ]);
    server.requests.length = 0;
    const left = (machine: typeof desktop) =>
      (machine.app.saved.sessions as { id: number }[])
        .map(({ id }) => id)
        .sort();
    for (const machine of [desktop, laptop, desktop, laptop]) {
      expect(await machine.syncNow()).toMatchObject(synced);
      expect(left(machine)).toEqual([1, 3]);
      await machine.restart();
    }
    // What is played afterwards goes out alone.
    desktop.change({
      sessions: [
        ...(desktop.app.saved.sessions as unknown[]),
        session(4, day(4)),
      ],
    });
    await desktop.syncNow();
    await laptop.syncNow();
    expect(sentKeys(server)).toEqual(["session 4"]);
    expect(left(laptop)).toEqual([1, 3, 4]);
    expect(server.content("session", "2")).toBeUndefined();
  });

  // docs/session-pc-plan.md, rules 17 and 21 to 23.
  describe("two PCs name the same PC", () => {
    const named = (name?: string) => ({
      pcNames: name ? { "desktop-7f3k2": { name } } : {},
    });
    const inAccount = (server: ReturnType<typeof fakeAccountServer>) =>
      server.content("pc-name", "desktop-7f3k2");

    it("brings a new name to the other PC, and the way back too", async () => {
      const { server, desktop, laptop } = await desktopAndLaptop();
      desktop.change(named("Living room"));
      await desktop.syncNow();
      await laptop.syncNow();
      expect(laptop.app.saved.pcNames).toEqual(named("Living room").pcNames);

      laptop.change(named());
      await laptop.syncNow();
      await desktop.syncNow();
      expect(desktop.app.saved.pcNames).toEqual({});
      expect(inAccount(server)).toBeUndefined();
    });

    it("keeps the name of the PC that syncs later when both changed one that was there", async () => {
      const { server, desktop, laptop } = await desktopAndLaptop();
      desktop.change(named("Living room"));
      await desktop.syncNow();
      await laptop.syncNow();

      laptop.change(named("Attic"));
      desktop.change(named("Cellar"));
      await desktop.syncNow();
      await laptop.syncNow();
      expect(inAccount(server)).toEqual({ name: "Attic" });
      await desktop.syncNow();
      expect(desktop.app.saved.pcNames).toEqual(named("Attic").pcNames);
    });

    it("keeps the name of the PC that syncs first when both gave the first one", async () => {
      const { server, desktop, laptop } = await desktopAndLaptop();
      laptop.change(named("Attic"));
      desktop.change(named("Cellar"));
      await desktop.syncNow();
      await laptop.syncNow();
      expect(inAccount(server)).toEqual({ name: "Cellar" });
      expect(laptop.app.saved.pcNames).toEqual(named("Cellar").pcNames);
    });

    it.each(["renames first", "renames last"])(
      "keeps a new name when the other PC went back to the computer's, whoever %s",
      async (order) => {
        const { server, desktop, laptop } = await desktopAndLaptop();
        desktop.change(named("Living room"));
        await desktop.syncNow();
        await laptop.syncNow();

        desktop.change(named("Attic"));
        laptop.change(named());
        const both =
          order === "renames first" ? [desktop, laptop] : [laptop, desktop];
        for (const machine of [...both, ...both]) await machine.syncNow();
        expect(inAccount(server)).toEqual({ name: "Attic" });
        expect(laptop.app.saved.pcNames).toEqual(named("Attic").pcNames);
        expect(desktop.app.saved.pcNames).toEqual(named("Attic").pcNames);
      },
    );
  });

  describe("rule 6: a session this PC folded into its totals", () => {
    it("is not added a second time when the other PC edits it", async () => {
      const three = [
        session(1, day(1)),
        session(2, day(2)),
        session(3, day(3)),
      ];
      const { server, desktop, laptop } = await desktopAndLaptop({
        sessions: three,
        laptopKept: 2,
      });
      expect(laptop.app.saved.sessions).toEqual([three[2], three[1]]);
      expect(laptop.app.saved.archivedSeconds).toBe(1800);

      desktop.change({
        sessions: [{ ...three[0], note: "First run" }, three[1], three[2]],
      });
      await desktop.syncNow();
      server.requests.length = 0;

      expect(await laptop.syncNow()).toMatchObject(synced);
      expect(laptop.app.loads).toBe(0);
      expect(laptop.app.saved.sessions).toEqual([three[2], three[1]]);
      expect(laptop.app.saved.archivedSeconds).toBe(1800);
      expect(pushes(server)).toEqual([]);
      expect(server.content("session", "1")).toMatchObject({
        note: "First run",
      });
    });
  });

  describe("rule 7: what this PC keeps to itself", () => {
    it("keeps its own settings, folders and launch files while it takes the other PC's", async () => {
      const { desktop, laptop } = await desktopAndLaptop();
      desktop.change({
        settings: { theme: "light", language: "fr", contentScale: 1.5 },
        exeCache: [
          {
            exeName: "Hades.exe",
            state: "matched",
            gameId: 42,
            lastCheckedAt: day(1),
            exePath: "D:\\Games\\Hades\\Hades.exe",
          },
        ],
      });
      await desktop.syncNow();

      await laptop.syncNow();
      // Rule 8: the language arrives, no other setting does.
      expect(laptop.app.saved.settings).toEqual({
        language: "fr",
        contentScale: 0.9,
      });
      expect(laptop.app.saved.exeCache).toEqual([
        {
          exeName: "Hades.exe",
          state: "matched",
          gameId: 42,
          lastCheckedAt: "1970-01-01T00:00:00.000Z",
        },
      ]);
      expect(laptop.app.saved.launchTargets).toEqual(laptopOwn.launchTargets);
      expect(laptop.app.saved.installUuid).toBe(LAPTOP);
    });

    it("leaves an app ignored on this PC ignored when the other PC changes its record", async () => {
      const { server, desktop, laptop } = await desktopAndLaptop();
      const ignored = [{ exeName: "Hades.exe", state: "blacklisted" }];
      laptop.change({ exeCache: ignored });
      await laptop.syncNow();
      expect(server.content("file", "hades.exe")).toMatchObject({
        state: "matched",
      });

      desktop.change({
        exeCache: [{ exeName: "Hades.exe", state: "matched", gameId: 42 }],
      });
      await desktop.syncNow();
      expect(await laptop.syncNow()).toMatchObject(synced);
      expect(laptop.app.saved.exeCache).toEqual(ignored);
      expect(server.content("file", "hades.exe")).toMatchObject({ gameId: 42 });
    });

    it("gives an app its place in the account back when this PC stops ignoring it", async () => {
      const { server, laptop } = await desktopAndLaptop();
      laptop.change({
        exeCache: [{ exeName: "Hades.exe", state: "blacklisted" }],
      });
      await laptop.syncNow();
      laptop.change({
        exeCache: [
          { exeName: "Hades.exe", state: "unmatched", lastCheckedAt: day(5) },
        ],
      });
      server.requests.length = 0;

      expect(await laptop.syncNow()).toMatchObject(synced);
      expect(laptop.app.saved.exeCache).toEqual([
        {
          exeName: "Hades.exe",
          state: "matched",
          gameId: 119171,
          lastCheckedAt: day(5),
        },
      ]);
      expect(pushes(server)).toEqual([]);
    });
  });

  describe("rule 9: behind only when the app could not load", () => {
    it("says so, changes nothing, and takes the changes the next time", async () => {
      const { desktop, laptop } = await desktopAndLaptop();
      desktop.change({ personalShelves: [{ id: "s1", name: "Roguelites" }] });
      await desktop.syncNow();

      laptop.app.failing = true;
      expect((await laptop.syncNow()).status).toEqual({
        state: "behind",
        records: 1,
      });
      expect(laptop.app.saved.personalShelves).toEqual([
        { id: "s1", name: "Roguelikes" },
      ]);

      laptop.app.failing = false;
      expect(await laptop.syncNow()).toMatchObject(synced);
      expect(laptop.app.saved.personalShelves).toEqual([
        { id: "s1", name: "Roguelites" },
      ]);
    });

    it("is not behind for a record of a kind this version does not know", async () => {
      const { server, laptop } = await desktopAndLaptop();
      await server
        .api("DESKTOP")
        .push([
          { kind: "hologram", key: "1", baseVersion: 0, content: { x: 1 } },
        ]);

      expect(await laptop.syncNow()).toMatchObject(synced);
      expect(laptop.app.loads).toBe(0);
      expect(server.content("hologram", "1")).toEqual({ x: 1 });
    });
  });
});

// docs/accounts-plan.md, "Step 3a: the order of the shelves".
describe("the order of the shelves is the same on every PC", () => {
  const TABLET = "33333333-3333-4333-8333-333333333333";
  const s1 = { id: "s1", name: "Roguelikes" };
  const s2 = { id: "s2", name: "Cozy" };
  const s3 = { id: "s3", name: "Backlog" };
  type Machine = { saved: Save };
  const ids = (machine: Machine) =>
    (machine.saved.personalShelves as { id: string }[]).map(
      (entry) => entry.id,
    );

  /** Two PCs in step with the account, each holding what its app holds. */
  async function twoPcs() {
    const server = fakeAccountServer();
    const make = (name: string) => {
      const { sync } = pc(server, name);
      const machine = {
        sync,
        /** What the app holds. */
        saved: {} as Save,
        syncNow: () =>
          sync.run(machine.saved, {
            pull: true,
            app: {
              saved: () => machine.saved,
              load: (next: Save) => {
                machine.saved = next;
              },
            },
          }),
        /** The player changes something on this PC. */
        change(extra: Save) {
          machine.saved = { ...machine.saved, ...extra };
        },
      };
      return machine;
    };
    const desktop = make("DESKTOP");
    desktop.saved = desktopSave({ personalShelves: [s1, s2, s3] });
    await desktop.sync.join(desktop.saved);
    const laptop = make("LAPTOP");
    const joined = await laptop.sync.join({ installUuid: LAPTOP });
    if (joined.kind !== "take") throw new Error("expected to take the account");
    laptop.saved = joined.saved;
    await laptop.syncNow();
    return { server, desktop, laptop, make };
  }

  it("keeps a renamed shelf where it was, also on a PC that signs in later", async () => {
    const { server, desktop, laptop, make } = await twoPcs();
    expect(ids(laptop)).toEqual(["s1", "s2", "s3"]);

    desktop.change({
      personalShelves: [{ ...s1, name: "Roguelites" }, s2, s3],
    });
    await desktop.syncNow();
    await laptop.syncNow();
    expect(laptop.saved.personalShelves).toEqual([
      { ...s1, name: "Roguelites" },
      s2,
      s3,
    ]);

    const tablet = make("TABLET");
    const joined = await tablet.sync.join({ installUuid: TABLET });
    if (joined.kind !== "take") throw new Error("expected to take the account");
    expect(
      (joined.saved.personalShelves as { id: string }[]).map(
        (entry) => entry.id,
      ),
    ).toEqual(["s1", "s2", "s3"]);
    expect(server.content("order", "shelf")).toEqual(["s1", "s2", "s3"]);
  });

  it("shows a shelf added on the other PC, and sends nothing back for it", async () => {
    const { server, desktop, laptop } = await twoPcs();
    desktop.change({
      personalShelves: [s1, s2, s3, { id: "s4", name: "Finished" }],
    });
    await desktop.syncNow();
    server.requests.length = 0;

    await laptop.syncNow();
    expect(ids(laptop)).toEqual(["s1", "s2", "s3", "s4"]);
    expect(pushes(server)).toEqual([]);
  });

  it("ends with the same order on both PCs when each added a shelf before it heard of the other", async () => {
    const { server, desktop, laptop } = await twoPcs();
    desktop.change({
      personalShelves: [s1, s2, s3, { id: "desk", name: "At the desk" }],
    });
    laptop.change({
      personalShelves: [s1, s2, s3, { id: "couch", name: "On the couch" }],
    });
    await desktop.syncNow();
    await laptop.syncNow();
    await desktop.syncNow();

    expect(ids(desktop)).toEqual(ids(laptop));
    expect([...ids(laptop)].sort()).toEqual(
      ["s1", "s2", "s3", "desk", "couch"].sort(),
    );
    expect(server.content("order", "shelf")).toEqual(ids(laptop));
    // And nobody has anything left to send.
    server.requests.length = 0;
    await laptop.syncNow();
    await desktop.syncNow();
    expect(pushes(server)).toEqual([]);
  });

  it("takes the order out of the account when the last shelf is deleted", async () => {
    const { server, desktop, laptop } = await twoPcs();
    desktop.change({ personalShelves: [] });
    await desktop.syncNow();
    expect(server.content("order", "shelf")).toBeUndefined();

    await laptop.syncNow();
    expect(laptop.saved.personalShelves).toEqual([]);
  });
});

// docs/accounts-plan.md, "Step 3b: software time, counted per PC, shown as
// one".
describe("software time is counted per PC", () => {
  const discordOf = (pc: string, part = "2026-11") =>
    `${pc}:${part}:discord.exe`;
  const counted = (seconds: number) => ({
    toolUsage: { "discord.exe": { days: { "2026-11-22": seconds } } },
  });

  /** A PC with a running app that counts how often it loaded saved data. */
  function machineOf(
    server: ReturnType<typeof fakeAccountServer>,
    name: string,
  ) {
    const { sync, clock } = pc(server, name);
    const machine = {
      sync,
      clock,
      saved: {} as Save,
      loads: 0,
      syncNow: () =>
        sync.run(machine.saved, {
          pull: true,
          app: {
            saved: () => machine.saved,
            load: (next: Save) => {
              machine.loads += 1;
              machine.saved = next;
            },
          },
        }),
      change(extra: Save) {
        machine.saved = { ...machine.saved, ...extra };
      },
    };
    return machine;
  }

  /** The desktop moved its library in; the laptop took it and counts too. */
  async function desktopAndLaptop() {
    const server = fakeAccountServer();
    const desktop = machineOf(server, "DESKTOP");
    desktop.saved = desktopSave(counted(600));
    await desktop.sync.join(desktop.saved);
    const laptop = machineOf(server, "LAPTOP");
    const joined = await laptop.sync.join({
      installUuid: LAPTOP,
      ...counted(900),
    });
    if (joined.kind !== "take") throw new Error("expected to take the account");
    laptop.saved = joined.saved;
    await laptop.syncNow();
    return { server, desktop, laptop };
  }

  it("sends a PC's count under its own name, and each PC keeps its own", async () => {
    const { server, laptop } = await desktopAndLaptop();
    expect(server.content("tool-time", discordOf(DESKTOP))).toEqual({
      days: { "2026-11-22": 600 },
    });
    expect(server.content("tool-time", discordOf(LAPTOP))).toEqual({
      days: { "2026-11-22": 900 },
    });
    expect(laptop.saved.toolUsage).toEqual(counted(900).toolUsage);
  });

  it("sends the count at most every 5 minutes, and a program's first minute at once", async () => {
    const { server, desktop } = await desktopAndLaptop();
    server.requests.length = 0;

    // A scan later.
    desktop.clock.now += MINUTE;
    desktop.change(counted(615));
    expect((await desktop.syncNow()).sent).toBe(0);
    expect(pushes(server)).toEqual([]);

    desktop.clock.now += 4 * MINUTE;
    desktop.change(counted(855));
    expect((await desktop.syncNow()).sent).toBe(1);
    expect(server.content("tool-time", discordOf(DESKTOP))).toEqual({
      days: { "2026-11-22": 855 },
    });

    // Spotify is started for the first time; Discord goes on ticking.
    desktop.clock.now += MINUTE;
    desktop.change({
      toolUsage: {
        "discord.exe": { days: { "2026-11-22": 915 } },
        "spotify.exe": { days: { "2026-11-22": 15 } },
      },
    });
    expect((await desktop.syncNow()).sent).toBe(1);
    expect(
      server.content("tool-time", `${DESKTOP}:2026-11:spotify.exe`),
    ).toEqual({ days: { "2026-11-22": 15 } });
    expect(server.content("tool-time", discordOf(DESKTOP))).toEqual({
      days: { "2026-11-22": 855 },
    });
  });

  it("sends everything else at once while the count waits", async () => {
    const { server, desktop } = await desktopAndLaptop();
    desktop.clock.now += MINUTE;
    desktop.change({
      ...counted(615),
      gameJournals: { "igdb:113112": { note: "Bow build", tier: "A" } },
    });
    expect((await desktop.syncNow()).sent).toBe(1);
    expect(server.content("journal", "igdb:113112")).toMatchObject({
      tier: "A",
    });
  });

  it("keeps another PC's count next to what it knows of the account, and loads nothing into the app for it", async () => {
    const { desktop, laptop } = await desktopAndLaptop();
    expect(await laptop.sync.accountContents("tool-time")).toEqual(
      new Map([
        [discordOf(DESKTOP), { days: { "2026-11-22": 600 } }],
        [discordOf(LAPTOP), { days: { "2026-11-22": 900 } }],
      ]),
    );

    // The desktop goes on counting.
    desktop.clock.now += 5 * MINUTE;
    desktop.change(counted(900));
    await desktop.syncNow();

    const result = await laptop.syncNow();
    expect(result).toMatchObject({
      status: { state: "synced" },
      taken: ["tool-time"],
    });
    expect(laptop.loads).toBe(0);
    expect(laptop.saved.toolUsage).toEqual(counted(900).toolUsage);
    expect(
      (await laptop.sync.accountContents("tool-time")).get(discordOf(DESKTOP)),
    ).toEqual({ days: { "2026-11-22": 900 } });
    // Nothing that was not software time was taken in a run without news.
    expect((await laptop.syncNow()).taken).toEqual([]);
  });

  it("never changes or deletes another PC's count", async () => {
    const { server, desktop, laptop } = await desktopAndLaptop();
    server.requests.length = 0;

    // The laptop's count for Discord goes away (the program became a game).
    laptop.change({ toolUsage: {} });
    await laptop.syncNow();
    expect(sentKeys(server)).toEqual([`tool-time ${discordOf(LAPTOP)}`]);
    expect(server.content("tool-time", discordOf(LAPTOP))).toBeUndefined();
    expect(server.content("tool-time", discordOf(DESKTOP))).toEqual({
      days: { "2026-11-22": 600 },
    });

    // And over many runs, with the app closed and opened in between.
    for (let run = 0; run < 3; run += 1) {
      laptop.clock.now += 6 * MINUTE;
      await laptop.syncNow();
    }
    await desktop.syncNow();
    expect(server.content("tool-time", discordOf(DESKTOP))).toEqual({
      days: { "2026-11-22": 600 },
    });
    expect(sentKeys(server).filter((sent) => sent.includes(DESKTOP))).toEqual(
      [],
    );
  });

  it("forgets the other PCs' counts with the sign-in", async () => {
    const { laptop } = await desktopAndLaptop();
    await laptop.sync.forget();
    expect((await laptop.sync.accountContents("tool-time")).size).toBe(0);
  });
});

// docs/accounts-plan.md, "The player chooses what the account holds".
describe("the account holds what the player chose", () => {
  const journalOf = (server: ReturnType<typeof fakeAccountServer>) =>
    server.content("journal", "igdb:113112");
  const softwareTimeIn = (server: ReturnType<typeof fakeAccountServer>) =>
    [...server.records.values()].filter(
      (record) => record.kind === "tool-time" && !record.deleted,
    );

  it("never gets notes or software time it does not hold, also not with the first upload", async () => {
    const server = fakeAccountServer();
    server.setHolds({ notes: false, softwareTime: false });
    const desktop = pc(server, "DESKTOP");
    desktop.heard.holds = server.holds;

    const joined = await desktop.sync.join(desktopSave());
    expect(joined.kind).toBe("uploaded");
    expect(journalOf(server)).toEqual({ tier: "S" });
    expect(softwareTimeIn(server)).toEqual([]);
    expect(JSON.stringify([...server.records.values()])).not.toContain(
      "Bow build",
    );
  });

  it("hears from the server what the account holds, with a sync", async () => {
    const server = fakeAccountServer();
    const desktop = pc(server, "DESKTOP");
    await desktop.sync.join(desktopSave());
    expect(desktop.heard.holds).toBeNull();

    server.setHolds({ notes: false, softwareTime: true });
    await desktop.sync.run(desktopSave(), { pull: true });
    expect(desktop.heard.holds).toEqual({ notes: false, softwareTime: true });
  });

  it("has no software time once the player takes it out, and its PCs settle without sending anything", async () => {
    const server = fakeAccountServer();
    const desktop = pc(server, "DESKTOP");
    await desktop.sync.join(desktopSave());
    await server.api("LAPTOP").push([
      {
        kind: "tool-time",
        key: `${LAPTOP}:2026-11:discord.exe`,
        baseVersion: 0,
        content: { days: { "2026-11-20": 1200 } },
      },
    ]);
    // As the app runs: what other PCs changed is taken.
    const app = { saved: () => desktopSave(), load: () => {} };
    await desktop.sync.run(desktopSave(), { pull: true, app });
    expect(softwareTimeIn(server)).toHaveLength(2);

    server.setHolds({ notes: true, softwareTime: false });
    expect(softwareTimeIn(server)).toEqual([]);

    // The desktop hears of it and has nothing to send or to delete.
    server.requests.length = 0;
    const run = await desktop.sync.run(desktopSave(), { pull: true, app });
    expect(run.status.state).toBe("synced");
    expect(sentKeys(server)).toEqual([]);
    expect(desktop.heard.holds).toEqual({ notes: true, softwareTime: false });
    // What it knew of the other PC's count is forgotten.
    expect(await desktop.sync.accountContents("tool-time")).toEqual(new Map());

    // A laptop that has not heard yet sends its count: not kept.
    await server.api("LAPTOP").push([
      {
        kind: "tool-time",
        key: `${LAPTOP}:2026-12:discord.exe`,
        baseVersion: 0,
        content: { days: { "2026-12-01": 60 } },
      },
    ]);
    expect(softwareTimeIn(server)).toEqual([]);
    expect(
      (await desktop.sync.run(desktopSave(), { pull: true, app })).status,
    ).toMatchObject({ state: "synced" });
    // Nothing else went with it.
    expect(journalOf(server)).toEqual({ note: "Bow build", tier: "S" });
    expect(server.content("session", "1")).toMatchObject({ id: 1 });
  });

  // Rule 5: "so the account loses them". A PC keeps the newest sessions;
  // the account keeps all of them.
  it("loses the note of a session no PC holds any more: one folded into the PC's totals", async () => {
    const server = fakeAccountServer();
    const noted = (id: number) => ({
      ...session(id, day(id)),
      note: `Evening ${id}`,
    });
    const desktop = pc(server, "DESKTOP");
    await desktop.sync.join({
      installUuid: DESKTOP,
      sessions: [noted(1), noted(2)],
    });
    // An earlier version folded the first when the third came.
    const later = {
      installUuid: DESKTOP,
      sessions: [noted(2), noted(3)],
      archivedSeconds: 1_800,
    };
    await desktop.sync.run(later, { pull: true });
    expect(server.content("session", "1")).toMatchObject({ note: "Evening 1" });

    server.setHolds({ notes: false, softwareTime: true });
    desktop.heard.holds = server.holds;
    const run = await desktop.sync.run(later, {
      pull: true,
      takeOutNotes: true,
    });

    expect(run.notesTakenOut).toBe(true);
    for (const id of ["1", "2", "3"]) {
      expect(server.content("session", id)).toMatchObject({ id: Number(id) });
      expect(server.content("session", id)).not.toHaveProperty("note");
    }
    // Done once: the next time nothing is sent.
    server.requests.length = 0;
    await desktop.sync.run(later, { pull: true, takeOutNotes: true });
    expect(pushes(server)).toEqual([]);
  });

  it("acts on a choice it hears of in the same sync", async () => {
    const server = fakeAccountServer();
    const desktop = pc(server, "DESKTOP");
    await desktop.sync.join(desktopSave());

    server.setHolds({ notes: false, softwareTime: false });
    await desktop.sync.run(desktopSave(), { pull: true });
    expect(journalOf(server)).toEqual({ tier: "S" });
    expect(softwareTimeIn(server)).toEqual([]);
  });

  it("loses its notes when the player takes them out, and gets them back when they are put in again", async () => {
    const server = fakeAccountServer();
    const desktop = pc(server, "DESKTOP");
    let saved = desktopSave();
    const app = {
      saved: () => saved,
      load: (next: Save) => {
        saved = next;
      },
    };
    const journal = { note: "Bow build", tier: "S" };
    await desktop.sync.join(saved);
    expect(journalOf(server)).toEqual(journal);

    // The server takes them out at once, before any PC syncs. This PC keeps
    // its own.
    server.setHolds({ notes: false, softwareTime: true });
    expect(journalOf(server)).toEqual({ tier: "S" });
    for (let run = 0; run < 2; run += 1) {
      await desktop.sync.run(saved, { pull: true, app });
      expect(journalOf(server)).toEqual({ tier: "S" });
      expect(saved.gameJournals).toEqual({ "igdb:113112": journal });
    }

    server.setHolds({ notes: true, softwareTime: true });
    await desktop.sync.run(saved, { pull: true, app });
    await desktop.sync.run(saved, { pull: true, app });
    expect(journalOf(server)).toEqual(journal);
  });
});

// docs/account-merge-plan.md, B6. The server refuses a whole request for one
// record over 100,000 bytes or with a NUL character in it, every time: the
// sync stopped for good. The PC leaves such a record out, sends the rest,
// and the sync state names it.
describe("one record the server refuses does not hold up the rest", () => {
  const JOURNAL = { kind: "journal", key: "igdb:113112" };
  const withNote = (note: string, extra: Save = {}) =>
    desktopSave({
      gameJournals: { "igdb:113112": { note, tier: "S" } },
      ...extra,
    });
  /** A note that makes the journal's record exactly this many bytes. */
  const noteFor = (bytes: number) =>
    "x".repeat(bytes - JSON.stringify({ note: "", tier: "S" }).length);

  it("leaves a record over 100,000 bytes out, sends the rest, and names it", async () => {
    const server = fakeAccountServer();
    const desktop = pc(server, "DESKTOP");

    const joined = await desktop.sync.join(withNote(noteFor(100_001)));

    expect(joined).toMatchObject({
      kind: "uploaded",
      sent: 7,
      status: {
        state: "synced",
        leftOut: [{ ...JOURNAL, reason: "too-large" }],
      },
    });
    expect(server.content("journal", "igdb:113112")).toBeUndefined();
    expect(server.content("session", "1")).toBeDefined();
    expect(server.content("session", "2")).toBeDefined();
    expect(server.content("shelf", "s1")).toBeDefined();
  });

  it("sends a record of exactly 100,000 bytes", async () => {
    const server = fakeAccountServer();
    const desktop = pc(server, "DESKTOP");

    const joined = await desktop.sync.join(withNote(noteFor(100_000)));

    expect(joined).toMatchObject({ kind: "uploaded", sent: 8 });
    expect("status" in joined && "leftOut" in joined.status).toBe(false);
    expect(server.content("journal", "igdb:113112")).toBeDefined();
  });

  it("counts bytes, not characters, and the account keeps what it had", async () => {
    const server = fakeAccountServer();
    const desktop = pc(server, "DESKTOP");
    // 40,000 times "ä" are 80,000 bytes; 60,000 times are 120,000.
    await desktop.sync.join(withNote("ä".repeat(40_000)));
    expect(server.content("journal", "igdb:113112")).toBeDefined();

    const result = await desktop.sync.run(
      withNote("ä".repeat(60_000), {
        sessions: [session(1, day(1)), session(2, day(2)), session(3, day(3))],
      }),
    );

    expect(result).toMatchObject({
      sent: 1,
      status: {
        state: "synced",
        leftOut: [{ ...JOURNAL, reason: "too-large" }],
      },
    });
    expect(server.content("session", "3")).toBeDefined();
    expect(server.content("journal", "igdb:113112")).toEqual({
      note: "ä".repeat(40_000),
      tier: "S",
    });
  });

  it("leaves a record with a NUL character out", async () => {
    const server = fakeAccountServer();
    const desktop = pc(server, "DESKTOP");

    const joined = await desktop.sync.join(
      desktopSave({
        sessions: [
          session(1, day(1)),
          { ...session(2, day(2)), note: "boss\u0000down" },
        ],
      }),
    );

    expect(joined).toMatchObject({
      kind: "uploaded",
      status: {
        state: "synced",
        leftOut: [{ kind: "session", key: "2", reason: "not-text" }],
      },
    });
    expect(server.content("session", "1")).toBeDefined();
    expect(server.content("session", "2")).toBeUndefined();
  });

  it("sends text that only looks like a NUL character", async () => {
    const server = fakeAccountServer();
    const desktop = pc(server, "DESKTOP");

    // A backslash, the letter u and four zeros, as a player can type them.
    const joined = await desktop.sync.join(withNote("\\u0000"));

    expect(joined).toMatchObject({ kind: "uploaded", sent: 8 });
    expect(server.content("journal", "igdb:113112")).toEqual({
      note: "\\u0000",
      tier: "S",
    });
  });

  it("names it on every run while it does not fit, and sends it once it does", async () => {
    const server = fakeAccountServer();
    const desktop = pc(server, "DESKTOP");
    await desktop.sync.join(withNote(noteFor(100_001)));

    server.requests.length = 0;
    const again = await desktop.sync.run(withNote(noteFor(100_001)));
    expect(again).toMatchObject({
      sent: 0,
      status: {
        state: "synced",
        leftOut: [{ ...JOURNAL, reason: "too-large" }],
      },
    });
    expect(pushes(server)).toEqual([]);

    const shorter = await desktop.sync.run(withNote("Bow build"));
    expect(shorter).toMatchObject({ sent: 1, status: { state: "synced" } });
    expect("leftOut" in shorter.status).toBe(false);
    expect(server.content("journal", "igdb:113112")).toEqual({
      note: "Bow build",
      tier: "S",
    });
  });

  it("does not hold up a library that is added to an account", async () => {
    const server = fakeAccountServer();
    await pc(server, "DESKTOP").sync.join(desktopSave());
    const laptop = pc(server, "LAPTOP");

    const joined = await laptop.sync.join(
      {
        installUuid: LAPTOP,
        sessions: [session(11, day(5))],
        gameJournals: { "igdb:1942": { note: "x".repeat(100_001) } },
      },
      { add: true },
    );

    expect(joined.kind).toBe("added");
    expect(server.content("session", "11")).toBeDefined();
    expect(server.content("journal", "igdb:1942")).toBeUndefined();
    // The PC keeps it, and the next run names it.
    const saved = joined.kind === "added" ? joined.saved : {};
    expect(saved.gameJournals).toHaveProperty(["igdb:1942"]);
    const next = await laptop.sync.run(saved);
    expect(next.status).toMatchObject({
      state: "synced",
      leftOut: [{ kind: "journal", key: "igdb:1942", reason: "too-large" }],
    });
  });
});

// docs/account-merge-plan.md, B7. The server's database is restored from a
// backup: the account is back at an earlier state, and every PC knows more
// than the account. A PC notices it by an answer whose version is below
// what it has read, and brings the account forward to what it knew. Nothing
// changes on the PC.
describe("the server's database is set back", () => {
  const journal = (note: string) => ({ "igdb:113112": { note, tier: "S" } });
  const live = (server: ReturnType<typeof fakeAccountServer>, kind: string) =>
    [...server.records.values()]
      .filter((record) => record.kind === kind && !record.deleted)
      .map((record) => record.key)
      .sort();

  /** The desktop synced, the server made its backup, and the desktop went
   *  on: session 2 deleted, session 3 played, the note rewritten. */
  async function wentOnAfterTheBackup() {
    const server = fakeAccountServer();
    const desktop = pc(server, "DESKTOP");
    await desktop.sync.join(desktopSave());
    const backup = server.backup();
    const now = desktopSave({
      sessions: [session(3, day(3)), session(1, day(1))],
      gameJournals: journal("Spear build"),
    });
    // The account has the delete after this: it is no longer noted.
    await desktop.sync.run({ ...now, ...removed(2) });
    expect(live(server, "session")).toEqual(["1", "3"]);
    return { server, desktop, backup, now };
  }

  it("brings the account forward again: what it lost is back, what was deleted since is deleted again", async () => {
    const { server, desktop, backup, now } = await wentOnAfterTheBackup();
    const firstSession = server.records.get("session 1");

    server.restore(backup);
    expect(live(server, "session")).toEqual(["1", "2"]);
    expect(server.content("journal", "igdb:113112")).toMatchObject({
      note: "Bow build",
    });
    const result = await desktop.sync.run(now, { pull: true });

    expect(result).toMatchObject({
      status: { state: "synced" },
      broughtForward: true,
    });
    expect(live(server, "session")).toEqual(["1", "3"]);
    // The note as this PC has it: not the old one, and not both.
    expect(server.content("journal", "igdb:113112")).toEqual({
      note: "Spear build",
      tier: "S",
    });
    // What the account still had as this PC knows it was not sent again.
    expect(server.records.get("session 1")).toEqual(firstSession);
    expect(server.content("shelf", "s1")).toBeDefined();

    server.requests.length = 0;
    const again = await desktop.sync.run(now, { pull: true });
    expect(again).toMatchObject({ sent: 0, status: { state: "synced" } });
    expect("broughtForward" in again).toBe(false);
    expect(pushes(server)).toEqual([]);
  });

  it("notices it by the answer to a change it sends, too", async () => {
    const { server, desktop, backup, now } = await wentOnAfterTheBackup();
    server.restore(backup);
    const played = {
      ...now,
      sessions: [session(4, day(4)), session(3, day(3)), session(1, day(1))],
    };

    // No pull is due: only the new session goes out.
    const result = await desktop.sync.run(played, { pull: false });

    expect(result).toMatchObject({
      status: { state: "synced" },
      broughtForward: true,
    });
    expect(live(server, "session")).toEqual(["1", "3", "4"]);
    expect(server.content("journal", "igdb:113112")).toMatchObject({
      note: "Spear build",
    });
  });

  it("sends again what it does not hold itself: a session it folded into its totals since", async () => {
    const server = fakeAccountServer();
    // An earlier version kept two sessions; the account keeps them all.
    const desktop = pc(server, "DESKTOP");
    const save = (...ids: number[]) =>
      desktopSave({
        sessionRule: undefined,
        sessions: ids.map((id) => session(id, day(id))),
        archivedSeconds: 1_800 * (Math.min(...ids) - 1),
      });
    await desktop.sync.join(save(2, 1));
    const backup = server.backup();
    await desktop.sync.run(save(3, 2));
    await desktop.sync.run(save(5, 4));
    expect(live(server, "session")).toEqual(["1", "2", "3", "4", "5"]);

    server.restore(backup);
    expect(live(server, "session")).toEqual(["1", "2"]);
    const result = await desktop.sync.run(save(5, 4), { pull: true });

    expect(result).toMatchObject({
      status: { state: "synced" },
      broughtForward: true,
    });
    // Session 3 is nowhere on this PC but in its totals, and it is back.
    expect(live(server, "session")).toEqual(["1", "2", "3", "4", "5"]);
    expect(server.content("session", "3")).toMatchObject({ id: 3 });
  });

  it("leaves a second PC with nothing to send that the first one brought back, and keeps what only it has", async () => {
    const server = fakeAccountServer();
    const desktop = pc(server, "DESKTOP");
    const laptop = pc(server, "LAPTOP");
    await desktop.sync.join(desktopSave());
    // The laptop takes the account's library, and plays session 7.
    const taken = await laptop.sync.join({ installUuid: LAPTOP });
    if (taken.kind !== "take") throw new Error(taken.kind);
    const backup = server.backup();
    const laptopNow = {
      ...taken.saved,
      sessions: [
        session(8, day(8)),
        session(7, day(7)),
        session(2, day(2)),
        session(1, day(1)),
      ],
    };
    await laptop.sync.run(laptopNow);
    const desktopNow = desktopSave({
      sessions: [session(3, day(3)), session(2, day(2)), session(1, day(1))],
    });
    await desktop.sync.run(desktopNow, { pull: false });

    server.restore(backup);
    const first = await desktop.sync.run(desktopNow, { pull: true });
    expect(first).toMatchObject({ broughtForward: true });
    expect(live(server, "session")).toEqual(["1", "2", "3"]);

    server.requests.length = 0;
    const second = await laptop.sync.run(laptopNow, { pull: true });
    expect(second).toMatchObject({
      status: { state: "behind" },
      broughtForward: true,
    });
    // Only its own sessions went out; the desktop's session 3 is news to it.
    expect(sentKeys(server).sort()).toEqual(["session 7", "session 8"]);
    expect(live(server, "session")).toEqual(["1", "2", "3", "7", "8"]);
    expect([...server.records.values()].some((record) => record.deleted)).toBe(
      false,
    );
  });

  it("takes a delete another PC made again after the account went back", async () => {
    const server = fakeAccountServer();
    const desktop = pc(server, "DESKTOP");
    const laptop = pc(server, "LAPTOP");
    await desktop.sync.join(desktopSave());
    const taken = await laptop.sync.join({ installUuid: LAPTOP });
    if (taken.kind !== "take") throw new Error(taken.kind);
    const backup = server.backup();
    // After the backup: the laptop plays sessions 7 and 8, then the desktop
    // deletes session 2. The laptop never heard of that delete.
    const laptopSaved = {
      ...taken.saved,
      sessions: [
        session(8, day(8)),
        session(7, day(7)),
        session(2, day(2)),
        session(1, day(1)),
      ],
    };
    await laptop.sync.run(laptopSaved);
    const desktopNow = desktopSave({
      sessions: [session(1, day(1))],
      ...removed(2),
    });
    await desktop.sync.run(desktopNow, { pull: false });

    server.restore(backup);
    // PlayCounter was closed and opened again in between: what the desktop
    // knows of the account is what it wrote down.
    await desktop.restart();
    await desktop.sync.run(desktopNow, { pull: true });
    expect(live(server, "session")).toEqual(["1"]);

    const app = { saved: laptopSaved as Save };
    const result = await laptop.sync.run(app.saved, {
      pull: true,
      app: {
        saved: () => app.saved,
        load: (next: Save) => {
          app.saved = next;
        },
      },
    });

    expect(result).toMatchObject({
      status: { state: "synced" },
      broughtForward: true,
    });
    // The desktop's delete counts; the laptop's own sessions are back.
    expect(
      (app.saved.sessions as { id: number }[]).map((item) => item.id),
    ).toEqual([8, 7, 1]);
    expect(live(server, "session")).toEqual(["1", "7", "8"]);
  });

  it("changes nothing when the connection breaks while it brings the account forward, and does it with the next sync", async () => {
    const { server, desktop, backup, now } = await wentOnAfterTheBackup();
    server.restore(backup);
    // The answer that shows it arrives; the next request does not.
    server.failing = "offline";
    server.failAfter = 1;

    const broken = await desktop.sync.run(now, { pull: true });
    expect(broken).toMatchObject({ status: { state: "offline" } });
    expect(live(server, "session")).toEqual(["1", "2"]);

    server.failing = null;
    server.failAfter = Infinity;
    const result = await desktop.sync.run(now, { pull: true });
    expect(result).toMatchObject({
      status: { state: "synced" },
      broughtForward: true,
    });
    expect(live(server, "session")).toEqual(["1", "3"]);
    expect(server.content("journal", "igdb:113112")).toMatchObject({
      note: "Spear build",
    });
  });

  it("sends its totals again as it first sent them, never what they have grown to", async () => {
    const server = fakeAccountServer();
    const desktop = pc(server, "DESKTOP");
    const save = (archived: number, ...ids: number[]) =>
      desktopSave({
        // An earlier version, which kept two sessions.
        sessionRule: undefined,
        sessions: ids.map((id) => session(id, day(id))),
        archivedSeconds: archived,
        archivedGameSeconds: { "igdb:119171": archived },
      });
    const empty = server.backup();
    // 2 hours from before the account; sessions 1 and 2 are listed.
    await desktop.sync.join(save(7_200, 2, 1));
    expect(server.content("folded", DESKTOP)).toMatchObject({
      archivedSeconds: 7_200,
    });
    // Sessions 3 and 4 are played: 1 and 2 leave the list, and their hour
    // is in this PC's totals now.
    await desktop.sync.run(save(7_200 + 3_600, 4, 3));

    server.restore(empty);
    const result = await desktop.sync.run(save(7_200 + 3_600, 4, 3), {
      pull: true,
    });

    expect(result).toMatchObject({
      status: { state: "synced" },
      broughtForward: true,
    });
    // The totals as this PC first sent them, and sessions 1 and 2 as
    // sessions: their hour is in the account once.
    expect(server.content("folded", DESKTOP)).toEqual({
      archivedSeconds: 7_200,
      archivedGameSeconds: { "igdb:119171": 7_200 },
    });
    expect(live(server, "session")).toEqual(["1", "2", "3", "4"]);
  });

  it("fills an account that went back to nothing", async () => {
    const server = fakeAccountServer();
    const desktop = pc(server, "DESKTOP");
    const empty = server.backup();
    await desktop.sync.join(desktopSave());

    server.restore(empty);
    const result = await desktop.sync.run(desktopSave(), { pull: true });

    expect(result).toMatchObject({
      status: { state: "synced" },
      broughtForward: true,
    });
    expect(live(server, "session")).toEqual(["1", "2"]);
    expect(server.content("journal", "igdb:113112")).toEqual({
      note: "Bow build",
      tier: "S",
    });
  });
});

// docs/account-merge-plan.md, Part A, rule 1 says it for a sign-in: play on
// the PlayStation that two running PCs both saw live is one session, the
// longer. Found 2026-12-01: while both PCs are signed in, each sent its own
// session and took the other's, and the evening stood in History twice.
describe("two running PCs both saw the same play on the PlayStation", () => {
  const evening = (
    id: number,
    startedAt: string,
    minutes: number,
    extra: Save = {},
  ) => ({
    ...session(id, startedAt, minutes),
    exeName: "PPSA04609_00",
    origin: "playstation",
    console: "PS5",
    ...extra,
  });
  type Running = ReturnType<typeof runningPc>;
  /** A PC whose app runs: what it holds, and a sync that loads into it. */
  function runningPc(
    server: ReturnType<typeof fakeAccountServer>,
    name: string,
  ) {
    const machine = pc(server, name);
    const app = { saved: {} as Save };
    return Object.assign(machine, {
      app,
      syncNow: () =>
        machine.sync.run(app.saved, {
          pull: true,
          app: {
            saved: () => app.saved,
            load: (next: Save) => {
              app.saved = next;
            },
          },
        }),
    });
  }
  /** Both PCs on one account, each holding sessions 1 and 2. */
  async function twoPcs() {
    const server = fakeAccountServer();
    const desktop = runningPc(server, "DESKTOP");
    const laptop = runningPc(server, "LAPTOP");
    desktop.app.saved = desktopSave();
    await desktop.sync.join(desktop.app.saved);
    const taken = await laptop.sync.join({ installUuid: LAPTOP });
    if (taken.kind !== "take") throw new Error(taken.kind);
    laptop.app.saved = taken.saved;
    return { server, desktop, laptop };
  }
  const plays = (machine: Running, ...played: Save[]) => {
    machine.app.saved = {
      ...machine.app.saved,
      sessions: [...played, ...(machine.app.saved.sessions as Save[])],
    };
  };
  /** Each PC syncs until nothing is left to send or take. */
  async function settle(...machines: Running[]) {
    for (let round = 0; round < 3; round += 1) {
      for (const machine of machines) await machine.syncNow();
    }
  }
  const held = (machine: Running) =>
    (machine.app.saved.sessions as { id: number }[])
      .map((item) => item.id)
      .sort((left, right) => left - right);
  const inAccount = (server: ReturnType<typeof fakeAccountServer>) =>
    [...server.records.values()]
      .filter((record) => record.kind === "session" && !record.deleted)
      .map((record) => Number(record.key))
      .sort((left, right) => left - right);

  it("keeps one session on both PCs and in the account: the longer", async () => {
    const { server, desktop, laptop } = await twoPcs();
    // 20:00 to 23:00 on the PS5. The desktop saw 178 minutes of it, the
    // laptop all 180.
    plays(desktop, evening(31, "2026-11-20T20:01:00.000Z", 178));
    plays(laptop, evening(32, "2026-11-20T20:00:00.000Z", 180));

    await settle(desktop, laptop);

    expect(held(desktop)).toEqual([1, 2, 32]);
    expect(held(laptop)).toEqual([1, 2, 32]);
    expect(inAccount(server)).toEqual([1, 2, 32]);
  });

  it("keeps the same one whichever PC syncs first", async () => {
    const { server, desktop, laptop } = await twoPcs();
    plays(desktop, evening(31, "2026-11-20T20:01:00.000Z", 178));
    plays(laptop, evening(32, "2026-11-20T20:00:00.000Z", 180));

    await settle(laptop, desktop);

    expect(held(desktop)).toEqual([1, 2, 32]);
    expect(held(laptop)).toEqual([1, 2, 32]);
    expect(inAccount(server)).toEqual([1, 2, 32]);
  });

  it("keeps the one both PCs agree on when both saw it for the same time", async () => {
    const { server, desktop, laptop } = await twoPcs();
    plays(desktop, evening(31, "2026-11-20T20:00:10.000Z", 180));
    plays(laptop, evening(32, "2026-11-20T20:00:00.000Z", 180));

    await settle(desktop, laptop);

    expect(held(desktop)).toEqual(held(laptop));
    expect(held(desktop)).toHaveLength(3);
    expect(inAccount(server)).toEqual(held(desktop));
  });

  it("keeps the whole evening when one PC saw it in two parts", async () => {
    const { server, desktop, laptop } = await twoPcs();
    // The laptop lost Sony for some minutes at nine.
    plays(desktop, evening(41, "2026-11-20T20:00:00.000Z", 180));
    plays(
      laptop,
      evening(43, "2026-11-20T21:10:00.000Z", 110),
      evening(42, "2026-11-20T20:00:00.000Z", 60),
    );

    await settle(laptop, desktop);

    expect(held(desktop)).toEqual([1, 2, 41]);
    expect(held(laptop)).toEqual([1, 2, 41]);
    expect(inAccount(server)).toEqual([1, 2, 41]);
  });

  it("settles it on the PC that hears of it, without waiting for the other PC", async () => {
    const { server, desktop, laptop } = await twoPcs();
    plays(desktop, evening(31, "2026-11-20T20:01:00.000Z", 178));
    plays(laptop, evening(32, "2026-11-20T20:00:00.000Z", 180));
    await laptop.syncNow();

    // The laptop is switched off. The desktop sends its shorter session,
    // hears of the longer one, and takes its own back.
    await desktop.syncNow();

    expect(held(desktop)).toEqual([1, 2, 32]);
    expect(inAccount(server)).toEqual([1, 2, 32]);
  });

  it("settles an evening in two parts on the PC that saw the parts, by itself", async () => {
    const { server, desktop, laptop } = await twoPcs();
    plays(desktop, evening(41, "2026-11-20T20:00:00.000Z", 180));
    plays(
      laptop,
      evening(43, "2026-11-20T21:10:00.000Z", 110),
      evening(42, "2026-11-20T20:00:00.000Z", 60),
    );
    await desktop.syncNow();

    await laptop.syncNow();

    expect(held(laptop)).toEqual([1, 2, 41]);
    expect(inAccount(server)).toEqual([1, 2, 41]);
  });

  it("leaves two evenings two, and two games two", async () => {
    const { server, desktop, laptop } = await twoPcs();
    plays(desktop, evening(51, "2026-11-20T20:00:00.000Z", 120));
    plays(
      laptop,
      // The next evening, and another game on the same evening.
      evening(52, "2026-11-21T20:00:00.000Z", 120),
      evening(53, "2026-11-20T20:30:00.000Z", 60, {
        gameId: 1942,
        gameName: "The Witcher 3",
      }),
    );

    await settle(desktop, laptop);

    expect(held(desktop)).toEqual([1, 2, 51, 52, 53]);
    expect(held(laptop)).toEqual([1, 2, 51, 52, 53]);
    expect(inAccount(server)).toEqual([1, 2, 51, 52, 53]);
  });

  it("leaves a session of the PC and one logged by hand alone, also at the same time", async () => {
    const { server, desktop, laptop } = await twoPcs();
    plays(desktop, evening(61, "2026-11-20T20:00:00.000Z", 120));
    plays(
      laptop,
      // Played on the laptop itself, and an evening typed in by hand.
      session(62, "2026-11-20T20:10:00.000Z", 60),
      { ...session(63, "2026-11-20T20:00:00.000Z", 90), origin: "manual" },
    );

    await settle(desktop, laptop);

    expect(held(desktop)).toEqual([1, 2, 61, 62, 63]);
    expect(held(laptop)).toEqual([1, 2, 61, 62, 63]);
    expect(inAccount(server)).toEqual([1, 2, 61, 62, 63]);
  });
});

it("retries the entire failed transaction before advancing the durable cursor", async () => {
  const server = fakeAccountServer();
  const desktop = pc(server, "DESKTOP");
  const store = memorySyncState();
  const make = () => createAccountSync({ api: server.api("LAPTOP"), store });
  const laptop = make();
  await desktop.sync.join(desktopSave());
  const joined = await laptop.join({ installUuid: LAPTOP });
  if (joined.kind !== "take") throw new Error("expected download");
  let current = joined.saved;
  const app = {
    saved: () => current,
    load: (next: Save) => {
      current = next;
    },
  };
  await laptop.run(current, { app, pull: true });
  await desktop.sync.run(
    desktopSave({
      sessions: [session(1, day(1)), session(2, day(2)), session(3, day(3))],
      gameJournals: { "igdb:113112": { note: "updated" } },
    }),
  );
  vi.spyOn(store, "save").mockRejectedValueOnce(
    new Error("transaction aborted"),
  );
  await expect(laptop.run(current, { app, pull: true })).rejects.toThrow(
    "aborted",
  );
  expect((await store.load()).cursor).toBeLessThan(server.version);
  expect((await laptop.run(current, { app, pull: true })).status.state).toBe(
    "synced",
  );
  const durable = await store.load();
  expect(durable.cursor).toBe(server.version);
  for (const id of ["session 3", "journal igdb:113112"]) {
    expect(durable.records.get(id)?.version).toBe(
      server.records.get(id)?.version,
    );
    expect((await store.contents([id])).get(id)).toEqual(
      server.records.get(id)?.content,
    );
  }
  const restart = make();
  expect((await restart.run(current, { app, pull: true })).sent).toBe(0);
});
