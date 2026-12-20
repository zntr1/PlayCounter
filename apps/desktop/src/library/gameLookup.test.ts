import { afterEach, expect, it, vi } from "vitest";
import { searchLibraryGames } from "./gameLookup";

afterEach(() => vi.unstubAllGlobals());

it("preserves the matched localization on launcher suggestions", async () => {
  const game = {
    id: 10,
    igdbId: 7334,
    name: "Bloodborne",
    matchedLocalizedName: "블러드본",
    source: "igdb",
    coverUrl: "",
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ games: [game] })),
  );
  await expect(
    searchLibraryGames("https://search.example", "블러드본", {
      mainGamesAndRemastersOnly: false,
    }),
  ).resolves.toEqual([game]);
});

it.each([
  ["Warcraft® III: Reign of Chaos®", "Warcraft III: Reign of Chaos"],
  ["  Diablo™  II: Lord of Destruction℠  ", "Diablo II: Lord of Destruction"],
  ["Pokémon: Let's Go, Évoli!", "Pokémon: Let's Go, Évoli!"],
])(
  "searches %s without trademark noise or removing meaningful characters",
  async (title, query) => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ games: [] })));
    vi.stubGlobal("fetch", fetchMock);
    await searchLibraryGames("https://search.example", title, {
      mainGamesAndRemastersOnly: false,
    });
    const url = new URL(String(fetchMock.mock.calls[0][0]));
    expect(url.searchParams.get("query")).toBe(query);
    expect(url.searchParams.get("mainGamesAndRemastersOnly")).toBe("false");
  },
);

it("searches a single-digit IGDB ID", async () => {
  const fetchMock = vi
    .fn()
    .mockResolvedValue(new Response(JSON.stringify({ games: [] })));
  vi.stubGlobal("fetch", fetchMock);
  await searchLibraryGames("https://search.example", "7", {
    mainGamesAndRemastersOnly: false,
  });
  const url = new URL(String(fetchMock.mock.calls[0][0]));
  expect(url.searchParams.get("query")).toBe("7");
});

it("does not request an empty search after removing trademark symbols", async () => {
  const fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  expect(
    await searchLibraryGames("https://search.example", "® ™ ℠", {
      mainGamesAndRemastersOnly: false,
    }),
  ).toEqual([]);
  expect(fetchMock).not.toHaveBeenCalled();
});

it("keeps platforms and prioritizes Windows PC entries among same-title hits", async () => {
  const fetchMock = vi.fn().mockResolvedValue(
    new Response(
      JSON.stringify({
        games: [
          {
            id: 10,
            igdbId: 194234,
            name: "Tom Clancy's Splinter Cell: Chaos Theory",
            coverUrl: "https://images.example/ds.jpg",
            releaseYear: 2005,
            platforms: ["Nintendo DS"],
            source: "igdb",
          },
          {
            id: 11,
            igdbId: 911,
            name: "Tom Clancy's Splinter Cell: Chaos Theory",
            coverUrl: "https://images.example/pc.jpg",
            releaseYear: 2005,
            platforms: ["Xbox", "PC (Microsoft Windows)"],
            source: "igdb",
          },
        ],
      }),
    ),
  );
  vi.stubGlobal("fetch", fetchMock);

  const games = await searchLibraryGames(
    "https://search.example",
    "Splinter Cell Chaos Theory",
    { mainGamesAndRemastersOnly: false },
  );
  expect(games.map((game) => game.igdbId)).toEqual([911, 194234]);
  expect(games[0].platforms).toEqual(["Xbox", "PC (Microsoft Windows)"]);
  expect(games[1].platforms).toEqual(["Nintendo DS"]);
});
