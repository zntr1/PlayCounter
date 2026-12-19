// @vitest-environment happy-dom
import type { Session } from "@playcounter/shared";
import { beforeEach, expect, it, vi } from "vitest";
import {
  recordsFromSaved,
  savedFromRecords,
} from "@playcounter/core/account/records";
import { ownGamesFromState } from "@playcounter/core/library/ownGames";
import {
  emptyJournal,
  matchesLibraryFilters,
} from "@playcounter/core/personalLibrary";
import { foldSessionsIntoArchive } from "@playcounter/core/sessionArchive";
import { filterByLibraryTab, visibleLibraryTabs } from "../ui/libraryTabs";
import { isOffPcOnlyGame } from "../ui/providerLibrary";
import {
  persistAppState,
  readPersistedRecord,
  STORAGE_KEY,
} from "../persistence";
import { useAppStore } from "../store";
import { hydrate } from "../tracker";
import { validateBackupData } from "../backupValidation";
import { addGameWithoutFile } from "./manualAdd";
import { untrackablePlayCounterGames } from "./matchOffers";
import { myGamesKeys } from "./myGamesKeys";
import { commitLibraryImports } from "./commit";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn().mockResolvedValue(undefined),
  convertFileSrc: (path: string) => path,
}));

const date = "2026-11-20T12:00:00.000Z";
const game = {
  id: 42,
  igdbId: 123,
  name: "Angry Birds",
  source: "igdb" as const,
  coverUrl: "",
};
const phone: Session = {
  id: 45,
  gameId: game.id,
  igdbId: game.igdbId,
  gameName: game.name,
  source: game.source,
  exeName: "",
  origin: "iphone",
  startedAt: date,
  endedAt: "2026-11-20T13:00:00.000Z",
  durationSeconds: 3600,
};
const games = () => ownGamesFromState(useAppStore.getState());
const journal = emptyJournal(phone);
const mobileShelf = { source: "mobile" as const };

beforeEach(() => {
  localStorage.clear();
  useAppStore.setState(useAppStore.getInitialState(), true);
});

it("keeps a phone-only game and its identity across archiving, account merge and a restart", () => {
  const part = foldSessionsIntoArchive(0, {}, [phone]);
  const records = (installUuid: string) => [
    ...recordsFromSaved({ installUuid, ...part }).values(),
  ];
  const joined = savedFromRecords(
    [...records("pc-one"), ...records("pc-two")],
    {},
  );
  localStorage.setItem(STORAGE_KEY, JSON.stringify(joined));
  hydrate();
  expect(games()).toMatchObject([
    {
      name: game.name,
      igdbId: game.igdbId,
      mobile: true,
      phoneSeconds: 7200,
      totalSeconds: 7200,
      exeNames: [],
    },
  ]);
  expect(myGamesKeys(useAppStore.getState())).toContain("igdb#123");
  expect(matchesLibraryFilters(games()[0], journal, mobileShelf)).toBe(true);
  expect(isOffPcOnlyGame(games()[0])).toBe(true);
  useAppStore.getState().clearGameSeconds(["igdb:42"]);
  expect(games()).toEqual([]);
});

it("keeps only the phone portion on top of a later Steam snapshot, once", () => {
  useAppStore.setState(
    foldSessionsIntoArchive(0, {}, [
      phone,
      { ...phone, id: 46, origin: undefined, exeName: "birds.exe" },
    ]),
  );
  commitLibraryImports([
    {
      metadata: game,
      scopedLinks: [],
      exeCacheEntries: [],
      entry: {
        provider: "steam",
        externalId: "12345",
        gameId: game.id,
        igdbId: game.igdbId,
        source: game.source,
        name: game.name,
        coverUrl: "",
        importedAt: date,
        lastReadAt: date,
        providerSeconds: 36000,
        linkedExeNames: [],
        linkedExeSources: [],
      },
    },
  ]);
  const all = games();
  expect(all).toMatchObject([
    { mobile: true, totalSeconds: 39600, phoneSeconds: 3600 },
  ]);
  expect(filterByLibraryTab(all, "mobile")).toEqual(all);
  expect(filterByLibraryTab(all, "steam")).toEqual(all);
  expect(isOffPcOnlyGame(all[0])).toBe(false);
  expect(matchesLibraryFilters(all[0], journal, mobileShelf)).toBe(true);
});

it("keeps a manual tag on backup and restore, without inventing phone time", () => {
  addGameWithoutFile(game, true);
  useAppStore.setState({
    personalShelves: [{ id: "phones", name: "Phones", filters: mobileShelf }],
  });
  persistAppState(useAppStore.getState());
  const saved = readPersistedRecord()!;
  validateBackupData(saved, "data");
  const account = savedFromRecords(recordsFromSaved(saved).values(), {});
  localStorage.setItem(STORAGE_KEY, JSON.stringify(account));
  useAppStore.setState(useAppStore.getInitialState(), true);
  hydrate();
  expect(games()).toMatchObject([{ mobile: true, totalSeconds: 0 }]);
  expect(games()[0].phoneSeconds).toBeUndefined();
  expect(untrackablePlayCounterGames()).toEqual([]);
  expect(useAppStore.getState().personalShelves[0].filters).toEqual(
    mobileShelf,
  );
});

it("distinguishes adding a PC game without a file from actually playing on the phone", () => {
  addGameWithoutFile(game);
  expect(matchesLibraryFilters(games()[0], journal, mobileShelf)).toBe(false);
  expect(untrackablePlayCounterGames()).toHaveLength(1);
  useAppStore.setState({ recentSessions: [phone] });
  expect(untrackablePlayCounterGames()).toEqual([]);
  expect(isOffPcOnlyGame(games()[0])).toBe(true);
  useAppStore.setState({
    recentSessions: [
      phone,
      { ...phone, id: 46, origin: undefined, exeName: "birds.exe" },
    ],
  });
  expect(isOffPcOnlyGame(games()[0])).toBe(false);
  expect(games()).toMatchObject([
    {
      mobile: true,
      phoneSeconds: 3600,
      totalSeconds: 7200,
      exeNames: ["birds.exe"],
    },
  ]);
});

it("shows PlayCounter App only with phone games, even without importable launchers", () => {
  const tabs = (mobileGameCount: number) =>
    visibleLibraryTabs({
      allTabCount: 1,
      unimportedGameCount: 1,
      mobileGameCount,
      providers: [],
    });
  expect(tabs(0)).toEqual([]);
  expect(tabs(1)).toContainEqual({
    id: "mobile",
    kind: "mobile",
    label: "PlayCounter App",
    count: 1,
  });
});
