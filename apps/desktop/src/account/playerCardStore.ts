import { create } from "zustand";
import type { PlayerCardData } from "@playcounter/core/account/playerCard";

/* The card My Games last built, for everything that shows it. */

export const usePlayerCard = create<{ card: PlayerCardData | null }>(() => ({
  card: null,
}));

export function publishPlayerCard(card: PlayerCardData) {
  const current = usePlayerCard.getState().card;
  if (current && JSON.stringify(current) === JSON.stringify(card)) return;
  usePlayerCard.setState({ card });
}
