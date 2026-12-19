// @vitest-environment happy-dom
import type { GameDetails } from "@playcounter/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearGameDetailsCache,
  loadGameDetails,
  watchGameDetails,
} from "./gameDetails";

// Phil, 2026-11-29: the banner picker asked once per game; the server
// answered 429 and the app paused every request for a minute. Now the app
// asks for many games in one request, one request at a time, and asks again
// only for the games the server says it brings later
// (docs/account-facts-plan.md has the profile; the answer's `later` is in
// packages/shared, GameDetailsResponse).

const endpoint = "http://api.test";
const details = (igdbId: number): GameDetails =>
  ({ igdbId, summary: `Game ${igdbId}` }) as GameDetails;

/** The ids of each request, in order. */
let asked: number[][];
let inFlight: number;
let mostAtOnce: number;
/** What the server answers, by the request's ids. */
let answer: (ids: number[]) => {
  details: GameDetails[];
  later?: number[];
  timesLater?: number[];
};

beforeEach(() => {
  vi.useFakeTimers();
  clearGameDetailsCache();
  asked = [];
  inFlight = 0;
  mostAtOnce = 0;
  answer = (ids) => ({ details: ids.map(details) });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      const ids = new URL(url).searchParams
        .get("igdbIds")!
        .split(",")
        .map(Number);
      asked.push(ids);
      inFlight += 1;
      mostAtOnce = Math.max(mostAtOnce, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 200));
      inFlight -= 1;
      return new Response(JSON.stringify(answer(ids)), { status: 200 });
    }),
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const ids = (from: number, count: number) =>
  Array.from({ length: count }, (_, index) => from + index);

describe("game details for many games", () => {
  it("keeps hot games while evicting old results from full batches", async () => {
    const first = ids(1, 512).map((id) => loadGameDetails(id, endpoint));
    expect(loadGameDetails(2, endpoint)).toBe(first[1]);
    await vi.runAllTimersAsync();
    await Promise.all(first);
    expect(await loadGameDetails(1, endpoint)).toEqual(details(1));
    const next = loadGameDetails(513, endpoint);
    await vi.runAllTimersAsync();
    await next;
    const again = [1, 2, 513].map((id) => loadGameDetails(id, endpoint));
    await vi.runAllTimersAsync();
    await Promise.all(again);
    expect(asked.slice(-2)).toEqual([[513], [2]]);
  });

  it("bounds queued games, keeps sharing pending loads and retries overflow on demand", async () => {
    const loads = ids(1, 2000).map((id) => loadGameDetails(id, endpoint));
    expect(loadGameDetails(1, endpoint)).toBe(loads[0]);
    await vi.runAllTimersAsync();
    expect((await Promise.all(loads)).filter(Boolean)).toHaveLength(1000);
    expect(asked).toHaveLength(10);
    const retry = loadGameDetails(2000, endpoint);
    await vi.runAllTimersAsync();
    expect(await retry).toEqual(details(2000));
  });

  it("settles queued and in-flight loads on reset and ignores stale later replies", async () => {
    const batch = ids(1, 101).map((id) => loadGameDetails(id, endpoint));
    answer = (asking) =>
      asked.length === 1
        ? { details: [], later: asking }
        : { details: asking.map(details) };
    await vi.advanceTimersToNextTimerAsync();
    if (!asked.length) await vi.advanceTimersToNextTimerAsync();
    expect(asked).toHaveLength(1);
    const fresh = loadGameDetails(1, "http://other.test");
    await vi.runAllTimersAsync();
    expect(await Promise.all(batch)).toEqual(Array(101).fill(null));
    expect(await fresh).toEqual(details(1));
    expect(asked).toEqual([ids(1, 100), [1]]);
    expect(vi.mocked(fetch).mock.calls[1][0]).toContain("http://other.test/");
  });

  it("asks once for the games wanted at the same time", async () => {
    const wanted = ids(1, 30);
    const loads = wanted.map((id) => loadGameDetails(id, endpoint));
    await vi.runAllTimersAsync();

    expect(await Promise.all(loads)).toEqual(wanted.map(details));
    expect(asked).toEqual([wanted]);
  });

  it("asks again for the games the server brings later, one request after the other", async () => {
    answer = (asking) => ({
      details: asking.slice(0, 3).map(details),
      later: asking.slice(3),
    });
    const loads = ids(1, 7).map((id) => loadGameDetails(id, endpoint));
    await vi.runAllTimersAsync();

    expect(await Promise.all(loads)).toEqual(ids(1, 7).map(details));
    expect(asked).toEqual([ids(1, 7), ids(4, 4), [7]]);
    expect(mostAtOnce).toBe(1);
  });

  it("leaves at least a second between requests, inside the server's 60 a minute", async () => {
    const started: number[] = [];
    const fetchMock = globalThis.fetch as ReturnType<typeof vi.fn>;
    const original = fetchMock.getMockImplementation() as (
      url: string,
    ) => Promise<Response>;
    fetchMock.mockImplementation(async (url: string) => {
      started.push(Date.now());
      return original(url);
    });
    answer = (asking) => ({
      details: asking.slice(0, 1).map(details),
      later: asking.slice(1),
    });
    const loads = ids(1, 4).map((id) => loadGameDetails(id, endpoint));
    await vi.runAllTimersAsync();
    await Promise.all(loads);

    expect(started).toHaveLength(4);
    for (let index = 1; index < started.length; index += 1) {
      expect(started[index] - started[index - 1]).toBeGreaterThanOrEqual(1_000);
    }
  });

  it("gives none for a game the server does not know, and does not ask for it again", async () => {
    answer = () => ({ details: [] });
    const first = loadGameDetails(7, endpoint);
    await vi.runAllTimersAsync();
    expect(await first).toBeNull();

    const second = loadGameDetails(7, endpoint);
    await vi.runAllTimersAsync();
    expect(await second).toBeNull();
    expect(asked).toEqual([[7]]);
  });

  it("sends at most 100 games in one request", async () => {
    const loads = ids(1, 150).map((id) => loadGameDetails(id, endpoint));
    await vi.runAllTimersAsync();
    await Promise.all(loads);

    expect(asked.map((request) => request.length)).toEqual([100, 50]);
  });

  it("asks again next time after a request failed", async () => {
    const fetchMock = globalThis.fetch as ReturnType<typeof vi.fn>;
    fetchMock.mockImplementationOnce(
      async () => new Response("busy", { status: 500 }),
    );
    const first = loadGameDetails(7, endpoint);
    const failed = expect(first).rejects.toThrow();
    await vi.runAllTimersAsync();
    await failed;

    const second = loadGameDetails(7, endpoint);
    await vi.runAllTimersAsync();
    expect(await second).toEqual(details(7));
  });
});

// Phil, 2026-11-30: the server answers without waiting for a slow time to
// beat and names those games in `timesLater`. The app asks for them again a
// few times, and whoever looks at the game gets the details with the times.
describe("time to beat that comes later", () => {
  it("does not refresh replacement entries from a pre-reset timer", async () => {
    answer = (asking) => ({
      details: asking.map(details),
      timesLater: asked.length === 1 ? asking : [],
    });
    const first = loadGameDetails(5, endpoint);
    await vi.advanceTimersToNextTimerAsync();
    if (!asked.length) await vi.advanceTimersToNextTimerAsync();
    await vi.advanceTimersByTimeAsync(200);
    expect(await first).toEqual(details(5));
    clearGameDetailsCache();
    const second = loadGameDetails(5, endpoint);
    await vi.runAllTimersAsync();
    expect(await second).toEqual(details(5));
    expect(asked).toEqual([[5], [5]]);
  });

  const withTimes = (igdbId: number) =>
    ({
      ...details(igdbId),
      timeToBeat: { normallySeconds: 7200, count: 4 },
    }) as GameDetails;

  it("asks again for a game whose times still come, and passes on the details with them", async () => {
    // The first answer comes without the times, the next one with them.
    answer = (asking) =>
      asked.length > 1
        ? { details: asking.map(withTimes) }
        : { details: asking.map(details), timesLater: asking };
    const seen: GameDetails[] = [];
    const stop = watchGameDetails(5, (next) => seen.push(next));

    const load = loadGameDetails(5, endpoint);
    await vi.runAllTimersAsync();
    expect(await load).toEqual(details(5));
    expect(asked).toEqual([[5], [5]]);
    expect(seen).toEqual([withTimes(5)]);
    // Who opens the game later gets them as well.
    expect(await loadGameDetails(5, endpoint)).toEqual(withTimes(5));
    stop();
  });

  it("asks again three times at most when the times never come", async () => {
    answer = (asking) => ({ details: asking.map(details), timesLater: asking });
    const load = loadGameDetails(5, endpoint);
    await vi.runAllTimersAsync();
    expect(await load).toEqual(details(5));
    expect(asked).toEqual([[5], [5], [5], [5]]);
  });

  it("asks nothing again for games whose times came with the answer", async () => {
    answer = (asking) => ({ details: asking.map(withTimes) });
    const load = loadGameDetails(5, endpoint);
    await vi.runAllTimersAsync();
    await load;
    expect(asked).toEqual([[5]]);
  });
});
