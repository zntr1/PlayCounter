import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { verifyUpdaterSignature } from "./updater-signature.mjs";

const run = promisify(execFile);
const script = fileURLToPath(
  new URL("./create-tauri-latest-json.mjs", import.meta.url),
);
const fixture = (name) =>
  readFileSync(new URL(`./fixtures/updater/${name}`, import.meta.url));
// Signed by `tauri signer sign` with a throwaway key, not the release key.
const installer = fixture("installer.bin");
const signature = fixture("installer.bin.minisig").toString().trim();
const testPubkey = fixture("test-key.pub").toString().trim();
const releasePubkey = JSON.parse(
  readFileSync(
    new URL("../../apps/desktop/src-tauri/tauri.conf.json", import.meta.url),
    "utf8",
  ),
).plugins.updater.pubkey;

describe("updater signature", () => {
  it("accepts a signature made by the Tauri CLI", () => {
    verifyUpdaterSignature(installer, signature, testPubkey);
  });

  it("rejects a changed file", () => {
    assert.throws(
      () =>
        verifyUpdaterSignature(
          Buffer.concat([installer, Buffer.from("x")]),
          signature,
          testPubkey,
        ),
      /does not match the file/,
    );
  });

  it("rejects a file signed with a key installed apps do not trust", () => {
    assert.throws(
      () => verifyUpdaterSignature(installer, signature, releasePubkey),
      /does not match the app's public key/,
    );
  });

  it("rejects a changed trusted comment", () => {
    const lines = Buffer.from(signature, "base64").toString().split("\n");
    lines[2] = `${lines[2]}-changed`;
    assert.throws(
      () =>
        verifyUpdaterSignature(
          installer,
          Buffer.from(lines.join("\n")).toString("base64"),
          testPubkey,
        ),
      /comment was changed/,
    );
  });
});

describe("latest.json", () => {
  let root;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "playcounter-latest-json-"));
    await mkdir(join(root, "bundle", "nsis"), { recursive: true });
    await writeInstaller(installer);
    await writeFile(
      join(root, "bundle", "nsis", "PlayCounter_9.9.9_x64-setup.exe.sig"),
      signature,
    );
    await writeConfig(testPubkey);
    await writeFile(
      join(root, "releaseNotes.json"),
      JSON.stringify([
        { version: "9.9.9", headline: "Headline", highlights: ["One"] },
      ]),
    );
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  const writeInstaller = (bytes) =>
    writeFile(
      join(root, "bundle", "nsis", "PlayCounter_9.9.9_x64-setup.exe"),
      bytes,
    );
  const writeConfig = (pubkey) =>
    writeFile(
      join(root, "tauri.conf.json"),
      JSON.stringify({ version: "9.9.9", plugins: { updater: { pubkey } } }),
    );
  const createManifest = (useDefault = false) =>
    run(
      process.execPath,
      useDefault
        ? [script, "bundle"]
        : [
            script,
            "bundle",
            "https://example.test/releases/",
            "out/latest.json",
          ],
      {
        cwd: root,
        env: {
          ...process.env,
          PLAYCOUNTER_TAURI_CONFIG: join(root, "tauri.conf.json"),
          PLAYCOUNTER_RELEASE_NOTES: join(root, "releaseNotes.json"),
        },
      },
    );
  const manifestPath = () => join(root, "out", "latest.json");

  it("uses the matching GitHub release by default", async () => {
    await createManifest(true);
    const result = JSON.parse(
      await readFile(join(root, "bundle", "latest.json")),
    );
    assert.equal(
      result.platforms["windows-x86_64"].url,
      "https://github.com/zntr1/PlayCounter/releases/download/v9.9.9/PlayCounter_9.9.9_x64-setup.exe",
    );
  });

  it("keeps test downloads on the test app's dedicated prerelease", async () => {
    const config = JSON.parse(
      readFileSync(
        new URL(
          "../../apps/desktop/src-tauri/tauri.test.conf.json",
          import.meta.url,
        ),
      ),
    );
    const [endpoint] = config.plugins.updater.endpoints;
    assert.equal(
      endpoint,
      "https://github.com/zntr1/PlayCounter/releases/download/desktop-test/latest.json",
    );
    const version = "9.9.9-test.123";
    const name = `PlayCounter-Test_${version}_x64-setup.exe`;
    const dir = join(root, "bundle", "nsis");
    await rm(dir, { recursive: true });
    await mkdir(dir);
    await writeFile(join(dir, name), installer);
    await writeFile(join(dir, name + ".sig"), signature);
    await writeFile(
      join(root, "tauri.conf.json"),
      JSON.stringify({ version, plugins: { updater: { pubkey: testPubkey } } }),
    );
    await createManifest(true);
    const result = JSON.parse(
      await readFile(join(root, "bundle", "latest.json")),
    );
    assert.equal(result.version, version);
    assert.deepEqual(result.platforms["windows-x86_64"], {
      signature,
      url: new URL(name, endpoint).href,
    });
  });

  it("describes the signed Windows installer for the configured version", async () => {
    await createManifest();
    const manifest = JSON.parse(await readFile(manifestPath(), "utf8"));
    assert.equal(manifest.version, "9.9.9");
    assert.equal(manifest.notes, "Headline\n• One");
    assert.equal(manifest.notes_translations, undefined);
    assert.ok(!Number.isNaN(Date.parse(manifest.pub_date)));
    assert.deepEqual(manifest.platforms, {
      "windows-x86_64": {
        signature,
        url: "https://example.test/releases/PlayCounter_9.9.9_x64-setup.exe",
      },
    });
  });

  // docs/test-environment-plan.md, 3: CI writes e.g. 9.9.9-test.5 into a test
  // build's checkout; its latest.json carries that number (the test updater
  // compares it) and the notes of the release it leads to.
  it("keeps a test build's number and takes its release's notes", async () => {
    await rm(join(root, "bundle", "nsis"), { recursive: true });
    await mkdir(join(root, "bundle", "nsis"));
    const name = "PlayCounter (Test)_9.9.9-test.5_x64-setup.exe";
    await writeFile(join(root, "bundle", "nsis", name), installer);
    await writeFile(join(root, "bundle", "nsis", `${name}.sig`), signature);
    await writeFile(
      join(root, "tauri.conf.json"),
      JSON.stringify({
        version: "9.9.9-test.5",
        plugins: { updater: { pubkey: testPubkey } },
      }),
    );
    await createManifest();
    const manifest = JSON.parse(await readFile(manifestPath(), "utf8"));
    assert.equal(manifest.version, "9.9.9-test.5");
    assert.equal(manifest.notes, "Headline\n• One");
    assert.equal(
      manifest.platforms["windows-x86_64"].url,
      "https://example.test/releases/PlayCounter%20(Test)_9.9.9-test.5_x64-setup.exe",
    );
  });

  it("adds the release notes in every language they are written in", async () => {
    await writeFile(
      join(root, "releaseNotes.json"),
      JSON.stringify([
        {
          version: "9.9.9",
          headline: "Headline",
          highlights: ["One"],
          translations: {
            de: { headline: "Überschrift", highlights: ["Eins"] },
            es: { headline: "Titular", highlights: [] },
          },
        },
      ]),
    );
    await createManifest();
    const manifest = JSON.parse(await readFile(manifestPath(), "utf8"));
    assert.equal(manifest.notes, "Headline\n• One");
    assert.deepEqual(manifest.notes_translations, {
      de: "Überschrift\n• Eins",
    });
  });

  it("writes a point with a title as one line, title first, in every language", async () => {
    await writeFile(
      join(root, "releaseNotes.json"),
      JSON.stringify([
        {
          version: "9.9.9",
          headline: "Headline",
          highlights: [
            {
              title: "Your achievements",
              text: "See what you unlocked.",
              hint: "Right-click a game → Achievements",
              image: "achievements",
            },
            "A line written the old way",
          ],
          translations: {
            de: {
              headline: "Überschrift",
              highlights: [
                {
                  title: "Deine Erfolge",
                  text: "Sieh, was du freigeschaltet hast.",
                },
                "Eine Zeile wie früher",
              ],
            },
          },
        },
      ]),
    );
    await createManifest();
    const manifest = JSON.parse(await readFile(manifestPath(), "utf8"));
    assert.equal(
      manifest.notes,
      "Headline\n• Your achievements: See what you unlocked.\n• A line written the old way",
    );
    assert.deepEqual(manifest.notes_translations, {
      de: "Überschrift\n• Deine Erfolge: Sieh, was du freigeschaltet hast.\n• Eine Zeile wie früher",
    });
  });

  // docs/release-notes.md, "Loud or quiet": the app shows the card while the
  // installed version is older than the newest loud release up to this one.
  describe("the newest loud release", () => {
    const writeNotes = (entries) =>
      writeFile(
        join(root, "releaseNotes.json"),
        JSON.stringify(
          entries.map(([version, announce]) => ({
            version,
            headline: "Headline",
            highlights: ["One"],
            ...(announce === undefined ? {} : { announce }),
          })),
        ),
      );
    const announcedVersion = async () => {
      await createManifest();
      return JSON.parse(await readFile(manifestPath(), "utf8"))
        .announced_version;
    };

    it("is this release when it is loud", async () => {
      await writeNotes([
        ["9.9.9", true],
        ["9.9.8", false],
      ]);
      assert.equal(await announcedVersion(), "9.9.9");
    });

    it("is the last loud one before a quiet release", async () => {
      await writeNotes([
        ["10.0.0", true],
        ["9.9.9", false],
        ["9.9.8", false],
        ["9.10.0", true],
        ["9.9.7", true],
        ["9.9.6", true],
      ]);
      assert.equal(await announcedVersion(), "9.9.7");
    });

    it("carries a test build's own number when its release is loud", async () => {
      await rm(join(root, "bundle", "nsis"), { recursive: true });
      await mkdir(join(root, "bundle", "nsis"));
      const name = "PlayCounter (Test)_9.9.9-test.5_x64-setup.exe";
      await writeFile(join(root, "bundle", "nsis", name), installer);
      await writeFile(join(root, "bundle", "nsis", `${name}.sig`), signature);
      await writeFile(
        join(root, "tauri.conf.json"),
        JSON.stringify({
          version: "9.9.9-test.5",
          plugins: { updater: { pubkey: testPubkey } },
        }),
      );
      await writeNotes([
        ["9.9.9", true],
        ["9.9.8", true],
      ]);
      assert.equal(await announcedVersion(), "9.9.9-test.5");
    });

    it("is left out when no release up to this one is loud", async () => {
      await writeNotes([
        ["10.0.0", true],
        ["9.9.9", false],
        ["9.9.8", undefined],
      ]);
      assert.equal(await announcedVersion(), undefined);
    });
  });

  // docs/release-notes.md, "Required".
  describe("the newest required release", () => {
    const manifest = async (entries) => {
      await writeFile(
        join(root, "releaseNotes.json"),
        JSON.stringify(
          entries.map((entry) => ({
            headline: "Headline",
            highlights: ["One"],
            announce: true,
            ...entry,
          })),
        ),
      );
      await createManifest();
      return JSON.parse(await readFile(manifestPath(), "utf8"));
    };

    it("is named with its title and text in every language", async () => {
      const result = await manifest([
        {
          version: "9.9.9",
          required: true,
          requiredTitle: "Title",
          requiredText: "Text",
          translations: {
            de: {
              headline: "Kopf",
              highlights: ["Eins"],
              requiredTitle: "Titel",
              requiredText: "Der Text",
            },
          },
        },
      ]);
      assert.equal(result.minimum_version, "9.9.9");
      assert.deepEqual(result.required_notice, {
        en: { title: "Title", text: "Text" },
        de: { title: "Titel", text: "Der Text" },
      });
    });

    it("stays named after a normal release, with its own text", async () => {
      const result = await manifest([
        { version: "10.0.0", required: true, requiredTitle: "Later" },
        { version: "9.9.9", requiredTitle: "Not required" },
        { version: "9.9.8", required: true, requiredTitle: "Newest" },
        { version: "9.9.7", required: true, requiredTitle: "Older" },
      ]);
      assert.equal(result.minimum_version, "9.9.8");
      assert.deepEqual(result.required_notice, { en: { title: "Newest" } });
    });

    it("needs no text of its own", async () => {
      const result = await manifest([{ version: "9.9.9", required: true }]);
      assert.equal(result.minimum_version, "9.9.9");
      assert.equal("required_notice" in result, false);
    });

    it("is left out when no release is required", async () => {
      const result = await manifest([{ version: "9.9.9" }]);
      assert.equal("minimum_version" in result, false);
      assert.equal("required_notice" in result, false);
    });
  });

  it("refuses an installer that changed after signing", async () => {
    await writeInstaller(Buffer.concat([installer, Buffer.from("x")]));
    await assert.rejects(createManifest(), /does not match the file/);
    assert.equal(existsSync(manifestPath()), false);
  });

  it("refuses a signature from another key than the app trusts", async () => {
    await writeConfig(releasePubkey);
    await assert.rejects(
      createManifest(),
      /does not match the app's public key/,
    );
    assert.equal(existsSync(manifestPath()), false);
  });

  it("refuses to publish without a signed installer", async () => {
    await rm(
      join(root, "bundle", "nsis", "PlayCounter_9.9.9_x64-setup.exe.sig"),
    );
    await assert.rejects(
      createManifest(),
      /Could not find a signed Windows updater artifact/,
    );
    assert.equal(existsSync(manifestPath()), false);
  });
});
