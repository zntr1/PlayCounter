import type {
  ContributionStatus,
  GameSource,
  LibraryProviderId,
  Session,
} from "@playcounter/shared";
import { adapterFor } from "../emulators/registry";
import {
  emulatorMappingProvenance,
  emulatorSessionProvenance,
  type EmulatorMatchProvenance,
} from "../emulators/provenance";
import { gameSecondsKeys, gameSecondsRefFromKey } from "../gameSeconds";
import { matchesProcessPatternSet } from "../ignoredProcessPatterns";
import { isLaunchable } from "../launchable";
import { recordedSecondsByGame } from "../milestones";
import {
  adjustmentSecondsFor,
  effectiveTotalSeconds,
} from "../playtimeAdjustments";
import { isRejectedGameFile } from "../rejectedGameFiles";
import { sameData } from "../sameData";
import { playedMs } from "../sessionTime";
import type { ActiveSession, ExeCacheEntry, ReadExeCache } from "../gameTypes";
import {
  canonicalGameKey,
  canSwitchApprovedSuggestionToCommunity,
  createGameIdentityResolver,
  fileMatchSource,
  gameMetadataKey,
  resolvedCanonicalGameKey,
} from "../gameIdentity";
import type { HydratedState } from "../hydratePersistedState";
import type { GameAliasRef } from "../gameTypes";
import type { LibraryGameKind } from "../ui/libraryGameKind";
import {
  compareMyGames,
  dateMs,
  earliestAddedAt,
  mergeLastPlayedEvidence,
  shouldPromoteActiveGame,
} from "../ui/myGamesSort";
import {
  providerFloorKey,
  providerFloors,
  providerFloorsByKey,
} from "./playtimeFloor";
import {
  libraryEntryKey,
  type LibraryImportEntry,
  type LibraryInstallEntry,
} from "./types";

/* The list of games My Games shows: one card per game, its playtime counted
 * from sessions, folded time, adjustments and launcher imports. Built from
 * the app's state alone, so a page without My Games (the web library) counts
 * the same as My Games does. */

export type GameSummary = {
  kind: LibraryGameKind;
  gameId: number;
  igdbId?: number;
  name: string;
  coverUrl: string;
  source: GameSource | null;
  sources: GameSource[];
  emulatorSources?: GameSource[];
  emulatorApproval?: EmulatorMatchProvenance["approval"];
  hasExplicitIdentifierSource?: boolean;
  aliases: GameAliasRef[];
  communitySuggestionId?: number;
  communitySuggestionVerified?: boolean;
  communitySuggestionStatus?: ContributionStatus;
  communitySuggestionNote?: string;
  communitySuggestionExeName?: string;
  communityUpgradeExeName?: string;
  communityUpgradeGameName?: string;
  totalSeconds: number;
  sessionSeconds: number;
  archivedSeconds: number;
  adjustmentSeconds: number;
  recordedSeconds: number;
  sessionCount: number;
  /** A player can mark a phone game even before the first session. */
  mobile?: boolean;
  /** Measured on the device, never inferred from an import or a manual edit. */
  phoneSeconds?: number;
  historyGameKey: string | null;
  lastPlayedAt: string;
  hasLastPlayedEvidence?: boolean;
  activeStartedAt?: string;
  /** A session runs right now (activeStartedAt waits 30 seconds). */
  playingNow?: boolean;
  addedAt?: string;
  exeNames: string[];
  /** Per file (lowercase): its last real run as this game on this PC. */
  exeLastRanAt?: Record<string, string>;
  /** Files (lowercase) running as this game right now. */
  exeRunningNow?: string[];
  emulatorLabels: string[];
  emulatorIds: string[];
  emulatorContentKeys: string[];
  libraryImports: Array<{
    provider: LibraryProviderId;
    externalId: string;
    installed: boolean;
    entry: LibraryImportEntry;
    install?: LibraryInstallEntry;
  }>;
  providerFloorSeconds: number;
  /** PlayCounter time since the launcher read, added on top of it. */
  trackedSinceImportSeconds?: number;
  /** Play can start it; see isLaunchable. Absent on tour sample games. */
  launchable?: boolean;
};

/** What the list is built from: the app's state and what My Games derives
 *  from it (see ownGamesFromState). */
export type OwnGamesInput = {
  sessions: HydratedState["recentSessions"];
  activeSessions: HydratedState["activeSessions"];
  archivedGameSeconds: HydratedState["archivedGameSeconds"];
  archivedPhoneGames?: HydratedState["archivedPhoneGames"];
  blacklist: HydratedState["blacklist"];
  userIgnoredProcesses: ReadonlySet<string>;
  exeCache: ReadExeCache["exeCache"];
  scopedExeLinks: HydratedState["scopedExeLinks"];
  rejectedGameFiles: HydratedState["rejectedGameFiles"];
  hydratedGameMetadata: HydratedState["gameMetadata"];
  libraryImports: HydratedState["libraryImports"];
  libraryInstalls: HydratedState["libraryInstalls"];
  playcounterLibrary: HydratedState["playcounterLibrary"];
  playtimeAdjustments: HydratedState["playtimeAdjustments"];
  emulatorMappings: HydratedState["emulatorMappings"];
  launchTargets: HydratedState["launchTargets"];
  manualLaunchTargets: HydratedState["manualLaunchTargets"];
  emulatorAutoLaunchTargets: HydratedState["emulatorAutoLaunchTargets"];
  emulatorManualLaunchTargets: HydratedState["emulatorManualLaunchTargets"];
  resolveIgdbId: ReturnType<typeof createGameIdentityResolver>;
  providerFloorByGame: ReturnType<typeof providerFloorsByKey>;
  recordedByGame: ReturnType<typeof recordedSecondsByGame>;
  /** When a running game counts as played for the "recent" order. */
  recentSortNow: number;
};

function matchedEntriesByGame(
  entries: ExeCacheEntry[],
  resolveIgdbId: ReturnType<typeof createGameIdentityResolver>,
) {
  const byGameId = new Map<string, ExeCacheEntry[]>();

  for (const entry of entries) {
    if (entry.state !== "matched" || !entry.gameId) continue;
    const key = resolvedCanonicalGameKey(
      {
        gameId: entry.gameId,
        source: entry.source,
        igdbId: entry.igdbId,
        gameName: entry.gameName,
        coverUrl: entry.coverUrl,
      },
      resolveIgdbId,
    );
    const grouped = byGameId.get(key) ?? [];
    grouped.push(entry);
    byGameId.set(key, grouped);
  }

  return byGameId;
}

function fallbackGameName(exeName: string) {
  return exeName.replace(/\.exe$/i, "");
}

// Windows file names ignore case: cs2.exe and CS2.exe are one file, listed
// once. The spelling seen first stays; sessions come first, so it is the name
// the file ran as.
function hasExeName(exeNames: readonly string[], exeName: string) {
  const key = exeName.toLowerCase();
  return exeNames.some((name) => name.toLowerCase() === key);
}

function sourceRank(source: GameSource | null | undefined) {
  return source === "igdb" ? 0 : source === "community" ? 1 : 2;
}

function activeDurationSeconds(activeSession: ActiveSession) {
  return Math.round(
    playedMs(activeSession, Date.parse(activeSession.checkpointedAt)) / 1000,
  );
}

export function buildOwnGames({
  activeSessions,
  archivedGameSeconds,
  archivedPhoneGames = {},
  blacklist,
  exeCache,
  emulatorAutoLaunchTargets,
  emulatorManualLaunchTargets,
  emulatorMappings,
  hydratedGameMetadata,
  launchTargets,
  libraryImports,
  libraryInstalls,
  manualLaunchTargets,
  playcounterLibrary,
  playtimeAdjustments,
  providerFloorByGame,
  recentSortNow,
  recordedByGame,
  rejectedGameFiles,
  resolveIgdbId,
  scopedExeLinks,
  sessions,
  userIgnoredProcesses,
}: OwnGamesInput): GameSummary[] {
  const ignoredExeNames = new Set([...userIgnoredProcesses, ...blacklist]);
  const isIgnored = (exeName: string) =>
    matchesProcessPatternSet(exeName, ignoredExeNames);
  // "It doesn't belong to <game>": its sessions stay in History, but the file
  // is no longer listed as the game's.
  const isRejectedFor = (summary: GameSummary, exeName: string) =>
    rejectedGameFiles.length > 0 &&
    [
      {
        gameId: summary.gameId,
        source: summary.source,
        igdbId: summary.igdbId,
      },
      ...summary.aliases,
    ].some((game) => isRejectedGameFile(rejectedGameFiles, exeName, game));
  const metadata = matchedEntriesByGame(
    [
      ...exeCache.values(),
      ...[...scopedExeLinks.values()].map<ExeCacheEntry>((link) => ({
        exeName: link.exeName,
        state: "matched",
        gameId: link.gameId,
        igdbId: link.igdbId,
        gameName: link.gameName,
        coverUrl: link.coverUrl,
        source: link.source,
        identifierSource: link.identifierSource,
        pendingCommunityGame: link.pendingCommunityGame,
        communitySuggestionId: link.communitySuggestionId,
        communitySuggestionVerified: link.communitySuggestionVerified,
        communitySuggestionStatus: link.communitySuggestionStatus,
        communitySuggestionNote: link.communitySuggestionNote,
        shareState: link.shareState,
        lastCheckedAt: link.setAt,
        addedAt: link.setAt,
      })),
    ].filter((entry) => !isIgnored(entry.exeName)),
    resolveIgdbId,
  );
  const summaries = new Map<string, GameSummary>();
  const summariesWithPlayEvidence = new Set<string>();

  const mergeEmulatorProvenance = (
    summary: GameSummary,
    provenance: EmulatorMatchProvenance,
  ) => {
    if (provenance.source) {
      summary.emulatorSources ??= [];
      if (!summary.emulatorSources.includes(provenance.source)) {
        summary.emulatorSources.push(provenance.source);
      }
    }
    summary.emulatorApproval ??= provenance.approval;
  };

  const addAlias = (
    summary: GameSummary,
    gameId: number,
    source: GameSource | null | undefined,
    identifierSource?: GameSource | null,
  ) => {
    const normalizedSource = source ?? null;
    if (
      !summary.aliases.some(
        (alias) => alias.gameId === gameId && alias.source === normalizedSource,
      )
    ) {
      summary.aliases.push({ gameId, source: normalizedSource });
    }
    const badgeSource =
      identifierSource === undefined
        ? summary.hasExplicitIdentifierSource
          ? null
          : source
        : identifierSource;
    if (badgeSource && !summary.sources.includes(badgeSource)) {
      summary.sources.push(badgeSource);
      summary.sources.sort(
        (left, right) => sourceRank(left) - sourceRank(right),
      );
    }
    const primary = [...summary.aliases].sort(
      (left, right) => sourceRank(left.source) - sourceRank(right.source),
    )[0];
    if (primary) {
      summary.gameId = primary.gameId;
      summary.source = primary.source;
    }
  };

  const mergeEntry = (summary: GameSummary, entry: ExeCacheEntry) => {
    summary.addedAt = earliestAddedAt(summary.addedAt, entry.addedAt);
    if (entry.gameId !== undefined) {
      // A card with files is badged by who matched each file, never by the
      // metadata source its sessions would lend it. A file matched while
      // running has no identifierSource: its source is who matched it.
      if (!summary.hasExplicitIdentifierSource) {
        summary.sources = [];
        summary.hasExplicitIdentifierSource = true;
      }
      addAlias(
        summary,
        entry.gameId,
        entry.source,
        fileMatchSource(entry) ?? null,
      );
    }
    summary.igdbId ??= entry.igdbId;
    if (!hasExeName(summary.exeNames, entry.exeName)) {
      if (entry.source === summary.source)
        summary.exeNames.unshift(entry.exeName);
      else summary.exeNames.push(entry.exeName);
    }
    summary.communitySuggestionId ??= entry.communitySuggestionId;
    summary.communitySuggestionVerified ??= entry.communitySuggestionVerified;
    summary.communitySuggestionStatus ??= entry.communitySuggestionStatus;
    summary.communitySuggestionNote ??= entry.communitySuggestionNote;
    if (canSwitchApprovedSuggestionToCommunity(entry)) {
      summary.communitySuggestionExeName ??= entry.exeName;
    }
    if (entry.communityUpgradeGame) {
      summary.communityUpgradeExeName ??= entry.exeName;
      summary.communityUpgradeGameName ??= entry.communityUpgradeGame.name;
    }
  };

  const createSummary = (params: {
    gameId: number;
    igdbId?: number;
    name: string;
    coverUrl: string;
    source?: GameSource | null;
    lastPlayedAt: string;
    exeName: string;
    historyGameKey?: string | null;
  }): GameSummary => ({
    kind: "tracked",
    gameId: params.gameId,
    igdbId: params.igdbId,
    name: params.name,
    coverUrl: params.coverUrl,
    source: params.source ?? null,
    // Identity aliases and match badges are collected independently below.
    sources: [],
    aliases: [{ gameId: params.gameId, source: params.source ?? null }],
    totalSeconds: 0,
    sessionSeconds: 0,
    archivedSeconds: 0,
    adjustmentSeconds: 0,
    recordedSeconds: 0,
    sessionCount: 0,
    historyGameKey: params.historyGameKey ?? null,
    lastPlayedAt: params.lastPlayedAt,
    exeNames: params.exeName ? [params.exeName] : [],
    emulatorLabels: [],
    emulatorIds: [],
    emulatorContentKeys: [],
    libraryImports: [],
    providerFloorSeconds: 0,
  });

  const addSavedSession = (session: Session, historyOnly: boolean) => {
    // Sony's id of the copy (PPSA04609_00) stands where the file would: a
    // console session adds no file name and no file badge.
    // Nor does play on the iPhone, which has no file at all.
    const consoleSession =
      session.origin === "playstation" || session.origin === "iphone";

    const hydratedMeta =
      session.source === "igdb" || session.source === "community"
        ? hydratedGameMetadata.get(
            gameMetadataKey({ id: session.gameId, source: session.source }),
          )
        : (hydratedGameMetadata.get(`igdb:${session.gameId}`) ??
          hydratedGameMetadata.get(`community:${session.gameId}`));
    const resolvedSource = session.source ?? hydratedMeta?.source ?? null;
    const resolvedIgdbId = resolveIgdbId(
      session.gameId,
      resolvedSource,
      session.gameName,
    );
    const igdbId =
      resolvedIgdbId === null
        ? undefined
        : (session.igdbId ??
          hydratedMeta?.igdbId ??
          resolvedIgdbId ??
          undefined);
    const summaryKey = resolvedCanonicalGameKey({
      gameId: session.gameId,
      source: resolvedSource,
      igdbId,
      gameName: session.gameName,
      coverUrl: session.coverUrl,
    });
    let existing = summaries.get(summaryKey);
    if (historyOnly && !existing) return;
    const gameEntries = metadata.get(summaryKey) ?? [];
    const gameMeta =
      gameEntries.find(
        (entry) =>
          entry.exeName.toLowerCase() === session.exeName.toLowerCase(),
      ) ?? gameEntries[0];
    const endedOrStartedAt = session.endedAt ?? session.startedAt;

    if (!existing) {
      existing = createSummary({
        gameId: session.gameId,
        igdbId,
        name:
          session.gameName ??
          gameMeta?.gameName ??
          hydratedMeta?.name ??
          fallbackGameName(session.exeName),
        coverUrl:
          session.coverUrl ??
          gameMeta?.coverUrl ??
          hydratedMeta?.coverUrl ??
          "",
        source: resolvedSource,
        lastPlayedAt: endedOrStartedAt,
        exeName: consoleSession ? "" : session.exeName,
        historyGameKey: summaryKey,
      });
      summaries.set(summaryKey, existing);
    }
    const badge =
      historyOnly || session.emulator || consoleSession ? null : undefined;
    addAlias(existing, session.gameId, session.source, badge);
    if (session.source !== resolvedSource) {
      addAlias(existing, session.gameId, resolvedSource, badge);
    }
    existing.addedAt = earliestAddedAt(existing.addedAt, session.startedAt);
    existing.sessionSeconds += session.durationSeconds ?? 0;
    existing.sessionCount += 1;
    existing.historyGameKey = summaryKey;
    existing.lastPlayedAt = mergeLastPlayedEvidence(
      existing.lastPlayedAt,
      endedOrStartedAt,
      summariesWithPlayEvidence.has(summaryKey),
    );
    summariesWithPlayEvidence.add(summaryKey);
    if (historyOnly) return;

    for (const entry of gameEntries) mergeEntry(existing, entry);
    if (session.origin === "iphone") {
      existing.mobile = true;
      existing.phoneSeconds =
        (existing.phoneSeconds ?? 0) + (session.durationSeconds ?? 0);
    }
    // Proof a file ran here. A manual session only borrows a file name, and
    // an emulator session names the emulator, not a file of this game.
    if (session.origin !== "manual" && !consoleSession && !session.emulator) {
      const exeKey = session.exeName.toLowerCase();
      existing.exeLastRanAt ??= {};
      const previous = existing.exeLastRanAt[exeKey];
      if (
        previous === undefined ||
        dateMs(endedOrStartedAt) > dateMs(previous)
      ) {
        existing.exeLastRanAt[exeKey] = endedOrStartedAt;
      }
    }
    existing.communitySuggestionId ??=
      session.communitySuggestionId ?? gameMeta?.communitySuggestionId;
    existing.communitySuggestionVerified ??=
      session.communitySuggestionVerified ??
      gameMeta?.communitySuggestionVerified;
    existing.communitySuggestionStatus ??=
      session.communitySuggestionStatus ?? gameMeta?.communitySuggestionStatus;
    existing.communitySuggestionNote ??=
      session.communitySuggestionNote ?? gameMeta?.communitySuggestionNote;
    if (
      canSwitchApprovedSuggestionToCommunity({
        source: session.source ?? gameMeta?.source,
        communitySuggestionId:
          session.communitySuggestionId ?? gameMeta?.communitySuggestionId,
        communitySuggestionVerified:
          session.communitySuggestionVerified ??
          gameMeta?.communitySuggestionVerified,
      })
    ) {
      existing.communitySuggestionExeName ??= session.exeName;
    }
    if (!consoleSession && !hasExeName(existing.exeNames, session.exeName)) {
      existing.exeNames.push(session.exeName);
    }
    if (session.emulator) {
      mergeEmulatorProvenance(
        existing,
        emulatorSessionProvenance(
          session,
          emulatorMappings.get(session.emulator.contentKey),
        ),
      );
      const label = `${session.emulator.label} · ${session.emulator.display}`;
      if (!existing.emulatorLabels.includes(label)) {
        existing.emulatorLabels.push(label);
      }
      if (!existing.emulatorIds.includes(session.emulator.emulatorId)) {
        existing.emulatorIds.push(session.emulator.emulatorId);
      }
    }
  };

  // An ignored file cannot put a game in My Games. Count its saved sessions
  // once the other files, imports and library entries have established visibility.
  const ignoredHistory: Session[] = [];
  for (const session of sessions) {
    if (isIgnored(session.exeName)) ignoredHistory.push(session);
    else addSavedSession(session, false);
  }

  const activeSecondsBySummary = new Map<GameSummary, number>();
  for (const activeSession of activeSessions) {
    if (isIgnored(activeSession.exeName)) continue;

    const activeSeconds = activeDurationSeconds(activeSession);
    const promoteForRecentSort = shouldPromoteActiveGame(
      activeSession.startedAt,
      recentSortNow,
    );
    const hydratedMeta =
      activeSession.source === "igdb" || activeSession.source === "community"
        ? hydratedGameMetadata.get(
            gameMetadataKey({
              id: activeSession.gameId,
              source: activeSession.source,
            }),
          )
        : (hydratedGameMetadata.get(`igdb:${activeSession.gameId}`) ??
          hydratedGameMetadata.get(`community:${activeSession.gameId}`));
    const resolvedSource = activeSession.source ?? hydratedMeta?.source ?? null;
    const resolvedIgdbId = resolveIgdbId(
      activeSession.gameId,
      resolvedSource,
      activeSession.gameName,
    );
    const igdbId =
      resolvedIgdbId === null
        ? undefined
        : (activeSession.igdbId ??
          hydratedMeta?.igdbId ??
          resolvedIgdbId ??
          undefined);
    const summaryKey = resolvedCanonicalGameKey({
      gameId: activeSession.gameId,
      source: resolvedSource,
      igdbId,
      gameName: activeSession.gameName,
      coverUrl: activeSession.coverUrl,
    });
    const gameEntries = metadata.get(summaryKey) ?? [];
    const previousLibraryTimestamp = gameEntries.reduce<string | null>(
      (latest, entry) =>
        latest === null || Date.parse(entry.lastCheckedAt) > Date.parse(latest)
          ? entry.lastCheckedAt
          : latest,
      null,
    );
    let existing = summaries.get(summaryKey);

    if (!existing) {
      existing = createSummary({
        gameId: activeSession.gameId,
        igdbId,
        name: activeSession.gameName || hydratedMeta?.name || "",
        coverUrl: activeSession.coverUrl || hydratedMeta?.coverUrl || "",
        source: resolvedSource,
        lastPlayedAt:
          promoteForRecentSort || previousLibraryTimestamp === null
            ? activeSession.checkpointedAt
            : previousLibraryTimestamp,
        exeName: activeSession.console ? "" : activeSession.exeName,
      });
      summaries.set(summaryKey, existing);
    }
    // As for saved sessions: Sony's copy id is no file of the game.
    addAlias(
      existing,
      activeSession.gameId,
      activeSession.source,
      activeSession.emulator || activeSession.console ? null : undefined,
    );
    if (activeSession.source !== resolvedSource) {
      addAlias(
        existing,
        activeSession.gameId,
        resolvedSource,
        activeSession.emulator || activeSession.console ? null : undefined,
      );
    }
    for (const entry of gameEntries) {
      mergeEntry(existing, entry);
    }
    existing.addedAt = earliestAddedAt(
      existing.addedAt,
      activeSession.startedAt,
    );
    // Not new any more from the first second: it is being played.
    existing.playingNow = true;
    existing.sessionSeconds += activeSeconds;
    activeSecondsBySummary.set(
      existing,
      (activeSecondsBySummary.get(existing) ?? 0) + activeSeconds,
    );
    // A timer only borrows the file name; the file is not running.
    if (
      !activeSession.emulator &&
      !activeSession.timer &&
      !activeSession.console
    ) {
      existing.exeRunningNow ??= [];
      existing.exeRunningNow.push(activeSession.exeName.toLowerCase());
    }
    if (promoteForRecentSort) {
      existing.lastPlayedAt = activeSession.checkpointedAt;
      summariesWithPlayEvidence.add(summaryKey);
      if (
        existing.activeStartedAt === undefined ||
        Date.parse(activeSession.startedAt) >
          Date.parse(existing.activeStartedAt)
      ) {
        existing.activeStartedAt = activeSession.startedAt;
      }
    }
    existing.communitySuggestionId ??= activeSession.communitySuggestionId;
    existing.communitySuggestionVerified ??=
      activeSession.communitySuggestionVerified;
    existing.communitySuggestionStatus ??=
      activeSession.communitySuggestionStatus;
    existing.communitySuggestionNote ??= activeSession.communitySuggestionNote;
    if (canSwitchApprovedSuggestionToCommunity(activeSession)) {
      existing.communitySuggestionExeName ??= activeSession.exeName;
    }
    if (
      !activeSession.console &&
      !hasExeName(existing.exeNames, activeSession.exeName)
    ) {
      existing.exeNames.push(activeSession.exeName);
    }
    if (activeSession.emulator) {
      mergeEmulatorProvenance(
        existing,
        emulatorSessionProvenance(
          activeSession,
          emulatorMappings.get(activeSession.emulator.contentKey),
        ),
      );
      const label = `${activeSession.emulator.label} · ${activeSession.emulator.display}`;
      if (!existing.emulatorLabels.includes(label)) {
        existing.emulatorLabels.push(label);
      }
      if (!existing.emulatorIds.includes(activeSession.emulator.emulatorId)) {
        existing.emulatorIds.push(activeSession.emulator.emulatorId);
      }
    }
  }

  for (const [summaryKey, gameEntries] of metadata) {
    for (const gameMeta of gameEntries) {
      if (gameMeta.gameId === undefined) continue;
      let summary = summaries.get(summaryKey);
      if (!summary) {
        summary = createSummary({
          gameId: gameMeta.gameId,
          igdbId: gameMeta.igdbId,
          name: gameMeta.gameName ?? fallbackGameName(gameMeta.exeName),
          coverUrl: gameMeta.coverUrl ?? "",
          source: gameMeta.source,
          lastPlayedAt: gameMeta.lastCheckedAt,
          exeName: gameMeta.exeName,
        });
        summaries.set(summaryKey, summary);
      }
      mergeEntry(summary, gameMeta);
    }
  }

  for (const entry of playcounterLibrary.values()) {
    const summaryKey = `igdb#${entry.igdbId}`;
    let summary = summaries.get(summaryKey);
    if (!summary) {
      summary = createSummary({
        gameId: entry.gameId,
        igdbId: entry.igdbId,
        name: entry.name,
        coverUrl: entry.coverUrl,
        source: entry.source,
        lastPlayedAt: entry.lastPlayedAt ?? entry.addedAt,
        exeName: "",
        historyGameKey: summaryKey,
      });
      summaries.set(summaryKey, summary);
    }
    addAlias(summary, entry.gameId, entry.source, null);
    summary.addedAt = earliestAddedAt(summary.addedAt, entry.addedAt);
    for (const alias of entry.aliases ?? []) {
      addAlias(summary, alias.gameId, alias.source, null);
    }
    if (entry.lastPlayedAt) {
      summary.lastPlayedAt = mergeLastPlayedEvidence(
        summary.lastPlayedAt,
        entry.lastPlayedAt,
        summariesWithPlayEvidence.has(summaryKey),
      );
      summariesWithPlayEvidence.add(summaryKey);
    }
  }

  for (const entry of libraryImports.values()) {
    const summaryKey = `igdb#${entry.igdbId}`;
    let summary = summaries.get(summaryKey);
    if (!summary) {
      summary = createSummary({
        gameId: entry.gameId,
        igdbId: entry.igdbId,
        name: entry.name,
        coverUrl: entry.coverUrl,
        source: null,
        lastPlayedAt: entry.providerLastPlayedAt ?? entry.importedAt,
        exeName: entry.linkedExeNames[0] ?? "",
        historyGameKey: summaryKey,
      });
      summaries.set(summaryKey, summary);
    }
    summary.addedAt = earliestAddedAt(summary.addedAt, entry.importedAt);
    if (entry.providerLastPlayedAt) {
      summary.lastPlayedAt = mergeLastPlayedEvidence(
        summary.lastPlayedAt,
        entry.providerLastPlayedAt,
        summariesWithPlayEvidence.has(summaryKey),
      );
      summariesWithPlayEvidence.add(summaryKey);
    }
    if (
      !summary.aliases.some(
        (alias) =>
          alias.gameId === entry.gameId && alias.source === entry.source,
      )
    ) {
      summary.aliases.push({ gameId: entry.gameId, source: entry.source });
    }
    for (const source of entry.linkedExeSources) {
      addAlias(summary, entry.gameId, entry.source, source);
    }
    if (summary.source === null) {
      summary.gameId = entry.gameId;
      summary.source = entry.source;
    }
    summary.igdbId = entry.igdbId;
    summary.name ||= entry.name;
    summary.coverUrl ||= entry.coverUrl;
    for (const exeName of entry.linkedExeNames) {
      if (!hasExeName(summary.exeNames, exeName)) {
        summary.exeNames.push(exeName);
      }
    }
    if (
      !summary.libraryImports.some(
        (item) =>
          item.provider === entry.provider &&
          item.externalId === entry.externalId,
      )
    ) {
      const key = libraryEntryKey(entry.provider, entry.externalId);
      const install = libraryInstalls.get(key);
      summary.libraryImports.push({
        provider: entry.provider,
        externalId: entry.externalId,
        installed: Boolean(install),
        entry,
        install,
      });
    }
  }

  for (const mapping of emulatorMappings.values()) {
    if (
      mapping.decision !== "game" ||
      mapping.gameId === undefined ||
      !adapterFor(mapping.emulatorId)
    ) {
      continue;
    }
    const source = mapping.source ?? null;
    const summaryKey = resolvedCanonicalGameKey(
      {
        gameId: mapping.gameId,
        source,
        igdbId: mapping.igdbId,
        gameName: mapping.gameName,
        coverUrl: mapping.coverUrl,
      },
      resolveIgdbId,
    );
    let summary = summaries.get(summaryKey);
    if (!summary) {
      summary = createSummary({
        gameId: mapping.gameId,
        igdbId: mapping.igdbId,
        name: mapping.gameName ?? mapping.display,
        coverUrl: mapping.coverUrl ?? "",
        source,
        lastPlayedAt: mapping.lastSeenAt,
        exeName: "",
        historyGameKey: summaryKey,
      });
      summaries.set(summaryKey, summary);
    }
    addAlias(summary, mapping.gameId, source, null);
    summary.addedAt = earliestAddedAt(summary.addedAt, mapping.decidedAt);
    mergeEmulatorProvenance(summary, emulatorMappingProvenance(mapping));
    if (!summary.emulatorContentKeys.includes(mapping.contentKey)) {
      summary.emulatorContentKeys.push(mapping.contentKey);
    }
    if (!summary.emulatorIds.includes(mapping.emulatorId)) {
      summary.emulatorIds.push(mapping.emulatorId);
    }
    const label = `${mapping.label} · ${mapping.display}`;
    if (!summary.emulatorLabels.includes(label)) {
      summary.emulatorLabels.push(label);
    }
  }

  for (const [key, phone] of Object.entries(archivedPhoneGames)) {
    const ref = gameSecondsRefFromKey(key);
    if (!ref || !archivedGameSeconds[key]) continue;
    const resolved = resolveIgdbId(ref.gameId, ref.source, phone.gameName);
    const igdbId = resolved === null ? undefined : (phone.igdbId ?? resolved);
    const summaryKey = canonicalGameKey({ ...ref, igdbId });
    let summary = summaries.get(summaryKey);
    if (!summary) {
      summary = createSummary({
        ...ref,
        igdbId,
        name: phone.gameName,
        coverUrl: phone.coverUrl,
        lastPlayedAt: phone.lastPlayedAt,
        exeName: "",
      });
      summaries.set(summaryKey, summary);
    }
    addAlias(summary, ref.gameId, ref.source, null);
    summary.lastPlayedAt = mergeLastPlayedEvidence(
      summary.lastPlayedAt,
      phone.lastPlayedAt,
      summariesWithPlayEvidence.has(summaryKey),
    );
    summariesWithPlayEvidence.add(summaryKey);
    summary.mobile = true;
    summary.phoneSeconds =
      (summary.phoneSeconds ?? 0) +
      Math.min(phone.seconds, archivedGameSeconds[key]);
  }

  for (const session of ignoredHistory) addSavedSession(session, true);

  const consumedKeys = new Set<string>();
  for (const summary of summaries.values()) {
    if (rejectedGameFiles.length > 0 || ignoredExeNames.size > 0) {
      summary.exeNames = summary.exeNames.filter(
        (exeName) => !isIgnored(exeName) && !isRejectedFor(summary, exeName),
      );
    }
    // Native/imported evidence can coexist with an emulator route for the
    // same game. Keep both; never add IGDB merely for the metadata namespace.
    const emulatorSources = summary.emulatorSources ?? [];
    summary.emulatorSources = emulatorSources.filter(
      (source) => !summary.sources.includes(source),
    );
    summary.sources = [
      ...new Set([...summary.sources, ...emulatorSources]),
    ].sort((left, right) => sourceRank(left) - sourceRank(right));
    const keys = gameSecondsKeys(summary.aliases).filter((key) => {
      if (consumedKeys.has(key)) return false;
      consumedKeys.add(key);
      return true;
    });
    summary.archivedSeconds = keys.reduce(
      (total, key) => total + Math.max(0, archivedGameSeconds[key] ?? 0),
      0,
    );
    summary.adjustmentSeconds = adjustmentSecondsFor(playtimeAdjustments, keys);
    summary.recordedSeconds = summary.sessionSeconds + summary.archivedSeconds;
    const summaryKey = providerFloorKey(summary);
    summary.hasLastPlayedEvidence = summariesWithPlayEvidence.has(summaryKey);
    const providerFloor = providerFloorByGame[summaryKey];
    summary.providerFloorSeconds = providerFloor?.seconds ?? 0;
    summary.trackedSinceImportSeconds = recordedByGame.secondsSinceRead(
      providerFloor,
      activeSecondsBySummary.get(summary) ?? 0,
    );
    summary.totalSeconds = effectiveTotalSeconds(
      summary.recordedSeconds,
      summary.adjustmentSeconds,
      summary.providerFloorSeconds,
      summary.trackedSinceImportSeconds,
    );
    summary.launchable = isLaunchable(summary, {
      launchTargets,
      manualLaunchTargets,
      exeCache,
      scopedExeLinks,
      emulatorMappings,
      emulatorAutoLaunchTargets,
      emulatorManualLaunchTargets,
    });
  }

  return [...summaries.values()].sort((left, right) =>
    compareMyGames(left, right, "recent"),
  );
}

/** The list built again (buildOwnGames makes every game anew), with every
 *  game that did not change taken from the earlier list, as the same object:
 *  its card is not drawn again. The earlier list itself when no game changed
 *  and the order is the same. */
export function keepUnchangedGames(
  previous: GameSummary[],
  next: GameSummary[],
): GameSummary[] {
  if (previous.length === 0) return next;
  const earlier = new Map(
    previous.map((game) => [canonicalGameKey(game), game]),
  );
  let sameList = previous.length === next.length;
  const kept = next.map((game, index) => {
    const before = earlier.get(canonicalGameKey(game));
    const keep = before !== undefined && sameData(before, game) ? before : game;
    if (keep !== previous[index]) sameList = false;
    return keep;
  });
  return sameList ? previous : kept;
}

/** What the list is counted from: the loaded library, and the programs this
 *  PC ignores. */
export type OwnGamesState = ReadExeCache &
  Pick<
    HydratedState,
    | "activeSessions"
    | "archivedConsoleSeconds"
    | "archivedPhoneGames"
    | "gameJournals"
    | "archivedGameSeconds"
    | "blacklist"
    | "emulatorAutoLaunchTargets"
    | "emulatorManualLaunchTargets"
    | "emulatorMappings"
    | "gameMetadata"
    | "launchTargets"
    | "libraryImports"
    | "libraryInstalls"
    | "manualLaunchTargets"
    | "playcounterLibrary"
    | "playtimeAdjustments"
    | "recentSessions"
    | "rejectedGameFiles"
    | "scopedExeLinks"
  > & { userIgnoredProcesses: ReadonlySet<string> };

/** The list from the app's state, derived the way My Games derives it. */
export function ownGamesFromState(
  state: OwnGamesState,
  now = Date.now(),
): GameSummary[] {
  const resolveIgdbId = createGameIdentityResolver(
    state.gameMetadata,
    state.exeCache,
    state.libraryImports,
  );
  const games = buildOwnGames({
    sessions: state.recentSessions,
    activeSessions: state.activeSessions,
    archivedGameSeconds: state.archivedGameSeconds,
    archivedPhoneGames: state.archivedPhoneGames,
    blacklist: state.blacklist,
    userIgnoredProcesses: state.userIgnoredProcesses,
    exeCache: state.exeCache,
    scopedExeLinks: state.scopedExeLinks,
    rejectedGameFiles: state.rejectedGameFiles,
    hydratedGameMetadata: state.gameMetadata,
    libraryImports: state.libraryImports,
    libraryInstalls: state.libraryInstalls,
    playcounterLibrary: state.playcounterLibrary,
    playtimeAdjustments: state.playtimeAdjustments,
    emulatorMappings: state.emulatorMappings,
    launchTargets: state.launchTargets,
    manualLaunchTargets: state.manualLaunchTargets,
    emulatorAutoLaunchTargets: state.emulatorAutoLaunchTargets,
    emulatorManualLaunchTargets: state.emulatorManualLaunchTargets,
    resolveIgdbId,
    providerFloorByGame: providerFloorsByKey(
      providerFloors(state.libraryImports.values()),
    ),
    recordedByGame: recordedSecondsByGame({
      sessions: state.recentSessions,
      archivedGameSeconds: state.archivedGameSeconds,
      archivedConsoleSeconds: state.archivedConsoleSeconds,
      archivedPhoneGames: state.archivedPhoneGames,
      resolveIgdbId,
    }),
    recentSortNow: now,
  });
  return withMobileTags(games, state.gameJournals, resolveIgdbId);
}

/** Keep journal edits independent of the expensive session and file scan. */
export function withMobileTags(
  games: GameSummary[],
  journals: HydratedState["gameJournals"],
  resolve: OwnGamesInput["resolveIgdbId"],
) {
  const keys = new Set<string>();
  for (const journal of Object.values(journals)) {
    if (journal.mobile === true)
      keys.add(resolvedCanonicalGameKey(journal.game, resolve));
  }
  if (!keys.size) return games;
  return games.map((game) =>
    !game.mobile && keys.has(canonicalGameKey(game))
      ? { ...game, mobile: true }
      : game,
  );
}
