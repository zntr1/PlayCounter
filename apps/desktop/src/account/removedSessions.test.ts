import type { Session } from "@playcounter/shared";
import { describe, expect, it } from "vitest";
import { addLibrary } from "@playcounter/core/account/addLibrary";
import { createAccountSync } from "@playcounter/core/account/sync";
import {
  memorySyncState,
  type SyncStateStore,
} from "@playcounter/core/account/syncState";
import { foldSessionsIntoArchive } from "@playcounter/core/sessionArchive";
import { combineSessions, editSession, splitSession } from "../sessionEdits";
import { fakeAccountServer } from "./__fixtures__/fakeAccountServer";

/* docs/unlimited-sessions-plan.md, step 2: a session is deleted in the
   account only when it is written down that it went on purpose. What the
   player removed is in the library (removedSessions, noted by the save:
   persistence.test.ts), what the sync gives up itself in what it knows of
   the account. The cases are the ones of the plan's reviews. */

type Server = ReturnType<typeof fakeAccountServer>;
type Library = Record<string, unknown> & { sessions: Session[] };

const session = (id: number, seconds = 1_800): Session => {
  const start = Date.UTC(2020, 0, 1) + id * 3_600_000;
  return {
    id,
    gameId: 55,
    source: "igdb",
    exeName: "game.exe",
    gameName: "Example",
    startedAt: new Date(start).toISOString(),
    endedAt: new Date(start + 1_000 * seconds).toISOString(),
    durationSeconds: seconds,
  };
};
/** An evening on the PS5, seen live from 20:`minute` on. */
const evening = (id: number, minute: number, minutes: number): Session => {
  const start = Date.UTC(2026, 10, 20, 20, minute);
  return {
    ...session(id, 60 * minutes),
    startedAt: new Date(start).toISOString(),
    endedAt: new Date(start + minutes * 60_000).toISOString(),
    origin: "playstation",
    console: "PS5",
    exeName: "PPSA04609_00",
  };
};
/** `count` sessions from id `from` on, newest first. */
const rows = (count: number, from = 1) =>
  Array.from({ length: count }, (_unused, index) =>
    session(index + from),
  ).reverse();
const games = (count: number, from = 1_000) =>
  Array.from({ length: count }, (_unused, index) => ({
    provider: "steam",
    externalId: String(from + index),
    name: `Game ${from + index}`,
  }));
const uuid = (n: number) => `${String(n).repeat(8)}-1111-4111-8111-111111111111`;

/** A library as this version saves it. */
const library = (sessions: Session[], more = {}): Library => ({
  installUuid: uuid(1),
  sessionRule: 2,
  sessions,
  ...more,
});
/** A library as a version with the limit of 2,500 saved it. */
const oldLibrary = (sessions: Session[], more = {}): Library => ({
  installUuid: uuid(1),
  sessions,
  ...more,
});

const pc = (
  server: Server,
  name: string,
  store: SyncStateStore = memorySyncState(),
) => createAccountSync({ api: server.api(name, "1.11.0"), store });

/** A sync of a running app that holds `here`. */
const run = (sync: ReturnType<typeof pc>, here: Library) =>
  sync.run(() => here, {
    pull: true,
    app: {
      saved: () => here,
      load: (next) => void Object.assign(here, next),
    },
  });

/** The player changes the list: what left it is written down. */
function change(here: Library, sessions: Session[]) {
  const kept = new Set(sessions.map(({ id }) => id));
  const noted = here.removedSessions as { ids: number[] } | undefined;
  here.removedSessions = {
    accountId: "account-1",
    ids: [
      ...(noted?.ids ?? []),
      ...here.sessions.map(({ id }) => id).filter((id) => !kept.has(id)),
    ],
  };
  here.sessions = sessions;
}
/** Sessions disappear, and nobody wrote it down. */
const lose = (here: Library, gone: (id: number) => boolean) => {
  here.sessions = here.sessions.filter(({ id }) => !gone(id));
};
/** The oldest sessions go into totals, as versions with a limit did it. */
function fold(here: Library, count: number) {
  const kept = here.sessions.slice(0, -count);
  Object.assign(
    here,
    foldSessionsIntoArchive(
      (here.archivedSeconds as number) ?? 0,
      {},
      here.sessions.slice(-count),
    ),
    { sessions: kept },
  );
}

const live = (server: Server) =>
  [...server.records.values()].flatMap((record) =>
    record.kind === "session" && !record.deleted
      ? [record.content as Session]
      : [],
  );
const deletes = (server: Server) =>
  [...server.records.values()].filter(
    (record) => record.kind === "session" && record.deleted,
  ).length;
const importsIn = (server: Server) =>
  [...server.records.values()].filter(
    (record) => record.kind === "import" && !record.deleted,
  ).length;
const hours = (here: { sessions: Session[]; archivedSeconds?: unknown }) =>
  (((here.archivedSeconds as number) ?? 0) +
    here.sessions.reduce((sum, { durationSeconds }) => sum + durationSeconds!, 0)) /
  3_600;
const consoleMinutes = (sessions: Session[]) =>
  sessions
    .filter(({ origin }) => origin === "playstation")
    .reduce((sum, { durationSeconds }) => sum + durationSeconds! / 60, 0);

describe("PlayCounter was closed before it synced, and starts again", () => {
  /** Here, in the account, deletes in the account, and the sync's state. */
  async function restart(start: Library, act: (here: Library) => void) {
    const server = fakeAccountServer();
    const store = memorySyncState();
    await pc(server, "a", store).join(start);
    act(start);
    const again = pc(server, "a", store);
    const { status } = await run(again, start);
    // Its first sync went through: from here on this version's rule.
    if (status.state === "synced") start.sessionRule = 2;
    expect((await run(again, start)).sent).toBe(0);
    return [
      start.sessions.length,
      live(server).length,
      deletes(server),
      status.state,
    ];
  }

  it("deletes what the player removed: also the oldest ones, and half of all", async () => {
    expect(
      await restart(library(rows(3_000)), (here) =>
        change(here, combineSessions(here.sessions, 1, 2)!),
      ),
    ).toEqual([2_999, 2_999, 1, "synced"]);
    expect(
      await restart(library(rows(3_000)), (here) =>
        change(here, here.sessions.slice(0, -30)),
      ),
    ).toEqual([2_970, 2_970, 30, "synced"]);
    expect(
      await restart(library(rows(60)), (here) =>
        change(here, here.sessions.slice(0, -30)),
      ),
    ).toEqual([30, 30, 30, "synced"]);
  });

  it("brings back a session that is gone for no known reason", async () => {
    expect(
      await restart(library(rows(3_000)), (here) =>
        lose(here, (id) => id === 700),
      ),
    ).toEqual([3_000, 3_000, 0, "synced"]);
  });

  it("stops when half of them are gone for no known reason", async () => {
    expect(
      await restart(library(rows(60)), (here) => lose(here, (id) => id <= 30)),
    ).toEqual([30, 60, 0, "stopped"]);
  });

  describe("and was updated from a version with the limit meanwhile", () => {
    it("knows the sessions that went into totals: by the totals, not by a count", async () => {
      expect(
        await restart(oldLibrary(rows(2_530)), (here) => fold(here, 30)),
      ).toEqual([2_500, 2_530, 0, "synced"]);
      // Storage was full: a tenth went.
      expect(
        await restart(oldLibrary(rows(2_500)), (here) => fold(here, 250)),
      ).toEqual([2_250, 2_500, 0, "synced"]);
    });

    it("sends the deletes that were waiting", async () => {
      expect(
        await restart(oldLibrary(rows(2_000)), (here) =>
          lose(here, (id) => id <= 30),
        ),
      ).toEqual([1_970, 1_970, 30, "synced"]);
      expect(
        await restart(oldLibrary(rows(2_530)), (here) => {
          fold(here, 30);
          lose(here, (id) => id === 1_000);
        }),
      ).toEqual([2_499, 2_529, 1, "synced"]);
    });

    it("sends the delete of a combined session, also of the oldest beside totals", async () => {
      expect(
        await restart(
          oldLibrary(rows(60), { archivedSeconds: 1_800 }),
          (here) => change(here, combineSessions(here.sessions, 1, 2)!),
        ),
      ).toEqual([59, 59, 1, "synced"]);
      expect(
        await restart(
          oldLibrary(rows(60), { archivedSeconds: 1_800 }),
          (here) => change(here, here.sessions.slice(0, -1)),
        ),
      ).toEqual([59, 59, 1, "synced"]);
    });
  });
});

describe("another PC's session could not be loaded, and PlayCounter starts again", () => {
  it("brings it with the next sync, and what is changed on it later", async () => {
    const server = fakeAccountServer();
    const store = memorySyncState();
    const here = library(rows(3));
    await pc(server, "a", store).join(here);
    const other = server.api("b", "1.11.0");
    await other.push([
      { kind: "session", key: "9", baseVersion: 0, content: session(9) },
    ]);
    const { status } = await pc(server, "a", store).run(() => here, {
      pull: true,
      app: {
        saved: () => here,
        load: () => {
          throw new Error("full");
        },
      },
    });
    expect(status).toMatchObject({ state: "behind" });

    const again = pc(server, "a", store);
    expect((await run(again, here)).status).toMatchObject({ state: "synced" });
    expect(here.sessions).toContainEqual(session(9));

    await other.push([
      {
        kind: "session",
        key: "9",
        baseVersion: server.records.get("session 9")!.version,
        content: { ...session(9), note: "Later" },
      },
    ]);
    await run(again, here);
    expect(here.sessions).toContainEqual({ ...session(9), note: "Later" });
    expect(here.sessions).toHaveLength(4);
  });
});

describe("a PC that just took the account's library", () => {
  async function taken(count: number) {
    const server = fakeAccountServer();
    await pc(server, "a").join(library(rows(count)));
    const store = memorySyncState();
    const joined = await pc(server, "b", store).join({ installUuid: uuid(2) });
    if (joined.kind !== "take") throw new Error(joined.kind);
    return {
      server,
      b: pc(server, "b", store),
      there: library(joined.saved.sessions as Session[]),
    };
  }

  it("gets back a session it lost before the first sync", async () => {
    const { server, b, there } = await taken(10);
    lose(there, (id) => id === 4);
    expect((await run(b, there)).status.state).toBe("synced");
    expect(there.sessions).toHaveLength(10);
    expect(deletes(server)).toBe(0);
  });

  it("asks once, and not for good, for a session the app does not keep", async () => {
    const { server, b, there } = await taken(10);
    let loads = 0;
    const strict = () =>
      b.run(() => there, {
        pull: true,
        app: {
          saved: () => there,
          load: (next) => {
            loads += 1;
            Object.assign(there, next);
            lose(there, (id) => id === 4);
          },
        },
      });
    lose(there, (id) => id === 4);
    for (let round = 0; round < 4; round += 1) {
      expect((await strict()).status.state).toBe("synced");
    }
    expect(loads).toBe(1);
    expect(live(server)).toHaveLength(10);
  });
});

describe("a PC that comes from a version with the limit", () => {
  it("sends what was combined and deleted while the server refused it", async () => {
    const server = fakeAccountServer();
    const store = memorySyncState();
    const here = oldLibrary(rows(100));
    await pc(server, "a", store).join(here);

    // The other PC is updated, so the server refuses this one until it is.
    here.sessions = combineSessions(here.sessions, 1, 2)!;
    lose(here, (id) => id >= 40 && id <= 49);
    const mine = hours(here);

    const updated = pc(server, "a", store);
    await run(updated, here);
    here.sessionRule = 2;
    await run(updated, here);
    expect(hours(here)).toBe(mine);
    expect(hours({ sessions: live(server) })).toBe(mine);
  });

  it.each([2_501, 2_530, 5_000])(
    "counts no time twice after it took an account with %i sessions",
    async (count) => {
      for (const compared of [false, true]) {
        const server = fakeAccountServer();
        await pc(server, "a").join(library(rows(count)));
        const store = memorySyncState();
        const joined = await pc(server, "b", store).join({
          installUuid: uuid(2),
        });
        if (joined.kind !== "take") throw new Error(joined.kind);
        // It kept the newest 2,500 and closed.
        const there = joined.saved as Library;
        fold(there, count - 2_500);
        if (compared) await run(pc(server, "b", store), there);
        const before = hours(there);

        const updated = pc(server, "b", store);
        const { status } = await run(updated, there);
        there.sessionRule = 2;
        await run(updated, there);
        expect(status.state).toBe("synced");
        expect(there.sessions).toHaveLength(2_500);
        expect(live(server)).toHaveLength(count);
        expect(hours(there)).toBe(before);
      }
    },
  );
});

// docs/account-merge-plan.md, Part A, rule 1.
describe("one evening on the PlayStation that two PCs saw", () => {
  /** What a PC gets that signs in after all of it. */
  async function thirdPc(server: Server) {
    const joined = await pc(server, "c").join({ installUuid: uuid(3) });
    if (joined.kind !== "take") throw new Error(joined.kind);
    return consoleMinutes(joined.saved.sessions as Session[]);
  }

  it.each(["the first", "the second", "the second, and the first restarts"])(
    "is one session everywhere when %s syncs first",
    async (order) => {
      const server = fakeAccountServer();
      const stores = [memorySyncState(), memorySyncState()];
      let a = pc(server, "a", stores[0]);
      const b = pc(server, "b", stores[1]);
      const here = library(rows(2));
      await a.join(here);
      const joined = await b.join({ installUuid: uuid(2) });
      if (joined.kind !== "take") throw new Error(joined.kind);
      const there = library(joined.saved.sessions as Session[], {
        installUuid: uuid(2),
      });
      await run(b, there);

      here.sessions = [evening(31, 1, 178), ...here.sessions];
      there.sessions = [evening(32, 0, 180), ...there.sessions];
      for (let round = 0; round < 3; round += 1) {
        if (order === "the first") await run(a, here);
        await run(b, there);
        if (order !== "the first") await run(a, here);
        if (order.endsWith("restarts")) a = pc(server, "a", stores[0]);
      }
      for (const sessions of [here.sessions, there.sessions, live(server)]) {
        expect(consoleMinutes(sessions)).toBe(180);
      }
      expect(await thirdPc(server)).toBe(180);
    },
  );

  it("is one session when the second PC adds its own library as it signs in", async () => {
    const server = fakeAccountServer();
    const a = pc(server, "a");
    const here = library([evening(31, 1, 178), ...rows(2)]);
    await a.join(here);
    const store = memorySyncState();
    const joined = await pc(server, "b", store).join(
      library([evening(32, 0, 180), session(900)], { installUuid: uuid(2) }),
      { add: true },
    );
    if (joined.kind !== "added") throw new Error(joined.kind);
    const there = joined.saved as Library;
    const b = pc(server, "b", store);
    for (let round = 0; round < 3; round += 1) {
      await run(b, there);
      await run(a, here);
    }
    for (const sessions of [here.sessions, there.sessions, live(server)]) {
      expect(consoleMinutes(sessions)).toBe(180);
    }
    expect(await thirdPc(server)).toBe(180);
  });

  it("is one session when the PC that saw less has totals of an earlier version", async () => {
    const server = fakeAccountServer();
    const store = memorySyncState();
    // Nothing here is older: it could be taken for a session in the totals.
    const here = oldLibrary([evening(31, 0, 178)], { archivedSeconds: 3_600 });
    await pc(server, "a", store).join(here);
    await server.api("b", "1.11.0").push([
      {
        kind: "session",
        key: "32",
        baseVersion: 0,
        content: evening(32, 1, 180),
      },
    ]);
    await run(pc(server, "a", store), here);
    expect(consoleMinutes(here.sessions)).toBe(180);
    expect(consoleMinutes(live(server))).toBe(180);
  });

  it("is one session when the longer one comes from an imported file", async () => {
    const server = fakeAccountServer();
    const store = memorySyncState();
    const here = library([evening(31, 1, 178), ...rows(2)]);
    await pc(server, "a", store).join(here);
    here.sessions = addLibrary(
      here,
      { installUuid: uuid(2), sessions: [evening(32, 0, 180)] },
      { bringBackDeleted: true },
    ).saved.sessions as Session[];
    const again = pc(server, "a", store);
    for (let round = 0; round < 3; round += 1) await run(again, here);
    expect(consoleMinutes(here.sessions)).toBe(180);
    expect(consoleMinutes(live(server))).toBe(180);
    expect(await thirdPc(server)).toBe(180);
  });
});

it("deletes again what the account forgot when its server went back to a backup", async () => {
  const server = fakeAccountServer();
  const store = memorySyncState();
  const here = library(rows(50));
  const a = pc(server, "a", store);
  await a.join(here);
  const backup = server.backup();
  change(here, here.sessions.filter(({ id }) => id !== 7));
  await run(a, here);
  // The account has the delete: it is no longer noted.
  delete here.removedSessions;
  here.sessions = [session(51), ...here.sessions];
  await run(a, here);

  server.restore(backup);
  const later = pc(server, "a", store);
  for (let round = 0; round < 2; round += 1) await run(later, here);
  expect(here.sessions.map(({ id }) => id)).not.toContain(7);
  expect([here.sessions.length, live(server).length, deletes(server)]).toEqual([
    50, 50, 1,
  ]);
});

it("a session that is back here after the sync gave it up is a session like any other", async () => {
  const server = fakeAccountServer();
  const store = memorySyncState();
  const short = evening(31, 1, 178);
  const here = library([short, ...rows(2)]);
  await pc(server, "a", store).join(here);
  // Given up for a longer one, and back from a backup before the account
  // took the delete.
  const known = await store.load();
  await store.save(
    new Map([["session 31", { ...known.records.get("session 31")!, removed: true }]]),
    known.cursor,
  );
  await run(pc(server, "a", store), here);
  expect(live(server)).toHaveLength(3);
  // Now it is lost: it comes back, and nothing is deleted.
  lose(here, (id) => id === 31);
  await run(pc(server, "a", store), here);
  expect(here.sessions).toHaveLength(3);
  expect(deletes(server)).toBe(0);
});

describe("a loss never empties the account", () => {
  // A mistake that notes the whole list, right before PlayCounter closes.
  it.each([
    [100, 100, 0, "stopped", 100],
    [100, 100, 12, "stopped", 100],
    [100, 100, 500, "stopped", 100],
    [95, 100, 500, "stopped", 100],
    [30, 60, 100, "synced", 30],
    [15, 15, 100, "synced", 0],
  ])(
    "%i of %i sessions noted as removed, with %i launcher games: %s",
    async (gone, of, others, state, left) => {
      const server = fakeAccountServer();
      const store = memorySyncState();
      const here = library(rows(of), { libraryImports: games(others) });
      await pc(server, "a", store).join(here);
      change(here, here.sessions.filter(({ id }) => id > gone));
      const { status } = await run(pc(server, "a", store), here);
      expect(status.state).toBe(state);
      expect(live(server)).toHaveLength(left);
    },
  );

  it.each(["while it runs", "after a start"])(
    "sessions and games are gone, nothing is noted: stops (%s)",
    async (when) => {
      const server = fakeAccountServer();
      const store = memorySyncState();
      const here = library(rows(300), { libraryImports: games(15) });
      let a = pc(server, "a", store);
      await a.join(here);
      here.sessions = [];
      here.libraryImports = [];
      if (when === "after a start") a = pc(server, "a", store);
      expect((await run(a, here)).status.state).toBe("stopped");
      expect(live(server)).toHaveLength(300);
      expect(importsIn(server)).toBe(15);
      // Also with the next one.
      expect((await run(a, here)).status.state).toBe("stopped");
      expect(importsIn(server)).toBe(15);
    },
  );
});

it("an edit of the oldest of 20,000 sessions counts once, on both PCs", async () => {
  const server = fakeAccountServer();
  const a = pc(server, "a");
  const b = pc(server, "b");
  const here = library([...rows(19_999, 2), session(1, 5_400)]);
  await a.join(here);
  const joined = await b.join({ installUuid: uuid(2) });
  if (joined.kind !== "take") throw new Error(joined.kind);
  const there = library(joined.saved.sessions as Session[]);
  await run(b, there);
  const startMs = Date.parse(session(1).startedAt);
  const total = hours(there) * 60;
  const step = async (sessions: Session[]) => {
    change(here, sessions);
    await run(a, here);
    await run(b, there);
    expect(hours(there)).toBe(hours(here));
    return [there.sessions.length, Math.round(total - hours(there) * 60)];
  };
  // 90 to 60 minutes, a pause of 5 minutes, one again, gone.
  expect(
    await step(
      editSession(here.sessions, 1, { startMs, endMs: startMs + 3_600_000 })!,
    ),
  ).toEqual([20_000, 30]);
  expect(
    await step(
      splitSession(
        here.sessions,
        1,
        { startMs: startMs + 900_000, endMs: startMs + 1_200_000 },
        30_000,
      ),
    ),
  ).toEqual([20_001, 35]);
  expect(await step(combineSessions(here.sessions, 1, 30_000)!)).toEqual([
    20_000, 30,
  ]);
  expect(await step(here.sessions.filter(({ id }) => id !== 1))).toEqual([
    19_999, 90,
  ]);
}, 20_000);
