import { rateLimitedFetch, responseError } from "./rateLimitedFetch";
import type { GameDetails, GameDetailsResponse } from "@playcounter/shared";
import { useEffect, useState } from "react";
import { isOfflineStatus, useAppStore } from "./store";

/* IGDB details for the game details view ─────────────────────────────────────
   Descriptions, genres and companies are decoration: nice to have
   open in front of you, worthless to keep. So they are fetched on demand and
   cached in memory only - never persisted, because the WebView storage budget
   is already spent on sessions and matches (see sessionPersistence.ts).

   One promise per game id for the app's lifetime, the same shape ExeIcon.tsx
   uses for icon extraction, so opening the same card twice costs one request.

   Games wanted at about the same time (a grid of banners) go out in one
   request, one request at a time, at least a second apart: the server allows
   60 a minute, and a 429 pauses every request of the app. The server asks
   IGDB for a few unknown games per request and names the rest `later`;
   those are asked for again in the next request. */

const REQUEST_TIMEOUT_MS = 15_000;
/** The server's limit of games in one request. */
const MAX_PER_REQUEST = 100;
/** How long a request waits for others to join it. */
const GATHER_MS = 50;
/** From the start of one request to the next. */
const REQUEST_GAP_MS = 1_000;
/** A game the server keeps naming `later` is given up after this many
 *  requests; it always brings a few per request, so this is never reached
 *  by a working server. */
const MAX_ASKS = 100;

/** The server answers without waiting long for a game's time to beat and
 *  names it in `timesLater`; such a game is asked for again this much later,
 *  up to TIMES_ASKS times (IGDB's own lookup gives up after 10 s). */
const TIMES_GAP_MS = 4_000;
const TIMES_ASKS = 3;

const cache = new Map<number, Promise<GameDetails | null>>();
/** Who shows a game's details, to get them again when its times came. */
const watchers = new Map<number, Set<(details: GameDetails) => void>>();

type Waiting = {
  endpoint: string;
  asks: number;
  /** How often this game was asked for again for its time to beat. */
  timesAsks: number;
  resolve: (details: GameDetails | null) => void;
  reject: (error: unknown) => void;
};
const waiting = new Map<number, Waiting>();
let draining = false;
let lastRequestAt = Number.NEGATIVE_INFINITY;

const sleep = (ms: number) =>
  new Promise<void>((resolve) => window.setTimeout(resolve, ms));

export type GameDetailsState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "ready"; details: GameDetails }
  | { status: "empty" }
  | { status: "offline" }
  | { status: "error" };

async function requestGameDetails(
  igdbIds: number[],
  endpoint: string,
): Promise<GameDetailsResponse> {
  const controller = new AbortController();
  const timeout = window.setTimeout(
    () => controller.abort(),
    REQUEST_TIMEOUT_MS,
  );
  try {
    const response = await rateLimitedFetch(
      `${endpoint}/api/games/details?igdbIds=${igdbIds.join(",")}`,
      { signal: controller.signal },
    );
    if (!response.ok) {
      throw responseError(response);
    }
    // An API released before this endpoint answers 404, which throws above; an
    // API that knows the route but not the game answers with an empty list.
    return (await response.json()) as GameDetailsResponse;
  } finally {
    window.clearTimeout(timeout);
  }
}

/** Asks for the waiting games, one request at a time, until none waits. */
async function drain() {
  if (draining) return;
  draining = true;
  try {
    await sleep(GATHER_MS);
    while (waiting.size > 0) {
      const gap = lastRequestAt + REQUEST_GAP_MS - Date.now();
      if (gap > 0) await sleep(gap);
      const endpoint = waiting.values().next().value!.endpoint;
      const batch = [...waiting]
        .filter(([, entry]) => entry.endpoint === endpoint)
        .slice(0, MAX_PER_REQUEST);
      for (const [igdbId] of batch) waiting.delete(igdbId);
      lastRequestAt = Date.now();
      try {
        const body = await requestGameDetails(
          batch.map(([igdbId]) => igdbId),
          endpoint,
        );
        const found = new Map(
          (body.details ?? []).map((entry) => [entry.igdbId, entry]),
        );
        const later = new Set(body.later ?? []);
        const timesLater = new Set(body.timesLater ?? []);
        for (const [igdbId, entry] of batch) {
          const details = found.get(igdbId);
          if (details) {
            entry.resolve(details);
            if (timesLater.has(igdbId) && entry.timesAsks < TIMES_ASKS)
              askForTimes(igdbId, entry.endpoint, entry.timesAsks + 1);
          } else if (later.has(igdbId) && entry.asks + 1 < MAX_ASKS)
            waiting.set(igdbId, { ...entry, asks: entry.asks + 1 });
          else entry.resolve(null);
        }
      } catch (error) {
        for (const [, entry] of batch) entry.reject(error);
      }
    }
  } finally {
    draining = false;
  }
}

/** Asks for a game again a little later, for the time to beat the server
 *  was still looking up. Its new details replace the cached ones and go to
 *  whoever shows the game. */
function askForTimes(igdbId: number, endpoint: string, timesAsks: number) {
  window.setTimeout(() => {
    // Forgotten meanwhile (another API), or asked for already.
    if (!cache.has(igdbId) || waiting.has(igdbId)) return;
    waiting.set(igdbId, {
      endpoint,
      asks: 0,
      timesAsks,
      resolve: (details) => {
        if (!details || !cache.has(igdbId)) return;
        cache.set(igdbId, Promise.resolve(details));
        for (const watcher of watchers.get(igdbId) ?? []) watcher(details);
      },
      // The details already shown stay; nothing to tell.
      reject: () => {},
    });
    void drain();
  }, TIMES_GAP_MS);
}

/** Calls `watcher` with a game's details whenever newer ones arrive (its
 *  time to beat came later). Returns the function that stops it. */
export function watchGameDetails(
  igdbId: number,
  watcher: (details: GameDetails) => void,
) {
  const set = watchers.get(igdbId) ?? new Set();
  set.add(watcher);
  watchers.set(igdbId, set);
  return () => {
    set.delete(watcher);
    if (set.size === 0) watchers.delete(igdbId);
  };
}

export function loadGameDetails(igdbId: number, endpoint: string) {
  let pending = cache.get(igdbId);
  if (!pending) {
    pending = new Promise<GameDetails | null>((resolve, reject) => {
      waiting.set(igdbId, { endpoint, asks: 0, timesAsks: 0, resolve, reject });
      void drain();
    }).catch((error) => {
      // A failure must not be cached as "this game has no details" - drop the
      // entry so reopening the card tries again.
      cache.delete(igdbId);
      throw error;
    });
    cache.set(igdbId, pending);
  }
  return pending;
}

/** Forgets everything cached. Used when the API endpoint changes. */
export function clearGameDetailsCache() {
  cache.clear();
}

/**
 * Details for one game, or a state explaining why there are none. Addressed by
 * IGDB id so a cache built against another deployment still resolves; pass
 * undefined for a game with no IGDB identity and nothing is requested.
 */
export function useGameDetails(igdbId: number | undefined): GameDetailsState {
  const endpoint = useAppStore((state) => state.settings.apiEndpoint);
  const offline = useAppStore((state) =>
    isOfflineStatus(state.backendHealth.status),
  );
  const [state, setState] = useState<GameDetailsState>({ status: "idle" });

  useEffect(() => {
    if (!igdbId || igdbId <= 0) {
      setState({ status: "empty" });
      return;
    }
    // A cached answer stays usable offline; only a cold read has to give up.
    if (offline && !cache.has(igdbId)) {
      setState({ status: "offline" });
      return;
    }

    let cancelled = false;
    setState({ status: "loading" });
    loadGameDetails(igdbId, endpoint)
      .then((details) => {
        if (cancelled) return;
        setState(details ? { status: "ready", details } : { status: "empty" });
      })
      .catch(() => {
        if (!cancelled) setState({ status: "error" });
      });
    // The time to beat may come a little later (askForTimes).
    const stop = watchGameDetails(igdbId, (details) => {
      if (!cancelled) setState({ status: "ready", details });
    });
    return () => {
      cancelled = true;
      stop();
    };
  }, [endpoint, igdbId, offline]);

  return state;
}
