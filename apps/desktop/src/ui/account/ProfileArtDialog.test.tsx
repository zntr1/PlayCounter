// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async () => null),
  convertFileSrc: (value: string) => value,
}));

import { buildPlayerCard } from "@playcounter/core/account/playerCard";
import { publishPlayerCard } from "../../account/playerCardStore";
import { clearGameDetailsCache } from "../../gameDetails";
import { useAppStore } from "../../store";
import { ProfileArtDialog } from "./ProfileArtDialog";

// Phil, 2026-11-29: "mach doch ne pagination und lazy load rein.. wir müssen
// nicht 500 games zeigen aufeinmal". The picture and banner grids show one
// page of games at a time; only that page's banners are looked up.

let container: HTMLDivElement;
let root: Root;
/** The ids of each details request. */
let asked: number[][];

const games = (count: number) =>
  Array.from({ length: count }, (_, index) => ({
    gameId: index + 1,
    source: "igdb" as const,
    igdbId: index + 1,
    name: `Game ${String(index + 1).padStart(3, "0")}`,
    coverUrl: `https://images.example/${index + 1}.jpg`,
    // Most played first: Game 001 leads the library.
    totalSeconds: (1000 - index) * 3600,
  }));

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  useAppStore.setState(useAppStore.getInitialState(), true);
  clearGameDetailsCache();
  asked = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      const ids = new URL(url).searchParams
        .get("igdbIds")!
        .split(",")
        .map(Number);
      asked.push(ids);
      return new Response(JSON.stringify({ details: [] }), { status: 200 });
    }),
  );
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(() => root.unmount());
  container.remove();
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

async function openDialog(tab: "picture" | "banner", library: number) {
  publishPlayerCard(buildPlayerCard(games(library), () => ({})));
  await act(async () =>
    root.render(
      createElement(ProfileArtDialog, { tab, name: "Phil", onClose: () => {} }),
    ),
  );
}

const text = () => document.body.textContent ?? "";
const button = (label: string) => {
  const found = [...document.body.querySelectorAll("button")].find(
    (candidate) => candidate.textContent?.trim() === label,
  );
  if (!found) throw new Error(`no button "${label}"`);
  return found;
};
/** The games the grid shows, by name. */
const shown = () =>
  [...document.body.querySelectorAll("button")]
    .map(
      (candidate) =>
        candidate.getAttribute("aria-label") ?? candidate.textContent ?? "",
    )
    .filter((label) => /^Game \d{3}$/.test(label.trim()))
    .map((label) => label.trim());

describe("the banner grid", () => {
  // Automatic takes one of the first page's 12 places, so rows stay full.
  it("shows 12 tiles a page, with Previous and Next", async () => {
    await openDialog("banner", 40);

    expect(shown()).toEqual(games(11).map((game) => game.name));
    expect(text()).toContain("Page 1 of 4");
    expect(button("Previous").disabled).toBe(true);

    await act(async () => button("Next").click());
    expect(shown()).toEqual(
      games(23)
        .slice(11)
        .map((game) => game.name),
    );
    expect(text()).toContain("Page 2 of 4");
    expect(button("Previous").disabled).toBe(false);
  });

  it("looks up the banners of the page it shows, and no others", async () => {
    // Every tile on the page counts as in view.
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        constructor(
          private readonly seen: (
            entries: { isIntersecting: boolean }[],
          ) => void,
        ) {}
        observe() {
          this.seen([{ isIntersecting: true }]);
        }
        disconnect() {}
      },
    );
    await openDialog("banner", 40);
    await vi.waitFor(() => expect(asked.flat().length).toBeGreaterThan(0));

    expect(new Set(asked.flat())).toEqual(
      new Set(games(11).map((game) => game.igdbId)),
    );
  });

  it("starts at the first page again for a search", async () => {
    await openDialog("banner", 40);
    await act(async () => button("Next").click());

    const search = document.body.querySelector<HTMLInputElement>("input")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )!.set!.call(search, "Game 03");
      search.dispatchEvent(new Event("input", { bubbles: true }));
    });

    expect(shown()).toEqual(
      games(39)
        .slice(29)
        .map((game) => game.name),
    );
    expect(text()).not.toContain("Page 2");
  });

  it("shows no pages when one page holds every game", async () => {
    await openDialog("banner", 10);
    expect(shown()).toHaveLength(10);
    expect(text()).not.toContain("Page 1 of");
    expect(() => button("Next")).toThrow();
  });
});

describe("the picture grid", () => {
  it("shows 28 tiles a page", async () => {
    await openDialog("picture", 100);

    expect(shown()).toEqual(games(27).map((game) => game.name));
    expect(text()).toContain("Page 1 of 4");
  });
});
