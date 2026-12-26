import {
  Ban,
  Check,
  CircleCheck,
  Cloud,
  CloudDownload,
  CloudUpload,
  FolderOpen,
  KeyRound,
  Monitor,
  ShieldCheck,
  SlidersHorizontal,
  X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import type { AccountHolds } from "@playcounter/shared";
import type { JoinQuestionData } from "../../account/runtime";
import { useAccount } from "../../account/session";
import { appLocale, getT } from "../../i18n";
import { useAppStore } from "../../store";
import { cn } from "../cn";
import { formatDuration } from "../components";
import { Button, Modal } from "../primitives";
import {
  AccountPicture,
  Fan,
  JoinPicture,
  SideLabel,
  useCountUp,
  WindowProgress,
} from "./AddLibraryQuestion";
import { ALWAYS_ICONS, CHOICE_ICONS } from "./HoldsList";
import { alwaysHeld, HOLD_IDS, holdText, type HoldId } from "./HoldsParts";
import { useLibraryCovers, type PictureCrop } from "./profileArt";

const t = getT("accounts");
const commonT = getT("common");

/* The windows before a sign-in changes anything, other than adding a library
   (that is AddLibraryQuestion.tsx): a new account takes this PC's library
   ("move"), or an account that has one replaces this PC's ("replace", also
   from Settings). The add window's look (docs/account-merge-plan.md, "Step
   8"; docs/account-move-premium-mockups.html): the picture on top, three
   numbers, and what stays on this PC and what is in the account side by
   side, this PC on the left and the account on the right, as in the
   picture. */

/** What this PC keeps for itself, whatever the account holds. */
function stayHere(): [LucideIcon, string][] {
  return [
    [FolderOpen, t("Folders and launch files")],
    [Ban, t("Ignored apps")],
    [KeyRound, t("Launcher sign-ins")],
    [SlidersHorizontal, t("Your settings, except language and formats")],
  ];
}

function Chip({
  icon: Icon,
  text,
  chosen = false,
  inAccount,
}: {
  icon: LucideIcon;
  text: string;
  /** One of the player's choices: it changes column, and shows it. */
  chosen?: boolean;
  inAccount: boolean;
}) {
  return (
    <li
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full py-1 pl-2 pr-2.5 text-[12.5px] leading-[18px]",
        inAccount
          ? "bg-accent/[0.06] text-text ring-1 ring-inset ring-accent/20"
          : "bg-white/[0.035] text-text-muted ring-1 ring-inset ring-border/80",
        chosen && "merge-pop font-semibold",
      )}
    >
      <Icon
        size={13}
        aria-hidden
        className={inAccount ? "text-accent-ink" : "text-text-faint"}
      />
      {text}
    </li>
  );
}

/** What stays on this PC (left) and what is in the account (right). */
function Columns({ holds }: { holds: AccountHolds }) {
  const choices = (inAccount: boolean) =>
    HOLD_IDS.filter((id) => holds[id] === inAccount).map((id) => (
      <Chip
        key={id}
        icon={CHOICE_ICONS[id]}
        text={holdText(id).name}
        chosen
        inAccount={inAccount}
      />
    ));
  return (
    <div className="mx-8 mt-5 grid gap-3.5 border-t border-border/60 pt-[18px] sm:grid-cols-2">
      <div className="grid content-start gap-2.5 rounded-2xl bg-white/[0.015] px-4 pb-4 pt-3.5 ring-1 ring-inset ring-border/55">
        <h3 className="flex items-center gap-2 text-[13px] font-semibold text-text">
          <Monitor size={15} aria-hidden className="text-text-muted" />
          {t("Stays on this PC")}
        </h3>
        <ul className="flex flex-wrap gap-1.5">
          {stayHere().map(([icon, text]) => (
            <Chip key={text} icon={icon} text={text} inAccount={false} />
          ))}
          {choices(false)}
        </ul>
      </div>
      <div className="grid content-start gap-2.5 rounded-2xl bg-gradient-to-b from-accent/[0.05] to-accent/[0.015] px-4 pb-4 pt-3.5 ring-1 ring-inset ring-accent/[0.18]">
        <h3 className="flex items-center justify-end gap-2 text-[13px] font-semibold text-text">
          {t("In your account")}
          <Cloud size={15} aria-hidden className="text-accent-ink" />
        </h3>
        <ul className="flex flex-wrap justify-end gap-1.5">
          {alwaysHeld().map((text, index) => (
            <Chip key={text} icon={ALWAYS_ICONS[index]} text={text} inAccount />
          ))}
          {choices(true)}
        </ul>
      </div>
    </div>
  );
}

/** One large number, its name above it and a small line under it. */
function Big({
  label,
  value,
  format,
  under,
  countUp = false,
  plain = false,
}: {
  label: string;
  value: number;
  format: (value: number) => string;
  under?: string;
  /** From 0 when the window opens. */
  countUp?: boolean;
  /** Not this window's news: white, not the accent. */
  plain?: boolean;
}) {
  const counted = useCountUp(value);
  return (
    <div className="grid justify-items-center gap-0.5 px-2 text-center [&+&]:border-l [&+&]:border-border/70">
      <span className="text-[13px] font-semibold text-text-muted">{label}</span>
      <b
        className={cn(
          "text-[clamp(26px,3.2vh,36px)] font-bold leading-tight tracking-tight tabular-nums",
          plain
            ? "text-text"
            : "text-accent-ink [text-shadow:0_0_24px_rgb(var(--color-accent)/0.25)]",
        )}
      >
        {format(countUp ? counted : value)}
      </b>
      {under ? (
        <span className="text-[13px] tabular-nums text-text-faint">{under}</span>
      ) : null}
    </div>
  );
}

function Numbers({ children }: { children: ReactNode }) {
  return (
    <div className="mx-8 my-5 grid auto-cols-fr grid-flow-col rounded-2xl bg-gradient-to-b from-white/[0.035] to-white/[0.01] py-4 ring-1 ring-inset ring-border/70">
      {children}
    </div>
  );
}

function useFormats() {
  const showDays = useAppStore((state) => state.settings.showDurationDays);
  return {
    count: (value: number) => value.toLocaleString(appLocale()),
    time: (value: number) => formatDuration(value, showDays),
  };
}

/** The title and lead under the picture. */
function Head({
  labelId,
  title,
  lead,
}: {
  labelId: string;
  title: string;
  lead: string;
}) {
  return (
    <div className="px-10 text-center">
      <h2 id={labelId} className="text-2xl font-bold tracking-tight text-text">
        {title}
      </h2>
      <p className="mx-auto mt-1 max-w-[560px] text-[15px] text-text-muted">
        {lead}
      </p>
    </div>
  );
}

function Trust({ children }: { children: ReactNode }) {
  return (
    <p className="mx-8 mb-5 mt-4 flex items-start gap-2 text-[12.5px] text-text-faint">
      <ShieldCheck
        size={14}
        aria-hidden
        className="mt-px shrink-0 text-success/80"
      />
      <span>{children}</span>
    </p>
  );
}

/** The window's frame: the add window's (AddLibraryWindow). */
function Frame({
  labelId,
  title,
  onClose,
  closeOnBackdrop,
  footer,
  children,
}: {
  labelId: string;
  title: string;
  onClose: () => void;
  closeOnBackdrop?: boolean;
  footer: ReactNode;
  children: ReactNode;
}) {
  return (
    <Modal
      size="xl"
      labelId={labelId}
      title={title}
      header={<span hidden />}
      onClose={onClose}
      closeOnBackdrop={closeOnBackdrop}
      bodyClassName="p-0 sm:p-0"
      className="rounded-[20px]"
      footer={
        <div className="-mx-5 -my-4 flex flex-wrap items-center gap-2 px-6 py-4 sm:-mx-6">
          {footer}
        </div>
      }
    >
      {children}
    </Modal>
  );
}

// ── A new account ────────────────────────────────────────────────────────

/** A new account has no picture: the first letter of its address, in a
 *  ring that fills while the library goes in (`fill`, 0 to 1). */
function NewAccountFace({
  email,
  fill,
  done,
}: {
  email: string;
  fill: number;
  done: boolean;
}) {
  const radius = 41;
  const length = 2 * Math.PI * radius;
  const letter = email.trim().slice(0, 1).toLocaleUpperCase(appLocale());
  return (
    <span className="merge-avatar-in relative h-[clamp(64px,9vh,86px)] w-[clamp(64px,9vh,86px)]">
      <svg
        viewBox="0 0 86 86"
        aria-hidden
        className="absolute inset-0 -rotate-90 overflow-visible"
      >
        <circle cx="43" cy="43" r={radius} className="merge-ring-base" />
        {fill > 0 ? (
          <circle
            cx="43"
            cy="43"
            r={radius}
            className="merge-ring-fill"
            style={{
              strokeDasharray: length,
              strokeDashoffset: length * (1 - Math.min(1, fill)),
            }}
          />
        ) : null}
      </svg>
      <span
        aria-hidden
        className="absolute inset-[8%] grid place-items-center rounded-full bg-[radial-gradient(circle_at_50%_30%,rgb(var(--color-accent)/0.28),rgb(var(--color-surface-hover))_72%)] text-[clamp(22px,3.2vh,30px)] font-bold tracking-tight text-accent-ink shadow-[inset_0_0_0_1px_rgb(var(--color-accent)/0.25),0_0_34px_rgb(var(--color-accent)/0.25)]"
      >
        {letter}
      </span>
      {done ? (
        <span className="merge-check absolute bottom-0.5 right-0 grid h-[26px] w-[26px] place-items-center rounded-full bg-accent text-accent-fg shadow-[0_0_0_3px_rgb(var(--color-surface)),0_0_18px_rgb(var(--color-accent)/0.6)]">
          <Check size={15} aria-hidden />
        </span>
      ) : (
        <span className="absolute -bottom-[7px] left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-accent px-2 text-[10.5px] font-bold leading-[17px] text-accent-fg shadow-[0_0_0_3px_rgb(var(--color-surface))]">
          {t("New")}
        </span>
      )}
    </span>
  );
}

/** Two visible answers for one choice: this PC first, as in the columns. */
function ChoiceCard({
  id,
  inAccount,
  locked,
  onChange,
}: {
  id: HoldId;
  inAccount: boolean;
  locked: boolean;
  onChange: (inAccount: boolean) => void;
}) {
  const words = holdText(id);
  const Icon = CHOICE_ICONS[id];
  const answer = (value: boolean, AnswerIcon: LucideIcon, text: string) => (
    <button
      type="button"
      role="radio"
      aria-checked={inAccount === value}
      disabled={locked}
      onClick={() => onChange(value)}
      className={cn(
        "flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-2 text-[13px] font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 disabled:cursor-default",
        inAccount === value
          ? "bg-accent/[0.14] text-text ring-1 ring-inset ring-accent/45 [&>svg]:text-accent-ink"
          : "text-text-muted enabled:hover:bg-white/[0.04] enabled:hover:text-text",
      )}
    >
      <AnswerIcon size={15} aria-hidden />
      {text}
    </button>
  );
  return (
    <div
      className={cn(
        "grid gap-3.5 rounded-2xl bg-gradient-to-b from-white/[0.035] to-white/[0.01] p-4 ring-1 ring-inset transition-shadow",
        inAccount ? "ring-accent/30" : "ring-border/70",
      )}
    >
      <div className="flex items-start gap-3">
        <span
          aria-hidden
          className={cn(
            "grid h-10 w-10 shrink-0 place-items-center rounded-[11px] transition-colors",
            inAccount
              ? "bg-accent/[0.16] text-accent-ink"
              : "bg-surface-hover text-text-muted",
          )}
        >
          <Icon size={19} />
        </span>
        <span className="min-w-0">
          <b className="block text-[15px] font-semibold text-text">
            {words.name}
          </b>
          <span className="text-[13px] leading-snug text-text-muted">
            {words.about}
          </span>
        </span>
      </div>
      <div
        role="radiogroup"
        aria-label={words.name}
        className={cn(
          "grid grid-cols-2 gap-1 rounded-[11px] bg-bg/60 p-1 ring-1 ring-inset ring-border",
          locked && "opacity-60",
        )}
      >
        {answer(false, Monitor, t("Only on this PC"))}
        {answer(true, Cloud, t("In my account"))}
      </div>
    </div>
  );
}

function YouDecide() {
  return (
    <div className="mx-8 mb-2.5 flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
      <h3 className="text-[15px] font-semibold text-text">{t("You decide")}</h3>
      <span className="text-[13px] text-text-faint">
        {t("You can change this later in Settings, under Account.")}
      </span>
    </div>
  );
}

/** What a new account on a PC without a library is for. */
export const newAccountLead = () =>
  t("What you play from now on is kept in your account and on your other PCs.");

/**
 * A new account on a PC without a library (variant A of
 * docs/account-new-empty-mockup.html): nothing moves, so there are no
 * numbers and no "done", only what the account holds.
 */
export function NewAccountWindow({
  labelId,
  email,
  holds,
  onHolds,
  working,
  onCancel,
  onContinue,
}: {
  labelId: string;
  email: string;
  holds: AccountHolds;
  onHolds: (holds: AccountHolds) => void;
  working: boolean;
  onCancel: () => void;
  onContinue: () => void;
}) {
  const title = t("Your account is ready");
  return (
    <Modal
      labelId={labelId}
      title={title}
      header={<span hidden />}
      onClose={working ? () => {} : onCancel}
      closeOnBackdrop={false}
      bodyClassName="p-0 sm:p-0"
      className="max-w-[600px] rounded-[20px]"
      footer={
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button variant="ghost" disabled={working} onClick={onCancel}>
            {t("Not now, sign out")}
          </Button>
          <Button
            variant="primary"
            data-autofocus
            className="merge-glow"
            loading={working}
            onClick={onContinue}
          >
            {t("Continue")}
          </Button>
        </div>
      }
    >
      <div className="relative grid justify-items-center gap-3 bg-[radial-gradient(60%_100%_at_50%_0%,rgb(var(--color-accent)/0.12),transparent)] pb-4 pt-8">
        {working ? null : (
          <button
            type="button"
            aria-label={commonT("Close")}
            title={commonT("Close")}
            onClick={onCancel}
            className="absolute right-3.5 top-3.5 grid h-8 w-8 place-items-center rounded-lg text-text-muted transition hover:bg-white/10 hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
          >
            <X size={17} aria-hidden />
          </button>
        )}
        <NewAccountFace email={email} fill={0} done={false} />
        <SideLabel title={t("Your new account")} small={email} />
      </div>
      <Head labelId={labelId} title={title} lead={newAccountLead()} />
      <div className="mt-6">
        <YouDecide />
      </div>
      <div className="mx-8 mb-6 grid gap-2.5">
        {HOLD_IDS.map((id) => (
          <ChoiceCard
            key={id}
            id={id}
            inAccount={holds[id]}
            locked={working}
            onChange={(inAccount) => onHolds({ ...holds, [id]: inAccount })}
          />
        ))}
      </div>
    </Modal>
  );
}

/** Where the window of a new account is: asked, sending, or done (`offline`:
 *  not everything could be sent yet). */
export type MoveMoment =
  | { kind: "asking" }
  | { kind: "moving" }
  | { kind: "done"; offline: boolean };

/**
 * A new account takes this PC's library (docs/account-merge-plan.md, "Step
 * 8", 1 to 10). `holds`: what the player picked so far. After the yes the
 * window stays and shows the upload, then says it is done.
 */
export function MoveLibraryWindow({
  labelId,
  question,
  email,
  holds,
  onHolds,
  moment,
  onCancel,
  onMove,
  onDone,
}: {
  labelId: string;
  question: Extract<JoinQuestionData, { kind: "move" }>;
  email: string;
  holds: AccountHolds;
  onHolds: (holds: AccountHolds) => void;
  moment: MoveMoment;
  onCancel: () => void;
  onMove: () => void;
  onDone: () => void;
}) {
  const covers = useLibraryCovers();
  const upload = useAccount((state) => state.upload);
  const { count, time } = useFormats();
  const card = question.cards.here;
  const done = moment.kind === "done";
  const moving = moment.kind === "moving";
  const percent =
    moving && upload && upload.total > 0
      ? Math.round((upload.done / upload.total) * 100)
      : null;
  const title = done
    ? t("Your library is in your account")
    : t("Your library moves into your account");

  const footer =
    moment.kind === "moving" ? (
      <WindowProgress
        title={t("Moving your library")}
        detail={
          upload
            ? t("Synced {{done}} of {{total}} items", {
                done: count(upload.done),
                total: count(upload.total),
              })
            : t("Getting your library ready…")
        }
        percent={percent}
      />
    ) : moment.kind === "done" ? (
      <>
        <span className="flex min-w-0 flex-1 items-center gap-2 text-[13px] text-text-muted">
          <CircleCheck size={16} aria-hidden className="shrink-0 text-success" />
          {moment.offline
            ? t("The rest of your library is sent when the connection is back.")
            : t("Your library stays on this PC and syncs with your account.")}
        </span>
        <Button
          variant="primary"
          data-autofocus
          className="merge-glow"
          onClick={onDone}
        >
          {t("Done")}
        </Button>
      </>
    ) : (
      <>
        <span className="flex-1" />
        <Button variant="ghost" onClick={onCancel}>
          {t("Not now, sign out")}
        </Button>
        <Button
          variant="primary"
          icon={CloudUpload}
          data-autofocus
          className="merge-glow"
          onClick={onMove}
        >
          {t("Move my library")}
        </Button>
      </>
    );

  return (
    <Frame
      labelId={labelId}
      title={title}
      onClose={moving ? () => {} : done ? onDone : onCancel}
      // Before that, a click next to it would sign the player out.
      closeOnBackdrop={done}
      footer={footer}
    >
      <JoinPicture
        wall={covers.slice(0, 9)}
        busy={moving}
        onClose={moving ? undefined : done ? onDone : onCancel}
        link={<CloudUpload size={15} />}
        from={
          <>
            <Fan covers={covers} file={false} />
            <SideLabel
              icon={<Monitor size={14} aria-hidden />}
              title={t("This PC")}
            />
          </>
        }
        to={
          <>
            <NewAccountFace
              email={email}
              fill={done ? 1 : moving ? (percent ?? 0) / 100 : 0}
              done={done}
            />
            <SideLabel title={t("Your new account")} small={email} />
          </>
        }
      />
      <Head
        labelId={labelId}
        title={title}
        lead={
          done
            ? t("Sign in on another PC, and it shows this library too.")
            : t(
                "Your new account is empty, so we'll sync this PC's library into it.",
              )
        }
      />
      <Numbers>
        {card ? (
          <>
            <Big label={t("Games")} value={card.games} format={count} countUp />
            <Big
              label={t("Playtime")}
              value={card.playtimeSeconds}
              format={time}
              countUp
            />
            <Big
              label={commonT("Sessions")}
              value={card.sessions}
              format={count}
              countUp
            />
          </>
        ) : (
          <>
            <Big
              label={commonT("Sessions")}
              value={question.here.sessions}
              format={count}
              countUp
            />
            <Big
              label={t("Tracked time")}
              value={question.here.trackedSeconds}
              format={time}
              countUp
            />
          </>
        )}
      </Numbers>
      {done ? null : (
        <>
          <YouDecide />
          <div className="mx-8 grid gap-3.5 sm:grid-cols-2">
            {HOLD_IDS.map((id) => (
              <ChoiceCard
                key={id}
                id={id}
                inAccount={holds[id]}
                locked={moving}
                onChange={(inAccount) => onHolds({ ...holds, [id]: inAccount })}
              />
            ))}
          </div>
          <Columns holds={holds} />
          <Trust>
            {t("Your library stays on this PC and syncs with your account.")}
          </Trust>
        </>
      )}
    </Frame>
  );
}

// ── An account that has a library ────────────────────────────────────────

/**
 * The account's library replaces this PC's (docs/account-merge-plan.md,
 * "Step 8", 12 to 18): at sign-in on a PC without a library of its own, and
 * in Settings for a PC that fell behind. `picture`: the account's, where
 * this PC knows it. After the yes the window stays until the app starts
 * again.
 */
export function AccountLibraryWindow({
  labelId,
  question,
  email,
  picture,
  cancelLabel,
  onCancel,
  onUse,
  working,
  closeOnBackdrop,
}: {
  labelId: string;
  question: Extract<JoinQuestionData, { kind: "replace" }>;
  email: string;
  picture: { coverUrl: string; crop: PictureCrop } | null;
  cancelLabel: string;
  onCancel: () => void;
  onUse: () => void;
  working: boolean;
  closeOnBackdrop?: boolean;
}) {
  const covers = useLibraryCovers();
  const { count, time } = useFormats();
  const { account, here } = question.cards;
  const title = t("This account already has a library");
  const thisPc = (value: string) => t("This PC: {{value}}", { value });

  return (
    <Frame
      labelId={labelId}
      title={title}
      onClose={working ? () => {} : onCancel}
      closeOnBackdrop={closeOnBackdrop}
      footer={
        working ? (
          <WindowProgress
            title={t("Loading your account's library")}
            detail={t("PlayCounter will restart in a moment.")}
            percent={null}
          />
        ) : (
          <>
            <span className="flex-1" />
            <Button variant="ghost" onClick={onCancel}>
              {cancelLabel}
            </Button>
            <Button
              variant="primary"
              icon={CloudDownload}
              data-autofocus
              className="merge-glow"
              onClick={onUse}
            >
              {t("Use the account's library")}
            </Button>
          </>
        )
      }
    >
      <JoinPicture
        wall={covers.slice(0, 9)}
        back
        busy={working}
        onClose={working ? undefined : onCancel}
        link={<CloudDownload size={15} />}
        from={
          <>
            <Fan covers={covers} file={false} />
            <SideLabel
              icon={<Monitor size={14} aria-hidden />}
              title={t("This PC")}
            />
          </>
        }
        to={
          <>
            <AccountPicture picture={picture} />
            <SideLabel title={t("Your account")} small={email} />
          </>
        }
      />
      <Head
        labelId={labelId}
        title={title}
        lead={t(
          "With an account, every PC shows the account's library. It replaces what is on this PC.",
        )}
      />
      <Numbers>
        {account && here ? (
          <>
            <Big
              label={t("Games")}
              value={account.games}
              format={count}
              under={thisPc(count(here.games))}
              plain
            />
            <Big
              label={t("Playtime")}
              value={account.playtimeSeconds}
              format={time}
              under={thisPc(time(here.playtimeSeconds))}
              plain
            />
            <Big
              label={commonT("Sessions")}
              value={account.sessions}
              format={count}
              under={thisPc(count(here.sessions))}
              plain
            />
          </>
        ) : (
          // One side's numbers are not known: both by their records.
          <>
            <Big
              label={commonT("Sessions")}
              value={question.account.sessions}
              format={count}
              under={thisPc(count(question.here.sessions))}
              plain
            />
            <Big
              label={t("Tracked time")}
              value={question.account.trackedSeconds}
              format={time}
              under={thisPc(time(question.here.trackedSeconds))}
              plain
            />
          </>
        )}
      </Numbers>
      <Columns holds={question.holds} />
      <p className="mx-8 mt-2.5 text-[12.5px] text-text-faint">
        {t(
          "Your account holds what you chose for it. You can change this in Settings, under Account.",
        )}
      </p>
      <Trust>
        {t("This PC's library is saved to a backup file first.")}{" "}
        {t(
          "The backup file is in PlayCounter's backup folder. Import data in Settings adds it to your library later.",
        )}
      </Trust>
    </Frame>
  );
}
