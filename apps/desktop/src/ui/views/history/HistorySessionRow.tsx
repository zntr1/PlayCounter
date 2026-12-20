import type { GameSource, Session } from "@playcounter/shared";
import clsx from "clsx";
import {
  ArrowLeft,
  Filter,
  Info,
  Merge,
  Monitor,
  MoreHorizontal,
  Pencil,
  Plus,
  RotateCcw,
  Scissors,
  Smartphone,
  Sparkles,
  Timer,
  StickyNote,
  NotebookPen,
  BookOpen,
  Trash2,
  Trophy,
} from "lucide-react";
import { memo, useEffect, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { useShallow } from "zustand/react/shallow";
import {
  getSessionGameKey,
  type SessionMarker,
} from "@playcounter/core/historyStats";
import { pcLabel } from "@playcounter/core/pcNames";
import { emulatorSessionProvenance } from "@playcounter/core/emulators/provenance";
import { usePickedCovers } from "../../../pickedCovers";
import { GameCover } from "../../GameCover";
import {
  SessionPlaythroughChoices,
  SessionPlaythroughPicker,
} from "../games/GamePlaythroughsTab";
import { SessionNote } from "../../SessionNote";
import { SessionScreenshots } from "../../SessionScreenshots";
import { SessionCountChips } from "../../counters/SessionCountChips";
import {
  useLibraryPractice,
  usePersonalLibraryApi,
} from "../../PersonalLibraryContext";
import { useAppStore, type GameIdentityResolver } from "../../../store";
import {
  CommunityApprovalBadge,
  EmulatorBadge,
  SourceBadge,
  formatDuration,
} from "../../components";
import {
  ContextMenu,
  ContextMenuHeading,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSubmenu,
  IconButton,
  useContextMenu,
} from "../../primitives";
import { appLocale, formatNumericDate, getT } from "../../../i18n";

const t = getT("history");
const tc = getT("common");
const myGamesT = getT("myGames");

const holdDurationMs = 750;
const holdRadius = 20;

export type HistoryRowMetadata = {
  gameName: string;
  coverUrl: string;
  source: GameSource | null;
  communitySuggestionId?: number;
  communitySuggestionVerified?: boolean;
};

function formatSessionDate(startedAt: string) {
  return formatNumericDate(startedAt);
}

function formatTimeRange(startedAt: string, endedAt: string | null) {
  const start = new Date(startedAt);
  const startTime = start.toLocaleTimeString(appLocale(), {
    hour: "2-digit",
    minute: "2-digit",
  });
  if (!endedAt) return startTime;
  const end = new Date(endedAt);
  const endTime = end.toLocaleTimeString(appLocale(), {
    hour: "2-digit",
    minute: "2-digit",
  });
  return start.toDateString() === end.toDateString()
    ? `${startTime} – ${endTime}`
    : t("{{startTime}} – {{endTime}} next day", { startTime, endTime });
}

/* One session in the journal. The day column next to it carries the date, so
   the row only says when it ran and how long, with a bar against the longest
   session in view so a marathon reads at a glance. Markers call out the
   sessions worth noticing: firsts, records and comebacks. */
export const HistorySessionRow = memo(function HistorySessionRow({
  session,
  metadata,
  marker,
  showPc = false,
  maxSeconds = 0,
  showDate = false,
  resolveIgdbId,
  selectedGameKey,
  onFilterGame,
  onClearGameFilter,
  onRequestDelete,
  onRequestEdit,
  onRequestSplit,
  onRequestCombine,
  canCombine = false,
}: {
  session: Session;
  metadata?: HistoryRowMetadata;
  marker?: SessionMarker;
  /** Show default computer names too when another PC appears in History. */
  showPc?: boolean;
  /** Longest session in view; the row's bar is relative to it. */
  maxSeconds?: number;
  showDate?: boolean;
  resolveIgdbId: GameIdentityResolver;
  selectedGameKey: string | null;
  onFilterGame: (key: string, name: string) => void;
  onClearGameFilter: () => void;
  onRequestDelete: (session: Session) => void;
  onRequestEdit?: (session: Session, counterId?: string) => void;
  onRequestSplit?: (session: Session) => void;
  onRequestCombine?: (session: Session) => void;
  /** The game has a session right before or after this one. */
  canCombine?: boolean;
}) {
  const contextMenu = useContextMenu();
  const libraryApi = usePersonalLibraryApi();
  const practice = useLibraryPractice();
  // What a guide rings on its sample history.
  const guideName = (name: string) => (practice ? name : undefined);
  const rowRef = useRef<HTMLElement>(null);
  const holdRef = useRef<{
    pointerId: number;
    timer: ReturnType<typeof setTimeout>;
  } | null>(null);
  const [holdPosition, setHoldPosition] = useState<{
    x: number;
    y: number;
  } | null>(null);
  const [editingNote, setEditingNote] = useState(false);
  const noteLabel = session.note
    ? t("Edit session note")
    : t("Add session note");
  const showDurationDays = useAppStore(
    (state) => state.settings.showDurationDays,
  );
  const provenance = useAppStore(
    useShallow((state) =>
      emulatorSessionProvenance(
        session,
        session.emulator
          ? state.emulatorMappings.get(session.emulator.contentKey)
          : undefined,
      ),
    ),
  );
  const source = session.emulator
    ? provenance.source
    : (session.source ?? metadata?.source);
  const gameName =
    session.gameName ??
    metadata?.gameName ??
    session.exeName.replace(/\.exe$/i, "");
  const detailsLabel = myGamesT("Open details for {{name}}", {
    name: gameName,
  });
  const pickedCovers = usePickedCovers();
  const gameKey = getSessionGameKey(session, resolveIgdbId);
  const coverUrl =
    pickedCovers[gameKey] ?? session.coverUrl ?? metadata?.coverUrl;
  const isActiveGameFilter = selectedGameKey === gameKey;
  const seconds = session.durationSeconds ?? 0;
  const phone = session.origin === "iphone";
  const deviceName = useAppStore((state) => {
    if (!session.pc) return null;
    const name = pcLabel(session.pc, state.pcNames);
    return phone || showPc || name !== session.pc ? name : null;
  });
  const deviceTitle = deviceName
    ? deviceName === session.pc
      ? t("Played on {{name}}", { name: deviceName })
      : t("Played on {{name}} ({{computer}})", {
          name: deviceName,
          computer: session.pc,
        })
    : undefined;
  const barWidth = `${Math.max(1.5, Math.min(100, (seconds / Math.max(1, maxSeconds, seconds)) * 100))}%`;

  function requestDelete() {
    contextMenu.close();
    onRequestDelete(session);
  }

  function requestChange(onRequest?: (session: Session) => void) {
    contextMenu.close();
    onRequest?.(session);
  }

  // The library host also knows how to open History-only games and keeps
  // guide sessions in their own practice library.
  function openDetails(
    tab: "general" | "playthroughs" | "note",
    create = false,
  ) {
    contextMenu.close();
    const resolved = resolveIgdbId(
      session.gameId,
      session.source,
      session.gameName,
    );
    libraryApi.getState().openGameJournal({
      game: {
        gameId: session.gameId,
        source: session.source,
        igdbId: resolved === null ? undefined : (session.igdbId ?? resolved),
        gameName,
        coverUrl,
      },
      tab,
      playthroughId: session.playthroughId ?? null,
      ...(create && { create: true, fromSessionId: session.id }),
    });
  }

  function toggleGameFilter() {
    if (isActiveGameFilter) onClearGameFilter();
    else onFilterGame(gameKey, gameName);
  }

  function cancelFilterHold() {
    const hold = holdRef.current;
    if (!hold) return;
    clearTimeout(hold.timer);
    holdRef.current = null;
    setHoldPosition(null);
    const row = rowRef.current;
    if (row?.hasPointerCapture(hold.pointerId)) {
      row.releasePointerCapture(hold.pointerId);
    }
  }

  function handlePointerDown(event: ReactPointerEvent<HTMLElement>) {
    if (event.button !== 0 || !event.isPrimary) return;
    if (
      (event.target as Element).closest(
        "button, a, input, select, textarea, [role='button']",
      )
    ) {
      return;
    }
    rowRef.current?.focus({ preventScroll: true });
    cancelFilterHold();
    event.preventDefault();
    const bounds = event.currentTarget.getBoundingClientRect();
    setHoldPosition({
      x: Math.min(
        Math.max(event.clientX - bounds.left, holdRadius),
        bounds.width - holdRadius,
      ),
      y: Math.min(
        Math.max(event.clientY - bounds.top, holdRadius),
        bounds.height - holdRadius,
      ),
    });
    event.currentTarget.setPointerCapture(event.pointerId);
    const pointerId = event.pointerId;
    holdRef.current = {
      pointerId,
      timer: setTimeout(() => {
        if (holdRef.current?.pointerId !== pointerId) return;
        holdRef.current = null;
        setHoldPosition(null);
        toggleGameFilter();
      }, holdDurationMs),
    };
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLElement>) {
    if (event.target !== event.currentTarget) return;
    if (event.key === "Delete" || event.key === "Del") {
      event.preventDefault();
      requestDelete();
      return;
    }
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;

    event.preventDefault();
    const timeline = event.currentTarget.closest("#session-timeline-body");
    const rows = timeline?.querySelectorAll<HTMLElement>(
      "[data-history-session-row]",
    );
    if (!rows) return;
    const currentIndex = [...rows].indexOf(event.currentTarget);
    if (currentIndex < 0) return;
    const nextIndex = Math.min(
      Math.max(currentIndex + (event.key === "ArrowDown" ? 1 : -1), 0),
      rows.length - 1,
    );
    const nextRow = rows[nextIndex];
    nextRow?.focus({ preventScroll: true });
    nextRow?.scrollIntoView({ block: "nearest" });
  }

  function handlePointerMove(event: ReactPointerEvent<HTMLElement>) {
    const hold = holdRef.current;
    if (!hold || hold.pointerId !== event.pointerId) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    if (
      event.clientX < bounds.left ||
      event.clientX > bounds.right ||
      event.clientY < bounds.top ||
      event.clientY > bounds.bottom
    ) {
      cancelFilterHold();
    }
  }

  useEffect(
    () => () => {
      if (holdRef.current) clearTimeout(holdRef.current.timer);
    },
    [],
  );

  return (
    <article
      ref={rowRef}
      tabIndex={0}
      data-history-session-row
      data-history-session-id={session.id}
      data-controller-item="history-session"
      data-tour={guideName("demo-history-row")}
      aria-label={t("{{gameName}}, session on {{sessionDate}}", {
        gameName,
        sessionDate: formatSessionDate(session.startedAt),
      })}
      onContextMenu={(event) => {
        cancelFilterHold();
        contextMenu.props.onContextMenu(event);
      }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={cancelFilterHold}
      onPointerCancel={cancelFilterHold}
      onLostPointerCapture={cancelFilterHold}
      onKeyDown={handleKeyDown}
      className="group relative grid animate-fade-in grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3.5 rounded-xl border border-border bg-surface px-3 py-2.5 outline-none transition hover:border-accent/40 hover:shadow-raised focus:border-accent/60 focus:ring-2 focus:ring-accent/40 sm:grid-cols-[auto_minmax(0,1fr)_minmax(150px,190px)_auto] sm:gap-4"
    >
      {/* A / Cross on the session (controllerBridge): the list shows only
          this game. Holding the mouse does the same. */}
      <button
        type="button"
        tabIndex={-1}
        aria-hidden="true"
        data-controller-launch="filter"
        className="hidden"
        onClick={() => onFilterGame(gameKey, gameName)}
      />
      {holdPosition ? (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute z-10 grid h-10 w-10 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border border-border bg-surface/95 shadow-raised"
          style={{ left: holdPosition.x, top: holdPosition.y }}
        >
          <svg
            className="h-8 w-8 -rotate-90 [grid-area:1/1]"
            viewBox="0 0 24 24"
          >
            <circle
              cx="12"
              cy="12"
              r="9"
              fill="none"
              stroke="rgb(var(--color-border))"
              strokeWidth="2.5"
            />
            <circle
              className="history-filter-hold-progress"
              cx="12"
              cy="12"
              r="9"
              fill="none"
              stroke="rgb(var(--color-accent))"
              strokeLinecap="round"
              strokeWidth="2.5"
            />
          </svg>
          {isActiveGameFilter ? (
            <ArrowLeft
              size={15}
              strokeWidth={2.75}
              className="text-accent-ink [grid-area:1/1]"
            />
          ) : (
            <Filter
              size={14}
              strokeWidth={2.75}
              className="text-accent-ink [grid-area:1/1]"
            />
          )}
        </span>
      ) : null}

      <button
        type="button"
        aria-label={detailsLabel}
        title={t("Open game details")}
        onClick={() => openDetails("general")}
        className="grid h-[58px] w-11 shrink-0 place-items-center rounded-md bg-surface-hover text-text-faint shadow-sm hover:ring-2 hover:ring-accent/60 focus-visible:ring-2 focus-visible:ring-accent"
      >
        {coverUrl ? (
          <GameCover
            src={coverUrl}
            alt=""
            loading="lazy"
            draggable={false}
            className="h-full w-full rounded-md object-cover"
          />
        ) : (
          <Timer size={16} />
        )}
      </button>
      <div className="flex min-w-0 flex-col justify-center">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <h3 className="min-w-0 text-[15px] font-bold leading-tight text-text">
            <button
              type="button"
              aria-label={detailsLabel}
              title={t("Open game details")}
              onClick={() => openDetails("general")}
              className="block max-w-full truncate rounded-sm text-left hover:text-accent-ink hover:underline focus-visible:text-accent-ink"
            >
              {gameName}
            </button>
          </h3>
          <span className="flex h-[21px] w-[21px] shrink-0 items-center justify-center [&>*]:scale-[0.8]">
            <SourceBadge
              source={source}
              variant="mark"
              approval={session.emulator ? provenance.approval : undefined}
              emulator={Boolean(session.emulator)}
            />
          </span>
          {session.emulator ? (
            <EmulatorBadge
              emulatorId={session.emulator.emulatorId}
              label={session.emulator.label}
            />
          ) : null}
          {!session.emulator && source === "custom" ? (
            <CommunityApprovalBadge
              suggestionId={
                session.communitySuggestionId ?? metadata?.communitySuggestionId
              }
              verified={
                session.communitySuggestionVerified ??
                metadata?.communitySuggestionVerified
              }
            />
          ) : null}
          <SessionPlaythroughPicker session={session} compact />
          {marker?.longest ? (
            <MarkerTag tone="record" icon={Trophy}>
              {t("Longest session")}
            </MarkerTag>
          ) : marker?.gameRecord ? (
            <MarkerTag tone="record" icon={Trophy}>
              {t("Personal best")}
            </MarkerTag>
          ) : null}
          {marker?.first ? (
            <MarkerTag tone="first" icon={Sparkles}>
              {t("First session")}
            </MarkerTag>
          ) : null}
          {marker?.comebackDays ? (
            <MarkerTag tone="first" icon={RotateCcw}>
              {t("Back after {{comebackDays}} days", {
                comebackDays: marker.comebackDays,
              })}
            </MarkerTag>
          ) : null}
        </div>
        <div className="mt-1 flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[12.5px] text-text-muted">
          {showDate ? (
            <>
              <span className="whitespace-nowrap">
                {formatSessionDate(session.startedAt)}
              </span>
              <span className="h-[3px] w-[3px] shrink-0 rounded-full bg-border" />
            </>
          ) : null}
          <span className="whitespace-nowrap tabular-nums">
            {session.dayOnly
              ? t("Over the day")
              : formatTimeRange(session.startedAt, session.endedAt)}
          </span>
          {/* A manual session of a game without a file has no name to show. */}
          {session.emulator ||
          (session.exeName && session.origin !== "playstation") ? (
            <>
              <span className="h-[3px] w-[3px] shrink-0 rounded-full bg-border" />
              <span className="truncate text-text-faint">
                {session.emulator
                  ? `${session.emulator.label} · ${session.emulator.display}`
                  : session.exeName}
              </span>
            </>
          ) : null}
          {session.origin === "manual" ? (
            <span
              title={t("Entered manually")}
              className="rounded-full border border-border bg-surface-hover px-1.5 py-px text-[10px] font-semibold uppercase tracking-wide text-text-muted"
            >
              {t("Manual")}
            </span>
          ) : session.origin === "playstation" ? (
            <span
              title={t("Seen live on your PlayStation")}
              className="rounded-full border border-[#0070d1]/50 bg-[#06203d] px-1.5 py-px text-[10px] font-semibold uppercase tracking-wide text-[#8cc8ff]"
            >
              {session.console ?? "PS5"}
            </span>
          ) : phone ? (
            <span
              data-session-iphone
              title={deviceTitle ?? t("Played on your iPhone")}
              className="inline-flex max-w-full items-center gap-1 rounded-full border border-border bg-surface-hover px-1.5 py-px text-[10px] font-semibold tracking-wide text-text-muted"
            >
              {deviceName && deviceName !== session.pc ? (
                <Smartphone aria-hidden="true" size={11} className="shrink-0" />
              ) : null}
              <span className="truncate">{deviceName ?? "iPhone"}</span>
            </span>
          ) : null}
          <SessionCountChips session={session} onEdit={onRequestEdit} />
        </div>
        {session.note || editingNote ? (
          <div
            data-tour={guideName("demo-history-session-note")}
            className="mt-1.5"
          >
            <SessionNote
              session={session}
              editing={editingNote}
              onEditingChange={setEditingNote}
            />
          </div>
        ) : null}
        <SessionScreenshots
          sessionId={session.id}
          gameName={session.gameName}
          className="mt-1.5"
        />
      </div>
      <div className="min-w-0 text-right">
        <div className="font-mono text-[15px] font-bold leading-none tabular-nums text-accent-ink">
          {formatDuration(seconds, showDurationDays)}
        </div>
        <div
          aria-hidden="true"
          className="mt-1.5 hidden h-1 overflow-hidden rounded-full bg-surface-hover sm:block"
        >
          <span
            className="block h-full rounded-full bg-gradient-to-r from-accent/50 to-accent"
            style={{ width: barWidth }}
          />
        </div>
        {!phone && deviceName ? (
          <div
            data-session-pc
            title={deviceTitle}
            className="ml-auto mt-[5px] flex w-fit max-w-[190px] items-center gap-[5px] text-xs text-text-faint"
          >
            <Monitor aria-hidden="true" size={12} className="shrink-0" />
            <span className="truncate">{deviceName}</span>
          </div>
        ) : null}
      </div>
      {/* Keep the row's width while focus moves to the portalled menu.
          Unwrapping a tall row can scroll the timeline and dismiss the menu. */}
      <div
        className={clsx(
          "gap-1 transition-opacity",
          contextMenu.open
            ? "flex"
            : "hidden opacity-0 group-hover:flex group-hover:opacity-100 group-focus-within:flex group-focus-within:opacity-100",
        )}
      >
        <IconButton
          icon={NotebookPen}
          aria-label={noteLabel}
          title={noteLabel}
          onClick={() => setEditingNote(true)}
        />
        {onRequestEdit ? (
          <IconButton
            icon={Pencil}
            aria-label={t("Edit session")}
            title={`${t("Edit session")} · ${t("Time & counters")}`}
            onClick={() => onRequestEdit(session)}
          />
        ) : null}
        {/* The same menu as a right-click, so its actions can be found. */}
        <IconButton
          icon={MoreHorizontal}
          aria-label={t("More actions for {{gameName}}", { gameName })}
          aria-haspopup="menu"
          aria-expanded={contextMenu.open}
          title={tc("More")}
          onClick={(event) => {
            const rect = event.currentTarget.getBoundingClientRect();
            contextMenu.openAt({ x: rect.left, y: rect.bottom + 6 });
          }}
        />
      </div>
      <ContextMenu
        dataTour={guideName("demo-library-menu")}
        open={contextMenu.open}
        position={contextMenu.position}
        onClose={contextMenu.close}
        returnFocusRef={contextMenu.anchorRef}
        className="min-w-52"
      >
        <ContextMenuHeading>{t("This session")}</ContextMenuHeading>
        {onRequestEdit && (
          <ContextMenuItem
            mark={
              <Pencil
                size={15}
                aria-hidden="true"
                className="shrink-0 text-accent-ink"
              />
            }
            dataTour={guideName("demo-history-menu-edit")}
            onClick={() => requestChange(onRequestEdit)}
          >
            <span className="block font-semibold">{t("Edit session…")}</span>
            <span className="block text-xs text-text-muted">
              {t("Time & counters")}
            </span>
          </ContextMenuItem>
        )}
        <ContextMenuItem
          icon={NotebookPen}
          dataTour={guideName("demo-history-menu-note")}
          onClick={() => {
            contextMenu.close();
            setEditingNote(true);
          }}
        >
          {noteLabel}
        </ContextMenuItem>
        <ContextMenuSubmenu
          label={myGamesT("Playthrough")}
          icon={BookOpen}
          menuDataTour={guideName("demo-library-menu")}
        >
          <SessionPlaythroughChoices
            session={session}
            onClose={contextMenu.close}
          />
          <ContextMenuItem
            icon={Plus}
            onClick={() => openDetails("playthroughs", true)}
          >
            {t("Start a new playthrough here…")}
          </ContextMenuItem>
          <ContextMenuItem
            icon={StickyNote}
            onClick={() => openDetails("note")}
          >
            {t("Edit playthrough note…")}
          </ContextMenuItem>
          <ContextMenuItem
            icon={BookOpen}
            onClick={() => openDetails("playthroughs")}
          >
            {t("Manage playthroughs…")}
          </ContextMenuItem>
        </ContextMenuSubmenu>
        {onRequestSplit && seconds >= 120 && (
          <ContextMenuItem
            icon={Scissors}
            dataTour={guideName("demo-history-menu-split")}
            onClick={() => requestChange(onRequestSplit)}
          >
            {t("Split session…")}
          </ContextMenuItem>
        )}
        {onRequestCombine && canCombine && (
          <ContextMenuItem
            icon={Merge}
            dataTour={guideName("demo-history-menu-combine")}
            onClick={() => requestChange(onRequestCombine)}
          >
            {t("Combine with…")}
          </ContextMenuItem>
        )}
        <ContextMenuHeading>
          <span className="block max-w-64 truncate" title={gameName}>
            {gameName}
          </span>
        </ContextMenuHeading>
        <ContextMenuItem icon={Info} onClick={() => openDetails("general")}>
          {t("Open game details")}
        </ContextMenuItem>
        <ContextMenuItem
          icon={isActiveGameFilter ? ArrowLeft : Filter}
          onClick={() => {
            contextMenu.close();
            toggleGameFilter();
          }}
        >
          {isActiveGameFilter
            ? t("Clear game filter")
            : t("Show only this game")}
        </ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem icon={Trash2} danger onClick={requestDelete}>
          {t("Delete session…")}
        </ContextMenuItem>
      </ContextMenu>
    </article>
  );
});

function MarkerTag({
  tone,
  icon: Icon,
  children,
}: {
  tone: "record" | "first";
  icon: typeof Trophy;
  children: React.ReactNode;
}) {
  return (
    <span
      className={clsx(
        "inline-flex items-center gap-1 whitespace-nowrap rounded-full px-1.5 py-px text-[9px] font-bold uppercase tracking-[0.08em]",
        tone === "record"
          ? "bg-accent/15 text-accent-ink"
          : "bg-info/15 text-info",
      )}
    >
      <Icon aria-hidden="true" size={9} />
      {children}
    </span>
  );
}
