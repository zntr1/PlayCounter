import type { LibraryStatCardId, Settings } from "@playcounter/shared";
import { DEFAULT_CONTENT_SCALE, DEFAULT_MENU_SCALE } from "./interfaceScale";
import { DEFAULT_MY_GAMES_PRESENTATION } from "./ui/myGamesPresentation";

/* The settings a new PlayCounter starts with, and what loading does to saved
   ones. The API's address belongs to the build, so the app names it. */

export const DEFAULT_LIBRARY_STAT_CARD_IDS: readonly LibraryStatCardId[] = [
  "games",
  "playtime",
  "recent",
  "sessions",
];

export function createDefaultSettings(apiEndpoint: string): Settings {
  return {
    launchOnStartup: true,
    startView: "now",
    language: "system",
    formatRegion: null,
    clockFormat: "auto",
    showDurationDays: false,
    playtimeShown: "all",
    libraryCardSize: DEFAULT_MY_GAMES_PRESENTATION.cardSize,
    libraryGridColumns: null,
    librarySortKey: "recent",
    libraryShowOriginBadges: true,
    libraryShowMatchBadges: true,
    libraryShowStatusBadges: true,
    libraryShowNoteBadges: true,
    libraryShowTierBadges: true,
    libraryShowTrackingWarnings: true,
    libraryHighResCovers: false,
    libraryStatCards: [...DEFAULT_LIBRARY_STAT_CARD_IDS],
    libraryShowStatCards: true,
    libraryShowShelves: true,
    libraryRememberFilters: true,
    libraryShowProviderTabs: true,
    libraryHideEmptyProviderTabs: false,
    libraryShowHero: true,
    libraryShowNewRow: true,
    libraryNewRowCollapsed: false,
    libraryNewGamesSeenAt: null,
    libraryNewGamesSeen: {},
    libraryFeaturedGame: null,
    viewShowHero: {},
    viewBannerDetails: true,
    sidebarCollapsed: false,
    sidebarSourcesCollapsed: false,
    sidebarEmulatorsCollapsed: false,
    autoShareIgnoredProcesses: false,
    trackTools: false,
    pollingIntervalSeconds: 5,
    unmatchedRetryDays: 30,
    apiEndpoint,
    verboseLogs: false,
    theme: "dark",
    accentColor: null,
    contentScale: DEFAULT_CONTENT_SCALE,
    menuScale: DEFAULT_MENU_SCALE,
    emulatorDetection: true,
    emulatorContentLookup: true,
    ignoredEmulatorIds: [],
    desktopOverlaysEnabled: true,
    overlayMonitor: "primary",
    overlayCorner: "top-right",
    overlayFirstDetections: true,
    overlaySessionStarts: true,
    overlayPlaythroughNames: false,
    overlayGameNotes: false,
    overlayUpdateNote: false,
    overlaySessionSummaries: true,
    overlayMilestones: true,
    overlayActionRequired: true,
    overlayDiscoveries: false,
    overlayShowClock: false,
    liveTimerEnabled: false,
    liveTimerCorner: "top-left",
    autoPauseEnabled: false,
    playtimeReminderMinutes: null,
    rememberLaunchPaths: true,
    gameLaunchingEnabled: false,
    controllerNavigationEnabled: false,
    hideToTrayOnGameStart: false,
    autoAddInstalledGames: true,
    showInstallInSteam: false,
    showAdultArt: false,
  };
}

/** "Screenshot with caption" is gone (docs/session-screenshots-plan.md): a
 *  key saved for it goes to "Screenshot and mark up", which has the caption
 *  field, unless that one has a key of its own. */
export function moveCaptionHotkey<T extends object>(
  saved: T | undefined,
): Partial<Settings> {
  if (!saved || !("screenshotCaptionHotkey" in saved)) return saved ?? {};
  const { screenshotCaptionHotkey: captionKey, ...rest } = saved as T & {
    screenshotCaptionHotkey?: unknown;
  } & Partial<Settings>;
  return typeof captionKey === "string" &&
    captionKey &&
    !rest.screenshotMarkUpHotkey
    ? { ...rest, screenshotMarkUpHotkey: captionKey }
    : rest;
}

export function normalizeAccentColor(value: unknown) {
  if (typeof value !== "string" || !/^#[0-9a-f]{6}$/i.test(value)) {
    return null;
  }
  return value.toLowerCase();
}
