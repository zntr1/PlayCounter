import type {
  AccountHolds,
  AccountRecord,
  AccountRecordPushResult,
  AccountRecordsPushResponse,
  AccountRecordsResponse,
  Session,
} from "@playcounter/shared";
import { contentHash } from "./account/hash";
import { mergeRecord } from "./account/merge";
import {
  HOLDS_EVERYTHING,
  recordWithoutNotes,
  savedFromRecords,
  type AccountRecordValue,
} from "./account/records";
import { createDefaultSettings } from "./defaultSettings";
import {
  createGameIdentityResolver,
  getGameJournal,
  resolvedCanonicalGameKey,
} from "./gameIdentity";
import { dailyTotals, summaryStats } from "./historyStats";
import {
  hydratePersistedState,
  type HydratedState,
  type PersistedState,
} from "./hydratePersistedState";
import { ownGamesFromState } from "./library/ownGames";
import { setPerFolderFiles } from "./library/perFolderFiles";
import { sanitizePersistedShape } from "./persistedShape";
import {
  emptyJournal,
  hiddenGameKeys,
  journalHiddenIn,
  journalKey,
  matchingJournalKeys,
  NOTE_LIMIT,
  SESSION_NOTE_LIMIT,
  type GameJournal,
  type GameStatus,
  type GameTier,
} from "./personalLibrary";
import { setTextSource, type TextValues } from "./text";

/* What the iPhone app asks the core for. It runs this in JavaScriptCore:
   everything goes in and comes out as JSON text, and the loaded library stays
   here between calls. Nothing here writes to the account: the app keeps each
   record exactly as the server sent it and changes single fields in it
   (editGame, editSession), with mergeRecord when another device changed the
   record too. A record's content stays JSON text on the Swift side: reading
   it there could drop what the app does not know, or write a number
   differently. */

export type LoadOptions = {
  /** What the account holds; everything when not named. */
  holds?: AccountHolds;
  /** File names the server marks "per folder" (library/perFolderFiles.ts). */
  perFolderFiles?: string[];
};

export type IphoneGame = {
  /** The game's identity: IGDB id, else source and id. */
  key: string;
  gameId: number;
  source: string | null;
  igdbId?: number;
  name: string;
  coverUrl: string;
  totalSeconds: number;
  sessionCount: number;
  /** Only with evidence of play. */
  lastPlayedAt?: string;
  addedAt?: string;
  providers: string[];
  emulators: string[];
  status: string | null;
  tier?: string;
  favorite: boolean;
  note: string;
  /** Shelves the player put it on; not the ones that fill themselves. */
  shelfIds: string[];
  /** A shelf keeps it out of the list of all games. */
  hidden: boolean;
};

export type IphoneSession = {
  id: number;
  gameKey: string;
  gameName: string;
  coverUrl: string;
  startedAt: string;
  endedAt: string | null;
  seconds: number;
  origin?: string;
  console?: string;
  note?: string;
  counts?: Record<string, number>;
  /** A shelf keeps its game out of the history: not listed there, and not in
   *  the history's figures. The game's own page shows it. */
  hidden: boolean;
};

/** What the player changed about a game; what is absent stays. */
export type GamePatch = {
  status?: GameStatus | null;
  tier?: GameTier | null;
  favorite?: boolean;
  note?: string;
  shelfIds?: string[];
};

/** A record as the app stores it: the content as JSON text. */
type TextRecord = {
  kind: string;
  key: string;
  version: number;
  /** Null when deleted. */
  content: string | null;
};

let loaded: HydratedState | null = null;
/** The contents as the app holds them, for the kinds it can change. */
let held = new Map<string, unknown>();
let heldNotes = true;

function library() {
  // i18n-exempt: a mistake in the app's code, never shown to the player
  if (!loaded) throw new Error("No library is loaded.");
  return loaded;
}

const identityOf = (state: HydratedState) => {
  const resolver = createGameIdentityResolver(
    state.gameMetadata,
    state.exeCache,
    state.libraryImports,
  );
  return (ref: Parameters<typeof resolvedCanonicalGameKey>[0]) =>
    resolvedCanonicalGameKey(ref, resolver);
};

/** The account's records become the library every other call reads. */
export function load(recordsJson: string, optionsJson = "{}") {
  const records = JSON.parse(recordsJson) as AccountRecordValue[];
  const options = JSON.parse(optionsJson) as LoadOptions;
  setPerFolderFiles(options.perFolderFiles ?? []);
  heldNotes = (options.holds ?? HOLDS_EVERYTHING).notes;
  held = new Map(
    records
      .filter(({ kind }) => kind === "journal" || kind === "session")
      .map(({ kind, key, content }) => [`${kind} ${key}`, content]),
  );
  const saved = savedFromRecords(
    records,
    {},
    { holds: options.holds ?? HOLDS_EVERYTHING },
  );
  loaded = hydratePersistedState(
    sanitizePersistedShape(saved) as PersistedState,
    { baseSettings: createDefaultSettings(""), apiEndpoint: "" },
  ).state;
}

/** Forgets the library, as after signing out. */
export function unload() {
  loaded = null;
  held = new Map();
}

export function games(nowMs: number) {
  const state = library();
  const identity = identityOf(state);
  return JSON.stringify(
    ownGamesFromState({ ...state, userIgnoredProcesses: new Set() }, nowMs).map(
      (game): IphoneGame => {
        const journal = getGameJournal(state, { ...game, gameName: game.name });
        return {
          key: identity({ ...game, gameName: game.name }),
          gameId: game.gameId,
          source: game.source,
          igdbId: game.igdbId,
          name: game.name,
          coverUrl: game.coverUrl,
          totalSeconds: game.totalSeconds,
          sessionCount: game.sessionCount,
          lastPlayedAt:
            game.hasLastPlayedEvidence || game.sessionCount > 0
              ? game.lastPlayedAt
              : undefined,
          addedAt: game.addedAt,
          providers: [...new Set(game.libraryImports.map((it) => it.provider))],
          emulators: game.emulatorIds,
          status: journal.status,
          tier: journal.tier,
          favorite: journal.favorite,
          note: journal.note,
          shelfIds: journal.shelfIds,
          hidden: journalHiddenIn(journal, state.personalShelves, "all"),
        };
      },
    ),
  );
}

/** The shelves in the player's order. */
export function shelves() {
  return JSON.stringify(library().personalShelves);
}

const hiddenInHistory = (
  state: HydratedState,
  identity: ReturnType<typeof identityOf>,
) =>
  hiddenGameKeys(
    state.gameJournals,
    state.personalShelves,
    identity,
    "history",
  );

/** Finished sessions, newest first. */
export function sessions() {
  const state = library();
  const identity = identityOf(state);
  const hidden = hiddenInHistory(state, identity);
  return JSON.stringify(
    [...state.recentSessions]
      .sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt))
      .map(
        (session: Session): IphoneSession => ({
          id: session.id,
          gameKey: identity(session),
          gameName: session.gameName ?? "",
          coverUrl: session.coverUrl ?? "",
          startedAt: session.startedAt,
          endedAt: session.endedAt,
          seconds: session.durationSeconds ?? 0,
          origin: session.origin,
          console: session.console,
          note: session.note,
          counts: session.counts,
          hidden: hidden.has(identity(session)),
        }),
      ),
  );
}

/** The figures over all sessions, and each day of a range. Days are the
 *  phone's own days. */
export function history(nowMs: number, fromMs: number, toMs: number) {
  const state = library();
  const identity = identityOf(state);
  const hidden = hiddenInHistory(state, identity);
  const shown =
    hidden.size === 0
      ? state.recentSessions
      : state.recentSessions.filter((it) => !hidden.has(identity(it)));
  return JSON.stringify({
    summary: summaryStats(shown, nowMs),
    days: [...dailyTotals(shown, fromMs, toMs)].map(
      ([day, { seconds, sessionCount }]) => ({ day, seconds, sessionCount }),
    ),
  });
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const textRecord = (record: AccountRecord): TextRecord => ({
  kind: record.kind,
  key: record.key,
  version: record.version,
  content:
    record.deleted || record.content === undefined
      ? null
      : JSON.stringify(record.content),
});

/** The server's answer to a pull, each content as text. */
export function readPull(responseJson: string) {
  const { records, version, hasMore, holds } = JSON.parse(
    responseJson,
  ) as AccountRecordsResponse;
  return JSON.stringify({
    records: records.map(textRecord),
    version,
    hasMore,
    holds,
  });
}

/** The server's answer to a push, each content as text. */
export function readPush(responseJson: string) {
  const { results, version, holds } = JSON.parse(
    responseJson,
  ) as AccountRecordsPushResponse;
  return JSON.stringify({
    results: results.map((result: AccountRecordPushResult) =>
      "conflict" in result
        ? {
            kind: result.kind,
            key: result.key,
            conflict: textRecord(result.conflict),
          }
        : result,
    ),
    version,
    holds,
  });
}

/** `content` as it may be sent: without notes when the account holds none. */
const sent = (kind: string, content: unknown) =>
  JSON.stringify(
    heldNotes ? content : (recordWithoutNotes(kind, content) ?? content),
  );

/** A record's content without the player's notes, for a change that waited
 *  while the player decided against notes in the account. */
export function withoutNotes(kind: string, contentJson: string) {
  const stripped = recordWithoutNotes(kind, JSON.parse(contentJson));
  return stripped ? JSON.stringify(stripped) : contentJson;
}

/**
 * The records to store for a change to a game, as `{ kind, key, content }`;
 * none when nothing changes. Call `load` again with them in place.
 *
 * A game's first journal also names its `base`, the empty one it started
 * from. When a PC made one meanwhile, `merge` can then tell what the player
 * changed here.
 *
 * A game can have several journals, once two entries turned out to be the
 * same game. A PC joins them into one and deletes the others. The iPhone may
 * not delete, so every one of them gets the change: joined, they read as the
 * player set it.
 */
export function editGame(key: string, patchJson: string, nowMs: number) {
  const state = library();
  const patch = JSON.parse(patchJson) as GamePatch;
  if (patch.note !== undefined && !heldNotes) {
    // i18n-exempt: a mistake in the app's code, never shown to the player
    throw new Error("The account holds no notes.");
  }
  const identity = identityOf(state);
  const game = ownGamesFromState(
    { ...state, userIgnoredProcesses: new Set() },
    nowMs,
  ).find((it) => identity({ ...it, gameName: it.name }) === key);
  // i18n-exempt: a mistake in the app's code, never shown to the player
  if (!game) throw new Error("The library has no such game.");
  const ref = { ...game, gameName: game.name };
  const before = getGameJournal(state, ref);
  const at = new Date(nowMs).toISOString();

  const set: Record<string, unknown> = {};
  if (patch.status !== undefined && patch.status !== before.status) {
    set.status = patch.status;
    set.statusAt = patch.status === null ? undefined : at;
  }
  if (patch.tier !== undefined && patch.tier !== (before.tier ?? null)) {
    set.tier = patch.tier ?? undefined;
    set.tierAt = patch.tier === null ? undefined : at;
  }
  if (patch.favorite !== undefined && patch.favorite !== before.favorite) {
    set.favorite = patch.favorite;
  }
  if (patch.note !== undefined) {
    const note = patch.note
      .slice(0, Math.max(NOTE_LIMIT, before.note.length))
      .trim();
    if (note !== before.note) set.note = note;
  }
  if (patch.shelfIds !== undefined) {
    // A shelf that fills itself takes no game by hand.
    const shelfIds = [...new Set(patch.shelfIds)].filter((id) =>
      state.personalShelves.some(
        (shelf) =>
          shelf.id === id && (!shelf.filters || before.shelfIds.includes(id)),
      ),
    );
    if (
      shelfIds.length !== before.shelfIds.length ||
      shelfIds.some((id) => !before.shelfIds.includes(id))
    ) {
      set.shelfIds = shelfIds;
    }
  }
  if (Object.keys(set).length === 0) return "[]";

  const keys = matchingJournalKeys(state.gameJournals, ref, identity).filter(
    (it) => isObject(held.get(`journal ${it}`)),
  );
  if (keys.length === 0) keys.push(journalKey(ref));
  return JSON.stringify(
    keys.map((it) => {
      const stored = held.get(`journal ${it}`) as GameJournal | undefined;
      const before = stored ?? emptyJournal(ref);
      return {
        kind: "journal",
        key: it,
        content: sent("journal", { ...before, ...set }),
        ...(stored ? {} : { base: JSON.stringify(before) }),
      };
    }),
  );
}

/** The record to store for a session's new note, as editGame answers. */
export function editSession(id: number, note: string) {
  library();
  const key = String(id);
  const content = held.get(`session ${key}`);
  // i18n-exempt: a mistake in the app's code, never shown to the player
  if (!heldNotes) throw new Error("The account holds no notes.");
  // i18n-exempt: a mistake in the app's code, never shown to the player
  if (!isObject(content)) throw new Error("The library has no such session.");
  const { note: before, ...rest } = content;
  const next = note.slice(0, SESSION_NOTE_LIMIT).trim();
  if (next === (before ?? "")) return "[]";
  return JSON.stringify([
    {
      kind: "session",
      key,
      content: JSON.stringify(next ? { ...rest, note: next } : rest),
    },
  ]);
}

/** One record both sides changed (account/merge.ts). `baseJson`: the record
 *  as the server last confirmed it here, null when there is none. */
export function merge(
  baseJson: string | null,
  theirsJson: string,
  mineJson: string,
) {
  return JSON.stringify(
    mergeRecord(
      baseJson === null ? undefined : JSON.parse(baseJson),
      JSON.parse(theirsJson),
      JSON.parse(mineJson),
    ),
  );
}

/** The short mark that tells whether a record's content changed. */
export function hash(contentJson: string) {
  return contentHash(JSON.parse(contentJson));
}

/** The app's language. `translate` gets the area, the English text and its
 *  values as JSON, and returns the text in that language. */
export function setLanguage(
  language: string,
  locale: string,
  translate?: (area: string, key: string, valuesJson: string) => string,
) {
  if (!translate) {
    setTextSource(null);
    return;
  }
  setTextSource({
    translate: (area: string, key: string, values?: TextValues) =>
      translate(area, key, JSON.stringify(values ?? {})),
    language: () => language,
    locale: () => locale,
  });
}
