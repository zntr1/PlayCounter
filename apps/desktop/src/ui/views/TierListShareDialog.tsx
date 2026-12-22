import { toBlob } from "html-to-image";
import { Copy, Download, Share2 } from "lucide-react";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type RefObject,
} from "react";
import type { CardGame } from "@playcounter/core/account/playerCard";
import { GAME_TIERS, type GameTier } from "@playcounter/core/personalLibrary";
import { PlayCounterWordmark } from "../../brand/PlayCounterWordmark";
import { downloadArtImage } from "../../gameArt";
import { getT } from "../../i18n";
import { Button, Input, Modal } from "../primitives";
import type { TierLabels } from "../tierListEntry";
import {
  blobToDataUrl,
  isSteamGridDbUrl,
  pictureFileName,
  usePictureActions,
} from "../sharePicture";

const t = getT("tierList");
const accounts = getT("accounts");

/* "Share" on the Tier list page (docs/tier-list-plan.md, step 3): the list
   as one picture, to copy or to save. Only a picture: no link, nothing on a
   server. */

/** Covers loaded at once: SteamGridDB's go through our server. */
const AT_ONCE = 4;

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

/** Every cover once, `AT_ONCE` at a time. */
export async function pictureCovers(urls: readonly string[]) {
  const unique = [...new Set(urls)];
  const covers = new Map<string, string | null>();
  let next = 0;
  const worker = async () => {
    while (next < unique.length) {
      const url = unique[next++];
      covers.set(url, await pictureCover(url));
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(AT_ONCE, unique.length) }, worker),
  );
  return covers;
}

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

const PICTURE_WIDTH = 1200;

export type TierPictureRow = {
  tier: GameTier;
  label: string;
  games: CardGame[];
};

/** The list as it will be in the picture: the tiers with games, nothing to
 *  click. */
function TierListPicture({
  pictureRef,
  title,
  rows,
  covers,
  coverUrl,
}: {
  pictureRef: RefObject<HTMLDivElement | null>;
  title: string;
  rows: TierPictureRow[];
  covers: Map<string, string | null>;
  coverUrl: (game: CardGame) => string;
}) {
  const count = rows.reduce((sum, row) => sum + row.games.length, 0);
  const most = Math.max(...rows.map((row) => row.games.length));
  const labelWidth = rows.some((row) => row.label.length > 1) ? 196 : 112;
  const width = count > 120 ? 62 : most > 9 || count > 60 ? 88 : 102;
  const art = rows
    .flatMap((row) => row.games)
    .map((game) => covers.get(coverUrl(game)))
    .find(Boolean);
  return (
    <div
      ref={pictureRef}
      data-tier-list-picture
      className="relative overflow-hidden bg-[#0d0d0e] px-11 pb-[30px] pt-10 text-[#ececec]"
      style={{ width: PICTURE_WIDTH }}
    >
      {art ? (
        <img
          src={art}
          alt=""
          className="absolute -inset-[60px] h-[calc(100%+120px)] w-[calc(100%+120px)] max-w-none object-cover opacity-50 blur-[34px] saturate-[1.15]"
        />
      ) : null}
      <div className="absolute inset-0 bg-[linear-gradient(180deg,rgb(13_13_14/0.35),rgb(13_13_14/0.82)_46%,rgb(13_13_14/0.94))]" />
      <div className="relative mb-6 flex items-end justify-between gap-8">
        <b className="min-w-0 break-words font-serif text-[52px] font-bold leading-[1.06] tracking-tight">
          {title}
        </b>
        <span className="shrink-0 pb-1.5 text-[19px] text-[#acacb2]">
          {t("{{count, number}} games", { count })}
        </span>
      </div>
      <div className="relative grid gap-1.5">
        {rows.map((row) => (
          <div
            key={row.tier}
            data-picture-tier={row.tier}
            style={
              {
                "--t": TIER_COLOURS[row.tier],
                gridTemplateColumns: `${labelWidth}px minmax(0,1fr)`,
              } as CSSProperties
            }
            className="grid overflow-hidden rounded-xl bg-[color-mix(in_srgb,rgb(var(--t))_15%,rgb(21_21_23/0.82))]"
          >
            <b
              dir="auto"
              className="grid place-items-center bg-[rgb(var(--t))] p-2 text-center font-extrabold leading-tight tracking-tight text-[#17171a] [overflow-wrap:anywhere]"
              style={{
                fontSize:
                  row.label.length === 1 ? 60 : row.label.length <= 6 ? 34 : 24,
              }}
            >
              {row.label}
            </b>
            <div className="flex flex-wrap gap-2 p-2.5">
              {row.games.map((game) => {
                const cover = covers.get(coverUrl(game));
                return cover ? (
                  <img
                    key={game.key}
                    src={cover}
                    alt=""
                    style={{ width }}
                    className="aspect-[3/4] rounded-[7px] object-cover"
                  />
                ) : (
                  // A cover the app may not download: the game's name.
                  <span
                    key={game.key}
                    data-name-tile
                    style={{ width }}
                    className="grid aspect-[3/4] place-items-center overflow-hidden rounded-[7px] bg-[#2a2a2e] p-1.5 text-center text-[12px] font-semibold leading-tight text-[#d8d8dc]"
                  >
                    {game.name}
                  </span>
                );
              })}
            </div>
          </div>
        ))}
      </div>
      <div className="relative mt-6 flex items-center justify-between text-[18px] text-[#acacb2]">
        <span className="flex items-center gap-3">
          <img
            src="/brand/playcounter-mark-small.svg"
            alt=""
            className="h-[46px] w-[46px]"
          />
          <PlayCounterWordmark size={23} surface="dark" decorative />
        </span>
        <span className="font-mono tracking-wide">playcounter.app</span>
      </div>
    </div>
  );
}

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
              rows={rows}
              covers={covers}
              coverUrl={coverUrl}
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
