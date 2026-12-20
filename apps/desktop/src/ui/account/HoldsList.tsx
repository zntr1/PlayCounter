import type { AccountHolds, AccountWish } from "@playcounter/shared";
import {
  AppWindow,
  Award,
  CalendarDays,
  Check,
  ChevronRight,
  Cloud,
  Gamepad2,
  Gem,
  HardDrive,
  History,
  ImageIcon,
  Layers,
  Lightbulb,
  Link,
  Monitor,
  Pencil,
  Radio,
  Rocket,
  Settings,
  Share2,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  StickyNote,
  ThumbsUp,
  Trophy,
  UserRound,
  UsersRound,
  type LucideIcon,
} from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import { setWish, useWishes } from "../../account/wishes";
import { appLocale, getT } from "../../i18n";
import { useAppStore } from "../../store";
import { cn } from "../cn";
import { alwaysHeld, HOLD_IDS, holdText, type HoldId } from "./HoldsParts";

/* "What your account holds" (Phil, 2026-11-30: the old rows "look so ass"):
   what is always in it, the player's two choices with both answers in sight,
   then what is coming, Planned and Ideas, each with "I want this"
   (docs/account-coming-plan.md). */

const t = getT("accounts");

export type ComingItem = {
  id: AccountWish;
  planned: boolean;
  icon: LucideIcon;
  name: string;
  about: string;
};

/** What is coming to the account, as the list shows it. */
export function comingItems(): ComingItem[] {
  const item = (
    id: AccountWish,
    planned: boolean,
    icon: LucideIcon,
    name: string,
    about: string,
  ): ComingItem => ({ id, planned, icon, name, about });
  return [
    item(
      "screenshots",
      true,
      ImageIcon,
      t("Screenshots"),
      t("Your session screenshots and markups, on every PC and on your phone"),
    ),
    item(
      "covers",
      true,
      Layers,
      t("Your own covers and banners"),
      t("Custom uploads synced to every PC, not just the one you used"),
    ),
    item(
      "pc-backups",
      true,
      History,
      t("Backups of each PC"),
      t("Go back to any day, or take another PC's library"),
    ),
    item(
      "launcher-achievements",
      true,
      Trophy,
      t("Launcher achievements"),
      t(
        "Xbox, Epic, GOG and PlayStation, also on a PC where that launcher is not signed in",
      ),
    ),
    item(
      "pc-settings",
      true,
      Settings,
      t("Your settings for a new PC"),
      t("A new PC starts with the settings you used last"),
    ),
    item(
      "playscore",
      true,
      Gem,
      t("Your PlayScore"),
      t(
        "One score combining your hours, finished games, and achievements across every launcher",
      ),
    ),
    item(
      "web-edit",
      true,
      Pencil,
      t("Changes from the phone"),
      t("Edit status, tiers, and notes on playcounter.app/me — not just view them"),
    ),
    item(
      "phone-apps",
      true,
      Smartphone,
      t("Apps for Android and iPhone"),
      t(
        "Your library on the phone; on Android it also counts what you play there",
      ),
    ),
    item(
      "public-profile",
      true,
      Link,
      t("Your name and a public profile"),
      t("A name of your own and a link to your profile, always up to date"),
    ),
    item(
      "friends",
      true,
      UsersRound,
      t("Friends"),
      t("Follow friends, compare libraries, see what you played together"),
    ),
    item(
      "launch-files",
      false,
      HardDrive,
      t("Where each game is installed"),
      t(
        "Each game's launch file on each PC; a new PC with the same drives finds them",
      ),
    ),
    item(
      "now-playing",
      false,
      Radio,
      t("Now Playing, live"),
      t("What runs on your desktop, seen from the laptop or the phone"),
    ),
    item(
      "year-review",
      false,
      CalendarDays,
      t("Your year in games"),
      t("A look back at your year, across every PC and launcher"),
    ),
    item(
      "shelf-links",
      false,
      Share2,
      t("Shared shelves"),
      t("A shelf as a link, like “My top roguelikes”"),
    ),
  ];
}

/** The icons of `alwaysHeld()`, in its order. */
export const ALWAYS_ICONS: LucideIcon[] = [Gamepad2, Layers, Award, UserRound];
export const CHOICE_ICONS: Record<HoldId, LucideIcon> = {
  notes: StickyNote,
  softwareTime: AppWindow,
};

/**
 * `holds`: the account's choices, for a signed-in PC; absent on a PC
 * without an account, which shows the choices without answers.
 * `onChoose`: the player clicked the answer that is not chosen.
 */
export function HoldsList({
  holds,
  onChoose,
  disabled,
  defaultExpanded = true,
}: {
  holds?: AccountHolds;
  onChoose?: (id: HoldId, inAccount: boolean) => void;
  disabled?: boolean;
  defaultExpanded?: boolean;
}) {
  const signedIn = holds !== undefined;
  const coming = comingItems();
  const planned = coming.filter((item) => item.planned);
  const ideas = coming.filter((item) => !item.planned);
  return (
    <div className="grid">
      <Section
        icon={ShieldCheck}
        title={signedIn ? t("Always in your account") : t("Always in an account")}
      >
        <ul className="grid gap-2 sm:grid-cols-2">
          {alwaysHeld().map((label, index) => {
            const Icon = ALWAYS_ICONS[index] ?? Check;
            return (
              <li
                key={label}
                className="flex items-center gap-2.5 rounded-[10px] bg-bg/45 px-3 py-2.5 text-[13.5px] text-text"
              >
                <Icon size={16} className="shrink-0 text-text-muted" />
                <span className="min-w-0 flex-1">{label}</span>
                <Check size={15} strokeWidth={2.4} className="shrink-0 text-success" />
              </li>
            );
          })}
        </ul>
      </Section>
      <Section
        icon={SlidersHorizontal}
        title={t("You choose")}
        aside={signedIn ? undefined : t("Once you have an account")}
      >
        <ul className="divide-y divide-border/35">
          {HOLD_IDS.map((id) => {
            const words = holdText(id);
            return (
              <Row
                key={id}
                icon={CHOICE_ICONS[id]}
                name={words.name}
                about={words.about}
              >
                {holds ? (
                  <Answers
                    name={words.name}
                    inAccount={holds[id]}
                    disabled={disabled}
                    onChoose={(inAccount) => onChoose?.(id, inAccount)}
                  />
                ) : null}
              </Row>
            );
          })}
        </ul>
      </Section>
      <Section
        icon={Rocket}
        title={t("Planned")}
        count={planned.length}
        aside={t("Tell us what you want first")}
        defaultExpanded={defaultExpanded}
      >
        <ComingRows items={planned} />
      </Section>
      <Section
        icon={Lightbulb}
        title={t("Ideas")}
        count={ideas.length}
        aside={t("Not planned yet")}
        defaultExpanded={defaultExpanded}
      >
        <ComingRows items={ideas} />
      </Section>
    </div>
  );
}

function Section({
  icon: Icon,
  title,
  count,
  aside,
  defaultExpanded,
  children,
}: {
  icon: LucideIcon;
  title: string;
  count?: number;
  aside?: string;
  defaultExpanded?: boolean;
  children: ReactNode;
}) {
  const collapsible = defaultExpanded !== undefined;
  const [expanded, setExpanded] = useState(defaultExpanded ?? true);
  const contentId = useId();
  const heading = (
    <>
      <Icon size={15} aria-hidden="true" className="shrink-0 text-text-muted" />
      {title}
      {count !== undefined ? (
        <span className="font-medium text-text-faint">
          {count.toLocaleString(appLocale())}
        </span>
      ) : null}
      {aside ? (
        <span className="ml-auto text-right text-[12.5px] font-medium text-text-faint">
          {aside}
        </span>
      ) : null}
    </>
  );
  return (
    <section className="border-t border-border/55 pt-4 [&:not(:first-child)]:mt-4 first:border-t-0 first:pt-0">
      <h4 className="flex items-center gap-2 text-[13px] font-semibold text-text/90">
        {collapsible ? (
          <button
            type="button"
            aria-expanded={expanded}
            aria-controls={contentId}
            onClick={() => setExpanded((open) => !open)}
            className="-m-1.5 flex flex-1 items-center gap-2 rounded-lg p-1.5 text-left hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
          >
            {heading}
            <ChevronRight
              size={16}
              aria-hidden="true"
              className={cn(
                "shrink-0 text-text-muted motion-safe:transition-transform",
                expanded && "rotate-90",
              )}
            />
          </button>
        ) : heading}
      </h4>
      <div id={contentId} hidden={!expanded} className="mt-2.5">
        {children}
      </div>
    </section>
  );
}

function Row({
  icon: Icon,
  name,
  about,
  planned,
  children,
}: {
  icon: LucideIcon;
  name: string;
  about: string;
  planned?: boolean;
  children?: ReactNode;
}) {
  return (
    <li className="flex flex-wrap items-center gap-3.5 py-2.5 sm:flex-nowrap">
      <span
        aria-hidden="true"
        className={cn(
          "grid h-[34px] w-[34px] shrink-0 place-items-center rounded-[10px]",
          planned ? "bg-accent/[0.13] text-accent" : "bg-surface-hover text-text/85",
        )}
      >
        <Icon size={17} />
      </span>
      <span className="min-w-0 flex-1">
        <b className="block text-sm font-semibold text-text">{name}</b>
        <span className="block text-[12.5px] leading-[1.45] text-text-muted">
          {about}
        </span>
      </span>
      {children}
    </li>
  );
}

/** Both answers of a choice in sight; the chosen one stands out. */
function Answers({
  name,
  inAccount,
  disabled,
  onChoose,
}: {
  name: string;
  inAccount: boolean;
  disabled?: boolean;
  onChoose: (inAccount: boolean) => void;
}) {
  const answer = (value: boolean, Icon: LucideIcon, label: string) => {
    const chosen = inAccount === value;
    return (
      <button
        type="button"
        role="radio"
        aria-checked={chosen}
        disabled={disabled}
        onClick={() => {
          if (!chosen) onChoose(value);
        }}
        className={cn(
          "inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 text-[12.5px] font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 disabled:opacity-50",
          chosen
            ? "bg-surface text-text shadow-sm ring-1 ring-accent/55"
            : "text-text-muted hover:text-text",
        )}
      >
        <Icon size={14} className={chosen ? "text-accent" : undefined} />
        {label}
      </button>
    );
  };
  return (
    <div
      role="radiogroup"
      aria-label={name}
      className="inline-flex shrink-0 rounded-[9px] border border-border bg-bg/60 p-[3px]"
    >
      {answer(true, Cloud, t("In your account"))}
      {answer(false, Monitor, t("Only on each PC"))}
    </div>
  );
}

function ComingRows({ items }: { items: ComingItem[] }) {
  return (
    <ul className="divide-y divide-border/35">
      {items.map((item) => (
        <Row
          key={item.id}
          icon={item.icon}
          name={item.name}
          about={item.about}
          planned={item.planned}
        >
          <WantButton wish={item.id} />
        </Row>
      ))}
    </ul>
  );
}

/** "I want this": one vote per PC, taken back with a second click. */
function WantButton({ wish }: { wish: AccountWish }) {
  const wanted = useWishes((state) => state.wanted.includes(wish));
  const addToast = useAppStore((state) => state.addToast);
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      aria-pressed={wanted}
      disabled={busy}
      onClick={() => {
        setBusy(true);
        setWish(wish, !wanted)
          .catch(() =>
            addToast({
              tone: "error",
              title: t("Your wish could not be sent. Try again later."),
            }),
          )
          .finally(() => setBusy(false));
      }}
      className={cn(
        "inline-flex h-[30px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-[11px] text-[12.5px] font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 disabled:opacity-60",
        wanted
          ? "border-accent/60 bg-accent/[0.14] text-accent"
          : "border-border text-text-muted hover:border-text-muted/70 hover:text-text",
      )}
    >
      {wanted ? (
        <Check size={14} aria-hidden="true" />
      ) : (
        <ThumbsUp size={14} aria-hidden="true" />
      )}
      {wanted ? t("You want this") : t("I want this")}
    </button>
  );
}
