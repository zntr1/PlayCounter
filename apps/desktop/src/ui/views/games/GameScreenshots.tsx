import {
  AlertTriangle,
  ArrowUpDown,
  Camera,
  ChevronDown,
  Database,
  ExternalLink,
  EyeOff,
  Film,
  FolderOpen,
  FolderPlus,
  Link2,
  Play,
  Plus,
  RotateCcw,
  Unlink,
  Upload,
  Video,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { formatHotkey } from "../../../hotkeyFormat";
import { appLocale, getT } from "../../../i18n";
import {
  formatMediaDuration,
  hideMediaFile,
  isLinkedMedia,
  isVideoMedia,
  linkMediaFiles,
  linkMediaFolder,
  normalizeMediaPathKey,
  openLinkedMediaFolder,
  pickMediaFilesToLink,
  pickMediaFolderToLink,
  pickReplacementMediaFile,
  relocateMediaFile,
  revealLinkedMedia,
  unhideGameMediaFiles,
  unlinkMediaFile,
  unlinkMediaFolder,
  useGameHiddenMediaCount,
  useGameLinkedFolders,
  useGameMedia,
  type LinkedFolder,
} from "../../../media";
import {
  openScreenshotViewer,
  revealScreenshot,
  type GameScreenshot,
  type ViewerPicture,
} from "../../../screenshots";
import { useAppStore } from "../../../store";
import { ArtImage } from "../../ArtImage";
import { igdbScreenshotThumb } from "../../artSrcSet";
import { cn } from "../../cn";
import { formatDuration } from "../../components";
import { Button } from "../../primitives";
import { MediaContextMenu, useMediaContextMenu } from "../../MediaContextMenu";
import { useMediaWindow } from "../../useMediaWindow";
import { ScreenshotThumb } from "../../SessionScreenshots";
import { Panel } from "./detailsPanels";

const t = getT("games");

/* Game media in Game Details (docs/game-media-plan.md, Variant A):
   PlayCounter's own screenshots + user-linked screenshots and video clips
   from File Explorer in one chronological grid with All / Clips / Screenshots
   filter pills, plus IGDB screenshots below, and one unified viewer. */

export type DetailsScreenshots = {
  own: GameScreenshot[];
  linkedFolders: LinkedFolder[];
  igdb: string[];
  /** Playable own media first (excluding missing files), then IGDB's. */
  all: ViewerPicture[];
  /** Total items including missing linked files, for the tab count badge. */
  totalCount: number;
};

export function useDetailsScreenshots(
  gameKey: string | null,
  gameName: string,
  igdbUrls: string[] | undefined,
): DetailsScreenshots {
  const own = useGameMedia(gameKey, gameName);
  const linkedFolders = useGameLinkedFolders(gameKey);

  return useMemo(() => {
    const igdb = igdbUrls ?? [];
    const playableOwn = own.filter(({ shot }) => !shot.missing);
    return {
      own,
      linkedFolders,
      igdb,
      all: [
        ...playableOwn.map(({ shot }) => shot),
        ...igdb.map((url) => ({ url })),
      ],
      totalCount: own.length + igdb.length,
    };
  }, [own, linkedFolders, igdbUrls]);
}

const TILE =
  "group relative block aspect-video w-full overflow-hidden rounded-lg border border-border bg-surface-hover transition hover:border-accent/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60";

function IgdbThumb({ url }: { url: string }) {
  return (
    <ArtImage
      key={url}
      src={igdbScreenshotThumb(url)}
      alt=""
      loading="lazy"
      decoding="async"
      draggable={false}
      className="h-full w-full object-cover"
    />
  );
}

function Caption({ text }: { text: string | null }) {
  return text ? (
    <span className="absolute inset-x-0 bottom-0 truncate bg-gradient-to-t from-black/85 to-black/0 px-2.5 pb-2 pt-5 text-left text-xs font-semibold text-white">
      {text}
    </span>
  ) : null;
}

function VideoOverlay({
  durationSeconds,
  hasCaption,
  compact = false,
}: {
  durationSeconds?: number | null;
  hasCaption: boolean;
  compact?: boolean;
}) {
  return (
    <>
      <span
        aria-hidden
        className="pointer-events-none absolute inset-0 grid place-items-center"
      >
        <span
          className={cn(
            "grid place-items-center rounded-full border border-white/35 bg-black/65 text-white backdrop-blur-sm transition group-hover:scale-105 group-hover:border-accent group-hover:bg-accent group-hover:text-accent-fg",
            compact ? "h-8 w-8" : "h-10 w-10",
          )}
        >
          <Play
            size={compact ? 14 : 17}
            className="translate-x-[1px] fill-current"
          />
        </span>
      </span>
      {typeof durationSeconds === "number" && durationSeconds > 0 ? (
        <span
          className={cn(
            "absolute right-2 rounded bg-black/80 px-1.5 py-0.5 font-mono text-[11px] font-bold leading-tight text-white",
            hasCaption ? "bottom-8" : "bottom-2",
          )}
        >
          {formatMediaDuration(durationSeconds)}
        </span>
      ) : null}
    </>
  );
}

/** General tab: one row of media, own clips & screenshots first, "Show all"
 *  opens the Media tab. Nothing when the game has none. */
export function ScreenshotStrip({
  shots,
  gameName,
  onShowAll,
}: {
  shots: DetailsScreenshots;
  gameName: string;
  onShowAll: () => void;
}) {
  const { own, igdb, all } = shots;
  const playableOwn = own.filter(({ shot }) => !shot.missing);
  const mediaMenu = useMediaContextMenu();
  const strip = useMediaWindow(all.length, true);
  if (!all.length) return null;

  const clipCount = playableOwn.filter(({ shot }) => isVideoMedia(shot)).length;
  const shotCount = playableOwn.length - clipCount;
  const open = (index: number) => openScreenshotViewer(all, index, gameName);
  const label = (index: number) =>
    t("Open media {{index}} of {{total}}", {
      index: index + 1,
      total: all.length,
    });

  return (
    <Panel
      title={t("Media")}
      icon={Film}
      action={
        <div className="flex items-center gap-3">
          <span className="flex gap-2 text-xs text-text-faint">
            {clipCount ? (
              <span>{t("{{count}} clips", { count: clipCount })}</span>
            ) : null}
            {shotCount ? (
              <span>{t("{{count}} yours", { count: shotCount })}</span>
            ) : null}
            {igdb.length ? (
              <span>{t("{{count}} from IGDB", { count: igdb.length })}</span>
            ) : null}
          </span>
          <button
            type="button"
            onClick={onShowAll}
            className="text-sm font-semibold text-accent-ink hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
          >
            {t("Show all {{count}}", { count: all.length })}
          </button>
        </div>
      }
    >
      <ul
        ref={strip.ref}
        style={strip.style}
        data-screenshot-strip
        aria-label={t("Media")}
        className="flex gap-2.5 overflow-x-auto pb-1.5"
      >
        {playableOwn.slice(strip.start, strip.end).map(({ shot }, offset) => {
          const index = strip.start + offset;
          const video = isVideoMedia(shot);
          return (
            <li
              key={shot.path}
              style={strip.stripItemStyle(index)}
              aria-setsize={all.length}
              aria-posinset={index + 1}
              className="w-[220px] shrink-0"
            >
              <button
                type="button"
                data-controller-item="screenshot"
                aria-label={label(index)}
                title={shot.caption ?? shot.name}
                onClick={() => open(index)}
                onContextMenu={(event) =>
                  mediaMenu.openFor(event, {
                    shot,
                    onView: () => open(index),
                  })
                }
                className={TILE}
              >
                <ScreenshotThumb shot={shot} />
                {video ? (
                  <VideoOverlay
                    durationSeconds={shot.durationSeconds}
                    hasCaption={Boolean(shot.caption)}
                    compact
                  />
                ) : null}
                <span
                  className={cn(
                    "absolute left-2 top-2 inline-flex items-center gap-1 rounded-full bg-black/75 py-0.5 pl-1.5 pr-2 text-[10.5px] font-bold",
                    video ? "text-white" : "text-accent",
                  )}
                >
                  {video ? (
                    <Video size={11} className="text-accent" aria-hidden />
                  ) : (
                    <Camera size={11} aria-hidden />
                  )}
                  {video ? t("Clip") : t("Yours")}
                </span>
                <Caption text={shot.caption} />
              </button>
            </li>
          );
        })}
        {igdb.map((url, index) => (
          playableOwn.length + index >= strip.start &&
          playableOwn.length + index < strip.end &&
          <li
            key={url}
            style={strip.stripItemStyle(playableOwn.length + index)}
            aria-setsize={all.length}
            aria-posinset={playableOwn.length + index + 1}
            className={cn(
              "w-[220px] shrink-0",
              index === 0 &&
                playableOwn.length > 0 &&
                "ml-2 border-l border-border pl-4",
            )}
          >
            <button
              type="button"
              data-controller-item="screenshot"
              aria-label={label(playableOwn.length + index)}
              onClick={() => open(playableOwn.length + index)}
              className={TILE}
            >
              <IgdbThumb url={url} />
            </button>
          </li>
        ))}
      </ul>
      <MediaContextMenu state={mediaMenu.state} onClose={mediaMenu.close} />
    </Panel>
  );
}

type MediaFilter = "all" | "video" | "image";

/** The Media tab (Variant A): unified chronological grid of clips and
 *  screenshots with All / Clips / Screenshots pills, linked folder chips,
 *  File Explorer linking, and IGDB screenshots below. */
export function GameScreenshotsTab({
  shots,
  gameKey,
  gameName,
  demo = false,
}: {
  shots: DetailsScreenshots;
  gameKey?: string | null;
  gameName: string;
  demo?: boolean;
}) {
  const { own, linkedFolders, igdb, all } = shots;
  const hotkey = useAppStore((state) => state.settings.screenshotHotkey);
  const showDurationDays = useAppStore(
    (state) => state.settings.showDurationDays,
  );
  const addToast = useAppStore((state) => state.addToast);

  const [filter, setFilter] = useState<MediaFilter>("all");
  const [sort, setSort] = useState<"newest" | "oldest">("newest");
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const mediaMenu = useMediaContextMenu();
  const hiddenCount = useGameHiddenMediaCount(gameKey ?? null);

  useEffect(() => {
    if (!addMenuOpen) return;
    function onPointerDown(event: MouseEvent) {
      if (
        menuRef.current &&
        event.target instanceof Node &&
        !menuRef.current.contains(event.target)
      ) {
        setAddMenuOpen(false);
      }
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.stopPropagation();
        setAddMenuOpen(false);
      }
    }
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [addMenuOpen]);

  const canLink = Boolean(gameKey) && !demo;

  const clipCount = own.filter(({ shot }) => isVideoMedia(shot)).length;
  const shotCount = own.length - clipCount;
  const missingCount = own.filter(({ shot }) => shot.missing).length;
  const newestPlayCounter = own.find(({ shot }) => !isLinkedMedia(shot))?.shot;

  const visibleOwn = useMemo(() => {
    const filtered = own.filter(({ shot }) => {
      if (filter === "video") return isVideoMedia(shot);
      if (filter === "image") return !isVideoMedia(shot);
      return true;
    });
    return sort === "newest" ? filtered : [...filtered].reverse();
  }, [own, filter, sort]);

  const grid = useMediaWindow(visibleOwn.length);

  // Index of each playable own item in `all` (so clicking opens the viewer at it).
  const viewerIndexByPath = useMemo(() => {
    const map = new Map<string, number>();
    all.forEach((entry, index) => {
      if ("path" in entry) map.set(normalizeMediaPathKey(entry.path), index);
    });
    return map;
  }, [all]);

  const playableOwnCount = all.length - igdb.length;
  const openViewer = (index: number) =>
    openScreenshotViewer(all, index, gameName);
  const mediaLabel = (index: number) =>
    t("Open media {{index}} of {{total}}", {
      index: index + 1,
      total: all.length,
    });

  async function handleLinkFiles() {
    if (!gameKey || busy) return;
    setAddMenuOpen(false);
    setBusy(true);
    try {
      const picked = await pickMediaFilesToLink();
      if (!picked.length) return;
      await linkMediaFiles(gameKey, picked);
      addToast({
        tone: "success",
        title: t("Linked {{count}} files", { count: picked.length }),
        detail: t("Your files stay where they are on disk."),
      });
    } catch (error) {
      console.error("link media files failed", error);
      addToast({
        tone: "error",
        title: t("Could not link files"),
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleLinkFolder() {
    if (!gameKey || busy) return;
    setAddMenuOpen(false);
    setBusy(true);
    try {
      const folder = await pickMediaFolderToLink();
      if (!folder) return;
      await linkMediaFolder(gameKey, folder, true);
      addToast({
        tone: "success",
        title: t("Folder linked"),
        detail: t(
          "Screenshots and clips saved here appear automatically in Media and matching sessions.",
        ),
      });
    } catch (error) {
      console.error("link media folder failed", error);
      addToast({
        tone: "error",
        title: t("Could not link folder"),
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleUnlinkFolder(folderPath: string) {
    if (!gameKey) return;
    try {
      await unlinkMediaFolder(gameKey, folderPath);
      addToast({
        tone: "success",
        title: t("Folder unlinked"),
        detail: t("Your files on disk were not touched."),
      });
    } catch (error) {
      console.error("unlink media folder failed", error);
    }
  }

  async function handleUnlinkFile(path: string) {
    if (!gameKey) return;
    try {
      await unlinkMediaFile(gameKey, path);
      addToast({
        tone: "success",
        title: t("Unlinked from game"),
        detail: t("Your file on disk was not touched."),
      });
    } catch (error) {
      console.error("unlink media file failed", error);
    }
  }

  async function handleHideFile(path: string) {
    if (!gameKey) return;
    try {
      await hideMediaFile(gameKey, path);
      addToast({
        tone: "success",
        title: t("Hidden from this game"),
        detail: t("Your file on disk was not touched."),
      });
    } catch (error) {
      console.error("hide media file failed", error);
    }
  }

  async function handleRestoreHidden() {
    if (!gameKey) return;
    try {
      await unhideGameMediaFiles(gameKey);
      addToast({
        tone: "success",
        title: t("Hidden media restored"),
      });
    } catch (error) {
      console.error("restore hidden media failed", error);
    }
  }

  async function handleRelocateFile(oldPath: string) {
    if (!gameKey) return;
    try {
      const next = await pickReplacementMediaFile();
      if (!next) return;
      await relocateMediaFile(gameKey, oldPath, next);
      addToast({
        tone: "success",
        title: t("File relocated"),
      });
    } catch (error) {
      console.error("relocate media file failed", error);
      addToast({
        tone: "error",
        title: t("Could not relocate file"),
      });
    }
  }

  const addMediaMenu = canLink ? (
    <div ref={menuRef} className="relative">
      <Button
        variant="primary"
        icon={Plus}
        disabled={busy}
        onClick={() => setAddMenuOpen((open) => !open)}
        className="h-8 px-3 text-xs"
      >
        {t("Add media")}
        <ChevronDown size={13} aria-hidden />
      </Button>
      {addMenuOpen ? (
        <div
          role="menu"
          className="absolute right-0 top-[calc(100%+6px)] z-30 grid min-w-[270px] gap-0.5 rounded-xl border border-border bg-surface p-1.5 shadow-raised"
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => void handleLinkFiles()}
            className="flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left transition hover:bg-surface-hover"
          >
            <Video size={16} className="mt-0.5 shrink-0 text-accent-ink" />
            <span>
              <span className="block text-xs font-semibold text-text">
                {t("Link files from Explorer…")}
              </span>
              <span className="mt-0.5 block text-[11px] leading-snug text-text-muted">
                {t(
                  "Pick screenshots or video clips (.mp4, .mkv, .webm, .png, .jpg)",
                )}
              </span>
            </span>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => void handleLinkFolder()}
            className="flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left transition hover:bg-surface-hover"
          >
            <FolderPlus size={16} className="mt-0.5 shrink-0 text-accent-ink" />
            <span>
              <span className="block text-xs font-semibold text-text">
                {t("Link a folder…")}
              </span>
              <span className="mt-0.5 block text-[11px] leading-snug text-text-muted">
                {t(
                  "Link a GeForce, OBS, or clips folder for this game — new clips appear automatically",
                )}
              </span>
            </span>
          </button>
        </div>
      ) : null}
    </div>
  ) : null;

  return (
    <div className="grid gap-4">
      <section aria-label={t("Your media")}>
        <Panel
          title={t("Your media")}
          icon={Film}
          action={
            <div className="flex flex-wrap items-center gap-2">
              {own.length > 1 ? (
                <Button
                  icon={ArrowUpDown}
                  onClick={() =>
                    setSort((current) =>
                      current === "newest" ? "oldest" : "newest",
                    )
                  }
                  className="h-8 px-2.5 text-xs"
                >
                  {sort === "newest" ? t("Newest first") : t("Oldest first")}
                </Button>
              ) : null}
              {newestPlayCounter ? (
                <Button
                  icon={FolderOpen}
                  onClick={() =>
                    void revealScreenshot(newestPlayCounter.path).catch(
                      (error) =>
                        console.error("screenshot reveal failed", error),
                    )
                  }
                  className="h-8 px-2.5 text-xs"
                >
                  {t("Show in folder")}
                </Button>
              ) : null}
              {addMediaMenu}
            </div>
          }
        >
          {missingCount > 0 ? (
            <div className="mb-3.5 flex items-center gap-2.5 rounded-lg border border-warning-border bg-warning-tint/40 px-3 py-2.5 text-xs text-text-muted">
              <AlertTriangle
                size={16}
                className="shrink-0 text-warning"
                aria-hidden
              />
              <span>
                {t(
                  "{{count}} linked files could not be found right now. Reconnect the drive, relocate, or unlink them.",
                  { count: missingCount },
                )}
              </span>
            </div>
          ) : null}

          {linkedFolders.length > 0 || hiddenCount > 0 ? (
            <div className="mb-3.5 flex flex-wrap items-center gap-2 rounded-lg border border-border bg-surface/70 px-3 py-2 text-xs">
              {linkedFolders.length > 0 ? (
                <span className="text-[10.5px] font-semibold uppercase tracking-wider text-text-faint">
                  {t("Linked folders")}
                </span>
              ) : null}
              {linkedFolders.map((folder) => {
                const count = own.filter(
                  ({ shot }) =>
                    shot.mediaSource === "linked-folder" &&
                    normalizeMediaPathKey(shot.sourceFolder ?? "") ===
                      normalizeMediaPathKey(folder.path),
                ).length;
                return (
                  <span
                    key={folder.path}
                    className="inline-flex max-w-full items-center gap-1.5 rounded-md border border-border bg-bg/70 py-1 pl-2.5 pr-1.5"
                  >
                    <FolderOpen
                      size={12}
                      className="shrink-0 text-text-muted"
                      aria-hidden
                    />
                    <span
                      title={folder.path}
                      className="max-w-[280px] truncate font-mono text-[11px] text-text"
                    >
                      {folder.path}
                    </span>
                    <span className="text-[11px] text-text-faint">
                      {t("{{count}} items", { count })}
                    </span>
                    <button
                      type="button"
                      aria-label={t("Open folder")}
                      title={t("Open folder")}
                      onClick={() =>
                        void openLinkedMediaFolder(folder.path).catch((error) =>
                          console.error("open linked folder failed", error),
                        )
                      }
                      className="grid h-5 w-5 place-items-center rounded text-text-muted transition hover:bg-surface-hover hover:text-text"
                    >
                      <ExternalLink size={11} />
                    </button>
                    {canLink ? (
                      <button
                        type="button"
                        aria-label={t("Unlink folder")}
                        title={t("Unlink folder")}
                        onClick={() => void handleUnlinkFolder(folder.path)}
                        className="grid h-5 w-5 place-items-center rounded text-text-muted transition hover:bg-surface-hover hover:text-danger"
                      >
                        <X size={12} />
                      </button>
                    ) : null}
                  </span>
                );
              })}
              {canLink && hiddenCount > 0 ? (
                <button
                  type="button"
                  onClick={() => void handleRestoreHidden()}
                  className="ml-auto inline-flex items-center gap-1.5 rounded-md border border-border bg-surface px-2.5 py-1 text-[11px] font-semibold text-text-muted transition hover:border-accent/60 hover:text-accent-ink"
                >
                  <RotateCcw size={11} aria-hidden />
                  {t("Restore {{count}} hidden", { count: hiddenCount })}
                </button>
              ) : null}
            </div>
          ) : null}

          {own.length > 0 ? (
            <>
              <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2">
                <div
                  role="group"
                  aria-label={t("Filter media")}
                  className="inline-flex gap-1 rounded-lg border border-border bg-surface p-0.5"
                >
                  {(
                    [
                      ["all", t("All"), own.length],
                      ["video", t("Clips"), clipCount],
                      ["image", t("Screenshots"), shotCount],
                    ] as const
                  ).map(([id, text, count]) => (
                    <button
                      key={id}
                      type="button"
                      aria-pressed={filter === id}
                      onClick={() => setFilter(id)}
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold transition",
                        filter === id
                          ? "bg-accent-tint text-accent-ink"
                          : "text-text-muted hover:text-text",
                      )}
                    >
                      {text}
                      <span className="font-mono text-[11px] opacity-75">
                        {count}
                      </span>
                    </button>
                  ))}
                </div>
                {canLink ? (
                  <span className="text-xs text-text-faint">
                    {t("Drag & drop files or folders here to link")}
                  </span>
                ) : null}
              </div>

              {visibleOwn.length > 0 ? (
                <ul
                  ref={grid.ref}
                  style={grid.style}
                  className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3"
                >
                  {visibleOwn.slice(grid.start, grid.end).map(({ shot, session }, index) => {
                    const video = isVideoMedia(shot);
                    const linked = isLinkedMedia(shot);
                    const seconds =
                      session && "durationSeconds" in session
                        ? session.durationSeconds
                        : null;
                    const takenAt = shot.takenAtMs
                      ? new Date(shot.takenAtMs).toLocaleString(appLocale(), {
                          dateStyle: "medium",
                          timeStyle: "short",
                        })
                      : "";
                    const viewerIndex = viewerIndexByPath.get(
                      normalizeMediaPathKey(shot.path),
                    );
                    const sourceLabel = !linked
                      ? t("PlayCounter")
                      : shot.mediaSource === "linked-folder"
                        ? t("Linked folder")
                        : t("Linked file");

                    return (
                      <li
                        key={shot.path}
                        aria-setsize={visibleOwn.length}
                        aria-posinset={grid.start + index + 1}
                        className="group/card min-w-0"
                        onContextMenu={(event) =>
                          mediaMenu.openFor(event, {
                            shot,
                            canModify: !demo && (canLink || !linked),
                            onView:
                              !shot.missing && viewerIndex !== undefined
                                ? () => openViewer(viewerIndex)
                                : undefined,
                            onRelocate:
                              shot.missing && canLink
                                ? () => void handleRelocateFile(shot.path)
                                : undefined,
                          })
                        }
                      >
                        {shot.missing ? (
                          <div className="relative flex aspect-video w-full flex-col items-center justify-center gap-1.5 overflow-hidden rounded-lg border border-warning-border/70 bg-surface-hover p-3 text-center">
                            <AlertTriangle
                              size={20}
                              className="text-warning"
                              aria-hidden
                            />
                            <span className="text-xs font-semibold text-text">
                              {t("File not found")}
                            </span>
                            <span
                              title={shot.path}
                              className="max-w-full truncate font-mono text-[11px] text-text-muted"
                            >
                              {shot.name}
                            </span>
                            {canLink ? (
                              <div className="mt-1 flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleRelocateFile(shot.path)
                                  }
                                  className="rounded-md border border-border bg-surface px-2.5 py-1 text-[11px] font-semibold text-text transition hover:border-accent hover:text-accent-ink"
                                >
                                  {t("Relocate…")}
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleUnlinkFile(shot.path)
                                  }
                                  className="rounded-md border border-border bg-surface px-2.5 py-1 text-[11px] font-semibold text-text-muted transition hover:border-danger-border hover:text-danger"
                                >
                                  {t("Unlink")}
                                </button>
                              </div>
                            ) : null}
                          </div>
                        ) : (
                          <div className="relative">
                            <button
                              type="button"
                              data-shot
                              data-controller-item="screenshot"
                              aria-label={mediaLabel(viewerIndex ?? 0)}
                              onClick={() => {
                                if (viewerIndex !== undefined)
                                  openViewer(viewerIndex);
                              }}
                              className={TILE}
                            >
                              <ScreenshotThumb shot={shot} />
                              {video ? (
                                <VideoOverlay
                                  durationSeconds={shot.durationSeconds}
                                  hasCaption={Boolean(shot.caption)}
                                />
                              ) : null}
                              {video ? (
                                <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-full bg-black/75 py-0.5 pl-1.5 pr-2 text-[10.5px] font-bold text-white">
                                  <Video
                                    size={11}
                                    className="text-accent"
                                    aria-hidden
                                  />
                                  {t("Clip")}
                                </span>
                              ) : null}
                              <Caption text={shot.caption} />
                            </button>
                            <div className="absolute right-2 top-2 z-10 flex gap-1 opacity-0 transition group-focus-within/card:opacity-100 group-hover/card:opacity-100">
                              <button
                                type="button"
                                title={t("Show in folder")}
                                onClick={() =>
                                  void (
                                    linked
                                      ? revealLinkedMedia(shot.path)
                                      : revealScreenshot(shot.path)
                                  ).catch((error) =>
                                    console.error("media reveal failed", error),
                                  )
                                }
                                className="grid h-6 w-6 place-items-center rounded-md border border-white/15 bg-black/75 text-white backdrop-blur-sm transition hover:border-accent hover:bg-accent hover:text-accent-fg"
                              >
                                <FolderOpen size={12} />
                              </button>
                              {canLink &&
                              shot.mediaSource === "linked-file" ? (
                                <button
                                  type="button"
                                  title={t("Unlink from game")}
                                  onClick={() =>
                                    void handleUnlinkFile(shot.path)
                                  }
                                  className="grid h-6 w-6 place-items-center rounded-md border border-white/15 bg-black/75 text-white backdrop-blur-sm transition hover:border-danger-solid hover:bg-danger-solid hover:text-white"
                                >
                                  <Unlink size={12} />
                                </button>
                              ) : canLink &&
                                shot.mediaSource === "linked-folder" ? (
                                <button
                                  type="button"
                                  title={t("Hide from this game")}
                                  onClick={() => void handleHideFile(shot.path)}
                                  className="grid h-6 w-6 place-items-center rounded-md border border-white/15 bg-black/75 text-white backdrop-blur-sm transition hover:border-danger-solid hover:bg-danger-solid hover:text-white"
                                >
                                  <EyeOff size={12} />
                                </button>
                              ) : null}
                            </div>
                          </div>
                        )}
                        <div className="mt-1.5 flex items-center justify-between gap-2 text-xs text-text-muted">
                          <span className="min-w-0 truncate" title={shot.name}>
                            {seconds
                              ? t("{{takenAt}} · session of {{duration}}", {
                                  takenAt,
                                  duration: formatDuration(
                                    seconds,
                                    showDurationDays,
                                  ),
                                })
                              : takenAt || shot.name}
                          </span>
                          <span className="inline-flex shrink-0 items-center gap-1 rounded border border-border bg-surface px-1.5 py-px text-[10.5px] font-semibold text-text-faint">
                            {linked ? (
                              <Link2 size={10} aria-hidden />
                            ) : (
                              <Camera size={10} aria-hidden />
                            )}
                            {sourceLabel}
                          </span>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="rounded-lg border border-dashed border-border p-4 text-center text-sm text-text-muted">
                  {filter === "video"
                    ? t(
                        "No clips linked yet. Use Add media or drop video files here.",
                      )
                    : t("No screenshots in this view yet.")}
                </p>
              )}
            </>
          ) : (
            <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-border bg-surface/40 px-5 py-7 text-center">
              <span className="grid h-12 w-12 place-items-center rounded-xl bg-accent-tint text-accent-ink">
                <Film size={22} />
              </span>
              <div className="max-w-md space-y-1">
                <p className="text-sm font-semibold text-text">
                  {t("No media for this game yet.")}
                </p>
                <p className="text-xs text-text-muted">
                  {canLink
                    ? t(
                        "Link screenshots or video clips from File Explorer, link a GeForce or OBS folder, or drag and drop files here. Nothing is copied.",
                      )
                    : hotkey
                      ? t(
                          "Press {{key}} while you play. Your pictures show up here, with the session they were taken in.",
                          { key: formatHotkey(hotkey) },
                        )
                      : t(
                          "Set a key for “Take a screenshot” in Settings and press it while you play. Your pictures show up here, with the session they were taken in.",
                        )}
                </p>
              </div>
              {canLink ? (
                <div className="flex flex-wrap justify-center gap-2 pt-1">
                  <Button
                    variant="primary"
                    icon={Video}
                    disabled={busy}
                    onClick={() => void handleLinkFiles()}
                    className="h-9 px-3.5 text-xs"
                  >
                    {t("Link files from Explorer…")}
                  </Button>
                  <Button
                    icon={FolderPlus}
                    disabled={busy}
                    onClick={() => void handleLinkFolder()}
                    className="h-9 px-3.5 text-xs"
                  >
                    {t("Link a folder…")}
                  </Button>
                </div>
              ) : null}
              {canLink ? (
                <p className="text-[11px] text-text-faint">
                  {hotkey
                    ? t(
                        "You can also press {{key}} while you play to capture screenshots with PlayCounter.",
                        { key: formatHotkey(hotkey) },
                      )
                    : t(
                        "You can also set a screenshot key in Settings to capture screenshots while you play.",
                      )}
                </p>
              ) : null}
            </div>
          )}
        </Panel>
      </section>

      {igdb.length ? (
        <section aria-label={t("From IGDB")}>
          <Panel title={t("From IGDB")} icon={Database}>
            <ul className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-4">
              {igdb.map((url, index) => (
                <li key={url}>
                  <button
                    type="button"
                    data-controller-item="screenshot"
                    aria-label={mediaLabel(playableOwnCount + index)}
                    onClick={() => openViewer(playableOwnCount + index)}
                    className={TILE}
                  >
                    <IgdbThumb url={url} />
                  </button>
                </li>
              ))}
            </ul>
          </Panel>
        </section>
      ) : null}
      <MediaContextMenu state={mediaMenu.state} onClose={mediaMenu.close} />
    </div>
  );
}

/** Full-window drop overlay shown while dragging files/folders from File
 *  Explorer over an open Game Details dialog. */
export function MediaDropOverlay({
  gameName,
  paths,
}: {
  gameName: string;
  paths: string[];
}) {
  return createPortal(
    <div
      data-media-drop
      role="status"
      className="pointer-events-none fixed inset-0 z-[70] bg-bg/90 p-5 backdrop-blur-sm"
    >
      <div className="grid h-full place-items-center rounded-2xl border-2 border-dashed border-accent bg-accent-tint p-6 text-center">
        <div className="flex max-w-lg flex-col items-center gap-3">
          <span className="grid h-14 w-14 place-items-center rounded-2xl bg-surface text-accent-ink shadow-raised">
            <Upload size={26} aria-hidden />
          </span>
          <h3 className="text-xl font-bold tracking-tight text-text">
            {t("Drop screenshots or clips to link to {{name}}", {
              name: gameName,
            })}
          </h3>
          <p className="text-sm text-text-muted">
            {t(
              "Files and folders are linked in place — nothing is copied.",
            )}
          </p>
          {paths.length > 0 ? (
            <p className="rounded-lg border border-border bg-surface px-3 py-1 font-mono text-xs text-text-muted">
              {t("{{count}} items ready to link", { count: paths.length })}
            </p>
          ) : null}
        </div>
      </div>
    </div>,
    document.body,
  );
}
