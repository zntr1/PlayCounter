import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

const files = {
  desktopPackage: "apps/desktop/package.json",
  tauriConfig: "apps/desktop/src-tauri/tauri.conf.json",
  cargoManifest: "apps/desktop/src-tauri/Cargo.toml",
};

const [desktopPackage, tauriConfig, cargoManifest] = await Promise.all([
  readJson(files.desktopPackage),
  readJson(files.tauriConfig),
  readFile(files.cargoManifest, "utf8"),
]);

const cargoVersion = cargoManifest.match(/^version\s*=\s*"([^"]+)"/m)?.[1];
const versions = new Map([
  [files.desktopPackage, desktopPackage.version],
  [files.tauriConfig, tauriConfig.version],
  [files.cargoManifest, cargoVersion],
]);

const missing = [...versions].filter(([, version]) => !version);
if (missing.length > 0) {
  throw new Error(
    `Missing version in ${missing.map(([file]) => file).join(", ")}`,
  );
}

const uniqueVersions = new Set(versions.values());
if (uniqueVersions.size > 1) {
  const details = [...versions]
    .map(([file, version]) => `  ${file}: ${version}`)
    .join("\n");

  throw new Error(`Desktop version files are out of sync:\n${details}`);
}

const releaseNotesPath = resolve(
  process.cwd(),
  process.env.PLAYCOUNTER_RELEASE_NOTES ?? "apps/desktop/src/releaseNotes.json",
);
let releaseNotes;
try {
  releaseNotes = await readJson(releaseNotesPath);
} catch (error) {
  throw new Error(
    `Could not read desktop release notes at ${releaseNotesPath}: ${error instanceof Error ? error.message : String(error)}`,
  );
}

const releaseNote = Array.isArray(releaseNotes)
  ? releaseNotes.find((entry) => entry?.version === tauriConfig.version)
  : undefined;
// A point is one line (older releases) or a title with its text.
const filled = (value) => typeof value === "string" && value.trim() !== "";
const usablePoint = (point) =>
  filled(point) ||
  (Boolean(point) &&
    typeof point === "object" &&
    filled(point.title) &&
    filled(point.text));
const usableHighlights =
  Array.isArray(releaseNote?.highlights) &&
  releaseNote.highlights.length > 0 &&
  releaseNote.highlights.every(usablePoint);
if (
  !releaseNote ||
  typeof releaseNote.headline !== "string" ||
  !releaseNote.headline.trim() ||
  !usableHighlights
) {
  throw new Error(
    `Release notes at ${releaseNotesPath} have no usable entry for version ${tauriConfig.version}. Add one (see docs/release-notes.md) before releasing.`,
  );
}
// docs/release-notes.md, "Loud or quiet".
if (typeof releaseNote.announce !== "boolean") {
  throw new Error(
    `${releaseNotesPath}: the entry doesn't say whether version ${tauriConfig.version} is loud or quiet. Add "announce": true (every player sees the update) or false (only Settings shows it), see docs/release-notes.md.`,
  );
}
// docs/release-notes.md, "Required".
const { required, requiredTitle, requiredText } = releaseNote;
if (required !== undefined && typeof required !== "boolean") {
  throw new Error(`${releaseNotesPath}: "required" has to be true or false.`);
}
if (required && !releaseNote.announce) {
  throw new Error(
    `${releaseNotesPath}: a required release has to be loud. Set "announce": true for version ${tauriConfig.version}.`,
  );
}
for (const [name, value, limit] of [
  ["requiredTitle", requiredTitle, 80],
  ["requiredText", requiredText, 600],
]) {
  if (value === undefined) continue;
  if (!required) {
    throw new Error(
      `${releaseNotesPath}: "${name}" only counts with "required": true.`,
    );
  }
  if (!filled(value) || value.length > limit) {
    throw new Error(
      `${releaseNotesPath}: "${name}" has to be a text of at most ${limit} characters.`,
    );
  }
}

process.stdout.write(`Desktop version ${tauriConfig.version} is in sync.\n`);

async function readJson(path) {
  return JSON.parse(await readFile(path, "utf8"));
}
