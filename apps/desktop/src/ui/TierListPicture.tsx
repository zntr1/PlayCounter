import type { CSSProperties, RefObject } from "react";
import { PlayCounterWordmark } from "../brand/PlayCounterWordmark";
import { getT } from "../i18n";

const t = getT("tierList");

/* A tier list as one picture: the app's "Share" and the website's Official
   Lists draw it. It knows no store. */

export const PICTURE_WIDTH = 1200;

/** Covers loaded at once: SteamGridDB's go through our server. */
const AT_ONCE = 4;

/** Every cover once, `AT_ONCE` at a time. */
export async function loadPictureCovers(
  urls: readonly string[],
  load: (url: string) => Promise<string | null>,
) {
  const unique = [...new Set(urls)];
  const covers = new Map<string, string | null>();
  let next = 0;
  const worker = async () => {
    while (next < unique.length) {
      const url = unique[next++];
      covers.set(url, await load(url));
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(AT_ONCE, unique.length) }, worker),
  );
  return covers;
}

export type TierPictureRow = {
  id: string;
  label: string;
  /** `r g b` */
  tone: string;
  /** `cover`: a data: URL, or null for a tile with the name. */
  games: { key: string; name: string; cover: string | null }[];
};

/** The list as it will be in the picture: the tiers with games, nothing to
 *  click. */
export function TierListPicture({
  pictureRef,
  title,
  subtitle,
  rows,
  address = "playcounter.app",
  brandBase = "/brand",
}: {
  pictureRef: RefObject<HTMLDivElement | null>;
  title: string;
  subtitle?: string;
  rows: TierPictureRow[];
  /** Where the list is, for whoever sees the picture. */
  address?: string;
  /** The folder of the brand files: the website has its own. */
  brandBase?: string;
}) {
  const count = rows.reduce((sum, row) => sum + row.games.length, 0);
  const most = Math.max(...rows.map((row) => row.games.length));
  const labelWidth = rows.some((row) => row.label.length > 1) ? 196 : 112;
  const width = count > 120 ? 62 : most > 9 || count > 60 ? 88 : 102;
  const art = rows
    .flatMap((row) => row.games)
    .map((game) => game.cover)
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
        <div className="min-w-0">
          <b className="block break-words font-serif text-[52px] font-bold leading-[1.06] tracking-tight">
            {title}
          </b>
          {subtitle ? (
            <span className="mt-2.5 block break-words text-[23px] leading-snug text-[#d8d8dc]">
              {subtitle}
            </span>
          ) : null}
        </div>
        <span className="shrink-0 pb-1.5 text-[19px] text-[#acacb2]">
          {t("{{count, number}} games", { count })}
        </span>
      </div>
      <div className="relative grid gap-1.5">
        {rows.map((row) => (
          <div
            key={row.id}
            data-picture-tier={row.id}
            style={
              {
                "--t": row.tone,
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
              {row.games.map((game) =>
                game.cover ? (
                  <img
                    key={game.key}
                    src={game.cover}
                    alt=""
                    style={{ width }}
                    className="aspect-[3/4] rounded-[7px] object-cover"
                  />
                ) : (
                  // A cover that may not be downloaded: the game's name.
                  <span
                    key={game.key}
                    data-name-tile
                    style={{ width }}
                    className="grid aspect-[3/4] place-items-center overflow-hidden rounded-[7px] bg-[#2a2a2e] p-1.5 text-center text-[12px] font-semibold leading-tight text-[#d8d8dc]"
                  >
                    {game.name}
                  </span>
                ),
              )}
            </div>
          </div>
        ))}
      </div>
      <div className="relative mt-6 flex items-center justify-between text-[18px] text-[#acacb2]">
        <span className="flex items-center gap-3">
          <img
            src={`${brandBase}/playcounter-mark-small.svg`}
            alt=""
            className="h-[46px] w-[46px]"
          />
          <PlayCounterWordmark
            size={23}
            surface="dark"
            assetBase={brandBase}
            decorative
          />
        </span>
        <span className="font-mono tracking-wide">{address}</span>
      </div>
    </div>
  );
}
