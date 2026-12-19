import { LruCache } from "../lruCache";

/** Share one native read per path. Remember failures while the path is hot,
 * but never keep settled IPC promises. Count strings at two bytes per unit. */
export function createExeCache<T>(
  read: (path: string) => Promise<T>,
  maxEntries: number,
  maxBytes: number,
  characters: (value: T) => number,
) {
  const resolved = new LruCache<string, T | null>(
    maxEntries,
    maxBytes,
    (key, value) => 2 * (key.length + (value === null ? 0 : characters(value))),
  );
  const pending = new Map<string, Promise<T | null>>();

  function load(path: string) {
    const key = path.toLowerCase();
    const cached = resolved.get(key);
    if (cached !== undefined) return Promise.resolve(cached);
    const running = pending.get(key);
    if (running) return running;
    // A stalled native reader must not accumulate unlimited IPC calls. Let
    // the next visit retry overflow paths instead of caching a failure.
    if (pending.size >= maxEntries) return Promise.resolve(null);
    const request = read(path)
      .catch(() => null)
      .then((value) => {
        resolved.set(key, value ?? null);
        return value ?? null;
      })
      .finally(() => pending.delete(key));
    pending.set(key, request);
    return request;
  }

  return {
    load,
    peek: (path: string) => resolved.get(path.toLowerCase()) ?? null,
  };
}
