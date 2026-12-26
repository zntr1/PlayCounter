import { discoveredCopy } from "../../library/folderRuntime";
import clsx from "clsx";
import {
  AlertTriangle,
  AppWindow,
  Check,
  CheckCircle,
  CheckSquare,
  ChevronRight,
  EyeOff,
  Gamepad2,
  RotateCcw,
  Search,
  Send,
  SkipForward,
  Undo2,
  Copy,
  X,
} from "lucide-react";
import type { CommunityMetadataCandidate } from "@playcounter/shared";
import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Trans } from "react-i18next";
import { createPortal } from "react-dom";
import {
  addCustomGame,
  addDatabaseGameLocally,
  addSharedCustomGame,
  applyKnownGameMatch,
  ignoreDiscoveredProcess,
  ignoreDiscoveredProcesses,
  linkServerKnownFiles,
  markCommunitySuggestionRejected,
  recheckExecutable,
  restoreIgnoredDiscoveredProcesses,
  restoreIgnoredExeFolder,
  scanProcessesNow,
  sendSharedFileGame,
  setUserIgnoredProcess,
  type BulkIgnoreDiscoveredOutcome,
  type IgnoredProcessSuggestionOutcome,
} from "../../tracker";
import { sentForReviewDetail } from "../sharedFileReview";
import {
  useAppStore,
  useIsOffline,
  useProcessScan,
  type ExeCacheEntry,
  type ProcessSnapshot,
  type Toast,
} from "../../store";
import {
  getDiscoveryStatus,
  NEEDS_REVIEW_STATUSES,
  type DiscoveryStatus,
} from "../../discoveredReview";
import { ExeIcon } from "../ExeIcon";
import {
  exeProductName,
  exePublisher,
  peekExeDetails,
  useExeDetails,
  type ExeDetails,
} from "../exeDetails";
import { describeExeFolder, type GameLocation } from "../../exeFolder";
import { isEmulatorExe } from "@playcounter/core/emulators/registry";
import { SoftwareDialog } from "../SoftwareDialog";
import { useCommunityGameCorrection } from "../useCommunityGameCorrection";
import { hasOpenContextMenu } from "../ContextMenu";
import { useEscapeClearsSearch } from "../useEscapeClearsSearch";
import { Panel, SourceBadge } from "../components";
import {
  paginateExecutables,
  sortIgnoredExecutables,
  sortReviewExecutables,
  type IgnoredProcessSort,
} from "../discoveredSort";
import {
  AnimatedCount,
  Button,
  IconButton,
  Input,
  Modal,
  Select,
  Switch,
} from "../primitives";
import { useDiscoveredSample } from "../tour/discoveredSample";
import { GuideLink } from "../tour/GuideLink";
import { TourSampleSearch } from "../tour/TourSampleSearch";
import {
  isSearchableGameQuery,
  type CommunityMetadataSearchOptions,
  type CommunityMetadataSort,
} from "../../communityMetadataSearch";

import {
  useContextMenu,
  ContextMenu,
  ContextMenuItem,
  ContextMenuSeparator,
} from "../primitives";
import {
  pendingFolderFind,
  readWatchFolders,
} from "../../library/watchFolderState";
import { isGenericExeName } from "@playcounter/core/library/exeCandidates";
import {
  gameFolderName,
  genericExeFolder,
  isSortedGenericCopy,
} from "@playcounter/core/library/genericExeLinks";
import { notifyFolderIgnored } from "./folderIgnoredToast";
import { appLocale, getT } from "../../i18n";
import { nativeText } from "../../nativeText";
import { HIDDEN_DIGITS, playtimeHidden } from "../../playtimeVisibility";

const t = getT("discovered");

function genericSearchTitle() {
  return t(
    "Search for this game. Because many games use this file name, it's linked only to this folder and sent for review.",
  );
}

// Single floating heart shown briefly after a successful "Add & Share".
// Lives outside the heavy view so firing it never re-renders the list.
function HeartOverlay() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    function handleShow() {
      setVisible(true);
    }
    window.addEventListener("playcounter:heart", handleShow);
    return () => window.removeEventListener("playcounter:heart", handleShow);
  }, []);

  useEffect(() => {
    if (!visible) return;
    const timer = setTimeout(() => setVisible(false), 1500);
    return () => clearTimeout(timer);
  }, [visible]);

  if (!visible) return null;

  return createPortal(
    <div
      className="pointer-events-none fixed inset-0 z-[100] grid place-items-center"
      aria-hidden="true"
    >
      <span className="animate-heart-float text-6xl">❤️</span>
    </div>,
    document.body,
  );
}

function showHeart() {
  window.dispatchEvent(new Event("playcounter:heart"));
}

export type DiscoveredExecutable = ProcessSnapshot & {
  key: string;
  isRunning: boolean;
  status: DiscoveryStatus;
  cacheEntry: ExeCacheEntry | null;
  /** A guide's sample app. */
  isTutorial?: boolean;
  /** A sample app has no file to read its name and publisher from. */
  details?: ExeDetails;
  /** The game folder a watched folder turned up this file in. */
  foundIn?: string;
  /** One folder's Game.exe ignored on this PC; Restore lifts only that. */
  ignoredFolderKey?: string;
};

/** Name and publisher of an app: read from its file, or a sample's own. */
function useExecutableDetails(executable: DiscoveredExecutable) {
  const read = useExeDetails(executable.details ? null : executable.exePath);
  return executable.details ?? read;
}

type DiscoverySection = {
  id: "running" | "saved";
  title: string;
  description: string;
  executables: DiscoveredExecutable[];
};

type DiscoveryGroup = {
  id: string;
  title: string;
  description: string;
  statuses: DiscoveryStatus[];
  defaultOpen: boolean;
  tone: "review" | "local" | "userIgnored" | "systemIgnored";
};

function statusLabels(): Record<DiscoveryStatus, string> {
  return {
    matched: t("Tracked game"),
    custom: t("Added manually"),
    unmatched: t("Not recognized"),
    ignored: t("Ignored by PlayCounter"),
    userIgnored: t("Ignored by you"),
  };
}

const statusClasses: Record<DiscoveryStatus, string> = {
  matched: "bg-success-tint text-success",
  custom: "bg-info-tint text-info",
  unmatched: "bg-surface-hover text-text-muted",
  ignored: "bg-surface-hover text-text-faint",
  userIgnored: "bg-warning-tint text-warning",
};

type FilterId = "review" | "tracked" | "ignored";

function discoveryFilters(): Array<{
  id: FilterId;
  label: string;
  statuses: DiscoveryStatus[];
}> {
  return [
    {
      id: "review",
      label: t("Needs review"),
      statuses: [...NEEDS_REVIEW_STATUSES],
    },
    { id: "tracked", label: t("Tracked"), statuses: ["matched", "custom"] },
    {
      id: "ignored",
      label: t("Ignored"),
      statuses: ["userIgnored", "ignored"],
    },
  ];
}

const IGNORED_PAGE_SIZE = 50;

const statusToTone: Record<DiscoveryStatus, DiscoveryGroup["tone"]> = {
  matched: "local",
  unmatched: "review",
  custom: "local",
  userIgnored: "userIgnored",
  ignored: "systemIgnored",
};

export { useNeedsReviewCount } from "./discoveredReviewCount";

function sortDiscovered(
  left: DiscoveredExecutable,
  right: DiscoveredExecutable,
) {
  const order: Record<DiscoveryStatus, number> = {
    matched: 0,
    custom: 1,
    unmatched: 2,
    userIgnored: 3,
    ignored: 4,
  };

  return (
    order[left.status] - order[right.status] ||
    left.exeName.localeCompare(right.exeName)
  );
}

function unmatchedRetryAt(cacheEntry: ExeCacheEntry | null, retryDays: number) {
  if (cacheEntry?.state !== "unmatched") return null;
  const checkedAt = Date.parse(cacheEntry.lastCheckedAt);
  if (!Number.isFinite(checkedAt)) return null;
  return new Date(checkedAt + retryDays * 24 * 60 * 60 * 1000).toLocaleString(
    appLocale(),
    {
      dateStyle: "medium",
      timeStyle: "short",
    },
  );
}

export function DiscoveredView() {
  // While a guide practises here, sample apps stand in for the scanned ones
  // and no button reaches the tracker.
  const sample = useDiscoveredSample();
  const [pendingExe, setPendingExe] = useState<string | null>(null);
  const [customGameExe, setCustomGameExe] = useState<string | null>(null);
  const [customGameName, setCustomGameName] = useState("");
  const [softwareTarget, setSoftwareTarget] = useState<string | null>(null);
  const [suggestionTarget, setSuggestionTarget] = useState<{
    key: string;
    exeName: string;
    exePath: string | null;
    /** Game.exe and co.: the pick is linked to this folder and goes to
     *  review from it. */
    sharedFile: boolean;
  } | null>(null);
  const [filter, setFilter] = useState<FilterId>("review");
  const [ignoredSort, setIgnoredSort] =
    useState<IgnoredProcessSort>("lastAdded");
  const [ignoredPage, setIgnoredPage] = useState(1);
  const [search, setSearch] = useState("");
  const [retryingExe, setRetryingExe] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [activeReviewKey, setActiveReviewKey] = useState<string | null>(
    sample?.startKey ?? null,
  );
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(
    () => new Set(),
  );
  const [selectionAnchor, setSelectionAnchor] = useState<string | null>(null);
  const [bulkIgnoring, setBulkIgnoring] = useState(false);
  // The sample's search results are bundled, so it works without a connection.
  const offline = useIsOffline();
  const isOffline = offline && !sample;
  const processes = useProcessScan((state) => state.processes);
  const exeCache = useAppStore((state) => state.exeCache);
  const unmatchedRetryDays = useAppStore(
    (state) => state.settings.unmatchedRetryDays,
  );
  const autoShareIgnoredProcesses = useAppStore(
    (state) => state.settings.autoShareIgnoredProcesses,
  );
  const ignoredProcesses = useAppStore((state) => state.ignoredProcesses);
  const userIgnoredProcesses = useAppStore(
    (state) => state.userIgnoredProcesses,
  );
  const blacklist = useAppStore((state) => state.blacklist);
  const ambiguousMatches = useAppStore((state) => state.ambiguousMatches);
  const scopedExeLinks = useAppStore((state) => state.scopedExeLinks);
  const ignoredExeFolders = useAppStore((state) => state.ignoredExeFolders);
  const toggleBlacklist = useAppStore((state) => state.toggleBlacklist);
  const lastProcessScanAt = useProcessScan((state) => state.lastProcessScanAt);
  const addToast = useAppStore((state) => state.addToast);

  const exitSelectionMode = useCallback(() => {
    setSelectionMode(false);
    setSelectedKeys(new Set());
    setSelectionAnchor(null);
  }, []);

  useEffect(() => {
    function handleReset() {
      setFilter("review");
      setIgnoredSort("lastAdded");
      setIgnoredPage(1);
      setSearch("");
      setActiveReviewKey(null);
      exitSelectionMode();
    }

    window.addEventListener("playcounter:discovered-reset", handleReset);
    return () =>
      window.removeEventListener("playcounter:discovered-reset", handleReset);
  }, [exitSelectionMode]);

  // A guide's step starts the page over, on the app the step is about.
  const sampleScene = sample?.scene;
  const sampleStartKey = sample?.startKey ?? null;
  useEffect(() => {
    if (!sampleScene) return;
    setFilter("review");
    setIgnoredSort("lastAdded");
    setIgnoredPage(1);
    setSearch("");
    setCustomGameExe(null);
    setCustomGameName("");
    setActiveReviewKey(sampleStartKey);
    exitSelectionMode();
  }, [exitSelectionMode, sampleScene, sampleStartKey]);

  // Selection mode takes Escape before search clearing does.
  useEffect(() => {
    if (!selectionMode || bulkIgnoring) return;
    function handleEscape(event: KeyboardEvent) {
      if (
        event.key !== "Escape" ||
        event.defaultPrevented ||
        event.isComposing ||
        hasOpenContextMenu() ||
        (event.target instanceof Element &&
          event.target.closest(
            'input, textarea, select, [contenteditable="true"]',
          ))
      ) {
        return;
      }
      const overlayOpen = [
        ...document.querySelectorAll<HTMLElement>(
          '[role="dialog"], [role="menu"]',
        ),
      ].some((overlay) => overlay.getClientRects().length > 0);
      if (overlayOpen) return;
      event.preventDefault();
      exitSelectionMode();
    }
    window.addEventListener("keydown", handleEscape);
    return () => window.removeEventListener("keydown", handleEscape);
  }, [bulkIgnoring, exitSelectionMode, selectionMode]);

  // Ctrl+F finds this page's own search field, not the title bar's.
  const searchBoxRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (
        event.defaultPrevented ||
        !(event.ctrlKey || event.metaKey) ||
        event.altKey ||
        event.shiftKey ||
        event.key.toLowerCase() !== "f"
      )
        return;
      const input = searchBoxRef.current?.querySelector("input");
      if (!input) return;
      event.preventDefault();
      input.focus();
      input.select();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);
  const clearSearch = useCallback(() => {
    setSearch("");
    setIgnoredPage(1);
  }, []);
  // Escape clears this page's search first, then the title bar's.
  const titleBarHasQuery = useAppStore((state) => state.libraryQuery !== "");
  const clearNextSearch = useCallback(() => {
    if (search) clearSearch();
    else useAppStore.getState().setLibraryQuery("");
  }, [clearSearch, search]);
  useEscapeClearsSearch(
    !selectionMode && (Boolean(search) || titleBarHasQuery),
    clearNextSearch,
  );

  // Clear the retry spinner once the recheck has resolved (a real cache entry
  // reappears for that exe) or after a safety timeout if it never resolves.
  useEffect(() => {
    if (!retryingExe) return;
    const entry = exeCache.get(retryingExe);
    if (entry && entry.state !== "blacklisted" && entry.state !== "unmatched") {
      setRetryingExe(null);
      return;
    }
    const timer = setTimeout(() => setRetryingExe(null), 6000);
    return () => clearTimeout(timer);
  }, [exeCache, retryingExe]);

  function restoreFolder(executable: DiscoveredExecutable) {
    if (!executable.ignoredFolderKey) return;
    restoreIgnoredExeFolder(executable.ignoredFolderKey);
    addToast({
      tone: "success",
      title: t("{{exeName}} restored", { exeName: executable.exeName }),
      detail: t(
        "{{exeName}} in {{foundIn}} can be matched again on the next scan.",
        { exeName: executable.exeName, foundIn: executable.foundIn },
      ),
    });
  }

  async function updateUserIgnored(exeName: string, ignored: boolean) {
    if (sample) {
      sample.act(ignored ? "ignore" : "restore", exeName);
      return true;
    }
    const key = exeName.toLowerCase();
    setPendingExe(key);
    try {
      await setUserIgnoredProcess(exeName, ignored);
      if (!ignored && blacklist.has(key)) toggleBlacklist(exeName, false);
      addToast({
        tone: "success",
        title: ignored
          ? t("{{exeName}} ignored", { exeName })
          : t("{{exeName}} restored", { exeName }),
        detail: ignored
          ? t("{{exeName}} will no longer be matched or tracked.", { exeName })
          : t("{{exeName}} can be matched again on the next scan.", {
              exeName,
            }),
      });
      return true;
    } catch (error) {
      addToast({
        tone: "error",
        title: ignored ? t("Ignore failed") : t("Restore failed"),
        detail: formatError(error),
      });
      return false;
    } finally {
      setPendingExe(null);
    }
  }

  async function ignoreExecutable(exeName: string) {
    if (pendingExe) return false;
    if (sample) {
      sample.act("ignore", exeName);
      return true;
    }
    setPendingExe(exeName.toLowerCase());
    try {
      const outcome = await ignoreDiscoveredProcess(
        exeName,
        exePathFor(exeName),
      );
      notifyIgnoredProcessSuggestionOutcome(exeName, outcome, addToast);
      if (outcome.suggestion.kind === "suggested") {
        showHeart();
      }
      return outcome.localBlockApplied;
    } finally {
      setPendingExe(null);
    }
  }

  function startCustomGameEntry(exeName: string, suggestedName = "") {
    setCustomGameExe(exeName.toLowerCase());
    setCustomGameName(suggestedName);
  }

  // The row's file: a generic name (Game.exe) is linked to its folder.
  function exePathFor(exeName: string) {
    const key = exeName.toLowerCase();
    return (
      allExecutables.find((executable) => executable.key === key)?.exePath ??
      null
    );
  }

  function saveCustomGame(exeName: string) {
    const name = customGameName.trim();
    if (!name) return;
    setCustomGameExe(null);
    setCustomGameName("");
    if (sample) return sample.act("custom", exeName, name);
    addCustomGame(exeName, name, exePathFor(exeName));
    addToast({
      tone: "success",
      title: t("Added to My Games"),
      detail: t("{{name}} is now tracked as a custom game.", { name }),
    });
  }

  const correction = useCommunityGameCorrection({
    exeName: suggestionTarget?.exeName ?? "",
    context: { origin: "discovered" },
    resultInstruction: suggestionTarget?.sharedFile
      ? t("Pick the game in this folder.")
      : t("Pick a game from the database to share this match with the community."),
    onKnownGame: (game) => {
      if (!suggestionTarget) return;
      const { exeName, exePath } = suggestionTarget;
      applyKnownGameMatch(exeName, game, exePath);
      closeCommunitySuggestion();
      addToast({
        tone: "success",
        title: t("Already in IGDB"),
        detail: t(
          "{{name}} is a known IGDB match for {{exeName}} and was applied directly.",
          { name: game.name, exeName },
        ),
      });
      showHeart();
    },
    onRejected: (id, reviewNote, { selection }) => {
      if (!suggestionTarget) return;
      const { exeName } = suggestionTarget;
      addSharedCustomGame(
        exeName,
        selection.name,
        selection.coverUrl,
        id,
        false,
        selection.igdbId,
      );
      markCommunitySuggestionRejected(exeName, reviewNote);
      closeCommunitySuggestion();
      addToast({
        tone: "info",
        title: t("Suggestion already reviewed"),
        detail: reviewNote ?? t("This suggestion was not accepted."),
      });
    },
    onSuggested: (id, verified, { selection }) => {
      if (!suggestionTarget) return;
      const { exeName } = suggestionTarget;
      addSharedCustomGame(
        exeName,
        selection.name,
        selection.coverUrl,
        id,
        verified,
        selection.igdbId,
      );
      closeCommunitySuggestion();
      addToast({
        tone: "success",
        title: t("Game added and shared"),
        detail: t("Your community suggestion was submitted for {{exeName}}.", {
          exeName,
        }),
      });
      showHeart();
    },
  });

  // Software gets a name, art and a sharing choice in its dialog; the sample
  // stops at the button.
  function markSoftware(exeName: string) {
    if (sample) sample.act("software", exeName);
    else setSoftwareTarget(exeName);
  }

  function startCommunitySuggestion(exeName: string) {
    if (sample) return sample.act("search", exeName);
    if (isOffline) {
      addToast({
        tone: "info",
        title: t("Offline"),
        detail: t("Community sharing unavailable offline."),
      });
      return;
    }
    correction.reset();
    const exePath = exePathFor(exeName);
    const sharedFile = isGenericExeName(exeName);
    // A file found in a watched folder is best searched by its folder name;
    // so is Game.exe, whose own name says nothing.
    const folderName =
      pendingFolderFind(exeName)?.folderName ??
      (sharedFile && exePath
        ? gameFolderName(exePath.replace(/[\\/][^\\/]*$/, ""))
        : undefined);
    if (folderName) correction.setSearch(folderName);
    setSuggestionTarget({
      key: exeName.toLowerCase(),
      exeName,
      exePath,
      sharedFile,
    });
  }

  async function addSearchedGameToFolder() {
    const selection = correction.selection;
    if (!suggestionTarget || !selection?.coverUrl) return;
    const { exeName, exePath } = suggestionTarget;
    const game = addDatabaseGameLocally(exeName, exePath, {
      ...selection,
      coverUrl: selection.coverUrl,
    });
    void linkServerKnownFiles(game);
    closeCommunitySuggestion();
    const sent = await sendSharedFileGame(exeName, game, {
      origin: "discovered",
    });
    addToast({
      tone: "success",
      title: t("Added to My Games"),
      detail: sent
        ? sentForReviewDetail(exeName, game.name)
        : t("{{name}} is tracked from this folder.", { name: game.name }),
    });
  }

  function closeCommunitySuggestion() {
    setSuggestionTarget(null);
    correction.reset();
  }

  const discoverySections = useMemo((): DiscoverySection[] => {
    // Exes with a pending ambiguity picker are resolved in Now Playing; do
    // not offer them for review here at the same time.
    const ambiguousKeys = new Set(
      ambiguousMatches.map((match) => match.exeName.toLowerCase()),
    );
    // Review actions apply to an executable name. Keep one row per name here;
    // the tracker retains every process instance for path-scoped matching.
    // A Game.exe tracked through its folder link, or from an ignored folder,
    // is not the unknown Game.exe waiting here, and must not lend it its path.
    const nativeProcesses = [
      ...new Map(
        processes
          .filter(
            (process) =>
              !process.emulatorId &&
              !isSortedGenericCopy(process, scopedExeLinks, ignoredExeFolders),
          )
          .map((process) => [process.exeName.toLowerCase(), process]),
      ).values(),
    ];
    const runningKeys = new Set(
      nativeProcesses.map((process) => process.exeName.toLowerCase()),
    );
    const running = nativeProcesses
      .filter((process) => !ambiguousKeys.has(process.exeName.toLowerCase()))
      .flatMap((process): DiscoveredExecutable[] => {
        const key = process.exeName.toLowerCase();
        const cacheEntry = discoveredCopy(
          exeCache.get(key) ?? null,
          process.exePath,
        );
        const status = getDiscoveryStatus(
          process.exeName,
          cacheEntry ?? undefined,
          ignoredProcesses,
          userIgnoredProcesses,
          blacklist,
        );
        if (!status) return [];

        return [
          {
            ...process,
            key,
            isRunning: true,
            cacheEntry,
            status,
          },
        ];
      });
    const savedByKey = new Map<string, ExeCacheEntry | null>();
    for (const entry of exeCache.values()) {
      const key = entry.exeName.toLowerCase();
      // An emulator's saved lookup predates its support or came from a folder
      // scan; the emulator itself is not a game to review.
      if (
        !runningKeys.has(key) &&
        !ambiguousKeys.has(key) &&
        !isEmulatorExe(key)
      ) {
        savedByKey.set(key, entry);
      }
    }
    for (const exeName of [...userIgnoredProcesses, ...blacklist]) {
      const key = exeName.toLowerCase();
      if (!runningKeys.has(key) && !savedByKey.has(key)) {
        savedByKey.set(key, null);
      }
    }

    const folderFinds = readWatchFolders().pending;
    const saved = [...savedByKey].flatMap(
      ([key, entry]): DiscoveredExecutable[] => {
        const exeName = entry?.exeName ?? key;
        const status = getDiscoveryStatus(
          exeName,
          entry ?? undefined,
          ignoredProcesses,
          userIgnoredProcesses,
          blacklist,
        );
        if (!status) return [];

        return [
          {
            exeName,
            exePath: folderFinds[key]?.exePath ?? entry?.exePath ?? null,
            foundIn: folderFinds[key]?.folderPath,
            key,
            isRunning: false,
            cacheEntry: discoveredCopy(
              entry,
              folderFinds[key]?.exePath ?? entry?.exePath ?? null,
            ),
            status,
          },
        ];
      },
    );
    for (const [key, folder] of ignoredExeFolders) {
      saved.push({
        exeName: folder.exeName,
        exePath: `${folder.pathPrefix}\\${folder.exeName}`,
        foundIn: folder.pathPrefix,
        key: `folder:${key}`,
        isRunning: false,
        cacheEntry: null,
        status: "userIgnored",
        ignoredFolderKey: key,
      });
    }

    return [
      {
        id: "running",
        title: t("Running now"),
        description: t("Apps from the latest scan."),
        executables: running.sort(sortDiscovered),
      },
      {
        id: "saved",
        title: t("Not running"),
        description: t(
          "Apps PlayCounter saw earlier. They stay here until you decide.",
        ),
        executables: saved.sort(sortDiscovered),
      },
    ];
  }, [
    ambiguousMatches,
    blacklist,
    exeCache,
    ignoredExeFolders,
    ignoredProcesses,
    processes,
    scopedExeLinks,
    userIgnoredProcesses,
  ]);

  const scannedExecutables = useMemo(
    () =>
      discoverySections
        .flatMap((section) => section.executables)
        .sort(sortDiscovered),
    [discoverySections],
  );
  const allExecutables = sample ? sample.executables : scannedExecutables;
  const activeFilter =
    discoveryFilters().find((entry) => entry.id === filter) ??
    discoveryFilters()[0];
  const needle = search.trim().toLowerCase();
  const matchesSearch = (executable: DiscoveredExecutable) => {
    if (!needle) return true;
    const matchedName =
      executable.cacheEntry?.state === "matched"
        ? (executable.cacheEntry.gameName ?? "")
        : "";
    return (
      executable.exeName.toLowerCase().includes(needle) ||
      matchedName.toLowerCase().includes(needle) ||
      (executable.exePath?.toLowerCase().includes(needle) ?? false)
    );
  };
  const searchable = allExecutables.filter(matchesSearch);
  const matchingExecutables = searchable.filter((executable) =>
    activeFilter.statuses.includes(executable.status),
  );
  const filteredExecutables =
    filter === "ignored"
      ? sortIgnoredExecutables(matchingExecutables, ignoredSort, [
          ...userIgnoredProcesses,
          ...blacklist,
        ])
      : filter === "review"
        ? sortReviewExecutables(matchingExecutables)
        : matchingExecutables;
  // Ignored splits into the apps you ignored and the ones PlayCounter ignores
  // on its own. Only yours can be restored, so only they are paged.
  const userIgnoredExecutables = filteredExecutables.filter(
    (executable) => executable.status === "userIgnored",
  );
  const builtInIgnoredExecutables = filteredExecutables.filter(
    (executable) => executable.status === "ignored",
  );
  const ignoredPagination = paginateExecutables(
    userIgnoredExecutables,
    ignoredPage,
    IGNORED_PAGE_SIZE,
  );

  function renderExecutableRow(executable: DiscoveredExecutable) {
    return (
      <DiscoveredExecutableRow
        key={executable.key}
        executable={executable}
        customGameName={customGameName}
        groupTone={statusToTone[executable.status]}
        hideStatusLabel={filter === "tracked" || filter === "ignored"}
        isCustomGameEntryOpen={customGameExe === executable.key}
        isPending={pendingExe === executable.key}
        isRetrying={retryingExe === executable.key}
        onCancelCustomGame={() => {
          setCustomGameExe(null);
          setCustomGameName("");
        }}
        onCustomGameNameChange={setCustomGameName}
        onIgnore={() => void ignoreExecutable(executable.exeName)}
        isOffline={isOffline}
        onRecheck={() => {
          if (isOffline || sample) return;
          setRetryingExe(executable.key);
          void recheckExecutable(executable.exeName);
        }}
        onSaveCustomGame={() => saveCustomGame(executable.exeName)}
        onStartCustomGame={() => startCustomGameEntry(executable.exeName)}
        onSuggest={() => startCommunitySuggestion(executable.exeName)}
        onMarkSoftware={() => markSoftware(executable.exeName)}
        onUnignore={() =>
          executable.ignoredFolderKey
            ? restoreFolder(executable)
            : void updateUserIgnored(executable.exeName, false)
        }
        allowTrackingChanges={filter !== "tracked"}
        unmatchedRetryDays={unmatchedRetryDays}
      />
    );
  }

  const isWizardMode = filter === "review";
  const canBulkSelect = isWizardMode && !sample;
  const visibleReviewKeys = useMemo(
    () =>
      isWizardMode
        ? new Set(filteredExecutables.map((executable) => executable.key))
        : new Set<string>(),
    [filteredExecutables, isWizardMode],
  );
  const activeSelectionMode = canBulkSelect && selectionMode;
  const visibleSelectedKeys = useMemo(() => {
    if (!activeSelectionMode) return new Set<string>();
    const next = new Set<string>();
    for (const key of selectedKeys) {
      if (visibleReviewKeys.has(key)) next.add(key);
    }
    return next;
  }, [activeSelectionMode, selectedKeys, visibleReviewKeys]);
  const selectedReviewItems = useMemo(
    () =>
      activeSelectionMode
        ? filteredExecutables.filter((executable) =>
            visibleSelectedKeys.has(executable.key),
          )
        : [],
    [activeSelectionMode, filteredExecutables, visibleSelectedKeys],
  );

  // Leaving Needs review or changing the search scope clears hidden selections.
  useEffect(() => {
    if (!canBulkSelect && selectionMode) {
      exitSelectionMode();
    }
  }, [canBulkSelect, exitSelectionMode, selectionMode]);

  useEffect(() => {
    if (!selectionMode) return;
    setSelectedKeys(new Set());
    setSelectionAnchor(null);
  }, [needle, selectionMode]);

  useEffect(() => {
    if (!selectionMode) return;
    if (filteredExecutables.length === 0 && !needle) {
      exitSelectionMode();
      return;
    }
    setSelectedKeys((current) => {
      if ([...current].every((key) => visibleReviewKeys.has(key))) {
        return current;
      }
      return new Set([...current].filter((key) => visibleReviewKeys.has(key)));
    });
  }, [
    exitSelectionMode,
    filteredExecutables.length,
    needle,
    selectionMode,
    visibleReviewKeys,
  ]);

  function toggleSelectionMode() {
    if (!canBulkSelect || bulkIgnoring) return;
    if (selectionMode) {
      exitSelectionMode();
    } else {
      setCustomGameExe(null);
      setCustomGameName("");
      setSelectedKeys(new Set());
      setSelectionAnchor(null);
      setSelectionMode(true);
    }
  }

  function toggleSelectedKey(key: string, shiftKey: boolean) {
    if (bulkIgnoring) return;
    const orderedKeys = filteredExecutables.map((item) => item.key);
    const targetIndex = orderedKeys.indexOf(key);
    if (targetIndex < 0) return;

    setSelectedKeys((current) => {
      const next = new Set(
        [...current].filter((entry) => visibleReviewKeys.has(entry)),
      );
      const anchorIndex = selectionAnchor
        ? orderedKeys.indexOf(selectionAnchor)
        : -1;
      if (shiftKey && anchorIndex >= 0) {
        const start = Math.min(anchorIndex, targetIndex);
        const end = Math.max(anchorIndex, targetIndex);
        const shouldSelect = !next.has(key);
        for (let index = start; index <= end; index++) {
          if (shouldSelect) next.add(orderedKeys[index]);
          else next.delete(orderedKeys[index]);
        }
      } else if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
    setSelectionAnchor(key);
  }

  function selectAllVisible() {
    if (bulkIgnoring) return;
    setSelectedKeys(
      new Set(filteredExecutables.map((executable) => executable.key)),
    );
  }

  function clearSelected() {
    if (bulkIgnoring) return;
    setSelectedKeys(new Set());
    setSelectionAnchor(null);
  }

  function toggleGroupSelection(groupKeys: readonly string[]) {
    if (bulkIgnoring || groupKeys.length === 0) return;
    setSelectedKeys((current) => {
      const next = new Set(
        [...current].filter((entry) => visibleReviewKeys.has(entry)),
      );
      const allInGroupSelected = groupKeys.every((key) => next.has(key));
      for (const key of groupKeys) {
        if (allInGroupSelected) next.delete(key);
        else next.add(key);
      }
      return next;
    });
  }

  function deselectKeys(keysToRemove: readonly string[]) {
    if (bulkIgnoring || keysToRemove.length === 0) return;
    const drop = new Set(keysToRemove);
    setSelectedKeys((current) => {
      const next = new Set<string>();
      for (const key of current) {
        if (!drop.has(key)) next.add(key);
      }
      return next;
    });
  }

  async function ignoreSelectedExecutables() {
    if (bulkIgnoring || pendingExe || selectedReviewItems.length === 0) return;
    const targets = selectedReviewItems;
    const removedKeys = new Set(targets.map((item) => item.key));
    const remaining = filteredExecutables.filter(
      (item) => !removedKeys.has(item.key),
    );
    const nextActiveKey =
      activeReviewKey && !removedKeys.has(activeReviewKey)
        ? activeReviewKey
        : (remaining[0]?.key ?? null);

    setBulkIgnoring(true);
    try {
      const outcome = await ignoreDiscoveredProcesses(
        targets.map((item) => ({
          exeName: item.exeName,
          exePath: item.exePath,
        })),
      );
      if (outcome.ignoredCount > 0) {
        setActiveReviewKey(nextActiveKey);
        exitSelectionMode();
        if (outcome.suggestedCount > 0) showHeart();
      }
      notifyBulkIgnoredOutcome(outcome, addToast);
    } finally {
      setBulkIgnoring(false);
    }
  }

  let activeReviewItem = null;
  let wizardCurrentIndex = 0;

  if (isWizardMode && filteredExecutables.length > 0) {
    const index = filteredExecutables.findIndex(
      (e) => e.key === activeReviewKey,
    );
    wizardCurrentIndex = index >= 0 ? index : 0;
    activeReviewItem = filteredExecutables[wizardCurrentIndex];
  }

  function handleSkip() {
    if (filteredExecutables.length > 1) {
      const nextIndex = (wizardCurrentIndex + 1) % filteredExecutables.length;
      setActiveReviewKey(filteredExecutables[nextIndex].key);
    }
  }

  function nextReviewKeyAfter(currentKey: string) {
    const currentIndex = filteredExecutables.findIndex(
      (executable) => executable.key === currentKey,
    );
    const remaining = filteredExecutables.filter(
      (executable) => executable.key !== currentKey,
    );
    if (remaining.length === 0) return null;
    if (currentIndex < 0) return remaining[0].key;
    return remaining[Math.min(currentIndex, remaining.length - 1)].key;
  }

  return (
    <div
      data-tour={sample ? "demo-discovery" : undefined}
      className="grid gap-4"
    >
      <HeartOverlay />
      <div className="flex flex-wrap items-center gap-2">
        <div
          data-tour="discovered-filters"
          className="flex flex-wrap items-center gap-2"
        >
          {discoveryFilters().map((entry) => {
            const count = searchable.filter((executable) =>
              entry.statuses.includes(executable.status),
            ).length;
            const active = filter === entry.id;
            const needsAttention = entry.id === "review" && count > 0;
            return (
              <button
                key={entry.id}
                type="button"
                onClick={() => {
                  setFilter(entry.id);
                  setIgnoredPage(1);
                }}
                className={clsx(
                  "inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-sm transition",
                  active
                    ? "bg-accent text-accent-fg"
                    : needsAttention
                      ? "border border-warning-border bg-warning-tint font-medium text-warning hover:brightness-125"
                      : "border border-border text-text-muted hover:bg-surface-hover hover:text-text",
                )}
              >
                {needsAttention && !active ? (
                  <span className="h-1.5 w-1.5 animate-pulse-few rounded-full bg-warning" />
                ) : null}
                {entry.label}
                <AnimatedCount
                  value={count}
                  className={clsx(
                    "rounded-full px-1.5 text-xs",
                    active
                      ? "bg-black/20"
                      : needsAttention
                        ? "bg-warning/20 text-warning"
                        : "bg-surface-hover text-text-faint",
                  )}
                />
              </button>
            );
          })}
        </div>
        <div className="ml-auto flex items-center gap-2">
          <span className="hidden text-xs text-text-faint md:inline">
            {lastProcessScanAt
              ? t("Last scan {{date}}", {
                  date: new Date(lastProcessScanAt).toLocaleTimeString(
                    appLocale(),
                  ),
                })
              : t("No scan yet")}
          </span>
          <div ref={searchBoxRef} className="relative">
            <Search
              size={15}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-faint"
            />
            <Input
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setIgnoredPage(1);
              }}
              onKeyDown={(event) => {
                if (event.key === "Escape" && search) {
                  event.preventDefault();
                  clearSearch();
                }
              }}
              placeholder={t("Search apps…")}
              className="w-56 pl-9"
            />
          </div>
          <Button
            icon={RotateCcw}
            loading={scanning}
            onClick={async () => {
              setScanning(true);
              try {
                if (!sample) await scanProcessesNow();
              } finally {
                setScanning(false);
              }
            }}
          >
            {scanning ? t("Scanning…") : t("Scan")}
          </Button>
        </div>
      </div>

      {isOffline ? (
        <div className="text-sm text-text-muted">
          {t(
            "Community features are paused while offline. Tracking, scanning, and sorting apps on this PC still work.",
          )}
        </div>
      ) : null}

      {isWizardMode ? (
        activeReviewItem ? (
          <div className="grid items-start gap-4 lg:grid-cols-[minmax(240px,300px)_minmax(0,1fr)]">
            <ReviewQueue
              items={filteredExecutables}
              activeKey={activeReviewItem.key}
              onSelect={setActiveReviewKey}
              selectionMode={activeSelectionMode}
              selectedKeys={visibleSelectedKeys}
              disableSelection={!canBulkSelect || Boolean(pendingExe)}
              bulkIgnoring={bulkIgnoring}
              onToggleSelectionMode={toggleSelectionMode}
              onToggleSelected={toggleSelectedKey}
              onSelectAll={selectAllVisible}
              onClearSelection={clearSelected}
              onToggleGroup={toggleGroupSelection}
              onIgnoreSelected={() => void ignoreSelectedExecutables()}
            />
            {activeSelectionMode ? (
              <BulkIgnoreCard
                selectedItems={selectedReviewItems}
                totalCount={filteredExecutables.length}
                autoShareIgnored={autoShareIgnoredProcesses && !isOffline}
                bulkIgnoring={bulkIgnoring}
                onSelectAll={selectAllVisible}
                onClear={clearSelected}
                onRemoveItem={(key) => deselectKeys([key])}
                onKeepLikelyGames={(keys) => deselectKeys(keys)}
                onIgnore={() => void ignoreSelectedExecutables()}
                onCancel={exitSelectionMode}
              />
            ) : (
              <TriageWizardCard
                key={activeReviewItem.key}
                executable={activeReviewItem}
                customGameName={customGameName}
                isCustomGameEntryOpen={customGameExe === activeReviewItem.key}
                isPending={pendingExe === activeReviewItem.key}
                isRetrying={retryingExe === activeReviewItem.key}
                onCancelCustomGame={() => {
                  setCustomGameExe(null);
                  setCustomGameName("");
                }}
                onCustomGameNameChange={setCustomGameName}
                onIgnore={async () => {
                  const nextKey = nextReviewKeyAfter(activeReviewItem.key);
                  const ignored = await ignoreExecutable(
                    activeReviewItem.exeName,
                  );
                  if (ignored) setActiveReviewKey(nextKey);
                }}
                isOffline={isOffline}
                onRecheck={() => {
                  if (isOffline || sample) return;
                  setRetryingExe(activeReviewItem.key);
                  void recheckExecutable(activeReviewItem.exeName);
                }}
                onSaveCustomGame={() =>
                  saveCustomGame(activeReviewItem.exeName)
                }
                onStartCustomGame={() => {
                  startCustomGameEntry(
                    activeReviewItem.exeName,
                    exeProductName(
                      activeReviewItem.details ??
                        peekExeDetails(activeReviewItem.exePath),
                      activeReviewItem.exeName,
                    ) ?? "",
                  );
                }}
                onSuggest={() =>
                  startCommunitySuggestion(activeReviewItem.exeName)
                }
                onMarkSoftware={() => markSoftware(activeReviewItem.exeName)}
                onSkip={() => {
                  sample?.act("skip", activeReviewItem.exeName);
                  handleSkip();
                }}
              />
            )}
          </div>
        ) : search.trim() ? (
          <div className="rounded-md border border-dashed border-border bg-surface px-4 py-10 text-center text-sm text-text-muted">
            {t("No app in the queue matches “{{search}}”.", {
              search: search.trim(),
            })}
          </div>
        ) : (
          <div
            data-tour="discovered-wizard"
            className="flex flex-col items-center justify-center rounded-lg border border-dashed border-border bg-surface px-4 py-16 text-center"
          >
            <div className="mb-4 grid h-16 w-16 place-items-center rounded-full bg-success/10 text-success">
              <CheckCircle size={32} />
            </div>
            <h3 className="mb-1 text-lg font-semibold text-text">
              {t("You're all caught up.")}
            </h3>
            <p className="text-sm text-text-muted">
              {t("Nothing new to review right now.")}
            </p>
            <GuideLink tourId="fix-detection" className="mt-4" />
          </div>
        )
      ) : filteredExecutables.length === 0 ? (
        <div className="rounded-md border border-dashed border-border bg-surface px-4 py-10 text-center text-sm text-text-muted">
          {t("No apps match your filters.")}
        </div>
      ) : filter === "ignored" ? (
        <div className="grid gap-5">
          <section className="grid gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-[11px] font-bold uppercase tracking-[0.16em] text-text-faint">
                {t("Ignored by you · {{count}}", {
                  count: userIgnoredExecutables.length,
                })}
              </h3>
              <Select
                aria-label={t("Sort ignored apps")}
                value={ignoredSort}
                onChange={(event) => {
                  setIgnoredSort(event.target.value as IgnoredProcessSort);
                  setIgnoredPage(1);
                }}
                className="h-9 rounded-lg !py-0 text-[13px]"
              >
                <option value="lastAdded">{t("Sort: Last ignored")}</option>
                <option value="az">{t("Sort: A–Z")}</option>
                <option value="za">{t("Sort: Z–A")}</option>
              </Select>
            </div>
            {userIgnoredExecutables.length === 0 ? (
              <div className="rounded-md border border-dashed border-border bg-surface px-4 py-6 text-center text-sm text-text-muted">
                {t(
                  "Apps you ignore show up here. Restore one to have it checked again.",
                )}
              </div>
            ) : (
              ignoredPagination.items.map(renderExecutableRow)
            )}
            {ignoredPagination.pageCount > 1 ? (
              <div className="mt-1 flex flex-wrap items-center justify-between gap-3 border-t border-border px-1 pt-3 text-sm text-text-muted">
                <span>
                  {t("Showing {{start}}–{{end}} of {{total}}", {
                    start: ignoredPagination.start,
                    end: ignoredPagination.end,
                    total: ignoredPagination.total,
                  })}
                </span>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    disabled={ignoredPagination.page === 1}
                    onClick={() => setIgnoredPage(ignoredPagination.page - 1)}
                    className="rounded-md border border-border px-3 py-1.5 text-text transition hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {t("Previous")}
                  </button>
                  <span>
                    {t("Page {{page}} of {{pageCount}}", {
                      page: ignoredPagination.page,
                      pageCount: ignoredPagination.pageCount,
                    })}
                  </span>
                  <button
                    type="button"
                    disabled={
                      ignoredPagination.page === ignoredPagination.pageCount
                    }
                    onClick={() => setIgnoredPage(ignoredPagination.page + 1)}
                    className="rounded-md border border-border px-3 py-1.5 text-text transition hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {t("Next")}
                  </button>
                </div>
              </div>
            ) : null}
          </section>
          {builtInIgnoredExecutables.length > 0 ? (
            <BuiltInIgnoredSection
              items={builtInIgnoredExecutables}
              forceOpen={Boolean(needle)}
            />
          ) : null}
        </div>
      ) : (
        <div className="grid gap-2">
          {filteredExecutables.map(renderExecutableRow)}
        </div>
      )}
      {softwareTarget ? (
        <SoftwareDialog
          exeName={softwareTarget}
          suggestedName={exeProductName(
            peekExeDetails(
              allExecutables.find(
                (executable) => executable.key === softwareTarget.toLowerCase(),
              )?.exePath,
            ),
            softwareTarget,
          )}
          isOffline={isOffline}
          onClose={() => setSoftwareTarget(null)}
        />
      ) : null}
      {suggestionTarget ? (
        <CommunitySuggestionForm
          key={suggestionTarget.key}
          candidates={correction.candidates}
          exeName={suggestionTarget.exeName}
          hasMore={correction.hasMore}
          message={correction.message}
          search={correction.search}
          selection={correction.selection}
          state={correction.state}
          isOffline={isOffline}
          onApplyCandidate={correction.applyCandidate}
          onCancel={closeCommunitySuggestion}
          onLoadMore={correction.loadMore}
          onSearch={correction.searchFirstPage}
          onSearchChange={correction.setSearch}
          onSearchOptionsChange={correction.resetResults}
          onSubmit={() =>
            void (suggestionTarget.sharedFile
              ? addSearchedGameToFolder()
              : correction.submit())
          }
        />
      ) : null}
      {sample?.searching ? (
        <TourSampleSearch
          share
          exeName={sample.searching}
          onClose={sample.closeSearch}
          onConfirm={sample.confirmSearch}
        />
      ) : null}
    </div>
  );
}

function notifyIgnoredProcessSuggestionOutcome(
  exeName: string,
  outcome: IgnoredProcessSuggestionOutcome,
  addToast: (toast: Omit<Toast, "id">) => void,
) {
  if (outcome.folder) {
    notifyFolderIgnored(exeName, outcome.folder, addToast);
    return;
  }
  if (!outcome.localBlockApplied) {
    addToast({
      tone: "error",
      title: t("Could not ignore {{exeName}}", { exeName }),
      detail: t("PlayCounter could not ignore it on this PC. Try again."),
    });
    return;
  }
  if (!outcome.ignoreFileUpdated) {
    addToast({
      tone: "error",
      title: t("{{exeName}} ignored", { exeName }),
      detail: t(
        "It will come back when you restart PlayCounter because the ignore list couldn't be saved.",
      ),
    });
    return;
  }
  if (outcome.suggestion.kind !== "suggested") {
    addToast({ tone: "success", title: t("{{exeName}} ignored", { exeName }) });
    return;
  }
  addToast({
    tone: "success",
    title: t("{{exeName}} ignored", { exeName }),
    detail:
      outcome.suggestion.status === "already_reviewed"
        ? t("Someone already suggested this one for review.")
        : t("Also sent for review, so other players do not see it either."),
  });
}

function notifyBulkIgnoredOutcome(
  outcome: BulkIgnoreDiscoveredOutcome,
  addToast: (toast: Omit<Toast, "id">) => void,
) {
  if (outcome.ignoredCount === 0) return;
  const title = t("{{count}} apps ignored", { count: outcome.ignoredCount });
  if (!outcome.ignoreFileUpdated) {
    addToast({
      tone: "error",
      title,
      detail: t(
        "Couldn't save your ignore list. These apps will reappear when you restart PlayCounter.",
      ),
    });
    return;
  }

  const detail =
    outcome.suggestedCount > 0
      ? t("Also sent for review, so other players do not see them either.")
      : outcome.folderIgnoredCount === outcome.ignoredCount
        ? t("Ignored only in their current folders on this PC.")
        : undefined;

  const restoredCount = outcome.ignoredCount;
  addToast({
    tone: "success",
    title,
    detail,
    action: {
      label: t("Undo"),
      run: () => {
        void restoreIgnoredDiscoveredProcesses(outcome.undo)
          .then(() => {
            addToast({
              tone: "success",
              title: t("{{count}} apps restored", { count: restoredCount }),
              detail: t("They can be matched again on the next scan."),
            });
          })
          .catch((error) => {
            addToast({
              tone: "error",
              title: t("Restore failed"),
              detail: formatError(error),
            });
          });
      },
    },
  });
}

function looksLikeGame(executable: DiscoveredExecutable) {
  if (executable.foundIn) return true;
  if (!executable.exePath) return false;
  return Boolean(describeExeFolder(executable.exePath).gameLocation);
}

function BulkIgnoreCard({
  selectedItems,
  totalCount,
  autoShareIgnored,
  bulkIgnoring,
  onSelectAll,
  onClear,
  onRemoveItem,
  onKeepLikelyGames,
  onIgnore,
  onCancel,
}: {
  selectedItems: DiscoveredExecutable[];
  totalCount: number;
  autoShareIgnored: boolean;
  bulkIgnoring: boolean;
  onSelectAll: () => void;
  onClear: () => void;
  onRemoveItem: (key: string) => void;
  onKeepLikelyGames: (keys: string[]) => void;
  onIgnore: () => void;
  onCancel: () => void;
}) {
  const likelyGames = selectedItems.filter(looksLikeGame);
  const hasFolderScoped = selectedItems.some((item) =>
    Boolean(genericExeFolder(item)),
  );
  const hasShareable =
    autoShareIgnored &&
    selectedItems.some((item) => !isGenericExeName(item.exeName));
  const allSelected = totalCount > 0 && selectedItems.length === totalCount;

  if (selectedItems.length === 0) {
    return (
      <div
        data-tour="discovered-wizard"
        className="animate-fade-in overflow-hidden rounded-xl border border-border bg-surface p-6 shadow-md sm:p-7"
      >
        <div className="flex flex-col items-center py-6 text-center">
          <div className="mb-4 grid h-14 w-14 place-items-center rounded-2xl border border-border/60 bg-surface-hover text-accent-ink">
            <CheckSquare size={26} aria-hidden="true" />
          </div>
          <h3 className="text-lg font-semibold text-text">
            {t("Select apps to ignore")}
          </h3>
          <p className="mt-1.5 max-w-md text-sm text-text-muted">
            {t(
              "Pick apps from the list on the left to ignore them all at once. Hold Shift to select a range, or filter with search first.",
            )}
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
            {totalCount > 0 ? (
              <Button
                variant="secondary"
                icon={CheckSquare}
                disabled={bulkIgnoring}
                onClick={onSelectAll}
              >
                {t("Select all {{count}}", { count: totalCount })}
              </Button>
            ) : null}
            <Button variant="ghost" disabled={bulkIgnoring} onClick={onCancel}>
              {t("Cancel")}
            </Button>
          </div>
        </div>
      </div>
    );
  }

  const likelyGamePreview =
    likelyGames
      .slice(0, 3)
      .map((item) => item.exeName)
      .join(", ") + (likelyGames.length > 3 ? " …" : "");

  return (
    <div
      data-tour="discovered-wizard"
      className="animate-fade-in overflow-hidden rounded-xl border border-border bg-surface p-6 shadow-md sm:p-7"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3.5">
          <div className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl border border-border/60 bg-surface-hover text-text-muted">
            <EyeOff size={22} aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h3 className="text-xl font-bold text-text" aria-live="polite">
              {t("{{count}} apps selected", { count: selectedItems.length })}
            </h3>
            <p className="text-sm text-text-muted">
              {t("Review the list below before ignoring them.")}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {!allSelected ? (
            <Button
              variant="ghost"
              disabled={bulkIgnoring}
              onClick={onSelectAll}
              className="px-2.5 py-1 text-xs"
            >
              {t("Select all")}
            </Button>
          ) : null}
          <Button
            variant="ghost"
            disabled={bulkIgnoring}
            onClick={onClear}
            className="px-2.5 py-1 text-xs"
          >
            {t("Clear")}
          </Button>
        </div>
      </div>

      {likelyGames.length > 0 ? (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-warning-border bg-warning-tint px-4 py-3 text-sm text-warning">
          <div className="flex min-w-0 items-start gap-2.5">
            <AlertTriangle
              size={16}
              aria-hidden="true"
              className="mt-0.5 shrink-0"
            />
            <div className="min-w-0">
              <div className="font-medium">
                {t("{{count}} selected app looks like a game", {
                  count: likelyGames.length,
                })}
              </div>
              <div className="truncate text-xs opacity-90">
                {likelyGamePreview}
              </div>
            </div>
          </div>
          <Button
            variant="secondary"
            disabled={bulkIgnoring}
            title={t("Remove likely games from this selection")}
            onClick={() =>
              onKeepLikelyGames(likelyGames.map((item) => item.key))
            }
            className="shrink-0 py-1 text-xs"
          >
            {t("Keep")}
          </Button>
        </div>
      ) : null}

      <ul className="mt-4 max-h-72 divide-y divide-border/50 overflow-y-auto rounded-xl border border-border/70 bg-bg/40">
        {selectedItems.map((item) => (
          <BulkIgnorePreviewRow
            key={item.key}
            executable={item}
            disabled={bulkIgnoring}
            onRemove={() => onRemoveItem(item.key)}
          />
        ))}
      </ul>

      {hasShareable || hasFolderScoped ? (
        <div className="mt-3 space-y-1 text-xs text-text-faint">
          {hasShareable ? (
            <p>
              {t(
                "Ignored apps are also suggested for review so other players do not see them.",
              )}
            </p>
          ) : null}
          {hasFolderScoped ? (
            <p>
              {t(
                "Common file names like Game.exe are only ignored in their current folder.",
              )}
            </p>
          ) : null}
        </div>
      ) : null}

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <Button
          variant="primary"
          icon={EyeOff}
          loading={bulkIgnoring}
          onClick={onIgnore}
          className="h-11 px-5 text-sm font-semibold shadow-sm"
        >
          {bulkIgnoring
            ? t("Ignoring…")
            : t("Ignore {{count}} apps", { count: selectedItems.length })}
        </Button>
        <Button
          variant="ghost"
          disabled={bulkIgnoring}
          onClick={onCancel}
          className="h-11 text-sm"
        >
          {t("Cancel")}
        </Button>
      </div>
    </div>
  );
}

function BulkIgnorePreviewRow({
  executable,
  disabled,
  onRemove,
}: {
  executable: DiscoveredExecutable;
  disabled: boolean;
  onRemove: () => void;
}) {
  const productName = exeProductName(
    useExecutableDetails(executable),
    executable.exeName,
  );
  const folderName = executable.exePath
    ? describeExeFolder(executable.exePath).segments.at(-1)?.text
    : undefined;
  const isLikelyGame = looksLikeGame(executable);
  const folderOnly = Boolean(genericExeFolder(executable));

  return (
    <li className="flex min-w-0 items-center gap-3 px-3.5 py-2.5">
      <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-surface-hover">
        <ExeIcon
          exePath={executable.exePath}
          className="h-4 w-4"
          fallback={<AppWindow size={14} className="text-text-faint" />}
        />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="truncate text-sm font-medium text-text">
            {executable.exeName}
          </span>
          {isLikelyGame ? (
            <Gamepad2
              size={13}
              aria-hidden="true"
              className="shrink-0 text-warning"
            />
          ) : null}
          {folderOnly ? (
            <span className="shrink-0 rounded bg-surface-hover px-1.5 py-0.5 text-[11px] text-text-muted">
              {t("This folder only")}
            </span>
          ) : null}
        </div>
        <div className="truncate text-xs text-text-faint">
          {productName ?? folderName ?? t("No details yet")}
        </div>
      </div>
      <button
        type="button"
        disabled={disabled}
        aria-label={t("Remove {{exeName}} from selection", {
          exeName: executable.exeName,
        })}
        onClick={onRemove}
        className="grid h-7 w-7 shrink-0 place-items-center rounded-md text-text-faint transition hover:bg-surface-hover hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 disabled:cursor-not-allowed disabled:opacity-40"
      >
        <X size={14} aria-hidden="true" />
      </button>
    </li>
  );
}

export function TriageWizardCard({
  executable,
  customGameName,
  isCustomGameEntryOpen,
  isOffline,
  isPending,
  isRetrying,
  onCancelCustomGame,
  onCustomGameNameChange,
  onIgnore,
  onMarkSoftware,
  onSaveCustomGame,
  onStartCustomGame,
  onSuggest,
  onSkip,
}: {
  executable: DiscoveredExecutable;
  customGameName: string;
  isCustomGameEntryOpen: boolean;
  isOffline: boolean;
  isPending: boolean;
  isRetrying: boolean;
  onCancelCustomGame: () => void;
  onCustomGameNameChange: (value: string) => void;
  onIgnore: () => void;
  onRecheck?: () => void;
  onSaveCustomGame: () => void;
  onStartCustomGame: () => void;
  onSuggest: () => void;
  onMarkSoftware: () => void;
  onSkip: () => void;
}) {
  const details = useExecutableDetails(executable);
  const productName = exeProductName(details, executable.exeName);
  const publisher = exePublisher(details);
  const trackedSeconds = trackedSecondsFor(executable.cacheEntry);
  return (
    <div
      data-tour="discovered-wizard"
      className="animate-fade-in overflow-hidden rounded-xl border border-border bg-surface shadow-md"
    >
      <div className="p-6 sm:p-7">
        <div
          data-tour="discovered-app"
          className="flex min-w-0 items-start gap-4"
        >
          <div className="grid h-16 w-16 shrink-0 place-items-center rounded-2xl border border-border/60 bg-surface-hover">
            <ExeIcon
              exePath={executable.exePath}
              className="h-9 w-9"
              fallback={<AppWindow size={28} className="text-text-faint" />}
            />
          </div>
          <div data-tour="discovered-evidence" className="min-w-0 flex-1">
            <h3
              className="truncate text-2xl font-bold text-text"
              title={productName ?? executable.exeName}
            >
              {productName ?? executable.exeName}
            </h3>
            {productName || publisher ? (
              <div className="mt-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-sm text-text-muted">
                {productName ? (
                  <span className="font-mono text-[13px] text-text">
                    {executable.exeName}
                  </span>
                ) : null}
                {publisher ? (
                  <span className="truncate">{publisher}</span>
                ) : null}
              </div>
            ) : null}
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-text-muted">
              <span className="inline-flex items-center gap-2">
                <span
                  className={clsx(
                    "h-2 w-2 rounded-full",
                    executable.isRunning
                      ? "bg-success shadow-[0_0_8px_rgb(var(--color-success)/0.6)]"
                      : "bg-text-faint/50",
                  )}
                />
                {executable.isRunning ? t("Running now") : t("Not running")}
              </span>
              {trackedSeconds >= 60 ? (
                <span>
                  {t("{{time}} tracked so far", {
                    time: formatTrackedTime(trackedSeconds),
                  })}
                </span>
              ) : null}
              {isRetrying ? (
                <span className="animate-pulse font-medium text-accent-ink">
                  {t("Checking database…")}
                </span>
              ) : null}
            </div>
            {executable.isTutorial ? (
              <span className="mt-2 inline-flex rounded-full border border-accent/30 bg-accent-tint px-2.5 py-1 text-xs font-semibold text-accent-ink">
                {t("Tutorial sample · not saved")}
              </span>
            ) : null}
          </div>
        </div>

        <ExeFolderEvidence
          exePath={executable.exePath}
          foundIn={executable.foundIn}
        />

        <div className="my-6 h-px bg-border/60" />

        {isCustomGameEntryOpen ? (
          <form
            data-tour="discovered-custom-entry"
            className="mb-6 flex items-center gap-2 rounded-md border border-border bg-surface-hover p-3"
            onSubmit={(event) => {
              event.preventDefault();
              onSaveCustomGame();
            }}
          >
            <Input
              value={customGameName}
              onChange={(event) => onCustomGameNameChange(event.target.value)}
              maxLength={120}
              autoFocus
              placeholder={t("e.g. Stardew Valley (modded)")}
              className="h-10 flex-1 text-base"
            />
            <Button
              type="submit"
              variant="primary"
              icon={Check}
              disabled={!customGameName.trim()}
              className="h-10 px-6"
            >
              {t("Save")}
            </Button>
            <Button
              variant="ghost"
              icon={X}
              onClick={onCancelCustomGame}
              className="h-10 px-3"
            />
          </form>
        ) : null}

        {isGenericExeName(executable.exeName) ? (
          <p className="mb-3 text-sm text-text-muted">{genericSearchTitle()}</p>
        ) : null}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Button
            data-tour="discovered-add-share"
            variant="primary"
            icon={isGenericExeName(executable.exeName) ? Search : Send}
            disabled={
              isOffline || isPending || isRetrying || isCustomGameEntryOpen
            }
            title={
              isOffline ? t("Database search unavailable offline") : undefined
            }
            onClick={onSuggest}
            className="h-12 w-full text-sm font-semibold shadow-sm"
          >
            {isGenericExeName(executable.exeName)
              ? t("Search & Add")
              : t("Add & Share")}
          </Button>
          <Button
            data-tour="discovered-add-custom"
            variant="secondary"
            icon={Gamepad2}
            disabled={isPending || isRetrying || isCustomGameEntryOpen}
            onClick={onStartCustomGame}
            className="h-12 w-full text-sm"
          >
            {t("Add as Custom")}
          </Button>
          <Button
            data-tour="discovered-ignore"
            variant="secondary"
            icon={EyeOff}
            disabled={isPending || isRetrying || isCustomGameEntryOpen}
            onClick={onIgnore}
            className="h-12 w-full text-sm"
          >
            {t("Ignore")}
          </Button>
        </div>
        {/* Offered, not pushed: most apps that are not games should simply be
            ignored. Only apps worth tracking become software. */}
        <div className="mt-4 flex flex-col items-center gap-2 text-sm">
          {/* Software is counted per file name; Game.exe would turn every
              RPG Maker game into software. */}
          {isGenericExeName(executable.exeName) ? null : (
            <div className="flex flex-wrap items-center justify-center gap-x-1.5 text-text-muted">
              <span>{t("Not a game, but you want its time?")}</span>
              <button
                type="button"
                data-tour="discovered-software"
                disabled={isPending || isRetrying || isCustomGameEntryOpen}
                title={t(
                  "Discord, Spotify, a launcher: counted on the Software page, never as a game",
                )}
                onClick={onMarkSoftware}
                className="inline-flex items-center gap-1.5 rounded-md px-1.5 py-0.5 font-medium text-accent-ink transition hover:bg-accent-tint focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <AppWindow size={14} />
                {t("Track as software")}
              </button>
            </div>
          )}
          <Button
            data-tour="discovered-skip"
            variant="ghost"
            icon={SkipForward}
            disabled={isPending || isRetrying || isCustomGameEntryOpen}
            onClick={onSkip}
            className="text-sm hover:bg-surface-hover"
          >
            {t("Skip for now")}
          </Button>
        </div>
      </div>
    </div>
  );
}

/* Apps PlayCounter ignores on its own: system apps, helpers, background
   services. There is nothing to decide about them, so they stay folded away
   unless a search points into them. */
function BuiltInIgnoredSection({
  items,
  forceOpen,
}: {
  items: DiscoveredExecutable[];
  forceOpen: boolean;
}) {
  const [open, setOpen] = useState(false);
  const expanded = open || forceOpen;
  const preview =
    items
      .slice(0, 3)
      .map((item) => item.exeName)
      .join(", ") + (items.length > 3 ? " …" : "");
  return (
    <section className="grid gap-2">
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setOpen(!open)}
        className="flex min-w-0 items-center gap-2 rounded-md py-1 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
      >
        <ChevronRight
          size={14}
          aria-hidden="true"
          className={clsx(
            "shrink-0 text-text-faint transition-transform",
            expanded && "rotate-90",
          )}
        />
        <span className="shrink-0 text-[11px] font-bold uppercase tracking-[0.16em] text-text-faint">
          {t("Ignored by PlayCounter · {{count}}", { count: items.length })}
        </span>
        {expanded ? null : (
          <span className="min-w-0 truncate text-xs text-text-faint">
            {preview}
          </span>
        )}
      </button>
      {expanded ? (
        <Panel className="divide-y divide-border/60 overflow-hidden">
          <p className="px-4 py-2.5 text-xs text-text-faint">
            {t(
              "System apps, helpers and background services on PlayCounter's built-in list. They are never treated as games.",
            )}
          </p>
          {items.map((item) => (
            <div
              key={item.key}
              className="flex min-w-0 items-center gap-3 px-4 py-2 text-sm"
            >
              <ExeIcon
                exePath={item.exePath}
                className="h-4 w-4 shrink-0 opacity-70"
                fallback={
                  <AppWindow size={14} className="shrink-0 text-text-faint" />
                }
              />
              <span
                className="min-w-0 flex-1 truncate text-text-muted"
                title={item.exePath ?? item.exeName}
              >
                {item.exeName}
              </span>
              {item.isRunning ? (
                <span className="shrink-0 text-xs text-text-faint">
                  {t("Running")}
                </span>
              ) : null}
            </div>
          ))}
        </Panel>
      ) : null}
    </section>
  );
}

/* The folder is the best evidence of what an app is. It is shown as a trail,
   and the part that gives a game away is marked. */
function ExeFolderEvidence({
  exePath,
  foundIn,
}: {
  exePath: string | null | undefined;
  foundIn?: string;
}) {
  if (!exePath) {
    return (
      <p data-tour="discovered-folder" className="mt-5 text-sm text-text-faint">
        {t("PlayCounter learns the folder the next time this app runs.")}
      </p>
    );
  }
  const folder = describeExeFolder(exePath);
  // A watched folder was set up for games, so it outweighs the folder name.
  const hint = foundIn
    ? t("Probably a game: it's in a folder you watch.")
    : folder.gameLocation
      ? gameLocationHint(folder.gameLocation)
      : null;
  return (
    <div
      data-tour="discovered-folder"
      className="mt-5 rounded-xl border border-border/70 bg-bg/40 px-4 py-3"
    >
      <div className="text-[11px] font-bold uppercase tracking-[0.16em] text-text-faint">
        {t("Folder")}
      </div>
      <div
        className="mt-1.5 flex flex-wrap items-center gap-x-1 gap-y-0.5 font-mono text-[13px] text-text-muted"
        title={exePath}
      >
        {folder.segments.map((segment, index) => (
          <Fragment key={index}>
            {index > 0 ? (
              <ChevronRight
                size={12}
                aria-hidden="true"
                className="shrink-0 text-text-faint/70"
              />
            ) : null}
            <span
              className={clsx(
                "break-all",
                segment.marker && "text-accent-ink",
                segment.gameFolder && "font-semibold text-text",
              )}
            >
              {segment.text}
            </span>
          </Fragment>
        ))}
      </div>
      {foundIn ? (
        <div
          className="mt-1.5 truncate text-xs text-text-faint"
          title={foundIn}
        >
          {t("Found in {{foundIn}}", { foundIn })}
        </div>
      ) : null}
      {hint ? (
        <div className="mt-2.5 inline-flex items-center gap-1.5 text-sm font-medium text-accent-ink">
          <Gamepad2 size={14} aria-hidden="true" />
          {hint}
        </div>
      ) : null}
    </div>
  );
}

/* Everything left to review, so the queue is visible and any app is one click
   away. Running apps come first, as in the sort. */
function ReviewQueue({
  items,
  activeKey,
  onSelect,
  selectionMode,
  selectedKeys,
  disableSelection,
  bulkIgnoring,
  onToggleSelectionMode,
  onToggleSelected,
  onSelectAll,
  onClearSelection,
  onToggleGroup,
  onIgnoreSelected,
}: {
  items: DiscoveredExecutable[];
  activeKey: string;
  onSelect: (key: string) => void;
  selectionMode: boolean;
  selectedKeys: ReadonlySet<string>;
  disableSelection: boolean;
  bulkIgnoring: boolean;
  onToggleSelectionMode: () => void;
  onToggleSelected: (key: string, shiftKey: boolean) => void;
  onSelectAll: () => void;
  onClearSelection: () => void;
  onToggleGroup: (groupKeys: readonly string[]) => void;
  onIgnoreSelected: () => void;
}) {
  const groups = [
    {
      id: "running",
      label: t("Running now"),
      items: items.filter((item) => item.isRunning),
    },
    {
      id: "earlier",
      label: t("Seen earlier"),
      items: items.filter((item) => !item.isRunning),
    },
  ].filter((group) => group.items.length > 0);
  const selectedCount = selectedKeys.size;
  const allSelected = items.length > 0 && selectedCount === items.length;

  return (
    <Panel dataTour="discovered-queue" className="overflow-hidden">
      <div className="flex items-center justify-between gap-2 border-b border-border/60 px-3 py-2">
        {selectionMode ? (
          <>
            <button
              type="button"
              disabled={bulkIgnoring || items.length === 0}
              onClick={allSelected ? onClearSelection : onSelectAll}
              className="rounded-md px-1.5 py-0.5 text-xs font-medium text-accent-ink transition hover:bg-accent-tint focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {allSelected ? t("Clear") : t("Select all")}
            </button>
            <button
              type="button"
              disabled={bulkIgnoring}
              onClick={onToggleSelectionMode}
              className="rounded-md px-2 py-0.5 text-xs font-medium text-text-muted transition hover:bg-surface-hover hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {t("Done")}
            </button>
          </>
        ) : (
          <>
            <span className="text-[11px] font-bold uppercase tracking-[0.16em] text-text-faint">
              {t("Queue · {{count}}", { count: items.length })}
            </span>
            <button
              type="button"
              disabled={disableSelection || items.length === 0}
              aria-pressed={selectionMode}
              title={t("Select multiple apps to ignore")}
              onClick={onToggleSelectionMode}
              className="inline-flex items-center gap-1.5 rounded-md border border-border bg-surface px-2 py-1 text-xs font-medium text-text-muted transition hover:bg-surface-hover hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <CheckSquare size={13} aria-hidden="true" />
              {t("Select")}
            </button>
          </>
        )}
      </div>
      <div
        role="listbox"
        aria-label={t("Apps to review")}
        aria-multiselectable={selectionMode || undefined}
        className="max-h-[calc(100vh-17rem)] overflow-y-auto p-2"
      >
        {groups.map((group) => {
          const groupKeys = group.items.map((item) => item.key);
          const groupAllSelected =
            selectionMode &&
            groupKeys.length > 0 &&
            groupKeys.every((key) => selectedKeys.has(key));
          return (
            <div key={group.id} role="group" aria-label={group.label}>
              <div className="flex items-center justify-between px-3 pb-1.5 pt-2.5 text-[11px] font-bold uppercase tracking-[0.16em] text-text-faint">
                <span>{group.label}</span>
                <div className="flex items-center gap-2">
                  {selectionMode ? (
                    <button
                      type="button"
                      disabled={bulkIgnoring}
                      aria-label={
                        groupAllSelected
                          ? t("Clear selection in {{group}}", {
                              group: group.label,
                            })
                          : t("Select all in {{group}}", {
                              group: group.label,
                            })
                      }
                      onClick={() => onToggleGroup(groupKeys)}
                      className="rounded px-1 text-[11px] font-medium normal-case tracking-normal text-accent-ink transition hover:bg-accent-tint focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {groupAllSelected ? t("Clear") : t("Select")}
                    </button>
                  ) : null}
                  <span className="font-mono tracking-normal">
                    {group.items.length}
                  </span>
                </div>
              </div>
              <div className="grid gap-0.5 pb-1">
                {group.items.map((item) => (
                  <ReviewQueueRow
                    key={item.key}
                    executable={item}
                    active={!selectionMode && item.key === activeKey}
                    selectionMode={selectionMode}
                    checked={selectedKeys.has(item.key)}
                    disabled={bulkIgnoring}
                    onSelect={(shiftKey) =>
                      selectionMode
                        ? onToggleSelected(item.key, shiftKey)
                        : onSelect(item.key)
                    }
                  />
                ))}
              </div>
            </div>
          );
        })}
      </div>
      {selectionMode && selectedCount > 0 ? (
        <div className="flex items-center justify-between gap-2 border-t border-border/60 bg-surface px-3 py-2 lg:hidden">
          <span className="text-xs font-medium text-text-muted">
            {t("{{count}} apps selected", { count: selectedCount })}
          </span>
          <Button
            variant="primary"
            icon={EyeOff}
            loading={bulkIgnoring}
            onClick={onIgnoreSelected}
            className="py-1.5 text-xs font-semibold"
          >
            {bulkIgnoring
              ? t("Ignoring…")
              : t("Ignore {{count}}", { count: selectedCount })}
          </Button>
        </div>
      ) : null}
    </Panel>
  );
}

function ReviewQueueRow({
  executable,
  active,
  selectionMode,
  checked,
  disabled,
  onSelect,
}: {
  executable: DiscoveredExecutable;
  active: boolean;
  selectionMode: boolean;
  checked: boolean;
  disabled: boolean;
  onSelect: (shiftKey: boolean) => void;
}) {
  const productName = exeProductName(
    useExecutableDetails(executable),
    executable.exeName,
  );
  const folderName = executable.exePath
    ? describeExeFolder(executable.exePath).segments.at(-1)?.text
    : undefined;
  const trackedSeconds = trackedSecondsFor(executable.cacheEntry);
  return (
    <button
      type="button"
      role="option"
      aria-selected={selectionMode ? checked : active}
      disabled={disabled}
      onClick={(event) => onSelect(event.shiftKey)}
      className={clsx(
        // Same active look as the sidebar, so "selected" reads the same.
        "relative flex w-full min-w-0 items-center gap-3 rounded-xl px-3 py-2 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 disabled:cursor-not-allowed disabled:opacity-60",
        selectionMode
          ? checked
            ? "bg-accent-tint/50 ring-1 ring-inset ring-accent/30"
            : "hover:bg-surface-hover"
          : active
            ? "sidebar-button-active"
            : "hover:bg-surface-hover",
      )}
    >
      {selectionMode ? (
        <span
          aria-hidden="true"
          className={clsx(
            "grid h-4 w-4 shrink-0 place-items-center rounded border transition",
            checked
              ? "border-accent bg-accent text-accent-fg"
              : "border-border bg-bg/60",
          )}
        >
          {checked ? <Check size={11} strokeWidth={3} /> : null}
        </span>
      ) : null}
      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-surface-hover">
        <ExeIcon
          exePath={executable.exePath}
          className="h-5 w-5"
          fallback={<AppWindow size={15} className="text-text-faint" />}
        />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium text-text">
          {executable.exeName}
        </span>
        <span className="block truncate text-xs text-text-faint">
          {productName ?? folderName ?? t("No details yet")}
        </span>
      </span>
      {trackedSeconds >= 60 ? (
        <span className="shrink-0 font-mono text-xs text-text-muted">
          {formatTrackedTime(trackedSeconds)}
        </span>
      ) : null}
    </button>
  );
}

function DiscoveredExecutableRow({
  executable,
  customGameName,
  groupTone,
  hideStatusLabel,
  isCustomGameEntryOpen,
  isOffline,
  isPending,
  isRetrying,
  onCancelCustomGame,
  onCustomGameNameChange,
  onIgnore,
  onMarkSoftware,
  onRecheck,
  onSaveCustomGame,
  onStartCustomGame,
  onSuggest,
  onUnignore,
  allowTrackingChanges,
  unmatchedRetryDays,
}: {
  executable: DiscoveredExecutable;
  customGameName: string;
  groupTone: DiscoveryGroup["tone"];
  hideStatusLabel: boolean;
  isCustomGameEntryOpen: boolean;
  isOffline: boolean;
  isPending: boolean;
  isRetrying: boolean;
  onCancelCustomGame: () => void;
  onCustomGameNameChange: (value: string) => void;
  onIgnore: () => void;
  onRecheck: () => void;
  onSaveCustomGame: () => void;
  onStartCustomGame: () => void;
  onSuggest: () => void;
  onMarkSoftware: () => void;
  onUnignore: () => void;
  allowTrackingChanges: boolean;
  unmatchedRetryDays: number;
}) {
  const matchedName =
    executable.cacheEntry?.state === "matched"
      ? executable.cacheEntry.gameName
      : null;
  const isReview = groupTone === "review";
  const isSystemIgnored = groupTone === "systemIgnored";
  // What an app you ignored was, so the list still means something later.
  const ignoredExePath =
    executable.status === "userIgnored" ? executable.exePath : null;
  const ignoredProductName = exeProductName(
    useExeDetails(ignoredExePath),
    executable.exeName,
  );
  const ignoredDetails = ignoredExePath
    ? [ignoredProductName, ignoredExePath.replace(/[\\/][^\\/]*$/, "")]
        .filter(Boolean)
        .join(" · ")
    : null;
  const retryAt = unmatchedRetryAt(executable.cacheEntry, unmatchedRetryDays);
  const contextMenu = useContextMenu();
  const addToast = useAppStore((state) => state.addToast);

  const handleCopyExe = () => {
    navigator.clipboard.writeText(executable.exeName);
    addToast({
      tone: "success",
      title: t("Copied"),
      detail: t("File name copied to clipboard."),
    });
    contextMenu.close();
  };

  const handleCopyMatchedName = () => {
    if (matchedName) {
      navigator.clipboard.writeText(matchedName);
      addToast({
        tone: "success",
        title: t("Copied"),
        detail: t("Game name copied to clipboard."),
      });
      contextMenu.close();
    }
  };

  return (
    <article
      {...contextMenu.props}
      className="animate-fade-in rounded-md border border-border bg-surface p-3 transition-colors hover:border-text-muted/30 sm:p-4"
    >
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0 lg:flex-1">
          <div className="flex flex-wrap items-center gap-2">
            {isSystemIgnored ? null : (
              <span
                title={executable.isRunning ? t("Running") : t("Not running")}
                className={clsx(
                  "h-2 w-2 shrink-0 rounded-full",
                  executable.isRunning ? "bg-success" : "bg-text-faint/50",
                )}
                aria-label={
                  executable.isRunning ? t("Running") : t("Not running")
                }
              />
            )}
            <ExeIcon
              exePath={executable.exePath}
              className="h-4 w-4 shrink-0 rounded-sm"
            />
            <h4
              title={matchedName ?? executable.exeName}
              className={clsx(
                "min-w-0 max-w-full flex-1 truncate font-medium",
                isSystemIgnored ? "text-text-faint" : "text-text",
              )}
            >
              {matchedName ?? executable.exeName}
            </h4>
            {hideStatusLabel ? null : (
              <span
                className={clsx(
                  "inline-flex max-w-full rounded px-2 py-0.5 text-xs font-medium",
                  statusClasses[executable.status],
                )}
              >
                <span className="truncate">
                  {statusLabels()[executable.status]}
                </span>
              </span>
            )}
          </div>
          {matchedName ? (
            <div className="mt-0.5 truncate font-mono text-xs text-text-faint">
              {executable.exeName}
            </div>
          ) : null}
          {ignoredDetails ? (
            <div
              className="mt-0.5 truncate text-xs text-text-faint"
              title={executable.exePath ?? undefined}
            >
              {ignoredDetails}
            </div>
          ) : null}
          {executable.foundIn ? (
            <div
              className="mt-1 truncate text-xs text-text-faint"
              title={executable.foundIn}
            >
              {t("Found in {{foundIn}}", { foundIn: executable.foundIn })}
            </div>
          ) : null}
          {executable.status === "unmatched" &&
          isGenericExeName(executable.exeName) ? (
            <div className="mt-1 text-xs text-text-muted">
              {genericSearchTitle()}
            </div>
          ) : null}
          {trackedSecondsFor(executable.cacheEntry) >= 60 ? (
            <div className="mt-1 text-xs text-text-faint">
              <Trans
                t={t}
                i18nKey="Tracked so far: <time>{{time}}</time>"
                values={{
                  time: formatTrackedTime(
                    trackedSecondsFor(executable.cacheEntry),
                  ),
                }}
                components={{
                  time: <span className="font-medium text-text-muted" />,
                }}
              />
            </div>
          ) : null}
        </div>

        <div className="flex min-w-0 flex-wrap items-center gap-2 lg:justify-end">
          {executable.cacheEntry?.state === "matched" ? (
            <SourceBadge source={executable.cacheEntry.source} variant="text" />
          ) : null}
          {executable.status === "ignored" ? (
            <span className="px-2 text-xs font-medium text-text-faint">
              {t("System ignored")}
            </span>
          ) : executable.status === "userIgnored" ? (
            <Button
              variant="secondary"
              icon={Undo2}
              loading={isPending}
              onClick={onUnignore}
              className="py-1.5 text-xs"
            >
              {t("Restore")}
            </Button>
          ) : executable.status === "unmatched" && !isCustomGameEntryOpen ? (
            <>
              <Button
                variant="primary"
                icon={isGenericExeName(executable.exeName) ? Search : Send}
                disabled={isOffline || isPending || isRetrying}
                title={
                  isOffline
                    ? t("Database search requires a connection")
                    : undefined
                }
                onClick={onSuggest}
                className="py-1.5 text-xs font-semibold"
              >
                {isGenericExeName(executable.exeName)
                  ? t("Search & Add")
                  : t("Add & Share")}
              </Button>
              <div className="ml-1 flex items-center gap-1 border-l border-border pl-2">
                <IconButton
                  icon={Gamepad2}
                  title={t("Add as custom game (do not share)")}
                  disabled={isPending || isRetrying}
                  onClick={onStartCustomGame}
                />
                {isGenericExeName(executable.exeName) ? null : (
                  <IconButton
                    icon={AppWindow}
                    title={t(
                      "Track as software (Discord, Spotify, a launcher)",
                    )}
                    disabled={isPending || isRetrying}
                    onClick={onMarkSoftware}
                  />
                )}
                <IconButton
                  icon={RotateCcw}
                  title={
                    isOffline
                      ? t("Database matching unavailable offline")
                      : isRetrying
                        ? t("Retrying…")
                        : t("Retry database match")
                  }
                  disabled={isOffline || isPending || isRetrying}
                  onClick={onRecheck}
                />
                <IconButton
                  icon={EyeOff}
                  title={t("Ignore this app")}
                  disabled={isRetrying || isPending}
                  onClick={onIgnore}
                />
              </div>
            </>
          ) : null}
        </div>
      </div>

      {isCustomGameEntryOpen ? (
        <form
          className="mt-3 flex items-center gap-2 border-t border-border pt-3"
          onSubmit={(event) => {
            event.preventDefault();
            onSaveCustomGame();
          }}
        >
          <Input
            value={customGameName}
            onChange={(event) => onCustomGameNameChange(event.target.value)}
            maxLength={120}
            autoFocus
            placeholder={t("e.g. Stardew Valley (modded)")}
            className="h-9 flex-1 text-sm"
          />
          <Button
            type="submit"
            variant="primary"
            icon={Check}
            disabled={!customGameName.trim()}
            className="h-9"
          >
            {t("Save")}
          </Button>
          <Button
            variant="ghost"
            icon={X}
            onClick={onCancelCustomGame}
            className="h-9 px-2"
          />
        </form>
      ) : null}

      <ContextMenu
        open={contextMenu.open}
        position={contextMenu.position}
        onClose={contextMenu.close}
      >
        {matchedName && (
          <ContextMenuItem icon={Copy} onClick={handleCopyMatchedName}>
            {t("Copy game name")}
          </ContextMenuItem>
        )}
        <ContextMenuItem icon={Copy} onClick={handleCopyExe}>
          {t("Copy file name")}
        </ContextMenuItem>
        {allowTrackingChanges &&
        (executable.status === "userIgnored" ||
          executable.status === "unmatched") ? (
          <>
            <ContextMenuSeparator />
            {executable.status === "userIgnored" ? (
              <ContextMenuItem
                icon={Undo2}
                onClick={() => {
                  onUnignore();
                  contextMenu.close();
                }}
              >
                {t("Restore app")}
              </ContextMenuItem>
            ) : executable.status === "unmatched" ? (
              <ContextMenuItem
                icon={EyeOff}
                onClick={() => {
                  onIgnore();
                  contextMenu.close();
                }}
              >
                {t("Ignore app")}
              </ContextMenuItem>
            ) : null}
          </>
        ) : null}

        {!isOffline && executable.status === "unmatched" ? (
          <ContextMenuItem
            icon={RotateCcw}
            onClick={() => {
              onRecheck();
              contextMenu.close();
            }}
          >
            {t("Retry database match")}
          </ContextMenuItem>
        ) : null}
      </ContextMenu>
    </article>
  );
}

import { CommunitySuggestionForm } from "./CommunitySuggestionForm";
export { CommunitySuggestionForm } from "./CommunitySuggestionForm";

function formatTrackedTime(seconds: number) {
  if (playtimeHidden())
    return t("{{hours}}h {{minutes}}m", {
      hours: HIDDEN_DIGITS,
      minutes: HIDDEN_DIGITS,
    });
  const totalMinutes = Math.floor(seconds / 60);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours > 0) return t("{{hours}}h {{minutes}}m", { hours, minutes });
  if (minutes > 0) return t("{{minutes}}m", { minutes });
  return t("<1m");
}

/** "Probably a game" with where the file sits, one whole sentence each. */
function gameLocationHint(location: GameLocation) {
  switch (location) {
    case "steam":
      return t("Probably a game: it's in a Steam library.");
    case "epic":
      return t("Probably a game: it's in the Epic Games folder.");
    case "xbox":
      return t("Probably a game: it's in the Xbox games folder.");
    case "gog":
      return t("Probably a game: it's in a GOG games folder.");
    case "ubisoft":
      return t("Probably a game: it's in the Ubisoft games folder.");
    case "ea":
      return t("Probably a game: it's in the EA games folder.");
    case "amazon":
      return t("Probably a game: it's in the Amazon Games library.");
    case "itch":
      return t("Probably a game: it's in the itch.io library.");
    case "games":
      return t("Probably a game: it's in a folder called Games.");
  }
}

function trackedSecondsFor(cacheEntry: ExeCacheEntry | null) {
  if (!cacheEntry || cacheEntry.state !== "unmatched") return 0;
  const base = cacheEntry.trackedSeconds ?? 0;
  // Folded runtime updates ~once a minute; add the open running window so the
  // displayed total stays current between checkpoints.
  if (!cacheEntry.runningSince) return base;
  const since = Date.parse(cacheEntry.runningSince);
  if (!Number.isFinite(since)) return base;
  return base + Math.max(0, (Date.now() - since) / 1000);
}

function formatError(error: unknown) {
  return nativeText(error instanceof Error ? error.message : String(error));
}
