import {
  prioritizePcSearchResults,
  type GameMetadataResponse,
  type LibraryKnownExecutable,
  type LibraryReverseResolveRequest,
  type LibraryReverseResolveResponse,
} from "@playcounter/shared";
import { isSearchableGameQuery } from "../communityMetadataSearch";
import { responseError } from "../rateLimitedFetch";
import type { GameMetadata } from "../store";
import { requestLibraryJson, type RateLimitWaitListener } from "./request";
import { getT } from "../i18n";

const t = getT("import");

export function librarySearchQuery(title: string): string {
  return title.replace(/[®™℠]/gu, "").replace(/\s+/gu, " ").trim();
}

export async function searchLibraryGames(
  apiEndpoint: string,
  rawQuery: string,
  options: {
    signal?: AbortSignal;
    mainGamesAndRemastersOnly: boolean;
    onRateLimitWait?: RateLimitWaitListener;
  },
): Promise<GameMetadata[]> {
  const { signal, mainGamesAndRemastersOnly } = options;
  const query = librarySearchQuery(rawQuery);
  if (!isSearchableGameQuery(query)) return [];
  const endpoint = apiEndpoint.replace(/\/+$/, "");
  const response = await requestLibraryJson<unknown>(
    `${endpoint}/api/games/search?query=${encodeURIComponent(query)}&mainGamesAndRemastersOnly=${mainGamesAndRemastersOnly}`,
    { signal, onRateLimitWait: options.onRateLimitWait },
  );
  if (!response.ok) {
    throw responseError(
      response,
      t("Game search failed ({{status}}).", { status: response.status }),
    );
  }
  const value = response.data;
  const record = asRecord(value);
  if (!record || !Array.isArray(record.games)) {
    throw new Error(t("Could not search for games right now. Please try again."));
  }
  return prioritizePcSearchResults(
    record.games.map(parseLibraryGameMetadata),
  ) satisfies GameMetadataResponse["games"];
}
export async function reverseResolveLibraryGame(
  apiEndpoint: string,
  gameId: number,
  signal?: AbortSignal,
): Promise<{
  game: GameMetadata;
  executables: LibraryKnownExecutable[];
}> {
  const endpoint = apiEndpoint.replace(/\/+$/, "");
  const response = await requestLibraryJson<unknown>(
    `${endpoint}/api/library/reverse-resolve`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ gameId } satisfies LibraryReverseResolveRequest),
      ...(signal ? { signal } : {}),
    },
  );
  if (!response.ok) {
    throw responseError(
      response,
      t("The game file lookup failed ({{status}}).", {
        status: response.status,
      }),
    );
  }
  const record = asRecord(response.data);
  if (!record || !Array.isArray(record.executables)) {
    throw new Error(t("Could not look up the game file right now. Please try again."));
  }
  return {
    game: parseLibraryGameMetadata(record.game),
    executables: record.executables.map(parseLibraryExecutable),
  } satisfies LibraryReverseResolveResponse;
}

function parseLibraryExecutable(value: unknown): LibraryKnownExecutable {
  const record = asRecord(value);
  const platform = record?.platform;
  const kind = record?.kind;
  if (
    !record ||
    !isLibraryPlatform(platform) ||
    !isLibraryIdentifierKind(kind) ||
    typeof record.value !== "string" ||
    !record.value.trim() ||
    (record.provenance !== "igdb" && record.provenance !== "community") ||
    typeof record.verified !== "boolean" ||
    (record.ambiguous !== undefined && typeof record.ambiguous !== "boolean")
  ) {
    throw new Error(t("Could not look up the game file right now. Please try again."));
  }
  return {
    platform,
    kind,
    value: record.value,
    provenance: record.provenance,
    verified: record.verified,
    ...(typeof record.ambiguous === "boolean"
      ? { ambiguous: record.ambiguous }
      : {}),
  };
}

function isLibraryPlatform(
  value: unknown,
): value is LibraryKnownExecutable["platform"] {
  return value === "windows" || value === "macos" || value === "linux";
}

function isLibraryIdentifierKind(
  value: unknown,
): value is LibraryKnownExecutable["kind"] {
  return (
    value === "exe" ||
    value === "bundle_id" ||
    value === "app_bundle" ||
    value === "process_name" ||
    value === "steam_app_id" ||
    value === "executable_path" ||
    value === "executable_name" ||
    value === "desktop_id" ||
    value === "wine_exe"
  );
}

export function parseLibraryGameMetadata(value: unknown): GameMetadata {
  const record = asRecord(value);
  if (
    !record ||
    typeof record.id !== "number" ||
    !Number.isInteger(record.id) ||
    record.id <= 0 ||
    typeof record.igdbId !== "number" ||
    !Number.isInteger(record.igdbId) ||
    record.igdbId <= 0 ||
    typeof record.name !== "string" ||
    !record.name.trim() ||
    typeof record.coverUrl !== "string" ||
    (record.releaseYear !== undefined &&
      (typeof record.releaseYear !== "number" ||
        !Number.isInteger(record.releaseYear) ||
        record.releaseYear <= 0)) ||
    (record.source !== "igdb" && record.source !== "community")
  ) {
    throw new Error(t("Could not look up game details right now. Please try again."));
  }
  const platforms = parsePlatforms(record.platforms);
  return {
    id: record.id,
    igdbId: record.igdbId,
    name: record.name,
    ...(typeof record.matchedLocalizedName === "string" &&
    record.matchedLocalizedName.trim()
      ? { matchedLocalizedName: record.matchedLocalizedName }
      : {}),
    coverUrl: record.coverUrl,
    ...(typeof record.releaseYear === "number"
      ? { releaseYear: record.releaseYear }
      : {}),
    ...(platforms ? { platforms } : {}),
    source: record.source,
  };
}

function parsePlatforms(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const platforms = value
    .filter((entry): entry is string => typeof entry === "string")
    .map((entry) => entry.trim())
    .filter(Boolean);
  return platforms.length > 0 ? platforms : undefined;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object"
    ? (value as Record<string, unknown>)
    : null;
}
