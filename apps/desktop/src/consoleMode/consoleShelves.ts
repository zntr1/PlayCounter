import type { GameSummary } from "@playcounter/core/library/ownGames";
import type {
  GameJournal,
  PersonalShelf,
} from "@playcounter/core/personalLibrary";
import type { GameIdentityRef } from "../store";
import { matchesShelf } from "../ui/LibraryOrganization";
import { compareMyGames } from "@playcounter/core/ui/myGamesSort";

/* The shelves in console mode's top bar (docs/console-mode-plan.md). Only
   games Play can start are shown; the rest follows My Games: a shelf that
   hides its games from All games keeps them out of every list that is not
   that shelf or Favorites. */

export type ConsoleShelfId =
  | "recent"
  | "inProgress"
  | "favorites"
  | "added"
  | "all"
  | `shelf:${string}`;

export type ConsoleShelf = {
  id: ConsoleShelfId;
  /** The player's own shelf name; built-in shelves are named by the view. */
  name?: string;
  games: GameSummary[];
};

/** One game, whichever shelf it sits on. */
export function consoleGameKey(
  game: Pick<GameSummary, "igdbId" | "source" | "gameId">,
) {
  return game.igdbId !== undefined
    ? `igdb#${game.igdbId}`
    : `${game.source ?? "unknown"}:${game.gameId}`;
}

/** Recently added shows the newest arrivals, not a second All games. */
export const RECENTLY_ADDED_LIMIT = 30;

export function consoleShelves(
  games: readonly GameSummary[],
  journalFor: (game: GameIdentityRef) => GameJournal,
  shelves: readonly PersonalShelf[],
): ConsoleShelf[] {
  const playable = games
    .filter((game) => game.launchable === true)
    .map((game) => ({
      game,
      journal: journalFor({ ...game, gameName: game.name }),
    }));
  const pick = (
    test: (entry: (typeof playable)[number]) => boolean,
    sortKey: "recent" | "added" | "name" = "recent",
  ) =>
    playable
      .filter(test)
      .map((entry) => entry.game)
      .sort((left, right) => compareMyGames(left, right, sortKey));
  const inAll = (entry: (typeof playable)[number]) =>
    matchesShelf(entry.game, entry.journal, "all", shelves);

  const list: ConsoleShelf[] = [
    {
      id: "recent",
      games: pick(
        (entry) =>
          inAll(entry) &&
          (entry.game.totalSeconds > 0 ||
            entry.game.activeStartedAt !== undefined),
      ),
    },
    {
      id: "inProgress",
      games: pick(
        (entry) => inAll(entry) && entry.journal.status === "playing",
      ),
    },
    {
      id: "favorites",
      games: pick((entry) =>
        matchesShelf(entry.game, entry.journal, "favorites", shelves),
      ),
    },
    {
      id: "added",
      games: pick(
        (entry) => inAll(entry) && Boolean(entry.game.addedAt),
        "added",
      ).slice(0, RECENTLY_ADDED_LIMIT),
    },
    ...shelves
      .filter((shelf) => !shelf.hideConsoleTab)
      .map((shelf) => ({
        id: `shelf:${shelf.id}` as const,
        name: shelf.name,
        games: pick((entry) =>
          matchesShelf(entry.game, entry.journal, shelf.id, shelves),
        ),
      })),
    { id: "all", games: pick(inAll, "name") },
  ];
  return list.filter((shelf) => shelf.games.length > 0);
}
