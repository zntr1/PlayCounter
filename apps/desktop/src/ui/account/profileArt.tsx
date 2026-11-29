import type { CSSProperties } from "react";
import { usePlayerCard, type CardGame } from "../../account/playerCard";
import { profileGame, type PlayerProfile } from "../../account/profile";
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

/** A game's wide art (the banner's sources, ui/GameBanner.tsx), or its cover
 *  when it has none. */
export function useWideArt(game: CardGame | null, load = true) {
  const picked = usePickedBanner(game);
  const details = useGameDetails(load ? game?.igdbId : undefined);
  const coverOf = useCoverLookup();
  const ready = details.status === "ready" ? details.details : null;
  return {
    art: game ? heroArtwork(picked, ready) : undefined,
    cover: game ? coverOf({ ...game, gameName: game.name }, game.coverUrl) : "",
  };
}

/** The banner: the picked game's wide art at its height, or "Automatic",
 *  the picture's cover blurred. */
export function ProfileBannerArt({
  bannerGame,
  bannerY,
  picture,
  className,
}: {
  bannerGame: CardGame | null;
  bannerY: number;
  picture: string;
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
