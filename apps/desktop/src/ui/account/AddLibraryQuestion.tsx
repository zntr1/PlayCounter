import { LibraryBig, NotebookPen } from "lucide-react";
import type { ReactNode } from "react";
import type { AddPreview, AddPreviewGame } from "../../account/addPreview";
import { appLocale, getT } from "../../i18n";
import { useAppStore } from "../../store";
import { cn } from "../cn";
import { formatDuration } from "../components";
import { GameCover } from "../GameCover";

const t = getT("accounts");
const commonT = getT("common");
const myGamesT = getT("myGames");

/* The window before a library is added to an account
   (docs/account-merge-plan.md, "What the player sees"; the look is
   docs/account-merge-mockups.html): the account's three numbers before and
   after, and one list of the games that bring something. Its numbers come
   from the joined library itself (account/addPreview.ts). */

/** What the player picked: add this PC's library, or take only the
 *  account's. */
export type AddAnswer = "add" | "replace";

function Caption({ children }: { children: ReactNode }) {
  return (
    <h3 className="mb-2 text-[11.5px] font-bold uppercase tracking-[0.08em] text-text-faint">
      {children}
    </h3>
  );
}

function Answer({
  picked,
  title,
  about,
  onPick,
}: {
  picked: boolean;
  title: string;
  about: string;
  onPick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={picked}
      onClick={onPick}
      className={cn(
        "flex gap-2.5 rounded-lg border p-3 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60",
        picked
          ? "border-accent/60 bg-accent-tint"
          : "border-border/80 bg-bg/50 hover:bg-surface-hover",
      )}
    >
      <span
        aria-hidden
        className={cn(
          "mt-0.5 h-4 w-4 shrink-0 rounded-full border",
          picked ? "border-[5px] border-accent" : "border-text-faint",
        )}
      />
      <span className="min-w-0">
        <b className="block text-sm font-semibold text-text">{title}</b>
        <span className="text-[13px] leading-5 text-text-muted">{about}</span>
      </span>
    </button>
  );
}

function Tile({
  label,
  from,
  to,
}: {
  label: string;
  from: string;
  /** Absent: nothing changes. */
  to?: string;
}) {
  return (
    <div className="min-w-0 rounded-lg border border-border/80 bg-bg/50 px-3.5 py-3">
      <div className="text-[11.5px] font-bold uppercase tracking-[0.08em] text-text-faint">
        {label}
      </div>
      <div className="mt-1 flex items-baseline gap-1.5 whitespace-nowrap tabular-nums">
        {to === undefined || to === from ? (
          <b className="text-xl font-bold tracking-tight text-text">{from}</b>
        ) : (
          <>
            <span className="text-text-muted">{from}</span>
            <span aria-hidden className="text-text-muted">
              →
            </span>
            <b className="text-xl font-bold tracking-tight text-text">{to}</b>
          </>
        )}
      </div>
    </div>
  );
}

function Cover({ name, coverUrl }: { name: string; coverUrl: string }) {
  return coverUrl ? (
    <GameCover
      src={coverUrl}
      alt=""
      className="h-10 w-[30px] shrink-0 rounded object-cover"
    />
  ) : (
    <span
      aria-hidden
      className="grid h-10 w-[30px] shrink-0 place-items-center rounded bg-surface-hover text-[10.5px] font-bold text-text-muted"
    >
      {name.slice(0, 1).toUpperCase()}
    </span>
  );
}

function Tag({
  tone,
  children,
}: {
  tone: "accent" | "success" | "muted";
  children: ReactNode;
}) {
  return (
    <span
      className={cn(
        "shrink-0 rounded-full px-2 text-[11.5px] font-semibold leading-[18px]",
        tone === "accent" && "bg-accent-tint text-accent",
        tone === "success" && "bg-success/15 text-success",
        tone === "muted" && "bg-surface-hover text-text-muted",
      )}
    >
      {children}
    </span>
  );
}

function GameRow({ game }: { game: AddPreviewGame }) {
  const showDays = useAppStore((state) => state.settings.showDurationDays);
  // Time of the added sessions the game's hours hold already: a launcher
  // counted it.
  const held = game.sessionSeconds - game.addedSeconds;
  return (
    <li className="flex items-start gap-3 border-t border-border/60 px-3.5 py-2.5 first:border-t-0">
      <Cover name={game.name} coverUrl={game.coverUrl} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <b className="truncate text-sm font-semibold text-text">
            {game.name}
          </b>
          {game.isNew ? <Tag tone="accent">{myGamesT("New")}</Tag> : null}
          {game.cameBack > 0 ? (
            <Tag tone="success">{t("Was deleted, comes back")}</Tag>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-text-muted">
          {game.sessions > 0 ? (
            <span>
              {t("{{count, number}} sessions", { count: game.sessions })}
            </span>
          ) : null}
          {game.sessions > 0 && held >= 60 ? (
            <span>
              {t("{{time}} are already in this game's hours", {
                time: formatDuration(held, showDays),
              })}
            </span>
          ) : null}
          {game.shelves.map((shelf) => (
            <span
              key={shelf}
              className="inline-flex items-center gap-1 rounded-full border border-border/80 px-2 text-xs leading-[18px]"
            >
              <LibraryBig size={11} aria-hidden />
              {shelf}
            </span>
          ))}
        </div>
        {game.note ? (
          <div className="mt-0.5 flex items-center gap-1.5 text-[13px] text-text-faint">
            <NotebookPen size={12} aria-hidden className="shrink-0" />
            <span className="truncate">{game.note}</span>
          </div>
        ) : null}
      </div>
      <span
        className={cn(
          "mt-px shrink-0 whitespace-nowrap text-sm tabular-nums",
          game.addedSeconds > 0
            ? "font-semibold text-success"
            : "text-text-faint",
        )}
      >
        {t("+{{time}}", {
          time: formatDuration(Math.max(0, game.addedSeconds), showDays),
        })}
      </span>
    </li>
  );
}

function NotAddedRow({ game }: { game: AddPreview["notAdded"][number] }) {
  return (
    <li className="flex items-start gap-3 border-t border-border/60 px-3.5 py-2.5 first:border-t-0">
      <span className="opacity-50">
        <Cover name={game.name} coverUrl={game.coverUrl} />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <b className="truncate text-sm font-semibold text-text-muted">
            {game.name}
          </b>
          <Tag tone="muted">{t("Deleted in your account, stays deleted")}</Tag>
        </div>
        <div className="text-[13px] text-text-muted">
          {t("{{count, number}} sessions", { count: game.sessions })}
        </div>
      </div>
      <span className="mt-px shrink-0 whitespace-nowrap text-sm text-text-faint">
        {t("Not added")}
      </span>
    </li>
  );
}

/**
 * `answer` and `onAnswer`: the two visible answers of a sign-in. Without
 * them there is one thing to say yes to (a backup file added to a library).
 */
export function AddLibraryQuestion({
  preview,
  from,
  answer = "add",
  onAnswer,
}: {
  preview: AddPreview;
  /** Where the added library comes from: the caption over its games. */
  from: string;
  answer?: AddAnswer;
  onAnswer?: (answer: AddAnswer) => void;
}) {
  const showDays = useAppStore((state) => state.settings.showDurationDays);
  const count = (value: number) => value.toLocaleString(appLocale());
  const adding = answer === "add";
  const { before, after } = preview;
  return (
    <div className="grid gap-4">
      {onAnswer ? (
        <div className="grid gap-2.5 sm:grid-cols-2">
          <Answer
            picked={adding}
            title={t("Add to my account")}
            about={t(
              "Nothing is replaced. Your account gets what this PC has.",
            )}
            onPick={() => onAnswer("add")}
          />
          <Answer
            picked={!adding}
            title={t("Use only the account's library")}
            about={t(
              "This PC's library goes into a backup file and is not added.",
            )}
            onPick={() => onAnswer("replace")}
          />
        </div>
      ) : null}

      <section>
        <Caption>{t("Your account")}</Caption>
        <div className="grid grid-cols-3 gap-2.5">
          <Tile
            label={t("Games")}
            from={count(before.games)}
            to={adding ? count(after.games) : undefined}
          />
          <Tile
            label={t("Playtime")}
            from={formatDuration(before.playtimeSeconds, showDays)}
            to={
              adding
                ? formatDuration(after.playtimeSeconds, showDays)
                : undefined
            }
          />
          <Tile
            label={commonT("Sessions")}
            from={count(before.sessions)}
            to={adding ? count(after.sessions) : undefined}
          />
        </div>
      </section>

      {adding ? (
        preview.games.length + preview.notAdded.length > 0 ? (
          <section>
            <Caption>{from}</Caption>
            <ul className="max-h-80 overflow-y-auto rounded-lg border border-border/80">
              {preview.games.map((game) => (
                <GameRow key={game.key} game={game} />
              ))}
              {preview.notAdded.map((game) => (
                <NotAddedRow key={`gone ${game.key}`} game={game} />
              ))}
            </ul>
          </section>
        ) : null
      ) : (
        <p className="rounded-lg border border-border/80 bg-bg/50 px-3.5 py-3 text-sm leading-6 text-text-muted">
          {t(
            "Nothing is added to your account. This PC's library is saved to a backup file, and this PC shows your account's library.",
          )}
        </p>
      )}
    </div>
  );
}
