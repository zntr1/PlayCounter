import { hostStorage } from "../hostStorage";

/**
 * File names the admin panel marks "Per folder" (GET /api/identifiers/per-folder).
 * They count like the built-in shared names in exeCandidates.ts (Game.exe):
 * linked per folder, never by name, and never sent to the community.
 *
 * Saved on this PC and read when this module loads, so the list counts from
 * the first moment of a start, before anything is fetched: hydrate() drops
 * the folder ignores of names that are not shared. Not part of backups: it is
 * server data, fetched again at every start. "Reset local data" clears it.
 */
const STORAGE_KEY = "playcounter.perFolderFiles";

/** The names the player reported on this PC ("Several games use this file
 *  name"). They count here at once, whatever review decides, and the server's
 *  list never replaces them. */
const REPORTED_KEY = "playcounter.reportedPerFolderFiles";

/** A file name the way the shared-name lists compare it: no ".exe", lower
 *  case, letters and digits only. */
export function exeBasename(exeName: string) {
  return comparableFileTitle(exeName.replace(/\.exe$/i, ""));
}

export function comparableFileTitle(value: string) {
  return value
    .normalize("NFC")
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]/gu, "");
}

/** The server's file names, lower case with ".exe". */
let files: readonly string[] = readSaved(STORAGE_KEY);
let basenames = new Set(files.map(exeBasename));
let reported: readonly string[] = readSaved(REPORTED_KEY);
let reportedBasenames = new Set(reported.map(exeBasename));

function readSaved(key: string): string[] {
  try {
    const parsed: unknown = JSON.parse(hostStorage()?.getItem(key) ?? "[]");
    return Array.isArray(parsed) ? validFiles(parsed) : [];
  } catch {
    return [];
  }
}

function validFiles(values: readonly unknown[]) {
  return [
    ...new Set(
      values.flatMap((value) =>
        typeof value === "string" && exeBasename(value)
          ? [value.toLowerCase()]
          : [],
      ),
    ),
  ];
}

export function isPerFolderBasename(basename: string) {
  return basenames.has(basename) || reportedBasenames.has(basename);
}

/** Whether the player reported this name here. The server may still know one
 *  game for it, so its answer is a choice and never a match. */
export function isReportedFile(exeName: string) {
  return reportedBasenames.has(exeBasename(exeName));
}

export function addReportedFile(exeName: string) {
  saveReported(validFiles([...reported, exeName]));
}

/** For tests: "Reset local data" clears the whole storage. */
export function forgetReportedFiles() {
  saveReported([]);
}

function saveReported(next: readonly string[]) {
  reported = next;
  reportedBasenames = new Set(next.map(exeBasename));
  try {
    hostStorage()?.setItem(REPORTED_KEY, JSON.stringify(next));
  } catch {
    // The name still counts until the app closes.
  }
}

/**
 * Takes the server's list as it is: a name Phil removed stops counting. Saves
 * it and returns the names that are new, whose old name links have to move
 * to their folders.
 */
export function setPerFolderFiles(serverFiles: readonly unknown[]): string[] {
  const next = validFiles(serverFiles);
  const added = next.filter((file) => !basenames.has(exeBasename(file)));
  files = next;
  basenames = new Set(next.map(exeBasename));
  try {
    hostStorage()?.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // The list still counts until the app closes, and comes back next start.
  }
  return added;
}
