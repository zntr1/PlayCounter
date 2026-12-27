import type { Session } from "@playcounter/shared";

/* A long history in little room. What many sessions share (game, cover, file,
   PC) is written once, in a table; a session is a short row:

     [entry in the table, id, start, end, counted seconds, everything else]

   The start is in milliseconds, the end in milliseconds after it. A date
   written in another way stays the text it is. "Everything else" (a note,
   counters) also holds fields that a later version adds.

   The saved text is then the JSON it always was, with these sessions, behind
   one character that makes it no valid JSON. A version that does not know
   the packed form says that it can't read the saved data and leaves it
   alone, where it would show an empty History and save that otherwise. */

const PACKED_MARK = "~";
const VERSION = 1;

/** What sessions of one game, file and PC have in common. */
const TABLE_FIELDS: ReadonlySet<string> = new Set<keyof Session>([
  "playthroughId",
  "gameId",
  "igdbId",
  "gameName",
  "coverUrl",
  "source",
  "communitySuggestionId",
  "communitySuggestionVerified",
  "communitySuggestionStatus",
  "communitySuggestionNote",
  "exeName",
  "origin",
  "console",
  "pc",
  "emulator",
]);

type Packed = { v: number; entries: object[]; rows: unknown[] };

/** A session's texts: its entry in the table, and its row without the place
 *  of that entry. A session that does not fit has no entry; its row is the
 *  session itself. */
type Texts = { entry: string | null; row: string };

// A session is never changed in place. Its place in the table is not kept: it
// moves with the list.
const textsOf = new WeakMap<Session, Texts>();

const isoText = (ms: number) => new Date(ms).toISOString();

/** Milliseconds, when they give exactly this text again. */
function exactMs(text: string) {
  const ms = Date.parse(text);
  return Number.isFinite(ms) && isoText(ms) === text ? ms : null;
}

function sessionTexts(session: Session): Texts {
  const { id, startedAt, endedAt, durationSeconds, ...other } = session;
  if (
    !Number.isFinite(id) ||
    typeof startedAt !== "string" ||
    (endedAt !== null && typeof endedAt !== "string") ||
    (durationSeconds !== null && !Number.isFinite(durationSeconds))
  ) {
    return { entry: null, row: JSON.stringify(session) };
  }
  const entry: Record<string, unknown> = {};
  let rest: Record<string, unknown> | undefined;
  for (const [key, value] of Object.entries(other)) {
    if (value === undefined) continue;
    if (TABLE_FIELDS.has(key)) entry[key] = value;
    else (rest ??= {})[key] = value;
  }
  const startMs = exactMs(startedAt);
  const endMs = endedAt === null ? null : exactMs(endedAt);
  const row = [
    id,
    startMs ?? startedAt,
    startMs !== null && endMs !== null ? endMs - startMs : endedAt,
    durationSeconds,
  ];
  return {
    entry: JSON.stringify(entry),
    row: JSON.stringify(rest ? [...row, rest] : row).slice(1),
  };
}

/** The sessions as JSON, packed. */
export function packSessions(sessions: readonly Session[]) {
  const places = new Map<string, number>();
  const rows = sessions.map((session) => {
    if (!isObject(session)) return JSON.stringify(session);
    let texts = textsOf.get(session);
    if (!texts) {
      texts = sessionTexts(session);
      textsOf.set(session, texts);
    }
    if (texts.entry === null) return texts.row;
    let place = places.get(texts.entry);
    if (place === undefined) {
      place = places.size;
      places.set(texts.entry, place);
    }
    return `[${place},${texts.row}`;
  });
  return `{"v":${VERSION},"entries":[${[...places.keys()].join(",")}],"rows":[${rows.join(",")}]}`;
}

function isObject(value: unknown): value is object {
  return typeof value === "object" && value !== null;
}

/** Throws when they can't be read: damaged, or packed by a newer version. */
function unpackSessions(packed: unknown): Session[] {
  const { v, entries, rows } = packed as Packed;
  // i18n-exempt: diagnostic, the app says that it can't read the saved data
  if (v !== VERSION) throw new Error("Unknown form of packed sessions");
  return rows.map((row) => {
    if (!Array.isArray(row)) return row as Session;
    const [place, id, start, end, durationSeconds, rest] = row;
    // i18n-exempt: diagnostic, as above
    if (!isObject(entries[place])) throw new Error("Damaged packed sessions");
    return {
      id,
      ...entries[place],
      startedAt: typeof start === "number" ? isoText(start) : start,
      endedAt: typeof end === "number" ? isoText(start + end) : end,
      durationSeconds,
      ...rest,
    };
  });
}

export function isPackedText(text: string | null) {
  return text !== null && text.startsWith(PACKED_MARK);
}

/** Makes the packed text of the library's JSON, in which packSessions wrote
 *  the sessions. */
export function markPacked(json: string) {
  return PACKED_MARK + json;
}

/** The whole library as a packed text. */
export function packSavedText(library: {
  sessions?: readonly Session[];
  [field: string]: unknown;
}) {
  const { sessions = [], ...rest } = library;
  const fields = Object.entries(rest)
    .map(([key, value]) => [JSON.stringify(key), JSON.stringify(value)])
    .filter(([, value]) => value !== undefined);
  return markPacked(
    `{${[...fields, ['"sessions"', packSessions(sessions)]]
      .map((field) => field.join(":"))
      .join(",")}}`,
  );
}

/** The library in a saved text, plain or packed. Throws when it can't be
 *  read. */
export function readSavedText(text: string): unknown {
  if (!isPackedText(text)) return JSON.parse(text);
  const library = JSON.parse(text.slice(PACKED_MARK.length));
  return { ...library, sessions: unpackSessions(library.sessions) };
}

/** Only the settings in a saved text, for what needs one before the app has
 *  loaded. Throws when the text can't be read. */
export function readSavedSettings(
  text: string | null,
): Record<string, unknown> | undefined {
  if (!text) return undefined;
  const library = JSON.parse(
    isPackedText(text) ? text.slice(PACKED_MARK.length) : text,
  );
  return library?.settings;
}
