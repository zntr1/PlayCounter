import type { LibraryKnownExecutable } from "@playcounter/shared";
import { backfillLibraryExecutableCache } from "@playcounter/core/hydratePersistedState";
import { importExeCandidates } from "@playcounter/core/library/exeCandidates";
import type {
  LibraryImportEntry,
  ResolvedLibraryGame,
  ScannedExecutable,
  ScannedLibraryGame,
} from "@playcounter/core/library/types";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useAppStore, type ExeCacheEntry } from "../store";
import { submitLocalLinkToCommunity } from "../tracker";
import { requiresExecutableChoice } from "./importGroups";
import { buildLibraryImportCommit } from "./importPlan";
import { runLibraryImport } from "./importRun";
import { knownGameFiles } from "./knownGameFiles";
import { checkGameFile } from "./manualAdd";
import { checkLibraryImportForMatches } from "./recheck";

/* An emulator's own program never becomes a game. Its process always goes to
 * the emulator tracking, so such a link counted nothing, and it was sent to
 * the community as if DOSBox.exe were the one game picked for it. */

const NOW = "2026-12-20T09:00:00.000Z";
const GAME = {
  id: 9,
  igdbId: 1942,
  name: "Doom",
  coverUrl: "",
  source: "igdb" as const,
};
const file = (fileName: string): ScannedExecutable => ({
  fileName,
  relativePath: fileName,
  sizeBytes: 80_000_000,
  depth: 0,
});
const known = (value: string): LibraryKnownExecutable => ({
  platform: "windows",
  kind: "exe",
  value,
  provenance: "igdb",
  verified: true,
});
const scanned = (...names: string[]): ScannedLibraryGame => ({
  externalId: "2280",
  name: "Doom",
  playtimeSeconds: 7_200,
  installed: true,
  installPath: String.raw`C:\Steam\steamapps\common\Doom`,
  executables: names.map(file),
});
const resolved = (...names: string[]): ResolvedLibraryGame => ({
  key: "steam:2280",
  status: "resolved",
  game: GAME,
  executables: names.map(known),
});
const imported = (linkedExeNames: string[]): LibraryImportEntry => ({
  provider: "steam",
  externalId: "2280",
  igdbId: GAME.igdbId,
  gameId: GAME.id,
  source: "igdb",
  name: GAME.name,
  coverUrl: "",
  importedAt: NOW,
  providerSeconds: 7_200,
  lastReadAt: NOW,
  linkedExeNames,
  linkedExeSources: ["custom"],
});
const customLink = (exeName: string): ExeCacheEntry => ({
  exeName,
  state: "matched",
  gameId: -9,
  igdbId: GAME.igdbId,
  gameName: GAME.name,
  coverUrl: "",
  source: "custom",
  lastCheckedAt: NOW,
  libraryProvider: "steam",
  libraryExternalId: "2280",
});
const fetchMock = vi.fn();

beforeEach(() => {
  useAppStore.setState(useAppStore.getInitialState(), true);
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("localStorage", {
    getItem: () => null,
    setItem: () => {},
    removeItem: () => {},
  });
});
afterEach(() => vi.unstubAllGlobals());

describe.each(["DOSBox.exe", "dolphin.exe", "PCSX2-qt.exe"])("%s", (exe) => {
  it("isn't offered as a game file in the importer", () => {
    expect(
      importExeCandidates([file(exe), file("doom.exe")], [known(exe)], "Doom"),
    ).toEqual([expect.objectContaining({ fileName: "doom.exe" })]);
  });

  it("isn't linked when the server lists it for the game", () => {
    const commit = buildLibraryImportCommit({
      provider: "steam",
      now: NOW,
      scanned: scanned(exe, "doom.exe"),
      resolved: resolved(exe, "doom.exe"),
    })!;
    expect(commit.entry.linkedExeNames).toEqual(["doom.exe"]);
    expect(commit.exeCacheEntries.map((entry) => entry.exeName)).toEqual([
      "doom.exe",
    ]);
    expect(commit.scopedLinks.map((link) => link.exeName)).not.toContain(exe);
    expect(knownGameFiles([known(exe), known("doom.exe")])).toEqual([
      { exeName: "doom.exe", identifierSource: "igdb" },
    ]);
  });

  it("leaves the game waiting for its own file", () => {
    expect(requiresExecutableChoice(scanned(exe), resolved(exe))).toBe(true);
    expect(
      requiresExecutableChoice(
        scanned(exe, "doom.exe"),
        resolved(exe, "doom.exe"),
      ),
    ).toBe(false);
  });

  it("isn't linked when it was picked in the importer", () => {
    const commit = buildLibraryImportCommit({
      provider: "steam",
      now: NOW,
      scanned: scanned(exe),
      resolved: resolved(),
      selectedExecutable: file(exe),
    })!;
    expect(commit.entry.linkedExeNames).toEqual([]);
    expect(commit.exeCacheEntries).toEqual([]);
    expect(commit.scopedLinks).toEqual([]);
  });

  it("isn't found by Check for matches", async () => {
    fetchMock.mockImplementation(async () => Response.json(resolved(exe)));
    expect(
      await checkLibraryImportForMatches({
        apiEndpoint: "https://example.test",
        entry: imported([]),
      }),
    ).toEqual({ kind: "not_found" });
  });

  it("is refused as a file picked by hand, without asking the server", async () => {
    expect(await checkGameFile(`D:\\Emulators\\${exe}`, GAME)).toEqual({
      kind: "emulator",
      file: { exeName: exe, exePath: `D:\\Emulators\\${exe}` },
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("is never sent to the community from a link made earlier", async () => {
    const key = exe.toLowerCase();
    useAppStore.setState({ exeCache: new Map([[key, customLink(exe)]]) });
    expect(
      await submitLocalLinkToCommunity({ kind: "exe", key }),
    ).toMatchObject({ kind: "failed", error: expect.stringContaining(exe) });
    const { shareOutcomes } = await runLibraryImport([
      {
        entry: imported([exe]),
        metadata: GAME,
        exeCacheEntries: [],
        scopedLinks: [],
      },
    ]);
    expect(shareOutcomes).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("isn't linked again from an older import on start", () => {
    const cache = new Map<string, ExeCacheEntry>();
    backfillLibraryExecutableCache(cache, [imported([exe, "doom.exe"])]);
    expect([...cache.keys()]).toEqual(["doom.exe"]);
  });
});

it("doesn't mistake a game for an emulator with a similar name", () => {
  const commit = buildLibraryImportCommit({
    provider: "steam",
    now: NOW,
    scanned: scanned("DolphinSpirit.exe"),
    resolved: resolved("DolphinSpirit.exe"),
  })!;
  expect(commit.entry.linkedExeNames).toEqual(["DolphinSpirit.exe"]);
});
