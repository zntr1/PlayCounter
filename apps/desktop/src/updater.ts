import { relaunch } from "@tauri-apps/plugin-process";
import {
  check,
  type DownloadEvent,
  type Update,
} from "@tauri-apps/plugin-updater";
import type { AppLanguage } from "./appLanguages";
import { getT } from "./i18n";
import {
  sanitizeRequiredNotice,
  sanitizeTranslatedNotes,
  type TranslatedNotes,
} from "./releaseNotes";
import { updateIsLoud, updateIsRequired } from "./updateNotice";

const t = getT("shell");

/** The title and text a required release brings along, by language. Empty:
 *  the window shows its standard text. */
export type RequiredNotice = Partial<
  Record<AppLanguage, { title?: string; text?: string }>
>;

export type UpdateCheckResult =
  | { status: "current" }
  | {
      status: "available";
      version: string;
      /** A card on every page (docs/release-notes.md, "Loud or quiet"). */
      loud: boolean;
      /** Only there when the player has to install this update
       *  (docs/release-notes.md, "Required"). */
      required?: RequiredNotice;
      notes?: string;
      translatedNotes?: TranslatedNotes;
    };

export type InstallProgress = {
  downloadedBytes: number;
  totalBytes?: number;
};

const UPDATE_CHECK_TIMEOUT_MS = 8_000;

async function closeUpdate(update: Update) {
  try {
    await update.close();
  } catch {
    // Cleanup must not hide an install error or prevent a successful relaunch.
    console.warn("Could not close the updater resource.");
  }
}

async function checkWithTimeout() {
  const request = check({ timeout: UPDATE_CHECK_TIMEOUT_MS });
  let timeout: number | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timeout = window.setTimeout(() => {
      reject(new Error(t("Update check timed out.")));
    }, UPDATE_CHECK_TIMEOUT_MS);
  });

  try {
    return await Promise.race([request, timeoutPromise]);
  } catch (error) {
    // The WebView can receive an available update after the UI deadline.
    // Nobody will read or install it, but it still owns a native resource.
    void request.then(
      (update) => {
        if (update) void closeUpdate(update);
      },
      () => {},
    );
    throw error;
  } finally {
    window.clearTimeout(timeout);
  }
}

export async function checkForUpdate(): Promise<UpdateCheckResult> {
  const update = await checkWithTimeout();
  if (!update) return { status: "current" };

  try {
    return {
      status: "available",
      version: update.version,
      loud: updateIsLoud(
        update.currentVersion,
        update.rawJson.announced_version,
      ),
      ...(updateIsRequired(
        update.currentVersion,
        update.rawJson.minimum_version,
      )
        ? { required: sanitizeRequiredNotice(update.rawJson.required_notice) }
        : {}),
      notes: update.body,
      // English stays in "notes", which older versions read; the other
      // languages ride along in a field the updater itself ignores.
      translatedNotes: sanitizeTranslatedNotes(
        update.rawJson.notes_translations,
      ),
    };
  } finally {
    await closeUpdate(update);
  }
}

export async function installAvailableUpdate(
  onProgress: (progress: InstallProgress) => void,
) {
  const update = await checkWithTimeout();
  if (!update) return false;

  let downloadedBytes = 0;
  let totalBytes: number | undefined;
  try {
    await update.downloadAndInstall((event: DownloadEvent) => {
      if (event.event === "Started") {
        downloadedBytes = 0;
        totalBytes = event.data.contentLength;
        onProgress({
          downloadedBytes,
          totalBytes,
        });
        return;
      }

      if (event.event === "Progress") {
        downloadedBytes += event.data.chunkLength;
        onProgress({ downloadedBytes, totalBytes });
      }
    });
  } finally {
    await closeUpdate(update);
  }

  await relaunch();
  return true;
}
