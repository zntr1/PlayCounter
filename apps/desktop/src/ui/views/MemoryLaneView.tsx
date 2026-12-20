import type { DiscoverGame } from "@playcounter/shared";
import clsx from "clsx";
import {
  Check,
  ExternalLink,
  Image as ImageIcon,
  Loader2,
  Play,
  Plus,
  Undo2,
  X,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { invoke } from "@tauri-apps/api/core";
import { loadGameDetails, useGameDetails } from "../../gameDetails";
import type { Pace } from "../../howLongToBeat";
import { appLocale, getT } from "../../i18n";
import {
  answerNotPlayed,
  answerPlayed,
  setFoundHours,
  takeBackNotPlayed,
  takeBackPlayed,
} from "../../memoryLane/answers";
import { fetchPlatformPage } from "../../memoryLane/api";
import {
  checkpointDue,
  fillDeck,
  isNewCard,
  type Deck,
  type LanePick,
} from "../../memoryLane/deck";
import {
  LANE_FIRST_YEAR,
  MAKER_COLORS,
  PLATFORM_PHOTO_CREDITS,
  laneLifetime,
  platformEras,
  platformImage,
  type LaneEra,
  type LanePlatform,
} from "../../memoryLane/platforms";
import {
  timeToBeatSuggestions,
  type TimeSuggestion,
} from "../../memoryLane/timeSuggestions";
import {
  closeScreenshotViewer,
  openScreenshotViewer,
  useScreenshotViewer,
} from "../../screenshots";
import { isOfflineStatus, useAppStore } from "../../store";
import { formatAnyDuration } from "../components";
import { useFocusModeWhileMounted } from "../focusMode";
import { Button, Modal, useDialogFocus } from "../primitives";

const t = getT("memoryLane");

/* Memory lane (docs/nostalgia-discover-plan.md): pick a platform and the
   years you played on it, then answer one cover at a time. Played goes
   straight into My Games; hours are asked for at the end. */

type Screen = "platforms" | "pick" | "round" | "end";
type Source = { kind: "platform"; pick: LanePick };
type Found = { game: DiscoverGame; hours: number | null };
type Answer = { game: DiscoverGame; kind: "played" | "notPlayed" | "skip" };

const thisYear = () => new Date().getFullYear();
const number = (value: number) =>
  value.toLocaleString(appLocale(), { useGrouping: false });

export function MemoryLaneView() {
  const [screen, setScreen] = useState<Screen>("platforms");
  const [pick, setPick] = useState<LanePick | null>(null);
  const [source, setSource] = useState<Source | null>(null);
  const [found, setFound] = useState<Found[]>([]);
  const [roundKey, setRoundKey] = useState(0);

  function choosePlatform(platform: LanePlatform) {
    const { from, to } = laneLifetime(platform, thisYear());
    setPick({
      platform,
      from,
      to,
      scope: pick?.scope ?? "upTo",
      order: pick?.order ?? "known",
      seed: Math.floor(Math.random() * 1_000_000),
    });
    setScreen("pick");
  }

  function startRound(next: Source) {
    setSource(next);
    setFound([]);
    setRoundKey((key) => key + 1);
    setScreen("round");
  }

  if (screen === "platforms" || (screen === "pick" && !pick))
    return <PlatformScreen onPick={choosePlatform} />;
  if (screen === "pick" && pick)
    return (
      <PickScreen
        pick={pick}
        onChange={setPick}
        onBack={() => setScreen("platforms")}
        onStart={() => startRound({ kind: "platform", pick })}
      />
    );
  if (screen === "round" && source)
    return (
      <Round
        key={roundKey}
        source={source}
        found={found}
        onFound={setFound}
        onChange={() => setScreen("platforms")}
        onDone={() => setScreen("end")}
      />
    );
  return (
    <RoundEnd
      source={source}
      found={found}
      onFound={setFound}
      onAnotherPlatform={() => setScreen("platforms")}
      onKeepGoing={() => setScreen("round")}
    />
  );
}

/* ── Step 1: the platforms, as photos, by era ─────────────────────────── */

function eraLabel(era: LaneEra) {
  switch (era) {
    case "anyTime":
      return t("Any era");
    case "upTo1999":
      return t("{{from}}–{{to}}", { from: number(1980), to: number(1999) });
    case "2000s":
      return t("{{from}}–{{to}}", { from: number(2000), to: number(2009) });
    case "2010s":
      return t("{{from}}–{{to}}", { from: number(2010), to: number(2019) });
    case "since2020":
      return t("Since {{year}}", { year: number(2020) });
  }
}

function soldText(platform: LanePlatform) {
  if (platform.key === "pc") return t("All years");
  return platform.end
    ? t("{{from}}–{{to}}", {
        from: number(platform.start),
        to: number(platform.end),
      })
    : t("Since {{year}}", { year: number(platform.start) });
}

function PlatformScreen({
  onPick,
}: {
  onPick: (platform: LanePlatform) => void;
}) {
  const [credits, setCredits] = useState(false);
  return (
    <div>
      <h2 className="text-[26px] font-bold tracking-tight text-text">
        {t("Which games did you play back then?")}
      </h2>
      <p className="mt-1 max-w-[62ch] text-sm text-text-muted">
        {t(
          "Start with what you played on. One platform per round; when it's done, you can pick the next one.",
        )}
      </p>
      {platformEras().map(({ era, platforms }) => (
        <section key={era} className="mt-7">
          <h3 className="mb-3 flex items-center gap-3.5 text-xl font-extrabold tabular-nums tracking-tight text-text after:h-px after:flex-1 after:bg-border/70">
            {eraLabel(era)}
          </h3>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(176px,1fr))] gap-3">
            {platforms.map((platform) => (
              <button
                key={platform.key}
                type="button"
                onClick={() => onPick(platform)}
                style={
                  {
                    "--maker": MAKER_COLORS[platform.maker],
                  } as CSSProperties
                }
                className="flex flex-col gap-0.5 rounded-2xl border border-border/80 bg-surface px-3.5 pb-3 pt-3.5 text-left transition-colors hover:border-[rgb(var(--maker)/0.75)] hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
              >
                <span className="mb-2 grid h-[132px] place-items-center">
                  <img
                    src={platformImage(platform)}
                    alt=""
                    draggable={false}
                    className="max-h-[132px] max-w-full object-contain drop-shadow-[0_10px_14px_rgba(0,0,0,0.55)]"
                  />
                </span>
                <b className="text-sm font-bold text-text">{platform.name}</b>
                <small className="flex items-center gap-1.5 text-[11.5px] tabular-nums text-text-faint">
                  <i className="h-[7px] w-[7px] rounded-full bg-[rgb(var(--maker))]" />
                  {soldText(platform)}
                </small>
              </button>
            ))}
          </div>
        </section>
      ))}
      <button
        type="button"
        onClick={() => setCredits(true)}
        className="mt-6 text-xs text-text-faint underline-offset-2 hover:text-text-muted hover:underline"
      >
        {t("Photo credits")}
      </button>
      {credits ? <PhotoCredits onClose={() => setCredits(false)} /> : null}
    </div>
  );
}

function PhotoCredits({ onClose }: { onClose: () => void }) {
  const platforms = platformEras().flatMap((era) => era.platforms);
  return (
    <Modal
      labelId="memory-lane-photo-credits"
      title={t("Photo credits")}
      subtitle={t("The platform photos come from Wikimedia Commons.")}
      onClose={onClose}
    >
      <ul className="grid gap-1.5 text-sm">
        {platforms.map((platform) => {
          const credit = PLATFORM_PHOTO_CREDITS[platform.key];
          if (!credit) return null;
          return (
            <li key={platform.key} className="flex items-center gap-2">
              <b className="w-24 shrink-0 font-semibold text-text">
                {platform.name}
              </b>
              <span className="min-w-0 flex-1 truncate text-text-muted">
                {credit.author}, {credit.license}
              </span>
              <button
                type="button"
                aria-label={t("Open the photo's page")}
                title={t("Open the photo's page")}
                onClick={() =>
                  void invoke("open_external_url", { url: credit.url })
                }
                className="rounded-md p-1 text-text-faint hover:bg-surface-hover hover:text-text"
              >
                <ExternalLink size={14} />
              </button>
            </li>
          );
        })}
      </ul>
    </Modal>
  );
}

/** The bar under the page, always in view while it scrolls. */
function Footer({ children }: { children: ReactNode }) {
  return (
    <div className="sticky bottom-4 z-20 mt-8 flex items-center gap-4 rounded-2xl border border-border/70 bg-surface/95 px-5 py-3 shadow-raised backdrop-blur">
      {children}
    </div>
  );
}

/* ── Step 2: the years and the choices ────────────────────────────────── */

function pickSentence(pick: LanePick) {
  const platform = pick.platform.name;
  if (pick.scope === "upTo")
    return pick.order === "known"
      ? t("{{platform}} games released up to {{year}}, best-known first.", {
          platform,
          year: number(pick.to),
        })
      : t("{{platform}} games released up to {{year}}, in random order.", {
          platform,
          year: number(pick.to),
        });
  return pick.order === "known"
    ? t("{{platform}} games from {{from}}–{{to}}, best-known first.", {
        platform,
        from: number(pick.from),
        to: number(pick.to),
      })
    : t("{{platform}} games from {{from}}–{{to}}, in random order.", {
        platform,
        from: number(pick.from),
        to: number(pick.to),
      });
}

function PickScreen({
  pick,
  onChange,
  onBack,
  onStart,
}: {
  pick: LanePick;
  onChange: (pick: LanePick) => void;
  onBack: () => void;
  onStart: () => void;
}) {
  const { platform } = pick;
  const lifetime = laneLifetime(platform, thisYear());
  const isPc = platform.key === "pc";
  const whole = pick.from === lifetime.from && pick.to === lifetime.to;
  return (
    <div
      className="mx-auto max-w-[820px]"
      style={{ "--maker": MAKER_COLORS[platform.maker] } as CSSProperties}
    >
      <div className="flex items-center gap-5 rounded-2xl border border-[rgb(var(--maker)/0.5)] bg-surface py-3 pl-3 pr-4">
        <img
          src={platformImage(platform)}
          alt=""
          className="h-[118px] w-[210px] object-contain drop-shadow-[0_10px_14px_rgba(0,0,0,0.55)]"
        />
        <div className="min-w-0 flex-1">
          <b className="block text-[22px] font-bold tracking-tight text-text">
            {platform.name}
          </b>
          <small className="text-[13px] text-text-muted">
            {isPc
              ? t("All years")
              : platform.end
                ? t("Available {{from}}–{{to}}", {
                    from: number(platform.start),
                    to: number(platform.end),
                  })
                : t("Available since {{year}}", { year: number(platform.start) })}
          </small>
        </div>
        <Button onClick={onBack}>{t("Change platform")}</Button>
      </div>

      <h3 className="mb-3 mt-6 text-[15px] font-bold text-text">
        {t("When did you play on it?")}
      </h3>
      <div className="flex flex-wrap items-end gap-3.5">
        <div className="text-[44px] font-extrabold leading-none tracking-[-0.035em] tabular-nums text-text">
          {number(pick.from)}
          <span className="mx-[0.12em] font-medium text-text-faint">–</span>
          {number(pick.to)}
        </div>
        {isPc ? null : (
          <button
            type="button"
            disabled={whole}
            onClick={() => onChange({ ...pick, ...lifetime })}
            className="mb-1 h-[26px] rounded-md px-2.5 text-[12.5px] font-semibold text-accent hover:bg-accent-tint disabled:cursor-default disabled:bg-transparent disabled:text-text-faint"
          >
            {t("Full lifespan")}
          </button>
        )}
      </div>
      <YearRange
        from={pick.from}
        to={pick.to}
        min={isPc ? LANE_FIRST_YEAR : Math.max(LANE_FIRST_YEAR, platform.start)}
        zone={isPc ? null : lifetime}
        onChange={(from, to) => onChange({ ...pick, from, to })}
      />

      <div className="mt-6 flex flex-wrap gap-9">
        <div>
          <h3 className="mb-3 text-[15px] font-bold text-text">
            {t("Which games?")}
          </h3>
          <Choice
            value={pick.scope}
            onChange={(scope) => onChange({ ...pick, scope })}
            options={[
              {
                value: "upTo",
                label: t("Everything up to {{year}}", {
                  year: number(pick.to),
                }),
              },
              {
                value: "within",
                label: t("Only from {{from}}–{{to}}", {
                  from: number(pick.from),
                  to: number(pick.to),
                }),
              },
            ]}
          />
        </div>
        <div>
          <h3 className="mb-3 text-[15px] font-bold text-text">
            {t("In what order?")}
          </h3>
          <Choice
            value={pick.order}
            onChange={(order) =>
              onChange({
                ...pick,
                order,
                seed: Math.floor(Math.random() * 1_000_000),
              })
            }
            options={[
              { value: "known", label: t("Best known first") },
              { value: "random", label: t("Random") },
            ]}
          />
        </div>
      </div>

      <Footer>
        <span className="min-w-0 text-[13.5px] text-text-muted">
          {pickSentence(pick)}
        </span>
        <span className="flex-1" />
        <Button variant="primary" className="h-11 px-5" onClick={onStart}>
          {t("Start round")}
        </Button>
      </Footer>
    </div>
  );
}

function Choice<V extends string>({
  value,
  onChange,
  options,
}: {
  value: V;
  onChange: (value: V) => void;
  options: { value: V; label: string }[];
}) {
  return (
    <div
      role="radiogroup"
      className="inline-flex gap-0.5 rounded-xl border border-border bg-surface p-[3px]"
    >
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={value === option.value}
          onClick={() => onChange(option.value)}
          className={clsx(
            "h-8 whitespace-nowrap rounded-lg px-3.5 text-[13px] font-semibold tabular-nums",
            value === option.value
              ? "bg-surface-hover text-text shadow-[0_1px_2px_rgba(0,0,0,0.4)] ring-1 ring-inset ring-border"
              : "text-text-muted hover:text-text",
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

/** The years on a track: two handles and the band between them, which all
 *  drag. The platform's lifetime shows under the band. */
function YearRange({
  from,
  to,
  min,
  zone,
  onChange,
}: {
  from: number;
  to: number;
  /** You can't have played on it before it came out. */
  min: number;
  zone: { from: number; to: number } | null;
  onChange: (from: number, to: number) => void;
}) {
  const last = thisYear();
  const trackRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{
    what: "from" | "to" | "band";
    start: number;
    from: number;
    to: number;
  } | null>(null);
  const pct = (year: number) =>
    ((Math.min(last, Math.max(LANE_FIRST_YEAR, year)) - LANE_FIRST_YEAR) /
      (last - LANE_FIRST_YEAR)) *
    100;
  const yearAt = (clientX: number) => {
    const rect = trackRef.current!.getBoundingClientRect();
    const share = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    return Math.round(LANE_FIRST_YEAR + share * (last - LANE_FIRST_YEAR));
  };
  function move(clientX: number) {
    const held = drag.current;
    if (!held) return;
    const year = yearAt(clientX);
    if (held.what === "from") onChange(Math.max(min, Math.min(year, to)), to);
    else if (held.what === "to")
      onChange(from, Math.min(last, Math.max(year, from)));
    else {
      const length = held.to - held.from;
      const start = Math.min(
        last - length,
        Math.max(min, held.from + (year - held.start)),
      );
      onChange(start, start + length);
    }
  }
  function down(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    const target = (event.target as HTMLElement).dataset.drag as
      | "from"
      | "to"
      | "band"
      | undefined;
    const year = yearAt(event.clientX);
    drag.current = {
      what:
        target ??
        (Math.abs(year - from) <= Math.abs(year - to) ? "from" : "to"),
      start: year,
      from,
      to,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    move(event.clientX);
  }
  function key(which: "from" | "to", event: ReactKeyboardEvent) {
    const step =
      event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
    if (!step) return;
    event.preventDefault();
    if (which === "from")
      onChange(Math.max(min, Math.min(to, from + step)), to);
    else onChange(from, Math.min(last, Math.max(from, to + step)));
  }
  const ticks: number[] = [];
  for (let year = LANE_FIRST_YEAR; year <= last; year += 5) ticks.push(year);
  const handle =
    "absolute top-[5px] -ml-3 h-6 w-6 cursor-ew-resize rounded-full border-4 border-accent bg-text shadow-[0_3px_10px_rgba(0,0,0,0.5)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60";
  return (
    <div className="mt-4 select-none">
      <div
        ref={trackRef}
        onPointerDown={down}
        onPointerMove={(event) => move(event.clientX)}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
        className="relative h-[34px] cursor-pointer touch-none"
      >
        <div className="absolute inset-x-0 top-[15px] h-1 rounded bg-surface-hover" />
        {zone ? (
          <div
            className="absolute top-[9px] h-4 rounded-md bg-[rgb(var(--maker)/0.22)] ring-1 ring-inset ring-[rgb(var(--maker)/0.45)]"
            style={{
              left: `${pct(zone.from)}%`,
              width: `${pct(zone.to) - pct(zone.from)}%`,
            }}
          />
        ) : null}
        <div
          data-drag="band"
          className="absolute top-[13px] h-2 cursor-grab rounded-lg bg-accent active:cursor-grabbing"
          style={{ left: `${pct(from)}%`, width: `${pct(to) - pct(from)}%` }}
        />
        <div
          data-drag="from"
          role="slider"
          tabIndex={0}
          aria-label={t("From")}
          aria-valuemin={min}
          aria-valuemax={last}
          aria-valuenow={from}
          onKeyDown={(event) => key("from", event)}
          className={handle}
          style={{ left: `${pct(from)}%` }}
        />
        <div
          data-drag="to"
          role="slider"
          tabIndex={0}
          aria-label={t("To")}
          aria-valuemin={min}
          aria-valuemax={last}
          aria-valuenow={to}
          onKeyDown={(event) => key("to", event)}
          className={handle}
          style={{ left: `${pct(to)}%` }}
        />
      </div>
      <div className="relative h-[18px] text-[11px] tabular-nums text-text-faint">
        {ticks.map((year) => (
          <span
            key={year}
            className="absolute -translate-x-1/2"
            style={{ left: `${pct(year)}%` }}
          >
            {number(year)}
          </span>
        ))}
      </div>
    </div>
  );
}

/* ── Step 3: the round ────────────────────────────────────────────────── */

function useDeck(source: Source) {
  const endpoint = useAppStore((state) => state.settings.apiEndpoint);
  const [deck, setDeck] = useState<Deck>({
    cards: [],
    index: 0,
    nextOffset: 0,
  });
  const [status, setStatus] = useState<"loading" | "ready" | "error">(
    "loading",
  );
  const fetchPage = useCallback(
    (offset: number) => fetchPlatformPage(endpoint, source.pick, offset),
    [endpoint, source],
  );
  const busy = useRef(false);

  const fill = useCallback(
    async (from: Deck) => {
      if (busy.current) return;
      busy.current = true;
      try {
        const filled = await fillDeck(from, fetchPage, (game) =>
          isNewCard(useAppStore.getState())(game),
        );
        // The player may have answered on while the page loaded.
        setDeck((current) =>
          filled.cards.length === current.cards.length &&
          filled.nextOffset === current.nextOffset
            ? current
            : { ...filled, index: current.index },
        );
        setStatus("ready");
      } catch (error) {
        console.error("memory lane games failed", error);
        setStatus("error");
      } finally {
        busy.current = false;
      }
    },
    [fetchPage],
  );

  // Fetch more while fewer than 10 cards are left; a finished fill changes
  // the deck, which looks again.
  useEffect(() => {
    if (status !== "error" && deck.nextOffset !== null) void fill(deck);
  }, [fill, deck, status]);

  return {
    deck,
    status,
    loadingMore: deck.index >= deck.cards.length && deck.nextOffset !== null,
    retry: () => setStatus("loading"),
    goTo: (index: number) => setDeck((current) => ({ ...current, index })),
  };
}

function Round({
  source,
  found,
  onFound,
  onChange,
  onDone,
}: {
  source: Source;
  found: Found[];
  onFound: (found: Found[]) => void;
  onChange: () => void;
  onDone: () => void;
}) {
  const { deck, status, loadingMore, retry, goTo } = useDeck(source);
  // The round is a focus mode: the shell folds the sidebar and leaves out
  // the page heading, so the cover sits in the middle of the window.
  useFocusModeWhileMounted();
  const [answers, setAnswers] = useState<Answer[]>([]);
  const [checkpoint, setCheckpoint] = useState(false);
  const [trailer, setTrailer] = useState<number | null>(null);
  const endpoint = useAppStore((state) => state.settings.apiEndpoint);
  const addToast = useAppStore((state) => state.addToast);
  const game = deck.cards[deck.index] as DiscoverGame | undefined;
  const moreLeft = deck.index < deck.cards.length || deck.nextOffset !== null;
  const lastTen = answers.slice(-10).filter((a) => a.kind === "played");

  const answer = useCallback(
    (kind: Answer["kind"]) => {
      if (!game || checkpoint) return;
      if (kind === "played") {
        answerPlayed(game);
        onFound([...found, { game, hours: null }]);
        if (
          game.igdbId &&
          game.igdbId > 0 &&
          !isOfflineStatus(useAppStore.getState().backendHealth.status)
        ) {
          void loadGameDetails(game.igdbId, endpoint).catch(() => {});
        }
      } else if (kind === "notPlayed") answerNotPlayed(game);
      const next = [...answers, { game, kind }];
      setAnswers(next);
      const index = deck.index + 1;
      goTo(index);
      const stillMore = index < deck.cards.length || deck.nextOffset !== null;
      if (checkpointDue(next.length, stillMore)) setCheckpoint(true);
    },
    [game, checkpoint, answers, deck, found, onFound, goTo, endpoint],
  );

  const undo = useCallback(() => {
    const last = answers[answers.length - 1];
    if (!last) return;
    if (last.kind === "played") {
      takeBackPlayed(last.game);
      onFound(found.filter((entry) => entry.game.igdbId !== last.game.igdbId));
      addToast({
        tone: "info",
        title: t("Removed {{game}} from My Games.", {
          game: last.game.name,
        }),
      });
    } else if (last.kind === "notPlayed") takeBackNotPlayed(last.game);
    setAnswers(answers.slice(0, -1));
    setCheckpoint(false);
    goTo(Math.max(0, deck.index - 1));
  }, [answers, found, onFound, addToast, goTo, deck.index]);

  const showScreenshots = useCallback(() => {
    if (!game?.screenshotUrls?.length) return;
    openScreenshotViewer(
      game.screenshotUrls.map((url) => ({ url })),
      0,
      game.name,
    );
  }, [game]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      // The screenshot viewer pages with ←/→ itself; ↑ goes back here. It
      // has the focus, so this comes before the check for dialogs.
      if (useScreenshotViewer.getState().shots.length) {
        if (event.key === "ArrowUp") {
          event.preventDefault();
          closeScreenshotViewer();
        }
        return;
      }
      if (
        event.target instanceof Element &&
        event.target.closest("input, textarea, select, [role=dialog]")
      )
        return;
      if (trailer !== null) return;
      if (
        ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") ||
        (event.key === "Backspace" && !checkpoint)
      ) {
        event.preventDefault();
        undo();
        return;
      }
      if (checkpoint) {
        if (event.key === "Enter") {
          event.preventDefault();
          setCheckpoint(false);
        } else if (event.key === "Escape") {
          event.preventDefault();
          onDone();
        }
        return;
      }
      if (event.key === "ArrowRight") {
        event.preventDefault();
        answer("played");
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        answer("notPlayed");
      } else if (event.key === " ") {
        event.preventDefault();
        answer("skip");
      } else if (event.key === "ArrowDown") {
        event.preventDefault();
        showScreenshots();
      } else if (event.key.toLowerCase() === "t" && game?.videos?.length)
        setTrailer(0);
      else return;
    }
    // Caught before the app's keyboard navigation (controllerBridge), which
    // skips handled keys: else ← takes the focus into the sidebar and Enter
    // on "Keep going?" clicks what it landed on there, like Settings.
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [answer, undo, checkpoint, onDone, showScreenshots, trailer, game]);

  let stage: ReactNode;
  if (
    !game &&
    !checkpoint &&
    (status === "loading" || loadingMore) &&
    status !== "error"
  )
    stage = (
      <p className="flex items-center gap-2 text-sm text-text-muted">
        <Loader2 size={16} className="animate-spin" />
        {t("Looking for games…")}
      </p>
    );
  else if (status === "error" && !game)
    stage = (
      <div className="text-center">
        <p className="text-sm text-text-muted">
          {t("The games couldn't be loaded.")}
        </p>
        <Button className="mt-3" onClick={retry}>
          {t("Try again")}
        </Button>
      </div>
    );
  else if (checkpoint)
    stage = (
      <div
        role="group"
        aria-live="polite"
        aria-label={t("Keep going?")}
        className="flex w-[460px] max-w-full animate-modal-in flex-col items-center gap-4 rounded-[20px] border border-border bg-surface/95 px-7 pb-6 pt-7 text-center shadow-[0_24px_60px_rgba(0,0,0,0.5)]"
      >
        <h2 className="text-[22px] font-bold tracking-tight text-text">
          {t("Keep going?")}
        </h2>
        <p className="-mt-2 text-sm text-text-muted">
          {t("Seen: {{seen}}. Added: {{added}}.", {
            seen: number(answers.length),
            added: number(found.length),
          })}
        </p>
        <div className="flex min-h-16 items-center justify-center gap-1.5">
          {lastTen.length ? (
            lastTen.map((entry) => (
              <img
                key={entry.game.igdbId}
                src={entry.game.coverUrl}
                alt=""
                title={entry.game.name}
                className="h-[62px] w-[46px] rounded-md object-cover shadow-[0_4px_12px_rgba(0,0,0,0.45)]"
              />
            ))
          ) : (
            <span className="text-[13px] text-text-faint">
              {t("Nothing new in the last 10.")}
            </span>
          )}
        </div>
        <div className="flex gap-2.5">
          <Button className="h-11 px-5" onClick={onDone}>
            {t("That's enough for now")} <Kbd>{t("Esc")}</Kbd>
          </Button>
          <Button
            variant="primary"
            className="h-11 px-5"
            onClick={() => setCheckpoint(false)}
          >
            {t("Keep going")} <Kbd>{t("Enter")}</Kbd>
          </Button>
        </div>
      </div>
    );
  else if (!game)
    stage = (
      <div className="text-center">
        <h2 className="text-xl font-bold text-text">
          {t("That's every game for this pick")}
        </h2>
        <p className="mt-1 text-sm text-text-muted">
          {t("Try another platform, or look at what you added.")}
        </p>
        <div className="mt-4 flex justify-center gap-2.5">
          <Button onClick={onChange}>{t("Another platform")}</Button>
          <Button variant="primary" onClick={onDone}>
            {t("See what you added")}
          </Button>
        </div>
      </div>
    );
  else
    stage = (
      <>
        {/* Takes the height that is left, so the cover shrinks in a low
            window instead of the page scrolling. */}
        <div className="min-h-[200px] w-full max-h-[410px] flex-1">
          <div className="flex h-full items-center justify-center gap-10">
            <div className="flex flex-1 basis-0 items-center justify-end gap-[22px]">
              <UndoButton disabled={!answers.length} onClick={undo} />
              <RoundButton
                kind="no"
                label={t("Not played")}
                keyLabel="←"
                onClick={() => answer("notPlayed")}
              />
            </div>
            <img
              key={game.igdbId}
              src={game.coverUrl}
              alt={game.name}
              className="aspect-[3/4] h-full flex-none animate-fade-in rounded-2xl bg-surface-hover object-cover shadow-[0_24px_60px_rgba(0,0,0,0.55),0_0_0_1px_rgba(255,255,255,0.06)]"
            />
            <div className="flex flex-1 basis-0 items-center justify-start gap-10">
              <RoundButton
                kind="yes"
                label={t("Played")}
                keyLabel="→"
                onClick={() => answer("played")}
              />
              <AddedPile
                found={found}
                seen={answers.length}
                onFinish={onDone}
              />
            </div>
          </div>
        </div>
        <div className="mt-1.5 text-center">
          <h2 className="text-[25px] font-bold tracking-tight text-white">
            {game.name}
          </h2>
          {game.releaseYear ? (
            <div className="text-[14.5px] text-text-muted">
              {number(game.releaseYear)}
            </div>
          ) : null}
        </div>
        <button
          type="button"
          onClick={() => answer("skip")}
          title={t("Not sure: it can come back in a later round")}
          className="inline-flex h-[38px] items-center gap-2 rounded-[11px] border border-border bg-surface/85 px-[18px] text-sm font-semibold text-text-muted hover:bg-surface-hover hover:text-text"
        >
          {t("Skip")}
          <Kbd>{t("Space")}</Kbd>
        </button>
        <div className="-mt-1 flex gap-2">
          {game.screenshotUrls?.length ? (
            <MediaButton
              icon={ImageIcon}
              onClick={showScreenshots}
              keyLabel="↓"
            >
              {t("Screenshots")}
            </MediaButton>
          ) : null}
          {game.videos?.length ? (
            <MediaButton icon={Play} onClick={() => setTrailer(0)} keyLabel="T">
              {t("Trailer")}
            </MediaButton>
          ) : null}
        </div>
      </>
    );

  return (
    // The height of the scroll area (focus mode leaves out the page heading).
    // Not vh: the content is zoomed, and Chromium zooms vh with it.
    <div className="relative flex h-full flex-col">
      {game && !checkpoint ? (
        // Clipped, so the glow never makes the page scroll.
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 overflow-hidden"
        >
          <div
            className="absolute left-1/2 top-[48%] h-[640px] w-[760px] -translate-x-1/2 -translate-y-1/2 bg-cover bg-center opacity-25 blur-[80px] saturate-150 [mask-image:radial-gradient(closest-side,#000_35%,transparent)]"
            style={{ backgroundImage: `url("${game.coverUrl}")` }}
          />
        </div>
      ) : null}
      <div className="relative flex h-[66px] flex-none items-center gap-3.5">
        <img
          src={platformImage(source.pick.platform)}
          alt=""
          className="h-[66px] w-[110px] object-contain drop-shadow-[0_4px_8px_rgba(0,0,0,0.5)]"
        />
        <span className="text-sm text-text-muted">
          {pickSentence(source.pick)}
        </span>
        <button
          type="button"
          onClick={onChange}
          className="text-sm font-semibold text-accent hover:underline"
        >
          {t("Change")}
        </button>
      </div>
      <div className="relative flex min-h-0 flex-1 flex-col items-center justify-center gap-3.5 py-6">
        {stage}
      </div>
      {/* As high as the platform line, so the round sits in the middle. */}
      <div aria-hidden className="h-[66px] flex-none" />
      {trailer !== null && game?.videos?.length ? (
        <Trailer
          game={game}
          index={trailer}
          onIndex={setTrailer}
          onClose={() => setTrailer(null)}
        />
      ) : null}
    </div>
  );
}

function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="min-w-[18px] rounded-[5px] border border-b-2 border-border px-1.5 text-center font-mono text-[10px] font-semibold opacity-80">
      {children}
    </kbd>
  );
}

function RoundButton({
  kind,
  label,
  keyLabel,
  onClick,
}: {
  kind: "yes" | "no";
  label: string;
  keyLabel: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className={clsx(
        "relative grid place-items-center rounded-full border shadow-[0_12px_30px_rgba(0,0,0,0.45)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60",
        kind === "yes"
          ? "h-[104px] w-[104px] border-transparent bg-accent text-accent-fg hover:bg-accent-hover"
          : "h-[90px] w-[90px] border-border bg-surface/85 text-danger hover:border-danger-border hover:bg-danger-tint",
      )}
    >
      {kind === "yes" ? (
        <Check size={48} strokeWidth={2.8} />
      ) : (
        <X size={40} strokeWidth={2.6} />
      )}
      <span className="absolute -bottom-[28px] left-1/2 -translate-x-1/2 text-text-muted">
        <Kbd>{keyLabel}</Kbd>
      </span>
      <span className="absolute left-1/2 top-[calc(100%+34px)] -translate-x-1/2 whitespace-nowrap text-sm font-semibold text-text-muted">
        {label}
      </span>
    </button>
  );
}

/** The small circle left of ✗: takes the last answer back. */
function UndoButton({
  disabled,
  onClick,
}: {
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={t("Undo")}
      disabled={disabled}
      onClick={onClick}
      className="relative grid h-[54px] w-[54px] flex-none place-items-center rounded-full border border-border bg-surface/90 text-text-muted shadow-[0_8px_20px_rgba(0,0,0,0.4)] transition-colors hover:bg-surface-hover hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 disabled:pointer-events-none disabled:opacity-30"
    >
      <Undo2 size={22} />
      <span className="absolute left-1/2 top-[calc(100%+9px)] flex -translate-x-1/2 items-center gap-1.5 whitespace-nowrap text-[12.5px] font-semibold">
        {t("Undo")}
        <Kbd>⌫</Kbd>
      </span>
    </button>
  );
}

/** The games marked played this round, as a pile right of ✓, with the way to
 *  the end of the round under it. The covers sit level with ✓. */
function AddedPile({
  found,
  seen,
  onFinish,
}: {
  found: Found[];
  seen: number;
  onFinish: () => void;
}) {
  const top = found.slice(-3);
  const tilt = [
    "rotate-[7deg] translate-x-2 opacity-60",
    "-rotate-[7deg] -translate-x-2 opacity-80",
  ];
  return (
    <div className="relative h-[104px] w-[150px] flex-none">
      <div className="absolute inset-x-0 -top-1 flex flex-col items-center gap-2.5 text-center">
        <div className="relative h-[112px] w-[84px]">
          {top.length ? (
            top.map((entry, index) => (
              <img
                key={entry.game.igdbId}
                src={entry.game.coverUrl}
                alt=""
                title={entry.game.name}
                className={clsx(
                  "absolute inset-0 h-full w-full rounded-lg object-cover shadow-[0_8px_20px_rgba(0,0,0,0.5)]",
                  index === top.length - 1
                    ? "animate-fade-in"
                    : tilt[index + 3 - top.length],
                )}
              />
            ))
          ) : (
            <div className="grid h-full w-full place-items-center rounded-lg border-[1.5px] border-dashed border-border text-text-faint">
              <Plus size={18} />
            </div>
          )}
        </div>
        <div className="text-[13px] leading-snug text-text-muted">
          <b className="block font-semibold text-text">
            {found.length
              ? t("{{count, number}} added to My Games", {
                  count: found.length,
                })
              : t("Nothing added yet")}
          </b>
          {t("{{count, number}} seen", { count: seen })}
        </div>
        <Button onClick={onFinish}>{t("Finish round")}</Button>
      </div>
    </div>
  );
}

function MediaButton({
  icon: Icon,
  keyLabel,
  onClick,
  children,
}: {
  icon: typeof Play;
  keyLabel: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex h-8 items-center gap-1.5 rounded-[9px] px-2.5 text-[13px] font-semibold text-text-faint hover:bg-surface-hover hover:text-text"
    >
      <Icon size={15} />
      {children}
      <Kbd>{keyLabel}</Kbd>
    </button>
  );
}

/** A trailer over the round. Nothing loads from YouTube before it opens. */
function Trailer({
  game,
  index,
  onIndex,
  onClose,
}: {
  game: DiscoverGame;
  index: number;
  onIndex: (index: number) => void;
  onClose: () => void;
}) {
  const videos = game.videos ?? [];
  const video = videos[index] ?? videos[0];
  const dialogRef = useRef<HTMLDivElement>(null);
  useDialogFocus(dialogRef);
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);
  return createPortal(
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label={t("{{game}} trailer", { game: game.name })}
      tabIndex={-1}
      className="fixed inset-0 z-[60] grid place-items-center bg-black/90 p-10 outline-none backdrop-blur-sm"
    >
      {videos.length > 1 ? (
        <div className="absolute left-1/2 top-4 flex -translate-x-1/2 gap-1.5">
          {videos.map((entry, position) => (
            <button
              key={entry.youtubeId}
              type="button"
              aria-pressed={position === index}
              onClick={() => onIndex(position)}
              className={clsx(
                "h-[30px] rounded-lg px-3 text-[12.5px] font-semibold",
                position === index
                  ? "bg-accent text-accent-fg"
                  : "bg-white/10 text-white/70 hover:text-white",
              )}
            >
              {t("Video {{number}}", { number: number(position + 1) })}
            </button>
          ))}
        </div>
      ) : null}
      <iframe
        key={video.youtubeId}
        title={t("{{game}} trailer", { game: game.name })}
        src={`https://www.youtube-nocookie.com/embed/${video.youtubeId}?autoplay=1&rel=0`}
        allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
        allowFullScreen
        referrerPolicy="strict-origin-when-cross-origin"
        className="aspect-video w-[min(1100px,100%)] rounded-xl border-0 bg-black shadow-[0_30px_80px_rgba(0,0,0,0.6)]"
      />
      <div className="absolute bottom-4 left-1/2 flex -translate-x-1/2 gap-2">
        <Button
          variant="ghost"
          icon={ExternalLink}
          onClick={() =>
            void invoke("open_external_url", {
              url: `https://www.youtube.com/watch?v=${video.youtubeId}`,
            })
          }
        >
          {t("Open on YouTube")}
        </Button>
        <Button variant="ghost" data-autofocus onClick={onClose}>
          {t("Close")} <Kbd>{t("Esc")}</Kbd>
        </Button>
      </div>
    </div>,
    document.body,
  );
}

/* ── The end: what was found, and the hours ───────────────────────────── */

const HOUR_PICKS = [5, 20, 50, 100, 200];

function paceLabel(pace: Pace) {
  return pace === "hastily"
    ? t("Main story")
    : pace === "normally"
      ? t("Main + extras")
      : t("Completionist");
}

function formatHoursLabel(hours: number) {
  const rounded = Math.round(hours * 100) / 100;
  if (Number.isInteger(rounded) || rounded >= 2)
    return t("{{hours}} h", { hours: number(rounded) });
  return formatAnyDuration(Math.round(rounded * 3_600), false);
}

function RoundEnd({
  source,
  found,
  onFound,
  onAnotherPlatform,
  onKeepGoing,
}: {
  source: Source | null;
  found: Found[];
  onFound: (found: Found[]) => void;
  onAnotherPlatform: () => void;
  onKeepGoing: () => void;
}) {
  const setActiveView = useAppStore((state) => state.setActiveView);
  const [suggestedIds, setSuggestedIds] = useState<Set<number>>(
    () => new Set(),
  );
  const reportSuggestions = useCallback(
    (igdbId: number | undefined, hasSuggestions: boolean) => {
      if (igdbId === undefined) return;
      setSuggestedIds((current) => {
        if (current.has(igdbId) === hasSuggestions) return current;
        const next = new Set(current);
        if (hasSuggestions) next.add(igdbId);
        else next.delete(igdbId);
        return next;
      });
    },
    [],
  );
  function setHours(entry: Found, hours: number | null) {
    setFoundHours(entry.game, hours);
    onFound(
      found.map((item) =>
        item.game.igdbId === entry.game.igdbId ? { ...item, hours } : item,
      ),
    );
  }
  function remove(entry: Found) {
    takeBackPlayed(entry.game);
    onFound(found.filter((item) => item.game.igdbId !== entry.game.igdbId));
  }
  const hasIgdbSuggestions = found.some(
    (item) =>
      item.game.igdbId !== undefined && suggestedIds.has(item.game.igdbId),
  );
  const totalHours = found.reduce((sum, item) => sum + (item.hours ?? 0), 0);
  const hasHours = totalHours > 0;
  return (
    <div className="mx-auto max-w-[900px] pb-10">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div>
          <h2 className="text-[28px] font-bold tracking-tight text-text">
            {found.length
              ? t("{{count}} games back in My Games", { count: found.length })
              : t("No games added this round.")}
          </h2>
          {found.length ? (
            <p className="mt-1 text-sm text-text-muted">
              {t(
                "Add how long you played them, if you remember. It counts toward each game's total.",
              )}
            </p>
          ) : null}
        </div>
        {found.length && hasHours ? (
          <span className="inline-flex items-center rounded-full border border-accent/35 bg-accent-tint px-3 py-1 text-xs font-semibold tabular-nums text-accent">
            {t("Total: {{time}}", { time: formatHoursLabel(totalHours) })}
          </span>
        ) : null}
      </div>
      {found.length ? (
        <ul className="mt-5 flex flex-col gap-2.5">
          {found.map((entry) => (
            <FoundGameRow
              key={entry.game.igdbId}
              entry={entry}
              onSetHours={setHours}
              onRemove={remove}
              onHasSuggestions={reportSuggestions}
            />
          ))}
        </ul>
      ) : null}
      {found.length && hasIgdbSuggestions ? (
        <p className="mt-3 text-xs text-text-faint">
          {t("Typical finish times from IGDB")}
        </p>
      ) : null}
      <div className="mt-6 flex flex-wrap gap-2.5">
        {found.length ? (
          <Button variant="primary" onClick={() => setActiveView("games")}>
            {t("Open My Games")}
          </Button>
        ) : null}
        <Button onClick={onAnotherPlatform}>{t("Another platform")}</Button>
        {source ? (
          <Button variant="ghost" onClick={onKeepGoing}>
            {t("Keep going with {{platform}}", {
              platform: source.pick.platform.name,
            })}
          </Button>
        ) : null}
      </div>
    </div>
  );
}

function FoundGameRow({
  entry,
  onSetHours,
  onRemove,
  onHasSuggestions,
}: {
  entry: Found;
  onSetHours: (entry: Found, hours: number | null) => void;
  onRemove: (entry: Found) => void;
  onHasSuggestions: (
    igdbId: number | undefined,
    hasSuggestions: boolean,
  ) => void;
}) {
  const details = useGameDetails(entry.game.igdbId);
  const hasIgdbId = entry.game.igdbId !== undefined && entry.game.igdbId > 0;
  const loading =
    hasIgdbId && (details.status === "idle" || details.status === "loading");
  const timeToBeat =
    details.status === "ready" ? details.details.timeToBeat : undefined;
  const suggestions = timeToBeatSuggestions(timeToBeat);

  useEffect(() => {
    onHasSuggestions(entry.game.igdbId, suggestions.length > 0);
  }, [entry.game.igdbId, suggestions.length, onHasSuggestions]);

  return (
    <li
      className={clsx(
        "flex flex-wrap items-center gap-3.5 rounded-[15px] border bg-surface px-3.5 py-3 transition-colors",
        entry.hours !== null
          ? "border-accent/40 bg-[linear-gradient(90deg,rgb(var(--color-accent)/0.06),transparent_45%)]"
          : "border-border/75",
      )}
    >
      <img
        src={entry.game.coverUrl}
        alt=""
        className="h-[60px] w-[44px] flex-none rounded-[7px] object-cover shadow-[0_4px_12px_rgba(0,0,0,0.45)]"
      />
      <div className="min-w-[140px] flex-1">
        <div className="truncate text-[14.5px] font-semibold text-text">
          {entry.game.name}
        </div>
        {entry.game.releaseYear ? (
          <div className="mt-0.5 text-xs tabular-nums text-text-faint">
            {number(entry.game.releaseYear)}
          </div>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center gap-2.5">
        <HourPicker
          hours={entry.hours}
          label={entry.game.name}
          suggestions={suggestions}
          playerCount={timeToBeat?.count}
          loading={loading}
          onChange={(hours) => onSetHours(entry, hours)}
        />
        <button
          type="button"
          aria-label={t("Remove {{game}} from My Games", {
            game: entry.game.name,
          })}
          title={t("Remove {{game}} from My Games", {
            game: entry.game.name,
          })}
          onClick={() => onRemove(entry)}
          className="grid h-8 w-8 flex-none place-items-center rounded-lg text-text-faint transition-colors hover:bg-surface-hover hover:text-danger"
        >
          <X size={16} />
        </button>
      </div>
    </li>
  );
}

function HourPicker({
  hours,
  label,
  suggestions,
  playerCount,
  loading,
  onChange,
}: {
  hours: number | null;
  label: string;
  suggestions: TimeSuggestion[];
  playerCount?: number;
  loading: boolean;
  onChange: (hours: number | null) => void;
}) {
  const [typed, setTyped] = useState("");
  const hasSuggestions = suggestions.length > 0;
  const picked = hasSuggestions
    ? suggestions.some((suggestion) => suggestion.hours === hours)
    : !loading && HOUR_PICKS.includes(hours ?? -1);
  const customSelected = hours !== null && !picked;
  const sourceTitle =
    playerCount && playerCount > 0
      ? t("From {{players}} players on IGDB", {
          count: playerCount,
          players: playerCount.toLocaleString(appLocale()),
        })
      : undefined;
  function commit() {
    const trimmed = typed.trim();
    if (!trimmed) return;
    const value = Number(trimmed.replace(",", "."));
    if (value === 0) onChange(null);
    else if (Number.isFinite(value) && value > 0 && value < 100_000)
      onChange(value);
    setTyped("");
  }
  return (
    <div className="flex flex-wrap items-center gap-2.5">
      {loading ? (
        <div
          role="status"
          aria-label={t("Loading finish times")}
          className="inline-grid auto-cols-[minmax(98px,1fr)] grid-flow-col gap-[3px] rounded-xl border border-border/80 bg-bg p-[3px]"
        >
          <span className="h-[44px] animate-pulse rounded-[9px] bg-surface-hover/80" />
          <span className="h-[44px] animate-pulse rounded-[9px] bg-surface-hover/80" />
          <span className="h-[44px] animate-pulse rounded-[9px] bg-surface-hover/80" />
        </div>
      ) : hasSuggestions ? (
        <div
          title={sourceTitle}
          className="inline-grid auto-cols-[minmax(98px,1fr)] grid-flow-col gap-[3px] rounded-xl border border-border/80 bg-bg p-[3px]"
        >
          {suggestions.map((suggestion) => {
            const selected = hours === suggestion.hours;
            return (
              <button
                key={suggestion.pace}
                type="button"
                aria-pressed={selected}
                title={sourceTitle}
                onClick={() => onChange(selected ? null : suggestion.hours)}
                className={clsx(
                  "flex h-[44px] flex-col items-center justify-center rounded-[9px] px-2.5 transition-colors",
                  selected
                    ? "bg-accent-tint shadow-[inset_0_0_0_1px_rgb(var(--color-accent)/0.6)]"
                    : "hover:bg-surface-hover",
                )}
              >
                <span
                  className={clsx(
                    "whitespace-nowrap text-[10.5px] font-medium leading-tight",
                    selected ? "text-accent/85" : "text-text-faint",
                  )}
                >
                  {paceLabel(suggestion.pace)}
                </span>
                <span
                  className={clsx(
                    "mt-0.5 text-[13.5px] font-bold leading-tight tabular-nums",
                    selected ? "text-accent" : "text-text",
                  )}
                >
                  {formatHoursLabel(suggestion.hours)}
                </span>
              </button>
            );
          })}
        </div>
      ) : (
        <div className="inline-grid auto-cols-[minmax(58px,1fr)] grid-flow-col gap-[3px] rounded-xl border border-border/80 bg-bg p-[3px]">
          {HOUR_PICKS.map((pick) => {
            const selected = hours === pick;
            return (
              <button
                key={pick}
                type="button"
                aria-pressed={selected}
                title={
                  pick >= 200
                    ? t("{{hours}} h+", { hours: number(pick) })
                    : t("about {{hours}} h", { hours: number(pick) })
                }
                onClick={() => onChange(selected ? null : pick)}
                className={clsx(
                  "flex h-[44px] items-center justify-center rounded-[9px] px-2 text-[13px] font-bold tabular-nums transition-colors",
                  selected
                    ? "bg-accent-tint text-accent shadow-[inset_0_0_0_1px_rgb(var(--color-accent)/0.6)]"
                    : "text-text-muted hover:bg-surface-hover hover:text-text",
                )}
              >
                {pick >= 200
                  ? t("{{hours}} h+", { hours: number(pick) })
                  : t("{{hours}} h", { hours: number(pick) })}
              </button>
            );
          })}
        </div>
      )}
      <span
        aria-hidden
        className="flex h-[44px] select-none flex-col items-center justify-center gap-0.5 text-[11px] font-medium leading-none text-text-faint"
      >
        <span className="h-2.5 w-px bg-border/60" />
        <span>{t("or")}</span>
        <span className="h-2.5 w-px bg-border/60" />
      </span>
      <div
        title={t("Hours")}
        className={clsx(
          "inline-flex h-[44px] w-[88px] items-center gap-1 rounded-[11px] border px-2.5 transition-colors focus-within:border-accent",
          customSelected
            ? "border-accent/60 bg-accent-tint"
            : "border-border/85 bg-bg",
        )}
      >
        {customSelected && !typed ? (
          <button
            type="button"
            aria-label={t("Clear hours for {{game}}", { game: label })}
            onClick={() => onChange(null)}
            className="-ml-1 grid h-5 w-5 flex-none place-items-center rounded text-accent/70 hover:text-accent"
          >
            <X size={12} />
          </button>
        ) : null}
        <input
          inputMode="decimal"
          aria-label={t("Hours for {{game}}", { game: label })}
          placeholder={
            customSelected ? number(Math.round(hours * 100) / 100) : "—"
          }
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === "Enter") commit();
          }}
          className={clsx(
            "h-full min-w-0 flex-1 bg-transparent text-right text-[13.5px] font-semibold tabular-nums outline-none",
            customSelected
              ? "text-accent placeholder:font-bold placeholder:text-accent"
              : "text-text placeholder:font-medium placeholder:text-text-faint",
          )}
        />
        <span
          aria-hidden
          className={clsx(
            "flex-none select-none text-xs font-medium",
            customSelected ? "text-accent/80" : "text-text-faint",
          )}
        >
          {t("h")}
        </span>
      </div>
    </div>
  );
}
