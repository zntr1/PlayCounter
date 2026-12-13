import { requestLibraryJson, type RateLimitWaitListener } from "./request";
import { responseError } from "../rateLimitedFetch";
import type {
  LibraryProviderId,
  LibraryResolveRequest,
  LibraryResolveResponse,
} from "@playcounter/shared";
import type {
  ResolvedLibraryGame,
  ScannedLibraryGame,
} from "@playcounter/core/library/types";
import { getT } from "../i18n";
import { importProfile } from "@playcounter/core/library/importProfiles";
import { isBuiltinImportProvider } from "@playcounter/core/library/importProviders";

const t = getT("import");

const BATCH_SIZE = 100;

export type LibraryResolveOutcome =
  | { capability: "supported"; games: ResolvedLibraryGame[] }
  | { capability: "unsupported"; games: [] };

export async function resolveLibraryGames(
  apiEndpoint: string,
  provider: LibraryProviderId,
  games: readonly ScannedLibraryGame[],
  signal?: AbortSignal,
  onRateLimitWait?: RateLimitWaitListener,
): Promise<LibraryResolveOutcome> {
  // The server can't know these IDs: every game is found by its name.
  if (
    isBuiltinImportProvider(provider) &&
    !importProfile(provider).serverLookup
  )
    return { capability: "supported", games: [] };
  const resolved: ResolvedLibraryGame[] = [];
  const offsets =
    games.length === 0
      ? [0]
      : Array.from(
          { length: Math.ceil(games.length / BATCH_SIZE) },
          (_, index) => index * BATCH_SIZE,
        );
  for (const offset of offsets) {
    signal?.throwIfAborted();
    const items: LibraryResolveRequest["items"] = games
      .slice(offset, offset + BATCH_SIZE)
      .map((game) => ({
        key: `${provider}:${game.externalId}`,
        provider,
        externalId: game.externalId,
        // IGDB indexes Epic offers, not app names; the title is the lookup.
        ...(provider === "epic" && game.name ? { title: game.name } : {}),
      }));
    const response = await requestLibraryJson<LibraryResolveResponse>(
      libraryResolveUrl(apiEndpoint),
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ items } satisfies LibraryResolveRequest),
        ...(signal ? { signal } : {}),
        onRateLimitWait,
      },
    );
    signal?.throwIfAborted();
    // Older servers reject newer providers in their Steam-only schema.
    if (
      [404, 405, 501].includes(response.status) ||
      ((provider === "battlenet" ||
        provider === "epic" ||
        provider === "gog" ||
        provider === "playstation") &&
        response.status === 400)
    ) {
      return { capability: "unsupported", games: [] };
    }
    if (!response.ok) {
      throw responseError(
        response,
        t("Library lookup failed ({{status}}).", { status: response.status }),
      );
    }
    const body = response.data;
    signal?.throwIfAborted();
    for (const item of body.results) {
      const flagged = new Set(
        (item.flaggedIdentifiers ?? []).map((identifier) =>
          identifier.value.toLowerCase(),
        ),
      );
      resolved.push({
        key: item.key,
        status: item.status,
        game: item.game
          ? {
              id: item.game.id,
              igdbId: item.game.igdbId,
              name: item.game.name,
              coverUrl: item.game.coverUrl,
              source: item.game.source === "community" ? "community" : "igdb",
            }
          : undefined,
        executables: (item.executables ?? []).map((executable) => ({
          ...executable,
          ambiguous:
            executable.ambiguous || flagged.has(executable.value.toLowerCase()),
        })),
      });
    }
  }
  return { capability: "supported", games: resolved };
}

export function libraryResolveUrl(apiEndpoint: string) {
  return `${apiEndpoint.replace(/\/+$/, "")}/api/library/resolve`;
}
