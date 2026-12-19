import { rateLimitedFetch, responseError } from "./rateLimitedFetch";
import type { GameDetails, GameDetailsResponse } from "@playcounter/shared";
import { useEffect, useState } from "react";
import { isOfflineStatus, useAppStore } from "./store";
import { LruCache } from "./lruCache";

/* IGDB details for the game details view ─────────────────────────────────────
   Descriptions, genres and companies are decoration: nice to have
   open in front of you, worthless to keep. So they are fetched on demand and
   cached in memory only - never persisted, because the WebView storage budget
   is already spent on sessions and matches (see sessionPersistence.ts).

   One shared promise per game while loading. Recent results stay usable
   offline, including games the server knows nothing about.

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

// Five full banner batches with room for ~8K UTF-16 characters per game
// (summary, companies, platform names and multiple artwork URLs).
type CachedGame = { details: GameDetails | null; token: symbol };
const cache = new LruCache<number, CachedGame>(
  512,
  8 * 1024 * 1024,
  (_, game) => JSON.stringify(game.details).length * 2,
);
const MAX_PENDING = 10 * MAX_PER_REQUEST;
let cacheEndpoint: string | undefined;
/** Who shows a game's details, to get them again when its times came. */
const watchers = new Map<number, Set<(details: GameDetails) => void>>();

type Waiting = {
  promise: Promise<GameDetails | null>;
  asks: number;
  /** How often this game was asked for again for its time to beat. */
  timesAsks: number;
  resolve: (details: GameDetails | null) => void;
  reject: (error: unknown) => void;
};
const pending = new Map<number, Waiting>();
const waiting = new Set<number>();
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
      if (!waiting.size) break; // Cleared during the rate-limit gap.
      const batch = [...waiting]
        .slice(0, MAX_PER_REQUEST)
        .map((id) => [id, pending.get(id)!] as const);
      for (const [igdbId] of batch) waiting.delete(igdbId);
      lastRequestAt = Date.now();
      try {
        const body = await requestGameDetails(
          batch.map(([igdbId]) => igdbId),
          cacheEndpoint!,
        );
        const found = new Map(
          (body.details ?? []).map((entry) => [entry.igdbId, entry]),
        );
        const later = new Set(body.later ?? []);
        const timesLater = new Set(body.timesLater ?? []);
        for (const [igdbId, entry] of batch) {
          // A reset may already have queued the same id on another endpoint.
          if (pending.get(igdbId) !== entry) continue;
          const details = found.get(igdbId);
          if (!details && later.has(igdbId) && ++entry.asks < MAX_ASKS) {
            waiting.add(igdbId);
            continue;
          }
          pending.delete(igdbId);
          entry.resolve(details ?? null);
          // A missing refresh leaves the existing banner intact.
          if (!details && entry.timesAsks) continue;
          const token = Symbol();
          cache.set(igdbId, { details: details ?? null, token });
          if (!details) continue;
          if (timesLater.has(igdbId) && entry.timesAsks < TIMES_ASKS)
            askForTimes(igdbId, token, entry.timesAsks + 1);
          if (entry.timesAsks)
            for (const watcher of watchers.get(igdbId) ?? []) watcher(details);
        }
      } catch (error) {
        for (const [id, entry] of batch) {
          if (pending.get(id) !== entry) continue;
          pending.delete(id);
          waiting.delete(id);
          entry.reject(error);
        }
      }
    }
  } finally {
    draining = false;
  }
}

/** Asks for a game again a little later, for the time to beat the server
 *  was still looking up. Its new details replace the cached ones and go to
 *  whoever shows the game. */
function askForTimes(igdbId: number, token: symbol, timesAsks: number) {
  window.setTimeout(() => {
    // The timer holds no payload and cannot refresh a replacement entry.
    if (cache.peek(igdbId)?.token !== token) return;
    void enqueue(igdbId, timesAsks).catch(() => {});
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
  if (cacheEndpoint !== endpoint) {
    clearGameDetailsCache();
    cacheEndpoint = endpoint;
  }
  const cached = cache.get(igdbId);
  return cached ? Promise.resolve(cached.details) : enqueue(igdbId, 0);
}

function enqueue(igdbId: number, timesAsks: number) {
  const running = pending.get(igdbId);
  if (running) return running.promise;
  // Don't queue a whole library behind a stalled server. A later visit
  // retries excess requests without a cached negative answer.
  if (pending.size >= MAX_PENDING) return Promise.resolve(null);
  let resolve!: Waiting["resolve"];
  let reject!: Waiting["reject"];
  const promise = new Promise<GameDetails | null>((ok, fail) => {
    resolve = ok;
    reject = fail;
  });
  pending.set(igdbId, { promise, asks: 0, timesAsks, resolve, reject });
  waiting.add(igdbId);
  void drain();
  return promise;
}

/** Forgets everything cached. Used when the API endpoint changes. */
export function clearGameDetailsCache() {
  for (const entry of pending.values()) entry.resolve(null);
  pending.clear();
  waiting.clear();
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
    if (
      offline &&
      (endpoint !== cacheEndpoint ||
        (!cache.peek(igdbId) && !pending.has(igdbId)))
    ) {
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
