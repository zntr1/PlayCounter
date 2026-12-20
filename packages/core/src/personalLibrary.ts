import type { GameIdentityRef } from "./gameTypes";
import type {
  EmulatorId,
  LibraryFeaturedGame,
  Session,
} from "@playcounter/shared";
import { journalCounters, type GameCounter } from "./counters";
import { getT } from "./text";

const t = getT("myGames");

export const NOTE_LIMIT = 4000;
export const SESSION_NOTE_LIMIT = 1000;
export const NAME_LIMIT = 80;
export function defaultPlaythroughName(journal?: GameJournal) {
  return journal?.defaultPlaythrough?.name ?? t("Default playthrough");
}
export const GAME_STATUSES = {
  playing: "In progress",
  endless: "Endless",
  "on-hold": "On hold",
  finished: "Finished",
  completed: "100% completed",
  "more-content": "DLC / Updates left",
  "want-to-play": "Want to play",
  "want-to-replay": "Want to replay",
  dropped: "Dropped",
  "not-planned": "Not planned",
} as const;
export type GameStatus = keyof typeof GAME_STATUSES;

/** Statuses that count as having finished the game (used for Player Card stats
 *  and the default playthrough on How Long to Beat). */
export function isFinishedGameStatus(status: GameStatus | null | undefined) {
  return (
    status === "finished" ||
    status === "completed" ||
    status === "more-content"
  );
}

/** A status's label in the app's language. GAME_STATUSES holds the English,
 *  which is the key. */
export function gameStatusLabel(status: GameStatus): string {
  return t(GAME_STATUSES[status]);
}
/** Best first. The letters read the same in every language. */
export const GAME_TIERS = ["S", "A", "B", "C", "D", "F"] as const;
export type GameTier = (typeof GAME_TIERS)[number];

/** S = 6 … F = 1, 0 for no tier. The sort uses it, and a later community
 *  ranking averages it. */
export function tierRank(tier: GameTier | undefined) {
  return tier ? GAME_TIERS.length - GAME_TIERS.indexOf(tier) : 0;
}
export type PlaythroughCompletion = "finished" | "completed";
export type Playthrough = {
  id: string;
  name: string;
  note: string;
  createdAt: string;
  completedAt: string | null;
  /** Present on newly finished runs. Older journals only saved the date. */
  completion?: PlaythroughCompletion;
};
type DefaultPlaythrough = Partial<
  Pick<Playthrough, "name" | "completedAt" | "completion">
>;
export type GameJournal = {
  game: GameIdentityRef;
  note: string;
  favorite: boolean;
  /** Explicit phone platform. Recorded iPhone play is independent of this choice. */
  mobile?: boolean;
  status: GameStatus | null;
  /** When the status was set. Set and cleared together with the status;
   *  absent on statuses set before it existed (docs/profile-plan.md). */
  statusAt?: string;
  /** Absent until rated. Set and cleared together with tierAt. */
  tier?: GameTier;
  tierAt?: string;
  /** The game's place inside its tier, small first (tierList.ts). Absent
   *  until the player orders the tier; goes with the tier. */
  tierPos?: number;
  /** Manual additions stay here while a shelf uses saved filters. */
  shelfIds: string[];
  /** Null selects the built-in default playthrough. */
  activePlaythroughId: string | null;
  /** The built-in run keeps its null id, game note and unassigned time.
   *  An explicit null date means reopened, even on a finished game. */
  defaultPlaythrough?: DefaultPlaythrough;
  playthroughs: Playthrough[];
  /** Absent until the player changes them: Deaths, shown (counters.ts). */
  counters?: GameCounter[];
  /** The counter View + D-pad up counts. Absent = Deaths, null = none. */
  controllerCounterId?: string | null;
};

/** Before runs had individual results, only the default run could inherit
 *  a 100% finish from the library. An explicit choice always wins. */
export function defaultPlaythroughCompletion(
  journal: GameJournal,
): PlaythroughCompletion {
  const run = journal.defaultPlaythrough;
  if (run?.completion) return run.completion;
  if (journal.status !== "completed" || run?.completedAt === null)
    return "finished";
  return run?.completedAt || !journal.playthroughs.some((p) => p.completedAt)
    ? "completed"
    : "finished";
}

export type LibraryFilters = {
  search?: string;
  source?:
    | "all"
    | "steam"
    | "xbox"
    | "battlenet"
    | "epic"
    | "gog"
    | "playstation"
    | "nintendo"
    | "mobile"
    | "unimported";
  status?: GameStatus | "none";
  tier?: GameTier | "none";
  favorite?: boolean;
  /** Launchable (Play can start it). Keeps its old saved name for shelves and backups. */
  installed?: boolean;
  played?: "played" | "unplayed";
  emulator?: EmulatorId;
  lastPlayedDays?: number;
};
export type PersonalShelf = {
  id: string;
  name: string;
  /** Absent for a shelf with manually selected games. */
  filters?: LibraryFilters;
  /** Null or absent inherits the library's normal featured game. */
  featuredGame?: LibraryFeaturedGame | null;
  /** Places this shelf keeps its games out of. Absent hides nothing. Paused
   *  while the shelf fills itself from saved filters. */
  hiddenIn?: ShelfHidePlace[];
  /** No tab in console mode's top bar; its games stay on the other tabs. */
  hideConsoleTab?: boolean;
};

/** Where a shelf can hide its games (docs/hidden-shelves-plan.md). */
export const SHELF_HIDE_PLACES = [
  "all",
  "new",
  "history",
  "achievements",
  "nowPlaying",
] as const;
export type ShelfHidePlace = (typeof SHELF_HIDE_PLACES)[number];

/** Known places only, each once; none left is stored as absent. */
export function normalizeHiddenIn(places: readonly string[] | undefined) {
  const picked = SHELF_HIDE_PLACES.filter((place) => places?.includes(place));
  return picked.length ? picked : undefined;
}

/** Only a list the player filled hides: saved filters change a shelf's games
 *  on their own, and pages outside My Games cannot work them out. */
export function shelfHides(shelf: PersonalShelf, place?: ShelfHidePlace) {
  if (shelf.filters || !shelf.hiddenIn?.length) return false;
  return place === undefined || shelf.hiddenIn.includes(place);
}

/** Hidden when any of the game's shelves hides that place. */
export function journalHiddenIn(
  journal: Pick<GameJournal, "shelfIds">,
  shelves: readonly PersonalShelf[],
  place: ShelfHidePlace,
) {
  return (
    journal.shelfIds.length > 0 &&
    shelves.some(
      (shelf) =>
        shelfHides(shelf, place) && journal.shelfIds.includes(shelf.id),
    )
  );
}

/** The identity keys of every game hidden in a place, for pages that work
 *  with sessions and awards rather than library cards. */
export function hiddenGameKeys(
  journals: Record<string, GameJournal>,
  shelves: readonly PersonalShelf[],
  identity: (game: GameIdentityRef) => string,
  place: ShelfHidePlace,
) {
  const keys = new Set<string>();
  if (!shelves.some((shelf) => shelfHides(shelf, place))) return keys;
  for (const journal of Object.values(journals))
    if (journalHiddenIn(journal, shelves, place))
      keys.add(identity(journal.game));
  return keys;
}

/** Defaults and inactive rules do not make a saved filter different. */
export function normalizeLibraryFilters(
  filters: LibraryFilters,
): LibraryFilters {
  const normalized: LibraryFilters = {};
  const search = filters.search?.trim();
  if (search) normalized.search = search;
  if (filters.source && filters.source !== "all")
    normalized.source = filters.source;
  if (filters.status) normalized.status = filters.status;
  if (filters.tier) normalized.tier = filters.tier;
  if (filters.favorite) normalized.favorite = true;
  if (filters.installed !== undefined) normalized.installed = filters.installed;
  if (filters.played) normalized.played = filters.played;
  if (filters.emulator) normalized.emulator = filters.emulator;
  if (filters.lastPlayedDays)
    normalized.lastPlayedDays = filters.lastPlayedDays;
  return normalized;
}
export type JournalTarget = {
  game: GameIdentityRef;
  tab?: "general" | "note" | "playthroughs" | "organize";
  playthroughId?: string | null;
  /** Opens with the new-playthrough form. */
  create?: boolean;
  /** First session to include when opening the form from History. */
  fromSessionId?: number;
};

export function journalKey(game: GameIdentityRef) {
  return `${game.source ?? "unknown"}:${game.gameId}`;
}

export function emptyJournal(game: GameIdentityRef): GameJournal {
  const identity = {
    gameId: game.gameId,
    source: game.source,
    igdbId: game.igdbId,
    gameName: game.gameName,
    coverUrl: game.coverUrl,
  };
  return {
    game: identity,
    note: "",
    favorite: false,
    status: null,
    shelfIds: [],
    activePlaythroughId: null,
    playthroughs: [],
  };
}

export function mergeJournals(
  target: GameJournal,
  incoming: GameJournal,
): GameJournal {
  const notes = [...new Set([target.note, incoming.note].filter(Boolean))];
  const {
    statusAt: _statusAt,
    tier: _tier,
    tierAt: _tierAt,
    tierPos: _tierPos,
    ...rest
  } = target;
  // The status and its date come from the same journal; so do the tier, its
  // date and its place.
  const status = target.status === null ? incoming : target;
  const rated = target.tier ? target : incoming.tier ? incoming : undefined;
  // Keep the result with its date, including an explicit reopening.
  const first =
    target.defaultPlaythrough?.completedAt !== undefined
      ? target.defaultPlaythrough
      : incoming.defaultPlaythrough;
  const firstName =
    target.defaultPlaythrough?.name ?? incoming.defaultPlaythrough?.name;
  return {
    ...rest,
    // Preserve both notes when separately organized identities are unified.
    note: notes.join("\n\n"),
    favorite: target.favorite || incoming.favorite,
    ...(target.mobile || incoming.mobile ? { mobile: true } : {}),
    status: status.status,
    ...(status.statusAt ? { statusAt: status.statusAt } : {}),
    ...(rated ? { tier: rated.tier, tierAt: rated.tierAt } : {}),
    ...(rated?.tierPos !== undefined ? { tierPos: rated.tierPos } : {}),
    shelfIds: [...new Set([...target.shelfIds, ...incoming.shelfIds])],
    activePlaythroughId:
      target.activePlaythroughId ?? incoming.activePlaythroughId,
    ...(target.defaultPlaythrough || incoming.defaultPlaythrough
      ? {
          defaultPlaythrough: {
            ...first,
            ...(firstName ? { name: firstName } : {}),
          },
        }
      : {}),
    playthroughs: [
      ...new Map(
        [...incoming.playthroughs, ...target.playthroughs].map((p) => [
          p.id,
          p,
        ]),
      ).values(),
    ],
    ...mergedCounters(target, incoming),
  };
}

/** Both games' counters, joined by id: the sessions' counts are keyed by it,
 *  so Deaths stays one counter with both games' counts. A journal that never
 *  changed its counters (absent) adds nothing: its Deaths is only the
 *  default, and must not undo a Deaths the other one hid or renamed. */
function mergedCounters(
  target: GameJournal,
  incoming: GameJournal,
): Pick<GameJournal, "counters" | "controllerCounterId"> {
  const counters =
    target.counters && incoming.counters
      ? [
          ...new Map(
            [...journalCounters(incoming), ...journalCounters(target)].map(
              (counter) => [counter.id, counter],
            ),
          ).values(),
        ]
      : (target.counters ?? incoming.counters);
  const controllerCounterId =
    target.controllerCounterId !== undefined
      ? target.controllerCounterId
      : incoming.controllerCounterId;
  return {
    ...(counters ? { counters } : {}),
    ...(controllerCounterId !== undefined ? { controllerCounterId } : {}),
  };
}

/** The keys of the journals that are this game's. With `keysByGame` (see
 *  journalKeysByGame) it is a lookup; without, every journal is asked. */
export function matchingJournalKeys(
  journals: Record<string, GameJournal>,
  game: GameIdentityRef,
  identity: (game: GameIdentityRef) => string,
  keysByGame?: JournalKeysByGame,
) {
  const canonical = identity(game);
  if (keysByGame) return [...(keysByGame.get(canonical) ?? [])];
  return Object.keys(journals).filter(
    (key) => identity(journals[key].game) === canonical,
  );
}

export type JournalKeysByGame = ReadonlyMap<string, readonly string[]>;

/** Every journal's key under the game it belongs to, in the journals' own
 *  order. Reading the journals of many games walks every journal for each
 *  game; with this, the journals are walked once. Only for journals that are
 *  not changed afterwards, like the store's (a change there is a new object). */
export function journalKeysByGame(
  journals: Record<string, GameJournal>,
  identity: (game: GameIdentityRef) => string,
): JournalKeysByGame {
  const keysByGame = new Map<string, string[]>();
  for (const key of Object.keys(journals)) {
    const game = identity(journals[key].game);
    const keys = keysByGame.get(game);
    if (keys) keys.push(key);
    else keysByGame.set(game, [key]);
  }
  return keysByGame;
}

export function readJournal(
  journals: Record<string, GameJournal>,
  game: GameIdentityRef,
  identity: (game: GameIdentityRef) => string,
  keysByGame?: JournalKeysByGame,
): GameJournal {
  const keys = matchingJournalKeys(journals, game, identity, keysByGame);
  // Prefer the directly addressed record when two identities become one game.
  keys.sort(
    (a, b) => Number(b === journalKey(game)) - Number(a === journalKey(game)),
  );
  return keys.reduce(
    (result, key) => mergeJournals(result, journals[key]),
    emptyJournal(game),
  );
}

export function writeJournal(
  journals: Record<string, GameJournal>,
  journal: GameJournal,
  identity: (game: GameIdentityRef) => string,
) {
  const next = { ...journals };
  for (const key of matchingJournalKeys(journals, journal.game, identity))
    delete next[key];
  next[journalKey(journal.game)] = journal;
  return next;
}

export type GameStatusChange = {
  game: GameIdentityRef;
  before: GameStatus | null;
  after: GameStatus | null;
  /** When `before` was set, so an undo brings its date back too. */
  beforeAt?: string;
};

/**
 * `journal` with `status`. A new status is dated `at` (now when absent); the
 * same status keeps its date; no status has none.
 */
export function withStatus(
  journal: GameJournal,
  status: GameStatus | null,
  at?: string,
): GameJournal {
  if (status === journal.status) return journal;
  const { statusAt: _statusAt, ...rest } = journal;
  return status === null
    ? { ...rest, status }
    : { ...rest, status, statusAt: at ?? new Date().toISOString() };
}

function groupJournals(
  journals: Record<string, GameJournal>,
  identity: (game: GameIdentityRef) => string,
) {
  const groups = new Map<string, Record<string, GameJournal>>();
  for (const [key, journal] of Object.entries(journals)) {
    const canonical = identity(journal.game);
    let group = groups.get(canonical);
    if (!group) groups.set(canonical, (group = {}));
    group[key] = journal;
  }
  return groups;
}

/** Index once and copy once, even when assigning a whole imported library. */
export function addJournalGamesToShelf(
  journals: Record<string, GameJournal>,
  games: readonly GameIdentityRef[],
  shelfId: string,
  identity: (game: GameIdentityRef) => string,
) {
  const groups = groupJournals(journals, identity);
  const seen = new Set<string>();
  let next: Record<string, GameJournal> | undefined;
  let added = 0;
  for (const game of games) {
    const canonical = identity(game);
    if (seen.has(canonical)) continue;
    seen.add(canonical);
    const group = groups.get(canonical);
    const journal = readJournal(group ?? {}, game, identity);
    const favorite = shelfId === "favorites";
    if (favorite ? journal.favorite : journal.shelfIds.includes(shelfId))
      continue;
    next ??= { ...journals };
    for (const key of Object.keys(group ?? {})) delete next[key];
    next[journalKey(game)] = {
      ...journal,
      ...(favorite
        ? { favorite: true }
        : { shelfIds: [...journal.shelfIds, shelfId] }),
    };
    added++;
  }
  return { journals: next ?? journals, added };
}

/** Index once and copy once, even when rating a whole imported library.
 *  A game that has the tier already keeps its tierAt. Null clears it. */
export function updateJournalTiers(
  journals: Record<string, GameJournal>,
  games: readonly GameIdentityRef[],
  tier: GameTier | null,
  identity: (game: GameIdentityRef) => string,
) {
  const groups = groupJournals(journals, identity);
  const seen = new Set<string>();
  const tierAt = new Date().toISOString();
  let next: Record<string, GameJournal> | undefined;
  let changed = 0;
  for (const game of games) {
    const canonical = identity(game);
    if (seen.has(canonical)) continue;
    seen.add(canonical);
    const group = groups.get(canonical);
    const journal = readJournal(group ?? {}, game, identity);
    if ((journal.tier ?? null) === tier) continue;
    // A new tier drops the place in the old one: the game goes to the end.
    const {
      tier: _tier,
      tierAt: _tierAt,
      tierPos: _tierPos,
      ...rest
    } = journal;
    next ??= { ...journals };
    for (const key of Object.keys(group ?? {})) delete next[key];
    next[journalKey(game)] = tier ? { ...rest, tier, tierAt } : rest;
    changed++;
  }
  return { journals: next ?? journals, changed };
}

/** Index once and copy once, even when assigning a whole imported library. */
export function updateJournalStatuses(
  journals: Record<string, GameJournal>,
  updates: readonly {
    game: GameIdentityRef;
    status: GameStatus | null;
    expectedStatus?: GameStatus | null;
    /** The status's date: an undo brings the old one back. Absent: now. */
    statusAt?: string;
  }[],
  identity: (game: GameIdentityRef) => string,
) {
  const groups = groupJournals(journals, identity);
  let next: Record<string, GameJournal> | undefined;
  const changes: GameStatusChange[] = [];
  const seen = new Set<string>();
  for (const { game, status, expectedStatus, statusAt } of updates) {
    const canonical = identity(game);
    if (seen.has(canonical)) continue;
    seen.add(canonical);
    const group = groups.get(canonical);
    const journal = readJournal(group ?? {}, game, identity);
    // Undo must not recreate removed journals or replace a newer status.
    if (
      expectedStatus !== undefined &&
      (!group || journal.status !== expectedStatus)
    )
      continue;
    const previousKeys = Object.keys(group ?? {});
    if (journal.status === status && previousKeys.length <= 1) continue;
    next ??= { ...journals };
    for (const key of previousKeys) delete next[key];
    next[journalKey(game)] = withStatus(journal, status, statusAt);
    if (journal.status !== status)
      changes.push({
        game: journal.game,
        before: journal.status,
        after: status,
        ...(journal.statusAt ? { beforeAt: journal.statusAt } : {}),
      });
  }
  return { journals: next ?? journals, changes };
}

export function rekeyJournal(
  journals: Record<string, GameJournal>,
  from: string,
  to: string,
) {
  const old = journals[from];
  if (!old || from === to) return journals;
  const separator = to.lastIndexOf(":");
  const source = to.slice(0, separator);
  const gameId = Number(to.slice(separator + 1));
  if (
    !Number.isSafeInteger(gameId) ||
    !["igdb", "community", "custom", "unknown"].includes(source)
  )
    return journals;
  const game = {
    gameId,
    source:
      source === "unknown" ? undefined : (source as GameIdentityRef["source"]),
  };
  const moved = { ...old, game };
  const next = {
    ...journals,
    [to]: journals[to] ? mergeJournals(journals[to], moved) : moved,
  };
  delete next[from];
  return next;
}

export function archivePlaythroughSeconds(
  current: Record<string, number>,
  removed: readonly Session[],
) {
  const next = { ...current };
  for (const session of removed) {
    if (session.playthroughId)
      next[session.playthroughId] =
        (next[session.playthroughId] ?? 0) +
        Math.max(0, session.durationSeconds ?? 0);
  }
  return next;
}

export function sanitizePlaythroughSeconds(
  value: unknown,
): Record<string, number> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value).filter(
      ([key, seconds]) =>
        key.length > 0 &&
        typeof seconds === "number" &&
        Number.isFinite(seconds) &&
        seconds >= 0,
    ),
  ) as Record<string, number>;
}

export function playthroughSeconds(
  id: string,
  sessions: readonly Session[],
  archived: Record<string, number>,
) {
  return (
    Math.max(0, archived[id] ?? 0) +
    sessions.reduce(
      (sum, session) =>
        sum +
        (session.playthroughId === id
          ? Math.max(0, session.durationSeconds ?? 0)
          : 0),
      0,
    )
  );
}

export function playthroughName(
  journal: GameJournal,
  id: string | null = journal.activePlaythroughId,
) {
  return (
    journal.playthroughs.find((p) => p.id === id)?.name ??
    defaultPlaythroughName(journal)
  );
}

export function playthroughCompletionDates(journal: GameJournal) {
  const dates = journal.playthroughs.flatMap((p) =>
    p.completedAt ? [p.completedAt] : [],
  );
  const first = journal.defaultPlaythrough?.completedAt;
  return first ? [first, ...dates] : dates;
}

/** Sessions without a named assignment belong to this game's default playthrough.
 *  The caller must scope sessions and the game archive to this game. Provider
 *  lifetime totals and game-wide adjustments cannot be attributed to a run. */
export function defaultPlaythroughTime(
  journal: GameJournal,
  sessions: readonly Session[],
  gameArchivedSeconds: number,
  archived: Record<string, number>,
) {
  const archivedSeconds = Math.max(
    0,
    gameArchivedSeconds -
      journal.playthroughs.reduce(
        (sum, p) => sum + Math.max(0, archived[p.id] ?? 0),
        0,
      ),
  );
  return {
    archivedSeconds,
    seconds:
      archivedSeconds +
      sessions.reduce(
        (sum, session) =>
          sum +
          (!session.playthroughId
            ? Math.max(0, session.durationSeconds ?? 0)
            : 0),
        0,
      ),
  };
}

export function journalNote(
  journal: GameJournal,
  playthroughId: string | null = journal.activePlaythroughId,
) {
  // An empty playthrough note must not inherit the default playthrough's note.
  return (
    journal.playthroughs.find((p) => p.id === playthroughId)?.note ??
    journal.note
  );
}

export type FilterableLibraryGame = {
  mobile?: boolean;
  name: string;
  totalSeconds: number;
  lastPlayedAt: string;
  /** False when lastPlayedAt is merely an import or metadata-check fallback. */
  hasLastPlayedEvidence?: boolean;
  emulatorIds: string[];
  libraryImports: Array<{
    provider: string;
    installed: boolean;
    entry: { providerSeconds: number | null };
  }>;
  /** Play can start it; see isLaunchable. Absent counts as not launchable. */
  launchable?: boolean;
};

export function matchesLibraryFilters(
  game: FilterableLibraryGame,
  journal: GameJournal,
  filters: LibraryFilters,
  nowMs = Date.now(),
) {
  if (
    filters.search &&
    !game.name.toLowerCase().includes(filters.search.trim().toLowerCase())
  )
    return false;
  if (filters.source === "mobile" && !game.mobile) return false;
  if (filters.source === "unimported" && game.libraryImports.length)
    return false;
  if (
    filters.source &&
    filters.source !== "all" &&
    filters.source !== "unimported" &&
    filters.source !== "mobile" &&
    !game.libraryImports.some((entry) => entry.provider === filters.source)
  )
    return false;
  if (
    filters.status &&
    journal.status !== (filters.status === "none" ? null : filters.status)
  )
    return false;
  if (
    filters.tier &&
    journal.tier !== (filters.tier === "none" ? undefined : filters.tier)
  )
    return false;
  if (filters.favorite && !journal.favorite) return false;
  if (
    filters.installed !== undefined &&
    Boolean(game.launchable) !== filters.installed
  )
    return false;
  if (filters.emulator && !game.emulatorIds.includes(filters.emulator))
    return false;
  if (filters.played === "played" && game.totalSeconds <= 0) return false;
  if (
    filters.played === "unplayed" &&
    (game.totalSeconds > 0 ||
      game.libraryImports.some((entry) => entry.entry.providerSeconds === null))
  )
    return false;
  if (filters.lastPlayedDays) {
    if (game.hasLastPlayedEvidence === false) return false;
    const last = Date.parse(game.lastPlayedAt);
    if (
      game.totalSeconds <= 0 ||
      !Number.isFinite(last) ||
      last >= nowMs - filters.lastPlayedDays * 86400000
    )
      return false;
  }
  return true;
}
