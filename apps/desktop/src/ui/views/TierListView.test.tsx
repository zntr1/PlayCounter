// @vitest-environment happy-dom
import { act, createElement, useLayoutEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildPlayerCard } from "@playcounter/core/account/playerCard";
import type { GameTier } from "@playcounter/core/personalLibrary";
import { publishPlayerCard } from "../../account/playerCardStore";
import { getGameJournal, useAppStore, type GameIdentityRef } from "../../store";
import { useGameDetailsRequest } from "../openGameDetails";
import { useTemporaryTierGames, useTierListEntry } from "../tierListEntry";
import { TierListView } from "./TierListView";

const { searchLibraryGames } = vi.hoisted(() => ({
  searchLibraryGames: vi.fn(),
}));
vi.mock("../../library/gameLookup", () => ({ searchLibraryGames }));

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
  useTemporaryTierGames.setState(useTemporaryTierGames.getInitialState());
  searchLibraryGames.mockReset();
  searchLibraryGames.mockResolvedValue([
    {
      id: 100,
      igdbId: 100,
      name: "Ocarina of Time",
      coverUrl: "https://images.example/100.jpg",
      source: "igdb",
      releaseYear: 1998,
      platforms: ["Nintendo 64", "Nintendo GameCube"],
    },
    // In the library already: not offered again.
    {
      id: 3,
      igdbId: 3,
      name: "Hades",
      coverUrl: "https://images.example/3.jpg",
      source: "igdb",
    },
  ]);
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
const pickShelf = (id: string) =>
  act(async () => {
    const select = container.querySelector<HTMLSelectElement>(
      'select[aria-label="Games to show"]',
    )!;
    select.value = id;
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
const pool = () => container.querySelector<HTMLElement>('[data-drop=""]')!;
/** The games' names: their labels say the name first. */
const names = (box: HTMLElement) =>
  [...box.querySelectorAll<HTMLElement>("[data-game]")].map(
    (element) => element.getAttribute("aria-label")!.split(",")[0],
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

  // Phil, 2026-12-18: the page can be looked at with a controller (the
  // right stick scrolls it), but the covers are not controller items.
  it("gives the controller no covers to select", async () => {
    await render();
    expect(names(pool()).length).toBeGreaterThan(0);
    expect(
      container.querySelectorAll("[data-game][data-controller-item]"),
    ).toHaveLength(0);
  });

  // docs/tier-list-plan.md: Share opens the picture; empty tiers are left
  // out, so with nothing ranked there is nothing to share.
  it("shares only once a game has a tier, titled after the picked shelf", async () => {
    await render();
    const share = () =>
      [...container.querySelectorAll("button")].find(
        (button) => button.textContent === "Share",
      )!;
    expect(share().disabled).toBe(true);
    await rate("Elden Ring", "S");
    expect(share().disabled).toBe(false);
    await act(async () => {
      const select = container.querySelector<HTMLSelectElement>(
        'select[aria-label="Games to show"]',
      )!;
      select.value = "fav";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await act(async () => share().click());
    expect(
      document.querySelector<HTMLInputElement>('input[maxlength="60"]')?.value,
    ).toBe("My Favorites of mine tier list");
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

// Phil, 2026-12-15: games not in the library go on the list for once; they
// are never saved and go when the page is left, after a question.
describe("games only for this list", () => {
  const search = async (text: string) => {
    const input = container.querySelector<HTMLInputElement>(
      'input[aria-label="Find an unranked game"]',
    )!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )!.set!.call(input, text);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    // The search waits for typing to pause.
    await act(() => new Promise((resolve) => setTimeout(resolve, 520)));
  };
  const catalogCover = (name: string) =>
    [
      ...container.querySelectorAll<HTMLElement>("[data-game^='catalog:']"),
    ].find((element) => element.getAttribute("aria-label")?.startsWith(name))!;
  const saved = () =>
    Object.values(useAppStore.getState().gameJournals).some(
      (journal) => journal.game.gameId === 100 || journal.game.igdbId === 100,
    );

  it("offers catalog games the library does not have under the search", async () => {
    await render();
    await search("ocarina");
    // Main games and remasters only: no editions, packs or DLC (Phil,
    // 2026-12-15: "finden wir auch recht viel Schund").
    expect(searchLibraryGames).toHaveBeenCalledWith(
      expect.any(String),
      "ocarina",
      expect.objectContaining({ mainGamesAndRemastersOnly: true }),
    );
    expect(container.textContent).toContain("Found on IGDB");
    const offered = [
      ...container.querySelectorAll<HTMLElement>("[data-game^='catalog:']"),
    ].map((element) => element.getAttribute("aria-label"));
    expect(offered).toEqual(["Ocarina of Time, from IGDB"]);
  });

  it("says each catalog game's platforms and year, short", async () => {
    await render();
    await search("ocarina");
    expect(catalogCover("Ocarina of Time").textContent).toBe(
      "Ocarina of Time1998 · N64, GameCube",
    );
  });

  it("puts a dragged catalog game into a tier, and saves nothing about it", async () => {
    await rate("Elden Ring", "S");
    await rate("Hades", "S");
    await render();
    await search("ocarina");
    await act(async () => {
      pointer("pointerdown", catalogCover("Ocarina of Time"), 0, 0);
      pointer("pointermove", window, 20, 20);
    });
    pointAt = row("S");
    await act(async () => pointer("pointermove", window, 5, slotY(1)));
    await frame();
    await release();
    expect(names(row("S"))).toEqual(["Elden Ring", "Ocarina of Time", "Hades"]);
    expect(saved()).toBe(false);
    // The library's games got their places saved around it.
    expect(
      getGameJournal(useAppStore.getState(), ref(byName("Hades"))).tierPos,
    ).toBeGreaterThan(
      getGameJournal(useAppStore.getState(), ref(byName("Elden Ring")))
        .tierPos!,
    );
  });

  it("puts a clicked catalog game on the list without a tier, marked", async () => {
    await render();
    await search("ocarina");
    await act(async () => {
      pointer("pointerdown", catalogCover("Ocarina of Time"), 0, 0);
      pointer("pointerup", window, 0, 0);
    });
    expect(
      pool().querySelector("[data-game^='list:']")?.getAttribute("aria-label"),
    ).toBe("Ocarina of Time, unranked, only on this list");
    expect(saved()).toBe(false);
  });

  it("asks before the page is left: Stay keeps the games, Leave removes them", async () => {
    await render();
    await search("ocarina");
    await act(async () => {
      pointer("pointerdown", catalogCover("Ocarina of Time"), 0, 0);
      pointer("pointerup", window, 0, 0);
    });
    await act(async () => useAppStore.getState().setActiveView("history"));
    expect(useAppStore.getState().activeView).toBe("tierList");
    const button = (label: string) =>
      [...document.querySelectorAll("button")].find(
        (candidate) => candidate.textContent === label,
      )!;
    expect(document.body.textContent).toContain("Leave the tier list?");
    expect(document.body.textContent).toContain(
      "1 game was added just for this list and won't be saved. It'll be cleared when you leave.",
    );
    await act(async () => button("Stay").click());
    expect(useAppStore.getState().activeView).toBe("tierList");
    expect(useTemporaryTierGames.getState().games).toHaveLength(1);

    await act(async () => useAppStore.getState().setActiveView("history"));
    await act(async () => button("Leave").click());
    expect(useAppStore.getState().activeView).toBe("history");
    expect(useTemporaryTierGames.getState().games).toEqual([]);
  });

  it("leaves without a question when nothing was added", async () => {
    await render();
    await act(async () => useAppStore.getState().setActiveView("history"));
    expect(useAppStore.getState().activeView).toBe("history");
  });

  it("asks before a click on a library game opens Details elsewhere", async () => {
    await render();
    await search("ocarina");
    await act(async () => {
      pointer("pointerdown", catalogCover("Ocarina of Time"), 0, 0);
      pointer("pointerup", window, 0, 0);
    });
    useGameDetailsRequest.setState({ request: null });
    await search("");
    await act(async () => {
      pointer("pointerdown", cover("Celeste"), 0, 0);
      pointer("pointerup", window, 0, 0);
    });
    expect(useGameDetailsRequest.getState().request).toBeNull();
    await act(async () =>
      [...document.querySelectorAll("button")]
        .find((candidate) => candidate.textContent === "Leave")!
        .click(),
    );
    expect(useAppStore.getState().activeView).toBe("games");
    expect(useGameDetailsRequest.getState().request).toMatchObject({
      gameId: 4,
    });
  });
});

// Phil, 2026-12-15: with a shelf picked, a library game that is not on the
// shelf can be put on the list too. The shelf stays as it is (B); the game
// keeps the tier it gets, and is on this list until the page is left.
describe("library games a picked shelf leaves out", () => {
  const typeSearch = async (text: string) => {
    const input = container.querySelector<HTMLInputElement>(
      'input[aria-label="Find an unranked game"]',
    )!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )!.set!.call(input, text);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(() => new Promise((resolve) => setTimeout(resolve, 520)));
  };
  const section = (heading: string) =>
    [...container.querySelectorAll("h3")].find(
      (element) => element.textContent === heading,
    )?.parentElement ?? null;
  const fromLibrary = () =>
    [
      ...(section("From your library")?.querySelectorAll<HTMLElement>(
        "[data-game]",
      ) ?? []),
    ].map((element) => element.getAttribute("aria-label")!.split(",")[0]);

  it("finds library games the shelf leaves out under From your library, not under IGDB", async () => {
    searchLibraryGames.mockResolvedValue([
      {
        id: 4,
        igdbId: 4,
        name: "Celeste",
        coverUrl: "https://images.example/4.jpg",
        source: "igdb",
      },
    ]);
    await render();
    await pickShelf("fav");
    await typeSearch("cel");
    expect(fromLibrary()).toEqual(["Celeste"]);
    expect(section("Found on IGDB")?.querySelector("[data-game]") ?? null).toBe(
      null,
    );
  });

  it("puts one on the list with its tier saved and the shelf left as it is", async () => {
    await render();
    await pickShelf("fav");
    await typeSearch("portal");
    const before = useAppStore.getState().personalShelves;
    const result =
      section("From your library")!.querySelector<HTMLElement>("[data-game]")!;
    await act(async () => {
      pointer("pointerdown", result, 0, 0);
      pointer("pointermove", window, 20, 20);
    });
    pointAt = row("S");
    await act(async () => pointer("pointermove", window, 5, slotY(0)));
    await frame();
    await release();
    expect(names(row("S"))).toEqual(["Portal 2"]);
    expect(tierOf("Portal 2")).toBe("S");
    expect(useAppStore.getState().personalShelves).toBe(before);
    expect(
      getGameJournal(useAppStore.getState(), ref(byName("Portal 2"))).shelfIds,
    ).toEqual([]);
    expect(row("S").querySelector<HTMLElement>("[data-game]")!.title).toBe(
      "Portal 2: not on Favorites of mine, on this list until you leave this page",
    );
  });

  it("leaves without a question, and the game is no longer on the shelf's list", async () => {
    await render();
    await pickShelf("fav");
    await typeSearch("portal");
    await act(async () => {
      const result =
        section("From your library")!.querySelector<HTMLElement>(
          "[data-game]",
        )!;
      pointer("pointerdown", result, 0, 0);
      pointer("pointerup", window, 0, 0);
    });
    // On the list (not only among the results), marked.
    const onList = () =>
      [...pool().querySelectorAll<HTMLElement>("[data-game]")].some((element) =>
        element.title.startsWith("Portal 2: not on"),
      );
    expect(onList()).toBe(true);
    await act(async () => useAppStore.getState().setActiveView("history"));
    expect(useAppStore.getState().activeView).toBe("history");
    // The app takes the page down when another one shows.
    await act(async () => root.unmount());
    root = createRoot(container);
    await act(async () => useAppStore.getState().setActiveView("tierList"));
    await render();
    await pickShelf("fav");
    expect(onList()).toBe(false);
    expect(names(pool())).not.toContain("Portal 2");
  });

  it("has no From your library while All games is picked: every game is on the page", async () => {
    await render();
    await typeSearch("portal");
    expect(section("From your library")).toBeNull();
  });
});

// Phil, 2026-12-15: a list on another basis ("Soulslikes, easiest to
// hardest") must not change the games' own tiers. (A): a free list, only on
// the page, never saved.
describe("the free list", () => {
  const button = (label: string) =>
    [...document.querySelectorAll("button")].find(
      (candidate) => candidate.textContent === label,
    )!;
  const clickButton = (label: string) => act(async () => button(label).click());
  const edit = (tier: GameTier, text: string) =>
    act(async () => {
      const input = document.querySelector<HTMLInputElement>(
        `input[aria-label="Tier ${tier}"]`,
      )!;
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )!.set!.call(input, text);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  const labels = () =>
    [...container.querySelectorAll("[data-tier-row] b")].map(
      (label) => label.textContent,
    );
  const key = (name: string, init: KeyboardEventInit) =>
    act(async () => {
      cover(name).focus();
      cover(name).dispatchEvent(
        new KeyboardEvent("keydown", { bubbles: true, ...init }),
      );
    });

  it("starts empty: every game waits in Unranked, the rated ones too", async () => {
    await rate("Elden Ring", "S");
    await render();
    await clickButton("Free list");
    expect(names(row("S"))).toEqual([]);
    expect(names(pool())).toContain("Elden Ring");
  });

  it("uses free tier names on the board, covers, menu and picture only", async () => {
    await rate("Elden Ring", "F");
    await render();
    expect(button("Edit tiers")).toBeUndefined();
    await clickButton("Free list");
    await key("Elden Ring", { key: "s" });
    await clickButton("Edit tiers");
    await edit("S", " GOAT ");
    await edit("A", "Great");
    await edit("B", "Good");
    for (const tier of ["C", "D", "F"] as const) await edit(tier, "");
    await clickButton("Apply");
    expect(labels()).toEqual(["GOAT", "Great", "Good"]);
    expect(cover("Elden Ring").getAttribute("aria-label")).toBe(
      "Elden Ring, tier GOAT",
    );
    await key("Celeste", { key: "f" });
    expect(names(pool())).toContain("Celeste");
    await key("Celeste", { key: "a" });
    expect(names(row("A"))).toEqual(["Celeste"]);
    await dragTo("Hades", row("B"));
    await release();
    expect(names(row("B"))).toEqual(["Hades"]);

    await act(async () => {
      cover("Hades").dispatchEvent(
        new MouseEvent("contextmenu", { bubbles: true }),
      );
    });
    const choices = [
      ...document.querySelectorAll<HTMLElement>('[role="menuitemradio"]'),
    ];
    expect(choices.map((item) => item.textContent)).toEqual(labels());
    await act(async () => choices[0].click());
    expect(names(row("S"))).toContain("Hades");
    await clickButton("My ratings");
    expect(labels()).toEqual(["S", "A", "B", "C", "D", "F"]);
    expect(names(row("F"))).toEqual(["Elden Ring"]);
    expect(tierOf("Hades")).toBeUndefined();
    await clickButton("Free list");
    expect(labels()).toEqual(["GOAT", "Great", "Good"]);
    await clickButton("Share");
    expect(
      [...document.querySelectorAll("[data-picture-tier] b")].map(
        (label) => label.textContent,
      ),
    ).toEqual(["GOAT", "Great"]);
  });

  it("returns games in cleared tiers to Unranked, including off-shelf games", async () => {
    await render();
    await clickButton("Free list");
    await key("Portal 2", { key: "s" });
    await key("Hades", { key: "a" });
    await pickShelf("fav");
    await clickButton("Edit tiers");
    await act(async () =>
      document
        .querySelector<HTMLButtonElement>('[aria-label="Clear tier S"]')!
        .click(),
    );
    expect(document.body.textContent).toContain(
      "Games in removed tiers will return to Unranked.",
    );
    await clickButton("Apply");
    await pickShelf("all");
    expect(labels()).toEqual(["A", "B", "C", "D", "F"]);
    expect(names(pool())).toContain("Portal 2");
    expect(names(row("A"))).toEqual(["Hades"]);
    await clickButton("Edit tiers");
    await clickButton("Restore defaults");
    await clickButton("Apply");
    expect(labels()).toEqual(["S", "A", "B", "C", "D", "F"]);
    expect(names(row("S"))).toEqual([]);
    expect(names(row("A"))).toEqual(["Hades"]);
  });

  it("requires a named tier, rejects duplicate names and discards cancelled edits", async () => {
    await render();
    await clickButton("Free list");
    await clickButton("Edit tiers");
    for (const tier of ["S", "A", "B", "C", "D", "F"] as const)
      await edit(tier, " ");
    expect(button("Apply").disabled).toBe(true);
    await edit("B", "Good");
    expect(button("Apply").disabled).toBe(false);
    await edit("C", " good ");
    expect(button("Apply").disabled).toBe(true);
    await clickButton("Cancel");
    expect(labels()).toEqual(["S", "A", "B", "C", "D", "F"]);
  });

  it("protects edited names even before ranking and clears them on leaving", async () => {
    await render();
    await clickButton("Free list");
    await clickButton("Edit tiers");
    await edit("S", "Best ever");
    await clickButton("Apply");
    await clickButton("My ratings");
    await act(async () => useAppStore.getState().setActiveView("history"));
    expect(useAppStore.getState().activeView).toBe("tierList");
    await clickButton("Leave");
    expect(useAppStore.getState().activeView).toBe("history");
    expect(useTemporaryTierGames.getState().freeLabels).toBeNull();
  });

  it("never changes a game's own tier", async () => {
    await rate("Elden Ring", "S");
    await render();
    await clickButton("Free list");
    await key("Elden Ring", { key: "f" });
    expect(names(row("F"))).toEqual(["Elden Ring"]);
    await dragTo("Hades", row("F"), 0);
    await release();
    expect(names(row("F"))).toEqual(["Hades", "Elden Ring"]);
    expect(tierOf("Elden Ring")).toBe("S");
    expect(tierOf("Hades")).toBeUndefined();

    await clickButton("My ratings");
    expect(names(row("S"))).toEqual(["Elden Ring"]);
    expect(names(row("F"))).toEqual([]);
    // Back to the free list: it is still there while the page is open.
    await clickButton("Free list");
    expect(names(row("F"))).toEqual(["Hades", "Elden Ring"]);
  });

  it("asks before the page is left, and is gone after", async () => {
    await render();
    await clickButton("Free list");
    await key("Celeste", { key: "b" });
    await act(async () => useAppStore.getState().setActiveView("history"));
    expect(useAppStore.getState().activeView).toBe("tierList");
    expect(document.body.textContent).toContain(
      "Your free list isn't saved and will be cleared when you leave.",
    );
    await act(async () =>
      [...document.querySelectorAll("button")]
        .find((button) => button.textContent === "Leave")!
        .click(),
    );
    expect(useAppStore.getState().activeView).toBe("history");
    await act(async () => root.unmount());
    root = createRoot(container);
    await act(async () => useAppStore.getState().setActiveView("tierList"));
    await render();
    await clickButton("Free list");
    expect(names(row("B"))).toEqual([]);
  });

  it("leaves without a question while the free list is still empty", async () => {
    await render();
    await clickButton("Free list");
    await act(async () => useAppStore.getState().setActiveView("history"));
    expect(useAppStore.getState().activeView).toBe("history");
  });
});
