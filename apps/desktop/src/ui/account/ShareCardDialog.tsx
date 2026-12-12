import { invoke } from "@tauri-apps/api/core";
import { toBlob } from "html-to-image";
import { Award, Copy, Download, Share2, UserRound } from "lucide-react";
import { useRef, useState, type RefObject } from "react";
import { PlayCounterWordmark } from "../../brand/PlayCounterWordmark";
import { usePlayerCard } from "../../account/playerCardStore";
import { profileTitle } from "../../account/profileBadges";
import { useAccount } from "../../account/session";
import { downloadArtImage } from "../../gameArt";
import { appLocale, getT } from "../../i18n";
import { nativeText } from "../../nativeText";
import { useAppStore } from "../../store";
import { formatDuration } from "../components";
import { Button, Modal } from "../primitives";
import { BadgeChip, titleText, useProfileBadges } from "./PlayerCard";
import { pictureColorStyle, usePictureColor } from "./pictureColor";
import {
  cropStyle,
  PICTURE_FILL,
  useBannerPicture,
  usePlayerProfileArt,
} from "./profileArt";

const t = getT("accounts");

/** Badges on the card; the rest as "+N". */
const BADGES_SHOWN = 5;
const MAX_CACHED_INLINE_ART = 16;
const inlinedArtCache = new Map<string, string>();

/** SteamGridDB does not send CORS headers, so html-to-image's fetch() fails
 *  when exporting a card with a SteamGridDB banner or cover. */
function isSteamGridDbUrl(raw: string): boolean {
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

async function blobToDataUrl(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  const mime = blob.type || "image/png";
  return `data:${mime};base64,${btoa(binary)}`;
}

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

/** Downloads SteamGridDB images on the card via PlayCounter's API proxy and
 *  temporarily replaces their src with data: URLs so html-to-image embeds them
 *  without hitting SteamGridDB's missing CORS headers. */
async function withInlinedSteamGridDbImages<T>(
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

const number = (value: number) => value.toLocaleString(appLocale());

/** The picture's file name: the player's name without what Windows does
 *  not allow in a file name. */
export function pictureFileName(name: string) {
  const clean = name
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  // i18n-exempt: a file name, the player's name and the brand.
  return `${clean || "PlayCounter"} - PlayCounter.png`;
}

/**
 * The player card as a picture (docs/profile-redesign-mockups.html, the card
 * of B): what the picture will show, with nothing to click on it and nothing
 * that changes while it is looked at.
 */
function PlayerCardPicture({
  cardRef,
}: {
  cardRef: RefObject<HTMLDivElement | null>;
}) {
  const card = usePlayerCard((state) => state.card);
  const session = useAccount((state) => state.session);
  const milestones = useAppStore((state) => state.awardedMilestones.length);
  const showDays = useAppStore((state) => state.settings.showDurationDays);
  const art = usePlayerProfileArt();
  const color = usePictureColor(art.picture || undefined);
  const badges = useProfileBadges();
  const banner = useBannerPicture(art);
  const name = session?.displayName ?? t("Player");
  const title = profileTitle(session?.title, badges);
  const since = session?.since
    ? new Intl.DateTimeFormat(appLocale(), {
        month: "long",
        year: "numeric",
      }).format(new Date(session.since))
    : null;
  const rest = badges.length - BADGES_SHOWN;
  const small = (value: string, label: string) => (
    <div className="border-l border-border/70 pl-4 first:border-l-0 first:pl-0">
      <b className="block text-[19px] font-bold leading-snug tracking-tight text-text">
        {value}
      </b>
      <span className="text-[12.5px] text-text-muted">{label}</span>
    </div>
  );

  return (
    <div
      ref={cardRef}
      data-player-card-picture
      style={pictureColorStyle(color)}
      className="profile-color relative w-[384px] shrink-0 overflow-hidden rounded-2xl border border-[rgb(var(--pa)/0.3)] bg-surface text-left shadow-[0_1px_2px_rgb(0_0_0/0.4),0_34px_70px_-34px_rgb(var(--pa)/0.3)]"
    >
      <div className="relative h-[212px] overflow-hidden bg-bg">
        {banner.url ? (
          <img
            src={banner.url}
            alt=""
            className="h-full w-full object-cover"
            style={{ objectPosition: `60% ${banner.y}%` }}
          />
        ) : art.picture ? (
          <img
            src={art.picture}
            alt=""
            className="absolute -inset-[20%] h-[140%] w-[140%] max-w-none object-cover opacity-55 blur-[30px]"
          />
        ) : null}
        <div className="absolute inset-0 bg-gradient-to-b from-surface/10 via-transparent via-35% to-surface" />
      </div>
      <div className="relative -mt-[60px] px-6">
        <span className="relative grid h-[108px] w-[108px] place-items-center overflow-hidden rounded-full bg-surface-hover text-text-muted shadow-[0_0_0_4px_rgb(var(--color-surface)),0_0_0_6px_rgb(var(--pa)/0.85),0_12px_32px_rgb(0_0_0/0.5)]">
          {art.picture ? (
            <img
              src={art.picture}
              alt=""
              className={PICTURE_FILL}
              style={cropStyle(art.crop)}
            />
          ) : (
            <UserRound size={40} />
          )}
        </span>
        <div className="mt-3.5 truncate font-serif text-[32px] font-bold leading-[1.12] tracking-tight text-text">
          {name}
        </div>
        {title ? (
          <div className="mt-0.5 flex items-center gap-1.5 text-[13.5px] font-semibold text-[rgb(var(--pa))]">
            <Award size={15} />
            {titleText(title)}
          </div>
        ) : null}
        {since ? (
          <div className="mt-0.5 text-sm text-text-muted">
            {t("With PlayCounter since {{date}}", { date: since })}
          </div>
        ) : null}
        {badges.length ? (
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            {badges.slice(0, BADGES_SHOWN).map((badge) => (
              <BadgeChip key={badge.id} badge={badge} />
            ))}
            {rest > 0 ? (
              <span className="rounded-full border border-border bg-bg/50 px-2.5 py-0.5 text-xs font-semibold text-text-muted">
                +{rest}
              </span>
            ) : null}
          </div>
        ) : null}
      </div>
      <div className="mx-6 mt-5 border-t border-border/70 pt-[18px]">
        <div className="flex items-baseline gap-2">
          <b className="text-[38px] font-extrabold leading-none tracking-tight text-text">
            {formatDuration(card?.playtimeSeconds ?? 0, showDays)}
          </b>
          <span className="text-text-muted">{t("played")}</span>
        </div>
        <div className="mt-4 grid grid-cols-3">
          {small(number(card?.games ?? 0), t("games"))}
          {small(number(card?.finished ?? 0), t("finished"))}
          {small(number(milestones), t("milestones"))}
        </div>
      </div>
      <div className="mt-5 flex items-center justify-between gap-3 border-t border-border/70 bg-bg/40 px-6 py-3">
        <span className="flex items-center gap-2">
          <img
            src="/brand/playcounter-mark-small.svg"
            alt=""
            className="h-6 w-6"
          />
          <PlayCounterWordmark size={17} decorative />
        </span>
        <span className="font-mono text-xs tracking-wide text-text-muted">
          playcounter.app
        </span>
      </div>
    </div>
  );
}

/**
 * "Share your player card": the card as a picture, to save or to copy
 * (Phil, 2026-11-30: just the picture, no link, nothing on a server).
 */
export function ShareCardDialog({ onClose }: { onClose: () => void }) {
  const name = useAccount((state) => state.session?.displayName) ?? t("Player");
  const addToast = useAppStore((state) => state.addToast);
  const art = usePlayerProfileArt();
  const color = usePictureColor(art.picture || undefined);
  const cardRef = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState<"save" | "copy" | null>(null);

  /** The card drawn twice as big as it shows, for sharp pictures. */
  async function picture() {
    const node = cardRef.current;
    const blob = node
      ? await withInlinedSteamGridDbImages(node, () =>
          toBlob(node, { pixelRatio: 2, skipFonts: true }),
        )
      : null;
    // i18n-exempt: caught below; the toast says what happened.
    if (!blob) throw new Error("The card made no picture.");
    return blob;
  }
  const notMade = () =>
    addToast({
      tone: "error",
      title: t("The picture could not be made"),
      detail: t("Try again in a moment."),
    });

  async function savePicture() {
    setBusy("save");
    try {
      let blob: Blob;
      try {
        blob = await picture();
      } catch {
        notMade();
        return;
      }
      const path = await invoke<string | null>("pick_and_write_png_file", {
        defaultName: pictureFileName(name),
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

  async function copyPicture() {
    setBusy("copy");
    try {
      let blob: Blob;
      try {
        blob = await picture();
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

  return (
    <Modal
      size="lg"
      anchor="top"
      labelId="share-card-title"
      title={t("Share your player card")}
      subtitle={t(
        "The card as it looks now. Send it in a chat or post it anywhere.",
      )}
      icon={Share2}
      onClose={onClose}
      footer={
        <div className="flex flex-wrap justify-end gap-2">
          <Button
            icon={Copy}
            loading={busy === "copy"}
            disabled={busy !== null}
            onClick={() => void copyPicture()}
          >
            {t("Copy picture")}
          </Button>
          <Button
            variant="primary"
            icon={Download}
            loading={busy === "save"}
            disabled={busy !== null}
            onClick={() => void savePicture()}
          >
            {t("Save as picture")}
          </Button>
        </div>
      }
    >
      <div
        style={pictureColorStyle(color)}
        className="profile-color grid justify-items-center rounded-xl border border-border/60 bg-bg bg-[radial-gradient(120%_70%_at_50%_0%,rgb(var(--pa)/0.13),transparent_62%)] p-6"
      >
        <PlayerCardPicture cardRef={cardRef} />
      </div>
    </Modal>
  );
}
