import { Search } from "lucide-react";
import { useState } from "react";
import type { CardGame } from "@playcounter/core/account/playerCard";
import { gameTitle, listText } from "@playcounter/core/onlineList";
import {
  addGames,
  fitsAccount,
  ownListGame,
  type OwnListGame,
  type OwnTierList,
} from "@playcounter/core/ownTierList";
import { GAME_TIERS, type GameTier } from "@playcounter/core/personalLibrary";
import { tierRows } from "@playcounter/core/tierList";
import { appLanguage, getT } from "../../i18n";
import { officialLists } from "../../officialLists/bundledLists";
import { usePersonalLibraryState } from "../PersonalLibraryContext";
import { Button, Input, Select, Switch } from "../primitives";
import { CatalogResults, useCatalogSearch } from "./CatalogSearch";
import { OwnListCover, useOwnListCovers } from "./OwnListCover";

const t = getT("tierList");
const lists = getT("officialLists");

/* Picks games for one of the player's own lists: from the library, My
   ratings, a shelf, an Official List or the catalog. What is ticked stays
   ticked while the player looks elsewhere. */

type Pick = {
  game: OwnListGame;
  /** Its tier in My ratings. */
  tier?: GameTier;
  about?: string;
};

export function useGamePicks(list: OwnTierList) {
  const [picks, setPicks] = useState<ReadonlyMap<string, Pick>>(new Map());
  const [sameTiers, setSameTiers] = useState(true);
  const tierOf = (tier: GameTier) =>
    list.tiers.find((entry) => entry.name.toUpperCase() === tier)?.id;
  /** The list with the picked games on it. */
  const next = addGames(
    list,
    [...picks.values()].map(({ game, tier }) => {
      const same = sameTiers && tier ? tierOf(tier) : undefined;
      return same ? { game, tier: same } : { game };
    }),
  );
  return {
    list,
    picks,
    setPicks,
    sameTiers,
    setSameTiers,
    tierOf,
    next,
    fits: fitsAccount(next),
  };
}

export function GamePicker({
  picker,
  library,
}: {
  picker: ReturnType<typeof useGamePicks>;
  /** The library without its hidden games. */
  library: readonly CardGame[];
}) {
  const { list, picks, setPicks } = picker;
  const shelves = usePersonalLibraryState((state) => state.personalShelves);
  const { coverOf } = useOwnListCovers();
  const [source, setSource] = useState("all");
  const [search, setSearch] = useState("");
  const catalog = useCatalogSearch(search);

  const gamesOf = (from: string): Pick[] => {
    if (from.startsWith("official:"))
      return (
        officialLists
          .find((entry) => entry.origin.id === from.slice(9))
          ?.games.map((game) => ({
            game: ownListGame({
              ...game,
              gameId: game.igdbId,
              name: gameTitle(game),
            }),
          })) ?? []
      );
    if (from === "ratings") {
      const rated = tierRows([...library]);
      return GAME_TIERS.flatMap((tier) =>
        rated[tier].map((game) => ({ game: ownListGame(game), tier })),
      );
    }
    return library
      .filter((game) => from === "all" || game.shelfIds.includes(from.slice(6)))
      .sort(
        (left, right) =>
          right.seconds - left.seconds || left.name.localeCompare(right.name),
      )
      .map((game) => ({ game: ownListGame(game) }));
  };
  const onList = new Set(list.games.map((game) => game.key));
  const needle = search.trim().toLocaleLowerCase();
  const choices = gamesOf(source).filter(
    ({ game }) =>
      !onList.has(game.key) && game.name.toLocaleLowerCase().includes(needle),
  );
  const shown = new Set(choices.map(({ game }) => game.key));
  const found = catalog.games
    .map(
      (game): Pick => ({
        game: ownListGame({ ...game, source: "igdb" }),
        about: game.about,
      }),
    )
    .filter(({ game }) => !onList.has(game.key) && !shown.has(game.key));
  const allPicked =
    choices.length > 0 && choices.every(({ game }) => picks.has(game.key));

  const change = (games: readonly Pick[], on: boolean) => {
    const next = new Map(picks);
    for (const pick of games) {
      if (!on) next.delete(pick.game.key);
      else if (!next.has(pick.game.key)) next.set(pick.game.key, pick);
    }
    setPicks(next);
  };
  const row = (pick: Pick) => (
    <li
      key={pick.game.key}
      // A library can have a thousand rows: the ones out of view cost nothing.
      className="[contain-intrinsic-size:auto_58px] [content-visibility:auto]"
    >
      <label className="flex h-full cursor-pointer items-center gap-2.5 rounded-lg border border-border px-2.5 py-1.5 hover:bg-surface-hover has-[:checked]:border-accent/60 has-[:checked]:bg-accent-tint">
        <OwnListCover
          name=""
          src={coverOf(pick.game)}
          className="h-11 w-[33px] shrink-0 rounded"
        />
        <span className="min-w-0 flex-1 text-sm text-text">
          <span className="line-clamp-2">{pick.game.name}</span>
          {pick.tier || pick.about ? (
            <span className="block truncate text-xs text-text-muted">
              {pick.tier ? t("Tier {{tier}}", { tier: pick.tier }) : pick.about}
            </span>
          ) : null}
        </span>
        <input
          type="checkbox"
          data-controller-item="dialog-action"
          checked={picks.has(pick.game.key)}
          onChange={(event) => change([pick], event.target.checked)}
          className="h-4 w-4 shrink-0 accent-accent"
        />
      </label>
    </li>
  );
  const grid =
    "grid grid-cols-[repeat(auto-fill,minmax(min(100%,240px),1fr))] gap-1.5";

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center gap-2.5">
        <Select
          aria-label={t("Where the games come from")}
          data-controller-item="dialog-action"
          value={source}
          onChange={(event) => setSource(event.target.value)}
        >
          <option value="all">{t("All games")}</option>
          <option value="ratings">{t("My ratings")}</option>
          {shelves.length ? (
            <optgroup label={t("Shelves")}>
              {shelves.map((shelf) => (
                <option key={shelf.id} value={`shelf:${shelf.id}`}>
                  {shelf.name}
                </option>
              ))}
            </optgroup>
          ) : null}
          <optgroup label={lists("Official Lists")}>
            {officialLists.map((entry) => (
              <option
                key={entry.origin.id}
                value={`official:${entry.origin.id}`}
              >
                {listText(entry.title, appLanguage())}
              </option>
            ))}
          </optgroup>
        </Select>
        <div className="relative min-w-[160px] flex-1">
          <Search
            size={15}
            aria-hidden="true"
            className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-text-faint"
          />
          <Input
            data-autofocus
            data-controller-item="dialog-action"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={t("Find a game")}
            aria-label={t("Find a game")}
            className="w-full pl-8"
          />
        </div>
        <Button
          variant="ghost"
          data-controller-item="dialog-action"
          disabled={!choices.length}
          onClick={() => change(choices, !allPicked)}
        >
          {allPicked ? t("Select none") : t("Select all")}
        </Button>
      </div>
      {choices.some(({ tier }) => tier && picker.tierOf(tier)) ? (
        <label className="flex w-fit cursor-pointer items-center gap-2 text-[13px] text-text-muted">
          <Switch
            data-controller-item="dialog-action"
            checked={picker.sameTiers}
            onChange={(event) => picker.setSameTiers(event.target.checked)}
          />
          {t("Put them in the same tiers")}
        </label>
      ) : null}
      {/* A fixed height: the window doesn't jump while the player searches. */}
      <div
        data-controller-scroll
        className="h-[44vh] overflow-y-auto pr-1 [scrollbar-width:thin]"
      >
        {choices.length ? (
          <ul className={grid}>{choices.map(row)}</ul>
        ) : (
          <p className="py-8 text-center text-sm text-text-muted">
            {needle
              ? t("No game here matches “{{search}}”.", {
                  search: search.trim(),
                })
              : t("There are no games here that aren't on the list already.")}
          </p>
        )}
        <CatalogResults
          search={catalog}
          note={t("These games aren't added to your library.")}
        >
          {found.length
            ? [
                <ul key="found" className={grid}>
                  {found.map(row)}
                </ul>,
              ]
            : []}
        </CatalogResults>
      </div>
    </div>
  );
}
