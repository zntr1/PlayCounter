import { LIBRARY_PROVIDER_LABELS } from "@playcounter/shared";
import {
  Check,
  ChevronLeft,
  Gamepad2,
  History,
  Layers,
  Library,
  Lock,
  NotebookPen,
  Star,
  Trophy,
  X,
} from "lucide-react";
import { useEffect, useMemo } from "react";
import { appLocale, getT } from "../i18n";
import { launcherPlaytimes } from "@playcounter/core/library/playtimeFloor";
import {
  defaultPlaythroughCompletion,
  defaultPlaythroughName,
  gameStatusLabel,
  journalNote,
} from "@playcounter/core/personalLibrary";
import { useGameDetails } from "../gameDetails";
import { useCoverLookup, usePickedBanner } from "../pickedCovers";
import { useAppStore } from "../store";
import { heroArtwork } from "../ui/GameBanner";
import { formatDuration, ProviderBadge } from "../ui/components";
import { GameCover } from "../ui/GameCover";
import { matchesShelf } from "../ui/LibraryOrganization";
import { Card, Heading, Stat, StatusChip, TierChip, clockTime, dateLabel, dayLabel } from "./parts";
import { closeGame, gameKey, useJournalOf, useOwnGames } from "./state";

const t = getT("web");
const accounts = getT("accounts");
const myGames = getT("myGames");
const history = getT("history");

/** One game, to look at: its hours, where they come from, its sessions. */
export function GamePage({ id }: { id: string }) {
  const games = useOwnGames();
  const journalOf = useJournalOf();
  const shelves = useAppStore((state) => state.personalShelves);
  const sessions = useAppStore((state) => state.recentSessions);
  const showDays = useAppStore((state) => state.settings.showDurationDays);
  const coverOf = useCoverLookup();
  const game = games.find((entry) => gameKey(entry) === id) ?? null;
  const picked = usePickedBanner(game);
  const details = useGameDetails(game?.igdbId);
  const wide = heroArtwork(
    picked,
    details.status === "ready" ? details.details : null,
  );

  useEffect(() => {
    const close = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeGame();
    };
    window.addEventListener("keydown", close);
    // The page under the game does not scroll along on a phone.
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", close);
      document.body.style.overflow = "";
    };
  }, []);

  const own = useMemo(() => {
    if (!game) return [];
    const names = new Set(
      game.aliases.map((alias) => `${alias.source ?? "null"}:${alias.gameId}`),
    );
    return sessions
      .filter((session) =>
        names.has(`${session.source ?? "null"}:${session.gameId}`),
      )
      .sort((left, right) => Date.parse(right.startedAt) - Date.parse(left.startedAt));
  }, [game, sessions]);

  if (!game) return null;
  const journal = journalOf(game);
  const playthroughs = journal.defaultPlaythrough
    ? [
        {
          id: null,
          name: defaultPlaythroughName(journal),
          completedAt: journal.defaultPlaythrough.completedAt,
          completion: defaultPlaythroughCompletion(journal),
        },
        ...journal.playthroughs,
      ]
    : journal.playthroughs;
  const cover = coverOf(game, game.coverUrl);
  const note = journalNote(journal).trim();
  const launchers = launcherPlaytimes(
    game.libraryImports.map((item) => item.entry),
  );
  const tracked = Math.max(
    0,
    game.totalSeconds - (launchers.length ? game.providerFloorSeconds : 0),
  );
  const onShelves = [
    ...(journal.favorite ? [myGames("Favorites")] : []),
    ...shelves
      .filter((shelf) => matchesShelf(game, journal, shelf.id, shelves))
      .map((shelf) => shelf.name),
  ];
  const added = game.addedAt ? Date.parse(game.addedAt) : NaN;
  const last =
    game.hasLastPlayedEvidence && game.totalSeconds > 0
      ? Date.parse(game.lastPlayedAt)
      : NaN;

  return (
    <div className="fixed inset-0 z-30" role="dialog" aria-modal="true" aria-label={game.name}>
      <button
        type="button"
        aria-label={t("Close")}
        className="absolute inset-0 hidden bg-black/60 md:block"
        onClick={closeGame}
      />
      <div className="absolute inset-0 overflow-y-auto bg-bg [scrollbar-width:none] md:inset-x-auto md:inset-y-6 md:left-1/2 md:w-[780px] md:-translate-x-1/2 md:rounded-2xl md:border md:border-border md:shadow-2xl">
        <div className="relative h-[210px] overflow-hidden bg-[#101012] md:h-[240px]">
          {wide ? (
            <img src={wide} alt="" className="absolute inset-0 h-full w-full object-cover" />
          ) : cover ? (
            <GameCover
              src={cover}
              alt=""
              className="absolute -inset-[20%] h-[140%] w-[140%] max-w-none object-cover opacity-55 blur-[30px]"
            />
          ) : null}
          <div className="absolute inset-0 bg-gradient-to-b from-transparent from-35% via-bg/75 via-80% to-bg" />
          <button
            type="button"
            onClick={closeGame}
            aria-label={t("Back")}
            className="absolute left-3 top-[max(env(safe-area-inset-top),12px)] grid h-10 w-10 place-items-center rounded-xl border border-white/10 bg-black/55 text-white backdrop-blur"
          >
            <ChevronLeft size={20} className="md:hidden" />
            <X size={19} className="hidden md:block" />
          </button>
        </div>
        <div className="relative -mt-[70px] flex items-end gap-3.5 px-4 md:px-6">
          {cover ? (
            <GameCover
              src={cover}
              alt=""
              large
              className="aspect-[3/4] w-24 shrink-0 rounded-[10px] object-cover shadow-[0_14px_34px_rgb(0_0_0/0.6)]"
            />
          ) : null}
          <div className="min-w-0 flex-1">
            <h2 className="text-[22px] font-bold leading-tight tracking-tight">
              {game.name}
            </h2>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              {journal.status ? <StatusChip status={journal.status} /> : null}
              {journal.tier ? <TierChip tier={journal.tier} /> : null}
              {journal.favorite ? (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-accent/40 bg-surface px-2.5 py-1 text-[13px] font-semibold text-accent">
                  <Star size={13} fill="currentColor" />
                  {myGames("Favorites")}
                </span>
              ) : null}
            </div>
          </div>
        </div>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-3.5 px-4 pb-[max(env(safe-area-inset-bottom),30px)] pt-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] md:px-6">
          <div className="grid grid-cols-2 gap-2 md:col-span-2 md:grid-cols-4">
            <Stat value={formatDuration(game.totalSeconds, showDays)} label={accounts("played")} />
            <Stat value={game.sessionCount.toLocaleString(appLocale())} label={accounts("sessions")} />
            <Stat value={Number.isNaN(last) ? "—" : dayLabel(last)} label={t("last played")} />
            <Stat value={Number.isNaN(added) ? "—" : dateLabel(added)} label={t("in your library since")} />
          </div>
          <Card>
            <Heading icon={Gamepad2}>{t("Where you played")}</Heading>
            {launchers.map((row) => (
              <div key={row.provider} className="flex items-center gap-2.5 py-1.5 text-sm">
                <ProviderBadge provider={row.provider} variant="mark" />
                <span className="min-w-0 flex-1 truncate">
                  {LIBRARY_PROVIDER_LABELS[row.provider]}
                </span>
                <span className="tabular-nums">
                  {row.seconds === null ? "—" : formatDuration(row.seconds, showDays)}
                </span>
              </div>
            ))}
            {tracked > 0 || launchers.length === 0 ? (
              <div className="flex items-center gap-2.5 py-1.5 text-sm">
                <img
                  src={`${import.meta.env.BASE_URL}brand/playcounter-mark-small.svg`}
                  alt=""
                  className="h-[18px] w-[18px]"
                />
                <span className="min-w-0 flex-1">
                  PlayCounter
                  {launchers.length ? (
                    <small className="block text-xs text-text-faint">
                      {t("Tracked since the import")}
                    </small>
                  ) : null}
                </span>
                <span className="tabular-nums">{formatDuration(tracked, showDays)}</span>
              </div>
            ) : null}
          </Card>
          {onShelves.length ? (
            <Card>
              <Heading icon={Library}>{myGames("Shelves")}</Heading>
              <div className="flex flex-wrap gap-2">
                {onShelves.map((name) => (
                  <span key={name} className="rounded-full border border-border bg-bg/60 px-2.5 py-1 text-[13px] font-semibold">
                    {name}
                  </span>
                ))}
              </div>
            </Card>
          ) : null}
          {note ? (
            <Card>
              <Heading icon={NotebookPen}>{t("Your note")}</Heading>
              <p className="whitespace-pre-line break-words text-sm text-text/90">{note}</p>
            </Card>
          ) : null}
          {playthroughs.length ? (
            <Card>
              <Heading icon={Layers}>{history("Playthroughs")}</Heading>
              {playthroughs.map((playthrough) => (
                <div key={playthrough.id ?? "default"} className="flex items-center gap-2.5 border-t border-border/50 py-2 text-sm first-of-type:border-t-0">
                  {playthrough.completedAt && playthrough.completion === "completed" ? (
                    <Trophy size={15} className="shrink-0 text-status-completed" aria-label={gameStatusLabel("completed")} />
                  ) : playthrough.completedAt ? (
                    <Check size={15} className="shrink-0 text-status-finished" />
                  ) : (
                    <span className="h-[15px] w-[15px] shrink-0" />
                  )}
                  <span className="min-w-0 flex-1 truncate">{playthrough.name}</span>
                  {playthrough.completedAt ? (
                    <span className="text-xs text-text-faint">
                      {dateLabel(Date.parse(playthrough.completedAt))}
                    </span>
                  ) : null}
                </div>
              ))}
            </Card>
          ) : null}
          {own.length ? (
            <Card className="md:col-span-2">
              <Heading
                icon={History}
                right={t("{{count}} in total", { count: game.sessionCount })}
              >
                {t("Recent sessions")}
              </Heading>
              {own.slice(0, 20).map((session) => {
                const start = Date.parse(session.startedAt);
                const end = session.endedAt ? Date.parse(session.endedAt) : null;
                return (
                  <div key={session.id} className="flex items-center gap-2.5 border-t border-border/50 py-2.5 text-sm first-of-type:border-t-0">
                    <span className="min-w-0 flex-1">
                      {dayLabel(start)}
                      <small className="block text-xs text-text-faint">
                        {end ? `${clockTime(start)} – ${clockTime(end)}` : clockTime(start)}
                      </small>
                    </span>
                    <span className="tabular-nums">
                      {formatDuration(session.durationSeconds ?? 0, showDays)}
                    </span>
                  </div>
                );
              })}
            </Card>
          ) : null}
          <p className="flex items-center gap-2 text-[12.5px] text-text-faint md:col-span-2">
            <Lock size={13} />
            {t("Status, tier and notes are changed in the PlayCounter app.")}
          </p>
        </div>
      </div>
    </div>
  );
}
