import type { LeftOut } from "@playcounter/core/account/changes";
import { parseToolTimeKey } from "@playcounter/core/account/records";
import { OWN_TIER_LIST_KIND } from "@playcounter/core/ownTierList";

/* What a record the account cannot store (changes.ts, sendable) is called
   for the player: Settings says which entry stays on this PC, in words the
   player knows. The record's own name (its kind and key) is nothing a
   player has ever seen; that one goes to the log (runtime.ts). */

/** The parts of the app's state that hold names a player knows. */
export type NamesKnown = {
  recentSessions: readonly { id: number; gameName?: string | null }[];
  gameMetadata: ReadonlyMap<string, { name: string }>;
  libraryImports: ReadonlyMap<string, GameOf>;
  playcounterLibrary: ReadonlyMap<string, GameOf>;
  personalShelves: readonly { id: string; name: string }[];
  tierLists: readonly { id: string; name: string }[];
  emulatorMappings: ReadonlyMap<string, { gameName?: string }>;
};
type GameOf = { name: string; source: string; gameId: number };

/** The kinds that are kept under a game's key (`source:id`): what the
 *  player wrote or picked for the game, and the game's own name and cover. */
const OF_A_GAME: ReadonlySet<string> = new Set([
  "journal",
  "adjustment",
  "cover",
  "banner",
  "game",
]);

/**
 * The game, the shelf or the file an entry belongs to. Null for an entry a
 * player knows by no name (a list the app keeps, a setting), and for one
 * this PC cannot name.
 */
export function leftOutName(
  { kind, key }: Pick<LeftOut, "kind" | "key">,
  known: NamesKnown,
): string | null {
  if (kind === "session") {
    const session = known.recentSessions.find(
      (candidate) => String(candidate.id) === key,
    );
    return session?.gameName || null;
  }
  if (OF_A_GAME.has(kind)) return gameName(key, known);
  if (kind === "import") return known.libraryImports.get(key)?.name ?? null;
  if (kind === "library") {
    return known.playcounterLibrary.get(key)?.name ?? null;
  }
  if (kind === "shelf") {
    return (
      known.personalShelves.find((shelf) => shelf.id === key)?.name ?? null
    );
  }
  if (kind === OWN_TIER_LIST_KIND) {
    return known.tierLists.find((list) => list.id === key)?.name ?? null;
  }
  if (kind === "emulator-game") {
    return known.emulatorMappings.get(key)?.gameName || null;
  }
  // A file is known by its name: the key, and for a file the player said is
  // no game the part before the game it was offered for.
  if (kind === "file") return key;
  if (kind === "rejected-file") return key.split("|")[0] || null;
  if (kind === "tool-time") return parseToolTimeKey(key)?.exeKey ?? null;
  return null;
}

/** A game's name by its key: looked up, imported from a launcher, or added
 *  by hand. */
function gameName(key: string, known: NamesKnown) {
  const named = known.gameMetadata.get(key)?.name;
  if (named) return named;
  for (const games of [known.libraryImports, known.playcounterLibrary]) {
    for (const game of games.values()) {
      if (`${game.source}:${game.gameId}` === key) return game.name;
    }
  }
  return null;
}
