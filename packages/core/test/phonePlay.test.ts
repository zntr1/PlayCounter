import { describe, expect, it } from "vitest";
import {
  deviceNames,
  games,
  history,
  load,
  recordPhonePlay,
  renamePhone,
  sessions,
  tagPhoneSessions,
  type IphoneGame,
  type IphoneSession,
  type PhonePlayGame,
} from "../src/iphone";
import {
  PHONE_SESSION_ID_BASE,
  phoneSessionId,
  phoneSessions,
  type PhoneDay,
  type PhoneMade,
} from "../src/phonePlay";

const FROM = Date.parse("2026-12-12T00:00:00.000Z");
const HOUR = 3_600_000;
const NOW = FROM + 40 * HOUR;

const day = (patch: Partial<PhoneDay> = {}): PhoneDay => ({
  day: "2026-12-12",
  fromMs: FROM,
  toMs: FROM + 24 * HOUR,
  seconds: 600,
  readAtMs: NOW,
  stretches: [],
  made: [],
  ...patch,
});
const stretch = (hour: number, seconds: number) => ({
  startMs: FROM + hour * HOUR,
  endMs: FROM + hour * HOUR + seconds * 1000,
  seconds,
});
const make = (patch: Partial<PhoneDay>) =>
  phoneSessions("phone", "Subway Surf", day(patch));
const sum = (made: PhoneMade[]) =>
  made.reduce((all, it) => all + it.seconds, 0);

describe("the sessions of a day", () => {
  it("is one without a time of day when nobody saw when", () => {
    expect(make({})).toMatchObject([
      { startMs: FROM + 12 * HOUR, seconds: 600, dayOnly: true },
    ]);
    expect(make({ seconds: 59 })).toEqual([]);
  });

  it("stays inside the day, however long it is", () => {
    const [long] = make({ seconds: 20 * 3600 });
    expect(long.startMs).toBe(FROM + 4 * HOUR);
  });

  it("lies before the phone was asked, and does not wander", () => {
    const first = make({ readAtMs: FROM + 9 * HOUR });
    expect(first[0].startMs).toBe(FROM + 9 * HOUR - 600_000);
    const evening = make({
      readAtMs: FROM + 20 * HOUR,
      seconds: 900,
      made: first,
    });
    expect(evening[0]).toEqual({ ...first[0], seconds: 900 });
  });

  it("takes the times where they are known", () => {
    const made = make({
      seconds: 900,
      stretches: [stretch(8, 310), stretch(18, 600)],
    });
    expect(made.map((it) => it.startMs)).toEqual([
      FROM + 8 * HOUR,
      FROM + 18 * HOUR,
    ]);
    expect(made.some((it) => it.dayOnly)).toBe(false);
    expect(sum(made)).toBeLessThanOrEqual(900);
    expect(sum(made)).toBeGreaterThan(890);
  });

  it("never counts the time the phone lay there locked", () => {
    const made = make({ seconds: 600, stretches: [stretch(8, 8 * 3600)] });
    expect(made).toMatchObject([{ startMs: FROM + 8 * HOUR, seconds: 600 }]);
  });

  it("keeps what was played besides the known times", () => {
    const made = make({ seconds: 1800, stretches: [stretch(18, 600)] });
    expect(made.map((it) => [it.dayOnly, it.seconds])).toEqual([
      [false, 600],
      [true, 1200],
    ]);
    // Too short for a session of its own: part of the rest.
    expect(make({ stretches: [stretch(18, 30)] })).toMatchObject([
      { dayOnly: true, seconds: 600 },
    ]);
  });

  it("leaves out what began after the phone was asked", () => {
    const made = make({
      readAtMs: FROM + 17 * HOUR,
      stretches: [stretch(18, 600)],
    });
    expect(made).toMatchObject([{ dayOnly: true, seconds: 600 }]);
  });

  it("has ids no PC gives, the same every time", () => {
    const id = phoneSessionId("phone", "Subway Surf", "2026-12-12");
    expect(id).toBe(phoneSessionId("phone", "Subway Surf", "2026-12-12"));
    expect(id).not.toBe(phoneSessionId("other", "Subway Surf", "2026-12-12"));
    expect(id).toBeGreaterThan(PHONE_SESSION_ID_BASE);
    expect(Number.isSafeInteger(id)).toBe(true);
    const ids = new Set(
      Array.from({ length: 20_000 }, (_, at) => phoneSessionId("p", "a", at)),
    );
    expect(ids.size).toBe(20_000);
  });
});

describe("recordPhonePlay", () => {
  const device = "aabbccdd-eeff-4040-8888-0123456789ab";
  const pc = "iPhone-AABBCCDDEEFF";
  type Value = { kind: string; key: string; content: unknown };
  const open = (records: Value[]) => load(JSON.stringify(records));
  const game = (patch: Partial<PhonePlayGame> = {}): PhonePlayGame => ({
    app: "Subway Surf",
    name: "Subway Surfers",
    coverUrl: "https://cover",
    igdbId: 6166,
    gameId: 788149,
    days: [day()],
    ...patch,
  });
  const run = (played: PhonePlayGame[], gone: string[] = []) => {
    const answer = JSON.parse(
      recordPhonePlay(JSON.stringify({ device, games: played, gone }), NOW),
    ) as {
      records: { kind: string; key: string; content: string | null }[];
      made: { made: PhoneMade[] }[];
    };
    return {
      records: answer.records.map((it) => ({
        ...it,
        content: it.content === null ? null : JSON.parse(it.content),
      })),
      made: answer.made[0].made,
    };
  };

  it("names timed and day-only sessions with a single synced record", () => {
    const played = [game({ days: [day({ stretches: [stretch(8, 300)] })] })];
    open([]);
    const { records } = run(played);
    expect(records.map((row) => row.content.pc)).toEqual([pc, pc]);
    expect(JSON.stringify(records)).not.toContain(device);
    const key = "iphone-aabbccddeeff";
    const alias = { kind: "pc-name", key, content: { name: "Travel" } };
    expect(JSON.parse(renamePhone(device, " Travel "))).toEqual([
      { ...alias, content: JSON.stringify(alias.content) },
    ]);
    open([...records, alias]);
    expect(JSON.parse(deviceNames())).toEqual({ [key]: alias.content });
    expect(JSON.parse(sessions())).toMatchObject([{ pc }, { pc }]);
    expect(JSON.parse(renamePhone(device, "Travel"))).toEqual([]);
    expect(JSON.parse(renamePhone(device, ""))).toEqual([
      { ...alias, content: null },
    ]);
    expect(run(played).records).toEqual([]);
  });

  it("tags only unassigned iPhone sessions and preserves their edits on reimport", () => {
    open([]);
    const first = run([game()]);
    const row = first.records[0];
    const edited = { ...row.content, note: "On the train" };
    const ids = JSON.stringify([edited.id]);
    open([{ ...row, content: { ...edited, pc: undefined } }]);
    const tagged = JSON.parse(tagPhoneSessions(device, ids));
    expect(tagged).toMatchObject([{ kind: "session", key: row.key }]);
    expect(JSON.parse(tagged[0].content)).toEqual(edited);
    const same = game({ days: [day({ made: first.made })] });
    expect(run([same]).records).toEqual([{ ...row, content: edited }]);
    for (const content of [
      { ...edited, pc: "iPhone-123456789ABC" },
      { ...edited, pc: undefined, origin: "manual" },
    ]) {
      open([{ ...row, content }]);
      expect(JSON.parse(tagPhoneSessions(device, ids))).toEqual([]);
      expect(run([game({ days: [day({ seconds: 900 })] })]).records).toEqual(
        [],
      );
    }
  });

  it("makes a session every PlayCounter understands", () => {
    open([]);
    const { records } = run([game()]);
    expect(records).toHaveLength(1);
    expect(records[0].content).toEqual({
      id: Number(records[0].key),
      gameId: 788149,
      source: "igdb",
      igdbId: 6166,
      gameName: "Subway Surfers",
      coverUrl: "https://cover",
      exeName: "",
      startedAt: "2026-12-12T12:00:00.000Z",
      endedAt: "2026-12-12T12:10:00.000Z",
      durationSeconds: 600,
      origin: "iphone",
      pc,
      dayOnly: true,
    });
    open(records);
    expect(JSON.parse(games(NOW)) as IphoneGame[]).toMatchObject([
      { key: "igdb#6166", totalSeconds: 600, sessionCount: 1 },
    ]);
    expect(JSON.parse(sessions()) as IphoneSession[]).toMatchObject([
      { origin: "iphone", dayOnly: true, seconds: 600 },
    ]);
    const { summary } = JSON.parse(history(NOW, FROM, NOW));
    expect(summary).toMatchObject({
      totalSeconds: 600,
      activeDays: 1,
      longestSessionSeconds: 0,
    });
  });

  it("adds to the game the PC has already", () => {
    const pc = {
      id: 1,
      gameId: 788149,
      igdbId: 6166,
      source: "igdb",
      gameName: "Subway Surfers",
      exeName: "surf.exe",
      startedAt: "2026-12-11T12:00:00.000Z",
      endedAt: "2026-12-11T13:00:00.000Z",
      durationSeconds: 3600,
    };
    const before = [{ kind: "session", key: "1", content: pc }];
    open(before);
    open([...before, ...run([game()]).records]);
    expect(JSON.parse(games(NOW)) as IphoneGame[]).toMatchObject([
      { totalSeconds: 4200, sessionCount: 2 },
    ]);
  });

  it("finds a game without a catalog entry by its name", () => {
    const own = { name: "tile tempest", igdbId: undefined, gameId: undefined };
    open([]);
    const first = run([game(own)]).records[0].content;
    expect(first).toMatchObject({ source: "custom" });
    expect(first.gameId).toBeLessThan(0);
    const pc = { ...first, id: 1, gameId: -5, gameName: "Tile Tempest" };
    open([{ kind: "session", key: "1", content: { ...pc, origin: "manual" } }]);
    expect(run([game(own)]).records[0].content).toMatchObject({
      gameId: -5,
      gameName: "Tile Tempest",
    });
  });

  it("writes nothing twice, and only what is new", () => {
    open([]);
    const first = run([game()]);
    open(first.records);
    const same = game({ days: [day({ made: first.made })] });
    expect(run([same]).records).toEqual([]);
    const more = run([
      game({ days: [day({ made: first.made, seconds: 900 })] }),
    ]);
    expect(more.records).toHaveLength(1);
    expect(more.records[0].content.durationSeconds).toBe(900);
  });

  it("leaves a PC's changes alone", () => {
    open([]);
    const first = run([game()]);
    const edited = {
      ...first.records[0].content,
      note: "On the train",
      counts: { deaths: 3 },
      durationSeconds: 300,
      newField: true,
    };
    open([{ ...first.records[0], content: edited }]);
    const same = game({ days: [day({ made: first.made })] });
    expect(run([same]).records).toEqual([]);
    // Five minutes more were played: they come on top of the correction.
    const more = game({ days: [day({ made: first.made, seconds: 900 })] });
    const again = run([more]);
    expect(again.records[0].content).toMatchObject({
      note: "On the train",
      counts: { deaths: 3 },
      newField: true,
      startedAt: edited.startedAt,
      durationSeconds: 600,
    });
    open(again.records);
    const later = game({ days: [day({ made: again.made, seconds: 1000 })] });
    expect(run([later]).records[0].content.durationSeconds).toBe(700);
  });

  it("keeps a corrected session inside its day", () => {
    open([]);
    const first = run([game()]);
    const startedAt = new Date(FROM + 23 * HOUR).toISOString();
    const edited = { ...first.records[0].content, startedAt };
    open([{ ...first.records[0], content: edited }]);
    const more = game({
      days: [day({ made: first.made, seconds: 600 + 3 * 3600 })],
    });
    const [{ content }] = run([more]).records;
    expect(content.durationSeconds).toBe(600 + 3 * 3600);
    expect(Date.parse(content.endedAt)).toBe(FROM + 24 * HOUR);
  });

  it("brings back only what was played after a session was deleted", () => {
    open([]);
    const first = run([game()]);
    const gone = [first.records[0].key];
    const next = (seconds: number, made: PhoneMade[]) =>
      run([game({ days: [day({ made, seconds })] })], gone);
    expect(next(600, first.made).records).toEqual([]);
    // Half a minute is no session yet, and not forgotten either.
    const short = next(630, first.made);
    expect(short.records).toEqual([]);
    expect(short.made).toEqual(first.made);
    const more = next(690, short.made);
    expect(more.records[0]).toMatchObject({
      key: gone[0],
      content: { dayOnly: true, durationSeconds: 90 },
    });
    // Deleted before the account had it, nobody else knows of it.
    open([]);
    expect(run([game({ days: [day({ made: first.made })] })]).records).toEqual(
      [],
    );
    open(more.records);
    const later = run([
      game({ days: [day({ made: more.made, seconds: 720 })] }),
    ]);
    expect(later.records[0].content.durationSeconds).toBe(120);
  });

  it("moves its sessions to the game the player names", () => {
    open([]);
    const wrong = game({ days: [day({ stretches: [stretch(8, 300)] })] });
    const first = run([wrong]);
    const played = first.records.map((it, at) => ({
      ...it,
      content: {
        ...it.content,
        note: `Note ${at}`,
        playthroughId: "ng+",
        counts: { deaths: 2, wins: 5 },
      },
    }));
    open(played);
    const right = {
      ...wrong,
      name: "Chess",
      igdbId: 42,
      gameId: 7,
      days: [day({ made: first.made, stretches: [stretch(8, 300)] })],
    };
    // Only when the player said so: a PC may have moved them on purpose.
    expect(run([right]).records).toEqual([]);
    const moved = run([{ ...right, moves: true }]).records;
    expect(moved).toHaveLength(2);
    for (const [at, { key, content }] of moved.entries()) {
      expect(key).toBe(played[at].key);
      expect(content).toMatchObject({
        gameId: 7,
        igdbId: 42,
        gameName: "Chess",
        note: `Note ${at}`,
        counts: { deaths: 2 },
        startedAt: played[at].content.startedAt,
        durationSeconds: played[at].content.durationSeconds,
      });
      expect(content.counts).not.toHaveProperty("wins");
      expect(content).not.toHaveProperty("playthroughId");
    }
    open(moved);
    expect(run([{ ...right, moves: true }]).records).toEqual([]);
    // To a title the catalog does not know, the catalog's id goes.
    const own = {
      ...right,
      name: "Mine",
      igdbId: undefined,
      gameId: undefined,
    };
    const [{ content }] = run([{ ...own, moves: true }]).records;
    expect(content).toMatchObject({ source: "custom", gameName: "Mine" });
    expect(content).not.toHaveProperty("igdbId");
  });

  it("adds nothing again after a new installation", () => {
    open([]);
    const first = run([game()]);
    open(first.records);
    const again = run([game()]);
    expect(again.records).toEqual([]);
    expect(again.made).toEqual(first.made);
  });

  it("recovers timed play without Live events, including later imports", () => {
    open([]);
    const first = run([
      game({ days: [day({ stretches: [stretch(8, 600)] })] }),
    ]);
    open(first.records);
    const again = run([game()]);
    expect(again.records).toEqual([]);
    expect(again.made).toEqual(first.made);
    expect(run([game({ days: [day({ made: again.made })] })]).records).toEqual(
      [],
    );
    expect(run([game({ days: [day({ seconds: 10 })] })]).records).toEqual([]);

    const more = run([
      game({ days: [day({ seconds: 900, made: again.made })] }),
    ]);
    expect(more.records).toHaveLength(1);
    expect(more.records[0].content).toMatchObject({
      dayOnly: true,
      durationSeconds: 300,
    });
    expect(sum(more.made)).toBe(900);
  });

  it("recovers mixed days without claiming another device's play", () => {
    open([]);
    const first = run([
      game({ days: [day({ stretches: [stretch(8, 300)] })] }),
    ]);
    const other = phoneSessionId("elsewhere", "Subway Surf", FROM + 8 * HOUR);
    const foreign = {
      ...first.records[0],
      key: String(other),
      content: { ...first.records[0].content, id: other },
    };
    open([...first.records, foreign]);
    const again = run([game()]);
    expect(again.records).toEqual([]);
    expect(again.made).toEqual(first.made);
    open([foreign]);
    expect(run([game()]).records[0].content.durationSeconds).toBe(600);
  });

  it("respects a deleted session even after losing its local snapshot", () => {
    open([]);
    const first = run([game()]);
    expect(run([game()], [first.records[0].key]).records).toEqual([]);
    const live = game({ days: [day({ stretches: [stretch(8, 600)] })] });
    const timed = run([live]);
    expect(run([live], [timed.records[0].key]).records).toEqual([]);
  });

  it("keeps an annotated remainder even below the clock tolerance", () => {
    open([]);
    const first = run([game({ days: [day({ seconds: 60 })] })]);
    const annotated = {
      ...first.records[0].content,
      note: "First try",
      counts: { deaths: 1 },
    };
    open([{ ...first.records[0], content: annotated }]);
    const next = run([
      game({
        days: [
          day({
            made: first.made,
            seconds: 660,
            stretches: [stretch(18, 600)],
          }),
        ],
      }),
    ]);
    expect(next.records).toHaveLength(1);
    expect(next.records[0].content).toMatchObject({ durationSeconds: 600 });
    expect(next.made).toContainEqual(first.made[0]);
    expect(sum(next.made)).toBe(660);
  });

  it("does not erase a note when delayed timing covers the entire day", () => {
    open([]);
    const first = run([game()]);
    open([
      {
        ...first.records[0],
        content: { ...first.records[0].content, note: "First try" },
      },
    ]);
    const next = run([game({ days: [day({ stretches: [stretch(8, 600)] })] })]);
    expect(next.records).toEqual([]);
    expect(next.made).toEqual(first.made);
  });

  it.each([
    { hours: 40, recordedSecondsAtRead: undefined, expected: 45 },
    { hours: 40, recordedSecondsAtRead: 5 * 3600, expected: 45 },
    { hours: 43, recordedSecondsAtRead: 0, expected: 48 },
  ])(
    "counts phone sessions on top of a launcher reading ($hours hours, snapshot $recordedSecondsAtRead)",
    ({ hours, recordedSecondsAtRead, expected }) => {
      open([]);
      const phone = run([game({ days: [day({ seconds: 5 * 3600 })] })]);
      const date = new Date(NOW).toISOString();
      const steam = {
        kind: "import",
        key: "steam:100",
        content: {
          provider: "steam",
          externalId: "100",
          igdbId: 6166,
          gameId: 788149,
          source: "igdb",
          name: "Subway Surfers",
          coverUrl: "",
          importedAt: date,
          lastReadAt: date,
          providerSeconds: hours * 3600,
          recordedSecondsAtRead,
          linkedExeNames: [],
        },
      };
      open([steam, ...phone.records]);
      expect(JSON.parse(games(NOW))).toMatchObject([
        { totalSeconds: expected * 3600 },
      ]);
    },
  );

  it("adds phone time independently of console and PC launchers", () => {
    open([]);
    const phone = run([game({ days: [day({ seconds: 5 * 3600 })] })]);
    const date = new Date(NOW).toISOString();
    const records = ["steam", "playstation"].map((provider) => ({
      kind: "import",
      key: provider + ":100",
      content: {
        provider,
        externalId: "100",
        igdbId: 6166,
        gameId: 788149,
        source: "igdb",
        name: "Subway Surfers",
        coverUrl: "",
        importedAt: date,
        lastReadAt: date,
        providerSeconds: 20 * 3600,
        linkedExeNames: [],
      },
    }));
    open([...phone.records, ...records]);
    expect(JSON.parse(games(NOW))).toMatchObject([{ totalSeconds: 45 * 3600 }]);
  });

  it("takes the sessions back when it is no game", () => {
    open([]);
    const first = run([game()]);
    open(first.records);
    const gone = run([game({ days: [day({ seconds: 0, made: first.made })] })]);
    expect(gone.records).toEqual([
      { kind: "session", key: first.records[0].key, content: null },
    ]);
    expect(gone.made).toEqual([]);
  });

  it("puts the times in once they are known", () => {
    open([]);
    const first = run([game()]);
    open(first.records);
    const next = run([
      game({
        days: [day({ made: first.made, stretches: [stretch(18, 600)] })],
      }),
    ]);
    expect(next.records.map((it) => it.content === null)).toEqual([
      false,
      true,
    ]);
    expect(next.records[0].content).not.toHaveProperty("dayOnly");
  });
});
