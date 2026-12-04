import type { DiscoverGame } from "@playcounter/shared";
import clsx from "clsx";
import {
  ArrowRight,
  Check,
  ExternalLink,
  Image as ImageIcon,
  Link2,
  Loader2,
  Play,
  Undo2,
  X,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { invoke } from "@tauri-apps/api/core";
import { appLocale, getT } from "../../i18n";
import { ownGamesFromState } from "../../library/ownGames";
import {
  answerNotPlayed,
  answerPlayed,
  setFoundHours,
  takeBackNotPlayed,
  takeBackPlayed,
} from "../../memoryLane/answers";
import { fetchPlatformPage, fetchRelatedGames } from "../../memoryLane/api";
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
  closeScreenshotViewer,
  openScreenshotViewer,
  useScreenshotViewer,
} from "../../screenshots";
import { useAppStore } from "../../store";
import { Button, Modal } from "../primitives";

const t = getT("memoryLane");

/* Memory lane (docs/nostalgia-discover-plan.md): pick a platform and the
   years you played on it, then answer one cover at a time. Played goes
   straight into My Games; hours are asked for at the end. */

type Screen = "platforms" | "pick" | "round" | "end";
type Source = { kind: "platform"; pick: LanePick } | { kind: "library" };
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
    return (
      <PlatformScreen
        onPick={choosePlatform}
        onLibrary={() => startRound({ kind: "library" })}
      />
    );
  if (screen === "pick" && pick)
    return (
      <PickScreen
        pick={pick}
        onChange={setPick}
        onBack={() => setScreen("platforms")}
        onStart={() => startRound({ kind: "platform", pick })}
        onLibrary={() => startRound({ kind: "library" })}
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
      return t("Any time");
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
  if (platform.key === "pc") return t("Any year");
  return platform.end
    ? t("{{from}}–{{to}}", {
        from: number(platform.start),
        to: number(platform.end),
      })
    : t("Since {{year}}", { year: number(platform.start) });
}

function PlatformScreen({
  onPick,
  onLibrary,
}: {
  onPick: (platform: LanePlatform) => void;
  onLibrary: () => void;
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
                className="flex flex-col gap-0.5 rounded-2xl border border-border/80 bg-surface px-3.5 pb-3 pt-3.5 text-left transition-colors [background-image:radial-gradient(120%_90%_at_50%_0%,rgb(var(--maker)/0.16),transparent_62%)] hover:border-[rgb(var(--maker)/0.75)] hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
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
      <Footer>
        <span className="min-w-0 text-[13.5px] text-text-muted">
          {t("Pick a platform, or start from the games in your library.")}
        </span>
        <span className="flex-1" />
        <LibraryButton onClick={onLibrary} />
      </Footer>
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

/** The most-played library games, which a library round starts from. */
function useLibrarySeeds() {
  return useMemo(() => {
    const games = ownGamesFromState(useAppStore.getState())
      .filter((game) => game.igdbId !== undefined)
      .sort((a, b) => b.totalSeconds - a.totalSeconds);
    return games.slice(0, 100);
  }, []);
}

function LibraryButton({ onClick }: { onClick: () => void }) {
  const seeds = useLibrarySeeds();
  if (!seeds.length) return null;
  return (
    <button
      type="button"
      onClick={onClick}
      title={t(
        "Other games in your series, and games like the ones you play most",
      )}
      className="inline-flex h-11 items-center gap-2.5 rounded-xl px-3.5 pl-2 text-[13px] font-semibold text-text-muted hover:bg-surface-hover hover:text-text"
    >
      <span className="flex">
        {seeds.slice(0, 4).map((game, index) => (
          <img
            key={game.igdbId}
            src={game.coverUrl}
            alt=""
            className={clsx(
              "h-8 w-6 rounded object-cover ring-2 ring-surface",
              index > 0 && "-ml-2",
            )}
          />
        ))}
      </span>
      {t("Start from my library")}
    </button>
  );
}

/* ── Step 2: the years and the choices ────────────────────────────────── */

function pickText(pick: LanePick) {
  return pick.scope === "upTo"
    ? t("Out by {{year}}", { year: number(pick.to) })
    : t("Out {{from}}–{{to}}", {
        from: number(pick.from),
        to: number(pick.to),
      });
}

function pickSentence(pick: LanePick) {
  const platform = pick.platform.name;
  if (pick.scope === "upTo")
    return pick.order === "known"
      ? t("{{platform}} games out by {{year}}, the best known first.", {
          platform,
          year: number(pick.to),
        })
      : t("{{platform}} games out by {{year}}, in random order.", {
          platform,
          year: number(pick.to),
        });
  return pick.order === "known"
    ? t("{{platform}} games out {{from}}–{{to}}, the best known first.", {
        platform,
        from: number(pick.from),
        to: number(pick.to),
      })
    : t("{{platform}} games out {{from}}–{{to}}, in random order.", {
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
  onLibrary,
}: {
  pick: LanePick;
  onChange: (pick: LanePick) => void;
  onBack: () => void;
  onStart: () => void;
  onLibrary: () => void;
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
      <div className="flex items-center gap-5 rounded-2xl border border-[rgb(var(--maker)/0.5)] bg-surface py-3 pl-3 pr-4 [background-image:radial-gradient(90%_140%_at_0%_50%,rgb(var(--maker)/0.2),transparent_60%)]">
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
              ? t("Any year")
              : platform.end
                ? t("Sold {{from}}–{{to}}", {
                    from: number(platform.start),
                    to: number(platform.end),
                  })
                : t("Sold since {{year}}", { year: number(platform.start) })}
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
            {t("Its whole lifetime")}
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
                label: t("Everything out by {{year}}", {
                  year: number(pick.to),
                }),
              },
              {
                value: "within",
                label: t("Only out {{from}}–{{to}}", {
                  from: number(pick.from),
                  to: number(pick.to),
                }),
              },
            ]}
          />
        </div>
        <div>
          <h3 className="mb-3 text-[15px] font-bold text-text">
            {t("In which order?")}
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
        <LibraryButton onClick={onLibrary} />
        <Button variant="primary" className="h-11 px-5" onClick={onStart}>
          {t("Start the round")}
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
  const relatedIds = useLibrarySeeds()
    .map((game) => game.igdbId!)
    .slice(0, 100);
  const fetchPage = useCallback(
    (offset: number) =>
      source.kind === "platform"
        ? fetchPlatformPage(endpoint, source.pick, offset)
        : fetchRelatedGames(endpoint, relatedIds),
    // The library's games are read once, when the round starts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
  const [answers, setAnswers] = useState<Answer[]>([]);
  const [checkpoint, setCheckpoint] = useState(false);
  const [trailer, setTrailer] = useState<number | null>(null);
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
      } else if (kind === "notPlayed") answerNotPlayed(game);
      const next = [...answers, { game, kind }];
      setAnswers(next);
      const index = deck.index + 1;
      goTo(index);
      const stillMore = index < deck.cards.length || deck.nextOffset !== null;
      if (checkpointDue(next.length, stillMore)) setCheckpoint(true);
    },
    [game, checkpoint, answers, deck, found, onFound, goTo],
  );

  const undo = useCallback(() => {
    const last = answers[answers.length - 1];
    if (!last) return;
    if (last.kind === "played") {
      takeBackPlayed(last.game);
      onFound(found.filter((entry) => entry.game.igdbId !== last.game.igdbId));
      addToast({
        tone: "info",
        title: t("{{game}} is out of My Games again.", {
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
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") {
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
      if (event.key === "ArrowRight") answer("played");
      else if (event.key === "ArrowLeft") answer("notPlayed");
      else if (event.key === " ") {
        event.preventDefault();
        answer("skip");
      } else if (event.key === "ArrowDown") {
        event.preventDefault();
        showScreenshots();
      } else if (event.key.toLowerCase() === "t" && game?.videos?.length)
        setTrailer(0);
      else return;
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [answer, undo, checkpoint, onDone, showScreenshots, trailer, game]);

  const title =
    source.kind === "platform" ? (
      <>
        <img
          src={platformImage(source.pick.platform)}
          alt=""
          className="mr-1.5 h-[22px] w-[34px] object-contain"
        />
        <b className="mr-1 font-semibold text-text">
          {source.pick.platform.name}
        </b>
        {pickText(source.pick)}
      </>
    ) : (
      <b className="mr-1 font-semibold text-text">{t("From my library")}</b>
    );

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
        {game.reason ? (
          <span className="inline-flex h-6 items-center gap-1.5 rounded-full bg-info-tint px-2.5 text-xs font-semibold text-info">
            <Link2 size={13} />
            {game.reason.kind === "series"
              ? t("Series: {{name}}", { name: game.reason.name })
              : t("Like {{game}}", { game: game.reason.to })}
          </span>
        ) : null}
        <div className="grid w-full max-w-[760px] grid-cols-[1fr_auto_1fr] items-center gap-7">
          <div className="justify-self-end">
            <RoundButton
              kind="no"
              label={t("Not played")}
              keyLabel="←"
              onClick={() => answer("notPlayed")}
            />
          </div>
          <div className="relative">
            <img
              key={game.igdbId}
              src={game.coverUrl}
              alt={game.name}
              className="h-[342px] w-[256px] animate-fade-in rounded-2xl bg-surface-hover object-cover shadow-[0_24px_60px_rgba(0,0,0,0.55),0_0_0_1px_rgba(255,255,255,0.06)]"
            />
            <button
              type="button"
              onClick={() => answer("skip")}
              title={t("Not sure: it can come back in a later round")}
              className="absolute bottom-0 left-1/2 inline-flex h-[34px] -translate-x-1/2 translate-y-1/2 items-center gap-1.5 whitespace-nowrap rounded-full border border-white/15 bg-[rgb(20_20_22/0.88)] pl-3.5 pr-2 text-[13px] font-semibold text-text-muted shadow-[0_8px_22px_rgba(0,0,0,0.5)] backdrop-blur hover:border-white/25 hover:text-text"
            >
              {t("Skip")} <ArrowRight size={15} />
              <Kbd>{t("Space")}</Kbd>
            </button>
          </div>
          <div className="justify-self-start">
            <RoundButton
              kind="yes"
              label={t("Played")}
              keyLabel="→"
              onClick={() => answer("played")}
            />
          </div>
        </div>
        <div className="mt-4 text-center">
          <h2 className="text-[21px] font-bold tracking-tight text-white">
            {game.name}
          </h2>
          {game.releaseYear ? (
            <div className="text-[13px] text-text-muted">
              {source.kind === "platform"
                ? t("{{year}}, {{platform}}", {
                    year: number(game.releaseYear),
                    platform: source.pick.platform.name,
                  })
                : number(game.releaseYear)}
            </div>
          ) : null}
        </div>
        <div className="flex gap-2">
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
    <div className="relative flex min-h-[calc(100vh-190px)] flex-col">
      {game && !checkpoint ? (
        <div
          aria-hidden
          className="pointer-events-none absolute left-1/2 top-[42%] h-[640px] w-[760px] -translate-x-1/2 -translate-y-1/2 bg-cover bg-center opacity-25 blur-[80px] saturate-150 [mask-image:radial-gradient(closest-side,#000_35%,transparent)]"
          style={{ backgroundImage: `url("${game.coverUrl}")` }}
        />
      ) : null}
      <div className="relative flex items-center gap-2.5">
        <span className="inline-flex h-[34px] items-center gap-1 rounded-[10px] border border-border bg-surface/85 pl-3 pr-1 text-[13px] text-text-muted">
          {title}
          <button
            type="button"
            onClick={onChange}
            className="ml-1 h-[26px] rounded-md px-2.5 text-[12.5px] font-semibold text-accent hover:bg-accent-tint"
          >
            {t("Change")}
          </button>
        </span>
        <span className="flex-1" />
        <span className="mr-1.5 text-[13px] tabular-nums text-text-muted">
          {t("Seen: {{seen}}. Added: {{added}}.", {
            seen: number(answers.length),
            added: number(found.length),
          })}
        </span>
        <Button
          variant="ghost"
          icon={Undo2}
          disabled={!answers.length}
          onClick={undo}
        >
          {t("Undo")} <Kbd>{t("Ctrl+Z")}</Kbd>
        </Button>
        <Button onClick={onDone}>{t("Done")}</Button>
      </div>
      <div className="relative flex flex-1 flex-col items-center justify-center gap-3.5 py-6">
        {stage}
      </div>
      <div className="relative flex min-h-[66px] items-center gap-3 rounded-2xl border border-border/80 bg-surface/85 px-3.5 py-2.5">
        <span className="whitespace-nowrap text-[12.5px] font-semibold text-text-muted">
          {t("Added this round")}
        </span>
        <div className="flex flex-1 gap-1.5 overflow-hidden">
          {found.length ? (
            found.map((entry) => (
              <img
                key={entry.game.igdbId}
                src={entry.game.coverUrl}
                alt=""
                title={entry.game.name}
                className="h-[46px] w-[34px] rounded object-cover shadow-[0_2px_6px_rgba(0,0,0,0.35)]"
              />
            ))
          ) : (
            <span className="text-[12.5px] text-text-faint">
              {t("Games you mark as played show up here, and in My Games.")}
            </span>
          )}
        </div>
      </div>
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
          ? "h-[88px] w-[88px] border-transparent bg-accent text-accent-fg hover:bg-accent-hover"
          : "h-[76px] w-[76px] border-border bg-surface/85 text-danger hover:border-danger-border hover:bg-danger-tint",
      )}
    >
      {kind === "yes" ? (
        <Check size={40} strokeWidth={2.8} />
      ) : (
        <X size={34} strokeWidth={2.6} />
      )}
      <span className="absolute -bottom-[26px] left-1/2 -translate-x-1/2 text-text-muted">
        <Kbd>{keyLabel}</Kbd>
      </span>
      <span className="absolute left-1/2 top-[calc(100%+30px)] -translate-x-1/2 whitespace-nowrap text-xs font-semibold text-text-muted">
        {label}
      </span>
    </button>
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
      className="inline-flex h-[30px] items-center gap-1.5 rounded-[9px] border border-border bg-surface/80 px-3 text-[12.5px] font-semibold text-text-muted hover:bg-surface-hover hover:text-text"
    >
      <Icon size={14} />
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
      role="dialog"
      aria-label={t("Trailer of {{game}}", { game: game.name })}
      className="fixed inset-0 z-[60] grid place-items-center bg-black/90 p-10 backdrop-blur-sm"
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
        title={t("Trailer of {{game}}", { game: game.name })}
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
        <Button variant="ghost" onClick={onClose}>
          {t("Close")} <Kbd>{t("Esc")}</Kbd>
        </Button>
      </div>
    </div>,
    document.body,
  );
}

/* ── The end: what was found, and the hours ───────────────────────────── */

const HOUR_PICKS = [5, 20, 50, 100, 200];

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
  return (
    <div className="mx-auto max-w-[880px] pb-10">
      <h2 className="text-[28px] font-bold tracking-tight text-text">
        {found.length
          ? t("{{count}} games back in My Games", { count: found.length })
          : t("No games added this round.")}
      </h2>
      {found.length ? (
        <p className="mb-5 mt-1 text-sm text-text-muted">
          {t(
            "Add how long you played them, if you remember. It counts toward each game's total.",
          )}
        </p>
      ) : null}
      <ul>
        {found.map((entry) => (
          <li
            key={entry.game.igdbId}
            className="grid grid-cols-[52px_1fr_auto] items-center gap-4 border-t border-border/55 py-3 last:border-b"
          >
            <img
              src={entry.game.coverUrl}
              alt=""
              className="h-[70px] w-[52px] rounded-md object-cover shadow-[0_3px_10px_rgba(0,0,0,0.45)]"
            />
            <div className="min-w-0">
              <div className="truncate text-[14.5px] font-semibold text-text">
                {entry.game.name}
                {entry.game.releaseYear ? (
                  <small className="ml-2 text-[12.5px] font-medium text-text-faint">
                    {number(entry.game.releaseYear)}
                  </small>
                ) : null}
              </div>
              <HourPicker
                hours={entry.hours}
                label={entry.game.name}
                onChange={(hours) => setHours(entry, hours)}
              />
            </div>
            <button
              type="button"
              aria-label={t("Take {{game}} out of My Games", {
                game: entry.game.name,
              })}
              title={t("Take {{game}} out of My Games", {
                game: entry.game.name,
              })}
              onClick={() => remove(entry)}
              className="grid h-8 w-8 place-items-center rounded-lg text-text-faint hover:bg-surface-hover hover:text-danger"
            >
              <X size={16} />
            </button>
          </li>
        ))}
      </ul>
      <div className="mt-6 flex flex-wrap gap-2.5">
        {found.length ? (
          <Button variant="primary" onClick={() => setActiveView("games")}>
            {t("Open My Games")}
          </Button>
        ) : null}
        <Button onClick={onAnotherPlatform}>{t("Another platform")}</Button>
        {source ? (
          <Button variant="ghost" onClick={onKeepGoing}>
            {source.kind === "platform"
              ? t("Keep going with {{platform}}", {
                  platform: source.pick.platform.name,
                })
              : t("Keep going")}
          </Button>
        ) : null}
      </div>
    </div>
  );
}

function HourPicker({
  hours,
  label,
  onChange,
}: {
  hours: number | null;
  label: string;
  onChange: (hours: number | null) => void;
}) {
  const [typed, setTyped] = useState("");
  const picked = HOUR_PICKS.includes(hours ?? -1);
  function commit() {
    const value = Number(typed.replace(",", "."));
    if (!typed.trim()) return;
    if (Number.isFinite(value) && value > 0 && value < 100_000) onChange(value);
    setTyped("");
  }
  return (
    <div className="mt-2 flex flex-wrap gap-1.5">
      {HOUR_PICKS.map((pick) => (
        <button
          key={pick}
          type="button"
          aria-pressed={hours === pick}
          onClick={() => onChange(hours === pick ? null : pick)}
          className={clsx(
            "h-[30px] rounded-[9px] border px-2.5 text-[12.5px] font-semibold tabular-nums",
            hours === pick
              ? "border-accent/60 bg-accent-tint text-accent"
              : "border-border text-text-muted hover:bg-surface-hover hover:text-text",
          )}
        >
          {pick >= 200
            ? t("{{hours}} h+", { hours: number(pick) })
            : t("about {{hours}} h", { hours: number(pick) })}
        </button>
      ))}
      <input
        inputMode="decimal"
        aria-label={t("Hours for {{game}}", { game: label })}
        placeholder={
          hours !== null && !picked
            ? t("{{hours}} h", { hours: number(hours) })
            : t("Hours")
        }
        value={typed}
        onChange={(event) => setTyped(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") commit();
        }}
        className={clsx(
          "h-[30px] w-[86px] rounded-[9px] border bg-bg px-2.5 text-[12.5px] text-text outline-none focus:border-accent",
          hours !== null && !picked ? "border-accent/60" : "border-border",
        )}
      />
    </div>
  );
}
