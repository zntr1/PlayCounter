type Snapshot = {
  exeName: string;
  exePath: string | null;
  emulatorId?: string | null;
  commandLine?: string[] | null;
  workingDirectory?: string | null;
  windowTitle?: string | null;
  openFiles?: string[] | null;
  recentFile?: string | null;
  foregroundApp?: unknown;
  retroarch?: unknown;
  [key: string]: unknown;
};

export function toPublicSnapshots<T extends Snapshot>(snapshots: T[]): T[] {
  const publicSnapshots = snapshots.map((snapshot) => {
    const {
      commandLine: _commandLine,
      workingDirectory: _workingDirectory,
      windowTitle: _windowTitle,
      openFiles: _openFiles,
      recentFile: _recentFile,
      foregroundApp: _foregroundApp,
      retroarch: _retroarch,
      ...safe
    } = snapshot;
    return safe as T;
  });
  const seenHosts = new Set<string>();
  return publicSnapshots.filter((snapshot) => {
    if (!snapshot.emulatorId) return true;
    const key = snapshot.exeName.toLowerCase();
    if (seenHosts.has(key)) return false;
    seenHosts.add(key);
    return true;
  });
}
