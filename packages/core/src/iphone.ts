import type { AccountHolds, Session } from "@playcounter/shared";
import { contentHash } from "./account/hash";
import { mergeRecord } from "./account/merge";
import {
  HOLDS_EVERYTHING,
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
import { setTextSource, type TextValues } from "./text";

/* What the iPhone app asks the core for. It runs this in JavaScriptCore:
   everything goes in and comes out as JSON text, and the loaded library stays
   here between calls. Nothing here writes to the account: the app keeps each
   record exactly as the server sent it and changes single fields in it, with
   mergeRecord when another device changed the record too. */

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
};

let loaded: HydratedState | null = null;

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
        };
      },
    ),
  );
}

/** The shelves in the player's order. */
export function shelves() {
  return JSON.stringify(library().personalShelves);
}

/** Finished sessions, newest first. */
export function sessions() {
  const state = library();
  const identity = identityOf(state);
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
        }),
      ),
  );
}

/** The figures over all sessions, and each day of a range. Days are the
 *  phone's own days. */
export function history(nowMs: number, fromMs: number, toMs: number) {
  const { recentSessions } = library();
  return JSON.stringify({
    summary: summaryStats(recentSessions, nowMs),
    days: [...dailyTotals(recentSessions, fromMs, toMs)].map(
      ([day, { seconds, sessionCount }]) => ({ day, seconds, sessionCount }),
    ),
  });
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
