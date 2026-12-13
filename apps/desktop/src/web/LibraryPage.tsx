import {
  ArrowUpDown,
  Check,
  ChevronDown,
  LoaderCircle,
  Search,
  SlidersHorizontal,
  Star,
  WifiOff,
} from "lucide-react";
import { useMemo, useState } from "react";
import { usePlayerCard } from "../account/playerCardStore";
import { appLocale, getT } from "../i18n";
import type { GameSummary } from "@playcounter/core/library/ownGames";
import {
  GAME_STATUSES,
  GAME_TIERS,
  gameStatusLabel,
  type GameStatus,
} from "@playcounter/core/personalLibrary";
import { useCoverLookup } from "../pickedCovers";
import { useAppStore } from "../store";
import { cn } from "../ui/cn";
import { formatDuration } from "../ui/components";
import { GameCover } from "../ui/GameCover";
import { GameStatusIcon } from "../ui/GameStatusIcon";
import { matchesShelf } from "../ui/LibraryOrganization";
import { compareMyGames } from "@playcounter/core/ui/myGamesSort";
import { Button } from "../ui/primitives";
import { useWebLibrary } from "./library";
import { Sheet, TierChip, clockTime, dayLabel } from "./parts";
import {
  SEARCH_ID,
  gameKey,
  openGame,
  setView,
  useJournalOf,
  useOwnGames,
  useView,
  type SortKey,
} from "./state";

const t = getT("web");
const myGames = getT("myGames");
const dialogs = getT("dialogs");
const accounts = getT("accounts");

function sortLabels(): Record<SortKey, string> {
  return {
    recent: myGames("Last played"),
    playtime: myGames("Most played"),
    name: myGames("Name"),
    added: myGames("Recently added"),
  };
}

/** Up to date, looking, or the copy without a connection. */
export function LibraryState() {
  const { loading, offline } = useWebLibrary();
  if (loading) {
    return (
      <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-[12.5px] text-text-faint">
        <LoaderCircle size={13} className="animate-spin" />
        {t("Looking for changes…")}
      </span>
    );
  }
  if (offline) {
    return (
      <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-[12.5px] text-text-faint">
        <WifiOff size={13} />
        {t("Offline")}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-[12.5px] text-text-faint">
      <span className="h-2 w-2 rounded-full bg-success" />
      {accounts("Up to date")}
    </span>
  );
}

/** Without a connection: from when the shown library is. */
export function OfflineNote() {
  const { offline, copyAt } = useWebLibrary();
  if (!offline || !copyAt) return null;
  const time = Date.parse(copyAt);
  return (
    <p className="mb-3 flex items-start gap-2.5 rounded-[10px] border border-border bg-surface px-3 py-2.5 text-[13px] text-text-muted">
      <WifiOff size={16} className="mt-0.5 shrink-0" />
      {t("No connection. This is your library as of {{when}}.", {
        when: `${dayLabel(time)}, ${clockTime(time)}`,
      })}
    </p>
  );
}

export function LibraryPage() {
  const games = useOwnGames();
  const journalOf = useJournalOf();
  const shelves = useAppStore((state) => state.personalShelves);
  const showDays = useAppStore((state) => state.settings.showDurationDays);
  const card = usePlayerCard((state) => state.card);
  const loaded = useWebLibrary((state) => state.loaded);
  const view = useView();
  const [query, setQuery] = useState("");
  const [sheet, setSheet] = useState<"sort" | "filter" | null>(null);

  // A shelf the player deleted on a PC falls back to All games.
  const shelf =
    view.shelf === "all" ||
    view.shelf === "favorites" ||
    shelves.some((entry) => entry.id === view.shelf)
      ? view.shelf
      : "all";

  const onShelf = (id: string) =>
    games.filter((game) => matchesShelf(game, journalOf(game), id, shelves));

  const filtered = useMemo(() => {
    const words = query.trim().toLocaleLowerCase(appLocale());
    return games
      .filter((game) => matchesShelf(game, journalOf(game), shelf, shelves))
      .filter((game) => {
        const journal = journalOf(game);
        if (view.statuses.length && !view.statuses.includes(journal.status!))
          return false;
        if (view.tiers.length && !view.tiers.includes(journal.tier!))
          return false;
        return !words || game.name.toLocaleLowerCase(appLocale()).includes(words);
      })
      .sort((left, right) => compareMyGames(left, right, view.sort));
  }, [games, journalOf, shelf, shelves, view, query]);

  if (!loaded) return <Loading />;

  const filters = view.statuses.length + view.tiers.length;
  const statusCounts = new Map<GameStatus, number>();
  for (const game of games) {
    const status = journalOf(game).status;
    if (status) statusCounts.set(status, (statusCounts.get(status) ?? 0) + 1);
  }

  return (
    <>
      <h1 className="pb-3 pt-2 text-[26px] font-bold tracking-tight md:pt-6">
        {myGames("My Games")}
      </h1>
      <div className="mb-3 flex items-center justify-between gap-2.5 text-[13.5px]">
        <span className="min-w-0 truncate text-text-muted">
          <b className="font-semibold text-text">
            {t("{{count}} games", { count: card?.games ?? games.length })}
          </b>
          {" · "}
          {t("{{duration}} played", {
            duration: formatDuration(card?.playtimeSeconds ?? 0, showDays),
          })}
        </span>
        <LibraryState />
      </div>
      <OfflineNote />
      <div className="md:flex md:items-center md:gap-2.5">
        <label className="flex h-[42px] items-center gap-2 rounded-[10px] border border-border bg-surface px-3 text-text-muted md:max-w-[420px] md:flex-1">
          <Search size={17} />
          <input
            id={SEARCH_ID}
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t("Search your games")}
            className="h-full min-w-0 flex-1 bg-transparent text-base text-text outline-none placeholder:text-text-faint"
          />
        </label>
        <div className="my-2.5 flex gap-2 md:my-0">
          <button
            type="button"
            onClick={() => setSheet("sort")}
            className="flex h-[42px] flex-1 items-center gap-2 rounded-[10px] border border-border bg-surface px-3 text-sm font-semibold md:min-w-[190px] md:flex-none"
          >
            <ArrowUpDown size={15} />
            <span className="flex-1 truncate text-left">
              {sortLabels()[view.sort]}
            </span>
            <ChevronDown size={15} />
          </button>
          <button
            type="button"
            onClick={() => setSheet("filter")}
            className="flex h-[42px] flex-1 items-center gap-2 rounded-[10px] border border-border bg-surface px-3 text-sm font-semibold md:min-w-[150px] md:flex-none"
          >
            <SlidersHorizontal size={15} />
            <span className="flex-1 text-left">{t("Filter")}</span>
            {filters ? (
              <span className="grid h-5 min-w-5 place-items-center rounded-full bg-accent px-1.5 text-[11.5px] font-bold text-accent-fg">
                {filters}
              </span>
            ) : (
              <ChevronDown size={15} />
            )}
          </button>
        </div>
      </div>
      <div className="-mx-4 mb-3.5 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none] md:mx-0 md:mt-3 md:flex-wrap md:px-0">
        <ShelfChip
          id="all"
          label={myGames("All games")}
          count={onShelf("all").length}
          current={shelf}
        />
        <ShelfChip
          id="favorites"
          label={myGames("Favorites")}
          count={onShelf("favorites").length}
          current={shelf}
          star
        />
        {shelves.map((entry) => (
          <ShelfChip
            key={entry.id}
            id={entry.id}
            label={entry.name}
            count={onShelf(entry.id).length}
            current={shelf}
          />
        ))}
      </div>
      {games.length === 0 ? (
        <p className="px-2.5 py-10 text-center text-text-muted">
          {t("Your account holds no games yet.")}
        </p>
      ) : filtered.length === 0 ? (
        <div className="px-2.5 py-10 text-center text-text-muted">
          <p>{t("No game fits.")}</p>
          <Button
            variant="ghost"
            className="mt-2"
            onClick={() => {
              setQuery("");
              setView({ shelf: "all", statuses: [], tiers: [] });
            }}
          >
            {t("Show all games")}
          </Button>
        </div>
      ) : (
        <GameGrid games={filtered} showDays={showDays} />
      )}
      {sheet === "sort" ? (
        <Sheet title={t("Sort by")} onClose={() => setSheet(null)}>
          {Object.entries(sortLabels()).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => {
                setView({ sort: key as SortKey });
                setSheet(null);
              }}
              className="flex w-full items-center gap-3 border-t border-border/50 px-1 py-3.5 text-left text-[15px] first-of-type:border-t-0"
            >
              {label}
              {view.sort === key ? (
                <Check size={18} className="ml-auto text-accent" />
              ) : null}
            </button>
          ))}
        </Sheet>
      ) : null}
      {sheet === "filter" ? (
        <Sheet title={t("Filter")} onClose={() => setSheet(null)}>
          <FilterGroup title={dialogs("Status")}>
            {(Object.keys(GAME_STATUSES) as GameStatus[])
              .filter((status) => statusCounts.has(status))
              .map((status) => (
                <FilterChip
                  key={status}
                  on={view.statuses.includes(status)}
                  onClick={() =>
                    setView({
                      statuses: toggled(view.statuses, status),
                    })
                  }
                >
                  <GameStatusIcon status={status} size={13} />
                  {gameStatusLabel(status)}
                  <span className="text-xs text-text-faint">
                    {statusCounts.get(status)}
                  </span>
                </FilterChip>
              ))}
          </FilterGroup>
          <FilterGroup title={dialogs("Tier")}>
            {GAME_TIERS.map((tier) => (
              <FilterChip
                key={tier}
                on={view.tiers.includes(tier)}
                onClick={() => setView({ tiers: toggled(view.tiers, tier) })}
              >
                <TierChip tier={tier} size="sm" />
              </FilterChip>
            ))}
          </FilterGroup>
          <div className="mt-2 flex gap-2.5">
            <Button
              className="flex-1 py-2.5"
              onClick={() => setView({ statuses: [], tiers: [] })}
            >
              {t("Clear")}
            </Button>
            <Button
              variant="primary"
              className="flex-1 py-2.5"
              onClick={() => setSheet(null)}
            >
              {t("Show {{count}} games", { count: filtered.length })}
            </Button>
          </div>
        </Sheet>
      ) : null}
    </>
  );
}

function toggled<T>(list: readonly T[], value: T) {
  return list.includes(value)
    ? list.filter((entry) => entry !== value)
    : [...list, value];
}

function ShelfChip({
  id,
  label,
  count,
  current,
  star = false,
}: {
  id: string;
  label: string;
  count: number;
  current: string;
  star?: boolean;
}) {
  const on = current === id;
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={() => setView({ shelf: id })}
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-1 text-[13px] font-semibold",
        on
          ? "border-accent/60 bg-accent/[0.14] text-accent"
          : "border-border bg-surface text-text/85",
      )}
    >
      {star ? <Star size={13} fill="currentColor" /> : null}
      {label}
      <span className="font-mono text-xs text-text-faint">{count}</span>
    </button>
  );
}

function FilterGroup({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="mb-4 mt-1.5">
      <h4 className="mb-2 text-[11px] font-bold uppercase tracking-[0.14em] text-text-muted/85">
        {title}
      </h4>
      <div className="flex flex-wrap gap-2">{children}</div>
    </div>
  );
}

function FilterChip({
  on,
  onClick,
  children,
}: {
  on: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[13px] font-semibold",
        on
          ? "border-accent/60 bg-accent/[0.14] text-accent"
          : "border-border bg-surface text-text/85",
      )}
    >
      {children}
    </button>
  );
}

/** A page of covers at a time, more as the player scrolls. */
const PAGE = 60;

function GameGrid({
  games,
  showDays,
}: {
  games: GameSummary[];
  showDays: boolean | undefined;
}) {
  const journalOf = useJournalOf();
  const coverOf = useCoverLookup();
  const [shown, setShown] = useState(PAGE);
  return (
    <>
      <div className="grid grid-cols-3 gap-x-2.5 gap-y-4 sm:grid-cols-4 md:grid-cols-[repeat(auto-fill,minmax(148px,1fr))] md:gap-x-[18px] md:gap-y-6">
        {games.slice(0, shown).map((game) => {
          const journal = journalOf(game);
          const cover = coverOf(game, game.coverUrl);
          return (
            <button
              key={gameKey(game)}
              type="button"
              onClick={() => openGame(gameKey(game))}
              className="block min-w-0 text-left active:scale-[0.97]"
            >
              <span className="relative block aspect-[3/4] overflow-hidden rounded-[10px] bg-surface-hover shadow-raised">
                {cover ? (
                  <GameCover
                    src={cover}
                    alt=""
                    large
                    loading="lazy"
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <span className="grid h-full place-items-center p-2 text-center text-xs font-semibold text-text-muted">
                    {game.name}
                  </span>
                )}
                {journal.status ? (
                  <span
                    className="absolute left-[5px] top-[5px] grid h-[22px] w-[22px] place-items-center rounded-[7px] bg-black/70 backdrop-blur"
                    title={gameStatusLabel(journal.status)}
                  >
                    <GameStatusIcon status={journal.status} size={13} />
                  </span>
                ) : null}
                {journal.tier ? (
                  <span className="absolute right-[5px] top-[5px]">
                    <TierChip tier={journal.tier} size="sm" />
                  </span>
                ) : null}
                {journal.favorite ? (
                  <span className="absolute bottom-[5px] right-[5px] grid h-5 w-5 place-items-center rounded-md bg-black/70 text-accent">
                    <Star size={11} fill="currentColor" />
                  </span>
                ) : null}
              </span>
              <span className="mt-1.5 block truncate text-[12.5px] font-semibold leading-tight text-text">
                {game.name}
              </span>
              <span className="block text-xs tabular-nums text-text-muted">
                {game.totalSeconds > 0
                  ? formatDuration(game.totalSeconds, showDays)
                  : t("Not played")}
              </span>
            </button>
          );
        })}
      </div>
      {shown < games.length ? (
        <div className="mt-5 text-center">
          <Button onClick={() => setShown((count) => count + PAGE)}>
            {t("Show more")}
          </Button>
        </div>
      ) : null}
    </>
  );
}

function Loading() {
  return (
    <div className="grid place-items-center py-24 text-text-muted">
      <LoaderCircle size={22} className="animate-spin" />
      <p className="mt-3 text-sm">{t("Loading your library…")}</p>
    </div>
  );
}
