// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  officialCategories,
  officialLists,
  openListLink,
} from "../../officialLists/bundledLists";
import { listLink } from "../../officialLists/listPage";
import { useAppStore } from "../../store";
import { useTemporaryTierGames } from "../tierListEntry";
import { TierListView } from "./TierListView";

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", async (original) => ({
  ...(await original<typeof import("@tauri-apps/api/core")>()),
  invoke,
}));
vi.mock("html-to-image", () => ({
  toBlob: vi.fn(async () => new Blob(["png"], { type: "image/png" })),
}));

// Phil, 2026-12-23: the Official Lists work on the website and in the app.

let container: HTMLDivElement;
let root: Root;

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(null, { status: 204 })),
  );
  localStorage.clear();
  useAppStore.setState(useAppStore.getInitialState(), true);
  useAppStore.setState({ activeView: "tierList" });
  useTemporaryTierGames.setState(useTemporaryTierGames.getInitialState());
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => root.render(createElement(TierListView)));
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

const button = (text: string) =>
  [...document.querySelectorAll("button")].find(
    (element) => element.textContent?.trim() === text,
  )!;
const click = (element: Element) =>
  act(async () => (element as HTMLElement).click());
const title = () => container.querySelector("h1 button")!;
/** The lists are in the title's menu, under their category. */
const pick = async (category: string, name: string) => {
  await click(title());
  await click(button("Official Lists"));
  await click(button(category));
  await click(button(name));
};
const paste = (text: string) =>
  act(async () => {
    const input = document.querySelector<HTMLInputElement>(
      '[aria-label="Paste a friend\'s link to compare"]',
    )!;
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
const place = async (game: number, tier: string) => {
  await act(async () => {
    container
      .querySelector(`[data-game="${game}"]`)!
      .dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
      );
  });
  await click(container.querySelector(`[data-tier-choice="${tier}"]`)!);
};
const row = (tier: string) =>
  [
    ...container.querySelectorAll<HTMLElement>(
      `[data-tier-row="${tier}"] [data-game]`,
    ),
  ].map((element) => element.dataset.game);

describe("the Official Lists on the Tier list page", () => {
  it("offers all of them and keeps what the player ranked", async () => {
    await click(title());
    await click(button("Official Lists"));
    for (const [category, ...names] of [
      ["Series", "Pokémon games", "World of Warcraft", "Zelda games"],
      ["Years", "Game of the Year 2026"],
      ["Genres", "Soulslikes"],
    ]) {
      await click(button(category));
      for (const name of names) expect(button(name)).toBeDefined();
    }
    await click(button("Soulslikes"));
    expect(button("Zelda games")).toBeUndefined();
    expect(title().textContent).toBe("Soulslikes");
    await place(0, "hard");
    expect(row("hard")).toEqual(["0"]);

    await pick("Series", "World of Warcraft");
    expect(row("hard")).toEqual([]);
    await click(title());
    await click(
      [...document.querySelectorAll("[data-context-menu-item]")].find((item) =>
        item.textContent!.startsWith("My ratings"),
      )!,
    );
    expect(container.textContent).not.toContain("Skip, don't know it");
    await pick("Genres", "Soulslikes");
    expect(row("hard")).toEqual(["0"]);
    // The library's own tiers are another thing.
    expect(useAppStore.getState().gameJournals).toEqual({});
  });

  it("opens a friend's link to compare, and says when it is none", async () => {
    await pick("Series", "Zelda games");
    await click(container.querySelector('[aria-label="More for this list"]')!);
    await click(button("Compare with a friend's link"));
    await paste("https://playcounter.app/tierlists/soulslikes/");
    expect(document.querySelector("[role=alert]")).not.toBeNull();
    await paste(
      "https://playcounter.app/tierlists/soulslikes/?v=1#r=1-02-01-03--00-3",
    );
    expect(document.querySelector("[role=alert]")).toBeNull();
    expect(title().textContent).toBe("Soulslikes");
    expect(container.querySelectorAll("[data-result-tier] li")).toHaveLength(3);
    await click(button("Compare"));
    expect(container.textContent).toContain("nothing to compare");
  });

  it("counts a picture as shared only once it is saved", async () => {
    await pick("Genres", "Soulslikes");
    await place(0, "hard");
    await click(
      [...container.querySelectorAll("button")].filter(
        (element) =>
          element.textContent?.trim() === "Share" &&
          !element.closest(".hidden"),
      )[0],
    );
    await vi.waitFor(async () => {
      await act(async () => {});
      expect(button("Save picture")).toBeDefined();
    });
    const shared = () =>
      vi
        .mocked(fetch)
        .mock.calls.filter(([, init]) =>
          String(init?.body).includes('"event":"shared"'),
        ).length;
    // The file dialog was closed without a file.
    invoke.mockReset().mockResolvedValue(null);
    await click(button("Save picture"));
    await act(async () => {});
    expect(invoke).toHaveBeenCalledWith(
      "pick_and_write_png_file",
      expect.anything(),
    );
    expect(shared()).toBe(0);
    invoke.mockResolvedValue("C:/list.png");
    await vi.waitFor(async () => {
      await click(button("Save picture"));
      expect(shared()).toBe(1);
    });
  });

  it("has every list in exactly one category", () => {
    const inMenu = officialCategories.flatMap(({ lists }) => lists);
    expect(inMenu).toHaveLength(officialLists.length);
    expect(new Set(inMenu)).toEqual(new Set(officialLists));
  });

  it("makes links to the website that the app reads again", () => {
    const list = officialLists[1];
    const result = {
      tiers: list.tiers.map(() => [] as number[]),
      skipped: [2],
    };
    result.tiers[0].push(4, 1);
    const link = listLink(list, result);
    expect(link).toContain(`/tierlists/${list.origin.id}/?v=1#r=`);
    expect(openListLink(link)).toEqual({ list, result });
  });
});
