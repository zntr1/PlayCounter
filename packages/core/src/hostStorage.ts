/* The browser's own storage, for the few small marks read outside the saved
   data. The iPhone app's engine has none: there every mark is unset. */

type HostStorage = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
};

/** Null without storage. Throws where the browser refuses access. */
export function hostStorage(): HostStorage | null {
  return (
    (globalThis as { localStorage?: HostStorage | null }).localStorage ?? null
  );
}
