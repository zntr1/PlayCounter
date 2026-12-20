import {
  COUNT_LIMIT,
  COUNTER_LIMIT,
  COUNTER_NAME_LIMIT,
  counterName,
  orderedCounters,
  sameCounterName,
} from "@playcounter/core/counters";
import type { Session } from "@playcounter/shared";
import clsx from "clsx";
import { Plus, X } from "lucide-react";
import { useId, useState } from "react";
import { appLocale, getT } from "../../i18n";
import { validSessionCount } from "../../sessionEdits";
import { Button, IconButton, Input, Switch } from "../primitives";
import { useGameJournal } from "../useGameJournal";
import { CountButtons, CounterIcon } from "./CounterParts";

const t = getT("history");
const games = getT("games");
const nowPlaying = getT("nowPlaying");

type Draft = { id: string; name: string; shown: boolean };

/** Drafts stay in the dialog until Save. Include hidden counters, but drop
 *  edits to counters removed from the game while the dialog was open. */
export function useSessionCountEdits(session: Session) {
  const [values, setValues] = useState<Record<string, string>>({});
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const counters = orderedCounters(useGameJournal(session));
  const field = (id: string, saved: number) => {
    const text = values[id] ?? String(saved);
    const value = Number(text);
    const valid = /^\d+$/.test(text) && validSessionCount(value);
    return { id, text, value, valid, changed: value !== saved };
  };
  const fields = counters.map((counter) => ({
    ...field(counter.id, session.counts?.[counter.id] ?? 0),
    name: counterName(counter),
  }));
  const pending = drafts.map((draft, index) => {
    const match = (other: { name: string }) =>
      sameCounterName(other.name, draft.name);
    const duplicate = draft.name.trim()
      ? (fields.find(match) ?? drafts.slice(0, index).find(match))
      : undefined;
    return { ...field(draft.id, 0), ...draft, duplicate };
  });
  const changes = Object.fromEntries(
    fields.filter((f) => f.changed).map(({ id, value }) => [id, value]),
  );
  const additions = pending.map(({ name, value, shown }) => ({
    name: name.trim(),
    value,
    shown,
  }));
  const total = fields.length + pending.length;
  return {
    fields,
    pending,
    changes,
    additions,
    total,
    valid:
      total <= COUNTER_LIMIT &&
      fields.every((f) => f.valid) &&
      pending.every((f) => f.valid && f.name.trim() && !f.duplicate),
    changed: additions.length > 0 || Object.keys(changes).length > 0,
    setCount: (id: string, text: string) =>
      setValues((current) => ({ ...current, [id]: text })),
    add: () => {
      const draft = { id: crypto.randomUUID(), name: "", shown: false };
      setDrafts((current) => [...current, draft]);
    },
    update: (id: string, patch: Partial<Pick<Draft, "name" | "shown">>) =>
      setDrafts((current) =>
        current.map((d) => (d.id === id ? { ...d, ...patch } : d)),
      ),
    remove: (id: string) =>
      setDrafts((current) => current.filter((d) => d.id !== id)),
  };
}

export function SessionCountFields({
  edits,
  focusCounterId,
}: {
  edits: ReturnType<typeof useSessionCountEdits>;
  focusCounterId?: string;
}) {
  const ids = useId();
  const { fields, pending, total, setCount } = edits;
  const inputId = (id: string) => `${ids}-value-${id}`;
  const countInput = ({
    id,
    text,
    value,
    valid,
    name,
  }: (typeof fields)[number]) => (
    <>
      <Input
        id={inputId(id)}
        type="number"
        inputMode="numeric"
        min={0}
        max={COUNT_LIMIT}
        required
        value={text}
        aria-label={name.trim() || t("New counter")}
        aria-invalid={!valid}
        aria-describedby={valid ? undefined : `${inputId(id)}-error`}
        data-autofocus={id === focusCounterId || undefined}
        onFocus={(event) => event.currentTarget.select()}
        onChange={(event) => setCount(id, event.target.value)}
        className="w-24 shrink-0 px-2 py-1.5 text-center font-mono font-semibold tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none"
      />
      <CountButtons
        counter={{ name: name.trim() || t("New counter") }}
        titles={{
          addTitle: nowPlaying("Add one"),
          undoTitle: nowPlaying("Take one back"),
        }}
        canUndo={valid && value > 0}
        canAdd={valid && value < COUNT_LIMIT}
        onCount={(delta) => setCount(id, String(value + delta))}
      />
    </>
  );
  const countError = (id: string) => (
    <p
      id={`${inputId(id)}-error`}
      aria-live="polite"
      className="mt-1 text-xs text-danger"
    >
      {t("Enter a whole number from 0 to {{max}}.", {
        max: COUNT_LIMIT.toLocaleString(appLocale()),
      })}
    </p>
  );
  return (
    <fieldset aria-labelledby={ids} className="mt-4 min-w-0">
      <div className="flex items-center justify-between gap-2">
        <span
          id={ids}
          className="text-[11px] font-semibold uppercase tracking-[0.12em] text-text-faint"
        >
          {t("Counters for this session")}
        </span>
        {total >= COUNTER_LIMIT ? (
          <span
            className={clsx(
              "text-xs",
              total > COUNTER_LIMIT ? "text-danger" : "text-text-muted",
            )}
          >
            {t("Up to {{limit}} counters per game", { limit: COUNTER_LIMIT })}
          </span>
        ) : (
          <Button
            variant="ghost"
            icon={Plus}
            className="gap-1 px-2 py-1.5 text-xs text-accent-ink"
            disabled={pending.some((draft) => !draft.name.trim())}
            onClick={edits.add}
          >
            {games("Add counter")}
          </Button>
        )}
      </div>
      {pending.map((draft) => {
        const { id, name, duplicate } = draft;
        const focusCount = () => {
          // Never copy the draft's zero over a count that already exists.
          if (duplicate) edits.remove(id);
          document.getElementById(inputId(duplicate?.id ?? id))?.focus();
        };
        return (
          <div
            key={id}
            role="group"
            aria-label={name.trim() || t("New counter")}
            className="mt-2 rounded-lg border border-accent/60 bg-accent-tint px-3 py-2"
          >
            <div className="flex flex-wrap items-center gap-2">
              <Input
                autoFocus
                required
                maxLength={COUNTER_NAME_LIMIT}
                aria-label={t("New counter")}
                placeholder={nowPlaying("New counter, for example Wins")}
                value={name}
                onChange={(event) =>
                  edits.update(id, { name: event.target.value })
                }
                onKeyDown={(event) => {
                  if (event.nativeEvent.isComposing) return;
                  if (
                    event.key === "Enter" ||
                    (duplicate && event.key === "Tab" && !event.shiftKey)
                  ) {
                    event.preventDefault();
                    if (name.trim()) focusCount();
                  }
                }}
                className="min-w-40 flex-1 py-1.5"
              />
              {duplicate ? (
                <button
                  type="button"
                  className="text-sm font-medium text-accent-ink underline"
                  onClick={focusCount}
                >
                  {t("Use existing counter")}
                </button>
              ) : (
                <>
                  {countInput(draft)}
                  <label
                    className="mx-2 flex cursor-pointer items-center gap-2 text-xs text-text-muted"
                    title={games("Show in the live timer and on Now Playing")}
                  >
                    <Switch
                      checked={draft.shown}
                      onChange={(event) =>
                        edits.update(id, { shown: event.target.checked })
                      }
                    />
                    {t("Show while playing")}
                  </label>
                </>
              )}
              <IconButton
                icon={X}
                title={games("Remove")}
                aria-label={games("Remove")}
                onClick={() => edits.remove(id)}
              />
            </div>
            {duplicate ? (
              <p role="status" className="mt-1 text-xs text-text-muted">
                {games("A counter with this name already exists.")}
              </p>
            ) : !draft.valid ? (
              countError(id)
            ) : null}
          </div>
        );
      })}
      <div className="mt-2 grid gap-2 md:grid-cols-2">
        {fields.map((field) => (
          <div
            key={field.id}
            className={clsx(
              "rounded-lg border bg-surface-hover px-3 py-2",
              !field.valid
                ? "border-danger"
                : field.changed
                  ? "border-accent/60"
                  : "border-border",
            )}
          >
            <div className="flex items-center gap-2">
              <label
                htmlFor={inputId(field.id)}
                className="flex min-w-0 flex-1 items-center gap-2 text-sm font-medium"
              >
                <CounterIcon counter={field} />
                <span className="truncate" title={field.name}>
                  {field.name}
                </span>
              </label>
              {countInput(field)}
            </div>
            {!field.valid ? countError(field.id) : null}
          </div>
        ))}
      </div>
    </fieldset>
  );
}
