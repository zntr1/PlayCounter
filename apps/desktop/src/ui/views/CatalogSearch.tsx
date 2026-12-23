import { useEffect, useState, type ReactNode } from "react";
import { isSearchableGameQuery } from "../../communityMetadataSearch";
import { getT } from "../../i18n";
import { formatLocalizedSearchPlatforms } from "../../igdbTerms";
import { searchLibraryGames } from "../../library/gameLookup";
import { useAppStore } from "../../store";
import { Switch } from "../primitives";

const t = getT("tierList");

/* The Tier list page's search looks in the catalog too: for "My ratings", a
   new list and the player's saved lists. */

export type CatalogGame = {
  gameId: number;
  igdbId?: number;
  name: string;
  coverUrl: string;
  /** Year and platforms: many games share a name. */
  about: string;
};
type Found = {
  state: "idle" | "searching" | "done" | "failed";
  games: CatalogGame[];
};
const NOTHING: Found = { state: "idle", games: [] };

export function useCatalogSearch(search: string) {
  const apiEndpoint = useAppStore((state) => state.settings.apiEndpoint);
  // Off at first: editions, packs and DLC bury the game itself.
  const [everything, setEverything] = useState(false);
  const [found, setFound] = useState<Found>(NOTHING);
  const query = search.trim();
  useEffect(() => {
    if (!isSearchableGameQuery(query)) {
      setFound(NOTHING);
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      setFound((current) => ({ ...current, state: "searching" }));
      searchLibraryGames(apiEndpoint, query, {
        signal: controller.signal,
        mainGamesAndRemastersOnly: !everything,
      }).then(
        (games) => {
          if (controller.signal.aborted) return;
          setFound({
            state: "done",
            games: games.map((game) => ({
              gameId: game.id,
              ...(game.igdbId === undefined ? {} : { igdbId: game.igdbId }),
              name: game.name,
              coverUrl: game.coverUrl,
              about: [
                game.releaseYear,
                formatLocalizedSearchPlatforms(game.platforms, 3)?.summary,
              ]
                .filter(Boolean)
                .join(" · "),
            })),
          });
        },
        () => {
          if (!controller.signal.aborted)
            setFound({ state: "failed", games: [] });
        },
      );
    }, 450);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, apiEndpoint, everything]);
  return { ...found, everything, setEverything };
}

export function CatalogResults({
  search,
  note,
  children,
}: {
  search: ReturnType<typeof useCatalogSearch>;
  note: string;
  /** The games found, one row each. */
  children: ReactNode[];
}) {
  if (search.state === "idle") return null;
  return (
    <div className="mt-2 w-full border-t border-border/70 pt-2.5">
      <h3 className="text-[13px] font-bold">{t("Found on IGDB")}</h3>
      <label className="my-1.5 flex cursor-pointer items-center gap-2 text-[13px] text-text-muted">
        <Switch
          checked={search.everything}
          onChange={(event) => search.setEverything(event.target.checked)}
        />
        {t("Show expansions and editions")}
      </label>
      <p className="mb-2 text-xs text-text-faint">{note}</p>
      <div className="grid gap-1.5">{children}</div>
      {search.state === "searching" ? (
        <p className="text-xs text-text-muted">{t("Searching IGDB…")}</p>
      ) : search.state === "failed" ? (
        <p className="text-xs text-text-muted">
          {t("Couldn't search IGDB. Try again later.")}
        </p>
      ) : children.length === 0 ? (
        <p className="text-xs text-text-muted">
          {t("No other games found on IGDB.")}
        </p>
      ) : null}
    </div>
  );
}
