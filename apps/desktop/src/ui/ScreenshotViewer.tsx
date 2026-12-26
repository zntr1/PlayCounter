import {
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  EyeOff,
  FolderOpen,
  ImageOff,
  Pencil,
  PenLine,
  Play,
  Trash2,
  Unlink,
  Video,
  X,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import clsx from "clsx";
import { createPortal } from "react-dom";
import {
  deleteLinkedMediaFile,
  formatMediaDuration,
  hideMediaFile,
  isLinkedMedia,
  isVideoMedia,
  openLinkedMedia,
  revealLinkedMedia,
  setLinkedMediaCaption,
  unlinkMediaFile,
} from "../media";
import {
  canMarkUp,
  closeScreenshotViewer,
  deleteScreenshot,
  isWebPicture,
  openScreenshot,
  pictureSource,
  revealScreenshot,
  screenshotSource,
  setScreenshotCaption,
  useScreenshotViewer,
  type PictureGroup,
  type Screenshot,
  type ViewerPicture,
} from "../screenshots";
import { ArtImage } from "./ArtImage";
import { igdbScreenshotLarge, igdbScreenshotThumb } from "./artSrcSet";
import { ScreenshotMarkup } from "./ScreenshotMarkup";
import { ScreenshotThumb } from "./SessionScreenshots";
import { isSampleShot } from "../screenshotSample";
import { useAppStore } from "../store";
import { Button, IconButton, useDialogFocus, useEscapeKey } from "./primitives";
import { ModalWindowDragRegion } from "./shell/ModalWindowDragRegion";
import { appLocale, getT } from "../i18n";

const t = getT("history");

/** One line, like a photo caption (screenshot/caption.rs). */
const CAPTION_LIMIT = 150;
const PLAYBACK_SPEEDS = [0.5, 1, 1.5, 2] as const;

/** Unified media viewer: steps through PlayCounter screenshots, user-linked
 *  screenshots & video clips, and IGDB screenshots in one lightbox. */
export function ScreenshotViewer() {
  const shots = useScreenshotViewer((state) => state.shots);
  if (!shots.length) return null;
  return <OpenViewer />;
}

function OpenViewer() {
  const { shots, index, title, groups } = useScreenshotViewer();
  const shot = shots[Math.min(index, shots.length - 1)];
  const panelRef = useRef<HTMLDivElement>(null);
  const [missing, setMissing] = useState(false);
  const [videoError, setVideoError] = useState(false);
  const [speed, setSpeed] = useState<number>(1);
  const [deleting, setDeleting] = useState(false);
  /** Mark up mode (ScreenshotMarkup), which handles Esc itself. */
  const [marking, setMarking] = useState(false);
  useEscapeKey(closeScreenshotViewer, panelRef);
  useDialogFocus(panelRef);

  const go = useCallback(
    (step: number) =>
      useScreenshotViewer.setState((state) => ({
        index: (state.index + step + state.shots.length) % state.shots.length,
      })),
    [],
  );
  const web = isWebPicture(shot);
  const linked = isLinkedMedia(shot);
  const video = isVideoMedia(shot);
  const shotKey = pictureKey(shot);

  useEffect(() => {
    setMissing(false);
    setVideoError(false);
    setSpeed(1);
    setMarking(false);
  }, [shotKey]);

  const source = web ? igdbScreenshotLarge(shot.url) : pictureSource(shot);

  // Align header with the shown image or video element.
  const imageRef = useRef<HTMLImageElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [pictureWidth, setPictureWidth] = useState<number | null>(null);
  useLayoutEffect(() => {
    const target = video ? videoRef.current : imageRef.current;
    if (!target || typeof ResizeObserver === "undefined") {
      setPictureWidth(null);
      return;
    }
    const measure = () =>
      setPictureWidth(target.getBoundingClientRect().width || null);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(target);
    return () => observer.disconnect();
  }, [source, missing, video, videoError]);

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.playbackRate = speed;
    }
  }, [speed, shotKey]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || marking) return;
      // Arrows and Space inside caption input edit text.
      if (
        event.target instanceof Element &&
        event.target.closest("input, textarea")
      )
        return;

      if (video && !videoError && videoRef.current) {
        const media = videoRef.current;
        if (event.key === " ") {
          event.preventDefault();
          if (media.paused) void media.play().catch(() => {});
          else media.pause();
          return;
        }
        if (event.key === "j" || event.key === "J" || (event.shiftKey && event.key === "ArrowLeft")) {
          event.preventDefault();
          media.currentTime = Math.max(0, media.currentTime - 5);
          return;
        }
        if (event.key === "l" || event.key === "L" || (event.shiftKey && event.key === "ArrowRight")) {
          event.preventDefault();
          media.currentTime = Math.min(
            Number.isFinite(media.duration) ? media.duration : media.currentTime + 5,
            media.currentTime + 5,
          );
          return;
        }
        if (event.key === "m" || event.key === "M") {
          event.preventDefault();
          media.muted = !media.muted;
          return;
        }
      }

      if (event.key === "ArrowLeft") go(-1);
      else if (event.key === "ArrowRight") go(1);
      else return;
      event.preventDefault();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [go, marking, video, videoError]);

  const failed = () =>
    useAppStore.getState().addToast({
      tone: "error",
      title: t("That didn't work"),
      detail: t("The picture may have been moved or deleted."),
    });

  function dropFromViewer(path: string) {
    const rest = shots.filter(
      (entry) => isWebPicture(entry) || entry.path !== path,
    );
    if (!rest.length) closeScreenshotViewer();
    else
      useScreenshotViewer.setState({
        shots: rest,
        index: Math.min(index, rest.length - 1),
      });
  }

  async function detach() {
    if (isWebPicture(shot) || !isLinkedMedia(shot)) return;
    setDeleting(true);
    try {
      if (shot.mediaSource === "linked-folder") {
        await hideMediaFile(shot.gameKey, shot.path);
        dropFromViewer(shot.path);
        useAppStore.getState().addToast({
          tone: "success",
          title: t("Hidden from this game"),
        });
      } else {
        await unlinkMediaFile(shot.gameKey, shot.path);
        dropFromViewer(shot.path);
        useAppStore.getState().addToast({
          tone: "success",
          title: t("Unlinked from game"),
        });
      }
    } catch (error) {
      console.error("media detach failed", error);
      failed();
    } finally {
      setDeleting(false);
    }
  }

  async function remove() {
    if (isWebPicture(shot)) return;
    setDeleting(true);
    try {
      if (isLinkedMedia(shot)) {
        await deleteLinkedMediaFile(shot.gameKey, shot.path);
      } else {
        await deleteScreenshot(shot.path);
      }
      dropFromViewer(shot.path);
      useAppStore.getState().addToast({
        tone: "success",
        title: t("Moved to the Recycle Bin"),
      });
    } catch (error) {
      console.error("media remove failed", error);
      failed();
    } finally {
      setDeleting(false);
    }
  }

  function cycleSpeed() {
    const idx = PLAYBACK_SPEEDS.indexOf(
      speed as (typeof PLAYBACK_SPEEDS)[number],
    );
    setSpeed(PLAYBACK_SPEEDS[(idx + 1) % PLAYBACK_SPEEDS.length]);
  }

  const takenAt = web
    ? ""
    : new Date(shot.takenAtMs).toLocaleString(appLocale(), {
        dateStyle: "medium",
        timeStyle: "short",
      });
  const name = title || (web ? "" : shot.folder);
  const position = { index: index + 1, total: shots.length };
  const current = !web && groups?.get(shot.path)?.current === true;

  return createPortal(
    <div
      data-modal-backdrop
      data-tour={
        !web && isSampleShot(shot.path) ? "demo-screenshot-viewer" : undefined
      }
      className="fixed inset-0 z-50 flex flex-col bg-black/90 backdrop-blur-sm"
      onMouseDown={(event) => {
        if (!marking && event.target === event.currentTarget)
          closeScreenshotViewer();
      }}
      onContextMenu={(event) => event.stopPropagation()}
    >
      <ModalWindowDragRegion />
      <div
        ref={panelRef}
        onMouseDown={(event) => {
          if (!marking && event.target === event.currentTarget)
            closeScreenshotViewer();
        }}
        role="dialog"
        aria-modal="true"
        aria-labelledby="screenshot-viewer-title"
        data-controller-pager
        tabIndex={-1}
        className="relative flex min-h-0 flex-1 flex-col items-center justify-center px-16 pb-6 pt-14 outline-none"
      >
        <div
          style={
            pictureWidth ? { width: Math.max(pictureWidth, 360) } : undefined
          }
          className={clsx(
            "flex max-w-full shrink-0 items-center gap-3 pb-3",
            !pictureWidth && "w-full max-w-3xl",
          )}
        >
          <div className="min-w-0 flex-1">
            <h2
              id="screenshot-viewer-title"
              className="truncate text-base font-semibold text-white"
            >
              {name || t("Screenshot")}
            </h2>
            <p className="flex flex-wrap items-center gap-2 text-sm text-white/60">
              {current && !marking ? (
                <span
                  data-current-session
                  className="shrink-0 rounded-full bg-success/15 px-2 text-xs font-semibold text-success"
                >
                  {t("This session")}
                </span>
              ) : null}
              {marking
                ? t(
                    "Draw on the picture. Drag stickers and numbers to move them.",
                  )
                : web
                  ? shots.length > 1
                    ? t(
                        "Screenshot from IGDB · {{index}} of {{total}}",
                        position,
                      )
                    : t("Screenshot from IGDB")
                  : shots.length > 1
                    ? t("{{takenAt}} · {{index}} of {{total}}", {
                        takenAt,
                        ...position,
                      })
                    : takenAt}
            </p>
          </div>
          {marking ? null : (
            <div className="relative z-10 flex items-center gap-2.5">
              {video && !videoError ? (
                <button
                  type="button"
                  title={t("Playback speed")}
                  aria-label={t("Playback speed")}
                  onClick={cycleSpeed}
                  className="h-9 rounded-lg border border-white/15 bg-white/10 px-2.5 font-mono text-xs font-bold text-white transition hover:bg-white/20"
                >
                  {`${speed}×`}
                </button>
              ) : null}
              {canMarkUp(shot) && !missing ? (
                <IconButton
                  icon={PenLine}
                  aria-label={t("Mark up")}
                  title={t("Mark up")}
                  onClick={() => setMarking(true)}
                />
              ) : null}
              {web ? null : (
                <OwnPictureButtons
                  shot={shot}
                  deleting={deleting}
                  onFailed={failed}
                  onDetach={() => void detach()}
                  onRemove={() => void remove()}
                />
              )}
              <IconButton
                icon={X}
                aria-label={t("Close")}
                title={t("Close")}
                data-autofocus
                onClick={closeScreenshotViewer}
              />
            </div>
          )}
        </div>

        {video ? (
          videoError ? (
            <div className="relative flex aspect-video w-full max-w-3xl flex-col items-center justify-center gap-3 overflow-hidden rounded-xl border border-white/15 bg-black/80 p-6 text-center text-white shadow-raised">
              {!web && shot.previewPath ? (
                <img
                  src={screenshotSource(shot.previewPath)}
                  alt=""
                  className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-20 blur-sm"
                />
              ) : null}
              <span className="relative z-10 grid h-14 w-14 place-items-center rounded-2xl bg-accent/15 text-accent">
                <Video size={26} aria-hidden />
              </span>
              <h3 className="relative z-10 text-base font-semibold">
                {t("PlayCounter can't play this video directly")}
              </h3>
              <p className="relative z-10 max-w-md text-sm text-white/70">
                {t(
                  "PlayCounter doesn't support this video format directly. Your file is safe, and you can open it in your default player.",
                )}
              </p>
              {!web ? (
                <p className="relative z-10 max-w-md truncate font-mono text-xs text-white/55">
                  {shot.name}
                </p>
              ) : null}
              {!web ? (
                <div className="relative z-10 mt-1 flex flex-wrap justify-center gap-2">
                  <Button
                    variant="primary"
                    icon={ExternalLink}
                    onClick={() =>
                      void openLinkedMedia(shot.path).catch((error) => {
                        console.error("media open failed", error);
                        failed();
                      })
                    }
                  >
                    {t("Open in default player")}
                  </Button>
                  <Button
                    icon={FolderOpen}
                    onClick={() =>
                      void revealLinkedMedia(shot.path).catch((error) => {
                        console.error("media reveal failed", error);
                        failed();
                      })
                    }
                  >
                    {t("Show in folder")}
                  </Button>
                </div>
              ) : null}
            </div>
          ) : (
            <video
              key={source}
              ref={videoRef}
              src={source}
              poster={
                !web && shot.previewPath
                  ? screenshotSource(shot.previewPath)
                  : undefined
              }
              controls
              playsInline
              preload="metadata"
              onError={() => setVideoError(true)}
              className={clsx(
                "min-h-0 max-w-full rounded-lg bg-black shadow-raised outline-none",
                shots.length > 1
                  ? "max-h-[calc(100%-13rem)]"
                  : "max-h-[calc(100%-8.5rem)]",
              )}
            />
          )
        ) : missing ? (
          <div className="flex flex-col items-center gap-3 text-center text-white/70">
            <ImageOff size={32} />
            <p className="max-w-sm text-sm">
              {t("The picture may have been moved or deleted.")}
            </p>
          </div>
        ) : (
          <ArtImage
            key={source}
            ref={imageRef}
            src={source}
            alt={
              web
                ? t("Screenshot from IGDB")
                : t("Screenshot from {{takenAt}}", { takenAt })
            }
            decoding="async"
            draggable={false}
            onError={() => setMissing(true)}
            className={clsx(
              "min-h-0 max-w-full rounded-lg object-contain shadow-raised data-[img-loading]:aspect-video data-[img-loading]:h-full",
              marking
                ? "max-h-[calc(100%-18rem)]"
                : shots.length > 1
                  ? "max-h-[calc(100%-13rem)]"
                  : "max-h-[calc(100%-8.5rem)]",
            )}
          />
        )}

        {marking && !web && !video ? (
          <ScreenshotMarkup
            key={shotKey}
            shot={shot}
            image={imageRef}
            width={pictureWidth}
            onDone={() => setMarking(false)}
            caption={
              <div className="flex h-16 max-w-full shrink-0 items-start justify-center">
                <CaptionLine key={shotKey} shot={shot} />
              </div>
            }
          />
        ) : (
          <div className="mt-3 flex h-16 max-w-full shrink-0 items-start justify-center">
            {web || (missing && !linked) ? null : (
              <CaptionLine key={shotKey} shot={shot} />
            )}
          </div>
        )}

        {shots.length > 1 && !marking ? (
          <PictureRow shots={shots} index={index} groups={groups} />
        ) : null}
        {shots.length > 1 && !marking ? (
          <>
            <IconButton
              icon={ChevronLeft}
              aria-label={t("Previous screenshot")}
              title={t("Previous screenshot")}
              data-controller-previous
              onClick={() => go(-1)}
              className="absolute left-4 top-1/2 h-11 w-11 -translate-y-1/2 bg-black/40"
            />
            <IconButton
              icon={ChevronRight}
              aria-label={t("Next screenshot")}
              title={t("Next screenshot")}
              data-controller-next
              onClick={() => go(1)}
              className="absolute right-4 top-1/2 h-11 w-11 -translate-y-1/2 bg-black/40"
            />
          </>
        ) : null}
      </div>
    </div>,
    document.body,
  );
}

function pictureKey(picture: ViewerPicture) {
  return isWebPicture(picture) ? picture.url : picture.path;
}

/** Open, Show in folder, Unlink/Hide, and Recycle Bin for local media. */
function OwnPictureButtons({
  shot,
  deleting,
  onFailed: failed,
  onDetach,
  onRemove,
}: {
  shot: Screenshot;
  deleting: boolean;
  onFailed: () => void;
  onDetach: () => void;
  onRemove: () => void;
}) {
  const linked = isLinkedMedia(shot);
  const video = isVideoMedia(shot);
  const openLabel = video
    ? t("Open in default player")
    : t("Open in your picture app");
  return (
    <>
      <IconButton
        icon={ExternalLink}
        aria-label={openLabel}
        title={openLabel}
        onClick={() =>
          void (
            linked ? openLinkedMedia(shot.path) : openScreenshot(shot.path)
          ).catch((error) => {
            console.error("media open failed", error);
            failed();
          })
        }
      />
      <IconButton
        icon={FolderOpen}
        aria-label={t("Show in folder")}
        title={t("Show in folder")}
        onClick={() =>
          void (
            linked ? revealLinkedMedia(shot.path) : revealScreenshot(shot.path)
          ).catch((error) => {
            console.error("media reveal failed", error);
            failed();
          })
        }
      />
      {linked ? (
        <IconButton
          icon={shot.mediaSource === "linked-folder" ? EyeOff : Unlink}
          disabled={deleting}
          aria-label={
            shot.mediaSource === "linked-folder"
              ? t("Hide from this game")
              : t("Unlink from game")
          }
          title={
            shot.mediaSource === "linked-folder"
              ? t("Hide from this game")
              : t("Unlink from game")
          }
          onClick={onDetach}
        />
      ) : null}
      <IconButton
        icon={Trash2}
        intent="danger"
        disabled={deleting}
        aria-label={t("Move to the Recycle Bin")}
        title={t("Move to the Recycle Bin")}
        onClick={onRemove}
      />
    </>
  );
}

/** Filmstrip of every picture and video clip below the viewer. */
function PictureRow({
  shots,
  index,
  groups,
}: {
  shots: ViewerPicture[];
  index: number;
  groups?: Map<string, PictureGroup>;
}) {
  const activeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    activeRef.current?.scrollIntoView?.({
      block: "nearest",
      inline: "nearest",
    });
  }, [index]);
  return (
    <ul
      aria-label={t("All screenshots")}
      className="mt-2 flex max-w-full shrink-0 items-center gap-1.5 overflow-x-auto px-1 py-1"
    >
      {shots.map((picture, position) => {
        const web = isWebPicture(picture);
        const video = isVideoMedia(picture);
        const afterOwn = position > 0 && !isWebPicture(shots[position - 1]);
        const group = web ? undefined : groups?.get(picture.path);
        const before = shots[position - 1];
        const startsGroup =
          group &&
          (!before ||
            isWebPicture(before) ||
            groups?.get(before.path)?.key !== group.key);
        return (
          <li
            key={pictureKey(picture)}
            className={clsx(
              "flex shrink-0",
              groups ? "items-end" : "items-center",
            )}
          >
            {web && afterOwn ? (
              <span aria-hidden className="mx-2 h-8 w-px bg-white/20" />
            ) : null}
            {startsGroup && position > 0 ? (
              <span aria-hidden className="w-2.5 shrink-0" />
            ) : null}
            <div className="grid gap-0.5">
              {groups ? (
                <span
                  data-picture-group={startsGroup ? "" : undefined}
                  className={clsx(
                    "h-4 truncate text-[11px] font-semibold leading-4",
                    group?.current ? "text-success" : "text-white/50",
                    !startsGroup && "invisible",
                  )}
                >
                  {startsGroup ? group.label : null}
                </span>
              ) : null}
              <button
                ref={position === index ? activeRef : undefined}
                type="button"
                aria-label={t("Open screenshot {{index}} of {{total}}", {
                  index: position + 1,
                  total: shots.length,
                })}
                aria-current={position === index ? "true" : undefined}
                onClick={() =>
                  useScreenshotViewer.setState({ index: position })
                }
                className={clsx(
                  "relative block h-12 w-[86px] overflow-hidden rounded-md bg-white/5 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60",
                  position === index
                    ? "opacity-100 ring-2 ring-accent"
                    : "opacity-50 hover:opacity-90",
                )}
              >
                {web ? (
                  <ArtImage
                    src={igdbScreenshotThumb(picture.url)}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    draggable={false}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <>
                    <ScreenshotThumb shot={picture} />
                    {video ? (
                      <span className="absolute bottom-1 right-1 inline-flex items-center gap-0.5 rounded bg-black/85 px-1 py-px font-mono text-[9.5px] font-bold leading-tight text-white">
                        <Play size={8} className="fill-current" aria-hidden />
                        {typeof picture.durationSeconds === "number" &&
                        picture.durationSeconds > 0
                          ? formatMediaDuration(picture.durationSeconds)
                          : null}
                      </span>
                    ) : null}
                  </>
                )}
              </button>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/** Caption / clip title under the media: click to edit. */
function CaptionLine({ shot }: { shot: Screenshot }) {
  const [editing, setEditing] = useState(false);
  const guide = isSampleShot(shot.path) ? "demo-screenshot-caption" : undefined;
  if (editing)
    return (
      <div data-tour={guide} className="w-full max-w-xl">
        <CaptionEditor shot={shot} onDone={() => setEditing(false)} />
      </div>
    );
  if (shot.caption)
    return (
      <button
        data-tour={guide}
        type="button"
        title={t("Change the caption")}
        onClick={() => setEditing(true)}
        className="group inline-flex max-w-3xl items-center gap-2 rounded-lg px-3 py-1.5 text-[15px] text-white/90 transition hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
      >
        <span className="min-w-0 break-words">
          {t("“{{caption}}”", { caption: shot.caption })}
        </span>
        <Pencil
          size={14}
          aria-hidden
          className="shrink-0 text-white/55 opacity-0 transition group-hover:opacity-100 group-focus-visible:opacity-100"
        />
      </button>
    );
  return (
    <button
      data-tour={guide}
      type="button"
      onClick={() => setEditing(true)}
      className="inline-flex items-center gap-2 rounded-lg border border-dashed border-white/25 px-3 py-1.5 text-sm text-white/60 transition hover:border-white/45 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
    >
      <Pencil size={14} aria-hidden />
      {t("Add a caption")}
    </button>
  );
}

function CaptionEditor({
  shot,
  onDone,
}: {
  shot: Screenshot;
  onDone: () => void;
}) {
  const [draft, setDraft] = useState(shot.caption ?? "");
  const inputRef = useRef<HTMLInputElement>(null);
  const finished = useRef(false);

  useEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  }, []);

  function finish(save: boolean) {
    if (finished.current) return;
    finished.current = true;
    onDone();
    const caption = draft.trim() || null;
    if (!save || caption === (shot.caption ?? null)) return;
    const saveCaption = isLinkedMedia(shot)
      ? setLinkedMediaCaption
      : setScreenshotCaption;
    void saveCaption(shot.path, caption).catch((error) => {
      console.error("media caption failed", error);
      useAppStore.getState().addToast({
        tone: "error",
        title: t("That didn't work"),
        detail: t("The caption couldn't be saved."),
      });
    });
  }

  return (
    <div className="grid w-full max-w-xl gap-1.5">
      <input
        ref={inputRef}
        aria-label={t("Caption")}
        value={draft}
        maxLength={CAPTION_LIMIT}
        placeholder={t("What's happening in this picture?")}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.nativeEvent.isComposing) {
            event.preventDefault();
            finish(true);
          } else if (event.key === "Escape") {
            event.preventDefault();
            finish(false);
          }
        }}
        onBlur={() => finish(true)}
        className="w-full rounded-lg border border-accent bg-white/5 px-3 py-2 text-center text-[15px] text-white outline-none ring-2 ring-accent/30 placeholder:text-white/40"
      />
      <p className="text-center text-[11px] text-white/50">
        {t("Enter saves · Esc cancels")}
      </p>
    </div>
  );
}
