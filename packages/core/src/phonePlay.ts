import type { GameSource, Session } from "@playcounter/shared";
import { hashToCustomIdNamespace } from "./library/localGameIds";
import { MIN_SESSION_DURATION_SECONDS } from "./sessionPersistence";

/* Play on the iPhone itself, as sessions like any other. iOS tells how long
   each game was used on a day. When, only the extra shortcut "PlayCounter
   Live" tells. So a day becomes its sessions where they are known, and one
   session without a time of day (`dayOnly`) for the rest. Their lengths
   always add up to what iOS measured. Pure. */

/** One stretch in a game, as "PlayCounter Live" saw it. */
export type PhoneStretch = { startMs: number; endMs: number; seconds: number };

/** A session as this iPhone last made it. What a PC changed in it since is
 *  not in here: only what iOS measures anew is written again. */
export type PhoneMade = {
  id: number;
  startMs: number;
  seconds: number;
  dayOnly: boolean;
};

export type PhoneDay = {
  /** The phone's own day, "2026-12-13", and its bounds. */
  day: string;
  fromMs: number;
  toMs: number;
  /** What iOS measured, and when it was asked. */
  seconds: number;
  readAtMs: number;
  stretches: PhoneStretch[];
  made: PhoneMade[];
};

/** Above every id a PC gives (milliseconds times 1000), below 2^53. */
export const PHONE_SESSION_ID_BASE = 4_000_000_000_000_000;
const PHONE_SESSION_IDS = 4_500_000_000_000_000;

/** The same for the same play, so an app that was installed again writes
 *  the sessions the account has already, and none twice. */
export function phoneSessionId(...parts: (string | number)[]) {
  // cyrb53: 53 bits from two 32 bit halves.
  let high = 0xdeadbeef;
  let low = 0x41c6ce57;
  for (const char of parts.join("|")) {
    const code = char.codePointAt(0)!;
    high = Math.imul(high ^ code, 2654435761);
    low = Math.imul(low ^ code, 1597334677);
  }
  high = Math.imul(high ^ (high >>> 16), 2246822507);
  high ^= Math.imul(low ^ (low >>> 13), 3266489909);
  low = Math.imul(low ^ (low >>> 16), 2246822507);
  low ^= Math.imul(high ^ (high >>> 13), 3266489909);
  const hash = 4294967296 * (2097151 & low) + (high >>> 0);
  return PHONE_SESSION_ID_BASE + (hash % PHONE_SESSION_IDS);
}

/** The id of a game no catalog knows: the same on every iPhone. */
export const phoneGameId = (name: string) =>
  hashToCustomIdNamespace(`iphone:${name.trim()}`);

const HALF_DAY_MS = 12 * 3_600_000;

export function phoneSessions(
  device: string,
  app: string,
  day: PhoneDay,
  // Keep the original day-only row when it has a note or counters.
  reservedSeconds = 0,
): PhoneMade[] {
  const measured = Math.round(day.seconds);
  if (measured < MIN_SESSION_DURATION_SECONDS) return [];
  const stretches = day.stretches.filter(
    (it) =>
      it.startMs >= day.fromMs &&
      it.startMs < day.toMs &&
      it.endMs <= day.readAtMs &&
      it.endMs > it.startMs,
  );
  const seen = stretches.reduce((sum, it) => sum + it.seconds, 0);
  // Nobody says when the phone was locked in the middle of a game: the
  // stretches can be far too long. Their starts are true, and iOS's length.
  const available = Math.max(0, measured - reservedSeconds);
  const share = seen > available ? available / seen : 1;
  const sessions = stretches
    .map(
      (it): PhoneMade => ({
        id: phoneSessionId(device, app, it.startMs),
        startMs: it.startMs,
        seconds: Math.floor(it.seconds * share),
        dayOnly: false,
      }),
    )
    .filter((it) => it.seconds >= MIN_SESSION_DURATION_SECONDS);

  const rest = measured - sessions.reduce((sum, it) => sum + it.seconds, 0);
  if (
    sessions.length > 0 &&
    !reservedSeconds &&
    rest < Math.max(MIN_SESSION_DURATION_SECONDS, measured * 0.1)
  ) {
    // Two clocks, not more play.
    const longest = sessions.reduce((best, it) =>
      it.seconds > best.seconds ? it : best,
    );
    longest.seconds += rest;
    return sessions;
  }
  const id = phoneSessionId(device, app, day.day);
  // It has to lie somewhere in the day: before the phone was asked, and
  // where it was the last time, so it does not wander.
  const latest = Math.min(day.toMs, day.readAtMs) - rest * 1000;
  const before = day.made.find((it) => it.id === id)?.startMs;
  const wanted =
    before ?? (day.readAtMs < day.toMs ? latest : day.fromMs + HALF_DAY_MS);
  const startMs = Math.max(day.fromMs, Math.min(wanted, latest));
  return [...sessions, { id, startMs, seconds: rest, dayOnly: true }];
}

export type PhoneGameRef = {
  gameId: number;
  source: GameSource;
  igdbId?: number;
  gameName: string;
  coverUrl: string;
};

const iso = (ms: number) => new Date(ms).toISOString();

const times = (made: PhoneMade) => ({
  startedAt: iso(made.startMs),
  endedAt: iso(made.startMs + made.seconds * 1000),
  durationSeconds: made.seconds,
});

/** A new session of the iPhone. */
export function phoneSession(
  game: PhoneGameRef,
  made: PhoneMade,
  pc: string,
): Session {
  return {
    id: made.id,
    ...game,
    exeName: "",
    ...times(made),
    origin: "iphone",
    pc,
    ...(made.dayOnly ? { dayOnly: true as const } : {}),
  };
}

/**
 * `stored` with what iOS measured since; the same object when that is
 * nothing new. `before`: the session as this iPhone last made it. Unknown
 * after a new installation: then the account's counts, unless more was played.
 *
 * Times the player corrected stay corrected: only what was played since is
 * added to them.
 */
export function phoneSessionAgain(
  stored: Record<string, unknown>,
  before: PhoneMade | undefined,
  made: PhoneMade,
  day: Pick<PhoneDay, "fromMs" | "toMs" | "readAtMs">,
) {
  const next = times(made);
  const held =
    typeof stored.durationSeconds === "number" ? stored.durationSeconds : 0;
  if (!before) return made.seconds > held ? { ...stored, ...next } : stored;
  if (before.startMs === made.startMs && before.seconds === made.seconds) {
    return stored;
  }
  const startMs = Date.parse(String(stored.startedAt));
  if (
    !Number.isFinite(startMs) ||
    (startMs === before.startMs && held === before.seconds)
  ) {
    return { ...stored, ...next };
  }
  const seconds = held + made.seconds - before.seconds;
  if (seconds === held || seconds < MIN_SESSION_DURATION_SECONDS) return stored;
  // Without a time of day it still has to lie in its day.
  const latest = Math.min(day.toMs, day.readAtMs) - seconds * 1000;
  return {
    ...stored,
    ...times({
      ...made,
      startMs: stored.dayOnly
        ? Math.max(day.fromMs, Math.min(startMs, latest))
        : startMs,
      seconds,
    }),
  };
}

/**
 * What came on top of a session the player deleted. Only of one that stands
 * for a day's play without a time of day: more of that is a new session of
 * the same day. Null: nothing worth one yet.
 */
export function phoneSessionSince(
  before: PhoneMade | undefined,
  made: PhoneMade,
): PhoneMade | null {
  if (!before || !made.dayOnly) return null;
  const seconds = made.seconds - before.seconds;
  return seconds < MIN_SESSION_DURATION_SECONDS
    ? null
    : {
        ...made,
        seconds,
        startMs: made.startMs + (made.seconds - seconds) * 1000,
      };
}
