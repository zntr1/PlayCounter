import {
  LIBRARY_PROVIDER_LABELS,
  type EmulatorId,
  type PlayerMessage,
} from "@playcounter/shared";
import { findTour } from "./tour/tourDefinitions";
import {
  AlertTriangle,
  AppWindow,
  ArrowLeft,
  BarChart3,
  Bug,
  CircleUserRound,
  Check,
  ChevronDown,
  Cpu,
  Download,
  EyeOff,
  Gamepad2,
  Hourglass,
  Info,
  Image as ImageIcon,
  Layers,
  ListChecks,
  LoaderCircle,
  MessageSquarePlus,
  PanelLeftClose,
  PanelLeftOpen,
  Play,
  Settings,
  Trophy,
  UsersRound,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";
import clsx from "clsx";
import { getVersion } from "@tauri-apps/api/app";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { disable, enable, isEnabled } from "@tauri-apps/plugin-autostart";
import {
  Component,
  Fragment,
  useCallback,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type ErrorInfo,
  type ReactNode,
  lazy,
  Suspense,
} from "react";
import { createPortal } from "react-dom";
import { initializeTracker } from "../tracker";
import {
  useLauncherAccountChecks,
  useLoginWarningCount,
} from "../library/loginHealth";
import { importProfile } from "@playcounter/core/library/importProfiles";
import { PlayCounterLoader } from "../brand/PlayCounterLoader";
import { PlayCounterWordmark } from "../brand/PlayCounterWordmark";
import {
  CONTROLLER_MODE_EVENT,
  deactivateControllerMode,
} from "../controllerBridge";
import { emulatorAssetUrls } from "../emulators/assets";
import { needsPick } from "../emulators/resolve";
import {
  EMULATORS,
  EMULATOR_IDS,
  isEmulatorId,
} from "@playcounter/core/emulators/registry";
import { BackToTopButton } from "./BackToTopButton";
import { FeedbackDialog } from "./FeedbackDialog";
import { RequestWarning } from "./RequestWarning";
import { RequiredUpdateDialog } from "./RequiredUpdateDialog";
import { UpdateNotice } from "./UpdateNotice";
import { NotificationBell } from "./NotificationBell";
import { ReleaseNotesDialog } from "./ReleaseNotesDialog";
import { WhatsNewDialog } from "./WhatsNewDialog";
import { SidebarButton } from "./SidebarButton";
import { AddedNotice } from "./AddedNotice";
import { LanguageNotice } from "./LanguageNotice";
import { DiscordInviteDialog, discordInviteDue } from "./DiscordInviteDialog";
import {
  PlayerMessageCard,
  PlayerMessageWindow,
  useDueMessage,
} from "./PlayerMessages";
import { ScreenshotViewer } from "./ScreenshotViewer";
import { GlobalSearch } from "./shell/GlobalSearch";
import { GlobalTooltip } from "./shell/GlobalTooltip";
import { HeaderLinks } from "./shell/HeaderLinks";
import { MyGamesImportMenu } from "./shell/MyGamesImportMenu";
import { SidebarSources } from "./shell/SidebarSources";
import { WindowControls } from "./shell/WindowControls";
import { useConsoleModeOpen } from "../consoleMode/consoleModeState";
import { usePlayerMessages } from "../playerMessages";
import { useLibrarySources } from "./librarySources";
import { ViewBanner } from "./ViewBanner";
import { ArtImage } from "./ArtImage";
import { artSrcSet } from "./artSrcSet";
import { markCoverUnavailable } from "../pickedCovers";
import { useContextMenu } from "./ContextMenu";
import { useGameDetailsRequest } from "./openGameDetails";
import { useParkedInTray } from "./useParkedInTray";
import {
  DEFAULT_CONTENT_SCALE,
  DEFAULT_MENU_SCALE,
  normalizeInterfaceScale,
} from "@playcounter/core/interfaceScale";
import { toggleFullscreen, useWindowDragRegion } from "../fullscreen";
import {
  ControllerButtonGlyph,
  controllerButtonName,
  type ControllerControl,
} from "./ControllerButtonGlyph";
import { useControllerKind } from "../controllerKind";
import { AccountButton } from "./account/AccountButton";
import { NotDuringVisit, useVisiting, VisitNotice } from "./account/VisitParts";
import { useProfileStageArt } from "./account/stageArt";
import { Button, IconButton } from "./primitives";
import { useNeedsReviewCount } from "./views/discoveredReviewCount";
import { NowPlayingView } from "./views/NowPlayingView";
import { useSettingsOps } from "./views/settings/settingsOps";
import { useFocusMode } from "./focusMode";
import { HelpButton, TourOverlay, WelcomePrompt } from "./tour/TourUI";
import {
  emulatorTourDemoActive,
  TOUR_DEMO_EMULATOR,
} from "./tour/tourDemoGame";
import { shouldShowWelcome } from "./tour/tourState";
import {
  BUILD_STAGE,
  useAppStore,
  useIsOffline,
  useProcessScan,
  type Stage,
  type Toast,
  type ViewId,
} from "../store";
import { readInstallSource } from "../installSource";
import {
  checkForUpdate,
  installAvailableUpdate,
  type InstallProgress,
  type UpdateCheckResult,
} from "../updater";
import {
  planUpdateNotice,
  UPDATE_FIRST_CHECK_DELAY_MS,
  type UpdateCheckOutcome,
} from "../updateNotice";
import {
  decideReleaseNotesDisplay,
  findUnseenReleaseNotes,
  isEmptyDisplayNotes,
  parseManifestNotes,
  updateDisplayNotes,
} from "../releaseNotes";
import {
  appLocale,
  getLanguageRevision,
  getT,
  subscribeLanguage,
} from "../i18n";

const t = getT("shell");
const accountsT = getT("accounts");

const ImportLibraryView = lazy(() => import("./import/ImportLibraryView"));
const LauncherAccountsView = lazy(() => import("./views/LauncherAccountsView"));
const AccountView = lazy(() => import("./views/AccountView"));
const MyGamesView = lazy(() =>
  import("./views/MyGamesView").then((module) => ({
    default: module.MyGamesView,
  })),
);
const DiscoveredView = lazy(() =>
  import("./views/DiscoveredView").then((module) => ({
    default: module.DiscoveredView,
  })),
);
const HistoryView = lazy(() =>
  import("./views/HistoryView").then((module) => ({
    default: module.HistoryView,
  })),
);
const AchievementsView = lazy(() =>
  import("./views/AchievementsView").then((module) => ({
    default: module.AchievementsView,
  })),
);
const SettingsView = lazy(() =>
  import("./views/SettingsView").then((module) => ({
    default: module.SettingsView,
  })),
);
const SoftwareView = lazy(() =>
  import("./views/SoftwareView").then((module) => ({
    default: module.SoftwareView,
  })),
);
const TierListView = lazy(() =>
  import("./views/TierListView").then((module) => ({
    default: module.TierListView,
  })),
);
const MemoryLaneView = lazy(() =>
  import("./views/MemoryLaneView").then((module) => ({
    default: module.MemoryLaneView,
  })),
);
const NowEmulatingView = lazy(() =>
  import("./views/NowEmulatingView").then((module) => ({
    default: module.NowEmulatingView,
  })),
);
const EmulatorView = lazy(() =>
  import("./views/EmulatorsView").then((module) => ({
    default: module.EmulatorView,
  })),
);
const DevToolsView = lazy(() =>
  import("./views/DevToolsView").then((module) => ({
    default: module.DevToolsView,
  })),
);
const ConsoleMode = lazy(() =>
  import("./console/ConsoleMode").then((module) => ({
    default: module.ConsoleMode,
  })),
);
const LibraryTourPractice = lazy(() =>
  import("./tour/LibraryTourPractice").then((module) => ({
    default: module.LibraryTourPractice,
  })),
);
const TourPracticeSurface = lazy(() =>
  import("./tour/TourPracticeSurface").then((module) => ({
    default: module.TourPracticeSurface,
  })),
);

class ImporterErrorBoundary extends Component<
  { children: ReactNode },
  { error: Error | null }
> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Library importer failed to render", error, info);
  }

  render() {
    if (this.state.error) {
      return (
        <div className="rounded-lg border border-danger-border bg-danger-tint px-4 py-3 text-sm text-danger">
          {t("The library importer could not be opened: {{message}}", {
            message: this.state.error.message,
          })}
        </div>
      );
    }
    return this.props.children;
  }
}

// A page that throws while rendering must not take the whole window with it:
// tracking and update checks start from App and keep running, and switching
// to another page tries again.
class PageErrorBoundary extends Component<
  { view: string; children: ReactNode },
  { error: Error | null }
> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(`${this.props.view} page failed to render`, error, info);
  }

  componentDidUpdate(previous: { view: string }) {
    if (this.state.error && previous.view !== this.props.view) {
      this.setState({ error: null });
    }
  }

  render() {
    if (this.state.error) {
      return (
        <div
          role="alert"
          className="mt-5 rounded-lg border border-danger-border bg-danger-tint px-4 py-3 text-sm text-danger"
        >
          {t(
            "This page couldn't be shown: {{message}}. Tracking keeps running. Open another page, or send feedback if this keeps happening.",
            { message: this.state.error.message },
          )}
        </div>
      );
    }
    return this.props.children;
  }
}

function backToMyGames() {
  const { libraryImportProvider, setActiveView, setLibraryTab } =
    useAppStore.getState();
  setLibraryTab(libraryImportProvider);
  setActiveView("games");
}

type ViewMeta = {
  label: string;
  subtitle: string;
  icon: typeof Play;
  imageSrc?: string;
  component: ReactNode;
};

function emulatorViews() {
  return Object.fromEntries(
    EMULATORS.map((adapter) => [
      adapter.id,
      {
        label: adapter.label,
        subtitle: adapter.subtitle,
        icon: Cpu,
        imageSrc: emulatorAssetUrls[adapter.id],
        // Keyed so switching emulator pages starts from fresh page state.
        component: <EmulatorView key={adapter.id} emulatorId={adapter.id} />,
      },
    ]),
  ) as Record<EmulatorId, ViewMeta>;
}

// A function, so labels and subtitles follow the current language.
function views(): Record<ViewId, ViewMeta> {
  return {
    now: {
      label: t("Now Playing"),
      subtitle: t("What you're playing right now"),
      icon: Play,
      component: <NowPlayingView />,
    },
    emulating: {
      label: t("Now Emulating"),
      subtitle: t("Games currently running inside emulators"),
      icon: Play,
      component: <NowEmulatingView />,
    },
    ...emulatorViews(),
    software: {
      label: t("Software"),
      subtitle: t(
        "Apps like Discord and launchers, kept apart from your games",
      ),
      icon: AppWindow,
      component: <SoftwareView />,
    },
    memoryLane: {
      label: t("Memory lane"),
      subtitle: t("Find the games you played years ago"),
      icon: Hourglass,
      component: <MemoryLaneView />,
    },
    games: {
      label: t("My Games"),
      subtitle: t("Every game PlayCounter has tracked for you"),
      icon: Gamepad2,
      // Mounted separately so its shared data can load before the cards.
      component: null,
    },
    accounts: {
      label: accountsT("Launcher accounts"),
      subtitle: accountsT("Manage your launcher connections in one place."),
      icon: UsersRound,
      component: <LauncherAccountsView />,
    },
    // The player's page: their card and showcase, or what an account is for.
    // Not in the navigation lists: the row at the bottom of the sidebar opens
    // it. The account's settings are a group of Settings.
    profile: {
      label: accountsT("Profile"),
      subtitle: accountsT("Your player card and showcase"),
      icon: CircleUserRound,
      component: <AccountView />,
    },
    import: {
      label: t("Import library"),
      subtitle: t("Bring an existing game library into PlayCounter"),
      icon: Download,
      component: (
        <div className="grid gap-4">
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              icon={ArrowLeft}
              data-controller-item="view-link"
              onClick={backToMyGames}
            >
              {t("Back to My Games")}
            </Button>
            <Button
              variant="secondary"
              icon={UsersRound}
              data-controller-item="view-link"
              onClick={() => useAppStore.getState().setActiveView("accounts")}
            >
              {accountsT("Manage accounts")}
            </Button>
          </div>
          <ImporterErrorBoundary>
            <Suspense
              fallback={
                <PlayCounterLoader
                  label={t("Loading importer…")}
                  className="min-h-[320px] text-text-muted"
                />
              }
            >
              <ImportLibraryView />
            </Suspense>
          </ImporterErrorBoundary>
        </div>
      ),
    },
    discovered: {
      label: t("Discovered"),
      subtitle: t("Apps found on this PC, ready to match"),
      icon: ListChecks,
      component: <DiscoveredView />,
    },
    history: {
      label: t("My History"),
      subtitle: t("Your past play sessions"),
      icon: BarChart3,
      component: <HistoryView />,
    },
    achievements: {
      label: t("Achievements"),
      subtitle: t("Unlocked achievements and progress toward what comes next"),
      icon: Trophy,
      component: <AchievementsView />,
    },
    tierList: {
      label: t("Tier list"),
      subtitle: t("Your games from S to F, in your order"),
      icon: Layers,
      component: <TierListView />,
    },
    settings: {
      label: t("Settings"),
      subtitle: t("Configure how PlayCounter runs"),
      icon: Settings,
      component: <SettingsView />,
    },
    dev: {
      label: t("Dev Tools"),
      subtitle: t("Diagnostics and developer tools"),
      icon: Bug,
      component: <DevToolsView />,
    },
  };
}

function sidebarSections(): Array<{
  id: string;
  label: string;
  items: ViewId[];
}> {
  return [
    {
      id: "library",
      label: t("Library"),
      items: ["now", "games", "emulating", ...EMULATOR_IDS],
    },
    {
      id: "discover",
      label: t("Discover"),
      items: ["achievements", "tierList", "history", "software", "memoryLane"],
    },
    {
      id: "system",
      label: t("System"),
      items: ["discovered", "accounts", "settings", "dev"],
    },
  ];
}

const isEmulatorNavItem = (item: ViewId) =>
  item === "emulating" || isEmulatorId(item);

const STORAGE_KEY = "playcounter:v1";

let startupPreferenceSynced = false;

const POPUP_PAUSE_MS = 24 * 60 * 60_000;

export function App() {
  const contentRef = useRef<HTMLDivElement>(null);
  const shellRef = useRef<HTMLElement>(null);
  const noticesRef = useRef<HTMLDivElement>(null);
  const titleBarArtRef = useRef<HTMLDivElement>(null);
  // Fade only the artwork layer. Changing an inherited header variable and
  // then measuring width here forces style recalculation on every scroll.
  const syncTitleBarFade = (content: HTMLElement) => {
    const art = titleBarArtRef.current;
    if (!art) return;
    const fade = Math.max(0, Math.min(1, 1 - content.scrollTop / 180));
    art.style.opacity = `calc(var(--titlebar-art-opacity) * ${fade.toFixed(3)})`;
  };
  const controllerModeRef = useRef(false);
  const [appVersion, setAppVersion] = useState<string | null>(null);
  const [controllerModeActive, setControllerModeActive] = useState(false);
  const [startupUpdate, setStartupUpdate] = useState<UpdateCheckResult | null>(
    null,
  );
  const [installProgress, setInstallProgress] =
    useState<InstallProgress | null>(null);
  const [installingUpdate, setInstallingUpdate] = useState(false);
  const [installFailed, setInstallFailed] = useState(false);
  // "Continue for now" on a failed required update, until the next start.
  const [requiredPostponed, setRequiredPostponed] = useState(false);
  const [startupNotesOpen, setStartupNotesOpen] = useState(false);
  const [devToolsEnabled, setDevToolsEnabled] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const activeView = useAppStore((state) => state.activeView);
  // Console mode covers the app; what lies under it takes no focus.
  const consoleOpen = useConsoleModeOpen();
  const languageRevision = useSyncExternalStore(
    subscribeLanguage,
    getLanguageRevision,
    getLanguageRevision,
  );
  const [suspenseBusyCount, setSuspenseBusyCount] = useState(0);
  const handleViewSuspenseChange = useCallback((delta: 1 | -1) => {
    setSuspenseBusyCount((count) => Math.max(0, count + delta));
  }, []);
  const playtimeShown = useAppStore(
    (state) => state.settings.playtimeShown ?? "all",
  );
  const parkedInTray = useParkedInTray();
  const dragRegion = useWindowDragRegion();
  // My Games and Now Playing carry their own hero; My History too, built
  // from the play history itself, and the Profile its own banner, so the
  // pinned-game banner stays off there.
  const viewBannerEnabled = useAppStore(
    (state) =>
      activeView !== "games" &&
      activeView !== "now" &&
      activeView !== "history" &&
      activeView !== "profile" &&
      state.settings.viewShowHero?.[activeView] === true,
  );
  const setViewShowHero = useAppStore((state) => state.setViewShowHero);
  const [viewBannerArt, setViewBannerArt] = useState<string | null>(null);
  const [importerMounted, setImporterMounted] = useState(
    activeView === "import",
  );
  const renderImporter = importerMounted || activeView === "import";
  // Launcher imports are off during a visit (docs/visit-mode-plan.md).
  const visiting = useVisiting();
  useEffect(() => {
    if (activeView === "import") setImporterMounted(true);
  }, [activeView]);
  // Paint navigation first, then build the library in an interruptible render.
  // Keep it mounted after opening so filters, card state, and covers survive.
  // The Account page's player card shows the library's games and hours; the
  // Tier list page shows the same list. Details or a context menu opened from
  // Now Playing also mounts the cardless host right away.
  const gameDetailsRequested = useGameDetailsRequest(
    (state) => state.request !== null,
  );
  const journalRequested = useAppStore((state) => state.journalTarget !== null);
  const deferredGamesRequested = useDeferredValue(
    activeView === "games" ||
      activeView === "profile" ||
      activeView === "tierList" ||
      viewBannerEnabled,
    false,
  );
  const [gamesMounted, setGamesMounted] = useState(false);
  const [gamesOpened, setGamesOpened] = useState(false);
  const renderGames =
    gamesMounted ||
    deferredGamesRequested ||
    gameDetailsRequested ||
    journalRequested;
  useEffect(() => {
    if (deferredGamesRequested || gameDetailsRequested || journalRequested)
      setGamesMounted(true);
    if (activeView === "games") setGamesOpened(true);
  }, [
    activeView,
    deferredGamesRequested,
    gameDetailsRequested,
    journalRequested,
  ]);
  const libraryImportProvider = useAppStore(
    (state) => state.libraryImportProvider,
  );
  const activeViewLabel =
    activeView === "import"
      ? t("Import from {{LIBRARY_PROVIDER_LABELS}}", {
          LIBRARY_PROVIDER_LABELS:
            LIBRARY_PROVIDER_LABELS[libraryImportProvider],
        })
      : views()[activeView].label;
  const activeViewSubtitle =
    activeView === "import"
      ? importProfile(libraryImportProvider).hasPlaytime
        ? t(
            "Bring your {{providerName}} games and their playtime into PlayCounter",
            {
              providerName: LIBRARY_PROVIDER_LABELS[libraryImportProvider],
            },
          )
        : t("Add your {{providerName}} games to PlayCounter", {
            providerName: LIBRARY_PROVIDER_LABELS[libraryImportProvider],
          })
      : views()[activeView].subtitle;
  const activeTour = useAppStore((state) => state.activeTour);
  const activeTourId = activeTour?.tourId ?? null;
  const tour = activeTourId ? findTour(activeTourId) : undefined;
  const practiceStep =
    (tour?.practice || tour?.simulation) && activeTour
      ? tour.steps[activeTour.stepIndex]
      : undefined;
  const showViewBanner = viewBannerEnabled && !activeTour;
  const tourProgress = useAppStore((state) => state.tourProgress);
  const lastSeenReleaseNotesVersion = useAppStore(
    (state) => state.lastSeenReleaseNotesVersion,
  );
  const hadPersistedStateOnStartup = useAppStore(
    (state) => state.hadPersistedStateOnStartup,
  );
  const currentNotesOpen = useAppStore((state) => state.currentNotesOpen);
  const markReleaseNotesSeen = useAppStore(
    (state) => state.markReleaseNotesSeen,
  );
  const openCurrentReleaseNotes = useAppStore(
    (state) => state.openCurrentReleaseNotes,
  );
  const closeCurrentReleaseNotes = useAppStore(
    (state) => state.closeCurrentReleaseNotes,
  );
  const discordInviteDone = useAppStore((state) => state.discordInviteDone);
  const discordInviteSnoozedAt = useAppStore(
    (state) => state.discordInviteSnoozedAt,
  );
  const hasFinishedSession = useAppStore(
    (state) =>
      state.archivedSeconds > 0 ||
      state.recentSessions.some((session) => session.endedAt !== null),
  );
  const [discordInviteOpen, setDiscordInviteOpen] = useState(false);
  const [openMessage, setOpenMessage] = useState<PlayerMessage | null>(null);
  const lastPopupAt = useRef<number | null>(null);
  const setActiveView = useAppStore((state) => state.setActiveView);
  const setHistoryQuery = useAppStore((state) => state.setHistoryQuery);
  const setHistoryGameKey = useAppStore((state) => state.setHistoryGameKey);
  const runtimeError = useAppStore((state) => state.runtimeError);
  const runtimeErrorClosable = useAppStore(
    (state) => state.runtimeErrorClosable,
  );
  const isOffline = useIsOffline();
  const apiEndpoint = useAppStore((state) => state.settings.apiEndpoint);
  useLauncherAccountChecks(apiEndpoint);
  const accountsNeedingSignIn = useLoginWarningCount();
  const addToast = useAppStore((state) => state.addToast);
  const needsReviewCount = useNeedsReviewCount();
  const hasAmbiguousMatch = useAppStore(
    (state) => state.ambiguousMatches.length > 0,
  );
  const activeSessionsCount = useAppStore(
    (state) =>
      state.activeSessions.filter((session) => !session.emulator).length,
  );
  const knownEmulators = useAppStore((state) => state.knownEmulators);
  const emulatorDetectionEnabled = useAppStore(
    (state) => state.settings.emulatorDetection !== false,
  );
  const ignoredEmulatorIds = useAppStore(
    (state) => state.settings.ignoredEmulatorIds ?? [],
  );
  const ignoredEmulatorSet = new Set(
    ignoredEmulatorIds.map((id) => id.toLowerCase()),
  );
  const trackTools = useAppStore((state) => state.settings.trackTools === true);
  const emulatorHostRunning = useProcessScan(
    (state) =>
      emulatorDetectionEnabled &&
      state.processes.some(
        (process) =>
          process.emulatorId &&
          !ignoredEmulatorSet.has(process.emulatorId.toLowerCase()),
      ),
  );
  const emulatorSessionRunning = useAppStore(
    (state) =>
      emulatorDetectionEnabled &&
      state.activeSessions.some(
        (session) =>
          session.emulator &&
          !ignoredEmulatorSet.has(session.emulator.emulatorId.toLowerCase()),
      ),
  );
  const emulatorIsRunning = emulatorHostRunning || emulatorSessionRunning;
  const emulatorObservations = useAppStore(
    (state) => state.emulatorObservations,
  );
  const emulatorMappings = useAppStore((state) => state.emulatorMappings);
  const emulatorReviewCount = (emulatorId: string) =>
    emulatorObservations.filter(
      (item) =>
        item.kind === "content" &&
        item.emulatorId === emulatorId &&
        needsPick(item),
    ).length +
    [...emulatorMappings.values()].filter(
      (mapping) =>
        mapping.emulatorId === emulatorId && mapping.needsConfirmation,
    ).length;
  const emulatorTourDemo = emulatorTourDemoActive(activeTourId);
  const emulatorsHidden =
    !emulatorTourDemo &&
    (!emulatorDetectionEnabled ||
      [...knownEmulators.keys()].every((id) =>
        ignoredEmulatorSet.has(id.toLowerCase()),
      ));
  const sidebarEmulatorBadge = (item: EmulatorId) =>
    emulatorTourDemo && item === TOUR_DEMO_EMULATOR.emulatorId
      ? 1
      : emulatorReviewCount(item);
  const savedSidebarCollapsed = useAppStore(
    (state) => state.settings.sidebarCollapsed === true,
  );
  // Focus mode (ui/focusMode.ts) shows the rail without changing the setting.
  const focusMode = useFocusMode((state) => state.active);
  const focusRail = useFocusMode((state) => state.active && !state.sidebarOpen);
  const sidebarCollapsed = savedSidebarCollapsed || focusRail;
  // Banner artwork continues behind the title bar at either banner size.
  // Two independent zooms: navigation chrome and the content area. CSS zoom
  // keeps pointer coordinates consistent; portals to <body> stay at 100%.
  const contentScale = useAppStore((state) =>
    normalizeInterfaceScale(state.settings.contentScale, DEFAULT_CONTENT_SCALE),
  );
  const menuScale = useAppStore((state) =>
    normalizeInterfaceScale(state.settings.menuScale, DEFAULT_MENU_SCALE),
  );
  const setSavedSidebarCollapsed = useAppStore(
    (state) => state.setSidebarCollapsed,
  );
  // In focus mode opening and folding the sidebar lasts until focus mode
  // ends; the saved setting stays as the player left it.
  const setSidebarCollapsed = (collapsed: boolean) => {
    if (useFocusMode.getState().active) {
      useFocusMode.setState({ sidebarOpen: !collapsed });
      if (!collapsed) setSavedSidebarCollapsed(false);
    } else setSavedSidebarCollapsed(collapsed);
  };
  const sourcesCollapsed = useAppStore(
    (state) => state.settings.sidebarSourcesCollapsed === true,
  );
  const setSidebarSourcesCollapsed = useAppStore(
    (state) => state.setSidebarSourcesCollapsed,
  );
  const emulatorsCollapsed = useAppStore(
    (state) => state.settings.sidebarEmulatorsCollapsed === true,
  );
  const setSidebarEmulatorsCollapsed = useAppStore(
    (state) => state.setSidebarEmulatorsCollapsed,
  );
  const libraryTab = useAppStore((state) => state.libraryTab);
  const importMenu = useContextMenu();
  // The title bar uses the same image frame as the banner and its lower
  // continuation, darkened so the controls stay readable.
  const heroArt = useLibrarySources((state) =>
    state.heroVisible ? state.heroArt : null,
  );
  const nowArt = useLibrarySources((state) => state.nowArt);
  // The Profile's banner is its page's stage (docs/profile-redesign-mockups.html, A).
  const profileArt = useProfileStageArt((state) => state.art);
  const hasFeaturedGame = useLibrarySources((state) => state.featured !== null);
  const compactBannerVisible = showViewBanner && hasFeaturedGame;
  const viewBannerDetails = useAppStore(
    (state) => state.settings.viewBannerDetails === true,
  );
  // Now Playing always follows the first running game, including when older
  // settings still have its optional library banner enabled.
  const titleBarArt = parkedInTray
    ? null
    : activeView === "now"
      ? nowArt
      : activeView === "profile"
        ? (profileArt?.url ?? null)
        : activeView === "games" && !practiceStep
          ? heroArt
          : compactBannerVisible
            ? viewBannerArt
            : null;
  const artFrame: "card" | "full" =
    activeView === "now" || activeView === "profile" ? "full" : "card";
  // The Profile's banner keeps the height its player picked.
  const artPosition =
    activeView === "profile" && profileArt ? `60% ${profileArt.y}%` : undefined;
  const libraryCount = useLibrarySources((state) =>
    state.ready ? state.gameCount : undefined,
  );
  const hasLibrarySources = useLibrarySources(
    (state) => state.visible && state.tabs.length > 0,
  );
  const setLibraryTab = useAppStore((state) => state.setLibraryTab);

  useLayoutEffect(() => {
    const content = contentRef.current;
    if (!content) return;
    content.scrollTop = 0;
    content.scrollLeft = 0;
    syncTitleBarFade(content);
  }, [activeTourId, activeView]);

  useLayoutEffect(() => {
    const content = contentRef.current;
    if (content) syncTitleBarFade(content);
  }, [titleBarArt]);

  useLayoutEffect(() => {
    const content = contentRef.current;
    const shell = shellRef.current;
    const notices = noticesRef.current;
    if (!content || !shell || !notices) return;
    const set = (name: string, value: string) => {
      if (shell.style.getPropertyValue(name) !== value)
        shell.style.setProperty(name, value);
    };
    // Match the banner's crop when the content resizes, including when its
    // scrollbar appears or disappears. Scrolling needs no width measurement.
    // Notices push the banner down; the art needs their height to stay one
    // picture from the title bar to the banner.
    const syncSizes = () => {
      set("--content-width", `${content.clientWidth}px`);
      set("--notice-height", `${notices.offsetHeight}px`);
    };
    syncSizes();
    const observer = new ResizeObserver(syncSizes);
    observer.observe(content);
    observer.observe(notices);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const handleFullscreenKey = (event: KeyboardEvent) => {
      if (
        event.key !== "F11" ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey
      )
        return;
      event.preventDefault();
      void toggleFullscreen().catch((error) =>
        console.warn("fullscreen toggle failed", error),
      );
    };
    window.addEventListener("keydown", handleFullscreenKey);
    return () => window.removeEventListener("keydown", handleFullscreenKey);
  }, []);

  useEffect(() => {
    const handleControllerMode = (event: Event) => {
      const detail = (event as CustomEvent<{ active?: boolean }>).detail;
      const active = detail?.active === true;
      controllerModeRef.current = active;
      setControllerModeActive(active);
      if (active) {
        document.documentElement.setAttribute("data-controller-mode", "true");
      } else {
        document.documentElement.removeAttribute("data-controller-mode");
      }
    };
    const leaveControllerMode = (event: Event) => {
      if (event.type === "keydown" && !event.isTrusted) return;
      if (!controllerModeRef.current) return;
      deactivateControllerMode();
    };

    window.addEventListener(CONTROLLER_MODE_EVENT, handleControllerMode);
    window.addEventListener("pointermove", leaveControllerMode, true);
    window.addEventListener("pointerdown", leaveControllerMode, true);
    window.addEventListener("keydown", leaveControllerMode, true);
    return () => {
      window.removeEventListener(CONTROLLER_MODE_EVENT, handleControllerMode);
      window.removeEventListener("pointermove", leaveControllerMode, true);
      window.removeEventListener("pointerdown", leaveControllerMode, true);
      window.removeEventListener("keydown", leaveControllerMode, true);
      document.documentElement.removeAttribute("data-controller-mode");
    };
  }, []);

  useEffect(() => {
    void initializeTracker();
    void syncLaunchOnStartupPreference();
    void getVersion()
      .then(setAppVersion)
      .catch(() => setAppVersion(null));

    let cancelled = false;
    let hadSuccessfulCheck = false;
    let updateCheckTimer: number | undefined;

    async function runUpdateCheck() {
      let outcome: UpdateCheckOutcome = "failed";
      let loud = false;
      try {
        const result = await checkForUpdate();
        outcome = result.status;
        // A required update's window brings PlayCounter forward itself.
        loud = result.status === "available" && result.loud && !result.required;
        if (!cancelled && result.status === "available") {
          setStartupUpdate(result);
          useAppStore.getState().setAvailableUpdate(result);
        }
      } catch {
        outcome = "failed";
      }
      if (cancelled) return;

      const plan = planUpdateNotice({
        outcome,
        hadSuccessfulCheck,
        gameRunning: useAppStore.getState().activeSessions.length > 0,
        loud,
      });
      if (outcome !== "failed") hadSuccessfulCheck = true;
      if (plan.reveal) {
        void invoke("show_main_window_for_update").catch(() => undefined);
      }
      updateCheckTimer = window.setTimeout(
        () => void runUpdateCheck(),
        plan.nextCheckMs,
      );
    }

    void readInstallSource().then((source) => {
      if (cancelled) return;
      useAppStore.getState().setInstallSource(source);
      // Steam delivers the Steam copy's updates.
      if (source === "steam") return;
      updateCheckTimer = window.setTimeout(
        () => void runUpdateCheck(),
        UPDATE_FIRST_CHECK_DELAY_MS,
      );
    });

    return () => {
      cancelled = true;
      window.clearTimeout(updateCheckTimer);
    };
  }, []);

  // The tray entry of a quiet update leads to Settings → About, where the
  // update waits; a loud one's card is on every page already.
  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;
    listen("playcounter:tray-update", () => {
      const store = useAppStore.getState();
      if (!store.availableUpdate || store.availableUpdate.loud) return;
      store.setSettingsGroup("about");
      store.setActiveView("settings");
    })
      .then((stop) => {
        if (disposed) stop();
        else unlisten = stop;
      })
      .catch(() => undefined);
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  // The tray entry for a pending update, in the current language.
  useEffect(() => {
    if (startupUpdate?.status !== "available") return;
    void invoke("set_tray_update", {
      label: t("Update available ({{version}})", {
        version: startupUpdate.version,
      }),
    }).catch(() => undefined);
  }, [languageRevision, startupUpdate]);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (!event.ctrlKey || event.altKey || event.metaKey) return;
      const key = event.key.toLowerCase();
      if (event.shiftKey && key === "d") {
        event.preventDefault();
        setDevToolsEnabled((enabled) => !enabled);
      } else if (!event.shiftKey && key === "b") {
        event.preventDefault();
        const { settings, setSidebarCollapsed } = useAppStore.getState();
        const focus = useFocusMode.getState();
        if (focus.active) {
          const open = focus.sidebarOpen && settings.sidebarCollapsed !== true;
          useFocusMode.setState({ sidebarOpen: !open });
          if (!open) setSidebarCollapsed(false);
        } else setSidebarCollapsed(settings.sidebarCollapsed !== true);
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  useEffect(() => {
    if (!devToolsEnabled && activeView === "dev") setActiveView("now");
  }, [activeView, devToolsEnabled, setActiveView]);

  useEffect(() => {
    const decision = decideReleaseNotesDisplay({
      version: appVersion,
      lastSeenVersion: lastSeenReleaseNotesVersion,
      hadPersistedState: hadPersistedStateOnStartup,
      blocked: activeTourId !== null || shouldShowWelcome(tourProgress),
    });
    if (decision.action === "show") openCurrentReleaseNotes();
    if (decision.action === "mark-seen") {
      markReleaseNotesSeen(decision.version);
    }
  }, [
    activeTourId,
    appVersion,
    hadPersistedStateOnStartup,
    lastSeenReleaseNotesVersion,
    markReleaseNotesSeen,
    openCurrentReleaseNotes,
    tourProgress,
  ]);

  // docs/release-notes.md, "Required": the window waits for a running game,
  // the welcome, a guide, What's new and an install started in Settings.
  const gameRunning = useAppStore((state) => state.activeSessions.length > 0);
  const settingsInstalling = useSettingsOps((state) => state.installingUpdate);
  const requiredUpdateOpen =
    startupUpdate?.status === "available" &&
    startupUpdate.required !== undefined &&
    !requiredPostponed &&
    !settingsInstalling &&
    activeTourId === null &&
    !shouldShowWelcome(tourProgress) &&
    !currentNotesOpen &&
    (installingUpdate || !gameRunning);

  // Every check that finds the update sets it anew, so a window closed to the
  // tray comes forward again with the next one.
  useEffect(() => {
    if (!requiredUpdateOpen || installingUpdate) return;
    void invoke("show_main_window_for_update").catch(() => undefined);
    // Only when the window opens or a check found the update again.
  }, [requiredUpdateOpen, startupUpdate]);

  // One pop-up per start, in this order: a required update, the welcome or the
  // release notes, a message to players, the Discord invite. None covers a guide or another
  // dialog. Runs after the release notes decision above, so the store already
  // says whether they just opened. PlayCounter can stay in the tray for weeks:
  // a message may then open without a new start, a day after the last pop-up.
  const { message: dueMessage, minute: messageMinute } =
    useDueMessage("window");
  const messagesAsked = usePlayerMessages((state) => state.asked);
  const messageMayShow =
    !gameRunning && !consoleOpen && !visiting && !requiredUpdateOpen;
  useEffect(() => {
    if (!appVersion) return;
    if (
      requiredUpdateOpen ||
      shouldShowWelcome(tourProgress) ||
      useAppStore.getState().currentNotesOpen
    ) {
      lastPopupAt.current = Date.now();
      return;
    }
    if (activeTourId !== null || isOffline || openMessage || !messagesAsked)
      return;
    const last = lastPopupAt.current;
    if (dueMessage) {
      if (!messageMayShow) return;
      if (last !== null && Date.now() - last < POPUP_PAUSE_MS) return;
    } else if (
      last !== null ||
      !discordInviteDue({
        done: discordInviteDone,
        snoozedAt: discordInviteSnoozedAt,
        hasFinishedSession,
      })
    ) {
      return;
    }
    if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
    lastPopupAt.current = Date.now();
    if (dueMessage) setOpenMessage(dueMessage);
    else setDiscordInviteOpen(true);
  }, [
    activeTourId,
    appVersion,
    currentNotesOpen,
    discordInviteDone,
    discordInviteSnoozedAt,
    dueMessage,
    hasFinishedSession,
    isOffline,
    messageMayShow,
    messageMinute,
    messagesAsked,
    openMessage,
    requiredUpdateOpen,
    tourProgress,
  ]);

  async function handleInstallStartupUpdate() {
    setStartupNotesOpen(false);
    setInstallingUpdate(true);
    setInstallFailed(false);
    setInstallProgress(null);

    try {
      const installed = await installAvailableUpdate(setInstallProgress);
      if (!installed) {
        setStartupUpdate(null);
        setInstallingUpdate(false);
      }
    } catch {
      setInstallingUpdate(false);
      setInstallFailed(true);
    }
  }

  const startupDisplayNotes =
    startupUpdate?.status === "available"
      ? updateDisplayNotes(startupUpdate)
      : parseManifestNotes(null);
  const installedReleaseNotes = findUnseenReleaseNotes(
    appVersion,
    lastSeenReleaseNotesVersion,
  );

  return (
    <main
      ref={shellRef}
      className="app-shell flex h-screen min-h-[620px] bg-bg text-text selection:bg-accent selection:text-bg"
      data-banner-layout={
        compactBannerVisible && !viewBannerDetails ? "compact" : "full"
      }
      style={
        {
          // Content and menu zoom differently; the banner art has to line up
          // across both, so both sides read the same ratio.
          "--zoom-ratio": contentScale / menuScale,
          // On My Games the bar is 72px tall: 64px of controls plus the
          // 8px gap above the banner, so the key art covers the gap too.
          // Notices between the bar and the banner add their height.
          "--hero-lead": `calc((72px * ${menuScale} + var(--notice-height, 0px)) / ${contentScale})`,
        } as CSSProperties
      }
    >
      <aside
        inert={consoleOpen || undefined}
        data-tour="sidebar"
        data-collapsed={sidebarCollapsed ? "true" : undefined}
        style={{ zoom: menuScale }}
        className={clsx(
          "app-sidebar flex shrink-0 flex-col transition-[width] duration-200 ease-out motion-reduce:transition-none",
          sidebarCollapsed ? "w-[68px]" : "w-[248px]",
        )}
      >
        <div
          data-tauri-drag-region={dragRegion}
          className={clsx(
            "flex h-[72px] shrink-0 items-center",
            sidebarCollapsed ? "justify-center px-2" : "gap-2 px-4",
          )}
        >
          {/* Collapsed, the logo is the way back: a toggle of its own would
              cost a second row on a rail that is all vertical space. */}
          {sidebarCollapsed ? (
            <button
              type="button"
              aria-label={t("Expand sidebar")}
              aria-expanded={false}
              title={t("Expand sidebar (Ctrl+B)")}
              onClick={() => setSidebarCollapsed(false)}
              className="group grid h-11 w-11 place-items-center rounded-xl transition hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
            >
              <img
                src="/brand/playcounter-mark-small.svg"
                alt=""
                draggable={false}
                className="col-start-1 row-start-1 h-9 w-9 object-contain transition group-hover:opacity-0"
              />
              <PanelLeftOpen
                size={18}
                className="col-start-1 row-start-1 text-text-muted opacity-0 transition group-hover:opacity-100"
              />
            </button>
          ) : (
            <>
              <img
                data-tauri-drag-region={dragRegion}
                src="/brand/playcounter-mark.svg"
                alt=""
                draggable={false}
                className="h-11 w-11 shrink-0 object-contain"
              />
              <span
                data-tauri-drag-region={dragRegion}
                className="min-w-0 flex-1 animate-label-in leading-none motion-reduce:animate-none"
              >
                <PlayCounterWordmark
                  size={23}
                  className="pointer-events-none"
                />
              </span>
              <SidebarToggle
                collapsed={false}
                onClick={() => setSidebarCollapsed(true)}
              />
            </>
          )}
        </div>
        <nav
          className={clsx(
            "flex-1 overflow-y-auto overflow-x-hidden pb-6",
            sidebarCollapsed ? "px-2.5" : "px-3",
          )}
        >
          <div className="mx-3 mb-4 h-px bg-border/60" aria-hidden="true" />
          {sidebarSections().map((section, sectionIndex) => {
            const items = section.items.filter(
              (item) =>
                (item !== "software" ||
                  trackTools ||
                  activeView === "software") &&
                (!isEmulatorNavItem(item) || !emulatorsHidden) &&
                (item !== "dev" || devToolsEnabled) &&
                (item !== "emulating" ||
                  emulatorTourDemo ||
                  emulatorIsRunning ||
                  activeView === "emulating") &&
                (!isEmulatorId(item) ||
                  (emulatorTourDemo &&
                    item === TOUR_DEMO_EMULATOR.emulatorId) ||
                  (knownEmulators.has(item) && !ignoredEmulatorSet.has(item))),
            );
            if (items.length === 0) return null;

            const renderNavItem = (item: ViewId) => {
              const view = views()[item];
              const canExpandSources =
                item === "games" && hasLibrarySources && !sidebarCollapsed;
              // Keep available source groups accessible across views.
              const showSources = canExpandSources && !sourcesCollapsed;
              return (
                <div key={item} className="relative flex flex-col gap-0.5">
                  <SidebarButton
                    icon={view.icon}
                    imageSrc={view.imageSrc}
                    label={view.label}
                    count={item === "games" ? libraryCount : undefined}
                    trailingSpace={canExpandSources}
                    collapsed={sidebarCollapsed}
                    active={
                      activeView === item ||
                      (item === "games" && activeView === "import")
                    }
                    // Views a pad can't work: Discovered's review takes a
                    // mouse, Launcher accounts' sign-ins open launcher
                    // windows. The controller walks past them.
                    controllerEnabled={
                      item !== "discovered" &&
                      item !== "accounts" &&
                      item !== "dev"
                    }
                    dataTour={`nav-${item}`}
                    onContextMenu={
                      item === "games"
                        ? importMenu.props.onContextMenu
                        : undefined
                    }
                    badge={
                      item === "discovered"
                        ? needsReviewCount
                        : item === "accounts"
                          ? accountsNeedingSignIn || undefined
                          : isEmulatorId(item)
                            ? sidebarEmulatorBadge(item)
                            : undefined
                    }
                    warn={
                      item === "now"
                        ? hasAmbiguousMatch
                        : item === "accounts"
                          ? accountsNeedingSignIn > 0
                          : undefined
                    }
                    isPlaying={
                      item === "now" && !hasAmbiguousMatch
                        ? activeSessionsCount > 0
                        : item === "emulating"
                          ? emulatorTourDemo || emulatorIsRunning
                          : undefined
                    }
                    onClick={() => {
                      if (item === "discovered" && activeView === item) {
                        window.dispatchEvent(
                          new CustomEvent("playcounter:discovered-reset"),
                        );
                      }
                      if (item === "history") {
                        setHistoryQuery("");
                        setHistoryGameKey(null);
                      }
                      // Second click on My Games: back to the whole
                      // library instead of staying on a source.
                      if (
                        item === "games" &&
                        activeView === "games" &&
                        libraryTab !== "all"
                      ) {
                        setLibraryTab("all");
                      }
                      setActiveView(item);
                    }}
                  />
                  {canExpandSources ? (
                    <button
                      type="button"
                      data-controller-item="sidebar-toggle"
                      aria-label={
                        sourcesCollapsed ? t("Show sources") : t("Hide sources")
                      }
                      title={
                        sourcesCollapsed ? t("Show sources") : t("Hide sources")
                      }
                      aria-expanded={!sourcesCollapsed}
                      onClick={() =>
                        setSidebarSourcesCollapsed(!sourcesCollapsed)
                      }
                      className="absolute right-1.5 top-1.5 grid h-8 w-8 place-items-center rounded-lg text-text-muted transition hover:bg-surface-hover hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
                    >
                      <ChevronDown
                        size={16}
                        className={clsx(
                          "transition-transform duration-200",
                          sourcesCollapsed && "-rotate-90",
                        )}
                      />
                    </button>
                  ) : null}
                  {showSources ? <SidebarSources /> : null}
                  {item === "games" ? (
                    <MyGamesImportMenu
                      open={importMenu.open}
                      position={importMenu.position}
                      onClose={importMenu.close}
                      anchorRef={importMenu.anchorRef}
                    />
                  ) : null}
                </div>
              );
            };
            // Emulator entries close the Library section. They share one
            // wrapper so the emulator guide can ring them together.
            const emulatorItems = items.filter(isEmulatorNavItem);
            const emulatorPages = items.filter(isEmulatorId);
            // Two or more emulators fold under one Emulators row, like the
            // sources under My Games. The emulator guide keeps the row open
            // so its steps can point at an emulator.
            const groupEmulators = emulatorPages.length >= 2;
            const emulatorsOpen =
              !groupEmulators || emulatorTourDemo || !emulatorsCollapsed;
            const emulatorBadgeTotal = emulatorPages.reduce(
              (total, item) => total + sidebarEmulatorBadge(item),
              0,
            );

            return (
              <div key={section.id}>
                {sectionIndex > 0 ? (
                  <div
                    className="mx-3 my-4 h-px bg-border/60"
                    aria-hidden="true"
                  />
                ) : null}
                {sidebarCollapsed ? null : (
                  <div className="animate-label-in px-3 pb-2.5 text-[11px] font-bold uppercase tracking-[0.16em] text-text-muted/70 motion-reduce:animate-none">
                    {section.label}
                  </div>
                )}
                <div className="flex flex-col gap-1">
                  {items
                    .filter((item) => !isEmulatorNavItem(item))
                    .map(renderNavItem)}
                  {/* Sets the live emulator view apart from Now Playing. */}
                  {emulatorItems.includes("emulating") ? (
                    <div
                      className="mx-4 my-1 h-px bg-border/40"
                      aria-hidden="true"
                    />
                  ) : null}
                  {emulatorItems.length > 0 ? (
                    <div
                      data-tour="nav-emulators"
                      className="flex flex-col gap-1"
                    >
                      {emulatorItems.includes("emulating")
                        ? renderNavItem("emulating")
                        : null}
                      {groupEmulators ? (
                        <SidebarButton
                          icon={Cpu}
                          label={t("Emulators")}
                          collapsed={sidebarCollapsed}
                          expanded={emulatorsOpen}
                          // Folded shut, the row stands in for the open
                          // emulator page, the way My Games does for sources.
                          active={
                            !emulatorsOpen &&
                            isEmulatorId(activeView) &&
                            emulatorPages.includes(activeView)
                          }
                          badge={
                            emulatorsOpen
                              ? undefined
                              : emulatorBadgeTotal || undefined
                          }
                          controllerEnabled
                          dataTour="nav-emulator-group"
                          onClick={() =>
                            setSidebarEmulatorsCollapsed(!emulatorsCollapsed)
                          }
                        />
                      ) : null}
                      {emulatorsOpen ? emulatorPages.map(renderNavItem) : null}
                    </div>
                  ) : null}
                  {section.id === "system" ? (
                    <SidebarButton
                      icon={MessageSquarePlus}
                      label={t("Help & Feedback")}
                      collapsed={sidebarCollapsed}
                      active={feedbackOpen}
                      disabled={isOffline}
                      title={
                        isOffline
                          ? t("Feedback unavailable offline")
                          : undefined
                      }
                      dataTour="send-feedback"
                      onClick={() => setFeedbackOpen(true)}
                    />
                  ) : null}
                </div>
              </div>
            );
          })}
        </nav>
        <div
          className={clsx(
            "border-t border-border/50 py-3",
            sidebarCollapsed ? "px-2" : "px-5",
          )}
        >
          <AppStatusIndicator
            apiEndpoint={apiEndpoint}
            version={appVersion}
            compact={sidebarCollapsed}
          />
        </div>
      </aside>
      <section
        inert={consoleOpen || undefined}
        data-controller-mode={controllerModeActive ? "true" : undefined}
        className="relative flex min-w-0 flex-1 flex-col"
      >
        {/* The title bar and the notices under it share one layer of key art,
            so the picture runs on behind the notices down to the banner. */}
        <div className="relative shrink-0">
          {titleBarArt ? (
            <div
              ref={titleBarArtRef}
              aria-hidden="true"
              style={{ zoom: menuScale }}
              className="titlebar-art pointer-events-none absolute inset-0 overflow-hidden"
            >
              {/* Same image frame as the card and lower continuation. The
                  card starts its crop --hero-lead lower, leaving this strip
                  directly above it. */}
              <ArtImage
                key={titleBarArt}
                src={titleBarArt}
                data-no-shimmer
                onError={() => markCoverUnavailable(titleBarArt)}
                style={{
                  objectPosition: artPosition,
                  // Replaced elements do not stretch between left and right;
                  // the width has to be explicit.
                  left: 0,
                  width: "calc(var(--content-width, 100%) * var(--zoom-ratio))",
                  height: `calc(${
                    artFrame === "card"
                      ? "(var(--banner-height) + var(--art-tail, var(--banner-tail)))"
                      : "560px"
                  } * var(--zoom-ratio) + 72px + var(--notice-height, 0px) / ${menuScale})`,
                }}
                className={clsx(
                  "absolute top-0 object-cover",
                  artFrame === "card" ? "object-[72%_0%]" : "object-[60%_0%]",
                )}
              />
            </div>
          ) : null}
          <header
            data-tour="header"
            data-tauri-drag-region={dragRegion}
            data-art={titleBarArt ? "true" : undefined}
            style={{ zoom: menuScale }}
            className={clsx(
              // z-30 lifts help and notification popovers above the content
              // and the notices.
              "app-titlebar relative z-30 flex items-stretch",
              titleBarArt ? "h-[72px] pb-2" : "h-16",
            )}
          >
            <div
              data-tauri-drag-region={dragRegion}
              className="flex min-w-0 flex-1 items-center justify-center px-4"
            >
              <GlobalSearch />
            </div>
            <div className="titlebar-actions flex shrink-0 items-center gap-1.5 pr-3">
              <HelpButton />
              <HeaderLinks />
              <NotificationBell />
              <AccountButton />
            </div>
            <WindowControls />
          </header>
          {/* Notices above the page, as wide as the page's own cards; the
              strip collapses when none shows. Over key art the banner
              follows right below, so the strip brings the gap itself. */}
          <div
            ref={noticesRef}
            style={{
              // The page's px-7 at the page's zoom, plus its scrollbar.
              paddingLeft: `calc(28px * ${contentScale})`,
              paddingRight: `calc(100% - var(--content-width, 100%) * ${contentScale} + 28px * ${contentScale})`,
            }}
            className={clsx(
              "relative flex flex-col gap-2 empty:hidden",
              titleBarArt ? "pb-3 pt-1" : "pt-3",
            )}
          >
            <VisitNotice />
            <RequestWarning
              apiEndpoint={apiEndpoint}
              runtimeError={runtimeError}
              runtimeErrorClosable={runtimeErrorClosable}
            />
            {startupUpdate?.status === "available" && startupUpdate.loud ? (
              <UpdateNotice
                version={startupUpdate.version}
                installing={installingUpdate}
                progress={installProgress}
                hasNotes={!isEmptyDisplayNotes(startupDisplayNotes)}
                onOpenNotes={() => setStartupNotesOpen(true)}
                onInstall={() => void handleInstallStartupUpdate()}
              />
            ) : null}
            <AddedNotice />
            <LanguageNotice />
            {messageMayShow && activeTourId === null ? (
              <PlayerMessageCard />
            ) : null}
          </div>
        </div>
        <div data-tour-viewport className="relative min-h-0 flex-1">
          <div
            ref={contentRef}
            data-tour="content"
            data-controller-scroll
            data-controller-content="true"
            tabIndex={-1}
            aria-busy={
              (activeView === "games" && !renderGames && !practiceStep) ||
              suspenseBusyCount > 0
            }
            aria-label={t("{{view}} content", { view: activeViewLabel })}
            style={{ zoom: contentScale }}
            onScroll={(event) => syncTitleBarFade(event.currentTarget)}
            className={clsx(
              "controller-content absolute inset-0 isolate overflow-auto px-7 pb-8",
              titleBarArt ? "pt-0" : "pt-5",
            )}
          >
            {titleBarArt && artFrame === "full" ? (
              <div
                aria-hidden="true"
                className="view-backdrop pointer-events-none absolute inset-x-0 top-0 -z-10"
                // 560px of art inside the content; the image reaches
                // --hero-lead further up, behind the title bar, so both halves
                // are one crop of the same picture.
                style={{ height: "560px" }}
              >
                <ArtImage
                  key={titleBarArt}
                  src={titleBarArt}
                  srcSet={artSrcSet(titleBarArt)}
                  data-no-shimmer
                  sizes="100vw"
                  onError={() => markCoverUnavailable(titleBarArt)}
                  style={{
                    objectPosition: artPosition,
                    top: "calc(var(--hero-lead, 0px) * -1)",
                    height: "calc(100% + var(--hero-lead, 0px))",
                  }}
                  className="absolute inset-x-0 w-full object-cover object-[60%_0%]"
                />
                <div className="view-backdrop-shade absolute inset-0" />
              </div>
            ) : null}
            {/* Pages remount once a newly picked language has loaded or when
                Settings › Playtime changes: their texts are read while rendering. */}
            <Fragment key={`${languageRevision}:${playtimeShown}`}>
              <PageErrorBoundary view={activeView}>
                {activeView !== "games" &&
                showViewBanner &&
                !parkedInTray &&
                !focusMode ? (
                  <ViewBanner
                    view={activeView}
                    onArtworkChange={setViewBannerArt}
                  />
                ) : null}
                {/* The Profile's stage carries the player's name instead, the
                    Tier list page the open list's. */}
                {activeView !== "games" &&
                activeView !== "profile" &&
                activeView !== "tierList" &&
                !focusMode ? (
                  <ViewHeading
                    label={activeViewLabel}
                    subtitle={activeViewSubtitle}
                    action={
                      !activeTour &&
                      activeView !== "now" &&
                      activeView !== "history" ? (
                        <Button
                          variant="ghost"
                          icon={viewBannerEnabled ? EyeOff : ImageIcon}
                          aria-pressed={viewBannerEnabled}
                          title={
                            viewBannerEnabled
                              ? t("Hide banner in {{view}}", {
                                  view: activeViewLabel,
                                })
                              : t("Show banner in {{view}}", {
                                  view: activeViewLabel,
                                })
                          }
                          onClick={() =>
                            setViewShowHero(activeView, !viewBannerEnabled)
                          }
                          className="shrink-0 text-xs"
                        >
                          {viewBannerEnabled
                            ? t("Hide banner")
                            : t("Show banner")}
                        </Button>
                      ) : undefined
                    }
                  />
                ) : null}
                {!tour?.simulation &&
                !parkedInTray &&
                activeView !== "import" &&
                activeView !== "games" ? (
                  visiting && activeView === "accounts" ? (
                    <NotDuringVisit />
                  ) : (
                    <Suspense
                      fallback={
                        <ViewLoadingFallback
                          label={t("Loading {{view}}…", {
                            view: activeViewLabel,
                          })}
                          onBusyChange={handleViewSuspenseChange}
                        />
                      }
                    >
                      {views()[activeView].component}
                    </Suspense>
                  )
                ) : null}
                {activeView === "games" && !renderGames && !practiceStep ? (
                  <PlayCounterLoader
                    label={t("Loading your games…")}
                    className="min-h-[320px] text-text-muted"
                  />
                ) : null}
              </PageErrorBoundary>
              {renderGames ? (
                <div hidden={activeView !== "games" || Boolean(practiceStep)}>
                  <PageErrorBoundary view={activeView}>
                    <Suspense
                      fallback={
                        <ViewLoadingFallback
                          active={activeView === "games" && !practiceStep}
                          label={
                            activeView === "games" && !practiceStep
                              ? t("Loading your games…")
                              : null
                          }
                          onBusyChange={handleViewSuspenseChange}
                        />
                      }
                    >
                      <MyGamesView
                        renderContent={gamesOpened || activeView === "games"}
                        parked={parkedInTray}
                      />
                    </Suspense>
                  </PageErrorBoundary>
                </div>
              ) : null}
              {practiceStep && tour?.simulation ? (
                <Suspense fallback={null}>
                  <TourPracticeSurface
                    key={tour.id}
                    tour={tour}
                    stepId={practiceStep.id}
                  />
                </Suspense>
              ) : practiceStep && activeTourId ? (
                <Suspense fallback={null}>
                  <LibraryTourPractice
                    key={activeTourId}
                    tourId={activeTourId}
                    stepId={practiceStep.id}
                  />
                </Suspense>
              ) : null}
              {renderImporter ? (
                <div
                  hidden={activeView !== "import" || Boolean(tour?.simulation)}
                >
                  {visiting ? <NotDuringVisit /> : views().import.component}
                </div>
              ) : null}
            </Fragment>
          </div>
          {controllerModeActive ? (
            <div
              aria-hidden="true"
              className="controller-scroll-focus-indicator pointer-events-none absolute right-5 top-5 z-40 flex items-center gap-2 rounded-full border border-accent/60 bg-bg/95 px-3 py-2 text-xs font-semibold text-accent-ink shadow-raised backdrop-blur"
            >
              <ControllerButtonGlyph button="RIGHT_STICK" size="small" />
              <span>{t("Scrolling this view")}</span>
            </div>
          ) : null}
          {/* Scroll Fade Overlay */}
          <div className="pointer-events-none absolute bottom-0 left-0 right-0 h-10 bg-gradient-to-t from-bg to-transparent" />
          {activeView === "games" || activeView === "history" ? (
            <BackToTopButton containerRef={contentRef} />
          ) : null}
        </div>
        {controllerModeActive ? <ControllerModeFooter /> : null}
      </section>
      {feedbackOpen ? (
        <FeedbackDialog onClose={() => setFeedbackOpen(false)} />
      ) : null}
      {currentNotesOpen && appVersion && installedReleaseNotes.length > 0 ? (
        <WhatsNewDialog
          releases={installedReleaseNotes}
          onClose={() => closeCurrentReleaseNotes(appVersion)}
          onStartTour={(id) => {
            closeCurrentReleaseNotes(appVersion);
            useAppStore.getState().startTour(id);
          }}
        />
      ) : null}
      {discordInviteOpen ? (
        <DiscordInviteDialog onClose={() => setDiscordInviteOpen(false)} />
      ) : null}
      {openMessage && messageMayShow ? (
        <PlayerMessageWindow
          message={openMessage}
          onClose={() => setOpenMessage(null)}
        />
      ) : null}
      <ScreenshotViewer />
      {startupNotesOpen && startupUpdate?.status === "available" ? (
        <ReleaseNotesDialog
          version={startupUpdate.version}
          eyebrow={t("Update available")}
          sections={[
            {
              version: startupUpdate.version,
              notes: startupDisplayNotes,
            },
          ]}
          onClose={() => setStartupNotesOpen(false)}
          footer={
            <div className="flex justify-end">
              <Button
                variant="primary"
                icon={Download}
                loading={installingUpdate}
                data-autofocus
                onClick={() => void handleInstallStartupUpdate()}
              >
                {installingUpdate ? t("Installing…") : t("Install update")}
              </Button>
            </div>
          }
        />
      ) : null}
      {consoleOpen ? (
        <Suspense fallback={null}>
          <ConsoleMode />
        </Suspense>
      ) : null}
      {requiredUpdateOpen ? (
        <RequiredUpdateDialog
          installedVersion={appVersion}
          version={startupUpdate.version}
          notice={startupUpdate.required ?? {}}
          installing={installingUpdate}
          progress={installProgress}
          failed={installFailed}
          onInstall={() => void handleInstallStartupUpdate()}
          onPostpone={() => setRequiredPostponed(true)}
        />
      ) : null}
      <ToastViewport />
      <WelcomePrompt />
      <TourOverlay />
      <GlobalTooltip />
    </main>
  );
}

function ViewLoadingFallback({
  active = true,
  label,
  onBusyChange,
}: {
  active?: boolean;
  label: string | null;
  onBusyChange: (delta: 1 | -1) => void;
}) {
  useLayoutEffect(() => {
    if (!active) return;
    onBusyChange(1);
    return () => onBusyChange(-1);
  }, [active, onBusyChange]);

  if (!label) return null;
  return (
    <PlayCounterLoader
      label={label}
      className="min-h-[320px] text-text-muted"
    />
  );
}

function SidebarToggle({
  collapsed,
  onClick,
}: {
  collapsed: boolean;
  onClick: () => void;
}) {
  const label = collapsed ? t("Expand sidebar") : t("Collapse sidebar");
  return (
    <button
      type="button"
      aria-label={label}
      title={t("{{label}} (Ctrl+B)", { label })}
      aria-expanded={!collapsed}
      onClick={onClick}
      className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-text-faint transition hover:bg-surface-hover hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
    >
      {collapsed ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}
    </button>
  );
}

/* The view's name used to live in the window header. The header is a title
   bar now, so each view introduces itself at the top of its own content. */
function ViewHeading({
  label,
  subtitle,
  action,
}: {
  label: string;
  subtitle: string;
  action?: ReactNode;
}) {
  return (
    <div className="mb-5 flex items-start justify-between gap-4">
      <div className="min-w-0">
        <h1 className="text-[22px] font-bold tracking-tight text-text">
          {label}
        </h1>
        <p className="mt-0.5 text-sm text-text-muted">{subtitle}</p>
      </div>
      {action}
    </div>
  );
}

function ControllerModeFooter() {
  const kind = useControllerKind();
  const activeView = useAppStore((state) => state.activeView);
  const hasRunningPcGame = useAppStore((state) =>
    state.activeSessions.some((session) => !session.timer && !session.console),
  );
  return (
    <div
      aria-label={t("Controller mode controls")}
      className="flex h-[49px] shrink-0 items-center justify-between gap-6 overflow-hidden border-t border-border/50 bg-surface/30 px-7 text-xs font-medium text-text-muted backdrop-blur-xl"
    >
      <div className="flex shrink-0 items-center gap-2 font-semibold text-accent-ink">
        <span className="grid h-7 w-7 place-items-center rounded-full border border-accent/40 bg-accent/10 shadow-[0_0_12px_rgb(var(--color-accent)/0.22)]">
          <Gamepad2 size={15} strokeWidth={2.4} />
        </span>
        <span>{t("Controller mode")}</span>
      </div>
      <div className="flex min-w-0 items-center justify-end gap-5 whitespace-nowrap">
        <ControllerHint button="DPAD" label={t("Navigate")} />
        <ControllerHint button="A" label={t("Select")} />
        <ControllerHint button="B" label={t("Back")} />
        <ControllerHint button="RIGHT_STICK" label={t("Scroll")} />
        {/* Only where the button does something. */}
        {activeView === "games" ? (
          <ControllerHint button="Y" label={t("Details")} />
        ) : null}
        {activeView === "history" || activeView === "achievements" ? (
          <ControllerHint button="LB" also="RB" label={t("Switch tab")} />
        ) : null}
        {activeView === "settings" ? (
          <ControllerHint button="LB" also="RB" label={t("Switch page")} />
        ) : null}
        <ControllerHint button="VIEW" label={t("Card size")} />
        <ControllerHint button="MENU" label={t("Console mode")} />
        <div
          className="flex min-w-0 items-center gap-1.5"
          aria-label={
            hasRunningPcGame
              ? t(
                  "Hold {{viewButton}} plus {{bumper}} for two seconds to return to the running game",
                  {
                    viewButton: controllerButtonName(kind, "VIEW"),
                    bumper: controllerButtonName(kind, "RB"),
                  },
                )
              : t(
                  "Hold {{viewButton}} plus {{bumper}} for two seconds to bring PlayCounter forward",
                  {
                    viewButton: controllerButtonName(kind, "VIEW"),
                    bumper: controllerButtonName(kind, "RB"),
                  },
                )
          }
        >
          <ControllerButtonGlyph button="VIEW" />
          <span className="text-text-faint">+</span>
          <ControllerButtonGlyph button="RB" />
          <span className="truncate text-text-faint">
            {hasRunningPcGame
              ? t("Hold 2 sec · Return to game")
              : t("Hold 2 sec · Bring PlayCounter forward")}
          </span>
        </div>
      </div>
    </div>
  );
}

function ControllerHint({
  button,
  also,
  label,
}: {
  button: ControllerControl;
  /** A second button doing the same in the other direction (LB / RB). */
  also?: ControllerControl;
  label: string;
}) {
  const kind = useControllerKind();
  const name = also
    ? `${controllerButtonName(kind, button)} / ${controllerButtonName(kind, also)}`
    : controllerButtonName(kind, button);
  return (
    <span className="flex items-center gap-2" aria-label={`${name}: ${label}`}>
      <ControllerButtonGlyph button={button} />
      {also ? <ControllerButtonGlyph button={also} /> : null}
      <span>{label}</span>
    </span>
  );
}

async function syncLaunchOnStartupPreference() {
  if (startupPreferenceSynced) return;
  startupPreferenceSynced = true;

  const setLaunchOnStartup = useAppStore.getState().setLaunchOnStartup;
  const addRuntimeLogEntry = useAppStore.getState().addRuntimeLogEntry;
  const addToast = useAppStore.getState().addToast;
  const desired = readPersistedLaunchOnStartup();

  // A dev run has a Run value of its own ("PlayCounter (Dev)"), and its exe
  // shows a blank window without the dev server: never write it by itself.
  if (import.meta.env.DEV) {
    setLaunchOnStartup(desired);
    addRuntimeLogEntry("launch on startup left alone in a dev run");
    return;
  }

  try {
    const enabled = await isEnabled();
    // Written again on every start, so Windows starts the copy you started
    // last (Steam or website).
    if (desired) await enable();
    if (!desired && enabled) await disable();
    setLaunchOnStartup(desired);
    addRuntimeLogEntry(`launch on startup ${desired ? "enabled" : "disabled"}`);
  } catch (error) {
    const detail = formatError(error);
    addRuntimeLogEntry(`launch on startup sync failed: ${detail}`);
    addToast({
      tone: "error",
      title: t("Startup setting failed"),
      detail,
    });
  }
}

function readPersistedLaunchOnStartup() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return true;
    const parsed = JSON.parse(raw) as {
      settings?: { launchOnStartup?: unknown };
    };
    return parsed.settings?.launchOnStartup !== false;
  } catch {
    return true;
  }
}

export function ToastViewport() {
  const toasts = useAppStore((state) => state.toasts);
  const dismissToast = useAppStore((state) => state.dismissToast);

  // On the page body above every window-covering layer (dialogs z-50, the
  // screenshot viewer, the guide and the welcome prompt z-70), or a toast
  // shown while one is open is hidden behind it. Tooltips stay above.
  return createPortal(
    <div
      aria-label={t("Notifications")}
      className="pointer-events-none fixed bottom-5 right-5 z-[75] grid w-[min(22rem,calc(100vw-2.5rem))] gap-3"
    >
      {toasts.map((toast) => (
        <ToastCard
          key={toast.id}
          toast={toast}
          onDismiss={() => dismissToast(toast.id)}
        />
      ))}
    </div>,
    document.body,
  );
}

function ToastCard({
  toast,
  onDismiss,
}: {
  toast: Toast;
  onDismiss: () => void;
}) {
  const [leaving, setLeaving] = useState(false);
  // Errors stay twice as long: they carry detail worth reading.
  const lifetimeMs = toast.tone === "error" ? 8400 : 4200;
  // The parent re-renders on every store change; keep the latest callback
  // without restarting the exit timer, or a burst of toasts keeps a fading
  // card stuck on screen.
  const onDismissRef = useRef(onDismiss);
  onDismissRef.current = onDismiss;

  useEffect(() => {
    const hideTimer = window.setTimeout(() => setLeaving(true), lifetimeMs);
    return () => window.clearTimeout(hideTimer);
  }, [lifetimeMs]);

  useEffect(() => {
    if (!leaving) return;
    const removeTimer = window.setTimeout(() => onDismissRef.current(), 260);
    return () => window.clearTimeout(removeTimer);
  }, [leaving]);

  const presentation =
    toast.tone === "success"
      ? { icon: Check, toneClass: "app-toast-success" }
      : toast.tone === "error"
        ? { icon: AlertTriangle, toneClass: "app-toast-error" }
        : { icon: Info, toneClass: "app-toast-info" };
  const ToneIcon = presentation.icon;

  return (
    <article
      aria-atomic="true"
      aria-live={toast.tone === "error" ? "assertive" : "polite"}
      className={`app-toast pointer-events-auto ${presentation.toneClass} ${leaving ? "animate-toast-out" : "animate-toast-in"}`}
      style={{ "--toast-lifetime": `${lifetimeMs}ms` } as CSSProperties}
    >
      <div className="flex items-start gap-3 py-3 pl-4 pr-2.5">
        <span aria-hidden="true" className="app-toast-symbol">
          {toast.emoji ? (
            <span className="text-base leading-none">{toast.emoji}</span>
          ) : (
            <ToneIcon size={18} strokeWidth={2.2} />
          )}
        </span>
        <div className="min-w-0 flex-1">
          <div className="break-words text-sm font-medium leading-5 text-text">
            {toast.title}
          </div>
          {toast.detail ? (
            <div className="mt-0.5 break-words text-xs leading-[1.45] text-text-muted">
              {toast.detail}
            </div>
          ) : null}
        </div>
        {toast.action ? (
          <button
            type="button"
            disabled={leaving}
            onClick={() => {
              toast.action!.run();
              setLeaving(true);
            }}
            className="-mt-0.5 shrink-0 rounded-md px-2.5 py-1 text-sm font-semibold text-accent-ink transition hover:bg-accent-tint focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50"
          >
            {toast.action.label}
          </button>
        ) : null}
        <button
          type="button"
          aria-label={t("Dismiss notification")}
          onClick={() => setLeaving(true)}
          className="app-toast-dismiss -mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-md transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <X size={15} />
        </button>
      </div>
      <div aria-hidden="true" className="app-toast-progress" />
    </article>
  );
}

function AppStatusIndicator({
  apiEndpoint,
  version,
  compact = false,
}: {
  apiEndpoint: string;
  version: string | null;
  compact?: boolean;
}) {
  // Read here, not in App: the health check writes a new check time every
  // minute, and only this indicator shows it.
  const health = useAppStore((state) => state.backendHealth);
  const environment = stageBadge(BUILD_STAGE);
  const title = health.checkedAt
    ? `${health.detail ?? health.status} - ${new Date(health.checkedAt).toLocaleTimeString(appLocale())} - ${apiEndpoint}`
    : t("Checking connection to PlayCounter ({{apiEndpoint}})", { apiEndpoint });

  if (compact) {
    return (
      <div
        title={`${title} - ${environment.label} ${version ? `v${version}` : ""}`}
        className="flex justify-center text-[11px] font-medium"
      >
        <BackendStatusIndicator health={health} iconOnly />
      </div>
    );
  }

  return (
    <div
      title={title}
      className="flex items-center justify-between gap-3 text-[11px] font-medium"
    >
      <BackendStatusIndicator health={health} />
      <div className="flex min-w-0 items-center gap-2 text-text-faint">
        <span className={environment.className}>{environment.label}</span>
        <span
          className="h-3 w-[1.5px] shrink-0 rounded-full bg-border"
          aria-hidden="true"
        />
        <span className="truncate tracking-wider">
          {version ? `v${version}` : "v..."}
        </span>
      </div>
    </div>
  );
}

function BackendStatusIndicator({
  health,
  iconOnly = false,
}: {
  health: {
    status: "checking" | "online" | "offline" | "reconnecting";
    checkedAt: string | null;
    detail: string | null;
  };
  iconOnly?: boolean;
}) {
  const label = (text: string) =>
    iconOnly ? (
      <span className="sr-only">{text}</span>
    ) : (
      <span className="tracking-wide">{text}</span>
    );

  if (health.status === "online") {
    return (
      <span className="inline-flex shrink-0 items-center gap-1.5 text-success drop-shadow-[0_0_6px_rgb(var(--color-success)/0.4)] transition-all">
        <Wifi size={13} strokeWidth={2.5} />
        {label(t("Online"))}
      </span>
    );
  }

  if (health.status === "offline") {
    return (
      <span className="inline-flex shrink-0 items-center gap-1.5 text-warning drop-shadow-[0_0_6px_rgb(var(--color-warning)/0.4)] transition-all">
        <WifiOff size={13} strokeWidth={2.5} />
        {label(t("Offline"))}
      </span>
    );
  }

  if (health.status === "reconnecting") {
    return (
      <span className="inline-flex shrink-0 items-center gap-1.5 text-info transition-all">
        <LoaderCircle size={13} strokeWidth={2.5} className="animate-spin" />
        {label(t("Reconnecting"))}
      </span>
    );
  }

  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 text-text-muted transition-all">
      <LoaderCircle size={13} strokeWidth={2.5} className="animate-spin" />
      {label(t("Checking"))}
    </span>
  );
}

function stageBadge(stage: Stage) {
  switch (stage) {
    case "local":
      return { label: t("Local"), className: "font-medium text-text-muted" };
    case "test":
      return { label: t("Test"), className: "font-medium text-info" };
    case "prod":
      return { label: t("Prod"), className: "font-medium text-danger" };
  }
}

function formatError(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}
