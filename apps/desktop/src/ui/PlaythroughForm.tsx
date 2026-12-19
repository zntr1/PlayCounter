import { useState } from "react";
import { ArrowRight, Play, Plus } from "lucide-react";
import {
  gameStatusLabel,
  NAME_LIMIT,
  type PlaythroughCompletion,
} from "@playcounter/core/personalLibrary";
import { formatNumericDate, formatNumericDateTime, getT } from "../i18n";
import type { PlaythroughChange } from "../playthroughChanges";
import { Button, Input, Modal } from "./primitives";
import { FinishedStatusIcon } from "./PlaythroughCard";
import {
  completionDate,
  entrySeconds,
  journalDuration,
  type TimelineRun,
} from "./journalTimeline";
import { useLibraryPractice } from "./PersonalLibraryContext";

const t = getT("dialogs");

export type PlaythroughStatusChoice = "playing" | PlaythroughCompletion;

export function CompletionPicker<T extends PlaythroughStatusChoice>({
  value,
  onChange,
  allowInProgress = false,
  disableFinish = false,
  disableFinishReason,
}: {
  value: T;
  onChange: (value: T) => void;
  allowInProgress?: boolean;
  disableFinish?: boolean;
  disableFinishReason?: string;
}) {
  const options: readonly PlaythroughStatusChoice[] = allowInProgress
    ? ["playing", "finished", "completed"]
    : ["finished", "completed"];
  return (
    <fieldset className="min-w-0">
      <legend className="mb-1.5">{t("Status")}</legend>
      <div
        className={`grid gap-1 rounded-xl border border-border bg-bg p-1 ${allowInProgress ? "grid-cols-3" : "grid-cols-2"}`}
      >
        {options.map((option) => {
          const disabled = disableFinish && option !== "playing";
          return (
            <label
              key={option}
              title={disabled ? disableFinishReason : undefined}
              className={`flex ${disabled ? "cursor-not-allowed opacity-45" : "cursor-pointer"}`}
            >
              <input
                type="radio"
                name="completion"
                value={option}
                disabled={disabled}
                aria-description={disabled ? disableFinishReason : undefined}
                checked={value === option}
                onChange={() => onChange(option as T)}
                className="peer sr-only"
              />
              <span className="flex min-h-9 flex-1 items-center justify-center gap-2 rounded-lg border border-transparent px-2 py-1 text-center text-[13px] font-medium text-text-muted transition hover:bg-surface-hover hover:text-text peer-checked:border-accent/40 peer-checked:bg-accent-tint peer-checked:text-accent-ink peer-focus-visible:ring-2 peer-focus-visible:ring-accent">
                {option === "playing" ? (
                  <Play
                    size={15}
                    fill="currentColor"
                    className="shrink-0"
                    aria-hidden="true"
                  />
                ) : (
                  <FinishedStatusIcon
                    completion={option}
                    size={15}
                    className="shrink-0"
                  />
                )}
                {gameStatusLabel(option)}
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

export function PlaythroughForm({
  run,
  from,
  nameSuggestion,
  firstName,
  now,
  showDays,
  onClose,
  onCommit,
}: {
  run: TimelineRun;
  from?: number;
  nameSuggestion: string;
  firstName: string;
  now: number;
  showDays: boolean;
  onClose: () => void;
  onCommit: (change: PlaythroughChange) => void;
}) {
  const practice = useLibraryPractice();
  const [name, setName] = useState("");
  const [finish, setFinish] = useState(false);
  const [completion, setCompletion] = useState(run.completion);
  const { sessions } = run;
  const range = (id?: number) =>
    new Set(
      sessions
        .slice(0, sessions.findIndex((s) => s.id === id) + 1)
        .map((s) => s.id),
    );
  const [selected, setSelected] = useState(() => range(from));
  const picked = sessions.filter((s) => selected.has(s.id));
  const rest = sessions.filter((s) => !selected.has(s.id));
  const seconds = picked.reduce((n, s) => n + entrySeconds(s, now), 0);
  const last = rest[0];
  const canFinish =
    !run.completedAt && !!last && !rest.some((s) => "checkpointedAt" in s);
  const consecutive = picked.every((s, i) => s === sessions[i]);
  const suggested =
    !rest.length && !run.archived && !run.completedAt && run.id === null
      ? firstName
      : nameSuggestion;
  const title = name.trim() || suggested;
  const part = (
    label: string,
    total: number,
    count: number,
    highlight = false,
  ) => (
    <div
      className={`min-w-0 flex-1 rounded-xl border p-3 ${highlight ? "border-accent/30 bg-accent-tint" : "border-border bg-surface-hover"}`}
    >
      <p className="truncate text-[13px]" title={label}>
        {label}
      </p>
      <div
        className={`my-1 text-lg font-bold tabular-nums ${highlight ? "text-accent-ink" : ""}`}
      >
        {journalDuration(total, showDays)}
      </div>
      <p className="text-xs text-text-muted">
        {t("{{count}} sessions", { count })}
      </p>
    </div>
  );
  return (
    <Modal
      title={t("New playthrough")}
      labelId="journal-create-title"
      size="md"
      onClose={onClose}
      dataTour={practice ? "demo-new-playthrough" : undefined}
      backdropDataTour={practice ? "demo-library-modal" : undefined}
    >
      <form
        className="grid gap-4 text-sm text-text"
        onSubmit={(e) => {
          e.preventDefault();
          onCommit({
            kind: "start",
            source: run.id,
            name: title,
            sessions: [...selected],
            completion: finish && canFinish ? completion : undefined,
            finishPrevious:
              finish && canFinish
                ? completionDate(last) + "T12:00:00.000Z"
                : undefined,
          });
        }}
      >
        <label className="grid gap-2">
          {t("Name (optional)")}
          <Input
            data-autofocus=""
            data-tour={practice ? "demo-playthrough-name" : undefined}
            aria-label={t("New playthrough name")}
            maxLength={NAME_LIMIT}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={suggested}
          />
        </label>
        {!!sessions.length && (
          <>
            <label className="grid min-w-0 gap-2">
              {t("When did you start again?")}
              <select
                className="w-full rounded-lg border border-border bg-bg p-2 text-sm"
                value={consecutive ? (picked.at(-1)?.id ?? "") : "custom"}
                onChange={(e) =>
                  setSelected(
                    range(
                      e.target.value === ""
                        ? undefined
                        : Number(e.target.value),
                    ),
                  )
                }
              >
                <option value="">{t("From the next session")}</option>
                {!consecutive && (
                  <option disabled value="custom">
                    {t("Custom selection")}
                  </option>
                )}
                {sessions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {"checkpointedAt" in s
                      ? t("Playing now")
                      : formatNumericDateTime(s.startedAt)}
                  </option>
                ))}
              </select>
            </label>
            <details>
              <summary className="cursor-pointer text-[13px] font-medium text-accent-ink">
                {t("Choose individual sessions")}
              </summary>
              <div
                data-controller-scroll
                className="mt-2 max-h-44 divide-y divide-border overflow-y-auto rounded-lg border border-border bg-bg"
              >
                {sessions.map((s) => (
                  <label
                    key={s.id}
                    className="flex cursor-pointer items-center gap-2 px-2 py-2 text-xs hover:bg-surface-hover"
                  >
                    <input
                      type="checkbox"
                      checked={selected.has(s.id)}
                      onChange={(e) => {
                        const ids = new Set(selected);
                        if (e.target.checked) ids.add(s.id);
                        else ids.delete(s.id);
                        setSelected(ids);
                      }}
                    />
                    <span>
                      {"checkpointedAt" in s
                        ? t("Playing now")
                        : formatNumericDateTime(s.startedAt)}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-text-muted">
                      {s.note}
                    </span>
                    <span>
                      {journalDuration(entrySeconds(s, now), showDays)}
                    </span>
                  </label>
                ))}
              </div>
            </details>
          </>
        )}
        <div className="flex items-center gap-3">
          {!!(
            rest.length ||
            run.archived ||
            run.id ||
            (!picked.length && run.note)
          ) && (
            <>
              {part(run.name, run.seconds - seconds, rest.length)}
              <ArrowRight size={16} className="text-text-muted" />
            </>
          )}
          {part(title, seconds, picked.length, true)}
        </div>
        {!!run.archived && (
          <p className="text-xs text-text-muted">
            {t("Archived time stays in the previous playthrough.")}
          </p>
        )}
        {canFinish && (
          <label className="flex items-center gap-2 break-words">
            <input
              type="checkbox"
              checked={finish}
              onChange={(e) => setFinish(e.target.checked)}
            />
            {t("Finish “{{name}}” on {{date}}", {
              name: run.name,
              date: formatNumericDate(completionDate(last) + "T12:00:00"),
            })}
          </label>
        )}
        {canFinish && finish && (
          <CompletionPicker value={completion} onChange={setCompletion} />
        )}
        <p className="text-[13px] leading-relaxed text-text-muted">
          {t("New sessions go here. Total playtime stays the same.")}
        </p>
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            {t("Cancel")}
          </Button>
          <Button
            data-tour={practice ? "demo-playthrough-create" : undefined}
            type="submit"
            variant="primary"
            icon={Plus}
            aria-label={t("Create playthrough")}
            disabled={selected.size !== picked.length}
          >
            {t("Create playthrough")}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
