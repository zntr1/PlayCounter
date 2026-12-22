import { create } from "zustand";
import { GAME_TIERS, type GameTier } from "@playcounter/core/personalLibrary";
import { useAppStore } from "../store";

/** How the Tier list page was opened: from the Profile's tier block it gets
 *  a way back and lights up the tier that was clicked. Apart from the page,
 *  so the Profile (also on the website) doesn't load it. */
export const useTierListEntry = create<{
  fromProfile: boolean;
  tier: GameTier | null;
}>(() => ({ fromProfile: false, tier: null }));

/** The Profile's "+N", "Open" and "D and F": the page, at that tier. */
export function openTierList(tier: GameTier | null = null) {
  useTierListEntry.setState({ fromProfile: true, tier });
  useAppStore.getState().setActiveView("tierList");
}

/** A game put on the Tier list page from the catalog, only for this list:
 *  never saved, gone when the page is left. */
export type TemporaryTierGame = {
  /** "list:<id>": never a library key. */
  key: string;
  gameId: number;
  igdbId?: number;
  name: string;
  coverUrl: string;
  tier?: GameTier;
  tierPos?: number;
};

/** Keep the slot (colour, shortcut and game placements) independent of its
 *  display name. An empty name removes that slot from the free list. */
export type TierLabels = Record<GameTier, string>;
export const DEFAULT_TIER_LABELS = Object.fromEntries(
  GAME_TIERS.map((tier) => [tier, tier]),
) as TierLabels;

/** Kept apart from the page, so hiding to the tray (which takes the page
 *  down) does not lose them; the page empties it when it is left.
 *  `borrowed`: the keys of library games a picked shelf leaves out, put on
 *  this list for now; the shelf itself is never changed (Phil,
 *  2026-12-15). */
export const useTemporaryTierGames = create<{
  games: TemporaryTierGame[];
  borrowed: string[];
  /** The free list's places by game key: a list on another basis
   *  ("Soulslikes, easiest to hardest") that never changes a game's own
   *  tier and is never saved (Phil, 2026-12-15). Null: nothing placed. */
  free: Record<string, FreeTierPlace> | null;
  freeLabels: TierLabels | null;
}>(() => ({ games: [], borrowed: [], free: null, freeLabels: null }));

export type FreeTierPlace = { tier: GameTier; tierPos?: number };

export function setFreeTierLabels(labels: TierLabels) {
  useTemporaryTierGames.setState(({ free }) => ({
    freeLabels: GAME_TIERS.every((tier) => labels[tier] === tier)
      ? null
      : labels,
    // Include games outside the current shelf so no placement can point
    // at a removed row when the player switches shelves.
    free: free
      ? Object.fromEntries(
          Object.entries(free).filter(([, place]) => labels[place.tier]),
        )
      : null,
  }));
}
