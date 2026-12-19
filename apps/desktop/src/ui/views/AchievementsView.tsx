import { useEffect, useMemo, useState, type KeyboardEvent } from "react";
import {
  BadgeCheck,
  CalendarCheck,
  ChevronDown,
  Flame,
  Gamepad2,
  Joystick,
  Medal,
  Trophy,
  type LucideIcon,
} from "lucide-react";
import clsx from "clsx";
import { milestoneMetrics } from "@playcounter/core/milestones";
import { usePickedCovers } from "../../pickedCovers";
import {
  createGameIdentityResolver,
  resolvedCanonicalGameKey,
  selectLibraryExeCache,
  useAppStore,
} from "../../store";
import { providerFloors } from "@playcounter/core/library/playtimeFloor";
import { AchievementHero } from "./achievements/AchievementHero";
import { GameLadderRow } from "./achievements/GameLadderRow";
import { LadderRow } from "./achievements/LadderRow";
import { MonthHistoryRow } from "./achievements/MonthHistoryRow";
import {
  groupMeta,
  buildAchievementCatalog,
  buildGameLadders,
  buildMonthHistory,
  monthLabel,
  recentUnlocks,
  summarizeAchievements,
  type AchievementCatalog,
  type AchievementCatalogItem,
  type AchievementGroupId,
} from "./achievements/achievementCatalog";
import { appLocale, getT } from "../../i18n";
import { Button } from "../primitives";
import { useLibraryRenderWindow } from "../useLibraryRenderWindow";
import { useHiddenGameKeys } from "../useHiddenGameKeys";
import { GuideLink } from "../tour/GuideLink";
import { findTour } from "../tour/tourDefinitions";
import {
  completeTourStep,
  TOUR_ACHIEVEMENTS_PAGE_TABS,
  tourSampleAchievementsPage,
} from "../tour/tourDemoDetails";
import { TabBumperHint } from "../TabBumperHint";

const t = getT("achievements");

const GAME_LADDER_BATCH = 20;

type Tab = "milestones" | "games";

function achievementTabs(): Array<{
  id: Tab;
  label: string;
  icon: LucideIcon;
}> {
  return [
    { id: "milestones", label: t("Milestones"), icon: Medal },
    { id: "games", label: t("Game ladders"), icon: Gamepad2 },
  ];
}

const GROUP_ICONS: Record<AchievementGroupId, LucideIcon> = {
  total: Trophy,
  month: CalendarCheck,
  game: Gamepad2,
  streak: Flame,
  verified: BadgeCheck,
  emulator: Joystick,
};

/** A shelf can hide games from Achievements: their ladders and unlocks go.
 *  Milestones over all games keep counting them, so nothing won disappears. */
function withoutHiddenGames(
  catalog: AchievementCatalog,
  hiddenKeys: ReadonlySet<string>,
): AchievementCatalog {
  const items = catalog.get("game");
  if (!items || hiddenKeys.size === 0) return catalog;
  const next = new Map(catalog);
  next.set(
    "game",
    items.filter((item) => !hiddenKeys.has(item.scope)),
  );
  return next;
}

function milestoneGroups() {
  return groupMeta().filter((group) => group.id !== "game");
}

/** Game ladders are scoped by the game's identity key, so a picked cover
 *  replaces the one the award was saved with. */
function withPickedCovers(
  catalog: AchievementCatalog,
  pickedCovers: Record<string, string>,
): AchievementCatalog {
  const items = catalog.get("game");
  if (!items) return catalog;
  const next = new Map(catalog);
  next.set(
    "game",
    items.map((item) =>
      pickedCovers[item.scope]
        ? { ...item, coverUrl: pickedCovers[item.scope] }
        : item,
    ),
  );
  return next;
}

export function AchievementsView() {
  const [tab, setTab] = useState<Tab>("milestones");
  // While the Achievements guide runs, a newcomer's empty page shows sample
  // milestones and ladders; none of it is the player's. Each step says which
  // tab it needs.
  const activeTour = useAppStore((state) => state.activeTour);
  const guideRunning = activeTour?.tourId === "game-achievements";
  const sample = useMemo(
    () => (guideRunning ? tourSampleAchievementsPage() : null),
    [guideRunning],
  );
  const guideStepId = useMemo(
    () =>
      guideRunning && activeTour
        ? findTour(activeTour.tourId)?.steps[activeTour.stepIndex]?.id
        : undefined,
    [guideRunning, activeTour?.tourId, activeTour?.stepIndex],
  );
  useEffect(() => {
    const needed = guideStepId
      ? TOUR_ACHIEVEMENTS_PAGE_TABS[guideStepId]
      : undefined;
    if (needed) setTab(needed);
  }, [guideStepId]);
  const realAwardedMilestones = useAppStore((state) => state.awardedMilestones);
  const awardedMilestones = sample?.awardedMilestones ?? realAwardedMilestones;
  const sessions = useAppStore((state) => state.recentSessions);
  const archivedSeconds = useAppStore((state) => state.archivedSeconds);
  const archivedGameSeconds = useAppStore((state) => state.archivedGameSeconds);
  const archivedPhoneGames = useAppStore((state) => state.archivedPhoneGames);
  const archivedConsoleSeconds = useAppStore(
    (state) => state.archivedConsoleSeconds,
  );
  const playtimeAdjustments = useAppStore((state) => state.playtimeAdjustments);
  const verifiedContributions = useAppStore(
    (state) => state.contributionCounts.verified,
  );
  const verifiedEmulatorContributions = useAppStore(
    (state) => state.emulatorContributionCounts.verified,
  );
  const gameMetadata = useAppStore((state) => state.gameMetadata);
  const exeCache = useAppStore(selectLibraryExeCache);
  const libraryImports = useAppStore((state) => state.libraryImports);
  const resolveIgdbId = useMemo(
    () => createGameIdentityResolver(gameMetadata, exeCache, libraryImports),
    [exeCache, gameMetadata, libraryImports],
  );
  const realMetrics = useMemo(
    () =>
      milestoneMetrics({
        sessions,
        archivedSeconds,
        archivedGameSeconds,
        archivedConsoleSeconds,
        archivedPhoneGames,
        playtimeAdjustments,
        providerFloors: providerFloors(libraryImports.values()),
        verifiedContributions,
        verifiedEmulatorContributions,
        resolveIgdbId,
      }),
    [
      archivedConsoleSeconds,
      archivedPhoneGames,
      archivedGameSeconds,
      archivedSeconds,
      playtimeAdjustments,
      libraryImports,
      resolveIgdbId,
      sessions,
      verifiedContributions,
      verifiedEmulatorContributions,
    ],
  );
  const metrics = sample?.metrics ?? realMetrics;
  const realGameLabels = useMemo(() => {
    const labels = new Map<string, { name: string; coverUrl: string }>();
    for (const game of gameMetadata.values()) {
      labels.set(
        resolvedCanonicalGameKey(
          {
            gameId: game.id,
            source: game.source,
            igdbId: game.igdbId,
            gameName: game.name,
            coverUrl: game.coverUrl,
          },
          resolveIgdbId,
        ),
        { name: game.name, coverUrl: game.coverUrl },
      );
    }
    return labels;
  }, [gameMetadata, resolveIgdbId]);
  const gameLabels = sample?.gameLabels ?? realGameLabels;
  const pickedCovers = usePickedCovers();
  const hiddenKeys = useHiddenGameKeys("achievements");
  const catalog = useMemo(
    () =>
      withoutHiddenGames(
        withPickedCovers(
          buildAchievementCatalog(awardedMilestones, metrics, gameLabels),
          pickedCovers,
        ),
        hiddenKeys,
      ),
    [awardedMilestones, gameLabels, hiddenKeys, metrics, pickedCovers],
  );
  const summary = useMemo(
    () => summarizeAchievements(catalog, metrics.monthKey),
    [catalog, metrics.monthKey],
  );
  const recent = useMemo(() => recentUnlocks(catalog, 3), [catalog]);
  const nextUp = useMemo(
    () => nextMilestones(catalog, metrics.monthKey, 3),
    [catalog, metrics.monthKey],
  );
  const monthHistory = useMemo(
    () => buildMonthHistory(catalog, metrics.monthKey),
    [catalog, metrics.monthKey],
  );
  const gameLadders = useMemo(() => buildGameLadders(catalog), [catalog]);
  const hiddenGameCount = useMemo(() => {
    const displayed = new Set(
      (catalog.get("game") ?? []).map((item) => item.scope),
    );
    return [...metrics.games.entries()].filter(
      ([key, game]) =>
        game.hours > 0 && !displayed.has(key) && !hiddenKeys.has(key),
    ).length;
  }, [catalog, hiddenKeys, metrics.games]);
  const gameItems = catalog.get("game") ?? [];
  const milestoneLadders = milestoneGroups().map((group) => ({
    category: group.id,
    rungs: (catalog.get(group.id) ?? []).filter(
      (item) => group.id !== "month" || item.scope === metrics.monthKey,
    ),
  }));
  const tabCounts: Record<Tab, { unlocked: number; total: number }> = {
    milestones: { unlocked: summary.fixedUnlocked, total: summary.fixedTotal },
    games: {
      unlocked: gameItems.filter((item) => item.milestone).length,
      total: gameItems.length,
    },
  };

  const handleTabKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const index = achievementTabs().findIndex((entry) => entry.id === tab);
    const step = event.key === "ArrowRight" ? 1 : -1;
    const next =
      achievementTabs()[
        (index + step + achievementTabs().length) % achievementTabs().length
      ]!;
    setTab(next.id);
    document.getElementById(`achievements-tab-${next.id}`)?.focus();
  };

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <div data-tour="achievements-hero">
        <AchievementHero summary={summary} nextUp={nextUp} recent={recent} />
      </div>

      <div className="flex min-w-0 flex-wrap items-end justify-between gap-3 border-b border-border">
        <div
          role="tablist"
          aria-label={t("Achievement sections")}
          onKeyDown={handleTabKeyDown}
          className="flex gap-1"
        >
          <TabBumperHint button="LB" />
          {achievementTabs().map(({ id, label, icon: Icon }) => {
            const selected = tab === id;
            const counts = tabCounts[id];
            return (
              <button
                key={id}
                type="button"
                role="tab"
                id={`achievements-tab-${id}`}
                aria-selected={selected}
                aria-controls={`achievements-panel-${id}`}
                tabIndex={selected ? 0 : -1}
                data-tour={
                  guideRunning ? `demo-achievements-tab-${id}` : undefined
                }
                onClick={() => {
                  setTab(id);
                  // "Open Game ladders" is done once that tab opens.
                  if (id === "games" && tab !== "games")
                    completeTourStep("game-achievements", "tabs");
                }}
                className={clsx(
                  "relative inline-flex items-center gap-2 rounded-t-lg px-4 py-2.5 text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60",
                  selected
                    ? "text-accent-ink after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:bg-accent"
                    : "text-text-muted hover:text-text",
                )}
              >
                <Icon size={15} />
                {label}
                <span
                  className={clsx(
                    "font-mono text-[11px] tabular-nums",
                    selected ? "text-accent-ink/70" : "text-text-faint",
                  )}
                >
                  {counts.unlocked.toLocaleString(appLocale())}/
                  {counts.total.toLocaleString(appLocale())}
                </span>
              </button>
            );
          })}
          <TabBumperHint button="RB" />
        </div>
      </div>

      {tab === "milestones" ? (
        <div
          id="achievements-panel-milestones"
          role="tabpanel"
          aria-labelledby="achievements-tab-milestones"
          className="grid gap-3"
        >
          {milestoneLadders.map((ladder) => (
            <MilestoneLadder
              key={ladder.category}
              category={ladder.category}
              rungs={ladder.rungs}
              currentMonthKey={metrics.monthKey}
              monthHistory={monthHistory}
            />
          ))}
        </div>
      ) : (
        <div
          id="achievements-panel-games"
          role="tabpanel"
          aria-labelledby="achievements-tab-games"
        >
          <GameSection
            ladders={gameLadders}
            hiddenGameCount={hiddenGameCount}
          />
        </div>
      )}
    </div>
  );
}

function MilestoneLadder({
  category,
  rungs,
  currentMonthKey,
  monthHistory,
}: {
  category: AchievementGroupId;
  rungs: AchievementCatalogItem[];
  currentMonthKey: string;
  monthHistory: ReturnType<typeof buildMonthHistory>;
}) {
  const meta = groupMeta().find((group) => group.id === category)!;
  const Icon = GROUP_ICONS[category];
  const history = category === "month" ? monthHistory : [];

  return (
    <div className="grid gap-2">
      <LadderRow
        title={meta.label}
        subtitle={ladderSubtitle(category, rungs, currentMonthKey)}
        rungs={rungs}
        leading={
          <div className="grid h-[72px] w-12 place-items-center rounded-lg bg-accent/10 text-accent-ink shadow-raised">
            <Icon aria-hidden="true" size={22} />
          </div>
        }
      />
      {history.length > 0 ? <EarlierMonths history={history} /> : null}
    </div>
  );
}

function EarlierMonths({
  history,
}: {
  history: ReturnType<typeof buildMonthHistory>;
}) {
  const [open, setOpen] = useState(false);
  const bodyId = "achievements-earlier-months";

  return (
    <div className="ml-4 border-l-2 border-border pl-4">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={bodyId}
        onClick={() => setOpen((value) => !value)}
        className="flex items-center gap-1.5 rounded-md py-1 pr-2 text-xs font-bold uppercase tracking-[0.16em] text-text-faint transition hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
      >
        <ChevronDown
          aria-hidden="true"
          size={14}
          className={clsx(
            "transition-transform duration-200",
            !open && "-rotate-90",
          )}
        />
        {t("Earlier months")}
        <span className="font-mono normal-case tracking-normal text-text-faint">
          {history.length}
        </span>
      </button>
      {open ? (
        <div id={bodyId} className="mt-2">
          <div className="grid gap-2 lg:grid-cols-2">
            {history.map((month) => (
              <MonthHistoryRow key={month.monthKey} month={month} />
            ))}
          </div>
          <p className="mt-2 text-xs text-text-faint">
            {t("Milestones shown; exact past totals are not stored")}
          </p>
        </div>
      ) : null}
    </div>
  );
}

function ladderSubtitle(
  category: AchievementGroupId,
  rungs: AchievementCatalogItem[],
  currentMonthKey: string,
) {
  const current = Math.max(0, rungs[0]?.currentValue ?? 0);
  const value = current.toLocaleString(appLocale(), {
    maximumFractionDigits: 1,
  });
  const unit = rungs[0]?.unit ?? "hours";
  const progress =
    unit === "hours"
      ? t("{{value}}h played", { value })
      : unit === "days"
        ? t("{{value}}-day streak", { value })
        : t("{{value}} approved", { value });
  return category === "month"
    ? `${monthLabel(currentMonthKey)} · ${progress}`
    : progress;
}

function GameSection({
  ladders,
  hiddenGameCount,
}: {
  ladders: ReturnType<typeof buildGameLadders>;
  hiddenGameCount: number;
}) {
  // Ladders come in batches of 20, so hundreds of games don't draw at once.
  const renderWindow = useLibraryRenderWindow(
    "achievement-ladders",
    ladders.length,
    { view: "achievements", batch: GAME_LADDER_BATCH },
  );
  if (ladders.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border py-12 text-center">
        <div className="mb-3 grid h-14 w-14 place-items-center rounded-full bg-surface-hover text-text-faint">
          <Gamepad2 aria-hidden="true" size={27} />
        </div>
        <h3 className="text-base font-bold text-text">
          {t("No game trophies yet")}
        </h3>
        <p className="mt-1 max-w-sm text-sm text-text-muted">
          {t("Play any tracked game for 10 hours to unlock its first trophy.")}
        </p>
        <GuideLink tourId="game-achievements" className="mt-3" />
      </div>
    );
  }

  return (
    <div className="grid gap-3">
      {ladders.slice(0, renderWindow.limit).map((ladder, index) =>
        index === 0 ? (
          <div key={ladder.key} data-tour="achievements-first-ladder">
            <GameLadderRow ladder={ladder} />
          </div>
        ) : (
          <GameLadderRow key={ladder.key} ladder={ladder} />
        ),
      )}
      {renderWindow.hasMore ? (
        <div ref={renderWindow.sentinelRef} className="flex justify-center">
          <Button
            variant="ghost"
            loading={renderWindow.pending}
            onClick={renderWindow.loadMore}
          >
            {t("Show more games")}
          </Button>
        </div>
      ) : null}
      {hiddenGameCount > 0 ? (
        <p className="pt-1 text-center text-xs text-text-faint">
          {t(
            "+{{count}} more tracked games will appear as they approach a trophy",
            { count: hiddenGameCount },
          )}
        </p>
      ) : null}
    </div>
  );
}

/* The closest locked milestone per ladder, most advanced first. Game rungs
 * stay out so the hero speaks about the same 29 items as the ring. */
function nextMilestones(
  catalog: ReturnType<typeof buildAchievementCatalog>,
  currentMonthKey: string,
  limit: number,
) {
  return [...catalog.values()]
    .flat()
    .filter(
      (item) =>
        item.category !== "game" &&
        !item.milestone &&
        item.isNext &&
        (item.category !== "month" || item.scope === currentMonthKey),
    )
    .sort((left, right) => right.ratio - left.ratio)
    .slice(0, limit);
}
