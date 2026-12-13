import {
  ImageIcon,
  LayoutGrid,
  LogOut,
  Pencil,
  Settings,
  Share2,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { usePlayerCard } from "../../account/playerCardStore";
import { profileTitle } from "../../account/profileBadges";
import { useAccount } from "../../account/session";
import { appLocale, getT } from "../../i18n";
import { useAppStore } from "../../store";
import { cn } from "../cn";
import { formatDuration } from "../components";
import { GameCover } from "../GameCover";
import { Button } from "../primitives";
import { SignOutDialog } from "./AccountDialogs";
import {
  BadgeChip,
  MoreBadges,
  PlayingNow,
  TitlePicker,
  useProfileBadges,
} from "./PlayerCard";
import { pictureColorStyle, usePictureColor } from "./pictureColor";
import { ProfileArtDialog } from "./ProfileArtDialog";
import {
  cropStyle,
  PICTURE_FILL,
  useBannerPicture,
  usePlayerProfileArt,
} from "./profileArt";
import { ShareCardDialog } from "./ShareCardDialog";
import { setProfileStageArt } from "./stageArt";

const t = getT("accounts");

/** Badges shown under the name; the rest behind "+N". */
const BADGES_SHOWN = 5;

const number = (value: number) => value.toLocaleString(appLocale());

/** Buttons that lie on the art. */
const ON_ART =
  "border-white/10 bg-black/55 text-white backdrop-blur hover:bg-black/70";

function PillButton({
  icon: Icon,
  title,
  onClick,
  children,
}: {
  icon: LucideIcon;
  title: string;
  onClick?: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      className="flex items-center gap-2 border-l border-white/10 px-3 py-[7px] text-[13px] font-medium text-white/90 transition first:border-l-0 hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/60"
    >
      <Icon size={15} className="shrink-0" />
      {children}
    </button>
  );
}

function Figure({ value, label }: { value: string; label: string }) {
  return (
    <div className="border-l border-white/10 px-6 py-3 first:border-l-0">
      <b className="block whitespace-nowrap text-[22px] font-bold leading-tight tracking-tight text-text">
        {value}
      </b>
      <span className="text-[12.5px] text-text-muted">{label}</span>
    </div>
  );
}

/**
 * The top of the player's page (docs/profile-redesign-mockups.html, A): the
 * profile's banner is the page's stage and runs on behind the title bar
 * (App.tsx reads it from stageArt). On it: what is playing, Share and the
 * page's buttons, the picture, the name, the badges and the figures.
 */
export function ProfileStage({
  onEditName,
  onEditShowcase,
  onOpenSettings,
}: {
  onEditName: () => void;
  onEditShowcase: () => void;
  onOpenSettings: () => void;
}) {
  const card = usePlayerCard((state) => state.card);
  const session = useAccount((state) => state.session);
  const milestones = useAppStore((state) => state.awardedMilestones.length);
  const showDays = useAppStore((state) => state.settings.showDurationDays);
  const art = usePlayerProfileArt();
  const color = usePictureColor(art.picture || undefined);
  const badges = useProfileBadges();
  const banner = useBannerPicture(art);
  const [editing, setEditing] = useState<"picture" | "banner" | null>(null);
  const [sharing, setSharing] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    setProfileStageArt(banner.url ? { url: banner.url, y: banner.y } : null);
  }, [banner.url, banner.y]);
  useEffect(() => () => setProfileStageArt(null), []);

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
      className="profile-color relative mx-auto flex min-h-[372px] w-full max-w-[1680px] flex-col pt-3.5"
    >
      <div className="flex items-start gap-2.5">
        <PlayingNow />
        <div className="ml-auto flex shrink-0 flex-wrap justify-end gap-2">
          <Button
            icon={Share2}
            onClick={() => setSharing(true)}
            className={cn(
              ON_ART,
              "rounded-[10px] font-semibold [&>svg]:text-accent",
            )}
          >
            {t("Share")}
          </Button>
          <div className="flex overflow-hidden rounded-[10px] border border-white/10 bg-black/55 backdrop-blur">
            <PillButton
              icon={ImageIcon}
              title={t("Change banner")}
              onClick={() => setEditing("banner")}
            >
              {t("Banner")}
            </PillButton>
            <PillButton
              icon={LayoutGrid}
              title={t("Edit showcase")}
              onClick={onEditShowcase}
            >
              {t("Showcase")}
            </PillButton>
            <PillButton
              icon={Settings}
              title={t("Account settings")}
              onClick={onOpenSettings}
            >
              {t("Account")}
            </PillButton>
            {/* Phil, 2026-11-30: signing out belongs on this page too. */}
            <PillButton
              icon={LogOut}
              title={t("Sign out")}
              onClick={() => setSigningOut(true)}
            >
              {t("Sign out")}
            </PillButton>
          </div>
        </div>
      </div>
      <div className="mt-auto flex flex-wrap items-end gap-x-6 gap-y-5 pb-6 pt-7">
        <button
          type="button"
          title={t("Change picture")}
          aria-label={t("Change picture")}
          onClick={() => setEditing("picture")}
          className="group/picture relative grid h-[132px] w-[132px] shrink-0 place-items-center overflow-hidden rounded-full bg-surface-hover text-text-muted shadow-[0_0_0_4px_rgb(var(--color-bg)),0_0_0_6px_rgb(var(--pa)/0.9),0_16px_40px_rgb(0_0_0/0.6)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
        >
          {art.picture ? (
            <GameCover
              src={art.picture}
              alt=""
              large
              className={PICTURE_FILL}
              style={cropStyle(art.crop)}
            />
          ) : (
            <UserRound size={44} />
          )}
          <span className="absolute inset-0 grid place-items-center bg-black/50 text-white opacity-0 transition group-hover/picture:opacity-100">
            <Pencil size={20} />
          </span>
        </button>
        <div className="min-w-0 flex-[1_1_340px] pb-0.5">
          <div className="flex items-center gap-1.5">
            <h1 className="truncate font-serif text-[44px] font-bold leading-[1.1] tracking-tight text-text drop-shadow-md">
              {name}
            </h1>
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
          </div>
          <TitlePicker badges={badges} title={title} />
          {since ? (
            <div className="text-sm text-text/75">
              {t("With PlayCounter since {{date}}", { date: since })}
            </div>
          ) : null}
          {badges.length ? (
            <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
              {badges.slice(0, BADGES_SHOWN).map((badge) => (
                <BadgeChip key={badge.id} badge={badge} />
              ))}
              <MoreBadges badges={badges.slice(BADGES_SHOWN)} />
            </div>
          ) : null}
        </div>
        <div
          data-profile-figures
          className="flex shrink-0 overflow-hidden rounded-[14px] border border-white/10 bg-bg/50 backdrop-blur-md"
        >
          <Figure
            value={formatDuration(card?.playtimeSeconds ?? 0, showDays)}
            label={t("played")}
          />
          <Figure value={number(card?.games ?? 0)} label={t("games")} />
          <Figure value={number(card?.finished ?? 0)} label={t("finished")} />
          <Figure value={number(milestones)} label={t("milestones")} />
        </div>
      </div>
      {editing ? (
        <ProfileArtDialog
          tab={editing}
          name={name}
          onClose={() => setEditing(null)}
        />
      ) : null}
      {sharing ? <ShareCardDialog onClose={() => setSharing(false)} /> : null}
      {signingOut ? (
        <SignOutDialog onClose={() => setSigningOut(false)} />
      ) : null}
    </section>
  );
}
