import type { GameLogosResponse } from "@playcounter/shared";
import { useEffect, useState } from "react";
import { requestJson } from "../requestJson";
import { useAppStore } from "../store";
import { preloadImage } from "./consolePreload";
import { LruCache } from "../lruCache";

/* Console mode's title logos (docs/console-mode-plan.md). The server keeps
   them per IGDB game; here recent URLs stay available when going back
   and forth between games. An older server
   without the route, or no connection, means no logo: the name stands in. */

// Room for 1024 logos at 256 characters per URL and 32 pending batches.
const known = new LruCache<number, string | null>(
  1024,
  512 * 1024,
  (_, url) => 2 * (url?.length ?? 0),
);
const MAX_BATCHES = 32;
const asking = new Map<number, AbortController>();
const batches = new Set<AbortController>();
const listeners = new Set<() => void>();
let cacheEndpoint: string | undefined;

function endpoint() {
  return useAppStore.getState().settings.apiEndpoint;
}

/** Asks the server for the logos of these games that are not known yet. */
export function loadConsoleLogos(igdbIds: readonly (number | undefined)[]) {
  const api = endpoint();
  if (cacheEndpoint !== api) {
    clearConsoleLogos();
    cacheEndpoint = api;
  }
  // Moving one game at a time often requests just one logo per batch.
  if (batches.size >= MAX_BATCHES) return;
  const wanted = [
    ...new Set(
      igdbIds.filter(
        (id): id is number =>
          id !== undefined &&
          id > 0 &&
          known.get(id) === undefined &&
          !asking.has(id),
      ),
    ),
  ].slice(0, 12);
  if (wanted.length === 0) return;
  const batch = new AbortController();
  batches.add(batch);
  for (const id of wanted) asking.set(id, batch);
  void requestJson<GameLogosResponse>(
    `${api}/api/games/logos?igdbIds=${wanted.join(",")}`,
    { rateLimitScope: "endpoint", signal: batch.signal },
  )
    .then((body) => {
      for (const logo of body.logos ?? []) {
        if (asking.get(logo.igdbId) !== batch) continue;
        known.set(logo.igdbId, logo.url);
        preloadImage(logo.url);
      }
    })
    .catch(() => {
      // Asked again on the next visit; until then the name stands in.
    })
    .finally(() => {
      if (!batches.delete(batch)) return;
      for (const id of wanted) asking.delete(id);
      listeners.forEach((listener) => listener());
    });
}

/** The game's logo, or null while unknown or when it has none. */
export function useConsoleLogo(igdbId: number | undefined) {
  const [, rerender] = useState(0);
  useEffect(() => {
    const listener = () => rerender((value) => value + 1);
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);
  return igdbId && cacheEndpoint === endpoint()
    ? (known.get(igdbId) ?? null)
    : null;
}

/** Forget previous API results, including requests that may finish later. */
export function clearConsoleLogos() {
  for (const batch of batches) batch.abort();
  batches.clear();
  known.clear();
  asking.clear();
}
