import { UserRound } from "lucide-react";
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { buildCoverWall } from "../../account/coverWall";
import type { CardGame } from "@playcounter/core/account/playerCard";
import { usePlayerCard } from "../../account/playerCardStore";
import { profileGame, type PlayerProfile } from "@playcounter/core/account/profile";
import { useAccount } from "../../account/session";
import { useGameDetails } from "../../gameDetails";
import { useCoverLookup, usePickedBanner } from "../../pickedCovers";
import { useAppStore } from "../../store";
import { cn } from "../cn";
import { heroArtwork } from "../GameBanner";
import { GameCover } from "../GameCover";

/* The profile's picture and banner (docs/profile-plan.md): picked from the
   player's own games, or "Automatic". */

export type PictureCrop = { x: number; y: number; zoom: number };

/** Today's automatic picture: the cover's upper middle. */
export const AUTOMATIC_CROP: PictureCrop = { x: 50, y: 22, zoom: 1 };

/**
 * The picture's cover filling its round frame (which is `relative`), so
 * cropStyle shows the part the crop circle showed. In a grid frame a cover
 * with `h-full` kept its own height, and the part moved (Phil, 2026-11-30).
 */
export const PICTURE_FILL = "absolute inset-0 h-full w-full object-cover";

export function cropStyle(crop: PictureCrop): CSSProperties {
  return {
    objectPosition: `${crop.x}% ${crop.y}%`,
    transform: crop.zoom === 1 ? undefined : `scale(${crop.zoom})`,
    transformOrigin: `${crop.x}% ${crop.y}%`,
  };
}

/** The picture's and banner's games and art, for a profile (the saved one,
 *  or the dialog's draft). */
export function useProfileArt(profile: PlayerProfile) {
  const card = usePlayerCard((state) => state.card);
  const remembered = useAccount((state) => state.session?.picture ?? "");
  const coverOf = useCoverLookup();
  const library = card?.library ?? [];
  const picked = profileGame(profile.picture?.game, library);
  // "Automatic": the most played game.
  const pictureGame: CardGame | null = picked ?? card?.top[0] ?? null;
  const cover = (game: CardGame) =>
    coverOf({ ...game, gameName: game.name }, game.coverUrl);
  // Until the library is built: what the profile or the last start had.
  const picture = pictureGame
    ? cover(pictureGame)
    : profile.picture?.game.coverUrl || remembered;
  const crop: PictureCrop =
    profile.picture && (picked || !card) ? profile.picture : AUTOMATIC_CROP;
  return {
    picture,
    crop,
    pictureGame,
    /** Null: "Automatic", the picture's game blurred. */
    bannerGame: profileGame(profile.banner?.game, library),
    bannerY: profile.banner?.y ?? 40,
  };
}

/** The saved profile's art. */
export function usePlayerProfileArt() {
  const profile = useAppStore((state) => state.playerProfile);
  return useProfileArt(profile);
}

/** The small round picture in the title bar and next to the account email. */
export function ProfileAvatar({
  art,
  className,
}: {
  art: ReturnType<typeof usePlayerProfileArt>;
  className: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "relative grid shrink-0 place-items-center overflow-hidden rounded-full bg-surface-hover text-text-muted",
        className,
      )}
    >
      {art.picture ? (
        <GameCover
          src={art.picture}
          alt=""
          className={PICTURE_FILL}
          style={cropStyle(art.crop)}
        />
      ) : (
        <UserRound size={18} />
      )}
    </span>
  );
}

/** A game's wide art (the banner's sources, ui/GameBanner.tsx), or its cover
 *  when it has none. */
export function useWideArt(game: CardGame | null, load = true) {
  const picked = usePickedBanner(game);
  const details = useGameDetails(load ? game?.igdbId : undefined);
  const coverOf = useCoverLookup();
  const ready = details.status === "ready" ? details.details : null;
  const art = game ? heroArtwork(picked, ready) : undefined;
  return {
    art,
    cover: game ? coverOf({ ...game, gameName: game.name }, game.coverUrl) : "",
    /** The wide art is still being looked up. */
    pending:
      Boolean(game && load && !art) &&
      (details.status === "idle" || details.status === "loading"),
  };
}

/** Every cover of the player's library, as the library shows them. */
export function useLibraryCovers(): string[] {
  const library = usePlayerCard((state) => state.card?.library);
  const coverOf = useCoverLookup();
  return useMemo(
    () =>
      (library ?? [])
        .map((game) => coverOf({ ...game, gameName: game.name }, game.coverUrl))
        .filter(Boolean),
    [library, coverOf],
  );
}

/* One wall at a time, kept while the app runs: drawing it loads about a
   hundred covers. A new library draws a new one and lets the old go. */
let wall: { key: string; url: Promise<string | null> } | null = null;

/** Tests draw each wall anew. */
export function forgetCoverWall() {
  wall = null;
}

/**
 * The wall of the player's covers as a picture (account/coverWall.ts); null
 * while it is drawn, or when none could be. `covers` null: not wanted.
 */
export function useCoverWall(covers: readonly string[] | null) {
  const key = covers ? [...new Set(covers)].sort().join("\n") : "";
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!covers || !key) {
      setUrl(null);
      return;
    }
    if (wall?.key !== key) {
      const old = wall;
      wall = { key, url: buildCoverWall(covers) };
      void old?.url.then((previous) => previous && URL.revokeObjectURL(previous));
    }
    let current = true;
    void wall.url.then((next) => current && setUrl(next));
    return () => {
      current = false;
    };
    // The key stands for the covers.
  }, [key]);
  return url;
}

/** The profile's banner picture: the picked game's wide art, else the wall
 *  of covers. Null while the wall is drawn, or when there is none. */
export function useBannerPicture(art: ReturnType<typeof useProfileArt>) {
  const covers = useLibraryCovers();
  const picked = useWideArt(art.bannerGame);
  const wallUrl = useCoverWall(art.bannerGame ? null : covers);
  // While the game's wide art is looked up, nothing rather than its cover
  // stretched wide.
  return art.bannerGame
    ? {
        url: picked.art || (picked.pending ? null : picked.cover) || null,
        y: art.bannerY,
      }
    : { url: wallUrl, y: 0 };
}

/** The banner: the picked game's wide art at its height, or "Automatic":
 *  the wall of covers when given one, else the picture's cover blurred. */
export function ProfileBannerArt({
  bannerGame,
  bannerY,
  picture,
  wall: wallUrl,
  className,
}: {
  bannerGame: CardGame | null;
  bannerY: number;
  picture: string;
  wall?: string | null;
  className?: string;
}) {
  const { art, cover } = useWideArt(bannerGame);
  const wide = art ?? cover;
  return (
    <div aria-hidden="true" className={cn("absolute inset-0", className)}>
      {bannerGame && wide ? (
        <img
          src={wide}
          alt=""
          className="h-full w-full object-cover"
          style={{ objectPosition: `50% ${bannerY}%` }}
        />
      ) : !bannerGame && wallUrl ? (
        <img src={wallUrl} alt="" className="h-full w-full object-cover" />
      ) : picture ? (
        <GameCover
          src={picture}
          alt=""
          className="absolute -inset-[20%] h-[140%] w-[140%] max-w-none object-cover opacity-55 blur-[30px]"
        />
      ) : null}
    </div>
  );
}
