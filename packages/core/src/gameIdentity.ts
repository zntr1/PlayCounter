import type { GameSource } from "@playcounter/shared";
import type {
  ExeCacheEntry,
  GameIdentityRef,
  GameIdentityResolver,
  GameMetadata,
  ReadExeCache,
} from "./gameTypes";
import type { LibraryImportEntry } from "./library/types";
import {
  journalKeysByGame,
  readJournal,
  type GameJournal,
  type JournalKeysByGame,
} from "./personalLibrary";

/* Which entries are the same game. */

/** The maps a game's identity is read from. */
export type IdentityState = ReadExeCache & {
  gameMetadata: ReadonlyMap<string, GameMetadata>;
  libraryImports: ReadonlyMap<string, LibraryImportEntry>;
};

export function canSwitchApprovedSuggestionToCommunity(value: {
  source?: GameSource | null;
  communitySuggestionId?: number;
  communitySuggestionVerified?: boolean;
}) {
  return (
    value.source === "custom" &&
    value.communitySuggestionId !== undefined &&
    value.communitySuggestionVerified === true
  );
}

/**
 * Who matched a file to its game: IGDB, the community, or the user himself
 * ("custom"). Not where the game's name and cover come from (`source`): the
 * file of an IGDB game can be known to the community only, and the card's
 * badge, Report and Convert all ask about the file.
 */
export function fileMatchSource(link: {
  source?: GameSource | null;
  identifierSource?: GameSource | null;
}): GameSource | undefined {
  return link.identifierSource ?? link.source ?? undefined;
}

export function gameMetadataKey(game: Pick<GameMetadata, "id" | "source">) {
  return `${game.source}:${game.id}`;
}

// Every card in My Games asks for its journal with the same three maps, and
// building the index reads all of them: one index per set of maps. The store
// replaces a map when it changes, so the same map means the same contents.
let lastPersonalIdentity:
  | {
      gameMetadata: ReadonlyMap<string, GameMetadata>;
      exeCache: ReadExeCache["exeCache"];
      libraryImports: ReadonlyMap<string, LibraryImportEntry>;
      identity: (game: GameIdentityRef) => string;
    }
  | undefined;

export function personalGameIdentity(state: IdentityState) {
  if (
    lastPersonalIdentity?.gameMetadata === state.gameMetadata &&
    lastPersonalIdentity.exeCache === state.exeCache &&
    lastPersonalIdentity.libraryImports === state.libraryImports
  )
    return lastPersonalIdentity.identity;
  const resolver = createGameIdentityResolver(
    state.gameMetadata,
    state.exeCache,
    state.libraryImports,
  );
  const identity = (game: GameIdentityRef) =>
    resolvedCanonicalGameKey(game, resolver);
  lastPersonalIdentity = {
    gameMetadata: state.gameMetadata,
    exeCache: state.exeCache,
    libraryImports: state.libraryImports,
    identity,
  };
  return identity;
}

export function getGameJournal(
  state: IdentityState & { gameJournals: Record<string, GameJournal> },
  game: GameIdentityRef,
) {
  const identity = personalGameIdentity(state);
  return readJournal(
    state.gameJournals,
    game,
    identity,
    storedJournalKeysByGame(state.gameJournals, identity),
  );
}

// Every card asks for its journal with the same journals and the same
// identity: the journals are sorted under their games once for all of them.
let lastJournalKeysByGame:
  | {
      gameJournals: Record<string, GameJournal>;
      identity: (game: GameIdentityRef) => string;
      keysByGame: JournalKeysByGame;
    }
  | undefined;

function storedJournalKeysByGame(
  gameJournals: Record<string, GameJournal>,
  identity: (game: GameIdentityRef) => string,
) {
  if (
    lastJournalKeysByGame?.gameJournals !== gameJournals ||
    lastJournalKeysByGame.identity !== identity
  ) {
    lastJournalKeysByGame = {
      gameJournals,
      identity,
      keysByGame: journalKeysByGame(gameJournals, identity),
    };
  }
  return lastJournalKeysByGame.keysByGame;
}

function normalizedIdentityText(value: string | undefined) {
  return value?.trim().toLowerCase() ?? "";
}

function identityEvidenceConflicts(
  left: { gameName?: string; coverUrl?: string },
  right: { gameName?: string; coverUrl?: string },
) {
  const leftName = normalizedIdentityText(left.gameName);
  const rightName = normalizedIdentityText(right.gameName);
  if (!leftName || !rightName || leftName === rightName) return false;

  const leftCover = normalizedIdentityText(left.coverUrl);
  const rightCover = normalizedIdentityText(right.coverUrl);
  return !leftCover || !rightCover || leftCover !== rightCover;
}

// A server-side numeric id is only safe to reuse as identity evidence while
// the local and server metadata still describe the same game. This matters in
// test environments where resetting the database can issue an old id to a
// completely different game while desktop state survives the reset.
export function gameMetadataConflictsWithRef(
  metadata: Pick<GameMetadata, "name" | "coverUrl">,
  ref: Pick<GameIdentityRef, "gameName" | "coverUrl">,
) {
  return identityEvidenceConflicts(
    { gameName: metadata.name, coverUrl: metadata.coverUrl },
    ref,
  );
}

export function canonicalGameKey(ref: GameIdentityRef) {
  return ref.igdbId !== undefined
    ? `igdb#${ref.igdbId}`
    : `${ref.source ?? "unknown"}:${ref.gameId}`;
}

export function createGameIdentityResolver(
  gameMetadata: ReadonlyMap<string, GameMetadata>,
  exeCache: ReadonlyMap<string, ExeCacheEntry>,
  libraryImports: ReadonlyMap<string, LibraryImportEntry> = new Map(),
): GameIdentityResolver {
  type IdentityEvidence = {
    igdbId?: number;
    gameName?: string;
    coverUrl?: string;
  };
  const evidenceByPair = new Map<string, IdentityEvidence[]>();
  const byPair = new Map<string, Set<number>>();
  const byId = new Map<number, Set<number>>();
  const add = (
    gameId: number | undefined,
    source: GameSource | null | undefined,
    igdbId: number | undefined,
    gameName?: string,
    coverUrl?: string,
  ) => {
    if (gameId === undefined) return;
    const pair = `${source ?? "unknown"}:${gameId}`;
    const evidence = evidenceByPair.get(pair) ?? [];
    evidence.push({ igdbId, gameName, coverUrl });
    evidenceByPair.set(pair, evidence);
    if (igdbId === undefined) return;
    const pairIds = byPair.get(pair) ?? new Set<number>();
    pairIds.add(igdbId);
    byPair.set(pair, pairIds);
    const ids = byId.get(gameId) ?? new Set<number>();
    ids.add(igdbId);
    byId.set(gameId, ids);
  };

  for (const game of gameMetadata.values()) {
    add(game.id, game.source, game.igdbId, game.name, game.coverUrl);
  }
  for (const entry of exeCache.values()) {
    if (entry.state === "matched") {
      add(
        entry.gameId,
        entry.source,
        entry.igdbId,
        entry.gameName,
        entry.coverUrl,
      );
    }
  }
  for (const entry of libraryImports.values()) {
    add(entry.gameId, entry.source, entry.igdbId, entry.name, entry.coverUrl);
  }

  const conflictedPairs = new Set<string>();
  for (const [pair, evidence] of evidenceByPair) {
    if ((byPair.get(pair)?.size ?? 0) > 1) {
      conflictedPairs.add(pair);
      continue;
    }
    if (
      evidence.some((left, index) =>
        evidence
          .slice(index + 1)
          .some((right) => identityEvidenceConflicts(left, right)),
      )
    ) {
      conflictedPairs.add(pair);
    }
  }
  const conflictedIds = new Set(
    [...conflictedPairs].map((pair) =>
      Number(pair.slice(pair.lastIndexOf(":") + 1)),
    ),
  );

  const evidenceMatchesName = (pair: string, gameName: string | undefined) => {
    const expectedName = normalizedIdentityText(gameName);
    if (!expectedName) return true;
    const knownNames = (evidenceByPair.get(pair) ?? [])
      .map((evidence) => normalizedIdentityText(evidence.gameName))
      .filter(Boolean);
    return knownNames.length === 0 || knownNames.includes(expectedName);
  };

  return (gameId, source, gameName) => {
    const pair = `${source ?? "unknown"}:${gameId}`;
    if (conflictedPairs.has(pair)) return null;
    const exact = byPair.get(pair);
    if (exact?.size === 1) {
      return evidenceMatchesName(pair, gameName) ? [...exact][0] : null;
    }
    if (exact && exact.size > 1) return null;
    if (source) return undefined;
    if (conflictedIds.has(gameId)) return null;
    const candidates = byId.get(gameId);
    if (candidates?.size !== 1) return undefined;
    if (gameName) {
      const matchingPair = [...evidenceByPair.keys()].some(
        (candidate) =>
          candidate.endsWith(`:${gameId}`) &&
          evidenceMatchesName(candidate, gameName),
      );
      if (!matchingPair) return null;
    }
    return [...candidates][0];
  };
}

export function resolvedCanonicalGameKey(
  ref: GameIdentityRef,
  resolveIgdbId?: GameIdentityResolver,
) {
  const resolvedIgdbId = resolveIgdbId?.(ref.gameId, ref.source, ref.gameName);
  return canonicalGameKey({
    ...ref,
    // null means the resolver found contradictory metadata for this local
    // pair. In that case even a previously stamped id is unsafe and the
    // source/id pair remains isolated until authoritative data repairs it.
    igdbId:
      resolvedIgdbId === null
        ? undefined
        : (ref.igdbId ?? resolvedIgdbId ?? undefined),
  });
}

export function autoDetectionKeys(
  ref: GameIdentityRef,
  resolveIgdbId?: GameIdentityResolver,
) {
  return [
    ...new Set([
      resolvedCanonicalGameKey(ref, resolveIgdbId),
      `${ref.source ?? "unknown"}:${ref.gameId}`,
    ]),
  ];
}
