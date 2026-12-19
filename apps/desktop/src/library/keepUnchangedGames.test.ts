import type { Session } from "@playcounter/shared";
import { beforeEach, describe, expect, it } from "vitest";
import { useAppStore } from "../store";
import {
  keepUnchangedGames,
  ownGamesFromState,
  type GameSummary,
} from "@playcounter/core/library/ownGames";
import type { LibraryImportEntry } from "@playcounter/core/library/types";

/* My Games builds its list again whenever something it is made of changes,
 * and building makes every game anew. A game that did not change keeps its
 * earlier object, so its card is not drawn again. */

const session = (id: number, gameId: number, name: string): Session => ({
  id,
  gameId,
  source: "custom",
  gameName: name,
  exeName: `${name.toLowerCase()}.exe`,
  startedAt: `2026-09-1${id}T10:00:00Z`,
  endedAt: `2026-09-1${id}T11:00:00Z`,
  durationSeconds: 3600,
});

const steam: LibraryImportEntry = {
  provider: "steam",
  externalId: "100",
  gameId: 1,
  igdbId: 100,
  source: "igdb",
  name: "Steam favorite",
  coverUrl: "",
  importedAt: "2026-09-13T12:00:00Z",
  lastReadAt: "2026-09-13T12:00:00Z",
  providerSeconds: 36_000,
  linkedExeNames: [],
  linkedExeSources: [],
};

const byName = (games: GameSummary[], name: string) =>
  games.find((game) => game.name === name)!;

describe("the list built again from the app's state", () => {
  beforeEach(() => {
    useAppStore.setState(useAppStore.getInitialState(), true);
    useAppStore.setState({
      recentSessions: [
        session(1, -1, "Alpha"),
        session(2, -2, "Beta"),
        session(3, -3, "Gamma"),
      ],
      libraryImports: new Map([["steam:100", steam]]),
    });
  });

  it("is the earlier list itself when no game changed", () => {
    const first = ownGamesFromState(useAppStore.getState());
    const again = ownGamesFromState(useAppStore.getState());
    expect(again).not.toBe(first);
    expect(again[0]).not.toBe(first[0]);

    expect(keepUnchangedGames(first, again)).toBe(first);
  });

  it("keeps every game that did not change and takes the changed one anew", () => {
    const first = ownGamesFromState(useAppStore.getState());
    useAppStore.setState({
      recentSessions: [
        ...useAppStore.getState().recentSessions,
        { ...session(4, -2, "Beta"), durationSeconds: 600 },
      ],
    });
    const again = ownGamesFromState(useAppStore.getState());

    const kept = keepUnchangedGames(first, again);

    expect(kept).not.toBe(first);
    expect(kept.map((game) => game.name)).toEqual(
      again.map((game) => game.name),
    );
    for (const name of ["Alpha", "Gamma", "Steam favorite"]) {
      expect(byName(kept, name)).toBe(byName(first, name));
    }
    expect(byName(kept, "Beta")).toBe(byName(again, "Beta"));
    expect(byName(kept, "Beta").totalSeconds).toBe(3600 + 600);
  });

  it("keeps the games but is a new list when only their order changed", () => {
    const first = ownGamesFromState(useAppStore.getState());
    const reordered = [...ownGamesFromState(useAppStore.getState())].reverse();

    const kept = keepUnchangedGames(first, reordered);

    expect(kept).not.toBe(first);
    expect(kept).toEqual([...first].reverse());
    kept.forEach((game, index) =>
      expect(game).toBe(first[first.length - 1 - index]),
    );
  });

  it("drops a game that left and takes a new game as it is", () => {
    const first = ownGamesFromState(useAppStore.getState());
    useAppStore.setState({
      recentSessions: [
        session(1, -1, "Alpha"),
        session(3, -3, "Gamma"),
        session(5, -5, "Delta"),
      ],
    });
    const again = ownGamesFromState(useAppStore.getState());

    const kept = keepUnchangedGames(first, again);

    expect(kept.map((game) => game.name).sort()).toEqual([
      "Alpha",
      "Delta",
      "Gamma",
      "Steam favorite",
    ]);
    expect(byName(kept, "Delta")).toBe(byName(again, "Delta"));
    expect(byName(kept, "Alpha")).toBe(byName(first, "Alpha"));
  });

  it("takes the first list as it is", () => {
    const first = ownGamesFromState(useAppStore.getState());
    expect(keepUnchangedGames([], first)).toBe(first);
  });
});

describe("one changed value makes a game count as changed", () => {
  // Every field a game can have, filled in. `Required` fails the type check
  // when a field is added to GameSummary and not here.
  const full: Required<GameSummary> = {
    kind: "tracked",
    gameId: 7,
    igdbId: 700,
    name: "Hades",
    coverUrl: "cover-a",
    source: "igdb",
    sources: ["igdb"],
    emulatorSources: ["community"],
    emulatorApproval: "pending",
    hasExplicitIdentifierSource: true,
    aliases: [
      { gameId: 7, source: "igdb" },
      { gameId: 70, source: "community" },
    ],
    communitySuggestionId: 3,
    communitySuggestionVerified: false,
    communitySuggestionStatus: "pending",
    communitySuggestionNote: "note",
    communitySuggestionExeName: "hades.exe",
    communityUpgradeExeName: "hades.exe",
    communityUpgradeGameName: "Hades II",
    totalSeconds: 7200,
    sessionSeconds: 3600,
    archivedSeconds: 1800,
    adjustmentSeconds: 600,
    recordedSeconds: 5400,
    sessionCount: 4,
    mobile: true,
    phoneSeconds: 300,
    historyGameKey: "igdb#700",
    lastPlayedAt: "2026-12-06T14:00:00.000Z",
    hasLastPlayedEvidence: true,
    activeStartedAt: "2026-12-06T13:00:00.000Z",
    playingNow: true,
    addedAt: "2026-11-01T10:00:00.000Z",
    exeNames: ["Hades.exe", "Hades2.exe"],
    exeLastRanAt: { "hades.exe": "2026-12-06T14:00:00.000Z" },
    exeRunningNow: ["hades.exe"],
    emulatorLabels: ["Dolphin · Hades"],
    emulatorIds: ["dolphin"],
    emulatorContentKeys: ["dolphin:rom:hades.rvz"],
    libraryImports: [
      {
        provider: "steam",
        externalId: "100",
        installed: true,
        entry: steam,
        install: {
          provider: "steam",
          externalId: "100",
          installPath: "D:/Steam/Hades",
          scannedAt: "2026-12-01T10:00:00.000Z",
        },
      },
    ],
    providerFloorSeconds: 900,
    trackedSinceImportSeconds: 300,
    launchable: true,
  };
  /** An equal game made anew, as building the list makes it. */
  const madeAnew = () => structuredClone(full);

  it("keeps a game that is equal in every field", () => {
    const previous = [full];
    expect(keepUnchangedGames(previous, [madeAnew()])).toBe(previous);
  });

  const changedValue = (value: unknown): unknown => {
    if (typeof value === "number") return value + 1;
    if (typeof value === "boolean") return !value;
    if (typeof value === "string") {
      // The fields with fixed words: another word of theirs.
      const other: Record<string, string> = {
        tracked: "tour-demo",
        igdb: "community",
        pending: "verified",
      };
      return other[value] ?? `${value}-changed`;
    }
    if (Array.isArray(value)) return [...value, value[0]];
    return { ...(value as object), added: 1 };
  };

  it.each(Object.keys(full) as Array<keyof GameSummary>)(
    "a changed %s",
    (field) => {
      const changed = { ...madeAnew(), [field]: changedValue(full[field]) };
      const kept = keepUnchangedGames([full], [changed as GameSummary]);
      expect(kept[0]).toBe(changed);
    },
  );

  it.each(Object.keys(full) as Array<keyof GameSummary>)(
    "a missing %s",
    (field) => {
      const { [field]: _left, ...rest } = madeAnew();
      const kept = keepUnchangedGames([full], [rest as GameSummary]);
      expect(kept[0]).toBe(rest);
    },
  );

  it.each<[string, (game: Required<GameSummary>) => void]>([
    ["a file's other spelling", (game) => (game.exeNames[0] = "HADES.exe")],
    ["the files in another order", (game) => game.exeNames.reverse()],
    ["one file fewer", (game) => game.exeNames.pop()],
    [
      "an alias from another source",
      (game) => (game.aliases[1].source = "custom"),
    ],
    [
      "a file's later last run",
      (game) => (game.exeLastRanAt["hades.exe"] = "2026-12-06T15:00:00.000Z"),
    ],
    [
      "one more file that ran",
      (game) => (game.exeLastRanAt["hades2.exe"] = "2026-12-06T15:00:00.000Z"),
    ],
    [
      "another file running now",
      (game) => (game.exeRunningNow[0] = "hades2.exe"),
    ],
    [
      "a launcher copy that is no longer installed",
      (game) => (game.libraryImports[0].installed = false),
    ],
    [
      "more hours read from the launcher",
      (game) => (game.libraryImports[0].entry.providerSeconds = 36_060),
    ],
    [
      "another install folder",
      (game) =>
        (game.libraryImports[0].install!.installPath = "E:/Steam/Hades"),
    ],
    [
      "a second launcher copy",
      (game) => game.libraryImports.push(game.libraryImports[0]),
    ],
  ])("%s", (_change, change) => {
    const changed = madeAnew();
    change(changed);
    expect(keepUnchangedGames([full], [changed])[0]).toBe(changed);
  });

  it("counts anything that is not plain data as changed, also when it looks the same", () => {
    const withDate = { ...full, addedAt: new Date(0) as unknown as string };
    const again = { ...madeAnew(), addedAt: new Date(0) as unknown as string };
    expect(keepUnchangedGames([withDate], [again])[0]).toBe(again);
  });
});
