import { create } from "zustand";

/* The profile's stage picture (docs/profile-redesign-mockups.html, A): the
   picked banner game's wide art, or the wall of the player's covers. The
   profile page sets it while it is open; the shell (App.tsx) runs it on
   behind the title bar, as it does Now Playing's art. */

export type StageArt = {
  url: string;
  /** Height of the picture's crop, in %. */
  y: number;
};

export const useProfileStageArt = create<{ art: StageArt | null }>(() => ({
  art: null,
}));

export function setProfileStageArt(art: StageArt | null) {
  const current = useProfileStageArt.getState().art;
  if (current?.url === art?.url && current?.y === art?.y) return;
  useProfileStageArt.setState({ art });
}
