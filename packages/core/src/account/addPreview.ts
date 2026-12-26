import { readPhoneArchive } from "../sessionArchive";
import type { Session } from "@playcounter/shared";
import { gameSecondsKey, gameSecondsRefFromKey } from "../gameSeconds";
import { providerFloorKey, providerFloors } from "../library/playtimeFloor";
import type { LibraryImportEntry } from "../library/types";
import { gameLifetimeTotals } from "../milestones";
import { effectiveTotalSeconds } from "../playtimeAdjustments";
import type { ExeCacheEntry, GameMetadata } from "../gameTypes";
import {
  createGameIdentityResolver,
  resolvedCanonicalGameKey,
} from "../gameIdentity";
import type { AddReport } from "./addLibrary";
import { normalizeProfile } from "./profile";

/* What the window shows before a library is added to an account
   (docs/account-merge-plan.md, "What the player sees"): the account's
   numbers before and after, and one row per game that brings something.

   Counted from the two libraries themselves, the one that is there and the
   joined one, with the rule every screen uses for a game's time
   (gameLifetimeTotals, effectiveTotalSeconds). So the window cannot promise
   something else than what is added. Pure: saved data in, numbers out. */

type Saved = Record<string, unknown>;
type Entry = Record<string, unknown>;

export type LibraryNumbers = {
  games: number;
  playtimeSeconds: number;
  sessions: number;
};

export type AddPreviewGame = {
  /** The game's key in the joined library. */
  key: string;
  name: string;
  coverUrl: string;
  /** The library that is there does not have the game. */
  isNew: boolean;
  /** Sessions that are added. */
  sessions: number;
  /** Their time. */
  sessionSeconds: number;
  /** What the game's playtime grows by. Less than the sessions' time where
   *  a launcher's hours already hold them. The rows add up to what the
   *  playtime on top grows by. */
  addedSeconds: number;
  /** Of the sessions, the ones that were deleted and come back (a file). */
  cameBack: number;
  /** The note the added library brings; null when it brings none, or the
   *  one that is there already. */
  note: string | null;
  /** Names of the shelves the added library puts the game on, and the
   *  library that is there does not. */
  shelves: string[];
};

/** Which part of a cover a round picture shows (ui/account/profileArt.tsx).
 *  x and y in %, zoom 1–2.5. */
export type PictureCrop = { x: number; y: number; zoom: number };

export type AddPreview = {
  before: LibraryNumbers;
  after: LibraryNumbers;
  /** The account's picture, as its profile shows it: the one its player
   *  picked, or the cover of its most played game. Null: no game with a
   *  cover. */
  picture: { coverUrl: string; crop: PictureCrop } | null;
  /** Most hours first. */
  games: AddPreviewGame[];
  /** What else is added and neither the numbers nor a row's sessions, hours,
   *  note and shelves say. */
  also: {
    /** Names of the player's own tier lists. */
    lists: string[];
    /** Names of shelves without a game: a shelf with one stands in its row. */
    shelves: string[];
    /** Keys of the games that get a tier, a status or the heart. */
    decided: string[];
    /** Keys of the games that get playthroughs, counters, a cover or a
     *  banner. */
    details: string[];
  };
  /** Sessions that are not added: deleted in the library that is there. */
  notAdded: {
    key: string;
    name: string;
    coverUrl: string;
    sessions: number;
    seconds: number;
  }[];
};

const isEntry = (value: unknown): value is Entry =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const list = <T>(value: unknown) =>
  (Array.isArray(value) ? value.filter(isEntry) : []) as T[];
const mapOf = (value: unknown): Entry => (isEntry(value) ? value : {});
const text = (value: unknown) =>
  typeof value === "string" && value.trim() !== "" ? value : null;
const asMap = <T>(entries: readonly T[]) =>
  new Map(entries.map((entry, index) => [String(index), entry]));

type Game = { name: string; coverUrl: string; seconds: number };

/** A library's games with the time every screen shows for them. */
function gamesOf(saved: Saved) {
  const sessions = list<Session>(saved.sessions);
  const imports = list<LibraryImportEntry>(saved.libraryImports);
  const files = list<ExeCacheEntry>(saved.exeCache);
  const resolveIgdbId = createGameIdentityResolver(
    asMap(list<GameMetadata>(saved.gameMetadata)),
    asMap(files),
    asMap(imports),
  );
  const keyOf = (ref: Parameters<typeof resolvedCanonicalGameKey>[0]) =>
    resolvedCanonicalGameKey(ref, resolveIgdbId);

  const games = new Map<string, Game>();
  const totals = gameLifetimeTotals({
    sessions,
    archivedGameSeconds: mapOf(saved.archivedGameSeconds) as Record<
      string,
      number
    >,
    archivedPhoneGames: readPhoneArchive(saved.archivedPhoneGames),
    archivedConsoleSeconds: mapOf(saved.archivedConsoleSeconds) as Record<
      string,
      number
    >,
    playtimeAdjustments: mapOf(saved.playtimeAdjustments) as Record<
      string,
      number
    >,
    providerFloors: providerFloors(imports),
    resolveIgdbId,
  });
  for (const [key, game] of totals.games) {
    games.set(key, {
      name: game.name,
      coverUrl: game.coverUrl,
      seconds: effectiveTotalSeconds(
        game.recordedSeconds,
        game.adjustmentSeconds,
        game.providerFloorSeconds,
        game.trackedSinceReadSeconds,
      ),
    });
  }
  // Games without time are games too: a launcher game never played, one
  // added by hand, a file that is matched to a game.
  const know = (key: string, name: unknown, coverUrl: unknown) => {
    const game = games.get(key) ?? { name: "", coverUrl: "", seconds: 0 };
    game.name ||= text(name) ?? "";
    game.coverUrl ||= text(coverUrl) ?? "";
    games.set(key, game);
  };
  for (const entry of imports) {
    know(providerFloorKey(entry), entry.name, entry.coverUrl);
  }
  for (const entry of list<Entry>(saved.playcounterLibrary)) {
    if (typeof entry.igdbId === "number") {
      know(`igdb#${entry.igdbId}`, entry.name, entry.coverUrl);
    }
  }
  for (const entry of files) {
    if (entry.state !== "matched" || !entry.gameId) continue;
    know(
      keyOf({
        gameId: entry.gameId,
        source: entry.source,
        igdbId: entry.igdbId,
        gameName: entry.gameName,
      }),
      entry.gameName,
      entry.coverUrl,
    );
  }

  let playtimeSeconds = 0;
  for (const game of games.values()) playtimeSeconds += game.seconds;
  return {
    games,
    keyOf,
    /** A game's key by the key its sessions have ("igdb:1"). */
    bySessionKey: totals.canonicalByAlias,
    numbers: { games: games.size, playtimeSeconds, sessions: sessions.length },
  };
}

/** Saved data's numbers, as the screens count them. */
export const libraryNumbers = (saved: Saved): LibraryNumbers =>
  gamesOf(saved).numbers;

export function addPreview(
  step: { there: Saved; joined: Saved; report: AddReport },
  /** The library that is added: for the words of its notes. */
  added: Saved,
): AddPreview {
  const before = gamesOf(step.there);
  const after = gamesOf(step.joined);

  /** The game a key that sessions have ("igdb:1") belongs to. A session
   *  that was not taken is in neither library: asked like any game then. */
  const gameOf = (sessionKey: string) => {
    const known =
      after.bySessionKey.get(sessionKey) ?? before.bySessionKey.get(sessionKey);
    if (known) return known;
    const ref = gameSecondsRefFromKey(sessionKey);
    return ref ? after.keyOf(ref) : sessionKey;
  };
  const rows = new Map<string, AddPreviewGame>();
  const row = (key: string, name?: string | null) => {
    let found = rows.get(key);
    if (!found) {
      const game = after.games.get(key);
      const was = before.games.get(key);
      found = {
        key,
        name: game?.name || name || "",
        coverUrl: game?.coverUrl ?? "",
        isNew: !was,
        sessions: 0,
        sessionSeconds: 0,
        addedSeconds: (game?.seconds ?? 0) - (was?.seconds ?? 0),
        cameBack: 0,
        note: null,
        shelves: [],
      };
      rows.set(key, found);
    }
    return found;
  };

  for (const game of step.report.sessionsByGame) {
    const found = row(gameOf(game.key), game.name);
    found.sessions += game.sessions;
    found.sessionSeconds += game.seconds;
  }
  for (const game of step.report.sessionsCameBack) {
    row(gameOf(game.key), game.name).cameBack += game.sessions;
  }
  // A game that is new, or whose time changes without a session: launcher
  // hours, a correction, totals of sessions that left History.
  for (const [key, game] of after.games) {
    const was = before.games.get(key);
    if (!was || was.seconds !== game.seconds) row(key);
  }

  // Notes and shelves, read off what the joined library holds more than
  // the one that is there.
  const shelfNames = new Map(
    list<Entry>(step.joined.personalShelves).map((shelf) => [
      shelf.id,
      text(shelf.name),
    ]),
  );
  const decided = new Set<string>();
  const details = new Set<string>();
  const shelvesInUse = new Set<unknown>();
  const journalsThere = mapOf(step.there.gameJournals);
  const journalsAdded = mapOf(added.gameJournals);
  for (const [journalKey, value] of Object.entries(
    mapOf(step.joined.gameJournals),
  )) {
    if (!isEntry(value)) continue;
    const was = mapOf(journalsThere[journalKey]);
    const theirs = mapOf(journalsAdded[journalKey]);
    const note =
      value.note !== was.note && text(theirs.note) !== text(was.note)
        ? text(theirs.note)
        : null;
    const held = new Set(Array.isArray(was.shelfIds) ? was.shelfIds : []);
    const shelfIds = Array.isArray(value.shelfIds) ? value.shelfIds : [];
    for (const id of shelfIds) shelvesInUse.add(id);
    const shelves = shelfIds
      .filter((id) => !held.has(id))
      .flatMap((id) => shelfNames.get(id) ?? []);
    const game = mapOf(value.game);
    const key =
      typeof game.gameId === "number"
        ? after.keyOf(game as Parameters<typeof after.keyOf>[0])
        : gameOf(journalKey);
    if (
      ["tier", "tierPos", "status", "favorite"].some(
        (field) => (value[field] || null) !== (was[field] || null),
      )
    ) {
      decided.add(key);
    }
    // What nothing was added to is still the very list that is there.
    if (
      ["playthroughs", "counters"].some(
        (field) => value[field] !== was[field] && list(value[field]).length > 0,
      )
    ) {
      details.add(key);
    }
    if (note === null && shelves.length === 0) continue;
    const found = row(key, text(game.gameName));
    found.note = note;
    found.shelves = shelves;
  }

  for (const field of ["customCoverArt", "customHeroArt"]) {
    const had = mapOf(step.there[field]);
    for (const key of Object.keys(mapOf(step.joined[field]))) {
      if (Object.hasOwn(had, key)) continue;
      details.add(after.games.has(key) ? key : gameOf(key));
    }
  }

  /** The names of what the joined library has and the other does not. */
  const newNames = (field: string, test = (_id: unknown) => true) => {
    const had = new Set(list<Entry>(step.there[field]).map(({ id }) => id));
    return list<Entry>(step.joined[field])
      .filter(({ id }) => !had.has(id) && test(id))
      .map(({ name }) => text(name) ?? "");
  };

  return {
    before: before.numbers,
    after: after.numbers,
    picture: pictureOf(step.there, before),
    also: {
      lists: newNames("tierLists"),
      shelves: newNames("personalShelves", (id) => !shelvesInUse.has(id)),
      decided: [...decided],
      details: [...details],
    },
    games: [...rows.values()]
      // Without a name there is nothing to show: time nobody can place.
      .filter((game) => game.name !== "")
      .sort(
        (left, right) =>
          right.addedSeconds - left.addedSeconds ||
          right.sessions - left.sessions ||
          left.name.localeCompare(right.name),
      ),
    notAdded: step.report.sessionsNotTaken.map((game) => {
      const key = gameOf(game.key);
      return {
        key,
        name: game.name,
        coverUrl:
          after.games.get(key)?.coverUrl ||
          before.games.get(key)?.coverUrl ||
          "",
        sessions: game.sessions,
        seconds: game.seconds,
      };
    }),
  };
}

/** The window would have nothing to show: no game brings anything, the
 *  numbers on top stay, and nothing else comes. A PC that signed out and in
 *  again. */
export function addsNothing({ before, after, games, also }: AddPreview) {
  return (
    games.length === 0 &&
    Object.values(also).every((entries) => entries.length === 0) &&
    after.games === before.games &&
    after.playtimeSeconds === before.playtimeSeconds &&
    after.sessions === before.sessions
  );
}

/** The account's picture (profileArt.tsx, useProfileArt): the one its
 *  player picked, with its part; else the cover of the most played game,
 *  its upper middle. A cover the player picked for the game counts. */
function pictureOf(
  there: Saved,
  library: ReturnType<typeof gamesOf>,
): AddPreview["picture"] {
  const picked = mapOf(there.customCoverArt);
  const coverOf = (key: string, own: string) => text(picked[key]) ?? own;
  const chosen = normalizeProfile(there.profile).picture;
  if (chosen) {
    const coverUrl = coverOf(library.keyOf(chosen.game), chosen.game.coverUrl);
    if (coverUrl) {
      return {
        coverUrl,
        crop: { x: chosen.x, y: chosen.y, zoom: chosen.zoom },
      };
    }
  }
  let most: { key: string; game: Game } | null = null;
  for (const [key, game] of library.games) {
    if (!coverOf(key, game.coverUrl)) continue;
    if (!most || game.seconds > most.game.seconds) most = { key, game };
  }
  return most
    ? {
        coverUrl: coverOf(most.key, most.game.coverUrl),
        crop: { x: 50, y: 22, zoom: 1 },
      }
    : null;
}

// ── Games left out (docs/account-merge-plan.md, "Step 7") ───────────────

export type LeftOut = {
  /** The added library without the games left out. */
  saved: Saved;
  /** Their launcher entries, which are not in `saved`. */
  imports: LibraryImportEntry[];
};

/**
 * The added library without everything of the games the player left out:
 * sessions, launcher entries, the journal (note, playthroughs, shelves it is
 * on), corrections, files and emulator games matched to them, the entry of a
 * game added by hand, picked covers and banners, and folded time. A shelf
 * that held only games left out goes with them.
 *
 * `leftOut` are the window's row keys; `shown` is the joined library the
 * window was made from, so a record is placed by the same rules as its row.
 * A record `shown` does not know (a session that ended later) is placed by
 * the added library itself.
 */
export function leaveOutGames(
  added: Saved,
  leftOut: ReadonlySet<string>,
  shown: Saved,
): LeftOut {
  if (leftOut.size === 0) return { saved: added, imports: [] };
  const after = gamesOf(shown);
  const own = gamesOf(added);
  /** The game of a key that sessions, corrections and totals have. */
  const gameOf = (key: string) => {
    const known = after.bySessionKey.get(key) ?? own.bySessionKey.get(key);
    if (known) return known;
    const ref = gameSecondsRefFromKey(key);
    return ref ? after.keyOf(ref) : key;
  };
  /** The game of an entry that names one (gameId, source, igdbId). */
  const gameOfEntry = (entry: Entry) =>
    typeof entry.gameId === "number"
      ? after.keyOf({
          ...(entry as Parameters<typeof after.keyOf>[0]),
          gameName: text(entry.gameName) ?? text(entry.name) ?? undefined,
        })
      : null;
  const out = (...keys: (string | null)[]) =>
    keys.some((key) => key !== null && leftOut.has(key));

  const saved: Saved = { ...added };
  const keep = (field: string, test: (entry: Entry) => boolean) => {
    if (!Array.isArray(added[field])) return;
    saved[field] = list<Entry>(added[field]).filter(test);
  };
  const keepKeys = (field: string, test: (key: string) => boolean) => {
    if (!isEntry(added[field])) return;
    saved[field] = Object.fromEntries(
      Object.entries(added[field] as Entry).filter(([key]) => test(key)),
    );
  };

  keep(
    "sessions",
    (session) =>
      !out(
        gameOf(gameSecondsKey(session as unknown as Session)),
        gameOfEntry(session),
      ),
  );

  // The journal: what was decided for the game, and which shelves it is on.
  const shelvesOfKept = new Set<unknown>();
  const shelvesOfLeftOut = new Set<unknown>();
  const playthroughsLeftOut = new Set<unknown>();
  if (isEntry(added.gameJournals)) {
    const journals: Entry = {};
    for (const [key, value] of Object.entries(added.gameJournals)) {
      if (!isEntry(value)) continue;
      const shelfIds = Array.isArray(value.shelfIds) ? value.shelfIds : [];
      const game = isEntry(value.game) ? gameOfEntry(value.game) : null;
      if (!out(gameOf(key), game)) {
        journals[key] = value;
        for (const id of shelfIds) shelvesOfKept.add(id);
        continue;
      }
      for (const id of shelfIds) shelvesOfLeftOut.add(id);
      for (const playthrough of list<Entry>(value.playthroughs)) {
        playthroughsLeftOut.add(playthrough.id);
      }
    }
    saved.gameJournals = journals;
  }
  keep(
    "personalShelves",
    (shelf) => !shelvesOfLeftOut.has(shelf.id) || shelvesOfKept.has(shelf.id),
  );

  const imports: LibraryImportEntry[] = [];
  keep("libraryImports", (entry) => {
    const gone = out(
      providerFloorKey(entry as unknown as LibraryImportEntry),
      gameOfEntry(entry),
    );
    if (gone) imports.push(entry as unknown as LibraryImportEntry);
    return !gone;
  });
  keep(
    "playcounterLibrary",
    (entry) =>
      !out(
        typeof entry.igdbId === "number" ? `igdb#${entry.igdbId}` : null,
        gameOfEntry(entry),
      ),
  );
  keep(
    "exeCache",
    (entry) => entry.state !== "matched" || !out(gameOfEntry(entry)),
  );
  keep(
    "emulatorMappings",
    (entry) => entry.decision !== "game" || !out(gameOfEntry(entry)),
  );
  keepKeys("playtimeAdjustments", (key) => !out(gameOf(key)));
  keepKeys("customCoverArt", (key) => !out(key, gameOf(key)));
  keepKeys("customHeroArt", (key) => !out(key, gameOf(key)));
  if (Array.isArray(added.autoDetectedGameKeys)) {
    saved.autoDetectedGameKeys = added.autoDetectedGameKeys.filter(
      (key) => typeof key !== "string" || !out(key, gameOf(key)),
    );
  }

  // Folded time: the game's part leaves the totals too.
  if (isEntry(added.archivedGameSeconds)) {
    let goneSeconds = 0;
    for (const [key, value] of Object.entries(added.archivedGameSeconds)) {
      if (out(gameOf(key)) && typeof value === "number") goneSeconds += value;
    }
    keepKeys("archivedGameSeconds", (key) => !out(gameOf(key)));
    if (typeof added.archivedSeconds === "number" && goneSeconds > 0) {
      saved.archivedSeconds = Math.max(0, added.archivedSeconds - goneSeconds);
    }
  }
  keepKeys("archivedPhoneGames", (key) => !out(gameOf(key)));
  keepKeys("archivedConsoleSeconds", (key) => !out(gameOf(key)));
  keepKeys("archivedPlaythroughSeconds", (id) => !playthroughsLeftOut.has(id));

  return { saved, imports };
}

/** The numbers on top with these games left out: those of the library
 *  joined without them (a row says what its game adds). */
export function numbersWithout(
  preview: AddPreview,
  leftOut: ReadonlySet<string>,
): LibraryNumbers {
  const numbers = { ...preview.after };
  for (const game of preview.games) {
    if (!leftOut.has(game.key)) continue;
    if (game.isNew) numbers.games -= 1;
    numbers.playtimeSeconds -= game.addedSeconds;
    numbers.sessions -= game.sessions;
  }
  return numbers;
}
