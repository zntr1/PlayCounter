import { CalendarDays } from "lucide-react";
import { useMemo, useState } from "react";
import { appLocale, getT } from "../i18n";
import { useCoverLookup } from "../pickedCovers";
import { useAppStore } from "../store";
import { cn } from "../ui/cn";
import { formatDuration } from "../ui/components";
import { GameCover } from "../ui/GameCover";
import { useWebLibrary } from "./library";
import { LibraryState, OfflineNote } from "./LibraryPage";
import { Card, DAY, Heading, clockTime, dayLabel, startOfDay } from "./parts";
import { gameKey, openGame, useGameOfSession } from "./state";
import { Button } from "../ui/primitives";

const t = getT("web");
const myGames = getT("myGames");
const accounts = getT("accounts");

/** Days shown at first; more on request. */
const DAYS = 30;

/** Sessions by day, newest first, and the last seven days on top. */
export function HistoryPage() {
  const sessions = useAppStore((state) => state.recentSessions);
  const showDays = useAppStore((state) => state.settings.showDurationDays);
  const loaded = useWebLibrary((state) => state.loaded);
  const gameOf = useGameOfSession();
  const coverOf = useCoverLookup();
  const [days, setDays] = useState(DAYS);

  const byDay = useMemo(() => {
    const sorted = [...sessions].sort(
      (left, right) => Date.parse(right.startedAt) - Date.parse(left.startedAt),
    );
    const groups: { day: number; seconds: number; sessions: typeof sorted }[] = [];
    for (const session of sorted) {
      const day = startOfDay(Date.parse(session.startedAt));
      let group = groups.at(-1);
      if (!group || group.day !== day) {
        group = { day, seconds: 0, sessions: [] };
        groups.push(group);
      }
      group.sessions.push(session);
      group.seconds += session.durationSeconds ?? 0;
    }
    return groups;
  }, [sessions]);

  if (!loaded) return null;

  const today = startOfDay(Date.now());
  const week = Array.from({ length: 7 }, (_, index) => {
    const day = today - (6 - index) * DAY;
    return { day, seconds: byDay.find((group) => group.day === day)?.seconds ?? 0 };
  });
  const weekSessions = byDay
    .filter((group) => group.day > today - 7 * DAY)
    .flatMap((group) => group.sessions);
  const weekGames = new Set(
    weekSessions.map((session) => {
      const game = gameOf(session);
      return game ? gameKey(game) : `${session.source}:${session.gameId}`;
    }),
  ).size;
  const most = Math.max(1, ...week.map((entry) => entry.seconds));
  const number = (value: number) => value.toLocaleString(appLocale());

  return (
    <div className="md:mx-auto md:max-w-[760px]">
      <h1 className="hidden pb-3 pt-6 text-[26px] font-bold tracking-tight md:block">
        {myGames("My History")}
      </h1>
      <OfflineNote />
      <Card className="mt-1">
        <Heading icon={CalendarDays} right={<LibraryState />}>
          {t("Last 7 days")}
        </Heading>
        <div className="flex gap-6">
          <div>
            <b className="block text-xl font-bold">
              {formatDuration(week.reduce((sum, entry) => sum + entry.seconds, 0), showDays)}
            </b>
            <span className="text-[12.5px] text-text-muted">{accounts("played")}</span>
          </div>
          <div>
            <b className="block text-xl font-bold">{number(weekSessions.length)}</b>
            <span className="text-[12.5px] text-text-muted">{accounts("sessions")}</span>
          </div>
          <div>
            <b className="block text-xl font-bold">{number(weekGames)}</b>
            <span className="text-[12.5px] text-text-muted">{accounts("games")}</span>
          </div>
        </div>
        <div className="mt-2 grid h-24 grid-cols-7 items-end gap-2">
          {week.map((entry) => (
            <div
              key={entry.day}
              title={formatDuration(entry.seconds, showDays)}
              className="flex h-full flex-col justify-end"
            >
              <i
                className={cn(
                  "block min-h-[3px] rounded-[5px_5px_2px_2px]",
                  entry.seconds === 0
                    ? "bg-surface-hover"
                    : entry.day === today
                      ? "bg-accent"
                      : "bg-accent/80",
                )}
                style={{ height: entry.seconds ? `${Math.max(6, (entry.seconds / most) * 100)}%` : undefined }}
              />
            </div>
          ))}
        </div>
        <div className="mt-1.5 grid grid-cols-7 gap-2 text-center text-[11.5px] text-text-faint">
          {week.map((entry) => (
            <span key={entry.day} className="truncate">
              {entry.day === today
                ? getT("common")("Today")
                : new Intl.DateTimeFormat(appLocale(), { weekday: "short" }).format(entry.day)}
            </span>
          ))}
        </div>
      </Card>
      {byDay.length === 0 ? (
        <p className="py-10 text-center text-text-muted">{t("No sessions yet.")}</p>
      ) : null}
      {byDay.slice(0, days).map((group) => (
        <section key={group.day}>
          <h3 className="sticky top-[calc(env(safe-area-inset-top)+56px)] z-[1] flex md:top-16 justify-between bg-bg pb-1.5 pt-4 text-[11px] font-bold uppercase tracking-[0.12em] text-text-muted/90">
            <span>{dayLabel(group.day)}</span>
            <span className="text-xs font-normal normal-case tracking-normal tabular-nums text-text-faint">
              {formatDuration(group.seconds, showDays)}
            </span>
          </h3>
          {group.sessions.map((session) => {
            const game = gameOf(session);
            const cover = coverOf(game ?? session, game?.coverUrl ?? session.coverUrl);
            const start = Date.parse(session.startedAt);
            const end = session.endedAt ? Date.parse(session.endedAt) : null;
            return (
              <button
                key={session.id}
                type="button"
                disabled={!game}
                onClick={() => game && openGame(gameKey(game))}
                className="flex w-full items-center gap-3 border-t border-border/45 py-2 text-left first-of-type:border-t-0"
              >
                {cover ? (
                  <GameCover src={cover} alt="" loading="lazy" className="h-12 w-9 shrink-0 rounded-md object-cover shadow-raised" />
                ) : (
                  <span className="h-12 w-9 shrink-0 rounded-md bg-surface-hover" />
                )}
                <span className="min-w-0 flex-1">
                  <b className="block truncate font-semibold">
                    {game?.name ?? session.gameName ?? session.exeName}
                  </b>
                  <small className="block text-[12.5px] text-text-faint">
                    {end ? `${clockTime(start)} – ${clockTime(end)}` : clockTime(start)}
                  </small>
                </span>
                <span className="text-[13px] tabular-nums">
                  {formatDuration(session.durationSeconds ?? 0, showDays)}
                </span>
              </button>
            );
          })}
        </section>
      ))}
      {days < byDay.length ? (
        <div className="mt-5 text-center">
          <Button onClick={() => setDays((count) => count + DAYS)}>{t("Show more")}</Button>
        </div>
      ) : byDay.length ? (
        <p className="mt-6 text-center text-[12.5px] text-text-faint">
          {t("Your newest {{count}} sessions, as on your PCs.", { count: 2500 })}
        </p>
      ) : null}
    </div>
  );
}
