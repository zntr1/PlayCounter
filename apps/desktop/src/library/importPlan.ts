import type { GameSource, LibraryProviderId } from "@playcounter/shared";
import type { ExeCacheEntry, GameMetadata } from "../store";
import { normalizeWindowsDir } from "@playcounter/core/library/scopedLinks";
import {
  isGenericExeName,
  manualExecutableNeedsScope,
} from "@playcounter/core/library/exeCandidates";
import {
  customLocalGameId,
  scopedLocalGameId,
} from "@playcounter/core/library/localGameIds";
import { matchesProcessPatternSet } from "@playcounter/core/ignoredProcessPatterns";
import { isEmulatorExe } from "@playcounter/core/emulators/registry";
import { readingOf } from "@playcounter/core/library/accountReadings";
import { playsOnConsole } from "@playcounter/core/library/importProfiles";
import type {
  LibraryAccount,
  LibraryImportCommit,
  LibraryImportEntry,
  ResolvedLibraryGame,
  ScannedExecutable,
  ScannedLibraryGame,
  ScopedExeLink,
} from "@playcounter/core/library/types";

export function buildLibraryImportCommit(input: {
  provider?: LibraryProviderId;
  scanned: ScannedLibraryGame;
  resolved: ResolvedLibraryGame;
  selectedExecutable?: ScannedExecutable;
  ignoredProcesses?: ReadonlySet<string>;
  now?: string;
  /** The account the scan read: its hours are kept apart and added up. */
  account?: LibraryAccount;
  /** The scan stopped early. */
  partialRead?: boolean;
}): LibraryImportCommit | null {
  const { scanned, resolved } = input;
  if (resolved.status !== "resolved" || !resolved.game) return null;
  const now = input.now ?? new Date().toISOString();
  const provider = input.provider ?? "steam";
  const game = resolved.game;
  const igdbId = game.igdbId;
  if (!igdbId) return null;
  const installPath = scanned.installPath
    ? normalizeWindowsDir(scanned.installPath)
    : null;
  const localByName = new Map(
    scanned.executables.map((exe) => [exe.fileName.toLowerCase(), exe]),
  );
  // A console copy has no PC file. The PC version's .exe is linked when it
  // runs here, like any game's.
  const knownWindows = playsOnConsole(provider)
    ? []
    : resolved.executables.filter(
        (item) =>
          item.platform === "windows" &&
          item.kind === "exe" &&
          !isEmulatorExe(item.value.trim()) &&
          (provider !== "battlenet" ||
            localByName.has(item.value.trim().toLowerCase())),
      );
  const exeCacheEntries: ExeCacheEntry[] = [];
  const scopedLinks: ScopedExeLink[] = [];
  const linked = new Set<string>();
  const linkedExeSources = new Set<GameSource>();

  const executableEvidence = new Map<
    string,
    {
      name: string;
      verified: boolean;
      ambiguous: boolean;
      identifierSource: "igdb" | "community";
    }
  >();
  for (const executable of knownWindows) {
    const name = executable.value.trim();
    if (!name.toLowerCase().endsWith(".exe")) continue;
    if (matchesProcessPatternSet(name, input.ignoredProcesses ?? new Set())) {
      continue;
    }
    const key = name.toLowerCase();
    const existing = executableEvidence.get(key);
    executableEvidence.set(key, {
      name: existing?.name ?? name,
      verified: Boolean(existing?.verified) || executable.verified,
      ambiguous: Boolean(existing?.ambiguous) || Boolean(executable.ambiguous),
      identifierSource:
        existing?.identifierSource === "igdb" ||
        executable.provenance === "igdb"
          ? "igdb"
          : "community",
    });
  }
  for (const executable of executableEvidence.values()) {
    const name = executable.name;
    linked.add(name);
    linkedExeSources.add(executable.identifierSource);
    if (isGenericExeName(name)) {
      // Game.exe names no game on its own: only this install's copy counts.
      if (installPath) {
        scopedLinks.push(
          toScopedLink(
            name,
            installPath,
            scanned.externalId,
            provider,
            game,
            executable.identifierSource,
            now,
          ),
        );
      }
    } else if (
      provider !== "battlenet" &&
      executable.verified &&
      (!executable.ambiguous || provider === "steam")
    ) {
      // Verified identifiers are local cache decisions. A Steam AppID also
      // makes an ambiguous basename user-specific; other providers must not.
      exeCacheEntries.push(
        toExeCache(
          name,
          scanned.externalId,
          provider,
          game,
          executable.identifierSource,
          now,
        ),
      );
      if (
        installPath &&
        (localByName.has(name.toLowerCase()) || executable.ambiguous)
      ) {
        scopedLinks.push(
          toScopedLink(
            name,
            installPath,
            scanned.externalId,
            provider,
            game,
            executable.identifierSource,
            now,
          ),
        );
      }
    } else if (installPath) {
      // Unverified evidence is only safe inside this provider installation.
      scopedLinks.push(
        toScopedLink(
          name,
          installPath,
          scanned.externalId,
          provider,
          game,
          executable.identifierSource,
          now,
        ),
      );
    }
  }

  if (
    input.selectedExecutable &&
    installPath &&
    !isEmulatorExe(input.selectedExecutable.fileName)
  ) {
    const selectedName = input.selectedExecutable.fileName;
    // Picking a locally installed file confirms where the known identifier
    // lives; it does not turn that same IGDB/community identifier into a
    // second custom match.
    if (!executableEvidence.has(selectedName.toLowerCase())) {
      linked.add(selectedName);
      linkedExeSources.add("custom");
      if (
        provider === "battlenet" ||
        manualExecutableNeedsScope(input.selectedExecutable)
      ) {
        scopedLinks.push(
          toCustomScopedLink(
            selectedName,
            installPath,
            scanned.externalId,
            provider,
            game,
            now,
          ),
        );
      } else {
        exeCacheEntries.push(
          toCustomExeCache(
            selectedName,
            scanned.externalId,
            provider,
            game,
            now,
          ),
        );
      }
    }
  }

  const entry: LibraryImportEntry = {
    provider,
    externalId: scanned.externalId,
    igdbId,
    gameId: game.id,
    source: game.source,
    name: game.name,
    coverUrl: game.coverUrl,
    importedAt: now,
    providerSeconds:
      scanned.playtimeSeconds === null
        ? null
        : Math.max(0, Math.floor(scanned.playtimeSeconds)),
    providerHasPlayedEvidence: scanned.hasPlayedEvidence,
    providerLastPlayedAt: scanned.lastPlayedUnix
      ? new Date(scanned.lastPlayedUnix * 1000).toISOString()
      : undefined,
    lastReadAt: now,
    linkedExeNames: [...linked],
    linkedExeSources: [...linkedExeSources],
    ...(scanned.consoleTitleIds?.length
      ? { consoleTitleIds: [...scanned.consoleTitleIds] }
      : {}),
  };
  if (input.account) entry.accounts = [readingOf(input.account, entry)];
  return {
    entry,
    metadata: game,
    preserveInstall: scanned.installationStatusUnknown,
    install:
      installPath && scanned.installed
        ? {
            provider,
            externalId: scanned.externalId,
            installPath,
            scannedAt: now,
          }
        : undefined,
    exeCacheEntries,
    scopedLinks,
    ...(input.partialRead ? { partialRead: true } : {}),
  };
}

function toExeCache(
  exeName: string,
  externalId: string,
  provider: LibraryProviderId,
  game: GameMetadata,
  identifierSource: "igdb" | "community",
  now: string,
): ExeCacheEntry {
  return {
    exeName,
    state: "matched",
    gameId: game.id,
    igdbId: game.igdbId,
    gameName: game.name,
    coverUrl: game.coverUrl,
    source: game.source,
    identifierSource,
    libraryProvider: provider,
    libraryExternalId: externalId,
    lastCheckedAt: now,
  };
}

function toScopedLink(
  exeName: string,
  pathPrefix: string,
  externalId: string,
  provider: LibraryProviderId,
  game: GameMetadata,
  identifierSource: "igdb" | "community",
  now: string,
): ScopedExeLink {
  return {
    exeName,
    pathPrefix,
    gameId: game.id,
    source: game.source,
    identifierSource,
    igdbId: game.igdbId!,
    gameName: game.name,
    coverUrl: game.coverUrl,
    provider,
    externalId,
    setAt: now,
  };
}

function toCustomExeCache(
  exeName: string,
  externalId: string,
  provider: LibraryProviderId,
  game: GameMetadata,
  now: string,
): ExeCacheEntry {
  return {
    exeName,
    state: "matched",
    gameId: customLocalGameId(exeName),
    igdbId: game.igdbId,
    gameName: game.name,
    coverUrl: game.coverUrl,
    source: "custom",
    identifierSource: "custom",
    lastCheckedAt: now,
    shareState: "unshared",
    libraryProvider: provider,
    libraryExternalId: externalId,
  };
}

function toCustomScopedLink(
  exeName: string,
  pathPrefix: string,
  externalId: string,
  provider: LibraryProviderId,
  game: GameMetadata,
  now: string,
): ScopedExeLink {
  return {
    exeName,
    pathPrefix,
    gameId: scopedLocalGameId(exeName, pathPrefix),
    source: "custom",
    identifierSource: "custom",
    igdbId: game.igdbId!,
    gameName: game.name,
    coverUrl: game.coverUrl,
    provider,
    externalId,
    setAt: now,
    shareState: "unshared",
  };
}
