// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CardGame } from "@playcounter/core/account/playerCard";
import { GAME_TIERS, type GameTier } from "@playcounter/core/personalLibrary";

// docs/tier-list-plan.md, "The picture: where covers can fail" and "What the
// player sees" (Share).

const { toBlob, invoke, downloadArtImage } = vi.hoisted(() => ({
  toBlob: vi.fn(),
  invoke: vi.fn(),
  downloadArtImage: vi.fn(),
}));
vi.mock("html-to-image", () => ({ toBlob }));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("../../gameArt", async (original) => ({
  ...(await original<typeof import("../../gameArt")>()),
  downloadArtImage,
}));

import {
  pictureCover,
  pictureCovers,
  TierListShareDialog,
} from "./TierListShareDialog";

const IGDB = "https://images.igdb.com/igdb/image/upload/t_cover_big/co1.jpg";
const GRID = "https://cdn2.steamgriddb.com/grid/a.png";
const STEAM =
  "https://cdn.akamai.steamstatic.com/steam/apps/1/library_600x900.jpg";

let fetched: string[] = [];
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  fetched = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      fetched.push(url);
      return new Response(new Blob(["x"], { type: "image/jpeg" }));
    }),
  );
  downloadArtImage.mockReset();
  downloadArtImage.mockResolvedValue(new Blob(["y"], { type: "image/png" }));
  toBlob.mockReset();
  toBlob.mockResolvedValue(new Blob(["png"], { type: "image/png" }));
  invoke.mockReset();
  invoke.mockResolvedValue("C:\\Pictures\\list.png");
});
afterEach(() => vi.unstubAllGlobals());

describe("the covers of the picture", () => {
  it("downloads IGDB covers directly", async () => {
    expect(await pictureCover(IGDB)).toMatch(/^data:image\/jpeg;base64,/);
    expect(fetched).toEqual([IGDB]);
  });

  it("gets SteamGridDB covers through PlayCounter's server", async () => {
    expect(await pictureCover(GRID)).toMatch(/^data:image\/png;base64,/);
    expect(downloadArtImage).toHaveBeenCalledWith(GRID);
    expect(fetched).toEqual([]);
  });

  it("leaves out a cover only a launcher has: the app may not download it", async () => {
    expect(await pictureCover(STEAM)).toBeNull();
    expect(fetched).toEqual([]);
  });

  it("never stops at a cover that fails", async () => {
    downloadArtImage.mockRejectedValue(new Error("429"));
    expect(await pictureCover(GRID)).toBeNull();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("", { status: 404 })),
    );
    expect(await pictureCover(IGDB)).toBeNull();
  });

  it("loads four at a time, each cover once", async () => {
    let running = 0;
    let most = 0;
    downloadArtImage.mockImplementation(async () => {
      running++;
      most = Math.max(most, running);
      await new Promise((resolve) => setTimeout(resolve, 5));
      running--;
      return new Blob(["y"], { type: "image/png" });
    });
    const urls = Array.from({ length: 10 }, (_, i) => `${GRID}?${i}`);
    const covers = await pictureCovers([...urls, urls[0]]);
    expect(most).toBe(4);
    expect(downloadArtImage).toHaveBeenCalledTimes(10);
    expect(covers.size).toBe(10);
  });
});

const game = (key: string, name: string, coverUrl: string): CardGame => ({
  key,
  gameId: Number(key.replace(/\D/g, "")) || 1,
  source: "igdb",
  name,
  coverUrl,
  seconds: 0,
  sessions: 0,
  status: null,
  favorite: false,
  shelfIds: [],
  imports: [],
});
const tiers = (filled: Partial<Record<GameTier, CardGame[]>>) =>
  GAME_TIERS.map((tier) => ({
    id: tier,
    label: tier,
    tone: "161 161 170",
    games: filled[tier] ?? [],
  }));

describe("Share your tier list", () => {
  let container: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });
  afterEach(async () => {
    await act(() => root.unmount());
    container.remove();
  });

  const open = async (filled: Partial<Record<GameTier, CardGame[]>>) => {
    await act(async () =>
      root.render(
        createElement(TierListShareDialog<CardGame>, {
          tiers: tiers(filled),
          defaultTitle: "My tier list",
          coverUrl: (entry: CardGame) => entry.coverUrl,
          onClose: () => undefined,
        }),
      ),
    );
    // The covers load before the picture shows.
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
  };
  const picture = () =>
    document.querySelector<HTMLElement>("[data-tier-list-picture]")!;
  const button = (label: string) =>
    [...document.querySelectorAll("button")].find(
      (candidate) => candidate.textContent === label,
    )!;

  it("shows the tiers with games only, the title and how many games", async () => {
    await open({
      S: [game("s1", "Elden Ring", IGDB)],
      C: [game("c1", "Hades", GRID), game("c2", "Celeste", IGDB)],
    });
    expect(
      [...picture().querySelectorAll("[data-picture-tier]")].map((row) =>
        row.getAttribute("data-picture-tier"),
      ),
    ).toEqual(["S", "C"]);
    expect(picture().textContent).toContain("My tier list");
    expect(picture().textContent).toContain("3 games");
    expect(picture().textContent).toContain("playcounter.app");
  });

  it("shows the game's name where the cover could not be loaded, and says so", async () => {
    await open({
      A: [game("a1", "Portal 2", STEAM), game("a2", "Hades", IGDB)],
    });
    expect(
      [...picture().querySelectorAll("[data-name-tile]")].map(
        (tile) => tile.textContent,
      ),
    ).toEqual(["Portal 2"]);
    expect(document.body.textContent).toContain(
      "1 cover couldn't be loaded, so the picture shows the game's name instead.",
    );
  });

  it("saves the picture under its title, changed or not", async () => {
    await open({ S: [game("s1", "Elden Ring", IGDB)] });
    const input = document.querySelector<HTMLInputElement>(
      'input[maxlength="60"]',
    )!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )!.set!.call(input, "Souls/likes ranked");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(picture().textContent).toContain("Souls/likes ranked");
    await act(async () => button("Save as picture").click());
    expect(toBlob).toHaveBeenCalledWith(
      picture(),
      expect.objectContaining({ pixelRatio: 2 }),
    );
    expect(invoke).toHaveBeenCalledWith(
      "pick_and_write_png_file",
      expect.objectContaining({
        defaultName: "Soulslikes ranked - PlayCounter.png",
      }),
    );
  });

  it("copies the picture", async () => {
    const write = vi.fn(async () => undefined);
    vi.stubGlobal("navigator", { ...navigator, clipboard: { write } });
    vi.stubGlobal(
      "ClipboardItem",
      class {
        constructor(readonly items: Record<string, Blob>) {}
      },
    );
    await open({ S: [game("s1", "Elden Ring", IGDB)] });
    await act(async () => button("Copy picture").click());
    expect(write).toHaveBeenCalledTimes(1);
  });
});
