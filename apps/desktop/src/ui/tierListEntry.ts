import { create } from "zustand";
import type { GameTier } from "@playcounter/core/personalLibrary";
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
}>(() => ({ games: [], borrowed: [], free: null }));

export type FreeTierPlace = { tier: GameTier; tierPos?: number };
