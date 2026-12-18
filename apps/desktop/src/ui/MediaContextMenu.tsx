import {
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  FolderMinus,
  FolderOpen,
  Play,
  Trash2,
  Unlink,
} from "lucide-react";
import { useCallback, useState, type MouseEvent } from "react";
import { getT } from "../i18n";
import {
  deleteLinkedMediaFile,
  formatMediaBytes,
  formatMediaDuration,
  hideMediaFile,
  isLinkedMedia,
  isVideoMedia,
  openLinkedMedia,
  revealLinkedMedia,
  unlinkMediaFile,
  unlinkMediaFolder,
} from "../media";
import {
  deleteScreenshot,
  openScreenshot,
  revealScreenshot,
  type Screenshot,
} from "../screenshots";
import { useAppStore } from "../store";
import {
  ContextMenu,
  ContextMenuHeading,
  ContextMenuItem,
  ContextMenuSeparator,
} from "./ContextMenu";

const th = getT("history");
const tg = getT("games");
const tc = getT("common");

export type MediaMenuTarget = {
  shot: Screenshot;
  onView?: () => void;
  onRelocate?: () => void;
  canModify?: boolean;
};

/** Manages one right-click context menu for screenshots and video clips. */
export function useMediaContextMenu() {
  const [state, setState] = useState<{
    target: MediaMenuTarget;
    position: { x: number; y: number };
  } | null>(null);

  const openFor = useCallback(
    (event: MouseEvent, target: MediaMenuTarget) => {
      event.preventDefault();
      event.stopPropagation();
      setState({
        target,
        position: { x: event.clientX, y: event.clientY },
      });
    },
    [],
  );

  const close = useCallback(() => setState(null), []);

  return { state, openFor, close };
}

export function MediaContextMenu({
  state,
  onClose,
}: {
  state: {
    target: MediaMenuTarget;
    position: { x: number; y: number };
  } | null;
  onClose: () => void;
}) {
  if (!state) return null;
  const { shot, onView, onRelocate, canModify = true } = state.target;
  const linked = isLinkedMedia(shot);
  const video = isVideoMedia(shot);
  const missing = Boolean(shot.missing);
  const addToast = useAppStore.getState().addToast;

  const failed = () =>
    addToast({
      tone: "error",
      title: th("That didn't work"),
      detail: th("The picture may have been moved or deleted."),
    });

  async function handleCopyPath() {
    onClose();
    try {
      await navigator.clipboard.writeText(shot.path);
      addToast({
        tone: "success",
        title: tg("File path copied"),
      });
    } catch (error) {
      console.error("copy media path failed", error);
    }
  }

  async function handleUnlinkFile() {
    onClose();
    if (!isLinkedMedia(shot)) return;
    try {
      await unlinkMediaFile(shot.gameKey, shot.path);
      addToast({
        tone: "success",
        title: tg("Unlinked from game"),
        detail: tg("Your file on disk was not touched."),
      });
    } catch (error) {
      console.error("unlink media file failed", error);
      failed();
    }
  }

  async function handleHideFile() {
    onClose();
    if (!isLinkedMedia(shot)) return;
    try {
      await hideMediaFile(shot.gameKey, shot.path);
      addToast({
        tone: "success",
        title: tg("Hidden from this game"),
        detail: tg("Your file on disk was not touched."),
      });
    } catch (error) {
      console.error("hide media file failed", error);
      failed();
    }
  }

  async function handleUnlinkFolder() {
    onClose();
    if (!isLinkedMedia(shot) || !shot.sourceFolder) return;
    try {
      await unlinkMediaFolder(shot.gameKey, shot.sourceFolder);
      addToast({
        tone: "success",
        title: tg("Folder unlinked"),
        detail: tg("Your files on disk were not touched."),
      });
    } catch (error) {
      console.error("unlink media folder failed", error);
      failed();
    }
  }

  async function handleRecycle() {
    onClose();
    try {
      if (isLinkedMedia(shot)) {
        await deleteLinkedMediaFile(shot.gameKey, shot.path);
      } else {
        await deleteScreenshot(shot.path);
      }
      addToast({
        tone: "success",
        title: th("Moved to the Recycle Bin"),
      });
    } catch (error) {
      console.error("media recycle failed", error);
      failed();
    }
  }

  const metaParts: string[] = [];
  if (video && typeof shot.durationSeconds === "number" && shot.durationSeconds > 0) {
    metaParts.push(formatMediaDuration(shot.durationSeconds));
  }
  const sizeLabel = formatMediaBytes(shot.bytes);
  if (sizeLabel) metaParts.push(sizeLabel);

  return (
    <ContextMenu
      open
      position={state.position}
      onClose={onClose}
      ariaLabel={shot.name}
      className="min-w-[230px] max-w-[300px]"
    >
      <ContextMenuHeading>
        <span className="block truncate normal-case tracking-normal text-text">
          {shot.name}
        </span>
        {metaParts.length > 0 ? (
          <span className="mt-0.5 block font-mono text-[10px] font-normal tracking-normal text-text-faint">
            {metaParts.join(" · ")}
          </span>
        ) : null}
      </ContextMenuHeading>

      {missing ? (
        <>
          {onRelocate && canModify ? (
            <ContextMenuItem
              icon={FolderOpen}
              onClick={() => {
                onClose();
                onRelocate();
              }}
            >
              {tg("Relocate…")}
            </ContextMenuItem>
          ) : null}
          <ContextMenuItem
            icon={Copy}
            onClick={() => void handleCopyPath()}
          >
            {tg("Copy file path")}
          </ContextMenuItem>
          {canModify && linked ? (
            <>
              <ContextMenuSeparator />
              <ContextMenuItem
                icon={Unlink}
                danger
                onClick={() => void handleUnlinkFile()}
              >
                {th("Unlink from game")}
              </ContextMenuItem>
            </>
          ) : null}
        </>
      ) : (
        <>
          {onView ? (
            <ContextMenuItem
              icon={video ? Play : Eye}
              onClick={() => {
                onClose();
                onView();
              }}
            >
              {video ? tg("Play") : tc("View")}
            </ContextMenuItem>
          ) : null}
          <ContextMenuItem
            icon={ExternalLink}
            onClick={() => {
              onClose();
              void (
                linked
                  ? openLinkedMedia(shot.path)
                  : openScreenshot(shot.path)
              ).catch((error) => {
                console.error("media open failed", error);
                failed();
              });
            }}
          >
            {video
              ? th("Open in default player")
              : th("Open in your picture app")}
          </ContextMenuItem>
          <ContextMenuItem
            icon={FolderOpen}
            onClick={() => {
              onClose();
              void (
                linked
                  ? revealLinkedMedia(shot.path)
                  : revealScreenshot(shot.path)
              ).catch((error) => {
                console.error("media reveal failed", error);
                failed();
              });
            }}
          >
            {th("Show in folder")}
          </ContextMenuItem>
          <ContextMenuItem
            icon={Copy}
            onClick={() => void handleCopyPath()}
          >
            {tg("Copy file path")}
          </ContextMenuItem>

          {canModify ? (
            <>
              <ContextMenuSeparator />
              {linked && shot.mediaSource === "linked-file" ? (
                <ContextMenuItem
                  icon={Unlink}
                  onClick={() => void handleUnlinkFile()}
                >
                  {th("Unlink from game")}
                </ContextMenuItem>
              ) : null}
              {linked && shot.mediaSource === "linked-folder" ? (
                <>
                  <ContextMenuItem
                    icon={EyeOff}
                    onClick={() => void handleHideFile()}
                  >
                    {tg("Hide from this game")}
                  </ContextMenuItem>
                  <ContextMenuItem
                    icon={FolderMinus}
                    onClick={() => void handleUnlinkFolder()}
                  >
                    {tg("Unlink folder")}
                  </ContextMenuItem>
                </>
              ) : null}
              <ContextMenuItem
                icon={Trash2}
                danger
                onClick={() => void handleRecycle()}
              >
                {th("Move to the Recycle Bin")}
              </ContextMenuItem>
            </>
          ) : null}
        </>
      )}
    </ContextMenu>
  );
}
