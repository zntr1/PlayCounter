// @vitest-environment happy-dom
import type { DiscoverGame, GameDetails } from "@playcounter/shared";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearGameDetailsCache } from "../../gameDetails";
import { ownGamesFromState } from "@playcounter/core/library/ownGames";
import { useAppStore } from "../../store";
import { MemoryLaneView } from "./MemoryLaneView";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn().mockResolvedValue(undefined),
  convertFileSrc: (value: string) => value,
}));

const PORTAL_2: DiscoverGame = {
  id: 11,
  igdbId: 72,
  name: "Portal 2", // i18n-exempt: sample game name
  coverUrl: "https://example.com/portal2.jpg",
  source: "igdb",
  releaseYear: 2011,
};

const OBSCURE: DiscoverGame = {
  id: 12,
  igdbId: 99999,
  name: "Obscure Classic", // i18n-exempt: sample game name
  coverUrl: "https://example.com/obscure.jpg",
  source: "igdb",
  releaseYear: 1998,
};

const SHORT_GAME: DiscoverGame = {
  id: 13,
  igdbId: 888,
  name: "Short Hike", // i18n-exempt: sample game name
  coverUrl: "https://example.com/short.jpg",
  source: "igdb",
  releaseYear: 2019,
};

vi.mock("../../memoryLane/api", () => ({
  fetchPlatformPage: vi.fn(async () => ({
    games: [PORTAL_2, OBSCURE, SHORT_GAME],
    nextOffset: null,
  })),
}));

const DETAILS_BY_ID = new Map<number, GameDetails>([
  [
    72,
    {
      igdbId: 72,
      developers: [],
      publishers: [],
      genres: [],
      gameModes: [],
      platforms: [],
      timeToBeat: {
        hastilySeconds: 32_400, // 9 h
        normallySeconds: 54_000, // 15 h
        completelySeconds: 79_200, // 22 h
        count: 1240,
      },
    },
  ],
  [
    99999,
    {
      igdbId: 99999,
      developers: [],
      publishers: [],
      genres: [],
      gameModes: [],
      platforms: [],
    },
  ],
  [
    888,
    {
      igdbId: 888,
      developers: [],
      publishers: [],
      genres: [],
      gameModes: [],
      platforms: [],
      timeToBeat: {
        hastilySeconds: 5_400, // 1h 30m
        normallySeconds: 10_800, // 3 h
        count: 1,
      },
    },
  ],
]);

let root: Root;
let container: HTMLElement;
let detailsHandler: (ids: number[]) => {
  details: GameDetails[];
  timesLater?: number[];
};
let detailRequests: number[][];
let testClock = Date.now();

beforeEach(() => {
  vi.useFakeTimers();
  testClock += 60_000;
  vi.setSystemTime(testClock);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  clearGameDetailsCache();
  localStorage.clear();
  useAppStore.setState(useAppStore.getInitialState(), true);
  detailRequests = [];
  detailsHandler = (ids) => ({
    details: ids
      .map((id) => DETAILS_BY_ID.get(id))
      .filter((entry): entry is GameDetails => entry !== undefined),
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      if (url.pathname === "/api/games/details") {
        const ids = (url.searchParams.get("igdbIds") ?? "")
          .split(",")
          .map(Number)
          .filter((id) => Number.isFinite(id) && id > 0);
        detailRequests.push(ids);
        return Response.json(detailsHandler(ids));
      }
      if (url.pathname === "/api/library/reverse-resolve") {
        return Response.json({ error: "Game not found" }, { status: 404 });
      }
      return Response.json({});
    }),
  );
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  clearGameDetailsCache();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function findButton(text: string, scope: ParentNode = container) {
  return [...scope.querySelectorAll<HTMLButtonElement>("button")].find(
    (element) => element.textContent?.includes(text),
  );
}

async function advance(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

async function finishRoundWithGames(count: number) {
  await act(async () => root.render(<MemoryLaneView />));
  // Pick first platform, then start round.
  await act(async () =>
    container.querySelector<HTMLButtonElement>("button")!.click(),
  );
  await act(async () => findButton("Start the round")!.click());
  await act(async () => {});

  for (let i = 0; i < count; i++) {
    const playedBtn = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Played"]',
    )!;
    await act(async () => playedBtn.click());
  }

  const finishBtn =
    findButton("Finish round") ?? findButton("See what you added");
  await act(async () => finishBtn!.click());
  // Flush gameDetails' gather + rate-limit gap timers and React effects.
  await advance(1_500);
}

describe("Memory lane end screen time-to-beat suggestions", () => {
  it("shows IGDB finish-time options instead of flat numbers when available and falls back otherwise", async () => {
    await finishRoundWithGames(3);

    expect(container.textContent).toContain("Typical finish times from IGDB");

    const rows = [...container.querySelectorAll("li")];
    expect(rows).toHaveLength(3);

    // Portal 2: IGDB pace suggestions instead of flat numbers, with "or" before manual input.
    const portalRow = rows[0];
    expect(portalRow.textContent).toContain("Main story");
    expect(portalRow.textContent).toContain("9 h");
    expect(portalRow.textContent).toContain("Main + extras");
    expect(portalRow.textContent).toContain("15 h");
    expect(portalRow.textContent).toContain("Completionist");
    expect(portalRow.textContent).toContain("22 h");
    expect(portalRow.textContent).toContain("or");
    expect(portalRow.textContent).not.toContain("200 h+");
    expect(findButton("Main story", portalRow)?.title).toBe(
      "From 1,240 players on IGDB",
    );

    // Obscure Classic: no IGDB time to beat -> falls back to flat numbers.
    const obscureRow = rows[1];
    expect(obscureRow.textContent).toContain("5 h");
    expect(obscureRow.textContent).toContain("20 h");
    expect(obscureRow.textContent).toContain("200 h+");
    expect(obscureRow.textContent).not.toContain("Main story");

    // Short Hike: sub-2 h pace displays as 1h 30m and singular player tooltip.
    const shortRow = rows[2];
    expect(shortRow.textContent).toContain("1h 30m");
    expect(shortRow.textContent).toContain("3 h");
    expect(findButton("Main story", shortRow)?.title).toBe(
      "From 1 player on IGDB",
    );

    // Picking an IGDB suggestion writes the hours to My Games and updates the live total.
    const extrasBtn = findButton("Main + extras", portalRow)!;
    await act(async () => extrasBtn.click());
    expect(extrasBtn.getAttribute("aria-pressed")).toBe("true");
    expect(container.textContent).toContain("Total: 15 h");
    const portalCard = ownGamesFromState(useAppStore.getState()).find(
      (game) => game.name === "Portal 2",
    );
    expect(portalCard?.totalSeconds).toBe(15 * 3600);

    // Clicking the same suggestion again clears it.
    await act(async () => extrasBtn.click());
    expect(extrasBtn.getAttribute("aria-pressed")).toBe("false");
    expect(container.textContent).not.toContain("Total:");
    expect(
      ownGamesFromState(useAppStore.getState()).find(
        (game) => game.name === "Portal 2",
      )?.totalSeconds,
    ).toBe(0);
  });

  it("supports custom hours alongside IGDB suggestions and one-click clear", async () => {
    await finishRoundWithGames(1);

    const portalRow = container.querySelector("li")!;
    const input = portalRow.querySelector<HTMLInputElement>("input")!;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )!.set!;
      setter.call(input, "42");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      input.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
      );
    });

    expect(container.textContent).toContain("Total: 42 h");
    expect(input.placeholder).toBe("42");

    const clearBtn = portalRow.querySelector<HTMLButtonElement>(
      'button[aria-label="Clear hours for Portal 2"]',
    )!;
    expect(clearBtn).not.toBeNull();
    await act(async () => clearBtn.click());

    expect(container.textContent).not.toContain("Total:");
    expect(input.placeholder).toBe("—");
  });

  it("prefetches IGDB details during the round and upgrades rows when timesLater arrives", async () => {
    let calls = 0;
    detailsHandler = (ids) => {
      calls += 1;
      return {
        details: ids.map((id) => ({
          ...DETAILS_BY_ID.get(id)!,
          // First response omits timeToBeat and flags timesLater; retry delivers it.
          ...(calls === 1 ? { timeToBeat: undefined } : {}),
        })),
        ...(calls === 1 ? { timesLater: ids } : {}),
      };
    };

    await act(async () => root.render(<MemoryLaneView />));
    await act(async () =>
      container.querySelector<HTMLButtonElement>("button")!.click(),
    );
    await act(async () => findButton("Start the round")!.click());
    await act(async () => {});

    // Marking Played prefetches details before the round even ends.
    const playedBtn = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Played"]',
    )!;
    await act(async () => playedBtn.click());
    await advance(1_100);
    expect(detailRequests).toEqual([[72]]);

    // Finish round: initially falls back to flat picks while timesLater is pending.
    await act(async () => findButton("Finish round")!.click());
    await act(async () => {});
    const row = container.querySelector("li")!;
    expect(row.textContent).toContain("20 h");
    await act(async () => findButton("20 h", row)!.click());
    expect(container.textContent).toContain("Total: 20 h");

    // 4 s later, timesLater resolves -> IGDB chips appear and the player's 20 h stays kept.
    await advance(4_500);
    expect(row.textContent).toContain("Main story");
    expect(row.textContent).toContain("9 h");
    expect(container.textContent).toContain("Total: 20 h");
    expect(row.querySelector<HTMLInputElement>("input")!.placeholder).toBe(
      "20",
    );
  });
});
