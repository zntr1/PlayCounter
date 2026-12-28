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
  ORDER_KIND,
  recordWithoutNotes,
  savedFromRecords,
  type AccountRecordValue,
} from "./account/records";
import {
  controllerCounterId,
  COUNTER_LIMIT,
  COUNTER_NAME_LIMIT,
  counterName,
  counterTallies,
  DEATHS_COUNTER_ID,
  gameArchivedCounts,
  journalCounters,
  orderedCounters,
  sameCounterName,
  sanitizeCounts,
  withCounts,
  withoutCounter,
  type Counts,
  type GameCounter,
} from "./counters";
import { createDefaultSettings } from "./defaultSettings";
import {
  createGameIdentityResolver,
  gameMetadataKey,
  getGameJournal,
  resolvedCanonicalGameKey,
} from "./gameIdentity";
import {
  gameSecondsKey,
  gameSecondsKeys,
  gameSecondsRefFromKey,
} from "./gameSeconds";
import type { GameMetadata } from "./gameTypes";
import { dailyTotals, summaryStats } from "./historyStats";
import {
  hydratePersistedState,
  type HydratedState,
  type PersistedState,
} from "./hydratePersistedState";
import { ownGamesFromState } from "./library/ownGames";
import { providerFloorKey } from "./library/playtimeFloor";
import { setPerFolderFiles } from "./library/perFolderFiles";
import { normalizePlayCounterLibraryEntry } from "./library/playcounterLibrary";
import {
  GAME_HOURS,
  MONTH_HOURS,
  TOTAL_HOURS,
  milestoneMetrics,
  parseMilestoneId,
} from "./milestones";
import { sanitizePersistedShape } from "./persistedShape";
import { iphoneComputerName, withPcName } from "./pcNames";
import {
  defaultPlaythroughCompletion,
  defaultPlaythroughTime,
  emptyJournal,
  hiddenGameKeys,
  journalHiddenIn,
  journalKey,
  journalKeysByGame,
  matchesLibraryFilters,
  matchingJournalKeys,
  NAME_LIMIT,
  normalizeHiddenIn,
  NOTE_LIMIT,
  SESSION_NOTE_LIMIT,
  shelfHides,
  type GameJournal,
  type GameStatus,
  type GameTier,
  type PersonalShelf,
  type Playthrough,
  type PlaythroughCompletion,
} from "./personalLibrary";
import {
  phoneGameId,
  phoneSession,
  phoneSessionAgain,
  phoneSessionId,
  phoneSessions,
  phoneSessionSince,
  type PhoneDay,
  type PhoneGameRef,
  type PhoneMade,
} from "./phonePlay";
import {
  effectiveTotalSeconds,
  nextAdjustmentSeconds,
} from "./playtimeAdjustments";
import { buildPlayerCard, playtimePlaces } from "./account/playerCard";
import { AUTOMATIC_CROP, profileGame, showcaseOf } from "./account/profile";
import { profileBadges } from "./account/profileBadges";
import { setTextSource, type TextValues } from "./text";
import { placement, tierRows } from "./tierList";

/* What the iPhone app asks the core for. It runs this in JavaScriptCore:
   everything goes in and comes out as JSON text, and the loaded library stays
   here between calls. Nothing here writes to the account: the app keeps each
   record exactly as the server sent it and changes single fields in it
   (editGame, editSession), with mergeRecord when another device changed the
   record too. It makes records of its own for the sessions played on the iPhone
   itself (recordPhonePlay) or typed in (addSession), and for what Add game,
   New shelf and Hide do on a PC. A record's content stays JSON text on the Swift side: reading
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
  /** Its place in the tier, small first; absent until the player ordered it. */
  tierPos?: number;
  favorite: boolean;
  note: string;
  /** Shelves the player put it on; not the ones that fill themselves. */
  shelfIds: string[];
  /** Shelves with saved filters that show it. */
  filledShelfIds: string[];
  /** A shelf keeps it out of the list of all games. */
  hidden: boolean;
  /** Only added by hand, never played or imported: it can be taken out. */
  removable: boolean;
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
  pc?: string;
  console?: string;
  /** Only the day is known, not the time of day (phonePlay.ts). */
  dayOnly?: boolean;
  note?: string;
  /** The named playthrough it belongs to; absent in the game's first one. */
  playthroughId?: string;
  /** What was counted in it, in the counters' order. */
  counted: { id: string; name: string; count: number }[];
  /** A shelf keeps its game out of the history: not listed there, and not in
   *  the history's figures. The game's own page shows it. */
  hidden: boolean;
};

export type IphoneShelf = {
  id: string;
  name: string;
  /** It fills itself from saved filters: no game is put on it by hand. */
  fills: boolean;
  /** Its filters ask what is installed, which is different on every PC and
   *  unknown here: its games cannot be listed. */
  needsPc: boolean;
  /** The one hideGames puts games on. */
  forHiding: boolean;
  /** It keeps its games out of the library. */
  hides: boolean;
};

export type IphoneCounter = {
  id: string;
  name: string;
  /** Shown while the game runs. */
  shown: boolean;
  /** In all sessions, the ones folded into totals too. */
  total: number;
  /** The most in one session; 0 when that session is folded. */
  best: number;
};

/** A new counter (the app makes its id), or a change to one. */
export type CounterChange = {
  id: string;
  name?: string;
  shown?: boolean;
  isNew?: boolean;
  /** Takes it off the game. */
  gone?: boolean;
};

/** What the player changed about a game; what is absent stays. */
export type GamePatch = {
  status?: GameStatus | null;
  tier?: GameTier | null;
  favorite?: boolean;
  note?: string;
  shelfIds?: string[];
  /** The memberships toggled in a sheet, relative to the latest journal. */
  shelfChanges?: Record<string, boolean>;
};

/** A record as the app stores it: the content as JSON text. */
type TextRecord = {
  kind: string;
  key: string;
  version: number;
  /** Null when deleted. */
  content: string | null;
};

/** The phone shows the newest ones; the older ones count only in the games'
 *  totals. High enough that nobody gets there: reading 10,000 takes about
 *  0.3 s in JavaScriptCore without its compiler on an M-series Mac, 2,500
 *  take half of that. */
const SESSIONS_ON_IPHONE = 20_000;

let loaded: HydratedState | null = null;
/** The contents as the app holds them, for the kinds it can change. */
let held = new Map<string, unknown>();
let heldNotes = true;
const HELD_KINDS = new Set([
  "journal",
  "session",
  "library",
  "game",
  "adjustment",
  "shelf",
]);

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
  editIndex = null;
  summaries = null;
  const records = JSON.parse(recordsJson) as AccountRecordValue[];
  const options = JSON.parse(optionsJson) as LoadOptions;
  setPerFolderFiles(options.perFolderFiles ?? []);
  heldNotes = (options.holds ?? HOLDS_EVERYTHING).notes;
  held = new Map(
    records
      .filter(({ kind }) => HELD_KINDS.has(kind))
      .map(({ kind, key, content }) => [`${kind} ${key}`, content]),
  );
  const saved = savedFromRecords(
    records,
    {},
    { holds: options.holds ?? HOLDS_EVERYTHING },
  );
  loaded = hydratePersistedState(
    sanitizePersistedShape(saved) as PersistedState,
    {
      baseSettings: createDefaultSettings(""),
      apiEndpoint: "",
      sessionLimit: SESSIONS_ON_IPHONE,
    },
  ).state;
  loaded.gameJournals = wholeJournals(loaded.gameJournals);
}

/** A record can hold a journal without a part every journal has. A missing
 *  list is read as an empty one, and one that names no game belongs to none.
 *  What is stored stays as it is (`held`). */
const wholeJournals = (journals: Record<string, GameJournal>) => {
  const list = <T>(value: T[]) => (Array.isArray(value) ? value : []);
  return Object.fromEntries(
    Object.entries(journals)
      .filter(([, it]) => isObject(it) && isObject(it.game))
      .map(([key, it]) => [
        key,
        {
          ...it,
          playthroughs: list(it.playthroughs),
          shelfIds: list(it.shelfIds),
        },
      ]),
  );
};

/** Forgets the library, as after signing out. */
export function unload() {
  editIndex = null;
  summaries = null;
  loaded = null;
  held = new Map();
}

const needsPc = (shelf: PersonalShelf) =>
  shelf.filters?.installed !== undefined;

// Games and the profile are read together in one CoreEngine turn.
let summaries: {
  at: number;
  games: ReturnType<typeof ownGamesFromState>;
} | null = null;
function libraryGames(nowMs: number) {
  if (summaries?.at !== nowMs) {
    summaries = {
      at: nowMs,
      games: ownGamesFromState(
        { ...library(), userIgnoredProcesses: new Set() },
        nowMs,
      ),
    };
  }
  return summaries.games;
}

/** The same manual pick or most-played game as the desktop profile.
 * The iPhone resolves current IGDB art without changing a game's identity. */
export function profilePicture(nowMs: number) {
  const state = library();
  const games = libraryGames(nowMs).filter(
    (game) =>
      !journalHiddenIn(
        getGameJournal(state, { ...game, gameName: game.name }),
        state.personalShelves,
        "all",
      ),
  );
  const picture = state.playerProfile.picture;
  const key = picture && providerFloorKey(picture.game);
  const picked = key && games.find((game) => providerFloorKey(game) === key);
  let game = picked || undefined;
  if (!game) {
    for (const candidate of games) {
      if (candidate.totalSeconds <= 0) continue;
      if (
        !game ||
        candidate.totalSeconds > game.totalSeconds ||
        (candidate.totalSeconds === game.totalSeconds &&
          candidate.name.localeCompare(game.name) < 0)
      ) {
        game = candidate;
      }
    }
  }
  if (!game) return "null";
  const identity = identityOf(state)({ ...game, gameName: game.name });
  const { x, y, zoom } = picked && picture ? picture : AUTOMATIC_CROP;
  return JSON.stringify({
    pickedCoverUrl: state.customCoverArt[identity],
    igdbId:
      game.source !== "custom" && identity.startsWith("igdb#")
        ? Number(identity.slice(5))
        : undefined,
    coverUrl: game.coverUrl,
    x,
    y,
    zoom,
  });
}

export function games(nowMs: number) {
  return projectGames(nowMs, false);
}

/** Build the card from the very same library as the game list, in one pass. */
export function gamesWithProfile(nowMs: number) {
  return projectGames(nowMs, true);
}

function projectGames(nowMs: number, withProfile: boolean) {
  const state = library();
  const identity = identityOf(state);
  const filling = state.personalShelves.filter(
    (shelf) => shelf.filters && !needsPc(shelf),
  );
  const own = libraryGames(nowMs);
  const journals = new Map<(typeof own)[number], GameJournal>();
  const games = own.map((game): IphoneGame => {
    const journal = getGameJournal(state, { ...game, gameName: game.name });
    if (withProfile) journals.set(game, journal);
    const hidden = journalHiddenIn(journal, state.personalShelves, "all");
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
      tierPos: journal.tierPos,
      favorite: journal.favorite,
      note: journal.note,
      shelfIds: journal.shelfIds,
      // A shelf that narrows all games leaves out what is hidden there.
      filledShelfIds: hidden
        ? []
        : filling
            .filter((shelf) =>
              matchesLibraryFilters(game, journal, shelf.filters!, nowMs),
            )
            .map((shelf) => shelf.id),
      hidden,
      removable:
        held.has(`library igdb#${game.igdbId}`) &&
        game.sessionCount === 0 &&
        game.archivedSeconds === 0 &&
        game.libraryImports.length === 0 &&
        game.exeNames.length === 0 &&
        game.emulatorIds.length === 0,
    };
  });
  if (!withProfile) return JSON.stringify(games);

  // Hidden games count in the hours and tiers, as on the desktop. The card
  // leaves them out of the picture and the showcase (card.shown).
  const hidden = new Set(own.filter((_, i) => games[i].hidden));
  const visible = own.filter((game) => !hidden.has(game));
  const card = buildPlayerCard(
    own,
    (game) => {
      const journal = journals.get(game)!;
      return {
        ...journal,
        hidden: hidden.has(game),
        completedAt: journal.playthroughs.flatMap((run) =>
          run.completedAt ? [run.completedAt] : [],
        ),
      };
    },
    new Date(nowMs),
  );
  const profile = state.playerProfile;
  const picked = profileGame(profile.picture?.game, card.shown);
  const picture = picked ?? card.top[0];
  const crop = (picked && profile.picture) || AUTOMATIC_CROP;
  const banner = profileGame(profile.banner?.game, card.shown);
  const favorite =
    profileGame(profile.favorite, card.shown) ??
    card.shown.find((game) => game.favorite) ??
    card.top[0];
  const keys = new Map(
    own.map((game) => [
      providerFloorKey(game),
      identity({ ...game, gameName: game.name }),
    ]),
  );
  const keyOf = (game: { key: string }) => keys.get(game.key)!;

  // One count per game and launcher. A newer reading can rename an account.
  // Only names leave the core, never account identifiers or login state.
  const sources = new Map<
    string,
    {
      count: number;
      names: Map<string, { name: string; readAt: string }>;
    }
  >();
  for (const game of visible) {
    const counted = new Set<string>();
    for (const { provider, entry } of game.libraryImports) {
      let source = sources.get(provider);
      if (!source) {
        source = { count: 0, names: new Map() };
        sources.set(provider, source);
      }
      if (!counted.has(provider)) source.count++;
      counted.add(provider);
      for (const { key, name, readAt } of entry.accounts ?? []) {
        const old = source.names.get(key);
        if (name?.trim() && (!old || readAt > old.readAt)) {
          source.names.set(key, { name: name.trim(), readAt });
        }
      }
    }
  }
  const times = new Map<string, number>(
    playtimePlaces(visible).map((row) => [row.place, row.seconds]),
  );
  const launchers = Array.from(sources, ([id, source]) => ({
    id,
    count: source.count,
    seconds: times.get(id) ?? 0,
    names: [
      ...new Set(Array.from(source.names.values(), (item) => item.name)),
    ].sort(),
  })).sort(
    (a, b) =>
      b.seconds - a.seconds || b.count - a.count || a.id.localeCompare(b.id),
  );
  const badges = profileBadges({
    since: undefined,
    helped: 0,
    milestoneIds: state.awardedMilestones.flatMap((award) => [
      award.id,
      ...(award.aliasIds ?? []),
    ]),
    finished: card.finished,
    emulators: card.emulators,
  });
  return JSON.stringify({
    games,
    profile: {
      picture: picture && {
        key: keyOf(picture),
        cover: state.customCoverArt[keyOf(picture)],
        x: crop.x,
        y: crop.y,
        zoom: crop.zoom,
      },
      banner: banner && {
        key: keyOf(banner),
        y: profile.banner?.y ?? 40,
        art: state.customHeroArt[
          `${banner.source ?? "custom"}:${banner.gameId}`
        ],
      },
      launchers,
      badges,
      seconds: card.playtimeSeconds,
      games: card.games,
      finished: card.finished,
      sessions: card.library.reduce((sum, game) => sum + game.sessions, 0),
      blocks: showcaseOf(profile),
      shelfId: profile.shelfId,
      favorite: favorite && keyOf(favorite),
      tiers: card.tiers.map((row) => ({
        tier: row.tier,
        keys: row.games.map(keyOf),
      })),
      top: card.top.slice(0, 5).map(keyOf),
      places: card.places,
      finishedThisYear: card.finishedThisYear.map(keyOf),
    },
  });
}

/** These badges change independently of the records cursor. */
export function accountBadges(since: string, helped: number) {
  return JSON.stringify(
    profileBadges({
      since,
      helped,
      milestoneIds: [],
      finished: 0,
      emulators: 0,
    }),
  );
}

/** The shelves in the player's order. */
export function shelves() {
  return JSON.stringify(
    library().personalShelves.map(
      (shelf): IphoneShelf => ({
        id: shelf.id,
        name: shelf.name,
        fills: shelf.filters !== undefined,
        needsPc: needsPc(shelf),
        forHiding: shelf.id === HIDING_SHELF_ID,
        hides: shelfHides(shelf, "all"),
      }),
    ),
  );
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

/** The names of PCs and phones, keyed by their lowercase identifiers. */
export function deviceNames() {
  return JSON.stringify(library().pcNames);
}

/** Only the name record changes. Empty resets it to the device ID. */
export function renamePhone(device: string, name: string) {
  const pc = iphoneComputerName(device);
  const key = pc.toLowerCase();
  const names = library().pcNames;
  const next = withPcName(names, pc, name)[key];
  if (next?.name === names[key]?.name) return "[]";
  return JSON.stringify([
    { kind: "pc-name", key, content: next ? JSON.stringify(next) : null },
  ]);
}

/** The app supplies only the older sessions this phone remembers making. */
export function tagPhoneSessions(device: string, idsJson: string) {
  const pc = iphoneComputerName(device);
  const records = [];
  for (const id of JSON.parse(idsJson) as number[]) {
    const key = String(id);
    const row = held.get(`session ${key}`);
    if (isObject(row) && row.origin === "iphone" && row.id === id && !row.pc) {
      records.push({
        kind: "session",
        key,
        content: sent("session", { ...row, pc }),
      });
    }
  }
  return JSON.stringify(records);
}

/** Finished sessions, newest first. */
export function sessions() {
  const state = library();
  const identity = identityOf(state);
  const hidden = hiddenInHistory(state, identity);
  const counters = new Map<string, GameCounter[]>();
  const counted = (session: Session) => {
    if (!session.counts) return [];
    const key = identity(session);
    let known = counters.get(key);
    if (!known) {
      known = orderedCounters(getGameJournal(state, session));
      counters.set(key, known);
    }
    return known
      .filter((counter) => session.counts![counter.id])
      .map((counter) => ({
        id: counter.id,
        name: counterName(counter),
        count: session.counts![counter.id],
      }));
  };
  // A playthrough that is gone leaves its sessions to the first one, as on
  // a PC (reconcileSessionPlaythroughs).
  const runs = new Map(
    Object.values(state.gameJournals).flatMap((journal) =>
      journal.playthroughs.map((it) => [it.id, identity(journal.game)]),
    ),
  );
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
          pc: session.pc,
          console: session.console,
          dayOnly: session.dayOnly,
          note: session.note,
          playthroughId:
            session.playthroughId &&
            runs.get(session.playthroughId) === identity(session)
              ? session.playthroughId
              : undefined,
          counted: counted(session),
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

/** One batch uses a single time and loaded library. Resolve all game keys
 * once, including for hideGames and the second lookup in writeGame. */
function indexGames(state: HydratedState, nowMs: number) {
  const identity = identityOf(state);
  const games = ownGamesFromState(
    { ...state, userIgnoredProcesses: new Set() },
    nowMs,
  );
  const byKey = new Map<string, (typeof games)[number]>();
  for (const game of games) {
    const key = identity({ ...game, gameName: game.name });
    if (!byKey.has(key)) byKey.set(key, game);
  }
  const journals = journalKeysByGame(state.gameJournals, identity);
  return { state, nowMs, identity, byKey, journals };
}

let editIndex: ReturnType<typeof indexGames> | null = null;

function gameOf(key: string, nowMs: number) {
  const state = library();
  if (editIndex?.state !== state || editIndex.nowMs !== nowMs) {
    editIndex = indexGames(state, nowMs);
  }
  const { identity, byKey, journals } = editIndex;
  const game = byKey.get(key);
  // i18n-exempt: a mistake in the app's code, never shown to the player
  if (!game) throw new Error("The library has no such game.");
  return { state, identity, game, journals };
}

/** The same with what the player keeps about it. */
function journalOf(key: string, nowMs: number) {
  const { state, identity, game, journals } = gameOf(key, nowMs);
  const ref = { ...game, gameName: game.name };
  return { state, identity, ref, journals, before: getGameJournal(state, ref) };
}

/** The game's journals with the fields `set` names for each, as editGame
 *  answers. A field set to undefined goes. */
function writeGame(
  key: string,
  nowMs: number,
  set: (stored: Record<string, unknown>) => Record<string, unknown>,
) {
  const { state, identity, ref, journals } = journalOf(key, nowMs);
  const keys = matchingJournalKeys(
    state.gameJournals,
    ref,
    identity,
    journals,
  ).filter((it) => isObject(held.get(`journal ${it}`)));
  if (keys.length === 0) keys.push(journalKey(ref));
  const records = [];
  for (const it of keys) {
    const stored = held.get(`journal ${it}`) as GameJournal | undefined;
    const before = stored?.game ? stored : { ...emptyJournal(ref), ...stored };
    const changed = set(before);
    if (Object.keys(changed).length === 0) return "[]";
    records.push({
      kind: "journal",
      key: it,
      content: sent("journal", { ...before, ...changed }),
      ...(stored ? {} : { base: JSON.stringify(before) }),
    });
  }
  return JSON.stringify(records);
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
  const patch = JSON.parse(patchJson) as GamePatch;
  if (patch.note !== undefined && !heldNotes) {
    // i18n-exempt: a mistake in the app's code, never shown to the player
    throw new Error("The account holds no notes.");
  }
  const { state, ref, before } = journalOf(key, nowMs);
  const at = new Date(nowMs).toISOString();

  const set: Record<string, unknown> = {};
  if (patch.status !== undefined && patch.status !== before.status) {
    set.status = patch.status;
    set.statusAt = patch.status === null ? undefined : at;
  }
  if (patch.tier !== undefined && patch.tier !== (before.tier ?? null)) {
    set.tier = patch.tier ?? undefined;
    set.tierAt = patch.tier === null ? undefined : at;
    // A new tier drops the place in the old one (docs/tier-list-plan.md).
    set.tierPos = undefined;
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
  if (patch.shelfChanges) {
    const updated = new Set(before.shelfIds);
    for (const [id, on] of Object.entries(patch.shelfChanges)) {
      if (on) {
        if (
          !updated.has(id) &&
          !state.personalShelves.some(
            (shelf) => shelf.id === id && !shelf.filters,
          )
        ) {
          // i18n-exempt: the app presents the save error in its own language
          throw new Error("The shelf is no longer available.");
        }
        updated.add(id);
      } else {
        updated.delete(id);
      }
    }
    patch.shelfIds = [...updated];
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
  return writeGame(key, nowMs, () => set);
}

/** A game of the catalog, as the server's search answers it. */
export type CatalogPick = {
  gameId: number;
  igdbId: number;
  source: "igdb" | "community";
  name: string;
  coverUrl: string;
  releaseYear?: number;
  platforms?: string[];
};

/**
 * The records for a game added without a file, as Add game on a PC makes them
 * (library/manualAdd.ts there). Its key is `igdb#<igdbId>` from then on; none
 * when the library has the entry.
 */
export function addGame(pickJson: string, nowMs: number) {
  library();
  const pick = JSON.parse(pickJson) as CatalogPick;
  const { gameId, igdbId, source, name, coverUrl } = pick;
  const entry = normalizePlayCounterLibraryEntry({
    gameId,
    igdbId,
    source,
    name,
    coverUrl,
    addedAt: new Date(nowMs).toISOString(),
  });
  // i18n-exempt: a mistake in the app's code, never shown to the player
  if (!entry) throw new Error("The catalog's game is not complete.");
  if (held.has(`library igdb#${igdbId}`)) return "[]";
  const meta: GameMetadata = {
    id: gameId,
    igdbId,
    name,
    coverUrl,
    ...(pick.releaseYear === undefined
      ? {}
      : { releaseYear: pick.releaseYear }),
    ...(pick.platforms === undefined ? {} : { platforms: pick.platforms }),
    source,
  };
  const metaKey = gameMetadataKey(meta);
  return JSON.stringify([
    { kind: "library", key: `igdb#${igdbId}`, content: JSON.stringify(entry) },
    // Journals and hours name the game by id and source: this tells every
    // device which IGDB game that is.
    ...(held.has(`game ${metaKey}`)
      ? []
      : [{ kind: "game", key: metaKey, content: JSON.stringify(meta) }]),
  ]);
}

/** Takes a game out that was only added by hand. Its journal stays: the
 *  iPhone deletes none, and it is there again if the game is. */
export function removeGame(key: string, nowMs: number) {
  const { game } = gameOf(key, nowMs);
  const records = [];
  if (held.has(`library ${key}`)) {
    records.push({ kind: "library", key, content: null });
  }
  for (const it of gameSecondsKeys(game.aliases)) {
    if (!held.has(`adjustment ${it}`)) continue;
    records.push({ kind: "adjustment", key: it, content: null });
  }
  return JSON.stringify(records);
}

/** A game's whole playtime as the player says it, like "Set total" on a PC:
 *  a correction next to what was recorded, never a session. */
export function setPlaytime(key: string, seconds: number, nowMs: number) {
  const { game } = gameOf(key, nowMs);
  const shown = effectiveTotalSeconds(
    game.recordedSeconds,
    0,
    game.providerFloorSeconds,
    game.trackedSinceImportSeconds,
  );
  const adjustment = nextAdjustmentSeconds(shown, Math.max(0, seconds));
  const own = gameSecondsKey(game);
  const records = [];
  for (const it of new Set([own, ...gameSecondsKeys(game.aliases)])) {
    const before = held.get(`adjustment ${it}`);
    const next = it === own && adjustment !== 0 ? adjustment : null;
    if ((before ?? null) === next) continue;
    records.push({
      kind: "adjustment",
      key: it,
      content: next === null ? null : JSON.stringify(next),
    });
  }
  return JSON.stringify(records);
}

/** A new shelf, filled by hand. None when the name is empty. */
export function addShelf(id: string, name: string) {
  library();
  const trimmed = name.trim().slice(0, NAME_LIMIT);
  if (!trimmed || held.has(`shelf ${id}`)) return "[]";
  // Its place is behind the others; the next PC writes the order down.
  return JSON.stringify([
    {
      kind: "shelf",
      key: id,
      content: JSON.stringify({ id, name: trimmed } satisfies PersonalShelf),
    },
  ]);
}

/** A shelf's new name. None when it is empty, the same, or the shelf is gone. */
export function renameShelf(id: string, name: string) {
  library();
  const stored = held.get(`shelf ${id}`);
  const trimmed = name.trim().slice(0, NAME_LIMIT);
  if (!isObject(stored) || !trimmed || stored.name === trimmed) return "[]";
  return JSON.stringify([
    {
      kind: "shelf",
      key: id,
      content: JSON.stringify({ ...stored, name: trimmed }),
    },
  ]);
}

/** The shelves `idsJson` names, in its order. The app does not list every
 *  shelf: one it leaves out stays in its place. */
export function orderShelves(idsJson: string) {
  const before = library().personalShelves.map((shelf) => shelf.id);
  const moved = [...new Set(JSON.parse(idsJson) as string[])].filter((id) =>
    before.includes(id),
  );
  const places = new Set(moved);
  const after = before.map((id) => (places.has(id) ? moved.shift()! : id));
  if (after.every((id, index) => id === before[index])) return "[]";
  return JSON.stringify([
    { kind: ORDER_KIND, key: "shelf", content: JSON.stringify(after) },
  ]);
}

/** Takes a shelf away, and its games off it, as a PC does
 *  (deletePersonalShelf). The games and what is kept about them stay. */
export function deleteShelf(id: string) {
  library();
  if (!held.has(`shelf ${id}`)) return "[]";
  const records: { kind: string; key: string; content: string | null }[] = [];
  for (const [name, stored] of held) {
    if (!name.startsWith("journal ") || !isObject(stored)) continue;
    const { shelfIds } = stored;
    if (!Array.isArray(shelfIds) || !shelfIds.includes(id)) continue;
    records.push({
      kind: "journal",
      key: name.slice("journal ".length),
      content: sent("journal", {
        ...stored,
        shelfIds: shelfIds.filter((it) => it !== id),
      }),
    });
  }
  records.push({ kind: "shelf", key: id, content: null });
  return JSON.stringify(records);
}

/** The shelf hideGames makes. One id, so two devices make one shelf. */
const HIDING_SHELF_ID = "hidden-games";

/**
 * Hides games from the library, or brings them back. A game is hidden by
 * being on a shelf that hides (personalLibrary.ts). The player's own ones are
 * lists with a meaning, so hiding uses a shelf of its own, named `shelfName`.
 * Bringing back takes a game off every shelf that hides it.
 */
export function hideGames(
  keysJson: string,
  hide: boolean,
  shelfName: string,
  nowMs: number,
) {
  const state = library();
  const records: { kind: string; key: string; content: string }[] = [];
  const hiding = new Set(
    state.personalShelves
      .filter((shelf) => shelfHides(shelf, "all"))
      .map((shelf) => shelf.id),
  );
  for (const key of JSON.parse(keysJson) as string[]) {
    const { before } = journalOf(key, nowMs);
    if (hide && before.shelfIds.some((id) => hiding.has(id))) continue;
    const shelfIds = hide
      ? [...before.shelfIds, HIDING_SHELF_ID]
      : before.shelfIds.filter((id) => !hiding.has(id));
    if (shelfIds.length === before.shelfIds.length) continue;
    records.push(...JSON.parse(writeGame(key, nowMs, () => ({ shelfIds }))));
  }
  if (hide && records.length > 0 && !hiding.has(HIDING_SHELF_ID)) {
    const stored = held.get(`shelf ${HIDING_SHELF_ID}`);
    // A PC may have changed it so that it hides nothing any more.
    const { filters: _filters, ...kept } = (
      isObject(stored) ? stored : { id: HIDING_SHELF_ID, name: shelfName }
    ) as PersonalShelf;
    records.unshift({
      kind: "shelf",
      key: HIDING_SHELF_ID,
      content: JSON.stringify({
        ...kept,
        hiddenIn: normalizeHiddenIn([...(kept.hiddenIn ?? []), "all", "new"]),
      }),
    });
  }
  return JSON.stringify(records);
}

/** A game's counters, the shown ones first. */
export function counters(key: string, nowMs: number) {
  const { state, identity, ref, before } = journalOf(key, nowMs);
  const tallies = counterTallies({
    sessions: state.recentSessions.filter((it) => identity(it) === key),
    archived: gameArchivedCounts(state.archivedCounts, ref, identity),
    playthroughId: null,
  });
  return JSON.stringify(
    orderedCounters(before).map(
      (counter): IphoneCounter => ({
        id: counter.id,
        name: counterName(counter),
        shown: counter.shown,
        total: tallies.get(counter.id)?.all ?? 0,
        best: tallies.get(counter.id)?.best?.count ?? 0,
      }),
    ),
  );
}

/**
 * The records to store for a change to a game's counters, as editGame
 * answers; none when the name is empty or another counter of the game has
 * it, or the game has no room for one more. A deleted counter leaves its
 * counts in the sessions of the PCs, which are theirs to write; without the
 * counter no device shows them. Those of the iPhone's own sessions go.
 */
export function editCounter(key: string, changeJson: string, nowMs: number) {
  const change = JSON.parse(changeJson) as CounterChange;
  const list = journalCounters(journalOf(key, nowMs).before);
  const name = change.name?.trim().slice(0, COUNTER_NAME_LIMIT);
  if (change.name !== undefined || change.isNew) {
    if (!name) return "[]";
    const taken = list.some(
      (it) => it.id !== change.id && sameCounterName(counterName(it), name),
    );
    if (taken) return "[]";
  }
  const known = list.find((it) => it.id === change.id);
  if (change.gone) return known ? deleteCounter(key, known.id, nowMs) : "[]";
  if (change.isNew ? known || list.length >= COUNTER_LIMIT : !known)
    return "[]";
  const next: GameCounter = {
    ...(known ?? {
      id: change.id,
      shown: true,
      createdAt: new Date(nowMs).toISOString(),
    }),
    ...(name ? { name } : {}),
    ...(change.shown === undefined ? {} : { shown: change.shown }),
  };
  if (known && known.name === next.name && known.shown === next.shown) {
    return "[]";
  }
  const wanted = known
    ? list.map((it) => (it.id === change.id ? next : it))
    : [...list, next];
  return writeGame(key, nowMs, (stored) => ({
    counters: keepingUnknown(stored.counters, wanted),
  }));
}

/** What a newer PlayCounter keeps in an entry of a list stays in it. */
const keepingUnknown = <T extends { id: string }>(
  stored: unknown,
  wanted: readonly T[],
) =>
  wanted.map((it) => ({
    ...(Array.isArray(stored) ? stored : []).find(
      (raw) => isObject(raw) && raw.id === it.id,
    ),
    ...it,
  }));

function deleteCounter(key: string, id: string, nowMs: number) {
  const { state, identity, before } = journalOf(key, nowMs);
  const left = journalCounters(before).filter((it) => it.id !== id);
  const records = JSON.parse(
    writeGame(key, nowMs, (stored) => ({
      counters: keepingUnknown(stored.counters, left),
      // The controller's counter went with it: none until one is picked.
      ...(controllerCounterId(before) === id
        ? { controllerCounterId: null }
        : {}),
    })),
  ) as unknown[];
  for (const session of state.recentSessions) {
    if (!session.counts?.[id] || identity(session) !== key) continue;
    const stored = held.get(`session ${session.id}`);
    if (!isChangeable(stored)) continue;
    records.push({
      kind: "session",
      key: String(session.id),
      content: JSON.stringify(
        withCounts(stored, withoutCounter(session.counts, id)),
      ),
    });
  }
  return JSON.stringify(records);
}

export type IphonePlaythrough = {
  /** Null: the one every game begins with. */
  id: string | null;
  name: string;
  note: string;
  completedAt: string | null;
  completion: PlaythroughCompletion;
  /** New sessions belong to it. */
  active: boolean;
  seconds: number;
  sessionCount: number;
  lastPlayedAt?: string;
  /** It has been played, so it can be finished. */
  played: boolean;
};

/** A game's playthroughs, the newest first and the game's first one last. */
export function playthroughs(key: string, nowMs: number) {
  const { state, identity, before } = journalOf(key, nowMs);
  const sessions = state.recentSessions.filter((it) => identity(it) === key);
  const known = new Set(before.playthroughs.map((it) => it.id));
  const runOf = (session: Session) =>
    session.playthroughId && known.has(session.playthroughId)
      ? session.playthroughId
      : null;
  const archivedOfGame = Object.entries(state.archivedGameSeconds).reduce(
    (sum, [stored, seconds]) => {
      const ref = gameSecondsRefFromKey(stored);
      return ref && identity(ref) === key ? sum + Math.max(0, seconds) : sum;
    },
    0,
  );
  const archived = (id: string | null) =>
    id !== null
      ? Math.max(0, state.archivedPlaythroughSeconds[id] ?? 0)
      : defaultPlaythroughTime(
          before,
          [],
          archivedOfGame,
          state.archivedPlaythroughSeconds,
        ).archivedSeconds;
  const project = (
    id: string | null,
    fields: Pick<
      IphonePlaythrough,
      "name" | "note" | "completedAt" | "completion"
    >,
  ): IphonePlaythrough => {
    const own = sessions.filter((it) => runOf(it) === id);
    const older = archived(id);
    return {
      id,
      ...fields,
      active: before.activePlaythroughId === id,
      seconds: own.reduce(
        (sum, it) => sum + Math.max(0, it.durationSeconds ?? 0),
        older,
      ),
      sessionCount: own.length,
      lastPlayedAt: own.reduce<string | undefined>(
        (last, it) => (!last || it.startedAt > last ? it.startedAt : last),
        undefined,
      ),
      played: own.length > 0 || older > 0,
    };
  };
  return JSON.stringify([
    ...[...before.playthroughs]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((it) =>
        project(it.id, {
          name: it.name,
          note: it.note,
          completedAt: it.completedAt,
          completion: it.completion ?? "finished",
        }),
      ),
    project(null, {
      name: before.defaultPlaythrough?.name ?? "",
      note: before.note,
      completedAt: before.defaultPlaythrough?.completedAt ?? null,
      completion: defaultPlaythroughCompletion(before),
    }),
  ]);
}

/** What the player did with one playthrough; `id` null is the first one. */
export type IphonePlaythroughChange = { id?: string | null } & (
  | { kind: "start"; name: string }
  | {
      kind: "edit";
      name?: string;
      note?: string;
      /** A date finishes it, null opens it again. */
      completedAt?: string | null;
      completion?: PlaythroughCompletion;
    }
  | { kind: "use" }
  | { kind: "delete" }
);

/**
 * The records to store for it, as editGame answers. By the rules of
 * playthroughChanges.ts on a PC: a new one takes the next sessions, a
 * finished one no longer does, and the sessions of a deleted one go back to
 * the first. The iPhone does not touch the PCs' sessions for that: every
 * device takes a playthrough that is gone for the first one.
 */
export function changePlaythrough(
  key: string,
  changeJson: string,
  nowMs: number,
) {
  const change = JSON.parse(changeJson) as IphonePlaythroughChange;
  const { before } = journalOf(key, nowMs);
  // Swift leaves an empty id out.
  const id = change.id ?? null;
  const known = before.playthroughs.find((it) => it.id === id);
  if (change.kind === "start") {
    const name = change.name.trim().slice(0, NAME_LIMIT);
    if (!id || known || !name) return "[]";
    const added: Playthrough = {
      id,
      name,
      note: "",
      completedAt: null,
      createdAt: new Date(nowMs).toISOString(),
    };
    return writeGame(key, nowMs, (stored) => ({
      playthroughs: keepingUnknown(stored.playthroughs, [
        ...before.playthroughs,
        added,
      ]),
      activePlaythroughId: id,
    }));
  }
  if (id !== null && !known) return "[]";
  const withRuns = (
    change: (run: Playthrough) => Playthrough | null,
    active: string | null = before.activePlaythroughId,
  ) =>
    writeGame(key, nowMs, (stored) => ({
      playthroughs: keepingUnknown(
        stored.playthroughs,
        before.playthroughs.flatMap((it) => {
          const next = it.id === id ? change(it) : it;
          return next ? [next] : [];
        }),
      ),
      activePlaythroughId: active,
    }));
  if (change.kind === "delete") {
    return id === null
      ? "[]"
      : withRuns(
          () => null,
          before.activePlaythroughId === id ? null : before.activePlaythroughId,
        );
  }
  if (change.kind === "use") {
    return before.activePlaythroughId === id
      ? "[]"
      : writeGame(key, nowMs, () => ({ activePlaythroughId: id }));
  }
  const name = change.name?.trim().slice(0, NAME_LIMIT);
  if (
    (change.name !== undefined && !name) ||
    (change.completedAt && !Number.isFinite(Date.parse(change.completedAt)))
  ) {
    return "[]";
  }
  const note =
    change.note === undefined || !heldNotes
      ? undefined
      : change.note
          .slice(0, Math.max(NOTE_LIMIT, (known?.note ?? before.note).length))
          .trim();
  const completed = <
    T extends { completedAt?: string | null; completion?: string },
  >(
    run: T,
  ): T => {
    if (change.completedAt === undefined && !change.completion) return run;
    const completedAt =
      change.completedAt === undefined ? run.completedAt : change.completedAt;
    // Undefined takes it out of what is stored, too.
    return {
      ...run,
      completedAt,
      completion: completedAt
        ? (change.completion ?? run.completion ?? "finished")
        : undefined,
    };
  };
  if (id === null) {
    const run = completed(before.defaultPlaythrough ?? {});
    const next = name ? { ...run, name } : run;
    const set = {
      ...(contentHash(next) === contentHash(before.defaultPlaythrough ?? {})
        ? {}
        : { defaultPlaythrough: next }),
      ...(note === undefined || note === before.note ? {} : { note }),
    };
    return writeGame(key, nowMs, (stored) =>
      "defaultPlaythrough" in set
        ? {
            ...set,
            defaultPlaythrough: {
              ...(isObject(stored.defaultPlaythrough)
                ? stored.defaultPlaythrough
                : {}),
              ...next,
            },
          }
        : set,
    );
  }
  const next = {
    ...completed(known!),
    ...(name ? { name } : {}),
    ...(note === undefined ? {} : { note }),
  };
  if (contentHash(next) === contentHash(known)) return "[]";
  return withRuns(
    () => next,
    change.completedAt && before.activePlaythroughId === id
      ? null
      : before.activePlaythroughId,
  );
}

/** The records to store for a game that lands in `tier` right before
 *  another, or at its end (docs/tier-list-plan.md in the desktop repo). */
export function placeInTier(
  key: string,
  tier: GameTier,
  before: string | null,
  nowMs: number,
) {
  const { state, identity } = gameOf(key, nowMs);
  const row = tierRows(
    libraryGames(nowMs).map((game) => {
      const journal = getGameJournal(state, { ...game, gameName: game.name });
      return {
        key: identity({ ...game, gameName: game.name }),
        name: game.name,
        seconds: game.totalSeconds,
        tier: journal.tier,
        tierPos: journal.tierPos,
      };
    }),
  )[tier];
  if (before === key) return "[]";
  const at = new Date(nowMs).toISOString();
  const records: unknown[] = [];
  for (const [game, tierPos] of placement(row, key, before)) {
    const kept = journalOf(game, nowMs).before;
    records.push(
      ...(JSON.parse(
        writeGame(game, nowMs, () =>
          game === key && kept.tier !== tier
            ? { tier, tierAt: at, tierPos }
            : kept.tierPos === tierPos
              ? {}
              : { tierPos },
        ),
      ) as unknown[]),
    );
  }
  return JSON.stringify(records);
}

export type IphoneMilestone = {
  id: string;
  category: string;
  /** Hours, or contributions. */
  threshold: number;
  /** "2026-12" of a month, the game's key of a game. */
  scope: string;
  gameName?: string;
  coverUrl?: string;
  awardedAt: string;
};

/** The milestones the PCs awarded, the newest first, and how far the next
 *  ones are. Only a PC awards them. */
export function milestones(nowMs: number) {
  const state = library();
  const metrics = milestoneMetrics({
    sessions: state.recentSessions,
    archivedSeconds: state.archivedSeconds,
    archivedGameSeconds: state.archivedGameSeconds,
    archivedConsoleSeconds: state.archivedConsoleSeconds,
    archivedPhoneGames: state.archivedPhoneGames,
    playtimeAdjustments: state.playtimeAdjustments,
    verifiedContributions: 0,
    resolveIgdbId: createGameIdentityResolver(
      state.gameMetadata,
      state.exeCache,
      state.libraryImports,
    ),
    now: new Date(nowMs),
  });
  const earned = state.awardedMilestones.flatMap((it): IphoneMilestone[] => {
    const parsed = parseMilestoneId(it.id);
    return parsed && parsed.category !== "streak"
      ? [
          {
            id: it.id,
            ...parsed,
            gameName: it.gameName ?? metrics.games.get(parsed.scope)?.name,
            coverUrl: it.coverUrl || metrics.games.get(parsed.scope)?.coverUrl,
            awardedAt: it.awardedAt,
          },
        ]
      : [];
  });
  return JSON.stringify({
    earned: earned.sort((a, b) => b.awardedAt.localeCompare(a.awardedAt)),
    totalHours: metrics.totalHours,
    monthHours: metrics.monthHours,
    month: metrics.monthKey,
    steps: { total: TOTAL_HOURS, month: MONTH_HOURS, game: GAME_HOURS },
  });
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

/** A session the player typed in on the iPhone, or timed there by hand. */
export type TypedSession = {
  /** The app's own mark for it, so that it is written once. */
  token: string;
  startMs: number;
  endMs: number;
  /** Played in between, less than that with pauses. */
  seconds?: number;
  counts?: Counts;
  note?: string;
  /** Timed: it belongs to the playthrough the player is in. */
  timed?: boolean;
};

const MINUTE_MS = 60_000;

/** The times of a session to store, null when less than a minute was played.
 *  `seconds`: played in between, less than the whole of it with pauses. */
function sessionTimes(startMs: number, endMs: number, seconds?: number) {
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) return null;
  const whole = Math.round((endMs - startMs) / 1000);
  const durationSeconds = Math.min(whole, Math.round(seconds ?? whole));
  // Also when it is no number.
  if (!(durationSeconds >= 60)) return null;
  return {
    startedAt: new Date(startMs).toISOString(),
    endedAt: new Date(endMs).toISOString(),
    durationSeconds,
  };
}

/** A session away from any PC, like "Log session" on one: `origin: "manual"`.
 *  None when it is there already or shorter than a minute. */
export function addSession(key: string, sessionJson: string, nowMs: number) {
  const { ref, before } = journalOf(key, nowMs);
  const typed = JSON.parse(sessionJson) as TypedSession;
  const id = phoneSessionId("typed", typed.token);
  const times = sessionTimes(typed.startMs, typed.endMs, typed.seconds);
  if (held.has(`session ${id}`) || !times || typed.endMs > nowMs + MINUTE_MS) {
    return "[]";
  }
  const counts = sanitizeCounts(typed.counts);
  const note = typed.note?.slice(0, SESSION_NOTE_LIMIT).trim();
  const session: Session = {
    id,
    playthroughId: (typed.timed && before.activePlaythroughId) || undefined,
    gameId: ref.gameId,
    igdbId: ref.igdbId,
    gameName: ref.gameName,
    coverUrl: ref.coverUrl,
    source: ref.source ?? undefined,
    communitySuggestionId: ref.communitySuggestionId,
    communitySuggestionVerified: ref.communitySuggestionVerified,
    communitySuggestionStatus: ref.communitySuggestionStatus,
    communitySuggestionNote: ref.communitySuggestionNote,
    // It ran elsewhere: no file of the game's has a part in it.
    exeName: "",
    ...times,
    origin: "manual",
    ...(counts ? { counts } : {}),
    ...(note && heldNotes ? { note } : {}),
  };
  return JSON.stringify([
    { kind: "session", key: String(id), content: sent("session", session) },
  ]);
}

/** Sessions the iPhone may change: those it made or that were typed in. A
 *  PC's own are the PC's. */
const isChangeable = (value: unknown): value is Record<string, unknown> =>
  isObject(value) && (value.origin === "iphone" || value.origin === "manual");

export type SessionChange = {
  /** Both or none. */
  startMs?: number;
  endMs?: number;
  seconds?: number;
  /** The day stays all that is known: the times only say how long. */
  dayOnly?: boolean;
  /** Only the counters that changed; zero clears one. */
  counts?: Counts;
  /** Left out while the account holds no notes. */
  note?: string;
  /** The playthrough it moves to; null for the game's first one. */
  playthroughId?: string | null;
};

/** The record to store for a session's new times, counts and note, as
 *  editGame answers. What is not named stays as it was recorded. */
export function changeSession(id: number, changeJson: string) {
  library();
  const key = String(id);
  const stored = held.get(`session ${key}`);
  // i18n-exempt: a mistake in the app's code, never shown to the player
  if (!isChangeable(stored)) throw new Error("This session cannot change.");
  const change = JSON.parse(changeJson) as SessionChange;
  let next = stored;
  if (change.startMs !== undefined && change.endMs !== undefined) {
    const times = sessionTimes(change.startMs, change.endMs, change.seconds);
    if (!times) return "[]";
    const { dayOnly, ...timed } = stored;
    next = {
      ...timed,
      ...(dayOnly && change.dayOnly ? { dayOnly } : {}),
      ...times,
    };
  }
  if (change.counts) {
    next = withCounts(
      next,
      sanitizeCounts({ ...(next.counts as Counts), ...change.counts }),
    );
  }
  if (change.note !== undefined && heldNotes) {
    const { note: _note, ...rest } = next;
    const note = change.note.slice(0, SESSION_NOTE_LIMIT).trim();
    next = note ? { ...rest, note } : rest;
  }
  if (change.playthroughId !== undefined) {
    const {
      playthroughId: _playthroughId,
      playthroughLap: _playthroughLap,
      ...rest
    } = next;
    next = change.playthroughId
      ? { ...rest, playthroughId: change.playthroughId }
      : rest;
  }
  // The hash does not mind the order of the fields.
  return contentHash(next) === contentHash(stored)
    ? "[]"
    : JSON.stringify([{ kind: "session", key, content: JSON.stringify(next) }]);
}

/** Takes a session out of the history, on every device: any of them, as on a
 *  PC. What a PC measured can go, but not become something else. */
export function deleteSession(id: number) {
  library();
  const key = String(id);
  return isObject(held.get(`session ${key}`))
    ? JSON.stringify([{ kind: "session", key, content: null }])
    : "[]";
}

/** A game played on this iPhone, with the days to write. */
export type PhonePlayGame = {
  /** The app's name on the Home Screen. */
  app: string;
  name: string;
  coverUrl: string;
  /** The catalog's game; none when it does not know it. */
  igdbId?: number;
  gameId?: number;
  /** The player said which game this app is: sessions of another one move. */
  moves?: boolean;
  days: PhoneDay[];
};

/** A session of the iPhone under the game the player named. A playthrough
 *  and counters of the player's own belong to the game it leaves. */
function movedTo(stored: Record<string, unknown>, ref: PhoneGameRef) {
  if (
    stored.gameId === ref.gameId &&
    stored.source === ref.source &&
    stored.igdbId === ref.igdbId
  ) {
    return stored;
  }
  const {
    igdbId: _igdbId,
    playthroughId: _playthroughId,
    playthroughLap: _playthroughLap,
    ...rest
  } = stored;
  const deaths = sanitizeCounts(stored.counts)?.[DEATHS_COUNTER_ID];
  return withCounts<Record<string, unknown> & { counts?: Counts }>(
    { ...rest, counts: undefined, ...ref },
    deaths ? { [DEATHS_COUNTER_ID]: deaths } : undefined,
  );
}

/** Which game of the library it is, else the one to make. */
function phoneGameRef(
  state: HydratedState,
  game: PhonePlayGame,
  nowMs: number,
) {
  const known =
    game.igdbId !== undefined && game.gameId !== undefined
      ? { gameId: game.gameId, source: "igdb" as const, igdbId: game.igdbId }
      : null;
  if (!known) {
    // One the player added by hand, or that a PC found, has no other mark.
    const same = ownGamesFromState(
      { ...state, userIgnoredProcesses: new Set() },
      nowMs,
    ).find((it) => sameCounterName(it.name, game.name) && it.source);
    if (same) {
      return {
        gameId: same.gameId,
        source: same.source!,
        ...(same.igdbId === undefined ? {} : { igdbId: same.igdbId }),
        gameName: same.name,
        coverUrl: same.coverUrl || game.coverUrl,
      } satisfies PhoneGameRef;
    }
  }
  return {
    ...(known ?? { gameId: phoneGameId(game.name), source: "custom" as const }),
    gameName: game.name,
    coverUrl: game.coverUrl,
  } satisfies PhoneGameRef;
}

/** After sign-out or reinstall the account can still have this phone's
 *  sessions. Only their deterministic ids prove which phone and app they
 *  belong to. A title alone could be the same on several phones. */
function recoveredLiveSessions(
  device: string,
  app: string,
  sessions: Session[],
) {
  const timed: PhoneMade[] = [];
  for (const session of sessions) {
    if (
      session.origin !== "iphone" ||
      session.dayOnly ||
      !session.durationSeconds
    )
      continue;
    const startMs = Date.parse(session.startedAt);
    if (
      !Number.isFinite(startMs) ||
      phoneSessionId(device, app, startMs) !== session.id
    )
      continue;
    timed.push({
      id: session.id,
      startMs,
      seconds: session.durationSeconds,
      dayOnly: false,
    });
  }
  return timed.sort((a, b) => a.startMs - b.startMs);
}

function previousPhonePlay(
  device: string,
  app: string,
  day: PhoneDay,
  timed: PhoneMade[],
) {
  if (day.made.length) return day.made;
  const previous = timed.filter(
    (it) => it.startMs >= day.fromMs && it.startMs < day.toMs,
  );
  const id = phoneSessionId(device, app, day.day);
  const stored = held.get(`session ${id}`);
  if (
    isObject(stored) &&
    stored.origin === "iphone" &&
    stored.dayOnly === true &&
    typeof stored.startedAt === "string" &&
    typeof stored.durationSeconds === "number"
  ) {
    const startMs = Date.parse(stored.startedAt);
    if (Number.isFinite(startMs))
      previous.push({
        id,
        startMs,
        seconds: stored.durationSeconds,
        dayOnly: true,
      });
  }
  return previous;
}

function annotated({ id }: PhoneMade) {
  const stored = held.get(`session ${id}`);
  return (
    isObject(stored) && !!(stored.note || stored.counts || stored.playthroughId)
  );
}

/** Live's event file may be missing even after the first reimport. Account
 *  times fill those gaps. A new measurement of the same stretch takes priority. */
function reconcilePhoneDay(
  device: string,
  app: string,
  day: PhoneDay,
  previous: PhoneMade[],
) {
  if (day.seconds === 0) return []; // Explicitly marked as not a game.
  // A partial reading after a reset must not delete existing play or
  // redistribute it into a second session.
  if (
    !day.made.length &&
    previous.reduce((total, row) => total + row.seconds, 0) >
      Math.round(day.seconds)
  ) {
    return previous;
  }
  const starts = new Set(day.stretches.map((it) => it.startMs));
  const stretches = [...day.stretches];
  for (const it of previous) {
    if (it.dayOnly || starts.has(it.startMs)) continue;
    stretches.push({
      startMs: it.startMs,
      endMs: it.startMs + it.seconds * 1000,
      seconds: it.seconds,
    });
  }
  const reserved = previous.find((it) => it.dayOnly && annotated(it));
  const next = phoneSessions(
    device,
    app,
    { ...day, stretches, made: previous },
    reserved?.seconds,
  );
  // A corrected measurement can push a timed session below the one-minute
  // floor. Never trade away an annotated row for a more precise estimate.
  if (
    previous.some(
      (it) => !next.some((row) => row.id === it.id) && annotated(it),
    )
  )
    return previous;
  return next;
}

/**
 * The records to store for play on this iPhone, as editGame answers; a
 * content of null deletes the record. `made` is what the app has to remember
 * for each game and day, and give back the next time.
 *
 * A day whose time is gone (the player said it is no game) loses its
 * sessions. One that was deleted (`gone`) does not come back: only what was
 * played after that does.
 */
export function recordPhonePlay(inputJson: string, nowMs: number) {
  const { device, games, gone } = JSON.parse(inputJson) as {
    device: string;
    games: PhonePlayGame[];
    gone: string[];
  };
  const state = library();
  const deleted = new Set(gone);
  const pc = iphoneComputerName(device);
  const records: { kind: "session"; key: string; content: string | null }[] =
    [];
  const made: { app: string; day: string; made: PhoneMade[] }[] = [];
  for (const game of games) {
    const ref = phoneGameRef(state, game, nowMs);
    const timed = game.days.some((day) => !day.made.length)
      ? recoveredLiveSessions(device, game.app, state.recentSessions)
      : [];
    for (const day of game.days) {
      const previous = previousPhonePlay(device, game.app, day, timed);
      const next = reconcilePhoneDay(device, game.app, day, previous);
      const remembered: PhoneMade[] = [];
      for (const session of next) {
        const key = String(session.id);
        const before = day.made.find((it) => it.id === session.id);
        const stored = held.get(`session ${key}`);
        if (!isObject(stored)) {
          // Made before and not there: deleted before the account had it.
          const fresh =
            before || deleted.has(key)
              ? phoneSessionSince(before, session)
              : session;
          // Until then it counts from the moment it was deleted.
          remembered.push(fresh ? session : (before ?? session));
          if (!fresh) continue;
          const content = JSON.stringify(phoneSession(ref, fresh, pc));
          records.push({ kind: "session", key, content });
          continue;
        }
        remembered.push(session);
        if (stored.origin !== "iphone" || (stored.pc && stored.pc !== pc))
          continue;
        const named = stored.pc ? stored : { ...stored, pc };
        const again = phoneSessionAgain(
          game.moves ? movedTo(named, ref) : named,
          before,
          session,
          day,
        );
        if (again === stored) continue;
        records.push({
          kind: "session",
          key,
          content: sent("session", again),
        });
      }
      for (const { id } of previous) {
        const key = String(id);
        if (next.some((it) => it.id === id) || !held.has(`session ${key}`))
          continue;
        records.push({ kind: "session", key, content: null });
      }
      made.push({ app: game.app, day: day.day, made: remembered });
    }
  }
  return JSON.stringify({ records, made });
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
