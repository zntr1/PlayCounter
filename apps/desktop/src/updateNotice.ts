export const UPDATE_FIRST_CHECK_DELAY_MS = 8_000;
export const UPDATE_RECHECK_MS = 6 * 60 * 60 * 1000;
// Autostart at boot often checks before the network is up.
export const UPDATE_RETRY_MS = 5 * 60 * 1000;

export type UpdateCheckOutcome = "available" | "current" | "failed";

/**
 * Autostart keeps PlayCounter in the tray, where the update banner is never
 * seen. The first successful check of a launch may open the window for a
 * loud update, unless a game is running. Later checks stay quiet.
 */
export function planUpdateNotice(input: {
  outcome: UpdateCheckOutcome;
  hadSuccessfulCheck: boolean;
  gameRunning: boolean;
  loud: boolean;
}): { reveal: boolean; nextCheckMs: number } {
  if (input.outcome === "failed") {
    return { reveal: false, nextCheckMs: UPDATE_RETRY_MS };
  }
  return {
    reveal:
      input.outcome === "available" &&
      input.loud &&
      !input.hadSuccessfulCheck &&
      !input.gameRunning,
    nextCheckMs: UPDATE_RECHECK_MS,
  };
}

/**
 * docs/release-notes.md, "Loud or quiet": latest.json names the newest loud
 * release up to the offered one. The update is loud while the installed
 * version is older, so a quiet release doesn't hide a skipped loud one.
 * Without a name every update is quiet.
 */
export function updateIsLoud(
  installedVersion: string,
  announcedVersion: unknown,
): boolean {
  if (typeof announcedVersion !== "string") return false;
  const installed = versionNumbers(installedVersion);
  const announced = versionNumbers(announcedVersion);
  if (!installed || !announced) return false;
  for (let index = 0; index < installed.length; index += 1) {
    if (installed[index] !== announced[index]) {
      return installed[index] < announced[index];
    }
  }
  return false;
}

// 1.8.0-test.5 comes after 1.8.0-test.4 and before 1.8.0.
function versionNumbers(version: string): number[] | null {
  const match = version
    .trim()
    .match(/^v?(\d+)\.(\d+)\.(\d+)(?:-test\.(\d+))?$/i);
  if (!match) return null;
  return [
    Number(match[1]),
    Number(match[2]),
    Number(match[3]),
    match[4] === undefined ? Infinity : Number(match[4]),
  ];
}
