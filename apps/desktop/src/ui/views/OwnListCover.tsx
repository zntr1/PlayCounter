import { useCallback, useMemo, useState } from "react";
import { ownListGame, type OwnListGame } from "@playcounter/core/ownTierList";
import { usePlayerCard } from "../../account/playerCardStore";
import { useCoverLookup } from "../../pickedCovers";
import { cn } from "../cn";
import { GameCover } from "../GameCover";

/** A cover on one of the player's own lists; the game's name when there is
 *  none (a game only another PC has) or it doesn't load. */
export function OwnListCover({
  name,
  src,
  className,
}: {
  name: string;
  src: string;
  className?: string;
}) {
  const [failed, setFailed] = useState("");
  return src && failed !== src ? (
    <GameCover
      src={src}
      alt=""
      draggable={false}
      onError={() => setFailed(src)}
      className={cn("object-cover", className)}
    />
  ) : (
    <span
      data-name-tile
      className={cn(
        className,
        "grid place-items-center overflow-hidden bg-surface-hover p-1 text-center text-[10px] font-semibold leading-tight text-text [overflow-wrap:anywhere]",
      )}
    >
      {name}
    </span>
  );
}

/** The covers of games on a list: the library's, the picked one first, else
 *  the one the list keeps. `cards`: the library's games by the key they have
 *  on a list. */
export function useOwnListCovers() {
  const card = usePlayerCard((state) => state.card);
  const picked = useCoverLookup();
  const cards = useMemo(
    () =>
      new Map(
        (card?.library ?? []).map((game) => [ownListGame(game).key, game]),
      ),
    [card],
  );
  const coverOf = useCallback(
    (game: OwnListGame) => {
      const owned = cards.get(game.key);
      return (
        (owned &&
          picked(
            {
              gameId: owned.gameId,
              source: owned.source,
              ...(owned.igdbId === undefined ? {} : { igdbId: owned.igdbId }),
              gameName: owned.name,
            },
            owned.coverUrl,
          )) ||
        game.coverUrl ||
        ""
      );
    },
    [cards, picked],
  );
  return { cards, coverOf };
}
