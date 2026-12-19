import type { ExeCacheEntry, FolderRuntime } from "@playcounter/core/gameTypes";
import { genericExeFolder } from "@playcounter/core/library/genericExeLinks";
import { normalizeWindowsDir } from "@playcounter/core/library/scopedLinks";

export function runtimeSeconds(
  entry: Pick<FolderRuntime, "runningSince" | "trackedSeconds">,
  now: number,
) {
  const since = entry.runningSince ? Date.parse(entry.runningSince) : NaN;
  return (
    (entry.trackedSeconds ?? 0) +
    (Number.isFinite(since) ? Math.max(0, now - since) / 1000 : 0)
  );
}

/** One stretch per path even when multiple PIDs run the same copy. Closing
 * one stretch never transfers it to the next folder seen for this name. */
export function updateFolderRuntime(
  entry: ExeCacheEntry,
  paths: readonly string[],
  now: number,
  checkpointMs: number,
): ExeCacheEntry {
  const running = new Map<string, string>();
  for (const exePath of paths) {
    if (!genericExeFolder({ exeName: entry.exeName, exePath })) continue;
    const key = normalizeWindowsDir(exePath);
    if (key) running.set(key, exePath);
  }

  const nowIso = new Date(now).toISOString();
  let changed = false;
  const folderRuntime = (entry.folderRuntime ?? []).map((copy) => {
    const active = running.delete(normalizeWindowsDir(copy.exePath) ?? "");
    if (copy.runningSince) {
      if (active && now - Date.parse(copy.runningSince) < checkpointMs)
        return copy;
      changed = true;
      return {
        exePath: copy.exePath,
        trackedSeconds: runtimeSeconds(copy, now),
        ...(active ? { runningSince: nowIso } : {}),
      };
    }
    if (!active) return copy;
    changed = true;
    return { ...copy, runningSince: nowIso };
  });
  for (const exePath of running.values()) {
    folderRuntime.push({ exePath, runningSince: nowIso });
    changed = true;
  }
  return changed ? { ...entry, folderRuntime } : entry;
}

/** Carry the remaining folders in the one Discovered row. Name-only seconds
 * from old versions or a transfer have no evidence and are kept separate. */
export function withoutFolderRuntime(
  entry: ExeCacheEntry,
  remove: (path: string) => boolean,
): ExeCacheEntry | null {
  const remaining = entry.folderRuntime?.filter(
    (copy) => !remove(copy.exePath),
  );
  const shown =
    entry.exePath && !remove(entry.exePath)
      ? entry.exePath
      : remaining?.at(-1)?.exePath;
  if (!shown && !entry.trackedSeconds && !entry.runningSince) return null;
  return {
    ...entry,
    exePath: shown,
    folderRuntime: remaining?.length ? remaining : undefined,
  };
}

/** Discovered shows one row per name, for a specific file. Only display
 * the time that could be credited by linking that file. */
export function discoveredCopy(
  entry: ExeCacheEntry | null,
  exePath: string | null,
) {
  if (
    !entry ||
    !exePath ||
    !genericExeFolder({ exeName: entry.exeName, exePath })
  ) {
    return entry;
  }
  const key = normalizeWindowsDir(exePath);
  const copy = entry.folderRuntime?.find(
    (item) => normalizeWindowsDir(item.exePath) === key,
  );
  return {
    ...entry,
    trackedSeconds: copy?.trackedSeconds,
    runningSince: copy?.runningSince,
  };
}
