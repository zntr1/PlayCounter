// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useAppStore } from "../store";
import {
  librarySelectionKey,
  useLibrarySelection,
} from "./useLibrarySelection";

vi.mock("../tracker");

type Game = { gameId: number; source: "custom"; name: string };
const game = (gameId: number, name: string): Game => ({
  gameId,
  source: "custom",
  name,
});
const a = game(-1, "A");
const b = game(-2, "B");
const c = game(-3, "C");
const d = game(-4, "D");
const key = librarySelectionKey;
/** The list as My Games builds it again: a new array of new objects. */
const builtAgain = (games: Game[]) => games.map((entry) => ({ ...entry }));

let root: Root;
let container: HTMLDivElement;
let selection: ReturnType<typeof useLibrarySelection>;

function Probe({ games, list }: { games: Game[]; list: string }) {
  selection = useLibrarySelection(games, list, true);
  return <div ref={selection.rootRef} />;
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  useAppStore.setState(useAppStore.getInitialState(), true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

/** `list`: which list of My Games is shown (a tab, a search, a shelf). */
const show = (games: Game[], list = "all") =>
  act(() => root.render(<Probe games={games} list={list} />));
const selected = () => [...selection.selected].sort();

it("keeps the function a card selects with when the list is built again with the same games", async () => {
  await show([a, b, c]);
  const first = selection.toggleGame;

  await show(builtAgain([a, b, c]));
  expect(selection.toggleGame).toBe(first);

  // It still selects.
  await act(() => selection.toggleMode());
  await act(() => selection.toggleGame(key(b), false));
  expect(selected()).toEqual([key(b)]);
});

it("selects among the new games when a game left the list and another came", async () => {
  await show([a, b, c]);
  await act(() => selection.toggleMode());
  await act(() => selection.toggleGame(key(c), false));
  expect(selected()).toEqual([key(c)]);

  await show([a, b, d]);
  // C is gone from the list, and so from the selection.
  expect(selected()).toEqual([]);
  await act(() => selection.toggleGame(key(c), false));
  expect(selected()).toEqual([]);
  await act(() => selection.toggleGame(key(d), false));
  expect(selected()).toEqual([key(d)]);
});

it("selects a range in the list's new order after the same games were sorted again", async () => {
  await show([a, b, c]);
  await act(() => selection.toggleMode());

  await show([c, a, b]);
  await act(() => selection.toggleGame(key(c), false));
  await act(() => selection.toggleGame(key(a), true));
  // From C to A in the new order: B lies after them.
  expect(selected()).toEqual([key(a), key(c)].sort());
});

it("keeps the function a card selects with when the same games come in another order", async () => {
  await show([a, b, c]);
  const first = selection.toggleGame;

  await show([c, a, b]);
  expect(selection.toggleGame).toBe(first);
});

it("keeps that function when a game leaves, another comes or another list is shown", async () => {
  await show([a, b, c]);
  const first = selection.toggleGame;

  await show([a, b, d]);
  expect(selection.toggleGame).toBe(first);
  await show([a, b, d], "favorites");
  expect(selection.toggleGame).toBe(first);
});

it("starts a new selection when another list is shown", async () => {
  await show([a, b, c]);
  await act(() => selection.toggleMode());
  await act(() => selection.toggleGame(key(a), false));
  expect(selected()).toEqual([key(a)]);

  await show([a, b, c], "favorites");
  expect(selected()).toEqual([]);
  await act(() => selection.toggleGame(key(b), false));
  expect(selected()).toEqual([key(b)]);
});
