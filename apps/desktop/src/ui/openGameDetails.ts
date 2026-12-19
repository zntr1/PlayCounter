import type { GameSource } from "@playcounter/shared";
import type { JournalTarget } from "@playcounter/core/personalLibrary";
import { create } from "zustand";
import { useAppStore } from "../store";
import type { DetailsTab } from "./views/games/GameDetailsDialog";
import type { PlaythroughTargetOptions } from "./views/games/GamePlaythroughsTab";

export type GameDetailsRequest = {
  gameId: number;
  source: GameSource | null;
  tab: DetailsTab;
  /** When set, open the game's context menu here instead of Details. */
  menuPosition?: { x: number; y: number };
  /** Deep-link target when opening the Playthroughs tab. */
  journal?: PlaythroughTargetOptions;
  /** Fallback identity when the game is not in My Games (e.g. untracked History). */
  fallbackGame?: JournalTarget["game"];
};

/** A game whose Details (or context menu) should open. My Games opens it
 *  with the card's own dialogs, not on the card: the grid builds only its
 *  first cards, and a search, filter, tab or shelf may hide the game's card. */
export const useGameDetailsRequest = create<{
  request: GameDetailsRequest | null;
}>(() => ({ request: null }));

/** The game's Details, over the page that asks (Now Playing's cover, the
 *  banner's "More Info"). */
export function openGameDetails(
  game: { gameId: number; source?: GameSource | null },
  tab: DetailsTab = "general",
  journal?: PlaythroughTargetOptions,
) {
  useGameDetailsRequest.setState({
    request: { gameId: game.gameId, source: game.source ?? null, tab, journal },
  });
}

/** The game's library context menu, over the page that asks (Now Playing's
 *  cover). Uses the same cardless host as openGameDetails, so every action
 *  and dialog matches My Games. */
export function openGameContextMenu(
  game: { gameId: number; source?: GameSource | null },
  position: { x: number; y: number },
) {
  useGameDetailsRequest.setState({
    request: {
      gameId: game.gameId,
      source: game.source ?? null,
      tab: "general",
      menuPosition: position,
    },
  });
}

/** "Counters" on Now Playing: My Games, with the game's Details on Counters. */
export function openGameCounters(game: {
  gameId: number;
  source?: GameSource | null;
}) {
  openGameDetails(game, "counters");
  useAppStore.getState().setActiveView("games");
}
