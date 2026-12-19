import { persistAppState } from "../persistence";
import {
  createGameIdentityResolver,
  foldSessionsIntoArchive,
  gameMetadataKey,
  useAppStore,
  type ExeCacheEntry,
} from "../store";
import { scopedExeLinkKey } from "@playcounter/core/library/scopedLinks";
import { scopedLocalGameId } from "@playcounter/core/library/localGameIds";
import {
  libraryEntryKey,
  type LibraryImportCommit,
} from "@playcounter/core/library/types";
import {
  mergeProviderSeconds,
  mergeReading,
} from "@playcounter/core/library/accountReadings";
import { undismissLauncherGames } from "./libraryAutoAddState";
import {
  evaluateMilestones,
  moveAdjustmentsOnTop,
  recordedSecondsByGame,
} from "@playcounter/core/milestones";
import {
  CONSOLE_PROVIDERS,
  providerFloorKey,
  providerFloors,
  providerFloorsByKey,
  type ProviderFloor,
} from "@playcounter/core/library/playtimeFloor";
import { splitStoredSessions } from "@playcounter/core/sessionPersistence";
import type { Session } from "@playcounter/shared";
import {
  isRejectedGameFile,
  type RejectedGameFile,
} from "@playcounter/core/rejectedGameFiles";
import { getT } from "../i18n";
import { playedHere } from "../thisPc";

const t = getT("import");

export function commitLibraryImports(commits: readonly LibraryImportCommit[]) {
  const state = useAppStore.getState();
  const libraryImports = new Map(state.libraryImports);
  const libraryInstalls = new Map(state.libraryInstalls);
  const scopedExeLinks = new Map(state.scopedExeLinks);
  const exeCache = new Map(state.exeCache);
  const gameMetadata = new Map(state.gameMetadata);
  const backfillSessions: Session[] = [];
  const backfilledExecutables = new Set<string>();
  const now = new Date();
  // Games with a new launcher reading. Their PlayCounter snapshot is taken
  // once the sessions below are final.
  const floorsBefore = providerFloorsByKey(
    providerFloors(state.libraryImports.values()),
  );
  const readGames = new Set<string>();
  const consoleReadGames = new Set<string>();

  for (const original of commits) {
    const commit = withoutRejectedFiles(original, state.rejectedGameFiles);
    const key = libraryEntryKey(commit.entry.provider, commit.entry.externalId);
    const previous = libraryImports.get(key);
    // Each account keeps its own hours; the entry's total is their sum.
    const { accounts, ...hours } = mergeReading(
      previous,
      commit.entry,
      commit.partialRead,
    );
    const { accounts: _reading, ...read } = commit.entry;
    libraryImports.set(key, {
      ...read,
      importedAt: previous?.importedAt ?? commit.entry.importedAt,
      ...hours,
      linkedExeNames: uniqueExeNames([
        ...(previous?.linkedExeNames ?? []),
        ...commit.entry.linkedExeNames,
      ]),
      linkedExeSources: [
        ...new Set([
          ...(previous?.linkedExeSources ?? []),
          ...commit.entry.linkedExeSources,
        ]),
      ],
      recordedSecondsAtRead: previous?.recordedSecondsAtRead,
      ...(previous?.consoleTitleIds || commit.entry.consoleTitleIds
        ? {
            consoleTitleIds: [
              ...new Set([
                ...(previous?.consoleTitleIds ?? []),
                ...(commit.entry.consoleTitleIds ?? []),
              ]),
            ],
          }
        : {}),
      ...(accounts ? { accounts } : {}),
    });
    if (commit.entry.providerSeconds !== null)
      (CONSOLE_PROVIDERS.has(commit.entry.provider)
        ? consoleReadGames
        : readGames
      ).add(providerFloorKey(commit.entry));
    if (commit.install) libraryInstalls.set(key, commit.install);
    else if (!commit.preserveInstall) libraryInstalls.delete(key);
    gameMetadata.set(gameMetadataKey(commit.metadata), commit.metadata);
    for (const entry of commit.exeCacheEntries) {
      const existing = exeCache.get(entry.exeName.toLowerCase());
      if (commit.entry.provider !== "battlenet")
        addBackfillSession(
          backfillSessions,
          backfilledExecutables,
          existing,
          entry,
          now,
        );
      if (
        !existing ||
        existing.state !== "matched" ||
        existing.igdbId === entry.igdbId
      ) {
        exeCache.set(entry.exeName.toLowerCase(), entry);
      } else if (entry.source === "custom" && commit.install && entry.igdbId) {
        const fallback = {
          exeName: entry.exeName,
          pathPrefix: commit.install.installPath,
          gameId: scopedLocalGameId(entry.exeName, commit.install.installPath),
          source: "custom" as const,
          igdbId: entry.igdbId,
          gameName: entry.gameName ?? commit.metadata.name,
          coverUrl: entry.coverUrl ?? commit.metadata.coverUrl,
          provider: commit.entry.provider,
          externalId: commit.entry.externalId,
          setAt: entry.lastCheckedAt,
          shareState: entry.shareState ?? "unshared",
        };
        const fallbackKey = scopedExeLinkKey(
          fallback.exeName,
          fallback.pathPrefix,
        );
        if (fallbackKey) scopedExeLinks.set(fallbackKey, fallback);
      }
    }
    for (const link of commit.scopedLinks) {
      if (commit.entry.provider !== "battlenet")
        addBackfillSession(
          backfillSessions,
          backfilledExecutables,
          exeCache.get(link.exeName.toLowerCase()),
          {
            exeName: link.exeName,
            gameId: link.gameId,
            igdbId: link.igdbId,
            gameName: link.gameName,
            coverUrl: link.coverUrl,
            source: link.source,
          },
          now,
        );
      const linkKey = scopedExeLinkKey(link.exeName, link.pathPrefix);
      if (linkKey) scopedExeLinks.set(linkKey, link);
    }
  }

  const resolveIgdbId = createGameIdentityResolver(
    gameMetadata,
    exeCache,
    libraryImports,
  );
  const split = splitStoredSessions([
    ...backfillSessions,
    ...state.recentSessions,
  ]);
  const archive = foldSessionsIntoArchive(
    state.archivedSeconds,
    state.archivedGameSeconds,
    split.removed,
    state.archivedPlaythroughSeconds,
    state.archivedConsoleSeconds,
    state.archivedCounts,
    state.archivedPhoneGames,
  );
  const recorded = recordedSecondsByGame({
    sessions: split.kept,
    archivedGameSeconds: archive.archivedGameSeconds,
    archivedConsoleSeconds: archive.archivedConsoleSeconds,
    archivedPhoneGames: archive.archivedPhoneGames,
    resolveIgdbId,
  });
  const floorsAfter = providerFloorsByKey(
    providerFloors(libraryImports.values()),
  );
  // One snapshot per game and side: this PC's launchers form one combined
  // total, the console side (PlayStation) another.
  const setSnapshot = (gameKey: string, console: boolean, snapshot: number) => {
    for (const [key, entry] of libraryImports) {
      if (
        entry.providerSeconds === null ||
        providerFloorKey(entry) !== gameKey ||
        CONSOLE_PROVIDERS.has(entry.provider) !== console
      )
        continue;
      libraryImports.set(key, { ...entry, recordedSecondsAtRead: snapshot });
    }
  };
  const firstReadGames = new Set<string>();
  for (const gameKey of new Set([...readGames, ...consoleReadGames])) {
    const floor = floorsAfter[gameKey];
    if (!floor) continue;
    const before = floorsBefore[gameKey];
    if (!before) firstReadGames.add(gameKey);
    if (readGames.has(gameKey)) {
      setSnapshot(
        gameKey,
        false,
        recordedSecondsAtRead(
          before && {
            seconds: before.seconds - (before.console?.seconds ?? 0),
            recordedSecondsAtRead: recorded.secondsAtRead(before),
          },
          floor.seconds - (floor.console?.seconds ?? 0),
          recorded.thisPcSecondsFor(floor),
        ),
      );
    }
    if (consoleReadGames.has(gameKey) && floor.console) {
      setSnapshot(
        gameKey,
        true,
        recordedSecondsAtRead(
          before?.console && {
            seconds: before.console.seconds,
            recordedSecondsAtRead: recorded.consoleSecondsAtRead(before),
          },
          floor.console.seconds,
          recorded.consoleSecondsFor(gameKey),
        ),
      );
    }
  }
  // Hours typed in by hand before the first launcher read are not counted
  // twice: the higher of the shown total and the launcher total wins.
  const playtimeAdjustments = { ...state.playtimeAdjustments };
  moveAdjustmentsOnTop(playtimeAdjustments, firstReadGames, {
    sessions: split.kept,
    archivedGameSeconds: archive.archivedGameSeconds,
    archivedConsoleSeconds: archive.archivedConsoleSeconds,
    archivedPhoneGames: archive.archivedPhoneGames,
    providerFloors: providerFloors(libraryImports.values()),
    resolveIgdbId,
  });
  const milestoneResult = evaluateMilestones({
    sessions: split.kept,
    archivedSeconds: archive.archivedSeconds,
    archivedGameSeconds: archive.archivedGameSeconds,
    archivedConsoleSeconds: archive.archivedConsoleSeconds,
    archivedPhoneGames: archive.archivedPhoneGames,
    playtimeAdjustments,
    providerFloors: providerFloors(libraryImports.values()),
    verifiedContributions: state.contributionCounts.verified,
    verifiedEmulatorContributions: state.emulatorContributionCounts.verified,
    awardedMilestones: state.awardedMilestones,
    milestonesInitializedAt: state.milestonesInitializedAt,
    resolveIgdbId,
    now,
  });
  const revokedMilestones = new Set(milestoneResult.revokedMilestoneIds);
  const notifications = state.notifications.filter(
    (notification) => !revokedMilestones.has(notification.id),
  );
  const candidate = {
    ...state,
    libraryImports,
    libraryInstalls,
    scopedExeLinks,
    exeCache,
    gameMetadata,
    awardedMilestones: milestoneResult.awardedMilestones,
    milestonesInitializedAt: milestoneResult.milestonesInitializedAt,
    notifications,
    playtimeAdjustments,
    recentSessions: split.kept,
    archivedSeconds: archive.archivedSeconds,
    archivedGameSeconds: archive.archivedGameSeconds,
    archivedPlaythroughSeconds: archive.archivedPlaythroughSeconds,
    archivedConsoleSeconds: archive.archivedConsoleSeconds,
    archivedPhoneGames: archive.archivedPhoneGames,
    archivedCounts: archive.archivedCounts,
  };
  const result = persistAppState(candidate);
  if (result.status === "suspended")
    throw new Error(t("PlayCounter is being reset."));
  if (result.status === "failed") throw result.error;
  useAppStore.setState({
    libraryImports,
    libraryInstalls,
    scopedExeLinks,
    exeCache,
    gameMetadata,
    awardedMilestones: milestoneResult.awardedMilestones,
    milestonesInitializedAt: milestoneResult.milestonesInitializedAt,
    playtimeAdjustments,
    recentSessions: result.sessions,
    notifications: result.notifications,
    archivedSeconds: result.archivedSeconds,
    archivedGameSeconds: result.archivedGameSeconds,
    archivedPlaythroughSeconds: result.archivedPlaythroughSeconds,
    archivedConsoleSeconds: result.archivedConsoleSeconds,
    archivedPhoneGames: result.archivedPhoneGames,
    archivedCounts: result.archivedCounts,
  });
  // Importing a game again takes back an earlier removal.
  undismissLauncherGames(commits.map((commit) => commit.entry));
  return result;
}

export { mergeProviderSeconds };

/**
 * PlayCounter's time that the combined launcher total already holds. On a
 * game's first read that is all of it: the higher of the two counts. On a
 * later read (the same launcher again, or another one), the higher of the
 * shown total and the new combined launcher total becomes the new starting
 * point. So importing never lowers the total and never counts an hour twice.
 */
export function recordedSecondsAtRead(
  before: Pick<ProviderFloor, "seconds" | "recordedSecondsAtRead"> | undefined,
  launcherSeconds: number,
  recordedSeconds: number,
) {
  const recordedNow = Math.max(0, Math.round(recordedSeconds));
  if (before?.recordedSecondsAtRead === undefined) return recordedNow;
  const launcherGrowth = Math.max(
    0,
    Math.round(launcherSeconds) - before.seconds,
  );
  return Math.min(recordedNow, before.recordedSecondsAtRead + launcherGrowth);
}

function addBackfillSession(
  sessions: Session[],
  seen: Set<string>,
  existing: ExeCacheEntry | undefined,
  game: {
    exeName: string;
    gameId?: number;
    igdbId?: number;
    gameName?: string;
    coverUrl?: string;
    source?: "igdb" | "community" | "custom";
  },
  now: Date,
) {
  const key = game.exeName.toLowerCase();
  if (
    seen.has(key) ||
    existing?.state !== "unmatched" ||
    game.gameId === undefined ||
    !game.gameName
  ) {
    return;
  }
  const runningSince = existing.runningSince
    ? Date.parse(existing.runningSince)
    : Number.NaN;
  const openSeconds = Number.isFinite(runningSince)
    ? Math.max(0, (now.getTime() - runningSince) / 1000)
    : 0;
  const durationSeconds = Math.round(
    (existing.trackedSeconds ?? 0) + openSeconds,
  );
  if (durationSeconds < 60) return;
  seen.add(key);
  sessions.push({
    id: now.getTime() * 1_000 + sessions.length,
    gameId: game.gameId,
    igdbId: game.igdbId,
    gameName: game.gameName,
    coverUrl: game.coverUrl ?? "",
    source: game.source,
    exeName: game.exeName,
    startedAt: new Date(now.getTime() - durationSeconds * 1_000).toISOString(),
    endedAt: now.toISOString(),
    durationSeconds,
    ...(existing.countedElsewhere ? {} : playedHere()),
  });
}

// cs2.exe and CS2.exe are one file: a re-import in the server's spelling must
// not list it twice. The spelling already stored stays.
function uniqueExeNames(names: readonly string[]) {
  const unique = new Map<string, string>();
  for (const name of names) {
    const key = name.toLowerCase();
    if (!unique.has(key)) unique.set(key, name);
  }
  return [...unique.values()];
}

// A file the user said doesn't belong to this game stays off it, whatever the
// launcher or the server's known files say (see rejectedGameFiles.ts).
function withoutRejectedFiles(
  commit: LibraryImportCommit,
  rejected: readonly RejectedGameFile[],
): LibraryImportCommit {
  if (rejected.length === 0) return commit;
  const game = {
    gameId: commit.entry.gameId,
    source: commit.entry.source,
    igdbId: commit.entry.igdbId,
  };
  const keep = (exeName: string) =>
    !isRejectedGameFile(rejected, exeName, game);
  return {
    ...commit,
    entry: {
      ...commit.entry,
      linkedExeNames: commit.entry.linkedExeNames.filter(keep),
    },
    exeCacheEntries: commit.exeCacheEntries.filter((entry) =>
      keep(entry.exeName),
    ),
    scopedLinks: commit.scopedLinks.filter((link) => keep(link.exeName)),
  };
}
