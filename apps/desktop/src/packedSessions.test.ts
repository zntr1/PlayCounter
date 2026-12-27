import type { Session } from "@playcounter/shared";
import { describe, expect, it } from "vitest";
import {
  isPackedText,
  packSavedText,
  readSavedSettings,
  readSavedText,
} from "@playcounter/core/packedSessions";
import { contentHash } from "@playcounter/core/account/hash";

/* docs/unlimited-sessions-plan.md, step 4: a long history is saved in a
   packed form. What comes back is what went in. */

const game: Partial<Session> = {
  gameId: 1022,
  igdbId: 1022,
  gameName: 'The "Zelda" 任天堂',
  coverUrl: "https://images.igdb.com/igdb/image/upload/t_cover_big/co1.jpg",
  source: "igdb",
  exeName: "zelda.exe",
  pc: "DESKTOP-1",
};

function session(id: number, extra: Partial<Session> = {}): Session {
  const start = Date.UTC(2026, 0, 1) + id * 3_600_000;
  return {
    id,
    ...game,
    startedAt: new Date(start).toISOString(),
    endedAt: new Date(start + 1_800_000).toISOString(),
    durationSeconds: 1_799,
    ...extra,
  } as Session;
}

/** Through the saved text and back. */
const saved = (sessions: unknown[]) =>
  (
    readSavedText(packSavedText({ sessions: sessions as Session[] })) as {
      sessions: Session[];
    }
  ).sessions;

const everyField: Session = {
  id: 1_767_225_600_000.5,
  playthroughId: "playthrough-2",
  playthroughLap: true,
  gameId: 7,
  igdbId: 8,
  gameName: "Hades",
  coverUrl: "cover.jpg",
  source: "community",
  communitySuggestionId: 5,
  communitySuggestionVerified: true,
  communitySuggestionStatus: "verified",
  communitySuggestionNote: "Checked",
  exeName: "hades.exe",
  startedAt: "2026-03-29T01:59:59.999Z",
  endedAt: "2026-03-29T04:00:00.000Z",
  durationSeconds: 3_600,
  origin: "playstation",
  dayOnly: true,
  console: "PS5",
  pc: "iPhone-0123456789AB",
  emulator: {
    emulatorId: "pcsx2",
    contentKey: "pcsx2:rom:game.iso",
  } as unknown as Session["emulator"],
  note: "Second boss\nnext ~[]{}",
  counts: { deaths: 12, tries: 0.5 },
};

describe("packed sessions", () => {
  it("come back with every field", () => {
    expect(saved([everyField, session(1), session(2)])).toEqual([
      everyField,
      session(1),
      session(2),
    ]);
  });

  it("keep fields this version does not know, on a session of a known game", () => {
    const later = {
      ...session(1),
      mood: { stars: 4, tags: ["co-op"] },
      rating: null,
    };
    expect(saved([session(2), later])).toEqual([session(2), later]);
  });

  it("keep dates exactly as they are written", () => {
    const odd = [
      session(1, { startedAt: "2026-01-01T20:00:00+02:00" }),
      session(2, { endedAt: "2026-01-01T20:00:00Z" }),
      session(3, { startedAt: "broken", endedAt: "2026-01-01T20:00:00.000Z" }),
      session(4, { endedAt: null, durationSeconds: null }),
      // Ended before it started: the PC's clock was set back.
      session(5, { endedAt: "2025-01-01T20:00:00.000Z" }),
      session(6, { startedAt: "+012026-01-01T20:00:00.000Z" }),
    ];
    expect(saved(odd)).toEqual(odd);
  });

  it("keep a session that misses what every session has", () => {
    const odd = [
      { exeName: "old.exe", startedAt: "2026-01-01T20:00:00.000Z" },
      { ...session(1), id: "text" },
      { ...session(2), durationSeconds: "60" },
      null,
    ];
    expect(saved([...odd, session(3)])).toEqual([...odd, session(3)]);
  });

  it("are the same records for the account", () => {
    const list = [everyField, ...Array.from({ length: 5 }, (_, i) => session(i))];
    expect(saved(list).map(contentHash)).toEqual(list.map(contentHash));
  });

  it("follow the list: added in front, changed, removed, sorted anew", () => {
    let list = Array.from({ length: 12 }, (_unused, index) =>
      session(index, { gameId: index % 3, gameName: `Game ${index % 3}` }),
    );
    const check = () => expect(saved(list)).toEqual(list);
    check();
    list = [session(50, { gameId: 9, gameName: "New game" }), ...list];
    check();
    list = list.map((entry, index) =>
      index === 5 ? { ...entry, note: "Now with a note" } : entry,
    );
    check();
    list = list.map((entry, index) =>
      index === 6 ? { ...entry, gameId: 77, gameName: "Moved" } : entry,
    );
    check();
    // The first one brought the first game into the table.
    list = list.slice(1);
    check();
    list = list.filter(({ gameId }) => gameId !== 0);
    check();
    list = [...list].reverse();
    check();
    list = [];
    check();
  });

  it("take much less room", () => {
    const list = Array.from({ length: 2_000 }, (_, index) => session(index));
    const plain = JSON.stringify({ sessions: list }).length;
    expect(packSavedText({ sessions: list }).length).toBeLessThan(plain / 4);
  });
});

describe("a packed text", () => {
  const text = packSavedText({
    settings: { theme: "light", language: "de" },
    sessions: [session(1), session(2)],
    archivedSeconds: 120,
  });

  it("holds the rest of the library as it is", () => {
    expect(readSavedText(text)).toEqual({
      settings: { theme: "light", language: "de" },
      sessions: [session(1), session(2)],
      archivedSeconds: 120,
    });
  });

  it("is no JSON, so versions that don't know it say they can't read it", () => {
    // Every version since 1.3.0 then stops saving. Would it parse, they would
    // show an empty History and save that.
    expect(isPackedText(text)).toBe(true);
    expect(() => JSON.parse(text)).toThrow();
  });

  it("gives its settings without unpacking the sessions", () => {
    expect(readSavedSettings(text)).toEqual({ theme: "light", language: "de" });
    expect(readSavedSettings('{"settings":{"theme":"dark"}}')).toEqual({
      theme: "dark",
    });
    expect(readSavedSettings(null)).toBeUndefined();
    expect(readSavedSettings("null")).toBeUndefined();
    expect(() => readSavedSettings("{")).toThrow();
  });

  it("can't be read when it is damaged or from a newer version", () => {
    const packed = JSON.parse(text.slice(1));
    const changed = (sessions: unknown) =>
      text[0] + JSON.stringify({ ...packed, sessions });
    for (const broken of [
      text.slice(0, -1),
      text.slice(0, 40),
      text[0],
      changed(undefined),
      changed([]),
      changed({ ...packed.sessions, v: 2 }),
      changed({ ...packed.sessions, rows: undefined }),
      changed({ ...packed.sessions, entries: [] }),
      changed({ ...packed.sessions, rows: [[5, 1, 0, 0, 0]] }),
    ]) {
      expect(() => readSavedText(broken), broken).toThrow();
    }
  });
});

it("a plain text is read as before", () => {
  const plain = { sessions: [session(1)], settings: {} };
  expect(isPackedText(JSON.stringify(plain))).toBe(false);
  expect(isPackedText(null)).toBe(false);
  expect(readSavedText(JSON.stringify(plain))).toEqual(plain);
  expect(() => readSavedText("{")).toThrow();
});
