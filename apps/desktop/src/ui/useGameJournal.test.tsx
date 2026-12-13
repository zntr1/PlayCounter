// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { GameJournal } from "@playcounter/core/personalLibrary";
import { useAppStore, type GameIdentityRef } from "../store";
import { PersonalLibraryContext } from "./PersonalLibraryContext";
import {
  createLibraryTourStore,
  LIBRARY_TOUR_GAME,
} from "./tour/libraryTourStore";
import { useGameJournal } from "./useGameJournal";

vi.mock("../tracker");

/* A badge, a menu or a dialog reads its game's journal with useGameJournal.
 * It is drawn again when that game's journal changes, and only then. */

const hades = { gameId: 7, source: "community" as const, gameName: "Hades" };
const celeste = {
  gameId: 8,
  source: "community" as const,
  gameName: "Celeste",
};

let root: Root;
let container: HTMLDivElement;
let journal: GameJournal;
let draws = 0;

function Reader({ game }: { game: GameIdentityRef }) {
  journal = useGameJournal(game);
  draws += 1;
  return null;
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  localStorage.clear();
  useAppStore.setState(useAppStore.getInitialState(), true);
  draws = 0;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

const read = (game: GameIdentityRef) =>
  act(() => root.render(<Reader game={game} />));

/** The reader's draws caused by one change in the store. */
async function drawsBy(change: () => void) {
  const before = draws;
  await act(() => change());
  return draws - before;
}

it("shows a change to the game's own journal at once", async () => {
  await read(hades);
  expect(journal).toMatchObject({ favorite: false, status: null, note: "" });

  expect(
    await drawsBy(() =>
      useAppStore.getState().updateGameJournal(hades, { favorite: true }),
    ),
  ).toBe(1);
  expect(journal.favorite).toBe(true);

  await drawsBy(() =>
    useAppStore.getState().updateGameJournal(hades, { note: "Use the bow" }),
  );
  expect(journal).toMatchObject({ favorite: true, note: "Use the bow" });

  await drawsBy(() => useAppStore.getState().setGameTier(hades, "S"));
  expect(journal.tier).toBe("S");
});

it("is not drawn again, and keeps its journal, when another game's journal changes", async () => {
  useAppStore.getState().updateGameJournal(hades, { favorite: true });
  await read(hades);
  const before = journal;

  expect(
    await drawsBy(() =>
      useAppStore.getState().updateGameJournal(celeste, { favorite: true }),
    ),
  ).toBe(0);
  expect(
    await drawsBy(() => useAppStore.getState().setGameTier(celeste, "A")),
  ).toBe(0);
  expect(journal).toBe(before);
});

it("is not drawn again when game details, launcher imports or the program list change without touching its game", async () => {
  useAppStore.getState().updateGameJournal(hades, { note: "Use the bow" });
  await read(hades);
  const before = journal;

  expect(
    await drawsBy(() =>
      useAppStore.setState({
        gameMetadata: new Map([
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
  ).toBe(0);
  expect(
    await drawsBy(() =>
      useAppStore.setState({
        exeCache: new Map([
          [
            "other.exe",
            {
              exeName: "other.exe",
              state: "matched",
              gameId: 900,
              source: "igdb",
              igdbId: 900,
              gameName: "Other",
              lastCheckedAt: "2026-12-06T12:00:00.000Z",
            },
          ],
        ]),
      }),
    ),
  ).toBe(0);
  expect(journal).toBe(before);
});

it("shows the journal kept under the game's other identity once a link reveals it", async () => {
  const database = {
    gameId: 100,
    source: "igdb" as const,
    igdbId: 100,
    gameName: "Hades",
  };
  useAppStore.getState().updateGameJournal(hades, {
    favorite: true,
    note: "Use the bow",
  });
  await read(database);
  expect(journal).toMatchObject({ favorite: false, note: "" });

  // hades.exe turns out to be the database's game 100.
  expect(
    await drawsBy(() =>
      useAppStore.setState({
        exeCache: new Map([
          [
            "hades.exe",
            {
              exeName: "hades.exe",
              state: "matched",
              gameId: hades.gameId,
              source: hades.source,
              igdbId: 100,
              gameName: "Hades",
              lastCheckedAt: "2026-12-06T12:00:00.000Z",
            },
          ],
        ]),
      }),
    ),
  ).toBe(1);
  expect(journal).toMatchObject({ favorite: true, note: "Use the bow" });
});

it("reads the other game's journal when it is asked about another game", async () => {
  useAppStore.getState().updateGameJournal(hades, { favorite: true });
  useAppStore.getState().updateGameJournal(celeste, { note: "Chapter 7" });
  await read(hades);
  expect(journal).toMatchObject({ favorite: true, note: "" });

  await read(celeste);
  expect(journal).toMatchObject({ favorite: false, note: "Chapter 7" });
  expect(journal.game).toMatchObject({ gameId: celeste.gameId });
});

it("reads a guide's practice library, not the player's own", async () => {
  useAppStore.getState().updateGameJournal(LIBRARY_TOUR_GAME, {
    note: "The player's own note",
  });
  const practice = createLibraryTourStore(useAppStore.getState().settings);
  await act(() =>
    root.render(
      <PersonalLibraryContext.Provider value={practice}>
        <Reader game={LIBRARY_TOUR_GAME} />
      </PersonalLibraryContext.Provider>,
    ),
  );
  expect(journal.note).toBe("");

  expect(
    await drawsBy(() =>
      practice.getState().updateGameJournal(LIBRARY_TOUR_GAME, {
        favorite: true,
      }),
    ),
  ).toBe(1);
  expect(journal.favorite).toBe(true);
  // The player's own library changing draws nothing in the practice one.
  expect(
    await drawsBy(() =>
      useAppStore.getState().updateGameJournal(hades, { favorite: true }),
    ),
  ).toBe(0);
});
