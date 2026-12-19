import type { Session } from "@playcounter/shared";
import type { ActiveSession, GameIdentityRef } from "../store";
import { playedSeconds } from "@playcounter/core/sessionTime";
import {
  defaultPlaythroughCompletion,
  defaultPlaythroughName,
  gameStatusLabel,
  type PlaythroughCompletion,
} from "@playcounter/core/personalLibrary";
import { appLocale, getT } from "../i18n";
import { formatClock, playtimeHidden } from "../playtimeVisibility";
import type { PersonalLibraryState } from "../personalLibraryStore";
import { journalHistory, type PlaythroughChange } from "../playthroughChanges";
import { localDateTimeValue } from "./dateTimeInput";
import { formatDuration } from "./components";

const t = getT("dialogs");

// Use the locale's short unit names in the journal. Keep the app's privacy
// mask and optional day count, including in the split preview.
let units:
  | {
      locale: string;
      hour: Intl.NumberFormat;
      minute: Intl.NumberFormat;
      second: Intl.NumberFormat;
    }
  | undefined;
export function journalDuration(seconds: number, showDays: boolean) {
  if (playtimeHidden() || (showDays && seconds >= 86400))
    return formatDuration(seconds, showDays);
  const locale = appLocale();
  if (units?.locale !== locale) {
    const unit = (unit: string) =>
      new Intl.NumberFormat(locale, {
        style: "unit",
        unit,
        unitDisplay: "short",
        useGrouping: false,
      });
    units = {
      locale,
      hour: unit("hour"),
      minute: unit("minute"),
      second: unit("second"),
    };
  }
  if (seconds > 0 && seconds < 60) return units.second.format(seconds);
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (!hours) return units.minute.format(minutes);
  if (!minutes) return units.hour.format(hours);
  return `${units.hour.format(hours)} ${units.minute.format(minutes)}`;
}

export type RunId = string | null;
export type Entry = Session | ActiveSession;
export type TimelineRun = {
  id: RunId;
  name: string;
  completedAt: string | null;
  completion: PlaythroughCompletion;
  note: string;
  archived: number;
  sessions: Entry[];
  seconds: number;
};
export function entrySeconds(s: Entry, now: number) {
  return "checkpointedAt" in s
    ? playedSeconds(s, now)
    : Math.max(0, s.durationSeconds ?? 0);
}
export function entryDuration(s: Entry, now: number, showDays: boolean) {
  const seconds = entrySeconds(s, now);
  const lap =
    "checkpointedAt" in s ? s.lapCarryMs !== undefined : s.playthroughLap;
  return lap && !playtimeHidden()
    ? formatClock(seconds)
    : journalDuration(seconds, showDays);
}
export function completionDate(entry?: Entry) {
  const at =
    (entry && ("endedAt" in entry ? entry.endedAt : null)) || entry?.startedAt;
  return localDateTimeValue(at ? new Date(at) : new Date()).slice(0, 10);
}
export function numberedRun(n: number) {
  return t("Playthrough {{number}}", { number: n });
}
export function timeline(
  state: PersonalLibraryState,
  game: GameIdentityRef,
  now: number,
) {
  const { journal, live, recent, unassigned } = journalHistory(state, game);
  const runs = new Map<RunId, TimelineRun>();
  const add = (
    id: RunId,
    name: string,
    note: string,
    completedAt: string | null,
    archived: number,
    completion: PlaythroughCompletion = "finished",
  ) => {
    runs.set(id, {
      id,
      name,
      note,
      completedAt,
      completion,
      archived,
      seconds: archived,
      sessions: [],
    });
  };
  add(
    null,
    defaultPlaythroughName(journal),
    journal.note,
    journal.defaultPlaythrough?.completedAt ?? null,
    unassigned.archivedSeconds,
    defaultPlaythroughCompletion(journal),
  );
  for (const p of journal.playthroughs)
    add(
      p.id,
      p.name,
      p.note,
      p.completedAt,
      state.archivedPlaythroughSeconds[p.id] ?? 0,
      p.completion,
    );
  for (const s of [...live, ...recent]) {
    const run = runs.get(s.playthroughId ?? null);
    if (!run) continue;
    run.sessions.push(s);
    run.seconds += entrySeconds(s, now);
  }
  for (const run of runs.values())
    run.sessions.sort(
      (a, b) =>
        Number("checkpointedAt" in b) - Number("checkpointedAt" in a) ||
        Date.parse(b.startedAt) - Date.parse(a.startedAt),
    );
  const implicit = runs.get(null)!;
  const hasDefaultHistory = !!(
    journal.defaultPlaythrough ||
    implicit.sessions.length ||
    implicit.archived ||
    implicit.note
  );
  // The built-in playthrough always stays first, even when its last
  // session moves. It is still a destination for future sessions.
  return {
    runs,
    ordered: [...runs.values()],
    live,
    recent,
    hasDefaultHistory,
    active: journal.activePlaythroughId,
  };
}

export function changeRun(
  state: PersonalLibraryState,
  game: GameIdentityRef,
  change: PlaythroughChange,
) {
  const result = state.changePlaythrough(game, change);
  const { addToast } = state;
  const stale = () =>
    addToast({
      tone: "info",
      title: t("The journal has changed. Check the sessions and try again."),
    });
  if (!result) {
    stale();
    return null;
  }
  addToast({
    tone: "success",
    title:
      change.kind === "finish"
        ? change.completion === "completed"
          ? gameStatusLabel("completed")
          : t("Finished")
        : change.kind === "start"
          ? change.name
          : t("Saved"),
    action: {
      label: t("Undo"),
      run: () => {
        if (!result.undo()) stale();
      },
    },
  });
  return result;
}

export function suggestRecap(
  get: () => PersonalLibraryState,
  game: GameIdentityRef,
) {
  const state = get();
  const { recent, live, journal, unassigned } = journalHistory(state, game);
  if (
    live.length ||
    journal.defaultPlaythrough?.completedAt ||
    journal.playthroughs.length ||
    !recent.length ||
    !unassigned.seconds
  )
    return;
  const last = recent.reduce((a, b) => (a.startedAt > b.startedAt ? a : b));
  state.addToast({
    tone: "success",
    title: game.gameName ?? t("Journal"),
    detail: t("{{duration}} tracked", {
      duration: journalDuration(
        unassigned.seconds,
        state.settings.showDurationDays,
      ),
    }),
    action: {
      label: t("Finish playthrough"),
      run: () => {
        const current = get();
        const check = journalHistory(current, game);
        if (
          check.live.length ||
          check.journal.defaultPlaythrough?.completedAt ||
          check.journal.playthroughs.length ||
          check.journal.status !== journal.status ||
          check.recent.length !== recent.length ||
          check.unassigned.seconds !== unassigned.seconds ||
          check.recent.some((s, i) => s !== recent[i])
        ) {
          current.openGameJournal({ game, tab: "playthroughs" });
          return;
        }
        const result = changeRun(current, game, {
          kind: "finish",
          source: null,
          date: completionDate(last) + "T12:00:00.000Z",
          completion: journal.status === "completed" ? "completed" : "finished",
        });
        if (result)
          current.openGameJournal({
            game,
            tab: "playthroughs",
            playthroughId: result.id,
          });
      },
    },
  });
}
