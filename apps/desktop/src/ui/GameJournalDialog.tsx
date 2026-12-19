import {
  usePersonalLibraryState,
  usePersonalLibraryApi,
  useLibraryPractice,
} from "./PersonalLibraryContext";
import {
  ArrowRight,
  BookOpen,
  Check,
  ChevronDown,
  Clock3,
  Ellipsis,
  Flag,
  Gamepad2,
  NotebookPen,
  Pencil,
  Pin,
  Plus,
  Scissors,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Trans } from "react-i18next";
import {
  defaultPlaythroughCompletion,
  defaultPlaythroughName,
  gameStatusLabel,
  NAME_LIMIT,
  NOTE_LIMIT,
  playthroughName,
  type JournalTarget,
} from "@playcounter/core/personalLibrary";
import {
  createGameIdentityResolver,
  selectLibraryExeCache,
  useAppStore,
  resolvedCanonicalGameKey,
} from "../store";
import {
  Button,
  ContextMenu,
  ContextMenuHeading,
  ContextMenuItem,
  ContextMenuSeparator,
  IconButton,
  Input,
  Modal,
  Pill,
  useAnchoredMenu,
} from "./primitives";
import { GameCover } from "./GameCover";
import { SessionNote } from "./SessionNote";
import { ScreenshotStrip, SessionScreenshots } from "./SessionScreenshots";
import { useGameJournal } from "./useGameJournal";
import type { Session } from "@playcounter/shared";
import { getSessionGameKey } from "@playcounter/core/historyStats";
import { useCoverUrl, usePickedBanner } from "../pickedCovers";
import { appLocale, getT } from "../i18n";
import { useGameDetails } from "../gameDetails";
import { heroArtwork } from "./GameBanner";
import {
  JournalBackdrop,
  PlaythroughCard,
  PlaythroughTabs,
} from "./PlaythroughCard";
import { pictureSource } from "../screenshots";
import { isVideoMedia, useGameMedia } from "../media";
import {
  changeRun,
  completionDate,
  entryDuration,
  journalDuration,
  numberedRun,
  timeline,
  type TimelineRun,
  type Entry,
  type RunId,
} from "./journalTimeline";
import { CompletionPicker, PlaythroughForm } from "./PlaythroughForm";
import type { PlaythroughChange } from "../playthroughChanges";
import { useShallow } from "zustand/react/shallow";

const t = getT("dialogs");

export function SessionPlaythroughPicker({
  session,
  compact = false,
  showDefault = false,
  onSplit,
}: {
  session: Entry;
  compact?: boolean;
  showDefault?: boolean;
  onSplit?: () => void;
}) {
  const practice = useLibraryPractice();
  const api = usePersonalLibraryApi();
  const journal = useGameJournal(session);
  const menu = useAnchoredMenu();
  const current = session.playthroughId ?? null;
  const playing = "checkpointedAt" in session;
  const label = t("Playthrough for session {{id}}", { id: session.id });
  function start() {
    menu.close();
    if (onSplit) {
      onSplit();
      return;
    }
    if (playing) {
      const state = api.getState();
      const history = timeline(state, session, Date.now());
      let n =
        history.ordered.filter(
          (r) =>
            r.id !== null ||
            r.completedAt ||
            r.archived ||
            r.sessions.some((s) => s.id !== session.id),
        ).length + 1;
      while (history.ordered.some((p) => p.name === numberedRun(n))) n++;
      changeRun(state, session, {
        kind: "start",
        source: current,
        name: numberedRun(n),
        sessions: [session.id],
      });
    } else
      api.getState().openGameJournal({
        game: session,
        tab: "playthroughs",
        playthroughId: current,
        create: true,
        fromSessionId: session.id,
      });
  }
  if (!showDefault && !onSplit && !journal.playthroughs.length) {
    if (compact) return null;
    if (playing)
      return (
        <Button
          icon={Plus}
          className="h-9 bg-bg/40"
          title={t("Count this and future sessions separately")}
          onClick={start}
        >
          {t("New playthrough")}
        </Button>
      );
  }
  function assign(target: RunId) {
    changeRun(api.getState(), session, {
      kind: "move",
      source: current,
      target,
      session: session.id,
    });
    menu.close();
  }
  return (
    <>
      {onSplit ? (
        <button
          type="button"
          ref={menu.anchorRef}
          data-tour={practice ? "demo-session-playthrough" : undefined}
          aria-label={label}
          aria-haspopup="menu"
          aria-expanded={menu.open}
          onClick={menu.toggle}
          className="grid h-[34px] w-[34px] shrink-0 place-items-center rounded-lg text-text-muted hover:bg-surface-hover hover:text-text"
        >
          <Ellipsis size={18} />
        </button>
      ) : (
        <Pill
          ref={menu.anchorRef}
          icon={BookOpen}
          aria-haspopup="menu"
          aria-expanded={menu.open}
          aria-label={label}
          className={
            compact
              ? "max-w-[220px] border-transparent bg-surface-hover !px-2 !py-0.5 !text-[12px]"
              : "h-9 max-w-[260px] !gap-2 !rounded-lg !border-border/70 !bg-bg/40 !px-3 !text-sm !text-text backdrop-blur hover:!border-accent/40 hover:!bg-surface-hover"
          }
          onClick={(event) => {
            event.stopPropagation();
            menu.toggle();
          }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <span className="truncate">{playthroughName(journal, current)}</span>
          <ChevronDown size={12} />
        </Pill>
      )}
      <ContextMenu
        dataTour={practice ? "demo-library-menu" : undefined}
        open={menu.open}
        position={menu.position}
        anchorRef={menu.anchorRef}
        onClose={menu.close}
      >
        {journal.playthroughs.length > 0 && (
          <>
            <ContextMenuHeading>
              {t("Count this session towards")}
            </ContextMenuHeading>
            <ContextMenuItem
              selected={current === null}
              onClick={() => assign(null)}
            >
              {defaultPlaythroughName(journal)}
              {journal.defaultPlaythrough?.completedAt
                ? ` · ${gameStatusLabel(defaultPlaythroughCompletion(journal))}`
                : ""}
            </ContextMenuItem>
            {journal.playthroughs.map((p) => (
              <ContextMenuItem
                key={p.id}
                dataTour={
                  practice && p.id !== current
                    ? "demo-session-named-playthrough"
                    : undefined
                }
                selected={p.id === current}
                onClick={() => assign(p.id)}
              >
                {p.name}
                {p.completedAt
                  ? ` · ${gameStatusLabel(p.completion ?? "finished")}`
                  : ""}
              </ContextMenuItem>
            ))}
            <ContextMenuSeparator />
          </>
        )}
        <ContextMenuItem
          icon={playing && !onSplit ? Plus : Scissors}
          onClick={start}
        >
          {playing && !onSplit
            ? t("Count this and future sessions separately")
            : t("Start a new playthrough here")}
        </ContextMenuItem>
      </ContextMenu>
    </>
  );
}

export function GameJournalHost() {
  const target = usePersonalLibraryState((s) => s.journalTarget);
  return target ? (
    <GameJournalDialog
      key={`${target.game.source}:${target.game.gameId}`}
      target={target}
    />
  ) : null;
}

type Panel =
  | { kind: "start"; id: RunId; from?: number }
  | { kind: "finish" | "rename" | "delete" | "resume"; id: RunId };

function GameJournalDialog({ target }: { target: JournalTarget }) {
  const api = usePersonalLibraryApi();
  const practice = useLibraryPractice();
  const { game } = target;
  const journal = useGameJournal(game);
  const {
    recentSessions,
    activeSessions,
    archivedGameSeconds,
    archivedPlaythroughSeconds,
    showDays,
    exeCache,
    gameMetadata,
    libraryImports,
  } = usePersonalLibraryState(
    useShallow((s) => ({
      recentSessions: s.recentSessions,
      activeSessions: s.activeSessions,
      archivedGameSeconds: s.archivedGameSeconds,
      archivedPlaythroughSeconds: s.archivedPlaythroughSeconds,
      showDays: s.settings.showDurationDays,
      exeCache: s.exeCache,
      gameMetadata: s.gameMetadata,
      libraryImports: s.libraryImports,
    })),
  );
  const [now, setNow] = useState(Date.now);
  const { runs, ordered, active, live, recent, hasDefaultHistory } = useMemo(
    () => timeline(api.getState(), game, now),
    [
      api,
      game,
      now,
      journal,
      recentSessions,
      activeSessions,
      archivedGameSeconds,
      archivedPlaythroughSeconds,
      exeCache,
      gameMetadata,
      libraryImports,
    ],
  );
  useEffect(() => {
    if (!live.length) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [live.length]);
  const cover = useCoverUrl(game, game.coverUrl);
  const picked = usePickedBanner(game);
  const details = useGameDetails(practice ? undefined : game.igdbId);
  const ready = details.status === "ready" ? details.details : null;
  const art = heroArtwork(picked, ready) ?? cover;
  const pictures = useGameMedia(
    practice ? null : resolvedCanonicalGameKey(game),
    practice ? "" : (game.gameName ?? ""),
  );
  // An archived session may no longer be available to identify the run.
  // Keep these game-level files accessible without guessing an assignment.
  const unmatched = useMemo(
    () =>
      pictures
        .filter(({ session, shot }) => !session && !shot.missing)
        .map(({ shot }) => shot),
    [pictures],
  );
  const implicit = runs.get(null)!;
  const first =
    target.playthroughId === undefined ? active : target.playthroughId;
  const initialPanel = (): Panel | null =>
    target.create
      ? { kind: "start", id: first, from: target.fromSessionId }
      : null;
  const [panel, setPanel] = useState(initialPanel);
  const body = useRef<HTMLDivElement>(null);
  const [viewed, setViewed] = useState<RunId>(first);
  const [note, setNote] = useState<RunId | undefined>(
    target.tab === "note" ? first : undefined,
  );
  const [seen, setSeen] = useState(target);
  if (seen !== target) {
    setSeen(target);
    setViewed(first);
    setPanel(initialPanel());
    setNote(target.tab === "note" ? first : undefined);
  }
  const showTabs = journal.playthroughs.length > 0;
  const simple = !showTabs && !journal.defaultPlaythrough;
  const run = runs.get(viewed) ?? runs.get(active) ?? implicit;
  const shot =
    !simple && !practice
      ? pictures.find(
          (p) =>
            p.session &&
            (p.session.playthroughId ?? null) === run.id &&
            !p.shot.missing &&
            !isVideoMedia(p.shot),
        )?.shot
      : undefined;
  const total = ordered.reduce((sum, r) => sum + r.seconds, 0);
  const cardArt = shot
    ? pictureSource(shot)
    : (ready?.artworkUrls?.find((url) => url !== art) ??
      ready?.heroUrls?.find((url) => url !== art));
  const selected = panel ? runs.get(panel.id) : undefined;
  const close = () => {
    if (document.activeElement?.id === "journal-note")
      (document.activeElement as HTMLTextAreaElement).blur();
    api.getState().openGameJournal(null);
  };
  function view(id: RunId) {
    setViewed(id);
    setNote(undefined);
    if (body.current?.parentElement) body.current.parentElement.scrollTop = 0;
  }
  function commit(change: PlaythroughChange) {
    const result = changeRun(api.getState(), game, change);
    if (result) {
      view(result.id);
      setPanel(null);
    }
  }
  function resume(run: TimelineRun) {
    if (
      active !== run.id &&
      live.some((s) => (s.playthroughId ?? null) !== run.id)
    )
      setPanel({ kind: "resume", id: run.id });
    else commit({ kind: "resume", source: run.id });
  }
  function start() {
    // Opening a different tab must never preselect a hidden live session.
    const current = run.sessions.find((s) => "checkpointedAt" in s);
    setPanel({
      kind: "start",
      id: run.completedAt && active === null ? null : run.id,
      from: current?.id,
    });
  }
  const finish = (id: RunId) => setPanel({ kind: "finish", id });
  const title = game.gameName ?? t("Game journal");
  const finishable = implicit.sessions.length || implicit.archived;
  const names = new Set(ordered.map((p) => p.name));
  let index = 1;
  while (names.has(numberedRun(index))) index++;
  const firstName = numberedRun(index);
  let nextIndex = journal.playthroughs.length + (hasDefaultHistory ? 2 : 1);
  while (names.has(numberedRun(nextIndex))) nextIndex++;
  return (
    <>
      <Modal
        labelId="game-journal-title"
        size="xl"
        title={title}
        className="game-journal h-[90vh] !max-h-[812px] !max-w-[982px] rounded-[18px]"
        bodyClassName="journal-scroll !p-0"
        dataTour={practice ? "demo-journal" : undefined}
        backdropDataTour={practice ? "demo-library-modal" : undefined}
        onClose={close}
        header={
          <div className="journal-header relative isolate flex shrink-0 items-center gap-[21px] overflow-hidden border-b border-text/5 bg-surface px-8 py-[25px]">
            {art && <JournalBackdrop src={art} />}
            {cover ? (
              <GameCover
                src={cover}
                alt=""
                className="journal-header-cover h-[98px] w-[74px] shrink-0 rounded-lg object-cover shadow-raised ring-1 ring-text/10"
              />
            ) : (
              <Gamepad2 size={36} className="shrink-0 text-text-muted" />
            )}
            <div className="min-w-0 flex-1 pr-9">
              <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[.14em] text-accent-ink">
                <BookOpen size={15} />
                {t("Journal")}
              </div>
              <h2
                id="game-journal-title"
                title={title}
                className="mb-2 mt-[5px] truncate text-[34px] font-bold leading-[1.18] tracking-[-.04em] text-text"
              >
                {title}
              </h2>
              <div className="journal-summary text-[13px] leading-normal text-text/85">
                <Trans
                  t={t}
                  i18nKey="<time>{{duration}}</time> total"
                  values={{ duration: journalDuration(total, showDays) }}
                  components={{
                    time: <strong className="font-[550] text-text" />,
                  }}
                />
                <span className="mx-2.5 text-text-muted">·</span>
                {t("{{count}} sessions", {
                  count: recent.length + live.length,
                })}
              </div>
            </div>
            <IconButton
              className="absolute right-[17px] top-[17px] h-[34px] w-[34px] rounded-lg border-text/15 bg-bg/55 text-text/90"
              icon={X}
              aria-label={t("Close")}
              onClick={close}
            />
          </div>
        }
      >
        <div
          ref={body}
          data-tour={practice ? "demo-journal-columns" : undefined}
          className="journal-body pb-[25px] pl-8 pr-5 pt-[22px] text-sm leading-normal text-text"
        >
          <div data-tour={practice ? "demo-playthrough-list" : undefined}>
            <div
              className="journal-toolbar mb-4 flex items-center justify-between gap-3"
              data-tabs={showTabs || undefined}
            >
              <h3
                className={
                  showTabs
                    ? "sr-only"
                    : "text-xl font-[650] leading-[1.35] tracking-tight"
                }
              >
                {t("Timeline")}
              </h3>
              {showTabs && (
                <PlaythroughTabs
                  runs={ordered}
                  viewed={run.id}
                  active={active}
                  onSelect={view}
                />
              )}
              <div className="flex flex-wrap gap-2">
                {simple && !!finishable && !live.length && (
                  <Button
                    variant="ghost"
                    icon={Flag}
                    className="min-h-[38px] rounded-lg px-[15px] text-[13px] font-[550] text-text/90"
                    onClick={() => finish(null)}
                  >
                    {t("Finish playthrough")}
                  </Button>
                )}
                <div
                  data-tour={
                    practice && !panel ? "demo-new-playthrough" : undefined
                  }
                >
                  <Button
                    variant="primary"
                    icon={Plus}
                    className="journal-create min-h-[38px] rounded-lg px-[15px] text-[13px] font-[650]"
                    aria-label={t("New playthrough")}
                    title={t("New playthrough")}
                    data-tour={
                      practice && !panel ? "demo-playthrough-name" : undefined
                    }
                    onClick={start}
                  >
                    <span>{t("New playthrough")}</span>
                  </Button>
                </div>
              </div>
            </div>
            <section
              key={run.id ?? "default"}
              id="journal-playthrough"
              role={showTabs ? "tabpanel" : undefined}
              aria-labelledby={showTabs ? "journal-selected-tab" : undefined}
            >
              {!simple && (
                <PlaythroughCard
                  run={run}
                  active={active === run.id}
                  artwork={cardArt}
                  now={now}
                  showDays={showDays}
                  onResume={() => resume(run)}
                  onAction={(kind) => setPanel({ kind, id: run.id })}
                />
              )}
              {!!run.archived && (
                <p className="mb-2 text-xs text-text-muted">
                  {t("includes {{duration}} from archived sessions", {
                    duration: journalDuration(run.archived, showDays),
                  })}
                </p>
              )}
              <PinnedNote
                game={game}
                run={run}
                editing={note === run.id}
                onEdit={(editing) => setNote(editing ? run.id : undefined)}
              />
              {run.id === null && unmatched.length > 0 && (
                <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                  <h4 className="text-[13px] font-medium text-text-muted">
                    {t("Media without a session")}
                  </h4>
                  <ScreenshotStrip shots={unmatched} gameName={game.gameName} />
                </div>
              )}
              <SessionList
                run={run}
                now={now}
                showBreaks={!showTabs}
                practice={practice}
                showDays={showDays}
                onStart={(id) =>
                  setPanel({ kind: "start", id: run.id, from: id })
                }
              />
            </section>
          </div>
          {practice ? (
            <p className="text-xs text-text-muted">
              {t("Practice only · changes disappear when you leave the guide.")}
            </p>
          ) : (
            recent.length > 0 && (
              <div className="flex justify-end">
                <ShowHistoryLink
                  session={recent[0]}
                  target={target}
                  onNavigate={close}
                />
              </div>
            )
          )}
        </div>
      </Modal>
      {panel &&
        selected &&
        (panel.kind === "start" ? (
          <PlaythroughForm
            run={selected}
            now={now}
            showDays={showDays}
            from={panel.from}
            nameSuggestion={numberedRun(nextIndex)}
            firstName={firstName}
            onClose={() => setPanel(null)}
            onCommit={commit}
          />
        ) : (
          <RunDialog
            key={panel.kind}
            target={target}
            action={panel.kind}
            run={selected}
            defaultName={implicit.name}
            showDays={showDays}
            onCommit={commit}
            onClose={() => setPanel(null)}
          />
        ))}
    </>
  );
}

function PinnedNote({
  game,
  run,
  editing,
  onEdit,
}: {
  game: JournalTarget["game"];
  run: TimelineRun;
  editing: boolean;
  onEdit: (open: boolean) => void;
}) {
  const api = usePersonalLibraryApi();
  const practice = useLibraryPractice();
  const [draft, setDraft] = useState(run.note);
  const input = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (editing) {
      setDraft(run.note);
      input.current?.focus();
    }
  }, [editing, run.id]);
  function save() {
    if (draft === run.note) return;
    api.getState().updatePlaythrough(game, run.id, { note: draft });
  }
  if (!editing)
    return (
      <button
        type="button"
        className={`journal-pin flex w-full items-center gap-3 rounded-[9px] border px-[15px] py-[13px] text-left text-[13px] leading-[1.55] transition hover:border-accent/40 hover:bg-accent/[.06] ${run.note ? "border-accent/20 bg-accent/[.035]" : "border-text/[.075] bg-text/[.015] text-text-muted"}`}
        onClick={() => {
          setDraft(run.note);
          onEdit(true);
        }}
      >
        <Pin
          size={16}
          className={`shrink-0 rotate-[22deg] ${run.note ? "text-accent-ink" : ""}`}
        />
        <span className="line-clamp-3 whitespace-pre-wrap break-words">
          {run.note || t("Goals, your build, things to remember")}
        </span>
        <Pencil size={15} className="ml-auto shrink-0 text-text-muted" />
      </button>
    );
  return (
    <div
      data-tour={practice ? "demo-journal-note" : undefined}
      className="grid gap-2 rounded-xl border border-border p-3"
    >
      <h4 id="journal-note-heading" className="font-semibold">
        {t("Game notes")}
      </h4>
      <p className="text-[13px] text-text-muted">
        {t(
          "Goals, plans and anything else for this playthrough. Where you stopped goes on the session.",
        )}
      </p>
      <textarea
        ref={input}
        data-autofocus=""
        data-tour={practice ? "demo-note-input" : undefined}
        aria-label={t("Note")}
        id="journal-note"
        rows={3}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={save}
        maxLength={Math.max(NOTE_LIMIT, run.note.length)}
        placeholder={t("Goals, your build, things to remember")}
        className="w-full resize-y rounded-lg border border-border bg-bg p-3 text-sm focus:border-accent focus:outline-none"
      />
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs text-text-muted">
          {draft === run.note ? t("Saved") : t("Unsaved changes")} ·{" "}
          {draft.length} / {Math.max(NOTE_LIMIT, run.note.length)}
        </span>
        <Button
          data-tour={practice ? "demo-note-save" : undefined}
          icon={Check}
          variant="primary"
          onClick={() => {
            save();
            onEdit(false);
          }}
        >
          {t("Save note")}
        </Button>
      </div>
    </div>
  );
}

function RunDialog({
  target,
  action,
  run,
  defaultName,
  showDays,
  onClose,
  onCommit,
}: {
  target: JournalTarget;
  action: "finish" | "rename" | "delete" | "resume";
  run: TimelineRun;
  defaultName: string;
  showDays: boolean;
  onClose: () => void;
  onCommit: (change: PlaythroughChange) => void;
}) {
  const api = usePersonalLibraryApi();
  const practice = useLibraryPractice();
  const [name, setName] = useState(run.name);
  const [completion, setCompletion] = useState(run.completion);
  const [date, setDate] = useState(
    run.completedAt?.slice(0, 10) ?? completionDate(run.sessions[0]),
  );
  const [includeLive, setIncludeLive] = useState(true);
  const title =
    action === "finish"
      ? t("Finish playthrough")
      : action === "delete"
        ? t("Delete playthrough")
        : action === "resume"
          ? t("Use for new sessions")
          : t("Edit playthrough");
  const showDate =
    action === "finish" || (action === "rename" && !!run.completedAt);
  return (
    <Modal
      title={title}
      labelId="journal-edit-title"
      onClose={onClose}
      dataTour={practice ? "demo-finish-dialog" : undefined}
      backdropDataTour={practice ? "demo-library-modal" : undefined}
    >
      <form
        className="grid gap-4 text-sm text-text"
        onSubmit={(e) => {
          e.preventDefault();
          const completedAt = date + "T12:00:00.000Z";
          if (action === "finish")
            onCommit({
              kind: "finish",
              source: run.id,
              date: completedAt,
              completion,
            });
          else if (action === "resume")
            onCommit({ kind: "resume", source: run.id, includeLive });
          else {
            if (action === "delete" && run.id)
              api.getState().deletePlaythrough(target.game, run.id);
            else if (action === "rename")
              api.getState().updatePlaythrough(target.game, run.id, {
                ...(name.trim() !== run.name ? { name } : {}),
                ...(showDate ? { completion } : {}),
                ...(showDate && date !== run.completedAt?.slice(0, 10)
                  ? { completedAt }
                  : {}),
              });
            onClose();
          }
        }}
      >
        {action === "delete" ? (
          <p>
            {t(
              "Delete “{{name}}” and its note? Its sessions move back to “{{target}}”. No playtime is lost.",
              { name: run.name, target: defaultName },
            )}
          </p>
        ) : (
          <>
            <p className="break-words text-text-muted">
              {action !== "rename" ? run.name + " · " : ""}
              {journalDuration(run.seconds, showDays)} ·{" "}
              {t("{{count}} sessions", { count: run.sessions.length })}
            </p>
            {action === "resume" ? (
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={includeLive}
                  onChange={(e) => setIncludeLive(e.target.checked)}
                />
                {t("Include the running session")}
              </label>
            ) : (
              <>
                {action === "rename" && (
                  <label className="grid gap-1">
                    {t("Playthrough name")}
                    <Input
                      data-autofocus=""
                      maxLength={NAME_LIMIT}
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                    />
                  </label>
                )}
                {showDate && (
                  <CompletionPicker
                    value={completion}
                    onChange={setCompletion}
                  />
                )}
                {showDate && (
                  <label className="grid gap-1">
                    {t("Playthrough completion date")}
                    <Input
                      type="date"
                      required
                      value={date}
                      onChange={(e) => setDate(e.target.value)}
                    />
                  </label>
                )}
              </>
            )}
          </>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            {t("Cancel")}
          </Button>
          <Button
            type="submit"
            data-tour={practice ? "demo-confirm-finish" : undefined}
            disabled={action === "rename" && !name.trim()}
            variant={action === "delete" ? "danger" : "primary"}
          >
            {action === "rename"
              ? t("Save")
              : action === "finish"
                ? t("Mark finished")
                : title}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function SessionList({
  run,
  showBreaks,
  now,
  showDays,
  practice,
  onStart,
}: {
  run: TimelineRun;
  showBreaks: boolean;
  now: number;
  showDays: boolean;
  practice: boolean;
  onStart: (id: number) => void;
}) {
  const [limit, setLimit] = useState(30);
  const [editing, setEditing] = useState<number | null>(null);
  const date = new Intl.DateTimeFormat(appLocale(), {
    day: "numeric",
    month: "short",
  });
  const dateWithYear = new Intl.DateTimeFormat(appLocale(), {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
  const thisYear = new Date(now).getFullYear();
  const time = new Intl.DateTimeFormat(appLocale(), {
    hour: "2-digit",
    minute: "2-digit",
  });
  return (
    <div
      data-tour={practice ? "demo-playthrough-sessions" : undefined}
      className="mb-2 pt-1.5"
    >
      {!run.sessions.length && (
        <p className="py-4 text-text-muted">
          {t(
            "No sessions yet. New sessions are added here while this playthrough is active.",
          )}
        </p>
      )}
      {run.sessions.slice(0, limit).map((s, i) => {
        const older = run.sessions[i + 1];
        const weeks = older
          ? Math.floor(
              (Date.parse(s.startedAt) - Date.parse(older.startedAt)) /
                604800000,
            )
          : 0;
        const isLive = "checkpointedAt" in s;
        const start = new Date(s.startedAt);
        const day = start.getFullYear() === thisYear ? date : dateWithYear;
        const label = s.note ? t("Edit session note") : t("Add session note");
        return (
          <div key={s.id}>
            <div className="journal-entry" data-live={isLive || undefined}>
              <time
                className="journal-when"
                dateTime={s.startedAt}
                title={dateWithYear.format(start)}
              >
                <strong className="font-semibold tracking-[-.02em]">
                  {isLive ? t("Playing now") : day.format(start)}
                </strong>
                <span className="text-xs leading-normal tabular-nums text-text-muted">
                  {t("{{time}}", { time: time.format(start) })}
                </span>
              </time>
              <div className="journal-point" aria-hidden="true" />
              <div className="journal-session min-w-0">
                <div className="journal-memo min-w-0 flex-1">
                  <div
                    data-tour={
                      practice && editing === s.id
                        ? "demo-session-note-editor"
                        : undefined
                    }
                  >
                    {editing === s.id ? (
                      <SessionNote
                        session={s}
                        editing
                        onEditingChange={(value) =>
                          setEditing(value ? s.id : null)
                        }
                      />
                    ) : (
                      <button
                        type="button"
                        data-tour={practice ? "demo-session-note" : undefined}
                        aria-label={label}
                        title={s.note || label}
                        className={
                          s.note
                            ? "line-clamp-3 max-w-full whitespace-pre-line break-words text-left leading-[1.55] hover:text-accent-ink"
                            : "flex items-center gap-1.5 text-left text-[13px] leading-[1.55] text-text-muted hover:text-accent-ink"
                        }
                        onClick={() => setEditing(s.id)}
                      >
                        {s.note || (
                          <>
                            <NotebookPen size={15} aria-hidden="true" />
                            {label}
                          </>
                        )}
                      </button>
                    )}
                  </div>
                  <span className="journal-length mt-[5px] flex items-center gap-1.5 text-xs leading-normal tabular-nums text-text-muted">
                    <Clock3 size={13} aria-hidden="true" />
                    {entryDuration(s, now, showDays)}
                  </span>
                </div>
                <SessionScreenshots
                  sessionId={s.id}
                  gameName={s.gameName}
                  singlePreview
                  className="journal-shots"
                />
              </div>
              <div className="journal-tools justify-self-end">
                <SessionPlaythroughPicker
                  session={s}
                  compact
                  onSplit={() => onStart(s.id)}
                />
              </div>
            </div>
            {showBreaks && weeks >= 6 && (
              <div className="journal-gap my-0.5 flex items-center gap-3.5 pl-1 text-xs text-text/80">
                <span>{t("Break · {{weeks}} wk", { weeks })}</span>
                <span className="h-px flex-1 bg-gradient-to-r from-text/10 to-accent/30" />
                <Button
                  variant="ghost"
                  icon={Scissors}
                  className="min-h-[30px] px-[7px] py-1.5 text-xs font-[550] text-accent-ink hover:bg-accent-tint"
                  onClick={() => onStart(s.id)}
                >
                  {t("Start a new playthrough here")}
                </Button>
              </div>
            )}
          </div>
        );
      })}
      {run.sessions.length > limit && (
        <Button
          className="mx-auto mt-2"
          icon={ChevronDown}
          variant="ghost"
          onClick={() => setLimit((n) => n + 50)}
        >
          {t("Show more sessions")}
        </Button>
      )}
    </div>
  );
}
/** Jumps to My History filtered to this game. Uses the same key History
 *  itself groups sessions by, so the filter matches exactly one game. */
function ShowHistoryLink({
  target,
  session,
  onNavigate,
}: {
  target: JournalTarget;
  session: Session;
  onNavigate: () => void;
}) {
  const hydratedGameMetadata = useAppStore((s) => s.gameMetadata);
  const exeCache = useAppStore(selectLibraryExeCache);
  const setActiveView = useAppStore((s) => s.setActiveView);
  const setHistoryQuery = useAppStore((s) => s.setHistoryQuery);
  const setHistoryGameKey = useAppStore((s) => s.setHistoryGameKey);
  const resolveIgdbId = useMemo(
    () => createGameIdentityResolver(hydratedGameMetadata, exeCache),
    [exeCache, hydratedGameMetadata],
  );
  return (
    <Button
      variant="ghost"
      className="!px-2 !py-1 text-[13px]"
      onClick={() => {
        onNavigate();
        // The game shows as a chip in the search box, so no search text.
        setHistoryQuery("");
        setHistoryGameKey(
          getSessionGameKey(session, resolveIgdbId),
          target.game.gameName ?? session.gameName ?? null,
        );
        setActiveView("history");
      }}
    >
      {t("Show full history")}
      <ArrowRight size={14} />
    </Button>
  );
}
