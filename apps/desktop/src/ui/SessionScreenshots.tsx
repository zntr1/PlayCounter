import clsx from "clsx";
import { ArtImage } from "./ArtImage";
import { cn } from "./cn";
import { Camera, MessageSquare, Play, Video } from "lucide-react";
import { requestPreview } from "./previewQueue";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  formatMediaDuration,
  isLinkedMedia,
  isVideoMedia,
  makeMediaPreview,
  normalizeMediaPathKey,
  useGameMedia,
  useSessionLinkedMedia,
} from "../media";
import {
  gamePictures,
  makeScreenshotPreview,
  openScreenshotViewer,
  screenshotSource,
  useSessionScreenshots,
  type Screenshot,
} from "../screenshots";
import { resolvedCanonicalGameKey, type ActiveSession } from "../store";
import { isSampleShot, useSampleScreenshots } from "../screenshotSample";
import { getT } from "../i18n";
import { MediaContextMenu, useMediaContextMenu } from "./MediaContextMenu";
import { useLibraryPractice } from "./PersonalLibraryContext";
import { HISTORY_SAMPLE } from "./tour/tourHistorySample";

const t = getT("history");
const gamesT = getT("games");

/** How many small pictures a session shows before "+N". */
const SHOWN = 4;

/** PlayCounter screenshots + user-linked clips/screenshots for one session,
 *  deduplicated and sorted oldest first. */
function useSessionMedia(sessionId: number): Screenshot[] {
  const screenshots = useSessionScreenshots(sessionId);
  const linked = useSessionLinkedMedia(sessionId);
  return useMemo(() => {
    if (!linked.length) return screenshots;
    if (!screenshots.length) return linked;
    const seen = new Set<string>();
    const merged: Screenshot[] = [];
    for (const shot of screenshots) {
      const key = normalizeMediaPathKey(shot.path);
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(shot);
    }
    for (const item of linked) {
      const key = normalizeMediaPathKey(item.path);
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(item);
    }
    return merged.sort((left, right) => left.takenAtMs - right.takenAtMs);
  }, [screenshots, linked]);
}

function ClipBadgeMini({ durationSeconds }: { durationSeconds?: number | null }) {
  return (
    <>
      <span
        aria-hidden
        className="pointer-events-none absolute inset-0 grid place-items-center"
      >
        <span className="grid h-5 w-5 place-items-center rounded-full border border-white/40 bg-black/70 text-white">
          <Play size={10} className="translate-x-[0.5px] fill-current" />
        </span>
      </span>
      {typeof durationSeconds === "number" && durationSeconds > 0 ? (
        <span className="absolute bottom-1 right-1 rounded bg-black/85 px-1 py-px font-mono text-[9.5px] font-bold leading-tight text-white">
          {formatMediaDuration(durationSeconds)}
        </span>
      ) : null}
    </>
  );
}

/** A session's screenshots and linked clips as small tiles; nothing when it
 *  has none. */
export function SessionScreenshots({
  sessionId,
  gameName,
  className,
  singlePreview = false,
}: {
  sessionId: number;
  gameName?: string;
  className?: string;
  /** Show a single thumbnail with a count. The viewer still gets all items. */
  singlePreview?: boolean;
}) {
  const real = useSessionMedia(sessionId);
  // The guide's sample history has pictures of its own.
  const practice = useLibraryPractice();
  const sample = useSampleScreenshots((state) => state.shots);
  const shots =
    practice && sessionId === HISTORY_SAMPLE.withPictures ? sample : real;
  if (!shots.length) return null;
  return (
    <ScreenshotStrip
      shots={shots}
      gameName={gameName}
      className={className}
      singlePreview={singlePreview}
    />
  );
}

export function ScreenshotStrip({
  shots,
  gameName,
  className,
  singlePreview,
}: {
  shots: Screenshot[];
  gameName?: string;
  className?: string;
  singlePreview?: boolean;
}) {
  const mediaMenu = useMediaContextMenu();
  const shown = shots.slice(0, singlePreview ? 1 : SHOWN);
  const more = shots.length - shown.length;
  const tile =
    "relative block h-12 w-[86px] shrink-0 overflow-hidden rounded-md border border-border bg-surface-hover transition hover:border-accent/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60";
  return (
    <>
      <ul
        data-tour={
          isSampleShot(shots[0].path) ? "demo-history-screenshots" : undefined
        }
        aria-label={t("Screenshots")}
        className={cn("flex flex-wrap items-center gap-1.5", className)}
      >
      {shown.map((shot, index) => {
        const video = isVideoMedia(shot);
        return (
          <li key={shot.path}>
            <button
              type="button"
              className={tile}
              aria-label={t("Open screenshot {{index}} of {{total}}", {
                index: index + 1,
                total: shots.length,
              })}
              title={shot.caption ?? (video ? shot.name : undefined)}
              onClick={() => openScreenshotViewer(shots, index, gameName)}
              onContextMenu={(event) =>
                mediaMenu.openFor(event, {
                  shot,
                  onView: () => openScreenshotViewer(shots, index, gameName),
                })
              }
            >
              <ScreenshotThumb shot={shot} />
              {singlePreview && more > 0 && (
                <span
                  aria-hidden="true"
                  className="absolute right-1 top-1 rounded bg-black/75 px-1 text-[11px] font-semibold leading-4 text-white"
                >
                  +{more}
                </span>
              )}
              {video ? (
                <ClipBadgeMini durationSeconds={shot.durationSeconds} />
              ) : null}
              {shot.caption ? (
                <span
                  data-caption-mark
                  className="absolute bottom-1 left-1 grid h-[18px] w-[18px] place-items-center rounded-[5px] bg-black/70 text-accent"
                >
                  <MessageSquare size={11} aria-hidden />
                </span>
              ) : null}
            </button>
          </li>
        );
      })}
      {more > 0 && !singlePreview ? (
        <li>
          <button
            type="button"
            className={clsx(
              tile,
              "grid place-items-center text-sm font-semibold text-text-muted",
            )}
            aria-label={t("Show all screenshots")}
            onClick={() => openScreenshotViewer(shots, SHOWN, gameName)}
          >
            +{more}
          </button>
        </li>
      ) : null}
    </ul>
    <MediaContextMenu state={mediaMenu.state} onClose={mediaMenu.close} />
    </>
  );
}

/** How many of the running session's pictures Now Playing shows before
 *  "+N". */
const NOW_SHOWN = 6;

export type NowPlayingMedia = {
  newest: Screenshot[];
  sessionOwn: Screenshot[];
};

/** The running game's own screenshots and linked clips (this session plus
 *  earlier sessions and linked media), newest first, skipping missing files. */
export function useNowPlayingMedia(session: ActiveSession): NowPlayingMedia {
  const sessionOwn = useSessionMedia(session.id);
  const gameMedia = useGameMedia(
    resolvedCanonicalGameKey(session),
    session.gameName,
  );
  const newest = useMemo(() => {
    const byPath = new Map<string, Screenshot>();
    for (const entry of gameMedia) {
      if (entry.shot.missing) continue;
      byPath.set(normalizeMediaPathKey(entry.shot.path), entry.shot);
    }
    for (const shot of sessionOwn) {
      if (shot.missing) continue;
      const key = normalizeMediaPathKey(shot.path);
      if (!byPath.has(key)) byPath.set(key, shot);
    }
    return [...byPath.values()].sort((a, b) => b.takenAtMs - a.takenAtMs);
  }, [gameMedia, sessionOwn]);
  return { newest, sessionOwn };
}

/** Now Playing: the player's own screenshots and linked clips for the running
 *  game (this session plus earlier sessions and linked media), newest first.
 *  A click opens the viewer. */
export function NowPlayingScreenshots({
  session,
  media,
  className,
}: {
  session: ActiveSession;
  media?: NowPlayingMedia;
  className?: string;
}) {
  if (media) {
    return (
      <NowPlayingScreenshotsContent
        session={session}
        media={media}
        className={className}
      />
    );
  }
  return <NowPlayingScreenshotsLoaded session={session} className={className} />;
}

function NowPlayingScreenshotsLoaded({
  session,
  className,
}: {
  session: ActiveSession;
  className?: string;
}) {
  const media = useNowPlayingMedia(session);
  return (
    <NowPlayingScreenshotsContent
      session={session}
      media={media}
      className={className}
    />
  );
}

function NowPlayingScreenshotsContent({
  session,
  media: { newest, sessionOwn },
  className,
}: {
  session: ActiveSession;
  media: NowPlayingMedia;
  className?: string;
}) {
  const mediaMenu = useMediaContextMenu();
  if (!newest.length) return null;
  const shown = newest.slice(0, NOW_SHOWN);
  const more = newest.length - shown.length;
  const oldestFirst = [...newest].reverse();
  const open = (shot: Screenshot) => {
    if (isLinkedMedia(shot)) {
      const idx = oldestFirst.findIndex((entry) => entry.path === shot.path);
      openScreenshotViewer(oldestFirst, Math.max(0, idx), session.gameName);
      return;
    }
    const { shots, groups } = gamePictures(
      resolvedCanonicalGameKey(session),
      session.gameName,
    );
    const index = shots.findIndex((entry) => entry.path === shot.path);
    if (index >= 0)
      openScreenshotViewer(shots, index, session.gameName, groups);
    else {
      const idx = oldestFirst.findIndex((entry) => entry.path === shot.path);
      openScreenshotViewer(oldestFirst, Math.max(0, idx), session.gameName);
    }
  };
  const tile =
    "relative block h-20 w-[142px] shrink-0 overflow-hidden rounded-lg border border-border bg-surface-hover shadow-sm transition hover:border-accent/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60";
  const heading =
    sessionOwn.length > 0 && sessionOwn.length === newest.length
      ? t("{{count}} screenshots this session", { count: sessionOwn.length })
      : sessionOwn.length > 0
        ? `${gamesT("Your media")} · ${t("{{count}} screenshots this session", { count: sessionOwn.length })}`
        : `${gamesT("Your media")} · ${newest.length}`;
  return (
    <div className={className}>
      <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-text-muted">
        <Camera size={14} aria-hidden />
        {heading}
      </div>
      <ul aria-label={t("Screenshots")} className="flex flex-wrap gap-2">
        {shown.map((shot, index) => {
          const video = isVideoMedia(shot);
          return (
            <li key={shot.path}>
              <button
                type="button"
                className={tile}
                aria-label={t("Open screenshot {{index}} of {{total}}", {
                  index: index + 1,
                  total: newest.length,
                })}
                title={shot.caption ?? (video ? shot.name : undefined)}
                onClick={() => open(shot)}
                onContextMenu={(event) =>
                  mediaMenu.openFor(event, {
                    shot,
                    onView: () => open(shot),
                  })
                }
              >
                <ScreenshotThumb shot={shot} />
                {video ? (
                  <ClipBadgeMini durationSeconds={shot.durationSeconds} />
                ) : null}
                {shot.caption ? (
                  <span
                    data-caption-mark
                    className="absolute bottom-1 left-1 grid h-[18px] w-[18px] place-items-center rounded-[5px] bg-black/70 text-accent"
                  >
                    <MessageSquare size={11} aria-hidden />
                  </span>
                ) : null}
              </button>
            </li>
          );
        })}
        {more > 0 ? (
          <li>
            <button
              type="button"
              className={clsx(
                tile,
                "grid place-items-center text-sm font-semibold text-text-muted",
              )}
              aria-label={t("Show all screenshots")}
              onClick={() => open(newest[NOW_SHOWN])}
            >
              +{more}
            </button>
          </li>
        ) : null}
      </ul>
      <MediaContextMenu state={mediaMenu.state} onClose={mediaMenu.close} />
    </div>
  );
}

/** The media item's preview, made on the spot when it has none yet. */
export function ScreenshotThumb({ shot }: { shot: Screenshot }) {
  // Editing a screenshot's caption can change its byte count and rename
  // its preview without changing the picture. Linked files use disk metadata.
  const version = isLinkedMedia(shot)
    ? `linked|${shot.modifiedMs}|${shot.bytes}`
    : `shot|${shot.pictureMs ?? shot.modifiedMs}`;
  const id = `${normalizeMediaPathKey(shot.path)}|${version}`;
  return <PreviewThumb key={id} id={id} shot={shot} />;
}

function PreviewThumb({ id, shot }: { id: string; shot: Screenshot }) {
  const [preview, setPreview] = useState(shot.previewPath);
  const [failed, setFailed] = useState(false);
  const linked = isLinkedMedia(shot);
  const video = isVideoMedia(shot);

  const placeholder = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const element = placeholder.current;
    if (!element || preview || failed) return;
    const make = linked ? makeMediaPreview : makeScreenshotPreview;
    function start() {
      return requestPreview(
        id,
        () => make(shot.path),
        (made) => {
          if (made) setPreview(made);
          else setFailed(true);
        },
      );
    }
    if (typeof IntersectionObserver === "undefined") return start();
    let cancel: (() => void) | undefined;
    let disposed = false;
    const observer = new IntersectionObserver(
      (entries) => {
        if (disposed) return;
        cancel?.();
        cancel = entries.at(-1)?.isIntersecting ? start() : undefined;
      },
      { rootMargin: "240px" },
    );
    observer.observe(element);
    return () => {
      disposed = true;
      observer.disconnect();
      cancel?.();
    };
  }, [id, preview, failed, shot.path, linked]);

  if (!preview && !failed)
    return (
      <span
        ref={placeholder}
        aria-hidden
        className="img-shimmer block h-full w-full"
      />
    );
  if (!preview || failed)
    return (
      <span className="grid h-full w-full place-items-center text-text-muted">
        {video ? <Video size={16} /> : <Camera size={15} />}
      </span>
    );
  return (
    <ArtImage
      key={preview}
      src={screenshotSource(preview)}
      alt=""
      loading="lazy"
      decoding="async"
      draggable={false}
      onError={() =>
        shot.previewPath && shot.previewPath !== preview
          ? setPreview(shot.previewPath)
          : setFailed(true)
      }
      className="h-full w-full object-cover"
    />
  );
}
