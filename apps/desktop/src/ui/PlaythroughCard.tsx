import { useLayoutEffect, useRef, useState } from "react";
import {
  gameStatusLabel,
  type PlaythroughCompletion,
} from "@playcounter/core/personalLibrary";
import {
  ArrowRight,
  Flag,
  Pencil,
  RotateCcw,
  Trash2,
} from "lucide-react";
import { formatNumericDate, getT } from "../i18n";
import { ArtImage } from "./ArtImage";
import { useLibraryPractice } from "./PersonalLibraryContext";
import { Button, ContextMenu, ContextMenuItem } from "./primitives";
import {
  entrySeconds,
  journalDuration,
  type RunId,
  type TimelineRun,
} from "./journalTimeline";

const t = getT("dialogs");
const gamesT = getT("games");

function canEditRun(_run: TimelineRun) {
  return true;
}

/** Filled status glyph for finished playthroughs: solid flag cloth for
 *  "finished", solid trophy cup with open handles for "100% completed". */
export function FinishedStatusIcon({
  completion,
  size = 13,
  className,
}: {
  completion: PlaythroughCompletion;
  size?: number;
  className?: string;
}) {
  if (completion === "completed") {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        className={className}
      >
        <path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6" />
        <path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18" />
        <path d="M18 2H6v7a6 6 0 0 0 12 0V2Z" fill="currentColor" />
        <path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22h10c0-1.76-.85-3.25-2.03-3.79-.5-.23-.97-.66-.97-1.21v-2.34" fill="currentColor" />
        <path d="M4 22h16" />
      </svg>
    );
  }
  return (
    <Flag
      size={size}
      fill="currentColor"
      aria-hidden="true"
      className={className}
    />
  );
}

export function JournalBackdrop({ src }: { src: string }) {
  return (
    <div
      className="pointer-events-none absolute inset-0 -z-10"
      aria-hidden="true"
    >
      <ArtImage
        key={src}
        src={src}
        alt=""
        className="absolute inset-y-0 right-0 h-full w-[78%] object-cover object-[right_40%]"
      />
      <div className="journal-shade absolute inset-0" />
    </div>
  );
}

export function PlaythroughTabs({
  runs,
  viewed,
  active,
  showDays = false,
  onSelect,
  onActivate,
  onContextAction,
}: {
  runs: TimelineRun[];
  viewed: RunId;
  active: RunId;
  showDays?: boolean;
  onSelect: (id: RunId) => void;
  onActivate?: (run: TimelineRun) => void;
  onContextAction?: (id: RunId, action: "rename" | "delete") => void;
}) {
  const practice = useLibraryPractice();
  const list = useRef<HTMLDivElement>(null);
  const [pillMenu, setPillMenu] = useState<{
    run: TimelineRun;
    position: { x: number; y: number };
  } | null>(null);
  useLayoutEffect(() => {
    const row = list.current;
    if (row && row.scrollWidth > row.clientWidth)
      row
        .querySelector('[aria-selected="true"]')
        ?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [viewed, runs.length]);
  return (
    <>
      <div
        role="tablist"
        aria-label={t("Playthroughs")}
        ref={list}
        className="journal-tabs flex min-w-0 flex-1 flex-wrap items-center gap-2"
        onKeyDown={(e) => {
          const index = runs.findIndex((r) => r.id === viewed);
          const count = runs.length;
          let next: number;
          switch (e.key) {
            case "ArrowRight":
              next = (index + 1) % count;
              break;
            case "ArrowLeft":
              next = (index + count - 1) % count;
              break;
            case "Home":
              next = 0;
              break;
            case "End":
              next = count - 1;
              break;
            default:
              return;
          }
          e.preventDefault();
          e.stopPropagation();
          (e.currentTarget.children[next] as HTMLButtonElement).focus();
          onSelect(runs[next].id);
        }}
      >
        {runs.map((run) => {
          const selected = run.id === viewed;
          const status = run.completedAt
            ? gameStatusLabel(run.completion)
            : run.id === active
              ? t("For new sessions")
              : undefined;
          const duration =
            run.seconds > 0 ? journalDuration(run.seconds, showDays) : undefined;
          const titleParts = [run.name, status, duration].filter(Boolean);
          return (
            <button
              type="button"
              role="tab"
              key={run.id ?? "default"}
              id={selected ? "journal-selected-tab" : undefined}
              aria-controls="journal-playthrough"
              aria-selected={selected}
              aria-description={status}
              title={titleParts.join(" · ")}
              tabIndex={selected ? 0 : -1}
              onClick={() => onSelect(run.id)}
              onDoubleClick={() => {
                if (onActivate && (run.id !== active || run.completedAt)) {
                  onActivate(run);
                }
              }}
              onContextMenu={(event) => {
                if (!onContextAction || !canEditRun(run)) return;
                event.preventDefault();
                setPillMenu({
                  run,
                  position: { x: event.clientX, y: event.clientY },
                });
              }}
              className="journal-tab relative inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-full border border-border bg-bg px-3.5 py-1.5 text-[13px] font-semibold text-text-muted transition hover:border-accent/40 hover:bg-surface-hover hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
            >
              {run.completedAt ? (
                <FinishedStatusIcon
                  completion={run.completion}
                  size={13}
                  className="shrink-0 text-accent-ink"
                />
              ) : run.id === active ? (
                <span
                  className="h-[7px] w-[7px] shrink-0 rounded-full bg-success"
                  aria-hidden="true"
                />
              ) : null}
              <span className="truncate">{run.name}</span>
              {duration ? (
                <span
                  aria-hidden="true"
                  data-duration={duration}
                  className="journal-tab-duration shrink-0 font-mono text-[11px] font-medium tabular-nums before:content-[attr(data-duration)]"
                />
              ) : null}
            </button>
          );
        })}
      </div>
      {pillMenu ? (
        <ContextMenu
          open
          position={pillMenu.position}
          dataTour={practice ? "demo-library-menu" : undefined}
          onClose={() => setPillMenu(null)}
        >
          {onActivate &&
          (pillMenu.run.id !== active || pillMenu.run.completedAt) ? (
            <ContextMenuItem
              icon={pillMenu.run.completedAt ? RotateCcw : ArrowRight}
              onClick={() => {
                const targetRun = pillMenu.run;
                setPillMenu(null);
                onActivate(targetRun);
              }}
            >
              {pillMenu.run.completedAt
                ? pillMenu.run.id === active
                  ? t("Undo completion")
                  : t("Resume playthrough")
                : t("Use for new sessions")}
            </ContextMenuItem>
          ) : null}
          <ContextMenuItem
            icon={Pencil}
            onClick={() => {
              const targetId = pillMenu.run.id;
              setPillMenu(null);
              onContextAction?.(targetId, "rename");
            }}
          >
            {t("Edit playthrough")}
          </ContextMenuItem>
          {pillMenu.run.id !== null ? (
            <ContextMenuItem
              icon={Trash2}
              danger
              onClick={() => {
                const targetId = pillMenu.run.id;
                setPillMenu(null);
                onContextAction?.(targetId, "delete");
              }}
            >
              {gamesT("Delete")}
            </ContextMenuItem>
          ) : null}
        </ContextMenu>
      ) : null}
    </>
  );
}

export function PlaythroughCard({
  run,
  active,
  artwork,
  now,
  showDays,
  onResume,
  onAction,
}: {
  run: TimelineRun;
  active: boolean;
  artwork?: string | null;
  now: number;
  showDays: boolean;
  onResume: () => void;
  onAction: (action: "rename" | "finish" | "delete") => void;
}) {
  const practice = useLibraryPractice();
  const finished = run.completedAt;
  const canFinish =
    !finished &&
    (run.id !== null || run.sessions.length > 0 || run.archived > 0) &&
    !run.sessions.some((s) => "checkpointedAt" in s);
  const canEdit = canEditRun(run);
  const first = run.sessions.at(-1);
  const last = run.sessions[0];
  const start = first && formatNumericDate(first.startedAt);
  const end = last && formatNumericDate(last.startedAt);
  const lastNote = finished && run.sessions.find((s) => s.note)?.note;
  const longest =
    finished && !lastNote
      ? run.sessions.reduce((n, s) => Math.max(n, entrySeconds(s, now)), 0)
      : 0;
  return (
    <div
      className="journal-card relative isolate mb-4 overflow-hidden rounded-xl border border-border p-5"
      data-tour={practice ? "demo-playthrough-actions" : undefined}
    >
      {artwork && <JournalBackdrop src={artwork} />}
      <div className="journal-card-copy">
        {(finished || active) && (
          <div className="mb-1.5 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[.12em] text-accent-ink">
            {finished ? (
              <>
                <FinishedStatusIcon completion={run.completion} size={14} />
                {gameStatusLabel(run.completion)} ·{" "}
                {formatNumericDate(finished)}
              </>
            ) : (
              <>
                <span
                  className="h-[7px] w-[7px] shrink-0 rounded-full bg-success"
                  aria-hidden="true"
                />
                {t("For new sessions")}
              </>
            )}
          </div>
        )}
        {canEdit ? (
          <button
            type="button"
            title={t("Edit playthrough")}
            onClick={() => onAction("rename")}
            className="group inline-flex max-w-full items-center gap-2 rounded-md text-left text-text transition hover:text-accent-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <h3 className="min-w-0 break-words text-2xl font-[650] tracking-tight text-current">
              {run.name}
            </h3>
            <Pencil
              size={14}
              aria-hidden="true"
              className="shrink-0 text-text-muted transition group-hover:text-accent-ink"
            />
          </button>
        ) : (
          <h3 className="break-words text-2xl font-[650] tracking-tight text-text">
            {run.name}
          </h3>
        )}
        <div className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1 text-[13px] text-text/80">
          <strong className="text-[15px] font-semibold tabular-nums text-text">
            {journalDuration(run.seconds, showDays)}
          </strong>
          <span>{t("{{count}} sessions", { count: run.sessions.length })}</span>
          {start && (
            <span className="border-l border-text/20 pl-3">
              {start}
              {end && end !== start ? ` – ${end}` : ""}
            </span>
          )}
        </div>
        {(lastNote || longest > 0) && (
          <p className="mt-3 line-clamp-3 whitespace-pre-wrap break-words border-l-2 border-accent/70 pl-3">
            {lastNote ||
              t("Longest session · {{duration}}", {
                duration: journalDuration(longest, showDays),
              })}
          </p>
        )}
      </div>
      {(!active || finished || canFinish) && (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          {(!active || finished) && (
            <Button
              icon={finished ? RotateCcw : ArrowRight}
              className="border-text/15 bg-surface/80 text-[13px]"
              data-tour={
                practice && run.id === null
                  ? "demo-playthrough-active"
                  : undefined
              }
              onClick={onResume}
            >
              {finished
                ? active
                  ? t("Undo completion")
                  : t("Resume playthrough")
                : t("Use for new sessions")}
            </Button>
          )}
          {canFinish && (
            <Button
              variant={active ? "secondary" : "ghost"}
              icon={Flag}
              className={
                active
                  ? "border-text/15 bg-surface/80 text-[13px]"
                  : "text-[13px] text-text/85"
              }
              data-tour={practice ? "demo-playthrough-finish" : undefined}
              onClick={() => onAction("finish")}
            >
              {t("Mark finished")}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
