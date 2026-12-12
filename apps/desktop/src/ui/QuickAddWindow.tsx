import clsx from "clsx";
import {
  Check,
  ChevronDown,
  CircleDashed,
  CornerDownLeft,
  FolderHeart,
  Search,
} from "lucide-react";
import {
  useEffect,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { isSearchableGameQuery } from "../communityMetadataSearch";
import { formatSearchPlatforms } from "../searchPlatforms";
import type { GameStatus } from "@playcounter/core/personalLibrary";
import type {
  QuickAddChoice,
  QuickAddGame,
  QuickAddLabel,
  QuickAddPayload,
  QuickAddReply,
} from "../quickAdd";
import { GameStatusIcon } from "./GameStatusIcon";
import { STATUS_ORDER } from "./statusTones";

/** How long the added game shows before the box closes. */
const ADDED_MS = 1000;

/** English status names, the keys of their labels (GAME_STATUSES). The box
 *  has no i18n of its own and must not load the journal to get them. */
const STATUS_KEYS: Record<GameStatus, QuickAddLabel> = {
  playing: "In progress",
  endless: "Endless",
  "on-hold": "On hold",
  finished: "Finished",
  completed: "100% completed",
  "more-content": "DLC / Updates left",
  "want-to-play": "Want to play",
  "want-to-replay": "Want to replay",
  dropped: "Dropped",
  "not-planned": "Not planned",
};

/** The space between a chip and its menu. */
const MENU_GAP = 6;

/** "No status" first, then the statuses in the app's order. */
const STATUS_CHOICES: (GameStatus | null)[] = [null, ...STATUS_ORDER];

type Notice =
  | { kind: "none" }
  | { kind: "already"; name: string }
  | { kind: "error"; text: string };

type Menu = "status" | "shelf";

type BoxState = {
  text: string;
  /** The search the main window is working on. */
  pending: string | null;
  /** The search the list belongs to. */
  shown: string | null;
  results: QuickAddGame[];
  mark: number;
  notice: Notice | null;
  /** The game the main window is adding. */
  picking: number | null;
  /** The game the main window added, or gave the choice to. */
  done: { game: QuickAddGame; updated: boolean } | null;
  choice: QuickAddChoice;
  menu: Menu | null;
  /** The marked row of the open menu. */
  menuMark: number;
};

type Action =
  | { type: "type"; text: string }
  | { type: "search"; query: string }
  | { type: "mark"; index: number }
  | { type: "move"; by: 1 | -1 }
  | { type: "already"; name: string }
  | { type: "pick"; igdbId: number }
  | { type: "reply"; reply: QuickAddReply }
  | { type: "menu"; menu: Menu | null; mark?: number }
  | { type: "menuMove"; by: 1 | -1; count: number }
  | { type: "status"; status: GameStatus | null }
  | { type: "shelf"; id: string };

function initial(payload: QuickAddPayload): BoxState {
  return {
    text: "",
    pending: null,
    shown: null,
    results: [],
    mark: 0,
    notice: null,
    picking: null,
    done: null,
    choice: {
      status: payload.addAs.status,
      shelfIds: payload.addAs.shelfIds,
    },
    menu: null,
    menuMark: 0,
  };
}

function reduce(state: BoxState, action: Action): BoxState {
  switch (action.type) {
    case "type":
      return { ...state, text: action.text, notice: null };
    case "search":
      return { ...state, pending: action.query, notice: null };
    case "mark":
      return { ...state, mark: action.index, notice: null, menu: null };
    case "move": {
      const count = state.results.length;
      if (count === 0) return state;
      return {
        ...state,
        mark: (state.mark + action.by + count) % count,
        notice: null,
      };
    }
    case "already":
      return { ...state, notice: { kind: "already", name: action.name } };
    case "pick":
      return { ...state, picking: action.igdbId, notice: null, menu: null };
    case "reply":
      return replied(state, action.reply);
    case "menu":
      return { ...state, menu: action.menu, menuMark: action.mark ?? 0 };
    case "menuMove":
      return {
        ...state,
        menuMark: (state.menuMark + action.by + action.count) % action.count,
      };
    case "status":
      return {
        ...state,
        choice: { ...state.choice, status: action.status },
        notice: null,
      };
    case "shelf": {
      const { shelfIds } = state.choice;
      return {
        ...state,
        choice: {
          ...state.choice,
          shelfIds: shelfIds.includes(action.id)
            ? shelfIds.filter((id) => id !== action.id)
            : [...shelfIds, action.id],
        },
        notice: null,
      };
    }
  }
}

/** Only the answer to the latest search, or to the pick, counts. */
function replied(state: BoxState, reply: QuickAddReply): BoxState {
  switch (reply.kind) {
    case "results":
      if (reply.query !== state.pending) return state;
      return {
        ...state,
        pending: null,
        shown: reply.query,
        results: reply.games,
        mark: 0,
        notice: reply.games.length === 0 ? { kind: "none" } : null,
      };
    case "error":
      if (reply.query !== state.pending) return state;
      return {
        ...state,
        pending: null,
        shown: null,
        results: [],
        notice: { kind: "error", text: reply.message },
      };
    case "added":
    case "updated": {
      if (reply.igdbId !== state.picking) return state;
      const game = state.results.find((item) => item.igdbId === reply.igdbId);
      return {
        ...state,
        picking: null,
        done: game ? { game, updated: reply.kind === "updated" } : null,
      };
    }
    case "already": {
      if (reply.igdbId !== state.picking) return state;
      const game = state.results.find((item) => item.igdbId === reply.igdbId);
      return {
        ...state,
        picking: null,
        results: state.results.map((item) =>
          item.igdbId === reply.igdbId ? { ...item, inLibrary: true } : item,
        ),
        notice: game ? { kind: "already", name: game.name } : null,
      };
    }
  }
}

/* The box the quick add hotkey opens over the game. Enter searches; once the
   list shows what's in the field, Enter or Add game adds the marked game. A
   click only marks a game. "Add as" holds the status and shelves the game
   gets, the last pick's to begin with; a game already in My Games gets them
   too. The main window searches and adds: the box shows the answers and
   sends the picks. After an add it shows the game for a second, then hands
   focus back. Esc closes without adding (in an open menu: only the menu); so
   does a click elsewhere, which leaves the focus where the click put it. The
   window follows the card's height. */
export function QuickAddWindow({
  payload,
  onSearch,
  onPick,
  onFit,
  onClose,
  subscribe,
}: {
  payload: QuickAddPayload;
  onSearch: (query: string) => void;
  onPick: (igdbId: number, choice: QuickAddChoice) => void;
  /** The height the window needs, in CSS pixels. */
  onFit: (height: number) => void;
  onClose: (restoreFocus: boolean) => void;
  /** The main window's answers. Returns the unsubscribe. */
  subscribe: (listener: (reply: QuickAddReply) => void) => () => void;
}) {
  const label = (key: QuickAddLabel, name?: string) => {
    const text = payload.labels[key] ?? key;
    return name === undefined ? text : text.replaceAll("{{name}}", name);
  };
  const statusLabel = (status: GameStatus | null) =>
    label(status ? STATUS_KEYS[status] : "No status");
  const shelves = payload.addAs.shelves;
  const [state, dispatch] = useReducer(reduce, payload, initial);
  const rootRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const chipRefs = useRef<Record<Menu, HTMLButtonElement | null>>({
    status: null,
    shelf: null,
  });
  /** Where the open menu sits: above its chip when the card has the room,
   *  else below it, hanging out of the card; the window then grows by
   *  `room`, the card keeps its height. */
  const [drop, setDrop] = useState<{ down: boolean; room: number }>({
    down: false,
    room: 0,
  });
  const closed = useRef(false);
  const latest = useRef({ onClose, onFit });
  latest.current = { onClose, onFit };

  function close(restoreFocus: boolean) {
    if (closed.current) return;
    closed.current = true;
    latest.current.onClose(restoreFocus);
  }

  useEffect(() => {
    inputRef.current?.focus();
    const unsubscribe = subscribe((reply) =>
      dispatch({ type: "reply", reply }),
    );
    const onBlur = () => close(false);
    window.addEventListener("blur", onBlur);
    return () => {
      unsubscribe();
      window.removeEventListener("blur", onBlur);
    };
    // Runs once: the box lives as long as this window.
  }, []);

  useEffect(() => {
    const root = rootRef.current;
    if (!root || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() =>
      latest.current.onFit(Math.ceil(root.getBoundingClientRect().height)),
    );
    observer.observe(root);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!state.done) return;
    const timer = window.setTimeout(() => close(true), ADDED_MS);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close(true);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("keydown", onKey);
    };
  }, [state.done]);

  useEffect(() => {
    listRef.current
      ?.querySelector('[aria-selected="true"]')
      ?.scrollIntoView?.({ block: "nearest" });
  }, [state.mark, state.results]);

  useLayoutEffect(() => {
    const open = state.menu;
    const menu = menuRef.current;
    const chip = open ? chipRefs.current[open] : null;
    const card = cardRef.current;
    if (!open || !menu || !chip || !card) {
      setDrop({ down: false, room: 0 });
      return;
    }
    const chipBox = chip.getBoundingClientRect();
    const cardBox = card.getBoundingClientRect();
    // Measured like the chip and card: the card's zoom is in it.
    const height = menu.getBoundingClientRect().height;
    if (chipBox.top - cardBox.top >= height + MENU_GAP) {
      setDrop({ down: false, room: 0 });
      return;
    }
    const bottom = chipBox.bottom + MENU_GAP + height;
    setDrop({
      down: true,
      room: Math.max(0, Math.ceil(bottom - cardBox.bottom)),
    });
  }, [state.menu]);

  // An open menu takes the keys, and closes on a click anywhere else.
  useEffect(() => {
    if (!state.menu) return;
    const open = state.menu;
    menuRef.current?.focus();
    const onDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (
        menuRef.current?.contains(target) ||
        chipRefs.current[open]?.contains(target)
      )
        return;
      dispatch({ type: "menu", menu: null });
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [state.menu]);

  const query = state.text.trim();
  const fresh =
    state.pending === null && state.shown === query && state.results.length > 0;
  const busy = state.picking !== null;
  const markedGame = state.results[state.mark] ?? null;
  const nothingChosen =
    state.choice.status === null && state.choice.shelfIds.length === 0;
  const shelfName = (id: string) =>
    shelves.find((shelf) => shelf.id === id)?.name;
  const chosenShelves = state.choice.shelfIds.flatMap((id) => {
    const name = shelfName(id);
    return name === undefined ? [] : [{ id, name }];
  });

  function add() {
    if (!fresh || busy) return;
    const game = state.results[state.mark];
    if (!game) return;
    if (game.inLibrary && nothingChosen) {
      dispatch({ type: "already", name: game.name });
      return;
    }
    dispatch({ type: "pick", igdbId: game.igdbId });
    onPick(game.igdbId, state.choice);
  }

  function enter() {
    if (busy) return;
    if (fresh) {
      add();
      return;
    }
    if (!isSearchableGameQuery(query) || state.pending === query) return;
    dispatch({ type: "search", query });
    onSearch(query);
  }

  function openMenu(menu: Menu) {
    if (state.menu === menu) {
      dispatch({ type: "menu", menu: null });
      return;
    }
    const mark =
      menu === "status"
        ? Math.max(0, STATUS_CHOICES.indexOf(state.choice.status))
        : 0;
    dispatch({ type: "menu", menu, mark });
  }

  /** A status closes its menu and goes back to the field, so Enter adds. A
   *  shelf is ticked and the menu stays. */
  function choose(index: number) {
    if (state.menu === "status") {
      dispatch({ type: "status", status: STATUS_CHOICES[index] ?? null });
      dispatch({ type: "menu", menu: null });
      inputRef.current?.focus();
    } else if (state.menu === "shelf") {
      const shelf = shelves[index];
      if (shelf) dispatch({ type: "shelf", id: shelf.id });
    }
  }

  function closeMenu() {
    const open = state.menu;
    dispatch({ type: "menu", menu: null });
    if (open) chipRefs.current[open]?.focus();
  }

  const notice = state.notice ? (
    <p
      role="status"
      className={clsx(
        "relative shrink-0 text-xs",
        state.notice.kind === "error" ? "text-danger" : "text-text-muted",
      )}
    >
      {state.notice.kind === "none"
        ? label(
            "No matching games found. Try the English title or another spelling.",
          )
        : state.notice.kind === "already"
          ? label("{{name}} is already in your library.", state.notice.name)
          : state.notice.text}
    </p>
  ) : null;

  const ambient = state.done?.game ?? markedGame;

  return (
    <div ref={rootRef} className="w-full p-1">
      <div ref={cardRef} className="quick-note-card quick-add-card relative">
        {ambient?.coverUrl ? <Ambient url={ambient.coverUrl} /> : null}
        <div className="desktop-overlay-kicker relative shrink-0">
          {label("Quick add game")}
        </div>
        {state.done ? (
          <Done
            game={state.done.game}
            title={label(
              state.done.updated ? "{{name}} updated" : "{{name}} added",
              state.done.game.name,
            )}
            detail={label(
              state.done.updated
                ? "It was already in My Games."
                : "It's in My Games now.",
            )}
            status={state.choice.status}
            statusText={
              state.choice.status ? statusLabel(state.choice.status) : null
            }
            shelves={chosenShelves}
          />
        ) : (
          <>
            <div className="relative shrink-0">
              <Search
                size={18}
                aria-hidden
                className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-text-faint"
              />
              <input
                ref={inputRef}
                value={state.text}
                maxLength={200}
                aria-label={label("Search by game title or IGDB ID")}
                placeholder={label("Search by game title or IGDB ID")}
                onChange={(event) =>
                  dispatch({ type: "type", text: event.target.value })
                }
                onKeyDown={(event) => {
                  if (event.key === "Escape") {
                    event.preventDefault();
                    close(true);
                  } else if (
                    event.key === "Enter" &&
                    !event.nativeEvent.isComposing
                  ) {
                    event.preventDefault();
                    enter();
                  } else if (
                    event.key === "ArrowDown" ||
                    event.key === "ArrowUp"
                  ) {
                    event.preventDefault();
                    dispatch({
                      type: "move",
                      by: event.key === "ArrowDown" ? 1 : -1,
                    });
                  }
                }}
                className="h-[46px] w-full rounded-[13px] border border-border bg-bg/85 pl-[42px] pr-10 text-[15px] text-text outline-none placeholder:text-text-faint focus:border-accent focus:ring-[3px] focus:ring-accent/25"
              />
              {state.pending !== null ? (
                <span
                  role="status"
                  aria-label={label("Searching…")}
                  className="absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin rounded-full border-2 border-accent/25 border-t-accent"
                />
              ) : null}
            </div>
            {state.results.length === 0 ? notice : null}
            {state.results.length > 0 ? (
              <div
                ref={listRef}
                role="listbox"
                aria-label={label("Search results")}
                // A scrolling list takes Tab otherwise; the field owns ↑↓.
                tabIndex={-1}
                className="relative -mx-1.5 grid min-h-0 flex-initial content-start gap-1 overflow-y-auto px-1.5"
              >
                {state.results.map((game, index) => {
                  const marked = index === state.mark;
                  const platforms = formatSearchPlatforms(game.platforms, 3, {
                    locale: payload.locale ?? undefined,
                    translateTerm: (term) => label(term),
                  });
                  return (
                    <button
                      key={game.igdbId}
                      type="button"
                      role="option"
                      aria-selected={marked}
                      // Tab goes from the field to "Add as".
                      tabIndex={-1}
                      // The field keeps the focus, so Enter still adds.
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => dispatch({ type: "mark", index })}
                      className={clsx(
                        "relative flex items-center gap-3 rounded-[11px] border py-1.5 pl-2 pr-2.5 text-left transition",
                        marked
                          ? "border-accent/55 bg-accent/10"
                          : "border-transparent hover:bg-surface-hover/70",
                      )}
                    >
                      {marked ? (
                        <span
                          aria-hidden
                          className="absolute -left-px bottom-2.5 top-2.5 w-[3px] rounded-r bg-accent"
                        />
                      ) : null}
                      <Cover game={game} faded={game.inLibrary} />
                      <span className="min-w-0 flex-1">
                        <span
                          className={clsx(
                            "block truncate text-sm font-semibold text-text",
                            game.inLibrary && "opacity-55",
                          )}
                        >
                          {game.name}
                        </span>
                        {game.releaseYear || platforms ? (
                          <span
                            className="block truncate text-xs text-text-muted"
                            title={platforms?.tooltip}
                          >
                            {game.releaseYear ? String(game.releaseYear) : ""}
                            {game.releaseYear && platforms ? " · " : ""}
                            {platforms?.summary ?? ""}
                          </span>
                        ) : null}
                      </span>
                      {game.inLibrary ? (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-surface-hover px-2 py-0.5 text-[11px] font-semibold text-text-muted">
                          <Check size={11} strokeWidth={3} aria-hidden />
                          {label("In your library")}
                        </span>
                      ) : marked ? (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-accent px-2 py-0.5 text-[11px] font-semibold text-accent-fg">
                          <CornerDownLeft
                            size={11}
                            strokeWidth={2.5}
                            aria-hidden
                          />
                          {label("Add")}
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            ) : null}
            {state.results.length > 0 ? notice : null}
            <div className="relative mt-auto flex shrink-0 items-center gap-2 border-t border-border/70 pt-2.5">
              <span className="mr-0.5 text-[11px] font-bold uppercase tracking-[0.08em] text-text-faint">
                {label("Add as")}
              </span>
              <div className="relative">
                <Chip
                  kind="status"
                  open={state.menu === "status"}
                  muted={state.choice.status === null}
                  buttonRef={(element) => (chipRefs.current.status = element)}
                  onClick={() => openMenu("status")}
                  icon={
                    state.choice.status ? (
                      <GameStatusIcon status={state.choice.status} />
                    ) : (
                      <CircleDashed size={14} aria-hidden />
                    )
                  }
                >
                  {statusLabel(state.choice.status)}
                </Chip>
                {state.menu === "status" ? (
                  <MenuPanel
                    menuRef={menuRef}
                    down={drop.down}
                    label={label("Add as")}
                    count={STATUS_CHOICES.length}
                    mark={state.menuMark}
                    onMove={(by) =>
                      dispatch({
                        type: "menuMove",
                        by,
                        count: STATUS_CHOICES.length,
                      })
                    }
                    onChoose={() => choose(state.menuMark)}
                    onEscape={closeMenu}
                  >
                    {STATUS_CHOICES.map((status, index) => (
                      <MenuRow
                        key={status ?? "none"}
                        role="menuitemradio"
                        checked={state.choice.status === status}
                        marked={index === state.menuMark}
                        divider={index === 0}
                        onClick={() => choose(index)}
                        icon={
                          status ? (
                            <GameStatusIcon status={status} />
                          ) : (
                            <CircleDashed
                              size={14}
                              aria-hidden
                              className="text-text-muted"
                            />
                          )
                        }
                      >
                        {statusLabel(status)}
                      </MenuRow>
                    ))}
                  </MenuPanel>
                ) : null}
              </div>
              {shelves.length > 0 ? (
                <div className="relative">
                  <Chip
                    kind="shelf"
                    open={state.menu === "shelf"}
                    muted={chosenShelves.length === 0}
                    buttonRef={(element) => (chipRefs.current.shelf = element)}
                    onClick={() => openMenu("shelf")}
                    icon={
                      <FolderHeart
                        size={14}
                        aria-hidden
                        className={
                          chosenShelves.length ? "text-accent" : undefined
                        }
                      />
                    }
                  >
                    <span className="max-w-[150px] truncate">
                      {chosenShelves[0]?.name ?? label("No shelf")}
                    </span>
                    {chosenShelves.length > 1 ? (
                      <span className="rounded-full bg-accent/20 px-1.5 text-[11px] text-accent">
                        +{chosenShelves.length - 1}
                      </span>
                    ) : null}
                  </Chip>
                  {state.menu === "shelf" ? (
                    <MenuPanel
                      menuRef={menuRef}
                      down={drop.down}
                      label={label("Add as")}
                      count={shelves.length}
                      mark={state.menuMark}
                      onMove={(by) =>
                        dispatch({
                          type: "menuMove",
                          by,
                          count: shelves.length,
                        })
                      }
                      onChoose={() => choose(state.menuMark)}
                      onEscape={closeMenu}
                      footer={label(
                        "Shelves that fill themselves from filters aren't listed.",
                      )}
                    >
                      {shelves.map((shelf, index) => {
                        const on = state.choice.shelfIds.includes(shelf.id);
                        return (
                          <MenuRow
                            key={shelf.id}
                            role="menuitemcheckbox"
                            checked={on}
                            marked={index === state.menuMark}
                            onClick={() => choose(index)}
                            icon={
                              <span
                                aria-hidden
                                className={clsx(
                                  "grid h-[15px] w-[15px] shrink-0 place-items-center rounded border-[1.5px]",
                                  on
                                    ? "border-accent bg-accent text-accent-fg"
                                    : "border-text-faint",
                                )}
                              >
                                {on ? <Check size={11} strokeWidth={3} /> : null}
                              </span>
                            }
                          >
                            {shelf.name}
                          </MenuRow>
                        );
                      })}
                    </MenuPanel>
                  ) : null}
                </div>
              ) : null}
              <div className="flex-1" />
              <button
                type="button"
                disabled={!fresh || busy}
                onMouseDown={(event) => event.preventDefault()}
                onClick={add}
                className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-[9px] bg-accent pl-3.5 pr-2.5 text-[13px] font-bold text-accent-fg hover:bg-accent-hover disabled:cursor-default disabled:opacity-40"
              >
                {label(
                  markedGame?.inLibrary && fresh ? "Update game" : "Add game",
                )}
                <kbd
                  aria-hidden
                  className="rounded-[5px] bg-accent-fg/15 px-1 py-px font-mono text-[10px] font-semibold"
                >
                  ↵
                </kbd>
              </button>
            </div>
            <footer className="relative flex shrink-0 flex-wrap gap-x-3.5 gap-y-1 text-[11px] text-text-faint">
              <KeyHint keys={["↵"]} text={label("search, then add")} />
              <KeyHint keys={["↑", "↓"]} text={label("pick")} />
              <KeyHint
                // i18n-exempt: key caps, printed on the keyboard
                keys={["Esc"]}
                text={label("close")}
              />
            </footer>
          </>
        )}
      </div>
      {/* Room for a menu below the card. A spacer, not padding: the window
          follows the root's content height. */}
      {drop.room ? <div aria-hidden style={{ height: drop.room }} /> : null}
    </div>
  );
}

/** The marked game's cover, blurred, behind the top of the card. */
function Ambient({ url }: { url: string }) {
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute inset-0 overflow-hidden rounded-[17px]"
    >
      <div
        className="absolute -right-10 -top-16 h-60 w-80 bg-cover bg-center opacity-30 blur-[38px] saturate-[1.3] [mask-image:radial-gradient(closest-side,#000_30%,transparent)]"
        style={{ backgroundImage: `url("${url.replaceAll('"', "%22")}")` }}
      />
    </div>
  );
}

function Chip({
  kind,
  open,
  muted,
  icon,
  children,
  onClick,
  buttonRef,
}: {
  kind: Menu;
  open: boolean;
  muted: boolean;
  icon: ReactNode;
  children: ReactNode;
  onClick: () => void;
  buttonRef: (element: HTMLButtonElement | null) => void;
}) {
  return (
    <button
      ref={buttonRef}
      type="button"
      data-add-as={kind}
      aria-haspopup="menu"
      aria-expanded={open}
      onClick={onClick}
      className={clsx(
        "inline-flex h-[30px] items-center gap-1.5 whitespace-nowrap rounded-[9px] border bg-surface pl-2.5 pr-2 text-[12.5px] font-semibold outline-none transition hover:bg-surface-hover focus-visible:border-accent focus-visible:ring-[3px] focus-visible:ring-accent/25",
        open ? "border-accent ring-[3px] ring-accent/25" : "border-border",
        muted ? "text-text-muted" : "text-text",
      )}
    >
      {icon}
      {children}
      <ChevronDown size={14} aria-hidden className="text-text-faint" />
    </button>
  );
}

/** A menu above its chip, or below it (`down`). It holds the focus; the
 *  arrows move the mark, Enter or Space picks, Esc closes it. */
function MenuPanel({
  menuRef,
  down,
  label,
  count,
  mark,
  onMove,
  onChoose,
  onEscape,
  footer,
  children,
}: {
  menuRef: RefObject<HTMLDivElement | null>;
  down: boolean;
  label: string;
  count: number;
  mark: number;
  onMove: (by: 1 | -1) => void;
  onChoose: () => void;
  onEscape: () => void;
  footer?: string;
  children: ReactNode;
}) {
  return (
    <div
      ref={menuRef}
      role="menu"
      tabIndex={-1}
      aria-label={label}
      onKeyDown={(event) => {
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault();
          if (count > 0) onMove(event.key === "ArrowDown" ? 1 : -1);
        } else if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          if (mark < count) onChoose();
        } else if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          onEscape();
        }
      }}
      className={clsx(
        "absolute left-0 z-10 min-w-[220px] rounded-xl border border-border bg-surface p-[5px] shadow-raised outline-none",
        down ? "top-[calc(100%+6px)]" : "bottom-[calc(100%+6px)]",
      )}
    >
      <div className="max-h-[236px] overflow-y-auto">{children}</div>
      {footer ? (
        <p className="mx-0.5 mt-1 border-t border-border px-2 pb-0.5 pt-1.5 text-[11px] text-text-faint">
          {footer}
        </p>
      ) : null}
    </div>
  );
}

function MenuRow({
  role,
  checked,
  marked,
  divider,
  icon,
  children,
  onClick,
}: {
  role: "menuitemradio" | "menuitemcheckbox";
  checked: boolean;
  marked: boolean;
  divider?: boolean;
  icon: ReactNode;
  children: ReactNode;
  onClick: () => void;
}) {
  return (
    <>
      <button
        type="button"
        role={role}
        aria-checked={checked}
        tabIndex={-1}
        onMouseDown={(event) => event.preventDefault()}
        onClick={onClick}
        className={clsx(
          "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-[13px] font-medium text-text hover:bg-surface-hover",
          marked && "bg-surface-hover",
        )}
      >
        {icon}
        <span className="min-w-0 flex-1 truncate">{children}</span>
        {role === "menuitemradio" && checked ? (
          <Check
            size={14}
            strokeWidth={3}
            aria-hidden
            className="text-accent"
          />
        ) : null}
      </button>
      {divider ? <hr className="mx-0.5 my-1 border-border" /> : null}
    </>
  );
}

function KeyHint({ keys, text }: { keys: string[]; text: string }) {
  return (
    <span className="inline-flex items-center gap-1">
      {keys.map((key) => (
        <kbd
          key={key}
          className="min-w-[18px] rounded-[5px] border border-b-2 border-border bg-surface px-1 text-center font-mono text-[10px] font-semibold text-text-muted"
        >
          {key}
        </kbd>
      ))}
      <span className="ml-0.5">{text}</span>
    </span>
  );
}

/** The added game: its cover with a tick, and what it got. */
function Done({
  game,
  title,
  detail,
  status,
  statusText,
  shelves,
}: {
  game: QuickAddGame;
  title: string;
  detail: string;
  status: GameStatus | null;
  statusText: string | null;
  shelves: { id: string; name: string }[];
}) {
  return (
    <div className="relative flex flex-col items-center gap-2.5 pb-2.5 pt-4 text-center">
      <div className="relative">
        <Cover game={game} large />
        <span className="absolute -bottom-2.5 -right-3 grid h-8 w-8 place-items-center rounded-full bg-success text-[#06140b] shadow-[0_0_0_4px_rgb(var(--color-surface))]">
          <Check size={16} strokeWidth={3} aria-hidden />
        </span>
      </div>
      <strong className="mt-1.5 text-base font-semibold text-text">
        {title}
      </strong>
      {status || shelves.length ? (
        <div className="flex flex-wrap justify-center gap-1.5">
          {status ? (
            <span className="inline-flex h-[26px] items-center gap-1.5 rounded-[9px] border border-border bg-surface px-2.5 text-[12.5px] font-semibold text-text">
              <GameStatusIcon status={status} />
              {statusText}
            </span>
          ) : null}
          {shelves.map((shelf) => (
            <span
              key={shelf.id}
              className="inline-flex h-[26px] items-center gap-1.5 rounded-[9px] border border-border bg-surface px-2.5 text-[12.5px] font-semibold text-text"
            >
              <FolderHeart size={14} aria-hidden className="text-accent" />
              {shelf.name}
            </span>
          ))}
        </div>
      ) : null}
      <span className="text-xs text-text-muted">{detail}</span>
    </div>
  );
}

/** A result's cover, grey when it has none or it fails to load. */
function Cover({
  game,
  large,
  faded,
}: {
  game: QuickAddGame;
  large?: boolean;
  faded?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  const size = large
    ? "h-28 w-[84px] rounded-[10px] shadow-[0_12px_30px_rgba(0,0,0,0.5)]"
    : "h-20 w-[60px] rounded-lg shadow-[0_2px_6px_rgba(0,0,0,0.35)]";
  return game.coverUrl && !failed ? (
    <img
      src={game.coverUrl}
      alt=""
      onError={() => setFailed(true)}
      className={clsx("shrink-0 object-cover", size, faded && "opacity-55")}
    />
  ) : (
    <span
      className={clsx("shrink-0 bg-surface-hover", size, faded && "opacity-55")}
    />
  );
}
