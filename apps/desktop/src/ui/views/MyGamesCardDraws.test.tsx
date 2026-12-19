// @vitest-environment happy-dom
import { act, Profiler } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useLibraryMatchOffers } from "../../library/matchOffers";
import type { LibraryImportEntry } from "@playcounter/core/library/types";
import { useAppStore, type ExeCacheEntry } from "../../store";
import { GlobalSearch } from "../shell/GlobalSearch";
import { SidebarSources } from "../shell/SidebarSources";
import { MyGamesView } from "./MyGamesView";

/* Which cards My Games draws again when the tracker saves something. Every
 * card asks isShownAsNew once per draw, so the names it is asked about are
 * the cards that were drawn. */
const drawn = vi.hoisted(() => ({ cards: [] as string[] }));

vi.mock("../../tracker");
vi.mock("../../platform", () => ({ currentPlatform: () => "windows" }));
vi.mock("../newGamesRow", async (importOriginal) => {
  const real = await importOriginal<typeof import("../newGamesRow")>();
  return {
    ...real,
    isShownAsNew: (...args: Parameters<typeof real.isShownAsNew>) => {
      drawn.cards.push(args[0].name);
      return real.isShownAsNew(...args);
    },
  };
});

/* And whose journal is read again: every badge, menu and dialog that shows
 * a game's journal asks useGameJournal once per draw. */
const journalReads = vi.hoisted(() => ({ games: [] as string[] }));
vi.mock("../useGameJournal", async (importOriginal) => {
  const real = await importOriginal<typeof import("../useGameJournal")>();
  return {
    ...real,
    useGameJournal: (game: Parameters<typeof real.useGameJournal>[0]) => {
      journalReads.games.push(game.gameName ?? "");
      return real.useGameJournal(game);
    },
  };
});

const NOW = Date.parse("2026-12-06T15:00:00.000Z");
const at = (ms: number) => new Date(ms).toISOString();
const DAY = 86_400_000;

const games = [1, 2, 3].map((n) => ({
  gameId: -n,
  source: "custom" as const,
  gameName: `Game ${n}`,
}));
const exeOf = (game: (typeof games)[number]) => `game${game.gameId}.exe`;
const matchedEntry = (game: (typeof games)[number]): ExeCacheEntry => ({
  ...game,
  exeName: exeOf(game),
  state: "matched",
  lastCheckedAt: at(NOW - DAY),
});
// A program in Discovered that is running: its time is counted in its entry.
const discovered: ExeCacheEntry = {
  exeName: "notepad.exe",
  state: "unmatched",
  lastCheckedAt: at(NOW - 3_600_000),
  runningSince: at(NOW - 60_000),
};
const steam: LibraryImportEntry = {
  provider: "steam",
  externalId: "100",
  gameId: 1,
  igdbId: 100,
  source: "igdb",
  name: "Steam one",
  coverUrl: "",
  importedAt: "2026-09-13T12:00:00Z",
  lastReadAt: "2026-09-13T12:00:00Z",
  providerSeconds: 0,
  linkedExeNames: [],
  linkedExeSources: [],
};

let root: Root;
let container: HTMLDivElement;
const pageDrawn = vi.fn();

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.spyOn(document, "elementFromPoint").mockReturnValue(null);
  localStorage.clear();
  useLibraryMatchOffers.setState({ offers: new Map() });
  useAppStore.setState(useAppStore.getInitialState(), true);
  useAppStore.setState({
    activeView: "games",
    backendHealth: { status: "online", checkedAt: null, detail: null },
    settings: {
      ...useAppStore.getState().settings,
      gameLaunchingEnabled: false,
      libraryCardSize: "grid",
      // Its cards would be drawn on top of the grid's.
      libraryShowNewRow: false,
    },
    exeCache: new Map([
      ...games.map((game) => [exeOf(game), matchedEntry(game)] as const),
      [discovered.exeName, discovered],
    ]),
    recentSessions: games.map((game, index) => ({
      ...game,
      id: 100 + index,
      exeName: exeOf(game),
      coverUrl: "",
      startedAt: at(NOW - DAY - index * 3_600_000),
      endedAt: at(NOW - DAY - index * 3_600_000 + 1_800_000),
      durationSeconds: 1800,
    })),
  });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** My Games as App.tsx composes it, settled after its first draw. */
async function openMyGames() {
  await act(() =>
    root.render(
      <>
        <GlobalSearch />
        <SidebarSources />
        <Profiler id="my-games" onRender={pageDrawn}>
          <MyGamesView />
        </Profiler>
      </>,
    ),
  );
  await settle();
}

const settle = () =>
  act(() => new Promise<void>((resolve) => setTimeout(resolve, 30)));

/** The cards drawn by one change, each named once, in A–Z order. */
async function cardsDrawnBy(change: () => void) {
  drawn.cards = [];
  pageDrawn.mockClear();
  await act(() => change());
  await settle();
  return [...new Set(drawn.cards)].sort();
}

const cardNames = () =>
  [...container.querySelectorAll<HTMLElement>(".game-library-card")].map(
    (card) =>
      games.find((game) => card.textContent?.includes(game.gameName))?.gameName,
  );

/** What the tracker does about once a minute for a running Discovered
 *  program (accumulateUnmatchedRuntime). */
function saveDiscoveredTime(trackedSeconds: number, runningSince: number) {
  const exeCache = new Map(useAppStore.getState().exeCache);
  exeCache.set(discovered.exeName, {
    ...exeCache.get(discovered.exeName)!,
    trackedSeconds,
    runningSince: at(runningSince),
  });
  useAppStore.setState({ exeCache });
}

const cardOf = (name: string) =>
  [...container.querySelectorAll<HTMLElement>(".game-library-card")].find(
    (card) => card.textContent?.includes(name),
  )!;

// Game 1 is running.
const runningSession = {
  ...games[0],
  id: 7,
  exeName: exeOf(games[0]),
  coverUrl: "",
  startedAt: at(NOW - 600_000),
  checkpointedAt: at(NOW),
};

/** What the tracker does once a minute for a running game
 *  (checkpointActiveSessionIfDue). */
function saveProgress(checkpointedAt: number) {
  useAppStore.setState({
    activeSessions: [{ ...runningSession, checkpointedAt: at(checkpointedAt) }],
  });
}

it("draws no card and not the page again when a Discovered program's time is saved", async () => {
  await openMyGames();
  expect(cardNames()).toEqual(["Game 1", "Game 2", "Game 3"]);

  expect(await cardsDrawnBy(() => saveDiscoveredTime(60, NOW))).toEqual([]);
  expect(pageDrawn).not.toHaveBeenCalled();
  expect(
    await cardsDrawnBy(() => saveDiscoveredTime(120, NOW + 60_000)),
  ).toEqual([]);
  expect(pageDrawn).not.toHaveBeenCalled();

  // The time itself is in the store, for Discovered and for the save.
  expect(
    useAppStore.getState().exeCache.get(discovered.exeName)?.trackedSeconds,
  ).toBe(120);
  expect(cardNames()).toEqual(["Game 1", "Game 2", "Game 3"]);
});

it("shows a Discovered program as a card at once when it becomes a game", async () => {
  await openMyGames();
  await cardsDrawnBy(() => saveDiscoveredTime(60, NOW));
  await cardsDrawnBy(() => saveDiscoveredTime(120, NOW + 60_000));

  await act(() => {
    const exeCache = new Map(useAppStore.getState().exeCache);
    exeCache.set(discovered.exeName, {
      exeName: discovered.exeName,
      state: "matched",
      gameId: -9,
      source: "custom",
      gameName: "Notepad Quest",
      lastCheckedAt: at(NOW + 120_000),
    });
    useAppStore.setState({ exeCache });
  });
  await settle();

  expect(
    [...container.querySelectorAll<HTMLElement>(".game-library-card")].some(
      (card) => card.textContent?.includes("Notepad Quest"),
    ),
  ).toBe(true);
});

it("draws only the offered game's card again when a match offer arrives", async () => {
  useAppStore.setState({
    libraryImports: new Map([
      ["steam:100", steam],
      [
        "steam:200",
        {
          ...steam,
          externalId: "200",
          gameId: 2,
          igdbId: 200,
          name: "Steam two",
        },
      ],
    ]),
  });
  await openMyGames();

  expect(
    await cardsDrawnBy(() =>
      useLibraryMatchOffers.setState({
        offers: new Map([
          [
            "steam:100",
            {
              entry: steam,
              executableMatches: [{ name: "one.exe", sources: ["igdb"] }],
            },
          ],
        ]),
      }),
    ),
  ).toEqual(["Steam one"]);
});
it("draws only the running game's card again when its progress is saved, with its new total", async () => {
  useAppStore.setState({ activeSessions: [runningSession] });
  await openMyGames();
  // 30 minutes played before, 10 in the running session.
  expect(cardOf("Game 1").textContent).toContain("40m");

  expect(await cardsDrawnBy(() => saveProgress(NOW + 60_000))).toEqual([
    "Game 1",
  ]);
  expect(cardOf("Game 1").textContent).toContain("41m");
  expect(cardOf("Game 1").textContent).not.toContain("40m");

  expect(await cardsDrawnBy(() => saveProgress(NOW + 120_000))).toEqual([
    "Game 1",
  ]);
  expect(cardOf("Game 1").textContent).toContain("42m");
});

it("still selects a card after the running game's progress was saved", async () => {
  useAppStore.setState({ activeSessions: [runningSession] });
  await openMyGames();
  await act(() =>
    container
      .querySelector<HTMLButtonElement>('[aria-label="Select games"]')!
      .click(),
  );
  await cardsDrawnBy(() => saveProgress(NOW + 60_000));

  for (const name of ["Game 2", "Game 1"]) {
    await act(() =>
      cardOf(name)
        .querySelector<HTMLButtonElement>('[role="checkbox"]')!
        .click(),
    );
    expect(
      cardOf(name)
        .querySelector('[role="checkbox"]')
        ?.getAttribute("aria-checked"),
    ).toBe("true");
  }
});

// Game 1 is also known from PCSX2.
const emulatorGame = {
  contentKey: "pcsx2:rom:game one.iso",
  emulatorId: "pcsx2",
  label: "PCSX2",
  contentKind: "rom" as const,
  contentValue: "game one.iso",
  display: "Game One.iso",
  trust: "recognized" as const,
  decision: "game" as const,
  gameId: games[0].gameId,
  gameName: games[0].gameName,
  source: games[0].source,
  confidence: "user" as const,
  decidedAt: at(NOW - DAY),
  lastSeenAt: at(NOW),
};
const emulatorFile = {
  contentKey: emulatorGame.contentKey,
  emulatorId: "pcsx2",
  filePath: "D:/PS2/Game One.iso",
  setAt: at(NOW),
};

function knowEmulatorGame(withFile: boolean) {
  useAppStore.setState({
    settings: {
      ...useAppStore.getState().settings,
      gameLaunchingEnabled: true,
    },
    emulatorMappings: new Map([[emulatorGame.contentKey, emulatorGame]]),
    emulatorAutoLaunchTargets: new Map(
      withFile ? [[emulatorFile.contentKey, emulatorFile]] : [],
    ),
  });
}

const offersPlay = (name: string) =>
  cardOf(name).querySelector(`button[aria-label="Play ${name}"]`) !== null;

it("draws only the emulator game's card again when it is seen in a new minute", async () => {
  knowEmulatorGame(true);
  await openMyGames();
  expect(offersPlay("Game 1")).toBe(true);

  // What the tracker writes once a minute while the emulator game runs.
  expect(
    await cardsDrawnBy(() =>
      useAppStore.getState().setEmulatorMapping({
        ...emulatorGame,
        lastSeenAt: at(NOW + 60_000),
      }),
    ),
  ).toEqual(["Game 1"]);
  expect(offersPlay("Game 1")).toBe(true);
});

it("offers to start an emulator game as soon as its file is learned, and draws no other card for it", async () => {
  knowEmulatorGame(false);
  await openMyGames();
  expect(offersPlay("Game 1")).toBe(false);
  expect(offersPlay("Game 2")).toBe(false);

  expect(
    await cardsDrawnBy(() =>
      useAppStore.setState({
        emulatorAutoLaunchTargets: new Map([
          [emulatorFile.contentKey, emulatorFile],
        ]),
      }),
    ),
  ).toEqual(["Game 1"]);
  expect(offersPlay("Game 1")).toBe(true);
  expect(offersPlay("Game 2")).toBe(false);
});

it("stops offering to start an emulator game as soon as it is ignored", async () => {
  knowEmulatorGame(true);
  await openMyGames();
  expect(offersPlay("Game 1")).toBe(true);

  expect(
    await cardsDrawnBy(() =>
      useAppStore.getState().setEmulatorMapping({
        ...emulatorGame,
        decision: "ignored",
      }),
    ),
  ).toEqual(["Game 1"]);
  expect(offersPlay("Game 1")).toBe(false);
});

it("offers the file the player picked for an emulator game over the learned one, on that card only", async () => {
  knowEmulatorGame(true);
  await openMyGames();

  expect(
    await cardsDrawnBy(() =>
      useAppStore.setState({
        emulatorManualLaunchTargets: new Map([
          [
            emulatorFile.contentKey,
            { ...emulatorFile, filePath: "E:/Picked/Game One.iso" },
          ],
        ]),
      }),
    ),
  ).toEqual(["Game 1"]);
  expect(offersPlay("Game 1")).toBe(true);
});

/** The games whose journal was read again by one change, each named once.
 *  Without the banner, the badges on the cards are the only readers. */
async function journalsReadBy(change: () => void) {
  journalReads.games = [];
  await act(() => change());
  await settle();
  return [...new Set(journalReads.games)].sort();
}

function openWithoutBanner() {
  useAppStore.setState({
    settings: { ...useAppStore.getState().settings, libraryShowHero: false },
  });
  return openMyGames();
}

const badge = (name: string, label: string) =>
  cardOf(name).querySelector(`[aria-label="${label}"]`);

it("draws only the favorite game's badges again, and shows its star", async () => {
  await openWithoutBanner();
  expect(badge("Game 2", "Favorite")).toBeNull();

  expect(
    await journalsReadBy(() =>
      useAppStore.getState().updateGameJournal(games[1], { favorite: true }),
    ),
  ).toEqual(["Game 2"]);
  expect(badge("Game 2", "Favorite")).not.toBeNull();
  expect(badge("Game 1", "Favorite")).toBeNull();
  expect(badge("Game 3", "Favorite")).toBeNull();

  expect(
    await journalsReadBy(() =>
      useAppStore.getState().updateGameJournal(games[1], { favorite: false }),
    ),
  ).toEqual(["Game 2"]);
  expect(badge("Game 2", "Favorite")).toBeNull();
});

it("shows a status, a tier and a note on their game's card and reads no other game's journal for them", async () => {
  await openWithoutBanner();

  expect(
    await journalsReadBy(() =>
      useAppStore.getState().setGameStatuses([games[2]], "finished"),
    ),
  ).toEqual(["Game 3"]);
  expect(badge("Game 3", "Status: Finished")).not.toBeNull();

  expect(
    await journalsReadBy(() =>
      useAppStore.getState().setGameTier(games[2], "S"),
    ),
  ).toEqual(["Game 3"]);
  expect(badge("Game 3", "Tier: S")).not.toBeNull();

  expect(
    await journalsReadBy(() =>
      useAppStore.getState().updateGameJournal(games[0], {
        note: "Use the bow",
      }),
    ),
  ).toEqual(["Game 1"]);
  expect(badge("Game 1", "Read note for Game 1")).not.toBeNull();
  expect(badge("Game 3", "Status: Finished")).not.toBeNull();
  expect(badge("Game 2", "Status: Finished")).toBeNull();
});

it("reads no journal again when another game's details arrive", async () => {
  useAppStore.getState().updateGameJournal(games[0], { favorite: true });
  await openWithoutBanner();

  expect(
    await journalsReadBy(() =>
      useAppStore.setState({
        gameMetadata: new Map([
          ...useAppStore.getState().gameMetadata,
          [
            "igdb:900",
            {
              id: 900,
              source: "igdb",
              igdbId: 900,
              name: "Other",
              coverUrl: "",
            },
          ],
        ]),
      }),
    ),
  ).toEqual([]);
  expect(badge("Game 1", "Favorite")).not.toBeNull();
});

it("draws no card again when the same games are only sorted anew", async () => {
  await openMyGames();
  // Last played first: Game 1 was played last.
  expect(cardNames()).toEqual(["Game 1", "Game 2", "Game 3"]);

  expect(
    await cardsDrawnBy(() =>
      useAppStore.setState({
        recentSessions: [
          ...useAppStore.getState().recentSessions,
          {
            ...games[2],
            id: 500,
            exeName: exeOf(games[2]),
            coverUrl: "",
            startedAt: at(NOW - 3_600_000),
            endedAt: at(NOW - 1_800_000),
            durationSeconds: 1800,
          },
        ],
      }),
    ),
  ).toEqual(["Game 3"]);
  // Game 3 was played since and moved to the front; the other two cards
  // only moved.
  expect(cardNames()).toEqual(["Game 3", "Game 1", "Game 2"]);
});
