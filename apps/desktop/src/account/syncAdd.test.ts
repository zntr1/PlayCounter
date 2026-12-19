import { describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(),
  convertFileSrc: (value: string) => value,
}));
vi.mock("@tauri-apps/api/app", () => ({ getVersion: vi.fn() }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn(), save: vi.fn() }));

import { fakeAccountServer } from "./__fixtures__/fakeAccountServer";
import { addPreview } from "@playcounter/core/account/addPreview";
import {
  createAccountSync,
  type JoinStep,
} from "@playcounter/core/account/sync";
import { memorySyncState } from "@playcounter/core/account/syncState";

// Written from docs/account-merge-plan.md, Part A and "For step 4: how the
// two flows are meant": a PC that has a library signs in to an account that
// has one, and its library is added. Both end with both.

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
type Server = ReturnType<typeof fakeAccountServer>;

/** The PC the account was made on. */
function desktopSave(extra: Save = {}): Save {
  return {
    installUuid: DESKTOP,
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
    ...extra,
  };
}

/** A PC that was used without an account: a library of its own. */
function laptopSave(extra: Save = {}): Save {
  return {
    installUuid: LAPTOP,
    settings: { theme: "light", contentScale: 0.9 },
    sessions: [session(91, day(10), 40), session(90, day(9), 20)],
    gameJournals: {
      "igdb:113112": { note: "Try the spear" },
      "igdb:555": { tier: "A" },
    },
    personalShelves: [{ id: "s9", name: "Couch" }],
    launchTargets: [{ exeName: "other.exe", path: "C:\\Laptop\\other.exe" }],
    ...extra,
  };
}

function pc(
  server: Server,
  name: string,
  options: { sessionLimit?: number } = {},
) {
  const store = memorySyncState();
  const make = () =>
    createAccountSync({
      api: server.api(name),
      store,
      now: () => Date.parse("2026-11-22T10:00:00.000Z"),
      sessionLimit: options.sessionLimit ?? 2_500,
    });
  const machine = {
    sync: make(),
    /** The app is closed and opened again. */
    async restart() {
      machine.sync = make();
      await machine.sync.load();
    },
  };
  return machine;
}

/** A PC whose app runs, for taking what the other PC added. */
function running(server: Server, name: string, saved: Save) {
  const machine = pc(server, name);
  const app = { saved, loads: 0 };
  return Object.assign(machine, {
    app,
    syncNow: () =>
      machine.sync.run(app.saved, {
        pull: true,
        app: {
          saved: () => app.saved,
          load: (next: Save) => {
            app.loads += 1;
            app.saved = next;
          },
        },
      }),
  });
}

const pushes = (server: Server) =>
  server.requests.flatMap((request) =>
    "push" in request ? [request.push] : [],
  );
const sent = (server: Server) => pushes(server).flat();
const sentKeys = (server: Server) =>
  sent(server).map((change) => `${change.kind} ${change.key}`);
const ids = (saved: Save) =>
  (saved.sessions as { id: number }[]).map((entry) => entry.id);

/** The account exists, made on the desktop, and the desktop's app runs. */
async function account(extra: Save = {}) {
  const server = fakeAccountServer();
  const desktop = running(server, "DESKTOP", desktopSave(extra));
  await desktop.sync.join(desktop.app.saved);
  server.requests.length = 0;
  return { server, desktop };
}

/** The laptop signs in and says yes to adding its library. */
async function add(
  server: Server,
  saved: Save = laptopSave(),
  options: { sessionLimit?: number } = {},
) {
  const laptop = pc(server, "LAPTOP", options);
  const joined = await laptop.sync.join(saved, {
    add: true,
    confirm: async () => true,
  });
  if (joined.kind !== "added") {
    throw new Error(`expected the library to be added, got ${joined.kind}`);
  }
  return { laptop, joined };
}

describe("a PC with a library of its own signs in to an account that has one", () => {
  it("is asked with what would be added, and changes nothing on a no", async () => {
    const { server } = await account();
    const laptop = pc(server, "LAPTOP");
    const asked: JoinStep[] = [];
    const joined = await laptop.sync.join(laptopSave(), {
      add: true,
      confirm: async (step) => {
        asked.push(step);
        return false;
      },
    });

    expect(joined).toEqual({ kind: "cancelled" });
    expect(asked).toHaveLength(1);
    const step = asked[0];
    if (step.kind !== "add") throw new Error(`asked "${step.kind}"`);
    // Two sessions of 30 minutes in the account; 20 and 40 minutes here.
    expect(step.account).toEqual({ sessions: 2, trackedSeconds: 3_600 });
    expect(step.here).toEqual({ sessions: 2, trackedSeconds: 3_600 });
    // The window counts from the two libraries themselves.
    const sorted = (list: number[]) => [...list].sort((a, b) => a - b);
    expect(sorted(ids(step.there))).toEqual([1, 2]);
    expect(sorted(ids(step.joined))).toEqual([1, 2, 90, 91]);
    expect(step.report.kinds.session).toMatchObject({ added: 2, same: 0 });
    expect(step.report.sessionSeconds).toBe(3_600);

    expect(pushes(server)).toEqual([]);
    expect(server.content("session", "90")).toBeUndefined();
    // A later run of this PC sends nothing by mistake: it knows no account.
    await laptop.restart();
    expect(server.records.get("session 1")).toMatchObject({ deleted: false });
  });

  it("adds its library: this PC, the account and the other PC end with both", async () => {
    const { server, desktop } = await account();
    const { joined } = await add(server);

    // This PC.
    expect(ids(joined.saved)).toEqual([91, 90, 2, 1]);
    expect(joined.saved.gameJournals).toEqual({
      "igdb:113112": { note: "Bow build\n\nTry the spear", tier: "S" },
      "igdb:555": { tier: "A" },
    });
    expect(joined.saved.personalShelves).toEqual([
      { id: "s1", name: "Roguelikes" },
      { id: "s9", name: "Couch" },
    ]);
    // What only this PC knows stays its own; the language is the account's.
    expect(joined.saved.settings).toEqual({
      theme: "light",
      language: "de",
      contentScale: 0.9,
    });
    expect(joined.saved.installUuid).toBe(LAPTOP);
    expect(joined.saved.launchTargets).toEqual([
      { exeName: "other.exe", path: "C:\\Laptop\\other.exe" },
    ]);

    // The account.
    for (const key of ["1", "2", "90", "91"]) {
      expect(server.content("session", key)).toMatchObject({ id: Number(key) });
    }
    expect(server.content("journal", "igdb:113112")).toEqual({
      note: "Bow build\n\nTry the spear",
      tier: "S",
    });
    expect(server.content("shelf", "s9")).toEqual({ id: "s9", name: "Couch" });

    // The other PC, while its app runs.
    expect(await desktop.syncNow()).toMatchObject({
      status: { state: "synced" },
    });
    expect(ids(desktop.app.saved).sort((a, b) => a - b)).toEqual([
      1, 2, 90, 91,
    ]);
    expect(desktop.app.saved.gameJournals).toEqual(joined.saved.gameJournals);
    expect(desktop.app.saved.personalShelves).toEqual(
      joined.saved.personalShelves,
    );
  });

  it("sends only what the account lacks, and what changed on top of the account's version", async () => {
    const { server } = await account();
    const journalVersion = server.records.get("journal igdb:113112")!.version;
    await add(server);

    expect(sentKeys(server).sort()).toEqual(
      [
        "session 90",
        "session 91",
        "journal igdb:113112",
        "journal igdb:555",
        "shelf s9",
        "order shelf",
      ].sort(),
    );
    const journal = sent(server).find((change) => change.key === "igdb:113112");
    expect(journal?.baseVersion).toBe(journalVersion);
    const fresh = sent(server).find((change) => change.key === "90");
    expect(fresh?.baseVersion).toBe(0);
  });

  it("sends nothing a second time once the app loaded the joined library, and then only what the player changes", async () => {
    const { server } = await account();
    const { laptop, joined } = await add(server);
    server.requests.length = 0;

    await laptop.restart();
    expect(await laptop.sync.run(joined.saved)).toMatchObject({
      sent: 0,
      status: { state: "synced" },
    });
    expect(pushes(server)).toEqual([]);

    const played = {
      ...joined.saved,
      sessions: [session(92, day(11)), ...(joined.saved.sessions as unknown[])],
    };
    expect((await laptop.sync.run(played)).sent).toBe(1);
    expect(sentKeys(server)).toEqual(["session 92"]);
  });

  it("says how far the upload is", async () => {
    const { server } = await account();
    const laptop = pc(server, "LAPTOP");
    const progress: [number, number][] = [];
    await laptop.sync.join(laptopSave(), {
      add: true,
      confirm: async () => true,
      onProgress: (done, total) => progress.push([done, total]),
    });
    expect(progress.at(-1)).toEqual([6, 6]);
  });

  it("takes only the account's library on the second answer, and adds nothing", async () => {
    const { server } = await account();
    const laptop = pc(server, "LAPTOP");
    const joined = await laptop.sync.join(laptopSave(), {
      add: true,
      confirm: async () => "replace",
    });

    expect(joined.kind).toBe("take");
    if (joined.kind !== "take") return;
    expect(ids(joined.saved)).toEqual([2, 1]);
    expect(joined.saved.personalShelves).toEqual([
      { id: "s1", name: "Roguelikes" },
    ]);
    expect(pushes(server)).toEqual([]);
    expect(server.content("session", "90")).toBeUndefined();
  });

  it("asks a PC that has no library as before: the account's library arrives", async () => {
    const { server } = await account();
    const laptop = pc(server, "LAPTOP");
    const asked: string[] = [];
    const joined = await laptop.sync.join(
      {
        installUuid: LAPTOP,
        settings: { theme: "light" },
        // Found by the scan, never played: no library of its own.
        exeCache: [
          { exeName: "notepad.exe", state: "unmatched", lastCheckedAt: day(3) },
        ],
      },
      {
        add: true,
        confirm: async (step) => {
          asked.push(step.kind);
          return true;
        },
      },
    );
    expect(asked).toEqual(["replace"]);
    expect(joined.kind).toBe("take");
    expect(pushes(server)).toEqual([]);
  });

  it("never adds a visit's PC to the account", async () => {
    const { server } = await account();
    const laptop = pc(server, "LAPTOP");
    const joined = await laptop.sync.join(laptopSave(), {
      add: true,
      visit: true,
    });
    expect(joined.kind).toBe("take");
    expect(pushes(server)).toEqual([]);
  });

  it("only replaces where the caller does not offer to add: a PC that fell behind", async () => {
    const { server } = await account();
    const laptop = pc(server, "LAPTOP");
    const asked: string[] = [];
    await laptop.sync.join(laptopSave(), {
      confirm: async (step) => {
        asked.push(step.kind);
        return false;
      },
    });
    expect(asked).toEqual(["replace"]);
  });
});

describe("before anything of this PC changes", () => {
  it("writes a backup file after the yes and before the first record is sent", async () => {
    const { server } = await account();
    const laptop = pc(server, "LAPTOP");
    const events: string[] = [];
    const joined = await laptop.sync.join(laptopSave(), {
      add: true,
      confirm: async () => {
        events.push("asked");
        return true;
      },
      backUp: async () => {
        events.push(`backup, ${pushes(server).length} sent`);
        return "C:\\backups\\laptop.json";
      },
    });
    expect(events).toEqual(["asked", "backup, 0 sent"]);
    expect(joined).toMatchObject({
      kind: "added",
      backupPath: "C:\\backups\\laptop.json",
    });
  });

  it("adds nothing while the backup file cannot be written", async () => {
    const { server } = await account();
    const laptop = pc(server, "LAPTOP");
    const joined = await laptop.sync.join(laptopSave(), {
      add: true,
      confirm: async () => true,
      backUp: async () => {
        throw new Error("disk full");
      },
    });
    expect(joined.kind).toBe("failed");
    expect(pushes(server)).toEqual([]);
    expect(server.content("session", "90")).toBeUndefined();
  });
});

describe("what was deleted in the account", () => {
  it("stays deleted at a sign-in, also when the PC that signs in still has it", async () => {
    const { server, desktop } = await account();
    // The player deletes session 2 on the desktop.
    desktop.app.saved = desktopSave({ sessions: [session(1, day(1))] });
    await desktop.syncNow();
    expect(server.records.get("session 2")).toMatchObject({ deleted: true });

    // The laptop was set up from the desktop's backup: it has session 2 too.
    const laptop = pc(server, "LAPTOP");
    const asked: JoinStep[] = [];
    const joined = await laptop.sync.join(
      laptopSave({
        sessions: [session(90, day(9), 20), session(2, day(2))],
      }),
      {
        add: true,
        confirm: async (step) => {
          asked.push(step);
          return true;
        },
      },
    );
    if (joined.kind !== "added") throw new Error(joined.kind);
    expect(ids(joined.saved)).toEqual([90, 1]);
    expect(server.records.get("session 2")).toMatchObject({ deleted: true });
    const step = asked[0];
    expect(step.kind === "add" && step.report.kinds.session.deleted).toBe(1);

    // And it stays that way on the next runs.
    await laptop.restart();
    expect((await laptop.sync.run(joined.saved)).sent).toBe(0);
    expect(server.records.get("session 2")).toMatchObject({ deleted: true });
  });
});

describe("launcher hours go first", () => {
  it("sends a launcher game before the sessions, so an upload that breaks off never shows hours twice", async () => {
    const { server } = await account();
    await add(
      server,
      laptopSave({
        libraryImports: [
          {
            provider: "steam",
            externalId: "1145360",
            gameId: 119171,
            igdbId: 119171,
            source: "igdb",
            name: "Hades",
            coverUrl: "",
            importedAt: day(12),
            lastReadAt: day(12),
            providerSeconds: 36_000,
            linkedExeNames: ["hades.exe"],
            linkedExeSources: ["igdb"],
          },
        ],
      }),
    );
    const order = sentKeys(server);
    expect(order).toContain("import steam:1145360");
    expect(order.indexOf("import steam:1145360")).toBeLessThan(
      order.findIndex((key) => key.startsWith("session ")),
    );
  });
});

describe("totals of sessions that left History", () => {
  const desktopTotals = {
    archivedSeconds: 7_200,
    archivedGameSeconds: { "igdb:119171": 7_200 },
  };
  const laptopTotals = {
    archivedSeconds: 3_600,
    archivedGameSeconds: { "igdb:119171": 3_600 },
  };

  it("keeps this PC's totals in the account as its own record, and this PC ends with the sum", async () => {
    const { server } = await account(desktopTotals);
    const { joined } = await add(server, laptopSave(laptopTotals));

    expect(server.content("folded", LAPTOP)).toEqual(laptopTotals);
    expect(server.content("folded", DESKTOP)).toEqual(desktopTotals);
    expect(joined.saved.archivedSeconds).toBe(10_800);
    expect(joined.saved.archivedGameSeconds).toEqual({ "igdb:119171": 10_800 });
    // First of all: when the upload breaks off, they are in.
    expect(sentKeys(server)[0]).toBe(`folded ${LAPTOP}`);
  });

  it("never sends the sum, and never its own totals a second time", async () => {
    const { server } = await account(desktopTotals);
    const { laptop, joined } = await add(server, laptopSave(laptopTotals));
    server.requests.length = 0;

    await laptop.restart();
    expect((await laptop.sync.run(joined.saved)).sent).toBe(0);
    expect(sentKeys(server)).toEqual([]);
    expect(server.content("folded", LAPTOP)).toEqual(laptopTotals);
    expect(server.content("folded", DESKTOP)).toEqual(desktopTotals);
  });

  it("is added once by the other PC when it hears of it", async () => {
    const { server, desktop } = await account(desktopTotals);
    await add(server, laptopSave(laptopTotals));
    server.requests.length = 0;

    await desktop.syncNow();
    expect(desktop.app.saved.archivedSeconds).toBe(10_800);
    expect(desktop.app.saved.archivedGameSeconds).toEqual({
      "igdb:119171": 10_800,
    });

    // Not a second time: on the next run, and after a restart.
    await desktop.syncNow();
    await desktop.restart();
    await desktop.syncNow();
    expect(desktop.app.saved.archivedSeconds).toBe(10_800);
    // The desktop sends nothing for it: its own record stays what it was.
    expect(sentKeys(server)).toEqual([]);
    expect(server.content("folded", DESKTOP)).toEqual(desktopTotals);
  });

  it("never adds its own record: a PC that hears its totals back keeps them once", async () => {
    const { server, desktop } = await account(desktopTotals);
    await desktop.syncNow();
    await desktop.restart();
    await desktop.syncNow();
    expect(desktop.app.saved.archivedSeconds).toBe(7_200);
    expect(server.content("folded", DESKTOP)).toEqual(desktopTotals);
  });

  it("does not add totals the account already holds under this PC's install id", async () => {
    const { server } = await account(desktopTotals);
    // The desktop's install id, other sessions: nothing else gives it away.
    const laptop = pc(server, "LAPTOP");
    const asked: JoinStep[] = [];
    const joined = await laptop.sync.join(
      laptopSave({ ...desktopTotals, installUuid: DESKTOP }),
      {
        add: true,
        confirm: async (step) => {
          asked.push(step);
          return true;
        },
      },
    );
    if (joined.kind !== "added") throw new Error(joined.kind);
    expect(joined.saved.archivedSeconds).toBe(7_200);
    expect(sentKeys(server).filter((key) => key.startsWith("folded"))).toEqual(
      [],
    );
    expect(server.content("folded", DESKTOP)).toEqual(desktopTotals);
    const step = asked[0];
    expect(step.kind === "add" && step.report.foldedNotAddedSeconds).toBe(
      7_200,
    );
  });

  it("does not add totals that cannot be told apart: a PC set up from the other's backup", async () => {
    const { server } = await account(desktopTotals);
    // Same install id, same sessions, same totals: the desktop's backup.
    const laptop = pc(server, "LAPTOP");
    const asked: JoinStep[] = [];
    const joined = await laptop.sync.join(
      desktopSave({
        ...desktopTotals,
        sessions: [
          session(90, day(9), 20),
          session(2, day(2)),
          session(1, day(1)),
        ],
      }),
      {
        add: true,
        confirm: async (step) => {
          asked.push(step);
          return true;
        },
      },
    );
    if (joined.kind !== "added") throw new Error(joined.kind);
    expect(joined.saved.archivedSeconds).toBe(7_200);
    expect(sentKeys(server)).toEqual(["session 90"]);
    const step = asked[0];
    expect(step.kind === "add" && step.report.foldedNotAddedSeconds).toBe(
      7_200,
    );
  });
});

describe("a PC keeps the newest sessions and the account all of them", () => {
  it("sends this PC's sessions before it folds the ones beyond its list", async () => {
    const { server } = await account({
      sessions: [5, 6, 7].map((n) => session(n, day(n))),
    });
    const { laptop, joined } = await add(
      server,
      laptopSave({
        sessions: [session(2, day(2), 20), session(1, day(1), 10)],
      }),
      { sessionLimit: 3 },
    );

    // The account has them as sessions.
    expect(server.content("session", "1")).toMatchObject({ id: 1 });
    expect(server.content("session", "2")).toMatchObject({ id: 2 });
    // This PC keeps the newest three and folds its own two older ones.
    expect(ids(joined.saved)).toEqual([7, 6, 5]);
    expect(joined.saved.archivedSeconds).toBe(600 + 1_200);
    expect(joined.saved.archivedGameSeconds).toEqual({
      "igdb:119171": 600 + 1_200,
    });
    // Totals of sessions the account has are never sent as totals.
    expect(server.records.has(`folded ${LAPTOP}`)).toBe(false);

    await laptop.restart();
    server.requests.length = 0;
    expect((await laptop.sync.run(joined.saved)).sent).toBe(0);
    // The laptop plays; nothing that left its list is deleted in the account.
    const played = {
      ...joined.saved,
      sessions: [session(8, day(8)), session(7, day(7)), session(6, day(6))],
    };
    expect((await laptop.sync.run(played)).sent).toBe(1);
    expect(sentKeys(server)).toEqual(["session 8"]);
    for (const key of ["1", "2", "5"]) {
      expect(server.records.get(`session ${key}`)).toMatchObject({
        deleted: false,
      });
    }
  });
});

// For "Import data" on a signed-in PC: what a file may not add again, and
// what it brings back.
describe("what a PC knows of its account, for a file that is added", () => {
  it("names the sessions it folded into its totals, the records deleted in the account, and the installs whose totals it holds", async () => {
    const { server, desktop } = await account({
      sessions: [5, 6, 7].map((n) => session(n, day(n))),
      archivedSeconds: 7_200,
    });
    const { laptop, joined } = await add(
      server,
      laptopSave({
        sessions: [session(2, day(2), 20), session(1, day(1), 10)],
      }),
      { sessionLimit: 3 },
    );
    // The desktop deletes session 7; the laptop hears of it.
    desktop.app.saved = desktopSave({
      sessions: [5, 6].map((n) => session(n, day(n))),
      archivedSeconds: 7_200,
    });
    await desktop.syncNow();
    let held = joined.saved;
    await laptop.sync.run(held, {
      pull: true,
      app: {
        saved: () => held,
        load: (next) => {
          held = next;
        },
      },
    });

    const known = await laptop.sync.known();
    expect([...known.held].sort()).toEqual(["session 1", "session 2"]);
    expect([...known.deleted]).toEqual(["session 7"]);
    expect([...known.totalsHeld]).toEqual([DESKTOP]);
  });
});

describe("a library is added while this PC is signed in: an imported file", () => {
  /** The desktop, signed in, with what `sendAdded` gives back. */
  async function desktopAdds(
    saved: Save,
    folded: { installUuid: string; totals: Save } | null = null,
  ) {
    const { server, desktop } = await account();
    const result = await desktop.sync.sendAdded(saved, folded);
    return { server, desktop, result };
  }

  it("sends what the account lacks, and deletes nothing", async () => {
    const joined = desktopSave({
      sessions: [session(90, day(9)), session(2, day(2)), session(1, day(1))],
    });
    const { server, result } = await desktopAdds(joined);
    expect(result).toMatchObject({ sent: 1, status: { state: "synced" } });
    expect(sentKeys(server)).toEqual(["session 90"]);
    expect(server.records.get("session 1")).toMatchObject({ deleted: false });
  });

  it("sends the file's folded totals as its install's record, after everything else, and once", async () => {
    const totals = { archivedSeconds: 3_600 };
    const joined = desktopSave({
      sessions: [session(90, day(9)), session(2, day(2)), session(1, day(1))],
      archivedSeconds: 3_600,
    });
    const { server, desktop } = await desktopAdds(joined, {
      installUuid: LAPTOP,
      totals,
    });
    expect(sentKeys(server)).toEqual(["session 90", `folded ${LAPTOP}`]);
    expect(server.content("folded", LAPTOP)).toEqual(totals);

    // The sum is this PC's own matter from here on.
    server.requests.length = 0;
    expect((await desktop.sync.run(joined)).sent).toBe(0);
    expect(
      (await desktop.sync.sendAdded(joined, { installUuid: LAPTOP, totals }))
        .sent,
    ).toBe(0);
    expect(sentKeys(server)).toEqual([]);
  });

  it("says so when the account cannot be reached, so that nothing is saved here", async () => {
    const { server, desktop } = await account();
    server.failing = "offline";
    server.failAfter = 0;
    const result = await desktop.sync.sendAdded(
      desktopSave({
        sessions: [session(90, day(9)), session(2, day(2)), session(1, day(1))],
      }),
      null,
    );
    expect(result.status).toEqual({ state: "offline" });
    expect(server.content("session", "90")).toBeUndefined();
  });
});

describe("the connection breaks while the library is added", () => {
  const many = (from: number, count: number) =>
    Array.from({ length: count }, (_unused, index) =>
      session(
        from + index,
        new Date(Date.UTC(2025, 0, 1, index)).toISOString(),
      ),
    );

  it("gives this PC nothing to save, and the next sign-in finds what arrived as already there", async () => {
    const { server } = await account();
    const laptop = pc(server, "LAPTOP");
    const saved = laptopSave({ sessions: many(1_000, 600) });
    // The account's state, its records, the first request of 500: then off.
    server.failing = "offline";
    server.failAfter = 3;
    const broken = await laptop.sync.join(saved, {
      add: true,
      confirm: async () => true,
    });
    expect(broken).toEqual({ kind: "failed", status: { state: "offline" } });
    const arrived = [...server.records.values()].filter(
      (record) => record.kind === "session" && !record.deleted,
    ).length;
    expect(arrived).toBeGreaterThan(2);
    expect(arrived).toBeLessThan(602);

    // The app signs the PC out again and forgets the account (runtime.ts).
    await laptop.sync.forget();
    server.failing = null;
    server.failAfter = Infinity;
    server.requests.length = 0;
    const asked: JoinStep[] = [];
    const joined = await laptop.sync.join(saved, {
      add: true,
      confirm: async (step) => {
        asked.push(step);
        return true;
      },
    });
    expect(joined.kind).toBe("added");
    const step = asked[0];
    if (step.kind !== "add") throw new Error(step.kind);
    expect(step.report.kinds.session.same).toBe(arrived - 2);
    expect(step.report.kinds.session.added).toBe(602 - arrived);
    // Each session is in the account once, and none was sent twice.
    expect(
      [...server.records.values()].filter(
        (record) => record.kind === "session" && !record.deleted,
      ).length,
    ).toBe(602);
    expect(
      sentKeys(server).filter((key) => key.startsWith("session ")).length,
    ).toBe(602 - arrived);
  });
});

// docs/account-merge-plan.md, B5. The laptop was set up from the desktop's
// backup of 20 November and had its install id. Both stay signed in: the
// server gave the laptop a new id at its sign-in.
describe("a PC that was given a new install id adds its library", () => {
  const GIVEN = "33333333-3333-4333-8333-333333333333";
  const discord = (days: Record<string, number>) => ({
    "discord.exe": { days },
  });
  const totals = {
    archivedSeconds: 7_200,
    archivedGameSeconds: { "igdb:119171": 7_200 },
  };
  /** The laptop: the desktop's backup, used on since. */
  const clone = (extra: Save = {}) =>
    desktopSave({
      installUuid: GIVEN,
      sessions: [
        session(90, day(21), 20),
        session(2, day(2)),
        session(1, day(1)),
      ],
      toolUsage: discord({
        "2026-11-20": 600,
        "2026-11-21": 900,
        "2026-11-22": 450,
      }),
      ...extra,
    });
  const desktopsCount = { "2026-11-20": 600, "2026-11-21": 300 };
  const softwareTime = (server: Server) =>
    Object.fromEntries(
      [...server.records.values()].flatMap((record) =>
        record.kind === "tool-time" && !record.deleted
          ? [[record.key, record.content]]
          : [],
      ),
    );
  const bothCounts = {
    [`${DESKTOP}:2026-11:discord.exe`]: { days: desktopsCount },
    // 20 Nov is the desktop's count, from the backup. 21 and 22 Nov the
    // laptop counted itself.
    [`${GIVEN}:2026-11:discord.exe`]: {
      days: { "2026-11-21": 900, "2026-11-22": 450 },
    },
  };

  it("sends only its own software time under the new id, and leaves the other PC's count as it is", async () => {
    const { server } = await account({ toolUsage: discord(desktopsCount) });
    const laptop = pc(server, "LAPTOP");

    const joined = await laptop.sync.join(clone(), {
      add: true,
      formerInstall: DESKTOP,
      confirm: async () => true,
    });

    if (joined.kind !== "added") throw new Error(joined.kind);
    expect(softwareTime(server)).toEqual(bothCounts);
    expect(joined.saved.installUuid).toBe(GIVEN);
    expect(joined.saved.toolUsage).toEqual(
      discord({ "2026-11-21": 900, "2026-11-22": 450 }),
    );
  });

  it("preserves offline software time when returning to the same account", async () => {
    const { server } = await account({ toolUsage: discord(desktopsCount) });
    const laptop = pc(server, "LAPTOP");

    const joined = await laptop.sync.join(clone(), {
      add: true,
      formerInstall: DESKTOP,
      sameAccount: true,
      confirm: async () => "replace",
    });

    if (joined.kind !== "take") throw new Error(joined.kind);
    expect(joined.saved.toolUsage).toEqual(
      discord({ "2026-11-21": 900, "2026-11-22": 450 }),
    );
    // The app starts from it, and its first sync sends this PC's own count.
    await laptop.sync.run(joined.saved);
    expect(softwareTime(server)).toEqual(bothCounts);
  });

  it("does not upload unowned software time after taking only the account", async () => {
    const { server } = await account({ toolUsage: discord(desktopsCount) });
    const laptop = pc(server, "LAPTOP");
    const joined = await laptop.sync.join(clone(), {
      add: true,
      formerInstall: DESKTOP,
      confirm: async () => "replace",
    });
    if (joined.kind !== "take") throw new Error(joined.kind);
    expect(joined.saved.toolUsage).toEqual({});
    await laptop.restart();
    await laptop.sync.run(joined.saved);
    expect(softwareTime(server)).toEqual({
      [`${DESKTOP}:2026-11:discord.exe`]: { days: desktopsCount },
    });
  });

  it("does not add its totals, also when none of the backup's sessions is left on it", async () => {
    const { server } = await account(totals);
    const laptop = pc(server, "LAPTOP");
    const asked: JoinStep[] = [];

    const joined = await laptop.sync.join(
      clone({ ...totals, sessions: [session(90, day(21), 20)] }),
      {
        add: true,
        formerInstall: DESKTOP,
        confirm: async (step) => {
          asked.push(step);
          return true;
        },
      },
    );

    if (joined.kind !== "added") throw new Error(joined.kind);
    expect(joined.saved.archivedSeconds).toBe(7_200);
    expect(server.content("folded", GIVEN)).toBeUndefined();
    const step = asked[0];
    expect(step.kind === "add" && step.report.foldedNotAddedSeconds).toBe(
      7_200,
    );
  });
});

// docs/account-merge-plan.md, "Step 7": the player can leave whole games
// out; what they bring from this PC is not added.
describe("games the player left out", () => {
  /** Signs the laptop in, leaving out the games with these names. */
  async function addWithout(
    server: Server,
    names: string[],
    saved = laptopSave(),
  ) {
    const laptop = pc(server, "LAPTOP");
    const joined = await laptop.sync.join(saved, {
      add: true,
      confirm: async (step) => {
        if (step.kind !== "add") throw new Error(`asked "${step.kind}"`);
        const shown = addPreview(step, saved);
        const keys = names.map(
          (name) => shown.games.find((game) => game.name === name)?.key,
        );
        expect(keys.every(Boolean), names.join(", ")).toBe(true);
        return { leaveOut: new Set(keys as string[]) };
      },
    });
    if (joined.kind !== "added") {
      throw new Error(`expected the library to be added, got ${joined.kind}`);
    }
    return { laptop, joined };
  }

  it("sends nothing of them, and the library this PC starts from has the account's game as it was", async () => {
    const { server } = await account();
    const { joined } = await addWithout(server, ["Hades"]);

    // The laptop's two Hades sessions are neither sent nor in the library.
    expect(sentKeys(server)).not.toContain("session 90");
    expect(sentKeys(server)).not.toContain("session 91");
    expect(server.content("session", "90")).toBeUndefined();
    expect(ids(joined.saved)).toEqual([2, 1]);
    // What is not a left-out game's goes in as before.
    expect(server.content("shelf", "s9")).toEqual({ id: "s9", name: "Couch" });
  });

  it("does not add a session of such a game that ended while the PC was asked", async () => {
    const { server } = await account();
    const { joined } = await addWithout(server, ["Hades"]);
    const now = laptopSave({
      sessions: [
        session(92, day(11), 30),
        session(91, day(10), 40),
        session(90, day(9), 20),
      ],
    });
    expect(ids(joined.finish(now))).toEqual([2, 1]);
  });
});

// Found 2026-12-01: the question can stay open for minutes and the upload
// takes its time. What the PC tracks meanwhile was not in the library it
// then started from.
describe("what the PC got while it was asked and while its library was sent", () => {
  it("is in the library it starts from, and its first sync sends it", async () => {
    const { server } = await account();
    const { laptop, joined } = await add(server);
    // A game was closed in the meantime.
    const now = laptopSave({
      sessions: [
        session(92, day(11), 30),
        session(91, day(10), 40),
        session(90, day(9), 20),
      ],
    });

    const library = joined.finish(now);

    expect(ids(library)).toEqual([92, 91, 90, 2, 1]);
    // What the join itself made is as it was: the note of both, both shelves.
    expect(library.gameJournals).toEqual(joined.saved.gameJournals);
    expect(library.personalShelves).toEqual(joined.saved.personalShelves);
    server.requests.length = 0;
    await laptop.sync.run(library);
    expect(sentKeys(server)).toEqual(["session 92"]);
  });

  it("is the joined library itself when nothing happened", async () => {
    const { server } = await account();
    const { joined } = await add(server);
    expect(joined.finish(laptopSave())).toEqual(joined.saved);
  });
});
