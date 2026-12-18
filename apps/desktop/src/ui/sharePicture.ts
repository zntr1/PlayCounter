import { invoke } from "@tauri-apps/api/core";
import { useState } from "react";
import { downloadArtImage } from "../gameArt";
import { getT } from "../i18n";
import { nativeText } from "../nativeText";
import { useAppStore } from "../store";

/* A picture to share: the player card and the tier list (Phil, 2026-11-30:
   just the picture, to save or to copy; no link, nothing on a server). */

const t = getT("accounts");

/** SteamGridDB does not send CORS headers, so html-to-image's fetch() fails
 *  on a SteamGridDB banner or cover. */
export function isSteamGridDbUrl(raw: string): boolean {
  try {
    const url = new URL(raw);
    return (
      url.protocol === "https:" &&
      (url.hostname === "steamgriddb.com" ||
        url.hostname.endsWith(".steamgriddb.com"))
    );
  } catch {
    return false;
  }
}

export async function blobToDataUrl(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(
      ...bytes.subarray(offset, offset + chunkSize),
    );
  }
  const mime = blob.type || "image/png";
  return `data:${mime};base64,${btoa(binary)}`;
}

const MAX_CACHED_INLINE_ART = 16;
const inlinedArtCache = new Map<string, string>();

async function fetchInlinedArt(url: string): Promise<string> {
  const cached = inlinedArtCache.get(url);
  if (cached) return cached;
  const dataUrl = await blobToDataUrl(await downloadArtImage(url));
  if (inlinedArtCache.size >= MAX_CACHED_INLINE_ART) {
    const oldest = inlinedArtCache.keys().next().value;
    if (oldest !== undefined) inlinedArtCache.delete(oldest);
  }
  inlinedArtCache.set(url, dataUrl);
  return dataUrl;
}

/** Downloads SteamGridDB images in `node` via PlayCounter's API proxy and
 *  temporarily replaces their src with data: URLs so html-to-image embeds them
 *  without hitting SteamGridDB's missing CORS headers. */
export async function withInlinedSteamGridDbImages<T>(
  node: HTMLElement,
  run: () => Promise<T>,
): Promise<T> {
  const targets: Array<{ img: HTMLImageElement; originalSrc: string }> = [];
  const uniqueUrls = new Set<string>();
  for (const img of node.querySelectorAll<HTMLImageElement>("img[src]")) {
    const originalSrc = img.getAttribute("src");
    if (originalSrc && isSteamGridDbUrl(originalSrc)) {
      targets.push({ img, originalSrc });
      uniqueUrls.add(originalSrc);
    }
  }
  if (targets.length === 0) return run();

  const resolved = new Map<string, string>();
  await Promise.all(
    [...uniqueUrls].map(async (url) => {
      resolved.set(url, await fetchInlinedArt(url));
    }),
  );

  for (const { img, originalSrc } of targets) {
    const dataUrl = resolved.get(originalSrc);
    if (dataUrl) img.setAttribute("src", dataUrl);
  }
  try {
    return await run();
  } finally {
    for (const { img, originalSrc } of targets) {
      img.setAttribute("src", originalSrc);
    }
  }
}

/** For tests. */
export function forgetInlinedCardArt() {
  inlinedArtCache.clear();
}

/** The picture's file name: `name` without what Windows does not allow in
 *  a file name. */
export function pictureFileName(name: string) {
  const clean = name
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  // i18n-exempt: a file name, the player's name and the brand.
  return `${clean || "PlayCounter"} - PlayCounter.png`;
}

/** Save and Copy for a picture `make` draws, with their toasts. */
export function usePictureActions(
  make: () => Promise<Blob>,
  fileName: () => string,
) {
  const addToast = useAppStore((state) => state.addToast);
  const [busy, setBusy] = useState<"save" | "copy" | null>(null);
  const notMade = () =>
    addToast({
      tone: "error",
      title: t("The picture could not be made"),
      detail: t("Try again in a moment."),
    });

  async function save() {
    setBusy("save");
    try {
      let blob: Blob;
      try {
        blob = await make();
      } catch {
        notMade();
        return;
      }
      const path = await invoke<string | null>("pick_and_write_png_file", {
        defaultName: fileName(),
        filterName: "PNG",
        bytes: [...new Uint8Array(await blob.arrayBuffer())],
      });
      if (!path) return;
      addToast({ tone: "success", title: t("Picture saved"), detail: path });
    } catch (error) {
      addToast({
        tone: "error",
        title: t("The picture could not be saved"),
        detail: nativeText(
          error instanceof Error ? error.message : String(error),
        ),
      });
    } finally {
      setBusy(null);
    }
  }

  async function copy() {
    setBusy("copy");
    try {
      let blob: Blob;
      try {
        blob = await make();
      } catch {
        notMade();
        return;
      }
      await navigator.clipboard.write([
        new ClipboardItem({ "image/png": blob }),
      ]);
      addToast({
        tone: "success",
        title: t("Picture copied"),
        detail: t("Paste it into a chat or a post."),
      });
    } catch (error) {
      addToast({
        tone: "error",
        title: t("The picture could not be copied"),
        detail: error instanceof Error ? error.message : String(error),
      });
    } finally {
      setBusy(null);
    }
  }

  return { busy, save, copy };
}
