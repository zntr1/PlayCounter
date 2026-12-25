// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startBackendHealthChecks } from "./backendHealthChecks";
import { rateLimitedFetch } from "./rateLimitedFetch";

const MINUTE = 60_000;
const api = "https://api.example";
let online: boolean;
let check: ReturnType<typeof vi.fn<() => Promise<void>>>;
let stop: (() => void) | undefined;
let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>;

const start = () => {
  stop = startBackendHealthChecks(check, () => online);
};
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);
/** Any other request of the app, which does not get through. */
const failedRequest = () =>
  rateLimitedFetch(`${api}/api/games/search`).catch(() => undefined);

beforeEach(() => {
  vi.useFakeTimers();
  online = true;
  check = vi.fn(async () => {});
  fetchMock = vi.fn<typeof fetch>().mockRejectedValue(new TypeError("Failed"));
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  stop?.();
  stop = undefined;
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("how often the app asks whether the server is there", () => {
  it("asks right after the start and then every ten minutes while all is well", async () => {
    start();
    await pass(1_000);
    expect(check).toHaveBeenCalledTimes(1);
    await pass(10 * MINUTE - 1);
    expect(check).toHaveBeenCalledTimes(1);
    await pass(1);
    expect(check).toHaveBeenCalledTimes(2);
    await pass(60 * MINUTE);
    expect(check).toHaveBeenCalledTimes(8);
  });

  it("asks every minute while the server is gone, until it is back", async () => {
    online = false;
    start();
    await pass(1_000);
    await pass(5 * MINUTE);
    expect(check).toHaveBeenCalledTimes(6);
    online = true;
    await pass(MINUTE);
    expect(check).toHaveBeenCalledTimes(7);
    await pass(10 * MINUTE - 1);
    expect(check).toHaveBeenCalledTimes(7);
  });

  it("asks at once when another request fails", async () => {
    start();
    await pass(1_000 + 3 * MINUTE);
    expect(check).toHaveBeenCalledTimes(1);
    await failedRequest();
    await pass(0);
    expect(check).toHaveBeenCalledTimes(2);
  });

  it("asks at once when the PC loses its connection", async () => {
    start();
    await pass(1_000 + 3 * MINUTE);
    window.dispatchEvent(new Event("offline"));
    await pass(0);
    expect(check).toHaveBeenCalledTimes(2);
  });

  it("asks at most once a minute, however many requests fail", async () => {
    start();
    await pass(1_000);
    for (let second = 0; second < 5 * 60; second++) {
      await failedRequest();
      await pass(1_000);
    }
    expect(check).toHaveBeenCalledTimes(6);
  });

  it("asks a minute later about a request that fails right after or during a check", async () => {
    start();
    await pass(1_000 + 10_000);
    await failedRequest();
    await pass(50_000 - 1);
    expect(check).toHaveBeenCalledTimes(1);
    await pass(1);
    expect(check).toHaveBeenCalledTimes(2);

    let finish!: () => void;
    check.mockImplementationOnce(
      () => new Promise((resolve) => (finish = resolve)),
    );
    await pass(10 * MINUTE);
    expect(check).toHaveBeenCalledTimes(3);
    await failedRequest();
    finish();
    await pass(MINUTE);
    expect(check).toHaveBeenCalledTimes(4);
  });

  it("asks nothing more once stopped, also when a check was still running", async () => {
    let finish!: () => void;
    check.mockImplementationOnce(
      () => new Promise((resolve) => (finish = resolve)),
    );
    start();
    await pass(1_000);
    stop?.();
    finish();
    await failedRequest();
    window.dispatchEvent(new Event("offline"));
    await pass(60 * MINUTE);
    expect(check).toHaveBeenCalledTimes(1);
  });
});
