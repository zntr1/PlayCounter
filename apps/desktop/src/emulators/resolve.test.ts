import { describe, expect, it } from "vitest";
import {
  accumulateObservationRuntime,
  reconcileEmulatorReadings,
} from "./resolve";
import type { EmulatorMapping, EmulatorRuntimeState } from "@playcounter/core/emulators/types";

const contentReading = {
  pid: 10,
  startedAtUnix: 20,
  exeName: "dosbox.exe",
  emulatorId: "dosbox",
  label: "DOSBox",
  reading: {
    state: "content" as const,
    content: {
      kind: "program" as const,
      value: "doom.exe",
      display: "DOOM.EXE",
      trust: "recognized" as const,
      shareable: true,
      volatile: true,
      detectionSource: "window_title" as const,
    },
  },
};

describe("emulator reconciliation", () => {
  it("deduplicates identical content and emits one lookup", () => {
    const result = reconcileEmulatorReadings({
      readings: [contentReading, { ...contentReading, pid: 11 }],
      observations: [],
      mappings: new Map(),
      runtime: new Map<string, EmulatorRuntimeState>(),
      now: 1_000,
      lookupEnabled: true,
      retryMs: 60_000,
    });
    expect(result.runningKeys).toEqual(new Set(["dosbox:program:doom.exe"]));
    expect(result.observations[0]).toMatchObject({
      detectionSource: "window_title",
    });
    expect(
      result.intents.filter((intent) => intent.type === "resolve"),
    ).toHaveLength(1);
    expect(JSON.stringify(result.intents)).not.toContain("searchHint");
  });

  it("drops stale candidates and looks up a changed platform even inside the retry window", () => {
    const reading = {
      ...contentReading,
      emulatorId: "mgba",
      reading: {
        state: "content" as const,
        content: {
          ...contentReading.reading.content,
          kind: "rom" as const,
          display: "Rayman",
          value: "rayman",
          platformHint: "gbc",
        },
      },
    };
    const input = {
      readings: [reading],
      mappings: new Map(),
      runtime: new Map<string, EmulatorRuntimeState>(),
      lookupEnabled: true,
      retryMs: 60_000,
    };
    const first = reconcileEmulatorReadings({ ...input, now: 1_000, observations: [] });
    const previous = first.observations[0];
    if (previous.kind !== "content") throw new Error("Expected content");
    reading.reading.content.platformHint = "gba";
    const result = reconcileEmulatorReadings({
      ...input,
      now: 2_000,
      observations: [{
        ...previous,
        state: "ambiguous",
        candidates: [{ id: 1, igdbId: 1, name: "Rayman", coverUrl: "", source: "igdb" }],
      }],
    });
    expect(result.observations[0]).toMatchObject({ state: "resolving", candidates: undefined });
    expect(result.intents.find((intent) => intent.type === "resolve")).toMatchObject({
      items: [{ key: previous.key, platformHint: "gba" }],
    });
  });

  it("sends only an explicitly shareable normalized search hint", () => {
    const result = reconcileEmulatorReadings({
      readings: [
        {
          pid: 12,
          startedAtUnix: 21,
          exeName: "dolphin.exe",
          emulatorId: "dolphin",
          label: "Dolphin",
          reading: {
            state: "content",
            content: {
              kind: "title_id",
              value: "g4op69",
              display: "The Sims 2: Pets",
              trust: "recognized",
              shareable: true,
              volatile: true,
              searchHint: "The Sims 2: Pets",
              shareableSearchHint: true,
            },
          },
        },
      ],
      observations: [],
      mappings: new Map(),
      runtime: new Map(),
      now: 1_000,
      lookupEnabled: true,
      retryMs: 60_000,
    });

    expect(result.intents.find((intent) => intent.type === "resolve")).toEqual({
      type: "resolve",
      items: [
        {
          key: "dolphin:title_id:g4op69",
          emulatorId: "dolphin",
          contentKind: "title_id",
          contentValue: "g4op69",
          searchHint: "The Sims 2: Pets",
        },
      ],
    });
  });

  it("honors local ignored decisions without resolving", () => {
    const ignored: EmulatorMapping = {
      contentKey: "dosbox:program:doom.exe",
      emulatorId: "dosbox",
      label: "DOSBox",
      contentKind: "program",
      contentValue: "doom.exe",
      display: "DOOM.EXE",
      trust: "recognized",
      decision: "ignored",
      confidence: "user",
      decidedAt: new Date(0).toISOString(),
      lastSeenAt: new Date(0).toISOString(),
    };
    const result = reconcileEmulatorReadings({
      readings: [contentReading],
      observations: [],
      mappings: new Map([[ignored.contentKey, ignored]]),
      runtime: new Map(),
      now: 1_000,
      lookupEnabled: true,
      retryMs: 60_000,
    });
    expect(result.intents).toEqual([]);
  });

  it("still looks up a forgotten game, for the suggestion", () => {
    const observation = {
      kind: "content" as const,
      key: "dosbox:program:doom.exe",
      emulatorId: "dosbox",
      label: "DOSBox",
      hostExeName: "dosbox.exe",
      contentKind: "program" as const,
      contentValue: "doom.exe",
      display: "DOOM.EXE",
      trust: "recognized" as const,
      shareable: true,
      state: "unknown" as const,
      autoResolve: false,
      detectedAt: new Date(0).toISOString(),
    };
    const result = reconcileEmulatorReadings({
      readings: [contentReading],
      observations: [observation],
      mappings: new Map(),
      runtime: new Map(),
      now: 120_000,
      lookupEnabled: true,
      retryMs: 60_000,
    });

    expect(result.intents.some((intent) => intent.type === "resolve")).toBe(
      true,
    );
    expect(result.observations[0]).toMatchObject({
      key: observation.key,
      state: "resolving",
      autoResolve: false,
    });
  });

  it.each([
    {
      initialKind: "program" as const,
      initialValue: "doom.exe",
      initialKey: "dosbox:program:doom.exe",
    },
    {
      initialKind: "conf" as const,
      initialValue: "doom",
      initialKey: "dosbox:conf:doom",
    },
  ])(
    "retires an equivalent DOSBox $initialKind startup picker when the title resolves",
    ({ initialKind, initialValue, initialKey }) => {
      const runtime = new Map<string, EmulatorRuntimeState>();
      const initial = reconcileEmulatorReadings({
        readings: [
          {
            ...contentReading,
            reading: {
              state: "content" as const,
              content: {
                ...contentReading.reading.content,
                kind: initialKind,
                value: initialValue,
              },
            },
          },
        ],
        observations: [],
        mappings: new Map(),
        runtime,
        now: 1_000,
        lookupEnabled: true,
        retryMs: 60_000,
      });
      expect(initial.observations).toHaveLength(1);
      expect(initial.observations[0]).toMatchObject({ key: initialKey });
      runtime.clear();

      const resolvedKey = "dosbox:program:doom";
      const mapping: EmulatorMapping = {
        contentKey: resolvedKey,
        emulatorId: "dosbox",
        label: "DOSBox",
        contentKind: "program",
        contentValue: "doom",
        display: "DOOM",
        trust: "recognized",
        decision: "game",
        gameId: 42,
        gameName: "Doom",
        source: "igdb",
        confidence: "curated",
        decidedAt: new Date(0).toISOString(),
        lastSeenAt: new Date(0).toISOString(),
      };
      const resolved = reconcileEmulatorReadings({
        readings: [
          {
            ...contentReading,
            reading: {
              state: "content" as const,
              content: {
                ...contentReading.reading.content,
                value: "doom",
                display: "DOOM",
              },
            },
          },
        ],
        observations: initial.observations.map((observation) => ({
          ...observation,
          endedAt: new Date(1_500).toISOString(),
        })),
        mappings: new Map([[resolvedKey, mapping]]),
        runtime,
        now: 2_000,
        lookupEnabled: true,
        retryMs: 60_000,
      });

      expect(resolved.observations).toEqual([]);
      expect(resolved.intents).toContainEqual({
        type: "match",
        mapping: { ...mapping, detectionSource: "window_title" },
      });
    },
  );

  it("keeps a genuinely different DOSBox game available for resolution", () => {
    const runtime = new Map<string, EmulatorRuntimeState>();
    const initial = reconcileEmulatorReadings({
      readings: [contentReading],
      observations: [],
      mappings: new Map(),
      runtime,
      now: 1_000,
      lookupEnabled: true,
      retryMs: 60_000,
    });
    const switched = reconcileEmulatorReadings({
      readings: [
        {
          ...contentReading,
          reading: {
            state: "content" as const,
            content: {
              ...contentReading.reading.content,
              value: "duke3d",
              display: "DUKE3D",
            },
          },
        },
      ],
      observations: initial.observations,
      mappings: new Map(),
      runtime,
      now: 2_000,
      lookupEnabled: true,
      retryMs: 60_000,
    });

    expect(switched.observations.map((observation) => observation.key)).toEqual(
      ["dosbox:program:doom.exe", "dosbox:program:duke3d"],
    );
  });

  it("accumulates unresolved runtime across checkpoints and stop", () => {
    const observation = {
      kind: "content" as const,
      key: "dosbox:program:doom.exe",
      emulatorId: "dosbox",
      label: "DOSBox",
      hostExeName: "dosbox.exe",
      contentKind: "program" as const,
      contentValue: "doom.exe",
      display: "DOOM.EXE",
      trust: "recognized" as const,
      shareable: true,
      state: "unknown" as const,
      detectedAt: new Date(0).toISOString(),
      runningSince: new Date(0).toISOString(),
    };
    const checkpoint = accumulateObservationRuntime(
      [observation],
      new Set([observation.key]),
      60_000,
    )[0];
    const stopped = accumulateObservationRuntime(
      [checkpoint],
      new Set(),
      90_000,
    )[0];
    expect(stopped).toMatchObject({
      trackedSeconds: 90,
      endedAt: new Date(90_000).toISOString(),
    });
    expect("runningSince" in stopped).toBe(false);
  });
});

describe("emulator host notice dismissal", () => {
  const unidentifiedReading = {
    pid: 30,
    startedAtUnix: 40,
    exeName: "pcsx2-qt.exe",
    emulatorId: "pcsx2",
    label: "PCSX2",
    reading: { state: "unidentified" as const, reason: "no-signal" as const },
  };
  const dismissedNotice = {
    kind: "host-notice" as const,
    key: "pcsx2:host:pcsx2-qt.exe",
    emulatorId: "pcsx2",
    label: "PCSX2",
    hostExeName: "pcsx2-qt.exe",
    reason: "no-signal" as const,
    detectedAt: "2026-12-05T10:00:00.000Z",
    dismissedAt: "2026-12-05T10:01:00.000Z",
  };
  const reconcile = (observation: typeof dismissedNotice & { endedAt?: string }) =>
    reconcileEmulatorReadings({
      readings: [unidentifiedReading],
      observations: [observation],
      mappings: new Map(),
      runtime: new Map<string, EmulatorRuntimeState>(),
      now: Date.parse("2026-12-05T10:05:00.000Z"),
      lookupEnabled: true,
      retryMs: 60_000,
    });

  it("stays dismissed while the emulator keeps running without a game", () => {
    const notice = reconcile(dismissedNotice).observations.find(
      (observation) => observation.key === dismissedNotice.key,
    );
    expect(notice).toMatchObject({ dismissedAt: dismissedNotice.dismissedAt });
  });

  it("shows again once the emulator runs without a game after the notice ended", () => {
    const notice = reconcile({
      ...dismissedNotice,
      endedAt: "2026-12-05T10:02:00.000Z",
    }).observations.find(
      (observation) => observation.key === dismissedNotice.key,
    );
    expect(notice).toBeDefined();
    expect(notice).not.toHaveProperty("endedAt");
    expect(notice).not.toHaveProperty("dismissedAt", expect.anything());
  });
});
