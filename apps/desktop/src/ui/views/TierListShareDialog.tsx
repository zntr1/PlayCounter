import { toBlob } from "html-to-image";
import { Copy, Download, Share2 } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { CardGame } from "@playcounter/core/account/playerCard";
import { GAME_TIERS, type GameTier } from "@playcounter/core/personalLibrary";
import { downloadArtImage } from "../../gameArt";
import { getT } from "../../i18n";
import { Button, Input, Modal } from "../primitives";
import type { TierLabels } from "../tierListEntry";
import {
  loadPictureCovers,
  PICTURE_WIDTH,
  TierListPicture,
} from "../TierListPicture";
import { blobToDataUrl, pictureFileName } from "../pictureFile";
import { isSteamGridDbUrl, usePictureActions } from "../sharePicture";

const t = getT("tierList");
const accounts = getT("accounts");

/* "Share" on the Tier list page (docs/tier-list-plan.md, step 3): the list
   as one picture, to copy or to save. Only a picture: no link, nothing on a
   server. */

/**
 * A cover the picture can hold, as a data: URL; null when the app may not
 * download it. IGDB and the player's own files come directly, SteamGridDB
 * through PlayCounter's server; a cover only a launcher has (Steam, Xbox,
 * GOG, PlayStation) is outside what the app may load (tauri.conf.json's
 * connect-src). A cover that fails is null too: one never stops the picture.
 */
export async function pictureCover(url: string): Promise<string | null> {
  if (!url) return null;
  if (url.startsWith("data:")) return url;
  try {
    if (isSteamGridDbUrl(url))
      return await blobToDataUrl(await downloadArtImage(url));
    const address = new URL(url, window.location.href);
    const direct =
      address.hostname === "images.igdb.com" ||
      address.protocol === "asset:" ||
      address.hostname === "asset.localhost" ||
      address.origin === window.location.origin;
    if (!direct) return null;
    const response = await fetch(address.href);
    if (!response.ok) return null;
    return await blobToDataUrl(await response.blob());
  } catch {
    return null;
  }
}

export const pictureCovers = (urls: readonly string[]) =>
  loadPictureCovers(urls, pictureCover);

/** The picture is dark in both themes: the tier colours of the dark theme
 *  (styles.css). */
const TIER_COLOURS: Record<GameTier, string> = {
  S: "253 164 175",
  A: "253 186 116",
  B: "253 230 138",
  C: "190 242 100",
  D: "125 211 252",
  F: "161 161 170",
};

/** "Share your tier list": the picture, a title to change, Copy and Save. */
export function TierListShareDialog({
  rows: allRows,
  labels,
  defaultTitle,
  coverUrl,
  onClose,
}: {
  rows: Record<GameTier, CardGame[]>;
  labels?: TierLabels | null;
  defaultTitle: string;
  coverUrl: (game: CardGame) => string;
  onClose: () => void;
}) {
  // Empty tiers are left out.
  const rows = GAME_TIERS.map((tier) => ({
    tier,
    label: labels?.[tier] ?? tier,
    games: allRows[tier],
  })).filter((row) => row.label && row.games.length > 0);
  const [title, setTitle] = useState(defaultTitle);
  const [covers, setCovers] = useState<Map<string, string | null> | null>(null);
  const pictureRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const [height, setHeight] = useState(0);

  // The covers once, when the dialog opens: the list does not change under it.
  const [urls] = useState(() =>
    rows.flatMap((row) => row.games.map((game) => coverUrl(game))),
  );
  useEffect(() => {
    let current = true;
    void pictureCovers(urls).then((loaded) => {
      if (current) setCovers(loaded);
    });
    return () => {
      current = false;
    };
  }, [urls]);
  const missing = covers
    ? urls.filter((url) => covers.get(url) === null).length
    : 0;

  // The whole picture in view: it is drawn at its own size, shown smaller.
  useLayoutEffect(() => {
    const frame = frameRef.current;
    const picture = pictureRef.current;
    if (!frame || !picture || typeof ResizeObserver === "undefined") return;
    const measure = () => {
      const next = Math.min(1, frame.clientWidth / PICTURE_WIDTH);
      setScale(next);
      setHeight(picture.offsetHeight * next);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(frame);
    observer.observe(picture);
    return () => observer.disconnect();
  }, [covers]);

  async function picture() {
    const node = pictureRef.current;
    const blob = node
      ? await toBlob(node, { pixelRatio: 2, skipFonts: true })
      : null;
    // i18n-exempt: caught by the save and copy actions, which say so.
    if (!blob) throw new Error("The tier list made no picture.");
    return blob;
  }
  const { busy, save, copy } = usePictureActions(picture, () =>
    pictureFileName(title),
  );

  return (
    <Modal
      size="xl"
      anchor="top"
      labelId="tier-list-share-title"
      title={t("Share your tier list")}
      subtitle={t(
        "The list as it looks now. Send it in a chat or post it anywhere.",
      )}
      icon={Share2}
      onClose={onClose}
      footer={
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex min-w-[240px] flex-1 items-center gap-2.5 text-sm text-text-muted">
            {t("Title")}
            <Input
              value={title}
              maxLength={60}
              onChange={(event) => setTitle(event.target.value)}
              className="max-w-[340px] flex-1"
            />
          </label>
          <Button
            icon={Copy}
            loading={busy === "copy"}
            disabled={busy !== null || !covers}
            onClick={() => void copy()}
          >
            {accounts("Copy picture")}
          </Button>
          <Button
            variant="primary"
            icon={Download}
            loading={busy === "save"}
            disabled={busy !== null || !covers}
            onClick={() => void save()}
          >
            {accounts("Save as picture")}
          </Button>
        </div>
      }
    >
      <div
        ref={frameRef}
        className="overflow-hidden rounded-xl border border-border/60 bg-bg"
        style={covers ? { height } : undefined}
      >
        {covers ? (
          <div
            style={{
              transform: `scale(${scale})`,
              transformOrigin: "0 0",
              width: PICTURE_WIDTH,
            }}
          >
            <TierListPicture
              pictureRef={pictureRef}
              title={title}
              rows={rows.map((row) => ({
                id: row.tier,
                label: row.label,
                tone: TIER_COLOURS[row.tier],
                games: row.games.map((game) => ({
                  key: game.key,
                  name: game.name,
                  cover: covers.get(coverUrl(game)) ?? null,
                })),
              }))}
            />
          </div>
        ) : (
          <p className="px-6 py-16 text-center text-sm text-text-muted">
            {t("Getting the covers ready…")}
          </p>
        )}
      </div>
      {missing > 0 ? (
        <p className="mt-2 text-xs text-text-faint">
          {t(
            "{{count, number}} covers couldn't be loaded, so the picture shows their names instead.",
            { count: missing },
          )}
        </p>
      ) : null}
    </Modal>
  );
}
