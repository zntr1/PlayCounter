import { useState } from "react";
import { gameTitle, type ListGame } from "@playcounter/core/onlineList";
import { cn } from "../ui/cn";

/** A cover from IGDB; the game's name when it doesn't load.
 *  `crossOrigin`: the picture to share reads the same file, and a copy the
 *  browser kept without it could not be read. */
export function ListCover({
  game,
  className,
}: {
  game: ListGame;
  className?: string;
}) {
  const [missing, setMissing] = useState(!game.coverUrl);
  return missing ? (
    <span
      data-name-tile
      className={cn(
        className,
        "grid place-items-center overflow-hidden bg-surface-hover p-1 text-center text-[10px] font-semibold leading-tight text-text [overflow-wrap:anywhere]",
      )}
    >
      {gameTitle(game)}
    </span>
  ) : (
    <img
      src={game.coverUrl}
      alt=""
      crossOrigin="anonymous"
      loading="lazy"
      decoding="async"
      draggable={false}
      onError={() => setMissing(true)}
      className={cn("object-cover", className)}
    />
  );
}
