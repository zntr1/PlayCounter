import type { Session } from "@playcounter/shared";
import { Skull } from "lucide-react";
import {
  DEATHS_COUNTER_ID,
  counterName,
  orderedCounters,
} from "@playcounter/core/counters";
import { getT } from "../../i18n";
import { useGameJournal } from "../useGameJournal";

const t = getT("history");

type Props = {
  session: Session;
  onEdit?: (session: Session, counterId: string) => void;
};

/** A session's counts on its History row: Deaths as a skull, the others with
 *  their name. Only counters above 0, in the order everywhere. */
export function SessionCountChips({ session, onEdit }: Props) {
  if (!session.counts) return null;
  return <Chips session={session} counts={session.counts} onEdit={onEdit} />;
}

function Chips({
  session,
  counts,
  onEdit,
}: Props & { counts: Record<string, number> }) {
  const journal = useGameJournal(session);
  const chips = orderedCounters(journal).filter(
    (counter) => (counts[counter.id] ?? 0) > 0,
  );
  return (
    <>
      {chips.map((counter) => {
        const name = counterName(counter);
        const count = counts[counter.id];
        const plainDeaths =
          counter.id === DEATHS_COUNTER_ID && counter.name === undefined;
        const label = t("{{counter}} in this session: {{value}}", {
          counter: name,
          value: count,
        });
        const title = onEdit ? `${label} · ${t("Edit session")}` : label;
        return (
          <button
            key={counter.id}
            type="button"
            disabled={!onEdit}
            title={title}
            aria-label={title}
            onClick={() => onEdit?.(session, counter.id)}
            className="inline-flex items-center gap-1 rounded-full border border-border bg-surface-hover px-1.5 py-px text-[11.5px] font-semibold text-text/85 enabled:hover:border-accent/60 enabled:hover:text-accent-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
          >
            {plainDeaths ? (
              <Skull size={12} aria-hidden />
            ) : (
              <span className="max-w-[140px] truncate">{name}</span>
            )}
            <b className="font-mono tabular-nums">{count}</b>
          </button>
        );
      })}
    </>
  );
}
