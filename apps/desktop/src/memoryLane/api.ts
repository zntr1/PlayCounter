import type { DiscoverGame, DiscoverGamesResponse } from "@playcounter/shared";
import { parseLibraryGameMetadata } from "../library/gameLookup";
import { requestLibraryJson } from "../library/request";
import { responseError } from "../rateLimitedFetch";
import { getT } from "../i18n";
import { platformPageUrl, type LanePick } from "./deck";

const t = getT("memoryLane");

/* The server's Memory lane answers (docs/nostalgia-discover-plan.md). */

function parseGames(value: unknown): DiscoverGamesResponse {
  const record =
    typeof value === "object" && value !== null
      ? (value as Record<string, unknown>)
      : null;
  if (!record || !Array.isArray(record.games))
    throw new Error(t("The games couldn't be loaded."));
  const games: DiscoverGame[] = [];
  for (const entry of record.games) {
    try {
      const game: DiscoverGame = parseLibraryGameMetadata(entry);
      const extra = entry as Record<string, unknown>;
      if (isReason(extra.reason)) game.reason = extra.reason;
      const shots = Array.isArray(extra.screenshotUrls)
        ? extra.screenshotUrls.filter(
            (url): url is string =>
              typeof url === "string" && url.startsWith("https://"),
          )
        : [];
      if (shots.length) game.screenshotUrls = shots;
      const videos = Array.isArray(extra.videos)
        ? extra.videos.flatMap((video) => {
            const { name, youtubeId } = (video ?? {}) as Record<
              string,
              unknown
            >;
            return typeof youtubeId === "string" &&
              /^[\w-]{6,20}$/.test(youtubeId)
              ? [{ name: typeof name === "string" ? name : "", youtubeId }]
              : [];
          })
        : [];
      if (videos.length) game.videos = videos;
      games.push(game);
    } catch {
      // One bad game is left out; the round goes on with the others.
    }
  }
  const nextOffset =
    typeof record.nextOffset === "number" && record.nextOffset > 0
      ? record.nextOffset
      : null;
  return { games, nextOffset };
}

function isReason(value: unknown): value is DiscoverGame["reason"] {
  if (typeof value !== "object" || value === null) return false;
  const reason = value as Record<string, unknown>;
  return (
    (reason.kind === "series" && typeof reason.name === "string") ||
    (reason.kind === "similar" && typeof reason.to === "string")
  );
}

async function getGames(url: string, signal?: AbortSignal) {
  const response = await requestLibraryJson<unknown>(url, { signal });
  if (!response.ok)
    throw responseError(response, t("The games couldn't be loaded."));
  return parseGames(response.data);
}

export function fetchPlatformPage(
  apiEndpoint: string,
  pick: LanePick,
  offset: number,
  signal?: AbortSignal,
) {
  return getGames(platformPageUrl(apiEndpoint, { ...pick, offset }), signal);
}

/** Games in the series of the given library games, and games like them. One
 *  answer, no pages. */
export function fetchRelatedGames(
  apiEndpoint: string,
  igdbIds: number[],
  signal?: AbortSignal,
) {
  const ids = igdbIds.slice(0, 100).join(",");
  return getGames(
    `${apiEndpoint.replace(/\/+$/, "")}/api/discover/related?igdbIds=${ids}`,
    signal,
  );
}
