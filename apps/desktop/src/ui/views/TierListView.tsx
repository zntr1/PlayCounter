import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type RefObject,
} from "react";
import { Clock3, Info, Pin, Search, X } from "lucide-react";
import type { CardGame } from "@playcounter/core/account/playerCard";
import type { ListResult, OnlineList } from "@playcounter/core/onlineList";
import { DEFAULT_TIERS, sameList } from "@playcounter/core/ownTierList";
import { GAME_TIERS, type GameTier } from "@playcounter/core/personalLibrary";
import {
  neverPlayedUnranked,
  placement,
  tierRows,
  unrankedGames,
  type UnrankedSort,
} from "@playcounter/core/tierList";
import { usePlayerCard } from "../../account/playerCardStore";
import { appLocale, getT } from "../../i18n";
import { toneOf as fixedTone } from "../../officialLists/tones";
import { useCoverLookup } from "../../pickedCovers";
import {
  personalGameIdentity,
  setViewLeaveGuard,
  useAppStore,
  type GameIdentityRef,
  type ViewId,
} from "../../store";
import { cn } from "../cn";
import {
  ContextMenu,
  ContextMenuHeading,
  ContextMenuItem,
  ContextMenuSeparator,
  hasOpenContextMenu,
} from "../ContextMenu";
import { GameCover } from "../GameCover";
import { TierRows, useTierBoard, type BoardPlace } from "../TierBoard";
import { GameTierMenuItems, tierMenuLabel } from "../GameJournalActions";
import { openGameDetails } from "../openGameDetails";
import {
  useLibraryExeCache,
  usePersonalLibraryState,
} from "../PersonalLibraryContext";
import { Button, Input, Modal } from "../primitives";
import { useHiddenGameKeys } from "../useHiddenGameKeys";
import { CatalogResults, useCatalogSearch } from "./CatalogSearch";
import { ListHeader, QuietMenu, type MenuItems } from "./ListHeader";
import { ListSwitcher } from "./ListSwitcher";
import { NewListDialog } from "./NewListDialog";
import { OfficialListsPane } from "./OfficialListsPane";
import { OwnListPane } from "./OwnListPane";
import { PasteLinkDialog } from "./PasteLinkDialog";
import { MyLinksDialog } from "./ShareLinks";
import { TierListShareDialog } from "./TierListShareDialog";
import {
  useTemporaryTierGames,
  useTierListEntry,
  type TemporaryTierGame,
} from "../tierListEntry";

const t = getT("tierList");
const lists = getT("officialLists");

/* The Tier list page (docs/tier-list-plan.md): the tiers as rows of
   covers, the unranked games on the right. A drop, a key or the menu sets the
   tier; inside a tier the player's order is the journal's tierPos. */

const ref = (game: CardGame): GameIdentityRef => ({
  gameId: game.gameId,
  source: game.source,
  ...(game.igdbId === undefined ? {} : { igdbId: game.igdbId }),
  gameName: game.name,
});

const toneOf = (tier: GameTier) => `var(--color-tier-${tier.toLowerCase()})`;

const sortName = (sort: UnrankedSort) =>
  sort === "played"
    ? t("Most played")
    : sort === "recent"
      ? t("Last played")
      : t("Name");

const number = (value: number) => value.toLocaleString(appLocale());

/* Games from the catalog, only for this list (Phil, 2026-12-15): never
   saved, gone when the page is left. "list:" ones are on the page, "catalog:"
   ones are search results not put on it yet. */
const isTemporary = (game: CardGame) => game.key.startsWith("list:");
const isCatalog = (game: CardGame) => game.key.startsWith("catalog:");
const asCard = (
  game: Omit<TemporaryTierGame, "key"> & { key: string },
): CardGame => ({
  key: game.key,
  gameId: game.gameId,
  source: "igdb",
  ...(game.igdbId === undefined ? {} : { igdbId: game.igdbId }),
  name: game.name,
  coverUrl: game.coverUrl,
  seconds: 0,
  sessions: 0,
  ...(game.tier ? { tier: game.tier } : {}),
  ...(game.tierPos === undefined ? {} : { tierPos: game.tierPos }),
  status: null,
  favorite: false,
  shelfIds: [],
  imports: [],
});
const patchTemporary = (
  patches: Map<string, Partial<TemporaryTierGame>>,
  added?: TemporaryTierGame,
) =>
  useTemporaryTierGames.setState((state) => ({
    games: [
      ...state.games.filter((game) => game.key !== added?.key),
      ...(added ? [added] : []),
    ].map((game) => {
      const patch = patches.get(game.key);
      if (!patch) return game;
      const next = { ...game, ...patch };
      if (patch.tier === undefined && "tier" in patch) delete next.tier;
      if (patch.tierPos === undefined && "tierPos" in patch)
        delete next.tierPos;
      return next;
    }),
  }));

/** The page ends at the window's bottom. Measured, not `100vh`: the content
 *  area is zoomed (ERRORS.md, 2026-11-11). */
function usePageHeight(rootRef: RefObject<HTMLElement | null>) {
  const [height, setHeight] = useState<number | null>(null);
  useLayoutEffect(() => {
    const root = rootRef.current;
    const content = root?.closest<HTMLElement>("[data-controller-content]");
    if (!root || !content || typeof ResizeObserver === "undefined") return;
    const measure = () => {
      const area = content.getBoundingClientRect();
      const zoom = area.height / content.offsetHeight || 1;
      const top =
        (root.getBoundingClientRect().top - area.top) / zoom +
        content.scrollTop;
      const padding = parseFloat(getComputedStyle(content).paddingBottom) || 0;
      setHeight(
        Math.max(360, Math.floor(content.clientHeight - padding - top)),
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(content);
    return () => observer.disconnect();
  }, [rootRef]);
  return height;
}

export function TierListView() {
  const card = usePlayerCard((state) => state.card);
  const shelves = usePersonalLibraryState((s) => s.personalShelves);
  const setGameTier = usePersonalLibraryState((s) => s.setGameTier);
  const gameMetadata = usePersonalLibraryState((s) => s.gameMetadata);
  const libraryImports = usePersonalLibraryState((s) => s.libraryImports);
  const exeCache = useLibraryExeCache();
  const hidden = useHiddenGameKeys("all");
  const coverOf = useCoverLookup();
  const tierLists = useAppStore((state) => state.tierLists);
  const saveFailed = useAppStore((state) => state.saveFailed);
  const temporary = useTemporaryTierGames((state) => state.games);
  const borrowed = useTemporaryTierGames((state) => state.borrowed);
  const entryTier = useTierListEntry((state) => state.tier);

  const [shelf, setShelf] = useState("all");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<UnrankedSort>("played");
  const [neverPlayed, setNeverPlayed] = useState(false);
  const [leaving, setLeaving] = useState<{
    view: ViewId;
    then?: () => void;
  } | null>(null);
  const [sharing, setSharing] = useState(false);
  // One of the website's Official Lists. My ratings stay behind it, with the
  // games added for now.
  const [official, setOfficial] = useState<{
    list: OnlineList;
    shared: ListResult | null;
  } | null>(null);
  // One of the player's saved lists; the same goes for it.
  const [ownId, setOwnId] = useState<string | null>(null);
  const own = tierLists.find((list) => list.id === ownId) ?? null;
  const elsewhere = !!official || !!own;
  const [creating, setCreating] = useState(false);
  const [linkDialog, setLinkDialog] = useState<"paste" | "mine" | null>(null);
  const show = (next: {
    own?: string | null;
    official?: { list: OnlineList; shared: ListResult | null };
  }) => {
    setOwnId(next.own ?? null);
    setOfficial(next.official ?? null);
  };
  // Another PC changed the open list too: this PC's version, the one the
  // player works on, is a list of its own now, and stays on screen. A copy
  // of another PC's version changes nothing here.
  const listsBefore = useRef(tierLists);
  useEffect(() => {
    const before = new Map(listsBefore.current.map((list) => [list.id, list]));
    listsBefore.current = tierLists;
    const open = ownId ? before.get(ownId) : undefined;
    const copy =
      open &&
      tierLists.find(
        (list) =>
          list.copyOf === open.id &&
          !before.has(list.id) &&
          sameList({ ...list, id: open.id, copyOf: open.copyOf }, open),
      );
    if (copy) setOwnId(copy.id);
  }, [tierLists, ownId]);
  const [menu, setMenu] = useState<{
    game: CardGame;
    position: { x: number; y: number };
  } | null>(null);

  // Leaving the page forgets how it was opened.
  useEffect(
    () => () => useTierListEntry.setState({ fromProfile: false, tier: null }),
    [],
  );

  const identity = useMemo(
    () => personalGameIdentity({ gameMetadata, exeCache, libraryImports }),
    [gameMetadata, exeCache, libraryImports],
  );
  // Games a shelf hides from All games are not on this page, so they never
  // end up in a shared picture.
  const games = useMemo(
    () =>
      (card?.library ?? []).filter((game) => !hidden.has(identity(ref(game)))),
    [card, hidden, identity],
  );
  const temporaryCards = useMemo(() => temporary.map(asCard), [temporary]);
  const library = useMemo(
    () =>
      shelf === "all"
        ? games
        : games.filter((game) => game.shelfIds.includes(shelf)),
    [games, shelf],
  );
  // Library games the shelf leaves out, put on this list for now.
  const borrowedCards = useMemo(
    () =>
      shelf === "all"
        ? []
        : games.filter(
            (game) =>
              borrowed.includes(game.key) && !game.shelfIds.includes(shelf),
          ),
    [games, borrowed, shelf],
  );
  // The games added for this list are on it whatever shelf is picked.
  const shown = useMemo(
    () => [...library, ...borrowedCards, ...temporaryCards],
    [library, borrowedCards, temporaryCards],
  );
  const rows = useMemo(() => tierRows(shown), [shown]);
  // Every game of a tier, the ones the picked shelf leaves out included: a
  // drop leaves those where they are.
  const fullRows = useMemo(
    () => tierRows([...(card?.library ?? []), ...temporaryCards]),
    [card, temporaryCards],
  );
  const pool = useMemo(
    () => [
      ...temporaryCards.filter((game) => !game.tier),
      ...borrowedCards.filter((game) => !game.tier),
      ...unrankedGames(library, sort, search, neverPlayed),
    ],
    [temporaryCards, borrowedCards, library, sort, search, neverPlayed],
  );
  const never = neverPlayedUnranked(library);
  const ranked = shown.filter((game) => game.tier).length;
  const shelfName =
    shelf === "all"
      ? null
      : (shelves.find((entry) => entry.id === shelf)?.name ?? null);
  const isBorrowed = (game: CardGame) =>
    borrowedCards.some((entry) => entry.key === game.key);
  // The search also finds the library games the picked shelf leaves out
  // (with All games every one is on the page already).
  const libraryResults = useMemo(() => {
    const needle = search.trim().toLocaleLowerCase();
    if (shelf === "all" || !needle) return [];
    return games
      .filter(
        (game) =>
          !game.shelfIds.includes(shelf) &&
          !borrowed.includes(game.key) &&
          game.name.toLocaleLowerCase().includes(needle),
      )
      .sort(
        (left, right) =>
          right.seconds - left.seconds || left.name.localeCompare(right.name),
      );
  }, [games, shelf, search, borrowed]);
  const isLibraryResult = (game: CardGame) =>
    libraryResults.some((entry) => entry.key === game.key);
  /** A library game from the search onto this list; the shelf stays. */
  const borrow = (game: CardGame) =>
    useTemporaryTierGames.setState((state) =>
      state.borrowed.includes(game.key)
        ? state
        : { borrowed: [...state.borrowed, game.key] },
    );

  // The search also looks in the catalog: games not in the library can be
  // put on this list for once.
  const catalog = useCatalogSearch(search);
  const found = useMemo(
    () =>
      catalog.games.map(({ about, ...game }) => ({
        card: asCard({ ...game, key: `catalog:${game.igdbId ?? game.gameId}` }),
        about,
      })),
    [catalog.games],
  );
  // Not the games the library or this list has already.
  const known = useMemo(() => {
    const ids = new Set<string>();
    for (const game of [...(card?.library ?? []), ...temporaryCards]) {
      ids.add(`id:${game.gameId}`);
      if (game.igdbId !== undefined) ids.add(`igdb:${game.igdbId}`);
    }
    return ids;
  }, [card, temporaryCards]);
  const catalogGames = found
    .map(({ card }) => card)
    .filter(
      (game) =>
        !known.has(`id:${game.gameId}`) &&
        (game.igdbId === undefined || !known.has(`igdb:${game.igdbId}`)),
    );

  // Leaving with games added for this list asks first: they aren't saved. So
  // does a saved list the PC could not store.
  const listNotStored = saveFailed && tierLists.length > 0;
  const asksFirst = temporary.length > 0 || listNotStored;
  useEffect(() => {
    if (!asksFirst) return;
    setViewLeaveGuard((view) => {
      setLeaving({ view });
      return true;
    });
    return () => setViewLeaveGuard(null);
  }, [asksFirst]);
  // Taken down while another page shows (a guide moved on): they go too.
  useEffect(
    () => () => {
      if (useAppStore.getState().activeView !== "tierList")
        useTemporaryTierGames.setState(useTemporaryTierGames.getInitialState());
    },
    [],
  );
  const leave = () => {
    const to = leaving;
    setLeaving(null);
    setViewLeaveGuard(null);
    useTemporaryTierGames.setState(useTemporaryTierGames.getInitialState());
    if (!to) return;
    to.then?.();
    useAppStore.getState().setActiveView(to.view);
  };

  /** A catalog game put on the list: kept on the page from now on. */
  const addToList = (game: CardGame, tier?: GameTier): CardGame => {
    const added: TemporaryTierGame = {
      key: `list:${game.igdbId ?? game.gameId}`,
      gameId: game.gameId,
      ...(game.igdbId === undefined ? {} : { igdbId: game.igdbId }),
      name: game.name,
      coverUrl: game.coverUrl,
      ...(tier ? { tier } : {}),
    };
    patchTemporary(new Map(), added);
    return asCard(added);
  };

  /** The tier from a key or the menu; a new tier puts the game at its end. */
  const setTier = (game: CardGame, tier: GameTier | null) => {
    if (isCatalog(game)) {
      addToList(game, tier ?? undefined);
      return;
    }
    if (!isTemporary(game)) {
      if (isLibraryResult(game)) borrow(game);
      setGameTier(ref(game), tier);
      return;
    }
    if (game.tier === tier) return;
    patchTemporary(
      new Map([[game.key, { tier: tier ?? undefined, tierPos: undefined }]]),
    );
  };

  /** `game` into `tier` right before `before` (null: at the end). The
   *  library's games get their places saved, the list's only kept here. */
  const place = (game: CardGame, tier: GameTier, before: CardGame | null) => {
    const moved = isCatalog(game) ? addToList(game) : game;
    const row = fullRows[tier];
    const writes = placement(
      row.map((entry) => ({ key: entry.key, tierPos: entry.tierPos })),
      moved.key,
      before?.key ?? null,
    );
    const saved: { game: GameIdentityRef; tierPos: number }[] = [];
    const kept = new Map<string, Partial<TemporaryTierGame>>();
    const seen = new Set<string>();
    for (const entry of [moved, ...row]) {
      const tierPos = writes.get(entry.key);
      if (tierPos === undefined || seen.has(entry.key)) continue;
      seen.add(entry.key);
      if (isTemporary(entry))
        kept.set(
          entry.key,
          entry.key === moved.key ? { tier, tierPos } : { tierPos },
        );
      else saved.push({ game: ref(entry), tierPos });
    }
    if (kept.size) patchTemporary(kept);
    if (saved.length)
      useAppStore
        .getState()
        .setTierPlaces(tier, isTemporary(moved) ? null : ref(moved), saved);
  };

  const openDetails = (game: CardGame) => {
    if (isTemporary(game)) return;
    if (isCatalog(game)) {
      addToList(game);
      return;
    }
    if (isLibraryResult(game)) {
      borrow(game);
      return;
    }
    showDetails(game);
  };
  const showDetails = (game: CardGame) => {
    if (asksFirst) {
      setLeaving({ view: "games", then: () => openGameDetails(game) });
      return;
    }
    openGameDetails(game);
    useAppStore.getState().setActiveView("games");
  };

  /** The drop: the moved game lands before the game now at its place. */
  const drop = (
    game: CardGame,
    to: BoardPlace<GameTier>,
    from: GameTier | null,
    fromIndex: number,
  ) => {
    if (isLibraryResult(game)) borrow(game);
    if (to.tier === null) {
      if (isCatalog(game)) addToList(game);
      else if (from !== null) setTier(game, null);
      return;
    }
    if (to.tier === from && to.index === fromIndex) return;
    const rest = rows[to.tier].filter((entry) => entry.key !== game.key);
    place(game, to.tier, rest[to.index] ?? null);
  };

  const board = useTierBoard<GameTier, CardGame>({
    tiers: GAME_TIERS.map((tier) => ({
      id: tier,
      name: tier,
      tone: toneOf(tier),
    })),
    rows,
    pool,
    others: [...shown, ...catalogGames, ...libraryResults],
    labelWidth: 84,
    // S A B C D F; Delete clears.
    tierOfKey: (key) => {
      if (key === "Delete") return null;
      const letter = key.toUpperCase() as GameTier;
      return GAME_TIERS.includes(letter) ? letter : undefined;
    },
    keysOff: () => elsewhere || !!menu || hasOpenContextMenu(),
    describe: (game) => ({
      title: isTemporary(game)
        ? t("{{game}}: only on this list, not saved", { game: game.name })
        : isCatalog(game)
          ? t("{{game}}: click or drag to put it on this list", {
              game: game.name,
            })
          : isBorrowed(game)
            ? t(
                "{{game}}: not on {{shelf}}, on this list until you leave this page",
                { game: game.name, shelf: shelfName },
              )
            : isLibraryResult(game)
              ? t("{{game}}: click or drag to put it on this list", {
                  game: game.name,
                })
              : game.name,
      label: isCatalog(game)
        ? t("{{game}}, from IGDB", { game: game.name })
        : isTemporary(game)
          ? game.tier
            ? t("{{game}}, tier {{tier}}, only on this list", {
                game: game.name,
                tier: game.tier,
              })
            : t("{{game}}, unranked, only on this list", {
                game: game.name,
              })
          : game.tier
            ? t("{{game}}, tier {{tier}}", {
                game: game.name,
                tier: game.tier,
              })
            : t("{{game}}, unranked", { game: game.name }),
      badge: isTemporary(game) ? (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute right-1 top-1 grid h-5 w-5 place-items-center rounded-full bg-black/70 text-white shadow"
        >
          <Clock3 size={12} />
        </span>
      ) : isBorrowed(game) ? (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute right-1 top-1 grid h-5 w-5 place-items-center rounded-full bg-black/70 text-white shadow"
        >
          <Pin size={12} />
        </span>
      ) : null,
      text: (
        <span className="pointer-events-none min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold text-text">
            {game.name}
          </span>
          <span className="block truncate text-xs text-text-muted">
            {isCatalog(game)
              ? found.find((entry) => entry.card.key === game.key)?.about
              : game.tier
                ? t("Tier {{tier}}", { tier: game.tier })
                : t("Unranked")}
          </span>
        </span>
      ),
    }),
    picture: (game, className) => (
      <GameCover
        src={coverOf(ref(game), game.coverUrl)}
        alt=""
        draggable={false}
        className={className}
      />
    ),
    onOpen: openDetails,
    onTier: setTier,
    onDrop: drop,
    onMenu: (game, position) => setMenu({ game, position }),
    removal: (game) =>
      game.tier
        ? {
            label: lists("Back to Unranked"),
            run: () => setTier(game, null),
          }
        : null,
  });
  const { rootRef, boardRef, target, rowOf, coverButton } = board;
  const height = usePageHeight(rootRef);

  // From the Profile: the tier that was clicked, in view and lit up.
  useEffect(() => {
    if (!entryTier) return;
    const row = boardRef.current?.querySelector<HTMLElement>(
      `[data-tier-row="${entryTier}"]`,
    );
    if (!row) return;
    row.scrollIntoView({ block: "nearest" });
    row.animate?.(
      [
        { boxShadow: "inset 0 0 0 3px rgb(var(--t))" },
        { boxShadow: "inset 0 0 0 3px rgb(var(--t))", offset: 0.35 },
        { boxShadow: "inset 0 0 0 3px rgb(var(--t) / 0)" },
      ],
      { duration: 1600, easing: "ease-out" },
    );
    useTierListEntry.setState({ tier: null });
  }, [entryTier]);

  const switcher: MenuItems = (close) => {
    const then =
      <T extends unknown[]>(act: (...args: T) => void) =>
      (...args: T) => {
        close();
        act(...args);
      };
    return (
      <ListSwitcher
        ownId={own?.id ?? null}
        officialId={official?.list.origin.id ?? null}
        ratings={games.length}
        onRatings={then(() => show({}))}
        onOwn={then((id) => show({ own: id }))}
        onOfficial={then((list) => show({ official: { list, shared: null } }))}
        onNew={then(() => setCreating(true))}
        onPaste={then(() => setLinkDialog("paste"))}
        onLinks={then(() => setLinkDialog("mine"))}
      />
    );
  };

  return (
    <div
      ref={rootRef}
      data-tour="tier-list"
      className={cn(
        "grid grid-cols-[minmax(0,1fr)] gap-3",
        // The other lists bring their own header.
        elsewhere
          ? "grid-rows-[minmax(0,1fr)]"
          : "grid-rows-[auto_minmax(0,1fr)]",
      )}
      style={height ? { height } : undefined}
    >
      {elsewhere ? null : (
        <ListHeader
          title={t("My ratings")}
          lists={switcher}
          facts={[
            <span key="ranked">
              {t("{{ranked}} of {{count, number}} ranked", {
                ranked: number(ranked),
                count: shown.length,
              })}
            </span>,
            <QuietMenu
              key="shelf"
              label={t("Games to show")}
              text={
                shelfName
                  ? t("Shelf: {{shelf}}", { shelf: shelfName })
                  : t("All games")
              }
              items={(close) => {
                const item = (id: string, name: string) => (
                  <ContextMenuItem
                    key={id}
                    selected={shelf === id}
                    onClick={() => {
                      close();
                      if (shelf === id) return;
                      setShelf(id);
                      useTemporaryTierGames.setState({ borrowed: [] });
                    }}
                  >
                    {name}
                  </ContextMenuItem>
                );
                return (
                  <>
                    {item("all", t("All games"))}
                    {shelves.length ? (
                      <ContextMenuHeading>{t("Shelves")}</ContextMenuHeading>
                    ) : null}
                    {shelves.map((entry) => item(entry.id, entry.name))}
                  </>
                );
              }}
            />,
          ]}
          share={{ disabled: ranked === 0, onClick: () => setSharing(true) }}
        />
      )}

      {official ? (
        <OfficialListsPane
          {...official}
          lists={switcher}
          onOpenLink={(list, shared) => show({ official: { list, shared } })}
          onCopied={(id) => show({ own: id })}
        />
      ) : null}
      {own ? (
        <OwnListPane
          key={own.id}
          list={own}
          lists={switcher}
          library={games}
          onOpenList={(id) => show({ own: id })}
          onOpenDetails={showDetails}
        />
      ) : null}
      <div
        className={cn(
          "grid min-h-0 grid-cols-[minmax(0,1fr)_minmax(224px,320px)] gap-3",
          elsewhere && "hidden",
        )}
      >
        <TierRows
          board={board}
          label={
            shelfName
              ? t("Tier list for {{shelf}}", { shelf: shelfName })
              : t("Tier list")
          }
          className="min-h-0 overflow-y-auto overscroll-contain [scrollbar-width:thin]"
          hint={
            ranked
              ? null
              : t(
                  "Drag a game into a tier, or hover over it and press S, A, B, C, D, or F.",
                )
          }
        />

        <section
          aria-label={t("Unranked games")}
          style={{ "--t": "var(--color-accent)" } as CSSProperties}
          className={cn(
            "flex min-h-0 flex-col rounded-xl border border-border bg-surface transition-colors",
            target?.tier === null && "border-accent/60 bg-surface-hover",
          )}
        >
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 px-3.5 pb-2 pt-2.5">
            <h2 className="flex-1 text-[15px] font-bold">
              {t("Unranked")}
              {pool.length ? (
                <span className="ml-2 font-medium tabular-nums text-text-muted">
                  {number(pool.length)}
                </span>
              ) : null}
            </h2>
            <QuietMenu
              label={t("Sort unranked games")}
              text={sortName(sort)}
              items={(close) => (
                <>
                  {(["played", "recent", "name"] as const).map((id) => (
                    <ContextMenuItem
                      key={id}
                      selected={sort === id}
                      onClick={() => {
                        close();
                        setSort(id);
                      }}
                    >
                      {sortName(id)}
                    </ContextMenuItem>
                  ))}
                  {never ? (
                    <>
                      <ContextMenuSeparator />
                      <ContextMenuItem
                        selected={neverPlayed}
                        onClick={() => {
                          close();
                          setNeverPlayed(!neverPlayed);
                        }}
                      >
                        {t("Show {{count, number}} never played", {
                          count: never,
                        })}
                      </ContextMenuItem>
                    </>
                  ) : null}
                </>
              )}
            />
            <div className="relative w-full">
              <Search
                size={15}
                aria-hidden="true"
                className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-text-faint"
              />
              <Input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder={t("Find a game")}
                aria-label={t("Find an unranked game")}
                className="h-8 w-full py-1 pl-8 text-[13px]"
              />
            </div>
          </div>
          <div
            data-drop=""
            className="flex min-h-0 flex-1 flex-wrap content-start gap-1.5 overflow-y-auto px-3.5 pb-3 pt-1 [scrollbar-width:thin]"
          >
            {rowOf(null).map((game) => coverButton(game, 112))}
            {rowOf(null).length === 0 ? (
              <p className="m-auto px-3 text-center text-sm text-text-muted">
                {search.trim()
                  ? t("No unranked game matches “{{search}}”.", {
                      search: search.trim(),
                    })
                  : shown.some((game) => !game.tier)
                    ? t("Every game you have played has a tier.")
                    : t(
                        "Every game is ranked! Drag one here to unrank it.",
                      )}
              </p>
            ) : null}
            {libraryResults.length && shelfName ? (
              <div className="mt-2 w-full border-t border-border/70 pt-2.5">
                <h3 className="text-[13px] font-bold">
                  {t("From your library")}
                </h3>
                <p className="mb-2 text-xs text-text-faint">
                  {t(
                    "Not in {{shelf}}. Your shelf won't change, and games added here stay on this list only until you leave.",
                    { shelf: shelfName },
                  )}
                </p>
                <div className="grid gap-1.5">
                  {libraryResults.map((game) => coverButton(game, 112, true))}
                </div>
              </div>
            ) : null}
            <CatalogResults
              search={catalog}
              note={t(
                "Click or drag a game to add it here temporarily. It won't be saved when you leave.",
              )}
            >
              {catalogGames.map((game) => coverButton(game, 112, true))}
            </CatalogResults>
          </div>
        </section>
      </div>

      {menu && (isTemporary(menu.game) || isCatalog(menu.game)) ? (
        <ContextMenu
          open
          position={menu.position}
          onClose={() => setMenu(null)}
          ariaLabel={menu.game.name}
        >
          {GAME_TIERS.map((tier) => (
            <ContextMenuItem
              key={tier}
              selected={menu.game.tier === tier}
              onClick={() => {
                setMenu(null);
                setTier(menu.game, tier);
              }}
            >
              {tierMenuLabel(tier)}
            </ContextMenuItem>
          ))}
          {isTemporary(menu.game) ? (
            <>
              <ContextMenuSeparator />
              <ContextMenuItem
                icon={X}
                onClick={() => {
                  const key = menu.game.key;
                  setMenu(null);
                  useTemporaryTierGames.setState((state) => ({
                    games: state.games.filter((game) => game.key !== key),
                  }));
                }}
              >
                {t("Remove from this list")}
              </ContextMenuItem>
            </>
          ) : null}
        </ContextMenu>
      ) : menu ? (
        <ContextMenu
          open
          position={menu.position}
          onClose={() => setMenu(null)}
          ariaLabel={menu.game.name}
        >
          <ContextMenuItem
            icon={Info}
            onClick={() => {
              setMenu(null);
              openDetails(menu.game);
            }}
          >
            {t("Open Details")}
          </ContextMenuItem>
          <ContextMenuSeparator />
          <GameTierMenuItems
            game={ref(menu.game)}
            onClose={() => setMenu(null)}
          />
        </ContextMenu>
      ) : null}
      {linkDialog === "paste" ? (
        <PasteLinkDialog
          onCreated={(id) => show({ own: id })}
          onClose={() => setLinkDialog(null)}
        />
      ) : null}
      {linkDialog === "mine" ? (
        <MyLinksDialog onClose={() => setLinkDialog(null)} />
      ) : null}
      {creating ? (
        <NewListDialog
          library={games}
          onCreated={(id) => show({ own: id })}
          onClose={() => setCreating(false)}
        />
      ) : null}
      {sharing ? (
        <TierListShareDialog
          tiers={GAME_TIERS.map((tier) => ({
            id: tier,
            label: tier,
            tone: fixedTone(
              DEFAULT_TIERS.find((entry) => entry.id === tier.toLowerCase())!
                .color,
            ),
            games: rows[tier],
          }))}
          defaultTitle={
            shelfName
              ? t("My {{shelf}} tier list", { shelf: shelfName })
              : t("My tier list")
          }
          coverUrl={(game) => coverOf(ref(game), game.coverUrl)}
          onClose={() => setSharing(false)}
        />
      ) : null}
      {leaving ? (
        <Modal
          size="sm"
          labelId="tier-list-leave-title"
          title={t("Leave the tier list?")}
          icon={Clock3}
          onClose={() => setLeaving(null)}
          footer={
            <div className="flex justify-end gap-2">
              <Button onClick={() => setLeaving(null)}>{t("Stay")}</Button>
              <Button variant="danger" onClick={leave}>
                {t("Leave")}
              </Button>
            </div>
          }
        >
          <div className="grid gap-2 text-sm text-text-muted">
            {listNotStored ? (
              <p>
                {t(
                  "Couldn't save your latest changes on this PC. They won't be kept if you close PlayCounter, so try again or free up some disk space.",
                )}
              </p>
            ) : null}
            {temporary.length ? (
              <p>
                {t(
                  "{{count, number}} games were added just for this list and won't be saved. They'll be cleared when you leave.",
                  { count: temporary.length },
                )}
              </p>
            ) : null}
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
