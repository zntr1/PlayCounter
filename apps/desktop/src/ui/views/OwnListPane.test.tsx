// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildPlayerCard } from "@playcounter/core/account/playerCard";
import {
  addGames,
  conflictCopy,
  newOwnList,
  placeGame,
  type OwnTierList,
} from "@playcounter/core/ownTierList";
import { publishPlayerCard } from "../../account/playerCardStore";
import { setAccountSession, useAccount } from "../../account/session";
import { useAppStore } from "../../store";
import { useTemporaryTierGames } from "../tierListEntry";
import { TierListView } from "./TierListView";

const { searchLibraryGames, accountHas } = vi.hoisted(() => ({
  searchLibraryGames: vi.fn(),
  accountHas: vi.fn(),
}));
vi.mock("../../library/gameLookup", () => ({ searchLibraryGames }));
vi.mock("../../account/runtime", async (original) => ({
  ...(await original<typeof import("../../account/runtime")>()),
  accountHas,
}));

// Written from docs/online-konten/umsetzungsplan.md, section 4, "Bedienung".

const IGDB = (id: number) =>
  `https://images.igdb.com/igdb/image/upload/t_cover_big/co${id}.jpg`;
const LIBRARY = [
  { id: 1, name: "Elden Ring", tier: "S", shelves: ["souls"] },
  { id: 2, name: "Sekiro", shelves: ["souls"] },
  { id: 3, name: "Hades", tier: "A", shelves: [] },
  { id: 4, name: "Secret Game", shelves: ["souls", "hidden"] },
] as const;

let container: HTMLDivElement;
let root: Root;

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(null, { status: 204 })),
  );
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  localStorage.clear();
  useAppStore.setState(useAppStore.getInitialState(), true);
  useAppStore.setState({
    activeView: "tierList",
    personalShelves: [
      { id: "souls", name: "Souls" },
      { id: "hidden", name: "Hidden", hiddenIn: ["all"] },
    ],
  });
  for (const game of LIBRARY)
    useAppStore.getState().updateGameJournal(
      {
        gameId: game.id,
        igdbId: game.id,
        source: "igdb",
        gameName: game.name,
      },
      { shelfIds: [...game.shelves] },
    );
  useTemporaryTierGames.setState(useTemporaryTierGames.getInitialState());
  publishPlayerCard(
    buildPlayerCard(
      LIBRARY.map((game) => ({
        gameId: game.id,
        igdbId: game.id,
        source: "igdb" as const,
        name: game.name,
        coverUrl: IGDB(game.id),
        totalSeconds: 3600,
        sessionCount: 1,
      })),
      (game) => {
        const known = LIBRARY.find((entry) => entry.id === game.gameId)!;
        return {
          ...("tier" in known ? { tier: known.tier } : {}),
          shelfIds: [...known.shelves],
        };
      },
    ),
  );
  accountHas.mockReset().mockReturnValue(false);
  searchLibraryGames.mockReset().mockResolvedValue([]);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => root.render(createElement(TierListView)));
});
afterEach(async () => {
  await act(async () => root.unmount());
  setAccountSession(null);
  container.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const lists = () => useAppStore.getState().tierLists;
const button = (text: string) =>
  [...document.querySelectorAll("button")].filter(
    (element) =>
      element.textContent?.trim() === text && !element.closest(".hidden"),
  )[0];
const click = (text: string) => act(async () => button(text).click());
const type = (label: string, value: string) =>
  act(async () => {
    const input = [
      ...document.querySelectorAll<HTMLInputElement>(
        `input[aria-label="${label}"]`,
      ),
    ].find((element) => !element.closest(".hidden"))!;
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
/** Covers of the list on screen: the page's own board waits hidden. */
const covers = (selector: string) =>
  [
    ...container.querySelectorAll<HTMLElement>(`${selector} [data-game]`),
  ].filter((element) => !element.closest(".hidden"));
const names = (selector: string) =>
  covers(selector).map((element) => element.title.split(":")[0]);
const press = (name: string, key: string) =>
  act(async () => {
    const cover = covers("").find(
      (element) => element.title.split(":")[0] === name,
    )!;
    cover.focus();
    cover.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
  });
const text = () => document.body.textContent!;
const pickSource = (value: string) =>
  act(async () => {
    const select = document.querySelector<HTMLSelectElement>(
      'select[aria-label="Where the games come from"]',
    )!;
    select.value = value;
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
const wait = () => act(async () => vi.advanceTimersByTimeAsync(500));

const saved = (name = "WoW again?"): OwnTierList => {
  const games = [
    { key: "igdb:960", igdbId: 960, name: "WotLK", coverUrl: IGDB(960) },
    { key: "custom:-7", name: "Homemade" },
  ];
  return placeGame(
    addGames(
      newOwnList("wow", name, "2026-12-23T20:00:00.000Z"),
      games.map((game) => ({ game })),
    ),
    "igdb:960",
    "s",
  );
};
/** The page's title: it opens the menu with every list. */
const title = () => container.querySelector<HTMLElement>("h1 button")!;
const openLists = () => act(async () => title().click());
/** Something from the open list's "…" menu. */
const more = async (item: string) => {
  await act(async () =>
    container
      .querySelector<HTMLElement>('[aria-label="More for this list"]')!
      .click(),
  );
  await click(item);
};
const openSaved = async (list = saved()) => {
  await act(async () => useAppStore.setState({ tierLists: [list] }));
  await openLists();
  await click("My lists");
  await click(list.name);
};

/** The row of a game in the list of games to pick. */
const tick = (name: string) =>
  act(async () =>
    [...document.querySelectorAll<HTMLElement>("[role=dialog] li label")]
      .find((label) => label.textContent!.startsWith(name))!
      .querySelector("input")!
      .click(),
  );
const offered = () =>
  [...document.querySelectorAll<HTMLElement>("[role=dialog] li label")].map(
    (label) => label.textContent,
  );

// Phil, 2026-12-23: a new list is guided: its name, its tiers, the games to
// choose from, then it is saved.
describe("a new list", () => {
  const start = async (name = "Best runs") => {
    await openLists();
    await click("New list");
    if (name) await type("Name of the list", name);
  };

  it("asks for the name, the tiers and the games, and is saved then", async () => {
    await start("");
    expect(text()).toContain("Step 1 of 3");
    expect(button("Next").disabled).toBe(true);
    await type("Name of the list", "Best runs");
    await click("Next");
    expect(text()).toContain("Step 2 of 3");
    await type("Tier S", "GOAT");
    await type("Tier F", "");
    await click("Next");
    expect(text()).toContain("Step 3 of 3");
    await tick("Hades");
    await tick("Sekiro");
    expect(text()).toContain("2 games picked");
    expect(lists()).toEqual([]);
    await click("Create list");

    expect(lists()).toHaveLength(1);
    expect(lists()[0].name).toBe("Best runs");
    expect(lists()[0].tiers.map((tier) => tier.name)).toEqual([
      "GOAT",
      "A",
      "B",
      "C",
      "D",
    ]);
    // The page shows it, with the games ready to be ranked.
    expect(title().textContent).toBe("Best runs");
    expect(names('[data-drop=""]')).toEqual(["Hades", "Sekiro"]);
    // From now on every change is saved, and leaving asks nothing.
    await press("Hades", "1");
    expect(lists()[0].places).toEqual({ s: ["igdb:3"] });
    await act(async () => useAppStore.getState().setActiveView("history"));
    expect(useAppStore.getState().activeView).toBe("history");
  });

  it("collects games from several places, and keeps them on the way back", async () => {
    await start();
    await click("Next");
    await click("Next");
    await pickSource("shelf:souls");
    await click("Select all");
    await pickSource("official:soulslikes");
    await tick("Bloodborne");
    await click("Back");
    await click("Next");
    expect(text()).toContain("3 games picked");
    await click("Create list");
    expect(lists()[0].games.map((game) => game.name)).toEqual([
      "Elden Ring",
      "Sekiro",
      "Bloodborne",
    ]);
  });

  it("takes over the games of My ratings with their tiers, and of an Official List", async () => {
    await start();
    await click("Next");
    await click("Next");
    await pickSource("ratings");
    await click("Select all");
    await pickSource("official:soulslikes");
    await tick("Bloodborne");
    await click("Create list");
    expect(lists()[0].places).toEqual({ s: ["igdb:1"], a: ["igdb:3"] });
    expect(lists()[0].games).toHaveLength(3);
  });

  it("stays as it is when the shelf changes later", async () => {
    await start();
    await click("Next");
    await click("Next");
    await pickSource("shelf:souls");
    await click("Select all");
    await click("Create list");
    const before = lists()[0];
    expect(before.games).toHaveLength(2);
    await act(async () => useAppStore.setState({ personalShelves: [] }));
    expect(lists()[0]).toBe(before);
  });

  it("offers hidden games nowhere by itself", async () => {
    await start();
    await click("Next");
    await click("Next");
    expect(offered()).toHaveLength(3);
    expect(offered().join()).not.toContain("Secret Game");
  });

  it("finds games the library doesn't have, expansions with the switch", async () => {
    searchLibraryGames.mockImplementation(async (_api, _query, options) =>
      options.mainGamesAndRemastersOnly
        ? []
        : [{ id: 961, igdbId: 961, name: "Legion", coverUrl: IGDB(961) }],
    );
    await start();
    await click("Next");
    await click("Next");
    await type("Find a game", "legion");
    await wait();
    await act(async () =>
      [...document.querySelectorAll("[role=dialog] label")]
        .find((label) => label.textContent === "Show expansions and editions")!
        .querySelector("input")!
        .click(),
    );
    await wait();
    await tick("Legion");
    await click("Create list");
    expect(lists()[0].games.map((game) => game.key)).toEqual(["igdb:961"]);
    expect(useAppStore.getState().playcounterLibrary.size).toBe(0);
  });

  it("asks before picked games are thrown away", async () => {
    await start();
    await click("Next");
    await click("Next");
    await tick("Hades");
    const close = () =>
      act(async () =>
        document
          .querySelector<HTMLElement>(
            "[role=dialog] [data-modal-header] button",
          )!
          .click(),
      );
    await close();
    expect(text()).toContain("Discard this new list?");
    await click("Keep going");
    expect(text()).toContain("1 game picked");
    await close();
    await click("Discard");
    expect(document.querySelector("[role=dialog]")).toBeNull();
    expect(lists()).toEqual([]);
  });
});

describe("a saved list", () => {
  it("shows its games, and a name where no cover is known", async () => {
    await openSaved();
    expect(names('[data-tier-row="s"]')).toEqual(["WotLK"]);
    expect(names('[data-drop=""]')).toEqual(["Homemade"]);
    expect(
      covers('[data-drop=""]')[0].querySelector("[data-name-tile]")!
        .textContent,
    ).toBe("Homemade");
  });

  // Phil on the Official Lists, 2026-12-23: a mouse only drags.
  it("does nothing on a mouse click, and opens the tiers with Enter", async () => {
    await openSaved();
    const cover = covers('[data-tier-row="s"]')[0];
    await act(async () => {
      for (const kind of ["pointerdown", "pointerup"])
        cover.dispatchEvent(new MouseEvent(kind, { bubbles: true, button: 0 }));
      cover.click();
    });
    expect(document.querySelector('[role="menuitemradio"]')).toBeNull();
    await press("WotLK", "Enter");
    expect(document.querySelectorAll('[role="menuitemradio"]')).toHaveLength(6);
    await click("B");
    expect(lists()[0].places).toEqual({ b: ["igdb:960"] });
  });

  // Phil, 2026-12-24: the x on a cover.
  it("takes a ranked game back to Unranked with the x on its cover, and an unranked one off the list", async () => {
    await openSaved();
    const remove = (name: string) =>
      covers("")
        .find((element) => element.title.split(":")[0] === name)!
        .parentElement!.querySelector<HTMLElement>("[data-remove]")!;
    expect(remove("WotLK").title).toBe("Back to Unranked");
    await act(async () => remove("WotLK").click());
    expect(lists()[0].places.s ?? []).toEqual([]);
    expect(lists()[0].games).toHaveLength(2);

    expect(remove("WotLK").title).toBe("Remove from this list");
    await act(async () => remove("WotLK").click());
    expect(lists()[0].games.map((game) => game.name)).toEqual(["Homemade"]);
  });

  it("changes no rating, no shelf and not the library", async () => {
    await openSaved();
    const before = useAppStore.getState();
    await type("Search for a game to add", "hades");
    await press("Hades", "f");
    const after = useAppStore.getState();
    expect(lists()[0].places.f).toEqual(["igdb:3"]);
    for (const field of [
      "gameJournals",
      "personalShelves",
      "playcounterLibrary",
      "gameMetadata",
    ] as const)
      expect(after[field]).toBe(before[field]);
  });

  it("finds expansions only with the switch on, and adds what is clicked", async () => {
    searchLibraryGames.mockImplementation(async (_api, _query, options) =>
      options.mainGamesAndRemastersOnly
        ? []
        : [
            {
              id: 961,
              igdbId: 961,
              name: "Legion",
              coverUrl: IGDB(961),
              source: "igdb",
              releaseYear: 2016,
            },
          ],
    );
    await openSaved();
    await type("Search for a game to add", "legion");
    await wait();
    expect(text()).toContain("No other games found on IGDB.");
    await act(async () =>
      [...container.querySelectorAll("label")]
        .filter((label) => !label.closest(".hidden"))
        .find((label) => label.textContent === "Show expansions and editions")!
        .querySelector("input")!
        .click(),
    );
    await wait();
    await press("Legion", "Enter");
    expect(lists()[0].games.at(-1)).toEqual({
      key: "igdb:961",
      igdbId: 961,
      name: "Legion",
      coverUrl: IGDB(961),
    });
    expect(useAppStore.getState().playcounterLibrary.size).toBe(0);
  });

  it("puts the games of a removed tier back to Unranked", async () => {
    await openSaved();
    await more("Edit tiers");
    await type("Tier S", "");
    expect(text()).toContain("Games in removed tiers will return to Unranked.");
    await click("Apply");
    expect(lists()[0].tiers.map((tier) => tier.id)).toEqual([
      "a",
      "b",
      "c",
      "d",
      "f",
    ]);
    expect(names('[data-drop=""]')).toEqual(["WotLK", "Homemade"]);
  });

  it("needs a tier with a name, and a different name for each", async () => {
    await openSaved();
    await more("Edit tiers");
    for (const tier of ["S", "A", "B", "C", "D", "F"])
      await type(`Tier ${tier}`, " ");
    expect(button("Apply").disabled).toBe(true);
    await type("Tier B", "Good");
    expect(button("Apply").disabled).toBe(false);
    await type("Tier C", " good ");
    expect(button("Apply").disabled).toBe(true);
    await click("Cancel");
    expect(lists()[0].tiers).toHaveLength(6);
  });

  it("is renamed, duplicated into a list of its own, and deleted after a question", async () => {
    await openSaved();
    await more("Rename");
    await type("Name of the list", "Classics");
    await click("Save");
    expect(lists()[0].name).toBe("Classics");

    await more("Duplicate");
    await click("Save");
    expect(lists().map((list) => list.name)).toEqual([
      "Classics",
      "Classics (copy)",
    ]);
    await press("Homemade", "s");
    expect(lists()[0].places).toEqual({ s: ["igdb:960"] });

    await more("Delete list");
    expect(lists()).toHaveLength(2);
    await act(async () =>
      [...document.querySelectorAll<HTMLElement>("[role=dialog] button")]
        .find((element) => element.textContent === "Delete list")!
        .click(),
    );
    expect(lists().map((list) => list.name)).toEqual(["Classics"]);
  });

  // Phil, 2026-12-26: "reset" puts everything back to Unranked, in the lists
  // and not in My ratings.
  it("is reset after a question: every game is unranked, and stays on it", async () => {
    await openSaved();
    await more("Reset");
    await click("Cancel");
    expect(lists()[0].places).toEqual({ s: ["igdb:960"] });

    const before = lists()[0];
    await more("Reset");
    await click("Reset");
    expect(lists()[0]).toMatchObject({
      name: before.name,
      tiers: before.tiers,
      games: before.games,
      places: {},
    });
    expect(names('[data-drop=""]')).toEqual(["WotLK", "Homemade"]);
    // Nothing is left to reset.
    await more("Reset");
    expect(document.querySelector("[role=dialog]")).toBeNull();
  });

  it("never takes more games than an account can hold", async () => {
    const full = addGames(
      saved(),
      Array.from({ length: 1_000 }, (_unused, index) => ({
        game: {
          key: `igdb:${5_000 + index}`,
          name: `A rather long name of a game ${index}`,
          coverUrl: IGDB(5_000 + index),
        },
      })),
    );
    await openSaved(full);
    await type("Search for a game to add", "hades");
    await press("Hades", "Enter");
    expect(lists()[0].games).toHaveLength(full.games.length);
    expect(useAppStore.getState().toasts.at(-1)?.title).toBe(
      "This list is full",
    );
  });
});

describe("the Official Lists", () => {
  it("can be copied with the player's places", async () => {
    await openLists();
    await click("Official Lists");
    await click("Genres");
    await click("Soulslikes");
    await press("Elden Ring", "1");
    await more("Copy to my lists");
    await click("Save");
    expect(lists()[0]).toMatchObject({
      name: "Soulslikes",
      origin: { source: "official", id: "soulslikes" },
    });
    expect(Object.values(lists()[0].places).flat()).toHaveLength(1);
    expect(names("[data-tier-row]")).toEqual(["Elden Ring"]);
  });

  it("can be reset too, skipped games included", async () => {
    await openLists();
    await click("Official Lists");
    await click("Genres");
    await click("Soulslikes");
    const all = names("").sort();
    await press("Elden Ring", "1");
    await act(async () =>
      covers("")
        .find((element) => element.title === "Bloodborne")!
        .parentElement!.querySelector<HTMLElement>(
          '[aria-label*="Skip, don\'t know it"]',
        )!
        .click(),
    );
    expect(text()).toContain("Skipped");
    await more("Reset");
    expect(names("[data-tier-row]")).toEqual(["Elden Ring"]);
    await click("Reset");
    expect(names("[data-tier-row]")).toEqual([]);
    expect(names('[data-drop=""]').sort()).toEqual(all);
    expect(text()).not.toContain("Skipped");
  });
});

describe("My ratings", () => {
  it("has no reset", async () => {
    await act(async () =>
      container
        .querySelector<HTMLElement>('[aria-label="More for this list"]')!
        .click(),
    );
    expect(button("Show banner") ?? button("Hide banner")).toBeDefined();
    expect(button("Reset")).toBeUndefined();
  });
});

// Phil, 2026-12-26: the title opens the lists; the player's own and the
// Official ones fold out under categories. Games come from the search.
describe("the top of the page", () => {
  const menu = () =>
    [...document.querySelectorAll<HTMLElement>("[data-context-menu-item]")].map(
      (item) => item.textContent,
    );
  const named = (id: string, name: string, category?: string) => ({
    ...newOwnList(id, name, "2026-12-23T20:00:00.000Z"),
    ...(category ? { category } : {}),
  });

  it("is titled after the open list", async () => {
    expect(title().textContent).toBe("My ratings");
    await openSaved();
    expect(title().textContent).toBe("WoW again?");
    expect(container.querySelectorAll("h1")).toHaveLength(1);
  });

  it("folds the lists away until they are asked for", async () => {
    await act(async () =>
      useAppStore.setState({ tierLists: [named("a", "Replay")] }),
    );
    await openLists();
    expect(menu()).toEqual([
      "My ratings3",
      "My lists",
      "Official Lists",
      "New list",
      "Paste a link",
    ]);
  });

  it("shows own lists under their category, the ones without below", async () => {
    await act(async () =>
      useAppStore.setState({
        tierLists: [
          named("a", "Replay"),
          named("b", "Soundtracks", "Music"),
          named("c", "Best JRPGs", "Genres of mine"),
        ],
      }),
    );
    await openLists();
    await click("My lists");
    expect(menu().slice(5)).toEqual(["Genres of mine", "Music", "Replay"]);
    await click("Music");
    await click("Soundtracks");
    expect(title().textContent).toBe("Soundtracks");
    expect(menu()).toEqual([]);
  });

  it("has no Own lists while there are none", async () => {
    await openLists();
    expect(menu()).not.toContain("My lists");
  });

  it("puts a list into a category, spelled as the player has it, and takes it out", async () => {
    const mine = saved();
    await openSaved(mine);
    await act(async () =>
      useAppStore.setState({ tierLists: [mine, named("b", "OST", "Music")] }),
    );
    await more("Change category");
    await type("Category (optional)", " music ");
    await click("Save");
    expect(lists()[0].category).toBe("Music");
    await more("Change category");
    await type("Category (optional)", "");
    await click("Save");
    expect("category" in lists()[0]).toBe(false);
  });

  it("asks a new list for a category, which can stay empty", async () => {
    await openLists();
    await click("New list");
    await type("Name of the list", "Best runs");
    await type("Category (optional)", "Roguelikes");
    for (const step of ["Next", "Next", "Create list"]) await click(step);
    expect(lists()[0]).toMatchObject({
      name: "Best runs",
      category: "Roguelikes",
    });
  });

  // Phil, 2026-12-26: one letter in a library of 1,000 games drew them all,
  // and typing stuttered.
  it("shows 50 games of the library at first, and 50 more with each click", async () => {
    await act(async () =>
      publishPlayerCard(
        buildPlayerCard(
          Array.from({ length: 120 }, (_, index) => ({
            gameId: index + 101,
            igdbId: index + 101,
            source: "igdb" as const,
            name: `Quest ${index + 1}`,
            coverUrl: IGDB(index + 101),
            totalSeconds: 3600 * (120 - index),
            sessionCount: 1,
          })),
          () => ({ shelfIds: [] }),
        ),
      ),
    );
    await openSaved();
    const found = () =>
      covers("").filter((element) => element.title.startsWith("Quest"));
    await type("Search for a game to add", "quest");
    expect(found()).toHaveLength(50);
    // The most played first.
    expect(found()[0].title).toMatch(/^Quest 1:/);
    await click("+70 more");
    expect(found()).toHaveLength(100);
    await click("+20 more");
    expect(found()).toHaveLength(120);
    expect(text()).not.toMatch(/\+\d+ more/);
    // Another search starts short again.
    await type("Search for a game to add", "ques");
    expect(found()).toHaveLength(50);
  });

  it("adds games only through the search", async () => {
    await openSaved({ ...saved(), games: [], places: {} });
    expect(button("Add games")).toBeUndefined();
    expect(text()).toContain("No games yet");
    expect(text()).toContain("Search for a game to put it on this list.");
    await type("Search for a game to add", "hades");
    await press("Hades", "Enter");
    expect(lists()[0].games.map((game) => game.name)).toEqual(["Hades"]);
  });

  it("edits the tiers with a click on a tier's name", async () => {
    await openSaved();
    await act(async () =>
      container
        .querySelector<HTMLElement>(
          '[data-tier-row="s"] [aria-label="Edit tiers"]',
        )!
        .click(),
    );
    expect(text()).toContain("Restore defaults");
  });

  it("switches the page's banner", async () => {
    await more("Show banner");
    expect(useAppStore.getState().settings.viewShowHero?.tierList).toBe(true);
    await more("Hide banner");
    expect(useAppStore.getState().settings.viewShowHero?.tierList).toBe(false);
  });
});

describe("where the list is saved", () => {
  const signIn = () =>
    act(async () =>
      setAccountSession({
        accountId: "a",
        email: "player@example.com",
        displayName: null,
        since: "",
        deviceId: "d",
        deviceName: "PC",
      }),
    );

  it("says this PC without an account", async () => {
    await openSaved();
    expect(text()).toContain("Saved on this PC");
  });

  it("says waiting until the account has exactly this list", async () => {
    await signIn();
    await openSaved();
    expect(text()).toContain("Waiting to sync");
    accountHas.mockReturnValue(true);
    await act(async () => useAccount.setState({ syncing: true }));
    expect(text()).toContain("Saved in your account");
    expect(accountHas).toHaveBeenLastCalledWith("tier-list", "wow", lists()[0]);
  });

  it("says when it couldn't be saved, keeps the list and warns before leaving", async () => {
    await openSaved();
    await act(async () => useAppStore.setState({ saveFailed: true }));
    expect(text()).toContain("Couldn't be saved on this PC");
    await act(async () => useAppStore.getState().setActiveView("history"));
    expect(useAppStore.getState().activeView).toBe("tierList");
    expect(text()).toContain("They won't be kept if you close PlayCounter");
    await click("Stay");
    expect(names('[data-tier-row="s"]')).toEqual(["WotLK"]);
  });
});

describe("another PC changed the open list too", () => {
  it("stays on this PC's version, says so, and shows the other one", async () => {
    await openSaved();
    const mine = lists()[0];
    const theirs = { ...mine, places: { f: ["igdb:960"] } };
    await act(async () =>
      useAppStore.setState({ tierLists: [theirs, conflictCopy(mine)] }),
    );
    expect(names('[data-tier-row="s"]')).toEqual(["WotLK"]);
    expect(text()).toContain("PlayCounter kept both versions");

    await click("Show the first one");
    expect(names('[data-tier-row="f"]')).toEqual(["WotLK"]);
    await openLists();
    await click("My lists");
    await click("WoW again? (second version)");
    await click("Keep both");
    expect(lists()[1].copyOf).toBeUndefined();
    expect(lists()).toHaveLength(2);
    expect(text()).not.toContain("PlayCounter kept both versions");
  });
});

it("keeps the open original when only the other PC made a conflict copy", async () => {
  const mine = saved();
  await openSaved(mine);
  const remote = { ...mine, places: { f: ["igdb:960"] } };
  await act(async () =>
    useAppStore.setState({ tierLists: [mine, conflictCopy(remote)] }),
  );
  expect(names('[data-tier-row="s"]')).toEqual(["WotLK"]);
});

it("does not undo a change received while editing a different tier", async () => {
  const mine = saved();
  await openSaved(mine);
  await more("Edit tiers");
  await type("Tier S", "Excellent");
  const other = {
    ...mine,
    tiers: mine.tiers.map((tier) =>
      tier.id === "a" ? { ...tier, name: "Good from B" } : tier,
    ),
  };
  await act(async () => useAppStore.setState({ tierLists: [other] }));
  if (button("Apply")) await click("Apply");
  expect(lists()[0].tiers.find((tier) => tier.id === "a")?.name).toBe(
    "Good from B",
  );
});

it("copies the visible Official List even when the draft could not be written", async () => {
  await openLists();
  await click("Official Lists");
  await click("Genres");
  await click("Soulslikes");
  const real = window.localStorage;
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => real.getItem(key),
    setItem: (key: string, value: string) => {
      if (key.startsWith("playcounter-list:")) throw new Error("storage full");
      real.setItem(key, value);
    },
    removeItem: (key: string) => real.removeItem(key),
  });
  await press("Elden Ring", "1");
  expect(names("[data-tier-row]")).toEqual(["Elden Ring"]);
  await more("Copy to my lists");
  await click("Save");
  expect(Object.values(lists()[0].places).flat()).toHaveLength(1);
});

it("keeps a tier the other PC added, with its games, while the tiers are edited", async () => {
  const mine = {
    ...saved(),
    tiers: saved().tiers.filter((tier) => tier.id !== "f"),
  };
  await openSaved(mine);
  await more("Edit tiers");
  await type("Tier S", "Excellent");
  const other = { ...saved(), places: { f: ["igdb:960"] } };
  await act(async () => useAppStore.setState({ tierLists: [other] }));
  await click("Apply");
  expect(lists()[0].tiers.map((tier) => tier.name)).toEqual([
    "Excellent",
    "A",
    "B",
    "C",
    "D",
    "F",
  ]);
  expect(lists()[0].places).toEqual({ f: ["igdb:960"] });
});

it("names no key that puts a game somewhere else once a tier of a pasted list is gone", async () => {
  const list = saved();
  const pasted: OwnTierList = {
    ...list,
    tiers: ["1", "2", "3"].map((id) => ({
      id,
      name: `Tier no. ${id}`,
      color: "#fda4af",
    })),
    places: {},
  };
  await openSaved(pasted);
  await more("Edit tiers");
  await type("Tier Tier no. 1", "");
  await click("Apply");
  await more("Edit tiers");
  expect(
    [...document.querySelectorAll("[role=dialog] kbd")].map(
      (element) => element.textContent,
    ),
  ).not.toContain("2");
  await click("Cancel");
  // By their order: 1 and 2, and there is no third.
  await press("WotLK", "3");
  expect(lists()[0].places).toEqual({});
  await press("WotLK", "2");
  expect(lists()[0].places).toEqual({ "3": ["igdb:960"] });
});
