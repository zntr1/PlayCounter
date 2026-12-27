import { invoke } from "@tauri-apps/api/core";
import { getVersion } from "@tauri-apps/api/app";
import type { Session } from "@playcounter/shared";
import { validateBackupData } from "./backupValidation";
import {
  normalizeFeedbackReplyCursor,
  type FeedbackReplyCursor,
} from "./notifications";
import {
  DEFAULT_API_ENDPOINT,
  persistableState,
  type ExeCacheEntry,
} from "./store";
import { createTransferData } from "@playcounter/core/transferData";
import { readWatchFolders } from "./library/watchFolderState";
import {
  createPersistedPayload,
  isPersistenceSuspended,
  readPersistedRecord,
  restorePersistedText,
  STORAGE_KEY,
  suspendPersistenceForReset,
  writePersistedRecord,
} from "./persistence";
import {
  filterPersistableSessions,
  MAX_STORED_SESSIONS,
  normalizeSessions,
} from "@playcounter/core/sessionPersistence";
import { getT } from "./i18n";

export { createTransferData };

const t = getT("settings");

const BACKUP_FORMAT = "playcounter-backup";
const BACKUP_VERSION = 2;

type BackupEnvelope = {
  format: typeof BACKUP_FORMAT;
  version: number;
  app: "PlayCounter";
  exportedAt: string;
  data: Record<string, unknown>;
};

const BACKUP_FILTER_NAME = "PlayCounter backup";

function readPersistedRaw(): Record<string, unknown> {
  return readPersistedRecord();
}

function restoreFeedbackReplyCursor(
  data: Record<string, unknown>,
  existing: Record<string, unknown>,
  exportedAt: string,
  sourceApiEndpoint?: string,
): FeedbackReplyCursor | null {
  if (typeof data.installUuid !== "string") return null;
  const installUuid = data.installUuid.trim().toLowerCase();
  // Hydration uses the API endpoint compiled into this build.
  const endpoint = DEFAULT_API_ENDPOINT.replace(/\/+$/, "");
  const imported = normalizeFeedbackReplyCursor(data.feedbackReplyCursor);
  const cursors = [
    imported,
    normalizeFeedbackReplyCursor(existing.feedbackReplyCursor),
  ].filter(
    (cursor): cursor is FeedbackReplyCursor =>
      cursor !== null &&
      cursor.installUuid.trim().toLowerCase() === installUuid &&
      cursor.endpoint === endpoint,
  );
  const restored: FeedbackReplyCursor = { installUuid, endpoint, afterId: "0" };
  for (const cursor of cursors) {
    if (BigInt(cursor.afterId) > BigInt(restored.afterId))
      restored.afterId = cursor.afterId;
    if (
      cursor.suppressThrough &&
      (!restored.suppressThrough ||
        Date.parse(cursor.suppressThrough) >
          Date.parse(restored.suppressThrough))
    )
      restored.suppressThrough = cursor.suppressThrough;
  }
  if (!cursors.length) {
    const savedEndpoint = sourceApiEndpoint?.trim().replace(/\/+$/, "");
    if (imported || (savedEndpoint && savedEndpoint !== endpoint)) return null;
    // Older exports omitted the cursor. Silence historical replies while
    // still delivering replies sent after the backup was created.
    const exportedTime = Date.parse(exportedAt);
    restored.suppressThrough = new Date(
      Number.isFinite(exportedTime)
        ? Math.min(exportedTime, Date.now())
        : Date.now(),
    ).toISOString();
  }
  return restored;
}

function defaultExportName() {
  const stamp = new Date().toISOString().slice(0, 10);
  return `playcounter-backup-${stamp}.json`;
}

export type ExportResult = { path: string } | { cancelled: true };

/** This PC's data as the running app holds it, with changes that could not be
 *  saved. While saving is off the app may hold less than what is saved (the
 *  data failed to load), or older data than what was just written. */
function currentData(): Record<string, unknown> {
  return isPersistenceSuspended()
    ? readPersistedRaw()
    : createPersistedPayload(persistableState());
}

export function createBackupContents(
  source: Record<string, unknown> = currentData(),
): string {
  const envelope: BackupEnvelope = {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    app: "PlayCounter",
    exportedAt: new Date().toISOString(),
    data: createTransferData(source),
  };
  return JSON.stringify(envelope, null, 2);
}

export async function exportLocalData(): Promise<ExportResult> {
  const path = await invoke<string | null>("pick_and_write_json_file", {
    defaultName: defaultExportName(),
    filterName: BACKUP_FILTER_NAME,
    contents: createBackupContents(),
  });
  if (!path) return { cancelled: true };
  return { path };
}

export type ImportResult =
  | { cancelled: true }
  | { imported: true; backupPath: string | null; sessions: number };

function parseEnvelope(raw: string): BackupEnvelope {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(t("This file isn't a readable PlayCounter backup."));
  }

  if (
    !parsed ||
    typeof parsed !== "object" ||
    (parsed as { format?: unknown }).format !== BACKUP_FORMAT ||
    typeof (parsed as { version?: unknown }).version !== "number" ||
    !Number.isInteger((parsed as { version: number }).version) ||
    (parsed as { version: number }).version < 1 ||
    typeof (parsed as { data?: unknown }).data !== "object" ||
    (parsed as { data?: unknown }).data === null ||
    Array.isArray((parsed as { data?: unknown }).data)
  ) {
    throw new Error(t("This is not a PlayCounter backup file."));
  }

  const envelope = parsed as BackupEnvelope;
  if (envelope.version > BACKUP_VERSION) {
    throw new Error(
      t(
        "This backup was created by a newer PlayCounter version (backup format {{version}}). Update PlayCounter before importing it.",
        { version: envelope.version },
      ),
    );
  }

  return envelope;
}

/** A backup file the player chose, read and checked. */
export type BackupFile = {
  data: Record<string, unknown>;
  exportedAt: string;
  /** Legacy backups carried `settings.apiEndpoint` without a feedback cursor;
   *  kept in memory only to check cursor compatibility and never persisted. */
  sourceApiEndpoint?: string;
};

/**
 * Lets the player choose a backup file, and reads and checks it. Null: no
 * file was chosen. Throws, with words for the player, when the file is no
 * backup this version can take. Nothing on this PC changes here.
 */
export async function chooseBackupFile(): Promise<BackupFile | null> {
  const raw = await invoke<string | null>("pick_and_read_json_file", {
    filterName: BACKUP_FILTER_NAME,
  });
  if (raw === null) return null;
  const envelope = parseEnvelope(raw);
  const rawSettings = envelope.data.settings;
  const sourceApiEndpoint =
    rawSettings &&
    typeof rawSettings === "object" &&
    !Array.isArray(rawSettings) &&
    typeof (rawSettings as { apiEndpoint?: unknown }).apiEndpoint === "string"
      ? (rawSettings as { apiEndpoint: string }).apiEndpoint
      : undefined;
  const data = createTransferData(envelope.data);
  validateBackupData(data, "data");
  if (Array.isArray(data.exeCache)) {
    // Discovered apps of the PC that made the backup wait until they run
    // here. A file a watched folder already found here is on this PC.
    const foundHere = readWatchFolders().pending;
    data.exeCache = (data.exeCache as ExeCacheEntry[]).map((entry) =>
      entry.state === "unmatched" && !foundHere[entry.exeName.toLowerCase()]
        ? { ...entry, fromBackup: true }
        : entry,
    );
  }

  // Time counted for a program or an emulator game without a match: the PC
  // that made the backup counted it, not this one.
  for (const field of ["exeCache", "emulatorObservations"]) {
    const waiting = data[field];
    if (!Array.isArray(waiting)) continue;
    data[field] = (waiting as { trackedSeconds?: number }[]).map((entry) =>
      entry.trackedSeconds ? { ...entry, countedElsewhere: true } : entry,
    );
  }

  if (Array.isArray(data.sessions)) {
    const persistableCount = filterPersistableSessions(
      data.sessions as Session[],
    ).length;
    if (persistableCount > MAX_STORED_SESSIONS) {
      throw new Error(
        t(
          "This backup contains {{count}} sessions, above this version's safe limit of {{limit}}. No local data was changed.",
          { count: persistableCount, limit: MAX_STORED_SESSIONS },
        ),
      );
    }
  }
  return {
    data,
    exportedAt: envelope.exportedAt,
    ...(sourceApiEndpoint !== undefined ? { sourceApiEndpoint } : {}),
  };
}

/**
 * Replaces all local data with the contents of a chosen backup file. Before
 * overwriting, the current local data is written to a timestamped backup file
 * under the app data directory so an accidental import can be undone. The
 * imported install UUID is carried over so the new machine reports as the same
 * install. Reloads the window afterward so the tracker re-hydrates cleanly.
 *
 * For a PC without an account. On a signed-in PC the file is added to the
 * library instead (account/runtime.ts, addBackupToLibrary).
 */
export async function importLocalData(): Promise<ImportResult> {
  const file = await chooseBackupFile();
  if (!file) return { cancelled: true };
  const { data } = file;
  data.notifications = [];
  data.discoveredReviewReminder = null;
  data.suppressStartupNotificationsOnce = true;
  data.suppressContributionNotificationsOnce = true;

  const existing = localStorage.getItem(STORAGE_KEY);
  data.feedbackReplyCursor = restoreFeedbackReplyCursor(
    data,
    readPersistedRaw(),
    file.exportedAt,
    file.sourceApiEndpoint,
  );
  let backupPath: string | null = null;
  if (existing) {
    backupPath = await invoke<string>("backup_local_data", {
      contents: createBackupContents(),
    });
  }

  if (Array.isArray(data.sessions)) {
    data.sessions = normalizeSessions(data.sessions as Session[]);
  }
  try {
    data.lastSeenReleaseNotesVersion = await getVersion();
  } catch {
    delete data.lastSeenReleaseNotesVersion;
  }
  writePersistedRecord(data);
  if (typeof data.installUuid === "string") {
    try {
      const installUuid = await invoke<string>("adopt_install_uuid", {
        value: data.installUuid,
      });
      data.installUuid = installUuid;
      data.contributionOwnerUuid = installUuid;
      writePersistedRecord(data);
    } catch (error) {
      restorePersistedText(existing);
      throw error;
    }
  }

  const sessions = Array.isArray(data.sessions) ? data.sessions.length : 0;
  // Until the app has started again it still holds the old data, and a scan
  // or a cover that arrives would save that over the file's.
  suspendPersistenceForReset();
  // Re-hydrate the whole app from the freshly written storage.
  window.location.reload();
  return { imported: true, backupPath, sessions };
}
