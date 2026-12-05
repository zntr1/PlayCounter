import type {
  DiscoverGame,
  DiscoverGamesResponse,
  DiscoverOrder,
} from "@playcounter/shared";
import { inMyGames, myGamesKeys } from "../library/myGamesKeys";
import type { AppState, GameMetadata } from "../store";
import type { LanePlatform } from "./platforms";

/* The cards of a Memory lane round (docs/nostalgia-discover-plan.md). The
   server sends a platform's games 50 at a time; the deck keeps only the ones
   the player hasn't answered, and fetches more before it runs dry. */

export type LaneScope = "upTo" | "within";

export type LanePick = {
  platform: LanePlatform;
  from: number;
  to: number;
  /** "upTo": every game out by `to`. "within": only those out from `from`. */
  scope: LaneScope;
  order: DiscoverOrder;
  /** Keeps a random order the same from page to page. */
  seed: number;
};

export function platformPageUrl(
  apiEndpoint: string,
  pick: LanePick & { offset: number },
) {
  const query = new URLSearchParams({
    platform: String(pick.platform.igdbId),
    to: String(pick.to),
  });
  if (pick.scope === "within") query.set("from", String(pick.from));
  query.set("order", pick.order);
  if (pick.order === "random") query.set("seed", String(pick.seed));
  query.set("offset", String(pick.offset));
  return `${apiEndpoint.replace(/\/+$/, "")}/api/discover/platform?${query}`;
}

/** A game the round may ask about: not in My Games, not answered "Not
 *  played" before. A skipped game is neither, so it comes back. */
export function isNewCard(
  state: Parameters<typeof myGamesKeys>[0] &
    Pick<AppState, "memoryLaneNotPlayed">,
) {
  const keys = myGamesKeys(state);
  const notPlayed = new Set(state.memoryLaneNotPlayed);
  return (game: DiscoverGame) =>
    game.igdbId !== undefined &&
    !notPlayed.has(game.igdbId) &&
    !inMyGames(keys, game as GameMetadata);
}

export type Deck = {
  cards: DiscoverGame[];
  /** The card shown now. */
  index: number;
  /** Where the next page starts; null when the server has no more. */
  nextOffset: number | null;
};

/** Fewer cards than this left: fetch the next page. */
const REFILL_BELOW = 10;
/** Pages fetched in one go at most, when every game on them was answered
 *  before. */
const MAX_PAGES = 8;

/** The deck with enough cards ahead of `index`, or every one there is. */
export async function fillDeck(
  deck: Deck,
  fetchPage: (offset: number) => Promise<DiscoverGamesResponse>,
  isNew: (game: DiscoverGame) => boolean,
): Promise<Deck> {
  let { cards, nextOffset } = deck;
  const seen = new Set(cards.map((card) => card.igdbId));
  for (
    let pages = 0;
    nextOffset !== null &&
    cards.length - deck.index < REFILL_BELOW &&
    pages < MAX_PAGES;
    pages++
  ) {
    const page = await fetchPage(nextOffset);
    const fresh = page.games.filter(
      (game) => !seen.has(game.igdbId) && isNew(game),
    );
    for (const game of fresh) seen.add(game.igdbId);
    cards = [...cards, ...fresh];
    nextOffset = page.nextOffset;
  }
  return { cards, index: deck.index, nextOffset };
}

/** "Keep going?" comes after every 10th answer, while games are left. */
export function checkpointDue(answered: number, moreLeft: boolean) {
  return answered > 0 && answered % 10 === 0 && moreLeft;
}
