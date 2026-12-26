import { subscribeFailedRequests } from "./rateLimitedFetch";

const FIRST_CHECK_MS = 1_000;
/** While the server answers. */
const ONLINE_CHECK_MS = 10 * 60_000;
/** While it doesn't, and the least time between two checks. */
const OFFLINE_CHECK_MS = 60_000;

/**
 * Plans when the app asks whether the server is there. While it is, that is
 * rare: a request that fails, or a lost connection, asks right away, so an
 * outage shows as soon as the app needs the server.
 */
export function startBackendHealthChecks(
  check: () => Promise<void>,
  isOnline: () => boolean,
): () => void {
  let stopped = false;
  let running = false;
  let doubt = false;
  let lastAt = -Infinity;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function plan(ms: number) {
    clearTimeout(timer);
    timer = setTimeout(() => void run(), ms);
  }

  async function run() {
    running = true;
    doubt = false;
    lastAt = Date.now();
    try {
      await check();
    } finally {
      running = false;
      if (!stopped)
        plan(doubt || !isOnline() ? OFFLINE_CHECK_MS : ONLINE_CHECK_MS);
    }
  }

  /** Something suggests that the server is gone. */
  function askSoon() {
    if (running) doubt = true;
    else plan(Math.max(0, lastAt + OFFLINE_CHECK_MS - Date.now()));
  }

  const unsubscribe = subscribeFailedRequests(askSoon);
  const inBrowser = typeof document !== "undefined";
  if (inBrowser) window.addEventListener("offline", askSoon);
  plan(FIRST_CHECK_MS);
  return () => {
    stopped = true;
    clearTimeout(timer);
    unsubscribe();
    if (inBrowser) window.removeEventListener("offline", askSoon);
  };
}
