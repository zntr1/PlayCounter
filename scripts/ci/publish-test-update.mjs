import { execFileSync } from "node:child_process";
import {
  appendFileSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { pathToFileURL } from "node:url";

const tag = "desktop-test";
const manifestPath = ".deploy/test/latest.json";
const versionPattern = /^\d+\.\d+\.\d+-test\.\d+$/;

// Keep one public prerelease at a fixed URL. Each signed installer gets its
// own URL so a client holding yesterday's manifest can still install it.
export function publishTestUpdate({ manifest, sha, gh }) {
  const { version } = manifest;
  const name = `PlayCounter-Test_${version}_x64-setup.exe`;
  const installer = `.deploy/test/${name}`;
  const url = `https://github.com/zntr1/PlayCounter/releases/download/${tag}/${name}`;
  if (
    !versionPattern.test(version) ||
    manifest.platforms?.["windows-x86_64"]?.url !== url
  ) {
    throw new Error("Expected a Windows test update on the desktop-test tag");
  }

  // Windows builds can finish out of order, even with serialized publishing.
  if (
    gh("api", "repos/{owner}/{repo}/commits/test", "--jq", ".sha").trim() !==
    sha
  ) {
    console.log("A newer commit is on test. Skipping publication.");
    return;
  }
  let release;
  try {
    release = JSON.parse(
      gh(
        "api",
        `repos/{owner}/{repo}/releases/tags/${tag}`,
        "--jq",
        "{prerelease, draft, immutable, assets: [.assets[].name]}",
      ),
    );
  } catch (error) {
    if (!String(error.stderr).includes("HTTP 404")) throw error;
    gh(
      "release",
      "create",
      tag,
      installer,
      manifestPath,
      "--target",
      sha,
      "--prerelease",
      "--latest=false",
      "--title",
      "PlayCounter Test for Windows",
      "--notes",
      "Rolling test builds for Windows. These use the separate test service. For the stable app, visit https://playcounter.app/.",
    );
    return url;
  }
  if (!release.prerelease || release.draft || release.immutable) {
    throw new Error("The desktop-test release must be a mutable prerelease");
  }
  const previous = release.assets.includes("latest.json")
    ? gh(
        "release",
        "download",
        tag,
        "--pattern",
        "latest.json",
        "--output",
        "-",
      )
    : null;
  if (previous) {
    const current = JSON.parse(previous).version;
    if (!versionPattern.test(current)) throw new Error("Invalid test manifest");
    if (version.localeCompare(current, "en", { numeric: true }) <= 0) {
      console.log(`Test ${current} is already published. Skipping ${version}.`);
      return;
    }
  }

  // Publish the manifest last. --clobber removes the previous asset before
  // uploading, so restore it if the second upload fails.
  gh("release", "upload", tag, installer, "--clobber");
  try {
    gh("release", "upload", tag, manifestPath, "--clobber");
  } catch (error) {
    if (previous) {
      mkdirSync(".deploy/previous", { recursive: true });
      writeFileSync(".deploy/previous/latest.json", previous);
      gh("release", "upload", tag, ".deploy/previous/latest.json", "--clobber");
    }
    throw error;
  }
  return url;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  const download = publishTestUpdate({
    manifest,
    sha: process.env.GITHUB_SHA,
    gh: (...args) =>
      execFileSync("gh", args, { encoding: "utf8", stdio: "pipe" }),
  });
  if (download && process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(
      process.env.GITHUB_STEP_SUMMARY,
      `[Download PlayCounter (Test) ${manifest.version} for Windows](${download})\n`,
    );
  }
}
