import { Cloud, CloudUpload, HardDrive, Laptop } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import type { AccountCard, AccountHolds } from "@playcounter/shared";
import type { JoinQuestionData } from "../../account/runtime";
import type { LibrarySummary } from "../../account/sync";
import { appLocale, getT } from "../../i18n";
import { useAppStore } from "../../store";
import { cn } from "../cn";
import { formatDuration } from "../components";
import { HOLD_IDS, HoldPill, holdText } from "./HoldsParts";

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

/** The player's choices that are on one side: in the account, or on the
 *  PC. They change lists as the player picks. */
function Picked({
  holds,
  inAccount,
}: {
  holds: AccountHolds;
  inAccount: boolean;
}) {
  return (
    <>
      {HOLD_IDS.filter((id) => holds[id] === inAccount).map((id) => (
        <li key={id} className="font-semibold text-text">
          {holdText(id).name}
        </li>
      ))}
    </>
  );
}

/** Two visible answers for one choice. */
function Pick({
  label,
  inAccount,
  onChange,
}: {
  label: string;
  inAccount: boolean;
  onChange: (inAccount: boolean) => void;
}) {
  const answer = (value: boolean, text: string) => (
    <button
      type="button"
      aria-pressed={inAccount === value}
      onClick={() => onChange(value)}
      className={cn(
        "px-2.5 py-1.5 text-[12.5px] font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/60",
        inAccount === value
          ? "bg-accent-tint text-text"
          : "text-text-muted hover:bg-surface-hover",
      )}
    >
      {text}
    </button>
  );
  return (
    <div
      role="group"
      aria-label={label}
      className="flex shrink-0 divide-x divide-border overflow-hidden rounded-md border border-border"
    >
      {answer(true, t("In my account"))}
      {answer(false, t("Only on this PC"))}
    </div>
  );
}

/**
 * What the player is shown before a sign-in changes anything.
 *
 * A new account ("move") also asks what it is to hold: `holds` is what the
 * player picked so far, `onHolds` takes a pick. An account that exists
 * ("replace") says what its player chose.
 */
export function JoinQuestion({
  step,
  holds,
  onHolds,
}: {
  step: JoinQuestionData;
  holds?: AccountHolds;
  onHolds?: (holds: AccountHolds) => void;
}) {
  if (step.kind === "move") {
    const held = holds ?? step.holds;
    return (
      <div className="grid gap-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Box icon={CloudUpload} title={t("Goes to your account")} accent>
            <Counted card={step.cards.here} summary={step.here} />
            {step.cards.here ? null : <li>{t("Games with their hours")}</li>}
            <li>{t("Tiers, status, favorites and shelves")}</li>
            <li>{t("Milestones, your language and formats")}</li>
            <Picked holds={held} inAccount />
          </Box>
          <Box icon={HardDrive} title={t("Stays on this PC")}>
            <li>{t("Folders and launch files")}</li>
            <li>{t("Ignored apps")}</li>
            <li>{t("Launcher sign-ins")}</li>
            <li>{t("Your settings, except language and formats")}</li>
            <Picked holds={held} inAccount={false} />
          </Box>
        </div>
        {onHolds ? (
          <>
            <div className="rounded-lg border border-border/80 bg-bg/50 px-3.5 pb-1 pt-3.5">
              <h3 className="text-[13px] font-semibold text-text">
                {t("You decide")}
              </h3>
              <ul>
                {HOLD_IDS.map((id) => {
                  const words = holdText(id);
                  return (
                    <li
                      key={id}
                      className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-border/60 py-2.5 first:border-t-0"
                    >
                      <div className="min-w-0">
                        <b className="block text-sm font-semibold text-text">
                          {words.name}
                        </b>
                        <span className="text-[12.5px] text-text-muted">
                          {words.about}
                        </span>
                      </div>
                      <Pick
                        label={words.name}
                        inAccount={held[id]}
                        onChange={(inAccount) =>
                          onHolds({ ...held, [id]: inAccount })
                        }
                      />
                    </li>
                  );
                })}
              </ul>
            </div>
            <p className="text-[13px] leading-5 text-text-faint">
              {t("You can change this later in Settings, under Account.")}
            </p>
          </>
        ) : null}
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
      <div className="rounded-lg border border-border/80 bg-bg/50 p-3.5">
        <h3 className="mb-2 text-[13px] font-semibold text-text">
          {t("What your account holds")}
        </h3>
        <ul className="grid gap-1.5 text-sm text-text-muted">
          {HOLD_IDS.map((id) => (
            <li key={id} className="flex items-center justify-between gap-3">
              {holdText(id).name}
              <HoldPill inAccount={step.holds[id]} />
            </li>
          ))}
        </ul>
      </div>
      <p className="text-[13px] leading-5 text-text-faint">
        {t(
          "The backup file is in PlayCounter's backup folder. Import data in Settings adds it to your library later.",
        )}
      </p>
    </div>
  );
}
