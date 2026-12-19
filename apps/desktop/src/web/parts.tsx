import { pcLabel, type PcNames } from "@playcounter/core/pcNames";
import type { Session } from "@playcounter/shared";
import type { LucideIcon } from "lucide-react";
import { useEffect, type ReactNode } from "react";
import { PlayCounterWordmark } from "../brand/PlayCounterWordmark";
import { appLocale, getT } from "../i18n";
import type { GameStatus, GameTier } from "@playcounter/core/personalLibrary";
import { gameStatusLabel } from "@playcounter/core/personalLibrary";
import { cn } from "../ui/cn";
import { GameStatusIcon } from "../ui/GameStatusIcon";

/* Small parts the web library's pages share. */

const t = getT("web");
const history = getT("history");

/** The mark and the lettering, as the app's sidebar shows them. */
export function Brand({ size = 20 }: { size?: number }) {
  const base = `${import.meta.env.BASE_URL}brand`;
  return (
    <span className="flex items-center gap-2">
      <img
        src={`${base}/playcounter-mark.svg`}
        alt=""
        draggable={false}
        style={{ width: size * 1.8, height: size * 1.8 }}
        className="shrink-0 object-contain"
      />
      <PlayCounterWordmark size={size} assetBase={base} />
    </span>
  );
}
const common = getT("common");

const TIER_BG: Record<GameTier, string> = {
  S: "bg-tier-s",
  A: "bg-tier-a",
  B: "bg-tier-b",
  C: "bg-tier-c",
  D: "bg-tier-d",
  F: "bg-tier-f",
};

export function TierChip({
  tier,
  size = "md",
}: {
  tier: GameTier;
  size?: "sm" | "md";
}) {
  return (
    <span
      className={cn(
        "grid shrink-0 place-items-center font-extrabold text-[#141414]",
        TIER_BG[tier],
        size === "sm"
          ? "h-[22px] w-[22px] rounded-md text-xs"
          : "h-[26px] w-[26px] rounded-[7px] text-sm",
      )}
    >
      {tier}
    </span>
  );
}

export function StatusChip({ status }: { status: GameStatus }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-2.5 py-1 text-[13px] font-semibold text-text">
      <GameStatusIcon status={status} size={13} />
      {gameStatusLabel(status)}
    </span>
  );
}

export function Heading({
  icon: Icon,
  children,
  right,
}: {
  icon?: LucideIcon;
  children: ReactNode;
  right?: ReactNode;
}) {
  return (
    <h3 className="mb-2.5 flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.14em] text-text-muted/85">
      {Icon ? <Icon size={13} /> : null}
      {children}
      {right ? (
        <span className="ml-auto text-[12.5px] font-medium normal-case tracking-normal text-text-faint">
          {right}
        </span>
      ) : null}
    </h3>
  );
}

export function Card({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return (
    <section
      className={cn(
        "rounded-[14px] border border-border bg-surface p-4",
        className,
      )}
    >
      {children}
    </section>
  );
}

export function Stat({ value, label }: { value: ReactNode; label: string }) {
  return (
    <div className="rounded-xl border border-border/80 bg-surface px-3.5 py-3">
      <b className="block text-[19px] font-bold tracking-tight text-text">
        {value}
      </b>
      <span className="text-[12.5px] text-text-muted">{label}</span>
    </div>
  );
}

/** From below on a phone, in the middle in a wider browser. */
export function Sheet({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  useEffect(() => {
    const close = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-40" role="dialog" aria-modal="true" aria-label={title}>
      <button
        type="button"
        aria-label={t("Close")}
        className="absolute inset-0 bg-black/55"
        onClick={onClose}
      />
      <div className="absolute inset-x-0 bottom-0 max-h-[80%] overflow-y-auto rounded-t-[20px] border-t border-border bg-surface px-[18px] pb-[max(env(safe-area-inset-bottom),28px)] pt-2 md:inset-x-auto md:bottom-auto md:left-1/2 md:top-24 md:w-[440px] md:-translate-x-1/2 md:rounded-[14px] md:border md:p-5">
        <div className="mx-auto mb-3 h-[5px] w-[38px] rounded-full bg-border md:hidden" />
        <h3 className="mb-2.5 text-[17px] font-bold text-text">{title}</h3>
        {children}
      </div>
    </div>
  );
}

const DAY = 24 * 60 * 60 * 1000;
const startOfDay = (time: number) => {
  const date = new Date(time);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
};

/** Today, Yesterday, or the date: "Fri, 27 Nov". */
export function dayLabel(time: number, now = Date.now()) {
  const days = Math.round((startOfDay(now) - startOfDay(time)) / DAY);
  if (days === 0) return common("Today");
  if (days === 1) return common("Yesterday");
  return new Intl.DateTimeFormat(appLocale(), {
    weekday: "short",
    day: "numeric",
    month: "short",
    ...(new Date(time).getFullYear() === new Date(now).getFullYear()
      ? {}
      : { year: "numeric" }),
  }).format(new Date(time));
}

export function clockTime(time: number) {
  return new Date(time).toLocaleTimeString(appLocale(), {
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** The browser only reads sessions, so every known device is worth showing. */
export function sessionDetails(session: Session, names: PcNames) {
  let when = session.dayOnly
    ? history("Over the day")
    : clockTime(Date.parse(session.startedAt));
  if (!session.dayOnly && session.endedAt) {
    when += ` – ${clockTime(Date.parse(session.endedAt))}`;
  }
  const device = session.pc
    ? pcLabel(session.pc, names)
    : session.origin === "iphone"
      ? "iPhone"
      : session.console;
  return device ? `${when} · ${device}` : when;
}

export function dateLabel(time: number) {
  return new Intl.DateTimeFormat(appLocale(), {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(time));
}

export { startOfDay, DAY };
