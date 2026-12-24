import { RotateCcw, Share2, SkipForward, X } from "lucide-react";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  emptyResult,
  gameTitle,
  listText,
  moveGame,
  placeOf,
  rankedCount,
  skipGame,
  type ListGame,
  type ListResult,
  type OnlineList,
} from "@playcounter/core/onlineList";
import { appLanguage, appLocale, getT } from "../i18n";
import { cn } from "../ui/cn";
import { TierRows, useTierBoard } from "../ui/TierBoard";
import { CompareView, ResultRows } from "./CompareView";
import { ListCover } from "./ListCover";
import {
  listLink,
  readDraft,
  reportListEvent,
  saveDraft,
  type ListEvent,
} from "./listPage";
import "./listButtons.css";
import { ShareDialog, type ListApp } from "./ShareDialog";
import { toneOf } from "./tones";

const t = getT("officialLists");
const board = getT("tierList");

/* An Official List to fill in (docs/online-konten/umsetzungsplan.md, step 1):
   the board, the games without a tier, and with a shared link somebody
   else's list beside the player's own. No account; nothing of the result
   leaves the browser. */

type Entry = { key: string; index: number; game: ListGame; tier?: string };
type View = "theirs" | "mine" | "compare";

const number = (value: number) => value.toLocaleString(appLocale());

function useMedia(media: string) {
  const [matches, setMatches] = useState(
    () => window.matchMedia(media).matches,
  );
  useEffect(() => {
    const query = window.matchMedia(media);
    const update = () => setMatches(query.matches);
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, [media]);
  return matches;
}

function Notice({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-border bg-surface px-4 py-3 text-[15px] text-text">
      {children}
    </div>
  );
}

export function OfficialListPage({
  list,
  shared = null,
  original = null,
  brokenLink = false,
  newerEdition = false,
  app,
}: {
  list: OnlineList;
  /** The result in the link that opened the page. */
  shared?: ListResult | null;
  /** How the player who shared the list ranked it, when `shared` is somebody
   *  else's answer. */
  original?: ListResult | null;
  /** The link had a result that can't be read. */
  brokenLink?: boolean;
  newerEdition?: boolean;
  /** Inside the desktop app: what the app does its own way. */
  app?: ListApp;
}) {
  const [mine, setMine] = useState(() => readDraft(list) ?? emptyResult(list));
  const [view, setView] = useState<View>(shared ? "theirs" : "mine");
  const [selected, setSelected] = useState<number | null>(null);
  const [deleted, setDeleted] = useState<ListResult | null>(null);
  const [sharing, setSharing] = useState(false);
  const [kept, setKept] = useState(true);
  const narrow = useMedia("(max-width: 700px)");
  const touch = useMedia("(pointer: coarse)");
  const sheetRef = useRef<HTMLDivElement>(null);

  const reported = useRef(new Set<ListEvent>());
  const report = (event: ListEvent) => {
    if (reported.current.has(event)) return;
    reported.current.add(event);
    reportListEvent(list, event);
  };

  const change = (next: ListResult) => {
    if (!rankedCount(mine) && rankedCount(next)) report("started");
    setMine(next);
    setDeleted(null);
    setKept(saveDraft(list, next));
  };

  const language = appLanguage();
  const tierName = (tier: number) => listText(list.tiers[tier].name, language);
  const entries = useMemo(
    () =>
      list.games.map((game, index): Entry => {
        const tier = placeOf(mine, index);
        return {
          key: String(index),
          index,
          game,
          ...(tier === null ? {} : { tier: list.tiers[tier].id }),
        };
      }),
    [list, mine],
  );
  const rows = Object.fromEntries(
    list.tiers.map((tier, index) => [
      tier.id,
      mine.tiers[index].map((game) => entries[game]),
    ]),
  );
  const open = entries.filter(
    (entry) => !entry.tier && !mine.skipped.includes(entry.index),
  );
  const skipped = mine.skipped.map((game) => entries[game]);
  const ranked = rankedCount(mine);
  const indexOf = (tier: string) =>
    list.tiers.findIndex((entry) => entry.id === tier);

  /** 1, 2, 3 … for the tiers in their order, and a tier's own letter. */
  const tierOfKey = (key: string) => {
    if (key === "Delete" || key === "Backspace") return null;
    return (
      list.tiers[Number(key) - 1]?.id ??
      list.tiers.find((tier) => tier.id === key.toLowerCase())?.id
    );
  };

  /** After a choice in the sheet the next game without a tier comes up, so a
   *  whole list is one tap per game. */
  const next = (from: number) => {
    const others = open.filter((entry) => entry.index !== from);
    const following = others.find((entry) => entry.index > from) ?? others[0];
    const wasOpen = open.some((entry) => entry.index === from);
    if (wasOpen && following) setSelected(following.index);
    else close();
  };
  const close = () => {
    const game = selected;
    setSelected(null);
    // The focus goes back to the game it came from.
    if (sheetRef.current?.contains(document.activeElement))
      requestAnimationFrame(() =>
        tierBoard.rootRef.current
          ?.querySelector<HTMLElement>(`[data-game="${game}"]`)
          ?.focus(),
      );
  };
  const choose = (game: number, tier: number | null) => {
    if (tier === null || placeOf(mine, game) !== tier)
      change(moveGame(mine, game, tier));
    if (tier === null) close();
    else next(game);
  };

  const tierBoard = useTierBoard<string, Entry>({
    tiers: list.tiers.map((tier, index) => ({
      id: tier.id,
      name: tierName(index),
      tone: toneOf(tier.color),
    })),
    rows,
    pool: open,
    others: skipped,
    labelWidth: narrow
      ? 84
      : list.tiers.some((_, index) => tierName(index).length > 1)
        ? 144
        : 84,
    // In the app the list fills the window, on the website the page scrolls.
    coverSize: app ? undefined : narrow ? 84 : 112,
    // A mouse drags; a finger scrolls the page and its tap opens the sheet.
    touchDrag: false,
    tierOfKey,
    keysOff: () => sharing,
    describe: (entry) => ({
      title: gameTitle(entry.game),
      label: entry.tier
        ? board("{{game}}, tier {{tier}}", {
            game: gameTitle(entry.game),
            tier: tierName(indexOf(entry.tier)),
          })
        : board("{{game}}, unranked", { game: gameTitle(entry.game) }),
      badge:
        selected === entry.index ? (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 rounded-[inherit] shadow-[inset_0_0_0_3px_rgb(var(--color-accent))]"
          />
        ) : null,
    }),
    picture: (entry, className) => (
      <ListCover game={entry.game} className={className} />
    ),
    onOpen: (entry) => setSelected(entry.index),
    // A mouse only drags; its right button brings up the sheet, with Skip.
    onMenu: (entry) => setSelected(entry.index),
    removal: (entry) =>
      entry.tier
        ? {
            label: t("Back to Unranked"),
            run: () => change(moveGame(mine, entry.index, null)),
          }
        : mine.skipped.includes(entry.index)
          ? null
          : {
              label: t("Skip, don't know it"),
              run: () => change(skipGame(mine, entry.index)),
            },
    onTier: (entry, tier) =>
      change(moveGame(mine, entry.index, tier === null ? null : indexOf(tier))),
    onDrop: (entry, to) =>
      change(
        moveGame(
          mine,
          entry.index,
          to.tier === null ? null : indexOf(to.tier),
          to.index,
        ),
      ),
  });

  // The sheet covers the page's end: room to scroll the last covers up.
  const [sheetHeight, setSheetHeight] = useState(0);
  const sheetOpen = view === "mine" && selected !== null;
  useLayoutEffect(() => {
    setSheetHeight(
      sheetOpen && !app ? (sheetRef.current?.offsetHeight ?? 0) : 0,
    );
  }, [sheetOpen, selected, narrow]);
  useEffect(() => {
    if (sheetOpen)
      sheetRef.current
        ?.querySelector<HTMLElement>("[data-tier-choice]")
        ?.focus({
          preventScroll: true,
        });
  }, [sheetOpen]);

  const current = selected === null ? null : entries[selected];
  const done = ranked > 0 && open.length === 0;
  const views: [View, string][] = [
    ["theirs", t("Shared list")],
    ["mine", t("Your list")],
    ["compare", t("Compare")],
  ];

  /** In the app the window stays put and what is long scrolls in it. */
  const scrolls =
    app && "relative min-h-0 flex-1 overflow-y-auto [scrollbar-width:thin]";
  const progress = (
    <p
      role="status"
      className={
        app ? "text-[13px] text-text-muted" : "min-w-[160px] flex-1 text-[15px]"
      }
    >
      {done
        ? t("All done! Share your list and see what the others say.")
        : board("{{ranked}} of {{count, number}} ranked", {
            ranked: number(ranked),
            count: list.games.length,
          })}
    </p>
  );
  const share = (
    <button
      type="button"
      disabled={!ranked}
      onClick={() => setSharing(true)}
      className="list-button list-button-primary"
      style={app ? { minHeight: 36 } : undefined}
    >
      <Share2 size={18} aria-hidden="true" />
      {board("Share")}
    </button>
  );

  return (
    <div
      ref={tierBoard.rootRef}
      className={
        app
          ? "flex min-h-0 flex-col gap-3"
          : "grid grid-cols-[minmax(0,1fr)] gap-4"
      }
      style={{ paddingBottom: sheetHeight || undefined }}
    >
      {app ? (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          {app.heading}
          {view === "mine" ? progress : null}
          <div className="ml-auto flex items-center gap-2.5">
            {app.extra(mine)}
            {view === "mine" ? share : null}
          </div>
        </div>
      ) : null}
      {newerEdition ? (
        <Notice>
          <span className="flex-1">
            {t("This is an older edition of the list.")}
          </span>
          <a href={listLink(list)}>{t("Open the newest one")}</a>
        </Notice>
      ) : null}
      {brokenLink ? (
        <Notice>
          {t(
            "This link doesn't hold a complete list. You can fill in your own.",
          )}
        </Notice>
      ) : null}

      {shared ? (
        <div
          role="group"
          aria-label={t("Which list to show")}
          className="flex w-full overflow-hidden rounded-xl border border-border sm:w-fit"
        >
          {views.map(([id, name]) => (
            <button
              key={id}
              type="button"
              aria-pressed={view === id}
              onClick={() => {
                setSelected(null);
                setView(id);
              }}
              className={cn(
                "min-h-[44px] flex-1 border-border px-4 sm:whitespace-nowrap text-[15px] font-semibold [&:not(:first-child)]:border-l",
                view === id
                  ? "bg-accent-tint text-accent-ink"
                  : "text-text-muted hover:bg-surface-hover hover:text-text",
              )}
            >
              {name}
            </button>
          ))}
        </div>
      ) : null}

      {view === "theirs" && shared ? (
        <div className={cn("grid content-start gap-4", scrolls)}>
          <Notice>
            <span className="min-w-[200px] flex-1">
              {t(
                "Someone shared this list with you. Rank the games yourself, then compare.",
              )}
            </span>
            <button
              type="button"
              onClick={() => setView("mine")}
              className="list-button list-button-primary"
            >
              {ranked ? t("Continue your list") : t("Rank them yourself")}
            </button>
          </Notice>
          <ResultRows list={list} result={shared} label={t("Shared list")} />
        </div>
      ) : null}
      {view === "compare" && shared ? (
        <div className={scrolls}>
          {/* The player who shared the list has no ranking in this browser. */}
          {original && !ranked ? (
            <CompareView list={list} mine={original} theirs={shared} original />
          ) : (
            <CompareView list={list} mine={mine} theirs={shared} />
          )}
        </div>
      ) : null}

      {view === "mine" ? (
        <>
          {app ? null : (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5">
              {progress}
              {share}
            </div>
          )}

          <div
            className={
              app
                ? "grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_minmax(224px,320px)] gap-3"
                : "grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_320px]"
            }
          >
            <TierRows
              board={tierBoard}
              label={board("Tier list")}
              className={
                app &&
                "min-h-0 overflow-y-auto overscroll-contain [scrollbar-width:thin]"
              }
              hint={
                ranked
                  ? null
                  : touch
                    ? t("Tap a game, then pick its tier.")
                    : t(
                        "Drag a game here, or hover over it and press 1 to {{last}}.",
                        { last: list.tiers.length },
                      )
              }
            />
            {/* Beside the board while its end is scrolled to. */}
            <div
              className={
                app
                  ? "flex min-h-0 flex-col gap-3"
                  : "grid gap-4 lg:sticky lg:top-[88px] lg:max-h-[calc(100dvh-104px)] lg:overflow-y-auto lg:[scrollbar-width:thin]"
              }
            >
              <section
                aria-labelledby="list-open"
                data-drop=""
                className={cn(
                  "rounded-xl border border-border bg-surface p-3",
                  app && "flex min-h-0 flex-1 flex-col",
                  tierBoard.target?.tier === null &&
                    "border-accent bg-surface-hover",
                )}
              >
                <h2 id="list-open" className="mb-2.5 text-base font-bold">
                  {board("Unranked")}
                  <span className="ml-2 font-medium tabular-nums text-text-muted">
                    {number(open.length)}
                  </span>
                </h2>
                <div
                  className={cn(
                    "flex min-h-[84px] flex-wrap content-start gap-1.5",
                    app && "overflow-y-auto [scrollbar-width:thin]",
                  )}
                >
                  {tierBoard
                    .rowOf(null)
                    .map((entry) =>
                      tierBoard.coverButton(entry, narrow ? 96 : 112),
                    )}
                </div>
              </section>
              {skipped.length ? (
                <section
                  aria-labelledby="list-skipped"
                  className="rounded-xl border border-border/60 p-3"
                >
                  <h2 id="list-skipped" className="mb-2.5 text-base font-bold">
                    {t("Skipped")}
                    <span className="ml-2 font-medium tabular-nums text-text-muted">
                      {number(skipped.length)}
                    </span>
                  </h2>
                  <div className="flex flex-wrap gap-1.5 opacity-70">
                    {skipped.map((entry) => tierBoard.coverButton(entry, 72))}
                  </div>
                </section>
              ) : null}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-text-muted">
            {deleted ? (
              <>
                <span role="status">{t("Draft deleted.")}</span>
                <button
                  type="button"
                  onClick={() => change(deleted)}
                  className="list-link"
                >
                  {t("Undo")}
                </button>
              </>
            ) : ranked || skipped.length ? (
              <>
                <span>
                  {kept
                    ? app
                      ? t(
                          "Your list is saved on this PC, so you can continue later.",
                        )
                      : t(
                          "Your list is saved in this browser, so you can continue later.",
                        )
                    : t(
                        "This browser doesn't save anything here. Your list is gone when you close the page.",
                      )}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const before = mine;
                    change(emptyResult(list));
                    setDeleted(before);
                    setSelected(null);
                  }}
                  className="list-link"
                >
                  {t("Delete draft")}
                </button>
              </>
            ) : null}
          </div>
        </>
      ) : null}

      {sheetOpen && current ? (
        <div
          ref={sheetRef}
          role="dialog"
          aria-label={t("Pick a tier for {{game}}", {
            game: gameTitle(current.game),
          })}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              close();
              return;
            }
            if (event.ctrlKey || event.metaKey || event.altKey) return;
            const tier = tierOfKey(event.key);
            if (tier) {
              event.preventDefault();
              choose(current.index, indexOf(tier));
            }
          }}
          className={cn(
            "fixed inset-x-0 z-40 mx-auto max-w-[720px] border border-border bg-surface p-3 shadow-[0_-16px_48px_rgb(0_0_0/0.6)] sm:p-4",
            // The app fades its pages out at the window's bottom.
            app
              ? "bottom-10 rounded-2xl"
              : "bottom-0 rounded-t-2xl border-b-0 pb-[max(12px,env(safe-area-inset-bottom))]",
          )}
        >
          <div className="flex items-center gap-3">
            <ListCover
              key={current.key}
              game={current.game}
              className="h-[84px] w-[63px] shrink-0 rounded-md"
            />
            <div className="min-w-0 flex-1">
              <b className="block text-[17px] leading-snug text-text">
                {gameTitle(current.game)}
              </b>
              {current.game.year ? (
                <span className="text-sm text-text-muted">
                  {current.game.year}
                </span>
              ) : null}
            </div>
            <button
              type="button"
              aria-label={t("Close")}
              onClick={close}
              className="grid h-11 w-11 shrink-0 place-items-center self-start rounded-lg text-text-muted hover:bg-surface-hover hover:text-text"
            >
              <X size={20} aria-hidden="true" />
            </button>
          </div>
          <div
            className="mt-3 grid auto-cols-fr grid-flow-row grid-cols-[repeat(auto-fit,minmax(min(100%,var(--choice)),1fr))] gap-2 [--choice:120px] data-[short=true]:[--choice:52px]"
            data-short={list.tiers.every(
              (_, index) => tierName(index).length === 1,
            )}
          >
            {list.tiers.map((tier, index) => (
              <button
                key={tier.id}
                type="button"
                data-tier-choice={tier.id}
                aria-pressed={current.tier === tier.id}
                onClick={() => choose(current.index, index)}
                style={{ background: tier.color }}
                className="min-h-[52px] rounded-xl px-2 text-[16px] font-extrabold leading-tight text-black [overflow-wrap:anywhere] aria-pressed:shadow-[inset_0_0_0_3px_#000]"
              >
                {tierName(index)}
              </button>
            ))}
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            {mine.skipped.includes(current.index) ? null : (
              <button
                type="button"
                onClick={() => {
                  change(skipGame(mine, current.index));
                  next(current.index);
                }}
                className="list-button flex-1"
              >
                <SkipForward size={17} aria-hidden="true" />
                {t("Skip, don't know it")}
              </button>
            )}
            {current.tier || mine.skipped.includes(current.index) ? (
              <button
                type="button"
                onClick={() => choose(current.index, null)}
                className="list-button flex-1"
              >
                <RotateCcw size={17} aria-hidden="true" />
                {t("Back to Unranked")}
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {sharing ? (
        <ShareDialog
          list={list}
          result={mine}
          app={app}
          onShared={() => report("shared")}
          onClose={() => setSharing(false)}
        />
      ) : null}
    </div>
  );
}
