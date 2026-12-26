import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { Pencil, Plus, X } from "lucide-react";
import { appLocale, getT } from "../i18n";
import { cn } from "./cn";

const t = getT("tierList");

/* The board of a tier list: rows of covers, dragging, keys and the covers'
   size. It gets its games and what happens to them handed in and knows no
   store and no library, so the app's Tier list page and the website's
   Official Lists (src/officialLists) share it. */

/** Covers stop shrinking here; below it the list scrolls. */
const MIN_COVER = 68;
const MAX_COVER = 150;
const GAP = 6;
const PAD_X = 8;
const PAD_Y = 6;
/** Pointer travel before a press becomes a drag. */
const DRAG_THRESHOLD = 8;

export type BoardGame<T extends string> = { key: string; tier?: T };
export type BoardTier<T extends string> = {
  id: T;
  name: string;
  /** The colour as `r g b` or a variable that holds one. */
  tone: string;
  title?: string;
};
/** A place on the board; tier null: the games without a tier. */
export type BoardPlace<T extends string> = { tier: T | null; index: number };

type Drag<T extends string, G> = {
  game: G;
  from: T | null;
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

const toneStyle = (tone: string) => ({ "--t": tone }) as CSSProperties;

const number = (value: number) => value.toLocaleString(appLocale());

/** The cover of a game on the page. Keys hold colons and hashes, so they
 *  are compared, not put in a selector. */
const coverElement = (root: HTMLElement | null, key: string) =>
  [...(root?.querySelectorAll<HTMLElement>("[data-game]") ?? [])].find(
    (element) => element.dataset.game === key,
  ) ?? null;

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

export function useTierBoard<T extends string, G extends BoardGame<T>>({
  tiers,
  rows,
  pool,
  others = [],
  labelWidth,
  coverSize,
  touchDrag = true,
  tierOfKey,
  keysOff,
  describe,
  picture,
  onOpen,
  onTier,
  onDrop,
  onMenu,
  removal,
}: {
  tiers: readonly BoardTier<T>[];
  /** Every tier's games in their order. */
  rows: Record<T, G[]>;
  /** The games without a tier. */
  pool: G[];
  /** Games on the page outside the rows and the pool: keys work there too. */
  others?: readonly G[];
  labelWidth: number;
  /** Covers of this height; without it they fill the board. */
  coverSize?: number;
  /** Whether a finger drags covers. Without it a finger scrolls the page
   *  and its tap opens the game, while a mouse only drags. */
  touchDrag?: boolean;
  /** The tier a key stands for; null: takes the tier away. */
  tierOfKey: (key: string) => T | null | undefined;
  /** Whether something else has the keys, e.g. an open menu. */
  keysOff?: () => boolean;
  describe: (game: G) => {
    title: string;
    label: string;
    /** On the cover's corner. */
    badge?: ReactNode;
    /** Beside the cover of a result row. */
    text?: ReactNode;
  };
  picture: (game: G, className: string) => ReactNode;
  /** `byPress`: a click, not a key or a finger's tap. */
  onOpen: (game: G, byPress?: boolean) => void;
  onTier: (game: G, tier: T | null) => void;
  /** The game lands at `to.index` among the row's other games. */
  onDrop: (
    game: G,
    to: BoardPlace<T>,
    from: T | null,
    fromIndex: number,
  ) => void;
  onMenu?: (game: G, position: { x: number; y: number }) => void;
  /** What the x on a cover does, shown while a mouse is over it. */
  removal?: (game: G) => { label: string; run: () => void } | null;
}) {
  const [target, setTargetState] = useState<
    (BoardPlace<T> & { key: string }) | null
  >(null);
  // The same, for the drop: read outside React's render.
  const targetRef = useRef<(BoardPlace<T> & { key: string }) | null>(null);
  const setTarget = (next: (BoardPlace<T> & { key: string }) | null) => {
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

  const rootRef = useRef<HTMLDivElement>(null);
  const boardRef = useRef<HTMLDivElement>(null);
  const [fitted, setCover] = useState(100);
  const cover = coverSize ?? fitted;
  const dragRef = useRef<Drag<T, G> | null>(null);
  const hoverRef = useRef<G | null>(null);
  /** The press is a finger's that may be scrolling the page. */
  const tapRef = useRef(false);
  const focusAfter = useRef<string | null>(null);

  /** A row as it shows: during a drag the moved game sits where it lands. */
  const rowOf = (tier: T | null): G[] => {
    const base = tier ? rows[tier] : pool;
    if (!target) return base;
    const moved = dragRef.current?.game;
    const rest = base.filter((game) => game.key !== target.key);
    if (target.tier !== tier || !moved) return rest;
    const at = tier ? target.index : 0;
    return [...rest.slice(0, at), moved, ...rest.slice(at)];
  };

  // Cover size: never during a drag, the targets must hold still.
  const counts = tiers.map((tier) => rows[tier.id].length).join(",");
  const fixed = coverSize !== undefined;
  useLayoutEffect(() => {
    const board = boardRef.current;
    if (fixed || !board || typeof ResizeObserver === "undefined") return;
    const measure = () => {
      if (dragRef.current?.started) return;
      setCover(
        coverHeight(
          board.clientWidth - labelWidth,
          board.clientHeight,
          counts.split(",").map(Number),
        ),
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(board);
    return () => observer.disconnect();
  }, [counts, labelWidth, fixed]);

  // Alt + arrow keeps the focus on the moved cover.
  useEffect(() => {
    const key = focusAfter.current;
    if (!key) return;
    focusAfter.current = null;
    coverElement(rootRef.current, key)?.focus();
  });

  /** Where in which row the pointer is: the slot a drop fills. Undefined
   *  between the rows and on their names, where the last slot stays; null
   *  beside the list, where a drop moves nothing. */
  const targetAt = (x: number, y: number): BoardPlace<T> | null | undefined => {
    const under = document.elementFromPoint(x, y);
    const box = under?.closest<HTMLElement>("[data-drop]");
    if (!box) return boardRef.current?.contains(under) ? undefined : null;
    const tier = (box.dataset.drop || null) as T | null;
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
      onDrop(drag.game, landed, drag.from, drag.fromIndex);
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
        const art = source?.querySelector<HTMLElement>("img, [data-name-tile]");
        // The cover itself: a catalog result is a row with text beside it.
        const rect = (art ?? source)?.getBoundingClientRect();
        if (source && rect) {
          drag.offsetX = Math.min(Math.max(0, drag.x0 - rect.left), rect.width);
          drag.offsetY = Math.min(Math.max(0, drag.y0 - rect.top), rect.height);
          const ghost = document.createElement("div");
          ghost.setAttribute("aria-hidden", "true");
          ghost.className =
            "pointer-events-none fixed left-0 top-0 z-[90] overflow-hidden rounded-md shadow-2xl ring-2 ring-accent";
          ghost.style.width = `${rect.width}px`;
          ghost.style.height = `${rect.height}px`;
          const image = art?.cloneNode(true) as HTMLElement | undefined;
          if (image) {
            if (image.tagName === "IMG")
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
        const start = {
          key: drag.game.key,
          tier: drag.from,
          index: drag.from ? drag.fromIndex : 0,
        };
        setTarget(start);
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
          if (next !== undefined)
            setTarget(next ? { ...next, key: current.game.key } : start);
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
        if (touchDrag) onOpen(drag.game, true);
        return;
      }
      endDrag(targetAt(drag.x, drag.y) !== null);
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

  // A tier's key on the cover under the pointer or the focused one; Delete
  // clears; Alt + Left/Right moves it inside its tier.
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || dragRef.current) return;
      if (keysOff?.()) return;
      const element = event.target as HTMLElement | null;
      if (element?.closest("input, select, textarea, [role='dialog']")) return;
      const focused = element?.closest<HTMLElement>("[data-game]");
      const game = focused
        ? [...tiers.flatMap((tier) => rows[tier.id]), ...pool, ...others].find(
            (entry) => entry.key === focused.dataset.game,
          )
        : hoverRef.current;
      if (!game) return;
      const tier = tierOfKey(event.key);
      if (tier && !event.altKey) {
        if (game.tier !== tier) onTier(game, tier);
      } else if (tier === null && game.tier) {
        onTier(game, null);
      } else if (
        event.altKey &&
        game.tier &&
        (event.key === "ArrowLeft" || event.key === "ArrowRight")
      ) {
        const row = rows[game.tier];
        const index = row.findIndex((entry) => entry.key === game.key);
        const to = index + (event.key === "ArrowLeft" ? -1 : 1);
        if (index < 0 || to < 0 || to >= row.length) return;
        focusAfter.current = game.key;
        onDrop(game, { tier: game.tier, index: to }, game.tier, index);
      } else return;
      event.preventDefault();
    };
    window.addEventListener("keydown", keydown);
    return () => window.removeEventListener("keydown", keydown);
  });

  const press = (event: ReactPointerEvent<HTMLButtonElement>, game: G) => {
    if (event.button !== 0) return;
    tapRef.current = !touchDrag && event.pointerType === "touch";
    if (tapRef.current) return;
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

  /** A game on the page; `row`: a result with text beside the cover. */
  const coverButton = (game: G, size: number, row = false) => {
    const { title, label, badge, text } = describe(game);
    const removing = row || target ? null : removal?.(game);
    // For the cover and the x on it alike.
    const over = {
      onPointerEnter: () => {
        hoverRef.current = game;
      },
      onPointerLeave: () => {
        if (hoverRef.current?.key === game.key) hoverRef.current = null;
      },
      onContextMenu: onMenu
        ? (event: ReactMouseEvent) => {
            event.preventDefault();
            onMenu(game, { x: event.clientX, y: event.clientY });
          }
        : undefined,
    };
    const button = (
      <button
        key={game.key}
        type="button"
        data-game={game.key}
        title={title}
        aria-label={label}
        onPointerDown={(event) => press(event, game)}
        // A finger's tap counts when it is over: opened any earlier, what
        // opens under the finger would get the rest of the tap.
        onClick={() => {
          if (!tapRef.current) return;
          tapRef.current = false;
          onOpen(game);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            onOpen(game);
          }
        }}
        {...(row ? over : {})}
        style={row ? undefined : { width: size * 0.75, height: size }}
        className={cn(
          row
            ? "flex w-full items-center gap-3 rounded-lg px-1.5 py-1.5 text-left hover:bg-surface-hover"
            : "rounded-md",
          "group/row relative shrink-0 cursor-grab outline-none",
          !row && "bg-surface-hover",
          touchDrag && "touch-none",
          "after:pointer-events-none after:absolute after:inset-0 after:rounded-[inherit] focus-visible:after:shadow-[inset_0_0_0_2px_rgb(var(--color-accent))]",
          row
            ? "hover:after:shadow-[inset_0_0_0_2px_rgb(var(--color-accent))]"
            : "group-hover/cover:after:shadow-[inset_0_0_0_2px_rgb(var(--color-accent))]",
          target?.key === game.key &&
            "bg-transparent after:border-2 after:border-dashed after:border-[rgb(var(--t))] after:bg-[rgb(var(--t)/0.16)] [&>[data-name-tile]]:opacity-0 [&>img]:opacity-0",
        )}
      >
        {picture(
          game,
          cn(
            "pointer-events-none object-cover shadow-[0_0_0_1px_rgb(0_0_0/0.35)]",
            row
              ? "h-[54px] w-[40px] shrink-0 rounded-md"
              : "h-full w-full rounded-[inherit]",
          ),
        )}
        {row ? text : null}
        {row ? (
          <Plus
            size={16}
            aria-hidden="true"
            className="mr-1 shrink-0 text-text-muted group-hover/row:text-accent-ink"
          />
        ) : null}
        {badge}
      </button>
    );
    if (row) return button;
    return (
      <div
        key={game.key}
        className="group/cover relative flex shrink-0"
        {...over}
      >
        {button}
        {removing ? (
          <button
            type="button"
            data-remove=""
            title={removing.label}
            aria-label={removing.label}
            onClick={() => {
              // The cover goes from under the pointer without a leave event.
              hoverRef.current = null;
              removing.run();
            }}
            // Only for a mouse: a finger's tap would hit it unseen.
            className="absolute right-1 top-1 hidden h-6 w-6 place-items-center rounded-full bg-black text-white shadow hover:bg-danger-solid [@media(hover:hover)_and_(pointer:fine)]:group-hover/cover:grid"
          >
            <X size={14} aria-hidden="true" />
          </button>
        ) : null}
      </div>
    );
  };

  return {
    rootRef,
    boardRef,
    tiers,
    rows,
    labelWidth,
    cover,
    target,
    rowOf,
    coverButton,
  };
}

/** The tiers as rows. */
export function TierRows<T extends string, G extends BoardGame<T>>({
  board,
  label,
  className,
  hint,
  edit,
}: {
  board: ReturnType<typeof useTierBoard<T, G>>;
  label: string;
  className?: string;
  /** In the first row while nothing is ranked. */
  hint?: string | null;
  /** A click on a tier's name edits the tiers. */
  edit?: { label: string; run: () => void };
}) {
  const { tiers, rows, labelWidth, cover, target } = board;
  return (
    <div
      ref={board.boardRef}
      aria-label={label}
      className={cn("flex flex-col gap-1", className)}
    >
      {tiers.map((tier) => (
        <section
          key={tier.id}
          data-tier-row={tier.id}
          aria-label={t("Tier {{tier}}", { tier: tier.name })}
          style={{
            ...toneStyle(tier.tone),
            gridTemplateColumns: `${labelWidth}px minmax(0,1fr)`,
          }}
          className={cn(
            // Grows into what is left once the covers are as large as they get
            // (few games, e.g. a shelf), so the list ends with Unranked.
            "grid flex-[1_0_auto] overflow-hidden rounded-[10px] bg-[rgb(var(--t)/0.12)] transition-colors",
            target?.tier === tier.id && "bg-[rgb(var(--t)/0.26)]",
          )}
        >
          {/* Keep the bright colours behind black labels in both themes. */}
          <div
            style={toneStyle(tier.tone)}
            title={tier.title}
            className="status-on-dark group/label relative flex flex-col items-center justify-center bg-[rgb(var(--t))] p-1.5 text-center text-black"
          >
            <b
              dir="auto"
              className="max-w-full font-extrabold leading-tight tracking-tight [overflow-wrap:anywhere]"
              style={{
                fontSize:
                  tier.name.length === 1
                    ? Math.min(52, Math.max(30, cover * 0.42))
                    : labelWidth < 100
                      ? 13
                      : tier.name.length <= 6
                        ? 24
                        : 16,
              }}
            >
              {tier.name}
            </b>
            {rows[tier.id].length ? (
              <span className="mt-1 text-xs font-semibold tabular-nums opacity-60">
                {number(rows[tier.id].length)}
              </span>
            ) : null}
            {edit ? (
              <button
                type="button"
                // The list's menu has it for the keyboard.
                tabIndex={-1}
                aria-label={edit.label}
                title={edit.label}
                onClick={edit.run}
                className="absolute inset-0"
              >
                <span className="absolute right-1 top-1 hidden h-6 w-6 place-items-center rounded-md bg-black/15 group-hover/label:grid">
                  <Pencil size={13} aria-hidden="true" />
                </span>
              </button>
            ) : null}
          </div>
          <div
            data-drop={tier.id}
            className="relative flex flex-wrap content-start gap-1.5 px-2 py-1.5"
            style={{ minHeight: cover + PAD_Y * 2 }}
          >
            {board.rowOf(tier.id).map((game) => board.coverButton(game, cover))}
            {hint && tier === tiers[0] && !target ? (
              <p className="pointer-events-none absolute inset-0 flex items-center px-5 text-sm text-text-muted">
                {hint}
              </p>
            ) : null}
          </div>
        </section>
      ))}
    </div>
  );
}
