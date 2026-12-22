import type { Session } from "@playcounter/shared";
import type { EmulatorMapping } from "@playcounter/core/emulators/types";
import { ownGamesFromState } from "@playcounter/core/library/ownGames";
import { beforeEach, describe, expect, it } from "vitest";
import { useAppStore } from "../store";
import { myGamesKeys } from "./myGamesKeys";

/* A game linked to an emulator is in My Games, also when PlayCounter cannot
 * start it: BlueStacks games are tracked, but only BlueStacks opens them. */

const mapping = (
  emulatorId: string,
  overrides: Partial<EmulatorMapping> = {},
): EmulatorMapping => ({
  contentKey: `${emulatorId}:title_id:one`,
  emulatorId,
  label: emulatorId,
  contentKind: "title_id",
  contentValue: "one",
  display: "One",
  trust: "recognized",
  decision: "game",
  gameId: 42,
  igdbId: 420,
  gameName: "Subway Surfers",
  source: "igdb",
  confidence: "user",
  decidedAt: "2026-12-20T09:00:00.000Z",
  lastSeenAt: "2026-12-20T10:00:00.000Z",
  ...overrides,
});
const session = (emulatorId: string): Session => ({
  id: 1,
  gameId: 42,
  igdbId: 420,
  source: "igdb",
  gameName: "Subway Surfers",
  exeName: "",
  startedAt: "2026-12-20T10:00:00.000Z",
  endedAt: "2026-12-20T10:02:00.000Z",
  durationSeconds: 120,
  emulator: {
    emulatorId,
    label: emulatorId,
    contentKey: `${emulatorId}:title_id:one`,
    display: "One",
    trust: "recognized",
  },
});
const show = (entry: EmulatorMapping, sessions: Session[] = []) =>
  useAppStore.setState({
    emulatorMappings: new Map([[entry.contentKey, entry]]),
    recentSessions: sessions,
  });
const listed = () => ownGamesFromState(useAppStore.getState());
const known = () => myGamesKeys(useAppStore.getState()).has("igdb#420");

beforeEach(() => {
  useAppStore.setState(useAppStore.getInitialState(), true);
});

describe.each([
  ["bluestacks", "tracked only"],
  ["dolphin", "can be started"],
])("%s (%s)", (emulatorId) => {
  it("lists a game that was linked but not played yet", () => {
    show(mapping(emulatorId));
    expect(listed()).toEqual([
      expect.objectContaining({
        name: "Subway Surfers",
        emulatorIds: [emulatorId],
        emulatorContentKeys: [`${emulatorId}:title_id:one`],
      }),
    ]);
    expect(known()).toBe(true);
  });

  it("knows a played game is still being tracked", () => {
    show(mapping(emulatorId), [session(emulatorId)]);
    expect(listed()).toEqual([
      expect.objectContaining({
        totalSeconds: 120,
        emulatorContentKeys: [`${emulatorId}:title_id:one`],
      }),
    ]);
  });

  it("doesn't list ignored content", () => {
    show(mapping(emulatorId, { decision: "ignored" }));
    expect(listed()).toEqual([]);
    expect(known()).toBe(false);
  });

  it("no longer counts on a link that was forgotten", () => {
    show(mapping(emulatorId), [session(emulatorId)]);
    useAppStore.getState().removeEmulatorMapping(`${emulatorId}:title_id:one`);
    expect(listed()).toEqual([
      expect.objectContaining({ emulatorContentKeys: [] }),
    ]);
  });
});

it("doesn't list a game of an emulator this version doesn't know", () => {
  show(mapping("future-emulator"));
  expect(listed()).toEqual([]);
  expect(known()).toBe(false);
});
