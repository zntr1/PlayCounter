import {
  Award,
  Hourglass,
  HeartHandshake,
  ImageIcon,
  Joystick,
  LayoutGrid,
  Pencil,
  Rocket,
  Settings,
  Trophy,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { usePlayerCard } from "../../account/playerCardStore";
import { setAccountTitle } from "../../account/runtime";
import {
  profileBadges,
  profileTitle,
  STEAM_RELEASE,
  type ProfileBadge,
} from "../../account/profileBadges";
import { useAccount } from "../../account/session";
import { appLocale, formatNumericDate, getT } from "../../i18n";
import { useCoverLookup } from "../../pickedCovers";
import { playedSeconds } from "@playcounter/core/sessionTime";
import { useAppStore, type ActiveSession } from "../../store";
import { cn } from "../cn";
import { formatDuration } from "../components";
import { GameCover } from "../GameCover";
import {
  Button,
  ContextMenu,
  ContextMenuHeading,
  ContextMenuItem,
  useAnchoredMenu,
} from "../primitives";
import { pictureColorStyle, usePictureColor } from "./pictureColor";
import { ProfileArtDialog } from "./ProfileArtDialog";
import {
  cropStyle,
  PICTURE_FILL,
  ProfileBannerArt,
  usePlayerProfileArt,
} from "./profileArt";

const t = getT("accounts");

/** Badges shown in the card's head; the rest behind "+N". */
const BADGES_SHOWN = 5;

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

/** Every badge the player has (account/profileBadges.ts). */
export function useProfileBadges(): ProfileBadge[] {
  const since = useAccount((state) => state.session?.since);
  const helped = useAppStore(
    (state) =>
      state.contributionCounts.verified +
      (state.emulatorContributionCounts?.verified ?? 0),
  );
  const milestones = useAppStore((state) => state.awardedMilestones);
  const finished = usePlayerCard((state) => state.card?.finished ?? 0);
  const emulators = usePlayerCard((state) => state.card?.emulators ?? 0);
  return useMemo(
    () =>
      profileBadges({
        since,
        helped,
        milestoneIds: milestones.flatMap((milestone) => [
          milestone.id,
          ...(milestone.aliasIds ?? []),
        ]),
        finished,
        emulators,
      }),
    [since, helped, milestones, finished, emulators],
  );
}

const number = (value: number) => value.toLocaleString(appLocale());

/** A badge's words, its icon, and what its tooltip says. */
export function badgeText(badge: ProfileBadge): {
  label: string;
  icon: LucideIcon;
  tip?: string;
} {
  switch (badge.id) {
    case "early":
      return {
        label: t("Pioneer"),
        icon: Rocket,
        tip: t("With PlayCounter before its Steam release on {{date}}", {
          date: formatNumericDate(STEAM_RELEASE),
        }),
      };
    case "helper":
      return {
        label: t("Helper · Level {{level}}", { level: badge.level }),
        icon: HeartHandshake,
        tip: [
          t("Games added for everyone: {{number}}", {
            number: number(badge.helped),
          }),
          badge.next === null
            ? null
            : t("Next level at {{number}}", { number: number(badge.next) }),
        ]
          .filter(Boolean)
          .join(" · "),
      };
    case "hours":
      return {
        label: t("{{count, number}} hours", { count: badge.count }),
        icon: Hourglass,
      };
    case "finished":
      return {
        label: t("{{count, number}} games finished", { count: badge.count }),
        icon: Trophy,
      };
    case "emulators":
      return {
        label: t("Retro · {{count, number}} emulators", { count: badge.count }),
        icon: Joystick,
      };
  }
}

/** The title under the name: hours read as a club, the rest as the badge. */
export function titleText(badge: ProfileBadge) {
  return badge.id === "hours"
    ? t("{{count, number}} hours club", { count: badge.count })
    : badgeText(badge).label;
}

export function BadgeChip({ badge }: { badge: ProfileBadge }) {
  const { label, icon: Icon, tip } = badgeText(badge);
  const gold = badge.id === "early" || badge.id === "helper";
  return (
    <span
      title={tip}
      className={cn(
        "inline-flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold",
        badge.id === "early"
          ? "border-accent/65 bg-gradient-to-r from-accent/25 to-accent/5 text-accent-ink shadow-[0_0_14px_rgb(var(--color-accent)/0.18)]"
          : gold
            ? "border-accent/45 bg-accent-tint text-accent-ink"
            : "border-border bg-bg/50 text-text/90",
      )}
    >
      <Icon size={13} className="shrink-0" />
      <span className="truncate">{label}</span>
    </span>
  );
}

export function MoreBadges({ badges }: { badges: ProfileBadge[] }) {
  const menu = useAnchoredMenu();
  if (badges.length === 0) return null;
  return (
    <>
      <button
        ref={menu.anchorRef}
        type="button"
        onClick={menu.toggle}
        aria-label={t("All badges")}
        aria-haspopup="dialog"
        aria-expanded={menu.open}
        className="rounded-full border border-border bg-bg/50 px-2.5 py-0.5 text-xs font-semibold text-text-muted hover:text-text"
      >
        +{badges.length}
      </button>
      <ContextMenu
        open={menu.open}
        position={menu.position}
        onClose={menu.close}
        anchorRef={menu.anchorRef}
        ariaLabel={t("All badges")}
        role="dialog"
      >
        <div className="grid gap-1.5 p-2">
          {badges.map((badge) => (
            <BadgeChip key={badge.id} badge={badge} />
          ))}
        </div>
      </ContextMenu>
    </>
  );
}

/** The title under the name, and the menu that picks it. */
export function TitlePicker({
  badges,
  title,
  readOnly = false,
}: {
  badges: ProfileBadge[];
  title: ProfileBadge | null;
  readOnly?: boolean;
}) {
  const addToast = useAppStore((state) => state.addToast);
  const menu = useAnchoredMenu();
  if (badges.length === 0) return null;
  if (readOnly) {
    return title ? (
      <div className="mt-0.5 flex items-center gap-1.5 text-[13.5px] font-semibold text-[rgb(var(--pa))]">
        <Award size={15} />
        {titleText(title)}
      </div>
    ) : null;
  }

  // The account keeps the title and checks it; without a connection it
  // stays as it was, like the name.
  function pick(badge: ProfileBadge | null) {
    menu.close();
    setAccountTitle(badge?.id ?? null).catch(() =>
      addToast({
        tone: "error",
        title: t("Your title could not be saved"),
        detail: t(
          "Could not reach PlayCounter. Check your connection and try again.",
        ),
      }),
    );
  }
  return (
    <>
      <button
        ref={menu.anchorRef}
        type="button"
        onClick={menu.toggle}
        className={cn(
          "mt-0.5 flex items-center gap-1.5 text-[13.5px] font-semibold transition",
          title
            ? "text-[rgb(var(--pa))] hover:opacity-80"
            : "text-text-faint hover:text-text",
        )}
      >
        <Award size={15} />
        {title ? titleText(title) : t("Pick a title")}
      </button>
      <ContextMenu
        open={menu.open}
        position={menu.position}
        onClose={menu.close}
        anchorRef={menu.anchorRef}
        ariaLabel={t("Title")}
      >
        <ContextMenuHeading>{t("Title")}</ContextMenuHeading>
        {badges.map((badge) => (
          <ContextMenuItem
            key={badge.id}
            icon={badgeText(badge).icon}
            selected={title?.id === badge.id}
            onClick={() => pick(badge)}
          >
            {titleText(badge)}
          </ContextMenuItem>
        ))}
        <ContextMenuItem selected={!title} onClick={() => pick(null)}>
          {t("No title")}
        </ContextMenuItem>
      </ContextMenu>
    </>
  );
}

/** "Playing now": the game this PC tracks, the one started last. */
export function PlayingNow() {
  const sessions = useAppStore((state) => state.activeSessions);
  const coverOf = useCoverLookup();
  const [now, setNow] = useState(() => Date.now());
  const running = sessions.reduce<ActiveSession | null>(
    (last, session) =>
      !last || Date.parse(session.startedAt) > Date.parse(last.startedAt)
        ? session
        : last,
    null,
  );
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [running]);
  if (!running) return null;
  const cover = coverOf(running, running.coverUrl);
  return (
    <div className="flex min-w-0 items-center gap-2.5 rounded-full border border-white/10 bg-black/55 py-1 pl-1 pr-3.5 text-[13px] text-white backdrop-blur">
      {cover ? (
        <GameCover
          src={cover}
          alt=""
          className="h-[30px] w-[30px] shrink-0 rounded-full object-cover"
        />
      ) : null}
      <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-success" />
      <span className="truncate">
        <b className="font-semibold text-success">{t("Playing now")}</b>
        {` · ${running.gameName} · ${formatDuration(playedSeconds(running, now))}`}
      </span>
    </div>
  );
}

/** The card a PC without an account would get, from what it tracked. */
function PreviewCard({ className }: { className?: string }) {
  const card = usePlayerCard((state) => state.card);
  const sessions = useAppStore((state) => state.recentSessions.length);
  const showDays = useAppStore((state) => state.settings.showDurationDays);
  const coverOf = useCoverLookup();
  const top = card?.top[0];
  const picture = top ? coverOf({ ...top, gameName: top.name }, top.coverUrl) : "";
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
      <div className="relative grid gap-5 p-5">
        <div className="flex items-center gap-4">
          <span className="grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-full bg-surface-hover text-text-muted ring-2 ring-accent/55">
            {picture ? (
              <GameCover
                src={picture}
                alt=""
                className="h-full w-full object-cover object-[50%_22%]"
              />
            ) : (
              <UserRound size={26} />
            )}
          </span>
          <div className="min-w-0 flex-1">
            <div className="truncate text-xl font-bold tracking-tight text-text">
              {t("Your name")}
            </div>
            <div className="text-sm text-text-muted">
              {t("Your card, from what this PC has tracked")}
            </div>
          </div>
        </div>
        <div className="grid grid-cols-3 gap-2.5">
          <CardStat
            value={formatDuration(card?.playtimeSeconds ?? 0, showDays)}
            label={t("played")}
          />
          <CardStat value={number(card?.games ?? 0)} label={t("games")} />
          <CardStat value={number(sessions)} label={t("sessions")} />
        </div>
      </div>
    </section>
  );
}

const PICTURE_CLASS =
  "relative grid h-[88px] w-[88px] shrink-0 place-items-center overflow-hidden rounded-full bg-surface-hover text-text-muted shadow-[0_0_0_4px_rgb(var(--color-surface)),0_0_0_6px_rgb(var(--pa)/0.85),0_12px_32px_rgb(0_0_0/0.5)] sm:h-[120px] sm:w-[120px]";

/** The player's picture, or the empty one. */
function Picture({ art }: { art: ReturnType<typeof usePlayerProfileArt> }) {
  return art.picture ? (
    <GameCover
      src={art.picture}
      alt=""
      large
      className={PICTURE_FILL}
      style={cropStyle(art.crop)}
    />
  ) : (
    <UserRound size={40} />
  );
}

/**
 * The player's card: who they are in PlayCounter (docs/profile-plan.md).
 * `preview`: for a PC without an account, the card it would get.
 * `onOpenSettings`: the account's settings, which live in Settings.
 * `readOnly`: only shown, nothing on it changes (the web library).
 */
export function PlayerCard({
  preview = false,
  readOnly = false,
  onEditName,
  onEditShowcase,
  onOpenSettings,
  className,
}: {
  preview?: boolean;
  readOnly?: boolean;
  onEditName?: () => void;
  onEditShowcase?: () => void;
  onOpenSettings?: () => void;
  className?: string;
}) {
  const card = usePlayerCard((state) => state.card);
  const session = useAccount((state) => state.session);
  const sessions = useAppStore((state) => state.recentSessions.length);
  const milestones = useAppStore((state) => state.awardedMilestones.length);
  const showDays = useAppStore((state) => state.settings.showDurationDays);
  const art = usePlayerProfileArt();
  const color = usePictureColor(art.picture || undefined);
  const badges = useProfileBadges();
  const [editing, setEditing] = useState<"picture" | "banner" | null>(null);

  if (preview) return <PreviewCard className={className} />;

  const name = session?.displayName ?? t("Player");
  const title = profileTitle(session?.title, badges);
  const since = session?.since
    ? new Intl.DateTimeFormat(appLocale(), {
        month: "long",
        year: "numeric",
      }).format(new Date(session.since))
    : null;

  return (
    <section
      style={pictureColorStyle(color)}
      className={cn(
        "profile-color relative overflow-hidden rounded-xl border border-border bg-surface shadow-raised",
        className,
      )}
    >
      <div
        className={cn(
          "relative h-[150px] overflow-hidden bg-bg sm:h-[200px]",
          !readOnly && "cursor-pointer",
        )}
        onClick={readOnly ? undefined : () => setEditing("banner")}
      >
        <ProfileBannerArt
          bannerGame={art.bannerGame}
          bannerY={art.bannerY}
          picture={art.picture}
        />
        <div className="absolute inset-0 bg-gradient-to-b from-transparent from-30% via-surface/70 via-75% to-surface" />
        {/* The name row covers the banner's lower part, so the buttons stay
            up here, where hovering the banner can't lose them. What is
            playing gives way to them: its name is cut short first. */}
        <div className="absolute inset-x-3.5 top-3.5 flex items-start gap-2">
          <PlayingNow />
          <div className="ml-auto flex max-w-full shrink-0 flex-wrap justify-end gap-2">
            {readOnly ? null : (
              <Button
                icon={ImageIcon}
                className="border-white/10 bg-black/55 text-white backdrop-blur hover:bg-black/70"
                onClick={(event) => {
                  event.stopPropagation();
                  setEditing("banner");
                }}
              >
                {t("Change banner")}
              </Button>
            )}
            {onEditShowcase ? (
              <Button
                icon={LayoutGrid}
                className="border-white/10 bg-black/55 text-white backdrop-blur hover:bg-black/70"
                onClick={(event) => {
                  event.stopPropagation();
                  onEditShowcase();
                }}
              >
                {t("Edit showcase")}
              </Button>
            ) : null}
            {onOpenSettings ? (
              <Button
                icon={Settings}
                className="border-white/10 bg-black/55 text-white backdrop-blur hover:bg-black/70"
                onClick={(event) => {
                  event.stopPropagation();
                  onOpenSettings();
                }}
              >
                {t("Account settings")}
              </Button>
            ) : null}
          </div>
        </div>
      </div>
      <div className="relative -mt-12 flex items-end gap-3.5 px-4 sm:-mt-16 sm:gap-5 sm:px-6">
        {readOnly ? (
          <div className={PICTURE_CLASS}>
            <Picture art={art} />
          </div>
        ) : (
          <button
            type="button"
            title={t("Change picture")}
            aria-label={t("Change picture")}
            onClick={() => setEditing("picture")}
            className={cn(
              PICTURE_CLASS,
              "group/picture focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60",
            )}
          >
            <Picture art={art} />
            <span className="absolute inset-0 grid place-items-center bg-black/50 text-white opacity-0 transition group-hover/picture:opacity-100">
              <Pencil size={20} />
            </span>
          </button>
        )}
        <div className="min-w-0 flex-1 pb-0.5">
          <div className="flex items-center gap-1.5">
            <span className="truncate text-[22px] font-bold leading-tight tracking-tight text-text sm:text-[28px]">
              {name}
            </span>
            {onEditName ? (
              <button
                type="button"
                onClick={onEditName}
                title={session?.displayName ? t("Edit name") : t("Add your name")}
                aria-label={
                  session?.displayName ? t("Edit name") : t("Add your name")
                }
                className="grid h-7 w-7 shrink-0 place-items-center rounded-md text-text-muted hover:bg-surface-hover hover:text-text"
              >
                <Pencil size={15} />
              </button>
            ) : null}
          </div>
          <TitlePicker badges={badges} title={title} readOnly={readOnly} />
          {since ? (
            <div className="text-sm text-text-muted">
              {t("With PlayCounter since {{date}}", { date: since })}
            </div>
          ) : null}
          {badges.length ? (
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              {badges.slice(0, BADGES_SHOWN).map((badge) => (
                <BadgeChip key={badge.id} badge={badge} />
              ))}
              <MoreBadges badges={badges.slice(BADGES_SHOWN)} />
            </div>
          ) : null}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2.5 px-4 pb-4 pt-4 sm:grid-cols-4 sm:px-6 sm:pb-6 sm:pt-5">
        <CardStat
          value={formatDuration(card?.playtimeSeconds ?? 0, showDays)}
          label={t("played")}
        />
        <CardStat value={number(card?.games ?? 0)} label={t("games")} />
        <CardStat value={number(sessions)} label={t("sessions")} />
        <CardStat value={number(milestones)} label={t("milestones")} />
      </div>
      {editing ? (
        <ProfileArtDialog
          tab={editing}
          name={name}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </section>
  );
}
