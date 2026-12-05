import type { GameLogosResponse } from "@playcounter/shared";
import { useEffect, useState } from "react";
import { requestJson } from "../requestJson";
import { useAppStore } from "../store";
import { preloadImage } from "./consolePreload";

/* Console mode's title logos (docs/console-mode-plan.md). The server keeps
   them per IGDB game; here they are kept for the app's run, so going back
   and forth between games asks the server once per game. An older server
   without the route, or no connection, means no logo: the name stands in. */

const known = new Map<number, string | null>();
const asking = new Map<number, Promise<void>>();
const listeners = new Set<() => void>();

function endpoint() {
  return useAppStore.getState().settings.apiEndpoint;
}

/** Asks the server for the logos of these games that are not known yet. */
export function loadConsoleLogos(igdbIds: readonly (number | undefined)[]) {
  const wanted = [
    ...new Set(
      igdbIds.filter(
        (id): id is number =>
          id !== undefined && id > 0 && !known.has(id) && !asking.has(id),
      ),
    ),
  ].slice(0, 12);
  if (wanted.length === 0) return;
  const request = requestJson<GameLogosResponse>(
    `${endpoint()}/api/games/logos?igdbIds=${wanted.join(",")}`,
    { rateLimitScope: "endpoint" },
  )
    .then((body) => {
      for (const logo of body.logos ?? []) {
        known.set(logo.igdbId, logo.url);
        preloadImage(logo.url);
      }
    })
    .catch(() => {
      // Asked again on the next visit; until then the name stands in.
    })
    .finally(() => {
      for (const id of wanted) asking.delete(id);
      listeners.forEach((listener) => listener());
    });
  for (const id of wanted) asking.set(id, request);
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
  return igdbId ? (known.get(igdbId) ?? null) : null;
}

/** For tests. */
export function clearConsoleLogos() {
  known.clear();
  asking.clear();
}
