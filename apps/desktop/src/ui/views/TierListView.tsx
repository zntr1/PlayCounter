import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from "react";
import { ArrowLeft, Info, Search } from "lucide-react";
import type { CardGame } from "@playcounter/core/account/playerCard";
import { GAME_TIERS, type GameTier } from "@playcounter/core/personalLibrary";
import {
  neverPlayedUnranked,
  tierRows,
  unrankedGames,
  type UnrankedSort,
} from "@playcounter/core/tierList";
import { usePlayerCard } from "../../account/playerCardStore";
import { appLocale, getT } from "../../i18n";
import { useCoverLookup } from "../../pickedCovers";
import {
  personalGameIdentity,
  useAppStore,
  type GameIdentityRef,
} from "../../store";
import { cn } from "../cn";
import {
  ContextMenu,
  ContextMenuItem,
  ContextMenuSeparator,
  hasOpenContextMenu,
} from "../ContextMenu";
import { GameCover } from "../GameCover";
import { GameTierMenuItems } from "../GameJournalActions";
import { openGameDetails } from "../openGameDetails";
import {
  useLibraryExeCache,
  usePersonalLibraryState,
} from "../PersonalLibraryContext";
import { Button, Input, Select, Switch } from "../primitives";
import { useHiddenGameKeys } from "../useHiddenGameKeys";
import { useTierListEntry } from "../tierListEntry";

const t = getT("tierList");

/* The Tier list page (docs/tier-list-plan.md): the six tiers as rows of
   covers, the unranked games on the right. A drop, a key or the menu sets the
   tier; inside a tier the player's order is the journal's tierPos. */

const ref = (game: CardGame): GameIdentityRef => ({
  gameId: game.gameId,
  source: game.source,
  ...(game.igdbId === undefined ? {} : { igdbId: game.igdbId }),
  gameName: game.name,
});

const tone = (tier: GameTier): CSSProperties =>
  ({ "--t": `var(--color-tier-${tier.toLowerCase()})` }) as CSSProperties;

const number = (value: number) => value.toLocaleString(appLocale());

/** The cover of a game on the page. Keys hold colons and hashes, so they
 *  are compared, not put in a selector. */
const coverElement = (root: HTMLElement | null, key: string) =>
  [...(root?.querySelectorAll<HTMLElement>("[data-game]") ?? [])].find(
    (element) => element.dataset.game === key,
  ) ?? null;

/** Covers stop shrinking here; below it the list scrolls. */
const MIN_COVER = 68;
const MAX_COVER = 150;
const LETTER = 84;
const GAP = 6;
const PAD_X = 8;
const PAD_Y = 6;
/** Pointer travel before a press becomes a drag. */
const DRAG_THRESHOLD = 8;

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

/** Covers as tall as fit with the whole list on one screen. */
function coverHeight(width: number, height: number, counts: number[]) {
  let size = MAX_COVER;
  for (; size > MIN_COVER; size--) {
    const columns = Math.max(
      1,
      Math.floor((width - PAD_X * 2 + GAP) / (size * 0.75 + GAP)),
    );
    const needed = counts.reduce(
      (sum, count) =>
        sum +
        Math.max(1, Math.ceil(count / columns)) * (size + GAP) -
        GAP +
        PAD_Y * 2,
      (counts.length - 1) * 4,
    );
    if (needed <= height) break;
  }
  return size;
}

type Target = { tier: GameTier | null; index: number };
type Drag = {
  game: CardGame;
  from: GameTier | null;
  fromIndex: number;
  x0: number;
  y0: number;
  started: boolean;
  ghost: HTMLElement | null;
  offsetX: number;
  offsetY: number;
  frame: number;
  x: number;
  y: number;
};

export function TierListView() {
  const card = usePlayerCard((state) => state.card);
  const shelves = usePersonalLibraryState((s) => s.personalShelves);
  const setGameTier = usePersonalLibraryState((s) => s.setGameTier);
  const gameMetadata = usePersonalLibraryState((s) => s.gameMetadata);
  const libraryImports = usePersonalLibraryState((s) => s.libraryImports);
  const exeCache = useLibraryExeCache();
  const hidden = useHiddenGameKeys("all");
  const coverOf = useCoverLookup();
  const fromProfile = useTierListEntry((state) => state.fromProfile);
  const entryTier = useTierListEntry((state) => state.tier);

  const [shelf, setShelf] = useState("all");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<UnrankedSort>("played");
  const [neverPlayed, setNeverPlayed] = useState(false);
  const [target, setTargetState] = useState<(Target & { key: string }) | null>(
    null,
  );
  // The same, for the drop: read outside React's render.
  const targetRef = useRef<(Target & { key: string }) | null>(null);
  const setTarget = (next: (Target & { key: string }) | null) => {
    const current = targetRef.current;
    if (
      current === next ||
      (current &&
        next &&
        current.key === next.key &&
        current.tier === next.tier &&
        current.index === next.index)
    )
      return;
    targetRef.current = next;
    setTargetState(next);
  };
  const [menu, setMenu] = useState<{
    game: CardGame;
    position: { x: number; y: number };
  } | null>(null);

  const rootRef = useRef<HTMLDivElement>(null);
  const boardRef = useRef<HTMLDivElement>(null);
  const height = usePageHeight(rootRef);
  const [cover, setCover] = useState(100);
  const dragRef = useRef<Drag | null>(null);
  const hoverRef = useRef<CardGame | null>(null);
  const focusAfter = useRef<string | null>(null);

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
  const shown = useMemo(
    () =>
      shelf === "all"
        ? games
        : games.filter((game) => game.shelfIds.includes(shelf)),
    [games, shelf],
  );
  const rows = useMemo(() => tierRows(shown), [shown]);
  // Every game of a tier, the ones the picked shelf leaves out included: a
  // drop leaves those where they are.
  const fullRows = useMemo(() => tierRows(card?.library ?? []), [card]);
  const pool = useMemo(
    () => unrankedGames(shown, sort, search, neverPlayed),
    [shown, sort, search, neverPlayed],
  );
  const never = neverPlayedUnranked(shown);
  const ranked = shown.filter((game) => game.tier).length;
  const shelfName =
    shelf === "all"
      ? null
      : (shelves.find((entry) => entry.id === shelf)?.name ?? null);

  /** A row as it shows: during a drag the moved game sits where it lands. */
  const rowOf = (tier: GameTier | null): CardGame[] => {
    const base = tier ? rows[tier] : pool;
    if (!target) return base;
    const moved = dragRef.current?.game;
    const rest = base.filter((game) => game.key !== target.key);
    if (target.tier !== tier || !moved) return rest;
    const at = tier ? target.index : 0;
    return [...rest.slice(0, at), moved, ...rest.slice(at)];
  };

  // Cover size: never during a drag, the targets must hold still.
  const counts = GAME_TIERS.map((tier) => rows[tier].length).join(",");
  useLayoutEffect(() => {
    const board = boardRef.current;
    if (!board || typeof ResizeObserver === "undefined") return;
    const measure = () => {
      if (dragRef.current?.started) return;
      setCover(
        coverHeight(
          board.clientWidth - LETTER,
          board.clientHeight,
          counts.split(",").map(Number),
        ),
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(board);
    return () => observer.disconnect();
  }, [counts]);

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

  // Alt + arrow keeps the focus on the moved cover.
  useEffect(() => {
    const key = focusAfter.current;
    if (!key) return;
    focusAfter.current = null;
    coverElement(rootRef.current, key)?.focus();
  });

  const openDetails = useCallback((game: CardGame) => {
    openGameDetails(game);
    useAppStore.getState().setActiveView("games");
  }, []);

  /** The drop: the moved game lands before the game now at its place. */
  const drop = useCallback(
    (game: CardGame, to: Target, from: GameTier | null, fromIndex: number) => {
      if (to.tier === null) {
        if (from !== null) setGameTier(ref(game), null);
        return;
      }
      if (to.tier === from && to.index === fromIndex) return;
      const rest = rows[to.tier].filter((entry) => entry.key !== game.key);
      const before = rest[to.index] ?? null;
      useAppStore
        .getState()
        .placeInTier(
          ref(game),
          to.tier,
          fullRows[to.tier].map(ref),
          before ? ref(before) : null,
        );
    },
    [rows, fullRows, setGameTier],
  );

  /** Where in which row the pointer is: the slot a drop fills. */
  const targetAt = (x: number, y: number): Target | null => {
    const box = document
      .elementFromPoint(x, y)
      ?.closest<HTMLElement>("[data-drop]");
    if (!box) return null;
    const tier = (box.dataset.drop || null) as GameTier | null;
    if (!tier) return { tier: null, index: 0 };
    const rect = box.getBoundingClientRect();
    const zoom = rect.width / box.offsetWidth || 1;
    const width = cover * 0.75 + GAP;
    const columns = Math.max(
      1,
      Math.floor((box.clientWidth - PAD_X * 2 + GAP) / width),
    );
    const line = Math.max(
      0,
      Math.floor(((y - rect.top) / zoom - PAD_Y) / (cover + GAP)),
    );
    const column = Math.min(
      columns - 1,
      Math.max(0, Math.floor(((x - rect.left) / zoom - PAD_X) / width)),
    );
    const moved = dragRef.current?.game.key;
    const length = rows[tier].filter((game) => game.key !== moved).length;
    return { tier, index: Math.min(line * columns + column, length) };
  };

  const endDrag = (keep: boolean) => {
    const drag = dragRef.current;
    if (!drag) return;
    dragRef.current = null;
    cancelAnimationFrame(drag.frame);
    drag.ghost?.remove();
    document.body.classList.remove("cursor-grabbing");
    // Back to the height React gave the row.
    for (const box of boardRef.current?.querySelectorAll<HTMLElement>(
      "[data-drop]",
    ) ?? []) {
      box.style.minHeight = box.dataset.minHeight ?? "";
      delete box.dataset.minHeight;
    }
    const landed = targetRef.current;
    setTarget(null);
    if (keep && landed && drag.started)
      drop(drag.game, landed, drag.from, drag.fromIndex);
  };

  // The pointer while pressed: past the threshold it drags a copy of the
  // cover; the board scrolls near its edges.
  useEffect(() => {
    const move = (event: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag) return;
      drag.x = event.clientX;
      drag.y = event.clientY;
      if (!drag.started) {
        if (
          Math.hypot(event.clientX - drag.x0, event.clientY - drag.y0) <
          DRAG_THRESHOLD
        )
          return;
        drag.started = true;
        const source = coverElement(rootRef.current, drag.game.key);
        const rect = source?.getBoundingClientRect();
        if (source && rect) {
          drag.offsetX = drag.x0 - rect.left;
          drag.offsetY = drag.y0 - rect.top;
          const ghost = document.createElement("div");
          ghost.setAttribute("aria-hidden", "true");
          ghost.className =
            "pointer-events-none fixed left-0 top-0 z-[90] overflow-hidden rounded-md shadow-2xl ring-2 ring-accent";
          ghost.style.width = `${rect.width}px`;
          ghost.style.height = `${rect.height}px`;
          const image = source.querySelector("img")?.cloneNode() as
            | HTMLImageElement
            | undefined;
          if (image) {
            image.className = "h-full w-full object-cover";
            ghost.append(image);
          }
          document.body.append(ghost);
          drag.ghost = ghost;
        }
        // Rows keep their height while dragging: otherwise the targets
        // move under the pointer.
        for (const box of boardRef.current?.querySelectorAll<HTMLElement>(
          "[data-drop]",
        ) ?? []) {
          box.dataset.minHeight = box.style.minHeight;
          box.style.minHeight = `${box.offsetHeight}px`;
        }
        document.body.classList.add("cursor-grabbing");
        setTarget({
          key: drag.game.key,
          tier: drag.from,
          index: drag.from ? drag.fromIndex : 0,
        });
        const step = () => {
          const current = dragRef.current;
          if (!current) return;
          const board = boardRef.current;
          if (board) {
            const box = board.getBoundingClientRect();
            if (current.x > box.left && current.x < box.right) {
              if (current.y > box.top && current.y < box.top + 40)
                board.scrollTop -= 8;
              else if (current.y < box.bottom && current.y > box.bottom - 40)
                board.scrollTop += 8;
            }
          }
          const next = targetAt(current.x, current.y);
          if (next) setTarget({ ...next, key: current.game.key });
          current.frame = requestAnimationFrame(step);
        };
        drag.frame = requestAnimationFrame(step);
      }
      if (drag.ghost)
        drag.ghost.style.transform = `translate(${drag.x - drag.offsetX}px, ${drag.y - drag.offsetY}px) scale(1.05)`;
    };
    const up = () => {
      const drag = dragRef.current;
      if (!drag) return;
      if (!drag.started) {
        dragRef.current = null;
        openDetails(drag.game);
        return;
      }
      endDrag(true);
    };
    const cancel = () => endDrag(false);
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape" && dragRef.current?.started) {
        event.preventDefault();
        event.stopPropagation();
        endDrag(false);
      }
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("blur", cancel);
    window.addEventListener("keydown", key, true);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("blur", cancel);
      window.removeEventListener("keydown", key, true);
    };
  });
  useEffect(() => () => endDrag(false), []);

  // S A B C D F on the cover under the pointer or the focused one; Delete
  // clears; Alt + Left/Right moves it inside its tier.
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || dragRef.current || menu) return;
      if (hasOpenContextMenu()) return;
      const element = event.target as HTMLElement | null;
      if (element?.closest("input, select, textarea, [role='dialog']")) return;
      const focused = element?.closest<HTMLElement>("[data-game]");
      const game = focused
        ? shown.find((entry) => entry.key === focused.dataset.game)
        : hoverRef.current;
      if (!game) return;
      const letter = event.key.toUpperCase() as GameTier;
      if (!event.altKey && GAME_TIERS.includes(letter)) {
        if (game.tier !== letter) setGameTier(ref(game), letter);
      } else if (event.key === "Delete" && game.tier) {
        setGameTier(ref(game), null);
      } else if (
        event.altKey &&
        game.tier &&
        (event.key === "ArrowLeft" || event.key === "ArrowRight")
      ) {
        const row = rows[game.tier];
        const index = row.findIndex((entry) => entry.key === game.key);
        const to = index + (event.key === "ArrowLeft" ? -1 : 1);
        if (to < 0 || to >= row.length) return;
        const rest = row.filter((entry) => entry.key !== game.key);
        const before = rest[to] ?? null;
        focusAfter.current = game.key;
        useAppStore
          .getState()
          .placeInTier(
            ref(game),
            game.tier,
            fullRows[game.tier].map(ref),
            before ? ref(before) : null,
          );
      } else return;
      event.preventDefault();
    };
    window.addEventListener("keydown", keydown);
    return () => window.removeEventListener("keydown", keydown);
  }, [shown, rows, fullRows, menu, setGameTier]);

  const press = (
    event: ReactPointerEvent<HTMLButtonElement>,
    game: CardGame,
  ) => {
    if (event.button !== 0) return;
    const tier = game.tier ?? null;
    dragRef.current = {
      game,
      from: tier,
      fromIndex: tier
        ? rows[tier].findIndex((entry) => entry.key === game.key)
        : 0,
      x0: event.clientX,
      y0: event.clientY,
      x: event.clientX,
      y: event.clientY,
      started: false,
      ghost: null,
      offsetX: 0,
      offsetY: 0,
      frame: 0,
    };
  };

  const coverButton = (game: CardGame, size: number) => (
    <button
      key={game.key}
      type="button"
      data-game={game.key}
      data-controller-item="tier-game"
      title={game.name}
      aria-label={
        game.tier
          ? t("{{game}}, tier {{tier}}", { game: game.name, tier: game.tier })
          : t("{{game}}, unranked", { game: game.name })
      }
      onPointerDown={(event) => press(event, game)}
      onPointerEnter={() => {
        hoverRef.current = game;
      }}
      onPointerLeave={() => {
        if (hoverRef.current?.key === game.key) hoverRef.current = null;
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          openDetails(game);
        }
      }}
      onContextMenu={(event) => {
        event.preventDefault();
        setMenu({ game, position: { x: event.clientX, y: event.clientY } });
      }}
      style={{ width: size * 0.75, height: size }}
      className={cn(
        "relative shrink-0 cursor-grab touch-none rounded-md bg-surface-hover outline-none",
        "after:pointer-events-none after:absolute after:inset-0 after:rounded-[inherit] hover:after:shadow-[inset_0_0_0_2px_rgb(var(--color-accent))] focus-visible:after:shadow-[inset_0_0_0_2px_rgb(var(--color-accent))]",
        target?.key === game.key &&
          "bg-transparent after:border-2 after:border-dashed after:border-[rgb(var(--t))] after:bg-[rgb(var(--t)/0.16)] [&>img]:opacity-0",
      )}
    >
      <GameCover
        src={coverOf(ref(game), game.coverUrl)}
        alt=""
        draggable={false}
        className="pointer-events-none h-full w-full rounded-[inherit] object-cover shadow-[0_0_0_1px_rgb(0_0_0/0.35)]"
      />
    </button>
  );

  const nothingRanked = GAME_TIERS.every((tier) => rows[tier].length === 0);

  return (
    <div
      ref={rootRef}
      data-tour="tier-list"
      className="grid grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)] gap-3"
      style={height ? { height } : undefined}
    >
      <div className="flex flex-wrap items-center gap-2.5">
        {fromProfile ? (
          <Button
            icon={ArrowLeft}
            data-controller-item="view-link"
            onClick={() => useAppStore.getState().setActiveView("profile")}
          >
            {t("Back to Profile")}
          </Button>
        ) : null}
        <span className="rounded-full border border-border bg-surface/70 px-3 py-1 text-[13px] text-text-muted">
          {t("{{ranked}} of {{count, number}} ranked", {
            ranked: number(ranked),
            count: shown.length,
          })}
        </span>
        <div className="flex-1" />
        <Select
          aria-label={t("Games to show")}
          value={shelf}
          onChange={(event) => setShelf(event.target.value)}
        >
          <option value="all">{t("All games")}</option>
          {shelves.map((entry) => (
            <option key={entry.id} value={entry.id}>
              {entry.name}
            </option>
          ))}
        </Select>
      </div>

      <div className="grid min-h-0 grid-cols-[minmax(0,1fr)_minmax(224px,320px)] gap-3">
        <div
          ref={boardRef}
          aria-label={
            shelfName
              ? t("Tier list for {{shelf}}", { shelf: shelfName })
              : t("Tier list")
          }
          className="flex min-h-0 flex-col gap-1 overflow-y-auto overscroll-contain [scrollbar-width:thin]"
        >
          {GAME_TIERS.map((tier) => {
            const row = rowOf(tier);
            return (
              <section
                key={tier}
                data-tier-row={tier}
                aria-label={t("Tier {{tier}}", { tier })}
                style={tone(tier)}
                className={cn(
                  "grid shrink-0 grid-cols-[84px_minmax(0,1fr)] overflow-hidden rounded-[10px] bg-[rgb(var(--t)/0.12)] transition-colors",
                  target?.tier === tier && "bg-[rgb(var(--t)/0.26)]",
                )}
              >
                {/* status-on-dark: the letter's block keeps the bright
                    colours in the light theme, under the black letter. */}
                <div
                  style={tone(tier)}
                  className="status-on-dark grid place-content-center justify-items-center bg-[rgb(var(--t))] text-black"
                >
                  <b
                    className="font-extrabold leading-none tracking-tight"
                    style={{
                      fontSize: Math.min(52, Math.max(30, cover * 0.42)),
                    }}
                  >
                    {tier}
                  </b>
                  {rows[tier].length ? (
                    <span className="mt-1 text-xs font-semibold tabular-nums opacity-60">
                      {number(rows[tier].length)}
                    </span>
                  ) : null}
                </div>
                <div
                  data-drop={tier}
                  className="relative flex flex-wrap content-start gap-1.5 px-2 py-1.5"
                  style={{ minHeight: cover + PAD_Y * 2 }}
                >
                  {row.map((game) => coverButton(game, cover))}
                  {nothingRanked && tier === "S" && !target ? (
                    <p className="pointer-events-none absolute inset-0 flex items-center px-5 text-sm text-text-muted">
                      {t(
                        "Drag a game into a tier, or point at it and press S, A, B, C, D or F.",
                      )}
                    </p>
                  ) : null}
                </div>
              </section>
            );
          })}
        </div>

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
            {never ? (
              <label className="flex cursor-pointer items-center gap-2 text-[13px] text-text-muted">
                <Switch
                  checked={neverPlayed}
                  onChange={(event) => setNeverPlayed(event.target.checked)}
                />
                {t("Show {{count, number}} never played", { count: never })}
              </label>
            ) : null}
            <div className="flex w-full gap-2">
              <div className="relative min-w-0 flex-1">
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
              <Select
                aria-label={t("Sort unranked games")}
                value={sort}
                onChange={(event) =>
                  setSort(event.target.value as UnrankedSort)
                }
                className="h-8 py-1 text-[13px]"
              >
                <option value="played">{t("Most played")}</option>
                <option value="recent">{t("Last played")}</option>
                <option value="name">{t("Name")}</option>
              </Select>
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
                        "Every game has a tier. Drag one here to take its tier away.",
                      )}
              </p>
            ) : null}
          </div>
        </section>
      </div>

      {menu ? (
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
    </div>
  );
}
