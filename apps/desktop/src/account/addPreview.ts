import type { Session } from "@playcounter/shared";
import { gameSecondsRefFromKey } from "../gameSeconds";
import { providerFloorKey, providerFloors } from "../library/playtimeFloor";
import type { LibraryImportEntry } from "../library/types";
import { gameLifetimeTotals } from "../milestones";
import { effectiveTotalSeconds } from "../playtimeAdjustments";
import {
  createGameIdentityResolver,
  resolvedCanonicalGameKey,
  type ExeCacheEntry,
  type GameMetadata,
} from "../store";
import type { AddReport } from "./addLibrary";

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

export type AddPreview = {
  before: LibraryNumbers;
  after: LibraryNumbers;
  /** Most hours first. */
  games: AddPreviewGame[];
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
    const shelves = (Array.isArray(value.shelfIds) ? value.shelfIds : [])
      .filter((id) => !held.has(id))
      .flatMap((id) => shelfNames.get(id) ?? []);
    if (note === null && shelves.length === 0) continue;
    const game = mapOf(value.game);
    const key =
      typeof game.gameId === "number"
        ? after.keyOf(game as Parameters<typeof after.keyOf>[0])
        : gameOf(journalKey);
    const found = row(key, text(game.gameName));
    found.note = note;
    found.shelves = shelves;
  }

  return {
    before: before.numbers,
    after: after.numbers,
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
