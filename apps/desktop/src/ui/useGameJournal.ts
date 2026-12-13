import { useMemo } from "react";
import { useStore } from "zustand";
import type { GameJournal } from "@playcounter/core/personalLibrary";
import type { PersonalLibraryState } from "../personalLibraryStore";
import { sameData } from "@playcounter/core/sameData";
import { getGameJournal, type GameIdentityRef } from "../store";
import {
  libraryExeCacheSelector,
  usePersonalLibraryApi,
} from "./PersonalLibraryContext";

/** A game's journal. Every card shows one, so what reads it is drawn again
 *  only when this game's journal says something else: not for another
 *  game's favorite, status or note, and not when details or launcher imports
 *  arrive that leave this game as it was. */
export function useGameJournal(game: GameIdentityRef) {
  const api = usePersonalLibraryApi();
  const { gameId, source, igdbId, gameName, coverUrl } = game;
  const read = useMemo(() => {
    const asked = { gameId, source, igdbId, gameName, coverUrl };
    const exeCacheOf = libraryExeCacheSelector(api);
    // What the journal was last read from, and what it said.
    let last:
      | {
          gameJournals: PersonalLibraryState["gameJournals"];
          gameMetadata: PersonalLibraryState["gameMetadata"];
          exeCache: ReturnType<typeof exeCacheOf>;
          libraryImports: PersonalLibraryState["libraryImports"];
          journal: GameJournal;
        }
      | undefined;
    return (state: PersonalLibraryState) => {
      const { gameJournals, gameMetadata, libraryImports } = state;
      const exeCache = exeCacheOf(state);
      if (
        last &&
        last.gameJournals === gameJournals &&
        last.gameMetadata === gameMetadata &&
        last.exeCache === exeCache &&
        last.libraryImports === libraryImports
      ) {
        return last.journal;
      }
      const journal = getGameJournal(
        { gameJournals, gameMetadata, exeCache, libraryImports },
        asked,
      );
      last = {
        gameJournals,
        gameMetadata,
        exeCache,
        libraryImports,
        // Read anew it is a new object: the earlier one while it says the
        // same, so this game's badges stay as they are.
        journal:
          last && sameData(last.journal, journal) ? last.journal : journal,
      };
      return last.journal;
    };
  }, [api, gameId, source, igdbId, gameName, coverUrl]);
  return useStore(api, read);
}
