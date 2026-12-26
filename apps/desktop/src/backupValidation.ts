import type { Settings } from "@playcounter/shared";
import { EMULATOR_IDS } from "@playcounter/core/emulators/registry";
import { isInterfaceScale } from "@playcounter/core/interfaceScale";
import { isFeedbackReplyId } from "./notifications";
import {
  isCoverGap,
  isLibraryGridColumns,
} from "@playcounter/core/ui/myGamesPresentation";
import {
  GAME_STATUSES,
  GAME_TIERS,
  journalKey,
  type GameJournal,
  SHELF_HIDE_PLACES,
  type PersonalShelf,
} from "@playcounter/core/personalLibrary";
import { parseOwnTierList } from "@playcounter/core/ownTierList";
import { getT } from "./i18n";

const t = getT("settings");

type Validator = (value: unknown, path: string) => void;

function invalid(path: string): never {
  throw new Error(
    t(
      "This backup file has invalid data at {{path}} and couldn't be imported. Nothing in your library was changed.",
      { path },
    ),
  );
}

function check(test: (value: unknown) => boolean): Validator {
  return (value, path) => {
    if (!test(value)) invalid(path);
  };
}

const string = check((value) => typeof value === "string");
// A country code such as "DE", for the Format region setting.
const isRegionCode = (value: unknown) =>
  typeof value === "string" && /^[A-Z]{2}$/.test(value);
const nonempty = check(
  (value) => typeof value === "string" && value.trim().length > 0,
);
const boolean = check((value) => typeof value === "boolean");
const number = check(
  (value) => typeof value === "number" && Number.isFinite(value),
);
const nonnegative = check(
  (value) => typeof value === "number" && Number.isFinite(value) && value >= 0,
);
const integer = check((value) => Number.isSafeInteger(value));
const positiveId = check(
  (value) => Number.isSafeInteger(value) && (value as number) > 0,
);
const date = check(
  (value) => typeof value === "string" && Number.isFinite(Date.parse(value)),
);
const uuid = check(
  (value) =>
    typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      value.trim(),
    ),
);

function oneOf(...values: unknown[]): Validator {
  return check((value) => values.includes(value));
}

function nullable(validate: Validator): Validator {
  return (value, path) => {
    if (value !== null) validate(value, path);
  };
}

function array(validate: Validator): Validator {
  return (value, path) => {
    if (!Array.isArray(value)) invalid(path);
    value.forEach((item, index) => validate(item, `${path}[${index}]`));
  };
}

function record(value: unknown, path: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    invalid(path);
  return value as Record<string, unknown>;
}

function object(
  required: Record<string, Validator>,
  optional: Record<string, Validator> = {},
): Validator {
  return (value, path) => {
    const fields = record(value, path);
    for (const [key, validate] of Object.entries(required))
      validate(fields[key], `${path}.${key}`);
    for (const [key, validate] of Object.entries(optional)) {
      if (fields[key] !== undefined) validate(fields[key], `${path}.${key}`);
    }
  };
}

function dictionary(validate: Validator): Validator {
  return (value, path) => {
    for (const [key, item] of Object.entries(record(value, path)))
      validate(item, `${path}.${key}`);
  };
}

const source = oneOf("igdb", "community", "custom");
const provider = oneOf(
  "steam",
  "xbox",
  "battlenet",
  "epic",
  "gog",
  "playstation",
  "nintendo",
);
const gameStatus = oneOf(...Object.keys(GAME_STATUSES));
const playthroughCompletion = oneOf("finished", "completed");
const contributionStatus = oneOf("pending", "verified", "rejected");
const contentKind = oneOf("conf", "program", "folder", "rom", "title_id");
const trust = oneOf("recognized", "weak");
const detectionSource = oneOf(
  "window_title",
  "launch_arguments",
  "open_file_handle",
  "recent_file",
  "activity_log",
);
const game = object(
  { id: integer, name: nonempty, coverUrl: string, source },
  { igdbId: positiveId, releaseYear: integer },
);
const gameFields = {
  igdbId: positiveId,
  gameName: string,
  coverUrl: string,
  source,
  communitySuggestionId: positiveId,
  communitySuggestionVerified: boolean,
  communitySuggestionStatus: contributionStatus,
  communitySuggestionNote: string,
};
const emulatorContext = object({
  emulatorId: nonempty,
  label: string,
  contentKey: nonempty,
  display: string,
  trust,
});
const session = object(
  {
    id: integer,
    gameId: integer,
    // Emulator and manual sessions may have no executable associated with them.
    exeName: string,
    startedAt: date,
    endedAt: nullable(date),
    durationSeconds: nullable(nonnegative),
  },
  {
    ...gameFields,
    origin: oneOf("manual", "playstation", "iphone"),
    dayOnly: oneOf(true),
    console: oneOf("PS5", "PS4"),
    pc: string,
    emulator: emulatorContext,
    playthroughId: nonempty,
    playthroughLap: oneOf(true),
    note: string,
    counts: dictionary(positiveId),
  },
);
const exeEntry = object(
  {
    exeName: nonempty,
    state: oneOf("matched", "unmatched", "blacklisted", "tool"),
    lastCheckedAt: date,
  },
  {
    ...gameFields,
    gameId: integer,
    identifierSource: source,
    pendingCommunityGame: game,
    communityUpgradeGame: game,
    dismissedCommunityUpgradeGameId: positiveId,
    dismissedCommunityUpgradeSource: source,
    exePath: string,
    shareState: oneOf("unshared", "failed"),
    libraryProvider: provider,
    libraryExternalId: nonempty,
    trackedSeconds: nonnegative,
    countedElsewhere: boolean,
    runningSince: date,
    addedAt: date,
    fromBackup: boolean,
  },
);
const libraryImport = object(
  {
    provider,
    externalId: nonempty,
    igdbId: positiveId,
    gameId: positiveId,
    source: oneOf("igdb", "community"),
    name: nonempty,
    coverUrl: string,
    importedAt: date,
    lastReadAt: date,
    providerSeconds: nullable(nonnegative),
    linkedExeNames: array(nonempty),
  },
  {
    providerLastPlayedAt: date,
    providerHasPlayedEvidence: boolean,
    recordedSecondsAtRead: nonnegative,
    linkedExeSources: array(source),
    consoleTitleIds: array(nonempty),
    accounts: array(
      object(
        { key: nonempty, seconds: nullable(nonnegative), readAt: date },
        {
          name: nullable(string),
          lastPlayedAt: date,
          hasPlayedEvidence: boolean,
        },
      ),
    ),
  },
);
const emulatorMapping = object(
  {
    contentKey: nonempty,
    emulatorId: nonempty,
    label: string,
    contentKind,
    contentValue: nonempty,
    display: string,
    trust,
    decision: oneOf("game", "ignored"),
    confidence: oneOf("curated", "probable", "user"),
    decidedAt: date,
    lastSeenAt: date,
  },
  {
    gameId: integer,
    igdbId: positiveId,
    gameName: string,
    coverUrl: string,
    source,
    needsConfirmation: boolean,
    shareable: boolean,
    detectionSource,
    share: object(
      {
        status: oneOf("pending", "verified", "rejected", "already_curated"),
        gameId: positiveId,
        submittedAt: date,
      },
      { curatedGameName: string, reviewNote: string },
    ),
  },
);
const observationBase = {
  key: nonempty,
  emulatorId: nonempty,
  label: string,
  hostExeName: nonempty,
  detectedAt: date,
};
const contentObservation = object(
  {
    ...observationBase,
    kind: oneOf("content"),
    contentKind,
    contentValue: nonempty,
    display: string,
    trust,
    shareable: boolean,
    state: oneOf("resolving", "ambiguous", "unknown"),
  },
  {
    detectionSource,
    searchHint: string,
    shareableSearchHint: boolean,
    autoResolve: boolean,
    candidates: array(game),
    lastCheckedAt: date,
    runningSince: date,
    openPlay: object(
      { startedAt: date, earlierSeconds: nonnegative },
      { pausedMs: nonnegative, resumedAt: date },
    ),
    earlierPlays: array(
      object({ startedAt: date, endedAt: date, seconds: nonnegative }),
    ),
    trackedSeconds: nonnegative,
    countedElsewhere: boolean,
    endedAt: date,
  },
);
const hostNotice = object(
  {
    ...observationBase,
    kind: oneOf("host-notice"),
    reason: oneOf("no-signal", "title-not-parsable"),
  },
  { endedAt: date, dismissedAt: date },
);
const observation: Validator = (value, path) => {
  const fields = record(value, path);
  (fields.kind === "host-notice" ? hostNotice : contentObservation)(
    value,
    path,
  );
};
const counts = object({
  suggested: nonnegative,
  verified: nonnegative,
  pending: nonnegative,
  rejected: nonnegative,
});
const milestone = object(
  {
    id: nonempty,
    kind: oneOf(
      "milestone-total",
      "milestone-month",
      "milestone-game",
      "milestone-streak",
      "milestone-verified",
      "milestone-emulator",
    ),
  },
  // Legacy backfilled awards receive their date and title during hydration.
  {
    title: string,
    gameName: string,
    coverUrl: string,
    awardedAt: date,
    backfilled: boolean,
    aliasIds: array(nonempty),
  },
);

const featuredGame = object(
  { gameId: integer, source: nullable(source) },
  { igdbId: integer },
);
/** A game the player picked for their profile (account/profile.ts). */
const profileGame = object(
  { gameId: integer, name: string, coverUrl: string },
  { source: nullable(source), igdbId: positiveId },
);
const profile = object(
  {},
  {
    picture: object({ game: profileGame, x: number, y: number, zoom: number }),
    banner: object({ game: profileGame, y: number }),
    title: string,
    showcase: array(string),
    wide: array(string),
    favorite: profileGame,
    shelfId: string,
  },
);

const libraryFilters = object(
  {},
  {
    search: string,
    source: oneOf(
      "all",
      "steam",
      "xbox",
      "battlenet",
      "epic",
      "gog",
      "playstation",
      "nintendo",
      "unimported",
      "mobile",
    ),
    status: oneOf(...Object.keys(GAME_STATUSES), "none"),
    tier: oneOf(...GAME_TIERS, "none"),
    favorite: boolean,
    installed: boolean,
    played: oneOf("played", "unplayed"),
    emulator: oneOf(...EMULATOR_IDS),
    lastPlayedDays: positiveId,
  },
);

const settings = object({}, {
  showWindowHotkey: nullable(string),
  currentSessionHotkey: nullable(string),
  quickNoteHotkey: nullable(string),
  liveTimerHotkey: nullable(string),
  pauseTimerHotkey: nullable(string),
  nextPlaythroughHotkey: nullable(string),
  restartSessionHotkey: nullable(string),
  screenshotHotkey: nullable(string),
  screenshotViewerHotkey: nullable(string),
  screenshotMarkUpHotkey: nullable(string),
  quickAddHotkey: nullable(string),
  counterUndoHotkey: nullable(string),
  counterBoxHotkey: nullable(string),
  launchOnStartup: boolean,
  startView: oneOf("now", "games"),
  language: string,
  formatRegion: nullable(check(isRegionCode)),
  clockFormat: oneOf("auto", "24h", "12h"),
  showDurationDays: boolean,
  playtimeShown: oneOf("all", "session", "none"),
  libraryCardSize: oneOf("grid", "large", "covers", "list"),
  libraryGridColumns: nullable(check(isLibraryGridColumns)),
  librarySortKey: oneOf(
    "recent",
    "added",
    "playtime",
    "name",
    "sessions",
    "tier",
    "timeToBeat",
    "rating",
  ),
  libraryShowBadges: boolean,
  libraryShowOriginBadges: boolean,
  libraryShowMatchBadges: boolean,
  libraryShowStatusBadges: boolean,
  libraryShowNoteBadges: boolean,
  libraryShowTierBadges: boolean,
  libraryShowTrackingWarnings: boolean,
  libraryCoversShowOriginBadges: boolean,
  libraryCoversShowMatchBadges: boolean,
  libraryCoversShowStatusBadges: boolean,
  libraryCoversShowNoteBadges: boolean,
  libraryCoversShowTierBadges: boolean,
  libraryCoverSpotlight: boolean,
  libraryCoverGap: check(isCoverGap),
  libraryHighResCovers: boolean,
  coverQuality: oneOf("standard", "sharp", "sharpest", "original"),
  libraryShowStatCards: boolean,
  libraryShowShelves: boolean,
  libraryRememberFilters: boolean,
  libraryLastFilters: object({ shelf: nonempty, filters: libraryFilters }),
  libraryShowProviderTabs: boolean,
  libraryHideEmptyProviderTabs: boolean,
  libraryShowHero: boolean,
  libraryShowNewRow: boolean,
  libraryNewRowCollapsed: boolean,
  libraryNewGamesSeenAt: nullable(date),
  libraryNewGamesSeen: dictionary(date),
  libraryFeaturedGame: nullable(featuredGame),
  viewShowHero: dictionary(boolean),
  viewBannerDetails: boolean,
  sidebarCollapsed: boolean,
  sidebarSourcesCollapsed: boolean,
  sidebarEmulatorsCollapsed: boolean,
  libraryStatCards: array(
    oneOf(
      "games",
      "playtime",
      "tracked",
      "recent",
      "sessions",
      "played",
      "unplayed",
      "installed",
      "emulator",
    ),
  ),
  autoShareIgnoredProcesses: boolean,
  trackTools: boolean,
  softwareLayout: oneOf("grid", "list"),
  historyTab: oneOf("sessions", "insights", "games"),
  pollingIntervalSeconds: nonnegative,
  unmatchedRetryDays: nonnegative,
  apiEndpoint: nonempty,
  verboseLogs: boolean,
  theme: oneOf("dark", "light"),
  accentColor: nullable(string),
  contentScale: check(isInterfaceScale),
  menuScale: check(isInterfaceScale),
  emulatorDetection: boolean,
  emulatorContentLookup: boolean,
  ignoredEmulatorIds: array(nonempty),
  desktopOverlaysEnabled: boolean,
  overlayMonitor: string,
  overlayCorner: oneOf("top-left", "top-right", "bottom-left", "bottom-right"),
  overlayFirstDetections: boolean,
  overlaySessionStarts: boolean,
  overlayPlaythroughNames: boolean,
  overlayGameNotes: boolean,
  overlayUpdateNote: boolean,
  overlaySessionSummaries: boolean,
  overlayMilestones: boolean,
  overlayActionRequired: boolean,
  overlayDiscoveries: boolean,
  overlayShowClock: boolean,
  liveTimerEnabled: boolean,
  liveTimerCorner: oneOf(
    "top-left",
    "top-right",
    "bottom-left",
    "bottom-right",
  ),
  autoPauseEnabled: boolean,
  playtimeReminderMinutes: nullable(positiveId),
  rememberLaunchPaths: boolean,
  gameLaunchingEnabled: boolean,
  controllerNavigationEnabled: boolean,
  controllerCountingEnabled: boolean,
  controllerScreenshotEnabled: boolean,
  hideToTrayOnGameStart: boolean,
  autoAddInstalledGames: boolean,
  loginWarningsOff: array(nonempty),
  playstationLiveOff: boolean,
  showInstallInSteam: boolean,
  showAdultArt: boolean,
} satisfies Record<keyof Settings, Validator>);

/** Validate only transfer data, after machine-local/transient fields are removed.
 * Missing fields remain valid for older backups; present fields must be safe
 * for the tracker and views to consume. This runs before any import side effect.
 */
const validateBackupShape: Validator = object(
  {},
  {
    installUuid: nullable(uuid),
    contributionOwnerUuid: nullable(uuid),
    feedbackReplyCursor: nullable(
      object(
        {
          endpoint: nonempty,
          installUuid: uuid,
          afterId: check(isFeedbackReplyId),
        },
        { suppressThrough: date, accountId: nonempty },
      ),
    ),
    settings,
    sessions: array(session),
    gameJournals: dictionary(
      object(
        {
          game: object(
            { gameId: integer },
            {
              source: nullable(source),
              igdbId: positiveId,
              gameName: string,
              coverUrl: string,
            },
          ),
          note: string,
          favorite: boolean,
          status: nullable(gameStatus),
          shelfIds: array(nonempty),
          activePlaythroughId: nullable(nonempty),
          playthroughs: array(
            object(
              {
                id: nonempty,
                name: nonempty,
                note: string,
                createdAt: date,
                completedAt: nullable(date),
              },
              { completion: playthroughCompletion },
            ),
          ),
        },
        {
          mobile: boolean,
          statusAt: date,
          defaultPlaythrough: object(
            {},
            {
              name: nonempty,
              completedAt: nullable(date),
              completion: playthroughCompletion,
            },
          ),
          tier: oneOf(...GAME_TIERS),
          tierAt: date,
          tierPos: number,
          counters: array(
            object(
              { id: nonempty, shown: boolean, createdAt: date },
              { name: nonempty, key: nonempty },
            ),
          ),
          controllerCounterId: nullable(nonempty),
        },
      ),
    ),
    personalShelves: array(
      object(
        { id: nonempty, name: nonempty },
        {
          featuredGame: nullable(featuredGame),
          hiddenIn: array(oneOf(...SHELF_HIDE_PLACES)),
          hideConsoleTab: boolean,
          filters: libraryFilters,
        },
      ),
    ),
    tierLists: array(check((value) => parseOwnTierList(value) === value)),
    archivedPlaythroughSeconds: dictionary(nonnegative),
    archivedCounts: dictionary(dictionary(positiveId)),
    exeCache: array(exeEntry),
    gameMetadata: array(game),
    libraryImports: array(libraryImport),
    playcounterLibrary: array(
      object(
        {
          gameId: positiveId,
          igdbId: positiveId,
          source: oneOf("igdb", "community"),
          name: nonempty,
          coverUrl: string,
          addedAt: date,
        },
        {
          lastPlayedAt: date,
          aliases: array(
            object({ gameId: integer }, { source: nullable(source) }),
          ),
        },
      ),
    ),
    emulatorMappings: array(emulatorMapping),
    emulatorObservations: array(observation),
    knownEmulators: array(
      object({
        emulatorId: nonempty,
        label: string,
        firstSeenAt: date,
        lastSeenAt: date,
        hostExeNames: array(nonempty),
      }),
    ),
    seenContributionStatus: dictionary(contributionStatus),
    contributionCounts: counts,
    emulatorContributionCounts: counts,
    awardedMilestones: array(milestone),
    awardedMilestoneIds: array(nonempty),
    milestonesInitializedAt: nullable(date),
    archivedSeconds: nonnegative,
    archivedGameSeconds: dictionary(nonnegative),
    archivedConsoleSeconds: dictionary(nonnegative),
    archivedPhoneGames: dictionary(
      object(
        {
          seconds: nonnegative,
          gameName: string,
          coverUrl: string,
          lastPlayedAt: date,
        },
        { igdbId: positiveId },
      ),
    ),
    playtimeAdjustments: dictionary(number),
    customHeroArt: dictionary(string),
    customCoverArt: dictionary(string),
    pcNames: dictionary(object({ name: string })),
    toolUsage: dictionary(
      object(
        { days: dictionary(nonnegative) },
        { exePath: string, carriedSeconds: nonnegative, artUrl: string },
      ),
    ),
    collapsedSections: array(string),
    autoDetectedGameKeys: array(nonempty),
    memoryLaneNotPlayed: array(positiveId),
    rejectedGameFiles: array(
      object(
        {
          exeName: nonempty,
          gameId: integer,
          source: oneOf("igdb", "community"),
          rejectedAt: date,
        },
        { igdbId: positiveId },
      ),
    ),
    tours: object({
      version: integer,
      welcomeVersion: integer,
      completed: dictionary(integer),
    }),
    profile,
  },
);

export const validateBackupData: Validator = (value, path) => {
  validateBackupShape(value, path);
  const data = record(value, path);
  const journals = (data.gameJournals ?? {}) as Record<string, GameJournal>;
  const shelves = (data.personalShelves ?? []) as PersonalShelf[];
  const shelfIds = new Set<string>();
  for (const shelf of shelves) {
    if (shelfIds.has(shelf.id))
      invalid(`${path}.personalShelves (duplicate id)`);
    shelfIds.add(shelf.id);
  }
  const tierLists = (data.tierLists ?? []) as { id: string }[];
  if (new Set(tierLists.map((list) => list.id)).size < tierLists.length)
    invalid(`${path}.tierLists (duplicate id)`);
  const playthroughIds = new Set<string>();
  for (const [key, journal] of Object.entries(journals)) {
    if (journalKey(journal.game) !== key)
      invalid(`${path}.gameJournals.${key}.game`);
    if (
      journal.defaultPlaythrough?.completion &&
      !journal.defaultPlaythrough.completedAt
    )
      invalid(`${path}.gameJournals.${key}.defaultPlaythrough.completion`);
    for (const playthrough of journal.playthroughs) {
      if (playthrough.completion && !playthrough.completedAt)
        invalid(
          `${path}.gameJournals.${key}.playthroughs (completion without date)`,
        );
      if (playthroughIds.has(playthrough.id))
        invalid(`${path}.gameJournals.${key}.playthroughs (duplicate id)`);
      playthroughIds.add(playthrough.id);
    }
    if (
      journal.activePlaythroughId &&
      !journal.playthroughs.some(
        (p) => p.id === journal.activePlaythroughId && !p.completedAt,
      )
    )
      invalid(`${path}.gameJournals.${key}.activePlaythroughId`);
    if (journal.shelfIds.some((id) => !shelfIds.has(id)))
      invalid(`${path}.gameJournals.${key}.shelfIds`);
  }
  for (const [index, session] of (
    (data.sessions ?? []) as Array<{ playthroughId?: string }>
  ).entries()) {
    if (session.playthroughId && !playthroughIds.has(session.playthroughId))
      invalid(`${path}.sessions[${index}].playthroughId`);
  }
  for (const id of Object.keys(
    (data.archivedPlaythroughSeconds ?? {}) as object,
  )) {
    if (!playthroughIds.has(id))
      invalid(`${path}.archivedPlaythroughSeconds.${id}`);
  }
};
