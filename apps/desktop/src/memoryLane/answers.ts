import type { DiscoverGame } from "@playcounter/shared";
import { addGameWithoutFile } from "../library/manualAdd";
import { useAppStore, type GameMetadata } from "../store";
import {
  linkServerKnownFiles,
  persist,
  setGamePlaytime,
  untrackGame,
} from "../tracker";

/* What a Memory lane answer writes (docs/nostalgia-discover-plan.md). */

/** Played: into My Games without a file, like Add game. When the server
 *  knows the game's file, it is linked, so Play works right away. */
export function answerPlayed(game: DiscoverGame) {
  // The server's games are IGDB's (parseLibraryGameMetadata checked).
  addGameWithoutFile(game as GameMetadata);
  void linkServerKnownFiles(game);
}

/** Undo of Played: out of My Games again, hours included. */
export function takeBackPlayed(game: DiscoverGame) {
  setFoundHours(game, null);
  untrackGame(game.id, game.source, false);
}

/** Not played: remembered on this PC only, so the game never shows again. */
export function answerNotPlayed(game: DiscoverGame) {
  if (game.igdbId === undefined) return;
  useAppStore.getState().setMemoryLaneNotPlayed(game.igdbId, true);
  persist();
}

export function takeBackNotPlayed(game: DiscoverGame) {
  if (game.igdbId === undefined) return;
  useAppStore.getState().setMemoryLaneNotPlayed(game.igdbId, false);
  persist();
}

/** The hours given at the end count toward the game's total, like "Set
 *  total": no session in My History. Null takes them away again. */
export function setFoundHours(game: DiscoverGame, hours: number | null) {
  setGamePlaytime({
    gameId: game.id,
    igdbId: game.igdbId,
    gameName: game.name,
    coverUrl: game.coverUrl,
    source: game.source,
    exeName: "",
    targetSeconds: Math.max(0, hours ?? 0) * 3600,
  });
  persist();
}
