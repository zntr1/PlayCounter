import type { LocalRecord } from "./changes";
import { contentHash } from "./hash";
import { eachSavedRecord, recordId } from "./records";

type Remembered = { hash: string; live: boolean; at?: number };

/** Ticks while something runs: software time, the time of an unrecognized
 *  emulator game, the time of an app waiting in Discovered. */
function ticksWhileRunning(kind: string, content: unknown) {
  if (kind === "tool-time" || kind === "emulator-seen") return true;
  return (
    kind === "file" &&
    typeof content === "object" &&
    content !== null &&
    (content as { state?: unknown }).state !== "matched"
  );
}

function sessionStart(kind: string, content: unknown) {
  if (kind !== "session" || typeof content !== "object" || content === null) {
    return undefined;
  }
  const startedAt = Date.parse(
    String((content as { startedAt?: unknown }).startedAt),
  );
  return Number.isFinite(startedAt) ? startedAt : undefined;
}

/**
 * Reads a PC's saved data as the account's records. The app never changes a
 * saved entry in place (persistence.ts), so the mark of an entry is worked
 * out once and remembered for as long as the entry lives: a run over a
 * library where nothing changed costs a lookup per entry.
 */
export function createLocalRecordReader() {
  const remembered = new WeakMap<object, Remembered>();
  return function read(
    saved: Record<string, unknown>,
    options: {
      /** The totals this PC folded travel only with its first upload. */
      folded: boolean;
    },
  ) {
    const records = new Map<string, LocalRecord>();
    const heldBack = new Set<string>();
    eachSavedRecord(saved, {
      record(kind, key, content, source) {
        if (kind === "folded" && !options.folded) return;
        let known = source && remembered.get(source);
        if (!known) {
          const value = content();
          const at = sessionStart(kind, value);
          known = {
            hash: contentHash(value),
            live: ticksWhileRunning(kind, value),
            ...(at === undefined ? {} : { at }),
          };
          if (source) remembered.set(source, known);
        }
        records.set(recordId(kind, key), { kind, key, content, ...known });
      },
      heldBack(kind, key) {
        heldBack.add(recordId(kind, key));
      },
    });
    return { records, heldBack };
  };
}
