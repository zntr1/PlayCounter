/* What a link to one of the player's own lists will show
   (docs/online-konten/umsetzungsplan.md, section 5). The server makes the
   link's content itself, from the list in the account (backend, shares.ts);
   this is the same choice, for the player to look at before. */

import type { ShareForm } from "@playcounter/shared";
import { LIST_FORMAT, type ListResult, type OnlineList } from "./onlineList";
import type { OwnListGame, OwnTierList } from "./ownTierList";

export type SharePreview = {
  /** Null: there is nothing to share. */
  list: OnlineList | null;
  /** Empty tiers for a template. */
  result: ListResult;
  /** The games that go along, for the server. */
  igdbIds: number[];
  /** Names of games that would be shown, but the catalog doesn't have. */
  leftOut: string[];
};

export function sharePreview(
  own: OwnTierList,
  {
    form,
    unranked,
    unknown = new Set(),
  }: {
    form: ShareForm;
    /** A result with the games that have no tier. */
    unranked: boolean;
    /** IGDB ids the server's catalog doesn't know. */
    unknown?: ReadonlySet<number>;
  },
): SharePreview {
  const placed = new Set(Object.values(own.places).flat());
  const wanted = own.games.filter(
    (game) => form === "template" || unranked || placed.has(game.key),
  );
  const inCatalog = (
    game: OwnListGame,
  ): game is OwnListGame & { igdbId: number } =>
    game.igdbId !== undefined && !unknown.has(game.igdbId);
  // By name, as the server sorts them: the order says nothing about the
  // ranking.
  const games = wanted
    .filter(inCatalog)
    .sort(
      (left, right) =>
        left.name.localeCompare(right.name, "en") || left.igdbId - right.igdbId,
    );
  const placeOf = new Map(games.map((game, place) => [game.key, place]));
  const tiers = own.tiers.map((tier) =>
    form === "template"
      ? []
      : (own.places[tier.id] ?? []).flatMap((key) => placeOf.get(key) ?? []),
  );
  const something =
    form === "template" ? games.length > 0 : tiers.some((row) => row.length);
  return {
    list: something
      ? {
          format: LIST_FORMAT,
          origin: { source: "share", id: own.id, edition: 1 },
          title: own.name,
          tiers: own.tiers,
          games: games.map(({ igdbId, name, coverUrl }) => ({
            igdbId,
            name,
            ...(coverUrl ? { coverUrl } : {}),
          })),
        }
      : null,
    result: { tiers, skipped: [] },
    igdbIds: games.map((game) => game.igdbId),
    leftOut: wanted.filter((game) => !inCatalog(game)).map((game) => game.name),
  };
}
