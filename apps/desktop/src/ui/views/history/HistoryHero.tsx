import type { GameSource } from "@playcounter/shared";
import clsx from "clsx";
import {
  BarChart3,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Flame,
  Minus,
  Timer,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { useRef, useState, type ReactNode, type Ref } from "react";
import { Trans } from "react-i18next";
import { useGameDetails } from "../../../gameDetails";
import {
  canStepHistorySelection,
  historySelectionFromRange,
  stepHistorySelection,
  type DailyTotal,
  type HistoryHighlight,
  type HistoryRange,
  type HistorySelection,
  type SummaryStats,
} from "@playcounter/core/historyStats";
import {
  markCoverUnavailable,
  usePickedBanner,
  usePickedCovers,
} from "../../../pickedCovers";
import { formatDuration } from "../../components";
import { heroArtwork } from "../../GameBanner";
import { ArtImage } from "../../ArtImage";
import { GameCover } from "../../GameCover";
import { appLocale, getT } from "../../../i18n";
import { HistoryDatePicker } from "./HistoryDatePicker";
import { historyChips, historySpanLabel } from "./historyRangeLabels";
import { HistoryTimelineStrip } from "./HistoryTimelineStrip";

const t = getT("history");

/* The History hero: one headline number for the selected range, the range
   chips that scope the whole page (the active one steps back and forth), and
   the highlights worth noticing. The most played game's key art sits behind
   it, the way the library hero does. */

export type HeroArtworkGame = {
  gameId: number;
  source?: GameSource | null;
  igdbId?: number;
  coverUrl: string;
};

/** The range before, for "18% more than September 2026". */
export type HistoryComparison = { previousSeconds: number; label: string };

function formatDay(dateKey: string, withWeekday = false) {
  return new Date(`${dateKey}T00:00:00`).toLocaleDateString(appLocale(), {
    ...(withWeekday ? { weekday: "short" } : {}),
    month: "short",
    day: "numeric",
  });
}

function formatStart(startedAt: string) {
  return new Date(startedAt).toLocaleDateString(appLocale(), {
    month: "short",
    day: "numeric",
  });
}

function daysIn(range: HistoryRange) {
  return Math.max(1, Math.round((range.toMs - range.fromMs) / 86_400_000));
}

const timeMarkup = <span className="font-mono font-bold tracking-tighter" />;

export function HistoryHero({
  selection,
  onSelectionChange,
  rangeLabel,
  range,
  nowMs,
  rangeStats,
  allTimeStats,
  lifetimeSeconds,
  comparison,
  highlights,
  firstSessionMs,
  historyDaily,
  showDurationDays,
  artworkGame,
  resolveGameCover,
  onHighlight,
  practice,
}: {
  selection: HistorySelection;
  onSelectionChange: (selection: HistorySelection) => void;
  rangeLabel: string;
  /** The days on show; null = all time. */
  range: HistoryRange | null;
  nowMs: number;
  rangeStats: SummaryStats;
  allTimeStats: SummaryStats;
  /** All time only: the My Games total, edits and launcher time included. */
  lifetimeSeconds: number | null;
  comparison: HistoryComparison | null;
  highlights: HistoryHighlight[];
  firstSessionMs: number | null;
  /** Playtime per day over the whole history, for the strip and the picker. */
  historyDaily: ReadonlyMap<string, DailyTotal>;
  showDurationDays: boolean;
  artworkGame: HeroArtworkGame | null;
  resolveGameCover: (key: string | null) => string | null;
  onHighlight: (highlight: HistoryHighlight) => void;
  practice: boolean;
}) {
  const details = useGameDetails(artworkGame?.igdbId);
  const pickedArt = usePickedBanner(artworkGame);
  const wideArt = heroArtwork(
    pickedArt,
    details.status === "ready" ? details.details : null,
  );
  // Without wide art the portrait cover stands in, blurred into a colour
  // wash the way the library banner does it, never stretched as a photo.
  const artwork = wideArt ?? artworkGame?.coverUrl ?? null;
  const coverOnly = !wideArt && artwork !== null;
  const hasSessions = rangeStats.sessionCount > 0;
  const hasPlaytime = hasSessions || (lifetimeSeconds ?? 0) > 0;
  const pickRef = useRef<HTMLButtonElement>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const chips = historyChips();
  const onChip = chips.some((chip) => chip.kind === selection.kind);
  // What a guide rings on its sample history.
  const guideName = (name: string) => (practice ? name : undefined);
  const pick = (next: HistorySelection) => {
    setPickerOpen(false);
    onSelectionChange(next);
  };
  const stepper = (
    label: ReactNode,
    labelProps: {
      ref?: Ref<HTMLButtonElement>;
      onClick: () => void;
      title?: string;
      "data-chip"?: string;
      "aria-haspopup"?: "dialog";
      "aria-expanded"?: boolean;
    },
  ) => (
    <span
      data-tour={guideName("demo-history-stepper")}
      className="inline-flex h-8 items-stretch rounded-full border border-accent bg-accent text-[13px] font-semibold text-accent-fg shadow-sm"
    >
      <button
        type="button"
        aria-label={t("Previous period")}
        disabled={
          !canStepHistorySelection(selection, -1, nowMs, firstSessionMs)
        }
        onClick={() => pick(stepHistorySelection(selection, -1))}
        className="grid w-7 place-items-center rounded-full transition-colors hover:bg-black/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-fg/50 disabled:pointer-events-none disabled:opacity-30"
      >
        <ChevronLeft aria-hidden="true" size={15} strokeWidth={2.5} />
      </button>
      <button
        type="button"
        {...labelProps}
        // A chip's label goes back to its current period; a picked date
        // range's opens the date picker, which takes a mouse.
        data-controller-item={
          labelProps["data-chip"] ? "history-filter" : undefined
        }
        data-controller-key={
          labelProps["data-chip"]
            ? `history-range-${labelProps["data-chip"]}`
            : undefined
        }
        className="inline-flex items-center gap-1.5 whitespace-nowrap px-0.5 underline-offset-[3px] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-fg/50"
      >
        {label}
      </button>
      <button
        type="button"
        aria-label={t("Next period")}
        disabled={!canStepHistorySelection(selection, 1, nowMs, firstSessionMs)}
        onClick={() => pick(stepHistorySelection(selection, 1))}
        className="grid w-7 place-items-center rounded-full transition-colors hover:bg-black/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-fg/50 disabled:pointer-events-none disabled:opacity-30"
      >
        <ChevronRight aria-hidden="true" size={15} strokeWidth={2.5} />
      </button>
    </span>
  );
  const chipClass = (active: boolean) =>
    clsx(
      "inline-flex h-8 items-center gap-1.5 rounded-full border px-3.5 text-[13px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60",
      active
        ? "border-accent bg-accent text-accent-fg shadow-sm"
        : "border-border bg-bg/50 text-text-muted hover:border-text-faint hover:text-text",
    );
  // The days on show by their dates: the eyebrow already says "30 days".
  // All time (null) counts from the first session up to today.
  const describeStrip = (span: HistoryRange | null) =>
    t("{{range}} · {{count}} days", {
      range: span ? historySpanLabel(span, nowMs) : t("All time"),
      count: daysIn(
        span ?? {
          fromMs: new Date(firstSessionMs ?? nowMs).setHours(0, 0, 0, 0),
          toMs: new Date(nowMs).setHours(24, 0, 0, 0),
        },
      ),
    });

  return (
    <section
      aria-label={t("History summary")}
      data-tour="history-hero"
      className="relative overflow-hidden rounded-2xl border border-border/80 bg-surface shadow-raised"
    >
      {artwork ? (
        <ArtImage
          key={artwork}
          src={artwork}
          aria-hidden="true"
          onError={() => markCoverUnavailable(artwork)}
          className={clsx(
            "history-hero-art pointer-events-none absolute inset-0 h-full w-full object-cover object-[50%_30%]",
            coverOnly && "scale-125 blur-3xl saturate-150",
          )}
        />
      ) : null}
      <div
        aria-hidden="true"
        className={clsx(
          "pointer-events-none absolute inset-0",
          artwork ? "history-hero-shade" : "history-hero-glow",
        )}
      />
      <div className="relative grid gap-6 p-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] lg:gap-8 lg:p-7">
        <div className="min-w-0">
          <p
            data-history-range
            className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.14em] text-accent-ink"
          >
            <BarChart3 aria-hidden="true" size={12} />
            {rangeLabel}
          </p>
          {hasPlaytime ? (
            <>
              <h1
                data-tour={guideName("demo-history-total")}
                className="mt-2 font-serif text-[34px] font-normal leading-[1.1] tracking-tight text-text drop-shadow-md [text-wrap:balance] sm:text-[42px]"
              >
                {lifetimeSeconds !== null ? (
                  <Trans
                    t={t}
                    i18nKey="<time>{{duration}}</time> played in total"
                    values={{
                      duration: formatDuration(
                        lifetimeSeconds,
                        showDurationDays,
                      ),
                    }}
                    components={{ time: timeMarkup }}
                  />
                ) : selection.kind === "day" && selection.offset === 0 ? (
                  <Trans
                    t={t}
                    i18nKey="<time>{{duration}}</time> played today"
                    values={{
                      duration: formatDuration(
                        rangeStats.totalSeconds,
                        showDurationDays,
                      ),
                    }}
                    components={{ time: timeMarkup }}
                  />
                ) : selection.kind === "day" && range ? (
                  <Trans
                    t={t}
                    i18nKey="<time>{{duration}}</time> played<br/>on {{date}}"
                    values={{
                      duration: formatDuration(
                        rangeStats.totalSeconds,
                        showDurationDays,
                      ),
                      date: new Date(range.fromMs).toLocaleDateString(
                        appLocale(),
                        {
                          weekday: "long",
                          month: "short",
                          day: "numeric",
                          ...(new Date(range.fromMs).getFullYear() !==
                          new Date(nowMs).getFullYear()
                            ? { year: "numeric" }
                            : {}),
                        },
                      ),
                    }}
                    components={{ time: timeMarkup, br: <br /> }}
                  />
                ) : (
                  <Trans
                    t={t}
                    i18nKey="<time>{{duration}}</time> played<br/>across {{count}} days"
                    count={rangeStats.activeDays}
                    values={{
                      duration: formatDuration(
                        rangeStats.totalSeconds,
                        showDurationDays,
                      ),
                    }}
                    components={{ time: timeMarkup, br: <br /> }}
                  />
                )}
              </h1>
              {hasSessions ? (
                <>
                  <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm text-text-muted">
                    <Fact
                      value={String(rangeStats.sessionCount)}
                      unit={t("sessions", { count: rangeStats.sessionCount })}
                    />
                    <Fact
                      label={t("average")}
                      value={formatDuration(
                        rangeStats.averageSeconds,
                        showDurationDays,
                      )}
                    />
                    <Fact
                      label={t("current streak")}
                      value={t("{{count}} days", {
                        count: allTimeStats.currentStreakDays,
                      })}
                    />
                    {firstSessionMs !== null ? (
                      <Fact
                        label={t("first session")}
                        value={new Date(firstSessionMs).toLocaleDateString(
                          appLocale(),
                          {
                            day: "numeric",
                            month: "short",
                            year: "numeric",
                          },
                        )}
                      />
                    ) : null}
                  </p>
                  {comparison && comparison.previousSeconds > 0 ? (
                    <ComparisonLine
                      seconds={rangeStats.totalSeconds}
                      comparison={comparison}
                      dataTour={guideName("demo-history-compare")}
                    />
                  ) : null}
                </>
              ) : null}
            </>
          ) : (
            <>
              <h1 className="mt-2 font-serif text-[34px] font-normal leading-[1.1] tracking-tight text-text sm:text-[42px]">
                {selection.kind === "all"
                  ? t("Nothing played yet")
                  : t("Nothing played in this range")}
              </h1>
              <p className="mt-3 text-sm text-text-muted">
                {selection.kind === "all"
                  ? t("Start a tracked game and your first session lands here.")
                  : t("Pick a wider range to see your sessions.")}
              </p>
            </>
          )}
          <div
            role="group"
            aria-label={t("Range")}
            data-tour={guideName("demo-history-ranges")}
            className="mt-5 flex flex-wrap gap-1.5"
          >
            {chips.map((chip) =>
              selection.kind === chip.kind && selection.kind !== "all" ? (
                <span key={chip.kind} className="contents">
                  {stepper(rangeLabel, {
                    "data-chip": chip.kind,
                    title:
                      selection.offset !== 0
                        ? t("Back to the current period")
                        : undefined,
                    onClick: () =>
                      pick({ kind: chip.kind, offset: 0 } as HistorySelection),
                  })}
                </span>
              ) : (
                <button
                  key={chip.kind}
                  type="button"
                  data-chip={chip.kind}
                  // Picked, the chip becomes a stepper: the controller's
                  // ring follows the key to its label.
                  data-controller-item="history-filter"
                  data-controller-key={`history-range-${chip.kind}`}
                  aria-pressed={selection.kind === chip.kind}
                  onClick={() =>
                    pick(
                      chip.kind === "all"
                        ? { kind: "all" }
                        : { kind: chip.kind, offset: 0 },
                    )
                  }
                  className={chipClass(selection.kind === chip.kind)}
                >
                  {chip.label}
                </button>
              ),
            )}
            {onChip ? (
              <button
                ref={pickRef}
                type="button"
                aria-haspopup="dialog"
                aria-expanded={pickerOpen}
                onClick={() => setPickerOpen((open) => !open)}
                className={chipClass(false)}
              >
                <CalendarDays aria-hidden="true" size={14} />
                {t("Pick dates")}
              </button>
            ) : (
              stepper(
                <>
                  <CalendarDays aria-hidden="true" size={14} />
                  {rangeLabel}
                </>,
                {
                  ref: pickRef,
                  title: t("Pick dates"),
                  "aria-haspopup": "dialog",
                  "aria-expanded": pickerOpen,
                  onClick: () => setPickerOpen((open) => !open),
                },
              )
            )}
          </div>
          {pickerOpen ? (
            <HistoryDatePicker
              anchorRef={pickRef}
              selection={selection}
              nowMs={nowMs}
              firstSessionMs={firstSessionMs}
              historyDaily={historyDaily}
              showDurationDays={showDurationDays}
              practice={practice}
              onPick={pick}
              onClose={() => setPickerOpen(false)}
            />
          ) : null}
        </div>
        {highlights.length > 0 ? (
          <ul
            aria-label={t("Highlights")}
            className="grid auto-rows-fr content-start gap-2.5 sm:grid-cols-2 xl:grid-cols-3"
          >
            {highlights.map((highlight) => (
              <li key={highlight.kind} className="min-w-0">
                <HighlightCard
                  highlight={highlight}
                  showDurationDays={showDurationDays}
                  resolveGameCover={resolveGameCover}
                  onClick={() => onHighlight(highlight)}
                />
              </li>
            ))}
          </ul>
        ) : null}
        {firstSessionMs !== null ? (
          <HistoryTimelineStrip
            historyDaily={historyDaily}
            firstSessionMs={firstSessionMs}
            nowMs={nowMs}
            range={range}
            describe={describeStrip}
            onPick={(span) =>
              onSelectionChange(
                historySelectionFromRange(span.fromMs, span.toMs, nowMs),
              )
            }
          />
        ) : null}
      </div>
    </section>
  );
}

/* More or less than the period before, in the muted text colour: more
   playtime is not better or worse, so no green or red. */
function ComparisonLine({
  seconds,
  comparison,
  dataTour,
}: {
  seconds: number;
  comparison: HistoryComparison;
  dataTour?: string;
}) {
  const change =
    (seconds - comparison.previousSeconds) / comparison.previousSeconds;
  const percent = new Intl.NumberFormat(appLocale(), {
    style: "percent",
    maximumFractionDigits: 0,
  }).format(Math.abs(change));
  const rounded = Math.round(change * 100);
  const Icon = rounded > 0 ? TrendingUp : rounded < 0 ? TrendingDown : Minus;
  const strong = <span className="font-mono font-semibold text-text" />;
  return (
    <p
      data-history-compare
      data-tour={dataTour}
      className="mt-1.5 flex items-center gap-1.5 text-sm text-text-muted"
    >
      <Icon aria-hidden="true" size={15} className="shrink-0 text-text" />
      <span>
        {rounded === 0 ? (
          t("About as much as {{period}}", { period: comparison.label })
        ) : rounded > 0 ? (
          <Trans
            t={t}
            i18nKey="<b>{{percent}}</b> more than {{period}}"
            values={{ percent, period: comparison.label }}
            components={{ b: strong }}
          />
        ) : (
          <Trans
            t={t}
            i18nKey="<b>{{percent}}</b> less than {{period}}"
            values={{ percent, period: comparison.label }}
            components={{ b: strong }}
          />
        )}
      </span>
    </p>
  );
}

function Fact({
  label,
  value,
  unit,
}: {
  label?: string;
  value: string;
  unit?: string;
}) {
  return (
    <span className="inline-flex items-baseline gap-1.5">
      {label ? <span>{label}</span> : null}
      <span className="font-mono font-semibold text-text">{value}</span>
      {unit ? <span>{unit}</span> : null}
    </span>
  );
}

function highlightCopy(
  highlight: HistoryHighlight,
  showDurationDays: boolean,
): { label: string; value: string; detail: ReactNode; title: string } {
  switch (highlight.kind) {
    case "longestSession":
      return {
        label: t("Longest session"),
        value: formatDuration(highlight.seconds, showDurationDays),
        detail: (
          <>
            <Em>{highlight.name}</Em> ·{" "}
            {formatStart(highlight.session.startedAt)}
          </>
        ),
        title: t("Show this session"),
      };
    case "bestStreak":
      return {
        label: t("Best streak"),
        value: t("{{count}} days", { count: highlight.days }),
        detail: (
          <>
            {formatDay(highlight.fromKey)} – {formatDay(highlight.toKey)} ·{" "}
            <Em>{formatDuration(highlight.seconds, showDurationDays)}</Em>
          </>
        ),
        title: t("Show these days"),
      };
    case "mostPlayed":
      return {
        label: t("Most played"),
        value: formatDuration(highlight.seconds, showDurationDays),
        detail: (
          <>
            <Em>{highlight.name}</Em> · {Math.round(highlight.share * 100)} %
          </>
        ),
        title: t("Show sessions of this game"),
      };
    case "busiestDay":
      return {
        label: t("Busiest day"),
        value: formatDuration(highlight.seconds, showDurationDays),
        detail: (
          <>
            {formatDay(highlight.dateKey, true)} ·{" "}
            <Em>{t("{{count}} games", { count: highlight.gameCount })}</Em>
          </>
        ),
        title: t("Show this day"),
      };
    case "mostSessions":
      return {
        label: t("On a roll"),
        value: t("{{count}} sessions", { count: highlight.sessionCount }),
        detail: <Em>{highlight.name}</Em>,
        title: t("Show sessions of this game"),
      };
    case "comeback":
      return {
        label: t("Came back after"),
        value: t("{{count}} days", { count: highlight.gapDays }),
        detail: (
          <>
            <Em>{highlight.name}</Em> ·{" "}
            {formatStart(highlight.session.startedAt)}
          </>
        ),
        title: t("Show sessions of this game"),
      };
  }
}

function Em({ children }: { children: ReactNode }) {
  return <span className="font-semibold text-text">{children}</span>;
}

function HighlightCard({
  highlight,
  showDurationDays,
  resolveGameCover,
  onClick,
}: {
  highlight: HistoryHighlight;
  showDurationDays: boolean;
  resolveGameCover: (key: string | null) => string | null;
  onClick: () => void;
}) {
  const copy = highlightCopy(highlight, showDurationDays);
  const pickedCovers = usePickedCovers();
  const coverUrl =
    highlight.kind === "busiestDay"
      ? resolveGameCover(highlight.topGameKey)
      : highlight.kind === "bestStreak"
        ? null
        : (pickedCovers[highlight.gameKey] ?? highlight.coverUrl);

  return (
    <button
      type="button"
      title={copy.title}
      data-highlight={highlight.kind}
      onClick={onClick}
      className="grid h-full w-full grid-cols-[44px_minmax(0,1fr)] items-center gap-3 rounded-xl border border-border/90 bg-bg/60 p-3 text-left backdrop-blur-sm transition hover:-translate-y-px hover:border-accent/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
    >
      {highlight.kind === "bestStreak" ? (
        <span
          aria-hidden="true"
          className="grid aspect-[3/4] w-11 place-items-center rounded-md bg-gradient-to-br from-accent to-accent/40 text-accent-fg shadow-sm"
        >
          <Flame size={20} />
        </span>
      ) : coverUrl ? (
        <GameCover
          src={coverUrl}
          alt=""
          loading="lazy"
          draggable={false}
          className="aspect-[3/4] w-11 rounded-md object-cover shadow-sm"
        />
      ) : (
        <span
          aria-hidden="true"
          className="grid aspect-[3/4] w-11 place-items-center rounded-md bg-surface-hover text-text-faint shadow-sm"
        >
          <Timer size={16} />
        </span>
      )}
      <span className="min-w-0">
        <span className="block text-[10px] font-bold uppercase tracking-[0.14em] text-text-faint">
          {copy.label}
        </span>
        <span className="mt-0.5 block truncate font-mono text-lg font-bold leading-tight text-text">
          {copy.value}
        </span>
        <span className="mt-0.5 block truncate text-xs text-text-muted">
          {copy.detail}
        </span>
      </span>
    </button>
  );
}
