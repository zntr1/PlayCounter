// @vitest-environment happy-dom
import { act, createElement, useLayoutEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildPlayerCard } from "@playcounter/core/account/playerCard";
import type { GameTier } from "@playcounter/core/personalLibrary";
import { publishPlayerCard } from "../../account/playerCardStore";
import { getGameJournal, useAppStore, type GameIdentityRef } from "../../store";
import { useGameDetailsRequest } from "../openGameDetails";
import { useTierListEntry } from "../tierListEntry";
import { TierListView } from "./TierListView";

// docs/tier-list-plan.md: "What the player sees" and "Rules"; the drag cases
// of the mockup's script.

const HOUR = 3600;
type Fixture = { id: number; name: string; hours: number; shelves?: string[] };
const GAMES: Fixture[] = [
  { id: 1, name: "Elden Ring", hours: 130, shelves: ["fav"] },
  { id: 2, name: "Portal 2", hours: 90 },
  { id: 3, name: "Hades", hours: 60, shelves: ["fav"] },
  { id: 4, name: "Celeste", hours: 20 },
  { id: 5, name: "Never Played", hours: 0 },
];
const ref = (game: Fixture): GameIdentityRef => ({
  gameId: game.id,
  source: "igdb",
  igdbId: game.id,
  gameName: game.name,
});
const byName = (name: string) => GAMES.find((game) => game.name === name)!;
const tierOf = (name: string) =>
  getGameJournal(useAppStore.getState(), ref(byName(name))).tier;

/** What My Games does in the app: the card follows the journals. */
function Page() {
  const journals = useAppStore((state) => state.gameJournals);
  useLayoutEffect(() => {
    publishPlayerCard(
      buildPlayerCard(
        GAMES.map((game) => ({
          gameId: game.id,
          source: "igdb" as const,
          igdbId: game.id,
          name: game.name,
          coverUrl: `https://images.example/${game.id}.jpg`,
          totalSeconds: game.hours * HOUR,
          sessionCount: game.hours ? 1 : 0,
        })),
        (game) => {
          const journal = getGameJournal(useAppStore.getState(), {
            ...game,
            gameName: game.name,
          });
          return {
            tier: journal.tier,
            tierPos: journal.tierPos,
            shelfIds: [
              ...(GAMES.find((entry) => entry.id === game.gameId)?.shelves ??
                []),
              ...journal.shelfIds,
            ],
          };
        },
      ),
    );
  }, [journals]);
  return createElement(TierListView);
}

let container: HTMLDivElement;
let root: Root;
let frames: FrameRequestCallback[] = [];
let pointAt: Element | null = null;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  localStorage.clear();
  useAppStore.setState(useAppStore.getInitialState(), true);
  useAppStore.setState({
    activeView: "tierList",
    personalShelves: [{ id: "fav", name: "Favorites of mine" }],
  });
  useTierListEntry.setState({ fromProfile: false, tier: null });
  publishPlayerCard(buildPlayerCard([], () => ({})));
  frames = [];
  pointAt = null;
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    frames.push(callback);
    return frames.length;
  });
  vi.stubGlobal("cancelAnimationFrame", () => undefined);
  document.elementFromPoint = () => pointAt;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

const render = () => act(async () => root.render(createElement(Page)));
const rate = (name: string, tier: GameTier) =>
  act(async () => useAppStore.getState().setGameTier(ref(byName(name)), tier));
const row = (tier: GameTier) =>
  container.querySelector<HTMLElement>(`[data-drop="${tier}"]`)!;
const pool = () => container.querySelector<HTMLElement>('[data-drop=""]')!;
const names = (box: HTMLElement) =>
  [...box.querySelectorAll<HTMLElement>("[data-game]")].map(
    (element) => element.title,
  );
const cover = (name: string) =>
  [...container.querySelectorAll<HTMLElement>("[data-game]")].find(
    (element) => element.title === name,
  )!;

const pointer = (type: string, target: EventTarget, x: number, y: number) =>
  target.dispatchEvent(
    new MouseEvent(type, { bubbles: true, clientX: x, clientY: y, button: 0 }),
  );
/** One animation frame: the drag looks where the pointer is. */
const frame = () =>
  act(async () => {
    const now = frames;
    frames = [];
    for (const callback of now) callback(0);
  });
/** The slot a drop fills: covers are 100 px tall with 6 px between and
 *  6 px above; the test's rows are one column wide. */
const slotY = (index: number) => 6 + index * 106 + 1;

/** Press a cover, move past the threshold, point at `target` at `index`. */
async function dragTo(name: string, target: HTMLElement, index = 0) {
  await act(async () => {
    pointer("pointerdown", cover(name), 0, 0);
    pointer("pointermove", window, 20, 20);
  });
  pointAt = target;
  await act(async () => pointer("pointermove", window, 5, slotY(index)));
  await frame();
}
const release = () => act(async () => pointer("pointerup", window, 0, 0));

describe("the Tier list page", () => {
  it("shows six rows, S to F, and the played games without a tier on the right, most played first", async () => {
    await rate("Elden Ring", "S");
    await render();
    expect(
      [...container.querySelectorAll("[data-tier-row]")].map((element) =>
        element.getAttribute("data-tier-row"),
      ),
    ).toEqual(["S", "A", "B", "C", "D", "F"]);
    expect(names(row("S"))).toEqual(["Elden Ring"]);
    expect(names(pool())).toEqual(["Portal 2", "Hades", "Celeste"]);
    expect(container.textContent).toContain("1 of 5 ranked");
  });

  it("hides never played games from Unranked until the switch is on", async () => {
    await render();
    const toggle = [...container.querySelectorAll("label")].find((label) =>
      label.textContent?.includes("never played"),
    )!;
    expect(toggle.textContent).toBe("Show 1 never played");
    await act(async () => toggle.querySelector("input")!.click());
    expect(names(pool())).toContain("Never Played");
  });

  it("leaves out the games a shelf hides from All games", async () => {
    useAppStore.setState({
      personalShelves: [
        { id: "fav", name: "Favorites of mine" },
        { id: "secret", name: "Secret", hiddenIn: ["all"] },
      ],
    });
    await act(async () =>
      useAppStore
        .getState()
        .updateGameJournal(ref(byName("Portal 2")), { shelfIds: ["secret"] }),
    );
    await rate("Portal 2", "S");
    await render();
    expect(container.textContent).not.toContain("Portal 2");
  });

  it("drags a game into a tier, at a place", async () => {
    await rate("Elden Ring", "A");
    await rate("Hades", "A");
    await render();
    await dragTo("Celeste", row("A"), 1);
    // The others make room where it will land.
    expect(names(row("A"))).toEqual(["Elden Ring", "Celeste", "Hades"]);
    await release();
    expect(tierOf("Celeste")).toBe("A");
    expect(names(row("A"))).toEqual(["Elden Ring", "Celeste", "Hades"]);
    expect(names(pool())).not.toContain("Celeste");
  });

  it("reorders inside a tier, and moves between tiers", async () => {
    await rate("Elden Ring", "B");
    await rate("Hades", "B");
    await rate("Celeste", "C");
    await render();
    await dragTo("Hades", row("B"), 0);
    await release();
    expect(names(row("B"))).toEqual(["Hades", "Elden Ring"]);
    await dragTo("Celeste", row("B"), 1);
    await release();
    expect(names(row("B"))).toEqual(["Hades", "Celeste", "Elden Ring"]);
    expect(names(row("C"))).toEqual([]);
  });

  it("drags into an empty tier", async () => {
    await render();
    await dragTo("Portal 2", row("F"), 0);
    await release();
    expect(tierOf("Portal 2")).toBe("F");
  });

  it("takes the tier away when a game is dragged to Unranked", async () => {
    await rate("Hades", "D");
    await render();
    await dragTo("Hades", pool());
    await release();
    expect(tierOf("Hades")).toBeUndefined();
    expect(names(pool())).toContain("Hades");
  });

  it("puts the game back on Esc", async () => {
    await rate("Hades", "D");
    await render();
    await dragTo("Hades", row("S"), 0);
    expect(names(row("S"))).toEqual(["Hades"]);
    await act(async () =>
      window.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      ),
    );
    await release();
    expect(tierOf("Hades")).toBe("D");
    expect(names(row("S"))).toEqual([]);
    expect(document.querySelector(".ring-accent.fixed")).toBeNull();
  });

  it("reorders while a shelf is picked and leaves the games it hides where they are", async () => {
    for (const name of ["Elden Ring", "Portal 2", "Hades"])
      await rate(name, "B");
    await render();
    await act(async () => {
      const select = container.querySelector<HTMLSelectElement>(
        'select[aria-label="Games to show"]',
      )!;
      select.value = "fav";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(names(row("B"))).toEqual(["Elden Ring", "Hades"]);
    await dragTo("Hades", row("B"), 0);
    await release();
    await act(async () => {
      const select = container.querySelector<HTMLSelectElement>(
        'select[aria-label="Games to show"]',
      )!;
      select.value = "all";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(names(row("B"))).toEqual(["Hades", "Elden Ring", "Portal 2"]);
  });

  it("sets the tier of the focused cover with its letter, and Delete clears it", async () => {
    await render();
    const key = (name: string, init: KeyboardEventInit) =>
      act(async () => {
        cover(name).focus();
        cover(name).dispatchEvent(
          new KeyboardEvent("keydown", { bubbles: true, ...init }),
        );
      });
    await key("Celeste", { key: "a" });
    expect(tierOf("Celeste")).toBe("A");
    await key("Celeste", { key: "Delete" });
    expect(tierOf("Celeste")).toBeUndefined();
  });

  it("moves the focused cover inside its tier with Alt and the arrow keys", async () => {
    await rate("Elden Ring", "S");
    await rate("Hades", "S");
    await render();
    await act(async () => {
      cover("Hades").focus();
      cover("Hades").dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "ArrowLeft",
          altKey: true,
          bubbles: true,
        }),
      );
    });
    expect(names(row("S"))).toEqual(["Hades", "Elden Ring"]);
    expect(document.activeElement).toBe(cover("Hades"));
  });

  it("opens Details on a click", async () => {
    await render();
    await act(async () => {
      pointer("pointerdown", cover("Hades"), 0, 0);
      pointer("pointerup", window, 0, 0);
    });
    expect(useGameDetailsRequest.getState().request).toMatchObject({
      gameId: 3,
    });
    expect(useAppStore.getState().activeView).toBe("games");
  });

  it("offers the way back to the Profile when the Profile opened it", async () => {
    await render();
    expect(container.textContent).not.toContain("Back to Profile");
    await act(async () =>
      useTierListEntry.setState({ fromProfile: true, tier: "S" }),
    );
    const back = [...container.querySelectorAll("button")].find(
      (button) => button.textContent === "Back to Profile",
    )!;
    await act(async () => back.click());
    expect(useAppStore.getState().activeView).toBe("profile");
  });
});
