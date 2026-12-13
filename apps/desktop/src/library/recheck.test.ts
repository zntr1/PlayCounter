import { afterEach, describe, expect, it, vi } from "vitest";
import { checkLibraryImportForMatches } from "./recheck";
import type { LibraryImportEntry } from "@playcounter/core/library/types";
import type { LibraryKnownExecutable } from "@playcounter/shared";

const entry: LibraryImportEntry = {
  provider: "steam",
  externalId: "730",
  igdbId: 1942,
  gameId: 9,
  source: "igdb",
  name: "Counter-Strike 2",
  coverUrl: "cover",
  importedAt: "2026-01-01T00:00:00.000Z",
  providerSeconds: 7_200,
  lastReadAt: "2026-01-01T00:00:00.000Z",
  linkedExeNames: [],
  linkedExeSources: [],
};

function resolverResponse(executable: {
  value: string;
  verified: boolean;
  ambiguous?: boolean;
}) {
  return new Response(
    JSON.stringify({
      results: [
        {
          key: "steam:730",
          status: "resolved",
          game: {
            id: 9,
            igdbId: 1942,
            name: "Counter-Strike 2",
            coverUrl: "cover",
            source: "igdb",
          },
          executables: [
            {
              platform: "windows",
              kind: "exe",
              provenance: "community",
              ...executable,
            },
          ],
        },
      ],
    }),
    { status: 200 },
  );
}

/** The server's files for the game saved in My Games. */
async function savedGameResponse(executable: {
  value: string;
  verified: boolean;
  ambiguous?: boolean;
}) {
  const response = await resolverResponse(executable).json();
  return new Response(JSON.stringify(response.results[0]), { status: 200 });
}

describe("Steam import match recheck", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("checks the game saved in My Games, not the game the server has for the AppID", async () => {
    const fetchMock = vi.fn(async () =>
      savedGameResponse({ value: "cs2.exe", verified: true }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const result = await checkLibraryImportForMatches({
      apiEndpoint: "https://example.test",
      entry,
    });

    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
      "https://example.test/api/library/reverse-resolve",
      expect.objectContaining({
        body: JSON.stringify({ gameId: entry.gameId }),
      }),
    );
    expect(result.kind).toBe("found");
    if (result.kind !== "found") return;
    expect(result.commit.entry).toMatchObject({
      gameId: entry.gameId,
      igdbId: entry.igdbId,
    });
  });

  it("creates a local match for a newly approved safe executable", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        savedGameResponse({ value: "cs2.exe", verified: true }),
      ),
    );

    const result = await checkLibraryImportForMatches({
      apiEndpoint: "https://example.test",
      entry,
    });

    expect(result.kind).toBe("found");
    if (result.kind !== "found") return;
    expect(result.executableNames).toEqual(["cs2.exe"]);
    expect(result.executableMatches).toEqual([
      { name: "cs2.exe", sources: ["community"] },
    ]);
    expect(result.commit.entry.linkedExeNames).toEqual(["cs2.exe"]);
    expect(result.commit.entry.linkedExeSources).toEqual(["community"]);
    expect(result.commit.exeCacheEntries[0]).toMatchObject({
      exeName: "cs2.exe",
      identifierSource: "community",
      gameId: 9,
    });
  });

  it.each(["steam", "xbox"] as const)(
    "keeps exact executable provenance for %s, including mixed evidence",
    async (provider) => {
      const evidence = (
        value: string,
        provenance: LibraryKnownExecutable["provenance"],
        overrides: Partial<LibraryKnownExecutable> = {},
      ): LibraryKnownExecutable => ({
        platform: "windows",
        kind: "exe",
        value,
        provenance,
        verified: true,
        ...overrides,
      });
      const response = await resolverResponse({
        value: "community.exe",
        verified: true,
      }).json();
      const resolved = {
        ...response.results[0],
        key: `${provider}:${entry.externalId}`,
        executables: [
          evidence("community.exe", "community"),
          evidence("community.exe", "community"),
          evidence("community.exe", "igdb", { platform: "linux" }),
          evidence("igdb.exe", "igdb"),
          evidence("shared.exe", "community"),
          evidence(" SHARED.EXE ", "igdb"),
          evidence("ignored.exe", "igdb"),
          evidence("unusable.exe", "igdb", { verified: false }),
        ],
      };
      vi.stubGlobal(
        "fetch",
        vi.fn(
          async () =>
            new Response(JSON.stringify(resolved), {
              status: 200,
            }),
        ),
      );

      const result = await checkLibraryImportForMatches({
        apiEndpoint: "https://example.test",
        entry: { ...entry, provider, linkedExeSources: ["custom", "igdb"] },
        ignoredProcesses: new Set(["ignored.exe"]),
      });
      expect(result.kind).toBe("found");
      if (result.kind !== "found") return;
      expect(result.executableMatches).toEqual([
        { name: "community.exe", sources: ["community"] },
        { name: "igdb.exe", sources: ["igdb"] },
        { name: "shared.exe", sources: ["community", "igdb"] },
      ]);
    },
  );

  it("keeps unknown provider playtime unknown after a metadata recheck", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        savedGameResponse({ value: "cs2.exe", verified: true }),
      ),
    );

    const result = await checkLibraryImportForMatches({
      apiEndpoint: "https://example.test",
      entry: { ...entry, providerSeconds: null },
    });

    expect(result.kind).toBe("found");
    if (result.kind !== "found") return;
    expect(result.commit.entry.providerSeconds).toBeNull();
  });

  it("locally links an ambiguous executable without an install path", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        savedGameResponse({
          value: "cs2.exe",
          verified: true,
          ambiguous: true,
        }),
      ),
    );

    const result = await checkLibraryImportForMatches({
      apiEndpoint: "https://example.test",
      entry,
    });

    expect(result.kind).toBe("found");
    if (result.kind !== "found") return;
    expect(result.executableNames).toEqual(["cs2.exe"]);
    expect(result.commit.exeCacheEntries[0]).toMatchObject({
      exeName: "cs2.exe",
      gameId: 9,
      identifierSource: "community",
    });
  });

  it("also path-scopes an ambiguous executable when install root is known", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        savedGameResponse({
          value: "cs2.exe",
          verified: true,
          ambiguous: true,
        }),
      ),
    );

    const result = await checkLibraryImportForMatches({
      apiEndpoint: "https://example.test",
      entry,
      install: {
        provider: "steam",
        externalId: "730",
        installPath: String.raw`C:\Steam\steamapps\common\CS2`,
        scannedAt: "2026-01-01T00:00:00.000Z",
      },
    });

    expect(result.kind).toBe("found");
    if (result.kind !== "found") return;
    expect(result.commit.exeCacheEntries[0]).toMatchObject({
      exeName: "cs2.exe",
      gameId: 9,
    });
    expect(result.commit.scopedLinks[0]).toMatchObject({
      exeName: "cs2.exe",
      pathPrefix: String.raw`c:\steam\steamapps\common\cs2`,
    });
  });
});

describe("Xbox import match recheck", () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each([
    { ambiguous: false, installed: false, expected: "found" },
    { ambiguous: true, installed: false, expected: "needs_install" },
    { ambiguous: true, installed: true, expected: "found" },
  ])(
    "handles ambiguous=$ambiguous, installed=$installed safely",
    async ({ ambiguous, installed, expected }) => {
      const fetchMock = vi.fn(async () => {
        const response = await resolverResponse({
          value: "cs2.exe",
          verified: true,
          ambiguous,
        }).json();
        return new Response(JSON.stringify(response.results[0]), {
          status: 200,
        });
      });
      vi.stubGlobal("fetch", fetchMock);
      const result = await checkLibraryImportForMatches({
        apiEndpoint: "https://example.test",
        entry: {
          ...entry,
          provider: "xbox",
          externalId: "1234",
          providerSeconds: null,
        },
        install: installed
          ? {
              provider: "xbox",
              externalId: "1234",
              installPath: String.raw`C:\XboxGames\Game`,
              scannedAt: entry.lastReadAt,
            }
          : undefined,
      });

      expect(fetchMock).toHaveBeenCalledWith(
        "https://example.test/api/library/reverse-resolve",
        expect.objectContaining({
          body: JSON.stringify({ gameId: entry.gameId }),
        }),
      );
      expect(result.kind).toBe(expected);
      if (result.kind !== "found") return;
      expect(result.commit.entry).toMatchObject({
        provider: "xbox",
        externalId: "1234",
        providerSeconds: null,
        linkedExeNames: ["cs2.exe"],
      });
      if (ambiguous) {
        expect(result.commit.exeCacheEntries).toEqual([]);
        expect(result.commit.scopedLinks[0]).toMatchObject({
          provider: "xbox",
          externalId: "1234",
          gameId: entry.gameId,
          pathPrefix: String.raw`c:\xboxgames\game`,
        });
      } else {
        expect(result.commit.exeCacheEntries[0]).toMatchObject({
          exeName: "cs2.exe",
          gameId: entry.gameId,
        });
      }
    },
  );

  it("reports no match when the confirmed Xbox game still has no executables", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        const response = await resolverResponse({
          value: "cs2.exe",
          verified: true,
        }).json();
        return new Response(
          JSON.stringify({ ...response.results[0], executables: [] }),
          { status: 200 },
        );
      }),
    );
    const result = await checkLibraryImportForMatches({
      apiEndpoint: "https://example.test",
      entry: { ...entry, provider: "xbox" },
    });
    expect(result.kind).toBe("not_found");
  });
});
