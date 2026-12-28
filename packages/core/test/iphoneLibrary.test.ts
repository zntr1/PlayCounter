import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  addGame,
  addShelf,
  editGame,
  games,
  gamesWithProfile,
  hideGames,
  history,
  load,
  merge,
  profilePicture,
  removeGame,
  sessions,
  setPlaytime,
  shelves,
  type IphoneGame,
  type IphoneShelf,
} from "../src/iphone";

/* What Add game, New shelf and Hide write from the iPhone. Every step loads
   the records anew, as each device does. */

type Value = { kind: string; key: string; content: unknown };
const NOW = Date.parse("2026-06-05T12:00:00.000Z");
const ELDEN = "igdb#119133";
const PORTAL = "igdb#72";
const PICK = {
  gameId: 4711,
  igdbId: 72,
  source: "igdb",
  name: "Portal 2",
  coverUrl: "https://cover",
  releaseYear: 2011,
};

let records: Value[] = [];
const open = (start: Value[]) => {
  records = start;
  load(JSON.stringify(records));
};
const fixture = () =>
  JSON.parse(
    readFileSync(
      fileURLToPath(
        new URL("../fixtures/library.records.json", import.meta.url),
      ),
      "utf8",
    ),
  ) as Value[];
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
  return edits.map(({ kind, key, content }) =>
    content === null ? `-${kind} ${key}` : `${kind} ${key}`,
  );
};
const all = () => JSON.parse(games(NOW)) as IphoneGame[];
const game = (key: string) => all().find((it) => it.key === key);
const list = () => JSON.parse(shelves()) as IphoneShelf[];
const add = () => apply(addGame(JSON.stringify(PICK), NOW));

describe("profile picture", () => {
  it("uses the most played game and clears the previous library on a new load", () => {
    open(fixture());
    expect(JSON.parse(profilePicture(NOW))).toMatchObject({
      igdbId: 113112,
      x: 50,
      y: 22,
      zoom: 1,
    });
    open([]);
    expect(JSON.parse(profilePicture(NOW))).toBeNull();
    add();
    expect(JSON.parse(profilePicture(NOW))).toBeNull();
  });

  it("prefers the selected game's cover and crop and falls back if removed", () => {
    open(fixture());
    add();
    const selected = {
      kind: "value",
      key: "profile",
      content: { picture: { game: PICK, x: 20, y: 90, zoom: 2 } },
    };
    open([
      ...records,
      selected,
      { kind: "cover", key: PORTAL, content: "https://example.org/pick.jpg" },
    ]);
    expect(JSON.parse(profilePicture(NOW))).toEqual({
      igdbId: 72,
      coverUrl: PICK.coverUrl,
      pickedCoverUrl: "https://example.org/pick.jpg",
      x: 20,
      y: 90,
      zoom: 2,
    });
    expect(game(PORTAL)?.coverUrl).toBe(PICK.coverUrl);
    open([...fixture(), selected]);
    expect(JSON.parse(profilePicture(NOW))).toMatchObject({
      igdbId: 113112,
      zoom: 1,
    });
  });
});

describe("adding a game", () => {
  it("puts it into the library, once, and takes it out again", () => {
    open([]);
    expect(add()).toEqual(["library igdb#72", "game igdb:4711"]);
    expect(game(PORTAL)).toMatchObject({
      name: "Portal 2",
      totalSeconds: 0,
      sessionCount: 0,
      removable: true,
      hidden: false,
    });
    expect(game(PORTAL)!.lastPlayedAt).toBeUndefined();
    expect(add()).toEqual([]);

    expect(apply(setPlaytime(PORTAL, 50 * 3600, NOW))).toEqual([
      "adjustment igdb:4711",
    ]);
    expect(game(PORTAL)).toMatchObject({ totalSeconds: 180_000 });
    expect(apply(setPlaytime(PORTAL, 180_000, NOW))).toEqual([]);
    expect(apply(removeGame(PORTAL, NOW))).toEqual([
      "-library igdb#72",
      "-adjustment igdb:4711",
    ]);
    expect(all()).toEqual([]);
  });

  it("takes a status and a shelf right away", () => {
    open(fixture());
    add();
    apply(
      editGame(
        PORTAL,
        JSON.stringify({ status: "finished", shelfIds: ["shelf-souls"] }),
        NOW,
      ),
    );
    expect(game(PORTAL)).toMatchObject({
      status: "finished",
      shelfIds: ["shelf-souls"],
    });
  });

  it("refuses a game a PC could not read", () => {
    open([]);
    for (const wrong of [
      { ...PICK, igdbId: undefined },
      { ...PICK, gameId: -5 },
      { ...PICK, source: "custom" },
    ]) {
      expect(() => addGame(JSON.stringify(wrong), NOW)).toThrow();
    }
  });

  it("never offers to take out what was played", () => {
    open(fixture());
    expect(game(ELDEN)!.removable).toBe(false);
  });
});

describe("a long history", () => {
  it("comes with every session, and with the figures over all of them", () => {
    const hour = 3_600_000;
    const all = Array.from({ length: 5_000 }, (_, i) => {
      // The oldest one is the longest.
      const startMs = NOW - (i + 1) * 6 * hour;
      const seconds = i === 4_999 ? 7_200 : 3_600;
      return {
        kind: "session",
        key: String(i + 1),
        content: {
          id: i + 1,
          gameId: 1001,
          igdbId: 119133,
          source: "igdb",
          gameName: "Elden Ring",
          coverUrl: "",
          exeName: "eldenring.exe",
          startedAt: new Date(startMs).toISOString(),
          endedAt: new Date(startMs + seconds * 1000).toISOString(),
          durationSeconds: seconds,
        },
      };
    });
    open(all);
    const { summary } = JSON.parse(history(NOW, NOW - 24 * hour, NOW));
    expect(summary.sessionCount).toBe(5_000);
    expect(summary.longestSessionSeconds).toBe(7_200);
    expect(JSON.parse(sessions())).toHaveLength(5_000);
    expect(game(ELDEN)?.totalSeconds).toBe(5_001 * 3_600);
  });
});

describe("the hours", () => {
  it("are the whole playtime, with what was recorded in it", () => {
    open(fixture());
    const before = game(ELDEN)!.totalSeconds;
    apply(setPlaytime(ELDEN, before + 3600, NOW));
    expect(game(ELDEN)!.totalSeconds).toBe(before + 3600);
    apply(setPlaytime(ELDEN, before - 600, NOW));
    expect(game(ELDEN)!.totalSeconds).toBe(before - 600);
  });
});

describe("a new shelf", () => {
  it("is the last one, and can be filled", () => {
    open(fixture());
    const before = list().map((it) => it.id);
    expect(apply(addShelf("new-one", "  Couch co-op "))).toEqual([
      "shelf new-one",
    ]);
    expect(list().map((it) => it.id)).toEqual([...before, "new-one"]);
    expect(list().at(-1)).toMatchObject({ name: "Couch co-op", fills: false });
    apply(editGame(ELDEN, JSON.stringify({ shelfIds: ["new-one"] }), NOW));
    expect(game(ELDEN)!.shelfIds).toEqual(["new-one"]);
    expect(addShelf("x", "  ")).toBe("[]");
    expect(addShelf("new-one", "Again")).toBe("[]");
  });
});

describe("shelf membership changed while offline", () => {
  const journal = (shelfIds: string[], extra = {}) =>
    JSON.stringify({
      game: { gameId: 1001, source: "igdb", igdbId: 119133 },
      shelfIds,
      ...extra,
    });

  it("keeps both additions in account order, with a shared addition only once", () => {
    const result = merge(
      journal(["a"]),
      journal(["a", "pc", "both"], { favorite: true }),
      journal(["a", "phone", "both"], { tier: "S" }),
    );
    expect(JSON.parse(result)).toMatchObject({
      shelfIds: ["a", "pc", "both", "phone"],
      favorite: true,
      tier: "S",
    });
  });

  it("respects removals on either device and is stable on retry", () => {
    const base = journal(["keep", "hidden-games", "old"]);
    const pc = journal(["keep", "old", "pc"]);
    const phone = journal(["keep", "hidden-games", "phone"]);
    const merged = merge(base, pc, phone);
    expect(JSON.parse(merged).shelfIds).toEqual(["keep", "pc", "phone"]);
    expect(merge(base, merged, phone)).toBe(merged);
    expect(JSON.parse(merge(base, phone, pc)).shelfIds).toEqual([
      "keep",
      "phone",
      "pc",
    ]);
  });

  it("leaves other lists and non-journal records on the usual field rule", () => {
    const result = merge(
      journal([], { list: ["a"] }),
      journal([], { list: ["a", "pc"] }),
      journal([], { list: ["a", "phone"] }),
    );
    expect(JSON.parse(result).list).toEqual(["a", "phone"]);
    const list = (id: string) => JSON.stringify({ shelfIds: [id] });
    expect(merge(list("a"), list("pc"), list("phone"))).toBe(list("phone"));
  });
});

describe("hiding", () => {
  const hide = (keys: string[], on = true) =>
    apply(hideGames(JSON.stringify(keys), on, "Hidden", NOW));

  it("makes its shelf once, and keeps everything else", () => {
    open(fixture());
    const before = game(ELDEN)!;
    expect(hide([ELDEN])).toEqual(["shelf hidden-games", `journal ${ELDEN}`]);
    expect(game(ELDEN)).toMatchObject({
      hidden: true,
      totalSeconds: before.totalSeconds,
      status: before.status,
      note: before.note,
    });
    expect(list().find((it) => it.forHiding)).toMatchObject({ name: "Hidden" });
    expect(hide([ELDEN])).toEqual([]);

    expect(hide([ELDEN], false)).toEqual([`journal ${ELDEN}`]);
    expect(game(ELDEN)).toMatchObject({
      hidden: false,
      shelfIds: before.shelfIds,
    });
    const others = all()
      .filter((it) => !it.hidden && it.key !== ELDEN)
      .slice(0, 2)
      .map((it) => it.key);
    expect(hide(others).filter((it) => it.startsWith("shelf"))).toEqual([]);
    expect(others.every((key) => game(key)!.hidden)).toBe(true);
  });

  it("works for a game nobody sorted yet", () => {
    open([]);
    add();
    hide([PORTAL]);
    expect(game(PORTAL)).toMatchObject({ hidden: true });
  });

  it("brings a game back from a shelf of the player's that hides", () => {
    open([]);
    add();
    apply(addShelf("tools", "Tools"));
    records = records.map((it) =>
      it.kind === "shelf"
        ? { ...it, content: { ...(it.content as object), hiddenIn: ["all"] } }
        : it,
    );
    open(records);
    apply(editGame(PORTAL, JSON.stringify({ shelfIds: ["tools"] }), NOW));
    expect(game(PORTAL)!.hidden).toBe(true);
    // Hidden already: not put on a second one.
    expect(hide([PORTAL])).toEqual([]);
    hide([PORTAL], false);
    expect(game(PORTAL)).toMatchObject({ hidden: false, shelfIds: [] });
  });

  it("works again after a PC made the shelf an ordinary one", () => {
    open([]);
    add();
    hide([PORTAL]);
    open(
      records.map((it) =>
        it.kind === "shelf"
          ? {
              ...it,
              content: { id: it.key, name: "Old stuff", filters: {}, own: 1 },
            }
          : it,
      ),
    );
    expect(game(PORTAL)!.hidden).toBe(false);
    hide([PORTAL]);
    expect(game(PORTAL)!.hidden).toBe(true);
    expect(records.find((it) => it.kind === "shelf")!.content).toEqual({
      id: "hidden-games",
      name: "Old stuff",
      own: 1,
      hiddenIn: ["all", "new"],
    });
  });
});

describe("the iPhone player card", () => {
  const snapshot = () => JSON.parse(gamesWithProfile(NOW));
  it("uses the chosen crop and showcase, and falls back when a game is hidden", () => {
    const game = { ...PICK, gameId: 1001, igdbId: 119133, name: "Elden Ring" };
    open([
      ...fixture(),
      {
        kind: "value",
        key: "profile",
        content: {
          picture: { game, x: -1, y: 80, zoom: 2 },
          banner: { game, y: 42 },
          showcase: ["shelf", "unknown", "favorite", "shelf"],
          shelfId: "my-shelf",
        },
      },
    ]);
    expect(snapshot().games).toEqual(all());
    expect(snapshot().profile).toMatchObject({
      picture: { key: ELDEN, x: 0, y: 80, zoom: 2 },
      banner: { key: ELDEN, y: 42 },
      blocks: ["shelf", "favorite"],
      shelfId: "my-shelf",
    });
    const before = snapshot().profile;
    apply(hideGames(JSON.stringify([ELDEN]), true, "Hidden", NOW));
    const { profile } = snapshot();
    // The same totals and tiers as on the desktop, one game less.
    for (const same of ["seconds", "places", "sessions", "finished", "tiers"])
      expect(profile[same]).toEqual(before[same]);
    expect(profile.games).toBe(before.games - 1);
    expect(profile.picture).toEqual({
      key: "igdb#113112",
      x: 50,
      y: 22,
      zoom: 1,
    });
    expect(profile.banner).toBeNull();
    expect(profile.favorite).not.toBe(ELDEN);
    expect(profile.top).not.toContain(ELDEN);
    expect(profile.finishedThisYear).not.toContain(ELDEN);
    expect(JSON.parse(profilePicture(NOW)).igdbId).toBe(113112);
  });

  it("keeps the most recent launcher name without exposing account keys", () => {
    const start = fixture();
    const entry = start.find((item) => item.kind === "import")!
      .content as Record<string, unknown>;
    const reading = {
      key: "internal-key",
      name: "Nova",
      seconds: 90000,
      readAt: "2026-06-05T00:00:00Z",
    };
    entry.accounts = [reading];
    open([
      ...start,
      {
        kind: "import",
        key: "steam:1001",
        content: {
          ...entry,
          externalId: "1001",
          gameId: 1001,
          igdbId: 119133,
          name: "Elden Ring",
          providerSeconds: 0,
          accounts: [
            {
              ...reading,
              seconds: 0,
              readAt: "2026-06-04T00:00:00Z",
              name: "Old",
            },
          ],
        },
      },
    ]);
    const { profile } = snapshot();
    expect(profile.launchers).toMatchObject([
      { id: "steam", names: ["Nova"], count: 2 },
    ]);
    expect(JSON.stringify(profile)).not.toContain("internal-key");
    expect(
      profile.places.reduce(
        (sum: number, row: { seconds: number }) => sum + row.seconds,
        0,
      ),
    ).toBeCloseTo(profile.seconds);
  });

  it("starts empty after switching libraries", () => {
    open(fixture());
    expect(snapshot().profile.picture).toBeDefined();
    open([]);
    expect(snapshot().profile).toMatchObject({
      games: 0,
      top: [],
      launchers: [],
    });
    expect(snapshot().profile.picture).toBeUndefined();
  });
});
