import type {
  AchievementList,
  XboxAchievementError,
  XboxImportStartRequest,
} from "./achievements.js";

export type GameSource = "igdb" | "community" | "custom";

/** What an entry is. Tools (Discord, Spotify, launchers) are recognized like
 *  games but never tracked as games. */
export type GameKind = "game" | "tool";

export interface Game {
  id: number;
  igdbId?: number;
  name: string;
  /** Search and import suggestions only. The matching IGDB title in the
   *  launcher's language, when different from the canonical name. */
  matchedLocalizedName?: string;
  coverUrl: string;
  source: GameSource;
  releaseYear?: number;
  /** IGDB platform names, included by search endpoints so pickers can tell
   *  platform-specific builds apart (e.g. PC vs. Nintendo DS or N-Gage). */
  platforms?: string[];
  /** Absent = "game". Match results only carry tools for clients that set
   *  `supportsTools`. */
  kind?: GameKind;
}

export { stripEmulatorTags } from "./emulatorSearch.js";
export {
  detectedEmulatorPlatform,
  emulatorFilePlatform,
  emulatorSearchPlatform,
  emulatorSearchPlatforms,
  retroArchEngines,
  retroArchSystems,
  supportsEmulatorFileHint,
  type EmulatorPlatform,
} from "./emulatorPlatforms.js";

export type EmulatorContentKind =
  | "conf"
  | "program"
  | "folder"
  | "rom"
  | "title_id";
export type EmulatorSignalTrust = "recognized" | "weak";

export interface EmulatorLaunchContext {
  emulatorId: string;
  label: string;
  contentKey: string;
  display: string;
  trust: EmulatorSignalTrust;
}

export interface EmulatorContentRef {
  emulatorId: string;
  contentKind: EmulatorContentKind;
  contentValue: string;
}

export interface EmulatorResolveRequest {
  items: Array<
    EmulatorContentRef & {
      key: string;
      searchHint?: string;
      /** File-derived platform only. Never part of a shared content identity. */
      platformHint?: string;
    }
  >;
}

export interface EmulatorGameSearchResponse {
  games: Game[];
  /** Echo the applied filter so older servers cannot silently broaden it. */
  platform?: string;
}

export type EmulatorResolveConfidence =
  | "curated"
  | "probable"
  | "ambiguous"
  | "unknown";

export interface EmulatorResolveResponse {
  results: Array<{
    key: string;
    confidence: EmulatorResolveConfidence;
    game: Game | null;
    candidates?: Game[];
  }>;
}

/** A locally installed or remotely linked game-library provider. */
export type LibraryProviderId =
  | "steam"
  | "xbox"
  | "battlenet"
  | "epic"
  | "gog"
  | "playstation"
  | "nintendo";
export {
  BATTLE_NET_PRODUCTS,
  LIBRARY_PROVIDER_LABELS,
  isLibraryProvider,
  validLibraryExternalId,
} from "./libraryProviders.js";
export {
  hasWindowsPcPlatform,
  isWindowsPcPlatform,
  normalizeSearchTitle,
  prioritizePcSearchResults,
} from "./searchPlatforms.js";
export type {
  AchievementList,
  AchievementProvider,
  GameAchievement,
  TrophyType,
  XboxAchievementError,
  XboxImportStartRequest,
} from "./achievements.js";

export interface LibraryResolveRequest {
  items: Array<{
    /** Client-generated correlation key; never treated as game identity. */
    key: string;
    provider: LibraryProviderId;
    /** Provider-native id. Steam uses its decimal AppID, GOG its product id,
     *  PlayStation its PlayStation Store concept id. */
    externalId: string;
    /** Store title. Only Epic sends it: IGDB does not index Epic app names,
     *  so the server matches the exact title among IGDB's Epic entries. */
    title?: string;
  }>;
}

export interface LibraryKnownExecutable {
  platform: Platform;
  kind: ProcessIdentifierKind;
  value: string;
  provenance: "igdb" | "community";
  verified: boolean;
  /** True when this basename must not become a global one-to-one mapping. */
  ambiguous?: boolean;
}

export interface LibraryResolveResponse {
  results: Array<{
    key: string;
    status: "resolved" | "unknown";
    game?: Game;
    executables?: LibraryKnownExecutable[];
    flaggedIdentifiers?: Array<{
      value: string;
      reason: IdentifierFlagReason;
    }>;
  }>;
}
export interface LibraryReverseResolveRequest {
  /** Server-local game id selected by the user. */
  gameId: number;
}

export interface LibraryReverseResolveResponse {
  game: Game;
  executables: LibraryKnownExecutable[];
}

/**
 * Xbox playtime import: the local desktop client has no on-disk source for
 * Xbox/Game Pass playtime, so the whole OAuth + Xbox Live lookup + IGDB
 * matching flow runs server-side. The desktop's web UI never receives a
 * Microsoft or Xbox Live token. Its Rust part keeps the Microsoft refresh
 * token (encrypted), which only this server can redeem.
 */
export interface XboxImportStartResponse {
  /** Opaque handle correlating the browser sign-in with later polling. */
  attemptId: string;
  /** Microsoft sign-in URL to open in the user's system browser. */
  authorizeUrl: string;
}

export type XboxImportFailureReason =
  | "cancelled"
  | "timed_out"
  | "oauth_error"
  | "xbox_api_error";

export type XboxImportFailureStage =
  | "authorization"
  | "microsoft_token"
  | "xbox_user_token"
  | "xbox_xsts"
  | "title_history";

export interface XboxImportGame {
  /** Xbox Live title ID, the provider-native external ID for this provider. */
  externalId: string;
  /** Title as reported by Xbox Live; never IGDB truth. */
  name: string;
  /**
   * Total playtime in seconds when Xbox Live reported MinutesPlayed,
   * otherwise null. null is a distinct "unknown", never zero.
   */
  providerSeconds: number | null;
  /** ISO timestamp of the last achievement unlock, when available. */
  providerLastPlayedAt?: string;
  /**
   * Title-search suggestions only. The desktop must require the user to pick
   * one before importing; no Xbox-provided identifier proves an IGDB match.
   */
  candidates: Game[];
  /** Only when the start request asked for achievements. */
  achievements?: AchievementList;
  achievementError?: XboxAchievementError;
}

export type XboxImportProgressStage = "authorization" | "history";

/** The Xbox account an import read. `key` is made from its Xbox user id
 *  (SHA-256 of "xbox:<id>", 32 hex characters), never the id itself; the
 *  desktop makes its other launchers' keys the same way. */
export interface XboxImportAccount {
  key: string;
  /** The gamertag, for display. */
  name?: string;
}

export type XboxImportResultResponse = { loginReady?: boolean } & (
  | { status: "pending"; stage?: XboxImportProgressStage }
  | { status: "done"; games: XboxImportGame[]; account?: XboxImportAccount }
  | {
      status: "failed";
      reason: XboxImportFailureReason;
      stage?: XboxImportFailureStage;
      errorCode?: string;
      /** Display-only Microsoft account label; never use for authorization. */
      accountLabel?: string;
    }
);

export interface XboxImportCancelRequest {
  attemptId: string;
}

/** Sent only by the desktop's Rust part, as soon as authentication finishes. */
export interface XboxLoginClaimRequest {
  attemptId: string;
  /** The secret behind `keepLogin.claimHash`. */
  claim: string;
}

export interface XboxKeptLogin {
  refreshToken: string;
  /** Display-only, for "Signed in as". */
  gamertag?: string;
}

/** An import with a kept sign-in instead of the browser. */
export interface XboxImportSyncRequest extends Omit<
  XboxImportStartRequest,
  "keepLogin"
> {
  refreshToken: string;
}

export type XboxImportSyncResponse = {
  /** Poll /api/xbox/import/result with it, as after a browser sign-in. */
  attemptId: string;
  /** Microsoft renews the sign-in on every use: keep this one. */
  refreshToken: string;
};

/** 401: sign in again. 502: Microsoft did not answer; keep the sign-in. */
export type XboxImportSyncError = { error: "login_expired" | "unavailable" };

export interface EmulatorContentSuggestionPayload extends EmulatorContentRef {
  /** Server-local igdb_games.id. Local custom games use negative ids. */
  gameId: number;
  /** Anonymous per-install idempotency key. */
  installUuid: string;
}

export type EmulatorContentSuggestionStatus =
  | "pending"
  | "rejected"
  | "already_curated";

export interface EmulatorContentSuggestionResponse {
  status: EmulatorContentSuggestionStatus;
  /** The currently curated game, if this identity already has one. */
  game?: Game;
  reviewNote?: string;
}

export type Platform = "windows" | "macos" | "linux";

export type ProcessIdentifierKind =
  | "exe"
  | "bundle_id"
  | "app_bundle"
  | "process_name"
  | "steam_app_id"
  | "executable_path"
  | "executable_name"
  | "desktop_id"
  | "wine_exe";

export interface ProcessIdentifier {
  platform: Platform;
  kind: ProcessIdentifierKind;
  value: string;
}

export interface MatchProcessRequestItem {
  key: string;
  identifiers: ProcessIdentifier[];
}

export interface MatchProcessesRequest {
  processes: MatchProcessRequestItem[];
  /** Clients without it never get tool entries in any response field. */
  supportsTools?: boolean;
}

// Community game ids that were merged into `gameId` and no longer exist. A
// client still holding one of them - as a cached match or as the id of its own
// pending suggestion - is holding a retired id for this exact game and can
// move over. Any other id is a different game.
export interface CommunityGameAlias {
  gameId: number;
  mergedFromGameIds: number[];
}

export type IdentifierFlagReason = "not_a_game" | "ambiguous";

export interface MatchProcessesResponse {
  matches: Array<{
    key: string;
    game: Game | null;
    matchedIdentifier?: ProcessIdentifier;
    ambiguousGames?: Game[];
    // Verified problematic identifiers always use the picker, even when only
    // one candidate exists, so a shared executable name is never auto-applied.
    flaggedIdentifier?: { reason: IdentifierFlagReason };
    pendingCommunityGame?: Game;
    // All pending suggestions for the matched identifiers. An empty array
    // does not prove rejection; use explicit contribution review status.
    // The singular field remains for older clients and discovery UI.
    pendingCommunityGames?: Game[];
    // All verified community identities, including rows hidden by matching
    // deduplication. Status/alias evidence only, not additional picker choices.
    verifiedCommunityGames?: Game[];
    // Covers every community game named in this result - the match, the
    // ambiguous candidates, verified identities and pending suggestions. Community and IGDB
    // entries for one exe deliberately end up in the picker, so a merged game
    // often appears only as a candidate.
    communityGameAliases?: CommunityGameAlias[];
    // Only next to a tool match, for clients with `supportsTools`: games on
    // the same executable (Code.exe is VS Code and the game Code:29). The
    // client decides which one is running.
    collidingGames?: Game[];
  }>;
}

export interface CommunityMetadataCandidate {
  igdbId: number;
  name: string;
  coverUrl: string;
  releaseYear?: number;
  /** IGDB platform names (e.g. "PC (Microsoft Windows)", "Nintendo DS").
   *  Optional for compatibility with servers released before platform labels
   *  were included in metadata search responses. */
  platforms?: string[];
}

export interface CommunityMetadataSearchResponse {
  candidates: CommunityMetadataCandidate[];
  // Optional for compatibility with servers released before metadata search
  // pagination. When true, nextOffset can be passed back to fetch more of the
  // same ranked IGDB search without replacing the visible candidates.
  hasMore?: boolean;
  nextOffset?: number;
}

export const COMMUNITY_SUGGESTION_ORIGINS = [
  "wrong_game",
  "discovered",
  "ambiguous_picker",
  "my_games",
  "library_import",
  "manual_add",
] as const;

/** Review context only. A correction does not file a wrong-game report. */
export interface CommunitySuggestionContext {
  origin: (typeof COMMUNITY_SUGGESTION_ORIGINS)[number];
  /** Only public identities. Never send local ids, custom names or paths. */
  previousMatch?:
    | { source: "igdb" | "community"; gameId: number; igdbId?: number }
    | { source: "custom"; igdbId: number };
}

export interface CommunityGameSuggestionPayload extends Partial<CommunitySuggestionContext> {
  exeName: string;
  name: string;
  coverUrl?: string;
  // Identity of the picked metadata candidate. Names are not unique (remakes,
  // re-releases), so this is what decides whether a suggestion joins an
  // existing community game or starts a new one. Optional: clients released
  // before this field existed still only send the name.
  igdbId?: number;
  installUuid?: string;
  /** Absent = "game". A tool has no igdbId and may carry a SteamGridDB cover. */
  kind?: GameKind;
  /** The file is one several games ship, each in its own folder (Game.exe,
   *  Wow.exe, a "Per folder" name). Only shown in review: approving it adds
   *  one more choice for the file, never a match on its own. */
  sharedFile?: boolean;
}

export interface CommunityGameSuggestionResponse {
  id?: number;
  verified?: boolean;
  rejected?: boolean;
  reviewNote?: string;
  // Set instead of id/verified when the suggested game is already a known
  // IGDB match for the exe - the client applies it directly, no review needed.
  igdbGame?: Game;
}

export interface CommunitySuggestionCancelPayload {
  exeName: string;
  gameId: number;
  installUuid: string;
}

export type CommunitySuggestionCancelStatus =
  | "cancelled"
  | "not_found"
  | "not_pending"
  | "not_owner";

export interface CommunitySuggestionCancelResponse {
  status: CommunitySuggestionCancelStatus;
}

// not_a_game: the file is no game at all. wrong_game: the file isn't this
// game's file (it may still be another game's); it always names the game.
// shared_name: several games ship a file with this name (SkyrimSE.exe), so it
// should be linked per folder; it names the game the file counts as, if known.
export type IdentifierReportReason =
  | "not_a_game"
  | "wrong_game"
  | "shared_name";

export interface IdentifierReportPayload {
  exeName: string;
  reason: IdentifierReportReason;
  // Omitted when the report comes from an ambiguity picker where no game has
  // been selected yet.
  gameId?: number;
  gameSource?: "igdb" | "community";
  // Required as the per-install idempotency key for community evidence.
  installUuid: string;
}

export interface IdentifierReportResponse {
  status: "recorded" | "duplicate" | "already_reviewed";
  flagged: boolean;
}

export interface IgnoredProcessReportPayload {
  exeName: string;
  platform: Platform;
  // Used only as an anonymous, per-install idempotency key.
  installUuid: string;
}

export type IgnoredProcessReportStatus =
  | "recorded"
  | "duplicate"
  | "already_reviewed";

export interface IgnoredProcessReportResponse {
  status: IgnoredProcessReportStatus;
}

export type ContributionStatus = "pending" | "verified" | "rejected";

export interface Contribution {
  platform: Platform;
  kind: ProcessIdentifierKind;
  value: string;
  gameId: number;
  // Retired ids of this community game, for markers and notification history.
  mergedFromGameIds?: number[];
  gameName: string;
  coverUrl: string;
  /** Absent = "game". */
  gameKind?: GameKind;
  status: ContributionStatus;
  reviewNote?: string;
  reviewedAt?: string;
  createdAt: string;
  /** Asked through the account: made on another PC of it, never on the PC
   *  that asks. Absent for a PC's own contributions and without an account. */
  elsewhere?: true;
}

export interface ContributionCounts {
  suggested: number;
  verified: number;
  pending: number;
  rejected: number;
}

export interface EmulatorContribution extends EmulatorContentRef {
  gameId: number;
  gameName: string;
  coverUrl: string;
  status: ContributionStatus;
  reviewNote?: string;
  reviewedAt?: string;
  createdAt: string;
  /** As on `Contribution`: made on another PC of the account. */
  elsewhere?: true;
}

export interface ContributionsResponse {
  items: Contribution[];
  /** Game contributions only; tool items (gameKind "tool") are not counted. */
  counts: ContributionCounts;
  /** Absent on API builds released before emulator contributions. */
  emulator?: {
    items: EmulatorContribution[];
    counts: ContributionCounts;
  };
}

/**
 * GET /api/identifiers/per-folder: Windows file names the admin panel marked
 * "Per folder", lower case with ".exe" (e.g. "skyrimse.exe"). The app links
 * them per folder, never by name, like its built-in shared file names.
 */
export interface PerFolderFilesResponse {
  files: string[];
}

export interface GameMetadataResponse {
  games: Game[];
}

/**
 * GET /api/games/covers: a game's current cover by IGDB id. Covers change on
 * IGDB (service games get new art), and the server compares its covers with
 * IGDB once a day. A game without a cover on the server is left out.
 */
export interface GameCover {
  igdbId: number;
  coverUrl: string;
}

export interface GameCoversResponse {
  covers: GameCover[];
}

/**
 * GET /api/games/cover-changes: the covers the server replaced after `since`,
 * for every game it stores, oldest change first. The app remembers `next` and
 * sends it as `since` the next time, so it reads every change once. Without
 * `since` the answer has no covers, only where to start reading. A change is
 * handed out once it is a few minutes old.
 */
export interface GameCoverChangesResponse {
  covers: GameCover[];
  /** Where this answer ends: the `since` of the next request. */
  next: string;
  /** More changes wait: ask again with `next`. */
  more: boolean;
}

/**
 * Extended IGDB facts for one game, shown in the desktop's game details view.
 * Everything past `gameId`/`igdbId` is optional or an empty array: IGDB entries
 * are unevenly filled, and a community game may have no IGDB entry at all.
 */
export interface GameDetails {
  /**
   * Keyed on the IGDB id, never a server-local game id: local ids differ
   * between deployments (and move when community games merge), while this one
   * identifies the same game everywhere.
   */
  igdbId: number;
  /** Canonical IGDB page, as IGDB itself reports it. Never built from a slug. */
  igdbUrl?: string;
  summary?: string;
  /** ISO calendar date (YYYY-MM-DD) of the first release, when IGDB knows one. */
  releaseDate?: string;
  releaseYear?: number;
  developers: string[];
  publishers: string[];
  genres: string[];
  gameModes: string[];
  platforms: string[];
  /** IGDB's aggregate score, 0-100, rounded. Absent when too few ratings. */
  rating?: number;
  /**
   * Wide promotional art (IGDB "artworks") as 1080p image URLs, first entry
   * first. Empty for games IGDB has no artwork for, and absent from APIs
   * released before this field existed.
   */
  artworkUrls?: string[];
  /** In-game stills (IGDB "screenshots") as 1080p image URLs. */
  screenshotUrls?: string[];
  /**
   * Wide key art from SteamGridDB (1920x620 or larger), best rated first.
   * The banner's first choice; absent from APIs without a SteamGridDB key.
   */
  heroUrls?: string[];
  /**
   * IGDB's time to beat. Absent when IGDB has no submissions for the game,
   * and from APIs released before this field existed.
   */
  timeToBeat?: GameTimeToBeat;
  /**
   * The game's HowLongToBeat id (https://howlongtobeat.com/game/<id>), found
   * on Wikidata. Absent when Wikidata has none, and from older APIs.
   */
  hltbId?: number;
}

/** IGDB's averages in seconds. A pace nobody submitted is absent, never 0. */
export interface GameTimeToBeat {
  hastilySeconds?: number;
  normallySeconds?: number;
  completelySeconds?: number;
  /** How many IGDB submissions the averages come from. */
  count: number;
}

export interface GameDetailsResponse {
  details: GameDetails[];
  /** Games the server asks IGDB for only on a later request (it asks for a
   *  few unknown games per request). Ask for these again; the others not in
   *  `details` have none. Absent: none, and on servers from before. */
  later?: number[];
  /** Games whose time to beat the server was still looking up when it
   *  answered (it waits for it a moment only). Ask for these again a little
   *  later. Absent: none, and on servers from before. */
  timesLater?: number[];
}

/**
 * What My Games sorts by, for many games at once. Lighter than GameDetails:
 * IGDB only, no art, no HowLongToBeat id. A game with neither number is left
 * out of the response.
 */
export interface GameSortFacts {
  igdbId: number;
  /** IGDB's aggregate score, 0-100, rounded. */
  rating?: number;
  /** IGDB's "hastily" average in seconds, shown as Main story. */
  mainStorySeconds?: number;
}

export interface GameSortFactsResponse {
  facts: GameSortFacts[];
}

// Shared content: a link to a copy of something the player has. It never
// changes; sharing again makes another link.
/** Games on one shared tier list: what one question to IGDB answers. */
export const SHARE_MAX_GAMES = 500;
/** Links of one account that are on. */
export const SHARE_MAX_LINKS = 100;

/** "result": the list with its places. "template": only what to rank. */
export type ShareForm = "result" | "template";

export interface CreateSharePayload {
  /** The same for every try of one request: a repeat gives the same link. */
  requestId: string;
  kind: "tier-list";
  form: ShareForm;
  /** The account's record of the list and its version: what is shared is
   *  read there, not sent. */
  listId: string;
  version: number;
  /** The IGDB ids of the games that go along. */
  games: number[];
  /** What the app runs in, should a mail about the link be needed. */
  language?: string;
}

/** Why no link was made. "games-unknown" comes with `igdbIds`. */
export type ShareRefusal =
  | "sharing-off"
  | "publishing-blocked"
  | "too-many-links"
  | "list-changed"
  | "not-shareable"
  | "nothing-to-share"
  | "games-unknown"
  | "catalog-unavailable";

/** One of the player's own links. */
export interface OwnShare {
  id: string;
  token: string;
  kind: "tier-list";
  form: ShareForm;
  title: string;
  listId: string;
  createdAt: string;
  /** PlayCounter took it down: it opens for nobody. */
  blocked: boolean;
}

export interface SharesResponse {
  /** The newest first. A link that was turned off is gone. */
  shares: OwnShare[];
  /** False: no new links at the moment. */
  open: boolean;
}

/** What anyone with the link sees. `list` is the desktop's list format
 *  (packages/core/src/onlineList.ts). */
export interface SharedTierList {
  kind: "tier-list";
  form: ShareForm;
  sharedAt: string;
  list: {
    format: 1;
    origin: { source: "share"; id: string; edition: 1 };
    title: string;
    tiers: { id: string; name: string; color: string }[];
    games: {
      igdbId: number;
      name: string;
      year?: number;
      coverUrl?: string;
    }[];
  };
  /** Per tier its games as places in `list.games`, best first. Only for a
   *  result. */
  places?: number[][];
}

/** "illegal" and "child-abuse" are notices of illegal content (section 8 of
 *  the terms); the others say that a rule is broken. */
export const CONTENT_REPORT_REASONS = [
  "illegal",
  "child-abuse",
  "offensive",
  "personal-data",
  "impersonation",
  "other",
] as const;
export type ContentReportReason = (typeof CONTENT_REPORT_REASONS)[number];

export interface ContentReportPayload {
  reason: ContentReportReason;
  /** Needed for a notice of illegal content. */
  details?: string;
  /** Needed for "illegal", as is `email`. */
  name?: string;
  /** Gets a confirmation and the decision. */
  email?: string;
  /** The notice is correct and complete, to the person's best knowledge.
   *  Needed for a notice of illegal content. */
  goodFaith?: true;
  language?: string;
}

export interface ContentReportResponse {
  /** Whether a confirmation goes to `email`. Not when the address got a few
   *  within a day: anybody can type it in. The decision goes there anyway. */
  confirmation: boolean;
}

// Memory lane (desktop docs/nostalgia-discover-plan.md).
/** A game to ask about. `releaseYear` is the year on the asked platform. */
export interface DiscoverGame extends Game {
  /** Up to 6 in-game stills as 1080p image URLs, to jog the memory. */
  screenshotUrls?: string[];
  /** Up to 3 videos (trailers) as YouTube ids. */
  videos?: { name: string; youtubeId: string }[];
}

/** GET /api/discover/platform. */
export interface DiscoverGamesResponse {
  games: DiscoverGame[];
  /** Ask again with this offset for the next page. null: no more. */
  nextOffset: number | null;
}

/** Best known games first, or in an order the seed decides. */
export type DiscoverOrder = "known" | "random";
// End of Memory lane.

/**
 * A game's transparent title logo from SteamGridDB, for console mode.
 * `url` is null when SteamGridDB has none or the server does not know the game.
 */
export interface GameLogo {
  igdbId: number;
  url: string | null;
}

export interface GameLogosResponse {
  logos: GameLogo[];
}

/* Artwork picker ─────────────────────────────────────────────────────────────
   The desktop lets people pick a cover or banner from SteamGridDB for any
   game, including tools IGDB does not know. The API key never leaves the
   server, so search, listing and the image bytes all go through the API. */

export interface ArtSearchGame {
  /** SteamGridDB game id. */
  id: number;
  name: string;
  verified: boolean;
  releaseYear?: number;
}

export interface ArtSearchResponse {
  games: ArtSearchGame[];
}

export interface ArtAsset {
  id: number;
  /** Full-size image. Fetch it through `/api/art/image?url=` from the desktop. */
  url: string;
  thumbUrl: string;
  width: number;
  height: number;
}

export interface ArtAssetsResponse {
  /** Portrait covers, 600x900. */
  covers: ArtAsset[];
  /** Wide banners, 1920x620 or 3840x1240. */
  heroes: ArtAsset[];
}

export interface Session {
  id: number;
  /** Local organization only; absent for the game's default playthrough.
   *  Never included in tracking API payloads. */
  playthroughId?: string;
  /** Deliberately split while playing. Keep even a sub-minute run. */
  playthroughLap?: true;
  gameId: number;
  igdbId?: number;
  gameName?: string;
  coverUrl?: string;
  source?: GameSource;
  communitySuggestionId?: number;
  communitySuggestionVerified?: boolean;
  communitySuggestionStatus?: ContributionStatus;
  communitySuggestionNote?: string;
  exeName: string;
  startedAt: string;
  endedAt: string | null;
  durationSeconds: number | null;
  /** "manual": timed or logged by hand. "playstation": a PS5 or PS4 session
   *  PlayCounter saw live through the PlayStation sign-in. "iphone": played on
   *  the iPhone itself, written by the iPhone app. */
  origin?: "manual" | "playstation" | "iphone";
  /** Only the day and the length are known, not the time of day. `startedAt`
   *  lies somewhere in that day. So far only "iphone" sessions. */
  dayOnly?: true;
  /** The console of a "playstation" session. */
  console?: "PS5" | "PS4";
  /** Key for the device's synced name. The computer name on PCs, or
   *  iPhone- plus the first 12 uppercase hex digits of the installation id.
   *  Absent on manual, PlayStation, visit and older sessions without a known
   *  device. Never included in tracking API payloads. */
  pc?: string;
  emulator?: EmulatorLaunchContext;
  /** What the player wrote about this session. Local only, never included in
   *  tracking API payloads. */
  note?: string;
  /** Counter id -> how often it was counted in this session (deaths, tries,
   *  anything the player counts). Only counts above 0. Local only. */
  counts?: Record<string, number>;
}

export type FeedbackType = "bug" | "feature" | "other";

export interface FeedbackPayload {
  type: FeedbackType;
  message: string;
  appVersion: string;
  platform: string;
  installUuid?: string;
}

export interface FeedbackResponse {
  id: number;
}

/** UUIDs address an anonymous installation; they are not account authentication. */
export interface FeedbackRepliesPayload {
  installUuid: string;
  /** Decimal BIGINT cursor. Keep IDs as strings to preserve precision. */
  afterId?: string;
}

export interface FeedbackReply {
  id: string;
  feedbackId: string;
  /** Original submission text. Older API versions may omit it. */
  feedbackMessage?: string;
  message: string;
  createdAt: string;
}

export interface FeedbackRepliesResponse {
  items: FeedbackReply[];
  hasMore: boolean;
  /** Recent feedback still has no answer, so asking again is worth it. Older
   *  API versions omit it. */
  waiting?: boolean;
}

/** One language's texts of a message. Links in `text`: [words](https://…). */
export interface PlayerMessageText {
  title: string;
  text: string;
  /** On the button that opens `link`. */
  button?: string;
  /** On the closing button; absent: the app's own word. */
  close?: string;
}

/** A message from Phil that is no release news: greetings, a heads-up
 *  (docs/player-messages-plan.md in the desktop repo). */
export interface PlayerMessage {
  id: string;
  look: "window" | "card";
  tone: "accent" | "info" | "danger";
  /** `path` on this API. `position`: the visible part, 0 top to 100 bottom. */
  banner: { path: string; position: number } | null;
  link: string | null;
  /** Shows once more, 14 days after it was closed. */
  askAgain: boolean;
  /** "2027-12-24", in the player's own time zone. The last day counts. */
  firstDay: string;
  lastDay: string;
  /** Only for players with at least this many hours in PlayCounter. */
  minHours: number;
  /** By language, e.g. "de" or "pt-BR". */
  texts: Record<string, PlayerMessageText>;
}

/** GET /api/messages */
export interface PlayerMessagesResponse {
  messages: PlayerMessage[];
}

/** What is coming to the account, for "I want this" (docs/account-coming-plan.md
 *  in the desktop repo). The ids never show; the app has the texts. */
export const ACCOUNT_WISHES = [
  "screenshots",
  "covers",
  "pc-backups",
  "launcher-achievements",
  "pc-settings",
  "playscore",
  "web-edit",
  "phone-apps",
  "public-profile",
  "friends",
  "launch-files",
  "now-playing",
  "year-review",
  "shelf-links",
] as const;
export type AccountWish = (typeof ACCOUNT_WISHES)[number];

/** One install wants a wish, or takes it back. */
export interface WishPayload {
  wish: AccountWish;
  installUuid: string;
  wanted: boolean;
}

export interface InstallPresencePayload {
  installUuid: string;
  /** Desktop app version with install-source suffix, e.g. "1.8.2-standalone"
   *  or "1.8.2-steam". Older clients send a bare version (e.g. "1.2.0") or omit it. */
  appVersion?: string;
}

export type Theme = "dark" | "light";

/** IGDB cover size: Standard 264 wide, Sharp 528, Sharpest 1080 tall,
 *  Original as uploaded. */
export type CoverQuality = "standard" | "sharp" | "sharpest" | "original";

/** Summary cards a My Games tab can show above the grid. */
export type LibraryStatCardId =
  | "games"
  | "playtime"
  | "tracked"
  | "recent"
  | "sessions"
  | "played"
  | "unplayed"
  | "installed"
  | "emulator";

/** Identity of the game pinned to the library banner. IGDB id first so the
 *  pin survives a community merge; the local pair is the fallback. */
export interface LibraryFeaturedGame {
  gameId: number;
  source: GameSource | null;
  igdbId?: number;
}

/** Every supported emulator. The desktop registry must define each one. */
export type EmulatorId =
  | "dosbox"
  | "dolphin"
  | "pcsx2"
  | "mgba"
  | "cemu"
  | "rpcs3"
  | "ppsspp"
  | "duckstation"
  | "ryujinx"
  | "eden"
  | "yuzu"
  | "suyu"
  | "azahar"
  | "melonds"
  | "xenia"
  | "shadps4"
  | "bluestacks"
  | "project64"
  | "snes9x"
  | "mesen"
  | "vita3k"
  | "xemu"
  | "flycast"
  | "retroarch";

export type DesktopViewId =
  | "now"
  | "emulating"
  | EmulatorId
  | "games"
  | "import"
  | "accounts"
  /** The player's own PlayCounter account. */
  | "profile"
  | "discovered"
  | "history"
  | "achievements"
  | "software"
  /** Memory lane: find games played long ago (docs/nostalgia-discover-plan.md). */
  | "memoryLane"
  /** Every tier as a row of covers (docs/tier-list-plan.md). */
  | "tierList"
  | "settings"
  | "dev";

export type LiveTimerCorner =
  | "top-left"
  | "top-right"
  | "bottom-left"
  | "bottom-right";

/** Times with 24 hours or with AM and PM; "auto" follows the format region. */
export type ClockFormat = "auto" | "24h" | "12h";
/** "session": only the running session's clock shows digits. */
export type PlaytimeShown = "all" | "session" | "none";

export interface Settings {
  /** Global keyboard shortcuts. Null or absent means disabled. */
  showWindowHotkey?: string | null;
  currentSessionHotkey?: string | null;
  quickNoteHotkey?: string | null;
  liveTimerHotkey?: string | null;
  /** Pauses or resumes the running game's clock. */
  pauseTimerHotkey?: string | null;
  nextPlaythroughHotkey?: string | null;
  restartSessionHotkey?: string | null;
  screenshotHotkey?: string | null;
  /** Opens the running game's pictures over the game
   *  (docs/session-screenshots-plan.md). */
  screenshotViewerHotkey?: string | null;
  /** Takes the picture, then opens it over the game to mark it up. */
  screenshotMarkUpHotkey?: string | null;
  quickAddHotkey?: string | null;
  /** Takes one off the counter counted last (docs/counters-plan.md). */
  counterUndoHotkey?: string | null;
  /** Opens the counter box over the game. */
  counterBoxHotkey?: string | null;
  launchOnStartup: boolean;
  /** Page shown when PlayCounter opens. Absent = Now Playing. */
  startView?: "now" | "games";
  /** "system" (the computer's language) or a language code such as "de".
   *  Absent = "system". */
  language?: string;
  /** Dates and numbers as this country writes them (ISO 3166 code such as
   *  "DE"), in the app's language. Null or absent = from the language and
   *  the computer. */
  formatRegion?: string | null;
  /** Absent = "auto". */
  clockFormat?: ClockFormat;
  showDurationDays: boolean;
  /** Which playtimes show digits; the rest show dots. Absent = "all". */
  playtimeShown?: PlaytimeShown;
  /** My Games card density. Absent on older persisted settings. */
  libraryCardSize?: "grid" | "large" | "covers" | "list";
  /** Custom grid columns. Null or absent uses the selected view's responsive default. */
  libraryGridColumns?: number | null;
  librarySortKey?:
    | "recent"
    | "added"
    | "playtime"
    | "name"
    | "sessions"
    | "tier"
    | "timeToBeat"
    | "rating";
  /** Retired single toggle. Still read once so an existing opt-out seeds both
   *  of the toggles below; never written again. */
  libraryShowBadges?: boolean;
  /** Steam, Xbox, emulator or PlayCounter mark beside each game name. */
  libraryShowOriginBadges?: boolean;
  /** IGDB, Community or Custom seal in the cover corner. */
  libraryShowMatchBadges?: boolean;
  /** Show progress status on game covers. Absent = enabled. */
  libraryShowStatusBadges?: boolean;
  /** Show the note shortcut on game covers. Absent = enabled. */
  libraryShowNoteBadges?: boolean;
  /** Show your tier (S-F) on game covers. Absent = enabled. */
  libraryShowTierBadges?: boolean;
  /** Warn on covers of games with no known .exe yet. Absent = enabled. */
  libraryShowTrackingWarnings?: boolean;
  /** Covers view: its own badge choices, so Standard and Large cards keep
   *  theirs. Absent = off: the Covers view shows only the cover until the
   *  player turns a badge on there. */
  libraryCoversShowOriginBadges?: boolean;
  libraryCoversShowMatchBadges?: boolean;
  libraryCoversShowStatusBadges?: boolean;
  libraryCoversShowNoteBadges?: boolean;
  libraryCoversShowTierBadges?: boolean;
  /** Covers view: the other covers step back while one is pointed at.
   *  Absent = off. */
  libraryCoverSpotlight?: boolean;
  /** Covers view: the space between covers in px, 8-128 (columns; rows get
   *  a little more). Absent = 44. */
  libraryCoverGap?: number;
  /** Request IGDB cover art one size up. Absent = off, the smaller default.
   *  Replaced by coverQuality; still read while coverQuality is absent. */
  libraryHighResCovers?: boolean;
  /** How large IGDB covers load. Absent = from libraryHighResCovers. */
  coverQuality?: CoverQuality;
  /** My Games summary cards. Absent = the default set. Empty = all off. */
  libraryStatCards?: LibraryStatCardId[];
  /** Master switch for the My Games summary row. */
  libraryShowStatCards?: boolean;
  /** Show library shelves and their controls. Absent = enabled. */
  libraryShowShelves?: boolean;
  /** Open My Games the way it was left: shelf, launcher and filters.
   *  Absent = on. Off, it opens on all games. */
  libraryRememberFilters?: boolean;
  /** How My Games was left. Only kept while libraryRememberFilters is on. */
  libraryLastFilters?: {
    /** A shelf's ID, "all" or "favorites". */
    shelf: string;
    /** The app's LibraryFilters; the launcher is its `source`. */
    filters: Record<string, string | number | boolean>;
  };
  /** Show launcher groups under My Games when imports exist. Absent = enabled. */
  libraryShowProviderTabs?: boolean;
  /** Drop provider tabs that have no imported games. Absent = off, tabs stay. */
  libraryHideEmptyProviderTabs?: boolean;
  /** Show the featured-game banner above the library. Absent = enabled. */
  libraryShowHero?: boolean;
  /** Show the row of new games above the library. Absent = enabled. */
  libraryShowNewRow?: boolean;
  /** The new games row folded into one line. Absent = open. */
  libraryNewRowCollapsed?: boolean;
  /** "Mark all as seen" in the new games row: games added up to this time
   *  are no longer new. Null or absent = never used. */
  libraryNewGamesSeenAt?: string | null;
  /** Games marked as seen one by one in the new games row (× on a card):
   *  game key → when. Marks older than 7 days are dropped. */
  libraryNewGamesSeen?: Record<string, string>;
  /** Game pinned to the library banner. Null or absent = the last played game. */
  libraryFeaturedGame?: LibraryFeaturedGame | null;
  /** Compact banners in other views are opt-in, independently of My Games. */
  viewShowHero?: Partial<Record<Exclude<DesktopViewId, "games">, boolean>>;
  /** Banners in other views show the full details (facts and summary) like
   *  My Games instead of the compact card. Absent = compact. */
  viewBannerDetails?: boolean;
  /** Navigation reduced to an icon rail. Absent = expanded. */
  sidebarCollapsed?: boolean;
  /** Source list under My Games folded away. Absent = shown. */
  sidebarSourcesCollapsed?: boolean;
  /** Emulator list under its Emulators row folded away. Absent = shown. */
  sidebarEmulatorsCollapsed?: boolean;
  autoShareIgnoredProcesses: boolean;
  /** Count time for recognized software (Discord, launchers, ...) on the
   *  Software page. Absent = off. */
  trackTools?: boolean;
  /** Cards or rows on the Software page. Absent = cards. */
  softwareLayout?: "grid" | "list";
  /** Tab My History opens on, the one picked last. Absent = Insights. */
  historyTab?: "sessions" | "insights" | "games";
  pollingIntervalSeconds: number;
  unmatchedRetryDays: number;
  apiEndpoint: string;
  verboseLogs: boolean;
  theme: Theme;
  accentColor: string | null;
  /** CSS zoom of the content area (1 = 100%). Absent = the app default. */
  contentScale?: number;
  /** CSS zoom of the sidebar and title bar (1 = 100%). Absent = 100%. */
  menuScale?: number;
  emulatorDetection?: boolean;
  emulatorContentLookup?: boolean;
  ignoredEmulatorIds?: string[];
  desktopOverlaysEnabled?: boolean;
  /** OS display identifier, or "primary" (also the default when absent). */
  overlayMonitor?: string;
  /** Corner of the popup monitor the popups appear in. Absent = top right. */
  overlayCorner?: LiveTimerCorner;
  overlayFirstDetections?: boolean;
  overlaySessionStarts?: boolean;
  /** Show playthrough names in session popups. Absent = disabled. */
  overlayPlaythroughNames?: boolean;
  overlayGameNotes?: boolean;
  /** Show the Update note action in saved-session popups. Absent = disabled. */
  overlayUpdateNote?: boolean;
  overlaySessionSummaries?: boolean;
  overlayMilestones?: boolean;
  overlayActionRequired?: boolean;
  overlayDiscoveries?: boolean;
  /** Show the time of day on the current-session hotkey popup. Absent = off. */
  overlayShowClock?: boolean;
  /** Small session timer over the screen while a game runs. Absent = off. */
  liveTimerEnabled?: boolean;
  /** Screen corner of the live timer. Absent = top left. */
  liveTimerCorner?: LiveTimerCorner;
  /** Pause a running game after 10 minutes without input or with another app
   *  in front (docs/auto-pause-plan.md). Absent = off. */
  autoPauseEnabled?: boolean;
  /** Popup each time today's playtime passes another multiple of this many
   *  minutes. Null or absent = off. */
  playtimeReminderMinutes?: number | null;
  rememberLaunchPaths?: boolean;
  gameLaunchingEnabled?: boolean;
  controllerNavigationEnabled?: boolean;
  /** Hold View + D-pad up / down to count the top counter with a controller.
   *  Absent = off. */
  controllerCountingEnabled?: boolean;
  /** Press R3 + D-pad right for a screenshot of the running game.
   *  Absent = off. */
  controllerScreenshotEnabled?: boolean;
  /** Hide the main window to the tray once a game started from PlayCounter
   * is running. Absent = enabled. */
  hideToTrayOnGameStart?: boolean;
  /** Add newly installed Steam and Battle.net games after the first import
   * from that launcher. Absent = enabled. */
  autoAddInstalledGames?: boolean;
  /** Launchers (xbox, epic, battlenet, gog) whose sign-in running out adds no
   * badge to Launcher accounts and shows no message. Absent = every launcher
   * warns. */
  loginWarningsOff?: string[];
  /** PlayStation's "Live from PlayStation" switch is off: no presence reads,
   *  no live PS5/PS4 sessions. Absent = on. */
  playstationLiveOff?: boolean;
  /** Offer Steam's installer for imported Steam games that are not installed.
   * Absent = disabled. */
  showInstallInSteam?: boolean;
  /** Include SteamGridDB art marked 18+ in the art picker. Never for art that
   * is shared with the community. Absent = disabled. */
  showAdultArt?: boolean;
}

// --- Accounts ---------------------------------------------------------------
// An account is optional. With one, the server holds the player's data as
// records and the PC syncs changes both ways.

export interface AccountSignInStartPayload {
  email: string;
  /** The language PlayCounter runs in on this PC: the code's email is
   *  written in it. English when absent or unknown. */
  language?: string;
}

export interface AccountDeleteStartPayload {
  /** The language PlayCounter runs in on this device: the deletion code's
   *  email is written in it. English when absent or unknown. */
  language?: string;
}

export interface AccountDeleteFinishPayload {
  /** The 6-digit confirmation code sent to the account's email address. */
  code: string;
}

export interface AccountSignInFinishPayload {
  email: string;
  /** The 6-digit code sent to that address. */
  code: string;
  /** Which PC signs in. An address for the PC, never a login by itself. */
  installUuid: string;
  /** The key this PC made for itself: kept next to its sign-in, never in a
   *  backup file. The server knows a PC by it. A PC that was set up from
   *  another PC's backup has that PC's install id; when another PC of the
   *  account uses it, the answer's `device.installUuid` is a new one, and
   *  the PC takes it. Absent (an older PlayCounter, a browser): the PC is
   *  known by its install id. */
  deviceKey?: string;
  /** What the account's list of PCs calls this one. */
  deviceName: string;
  /** "web": a browser that only looks (playcounter.app/me). It makes no
   *  account, is no install and cannot change the account. "visit": a PC
   *  that is not the player's (docs/visit-mode-plan.md in the desktop repo):
   *  it writes like one, but its install is not the player's. "ios": the
   *  iPhone app. It makes accounts and changes what the player keeps about
   *  games, but is no install. Default "pc". */
  kind?: AccountDeviceKind;
}

/** A PC with PlayCounter, someone else's PC on a visit, a browser that only
 *  looks at the account, or the iPhone app. */
export type AccountDeviceKind = "pc" | "visit" | "web" | "ios";

/** The numbers on the player's card, as the player's library shows them. */
export interface AccountCard {
  games: number;
  /** Tracked and imported playtime together. */
  playtimeSeconds: number;
  sessions: number;
}

/**
 * What a player chose to keep in the account beyond its core (games,
 * playtime, status, tiers, shelves, milestones). The choice belongs to the
 * account: every PC of it follows it. "No" means the thing stays on each PC
 * and is never sent.
 *
 * A choice PlayCounter gets later starts as "no" for an account that exists:
 * nothing more is kept without the player saying so.
 */
export interface AccountHolds {
  /** Notes on games, sessions and playthroughs. */
  notes: boolean;
  /** How long apps ran, counted by each PC. */
  softwareTime: boolean;
}

export interface AccountProfile {
  id: string;
  email: string;
  displayName: string | null;
  createdAt: string;
  /** "With PlayCounter since": the earliest time the server itself wrote
   *  down about one of the account's installs (first contact, a file added,
   *  a report, feedback), and never later than `createdAt`. */
  since: string;
  /** Sent by a PC of the account; null until one has. */
  card: AccountCard | null;
  /** Null until the player chose, which a new account's first PC asks. */
  holds: AccountHolds | null;
  /** The badge the player shows as their title; null: none. The server
   *  gives `early` and `helper` only while the account has them. */
  title: ProfileBadgeId | null;
}

/** What `PATCH /api/account` takes: the name, the numbers, the choice of
 *  what the account holds, or several of them. */
export interface AccountProfileUpdate {
  /** Null takes the name away. */
  displayName?: string | null;
  card?: AccountCard;
  holds?: AccountHolds;
  /** Null takes the title away. `early` and `helper` only once the server
   *  finds the account has them (409 otherwise). */
  title?: ProfileBadgeId | null;
}

/* The badges of a player's card (docs/profile-plan.md and
   docs/account-facts-plan.md in the desktop repo). The server stands behind
   `early` (its own "since") and `helper` (approved contributions of all the
   account's installs); the others the PC works out from its library. */

export type ProfileBadgeId =
  | "early"
  | "helper"
  | "hours"
  | "finished"
  | "emulators";

export const PROFILE_BADGE_IDS: readonly ProfileBadgeId[] = [
  "early",
  "helper",
  "hours",
  "finished",
  "emulators",
];

/** The badges the server checks before it takes one as a title. */
export const SERVER_BADGE_IDS: readonly ProfileBadgeId[] = ["early", "helper"];

/** PlayCounter's release on Steam. An account dated before it was here
 *  before it. */
export const STEAM_RELEASE = "2026-12-10T00:00:00.000Z";

export function hereBeforeSteam(since: string | undefined | null) {
  const at = since ? Date.parse(since) : Number.NaN;
  return Number.isFinite(at) && at < Date.parse(STEAM_RELEASE);
}

/** Approved game contributions that reach a milestone, and so a helper
 *  level. */
export const VERIFIED_COUNTS = [1, 5, 10, 25, 50, 100, 150, 200];

/** The player's place among the helpers: the steps reached by `helped`
 *  (approved games and emulator matches together), and how many more reach
 *  the next. */
export function helperLevel(helped: number) {
  const level = VERIFIED_COUNTS.filter((step) => helped >= step).length;
  const next = VERIFIED_COUNTS[level] ?? null;
  return { level, next, left: next === null ? 0 : next - helped };
}

export interface AccountDevice {
  id: string;
  name: string;
  /** For a browser: its own random id, not an install. */
  installUuid: string;
  kind: AccountDeviceKind;
  createdAt: string;
  lastSeenAt: string;
}

export interface AccountSignInFinishResponse {
  /** Sent as `Authorization: Bearer <token>`. One per PC; shown only here. */
  token: string;
  account: AccountProfile;
  device: AccountDevice;
  /** True when this sign-in created the account. */
  created: boolean;
}

export interface AccountResponse {
  account: AccountProfile;
  /** The PC that asked. */
  device: AccountDevice;
  devices: AccountDevice[];
  /** The newest PlayCounter version that has synced with this account. A PC
   *  needs at least this version to sync; null while none has synced. */
  minAppVersion: string | null;
  records: {
    /** The account's newest record version; 0 while it never held a record. */
    version: number;
    /** Records that are not deleted. */
    count: number;
    /** Size of their content as JSON text. */
    bytes: number;
  };
}

/** Sent with every request that syncs records: the PlayCounter version of
 *  the PC, e.g. "1.8.0". An older one than the account's is answered with 426
 *  and `{ code: "update-required", minAppVersion }`. */
export const ACCOUNT_APP_VERSION_HEADER = "x-playcounter-version";

/** Sent by the iPhone app as well, whose versions count on their own: the
 *  record format it knows, a whole number from 1. The version above never
 *  locks the iPhone app out, nor the other way round. Too old a format is
 *  answered with 426 and `{ code: "update-required", minSyncSchema }`. */
export const ACCOUNT_SYNC_SCHEMA_HEADER = "x-playcounter-sync-schema";

/** One piece of the player's data. The server stores `content` as it is. */
export interface AccountRecord {
  kind: string;
  key: string;
  /** Counts up per account with every accepted change. */
  version: number;
  deleted: boolean;
  /** Absent when deleted. */
  content?: unknown;
}

export type AccountRecordChange = {
  kind: string;
  key: string;
  /** The version this change was made on top of; 0 for a record the PC
   *  believes is new. The server refuses a change on top of an older one. */
  baseVersion: number;
} & ({ content: unknown } | { deleted: true });

export interface AccountRecordsPushPayload {
  changes: AccountRecordChange[];
}

export type AccountRecordPushResult =
  | { kind: string; key: string; version: number }
  /** Refused: the server's record is newer than `baseVersion`. */
  | { kind: string; key: string; conflict: AccountRecord };

export interface AccountRecordsPushResponse {
  /** One per change, in the order sent. */
  results: AccountRecordPushResult[];
  /** The account's newest record version after this push. */
  version: number;
  /** What the account holds, so a PC hears of a change with its next sync. */
  holds: AccountHolds | null;
}

export interface AccountRecordsResponse {
  /** Records changed after the version asked for, oldest change first. */
  records: AccountRecord[];
  /** The account's newest record version. */
  version: number;
  /** True when more records follow: ask again after the last one's version. */
  hasMore: boolean;
  /** What the account holds, so a PC hears of a change with its next sync. */
  holds: AccountHolds | null;
}

/* The game that runs on a PC, live on the player's iPhone (ios-app-plan.md
   in the iOS repo, 4.3). The PC tells the server what runs, the server keeps
   it in memory only, and the iPhone shows it and sends back what the player
   taps. Nothing here is a record: the session is saved by the PC as always. */

export interface LiveCounter {
  id: string;
  name: string;
  /** Shown while the game runs. */
  shown: boolean;
  /** Counted in this session. */
  count: number;
  /** In all sessions of the game, this one too. */
  total: number;
}

/** A running session as the PC sees it. It says how long was played, not
 *  when it began: the clocks of two devices need not agree. */
export interface LiveSessionState {
  id: number;
  gameName: string;
  coverUrl: string;
  /** Played until now, or until the pause when paused. */
  playedMs: number;
  paused: boolean;
  /** "away": auto pause made the pause, so input at the PC ends it. */
  pauseKind?: "away";
  console?: "PS5" | "PS4";
  /** Started by hand for play away from the PC. */
  timer?: true;
  counters: LiveCounter[];
  /** Only when the account holds notes. */
  note?: string;
}

/** `POST /api/account/live/state`: everything that runs on this PC, with
 *  every change and every half minute. An empty list when nothing runs. */
export interface LiveStatePayload {
  sessions: LiveSessionState[];
  /** The actions (their opId) this state already holds. */
  applied: string[];
}

export interface LiveStateResponse {
  /** False: no iPhone is signed in to the account. Nothing was kept, and
   *  the PC stops telling what runs. */
  wanted: boolean;
}

/** What the player did on the iPhone. `opId` is made once per action: sent
 *  twice, it counts once. */
export type LiveAction = { opId: string; sessionId: number } & (
  | { type: "count"; counterId: string; delta: number }
  | { type: "pause" }
  | { type: "resume" }
  | { type: "note"; text: string }
);

/** `POST /api/account/live/actions`, from the iPhone. Answered with the
 *  LiveView, or 409 "session-ended" when that session runs no more. */
export type LiveActionPayload = LiveAction & {
  /** The PC the session runs on. */
  deviceId: string;
};

/** `GET /api/account/live/actions`, for the PC: what waits for it. The
 *  request stays open for up to `wait` seconds while nothing does. */
export interface LiveActionsResponse {
  actions: LiveAction[];
}

/** A running session for the iPhone. Both times are the server's clock:
 *  played = (pausedAt ?? now) - countFrom. */
export type LiveSessionView = Omit<LiveSessionState, "playedMs" | "paused"> & {
  countFrom: string;
  pausedAt: string | null;
};

export interface LiveDevice {
  id: string;
  name: string;
  /** When the PC last said something. */
  heardAt: string;
  sessions: LiveSessionView[];
}

/** `GET /api/account/live`. With `after` (the rev the caller has) and
 *  `wait`, the request stays open until something changes. */
export interface LiveView {
  rev: string;
  /** The server's clock. */
  now: string;
  /** Only PCs where something runs. */
  devices: LiveDevice[];
  /** The account's newest version, once something of the library changed.
   *  Another one than the iPhone has: it asks for the records. */
  library?: number;
}

/** `PUT /api/account/live/phone`, from the iPhone: whether a card may open
 *  on its lock screen when a game starts. */
export interface LivePhonePayload {
  /** Apple's push-to-start token, as hex; null: iOS has given none. */
  startToken: string | null;
  /** The player's switch. */
  autoStart: boolean;
  /** iOS lets the app show Live Activities. */
  allowed: boolean;
}

/** `POST /api/account/live/card`, from the iPhone: it opens the card itself
 *  and needs the channel its later states come through. */
export interface LiveCardPayload {
  deviceId: string;
  sessionId: number;
}

export interface LiveCardResponse {
  channelId: string;
  state: LiveCardState;
}

/** What the card on the lock screen shows. It goes through Apple, which
 *  takes 5 KB at most. Times are milliseconds of the server's clock. */
export interface LiveCardState {
  /** When the server put this together. */
  at: number;
  /** played = (paused ?? now) - from */
  from: number;
  paused?: number;
  /** Auto pause made the pause. */
  away?: true;
  /** The first two the player shows while the game runs. */
  counters: Pick<LiveCounter, "id" | "name" | "count">[];
  /** The newest actions (their opId) this state already holds. */
  acked: string[];
  /** The session is over; this long was played. */
  over?: number;
}
