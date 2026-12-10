import { invoke } from "@tauri-apps/api/core";

/** "steam" when PlayCounter runs from a Steam library folder. Steam then
 *  delivers its updates (docs/steam-release-plan.md). */
export type InstallSource = "steam" | "direct";

export async function readInstallSource(): Promise<InstallSource> {
  try {
    const source = await invoke<string>("install_source");
    return source === "steam" ? "steam" : "direct";
  } catch {
    return "direct";
  }
}

/** Appends `-steam` or `-standalone` to a semver app version for install
 *  presence and feedback reporting, keeping a single shared binary while
 *  staying within the API's semver-with-prerelease format. */
export function formatReportedAppVersion(
  version: string | null | undefined,
  installSource: InstallSource,
): string | null {
  const trimmed = version?.trim();
  if (!trimmed) return null;
  const suffix = installSource === "steam" ? "steam" : "standalone";
  if (trimmed.endsWith(`-${suffix}`)) return trimmed;
  return `${trimmed}-${suffix}`;
}
