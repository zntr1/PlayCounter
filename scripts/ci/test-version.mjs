// The number of a test build: the release it leads to, plus the workflow run
// (docs/test-environment-plan.md, 3). A released version (its tag exists)
// leads to the next patch: 1.7.3 + run 5 = 1.7.4-test.5. A version bumped for
// the coming release keeps its number: 1.7.4 + run 6 = 1.7.4-test.6.
//
// CI writes it into the runner's checkout with sync-desktop-version.mjs; it
// is never committed.
//
//   node scripts/ci/test-version.mjs <run number>
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";

export function testVersion(version, run, released) {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
  if (!match) throw new Error(`Cannot number a test build of ${version}`);
  if (!/^[1-9]\d*$/.test(String(run))) {
    throw new Error(`Not a workflow run number: ${run}`);
  }
  const patch = Number(match[3]) + (released ? 1 : 0);
  return `${match[1]}.${match[2]}.${patch}-test.${run}`;
}

async function isReleased(version) {
  try {
    await promisify(execFile)("git", [
      "ls-remote",
      "--exit-code",
      "--tags",
      "origin",
      `refs/tags/v${version}`,
    ]);
    return true;
  } catch (error) {
    // --exit-code: 2 means no such tag; anything else is a real failure.
    if (error.code === 2) return false;
    throw error;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const config = JSON.parse(
    await readFile(
      resolve(process.cwd(), "apps/desktop/src-tauri/tauri.conf.json"),
      "utf8",
    ),
  );
  const version = testVersion(
    config.version,
    process.argv[2],
    await isReleased(config.version),
  );
  process.stdout.write(`${version}\n`);
}
