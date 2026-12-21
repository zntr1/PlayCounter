import type {
  CommunitySuggestionContext,
  GameSource,
} from "@playcounter/shared";

/** Snapshot only the public identity before replacing the local file link. */
export function previousMatchForSuggestion(game: {
  source?: GameSource | null;
  gameId?: number;
  igdbId?: number;
}): CommunitySuggestionContext["previousMatch"] {
  const { source, gameId, igdbId } = game;
  if (
    (source === "community" || source === "igdb") &&
    gameId !== undefined &&
    gameId > 0
  ) {
    return { source, gameId, igdbId };
  }
  if (source === "custom" && igdbId) return { source, igdbId };
  return undefined;
}
