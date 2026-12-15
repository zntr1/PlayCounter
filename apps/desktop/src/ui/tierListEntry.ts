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
