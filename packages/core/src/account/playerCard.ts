import type { GameSource, LibraryProviderId } from "@playcounter/shared";
import {
  CONSOLE_PROVIDERS,
  launcherPlaytimes,
  providerFloorKey,
} from "../library/playtimeFloor";
import type { LibraryImportEntry } from "../library/types";
import {
  GAME_TIERS,
  isFinishedGameStatus,
  type GameStatus,
  type GameTier,
} from "../personalLibrary";
import { comparePositions } from "../tierList";

/* What the player's card shows of the library (docs/profile-plan.md): the
   same games and hours My Games shows. My Games builds its list once and
   publishes this from it, as it does for the sidebar (ui/librarySources.ts). */

/** What the player keeps about a game (its journal), as the card needs it. */
export type CardFacts = {
  /** Hidden from All games by a shelf. Counts in the hours and the tiers, but
   *  the profile shows it nowhere else (PlayerCardData.shown). */
  hidden?: boolean;
  tier?: string;
  /** The game's place inside its tier (tierList.ts). */
  tierPos?: number;
  status?: GameStatus | null;
  /** When the status was set; absent on older statuses. */
  statusAt?: string;
  favorite?: boolean;
  /** When the game's finished playthroughs were finished. */
  completedAt?: readonly string[];
  /** Every shelf the game is on, shelves that fill themselves included. */
  shelfIds?: readonly string[];
};

export type CardGame = {
  /** The library's key: IGDB id, else source and id (providerFloorKey). */
  key: string;
  gameId: number;
  source: GameSource | null;
  igdbId?: number;
  name: string;
  coverUrl: string;
  seconds: number;
  sessions: number;
  lastPlayedAt?: string;
  tier?: GameTier;
  tierPos?: number;
  status: GameStatus | null;
  favorite: boolean;
  shelfIds: string[];
  /** The launcher entries, for the game's achievements. */
  imports: { provider: LibraryProviderId; externalId: string }[];
  /** This year: when it was last finished. */
  finishedAt?: string;
};

/** Where hours come from: a launcher, an emulator, or neither. */
export type CardPlace = LibraryProviderId | "emulators" | "none";

export type PlayerCardData = {
  playtimeSeconds: number;
  /** Visible in All games, before search or filters. */
  games: number;
  /** Every shown game with playtime, most played first. */
  top: CardGame[];
  /** The rated games by tier, best tier first; in the player's order, the
   *  games without a place most played first. */
  tiers: { tier: GameTier; games: CardGame[]; count: number }[];
  /** Games with a tier. */
  rated: number;
  /** Most time first; adds up to playtimeSeconds. */
  places: { place: CardPlace; seconds: number }[];
  /** Shown games finished this year, newest first. */
  finishedThisYear: CardGame[];
  /** Games with status Finished or a finished playthrough, any year. */
  finished: number;
  /** Games set to Want to play. */
  backlog: number;
  /** Emulators with time on them. */
  emulators: number;
  /** Every game, most played first, hidden ones too: for the Tier list. */
  library: CardGame[];
  /** The library without hidden games: what the profile picks from. */
  shown: CardGame[];
};

type LibraryGame = {
  gameId: number;
  source: GameSource | null;
  igdbId?: number;
  name: string;
  coverUrl: string;
  totalSeconds: number;
  sessionCount?: number;
  /** Only read when there is evidence of play: sessions, or a launcher's
   *  last played (My Games' rule for "Last played"). */
  lastPlayedAt?: string;
  hasLastPlayedEvidence?: boolean;
  emulatorIds?: readonly string[];
  libraryImports?: readonly {
    provider: LibraryProviderId;
    externalId: string;
    entry: LibraryImportEntry;
  }[];
};

const validTime = (value: string) => Number.isFinite(Date.parse(value));

/**
 * One game's hours by place. A launcher counts what it reports. Time
 * PlayCounter counted beyond the launchers goes to the game's PC launcher
 * with the most time; without one (no launcher, or only a console's), to
 * "emulators" for a game played in one, else to "none". A total the player
 * set below the launchers shrinks their shares, so the rows always add up
 * to the game's total.
 */
function gamePlaces(game: LibraryGame): [CardPlace, number][] {
  const total = Math.max(0, game.totalSeconds);
  const own: CardPlace = game.emulatorIds?.length ? "emulators" : "none";
  const rows = launcherPlaytimes(
    (game.libraryImports ?? []).map((item) => item.entry),
  ).map(({ provider, seconds }) => ({ provider, seconds: seconds ?? 0 }));
  if (rows.length === 0) return [[own, total]];
  const reported = rows.reduce((sum, row) => sum + row.seconds, 0);
  if (total < reported) {
    const share = total / reported;
    return rows.map((row) => [row.provider, row.seconds * share]);
  }
  const places: [CardPlace, number][] = rows.map((row) => [
    row.provider,
    row.seconds,
  ]);
  const rest = total - reported;
  if (rest > 0) {
    const pc = rows.find((row) => !CONSOLE_PROVIDERS.has(row.provider));
    places.push([pc ? pc.provider : own, rest]);
  }
  return places;
}

/** The hours of these games by place, most first. */
export function playtimePlaces(
  games: readonly LibraryGame[],
): PlayerCardData["places"] {
  const places = new Map<CardPlace, number>();
  for (const game of games) {
    for (const [place, seconds] of gamePlaces(game)) {
      places.set(place, (places.get(place) ?? 0) + seconds);
    }
  }
  return [...places]
    .filter(([, seconds]) => seconds > 0)
    .sort((left, right) => right[1] - left[1])
    .map(([place, seconds]) => ({ place, seconds }));
}

export function buildPlayerCard<Game extends LibraryGame>(
  games: readonly Game[],
  factsOf: (game: Game) => CardFacts,
  now: Date = new Date(),
): PlayerCardData {
  const year = now.getFullYear();
  const emulators = new Set<string>();
  const hidden = new Set<CardGame>();
  let finished = 0;
  let backlog = 0;
  const library = games.map((game): CardGame => {
    const facts = factsOf(game);
    if (game.totalSeconds > 0) {
      for (const id of game.emulatorIds ?? []) emulators.add(id);
    }
    const status = facts.status ?? null;
    const completed = (facts.completedAt ?? []).filter(validTime);
    if (isFinishedGameStatus(status) || completed.length > 0) finished += 1;
    if (status === "want-to-play") backlog += 1;
    const finishedAt = [
      ...(isFinishedGameStatus(status) &&
      facts.statusAt &&
      validTime(facts.statusAt)
        ? [facts.statusAt]
        : []),
      ...completed,
    ]
      .filter((value) => new Date(value).getFullYear() === year)
      .sort((left, right) => Date.parse(right) - Date.parse(left))[0];
    const tier = (GAME_TIERS as readonly string[]).includes(facts.tier ?? "")
      ? (facts.tier as GameTier)
      : undefined;
    const entry: CardGame = {
      key: providerFloorKey(game),
      gameId: game.gameId,
      source: game.source,
      ...(game.igdbId === undefined ? {} : { igdbId: game.igdbId }),
      name: game.name,
      coverUrl: game.coverUrl,
      seconds: game.totalSeconds,
      sessions: game.sessionCount ?? 0,
      ...(game.lastPlayedAt &&
      (game.hasLastPlayedEvidence || (game.sessionCount ?? 0) > 0)
        ? { lastPlayedAt: game.lastPlayedAt }
        : {}),
      ...(tier ? { tier } : {}),
      ...(tier && typeof facts.tierPos === "number"
        ? { tierPos: facts.tierPos }
        : {}),
      status,
      favorite: facts.favorite === true,
      shelfIds: [...(facts.shelfIds ?? [])],
      imports: (game.libraryImports ?? []).map(({ provider, externalId }) => ({
        provider,
        externalId,
      })),
      ...(finishedAt ? { finishedAt } : {}),
    };
    if (facts.hidden) hidden.add(entry);
    return entry;
  });
  library.sort(
    (left, right) =>
      right.seconds - left.seconds || left.name.localeCompare(right.name),
  );
  const shown = library.filter((game) => !hidden.has(game));
  return {
    playtimeSeconds: games.reduce((sum, game) => sum + game.totalSeconds, 0),
    games: shown.length,
    top: shown.filter((game) => game.seconds > 0),
    tiers: GAME_TIERS.map((tier) => {
      // The player's order from the Tier list page, then the most played.
      const rated = library
        .filter((game) => game.tier === tier)
        .sort((left, right) => comparePositions(left.tierPos, right.tierPos));
      return { tier, games: rated, count: rated.length };
    }).filter((row) => row.count > 0),
    rated: library.filter((game) => game.tier).length,
    places: playtimePlaces(games),
    finishedThisYear: shown
      .filter((game) => game.finishedAt)
      .sort(
        (left, right) =>
          Date.parse(right.finishedAt!) - Date.parse(left.finishedAt!),
      ),
    finished,
    backlog,
    emulators: emulators.size,
    library,
    shown,
  };
}
