import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import type { Session } from "@playcounter/shared";
import { useMemo } from "react";
import { create } from "zustand";
import { getT } from "./i18n";
import {
  SCREENSHOT_GRACE_MS,
  useGameScreenshots,
  useScreenshotViewer,
  isWebPicture,
  type GameScreenshot,
  type Screenshot,
  type ViewerPicture,
} from "./screenshots";
import {
  resolvedCanonicalGameKey,
  useAppStore,
  type ActiveSession,
} from "./store";

const t = getT("games");

export type MediaKind = "image" | "video";

export type LinkedFolder = {
  path: string;
  recursive: boolean;
};

export type LinkedMediaFile = {
  gameKey: string;
  path: string;
  name: string;
  kind: MediaKind;
  source: "linked-file" | "linked-folder";
  sourceFolder: string;
  bytes: number;
  modifiedMs: number;
  encodedMs: number | null;
  durationSeconds: number | null;
  previewPath: string | null;
  caption: string | null;
  missing: boolean;
};

export type MediaSnapshot = {
  files: LinkedMediaFile[];
  foldersByGame: Record<string, LinkedFolder[]>;
  hiddenCountsByGame?: Record<string, number>;
};

export type LinkedMedia = Screenshot & {
  gameKey: string;
  mediaKind: MediaKind;
  mediaSource: "linked-file" | "linked-folder";
  sourceFolder: string;
  durationSeconds: number | null;
  missing: boolean;
};

export const IMAGE_EXTENSIONS = [
  "jpg",
  "jpeg",
  "png",
  "webp",
  "gif",
  "bmp",
  "avif",
] as const;

export const VIDEO_EXTENSIONS = [
  "mp4",
  "mkv",
  "webm",
  "mov",
  "m4v",
  "avi",
  "wmv",
] as const;

export const MEDIA_EXTENSIONS = [
  ...IMAGE_EXTENSIONS,
  ...VIDEO_EXTENSIONS,
] as const;

export function isSupportedMediaPath(path: string): boolean {
  const match = /\.([^.\\/]+)$/.exec(path.trim());
  if (!match) return false;
  const ext = match[1].toLowerCase();
  return (MEDIA_EXTENSIONS as readonly string[]).includes(ext);
}

export function isLinkedMedia(
  item: ViewerPicture,
): item is LinkedMedia {
  return (
    !isWebPicture(item) &&
    (item.mediaSource === "linked-file" ||
      item.mediaSource === "linked-folder")
  );
}

export function isVideoMedia(item: ViewerPicture): boolean {
  return !isWebPicture(item) && item.mediaKind === "video";
}

export function normalizeMediaPathKey(path: string): string {
  return path
    .trim()
    .replace(/^\\\\\?\\UNC\\/i, "\\\\")
    .replace(/^\\\\\?\\/i, "")
    .replace(/\\/g, "/")
    .replace(/\/+$/, "")
    .toLowerCase();
}

export function formatMediaDuration(seconds: number | null | undefined): string {
  if (typeof seconds !== "number" || !Number.isFinite(seconds) || seconds < 0) {
    return "0:00";
  }
  const total = Math.floor(seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${minutes}:${String(secs).padStart(2, "0")}`;
}

export function formatMediaBytes(bytes: number | null | undefined): string {
  if (typeof bytes !== "number" || !Number.isFinite(bytes) || bytes <= 0) {
    return "";
  }
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.round(kb)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb >= 100 ? Math.round(mb) : mb.toFixed(1)} MB`;
  const gb = mb / 1024;
  return `${gb.toFixed(2)} GB`;
}

function validLocalDate(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number,
): number | null {
  if (year < 1990 || year > 2099) return null;
  const date = new Date(year, month - 1, day, hour, minute, second);
  const same =
    date.getFullYear() === year &&
    date.getMonth() === month - 1 &&
    date.getDate() === day &&
    date.getHours() === hour &&
    date.getMinutes() === minute &&
    date.getSeconds() === second;
  return same ? date.getTime() : null;
}

// NVIDIA ShadowPlay / NVIDIA App: "Elden Ring 2026.11.22 - 21.12.40.05.DVR.mp4"
const GEFORCE_TIME =
  /(\d{4})\.(\d{2})\.(\d{2})\s*-\s*(\d{2})\.(\d{2})\.(\d{2})/;
// PlayCounter / OBS / Xbox Game Bar ISO: "2026-11-22 21-12-40"
const ISO_DASH_TIME =
  /(\d{4})-(\d{2})-(\d{2})[ _T](\d{2})[-:.](\d{2})[-:.](\d{2})/;
// Xbox Game Bar US: "11_22_2026 9_12_40 PM"
const GAMEBAR_US_TIME =
  /(\d{1,2})_(\d{1,2})_(\d{4})\s+(\d{1,2})_(\d{2})_(\d{2})\s*(AM|PM)/i;
// Compact capture stamp (Switch / PS5 / Steam): "20261122_211240" or "20261122211240"
const COMPACT_TIME =
  /(?:^|[^\d])(20\d{2})(\d{2})(\d{2})[_-]?(\d{2})(\d{2})(\d{2})(?:[^\d]|$)/;

/** Extracts a local capture timestamp from common gaming clip filenames
 *  (NVIDIA ShadowPlay, OBS, Xbox Game Bar, PlayCounter, Steam/Switch/PS5). */
export function mediaTimeFromName(name: string): number | null {
  const geforce = GEFORCE_TIME.exec(name);
  if (geforce) {
    const [y, mo, d, h, mi, s] = geforce.slice(1).map(Number);
    return validLocalDate(y, mo, d, h, mi, s);
  }
  const iso = ISO_DASH_TIME.exec(name);
  if (iso) {
    const [y, mo, d, h, mi, s] = iso.slice(1).map(Number);
    return validLocalDate(y, mo, d, h, mi, s);
  }
  const us = GAMEBAR_US_TIME.exec(name);
  if (us) {
    const month = Number(us[1]);
    const day = Number(us[2]);
    const year = Number(us[3]);
    let hour = Number(us[4]);
    const minute = Number(us[5]);
    const second = Number(us[6]);
    const meridiem = us[7].toUpperCase();
    if (hour < 1 || hour > 12) return null;
    if (meridiem === "AM") hour = hour === 12 ? 0 : hour;
    else hour = hour === 12 ? 12 : hour + 12;
    return validLocalDate(year, month, day, hour, minute, second);
  }
  const compact = COMPACT_TIME.exec(name);
  if (compact) {
    const [y, mo, d, h, mi, s] = compact.slice(1).map(Number);
    return validLocalDate(y, mo, d, h, mi, s);
  }
  return null;
}

export function toLinkedMedia(file: LinkedMediaFile): LinkedMedia {
  const takenAtMs =
    mediaTimeFromName(file.name) ?? file.encodedMs ?? file.modifiedMs;
  return {
    path: file.path,
    folder: file.sourceFolder,
    name: file.name,
    bytes: file.bytes,
    modifiedMs: file.modifiedMs,
    previewPath: file.previewPath,
    caption: file.caption,
    takenAtMs,
    pictureMs: file.modifiedMs,
    gameKey: file.gameKey,
    mediaKind: file.kind,
    mediaSource: file.source,
    sourceFolder: file.sourceFolder,
    durationSeconds: file.durationSeconds,
    missing: file.missing,
  };
}

export const useLinkedMedia = create<{
  files: LinkedMedia[];
  foldersByGame: Record<string, LinkedFolder[]>;
  hiddenCountsByGame: Record<string, number>;
}>(() => ({
  files: [],
  foldersByGame: {},
  hiddenCountsByGame: {},
}));

function applySnapshot(snapshot: MediaSnapshot | null | undefined) {
  if (!snapshot) return;
  useLinkedMedia.setState({
    files: (snapshot.files ?? []).map(toLinkedMedia),
    foldersByGame: snapshot.foldersByGame ?? {},
    hiddenCountsByGame: snapshot.hiddenCountsByGame ?? {},
  });
}

let lifecycle: { disposed: boolean; removeFocus?: () => void } | null = null;
let lastRefreshAt = 0;
const FOCUS_REFRESH_INTERVAL_MS = 30_000;

export function initializeLinkedMedia() {
  if (lifecycle) return;
  const current: { disposed: boolean; removeFocus?: () => void } = {
    disposed: false,
  };
  lifecycle = current;
  void loadLinkedMedia();
  if (
    typeof window !== "undefined" &&
    typeof window.addEventListener === "function"
  ) {
    const onFocus = () => {
      if (current.disposed) return;
      if (Date.now() - lastRefreshAt < FOCUS_REFRESH_INTERVAL_MS) return;
      void loadLinkedMedia();
    };
    window.addEventListener("focus", onFocus);
    current.removeFocus = () => window.removeEventListener("focus", onFocus);
  }
}

export function disposeLinkedMedia() {
  if (lifecycle) {
    lifecycle.disposed = true;
    lifecycle.removeFocus?.();
  }
  lifecycle = null;
  lastRefreshAt = 0;
}

export async function loadLinkedMedia() {
  const current = lifecycle;
  lastRefreshAt = Date.now();
  try {
    const snapshot = await invoke<MediaSnapshot>("media_list_all");
    if (current && current.disposed) return;
    applySnapshot(snapshot);
  } catch (error) {
    console.error("linked media list failed", error);
  }
}

export async function linkMediaFiles(gameKey: string, paths: string[]) {
  const snapshot = await invoke<MediaSnapshot>("media_link_files", {
    gameKey,
    paths,
  });
  applySnapshot(snapshot);
  return snapshot;
}

export async function linkMediaFolder(
  gameKey: string,
  path: string,
  recursive = true,
) {
  const snapshot = await invoke<MediaSnapshot>("media_link_folder", {
    gameKey,
    path,
    recursive,
  });
  applySnapshot(snapshot);
  return snapshot;
}

export async function unlinkMediaFile(gameKey: string, path: string) {
  const snapshot = await invoke<MediaSnapshot>("media_unlink_file", {
    gameKey,
    path,
  });
  applySnapshot(snapshot);
  return snapshot;
}

export async function unlinkMediaFolder(gameKey: string, path: string) {
  const snapshot = await invoke<MediaSnapshot>("media_unlink_folder", {
    gameKey,
    path,
  });
  applySnapshot(snapshot);
  return snapshot;
}

export async function hideMediaFile(gameKey: string, path: string) {
  const snapshot = await invoke<MediaSnapshot>("media_hide_file", {
    gameKey,
    path,
  });
  applySnapshot(snapshot);
  return snapshot;
}

export async function unhideGameMediaFiles(gameKey: string) {
  const snapshot = await invoke<MediaSnapshot>("media_unhide_game_files", {
    gameKey,
  });
  applySnapshot(snapshot);
  return snapshot;
}

export async function deleteLinkedMediaFile(gameKey: string, path: string) {
  const snapshot = await invoke<MediaSnapshot>("media_delete", {
    gameKey,
    path,
  });
  applySnapshot(snapshot);
  return snapshot;
}

export async function relocateMediaFile(
  gameKey: string,
  oldPath: string,
  newPath: string,
) {
  const snapshot = await invoke<MediaSnapshot>("media_relocate_file", {
    gameKey,
    oldPath,
    newPath,
  });
  applySnapshot(snapshot);
  return snapshot;
}

export async function remapLinkedMediaGameKey(
  oldGameKey: string,
  newGameKey: string,
) {
  if (!oldGameKey || !newGameKey || oldGameKey === newGameKey) return;
  try {
    const snapshot = await invoke<MediaSnapshot>("media_remap_game_key", {
      oldGameKey,
      newGameKey,
    });
    applySnapshot(snapshot);
  } catch (error) {
    console.error("linked media game key remap failed", error);
  }
}

export async function setLinkedMediaCaption(
  path: string,
  caption: string | null,
) {
  const saved = await invoke<string | null>("media_set_caption", {
    path,
    caption,
  });
  const key = normalizeMediaPathKey(path);
  useLinkedMedia.setState((state) => ({
    files: state.files.map((item) =>
      normalizeMediaPathKey(item.path) === key
        ? { ...item, caption: saved ?? null }
        : item,
    ),
  }));
  useScreenshotViewer.setState((state) => ({
    shots: state.shots.map((entry) =>
      !isWebPicture(entry) && normalizeMediaPathKey(entry.path) === key
        ? { ...entry, caption: saved ?? null }
        : entry,
    ),
  }));
  return saved ?? null;
}

export async function makeMediaPreview(path: string): Promise<string | null> {
  try {
    return await invoke<string>("media_preview", { path });
  } catch (error) {
    console.error("media preview failed", error);
    return null;
  }
}

export function openLinkedMedia(path: string) {
  return invoke("media_open", { path });
}

export function revealLinkedMedia(path: string) {
  return invoke("media_reveal", { path });
}

export function openLinkedMediaFolder(path: string) {
  return invoke("media_open_folder", { path });
}

/** Opens the native File Explorer multi-file picker for screenshots & video clips. */
export async function pickMediaFilesToLink(): Promise<string[]> {
  const picked = await open({
    multiple: true,
    directory: false,
    title: t("Link screenshots or clips"),
    filters: [
      {
        name: t("Media files"),
        extensions: [...MEDIA_EXTENSIONS],
      },
      {
        name: t("Videos"),
        extensions: [...VIDEO_EXTENSIONS],
      },
      {
        name: t("Images"),
        extensions: [...IMAGE_EXTENSIONS],
      },
    ],
  });
  if (!picked) return [];
  return Array.isArray(picked) ? picked : [picked];
}

/** Opens the native File Explorer picker for relocating one missing file. */
export async function pickReplacementMediaFile(): Promise<string | null> {
  const picked = await open({
    multiple: false,
    directory: false,
    title: t("Locate moved file"),
    filters: [
      {
        name: t("Media files"),
        extensions: [...MEDIA_EXTENSIONS],
      },
    ],
  });
  return typeof picked === "string" ? picked : null;
}

/** Opens the native Folder Picker to link a clips/screenshots folder to a game. */
export async function pickMediaFolderToLink(): Promise<string | null> {
  const picked = await open({
    multiple: false,
    directory: true,
    title: t("Link a media folder"),
  });
  return typeof picked === "string" ? picked : null;
}

/** Handles paths dropped from File Explorer onto a game: folders are linked as
 *  folders and supported image/video files are linked as files. */
export async function linkDroppedMediaPaths(
  gameKey: string,
  paths: string[],
): Promise<{ linkedFiles: number; linkedFolders: number }> {
  if (!paths.length) return { linkedFiles: 0, linkedFolders: 0 };
  const [files, folders] = await invoke<[string[], string[]]>(
    "media_classify_paths",
    { paths },
  );
  if (files.length) {
    await linkMediaFiles(gameKey, files);
  }
  for (const folder of folders) {
    await linkMediaFolder(gameKey, folder, true);
  }
  return { linkedFiles: files.length, linkedFolders: folders.length };
}

/* ── Session matching for linked media ───────────────────────────────────── */

type SessionLike = (Session | ActiveSession) & {
  id: number;
  startedAt: string;
  durationSeconds?: number | null;
  endedAt?: string | null;
};

function sessionSpan(session: SessionLike, nowMs: number) {
  const startMs = Date.parse(session.startedAt);
  const endMs =
    typeof session.durationSeconds === "number" &&
    Number.isFinite(session.durationSeconds)
      ? startMs + Math.max(0, session.durationSeconds) * 1000
      : session.endedAt
        ? Date.parse(session.endedAt)
        : nowMs;
  return { session, startMs, endMs: Number.isFinite(endMs) ? endMs : nowMs };
}

/** Matches linked media items strictly to sessions of the same game
 *  (`resolvedCanonicalGameKey(session) === item.gameKey`). */
export function linkedMediaBySession(
  items: LinkedMedia[],
  sessions: SessionLike[],
  nowMs: number,
): Map<number, LinkedMedia[]> {
  const result = new Map<number, LinkedMedia[]>();
  if (!items.length || !sessions.length) return result;

  const spansByGame = new Map<
    string,
    Array<{ session: SessionLike; startMs: number; endMs: number }>
  >();
  for (const session of sessions) {
    const span = sessionSpan(session, nowMs);
    if (!Number.isFinite(span.startMs)) continue;
    const key = resolvedCanonicalGameKey(session);
    const list = spansByGame.get(key) ?? [];
    list.push(span);
    spansByGame.set(key, list);
  }
  for (const spans of spansByGame.values()) {
    spans.sort((a, b) => a.startMs - b.startMs);
  }

  for (const item of items) {
    if (item.missing || !item.takenAtMs) continue;
    const spans = spansByGame.get(item.gameKey);
    if (!spans?.length) continue;
    // Find the last session of this game that started on or before takenAtMs
    // and still covers takenAtMs (with SCREENSHOT_GRACE_MS tail for replays
    // saved right after closing the game).
    let matched: SessionLike | null = null;
    for (let i = spans.length - 1; i >= 0; i--) {
      const span = spans[i];
      if (
        span.startMs <= item.takenAtMs &&
        item.takenAtMs <= span.endMs + SCREENSHOT_GRACE_MS
      ) {
        matched = span.session;
        break;
      }
    }
    if (!matched) continue;
    const list = result.get(matched.id) ?? [];
    list.push(item);
    result.set(matched.id, list);
  }

  for (const list of result.values()) {
    list.sort((a, b) => a.takenAtMs - b.takenAtMs);
  }
  return result;
}

let sessionMemo: {
  files: LinkedMedia[];
  recent: Session[];
  active: ActiveSession[];
  map: Map<number, LinkedMedia[]>;
} | null = null;
const NO_LINKED: LinkedMedia[] = [];
const NO_FOLDERS: LinkedFolder[] = [];

function linkedSessionMap(
  files: LinkedMedia[],
  recent: Session[],
  active: ActiveSession[],
) {
  if (
    !sessionMemo ||
    sessionMemo.files !== files ||
    sessionMemo.recent !== recent ||
    sessionMemo.active !== active
  ) {
    sessionMemo = {
      files,
      recent,
      active,
      map: linkedMediaBySession(files, [...recent, ...active], Date.now()),
    };
  }
  return sessionMemo.map;
}

/** Linked clips and screenshots that match one session, oldest first. */
export function useSessionLinkedMedia(sessionId: number): LinkedMedia[] {
  const files = useLinkedMedia((state) => state.files);
  const recent = useAppStore((state) => state.recentSessions);
  const active = useAppStore((state) => state.activeSessions);
  if (!files.length) return NO_LINKED;
  return linkedSessionMap(files, recent, active).get(sessionId) ?? NO_LINKED;
}

/** Linked folders for one game. */
export function useGameLinkedFolders(gameKey: string | null): LinkedFolder[] {
  const foldersByGame = useLinkedMedia((state) => state.foldersByGame);
  if (!gameKey) return NO_FOLDERS;
  return foldersByGame[gameKey] ?? NO_FOLDERS;
}

/** Count of hidden linked-folder files for one game. */
export function useGameHiddenMediaCount(gameKey: string | null): number {
  const hiddenCountsByGame = useLinkedMedia(
    (state) => state.hiddenCountsByGame,
  );
  if (!gameKey) return 0;
  return hiddenCountsByGame[gameKey] ?? 0;
}

/** Linked clips and screenshots for one game, with matched session when any. */
export function useGameLinkedMedia(
  gameKey: string | null,
): Array<{ shot: LinkedMedia; session?: Session | ActiveSession }> {
  const files = useLinkedMedia((state) => state.files);
  const recent = useAppStore((state) => state.recentSessions);
  const active = useAppStore((state) => state.activeSessions);
  return useMemo(() => {
    if (!gameKey || !files.length) return [];
    const bySession = linkedSessionMap(files, recent, active);
    const sessionByPath = new Map<string, Session | ActiveSession>();
    for (const session of [...recent, ...active]) {
      if (resolvedCanonicalGameKey(session) !== gameKey) continue;
      for (const item of bySession.get(session.id) ?? []) {
        sessionByPath.set(normalizeMediaPathKey(item.path), session);
      }
    }
    return files
      .filter((file) => file.gameKey === gameKey)
      .map((shot) => ({
        shot,
        session: sessionByPath.get(normalizeMediaPathKey(shot.path)),
      }))
      .sort((a, b) => b.shot.takenAtMs - a.shot.takenAtMs);
  }, [files, recent, active, gameKey]);
}

/** The player's screenshots and clips, newest first. PlayCounter's own
 *  file wins when its folder has also been linked in Game Details. */
export function useGameMedia(gameKey: string | null, gameName: string) {
  const screenshots = useGameScreenshots(gameKey, gameName);
  const linked = useGameLinkedMedia(gameKey);
  return useMemo(() => {
    const items = new Map<string, GameScreenshot>();
    for (const entry of [...screenshots, ...linked]) {
      const path = normalizeMediaPathKey(entry.shot.path);
      const known = items.get(path);
      if (!known) items.set(path, entry);
      else if (!known.session && entry.session)
        items.set(path, { shot: known.shot, session: entry.session });
    }
    return [...items.values()].sort(
      (a, b) => b.shot.takenAtMs - a.shot.takenAtMs,
    );
  }, [screenshots, linked]);
}
