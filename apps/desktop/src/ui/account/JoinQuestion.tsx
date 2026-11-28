import { Cloud, CloudUpload, HardDrive, Laptop } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import type { AccountCard } from "@playcounter/shared";
import type { JoinQuestionData } from "../../account/runtime";
import type { LibrarySummary } from "../../account/sync";
import { appLocale, getT } from "../../i18n";
import { useAppStore } from "../../store";
import { cn } from "../cn";
import { formatDuration } from "../components";

const t = getT("accounts");
const commonT = getT("common");

function Box({
  icon: Icon,
  title,
  accent = false,
  children,
}: {
  icon: LucideIcon;
  title: string;
  accent?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="min-w-0 rounded-lg border border-border/80 bg-bg/50 p-3.5">
      <h3 className="mb-2 flex items-center gap-2 text-[13px] font-semibold text-text">
        <Icon
          size={16}
          className={cn("shrink-0", accent ? "text-accent" : "text-text-muted")}
        />
        {title}
      </h3>
      <ul className="grid gap-1.5 text-sm text-text-muted">{children}</ul>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <li className="flex justify-between gap-3">
      {label}
      <b className="font-semibold text-text">{value}</b>
    </li>
  );
}

/**
 * How much a library holds. `card`: games and playtime as My Games shows
 * them, launcher imports included. Without it (the library's list is not
 * built, or no PC has sent the account's numbers yet) only what the records
 * themselves say: the tracked sessions.
 */
function Counted({
  card,
  summary,
}: {
  card: AccountCard | null;
  summary: LibrarySummary;
}) {
  const showDays = useAppStore((state) => state.settings.showDurationDays);
  const count = (value: number) => value.toLocaleString(appLocale());
  if (card) {
    return (
      <>
        <Row label={t("Games")} value={count(card.games)} />
        <Row
          label={t("Playtime")}
          value={formatDuration(card.playtimeSeconds, showDays)}
        />
        <Row label={commonT("Sessions")} value={count(card.sessions)} />
      </>
    );
  }
  return (
    <>
      <Row label={commonT("Sessions")} value={count(summary.sessions)} />
      <Row
        label={t("Tracked time")}
        value={formatDuration(summary.trackedSeconds, showDays)}
      />
    </>
  );
}

export function joinQuestionTitle(step: JoinQuestionData) {
  return step.kind === "move"
    ? t("Your library moves into your account")
    : t("This account already has a library");
}

export function joinQuestionLead(step: JoinQuestionData) {
  return step.kind === "move"
    ? t("Your account is new and empty. This PC's library becomes its library.")
    : t(
        "With an account, every PC shows the account's library. It replaces what is on this PC.",
      );
}

/** What the player is shown before a sign-in changes anything. */
export function JoinQuestion({ step }: { step: JoinQuestionData }) {
  if (step.kind === "move") {
    return (
      <div className="grid gap-3 sm:grid-cols-2">
        <Box icon={CloudUpload} title={t("Goes to your account")} accent>
          <Counted card={step.cards.here} summary={step.here} />
          {step.cards.here ? null : <li>{t("Games with their hours")}</li>}
          <li>{t("Tiers, status, notes and shelves")}</li>
          <li>{t("Milestones, your language and formats")}</li>
        </Box>
        <Box icon={HardDrive} title={t("Stays on this PC")}>
          <li>{t("Folders and launch files")}</li>
          <li>{t("Ignored apps")}</li>
          <li>{t("Launcher sign-ins")}</li>
          <li>{t("Your settings, except language and formats")}</li>
        </Box>
      </div>
    );
  }
  return (
    <div className="grid gap-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Box icon={Cloud} title={t("In your account")} accent>
          <Counted card={step.cards.account} summary={step.account} />
        </Box>
        <Box icon={Laptop} title={t("On this PC")}>
          <Counted card={step.cards.here} summary={step.here} />
          <li>{t("Saved to a backup file first")}</li>
        </Box>
      </div>
      <p className="text-[13px] leading-5 text-text-faint">
        {t(
          "The backup file is in PlayCounter's backup folder. Settings can bring it back, without the account.",
        )}
      </p>
    </div>
  );
}
