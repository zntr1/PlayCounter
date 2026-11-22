import { HeartHandshake, Pencil, UserRound } from "lucide-react";
import type { CardGame } from "../../account/playerCard";
import { usePlayerCard } from "../../account/playerCard";
import { useAccount } from "../../account/session";
import { appLocale, getT } from "../../i18n";
import { useCoverLookup } from "../../pickedCovers";
import { useAppStore } from "../../store";
import { cn } from "../cn";
import { formatDuration } from "../components";
import { GameCover } from "../GameCover";
import { Button } from "../primitives";

const t = getT("accounts");

function CardStat({ value, label }: { value: string; label: string }) {
  return (
    <div className="min-w-0 rounded-lg border border-border/80 bg-bg/55 px-3.5 py-3">
      <div className="truncate text-xl font-bold tracking-tight text-text">
        {value}
      </div>
      <div className="text-xs text-text-muted">{label}</div>
    </div>
  );
}

function CoverRow({
  title,
  games,
  tier,
  showDays,
}: {
  title: string;
  games: CardGame[];
  tier?: boolean;
  showDays: boolean;
}) {
  const coverOf = useCoverLookup();
  if (games.length === 0) return null;
  return (
    <div className="min-w-0">
      <h3 className="mb-2 text-[11px] font-bold uppercase tracking-[0.14em] text-text-muted/80">
        {title}
      </h3>
      <div className="flex gap-2.5">
        {games.map((game) => (
          <div
            key={`${game.source}:${game.gameId}`}
            className="min-w-0 max-w-[84px] flex-1"
            title={game.name}
          >
            <div className="relative aspect-[3/4] overflow-hidden rounded-lg bg-surface-hover shadow-raised">
              <GameCover
                src={coverOf({ ...game, gameName: game.name }, game.coverUrl)}
                alt=""
                className="h-full w-full object-cover"
              />
              {tier ? (
                <span className="absolute left-1.5 top-1.5 grid h-[22px] w-[22px] place-items-center rounded-md bg-accent text-xs font-extrabold text-accent-fg">
                  S
                </span>
              ) : null}
            </div>
            <div className="mt-1 truncate text-xs text-text-muted">
              {tier ? game.name : formatDuration(game.seconds, showDays)}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * The player's card: who they are in PlayCounter. `preview`: for a PC
 * without an account, the card it would get, from what it has tracked.
 */
export function PlayerCard({
  preview = false,
  onEditName,
  className,
}: {
  preview?: boolean;
  onEditName?: () => void;
  className?: string;
}) {
  const card = usePlayerCard((state) => state.card);
  const session = useAccount((state) => state.session);
  const sessions = useAppStore((state) => state.recentSessions.length);
  const milestones = useAppStore((state) => state.awardedMilestones.length);
  const helped = useAppStore(
    (state) =>
      state.contributionCounts.verified +
      (state.emulatorContributionCounts?.verified ?? 0),
  );
  const showDays = useAppStore((state) => state.settings.showDurationDays);
  const coverOf = useCoverLookup();

  const top = card?.top[0];
  const picture = top
    ? coverOf({ ...top, gameName: top.name }, top.coverUrl)
    : "";
  const count = (value: number) => value.toLocaleString(appLocale());
  const since =
    !preview && session?.createdAt
      ? new Intl.DateTimeFormat(appLocale(), {
          month: "long",
          year: "numeric",
        }).format(new Date(session.createdAt))
      : null;

  return (
    <section
      className={cn(
        "relative overflow-hidden rounded-xl border border-border bg-surface shadow-raised",
        className,
      )}
    >
      {picture ? (
        <div aria-hidden="true" className="absolute inset-0">
          <GameCover
            src={picture}
            alt=""
            className="h-full w-full scale-125 object-cover opacity-45 blur-2xl"
          />
          <div className="absolute inset-0 bg-gradient-to-b from-surface/20 via-surface/85 to-surface" />
        </div>
      ) : null}
      <div className={cn("relative grid gap-5", preview ? "p-5" : "p-6")}>
        <div className="flex items-center gap-4">
          <span
            className={cn(
              "grid shrink-0 place-items-center overflow-hidden rounded-full bg-surface-hover text-text-muted ring-2 ring-accent/55",
              preview ? "h-14 w-14" : "h-[76px] w-[76px]",
            )}
          >
            {picture ? (
              <GameCover
                src={picture}
                alt=""
                className="h-full w-full object-cover object-[50%_22%]"
              />
            ) : (
              <UserRound size={preview ? 26 : 34} />
            )}
          </span>
          <div className="min-w-0 flex-1">
            <div
              className={cn(
                "truncate font-bold tracking-tight text-text",
                preview ? "text-xl" : "text-[26px] leading-tight",
              )}
            >
              {preview ? t("Your name") : (session?.displayName ?? t("Player"))}
            </div>
            <div className="text-sm text-text-muted">
              {preview
                ? t("Your card, from what this PC has tracked")
                : since
                  ? t("With PlayCounter since {{date}}", { date: since })
                  : null}
            </div>
            {helped > 0 ? (
              <span className="mt-1.5 inline-flex max-w-full items-center gap-1.5 rounded-full border border-accent/45 bg-accent-tint px-2.5 py-0.5 text-xs font-semibold text-accent-ink">
                <HeartHandshake size={13} className="shrink-0" />
                <span className="truncate">
                  {t("Helper · games added for everyone: {{number}}", {
                    number: helped.toLocaleString(appLocale()),
                  })}
                </span>
              </span>
            ) : null}
          </div>
          {onEditName ? (
            <Button variant="ghost" icon={Pencil} onClick={onEditName}>
              {session?.displayName ? t("Edit name") : t("Add your name")}
            </Button>
          ) : null}
        </div>
        <div
          className={cn(
            "grid gap-2.5",
            preview ? "grid-cols-3" : "grid-cols-2 sm:grid-cols-4",
          )}
        >
          <CardStat
            value={formatDuration(card?.playtimeSeconds ?? 0, showDays)}
            label={t("played")}
          />
          <CardStat value={count(card?.games ?? 0)} label={t("games")} />
          <CardStat value={count(sessions)} label={t("sessions")} />
          {preview ? null : (
            <CardStat value={count(milestones)} label={t("milestones")} />
          )}
        </div>
        {preview || !card ? null : (
          <div className="grid gap-6 lg:grid-cols-2">
            <CoverRow
              title={t("Most played")}
              games={card.top}
              showDays={showDays}
            />
            <CoverRow
              title={t("Your S tier")}
              games={card.sTier}
              tier
              showDays={showDays}
            />
          </div>
        )}
      </div>
    </section>
  );
}
