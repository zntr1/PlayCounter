import {
  ArrowLeft,
  Check,
  CircleUserRound,
  FileText,
  Info,
  Layers,
  LibraryBig,
  Monitor,
  NotebookPen,
  Plus,
  RotateCcw,
  Search,
  ShieldCheck,
  Trash2,
  X,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import {
  numbersWithout,
  type AddPreview,
  type AddPreviewGame,
} from "@playcounter/core/account/addPreview";
import { useAccount } from "../../account/session";
import { appLocale, getT } from "../../i18n";
import { useAppStore } from "../../store";
import { cn } from "../cn";
import { formatDuration } from "../components";
import { GameCover } from "../GameCover";
import { Button, Modal } from "../primitives";
import { cropStyle, PICTURE_FILL, type PictureCrop } from "./profileArt";

const t = getT("accounts");
const commonT = getT("common");
const myGamesT = getT("myGames");
// The words the importer and History already have for the same things.
const importT = getT("import");
const historyT = getT("history");

/* The window before a library is added to an account
   (docs/account-merge-plan.md, "What the player sees" and "Step 7"; the look
   is variant A of docs/account-merge-premium-mockups.html): on top the
   covers flow into the account's picture, then what the account grows by,
   then the games that bring something, each with a tick. A game the player
   unticks is left out. After the yes the same window shows the upload.
   Its numbers come from the joined library itself (account/addPreview.ts). */

/** The games shown before "Show all". */
const FIRST_GAMES = 6;

/** Whether the player turned animations off. */
export function reducedMotion() {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/** A number that counts to its value: from 0 when the window opens, from the
 *  last one when a tick changes it. At once with animations off. */
export function useCountUp(value: number) {
  const reduce = reducedMotion();
  const [shown, setShown] = useState(reduce ? value : 0);
  const from = useRef(reduce ? value : 0);
  const first = useRef(true);
  useEffect(() => {
    if (reduce) {
      from.current = value;
      setShown(value);
      return;
    }
    const begin = from.current;
    const duration = first.current ? 1100 : 320;
    const delay = first.current ? 250 : 0;
    first.current = false;
    const start = performance.now() + delay;
    let frame = 0;
    const step = (now: number) => {
      const done = Math.min(1, Math.max(0, (now - start) / duration));
      const next = Math.round(begin + (value - begin) * (1 - (1 - done) ** 3));
      from.current = next;
      setShown(next);
      if (done < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [value, reduce]);
  return shown;
}

/** What the window is doing after the yes. */
export type AddWorking = "adding" | "loading";

// ── The picture on top ───────────────────────────────────────────────────

export function Fan({ covers, file }: { covers: string[]; file: boolean }) {
  const turns = ["-10deg", "0deg", "10deg"];
  const tiles: ReactNode[] = covers
    .slice(0, 3)
    .map((cover, index) => (
      <GameCover
        key={cover}
        src={cover}
        alt=""
        className="merge-fan-card"
        style={
          {
            "--turn": turns[index],
            animationDelay: `${index * 60}ms`,
          } as CSSProperties
        }
      />
    ));
  while (tiles.length < 3) {
    tiles.push(
      <span
        key={`empty ${tiles.length}`}
        aria-hidden
        className="merge-fan-card grid place-items-center bg-surface-hover text-text-faint"
        style={{ "--turn": turns[tiles.length] } as CSSProperties}
      >
        <LibraryBig size={18} />
      </span>,
    );
  }
  if (file) {
    tiles.splice(
      1,
      1,
      <span
        key="file"
        aria-hidden
        className="merge-fan-card relative z-[1] grid place-items-center bg-gradient-to-br from-surface-hover to-bg text-accent-ink"
        style={{ "--turn": "0deg" } as CSSProperties}
      >
        <FileText size={24} />
      </span>,
    );
  }
  return <div className="merge-fan flex items-end">{tiles}</div>;
}

/** The name of one side of the picture, and a small line under it. */
export function SideLabel({
  icon,
  title,
  small,
}: {
  icon?: ReactNode;
  title: string;
  small?: string | null;
}) {
  return (
    <span className="grid justify-items-center text-[13.5px] font-semibold leading-snug text-text">
      <span className="flex items-center gap-1.5">
        {icon}
        {title}
      </span>
      <small className="text-xs font-medium text-text-faint">
        {small || "\u00a0"}
      </small>
    </span>
  );
}

/** The account's round picture, or the icon while it has none. */
export function AccountPicture({
  picture,
}: {
  picture: { coverUrl: string; crop: PictureCrop } | null;
}) {
  return (
    <span className="merge-avatar relative grid h-[clamp(64px,9vh,84px)] w-[clamp(64px,9vh,84px)] place-items-center overflow-hidden rounded-full bg-surface-hover text-text-faint shadow-[0_0_0_2px_rgb(var(--color-accent)),0_0_30px_rgb(var(--color-accent)/0.35)]">
      {picture ? (
        <GameCover
          src={picture.coverUrl}
          alt=""
          className={PICTURE_FILL}
          style={cropStyle(picture.crop)}
        />
      ) : (
        <CircleUserRound size={34} aria-hidden />
      )}
    </span>
  );
}

/**
 * The picture on top of the windows that move a library between this PC and
 * the account (docs/account-merge-plan.md, "Step 7" and "Step 8"): this PC
 * (or a file) on the left, the account on the right, a line between them.
 * `back`: the account's library comes to this PC, the line runs the other
 * way and this PC's side fades. `only`: nothing of this PC goes anywhere.
 */
export function JoinPicture({
  wall,
  from,
  to,
  link,
  back = false,
  only = false,
  busy = false,
  onClose,
}: {
  /** Covers for the blurred wall behind. */
  wall: string[];
  from: ReactNode;
  to: ReactNode;
  /** The icon on the line. */
  link: ReactNode;
  back?: boolean;
  only?: boolean;
  busy?: boolean;
  /** Absent while it works: nothing closes it then. */
  onClose?: () => void;
}) {
  return (
    <div
      className={cn(
        "relative h-[clamp(150px,22vh,200px)] overflow-hidden",
        only && "merge-only",
        back && "merge-back",
        busy && "merge-busy",
      )}
    >
      {wall.length > 0 ? (
        <div
          aria-hidden
          className="absolute -inset-8 flex scale-110 gap-1.5 opacity-50 blur-[24px] saturate-[1.35]"
        >
          {wall.map((cover) => (
            <img
              key={cover}
              src={cover}
              alt=""
              data-no-shimmer
              className="h-[120%] min-w-0 flex-1 object-cover"
            />
          ))}
        </div>
      ) : null}
      <div
        aria-hidden
        className="absolute inset-0 bg-[radial-gradient(60%_90%_at_50%_0%,rgb(var(--color-accent)/0.18),transparent_70%),linear-gradient(to_bottom,rgb(var(--color-surface)/0.25),rgb(var(--color-surface)/0.75)_62%,rgb(var(--color-surface)))]"
      />
      <div
        aria-hidden
        className="absolute inset-x-7 top-0 h-px bg-gradient-to-r from-transparent via-accent/80 to-transparent"
      />
      {onClose ? (
        // In the picture, so it scrolls away with it: the bar over the list
        // takes the top edge then (Cancel and Esc still close).
        <button
          type="button"
          aria-label={commonT("Close")}
          title={commonT("Close")}
          onClick={onClose}
          className="absolute right-3.5 top-3.5 z-10 grid h-8 w-8 place-items-center rounded-lg text-text-muted transition hover:bg-white/10 hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
        >
          <X size={17} aria-hidden />
        </button>
      ) : null}
      <div className="absolute inset-0 flex items-center justify-center pt-1.5">
        <div className="merge-from grid w-[200px] justify-items-center gap-2.5">
          {from}
        </div>
        <div className="relative mb-9 grid h-[30px] w-[clamp(120px,18vw,210px)] place-items-center">
          <span
            aria-hidden
            className="merge-flow absolute inset-x-2 top-3.5 h-0.5 rounded"
          />
          <span
            aria-hidden
            className="merge-plus relative grid h-8 w-8 place-items-center rounded-full border border-accent/60 bg-surface text-accent-ink shadow-[0_0_16px_rgb(var(--color-accent)/0.25)]"
          >
            {link}
          </span>
        </div>
        <div className="grid w-[200px] justify-items-center gap-2.5">{to}</div>
      </div>
    </div>
  );
}

function Hero({
  preview,
  covers,
  from,
  fileDate,
  email,
  only,
  working,
  onClose,
}: {
  preview: AddPreview;
  covers: string[];
  from: "pc" | "file";
  fileDate?: string | null;
  email: string;
  only: boolean;
  working: boolean;
  /** Absent while it works: nothing closes it then. */
  onClose?: () => void;
}) {
  const wall = preview.games.flatMap((game) => game.coverUrl || []).slice(0, 9);
  return (
    <JoinPicture
      wall={wall}
      only={only}
      busy={working}
      onClose={onClose}
      link={<Plus size={15} />}
      from={
        <>
          <Fan covers={covers} file={from === "file"} />
          <SideLabel
            icon={
              from === "file" ? (
                <FileText size={14} aria-hidden />
              ) : (
                <Monitor size={14} aria-hidden />
              )
            }
            title={from === "file" ? t("Backup file") : t("This PC")}
            small={fileDate}
          />
        </>
      }
      to={
        <>
          <AccountPicture picture={preview.picture} />
          <SideLabel title={t("Your account")} small={email} />
        </>
      }
    />
  );
}

/** The bar a window shows while it works, in place of its buttons.
 *  `percent` null: how far it is is not known yet; the bar moves. */
export function WindowProgress({
  title,
  detail,
  percent,
}: {
  title: string;
  detail: string;
  percent: number | null;
}) {
  return (
    <div className="grid flex-1 gap-2">
      <div className="flex justify-between gap-3 text-[13.5px]">
        <b className="font-semibold text-text">{title}</b>
        <span className="tabular-nums text-text-muted">{detail}</span>
      </div>
      <div
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent ?? undefined}
        className="h-2 overflow-hidden rounded-full bg-surface-hover"
      >
        <div
          className={cn(
            "h-full rounded-full bg-gradient-to-r from-accent/70 to-accent shadow-[0_0_14px_rgb(var(--color-accent)/0.5)] transition-[width] duration-300",
            percent === null && "merge-indeterminate w-1/3",
          )}
          style={percent === null ? undefined : { width: `${percent}%` }}
        />
      </div>
    </div>
  );
}

// ── What the account grows by ────────────────────────────────────────────

function Delta({
  label,
  value,
  before,
  after,
  format,
  same,
}: {
  label: string;
  /** What it grows by. */
  value: number;
  before: number;
  after: number;
  format: (value: number) => string;
  /** "Use only the account's library": nothing changes. */
  same: boolean;
}) {
  const counted = useCountUp(same ? 0 : value);
  return (
    <div className="grid justify-items-center gap-0.5 px-2 text-center [&+&]:border-l [&+&]:border-border/70">
      <span className="text-[13px] font-semibold text-text-muted">{label}</span>
      {same ? (
        <b className="text-[clamp(26px,3.2vh,36px)] font-bold leading-tight tracking-tight tabular-nums text-text">
          {format(before)}
        </b>
      ) : (
        <b className="text-[clamp(26px,3.2vh,36px)] font-bold leading-tight tracking-tight tabular-nums text-accent-ink [text-shadow:0_0_24px_rgb(var(--color-accent)/0.25)]">
          {t("+{{value}}", { value: format(counted) })}
        </b>
      )}
      <span className="text-[13px] tabular-nums text-text-faint">
        {same ? t("stays as it is") : `${format(before)} → ${format(after)}`}
      </span>
    </div>
  );
}

/** What else comes along: nothing of it changes the numbers above. */
function AlsoAdded({
  also,
  leftOut,
}: {
  also: AddPreview["also"];
  leftOut: ReadonlySet<string>;
}) {
  const names = (list: string[]) =>
    new Intl.ListFormat(appLocale()).format(list);
  const kept = (keys: string[]) =>
    keys.filter((key) => !leftOut.has(key)).length;
  const { lists, shelves } = also;
  const decided = kept(also.decided);
  const details = kept(also.details);
  const lines = [
    lists.length
      ? t("{{count, number}} tier lists: {{names}}", {
          count: lists.length,
          names: names(lists),
        })
      : null,
    shelves.length
      ? t("{{count, number}} empty shelves: {{names}}", {
          count: shelves.length,
          names: names(shelves),
        })
      : null,
    decided
      ? t("Ratings, status or favorites for {{count, number}} games", {
          count: decided,
        })
      : null,
    details
      ? t("Playthroughs, counters or covers for {{count, number}} games", {
          count: details,
        })
      : null,
  ].filter((line) => line !== null);
  if (!lines.length) return null;
  return (
    <section className="mx-8 mb-5 rounded-2xl px-5 py-3 ring-1 ring-inset ring-border/70">
      <h3 className="text-sm font-semibold text-text">{t("Also added")}</h3>
      {lines.map((line) => (
        <p
          key={line}
          className="mt-1 line-clamp-2 text-[13.5px] text-text-muted [overflow-wrap:anywhere]"
          title={line}
        >
          {line}
        </p>
      ))}
    </section>
  );
}

// ── The games ────────────────────────────────────────────────────────────

function Cover({
  name,
  coverUrl,
  dim,
}: {
  name: string;
  coverUrl: string;
  dim?: boolean;
}) {
  return (
    <span
      className={cn(
        "relative h-[72px] w-[54px] shrink-0 overflow-hidden rounded-[7px] shadow-[0_6px_14px_rgb(0_0_0/0.45),0_0_0_1px_rgb(255_255_255/0.07)] transition-[opacity,filter] duration-200",
        dim && "opacity-35 grayscale",
      )}
    >
      {coverUrl ? (
        <GameCover
          src={coverUrl}
          alt=""
          className="h-full w-full object-cover"
        />
      ) : (
        <span
          aria-hidden
          className="grid h-full w-full place-items-center bg-surface-hover text-sm font-bold text-text-muted"
        >
          {name.slice(0, 1).toUpperCase()}
        </span>
      )}
    </span>
  );
}

function Tag({
  tone,
  children,
}: {
  tone: "new" | "back" | "gone";
  children: ReactNode;
}) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1 rounded-full px-2 text-[11.5px] font-semibold leading-[19px]",
        tone === "new" &&
          "bg-accent-tint text-accent-ink ring-1 ring-inset ring-accent/25",
        tone === "back" &&
          "text-text ring-1 ring-inset ring-border [&>svg]:text-success",
        tone === "gone" && "bg-surface-hover text-text-muted",
      )}
    >
      {children}
    </span>
  );
}

function GameRow({
  game,
  ticked,
  most,
  locked,
  onToggle,
  index,
}: {
  game: AddPreviewGame;
  ticked: boolean;
  /** The hours of the game that adds most: its bar is full. */
  most: number;
  locked: boolean;
  onToggle: () => void;
  index: number;
}) {
  const showDays = useAppStore((state) => state.settings.showDurationDays);
  // Time of the added sessions the game's hours hold already: a launcher
  // counted it.
  const held = game.sessionSeconds - game.addedSeconds;
  return (
    <li
      onClick={locked ? undefined : onToggle}
      style={{ animationDelay: `${200 + Math.min(index, FIRST_GAMES) * 40}ms` }}
      className={cn(
        "merge-row flex items-center gap-3.5 rounded-xl px-3 py-2.5 transition-colors",
        !locked && "cursor-pointer select-none hover:bg-white/[0.035]",
      )}
    >
      <button
        type="button"
        role="checkbox"
        aria-checked={ticked}
        aria-label={t("Use {{name}}", { name: game.name })}
        disabled={locked}
        onClick={(event) => {
          event.stopPropagation();
          onToggle();
        }}
        className={cn(
          "grid h-5 w-5 shrink-0 place-items-center rounded-md transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 disabled:opacity-45",
          ticked
            ? "bg-accent text-accent-fg"
            : "text-transparent shadow-[inset_0_0_0_1.5px_rgb(var(--color-text-faint))]",
        )}
      >
        <Check size={13} strokeWidth={3} aria-hidden />
      </button>
      <Cover name={game.name} coverUrl={game.coverUrl} dim={!ticked} />
      <div className="grid min-w-0 flex-1 gap-0.5">
        <div className="flex min-w-0 items-center gap-2">
          <b
            className={cn(
              "truncate text-[15px] font-semibold transition-colors",
              ticked ? "text-text" : "text-text-muted",
            )}
          >
            {game.name}
          </b>
          {game.isNew ? <Tag tone="new">{myGamesT("New")}</Tag> : null}
          {game.cameBack > 0 ? (
            <Tag tone="back">
              <RotateCcw size={11} aria-hidden />
              {t("Was deleted, comes back")}
            </Tag>
          ) : null}
        </div>
        <div
          className={cn(
            "flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[13px] text-text-muted",
            !ticked && "opacity-60",
          )}
        >
          {game.sessions > 0 ? (
            <span>
              {t("{{count, number}} sessions", { count: game.sessions })}
            </span>
          ) : null}
          {game.sessions > 0 && held >= 60 ? (
            <>
              <i
                aria-hidden
                className="h-[3px] w-[3px] rounded-full bg-text-faint"
              />
              <span>
                {t("{{time}} is already counted in this game's playtime", {
                  time: formatDuration(held, showDays),
                })}
              </span>
            </>
          ) : null}
          {game.shelves.map((shelf) => (
            <span
              key={shelf}
              className="inline-flex items-center gap-1 rounded-full bg-white/5 px-[7px] text-xs leading-[19px]"
            >
              <LibraryBig size={11} aria-hidden />
              {shelf}
            </span>
          ))}
        </div>
        {game.note ? (
          <div
            className={cn(
              "flex min-w-0 items-center gap-1.5 text-[13px] italic text-text-faint",
              !ticked && "opacity-60",
            )}
          >
            <NotebookPen size={12} aria-hidden className="shrink-0" />
            <span className="truncate">{game.note}</span>
          </div>
        ) : null}
      </div>
      <div className="grid w-[120px] shrink-0 justify-items-end gap-1.5">
        {ticked ? (
          <>
            <b
              className={cn(
                "whitespace-nowrap text-base tabular-nums",
                game.addedSeconds > 0
                  ? "font-semibold text-text"
                  : "font-medium text-text-faint",
              )}
            >
              {t("+{{time}}", {
                time: formatDuration(Math.max(0, game.addedSeconds), showDays),
              })}
            </b>
            {game.addedSeconds > 0 ? (
              <span className="h-1 w-24 overflow-hidden rounded bg-surface-hover">
                <i
                  className="merge-bar block h-full rounded bg-gradient-to-r from-accent/55 to-accent"
                  style={{
                    width: `${Math.max(5, (game.addedSeconds / Math.max(1, most)) * 100)}%`,
                  }}
                />
              </span>
            ) : null}
          </>
        ) : (
          <span className="text-[13px] font-medium text-text-faint">
            {t("Skipped")}
          </span>
        )}
      </div>
    </li>
  );
}

function NotAddedRow({ game }: { game: AddPreview["notAdded"][number] }) {
  return (
    <li className="flex items-center gap-3.5 rounded-xl px-3 py-2.5">
      <span aria-hidden className="h-5 w-5 shrink-0" />
      <Cover name={game.name} coverUrl={game.coverUrl} dim />
      <div className="grid min-w-0 flex-1 gap-0.5">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <b className="truncate text-[15px] font-semibold text-text-muted">
            {game.name}
          </b>
          <Tag tone="gone">
            <Trash2 size={11} aria-hidden />
            {t("Deleted in your account, stays deleted")}
          </Tag>
        </div>
        <div className="text-[13px] text-text-muted">
          {t("{{count, number}} sessions", { count: game.sessions })}
        </div>
      </div>
      <span className="w-[120px] shrink-0 text-right text-[13px] text-text-faint">
        {t("Not added")}
      </span>
    </li>
  );
}

// ── The window ───────────────────────────────────────────────────────────

/**
 * Sign-in (`from` "pc"): `onReplace` is the second answer, "Use only the
 * account's library", a button of its own that first shows what it means.
 * Import data (`from` "file"): one yes.
 *
 * `working`: after the yes. The same window shows the upload; nothing can be
 * changed or closed. `onAdd` gets the row keys of the games left out.
 */
export function AddLibraryWindow({
  labelId,
  preview,
  from,
  fileDate,
  email,
  title,
  lead,
  cancelLabel,
  addLabel,
  onCancel,
  onAdd,
  onReplace,
  working = null,
  closeOnBackdrop,
}: {
  labelId: string;
  preview: AddPreview;
  from: "pc" | "file";
  /** When the backup file was saved, as the player reads it. */
  fileDate?: string | null;
  /** The account's address, under its picture. */
  email: string;
  title: string;
  lead: string;
  cancelLabel: string;
  addLabel: string;
  onCancel: () => void;
  onAdd: (leaveOut: string[]) => void;
  onReplace?: () => void;
  working?: AddWorking | null;
  closeOnBackdrop?: boolean;
}) {
  const showDays = useAppStore((state) => state.settings.showDurationDays);
  const upload = useAccount((state) => state.upload);
  const [leftOut, setLeftOut] = useState<ReadonlySet<string>>(() => new Set());
  const [only, setOnly] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [query, setQuery] = useState("");
  const locked = working !== null;

  const games = preview.games;
  const ticked =
    games.length - games.filter((game) => leftOut.has(game.key)).length;
  const numbers = useMemo(
    () => numbersWithout(preview, leftOut),
    [preview, leftOut],
  );
  const { before } = preview;
  const most = Math.max(0, ...games.map((game) => game.addedSeconds));
  const covers = games
    .filter((game) => game.coverUrl && !leftOut.has(game.key))
    .map((game) => game.coverUrl);
  const count = (value: number) => value.toLocaleString(appLocale());
  const time = (value: number) => formatDuration(value, showDays);

  const needle = query.trim().toLocaleLowerCase(appLocale());
  const matches = (name: string) =>
    needle === "" || name.toLocaleLowerCase(appLocale()).includes(needle);
  // A short list shows everything, the games deleted in the account too.
  const all = expanded || needle !== "" || games.length <= FIRST_GAMES;
  const shownGames = games.filter(
    (game, index) => matches(game.name) && (all || index < FIRST_GAMES),
  );
  const shownGone = all
    ? preview.notAdded.filter((game) => matches(game.name))
    : [];

  const toggle = (key: string) =>
    setLeftOut((now) => {
      const next = new Set(now);
      if (!next.delete(key)) next.add(key);
      return next;
    });

  const close = locked ? () => {} : onCancel;

  const leftOutCount = games.length - ticked;
  const notice =
    locked || only || leftOutCount === 0 ? null : ticked === 0 ? (
      <>
        <b className="font-semibold text-text">{t("No games selected.")}</b>{" "}
        {from === "pc"
          ? t(
              "Select at least one game to add, or use only your account's library.",
            )
          : t("Select at least one game to add.")}
      </>
    ) : (
      <>
        <b className="font-semibold text-text">
          {t("{{count, number}} games skipped.", { count: leftOutCount })}
        </b>{" "}
        {from === "pc"
          ? t(
              "Unselected games won't be added to your account. They stay safely in the backup file.",
            )
          : t("Unselected games won't be added. Your backup file stays untouched.")}
      </>
    );

  const percent =
    working === "adding" && upload && upload.total > 0
      ? Math.round((upload.done / upload.total) * 100)
      : null;

  const footer = (
    <div className="-mx-5 -my-4 sm:-mx-6">
      {notice ? (
        <p className="merge-notice flex items-start gap-2.5 border-b border-accent/20 bg-accent/[0.07] px-6 py-2.5 text-[13.5px] leading-normal text-text-muted">
          <Info
            size={16}
            aria-hidden
            className="mt-0.5 shrink-0 text-accent-ink"
          />
          <span>{notice}</span>
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-2 px-6 py-4">
        {working ? (
          <WindowProgress
            title={
              working === "loading"
                ? t("Loading your account's library")
                : from === "pc"
                  ? t("Adding your library to your account")
                  : t("Adding the backup to your library")
            }
            detail={
              working === "loading"
                ? t("PlayCounter will restart in a moment.")
                : upload
                  ? t("Synced {{done}} of {{total}} items", {
                      done: count(upload.done),
                      total: count(upload.total),
                    })
                  : t("Getting your library ready…")
            }
            percent={percent}
          />
        ) : only ? (
          <>
            <Button
              variant="ghost"
              icon={ArrowLeft}
              onClick={() => setOnly(false)}
            >
              {t("Back")}
            </Button>
            <span className="flex-1" />
            <Button variant="ghost" onClick={onCancel}>
              {cancelLabel}
            </Button>
            <Button
              variant="primary"
              data-autofocus
              className="merge-glow"
              onClick={() => onReplace?.()}
            >
              {t("Use the account's library")}
            </Button>
          </>
        ) : (
          <>
            {onReplace ? (
              <Button
                variant="ghost"
                icon={Layers}
                onClick={() => setOnly(true)}
              >
                {t("Use only the account's library")}
              </Button>
            ) : null}
            <span className="flex-1" />
            <Button variant="ghost" onClick={onCancel}>
              {cancelLabel}
            </Button>
            <Button
              variant="primary"
              icon={Check}
              data-autofocus
              data-controller-ignore=""
              disabled={ticked === 0 && games.length > 0}
              className="merge-glow"
              onClick={() =>
                onAdd(
                  games.flatMap((game) =>
                    leftOut.has(game.key) ? [game.key] : [],
                  ),
                )
              }
            >
              {addLabel}
            </Button>
          </>
        )}
      </div>
    </div>
  );

  return (
    <Modal
      size="xl"
      labelId={labelId}
      title={title}
      header={<span hidden />}
      onClose={close}
      closeOnBackdrop={closeOnBackdrop}
      bodyClassName="p-0 sm:p-0"
      className="rounded-[20px]"
      footer={footer}
    >
      <Hero
        preview={preview}
        covers={covers}
        from={from}
        fileDate={fileDate}
        email={email}
        only={only}
        working={locked}
        onClose={locked ? undefined : onCancel}
      />
      <div className="px-10 text-center">
        <h2
          id={labelId}
          className="text-2xl font-bold tracking-tight text-text"
        >
          {only ? t("Use the account's library on this PC") : title}
        </h2>
        <p className="mx-auto mt-1 max-w-[560px] text-[15px] text-text-muted">
          {only
            ? t(
                "Nothing is added to your account. This PC's library is saved to a backup file, and this PC shows your account's library.",
              )
            : lead}
        </p>
      </div>

      <div className="mx-8 my-5 grid grid-cols-3 rounded-2xl bg-gradient-to-b from-white/[0.035] to-white/[0.01] py-4 ring-1 ring-inset ring-border/70">
        <Delta
          label={t("Games")}
          value={numbers.games - before.games}
          before={before.games}
          after={numbers.games}
          format={count}
          same={only}
        />
        <Delta
          label={t("Playtime")}
          value={numbers.playtimeSeconds - before.playtimeSeconds}
          before={before.playtimeSeconds}
          after={numbers.playtimeSeconds}
          format={time}
          same={only}
        />
        <Delta
          label={commonT("Sessions")}
          value={numbers.sessions - before.sessions}
          before={before.sessions}
          after={numbers.sessions}
          format={count}
          same={only}
        />
      </div>

      {only ? null : <AlsoAdded also={preview.also} leftOut={leftOut} />}

      {only || games.length + preview.notAdded.length === 0 ? null : (
        <>
          <div className="sticky top-0 z-[5] flex items-center gap-3 border-b border-transparent bg-surface/90 px-8 py-2.5 backdrop-blur-md">
            <h3 className="text-sm font-semibold text-text">
              {from === "pc" ? t("From this PC") : t("From this file")}
            </h3>
            <span className="text-[13px] tabular-nums text-text-muted">
              {ticked === games.length
                ? t("All {{count, number}} games selected", {
                    count: games.length,
                  })
                : ticked === 0
                  ? t("No games selected")
                  : t("{{ticked}} of {{count, number}} games selected", {
                      ticked: count(ticked),
                      count: games.length,
                    })}
            </span>
            <span className="flex-1" />
            {games.length > FIRST_GAMES ? (
              <label className="flex h-[34px] w-52 items-center gap-2 rounded-[9px] bg-bg/60 px-2.5 text-text-faint ring-1 ring-inset ring-border transition focus-within:ring-accent/60">
                <Search size={15} aria-hidden />
                <input
                  type="search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder={importT("Search games")}
                  aria-label={importT("Search games")}
                  disabled={locked}
                  className="min-w-0 flex-1 bg-transparent text-[13.5px] text-text outline-none placeholder:text-text-faint"
                />
              </label>
            ) : null}
            <button
              type="button"
              disabled={locked || ticked === games.length}
              onClick={() => setLeftOut(new Set())}
              className="rounded-md px-2 py-1.5 text-[13px] font-medium text-text-muted transition hover:bg-surface-hover hover:text-text disabled:opacity-35 disabled:hover:bg-transparent"
            >
              {importT("Select all")}
            </button>
            <button
              type="button"
              disabled={locked || ticked === 0}
              onClick={() => setLeftOut(new Set(games.map((game) => game.key)))}
              className="rounded-md px-2 py-1.5 text-[13px] font-medium text-text-muted transition hover:bg-surface-hover hover:text-text disabled:opacity-35 disabled:hover:bg-transparent"
            >
              {importT("Select none")}
            </button>
          </div>

          <ul className="mx-5 mt-1">
            {shownGames.map((game, index) => (
              <GameRow
                key={game.key}
                game={game}
                ticked={!leftOut.has(game.key)}
                most={most}
                locked={locked}
                onToggle={() => toggle(game.key)}
                index={index}
              />
            ))}
            {shownGone.map((game) => (
              <NotAddedRow key={`gone ${game.key}`} game={game} />
            ))}
          </ul>
          {needle !== "" && shownGames.length + shownGone.length === 0 ? (
            <p className="mx-8 mt-4 text-center text-text-faint">
              {importT("No game matches “{{search}}”.", {
                search: query.trim(),
              })}
            </p>
          ) : null}
          {needle === "" && games.length > FIRST_GAMES ? (
            <button
              type="button"
              onClick={() => setExpanded((now) => !now)}
              className="mx-8 mt-2 flex w-[calc(100%-4rem)] items-center justify-center gap-1.5 rounded-xl border border-dashed border-border py-2.5 text-sm font-medium text-text-muted transition hover:bg-white/[0.03] hover:text-text"
            >
              {expanded ? (
                <>
                  {historyT("Show fewer")}
                  <ChevronUp size={16} aria-hidden />
                </>
              ) : (
                <>
                  {t("Show all {{count, number}} games", {
                    count: games.length,
                  })}
                  <ChevronDown size={16} aria-hidden />
                </>
              )}
            </button>
          ) : null}
        </>
      )}

      {only ? null : (
        <p className="mx-8 mb-5 mt-4 flex items-center gap-2 text-[12.5px] text-text-faint">
          <ShieldCheck size={14} aria-hidden className="text-success/80" />
          {from === "pc"
            ? t("This PC's library is saved to a backup file first.")
            : t("Your library is saved to a backup file first.")}
        </p>
      )}
    </Modal>
  );
}
