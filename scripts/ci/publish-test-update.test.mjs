import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { publishTestUpdate } from "./publish-test-update.mjs";

const version = "1.10.1-test.130";
const name = `PlayCounter-Test_${version}_x64-setup.exe`;
const download = `https://github.com/zntr1/PlayCounter/releases/download/desktop-test/${name}`;
const installer = `.deploy/test/${name}`;
const manifestPath = ".deploy/test/latest.json";
const manifest = {
  version,
  platforms: {
    "windows-x86_64": { url: download },
  },
};

function publisher({
  head = "current",
  previous = "1.10.1-test.99",
  release = { prerelease: true, assets: ["latest.json", "older.exe"] },
  lookupError,
  failUpload,
} = {}) {
  const writes = [];
  function gh(...args) {
    if (args[0] === "api") {
      if (args[1].endsWith("/commits/test")) return head;
      if (lookupError) throw lookupError;
      if (!release) throw Object.assign(new Error(), { stderr: "HTTP 404" });
      return JSON.stringify(release);
    }
    if (args[1] === "download") return JSON.stringify({ version: previous });
    writes.push(args);
    if (failUpload && args.includes(failUpload))
      throw new Error("upload failed");
  }
  return {
    writes,
    publish: () => publishTestUpdate({ manifest, sha: "current", gh }),
  };
}

describe("Windows test publication", () => {
  it("creates one prerelease with both assets, never the latest release", () => {
    const { publish, writes } = publisher({ release: null });
    assert.equal(publish(), download);
    assert.equal(writes.length, 1);
    assert.deepEqual(writes[0].slice(0, 5), [
      "release",
      "create",
      "desktop-test",
      installer,
      manifestPath,
    ]);
    assert.ok(writes[0].includes("--prerelease"));
    assert.ok(writes[0].includes("--latest=false"));
  });

  it("uploads the versioned installer before switching the manifest", () => {
    const { publish, writes } = publisher();
    assert.equal(publish(), download);
    assert.deepEqual(writes, [
      ["release", "upload", "desktop-test", installer, "--clobber"],
      ["release", "upload", "desktop-test", manifestPath, "--clobber"],
    ]);
  });

  it("ignores superseded builds and retries of a published version", () => {
    for (const options of [
      { head: "newer" },
      { previous: version },
      { previous: "1.10.2-test.131" },
    ]) {
      const { publish, writes } = publisher(options);
      assert.equal(publish(), undefined);
      assert.deepEqual(writes, []);
    }
  });

  it("never treats a failed lookup as a missing release", () => {
    const lookupError = Object.assign(new Error("denied"), {
      stderr: "HTTP 403",
    });
    const { publish, writes } = publisher({ lookupError });
    assert.throws(publish, /denied/);
    assert.deepEqual(writes, []);
  });

  it("leaves draft and immutable releases untouched", () => {
    for (const flags of [{ draft: true }, { immutable: true }]) {
      const { publish, writes } = publisher({
        release: { prerelease: true, ...flags },
      });
      assert.throws(publish, /mutable prerelease/);
      assert.deepEqual(writes, []);
    }
  });

  it("refuses a stable release and a non-test installer", () => {
    const { publish, writes } = publisher({ release: { prerelease: false } });
    assert.throws(publish, /prerelease/);
    assert.deepEqual(writes, []);
    assert.throws(
      () => publishTestUpdate({ manifest: { ...manifest, version: "1.10.1" } }),
      /test update/,
    );
  });

  it("keeps the previous manifest if the installer upload fails", () => {
    const { publish, writes } = publisher({ failUpload: installer });
    assert.throws(publish, /upload failed/);
    assert.equal(writes.length, 1);
  });

  it("restores the previous manifest if replacement fails", () => {
    const cwd = process.cwd();
    const temp = mkdtempSync(join(tmpdir(), "playcounter-test-release-"));
    try {
      process.chdir(temp);
      const { publish, writes } = publisher({ failUpload: manifestPath });
      assert.throws(publish, /upload failed/);
      assert.equal(writes[2][3], ".deploy/previous/latest.json");
      assert.deepEqual(JSON.parse(readFileSync(writes[2][3])), {
        version: "1.10.1-test.99",
      });
    } finally {
      process.chdir(cwd);
      rmSync(temp, { recursive: true, force: true });
    }
  });
});
