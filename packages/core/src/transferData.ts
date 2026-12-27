/* What leaves this PC: a backup file and the account (account/records.ts)
   hold the same data. Pure, so every app can work with it. */

// Transient runtime state that only describes what was happening on the machine
// that produced the backup. Importing it would resurrect phantom "now playing"
// sessions on the target machine, so we drop it on import.
const TRANSIENT_KEYS = ["activeSessions", "activeSession", "ambiguousMatches"];

const DEVICE_LOCAL_KEYS = [
  "blacklist",
  "launchTargets",
  "manualLaunchTargets",
  "launchWayChoices",
  "launchArguments",
  "emulatorAutoBinaries",
  "emulatorManualBinaries",
  "emulatorAutoLaunchTargets",
  "emulatorManualLaunchTargets",
  "emulatorLaunchCandidates",
  "libraryInstalls",
  "scopedExeLinks",
  "ignoredExeFolders",
  // What this PC still has to tell its account (account/removedSessions.ts,
  // account/addedTotals.ts).
  "sessionRule",
  "removedSessions",
  "addedTotals",
];

const NOTIFICATION_STATE_KEYS = [
  "notifications",
  "discoveredReviewReminder",
  "suppressStartupNotificationsOnce",
  "suppressContributionNotificationsOnce",
  "lastSeenReleaseNotesVersion",
  "languageNoticeSeen",
  "battleNetPlaytimeNoticeSeen",
  "closedScanWarnings",
  "discordInviteSnoozedAt",
  "discordInviteDone",
  "closedPlayerMessages",
];

/**
 * Backups transfer durable user data, not machine-local ignore decisions or
 * notification inboxes. Achievement, contribution, and feedback delivery
 * markers remain in the payload so importing a current backup does not turn
 * already processed events into new ones.
 */
export function createTransferData(
  source: Record<string, unknown>,
): Record<string, unknown> {
  const data = { ...source };
  for (const key of TRANSIENT_KEYS) delete data[key];
  for (const key of DEVICE_LOCAL_KEYS) delete data[key];
  for (const key of NOTIFICATION_STATE_KEYS) delete data[key];

  if (Array.isArray(data.exeCache)) {
    data.exeCache = data.exeCache
      .filter(
        (value) =>
          !value ||
          typeof value !== "object" ||
          (value as { state?: unknown }).state !== "blacklisted",
      )
      // Paths belong to this PC. Backups keep closed seconds as unassigned
      // time, with no evidence to credit any particular copy on another PC.
      .map((value) => {
        if (!value || typeof value !== "object") return value;
        const {
          exePath: _exePath,
          folderRuntime,
          ...rest
        } = value as Record<string, unknown>;
        if (rest.state === "unmatched" && Array.isArray(folderRuntime)) {
          const seconds = folderRuntime.reduce((sum, copy) => {
            const time = copy?.trackedSeconds;
            return Number.isFinite(time) && time > 0 ? sum + time : sum;
          }, 0);
          if (
            seconds &&
            (rest.trackedSeconds === undefined ||
              typeof rest.trackedSeconds === "number")
          ) {
            rest.trackedSeconds = (rest.trackedSeconds ?? 0) + seconds;
          }
        }
        return rest;
      });
  }

  if (
    data.settings &&
    typeof data.settings === "object" &&
    !Array.isArray(data.settings) &&
    "apiEndpoint" in data.settings
  ) {
    // API endpoints belong to the build stage, not to exported or imported backups.
    const { apiEndpoint: _apiEndpoint, ...rest } = data.settings as Record<
      string,
      unknown
    >;
    data.settings = rest;
  }

  if (
    data.toolUsage &&
    typeof data.toolUsage === "object" &&
    !Array.isArray(data.toolUsage)
  ) {
    // Executable paths belong to this PC; chosen SteamGridDB art stays portable.
    const stripped: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(
      data.toolUsage as Record<string, unknown>,
    )) {
      if (
        value &&
        typeof value === "object" &&
        !Array.isArray(value) &&
        "exePath" in value
      ) {
        const { exePath: _exePath, ...rest } = value as Record<string, unknown>;
        stripped[key] = rest;
      } else {
        stripped[key] = value;
      }
    }
    data.toolUsage = stripped;
  }

  return data;
}
