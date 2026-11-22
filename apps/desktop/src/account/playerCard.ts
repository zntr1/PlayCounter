import type { GameSource } from "@playcounter/shared";
import { create } from "zustand";
import { rememberAccountPicture } from "./session";

/* What the player's card shows of the library: the same games and hours My
   Games shows. My Games builds its list once and publishes this from it, as
   it does for the sidebar (ui/librarySources.ts). */

export type CardGame = {
  gameId: number;
  source: GameSource | null;
  igdbId?: number;
  name: string;
  coverUrl: string;
  seconds: number;
};

export type PlayerCardData = {
  playtimeSeconds: number;
  games: number;
  /** Most played first. */
  top: CardGame[];
  /** The games the player rated S, most played first. */
  sTier: CardGame[];
};

type LibraryGame = {
  gameId: number;
  source: GameSource | null;
  igdbId?: number;
  name: string;
  coverUrl: string;
  totalSeconds: number;
};

const SHOWN = 5;

export function buildPlayerCard<Game extends LibraryGame>(
  games: readonly Game[],
  tierOf: (game: Game) => string | undefined,
): PlayerCardData {
  const card = (game: Game): CardGame => ({
    gameId: game.gameId,
    source: game.source,
    ...(game.igdbId === undefined ? {} : { igdbId: game.igdbId }),
    name: game.name,
    coverUrl: game.coverUrl,
    seconds: game.totalSeconds,
  });
  const byPlaytime = [...games].sort(
    (left, right) =>
      right.totalSeconds - left.totalSeconds ||
      left.name.localeCompare(right.name),
  );
  return {
    playtimeSeconds: games.reduce((sum, game) => sum + game.totalSeconds, 0),
    games: games.length,
    top: byPlaytime
      .filter((game) => game.totalSeconds > 0)
      .slice(0, SHOWN)
      .map(card),
    sTier: byPlaytime
      .filter((game) => tierOf(game) === "S")
      .slice(0, SHOWN)
      .map(card),
  };
}

export const usePlayerCard = create<{ card: PlayerCardData | null }>(() => ({
  card: null,
}));

export function publishPlayerCard(card: PlayerCardData) {
  const current = usePlayerCard.getState().card;
  if (current && JSON.stringify(current) === JSON.stringify(card)) return;
  usePlayerCard.setState({ card });
  rememberAccountPicture(card.top[0]?.coverUrl || null);
}
