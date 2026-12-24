// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  parseResult,
  type ListResult,
  type OnlineList,
} from "@playcounter/core/onlineList";
import { asksForOther, loadEdition, readAddress, saveDraft } from "./listPage";
import { OfficialListPage } from "./OfficialListPage";

vi.mock("html-to-image", () => ({
  toBlob: vi.fn(async () => new Blob(["png"], { type: "image/png" })),
}));

// docs/online-konten/umsetzungsplan.md, section 3: "Was man sieht", "Der
// Ergebnislink" and "Zählen".

const list = (edition = 1): OnlineList => ({
  format: 1,
  origin: { source: "official", id: "test-list", edition },
  title: { en: "Test list" },
  question: { en: "Which one?" },
  tiers: ["best", "fine", "worst"].map((id) => ({
    id,
    name: { en: id.toUpperCase() },
    color: "#fda4af",
  })),
  games: ["Alpha", "Beta", "Gamma", "Delta"].map((name, index) => ({
    igdbId: index + 1,
    name,
    coverUrl: `https://images.igdb.com/igdb/image/upload/t_cover_big/co${index}.jpg`,
  })),
});

let container: HTMLDivElement;
let root: Root;
let counted: { list: string; edition: number; event: string }[];

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  localStorage.clear();
  counted = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        expect(url).toMatch(/\/api\/lists\/count$/);
        counted.push(JSON.parse(String(init.body)));
        throw new TypeError("The API is down");
      }
      return new Response("", { status: 404 });
    }),
  );
  container = document.createElement("div");
  container.id = "tierlist";
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const render = (props: Partial<Parameters<typeof OfficialListPage>[0]> = {}) =>
  act(async () =>
    root.render(createElement(OfficialListPage, { list: list(), ...props })),
  );
const cover = (game: number) =>
  container.querySelector<HTMLElement>(`[data-game="${game}"]`)!;
const open = (game: number) =>
  act(async () => {
    cover(game).dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    );
  });
const sheet = () =>
  container.querySelector<HTMLElement>("[role=dialog]:not(dialog)");
const click = (element: Element | null | undefined) =>
  act(async () => (element as HTMLElement).click());
const choose = (tier: string) =>
  click(container.querySelector(`[data-tier-choice="${tier}"]`));
const button = (text: string) =>
  [...container.querySelectorAll("button")].find((element) =>
    element.textContent?.includes(text),
  );
const inTier = (tier: string) =>
  [
    ...container.querySelectorAll<HTMLElement>(
      `[data-tier-row="${tier}"] [data-game]`,
    ),
  ].map((element) => element.dataset.game);

describe("filling in a list", () => {
  it("puts a picked game into the chosen tier and brings up the next one", async () => {
    await render();
    await open(0);
    expect(sheet()!.textContent).toContain("Alpha");
    await choose("fine");
    expect(inTier("fine")).toEqual(["0"]);
    expect(sheet()!.textContent).toContain("Beta");
    expect(container.textContent).toContain("1 of 4 ranked");
  });

  it("skips an unknown game, and takes one back", async () => {
    await render();
    await open(0);
    await click(button("Skip, don't know it"));
    expect(container.querySelector("#list-skipped")).not.toBeNull();
    await choose("best");
    expect(inTier("best")).toEqual(["1"]);
    await open(1);
    await click(button("Back to Unranked"));
    expect(inTier("best")).toEqual([]);
    expect(sheet()).toBeNull();
  });

  it("goes on with the draft after a reload, and deletes it on demand", async () => {
    await render();
    await open(2);
    await choose("best");
    await act(() => root.unmount());
    root = createRoot(container);
    await render();
    expect(inTier("best")).toEqual(["2"]);
    await click(button("Delete draft"));
    expect(inTier("best")).toEqual([]);
    expect(localStorage.length).toBe(0);
    await click(button("Undo"));
    expect(inTier("best")).toEqual(["2"]);
  });

  it("keeps every edition's draft apart", async () => {
    saveDraft(list(1), { tiers: [[0], [], []], skipped: [] });
    await render({ list: list(2) });
    expect(inTier("best")).toEqual([]);
  });

  it("works without storage and says so", async () => {
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
    });
    await render();
    await open(0);
    await choose("best");
    expect(inTier("best")).toEqual(["0"]);
    expect(container.textContent).toContain("doesn't save anything here");
  });

  it("shows the name in place of a cover that doesn't load", async () => {
    await render();
    await act(async () => {
      cover(3).querySelector("img")!.dispatchEvent(new Event("error"));
    });
    expect(cover(3).querySelector("[data-name-tile]")!.textContent).toBe(
      "Delta",
    );
  });

  it("only drags with a mouse: a click opens nothing", async () => {
    await render();
    await act(async () => {
      cover(0).dispatchEvent(
        new PointerEvent("pointerdown", {
          bubbles: true,
          pointerType: "mouse",
        }),
      );
      window.dispatchEvent(new PointerEvent("pointerup"));
    });
    await click(cover(0));
    expect(sheet()).toBeNull();
  });

  it("opens the tiers with a right click, so a mouse can skip a game too", async () => {
    await render();
    const event = new MouseEvent("contextmenu", {
      bubbles: true,
      cancelable: true,
      button: 2,
    });
    await act(async () => {
      container.querySelector('[data-game="1"]')!.dispatchEvent(event);
    });
    expect(event.defaultPrevented).toBe(true);
    expect(container.querySelector("[role=dialog]")!.textContent).toContain(
      "Beta",
    );
    await act(async () =>
      [...container.querySelectorAll("button")]
        .find((element) => element.textContent?.includes("Skip"))!
        .click(),
    );
    expect(
      container.querySelector(
        'section[aria-labelledby="list-skipped"] [data-game="1"]',
      ),
    ).not.toBeNull();
  });

  // Phil, 2026-12-24: the x on a cover.
  it("skips an unranked game with the x on its cover, and takes a ranked one back to Unranked", async () => {
    await render();
    const remove = (game: number) =>
      cover(game).parentElement!.querySelector<HTMLElement>("[data-remove]");
    expect(remove(1)!.title).toBe("Skip, don't know it");
    await click(remove(1));
    const skipped = 'section[aria-labelledby="list-skipped"]';
    expect(
      container.querySelector(`${skipped} [data-game="1"]`),
    ).not.toBeNull();
    // Skipped already: nothing left to take away.
    expect(remove(1)).toBeNull();

    await open(0);
    await choose("fine");
    expect(remove(0)!.title).toBe("Back to Unranked");
    await click(remove(0));
    expect(inTier("fine")).toEqual([]);
    expect(
      container.querySelector(
        'section[aria-labelledby="list-open"] [data-game="0"]',
      ),
    ).not.toBeNull();
  });

  it("leaves a finger that scrolls alone and opens a game on its tap", async () => {
    await render();
    await act(async () => {
      cover(0).dispatchEvent(
        new PointerEvent("pointerdown", {
          bubbles: true,
          pointerType: "touch",
        }),
      );
      window.dispatchEvent(new PointerEvent("pointerup"));
    });
    expect(sheet()).toBeNull();
    await click(cover(0));
    expect(sheet()!.textContent).toContain("Alpha");
  });
});

describe("a shared link", () => {
  const theirs: ListResult = { tiers: [[0], [], [1]], skipped: [] };

  it("shows their list first, then lets the player rank their own", async () => {
    await render({ shared: theirs });
    expect(container.querySelectorAll("[data-result-tier] li")).toHaveLength(2);
    await click(button("Rank them yourself"));
    expect(inTier("best")).toEqual([]);
  });

  it("compares only the games both rated, the biggest difference first", async () => {
    saveDraft(list(), { tiers: [[1, 2], [0], []], skipped: [] });
    await render({ shared: theirs });
    await click(button("Compare"));
    expect(container.textContent).toContain("You agree on 0 of 2 games.");
    expect(
      [...container.querySelectorAll<HTMLElement>("[data-difference]")].map(
        (element) => element.dataset.difference,
      ),
    ).toEqual(["1", "0"]);
  });

  it("explains it when they rated no game in common", async () => {
    await render({ shared: theirs });
    await click(button("Compare"));
    expect(container.textContent).toContain("nothing to compare");
  });

  it("reads the edition and the result from the address", () => {
    expect(readAddress({ search: "?v=2", hash: "#r=1--00---1" })).toEqual({
      edition: 2,
      result: "1--00---1",
    });
    expect(readAddress({ search: "?v=-1", hash: "#main" })).toEqual({
      edition: null,
      result: null,
    });
  });

  it("knows when the address asks for another result, or for none any more", () => {
    const at = (hash: string) => ({ search: "", hash });
    expect(asksForOther("1-00", at("#r=1-01"))).toBe(true);
    expect(asksForOther("1-00", at(""))).toBe(true);
    expect(asksForOther(null, at("#r=1-01"))).toBe(true);
    expect(asksForOther("1-00", at("#r=1-00"))).toBe(false);
    // "Skip to content" and back.
    expect(asksForOther("1-00", at("#main"))).toBe(false);
    expect(asksForOther(null, at("#main"))).toBe(false);
    expect(asksForOther(null, at(""))).toBe(false);
  });

  it("loads the edition a link names, and no other list in its place", async () => {
    const answer = (value: unknown) =>
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => new Response(JSON.stringify(value))),
      );
    answer(list(1));
    expect((await loadEdition(list(2), 1))?.origin.edition).toBe(1);
    expect(fetch).toHaveBeenCalledWith("/tierlists/test-list/v1.json");
    answer(list(3));
    expect(await loadEdition(list(2), 1)).toBeNull();
    answer({ ...list(1), games: [] });
    expect(await loadEdition(list(2), 1)).toBeNull();
  });
});

describe("sharing and the two counts", () => {
  it("copies a link that holds the result, and counts started and shared once", async () => {
    const written: string[] = [];
    vi.spyOn(navigator.clipboard, "writeText").mockImplementation(
      async (text) => void written.push(text),
    );
    await render();
    expect(button("Share")!.disabled).toBe(true);
    await open(0);
    await choose("best");
    await choose("worst");
    await click(button("Share"));
    await click(button("Copy link"));
    await click(button("Copy link"));
    const link = new URL(written[0]);
    expect(link.pathname + link.search).toBe("/tierlists/test-list/?v=1");
    expect(parseResult(link.hash.slice(3), list())?.tiers).toEqual([
      [0],
      [],
      [1],
    ]);
    // Nothing but the list, its edition and what happened; a failing API
    // changes nothing on the page.
    expect(counted).toEqual([
      { list: "test-list", edition: 1, event: "started" },
      { list: "test-list", edition: 1, event: "shared" },
    ]);
  });

  it("doesn't count a draft that is only continued as started", async () => {
    saveDraft(list(), { tiers: [[0], [], []], skipped: [] });
    await render();
    await open(1);
    await choose("best");
    expect(counted).toEqual([]);
  });
});
