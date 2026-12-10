import { describe, expect, it } from "vitest";
import { formatReportedAppVersion } from "./installSource";

// Mirrors the backend install-presence Zod regex (docs/app-version-reporting-plan.md).
const API_APP_VERSION_PATTERN = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;

describe("formatReportedAppVersion", () => {
  it("appends -standalone for direct installs and -steam for Steam installs", () => {
    expect(formatReportedAppVersion("1.8.2", "direct")).toBe(
      "1.8.2-standalone",
    );
    expect(formatReportedAppVersion("1.8.2", "steam")).toBe("1.8.2-steam");
  });

  it("keeps prerelease versions valid for the API regex", () => {
    const directTest = formatReportedAppVersion("1.8.2-test.5", "direct");
    const steamTest = formatReportedAppVersion("1.8.2-test.5", "steam");
    expect(directTest).toBe("1.8.2-test.5-standalone");
    expect(steamTest).toBe("1.8.2-test.5-steam");
    expect(directTest).toMatch(API_APP_VERSION_PATTERN);
    expect(steamTest).toMatch(API_APP_VERSION_PATTERN);
  });

  it("matches the backend install-presence pattern and length limit", () => {
    for (const version of [
      formatReportedAppVersion("1.8.2", "direct"),
      formatReportedAppVersion("1.8.2", "steam"),
    ]) {
      expect(version).toMatch(API_APP_VERSION_PATTERN);
      expect(version!.length).toBeLessThanOrEqual(50);
    }
  });

  it("does not double-append an existing suffix", () => {
    expect(formatReportedAppVersion("1.8.2-steam", "steam")).toBe(
      "1.8.2-steam",
    );
    expect(formatReportedAppVersion("1.8.2-standalone", "direct")).toBe(
      "1.8.2-standalone",
    );
  });

  it("returns null for empty or missing versions", () => {
    expect(formatReportedAppVersion(null, "direct")).toBeNull();
    expect(formatReportedAppVersion(undefined, "steam")).toBeNull();
    expect(formatReportedAppVersion("   ", "direct")).toBeNull();
  });
});
