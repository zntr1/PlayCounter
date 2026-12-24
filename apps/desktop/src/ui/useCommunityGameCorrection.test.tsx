// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { CommunityMetadataCandidate } from "@playcounter/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { requestJson } from "../requestJson";
import { linkServerKnownFiles } from "../tracker";
import { previousMatchForSuggestion } from "../communitySuggestion";
import { useCommunityGameCorrection } from "./useCommunityGameCorrection";

vi.mock("../requestJson", () => ({ requestJson: vi.fn() }));
vi.mock("../tracker", () => ({ linkServerKnownFiles: vi.fn() }));
vi.mock("../store", () => ({
  useAppStore: (select: (state: unknown) => unknown) =>
    select({
      settings: { apiEndpoint: "https://api.example" },
      installUuid: "review-install",
    }),
  useIsOffline: () => false,
}));

type Props = Parameters<typeof useCommunityGameCorrection>[0];
let current: ReturnType<typeof useCommunityGameCorrection>;
let root: Root;
let container: HTMLDivElement;
let props: Props;
const requestMock = vi.mocked(requestJson);
const options = { sort: "relevance" } as const;
const candidate: CommunityMetadataCandidate = {
  igdbId: 42,
  name: "Game",
  coverUrl: "https://images.example/game.jpg",
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function Probe(input: Props) {
  current = useCommunityGameCorrection(input);
  return null;
}

async function render(next: Partial<Props> = {}) {
  props = { ...props, ...next };
  await act(() => root.render(createElement(Probe, props)));
}

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  requestMock.mockReset();
  vi.mocked(linkServerKnownFiles).mockReset();
  props = {
    exeName: "Dots.exe",
    context: { origin: "discovered" },
    onKnownGame: vi.fn(),
    onRejected: vi.fn(),
    onSuggested: vi.fn(),
  };
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await render();
});

afterEach(async () => {
  await act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe("community correction flow", () => {
  it("sends a correction without exposing local session or custom game data", async () => {
    const previous = {
      gameId: 80,
      source: "community" as const,
      igdbId: 201559,
      gameName: "Private name",
      exePath: "Private path",
    };
    await render({
      context: {
        origin: "wrong_game",
        previousMatch: previousMatchForSuggestion(previous),
      },
    });
    requestMock.mockResolvedValueOnce({ id: 7 });
    await act(() => current.applyCandidate(candidate));
    await act(() => current.submit());
    const body = JSON.parse(String(requestMock.mock.calls[0][1]?.body));
    expect(body.origin).toBe("wrong_game");
    expect(body.previousMatch).toEqual({
      source: "community",
      gameId: 80,
      igdbId: 201559,
    });
    expect(
      previousMatchForSuggestion({ ...previous, source: "custom", gameId: -7 }),
    ).toEqual({
      source: "custom",
      igdbId: 201559,
    });
    expect(
      previousMatchForSuggestion({ source: "custom", gameId: -7 }),
    ).toBeUndefined();
  });

  it("keeps the new query results when an older reply arrives last", async () => {
    const oldReply = deferred<unknown>();
    requestMock.mockReturnValueOnce(oldReply.promise);
    await act(() => current.setSearch("old query"));
    let oldSearch!: Promise<void>;
    await act(() => {
      oldSearch = current.searchFirstPage(options);
    });
    const oldSignal = requestMock.mock.calls[0][1]!.signal!;

    await act(() => current.setSearch("new query"));
    expect(oldSignal.aborted).toBe(true);
    requestMock.mockResolvedValueOnce({ candidates: [candidate] });
    await act(() => current.searchFirstPage(options));
    await act(async () => {
      oldReply.resolve({ candidates: [{ ...candidate, name: "Old result" }] });
      await oldSearch;
    });
    expect(current.candidates).toEqual([candidate]);
    expect(current.search).toBe("new query");
  });

  it("appends pages without duplicate games and retains the search options", async () => {
    requestMock.mockResolvedValueOnce({
      candidates: [candidate],
      hasMore: true,
      nextOffset: 40,
    });
    await act(() => current.setSearch("Game"));
    const filters = { sort: "release-desc", releaseYear: 2020 } as const;
    await act(() => current.searchFirstPage(filters));
    requestMock.mockResolvedValueOnce({
      candidates: [
        { ...candidate, name: "Updated" },
        { ...candidate, igdbId: 43 },
      ],
      hasMore: false,
    });
    await act(async () => {
      await current.loadMore(filters);
    });

    expect(current.candidates.map((item) => item.igdbId)).toEqual([42, 43]);
    expect(current.candidates[0].name).toBe("Updated");
    expect(current.hasMore).toBe(false);
    const url = new URL(requestMock.mock.calls[1][0] as string);
    expect(Object.fromEntries(url.searchParams)).toEqual({
      query: "Game",
      offset: "40",
      releaseYear: "2020",
      sort: "release-desc",
    });
  });

  it("promotes Windows PC hits for same-title results only on relevance sort", async () => {
    const ds: CommunityMetadataCandidate = {
      igdbId: 194234,
      name: "Tom Clancy's Splinter Cell: Chaos Theory",
      coverUrl: "https://images.example/ds.jpg",
      releaseYear: 2005,
      platforms: ["Nintendo DS"],
    };
    const pc: CommunityMetadataCandidate = {
      igdbId: 911,
      name: "Tom Clancy's Splinter Cell: Chaos Theory",
      coverUrl: "https://images.example/pc.jpg",
      releaseYear: 2005,
      platforms: ["PC (Microsoft Windows)", "Xbox"],
    };

    requestMock.mockResolvedValueOnce({ candidates: [ds, pc] });
    await act(() => current.setSearch("Splinter Cell Chaos Theory"));
    await act(() => current.searchFirstPage({ sort: "relevance" }));
    expect(current.candidates.map((item) => item.igdbId)).toEqual([911, 194234]);

    requestMock.mockResolvedValueOnce({ candidates: [ds, pc] });
    await act(() => current.searchFirstPage({ sort: "release-desc" }));
    expect(current.candidates.map((item) => item.igdbId)).toEqual([194234, 911]);
  });

  it("cancels and clears a closed dialog without accepting its late reply", async () => {
    const reply = deferred<unknown>();
    requestMock.mockReturnValueOnce(reply.promise);
    await act(() => current.setSearch("Game"));
    let search!: Promise<void>;
    await act(() => {
      search = current.searchFirstPage(options);
    });
    const signal = requestMock.mock.calls[0][1]!.signal!;
    await act(() => current.reset());
    expect(signal.aborted).toBe(true);
    await act(async () => {
      reply.resolve({ candidates: [candidate] });
      await search;
    });
    expect(current.candidates).toEqual([]);
    expect(current.search).toBe("");
    expect(current.state).toBe("idle");
  });

  it.each(["Game.exe", "javaw.exe"])(
    "never sends %s, a name many games share, for review",
    async (exeName) => {
      await render({ exeName, targetKey: exeName.toLowerCase() });
      await act(() => current.applyCandidate(candidate));
      await act(() => current.submit());
      expect(requestMock).not.toHaveBeenCalled();
      expect(props.onSuggested).not.toHaveBeenCalled();
    },
  );

  it("does not apply a late submission to a different scoped link", async () => {
    await render({ targetKey: "dots.exe|c:\\one" });
    await act(() => current.applyCandidate(candidate));
    const reply = deferred<unknown>();
    requestMock.mockReturnValueOnce(reply.promise);
    let submission!: Promise<void>;
    await act(() => {
      submission = current.submit();
    });
    const signal = requestMock.mock.calls[0][1]!.signal!;

    await render({ targetKey: "dots.exe|c:\\two" });
    expect(signal.aborted).toBe(true);
    await act(async () => {
      reply.resolve({ id: 7, verified: true });
      await submission;
    });
    expect(current.selection).toBeNull();
    expect(props.onSuggested).not.toHaveBeenCalled();
  });

  it.each([
    {
      response: { igdbGame: { id: 42, name: "Known Game", coverUrl: "cover" } },
      callback: "onKnownGame" as const,
    },
    {
      response: { id: 7, rejected: true, reviewNote: "Wrong executable" },
      callback: "onRejected" as const,
    },
    { response: { id: 7, verified: true }, callback: "onSuggested" as const },
  ])(
    "sends one submission and dispatches $callback",
    async ({ response, callback }) => {
      await act(() => current.applyCandidate(candidate));
      const reply = deferred<unknown>();
      requestMock.mockReturnValueOnce(reply.promise);
      let submission!: Promise<void>;
      await act(() => {
        submission = current.submit();
        void current.submit();
      });
      expect(requestMock).toHaveBeenCalledOnce();
      expect(JSON.parse(requestMock.mock.calls[0][1]!.body as string)).toEqual({
        exeName: "Dots.exe",
        origin: "discovered",
        name: candidate.name,
        coverUrl: candidate.coverUrl,
        igdbId: candidate.igdbId,
        installUuid: "review-install",
      });
      await act(async () => {
        reply.resolve(response);
        await submission;
      });
      expect(props[callback]).toHaveBeenCalledOnce();
      // Whatever the answer, the game's other known files join the link.
      expect(linkServerKnownFiles).toHaveBeenCalledExactlyOnceWith(
        callback === "onKnownGame"
          ? response.igdbGame
          : { igdbId: candidate.igdbId },
      );
      for (const other of [
        "onKnownGame",
        "onRejected",
        "onSuggested",
      ] as const) {
        if (other !== callback) expect(props[other]).not.toHaveBeenCalled();
      }
      if (callback === "onSuggested") {
        expect(props.onSuggested).toHaveBeenCalledWith(7, true, {
          selection: candidate,
        });
      }
      if (callback === "onRejected") {
        expect(props.onRejected).toHaveBeenCalledWith(7, "Wrong executable", {
          selection: candidate,
        });
      }
      expect(current.state).toBe("saved");
    },
  );
});
