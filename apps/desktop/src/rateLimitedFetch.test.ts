import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  rateLimitedFetch,
  rateLimitDelay,
  subscribeFailedRequests,
} from "./rateLimitedFetch";
import { requestWithTimeout } from "./requestJson";

const fetchMock = vi.fn<typeof fetch>();
let sequence = 0;
let endpoint: string;
beforeEach(() => {
  vi.useFakeTimers();
  endpoint = `https://api-${sequence++}.example`;
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("requests the server did not answer", () => {
  const failed = vi.fn();
  let unsubscribe: () => void;
  beforeEach(() => {
    failed.mockReset();
    unsubscribe = subscribeFailedRequests(failed);
  });
  afterEach(() => unsubscribe());

  it("reports no connection, a server error and a timeout", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await expect(rateLimitedFetch(endpoint)).rejects.toThrow("Failed to fetch");
    expect(failed).toHaveBeenCalledTimes(1);

    fetchMock.mockResolvedValueOnce(new Response(null, { status: 503 }));
    expect((await rateLimitedFetch(endpoint)).status).toBe(503);
    expect(failed).toHaveBeenCalledTimes(2);

    fetchMock.mockImplementationOnce(
      (_input, init) =>
        new Promise((_, reject) => {
          init?.signal?.addEventListener("abort", () =>
            reject(init.signal?.reason),
          );
        }),
    );
    const slow = requestWithTimeout(endpoint, { timeoutMs: 8_000 }, () => 1);
    const rejected = expect(slow).rejects.toThrow("timed out");
    await vi.advanceTimersByTimeAsync(8_000);
    await rejected;
    expect(failed).toHaveBeenCalledTimes(3);
  });

  it("reports nothing for an answer, a refusal or a request the app gave up", async () => {
    for (const status of [200, 404, 429]) {
      fetchMock.mockResolvedValueOnce(new Response(null, { status }));
      await rateLimitedFetch(`${endpoint}/${status}`, undefined, "endpoint");
    }
    const controller = new AbortController();
    fetchMock.mockImplementationOnce(async () => {
      controller.abort();
      throw controller.signal.reason;
    });
    await expect(
      rateLimitedFetch("https://other.example", { signal: controller.signal }),
    ).rejects.toThrow();
    expect(failed).not.toHaveBeenCalled();
  });
});

describe("API cooldown", () => {
  it("allows an exempt health probe during API cooldown without resetting the cooldown", async () => {
    fetchMock
      .mockResolvedValueOnce(
        new Response(null, { status: 429, headers: { "Retry-After": "20" } }),
      )
      .mockResolvedValue(Response.json({ ok: true }));
    await rateLimitedFetch(`${endpoint}/api/library/resolve`);
    expect(
      (await rateLimitedFetch(`${endpoint}/health`, undefined, "endpoint"))
        .status,
    ).toBe(200);
    expect(
      (await rateLimitedFetch(`${endpoint}/api/match-processes`)).status,
    ).toBe(429);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("still respects a health endpoint's own 429 on an older backend", async () => {
    fetchMock.mockResolvedValue(
      new Response(null, { status: 429, headers: { "Retry-After": "20" } }),
    );
    await rateLimitedFetch(`${endpoint}/health`, undefined, "endpoint");
    await rateLimitedFetch(`${endpoint}/health`, undefined, "endpoint");
    expect(
      (await rateLimitedFetch(`${endpoint}/api/match-processes`)).status,
    ).toBe(429);
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("does not turn a zero-second Retry-After into a minute of blocking", async () => {
    fetchMock.mockResolvedValue(
      new Response(null, { status: 429, headers: { "Retry-After": "0" } }),
    );
    await rateLimitedFetch(endpoint);
    expect(rateLimitDelay(endpoint)).toBe(1_000);
  });

  it("shares Retry-After across routes, isolates other origins, and resumes after expiry", async () => {
    fetchMock
      .mockResolvedValueOnce(
        new Response(null, { status: 429, headers: { "Retry-After": "20" } }),
      )
      .mockResolvedValue(Response.json({ ok: true }));
    await rateLimitedFetch(`${endpoint}/lookup`, { method: "POST" });
    expect(
      (await rateLimitedFetch(`${endpoint}/feedback`, { method: "POST" }))
        .status,
    ).toBe(429);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(
      (await rateLimitedFetch("https://other.example/lookup")).status,
    ).toBe(200);
    await vi.advanceTimersByTimeAsync(19_999);
    expect((await rateLimitedFetch(`${endpoint}/lookup`)).status).toBe(429);
    await vi.advanceTimersByTimeAsync(1);
    expect((await rateLimitedFetch(`${endpoint}/lookup`)).status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it.each([undefined, "invalid", "-1"])(
    "uses a one-minute fallback for unavailable Retry-After (%s)",
    async (value) => {
      fetchMock.mockResolvedValue(
        new Response(null, {
          status: 429,
          headers: value ? { "Retry-After": value } : {},
        }),
      );
      await rateLimitedFetch(endpoint);
      expect(rateLimitDelay(endpoint)).toBe(60_000);
    },
  );

  it("supports HTTP dates and cancellation during cooldown", async () => {
    vi.setSystemTime(new Date("2026-09-16T12:00:00Z"));
    fetchMock.mockResolvedValue(
      new Response(null, {
        status: 429,
        headers: { "Retry-After": "Wed, 16 Sep 2026 12:00:30 GMT" },
      }),
    );
    await rateLimitedFetch(endpoint);
    expect(rateLimitDelay(endpoint)).toBe(30_000);
    const controller = new AbortController();
    controller.abort();
    await expect(
      rateLimitedFetch(endpoint, { signal: controller.signal }),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(fetchMock).toHaveBeenCalledOnce();
  });
});
