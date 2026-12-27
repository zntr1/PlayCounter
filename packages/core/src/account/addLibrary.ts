import { readPhoneArchive } from "../sessionArchive";
import type { Session } from "@playcounter/shared";
import { gameSecondsKey, gameSecondsRefFromKey } from "../gameSeconds";
import {
  accountReadings,
  EARLIER_IMPORT,
  mergeReading,
} from "../library/accountReadings";
import {
  CONSOLE_PROVIDERS,
  providerFloorKey,
  providerFloors,
  providerFloorsByKey,
  type ProviderFloor,
} from "../library/playtimeFloor";
import type { LibraryImportEntry } from "../library/types";
import { moveAdjustmentsOnTop, recordedSecondsByGame } from "../milestones";
import type { ExeCacheEntry, GameMetadata } from "../gameTypes";
import {
  createGameIdentityResolver,
  resolvedCanonicalGameKey,
} from "../gameIdentity";
import {
  addInto,
  FOLDED_FIELDS,
  hasFoldedTotals,
  recordId,
  savedListRecord,
  savedMapKind,
} from "./records";
import {
  conflictCopy,
  OWN_TIER_LIST_KIND,
  readOwnTierLists,
  sameList,
} from "../ownTierList";

/* A second library is added to the one that is there
   (docs/account-merge-plan.md, Part A). At a sign-in the account's library
   is there and the PC's is added; at an import the PC's library is there and
   the file is added. Nothing of the library that is there is lost.

   Works on saved data, the JSON form `playcounter:v1` and backup files have.
   Pure: no storage, no network, no app.

   The rule that shapes it: adding sessions is not enough. A game's shown
   total is the higher of PlayCounter's time and "launcher hours plus
   PlayCounter's time since the launcher was read" (playtimeAdjustments.ts).
   Sessions that are added and were played before the read are hours the
   launcher already counted, so the saved number "PlayCounter's time at the
   read" has to take them in too (heldByLaunchers). */

type Saved = Record<string, unknown>;
type Entry = Record<string, unknown>;

export type AddOptions = {
  /** Ids ("kind key", records.ts) of records that were deleted in the
   *  library that is there. */
  deleted?: ReadonlySet<string>;
  /** An imported file brings back what was deleted; a sign-in does not. */
  bringBackDeleted?: boolean;
  /** Ids of sessions the library that is there holds without listing them:
   *  folded into its totals, where their time is counted. Never added a
   *  second time. */
  held?: ReadonlySet<string>;
  /** Install ids whose folded totals the library that is there already
   *  holds: their totals are never added a second time. */
  totalsHeld?: ReadonlySet<string>;
  /** The added library's PC had the install id of a PC of the library that
   *  is there: it was set up from that PC's backup, and the account gave it
   *  a new id (docs/account-merge-plan.md, B5). Nobody can tell which part
   *  of its totals is that PC's, so they are not added. */
  sharesInstall?: boolean;
};

/** What happened to the records of one kind. */
export type KindCount = {
  /** Taken from the added library. */
  added: number;
  /** Both libraries have it. */
  same: number;
  /** Not taken: it was deleted in the library that is there. */
  deleted: number;
  /** Taken although it was deleted: an imported file brings it back. */
  cameBack: number;
};

/** Sessions of one game. `key` is the one a session has (gameSeconds.ts). */
export type GameSessions = {
  key: string;
  name: string;
  sessions: number;
  seconds: number;
};

/** What the window shows before anything changes. */
export type AddReport = {
  /** By kind of record (records.ts): session, import, journal, shelf, ... */
  kinds: Record<string, KindCount>;
  /** The time of the sessions that are added. */
  sessionSeconds: number;
  /** The same, by game, most time first. */
  sessionsByGame: GameSessions[];
  /** Of the sessions that are added, the ones that were deleted in the
   *  library that is there and come back with an imported file. By game. */
  sessionsCameBack: GameSessions[];
  /** Sessions not taken: they were deleted in the library that is there.
   *  By game. */
  sessionsNotTaken: GameSessions[];
  /** PlayStation sessions two running PCs both saw, held once. */
  consoleSessionsJoined: number;
  /** Notes both libraries wrote, kept one below the other. */
  notesJoined: number;
  /** Shelves with the same name in both, by the name of the one that is
   *  there: they are one shelf now. */
  shelvesJoined: string[];
  /** Files that point to another game in the library that is there. */
  filesElsewhere: { exeName: string; there: string; added: string }[];
  /** Corrections not taken: the library that is there has its own. */
  correctionsNotTaken: { key: string; seconds: number }[];
  /** Folded totals that were not added: they cannot be told apart from the
   *  ones that are there. */
  foldedNotAddedSeconds: number;
};

export type Added = {
  /** The library that is there, with what was added. Its sessions are all
   *  of them: the caller folds what a PC does not keep. */
  saved: Saved;
  report: AddReport;
  /** The added library's folded totals, which went into `saved`'s: to be
   *  kept in the account as that install's own record. Null when it has
   *  none or they were not added. */
  folded: { installUuid: string; totals: Saved } | null;
};

const isEntry = (value: unknown): value is Entry =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const entriesOf = (value: unknown): Entry[] =>
  Array.isArray(value) ? value.filter(isEntry) : [];
const mapOf = (value: unknown): Entry => (isEntry(value) ? value : {});
const text = (value: unknown) =>
  typeof value === "string" && value.trim() !== "" ? value : null;
const seconds = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) ? value : 0;
const timeOf = (value: unknown) => {
  const ms = typeof value === "string" ? Date.parse(value) : NaN;
  return Number.isFinite(ms) ? ms : undefined;
};
const union = <T>(there: readonly T[], added: readonly T[]) => [
  ...new Set([...there, ...added]),
];

export function addLibrary(
  there: Saved,
  added: Saved,
  options: AddOptions = {},
): Added {
  const saved: Saved = { ...there };
  const report: AddReport = {
    kinds: {},
    sessionSeconds: 0,
    sessionsByGame: [],
    sessionsCameBack: [],
    sessionsNotTaken: [],
    consoleSessionsJoined: 0,
    notesJoined: 0,
    shelvesJoined: [],
    filesElsewhere: [],
    correctionsNotTaken: [],
    foldedNotAddedSeconds: 0,
  };
  const count = (kind: string) =>
    (report.kinds[kind] ??= { added: 0, same: 0, deleted: 0, cameBack: 0 });
  /** Whether a record only the added library has goes in. Counts it. */
  const takes = (kind: string, key: string) => {
    const counted = count(kind);
    if (options.deleted?.has(recordId(kind, key))) {
      if (!options.bringBackDeleted) {
        counted.deleted += 1;
        return false;
      }
      counted.cameBack += 1;
    }
    counted.added += 1;
    return true;
  };
  /** Sets a field of the result only when it holds something or was there:
   *  an empty library stays the object it was. */
  const set = (field: string, value: unknown, changed: boolean) => {
    if (changed || there[field] !== undefined) saved[field] = value;
  };

  // ── Shelves first: a game's journal names them by id. ──────────────────
  const shelves = entriesOf(there.personalShelves);
  const shelfIdHere = new Map<string, string>();
  {
    const byId = new Set(shelves.map((shelf) => shelf.id));
    const byName = new Map(
      shelves.map((shelf) => [shelfName(shelf), shelf] as const),
    );
    const list = [...shelves];
    for (const shelf of entriesOf(added.personalShelves)) {
      const id = text(shelf.id);
      if (id === null) continue;
      if (byId.has(id)) {
        count("shelf").same += 1;
        shelfIdHere.set(id, id);
        continue;
      }
      const namesake = byName.get(shelfName(shelf));
      if (namesake && text(namesake.id)) {
        // One shelf, the one that is there, with the games of both.
        shelfIdHere.set(id, namesake.id as string);
        report.shelvesJoined.push(String(namesake.name));
        continue;
      }
      if (!takes("shelf", id)) continue;
      shelfIdHere.set(id, id);
      list.push(shelf);
    }
    set("personalShelves", list, list.length > shelves.length);
  }

  // ── The player's own tier lists. ───────────────────────────────────────
  {
    const lists = readOwnTierLists(there.tierLists);
    const byId = new Map(lists.map((list) => [list.id, list]));
    for (const list of readOwnTierLists(added.tierLists)) {
      const here = byId.get(list.id);
      // Another version of a list that is there is kept beside it.
      const taken =
        here && !sameList(here, list)
          ? conflictCopy(list, (id) => (byId.has(id) ? [byId.get(id)] : []))
          : list;
      if (byId.has(taken.id)) {
        count(OWN_TIER_LIST_KIND).same += 1;
        continue;
      }
      if (!takes(OWN_TIER_LIST_KIND, taken.id)) continue;
      byId.set(taken.id, taken);
    }
    if (byId.size > lists.length) saved.tierLists = [...byId.values()];
  }

  // ── What was decided per game. ─────────────────────────────────────────
  {
    const journals = { ...mapOf(there.gameJournals) };
    let changed = false;
    for (const [key, value] of Object.entries(mapOf(added.gameJournals))) {
      if (!isEntry(value)) continue;
      const theirs = onShelvesHere(value, shelfIdHere);
      const mine = journals[key];
      if (!isEntry(mine)) {
        if (!takes("journal", key)) continue;
        journals[key] = theirs;
        changed = true;
        continue;
      }
      count("journal").same += 1;
      const joined = joinJournals(mine, theirs, report);
      if (joined !== mine) {
        journals[key] = joined;
        changed = true;
      }
    }
    set("gameJournals", journals, changed);
  }

  // ── Sessions. ──────────────────────────────────────────────────────────
  const thereSessions = entriesOf(there.sessions) as unknown as Session[];
  const addedSessions = entriesOf(added.sessions) as unknown as Session[];
  /** The sessions only the added library has, as they went in. */
  const newSessions: Session[] = [];
  let sharedSessions = 0;
  {
    const list = [...thereSessions];
    const ids = new Set(list.map((session) => session.id));
    /** Where the play on the PlayStation is in the list, by game. */
    const consolePlay = new Map<string, number[]>();
    const noteConsolePlay = (session: Session, index: number) => {
      if (session.origin !== "playstation") return;
      const key = gameSecondsKey(session);
      const places = consolePlay.get(key);
      if (places) places.push(index);
      else consolePlay.set(key, [index]);
    };
    list.forEach(noteConsolePlay);
    const byGame = new Map<string, GameSessions>();
    const cameBack = new Map<string, GameSessions>();
    const notTaken = new Map<string, GameSessions>();
    const tally = (games: Map<string, GameSessions>, session: Session) => {
      const key = gameSecondsKey(session);
      const game = games.get(key) ?? {
        key,
        name: session.gameName ?? session.exeName,
        sessions: 0,
        seconds: 0,
      };
      game.sessions += 1;
      game.seconds += duration(session);
      games.set(key, game);
    };
    const mostTimeFirst = (games: Map<string, GameSessions>) =>
      [...games.values()].sort(
        (left, right) =>
          right.seconds - left.seconds || left.name.localeCompare(right.name),
      );
    let changed = false;
    for (const session of addedSessions) {
      if (
        ids.has(session.id) ||
        options.held?.has(recordId("session", String(session.id)))
      ) {
        count("session").same += 1;
        sharedSessions += 1;
        continue;
      }
      const twin =
        session.origin === "playstation"
          ? consolePlay
              .get(gameSecondsKey(session))
              ?.find((index) => sameConsolePlay(list[index], session))
          : undefined;
      if (twin !== undefined) {
        // Two running PCs saw the same play on the console: one, the longer.
        report.consoleSessionsJoined += 1;
        count("session").same += 1;
        if (duration(session) > duration(list[twin])) {
          ids.delete(list[twin].id);
          list[twin] = session;
          ids.add(session.id);
          newSessions.push(session);
          changed = true;
        }
        continue;
      }
      if (!takes("session", String(session.id))) {
        tally(notTaken, session);
        continue;
      }
      noteConsolePlay(session, list.length);
      list.push(session);
      ids.add(session.id);
      newSessions.push(session);
      changed = true;
      report.sessionSeconds += duration(session);
      tally(byGame, session);
      if (options.deleted?.has(recordId("session", String(session.id)))) {
        tally(cameBack, session);
      }
    }
    report.sessionsByGame = mostTimeFirst(byGame);
    report.sessionsCameBack = mostTimeFirst(cameBack);
    report.sessionsNotTaken = mostTimeFirst(notTaken);
    if (changed) {
      // The newest first, as the app saves them.
      list.sort(
        (left, right) =>
          Date.parse(right.startedAt) - Date.parse(left.startedAt),
      );
    }
    set("sessions", list, changed);
  }

  // ── Totals of sessions that left History. ──────────────────────────────
  let folded: Added["folded"] = null;
  if (hasFoldedTotals(added)) {
    const installUuid = text(added.installUuid)?.toLowerCase() ?? null;
    const held = [...(options.totalsHeld ?? [])].some(
      (install) => install.toLowerCase() === installUuid,
    );
    if (
      installUuid === null ||
      held ||
      sharedSessions > 0 ||
      options.sharesInstall
    ) {
      // Nobody can tell which part of them is the same hours.
      report.foldedNotAddedSeconds = seconds(added.archivedSeconds);
    } else {
      const totals: Saved = {};
      for (const field of FOLDED_FIELDS) {
        if (added[field] !== undefined) totals[field] = added[field];
      }
      const sum: Entry = {};
      addInto(sum, onlyFolded(there));
      addInto(sum, totals);
      Object.assign(saved, sum);
      folded = { installUuid, totals };
    }
  }

  // ── Lists that are simply both. ────────────────────────────────────────
  for (const field of [
    "playcounterLibrary",
    "gameMetadata",
    "rejectedGameFiles",
    "emulatorMappings",
    "knownEmulators",
    "emulatorObservations",
  ]) {
    const list = entriesOf(there[field]);
    const keys = new Set(
      list.map((entry) => savedListRecord(field, entry)?.key),
    );
    const before = list.length;
    const result = [...list];
    for (const entry of entriesOf(added[field])) {
      const record = savedListRecord(field, entry);
      if (!record) continue;
      if (keys.has(record.key)) {
        count(record.kind).same += 1;
        continue;
      }
      if (!takes(record.kind, record.key)) continue;
      keys.add(record.key);
      result.push(entry);
    }
    set(field, result, result.length > before);
  }

  // ── "This file is that game". ──────────────────────────────────────────
  {
    const list = entriesOf(there.exeCache);
    const byKey = new Map(
      list.map((entry) => [savedListRecord("exeCache", entry)?.key, entry]),
    );
    const result = [...list];
    for (const entry of entriesOf(added.exeCache)) {
      const record = savedListRecord("exeCache", entry);
      if (!record) continue;
      const mine = byKey.get(record.key);
      if (mine) {
        count(record.kind).same += 1;
        if (
          mine.state === "matched" &&
          entry.state === "matched" &&
          (mine.gameId !== entry.gameId || mine.source !== entry.source)
        ) {
          report.filesElsewhere.push({
            exeName: String(mine.exeName),
            there: String(mine.gameName ?? mine.exeName),
            added: String(entry.gameName ?? entry.exeName),
          });
        }
        continue;
      }
      if (!takes(record.kind, record.key)) continue;
      byKey.set(record.key, entry);
      result.push(entry);
    }
    set("exeCache", result, result.length > list.length);
  }

  // ── Milestones: the earlier day for one both have. ─────────────────────
  {
    const list = entriesOf(there.awardedMilestones);
    const at = new Map(list.map((entry, index) => [entry.id, index]));
    const result = [...list];
    let changed = false;
    for (const entry of entriesOf(added.awardedMilestones)) {
      const id = text(entry.id);
      if (id === null) continue;
      const index = at.get(id);
      if (index === undefined) {
        if (!takes("milestone", id)) continue;
        at.set(id, result.push(entry) - 1);
        changed = true;
        continue;
      }
      count("milestone").same += 1;
      const mine = timeOf(result[index].awardedAt);
      const theirs = timeOf(entry.awardedAt);
      if (theirs !== undefined && (mine === undefined || theirs < mine)) {
        result[index] = { ...result[index], awardedAt: entry.awardedAt };
        changed = true;
      }
    }
    set("awardedMilestones", result, changed);
    if (changed) {
      saved.awardedMilestoneIds = [
        ...new Set(
          result.flatMap((entry) => [
            entry.id,
            ...(Array.isArray(entry.aliasIds) ? entry.aliasIds : []),
          ]),
        ),
      ].filter((id) => typeof id === "string");
    }
  }

  // ── Picked covers and banners, names of PCs. ───────────────────────────
  for (const field of ["customCoverArt", "customHeroArt", "pcNames"]) {
    const kind = savedMapKind(field)!;
    const result = { ...mapOf(there[field]) };
    let changed = false;
    for (const [key, value] of Object.entries(mapOf(added[field]))) {
      if (Object.hasOwn(result, key)) {
        count(kind).same += 1;
        continue;
      }
      if (!takes(kind, key)) continue;
      result[key] = value;
      changed = true;
    }
    set(field, result, changed);
  }

  // ── Launcher hours: one entry per launcher game. ───────────────────────
  const thereImports = entriesOf(
    there.libraryImports,
  ) as unknown as LibraryImportEntry[];
  const addedImports = entriesOf(
    added.libraryImports,
  ) as unknown as LibraryImportEntry[];
  let imports = thereImports;
  {
    const result = [...thereImports];
    const at = new Map(
      result.map((entry, index) => [importKey(entry), index] as const),
    );
    let changed = false;
    for (const entry of addedImports) {
      const key = importKey(entry);
      if (key === null) continue;
      const index = at.get(key);
      if (index === undefined) {
        if (!takes("import", key)) continue;
        at.set(key, result.push(entry) - 1);
        changed = true;
        continue;
      }
      count("import").same += 1;
      const joined = joinImports(result[index], entry);
      if (joined !== result[index]) {
        result[index] = joined;
        changed = true;
      }
    }
    if (changed) imports = result;
  }

  // What both libraries hold now, for telling games apart and their time.
  const sessions = entriesOf(saved.sessions) as unknown as Session[];
  const archived = {
    archivedGameSeconds: mapOf(saved.archivedGameSeconds) as Record<
      string,
      number
    >,
    archivedPhoneGames: readPhoneArchive(saved.archivedPhoneGames),
    archivedConsoleSeconds: mapOf(saved.archivedConsoleSeconds) as Record<
      string,
      number
    >,
  };
  const resolveIgdbId = createGameIdentityResolver(
    asMap<GameMetadata>(saved.gameMetadata),
    asMap<ExeCacheEntry>(saved.exeCache),
    asMap<LibraryImportEntry>(imports),
  );

  // Hours a launcher already counted are not counted again.
  imports = heldByLaunchers({
    imports,
    thereImports,
    addedImports,
    sessions,
    thereSessions,
    addedSessions,
    newSessions,
    there,
    added,
    archived,
    foldedAdded: folded !== null,
    resolveIgdbId,
  });
  set("libraryImports", imports, imports !== thereImports);

  // ── Corrections ("Set total"). ─────────────────────────────────────────
  {
    const mine = mapOf(there.playtimeAdjustments) as Record<string, number>;
    const gameOf = (key: string) => {
      const ref = gameSecondsRefFromKey(key);
      return ref ? resolvedCanonicalGameKey(ref, resolveIgdbId) : key;
    };
    const corrected = new Map(
      Object.entries(mine).map(([key, value]) => [gameOf(key), value]),
    );
    const result = { ...mine };
    const addedFloors = providerFloorsByKey(providerFloors(addedImports));
    const floors = providerFloors(imports);
    const floorsByKey = providerFloorsByKey(floors);
    /** Games that get launcher hours they did not have where the correction
     *  was made: the higher of the two counts (moveAdjustmentsOnTop). */
    const firstLauncherHours = new Set<string>();
    let changed = false;
    for (const [key, value] of Object.entries(
      mapOf(added.playtimeAdjustments),
    )) {
      if (typeof value !== "number" || !Number.isFinite(value)) continue;
      const game = gameOf(key);
      if (corrected.has(game)) {
        count("adjustment").same += 1;
        if (corrected.get(game) !== value) {
          report.correctionsNotTaken.push({ key, seconds: value });
        }
        continue;
      }
      if (!takes("adjustment", key)) continue;
      result[key] = value;
      corrected.set(game, value);
      changed = true;
      if (floorsByKey[game] && !addedFloors[game]) firstLauncherHours.add(game);
    }
    if (
      moveAdjustmentsOnTop(result, firstLauncherHours, {
        sessions,
        ...archived,
        providerFloors: floors,
        resolveIgdbId,
      })
    ) {
      changed = true;
    }
    set("playtimeAdjustments", result, changed);
  }

  // ── Software time: a day this PC has stays, a day it lacks is taken. ───
  {
    const mine = mapOf(there.toolUsage);
    const result = { ...mine };
    let changed = false;
    for (const [exe, value] of Object.entries(mapOf(added.toolUsage))) {
      if (!isEntry(value)) continue;
      // Executable paths belong to the PC that saw them; chosen SteamGridDB art is portable.
      const { exePath: _exePath, ...portable } = value;
      const here = result[exe];
      if (!isEntry(here)) {
        result[exe] = portable;
        changed = true;
        continue;
      }
      const days = { ...mapOf(value.days), ...mapOf(here.days) };
      const more =
        Object.keys(days).length > Object.keys(mapOf(here.days)).length;
      const carried =
        here.carriedSeconds === undefined && value.carriedSeconds !== undefined;
      if (!more && !carried) continue;
      result[exe] = {
        ...here,
        days,
        ...(carried ? { carriedSeconds: value.carriedSeconds } : {}),
      };
      changed = true;
    }
    set("toolUsage", result, changed);
  }

  // ── Single values. ─────────────────────────────────────────────────────
  for (const field of ["milestonesInitializedAt", "tours", "profile"]) {
    if (saved[field] === undefined && added[field] !== undefined) {
      saved[field] = added[field];
    }
  }
  if (Array.isArray(added.autoDetectedGameKeys)) {
    const mine = Array.isArray(there.autoDetectedGameKeys)
      ? there.autoDetectedGameKeys
      : [];
    const both = union(mine, added.autoDetectedGameKeys);
    set("autoDetectedGameKeys", both, both.length > mine.length);
  }

  return { saved, report, folded };
}

// ── Shelves and journals ─────────────────────────────────────────────────

const shelfName = (shelf: Entry) =>
  String(shelf.name ?? "")
    .trim()
    .toLowerCase();

/** A journal of the added library, with its shelves named as the joined
 *  library names them. A shelf that did not come along is left out. */
function onShelvesHere(journal: Entry, shelfIdHere: Map<string, string>) {
  const own: unknown = journal.shelfIds;
  if (!Array.isArray(own)) return journal;
  const ids = union(
    [],
    own.flatMap((id) => shelfIdHere.get(id) ?? []),
  );
  return ids.length === own.length &&
    ids.every((id, index) => id === own[index])
    ? journal
    : { ...journal, shelfIds: ids };
}

/** Both notes when they differ: the one that is there, a blank line, the
 *  added one. */
function joinNotes(mine: unknown, theirs: unknown, report: AddReport) {
  const here = text(mine);
  const there = text(theirs);
  if (there === null) return mine;
  if (here === null) return theirs;
  if (here.trim() === there.trim()) return mine;
  report.notesJoined += 1;
  return `${here}\n\n${there}`;
}

/** The later of two decisions that carry the day they were made. One
 *  without a day is the older; without any, the one that is there. */
function laterOf(
  mine: Entry,
  theirs: Entry,
  field: string,
  day: string,
  ...along: string[]
): Entry {
  const picked = (from: Entry) =>
    Object.fromEntries([field, day, ...along].map((key) => [key, from[key]]));
  const unset = (value: unknown) => value === undefined || value === null;
  if (unset(theirs[field])) return {};
  if (unset(mine[field])) return picked(theirs);
  const here = timeOf(mine[day]);
  const there = timeOf(theirs[day]);
  return there !== undefined && (here === undefined || there > here)
    ? picked(theirs)
    : {};
}

/** `mine` with what `theirs` adds; `mine` itself when that is nothing. */
function joinJournals(mine: Entry, theirs: Entry, report: AddReport): Entry {
  const next: Entry = { ...mine };
  const note = joinNotes(mine.note, theirs.note, report);
  if (note !== mine.note) next.note = note;
  if (theirs.mobile === true) next.mobile = true;
  if (theirs.favorite === true && mine.favorite !== true) next.favorite = true;
  Object.assign(
    next,
    laterOf(mine, theirs, "status", "statusAt"),
    // The place in the tier goes with the tier (docs/tier-list-plan.md).
    laterOf(mine, theirs, "tier", "tierAt", "tierPos"),
  );
  if (next.tierPos === undefined) delete next.tierPos;
  if (Array.isArray(theirs.shelfIds)) {
    const here = Array.isArray(mine.shelfIds) ? mine.shelfIds : [];
    const both = union(here, theirs.shelfIds);
    if (both.length > here.length) next.shelfIds = both;
  }
  if (Array.isArray(theirs.playthroughs)) {
    const here = Array.isArray(mine.playthroughs) ? mine.playthroughs : [];
    const list = [...here];
    let changed = false;
    for (const playthrough of theirs.playthroughs) {
      if (!isEntry(playthrough)) continue;
      const index = list.findIndex(
        (item) => isEntry(item) && item.id === playthrough.id,
      );
      if (index < 0) {
        list.push(playthrough);
        changed = true;
        continue;
      }
      const same = list[index] as Entry;
      const joined = joinNotes(same.note, playthrough.note, report);
      if (joined !== same.note) {
        list[index] = { ...same, note: joined };
        changed = true;
      }
    }
    if (changed) next.playthroughs = list;
  }
  if (Array.isArray(theirs.counters)) {
    // No counters of its own: the ones every game starts with.
    const here = Array.isArray(mine.counters) ? mine.counters : [];
    const known = new Set(here.map((item) => (isEntry(item) ? item.id : null)));
    const more = theirs.counters.filter(
      (item) => isEntry(item) && !known.has(item.id),
    );
    if (more.length > 0) next.counters = [...here, ...more];
  }
  const changed = Object.keys(next).some((key) => next[key] !== mine[key]);
  return changed ? next : mine;
}

// ── Sessions ─────────────────────────────────────────────────────────────

const duration = (session: Session) =>
  Math.max(0, session.durationSeconds ?? 0);

/** Play on the console two running PCs both saw live: the same game, at
 *  overlapping times. */
export function sameConsolePlay(left: Session, right: Session) {
  if (left.origin !== "playstation" || right.origin !== "playstation") {
    return false;
  }
  if (gameSecondsKey(left) !== gameSecondsKey(right)) return false;
  const leftStart = Date.parse(left.startedAt);
  const rightStart = Date.parse(right.startedAt);
  return (
    leftStart < rightStart + duration(right) * 1000 &&
    rightStart < leftStart + duration(left) * 1000
  );
}

// ── Launcher hours ───────────────────────────────────────────────────────

const importKey = (entry: LibraryImportEntry) =>
  savedListRecord("libraryImports", entry)?.key ?? null;

/** Lists as the maps the app's own helpers read. Only their values count. */
function asMap<T>(value: unknown): Map<string, T> {
  return new Map(
    (Array.isArray(value) ? value : []).map((entry, index) => [
      String(index),
      entry as T,
    ]),
  );
}

const onlyFolded = (saved: Saved) => {
  const totals: Entry = {};
  for (const field of FOLDED_FIELDS) {
    if (saved[field] !== undefined) totals[field] = saved[field];
  }
  return totals;
};

const earlier = (left: string, right: string) =>
  (timeOf(right) ?? Infinity) < (timeOf(left) ?? Infinity) ? right : left;
const later = (left: string, right: string) =>
  (timeOf(right) ?? -Infinity) > (timeOf(left) ?? -Infinity) ? right : left;

/**
 * One entry for a launcher game both libraries have. The hours are joined
 * the way an import joins a new reading (accountReadings.ts): the same
 * launcher account, the higher number; another account, on top. The same
 * entry when the added one brings nothing new.
 */
function joinImports(
  mine: LibraryImportEntry,
  theirs: LibraryImportEntry,
): LibraryImportEntry {
  let joined = mine;
  for (const reading of accountReadings(theirs)) {
    const { accounts: _all, ...rest } = theirs;
    const incoming: LibraryImportEntry = {
      ...rest,
      providerSeconds: reading.seconds,
      lastReadAt: reading.readAt,
      ...(reading.lastPlayedAt
        ? { providerLastPlayedAt: reading.lastPlayedAt }
        : {}),
      ...(reading.hasPlayedEvidence !== undefined
        ? { providerHasPlayedEvidence: reading.hasPlayedEvidence }
        : {}),
      ...(reading.key === EARLIER_IMPORT ? {} : { accounts: [reading] }),
    };
    const { accounts, ...hours } = mergeReading(joined, incoming);
    joined = { ...joined, ...hours, ...(accounts ? { accounts } : {}) };
  }
  const names = [...mine.linkedExeNames];
  for (const name of theirs.linkedExeNames ?? []) {
    if (!names.some((known) => known.toLowerCase() === name.toLowerCase())) {
      names.push(name);
    }
  }
  const next: LibraryImportEntry = {
    ...joined,
    importedAt: earlier(mine.importedAt, theirs.importedAt),
    lastReadAt: later(mine.lastReadAt, theirs.lastReadAt),
    linkedExeNames: names,
    linkedExeSources: union(
      mine.linkedExeSources ?? [],
      theirs.linkedExeSources ?? [],
    ),
    ...(mine.consoleTitleIds || theirs.consoleTitleIds
      ? {
          consoleTitleIds: union(
            mine.consoleTitleIds ?? [],
            theirs.consoleTitleIds ?? [],
          ),
        }
      : {}),
  };
  return JSON.stringify(next) === JSON.stringify(mine) ? mine : next;
}

/**
 * The launcher entries with "PlayCounter's time at the read"
 * (recordedSecondsAtRead) set again for every game both libraries have time
 * or hours of, so that an hour a launcher counted is not counted on top:
 *
 * - a library that has the launcher entry brings its own number;
 * - when the other library read the same launcher account later, the
 *   sessions tracked between the two reads are held by that later read;
 * - a library without the entry: all its sessions of the game from before
 *   the read, and its folded time of the game.
 *
 * A session both libraries have counts once, with the library that is
 * there. A game only one library knows keeps its entries as they are.
 */
function heldByLaunchers(input: {
  imports: LibraryImportEntry[];
  thereImports: LibraryImportEntry[];
  addedImports: LibraryImportEntry[];
  sessions: Session[];
  thereSessions: Session[];
  addedSessions: Session[];
  newSessions: Session[];
  there: Saved;
  added: Saved;
  archived: {
    archivedGameSeconds: Record<string, number>;
    archivedConsoleSeconds: Record<string, number>;
    archivedPhoneGames: ReturnType<typeof readPhoneArchive>;
  };
  foldedAdded: boolean;
  resolveIgdbId: ReturnType<typeof createGameIdentityResolver>;
}): LibraryImportEntry[] {
  const { resolveIgdbId } = input;
  const floors = providerFloorsByKey(providerFloors(input.imports));
  if (Object.keys(floors).length === 0) return input.imports;
  const thereFloors = providerFloorsByKey(providerFloors(input.thereImports));
  const addedFloors = providerFloorsByKey(providerFloors(input.addedImports));
  const numbers = (value: unknown) => mapOf(value) as Record<string, number>;

  const all = recordedSecondsByGame({
    sessions: input.sessions,
    ...input.archived,
    resolveIgdbId,
  });
  const thereTime = recordedSecondsByGame({
    sessions: input.thereSessions,
    archivedGameSeconds: numbers(input.there.archivedGameSeconds),
    archivedPhoneGames: readPhoneArchive(input.there.archivedPhoneGames),
    archivedConsoleSeconds: numbers(input.there.archivedConsoleSeconds),
    resolveIgdbId,
  });
  /** All of the added library, for what its own entries hold. */
  const addedTime = recordedSecondsByGame({
    sessions: input.addedSessions,
    archivedGameSeconds: numbers(input.added.archivedGameSeconds),
    archivedPhoneGames: readPhoneArchive(input.added.archivedPhoneGames),
    archivedConsoleSeconds: numbers(input.added.archivedConsoleSeconds),
    resolveIgdbId,
  });
  /** What the added library brings that was not there. */
  const newTime = recordedSecondsByGame({
    sessions: input.newSessions,
    archivedGameSeconds: input.foldedAdded
      ? numbers(input.added.archivedGameSeconds)
      : {},
    archivedPhoneGames: input.foldedAdded
      ? readPhoneArchive(input.added.archivedPhoneGames)
      : {},
    archivedConsoleSeconds: input.foldedAdded
      ? numbers(input.added.archivedConsoleSeconds)
      : {},
    resolveIgdbId,
  });

  /** Whether both libraries read the same launcher account for the game on
   *  this side. Unknown accounts count as the same: one player, one account
   *  is the usual case. */
  const sameAccount = (game: string, console: boolean) => {
    const keys = (entries: LibraryImportEntry[]) =>
      entries
        .filter(
          (entry) =>
            providerFloorKey(entry) === game &&
            CONSOLE_PROVIDERS.has(entry.provider) === console,
        )
        .flatMap((entry) => (entry.accounts ?? []).map((item) => item.key));
    const mine = keys(input.thereImports);
    const theirs = new Set(keys(input.addedImports));
    return (
      mine.length === 0 ||
      theirs.size === 0 ||
      mine.some((key) => theirs.has(key))
    );
  };

  const snapshots = new Map<string, { pc?: number; console?: number }>();
  for (const [game, floor] of Object.entries(floors)) {
    const mine = thereFloors[game] as ProviderFloor | undefined;
    const theirs = addedFloors[game] as ProviderFloor | undefined;
    const bringsNothing =
      (!theirs && newTime.secondsFor(game) === 0) ||
      (!mine && thereTime.secondsFor(game) === 0);
    if (bringsNothing) continue;
    // Whether the game has a console side decides what "this PC's side" is.
    const key = { canonicalKey: game, console: floor.console };
    const result: { pc?: number; console?: number } = {};

    if (floor.seconds - (floor.console?.seconds ?? 0) > 0) {
      const read = floor.readAtMs ?? Infinity;
      const before = (time: typeof all, until: number | undefined = read) =>
        time.thisPcSecondsFor(key, until ?? Infinity);
      const shared = sameAccount(game, false);
      let held = 0;
      const mineHasHours =
        mine !== undefined && mine.seconds - (mine.console?.seconds ?? 0) > 0;
      if (mineHasHours) {
        held +=
          thereTime.secondsAtRead(mine) ?? before(thereTime, mine.readAtMs);
        if (shared && mine.readAtMs !== undefined && read > mine.readAtMs) {
          held += before(thereTime) - before(thereTime, mine.readAtMs);
        }
      } else {
        held += before(thereTime);
      }
      const theirsHasHours =
        theirs !== undefined &&
        theirs.seconds - (theirs.console?.seconds ?? 0) > 0;
      if (theirsHasHours) {
        // Time its own reading does not hold (a copy the launcher never
        // saw, played after an earlier read) stays on top.
        const tracked = before(addedTime, theirs.readAtMs);
        const onTop = Math.max(
          0,
          tracked - (addedTime.secondsAtRead(theirs) ?? tracked),
        );
        held += Math.max(0, before(newTime, theirs.readAtMs) - onTop);
        if (shared && theirs.readAtMs !== undefined && read > theirs.readAtMs) {
          held += before(newTime) - before(newTime, theirs.readAtMs);
        }
      } else {
        held += before(newTime);
      }
      result.pc = Math.min(Math.round(held), all.thisPcSecondsFor(key));
    }

    if (floor.console) {
      const read = floor.console.readAtMs ?? Infinity;
      const before = (time: typeof all, until: number | undefined = read) =>
        time.consoleSecondsFor(game, until ?? Infinity);
      const shared = sameAccount(game, true);
      let held = 0;
      if (mine?.console) {
        held +=
          thereTime.consoleSecondsAtRead(mine) ??
          before(thereTime, mine.console.readAtMs);
        if (
          shared &&
          mine.console.readAtMs !== undefined &&
          read > mine.console.readAtMs
        ) {
          held += before(thereTime) - before(thereTime, mine.console.readAtMs);
        }
      } else {
        held += before(thereTime);
      }
      if (theirs?.console) {
        const tracked = before(addedTime, theirs.console.readAtMs);
        const onTop = Math.max(
          0,
          tracked - (addedTime.consoleSecondsAtRead(theirs) ?? tracked),
        );
        held += Math.max(0, before(newTime, theirs.console.readAtMs) - onTop);
        if (
          shared &&
          theirs.console.readAtMs !== undefined &&
          read > theirs.console.readAtMs
        ) {
          held += before(newTime) - before(newTime, theirs.console.readAtMs);
        }
      } else {
        held += before(newTime);
      }
      result.console = Math.min(Math.round(held), all.consoleSecondsFor(game));
    }
    snapshots.set(game, result);
  }
  if (snapshots.size === 0) return input.imports;

  // One number per game and side, on every entry of it (commit.ts).
  let changed = false;
  const next = input.imports.map((entry) => {
    if (entry.providerSeconds === null) return entry;
    const snapshot = snapshots.get(providerFloorKey(entry));
    const value = CONSOLE_PROVIDERS.has(entry.provider)
      ? snapshot?.console
      : snapshot?.pc;
    if (value === undefined || entry.recordedSecondsAtRead === value) {
      return entry;
    }
    changed = true;
    return { ...entry, recordedSecondsAtRead: value };
  });
  return changed ? next : input.imports;
}
