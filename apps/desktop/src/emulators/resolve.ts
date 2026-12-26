import type { EmulatorResolveRequest } from "@playcounter/shared";
import { contentKey } from "@playcounter/core/emulators/signals";
import type {
  EmulatorContentObservation,
  EmulatorContentSignal,
  EmulatorMapping,
  EmulatorObservation,
  EmulatorReading,
  EmulatorRuntimeState,
} from "@playcounter/core/emulators/types";
import {
  MIN_SESSION_DURATION_SECONDS,
  isPersistableSession,
} from "@playcounter/core/sessionPersistence";
import { getT } from "../i18n";

const t = getT("emulators");

export type EmulatorIntent =
  | { type: "match"; mapping: EmulatorMapping }
  | { type: "resolve"; items: EmulatorResolveRequest["items"] }
  | { type: "observe"; observation: EmulatorObservation }
  | { type: "drop-observation"; key: string };

type ReadingInput = {
  pid: number;
  startedAtUnix: number;
  exeName: string;
  emulatorId: string;
  label: string;
  reading: EmulatorReading;
};

type EffectiveContent = Omit<ReadingInput, "reading"> & {
  content: EmulatorContentSignal;
};

function dosboxIdentityStem(value: string) {
  return value.replace(/\.(?:exe|com|bat|conf)$/i, "");
}

function isEquivalentDosboxStartupIdentity(
  previous: EmulatorObservation | undefined,
  current: EffectiveContent,
): previous is EmulatorContentObservation {
  if (
    previous?.kind !== "content" ||
    previous.emulatorId !== "dosbox" ||
    current.emulatorId !== "dosbox" ||
    previous.trust !== "recognized" ||
    current.content.trust !== "recognized" ||
    !["program", "conf"].includes(previous.contentKind) ||
    !["program", "conf"].includes(current.content.kind)
  ) {
    return false;
  }
  return (
    dosboxIdentityStem(previous.contentValue) ===
    dosboxIdentityStem(current.content.value)
  );
}

function migrateDosboxStartupObservation(
  stale: EmulatorContentObservation,
  key: string,
  current: EffectiveContent,
): EmulatorContentObservation {
  return {
    ...stale,
    key,
    emulatorId: current.emulatorId,
    label: current.label,
    hostExeName: current.exeName,
    contentKind: current.content.kind,
    contentValue: current.content.value,
    display: current.content.display,
    trust: current.content.trust,
    shareable: current.content.shareable,
    detectionSource: current.content.detectionSource,
    searchHint: current.content.searchHint,
    shareableSearchHint: current.content.shareableSearchHint,
    state: current.content.shareable ? "resolving" : "unknown",
    candidates: undefined,
    lastCheckedAt: undefined,
    endedAt: undefined,
  };
}

export function reconcileEmulatorReadings(input: {
  readings: ReadingInput[];
  observations: readonly EmulatorObservation[];
  mappings: ReadonlyMap<string, EmulatorMapping>;
  runtime: Map<string, EmulatorRuntimeState>;
  now: number;
  lookupEnabled: boolean;
  /** Emulators the server does not know yet. */
  unsupportedEmulators?: ReadonlySet<string>;
  retryMs: number;
}) {
  const observationMap = new Map(
    input.observations.map((observation) => [observation.key, observation]),
  );
  const currentRuntimeKeys = new Set<string>();
  const effective: EffectiveContent[] = [];
  const unidentified: ReadingInput[] = [];

  const keepPrevious = (
    reading: Omit<ReadingInput, "reading">,
    key: string,
  ) => {
    const mapping = input.mappings.get(key);
    const observation = observationMap.get(key);
    if (mapping) {
      effective.push({
        ...reading,
        content: {
          kind: mapping.contentKind,
          value: mapping.contentValue,
          display: mapping.display,
          trust: mapping.trust,
          shareable:
            mapping.trust === "recognized" && mapping.contentKind !== "folder",
          volatile: true,
          detectionSource: mapping.detectionSource,
        },
      });
    } else if (observation?.kind === "content") {
      effective.push({
        ...reading,
        content: observationToSignal(observation),
      });
    }
  };

  for (const item of input.readings) {
    const runtimeKey = `${item.emulatorId}:${item.pid}:${item.startedAtUnix}`;
    currentRuntimeKeys.add(runtimeKey);
    const previous = input.runtime.get(runtimeKey);
    if (item.reading.state === "content") {
      const key = contentKey({
        emulatorId: item.emulatorId,
        contentKind: item.reading.content.kind,
        contentValue: item.reading.content.value,
      });
      input.runtime.set(runtimeKey, { idleCount: 0, lastContentKey: key });
      effective.push({ ...item, content: item.reading.content });
      continue;
    }

    const idleCount = (previous?.idleCount ?? 0) + 1;
    if (previous?.lastContentKey && idleCount < 2) {
      input.runtime.set(runtimeKey, { ...previous, idleCount });
      keepPrevious(item, previous.lastContentKey);
    } else {
      input.runtime.set(runtimeKey, { idleCount });
      if (item.reading.state === "unidentified") unidentified.push(item);
    }
  }

  for (const [runtimeKey, previous] of [...input.runtime]) {
    if (currentRuntimeKeys.has(runtimeKey)) continue;
    const idleCount = previous.idleCount + 1;
    if (previous.lastContentKey && idleCount < 2) {
      const [emulatorId, pidText, startedAtText] = runtimeKey.split(":");
      keepPrevious(
        {
          emulatorId,
          pid: Number(pidText),
          startedAtUnix: Number(startedAtText),
          exeName: "",
          label:
            input.mappings.get(previous.lastContentKey)?.label ?? t("Emulator"),
        },
        previous.lastContentKey,
      );
      input.runtime.set(runtimeKey, { ...previous, idleCount });
    } else {
      input.runtime.delete(runtimeKey);
    }
  }

  const groups = new Map<
    string,
    { item: EffectiveContent; pids: Set<number> }
  >();
  for (const item of effective) {
    const key = contentKey({
      emulatorId: item.emulatorId,
      contentKind: item.content.kind,
      contentValue: item.content.value,
    });
    const group = groups.get(key) ?? { item, pids: new Set<number>() };
    group.pids.add(item.pid);
    groups.set(key, group);
  }

  const intents: EmulatorIntent[] = [];
  const runningKeys = new Set(groups.keys());
  for (const [key, group] of groups) {
    const staleAliases = [...observationMap.entries()].filter(
      ([observationKey, observation]) =>
        observationKey !== key &&
        !runningKeys.has(observationKey) &&
        isEquivalentDosboxStartupIdentity(observation, group.item),
    );
    if (staleAliases.length === 0) continue;

    const current = observationMap.get(key);
    for (const [observationKey] of staleAliases) {
      observationMap.delete(observationKey);
    }
    if (current?.kind !== "content") {
      const stale = staleAliases
        .map(([, observation]) => observation)
        .filter(
          (observation): observation is EmulatorContentObservation =>
            observation.kind === "content",
        )
        .sort(
          (left, right) =>
            Date.parse(left.detectedAt) - Date.parse(right.detectedAt),
        )[0];
      if (stale) {
        observationMap.set(
          key,
          migrateDosboxStartupObservation(stale, key, group.item),
        );
      }
    }
  }
  const resolveItems: EmulatorResolveRequest["items"] = [];
  const nowIso = new Date(input.now).toISOString();

  for (const [key, group] of groups) {
    const mapping = input.mappings.get(key);
    if (mapping?.decision === "ignored") {
      if (observationMap.delete(key))
        intents.push({ type: "drop-observation", key });
      continue;
    }
    if (
      mapping?.decision === "game" &&
      mapping.gameId !== undefined &&
      mapping.gameName
    ) {
      intents.push({
        type: "match",
        mapping: {
          ...mapping,
          detectionSource:
            group.item.content.detectionSource ?? mapping.detectionSource,
        },
      });
      if (observationMap.delete(key))
        intents.push({ type: "drop-observation", key });
      continue;
    }

    const existing = observationMap.get(key);
    const previous = existing?.kind === "content" ? existing : undefined;
    const searchHintBecameShareable = Boolean(
      group.item.content.shareableSearchHint &&
      group.item.content.searchHint &&
      (!previous?.shareableSearchHint ||
        previous.searchHint !== group.item.content.searchHint),
    );
    const platformHint = group.item.content.platformHint;
    const platformChanged = previous?.platformHint !== platformHint;
    const observation: EmulatorContentObservation = {
      kind: "content",
      key,
      emulatorId: group.item.emulatorId,
      label: group.item.label,
      hostExeName: group.item.exeName,
      contentKind: group.item.content.kind,
      contentValue: group.item.content.value,
      display: group.item.content.display,
      trust: group.item.content.trust,
      shareable: group.item.content.shareable,
      detectionSource:
        group.item.content.detectionSource ?? previous?.detectionSource,
      searchHint: group.item.content.searchHint,
      shareableSearchHint: group.item.content.shareableSearchHint,
      platformHint,
      state: platformChanged ? "unknown" : (previous?.state ?? "unknown"),
      autoResolve: previous?.autoResolve,
      candidates: platformChanged ? undefined : previous?.candidates,
      detectedAt: previous?.detectedAt ?? nowIso,
      lastCheckedAt:
        searchHintBecameShareable || platformChanged
          ? undefined
          : previous?.lastCheckedAt,
      runningSince: previous?.runningSince,
      trackedSeconds: previous?.trackedSeconds,
      countedElsewhere: previous?.countedElsewhere,
      openPlay: previous?.openPlay,
      earlierPlays: previous?.earlierPlays,
    };
    const checkedAt = observation.lastCheckedAt
      ? Date.parse(observation.lastCheckedAt)
      : Number.NEGATIVE_INFINITY;
    const canLookUp =
      observation.shareable &&
      input.lookupEnabled &&
      !input.unsupportedEmulators?.has(observation.emulatorId);
    // Nothing answers: the player can pick the game by hand.
    if (!canLookUp && observation.state === "resolving") {
      observation.state = "unknown";
    }
    if (canLookUp && input.now - checkedAt >= input.retryMs) {
      observation.state = "resolving";
      observation.lastCheckedAt = nowIso;
      resolveItems.push({
        key,
        emulatorId: observation.emulatorId,
        contentKind: observation.contentKind,
        contentValue: observation.contentValue,
        platformHint,
        searchHint: observation.shareableSearchHint
          ? observation.searchHint
          : undefined,
      });
    }
    observationMap.set(key, observation);
    intents.push({ type: "observe", observation });
  }

  for (const item of unidentified) {
    const key = `${item.emulatorId}:host:${item.exeName}`.toLowerCase();
    const previous = observationMap.get(key);
    const notice: EmulatorObservation = {
      kind: "host-notice",
      key,
      emulatorId: item.emulatorId,
      label: item.label,
      hostExeName: item.exeName,
      reason:
        item.reading.state === "unidentified"
          ? item.reading.reason
          : "no-signal",
      detectedAt: previous?.detectedAt ?? nowIso,
      // A dismissal holds for this stretch only. Once the notice ended (the
      // emulator closed or loaded a game), the next unidentified run shows it.
      dismissedAt:
        previous?.kind === "host-notice" && !previous.endedAt
          ? previous.dismissedAt
          : undefined,
    };
    observationMap.set(key, notice);
    intents.push({ type: "observe", observation: notice });
  }

  for (const [key, observation] of observationMap) {
    if (observation.kind === "content" && !runningKeys.has(key)) {
      observationMap.set(key, {
        ...observation,
        endedAt: observation.endedAt ?? nowIso,
      });
    }
    if (
      observation.kind === "host-notice" &&
      !unidentified.some(
        (item) =>
          `${item.emulatorId}:host:${item.exeName}`.toLowerCase() === key,
      )
    ) {
      observationMap.set(key, {
        ...observation,
        endedAt: observation.endedAt ?? nowIso,
      });
    }
  }

  if (resolveItems.length > 0) {
    intents.push({ type: "resolve", items: resolveItems.slice(0, 20) });
  }
  return {
    intents,
    observations: [...observationMap.values()],
    runningKeys,
  };
}

/** Which of the sent items the server's "Bad Request" is about, and which
 *  emulators it does not know. One bad item fails the whole request. */
export function rejectedLookups<Item extends { emulatorId: string }>(
  errorBody: unknown,
  items: readonly Item[],
) {
  const rejected = new Set<Item>();
  const unsupported = new Set<string>();
  const issues = (errorBody as { issues?: unknown } | null | undefined)?.issues;
  for (const issue of Array.isArray(issues) ? issues : []) {
    const [list, index, field] = String(issue?.path).split(".");
    const item = list === "items" ? items[Number(index)] : undefined;
    if (!item) continue;
    rejected.add(item);
    if (field === "emulatorId") unsupported.add(item.emulatorId);
  }
  return { rejected, unsupported };
}

/** Whether there is something to pick now. A forgotten game that is closed
 *  waits until it runs again, unless it has time to save. */
export function needsPick(observation: EmulatorContentObservation) {
  return (
    observation.autoResolve !== false ||
    !observation.endedAt ||
    finishedPlays(observation, Date.parse(observation.endedAt)).length > 0
  );
}

/** Older plays stay in trackedSeconds, without their own times. */
const MAX_EARLIER_PLAYS = 100;

/** The observation once its open play is over. */
export function finishOpenPlay(
  observation: EmulatorContentObservation,
  endedAt: string,
): EmulatorContentObservation {
  const { runningSince: _runningSince, openPlay, ...rest } = observation;
  const seconds = openPlay
    ? (observation.trackedSeconds ?? 0) - openPlay.earlierSeconds
    : 0;
  if (!openPlay || !(seconds > 0)) return rest;
  return {
    ...rest,
    earlierPlays: [
      ...(observation.earlierPlays ?? []),
      { startedAt: openPlay.startedAt, endedAt, seconds },
    ].slice(-MAX_EARLIER_PLAYS),
  };
}

/** What was played before the open play, as the sessions it makes. Time
 *  without times of its own ends where the first play that has them starts. */
export function finishedPlays(
  observation: EmulatorContentObservation,
  now: number,
): { startedAt: string; endedAt: string; seconds: number }[] {
  const open = observation.endedAt ? undefined : observation.openPlay;
  const waited = open
    ? open.earlierSeconds
    : creditableSeconds(observation, now);
  if (!observation.endedAt && waited < MIN_SESSION_DURATION_SECONDS) return [];
  const plays = (observation.earlierPlays ?? []).map((play) => ({
    ...play,
    seconds: Math.round(play.seconds),
  }));
  const untimed = Math.round(
    waited -
      (observation.earlierPlays ?? []).reduce(
        (sum, play) => sum + play.seconds,
        0,
      ),
  );
  const untimedEnd =
    plays[0]?.startedAt ??
    observation.endedAt ??
    open?.startedAt ??
    new Date(now).toISOString();
  return [
    {
      startedAt: new Date(
        Date.parse(untimedEnd) - untimed * 1000,
      ).toISOString(),
      endedAt: untimedEnd,
      seconds: untimed,
    },
    ...plays,
  ].filter((play) => isPersistableSession({ durationSeconds: play.seconds }));
}

export function accumulateObservationRuntime(
  observations: readonly EmulatorObservation[],
  runningKeys: ReadonlySet<string>,
  now: number,
  checkpointMs = 60_000,
) {
  const nowIso = new Date(now).toISOString();
  return observations.map((seen): EmulatorObservation => {
    if (seen.kind !== "content") return seen;
    let observation = seen;
    if (runningKeys.has(observation.key)) {
      if (!observation.runningSince || !observation.openPlay) {
        observation = {
          ...observation,
          openPlay: {
            startedAt: observation.runningSince ?? nowIso,
            earlierSeconds: observation.trackedSeconds ?? 0,
          },
        };
      }
      if (!observation.runningSince) {
        return { ...observation, runningSince: nowIso, endedAt: undefined };
      }
      const since = Date.parse(observation.runningSince);
      const elapsed = Number.isFinite(since) ? now - since : 0;
      if (elapsed >= checkpointMs) {
        return {
          ...observation,
          trackedSeconds: (observation.trackedSeconds ?? 0) + elapsed / 1000,
          runningSince: nowIso,
          endedAt: undefined,
        };
      }
      return observation.endedAt
        ? { ...observation, endedAt: undefined }
        : observation;
    }
    if (!observation.runningSince) return observation;
    const since = Date.parse(observation.runningSince);
    const elapsed = Number.isFinite(since) ? Math.max(0, now - since) : 0;
    const endedAt = observation.endedAt ?? nowIso;
    return {
      ...finishOpenPlay(
        {
          ...observation,
          trackedSeconds: (observation.trackedSeconds ?? 0) + elapsed / 1000,
        },
        endedAt,
      ),
      endedAt,
    };
  });
}

export function creditableSeconds(
  observation: EmulatorContentObservation,
  now: number,
) {
  const since = observation.runningSince
    ? Date.parse(observation.runningSince)
    : Number.NaN;
  const openSeconds = Number.isFinite(since)
    ? Math.max(0, now - since) / 1000
    : 0;
  return Math.round((observation.trackedSeconds ?? 0) + openSeconds);
}

function observationToSignal(
  observation: EmulatorContentObservation,
): EmulatorContentSignal {
  return {
    kind: observation.contentKind,
    value: observation.contentValue,
    display: observation.display,
    trust: observation.trust,
    shareable: observation.shareable,
    volatile: true,
    detectionSource: observation.detectionSource,
    searchHint: observation.searchHint,
    shareableSearchHint: observation.shareableSearchHint,
    platformHint: observation.platformHint,
  };
}
